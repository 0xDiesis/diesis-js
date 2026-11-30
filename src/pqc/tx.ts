import {
  concat,
  fromRlp,
  getAddress,
  keccak256,
  toRlp,
  zeroAddress,
  type Address,
  type Chain,
  type Client,
  type Hash,
  type Hex,
  type Transport,
} from 'viem'

type RlpHexTree = Hex | RlpHexTree[]

import {
  assertMlDsaLevel,
  deriveMlDsaAddress,
  expectedMlDsaPubkeyLength,
  expectedMlDsaSignatureLength,
  ML_DSA_TX_TYPE_ID,
  type MlDsaLevel,
} from './constants.js'

const HEX_BYTES_RE = /^0x(?:[0-9a-fA-F]{2})*$/
const HEX_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/
const HEX_BYTES32_RE = /^0x[0-9a-fA-F]{64}$/

const ML_DSA_TX_TYPE_HEX: Hex = '0x70'

/** How an ML-DSA transaction supplies the public key needed for verification. */
export type MlDsaPublicKeyMode = 'inline' | 'cached'

/** EIP-2930 access list entry for a type `0x70` ML-DSA transaction. */
export interface MlDsaAccessListItem {
  address: Address
  storageKeys: readonly Hex[]
}

/** EIP-2930 access list for a type `0x70` ML-DSA transaction. */
export type MlDsaAccessList = readonly MlDsaAccessListItem[]

/**
 * The 12 signing fields of a canonical type `0x70` (`TxMlDsa`) transaction.
 *
 * Field order matches Rust `TxMlDsa::rlp_encode_signing_fields`:
 * `[chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value, input, accessList, sender, mlDsaLevel, pubkey]`.
 */
export interface MlDsaTransactionBase {
  chainId: bigint | number
  nonce: bigint | number
  maxPriorityFeePerGas: bigint
  maxFeePerGas: bigint
  gasLimit: bigint
  /** Destination address, or `null` / `undefined` for contract creation. */
  to?: Address | null
  value?: bigint
  input?: Hex
  accessList?: MlDsaAccessList
  /** Explicit sender address (ML-DSA signatures do not support key recovery). */
  sender: Address
  /** ML-DSA security level (`44`, `65`, or `87`). */
  mlDsaLevel: MlDsaLevel
  /** Full public key bytes for first-use registration, or `'0x'` / omitted for cached-key mode. */
  pubkey?: Hex
}

/** Input shape for encoding or hashing a signed type `0x70` ML-DSA transaction. */
export interface MlDsaTransactionInput extends MlDsaTransactionBase {
  mlDsaSignature: Hex
}

/** Canonical normalized/decoded type `0x70` (`TxMlDsa`) transaction. */
export interface MlDsaTransaction {
  type: typeof ML_DSA_TX_TYPE_ID
  chainId: bigint
  nonce: bigint
  maxPriorityFeePerGas: bigint
  maxFeePerGas: bigint
  gasLimit: bigint
  to: Address | null
  value: bigint
  input: Hex
  accessList: { address: Address; storageKeys: Hex[] }[]
  sender: Address
  mlDsaLevel: MlDsaLevel
  pubkey: Hex
  mlDsaSignature: Hex
}

/** Unsigned transaction input accepted by {@link signMlDsaTransaction}. */
export interface UnsignedMlDsaTransaction {
  chainId: bigint | number
  nonce: bigint | number
  maxPriorityFeePerGas: bigint
  maxFeePerGas: bigint
  gasLimit: bigint
  to?: Address | null
  value?: bigint
  input?: Hex
  accessList?: MlDsaAccessList
  /** Defaults to `deriveMlDsaAddress(signer.publicKey)`. If provided, must match. */
  sender?: Address
  /** Defaults to `signer.level`. If provided, must match. */
  mlDsaLevel?: MlDsaLevel
  /**
   * Defaults to `signer.publicKey` (inline mode) unless
   * `options.includePublicKey` is `false`. Pass `'0x'` for cached-key mode.
   */
  pubkey?: Hex
}

