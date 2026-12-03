import {
  bytesToHex,
  concat,
  getAddress,
  isAddress,
  keccak256,
  numberToHex,
  stringToBytes,
  toBytes,
  type Address,
  type Hex,
} from 'viem'

import {
  assertMlDsaLevel,
  expectedMlDsaPubkeyLength,
  expectedMlDsaSignatureLength,
  isMlDsaLevel,
  ML_DSA_HYBRID_KEY_BIND_DOMAIN,
  ML_DSA_HYBRID_KEY_ROTATE_DOMAIN,
  ML_DSA_KEY_SIZES,
  ML_DSA_PRECOMPILE_GAS,
  ML_DSA_PRECOMPILE_SELECTORS,
  type MlDsaLevel,
} from './constants.js'

const HEX_BYTES_RE = /^0x(?:[0-9a-fA-F]{2})*$/
const HEX_BYTES32_RE = /^0x[0-9a-fA-F]{64}$/
const MAX_UINT64 = 0xffffffffffffffffn

/** Decoded result of the ML-DSA precompile `getKey` (`0x05`) and `getHybridKey` (`0x08`) calls. */
export type MlDsaGetKeyResult =
  | {
      registered: false
      level: 0
      publicKey: '0x'
    }
  | {
      registered: true
      level: MlDsaLevel
      publicKey: Hex
    }

function assertHexBytes(value: unknown, name: string): Hex {
  if (typeof value !== 'string' || !HEX_BYTES_RE.test(value)) {
    throw new Error(
      `ML-DSA ${name} must be an even-length 0x-prefixed hex string`,
    )
  }
  return value.toLowerCase() as Hex
}

function assertExactBytes(
  value: unknown,
  expectedLen: number,
  name: string,
): Hex {
  const hex = assertHexBytes(value, name)
  const actualLen = (hex.length - 2) / 2
  if (actualLen !== expectedLen) {
    throw new Error(
      `Invalid ML-DSA ${name} length: expected ${expectedLen} bytes, got ${actualLen}`,
    )
  }
  return hex
}

function assertExactBytesInput(
  value: unknown,
  expectedLen: number,
  name: string,
): Hex {
  if (value instanceof Uint8Array) {
    if (value.length !== expectedLen) {
      throw new Error(
        `Invalid ML-DSA ${name} length: expected ${expectedLen} bytes, got ${value.length}`,
      )
    }
    return bytesToHex(value)
  }
  if (typeof value !== 'string' || !HEX_BYTES_RE.test(value)) {
    throw new Error(
      `ML-DSA ${name} must be an even-length 0x-prefixed hex string or Uint8Array`,
    )
  }
  const hex = value.toLowerCase() as Hex
  const actualLen = (hex.length - 2) / 2
  if (actualLen !== expectedLen) {
    throw new Error(
      `Invalid ML-DSA ${name} length: expected ${expectedLen} bytes, got ${actualLen}`,
    )
  }
  return hex
}

function assertAddress(value: unknown, name: string): Address {
  if (typeof value !== 'string' || !isAddress(value, { strict: false })) {
    throw new Error(`ML-DSA ${name} must be a 20-byte hex address`)
  }
  return getAddress(value)
}

function assertUint64(value: number | bigint, name: string): bigint {
  let big: bigint
  if (typeof value === 'bigint') {
    big = value
  } else if (typeof value === 'number' && Number.isSafeInteger(value)) {
    big = BigInt(value)
  } else {
    throw new Error(`ML-DSA ${name} must be a safe integer or bigint`)
  }
  if (big < 0n || big > MAX_UINT64) {
    throw new Error(
      `ML-DSA ${name} must be a uint64 (0 <= ${name} <= 0xffffffffffffffff)`,
    )
  }
  return big
}

/** Return the 1-byte verify selector (`0x01` / `0x02` / `0x03`) for an ML-DSA security level. */
export function mlDsaVerifySelector(level: MlDsaLevel): 0x01 | 0x02 | 0x03 {
  assertMlDsaLevel(level)
  switch (level) {
    case 44:
      return ML_DSA_PRECOMPILE_SELECTORS.verify44
    case 65:
      return ML_DSA_PRECOMPILE_SELECTORS.verify65
    case 87:
      return ML_DSA_PRECOMPILE_SELECTORS.verify87
  }
}

