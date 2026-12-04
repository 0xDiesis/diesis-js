import {
  slh_dsa_sha2_128f,
  slh_dsa_sha2_128s,
  slh_dsa_sha2_192s,
  slh_dsa_sha2_256s,
  slh_dsa_shake_128f,
  slh_dsa_shake_128s,
  slh_dsa_shake_192s,
  slh_dsa_shake_256s,
  type SphincsSigner,
} from '@noble/post-quantum/slh-dsa.js'
import {
  bytesToHex,
  concat,
  hexToBytes,
  numberToHex,
  type Address,
  type Hex,
} from 'viem'

const HEX_BYTES_RE = /^0x(?:[0-9a-fA-F]{2})*$/
const HEX_BYTES32_RE = /^0x[0-9a-fA-F]{64}$/

/** Canonical address of the stateless SLH-DSA (FIPS 205) verification precompile. */
export const SLH_DSA_PRECOMPILE_ADDRESS: Address =
  '0x0000000000000000000000000000000000000301'

/** Supported NIST FIPS 205 SLH-DSA parameter sets exposed by precompile `0x...0301`. */
export const SLH_DSA_PARAM_SETS = [
  'sha2-128s',
  'sha2-128f',
  'shake-128s',
  'shake-128f',
  'sha2-192s',
  'shake-192s',
  'sha2-256s',
  'shake-256s',
] as const

/** Supported NIST FIPS 205 SLH-DSA parameter set identifier. */
export type SlhDsaParamSet = (typeof SLH_DSA_PARAM_SETS)[number]

/** 1-byte selector prefixes for the SLH-DSA precompile (`0x...0301`). */
export const SLH_DSA_PRECOMPILE_SELECTORS = {
  'sha2-128s': 0x01,
  'sha2-128f': 0x02,
  'shake-128s': 0x03,
  'shake-128f': 0x04,
  'sha2-192s': 0x05,
  'shake-192s': 0x06,
  'sha2-256s': 0x07,
  'shake-256s': 0x08,
} as const satisfies Record<SlhDsaParamSet, number>

/** Canonical FIPS 205 public key, secret key, seed, and signature byte lengths. */
export const SLH_DSA_KEY_SIZES = {
  'sha2-128s': { publicKey: 32, secretKey: 64, seed: 48, signature: 7_856 },
  'sha2-128f': { publicKey: 32, secretKey: 64, seed: 48, signature: 17_088 },
  'shake-128s': { publicKey: 32, secretKey: 64, seed: 48, signature: 7_856 },
  'shake-128f': { publicKey: 32, secretKey: 64, seed: 48, signature: 17_088 },
  'sha2-192s': { publicKey: 48, secretKey: 96, seed: 72, signature: 16_224 },
  'shake-192s': { publicKey: 48, secretKey: 96, seed: 72, signature: 16_224 },
  'sha2-256s': { publicKey: 64, secretKey: 128, seed: 96, signature: 29_792 },
  'shake-256s': { publicKey: 64, secretKey: 128, seed: 96, signature: 29_792 },
} as const satisfies Record<
  SlhDsaParamSet,
  {
    readonly publicKey: number
    readonly secretKey: number
    readonly seed: number
    readonly signature: number
  }
>

/** Fixed verification gas schedule for the SLH-DSA precompile (`0x...0301`). */
export const SLH_DSA_PRECOMPILE_GAS = {
  'sha2-128s': 95_000n,
  'sha2-128f': 295_000n,
  'shake-128s': 135_000n,
  'shake-128f': 380_000n,
  'sha2-192s': 140_000n,
  'shake-192s': 200_000n,
  'sha2-256s': 215_000n,
  'shake-256s': 275_000n,
} as const satisfies Record<SlhDsaParamSet, bigint>

/** Generated FIPS 205 SLH-DSA keypair. */
export interface SlhDsaKeyPair {
  paramSet: SlhDsaParamSet
  publicKey: Hex
  secretKey: Hex
}

/** Local FIPS 205 SLH-DSA signer backed by `@noble/post-quantum`. */
export interface LocalSlhDsaSigner {
  paramSet: SlhDsaParamSet
  publicKey: Hex
  sign: (digest: Hex) => Hex
  verify: (digest: Hex, signature: Hex | Uint8Array) => boolean
}