/** Pluggable ML-DSA signer interface compatible with any FIPS 204 library or enclave. */
export interface MlDsaSigner {
  level: MlDsaLevel
  publicKey: Hex
  sign: (digest: Hex) => Hex | Promise<Hex>
}

/** Options controlling public key inclusion when signing a type `0x70` transaction. */
export interface SignMlDsaTransactionOptions {
  /**
   * Include `signer.publicKey` inline when `unsignedTx.pubkey` is omitted.
   * Defaults to `true` (inline / first-use mode). Set to `false` for cached-key mode.
   */
  includePublicKey?: boolean
}

/** Result returned by {@link signMlDsaTransaction}. */
export interface SignedMlDsaTransaction {
  transaction: MlDsaTransaction
  serialized: Hex
  hash: Hash
  signatureHash: Hash
}

/** Validation options for encoding, decoding, and hashing helpers. */
export interface MlDsaValidationOptions {
  /**
   * Enforce stateless declared-sender checks (nonzero sender and inline
   * `deriveMlDsaAddress(pubkey) === sender`). Defaults to `true`.
   */
  validateSender?: boolean
}

/** Client shape accepted by {@link sendMlDsaTransaction}. */
export type MlDsaRawTransactionClient =
  | {
      sendRawTransaction: (params: {
        serializedTransaction: Hex
      }) => Promise<Hash>
    }
  | Pick<Client<Transport, Chain | undefined>, 'request'>

function assertHexBytes(value: unknown, fieldName: string): Hex {
  if (typeof value !== 'string' || !HEX_BYTES_RE.test(value)) {
    throw new Error(
      `ML-DSA ${fieldName} must be an even-length 0x-prefixed hex string`,
    )
  }
  return value.toLowerCase() as Hex
}

function assertAddress(value: unknown, fieldName: string): Address {
  if (typeof value !== 'string' || !HEX_ADDRESS_RE.test(value)) {
    throw new Error(`ML-DSA ${fieldName} must be a 20-byte hex address`)
  }
  return getAddress(value)
}

function assertBytes32(value: unknown, fieldName: string): Hex {
  if (typeof value !== 'string' || !HEX_BYTES32_RE.test(value)) {
    throw new Error(`ML-DSA ${fieldName} must be a 32-byte hex string`)
  }
  return value.toLowerCase() as Hex
}

function hexByteLength(hex: Hex): number {
  return (hex.length - 2) / 2
}

function normalizeUint(
  value: bigint | number,
  maxBytes: number,
  fieldName: string,
): bigint {
  let big: bigint
  if (typeof value === 'bigint') {
    big = value
  } else if (typeof value === 'number' && Number.isSafeInteger(value)) {
    big = BigInt(value)
  } else {
    throw new Error(`ML-DSA ${fieldName} must be a safe integer or bigint`)
  }
  if (big < 0n) {
    throw new Error(`ML-DSA ${fieldName} must be non-negative`)
  }
  const max = (1n << BigInt(maxBytes * 8)) - 1n
  if (big > max) {
    throw new Error(
      `ML-DSA ${fieldName} exceeds ${maxBytes}-byte unsigned integer limit`,
    )
  }
  return big
}

function encodeRlpUint(value: bigint): Hex {
  if (value === 0n) return '0x'
  const raw = value.toString(16)
  return `0x${raw.length % 2 === 0 ? raw : `0${raw}`}` as Hex
}

function decodeRlpUint(
  item: RlpHexTree,
  maxBytes: number,
  fieldName: string,
): bigint {
  if (typeof item !== 'string' || !HEX_BYTES_RE.test(item)) {
    throw new Error(`ML-DSA ${fieldName} must be an RLP byte string`)
  }
  if (item === '0x') return 0n
  const raw = item.slice(2)
  if (raw.length / 2 > maxBytes) {
    throw new Error(
      `ML-DSA ${fieldName} exceeds ${maxBytes}-byte unsigned integer limit`,
    )
  }
  if (raw.startsWith('00')) {
    throw new Error(
      `ML-DSA ${fieldName} must not have leading zero bytes in RLP`,
    )
  }
  return BigInt(item)
}