/** Compute the exact precompile gas cost for signature verification at the given ML-DSA security level. */
export function mlDsaVerifyGas(level: MlDsaLevel): bigint {
  assertMlDsaLevel(level)
  switch (level) {
    case 44:
      return ML_DSA_PRECOMPILE_GAS.verify44
    case 65:
      return ML_DSA_PRECOMPILE_GAS.verify65
    case 87:
      return ML_DSA_PRECOMPILE_GAS.verify87
  }
}

/** Compute the exact precompile gas cost for `registerKey` at the given ML-DSA security level. */
export function mlDsaRegisterKeyGas(level: MlDsaLevel): bigint {
  assertMlDsaLevel(level)
  const pkLen = BigInt(expectedMlDsaPubkeyLength(level)!)
  return (
    ML_DSA_PRECOMPILE_GAS.registerKeyBase +
    ML_DSA_PRECOMPILE_GAS.registerKeyPerByte * pkLen
  )
}

/**
 * Compute the exact precompile gas cost for `bindHybridKey` (`0x07`) at the
 * given ML-DSA security level: `mlDsaVerifyGas(level) + mlDsaRegisterKeyGas(level)`.
 */
export function mlDsaBindHybridKeyGas(level: MlDsaLevel): bigint {
  return mlDsaVerifyGas(level) + mlDsaRegisterKeyGas(level)
}

/**
 * Compute the exact precompile gas cost for `rotateHybridKey` (`0x09`) from a
 * bound key of `currentLevel` to a new key of `newLevel`: both verifications,
 * reading the bound key, the larger key's write, and the rotation count's read
 * and write.
 */
export function mlDsaRotateHybridKeyGas(
  currentLevel: MlDsaLevel,
  newLevel: MlDsaLevel,
): bigint {
  const currentWrite = mlDsaRegisterKeyGas(currentLevel)
  const newWrite = mlDsaRegisterKeyGas(newLevel)
  return (
    mlDsaGetKeyGas(currentLevel) +
    ML_DSA_PRECOMPILE_GAS.registrySload +
    mlDsaVerifyGas(currentLevel) +
    mlDsaVerifyGas(newLevel) +
    (currentWrite > newWrite ? currentWrite : newWrite) +
    ML_DSA_PRECOMPILE_GAS.registrySstore
  )
}

/**
 * Compute the exact precompile gas cost for a non-empty `getKey` (`0x05`) or
 * `getHybridKey` (`0x08`) lookup at the given ML-DSA security level:
 * `(2 + pkLen / 32) * registrySload`.
 *
 * Empty lookups (unregistered accounts) cost `ML_DSA_PRECOMPILE_GAS.getKey`
 * (`2_100n`, 1 cold SLOAD).
 */
export function mlDsaGetKeyGas(level: MlDsaLevel): bigint {
  assertMlDsaLevel(level)
  return (
    (2n + BigInt(ML_DSA_KEY_SIZES[level].publicKey) / 32n) *
    ML_DSA_PRECOMPILE_GAS.registrySload
  )
}

/**
 * Compute the domain-separated Proof-of-Possession digest signed by the ML-DSA
 * key in `bindHybridKey` (`0x07`):
 * `keccak256("DIESIS_HYBRID_KEY_BIND_V1" || uint64_be(chainId) || caller[20])`
 * (53-byte preimage).
 */
export function hybridKeyBindDigest(
  chainId: number | bigint,
  caller: Address,
): Hex {
  const normalizedChainId = assertUint64(chainId, 'chainId')
  const normalizedCaller = assertAddress(caller, 'caller')
  return keccak256(
    concat([
      stringToBytes(ML_DSA_HYBRID_KEY_BIND_DOMAIN),
      toBytes(normalizedChainId, { size: 8 }),
      toBytes(normalizedCaller),
    ]),
  )
}

/**
 * Encode raw calldata for the ML-DSA precompile (`0x...0300`) verification selectors:
 * - level 44 -> `0x01 || messageHash[32] || signature[2420] || publicKey[1312]` (3765 bytes)
 * - level 65 -> `0x02 || messageHash[32] || signature[3309] || publicKey[1952]` (5294 bytes)
 * - level 87 -> `0x03 || messageHash[32] || signature[4627] || publicKey[2592]` (7252 bytes)
 */
