import { getAddress, keccak256, type Address, type Hex } from 'viem'

import { ML_DSA } from '../addresses.js'

/** EIP-2718 transaction type identifier for ML-DSA (FIPS 204) post-quantum transactions. */
export const ML_DSA_TX_TYPE_ID = 0x70 as const

/** Supported ML-DSA (FIPS 204) security levels. */
export const ML_DSA_LEVELS = [44, 65, 87] as const

/** Supported ML-DSA (FIPS 204) security level: 44, 65, or 87. */
export type MlDsaLevel = (typeof ML_DSA_LEVELS)[number]

/** ML-DSA-44 public key length in bytes. */
export const ML_DSA_44_PUBKEY_LEN = 1312
/** ML-DSA-65 public key length in bytes. */
export const ML_DSA_65_PUBKEY_LEN = 1952
/** ML-DSA-87 public key length in bytes. */
export const ML_DSA_87_PUBKEY_LEN = 2592

/** ML-DSA-44 signature length in bytes. */
export const ML_DSA_44_SIGNATURE_LEN = 2420
/** ML-DSA-65 signature length in bytes. */
export const ML_DSA_65_SIGNATURE_LEN = 3309
/** ML-DSA-87 signature length in bytes. */
export const ML_DSA_87_SIGNATURE_LEN = 4627

/** Canonical ML-DSA public key and signature lengths by security level. */
export const ML_DSA_KEY_SIZES = {
  44: {
    publicKey: ML_DSA_44_PUBKEY_LEN,
    signature: ML_DSA_44_SIGNATURE_LEN,
  },
  65: {
    publicKey: ML_DSA_65_PUBKEY_LEN,
    signature: ML_DSA_65_SIGNATURE_LEN,
  },
  87: {
    publicKey: ML_DSA_87_PUBKEY_LEN,
    signature: ML_DSA_87_SIGNATURE_LEN,
  },
} as const satisfies Record<
  MlDsaLevel,
  { readonly publicKey: number; readonly signature: number }
>

/** Canonical address of the stateful ML-DSA verification & key registry precompile. */
export const ML_DSA_PRECOMPILE_ADDRESS: Address = ML_DSA

/** 1-byte selector prefixes for the ML-DSA precompile (`0x...0300`). */
export const ML_DSA_PRECOMPILE_SELECTORS = {
  verify44: 0x01,
  verify65: 0x02,
  verify87: 0x03,
  registerKey: 0x04,
  getKey: 0x05,
  hasKey: 0x06,
  /** An account binds once; after that only `rotateHybridKey` changes its key. */
  bindHybridKey: 0x07,
  getHybridKey: 0x08,
  rotateHybridKey: 0x09,
  getHybridKeyRotations: 0x0a,
} as const

/** Domain separation prefix for `bindHybridKey` (`0x07`) Proof-of-Possession signatures (25 ASCII bytes). */
export const ML_DSA_HYBRID_KEY_BIND_DOMAIN =
  'DIESIS_HYBRID_KEY_BIND_V1' as const

/** Domain separation prefix for `rotateHybridKey` (`0x09`) signatures (24 ASCII bytes). */
export const ML_DSA_HYBRID_KEY_ROTATE_DOMAIN =
  'DIESIS_HYBRID_KEY_ROTATE' as const

/** Fixed gas schedule constants for the ML-DSA precompile (`0x...0300`). */
export const ML_DSA_PRECOMPILE_GAS = {
  verify44: 3_000n,
  verify65: 4_500n,
  verify87: 6_500n,
  registrySload: 2_100n,
  registrySstore: 20_000n,
  registerKeyBase: 40_000n,
  registerKeyPerByte: 625n,
  registerKeyMismatchRevert: 3_000n,
  getKey: 2_100n,
  hasKey: 3_000n,
} as const

const HEX_BYTES_RE = /^0x(?:[0-9a-fA-F]{2})*$/

const VALID_ML_DSA_PUBKEY_LENGTHS = new Set<number>([
  ML_DSA_44_PUBKEY_LEN,
  ML_DSA_65_PUBKEY_LEN,
  ML_DSA_87_PUBKEY_LEN,
])

/** Returns `true` when `value` is a supported ML-DSA security level (`44 | 65 | 87`). */
export function isMlDsaLevel(value: unknown): value is MlDsaLevel {
  return value === 44 || value === 65 || value === 87
}

/** Asserts that `level` is a supported ML-DSA security level (`44 | 65 | 87`). */
export function assertMlDsaLevel(level: unknown): asserts level is MlDsaLevel {
  if (!isMlDsaLevel(level)) {
    throw new Error(
      `Unsupported ML-DSA security level: ${String(level)} (expected 44, 65, or 87)`,
    )
  }
}

/** Returns the expected public key length in bytes for an ML-DSA security level, or `undefined` if unsupported. */
export function expectedMlDsaPubkeyLength(level: number): number | undefined {
  return isMlDsaLevel(level) ? ML_DSA_KEY_SIZES[level].publicKey : undefined
}

/** Returns the expected signature length in bytes for an ML-DSA security level, or `undefined` if unsupported. */
export function expectedMlDsaSignatureLength(
  level: number,
): number | undefined {
  return isMlDsaLevel(level) ? ML_DSA_KEY_SIZES[level].signature : undefined
}

/**
 * Derive the canonical 20-byte Ethereum address for a raw FIPS 204 ML-DSA
 * public key: `getAddress('0x' + keccak256(publicKey).slice(-40))` (last 20
 * bytes of `keccak256(raw_pubkey)`).
 *
 * When `level` is provided, the key must match the exact raw public key length
 * for that security level (`1312` for ML-DSA-44, `1952` for ML-DSA-65, `2592`
 * for ML-DSA-87). When omitted, any of those three raw FIPS 204 public key
 * lengths is accepted.
 */
export function deriveMlDsaAddress(
  publicKey: Hex | Uint8Array,
  level?: MlDsaLevel,
): Address {
  let byteLength: number
  if (typeof publicKey === 'string') {
    if (!HEX_BYTES_RE.test(publicKey)) {
      throw new Error(
        'ML-DSA public key must be an even-length 0x-prefixed hex string',
      )
    }
    byteLength = (publicKey.length - 2) / 2
  } else if (publicKey instanceof Uint8Array) {
    byteLength = publicKey.length
  } else {
    throw new Error('ML-DSA public key must be a hex string or Uint8Array')
  }

  if (level !== undefined) {
    assertMlDsaLevel(level)
    const expectedLength = expectedMlDsaPubkeyLength(level)!
    if (byteLength !== expectedLength) {
      throw new Error(
        `Invalid ML-DSA-${level} public key length: expected ${expectedLength} bytes, got ${byteLength}`,
      )
    }
  } else {
    if (byteLength === 0) {
      throw new Error('ML-DSA public key must not be empty')
    }
    if (!VALID_ML_DSA_PUBKEY_LENGTHS.has(byteLength)) {
      throw new Error(
        `Invalid ML-DSA public key length: expected ${ML_DSA_44_PUBKEY_LEN}, ${ML_DSA_65_PUBKEY_LEN}, or ${ML_DSA_87_PUBKEY_LEN} bytes (raw FIPS 204 public key), got ${byteLength}`,
      )
    }
  }

  return getAddress(`0x${keccak256(publicKey).slice(-40)}`)
}