function normalizeAccessList(
  accessList: MlDsaAccessList | undefined,
): { address: Address; storageKeys: Hex[] }[] {
  if (accessList === undefined) return []
  if (!Array.isArray(accessList)) {
    throw new Error('ML-DSA accessList must be an array')
  }
  return accessList.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new Error(`ML-DSA accessList[${idx}] must be an object`)
    }
    const address = assertAddress(entry.address, `accessList[${idx}].address`)
    if (!Array.isArray(entry.storageKeys)) {
      throw new Error(`ML-DSA accessList[${idx}].storageKeys must be an array`)
    }
    const storageKeys = entry.storageKeys.map((key: Hex, keyIdx: number) =>
      assertBytes32(key, `accessList[${idx}].storageKeys[${keyIdx}]`),
    )
    return { address, storageKeys }
  })
}

function encodeAccessList(
  accessList: readonly { address: Address; storageKeys: readonly Hex[] }[],
): RlpHexTree[] {
  return accessList.map((entry) => [
    entry.address.toLowerCase() as Hex,
    entry.storageKeys.map((key) => key.toLowerCase() as Hex),
  ])
}

function decodeAccessList(
  item: RlpHexTree,
): { address: Address; storageKeys: Hex[] }[] {
  if (!Array.isArray(item)) {
    throw new Error('ML-DSA accessList must be an RLP list')
  }
  return item.map((entry, idx) => {
    if (!Array.isArray(entry) || entry.length !== 2) {
      throw new Error(
        `ML-DSA accessList[${idx}] must be a 2-element RLP list [address, storageKeys]`,
      )
    }
    const [rawAddress, rawKeys] = entry
    if (typeof rawAddress !== 'string' || !HEX_ADDRESS_RE.test(rawAddress)) {
      throw new Error(
        `ML-DSA accessList[${idx}].address must be a 20-byte RLP byte string`,
      )
    }
    if (!Array.isArray(rawKeys)) {
      throw new Error(
        `ML-DSA accessList[${idx}].storageKeys must be an RLP list`,
      )
    }
    const storageKeys = rawKeys.map((rawKey, keyIdx) => {
      if (typeof rawKey !== 'string' || !HEX_BYTES32_RE.test(rawKey)) {
        throw new Error(
          `ML-DSA accessList[${idx}].storageKeys[${keyIdx}] must be a 32-byte RLP byte string`,
        )
      }
      return rawKey.toLowerCase() as Hex
    })
    return { address: getAddress(rawAddress), storageKeys }
  })
}

/** Returns `'inline'` if the transaction carries a non-empty public key, or `'cached'` otherwise. */
export function mlDsaPublicKeyMode(tx: { pubkey?: Hex }): MlDsaPublicKeyMode {
  return tx.pubkey && tx.pubkey !== '0x' ? 'inline' : 'cached'
}

/**
 * Validate ML-DSA security level, public key length (empty or exact for level),
 * and optionally signature length (exact for level).
 */