export function encodeMlDsaVerifyCalldata(
  level: MlDsaLevel,
  messageHash: Hex,
  signature: Hex,
  publicKey: Hex,
): Hex {
  const selector = mlDsaVerifySelector(level)
  if (typeof messageHash !== 'string' || !HEX_BYTES32_RE.test(messageHash)) {
    throw new Error('ML-DSA messageHash must be a 32-byte hex string')
  }
  const sigHex = assertExactBytes(
    signature,
    expectedMlDsaSignatureLength(level)!,
    `ML-DSA-${level} signature`,
  )
  const pkHex = assertExactBytes(
    publicKey,
    expectedMlDsaPubkeyLength(level)!,
    `ML-DSA-${level} public key`,
  )
  return concat([
    numberToHex(selector, { size: 1 }),
    messageHash.toLowerCase() as Hex,
    sigHex,
    pkHex,
  ])
}

/**
 * Decode the 32-byte ABI-encoded `uint256` boolean result returned by
 * `verify44` (`0x01`), `verify65` (`0x02`), or `verify87` (`0x03`).
 */
export function decodeMlDsaVerifyResult(data: Hex): boolean {
  return decodeUint256Bool(data, 'verify')
}

/**
 * Encode raw calldata for the ML-DSA precompile `registerKey` (`0x04`) selector:
 * `0x04 || level[1] || publicKey[pkLen]`.
 *
 * The precompile requires `msg.sender === deriveMlDsaAddress(publicKey)`.
 */
export function encodeMlDsaRegisterKeyCalldata(
  level: MlDsaLevel,
  publicKey: Hex,
): Hex {
  assertMlDsaLevel(level)
  const pkHex = assertExactBytes(
    publicKey,
    expectedMlDsaPubkeyLength(level)!,
    `ML-DSA-${level} public key`,
  )
  return concat([
    numberToHex(ML_DSA_PRECOMPILE_SELECTORS.registerKey, { size: 1 }),
    numberToHex(level, { size: 1 }),
    pkHex,
  ])
}

/**
 * Encode raw calldata for the ML-DSA precompile `getKey` (`0x05`) selector:
 * `0x05 || account[20]` (21 bytes).
 */
export function encodeMlDsaGetKeyCalldata(account: Address): Hex {
  const normalized = assertAddress(account, 'account')
  return concat([
    numberToHex(ML_DSA_PRECOMPILE_SELECTORS.getKey, { size: 1 }),
    normalized.toLowerCase() as Hex,
  ])
}

/**
 * Decode the ABI-encoded `(uint8 level, bytes pubkey)` return payload of the
 * ML-DSA precompile `getKey` (`0x05`) or `getHybridKey` (`0x08`) selector.
 *
 * Canonical layout from `crates/evm/src/precompiles/ml_dsa.rs`:
 * - Word 0: `level` (`uint256`: `0` when unregistered, or `44` / `65` / `87`)
 * - Word 1: offset to dynamic `bytes` (`64`)
 * - Word 2: `pubkey.length` (`0` when unregistered, or exact level key length)
 * - Words 3+: `pubkey` bytes, zero-padded to a 32-byte boundary
 */
export function decodeMlDsaGetKeyResult(data: Hex): MlDsaGetKeyResult {
  const hex = assertHexBytes(data, 'getKey result')
  const byteLen = (hex.length - 2) / 2
  if (byteLen < 96 || byteLen % 32 !== 0) {
    throw new Error(
      `Invalid ML-DSA getKey result length: expected a 32-byte-aligned payload of at least 96 bytes, got ${byteLen}`,
    )
  }

  const raw = hex.slice(2)
  const levelWord = BigInt(`0x${raw.slice(0, 64)}`)
  const offsetWord = BigInt(`0x${raw.slice(64, 128)}`)
  const lengthWord = BigInt(`0x${raw.slice(128, 192)}`)

  if (offsetWord !== 64n) {
    throw new Error(
      `Invalid ML-DSA getKey result offset: expected 64, got ${offsetWord}`,
    )
  }

  if (levelWord === 0n) {
    if (lengthWord !== 0n || byteLen !== 96) {
      throw new Error(
        `Invalid empty ML-DSA getKey result: expected length 0 and 96 total bytes, got length ${lengthWord} and ${byteLen} bytes`,
      )
    }
    return {
      registered: false,
      level: 0,
      publicKey: '0x',
    }
  }

  if (levelWord > 255n || !isMlDsaLevel(Number(levelWord))) {
    throw new Error(
      `Invalid ML-DSA getKey result level: ${levelWord} (expected 0, 44, 65, or 87)`,
    )
  }

  const level = Number(levelWord) as MlDsaLevel
  const expectedPkLen = expectedMlDsaPubkeyLength(level)!
  if (lengthWord !== BigInt(expectedPkLen)) {
    throw new Error(
      `Invalid ML-DSA-${level} getKey pubkey length: expected ${expectedPkLen}, got ${lengthWord}`,
    )
  }

  const paddedLen = Math.ceil(expectedPkLen / 32) * 32
  const expectedTotalLen = 96 + paddedLen
  if (byteLen !== expectedTotalLen) {
    throw new Error(
      `Invalid ML-DSA-${level} getKey result byte length: expected ${expectedTotalLen}, got ${byteLen}`,
    )
  }

  const dataEndHex = 192 + expectedPkLen * 2
  const paddingHex = raw.slice(dataEndHex)
  if (paddingHex.length > 0 && !/^0+$/.test(paddingHex)) {
    throw new Error('Invalid ML-DSA getKey result: non-zero trailing padding')
  }

  return {
    registered: true,
    level,
    publicKey: `0x${raw.slice(192, dataEndHex)}` as Hex,
  }
}

