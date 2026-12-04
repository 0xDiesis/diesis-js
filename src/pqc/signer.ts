import {
  ml_dsa44,
  ml_dsa65,
  ml_dsa87,
  type DSA,
} from '@noble/post-quantum/ml-dsa.js'
import { bytesToHex, hexToBytes, type Address, type Hex } from 'viem'

import {
  assertMlDsaLevel,
  deriveMlDsaAddress,
  expectedMlDsaPubkeyLength,
  expectedMlDsaSignatureLength,
  type MlDsaLevel,
} from './constants.js'
import {
  encodeMlDsaBindHybridKeyCalldata,
  encodeMlDsaRotateHybridKeyCalldata,
  hybridKeyBindDigest,
  hybridKeyRotationDigest,
  type HybridKeyRotation,
} from './precompile.js'
import type { MlDsaSigner } from './tx.js'

const HEX_BYTES_RE = /^0x(?:[0-9a-fA-F]{2})*$/
const HEX_BYTES32_RE = /^0x[0-9a-fA-F]{64}$/

/** Generated FIPS 204 ML-DSA keypair with its derived Diesis account address. */
export interface MlDsaKeyPair {
  level: MlDsaLevel
  publicKey: Hex
  secretKey: Hex
  address: Address
}

/** Local ML-DSA signer backed by `@noble/post-quantum` (FIPS 204). */
export interface LocalMlDsaSigner extends MlDsaSigner {
  address: Address
  /** Synchronously sign a 32-byte digest under the empty FIPS 204 context. */
  sign: (digest: Hex) => Hex
  /** Verify an ML-DSA signature produced by this keypair over a 32-byte digest. */
  verify: (digest: Hex, signature: Hex | Uint8Array) => boolean
}

/** Result returned by {@link signHybridKeyBind}. */
export interface SignedHybridKeyBind {
  digest: Hex
  signature: Hex
  calldata: Hex
}

/** Result returned by {@link signHybridKeyRotation}. */
export interface SignedHybridKeyRotation {
  digest: Hex
  newSignature: Hex
  approval: Hex
  calldata: Hex
}

function expectedMlDsaSecretKeyLength(level: MlDsaLevel): number {
  switch (level) {
    case 44:
      return 2560
    case 65:
      return 4032
    case 87:
      return 4896
  }
}

function dsaForLevel(level: MlDsaLevel): DSA {
  assertMlDsaLevel(level)
  switch (level) {
    case 44:
      return ml_dsa44
    case 65:
      return ml_dsa65
    case 87:
      return ml_dsa87
  }
}

function toExactBytes(
  value: Hex | Uint8Array,
  expectedLen: number,
  label: string,
): Uint8Array {
  let bytes: Uint8Array
  if (value instanceof Uint8Array) {
    bytes = value
  } else if (typeof value === 'string' && HEX_BYTES_RE.test(value)) {
    bytes = hexToBytes(value as Hex)
  } else {
    throw new Error(
      `ML-DSA ${label} must be an even-length 0x-prefixed hex string or Uint8Array`,
    )
  }
  if (bytes.length !== expectedLen) {
    throw new Error(
      `Invalid ML-DSA ${label} length: expected ${expectedLen} bytes, got ${bytes.length}`,
    )
  }
  return bytes
}

function toDigestBytes(digest: Hex | Uint8Array): Uint8Array {
  if (digest instanceof Uint8Array) {
    if (digest.length !== 32) {
      throw new Error(`ML-DSA digest must be 32 bytes, got ${digest.length}`)
    }
    return digest
  }
  if (typeof digest !== 'string' || !HEX_BYTES32_RE.test(digest)) {
    throw new Error('ML-DSA digest must be a 32-byte 0x-prefixed hex string')
  }
  return hexToBytes(digest as Hex)
}

/**
 * Generate a NIST FIPS 204 ML-DSA keypair (`44`, `65`, or `87`; defaults to `65`).
 *
 * Supply an optional 32-byte `seed` for deterministic derivation; otherwise
 * secure OS randomness is used.
 */
export function generateMlDsaKeyPair(
  level: MlDsaLevel = 65,
  seed?: Hex | Uint8Array,
): MlDsaKeyPair {
  const alg = dsaForLevel(level)
  const seedBytes =
    seed === undefined
      ? undefined
      : toExactBytes(seed, alg.lengths.seed ?? 32, `ML-DSA-${level} seed`)
  const { publicKey, secretKey } = alg.keygen(seedBytes)
  const publicKeyHex = bytesToHex(publicKey)
  return {
    level,
    publicKey: publicKeyHex,
    secretKey: bytesToHex(secretKey),
    address: deriveMlDsaAddress(publicKeyHex, level),
  }
}