export function validateMlDsaKeyMaterial(
  params: {
    mlDsaLevel: unknown
    pubkey?: Hex
    mlDsaSignature?: Hex
  },
  options?: { requireSignature?: boolean },
): void {
  assertMlDsaLevel(params.mlDsaLevel)
  const expectedPkLen = expectedMlDsaPubkeyLength(params.mlDsaLevel)!
  const expectedSigLen = expectedMlDsaSignatureLength(params.mlDsaLevel)!

  const pubkey =
    params.pubkey === undefined
      ? ('0x' as Hex)
      : assertHexBytes(params.pubkey, 'pubkey')
  const pkLen = hexByteLength(pubkey)
  if (pkLen !== 0 && pkLen !== expectedPkLen) {
    throw new Error(
      `Invalid ML-DSA-${params.mlDsaLevel} public key length: expected 0 or ${expectedPkLen} bytes, got ${pkLen}`,
    )
  }

  const requireSignature = options?.requireSignature ?? false
  if (requireSignature || params.mlDsaSignature !== undefined) {
    if (params.mlDsaSignature === undefined) {
      throw new Error('ML-DSA signature is required')
    }
    const signature = assertHexBytes(params.mlDsaSignature, 'mlDsaSignature')
    const sigLen = hexByteLength(signature)
    if (sigLen !== expectedSigLen) {
      throw new Error(
        `Invalid ML-DSA-${params.mlDsaLevel} signature length: expected ${expectedSigLen} bytes, got ${sigLen}`,
      )
    }
  }
}

/**
 * Perform stateless declared-sender validation mirroring Rust `TxMlDsa::declared_sender()`:
 * - checks key material shape (level, pubkey length, and signature length if required/present)
 * - rejects the zero address as `sender`
 * - when `pubkey` is inline (non-empty), enforces `deriveMlDsaAddress(pubkey) === sender`
 *
 * Returns the checksummed declared sender address. Passing this check does not
 * cryptographically verify the ML-DSA signature.
 */
export function validateMlDsaDeclaredSender(
  tx: {
    sender: Address
    mlDsaLevel: unknown
    pubkey?: Hex
    mlDsaSignature?: Hex
  },
  options?: { requireSignature?: boolean },
): Address {
  validateMlDsaKeyMaterial(tx, options)
  const sender = assertAddress(tx.sender, 'sender')
  if (sender === zeroAddress) {
    throw new Error('ML-DSA sender must not be the zero address')
  }
  const pubkey =
    tx.pubkey === undefined
      ? ('0x' as Hex)
      : assertHexBytes(tx.pubkey, 'pubkey')
  if (pubkey !== '0x') {
    const derived = deriveMlDsaAddress(pubkey)
    if (derived !== sender) {
      throw new Error(
        `ML-DSA inline public key derives ${derived}, which does not match declared sender ${sender}`,
      )
    }
  }
  return sender
}

interface NormalizedSigningFields {
  chainId: bigint
  nonce: bigint
  maxPriorityFeePerGas: bigint
  maxFeePerGas: bigint
  gasLimit: bigint
  to: Address | null
  value: bigint
  input: Hex
  accessList: { address: Address; storageKeys: Hex[] }[]
  sender: Address
  mlDsaLevel: MlDsaLevel
  pubkey: Hex
}

function normalizeSigningFields(
  tx: MlDsaTransactionBase,
  options?: MlDsaValidationOptions,
): NormalizedSigningFields {
  const validateSender = options?.validateSender ?? true
  const chainId = normalizeUint(tx.chainId, 8, 'chainId')
  const nonce = normalizeUint(tx.nonce, 8, 'nonce')
  const maxPriorityFeePerGas = normalizeUint(
    tx.maxPriorityFeePerGas,
    16,
    'maxPriorityFeePerGas',
  )
  const maxFeePerGas = normalizeUint(tx.maxFeePerGas, 16, 'maxFeePerGas')
  const gasLimit = normalizeUint(tx.gasLimit, 8, 'gasLimit')
  const to =
    tx.to === null || tx.to === undefined ? null : assertAddress(tx.to, 'to')
  const value = normalizeUint(tx.value ?? 0n, 32, 'value')
  const input =
    tx.input === undefined ? ('0x' as Hex) : assertHexBytes(tx.input, 'input')
  const accessList = normalizeAccessList(tx.accessList)
  const sender = assertAddress(tx.sender, 'sender')
  assertMlDsaLevel(tx.mlDsaLevel)
  const pubkey =
    tx.pubkey === undefined
      ? ('0x' as Hex)
      : assertHexBytes(tx.pubkey, 'pubkey')

  if (validateSender) {
    validateMlDsaDeclaredSender(
      { sender, mlDsaLevel: tx.mlDsaLevel, pubkey },
      { requireSignature: false },
    )
  } else {
    validateMlDsaKeyMaterial(
      { mlDsaLevel: tx.mlDsaLevel, pubkey },
      { requireSignature: false },
    )
  }

  return {
    chainId,
    nonce,
    maxPriorityFeePerGas,
    maxFeePerGas,
    gasLimit,
    to,
    value,
    input,
    accessList,
    sender,
    mlDsaLevel: tx.mlDsaLevel,
    pubkey,
  }
}