/**
 * Encode raw calldata for the ML-DSA precompile `hasKey` (`0x06`) selector:
 * `0x06 || account[20]` (21 bytes).
 */
export function encodeMlDsaHasKeyCalldata(account: Address): Hex {
  const normalized = assertAddress(account, 'account')
  return concat([
    numberToHex(ML_DSA_PRECOMPILE_SELECTORS.hasKey, { size: 1 }),
    normalized.toLowerCase() as Hex,
  ])
}

/**
 * Decode the 32-byte ABI-encoded `uint256` boolean result returned by `hasKey` (`0x06`).
 */
export function decodeMlDsaHasKeyResult(data: Hex): boolean {
  return decodeUint256Bool(data, 'hasKey')
}

/**
 * Encode raw calldata for the ML-DSA precompile `bindHybridKey` (`0x07`) selector:
 * `0x07 || level[1] || publicKey[pkLen] || signature[sigLen]`.
 *
 * The precompile verifies `signature` over {@link hybridKeyBindDigest}`(chainId, msg.sender)`
 * and stores the bound key in isolated hybrid storage slot 1.
 */
export function encodeMlDsaBindHybridKeyCalldata(
  level: MlDsaLevel,
  publicKey: Hex | Uint8Array,
  signature: Hex | Uint8Array,
): Hex {
  assertMlDsaLevel(level)
  const pkHex = assertExactBytesInput(
    publicKey,
    expectedMlDsaPubkeyLength(level)!,
    `ML-DSA-${level} public key`,
  )
  const sigHex = assertExactBytesInput(
    signature,
    expectedMlDsaSignatureLength(level)!,
    `ML-DSA-${level} signature`,
  )
  return concat([
    numberToHex(ML_DSA_PRECOMPILE_SELECTORS.bindHybridKey, { size: 1 }),
    numberToHex(level, { size: 1 }),
    pkHex,
    sigHex,
  ])
}

/**
 * Encode raw calldata for the ML-DSA precompile `getHybridKey` (`0x08`) selector:
 * `0x08 || account[20]` (21 bytes).
 *
 * The ABI-encoded `(uint8 level, bytes pubkey)` return payload matches `getKey`
 * (`0x05`) and can be decoded with {@link decodeMlDsaGetKeyResult}.
 */
export function encodeMlDsaGetHybridKeyCalldata(account: Address): Hex {
  const normalized = assertAddress(account, 'account')
  return concat([
    numberToHex(ML_DSA_PRECOMPILE_SELECTORS.getHybridKey, { size: 1 }),
    normalized.toLowerCase() as Hex,
  ])
}

/** The key change that the bound key and the new key both sign in `rotateHybridKey` (`0x09`). */
export interface HybridKeyRotation {
  chainId: number | bigint
  /** Account whose bound key changes; it must send the call. */
  caller: Address
  /** The account's count from `getHybridKeyRotations` (`0x0a`) before this rotation. */
  rotations: number | bigint
  /** The key bound now, as `getHybridKey` (`0x08`) returns it. */
  currentPublicKey: Hex | Uint8Array
  newLevel: MlDsaLevel
  newPublicKey: Hex | Uint8Array
}