/** Returns `true` when `value` is a supported SLH-DSA parameter set identifier. */
export function isSlhDsaParamSet(value: unknown): value is SlhDsaParamSet {
  return (
    typeof value === 'string' &&
    (SLH_DSA_PARAM_SETS as readonly string[]).includes(value)
  )
}

/** Asserts that `paramSet` is a supported SLH-DSA parameter set identifier. */
export function assertSlhDsaParamSet(
  paramSet: unknown,
): asserts paramSet is SlhDsaParamSet {
  if (!isSlhDsaParamSet(paramSet)) {
    throw new Error(
      `Unsupported SLH-DSA parameter set: ${String(paramSet)} (expected one of ${SLH_DSA_PARAM_SETS.join(', ')})`,
    )
  }
}

function sphincsForParamSet(paramSet: SlhDsaParamSet): SphincsSigner {
  assertSlhDsaParamSet(paramSet)
  switch (paramSet) {
    case 'sha2-128s':
      return slh_dsa_sha2_128s
    case 'sha2-128f':
      return slh_dsa_sha2_128f
    case 'shake-128s':
      return slh_dsa_shake_128s
    case 'shake-128f':
      return slh_dsa_shake_128f
    case 'sha2-192s':
      return slh_dsa_sha2_192s
    case 'shake-192s':
      return slh_dsa_shake_192s
    case 'sha2-256s':
      return slh_dsa_sha2_256s
    case 'shake-256s':
      return slh_dsa_shake_256s
  }
}

function assertExactBytes(
  value: Hex | Uint8Array,
  expectedLen: number,
  label: string,
): { hex: Hex; bytes: Uint8Array } {
  let bytes: Uint8Array
  let hex: Hex
  if (value instanceof Uint8Array) {
    bytes = value
    hex = bytesToHex(value)
  } else if (typeof value === 'string' && HEX_BYTES_RE.test(value)) {
    hex = value.toLowerCase() as Hex
    bytes = hexToBytes(hex)
  } else {
    throw new Error(
      `SLH-DSA ${label} must be an even-length 0x-prefixed hex string or Uint8Array`,
    )
  }
  if (bytes.length !== expectedLen) {
    throw new Error(
      `Invalid SLH-DSA ${label} length: expected ${expectedLen} bytes, got ${bytes.length}`,
    )
  }
  return { hex, bytes }
}

/** Return the 1-byte verify selector (`0x01`..`0x08`) for an SLH-DSA parameter set. */
export function slhDsaVerifySelector(paramSet: SlhDsaParamSet): number {
  assertSlhDsaParamSet(paramSet)
  return SLH_DSA_PRECOMPILE_SELECTORS[paramSet]
}

/** Return the exact precompile verification gas cost for an SLH-DSA parameter set. */
export function slhDsaVerifyGas(paramSet: SlhDsaParamSet): bigint {
  assertSlhDsaParamSet(paramSet)
  return SLH_DSA_PRECOMPILE_GAS[paramSet]
}

/**
 * Encode raw calldata for the stateless SLH-DSA precompile (`0x...0301`):
 * `selector[1] || messageHash[32] || signature[sigLen] || publicKey[pkLen]`.
 */
export function encodeSlhDsaVerifyCalldata(
  paramSet: SlhDsaParamSet,
  messageHash: Hex,
  signature: Hex | Uint8Array,
  publicKey: Hex | Uint8Array,
): Hex {
  const selector = slhDsaVerifySelector(paramSet)
  if (typeof messageHash !== 'string' || !HEX_BYTES32_RE.test(messageHash)) {
    throw new Error('SLH-DSA messageHash must be a 32-byte hex string')
  }
  const sizes = SLH_DSA_KEY_SIZES[paramSet]
  const sig = assertExactBytes(
    signature,
    sizes.signature,
    `${paramSet} signature`,
  )
  const pk = assertExactBytes(
    publicKey,
    sizes.publicKey,
    `${paramSet} public key`,
  )
  return concat([
    numberToHex(selector, { size: 1 }),
    messageHash.toLowerCase() as Hex,
    sig.hex,
    pk.hex,
  ])
}