function signingFieldsToRlpItems(
  fields: NormalizedSigningFields,
): RlpHexTree[] {
  return [
    encodeRlpUint(fields.chainId),
    encodeRlpUint(fields.nonce),
    encodeRlpUint(fields.maxPriorityFeePerGas),
    encodeRlpUint(fields.maxFeePerGas),
    encodeRlpUint(fields.gasLimit),
    fields.to === null ? '0x' : (fields.to.toLowerCase() as Hex),
    encodeRlpUint(fields.value),
    fields.input,
    encodeAccessList(fields.accessList),
    fields.sender.toLowerCase() as Hex,
    encodeRlpUint(BigInt(fields.mlDsaLevel)),
    fields.pubkey,
  ]
}

/**
 * Encode the canonical signing payload for a type `0x70` transaction:
 * `0x70 || rlp_list([chainId, nonce, maxPriorityFeePerGas, maxFeePerGas, gasLimit, to, value, input, accessList, sender, mlDsaLevel, pubkey])`.
 */
export function encodeMlDsaSigningPayload(
  tx: MlDsaTransactionBase,
  options?: MlDsaValidationOptions,
): Hex {
  const fields = normalizeSigningFields(tx, options)
  return concat([ML_DSA_TX_TYPE_HEX, toRlp(signingFieldsToRlpItems(fields))])
}

/**
 * Compute the canonical signing digest for a type `0x70` (`TxMlDsa`) transaction:
 * `keccak256(0x70 || rlp_list(signing_fields))`.
 *
 * The inline public key bytes are included in the signed payload; `mlDsaSignature` is not.
 */
export function signatureHash(
  tx: MlDsaTransactionBase,
  options?: MlDsaValidationOptions,
): Hash {
  return keccak256(encodeMlDsaSigningPayload(tx, options))
}

/** Alias for {@link signatureHash}. */
export const mlDsaSignatureHash = signatureHash

/**
 * EIP-2718 encode a signed type `0x70` (`TxMlDsa`) transaction:
 * `0x70 || rlp_list([...signing_fields, mlDsaSignature])`.
 */
export function encodeMlDsaTransaction(
  tx: MlDsaTransactionInput,
  options?: MlDsaValidationOptions,
): Hex {
  const fields = normalizeSigningFields(tx, options)
  validateMlDsaKeyMaterial(
    {
      mlDsaLevel: fields.mlDsaLevel,
      pubkey: fields.pubkey,
      mlDsaSignature: tx.mlDsaSignature,
    },
    { requireSignature: true },
  )
  const signature = assertHexBytes(tx.mlDsaSignature, 'mlDsaSignature')
  return concat([
    ML_DSA_TX_TYPE_HEX,
    toRlp([...signingFieldsToRlpItems(fields), signature]),
  ])
}

/**
 * Decode an EIP-2718 serialized type `0x70` (`TxMlDsa`) transaction.
 *
 * Enforces the `0x70` type prefix, canonical RLP with exact payload length
 * (rejecting truncation and trailing bytes), exact 13-field layout, integer
 * bounds without leading zeros, ML-DSA key/signature lengths, and (by default)
 * nonzero sender + inline public key address binding.
 */