/**
 * Compute the digest that the bound key and the new key both sign in
 * `rotateHybridKey` (`0x09`):
 * `keccak256("DIESIS_HYBRID_KEY_ROTATE" || uint64_be(chainId) || caller[20] ||
 * uint64_be(rotations) || keccak256(currentPublicKey) || newLevel[1] ||
 * keccak256(newPublicKey))`.
 */
export function hybridKeyRotationDigest(rotation: HybridKeyRotation): Hex {
  const { newLevel } = rotation
  assertMlDsaLevel(newLevel)
  const current = rotation.currentPublicKey
  const currentHex =
    current instanceof Uint8Array ? bytesToHex(current) : current
  const currentLen = (currentHex.length - 2) / 2
  if (
    !HEX_BYTES_RE.test(currentHex) ||
    !Object.values(ML_DSA_KEY_SIZES).some(
      (size) => size.publicKey === currentLen,
    )
  ) {
    throw new Error('ML-DSA currentPublicKey is not an ML-DSA public key')
  }
  return keccak256(
    concat([
      stringToBytes(ML_DSA_HYBRID_KEY_ROTATE_DOMAIN),
      toBytes(assertUint64(rotation.chainId, 'chainId'), { size: 8 }),
      toBytes(assertAddress(rotation.caller, 'caller')),
      toBytes(assertUint64(rotation.rotations, 'rotations'), { size: 8 }),
      toBytes(keccak256(currentHex)),
      new Uint8Array([newLevel]),
      toBytes(
        keccak256(
          assertExactBytesInput(
            rotation.newPublicKey,
            expectedMlDsaPubkeyLength(newLevel)!,
            `ML-DSA-${newLevel} public key`,
          ),
        ),
      ),
    ]),
  )
}

/**
 * Encode raw calldata for the ML-DSA precompile `rotateHybridKey` (`0x09`) selector:
 * `0x09 || newLevel[1] || newPublicKey[pkLen] || newSignature[sigLen] || approval`.
 *
 * The new key and the bound key both sign {@link hybridKeyRotationDigest}; `approval` is the
 * bound key's signature. The call returns the account's new rotation count as a `uint256`.
 */
export function encodeMlDsaRotateHybridKeyCalldata(
  newLevel: MlDsaLevel,
  newPublicKey: Hex | Uint8Array,
  newSignature: Hex | Uint8Array,
  currentLevel: MlDsaLevel,
  approval: Hex | Uint8Array,
): Hex {
  assertMlDsaLevel(newLevel)
  assertMlDsaLevel(currentLevel)
  return concat([
    numberToHex(ML_DSA_PRECOMPILE_SELECTORS.rotateHybridKey, { size: 1 }),
    numberToHex(newLevel, { size: 1 }),
    assertExactBytesInput(
      newPublicKey,
      expectedMlDsaPubkeyLength(newLevel)!,
      `ML-DSA-${newLevel} public key`,
    ),
    assertExactBytesInput(
      newSignature,
      expectedMlDsaSignatureLength(newLevel)!,
      `ML-DSA-${newLevel} signature`,
    ),
    assertExactBytesInput(
      approval,
      expectedMlDsaSignatureLength(currentLevel)!,
      `ML-DSA-${currentLevel} approval`,
    ),
  ])
}

/**
 * Encode raw calldata for the ML-DSA precompile `getHybridKeyRotations` (`0x0a`) selector:
 * `0x0a || account[20]` (21 bytes). It returns the count as a `uint256`.
 */
export function encodeMlDsaGetHybridKeyRotationsCalldata(
  account: Address,
): Hex {
  return concat([
    numberToHex(ML_DSA_PRECOMPILE_SELECTORS.getHybridKeyRotations, { size: 1 }),
    assertAddress(account, 'account').toLowerCase() as Hex,
  ])
}

function decodeUint256Bool(data: Hex, label: string): boolean {
  if (typeof data !== 'string' || !HEX_BYTES32_RE.test(data)) {
    throw new Error(
      `Invalid ML-DSA ${label} result: expected a 32-byte ABI-encoded uint256`,
    )
  }
  const value = BigInt(data)
  if (value === 0n) return false
  if (value === 1n) return true
  throw new Error(
    `Invalid ML-DSA ${label} result value: expected 0 or 1, got ${value}`,
  )
}