/**
 * Strictly decode the 32-byte ABI-encoded `uint256` boolean (`0` or `1`)
 * returned by the SLH-DSA verification precompile (`0x...0301`).
 */
export function decodeSlhDsaVerifyResult(data: Hex): boolean {
  if (typeof data !== 'string' || !HEX_BYTES32_RE.test(data)) {
    throw new Error(
      'Invalid SLH-DSA verify result: expected a 32-byte ABI-encoded uint256',
    )
  }
  const value = BigInt(data)
  if (value === 0n) return false
  if (value === 1n) return true
  throw new Error(
    `Invalid SLH-DSA verify result value: expected 0 or 1, got ${value}`,
  )
}

/** Generate a FIPS 205 SLH-DSA keypair (defaults to `sha2-128s`). */
export function generateSlhDsaKeyPair(
  paramSet: SlhDsaParamSet = 'sha2-128s',
  seed?: Hex | Uint8Array,
): SlhDsaKeyPair {
  const alg = sphincsForParamSet(paramSet)
  const seedBytes =
    seed === undefined
      ? undefined
      : assertExactBytes(
          seed,
          SLH_DSA_KEY_SIZES[paramSet].seed,
          `${paramSet} seed`,
        ).bytes
  const { publicKey, secretKey } = alg.keygen(seedBytes)
  return {
    paramSet,
    publicKey: bytesToHex(publicKey),
    secretKey: bytesToHex(secretKey),
  }
}

/** Sign a 32-byte digest with a raw FIPS 205 SLH-DSA secret key (empty context). */
export function signSlhDsaDigest(
  paramSet: SlhDsaParamSet,
  secretKey: Hex | Uint8Array,
  digest: Hex | Uint8Array,
): Hex {
  const alg = sphincsForParamSet(paramSet)
  const sk = assertExactBytes(
    secretKey,
    SLH_DSA_KEY_SIZES[paramSet].secretKey,
    `${paramSet} secret key`,
  ).bytes
  const msg = assertExactBytes(digest, 32, 'digest').bytes
  return bytesToHex(alg.sign(msg, sk))
}

/** Verify a raw FIPS 205 SLH-DSA signature over a 32-byte digest (empty context). */
export function verifySlhDsaSignature(
  paramSet: SlhDsaParamSet,
  publicKey: Hex | Uint8Array,
  digest: Hex | Uint8Array,
  signature: Hex | Uint8Array,
): boolean {
  const alg = sphincsForParamSet(paramSet)
  const pk = assertExactBytes(
    publicKey,
    SLH_DSA_KEY_SIZES[paramSet].publicKey,
    `${paramSet} public key`,
  ).bytes
  const sig = assertExactBytes(
    signature,
    SLH_DSA_KEY_SIZES[paramSet].signature,
    `${paramSet} signature`,
  ).bytes
  const msg = assertExactBytes(digest, 32, 'digest').bytes
  return alg.verify(sig, msg, pk)
}

/** Create a local {@link LocalSlhDsaSigner} from a raw FIPS 205 SLH-DSA secret key. */
export function createSlhDsaSigner(
  paramSet: SlhDsaParamSet,
  secretKey: Hex | Uint8Array,
): LocalSlhDsaSigner {
  const alg = sphincsForParamSet(paramSet)
  const sk = assertExactBytes(
    secretKey,
    SLH_DSA_KEY_SIZES[paramSet].secretKey,
    `${paramSet} secret key`,
  ).bytes
  const pk = alg.getPublicKey(sk)
  const publicKey = bytesToHex(pk)

  return {
    paramSet,
    publicKey,
    sign(digest: Hex): Hex {
      return bytesToHex(
        alg.sign(assertExactBytes(digest, 32, 'digest').bytes, sk),
      )
    },
    verify(digest: Hex, signature: Hex | Uint8Array): boolean {
      const sig = assertExactBytes(
        signature,
        SLH_DSA_KEY_SIZES[paramSet].signature,
        `${paramSet} signature`,
      ).bytes
      return alg.verify(sig, assertExactBytes(digest, 32, 'digest').bytes, pk)
    },
  }
}