export function decodeMlDsaTransaction(
  rawHex: Hex,
  options?: MlDsaValidationOptions,
): MlDsaTransaction {
  const normalized = assertHexBytes(rawHex, 'serialized transaction')
  if (hexByteLength(normalized) < 2) {
    throw new Error('ML-DSA transaction payload is too short')
  }
  const typeByte = Number.parseInt(normalized.slice(2, 4), 16)
  if (typeByte !== ML_DSA_TX_TYPE_ID) {
    throw new Error(
      `Invalid ML-DSA transaction type byte: expected 0x70, got 0x${normalized.slice(2, 4)}`,
    )
  }

  const rlpBody = `0x${normalized.slice(4)}` as Hex
  let decoded: RlpHexTree
  try {
    decoded = fromRlp(rlpBody, 'hex') as RlpHexTree
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new Error(`Invalid ML-DSA transaction RLP: ${message}`, {
      cause: error,
    })
  }

  if (!Array.isArray(decoded)) {
    throw new Error('ML-DSA transaction RLP body must be an RLP list')
  }
  if (decoded.length !== 13) {
    throw new Error(
      `ML-DSA transaction RLP list must contain 13 fields, got ${decoded.length}`,
    )
  }

  const [
    rawChainId,
    rawNonce,
    rawMaxPriorityFeePerGas,
    rawMaxFeePerGas,
    rawGasLimit,
    rawTo,
    rawValue,
    rawInput,
    rawAccessList,
    rawSender,
    rawLevel,
    rawPubkey,
    rawSignature,
  ] = decoded

  const chainId = decodeRlpUint(rawChainId!, 8, 'chainId')
  const nonce = decodeRlpUint(rawNonce!, 8, 'nonce')
  const maxPriorityFeePerGas = decodeRlpUint(
    rawMaxPriorityFeePerGas!,
    16,
    'maxPriorityFeePerGas',
  )
  const maxFeePerGas = decodeRlpUint(rawMaxFeePerGas!, 16, 'maxFeePerGas')
  const gasLimit = decodeRlpUint(rawGasLimit!, 8, 'gasLimit')

  if (typeof rawTo !== 'string' || !HEX_BYTES_RE.test(rawTo)) {
    throw new Error('ML-DSA to must be an RLP byte string')
  }
  let to: Address | null
  if (rawTo === '0x') {
    to = null
  } else if (HEX_ADDRESS_RE.test(rawTo)) {
    to = getAddress(rawTo)
  } else {
    throw new Error(
      `ML-DSA to must be empty (contract creation) or 20 bytes, got ${hexByteLength(rawTo as Hex)} bytes`,
    )
  }

  const value = decodeRlpUint(rawValue!, 32, 'value')

  if (typeof rawInput !== 'string' || !HEX_BYTES_RE.test(rawInput)) {
    throw new Error('ML-DSA input must be an RLP byte string')
  }
  const input = rawInput.toLowerCase() as Hex

  const accessList = decodeAccessList(rawAccessList!)

  if (typeof rawSender !== 'string' || !HEX_ADDRESS_RE.test(rawSender)) {
    throw new Error('ML-DSA sender must be a 20-byte RLP byte string')
  }
  const sender = getAddress(rawSender)

  const levelNumber = Number(decodeRlpUint(rawLevel!, 1, 'mlDsaLevel'))
  assertMlDsaLevel(levelNumber)

  if (typeof rawPubkey !== 'string' || !HEX_BYTES_RE.test(rawPubkey)) {
    throw new Error('ML-DSA pubkey must be an RLP byte string')
  }
  const pubkey = rawPubkey.toLowerCase() as Hex

  if (typeof rawSignature !== 'string' || !HEX_BYTES_RE.test(rawSignature)) {
    throw new Error('ML-DSA signature must be an RLP byte string')
  }
  const mlDsaSignature = rawSignature.toLowerCase() as Hex

  const tx: MlDsaTransaction = {
    type: ML_DSA_TX_TYPE_ID,
    chainId,
    nonce,
    maxPriorityFeePerGas,
    maxFeePerGas,
    gasLimit,
    to,
    value,
    input,
    accessList,
    sender,
    mlDsaLevel: levelNumber,
    pubkey,
    mlDsaSignature,
  }

  const validateSender = options?.validateSender ?? true
  if (validateSender) {
    validateMlDsaDeclaredSender(tx, { requireSignature: true })
  } else {
    validateMlDsaKeyMaterial(tx, { requireSignature: true })
  }

  const canonical = concat([
    ML_DSA_TX_TYPE_HEX,
    toRlp([...signingFieldsToRlpItems(tx), tx.mlDsaSignature]),
  ])
  if (canonical.toLowerCase() !== normalized) {
    throw new Error('Invalid ML-DSA transaction RLP: non-canonical encoding')
  }

  return tx
}