/**
 * Sign a 32-byte digest with a raw FIPS 204 ML-DSA secret key under the empty
 * context string (matching Diesis `0x70` transactions and precompile `0x...0300`).
 */
export function signMlDsaDigest(
  level: MlDsaLevel,
  secretKey: Hex | Uint8Array,
  digest: Hex | Uint8Array,
): Hex {
  const alg = dsaForLevel(level)
  const skBytes = toExactBytes(
    secretKey,
    expectedMlDsaSecretKeyLength(level),
    `ML-DSA-${level} secret key`,
  )
  const msgBytes = toDigestBytes(digest)
  return bytesToHex(alg.sign(msgBytes, skBytes))
}

/**
 * Verify a raw FIPS 204 ML-DSA signature over a 32-byte digest under the empty
 * context string. Returns `false` for invalid signatures and throws on
 * malformed inputs.
 */
export function verifyMlDsaSignature(
  level: MlDsaLevel,
  publicKey: Hex | Uint8Array,
  digest: Hex | Uint8Array,
  signature: Hex | Uint8Array,
): boolean {
  const alg = dsaForLevel(level)
  const pkBytes = toExactBytes(
    publicKey,
    expectedMlDsaPubkeyLength(level)!,
    `ML-DSA-${level} public key`,
  )
  const sigBytes = toExactBytes(
    signature,
    expectedMlDsaSignatureLength(level)!,
    `ML-DSA-${level} signature`,
  )
  const msgBytes = toDigestBytes(digest)
  return alg.verify(sigBytes, msgBytes, pkBytes)
}

/**
 * Create a local {@link MlDsaSigner} from a raw FIPS 204 ML-DSA secret key.
 *
 * Compatible with {@link signMlDsaTransaction}, {@link signHybridKeyBind},
 * and {@link signHybridKeyRotation}.
 */
export function createMlDsaSigner(
  level: MlDsaLevel,
  secretKey: Hex | Uint8Array,
): LocalMlDsaSigner {
  const alg = dsaForLevel(level)
  const skBytes = toExactBytes(
    secretKey,
    expectedMlDsaSecretKeyLength(level),
    `ML-DSA-${level} secret key`,
  )
  const pkBytes = alg.getPublicKey(skBytes)
  const publicKey = bytesToHex(pkBytes)
  const address = deriveMlDsaAddress(publicKey, level)

  return {
    level,
    publicKey,
    address,
    sign(digest: Hex): Hex {
      const msgBytes = toDigestBytes(digest)
      return bytesToHex(alg.sign(msgBytes, skBytes))
    },
    verify(digest: Hex, signature: Hex | Uint8Array): boolean {
      const sigBytes = toExactBytes(
        signature,
        expectedMlDsaSignatureLength(level)!,
        `ML-DSA-${level} signature`,
      )
      return alg.verify(sigBytes, toDigestBytes(digest), pkBytes)
    },
  }
}

/**
 * Compute and sign the Proof-of-Possession digest for `bindHybridKey` (`0x07`)
 * and return the ready-to-submit precompile calldata for `0x...0300`.
 */
export async function signHybridKeyBind(
  chainId: number | bigint,
  caller: Address,
  signer: MlDsaSigner,
): Promise<SignedHybridKeyBind> {
  assertMlDsaLevel(signer.level)
  const digest = hybridKeyBindDigest(chainId, caller)
  const signature = await signer.sign(digest)
  const calldata = encodeMlDsaBindHybridKeyCalldata(
    signer.level,
    signer.publicKey,
    signature,
  )
  return { digest, signature, calldata }
}

/**
 * Compute and co-sign the rotation digest for `rotateHybridKey` (`0x09`) with
 * both the currently bound signer (`approval`) and the replacement signer
 * (`newSignature`), returning ready-to-submit calldata for `0x...0300`.
 */
export async function signHybridKeyRotation(
  rotation: Omit<
    HybridKeyRotation,
    'currentPublicKey' | 'newLevel' | 'newPublicKey'
  >,
  currentSigner: MlDsaSigner,
  newSigner: MlDsaSigner,
): Promise<SignedHybridKeyRotation> {
  assertMlDsaLevel(currentSigner.level)
  assertMlDsaLevel(newSigner.level)
  const digest = hybridKeyRotationDigest({
    chainId: rotation.chainId,
    caller: rotation.caller,
    rotations: rotation.rotations,
    currentPublicKey: currentSigner.publicKey,
    newLevel: newSigner.level,
    newPublicKey: newSigner.publicKey,
  })
  const [approval, newSignature] = await Promise.all([
    currentSigner.sign(digest),
    newSigner.sign(digest),
  ])
  const calldata = encodeMlDsaRotateHybridKeyCalldata(
    newSigner.level,
    newSigner.publicKey,
    newSignature,
    currentSigner.level,
    approval,
  )
  return { digest, newSignature, approval, calldata }
}