/**
 * Compute the canonical transaction hash for a signed type `0x70` transaction:
 * `keccak256(encodeMlDsaTransaction(tx))`.
 */
export function hashMlDsaTransaction(
  tx: MlDsaTransactionInput | Hex,
  options?: MlDsaValidationOptions,
): Hash {
  if (typeof tx === 'string') {
    const decoded = decodeMlDsaTransaction(tx, options)
    return keccak256(encodeMlDsaTransaction(decoded, options))
  }
  return keccak256(encodeMlDsaTransaction(tx, options))
}

/**
 * Sign an unsigned type `0x70` ML-DSA transaction using a pluggable FIPS 204 signer.
 *
 * Derives `sender` from `signer.publicKey` when omitted, computes
 * `signatureHash(tx)`, invokes `signer.sign(digest)`, validates the returned
 * signature length, and returns the normalized transaction, EIP-2718 bytes,
 * transaction hash, and signing digest.
 */
export async function signMlDsaTransaction(
  unsignedTx: UnsignedMlDsaTransaction,
  signer: MlDsaSigner,
  options?: SignMlDsaTransactionOptions,
): Promise<SignedMlDsaTransaction> {
  assertMlDsaLevel(signer.level)
  const signerPubkey = assertHexBytes(signer.publicKey, 'signer.publicKey')
  const expectedPkLen = expectedMlDsaPubkeyLength(signer.level)!
  if (hexByteLength(signerPubkey) !== expectedPkLen) {
    throw new Error(
      `Invalid ML-DSA-${signer.level} signer public key length: expected ${expectedPkLen} bytes, got ${hexByteLength(signerPubkey)}`,
    )
  }

  const derivedSender = deriveMlDsaAddress(signerPubkey)
  if (unsignedTx.sender !== undefined) {
    const declaredSender = assertAddress(unsignedTx.sender, 'sender')
    if (declaredSender !== derivedSender) {
      throw new Error(
        `ML-DSA unsigned transaction sender ${declaredSender} does not match signer address ${derivedSender}`,
      )
    }
  }
  if (
    unsignedTx.mlDsaLevel !== undefined &&
    unsignedTx.mlDsaLevel !== signer.level
  ) {
    throw new Error(
      `ML-DSA unsigned transaction level ${unsignedTx.mlDsaLevel} does not match signer level ${signer.level}`,
    )
  }

  let pubkey: Hex
  if (unsignedTx.pubkey !== undefined) {
    const providedPubkey = assertHexBytes(unsignedTx.pubkey, 'pubkey')
    if (providedPubkey !== '0x' && providedPubkey !== signerPubkey) {
      throw new Error(
        'ML-DSA unsigned transaction pubkey does not match signer.publicKey',
      )
    }
    pubkey = providedPubkey
  } else {
    pubkey = options?.includePublicKey === false ? '0x' : signerPubkey
  }

  const fields = normalizeSigningFields({
    chainId: unsignedTx.chainId,
    nonce: unsignedTx.nonce,
    maxPriorityFeePerGas: unsignedTx.maxPriorityFeePerGas,
    maxFeePerGas: unsignedTx.maxFeePerGas,
    gasLimit: unsignedTx.gasLimit,
    to: unsignedTx.to,
    value: unsignedTx.value,
    input: unsignedTx.input,
    accessList: unsignedTx.accessList,
    sender: derivedSender,
    mlDsaLevel: signer.level,
    pubkey,
  })

  const digest = keccak256(
    concat([ML_DSA_TX_TYPE_HEX, toRlp(signingFieldsToRlpItems(fields))]),
  )
  const rawSignature = await signer.sign(digest)
  const mlDsaSignature = assertHexBytes(rawSignature, 'mlDsaSignature')
  const expectedSigLen = expectedMlDsaSignatureLength(signer.level)!
  if (hexByteLength(mlDsaSignature) !== expectedSigLen) {
    throw new Error(
      `Invalid ML-DSA-${signer.level} signature length returned by signer: expected ${expectedSigLen} bytes, got ${hexByteLength(mlDsaSignature)}`,
    )
  }

  const transaction: MlDsaTransaction = {
    type: ML_DSA_TX_TYPE_ID,
    ...fields,
    mlDsaSignature,
  }
  const serialized = encodeMlDsaTransaction(transaction)
  const hash = keccak256(serialized)

  return {
    transaction,
    serialized,
    hash,
    signatureHash: digest,
  }
}

function isSignedMlDsaTransaction(
  value: unknown,
): value is SignedMlDsaTransaction {
  return (
    typeof value === 'object' &&
    value !== null &&
    'serialized' in value &&
    typeof (value as SignedMlDsaTransaction).serialized === 'string' &&
    'transaction' in value
  )
}

/**
 * Submit a signed (or sign-and-submit an unsigned) type `0x70` ML-DSA
 * transaction via a viem client's `sendRawTransaction` / `eth_sendRawTransaction`.
 */
export async function sendMlDsaTransaction(
  client: MlDsaRawTransactionClient,
  transaction: Hex | SignedMlDsaTransaction | MlDsaTransactionInput,
): Promise<Hash>
export async function sendMlDsaTransaction(
  client: MlDsaRawTransactionClient,
  unsignedTx: UnsignedMlDsaTransaction,
  signer: MlDsaSigner,
  options?: SignMlDsaTransactionOptions,
): Promise<Hash>
export async function sendMlDsaTransaction(
  client: MlDsaRawTransactionClient,
  transactionOrUnsigned:
    | Hex
    | SignedMlDsaTransaction
    | MlDsaTransactionInput
    | UnsignedMlDsaTransaction,
  signer?: MlDsaSigner,
  options?: SignMlDsaTransactionOptions,
): Promise<Hash> {
  let serializedTransaction: Hex
  if (signer !== undefined) {
    const signed = await signMlDsaTransaction(
      transactionOrUnsigned as UnsignedMlDsaTransaction,
      signer,
      options,
    )
    serializedTransaction = signed.serialized
  } else if (typeof transactionOrUnsigned === 'string') {
    // Validate canonical type 0x70 encoding & sender binding before broadcast.
    decodeMlDsaTransaction(transactionOrUnsigned)
    serializedTransaction = transactionOrUnsigned.toLowerCase() as Hex
  } else if (isSignedMlDsaTransaction(transactionOrUnsigned)) {
    decodeMlDsaTransaction(transactionOrUnsigned.serialized)
    serializedTransaction = transactionOrUnsigned.serialized
  } else {
    serializedTransaction = encodeMlDsaTransaction(
      transactionOrUnsigned as MlDsaTransactionInput,
    )
  }

  if (
    'sendRawTransaction' in client &&
    typeof client.sendRawTransaction === 'function'
  ) {
    return client.sendRawTransaction({ serializedTransaction })
  }

  return (
    client as Pick<Client<Transport, Chain | undefined>, 'request'>
  ).request({
    method: 'eth_sendRawTransaction',
    params: [serializedTransaction],
  })
}
