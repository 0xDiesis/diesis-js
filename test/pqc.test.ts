import {
  concat,
  getAddress,
  keccak256,
  numberToHex,
  pad,
  toRlp,
  zeroAddress,
  type Address,
  type Hash,
  type Hex,
} from 'viem'
import { describe, expect, it, vi } from 'vitest'

import * as rootExports from '../src/index.js'
import * as pqc from '../src/pqc/index.js'
import {
  assertMlDsaLevel,
  decodeMlDsaGetKeyResult,
  decodeMlDsaHasKeyResult,
  decodeMlDsaTransaction,
  decodeMlDsaVerifyResult,
  deriveMlDsaAddress,
  encodeMlDsaBindHybridKeyCalldata,
  encodeMlDsaGetHybridKeyCalldata,
  encodeMlDsaGetHybridKeyRotationsCalldata,
  encodeMlDsaGetKeyCalldata,
  encodeMlDsaHasKeyCalldata,
  encodeMlDsaRegisterKeyCalldata,
  encodeMlDsaRotateHybridKeyCalldata,
  encodeMlDsaSigningPayload,
  encodeMlDsaTransaction,
  encodeMlDsaVerifyCalldata,
  expectedMlDsaPubkeyLength,
  expectedMlDsaSignatureLength,
  hashMlDsaTransaction,
  hybridKeyBindDigest,
  hybridKeyRotationDigest,
  isMlDsaLevel,
  ML_DSA_44_PUBKEY_LEN,
  ML_DSA_44_SIGNATURE_LEN,
  ML_DSA_65_PUBKEY_LEN,
  ML_DSA_65_SIGNATURE_LEN,
  ML_DSA_87_PUBKEY_LEN,
  ML_DSA_87_SIGNATURE_LEN,
  ML_DSA_HYBRID_KEY_BIND_DOMAIN,
  ML_DSA_KEY_SIZES,
  ML_DSA_LEVELS,
  ML_DSA_PRECOMPILE_ADDRESS,
  ML_DSA_PRECOMPILE_GAS,
  ML_DSA_PRECOMPILE_SELECTORS,
  ML_DSA_TX_TYPE_ID,
  mlDsaBindHybridKeyGas,
  mlDsaGetKeyGas,
  mlDsaPublicKeyMode,
  mlDsaRegisterKeyGas,
  mlDsaRotateHybridKeyGas,
  mlDsaSignatureHash,
  mlDsaVerifyGas,
  mlDsaVerifySelector,
  sendMlDsaTransaction,
  signatureHash,
  signMlDsaTransaction,
  validateMlDsaDeclaredSender,
  validateMlDsaKeyMaterial,
  type MlDsaLevel,
  type MlDsaSigner,
  type MlDsaTransactionInput,
} from '../src/pqc/index.js'

const repeatByte = (byteHex: string, count: number): Hex =>
  `0x${byteHex.repeat(count)}` as Hex

const byteLen = (hex: Hex): number => (hex.length - 2) / 2

function abiEncodeGetKey(level: number, pubkey: Hex): Hex {
  const pkRaw = pubkey.slice(2)
  const pkByteLen = pkRaw.length / 2
  const paddedByteLen = Math.ceil(pkByteLen / 32) * 32
  const padHex = '00'.repeat(paddedByteLen - pkByteLen)
  return concat([
    pad(numberToHex(level), { size: 32 }),
    pad(numberToHex(64), { size: 32 }),
    pad(numberToHex(pkByteLen), { size: 32 }),
    `0x${pkRaw}${padHex}` as Hex,
  ])
}

/** Mirrors Rust `sample_tx()` in `diesis-reth/crates/ethereum/primitives/src/tx_ml_dsa.rs`. */
function rustSampleTx(): MlDsaTransactionInput {
  return {
    chainId: 1n,
    nonce: 42n,
    maxPriorityFeePerGas: 1_000_000_000n,
    maxFeePerGas: 20_000_000_000n,
    gasLimit: 21_000n,
    to: getAddress('0x0000000000000000000000000000000000000042'),
    value: 1_000_000_000_000_000_000n,
    input: '0xcafe',
    accessList: [],
    sender: getAddress('0x0000000000000000000000000000000000000001'),
    mlDsaLevel: 65,
    pubkey: repeatByte('aa', ML_DSA_65_PUBKEY_LEN),
    mlDsaSignature: repeatByte('bb', ML_DSA_65_SIGNATURE_LEN),
  }
}

/** Mirrors Rust `inline_key_tx_bound_to_its_address()` in `tx_ml_dsa.rs`. */
function boundInlineTx(
  level: MlDsaLevel = 65,
  overrides: Partial<MlDsaTransactionInput> = {},
): MlDsaTransactionInput {
  const pubkey =
    overrides.pubkey ?? repeatByte('aa', ML_DSA_KEY_SIZES[level].publicKey)
  const sender =
    overrides.sender ??
    (pubkey === '0x'
      ? getAddress('0x0000000000000000000000000000000000000001')
      : deriveMlDsaAddress(pubkey))
  return {
    chainId: 1n,
    nonce: 42n,
    maxPriorityFeePerGas: 1_000_000_000n,
    maxFeePerGas: 20_000_000_000n,
    gasLimit: 21_000n,
    to: getAddress('0x0000000000000000000000000000000000000042'),
    value: 1_000_000_000_000_000_000n,
    input: '0xcafe',
    accessList: [],
    sender,
    mlDsaLevel: level,
    pubkey,
    mlDsaSignature: repeatByte('bb', ML_DSA_KEY_SIZES[level].signature),
    ...overrides,
  }
}

describe('ML-DSA constants & level helpers', () => {
  it('matches canonical protocol constants and sizes', () => {
    expect(ML_DSA_TX_TYPE_ID).toBe(0x70)
    expect(ML_DSA_LEVELS).toEqual([44, 65, 87])
    expect(ML_DSA_PRECOMPILE_ADDRESS).toBe(
      '0x0000000000000000000000000000000000000300',
    )

    expect(ML_DSA_44_PUBKEY_LEN).toBe(1312)
    expect(ML_DSA_44_SIGNATURE_LEN).toBe(2420)
    expect(ML_DSA_65_PUBKEY_LEN).toBe(1952)
    expect(ML_DSA_65_SIGNATURE_LEN).toBe(3309)
    expect(ML_DSA_87_PUBKEY_LEN).toBe(2592)
    expect(ML_DSA_87_SIGNATURE_LEN).toBe(4627)

    expect(expectedMlDsaPubkeyLength(44)).toBe(1312)
    expect(expectedMlDsaPubkeyLength(65)).toBe(1952)
    expect(expectedMlDsaPubkeyLength(87)).toBe(2592)
    expect(expectedMlDsaPubkeyLength(99)).toBeUndefined()

    expect(expectedMlDsaSignatureLength(44)).toBe(2420)
    expect(expectedMlDsaSignatureLength(65)).toBe(3309)
    expect(expectedMlDsaSignatureLength(87)).toBe(4627)
    expect(expectedMlDsaSignatureLength(0)).toBeUndefined()

    expect(isMlDsaLevel(44)).toBe(true)
    expect(isMlDsaLevel(65)).toBe(true)
    expect(isMlDsaLevel(87)).toBe(true)
    expect(isMlDsaLevel(99)).toBe(false)
    expect(isMlDsaLevel('65')).toBe(false)

    expect(() => assertMlDsaLevel(44)).not.toThrow()
    expect(() => assertMlDsaLevel(99)).toThrow(/unsupported ml-dsa/i)
  })

  it('derives the canonical last-20-bytes keccak256 address across all 3 FIPS 204 levels', () => {
    for (const level of ML_DSA_LEVELS) {
      const len = ML_DSA_KEY_SIZES[level].publicKey
      const pubkeyHex = repeatByte('aa', len)
      const pubkeyBytes = new Uint8Array(len).fill(0xaa)
      const expected = getAddress(`0x${keccak256(pubkeyHex).slice(-40)}`)

      expect(deriveMlDsaAddress(pubkeyHex)).toBe(expected)
      expect(deriveMlDsaAddress(pubkeyBytes)).toBe(expected)
      expect(deriveMlDsaAddress(pubkeyHex, level)).toBe(expected)
      expect(deriveMlDsaAddress(pubkeyBytes, level)).toBe(expected)
    }
  })

  it('rejects empty, non-FIPS, DER/SPKI, signature-length, mismatched-level, and invalid-level inputs in deriveMlDsaAddress', () => {
    // Empty inputs
    expect(() => deriveMlDsaAddress('0x')).toThrow(/empty/i)
    expect(() => deriveMlDsaAddress(new Uint8Array())).toThrow(/empty/i)
    expect(() => deriveMlDsaAddress('0x', 65)).toThrow(/public key length/i)
    expect(() => deriveMlDsaAddress(new Uint8Array(), 65)).toThrow(
      /public key length/i,
    )

    // Malformed hex / wrong input type
    expect(() => deriveMlDsaAddress('0xabc' as Hex)).toThrow(/hex/i)

    // 32-byte key hash
    const hash32Hex = repeatByte('aa', 32)
    const hash32Bytes = new Uint8Array(32).fill(0xaa)
    expect(() => deriveMlDsaAddress(hash32Hex)).toThrow(/public key length/i)
    expect(() => deriveMlDsaAddress(hash32Bytes)).toThrow(/public key length/i)
    expect(() => deriveMlDsaAddress(hash32Hex, 65)).toThrow(
      /public key length/i,
    )

    // DER/SPKI-wrapped keys (+22 bytes) for all 3 levels
    for (const level of ML_DSA_LEVELS) {
      const derLen = ML_DSA_KEY_SIZES[level].publicKey + 22
      const derHex = repeatByte('aa', derLen)
      const derBytes = new Uint8Array(derLen).fill(0xaa)
      expect(() => deriveMlDsaAddress(derHex)).toThrow(/public key length/i)
      expect(() => deriveMlDsaAddress(derBytes)).toThrow(/public key length/i)
      expect(() => deriveMlDsaAddress(derHex, level)).toThrow(
        /public key length/i,
      )
    }

    // ML-DSA signatures passed by mistake for all 3 levels
    for (const level of ML_DSA_LEVELS) {
      const sigLen = ML_DSA_KEY_SIZES[level].signature
      const sigHex = repeatByte('bb', sigLen)
      const sigBytes = new Uint8Array(sigLen).fill(0xbb)
      expect(() => deriveMlDsaAddress(sigHex)).toThrow(/public key length/i)
      expect(() => deriveMlDsaAddress(sigBytes)).toThrow(/public key length/i)
      expect(() => deriveMlDsaAddress(sigHex, level)).toThrow(
        /public key length/i,
      )
    }

    // Mismatched explicit level
    const pk44Hex = repeatByte('aa', ML_DSA_44_PUBKEY_LEN)
    const pk44Bytes = new Uint8Array(ML_DSA_44_PUBKEY_LEN).fill(0xaa)
    const pk65Hex = repeatByte('aa', ML_DSA_65_PUBKEY_LEN)
    const pk87Hex = repeatByte('aa', ML_DSA_87_PUBKEY_LEN)
    expect(() => deriveMlDsaAddress(pk44Hex, 65)).toThrow(
      /ML-DSA-65 public key length/i,
    )
    expect(() => deriveMlDsaAddress(pk44Bytes, 87)).toThrow(
      /ML-DSA-87 public key length/i,
    )
    expect(() => deriveMlDsaAddress(pk65Hex, 44)).toThrow(
      /ML-DSA-44 public key length/i,
    )
    expect(() => deriveMlDsaAddress(pk87Hex, 65)).toThrow(
      /ML-DSA-65 public key length/i,
    )

    // Invalid security level
    expect(() => deriveMlDsaAddress(pk65Hex, 99 as MlDsaLevel)).toThrow(
      /unsupported ml-dsa/i,
    )
    expect(() => deriveMlDsaAddress(pk44Bytes, 0 as MlDsaLevel)).toThrow(
      /unsupported ml-dsa/i,
    )
  })

  it('re-exports every pqc symbol from the package root', () => {
    for (const [name, value] of Object.entries(pqc)) {
      expect((rootExports as Record<string, unknown>)[name]).toBe(value)
    }
  })
})

describe('Type 0x70 TxMlDsa byte-level parity with Rust', () => {
  it('produces exact EIP-2718 bytes, signing payload, and hashes matching Rust sample_tx()', () => {
    const tx = rustSampleTx()

    // Exact field-by-field RLP construction matching Rust `TxMlDsa`:
    // chain_id=1 (01), nonce=42 (2a), max_priority_fee=1e9 (84 3b9aca00),
    // max_fee=20e9 (85 04a817c800), gas_limit=21000 (82 5208),
    // to=0x...42 (94 ...42), value=1e18 (88 0de0b6b3a7640000),
    // input=0xcafe (82 cafe), access_list=[] (c0),
    // sender=0x...01 (94 ...01), ml_dsa_level=65 (41),
    // pubkey=[0xaa; 1952] (b9 07a0 || aa*1952),
    // ml_dsa_signature=[0xbb; 3309] (b9 0ced || bb*3309).
    const expectedSigningFieldsHex =
      '01' +
      '2a' +
      '843b9aca00' +
      '8504a817c800' +
      '825208' +
      '940000000000000000000000000000000000000042' +
      '880de0b6b3a7640000' +
      '82cafe' +
      'c0' +
      '940000000000000000000000000000000000000001' +
      '41' +
      'b907a0' +
      'aa'.repeat(ML_DSA_65_PUBKEY_LEN)

    // Signing fields length = 2027 = 0x07eb -> list header f907eb
    expect(expectedSigningFieldsHex.length / 2).toBe(2027)
    const expectedSigningPayload =
      `0x70f907eb${expectedSigningFieldsHex}` as Hex

    const expectedSigFieldHex = 'b90ced' + 'bb'.repeat(ML_DSA_65_SIGNATURE_LEN)
    // All fields length = 2027 + 3312 = 5339 = 0x14db -> list header f914db
    expect(
      (expectedSigningFieldsHex.length + expectedSigFieldHex.length) / 2,
    ).toBe(5339)
    const expectedEncoded =
      `0x70f914db${expectedSigningFieldsHex}${expectedSigFieldHex}` as Hex

    const signingPayload = encodeMlDsaSigningPayload(tx, {
      validateSender: false,
    })
    expect(signingPayload).toBe(expectedSigningPayload)
    expect(byteLen(signingPayload)).toBe(2031)

    const sigDigest = signatureHash(tx, { validateSender: false })
    expect(sigDigest).toBe(keccak256(expectedSigningPayload))
    expect(mlDsaSignatureHash(tx, { validateSender: false })).toBe(sigDigest)

    const encoded = encodeMlDsaTransaction(tx, { validateSender: false })
    expect(encoded).toBe(expectedEncoded)
    expect(byteLen(encoded)).toBe(5343)

    const txHash = hashMlDsaTransaction(tx, { validateSender: false })
    expect(txHash).toBe(keccak256(expectedEncoded))
    expect(hashMlDsaTransaction(encoded, { validateSender: false })).toBe(
      txHash,
    )

    const decoded = decodeMlDsaTransaction(encoded, { validateSender: false })
    expect(decoded).toEqual({
      type: 0x70,
      chainId: 1n,
      nonce: 42n,
      maxPriorityFeePerGas: 1_000_000_000n,
      maxFeePerGas: 20_000_000_000n,
      gasLimit: 21_000n,
      to: getAddress('0x0000000000000000000000000000000000000042'),
      value: 1_000_000_000_000_000_000n,
      input: '0xcafe',
      accessList: [],
      sender: getAddress('0x0000000000000000000000000000000000000001'),
      mlDsaLevel: 65,
      pubkey: repeatByte('aa', ML_DSA_65_PUBKEY_LEN),
      mlDsaSignature: repeatByte('bb', ML_DSA_65_SIGNATURE_LEN),
    })
  })

  it('binds signatureHash to inline pubkey and nonce, and excludes mlDsaSignature', () => {
    const inline = boundInlineTx(65)
    const digest1 = signatureHash(inline)
    expect(signatureHash(inline)).toBe(digest1)

    const differentSig = {
      ...inline,
      mlDsaSignature: repeatByte('11', ML_DSA_65_SIGNATURE_LEN),
    }
    expect(signatureHash(differentSig)).toBe(digest1)
    expect(hashMlDsaTransaction(differentSig)).not.toBe(
      hashMlDsaTransaction(inline),
    )

    const differentNonce = { ...inline, nonce: 43n }
    expect(signatureHash(differentNonce)).not.toBe(digest1)

    const cached = { ...inline, pubkey: '0x' as Hex }
    expect(signatureHash(cached)).not.toBe(digest1)
    expect(mlDsaPublicKeyMode(inline)).toBe('inline')
    expect(mlDsaPublicKeyMode(cached)).toBe('cached')
  })
})

describe('Type 0x70 TxMlDsa round-trips across all levels and variants', () => {
  it.each(ML_DSA_LEVELS)(
    'round-trips inline and cached-key transactions for ML-DSA-%d',
    (level) => {
      const inlineTx = boundInlineTx(level)
      const inlineEncoded = encodeMlDsaTransaction(inlineTx)
      expect(inlineEncoded.startsWith('0x70')).toBe(true)

      const inlineDecoded = decodeMlDsaTransaction(inlineEncoded)
      expect(inlineDecoded).toEqual({
        type: 0x70,
        ...inlineTx,
      })
      expect(mlDsaPublicKeyMode(inlineDecoded)).toBe('inline')
      expect(hashMlDsaTransaction(inlineTx)).toBe(keccak256(inlineEncoded))
      expect(hashMlDsaTransaction(inlineEncoded)).toBe(keccak256(inlineEncoded))

      const cachedTx = boundInlineTx(level, { pubkey: '0x' })
      const cachedEncoded = encodeMlDsaTransaction(cachedTx)
      const cachedDecoded = decodeMlDsaTransaction(cachedEncoded)
      expect(cachedDecoded.pubkey).toBe('0x')
      expect(cachedDecoded.mlDsaLevel).toBe(level)
      expect(byteLen(cachedDecoded.mlDsaSignature)).toBe(
        ML_DSA_KEY_SIZES[level].signature,
      )
      expect(mlDsaPublicKeyMode(cachedDecoded)).toBe('cached')
    },
  )

  it('round-trips contract creation (to: null and to: undefined) with initcode', () => {
    const createNull = boundInlineTx(44, {
      to: null,
      input: '0x6080604052',
    })
    const encodedNull = encodeMlDsaTransaction(createNull)
    const decodedNull = decodeMlDsaTransaction(encodedNull)
    expect(decodedNull.to).toBeNull()
    expect(decodedNull.input).toBe('0x6080604052')

    const createUndef = boundInlineTx(44, {
      to: undefined,
      input: '0x6080604052',
    })
    expect(encodeMlDsaTransaction(createUndef)).toBe(encodedNull)
  })

  it('round-trips non-empty accessList with multiple addresses and storage keys', () => {
    const addrA = getAddress('0x000000000000000000000000000000000000aaaa')
    const addrB = getAddress('0x000000000000000000000000000000000000bbbb')
    const slot1 = repeatByte('01', 32)
    const slot2 = repeatByte('ff', 32)

    const tx = boundInlineTx(65, {
      accessList: [
        { address: addrA, storageKeys: [slot1, slot2] },
        { address: addrB, storageKeys: [] },
      ],
    })

    const encoded = encodeMlDsaTransaction(tx)
    const decoded = decodeMlDsaTransaction(encoded)
    expect(decoded.accessList).toEqual([
      { address: addrA, storageKeys: [slot1, slot2] },
      { address: addrB, storageKeys: [] },
    ])
  })

  it('round-trips zero values and max-width boundary values (u64, u128, U256)', () => {
    const zeroTx = boundInlineTx(44, {
      chainId: 0n,
      nonce: 0n,
      maxPriorityFeePerGas: 0n,
      maxFeePerGas: 0n,
      gasLimit: 0n,
      to: null,
      value: 0n,
      input: '0x',
      accessList: [],
    })
    const decodedZero = decodeMlDsaTransaction(encodeMlDsaTransaction(zeroTx))
    expect(decodedZero.chainId).toBe(0n)
    expect(decodedZero.nonce).toBe(0n)
    expect(decodedZero.maxPriorityFeePerGas).toBe(0n)
    expect(decodedZero.maxFeePerGas).toBe(0n)
    expect(decodedZero.gasLimit).toBe(0n)
    expect(decodedZero.value).toBe(0n)
    expect(decodedZero.input).toBe('0x')
    expect(decodedZero.to).toBeNull()

    const maxU64 = (1n << 64n) - 1n
    const maxU128 = (1n << 128n) - 1n
    const maxU256 = (1n << 256n) - 1n
    const maxTx = boundInlineTx(87, {
      chainId: maxU64,
      nonce: maxU64,
      maxPriorityFeePerGas: maxU128,
      maxFeePerGas: maxU128,
      gasLimit: maxU64,
      value: maxU256,
    })
    const decodedMax = decodeMlDsaTransaction(encodeMlDsaTransaction(maxTx))
    expect(decodedMax.chainId).toBe(maxU64)
    expect(decodedMax.nonce).toBe(maxU64)
    expect(decodedMax.maxPriorityFeePerGas).toBe(maxU128)
    expect(decodedMax.maxFeePerGas).toBe(maxU128)
    expect(decodedMax.gasLimit).toBe(maxU64)
    expect(decodedMax.value).toBe(maxU256)
  })
})

describe('Type 0x70 TxMlDsa negative & tamper rejection', () => {
  function rawRlpTx(overrides: Record<number, Hex | Hex[]> = {}): Hex {
    const tx = boundInlineTx(65)
    const fields: (Hex | Hex[])[] = [
      '0x01', // 0: chainId
      '0x2a', // 1: nonce
      '0x3b9aca00', // 2: maxPriorityFeePerGas
      '0x04a817c800', // 3: maxFeePerGas
      '0x5208', // 4: gasLimit
      tx.to!.toLowerCase() as Hex, // 5: to
      '0x0de0b6b3a7640000', // 6: value
      '0xcafe', // 7: input
      [], // 8: accessList
      tx.sender.toLowerCase() as Hex, // 9: sender
      '0x41', // 10: mlDsaLevel (65)
      tx.pubkey!, // 11: pubkey
      tx.mlDsaSignature, // 12: mlDsaSignature
    ]
    for (const [idx, val] of Object.entries(overrides)) {
      fields[Number(idx)] = val
    }
    return concat(['0x70', toRlp(fields)])
  }

  it('rejects wrong type byte, empty payload, non-list body, and wrong field count', () => {
    const valid = encodeMlDsaTransaction(boundInlineTx(65))
    expect(() =>
      decodeMlDsaTransaction(`0x02${valid.slice(4)}` as Hex),
    ).toThrow(/type byte/i)
    expect(() =>
      decodeMlDsaTransaction(`0x71${valid.slice(4)}` as Hex),
    ).toThrow(/type byte/i)
    expect(() => decodeMlDsaTransaction('0x')).toThrow(/too short/i)
    expect(() => decodeMlDsaTransaction('0x70')).toThrow(/too short/i)
    expect(() => decodeMlDsaTransaction('0x7080')).toThrow(/rlp list/i)
    expect(() => decodeMlDsaTransaction('0x7001')).toThrow(/rlp list/i)
    expect(() => decodeMlDsaTransaction('0x70c0')).toThrow(/13 fields/i)

    // 14 fields (extra trailing empty item inside the RLP list)
    const extraField = concat(['0x70', toRlp([...Array<Hex>(14).fill('0x')])])
    expect(() => decodeMlDsaTransaction(extraField)).toThrow(/13 fields/i)
  })

  it('rejects truncated RLP and trailing bytes', () => {
    const valid = encodeMlDsaTransaction(boundInlineTx(65))
    // Truncated by 1 byte, 100 bytes, and mid-header
    expect(() => decodeMlDsaTransaction(valid.slice(0, -2) as Hex)).toThrow(
      /rlp/i,
    )
    expect(() => decodeMlDsaTransaction(valid.slice(0, -200) as Hex)).toThrow(
      /rlp/i,
    )
    expect(() => decodeMlDsaTransaction('0x70f914')).toThrow(/rlp/i)

    // Trailing bytes after valid RLP list
    expect(() => decodeMlDsaTransaction(`${valid}00` as Hex)).toThrow(/rlp/i)
    expect(() => decodeMlDsaTransaction(`${valid}dead` as Hex)).toThrow(/rlp/i)
  })

  it('rejects non-canonical RLP encodings in decode, hash, and send', async () => {
    const encodeRlpListRaw = (encodedItems: Hex[]): Hex => {
      const bodyHex = encodedItems.map((item) => item.slice(2)).join('')
      const bodyLen = bodyHex.length / 2
      if (bodyLen <= 55) {
        const prefix = (0xc0 + bodyLen).toString(16).padStart(2, '0')
        return `0x${prefix}${bodyHex}` as Hex
      }
      const lenHexRaw = bodyLen.toString(16)
      const lenHex = lenHexRaw.length % 2 === 0 ? lenHexRaw : `0${lenHexRaw}`
      const prefix = (0xf7 + lenHex.length / 2).toString(16).padStart(2, '0')
      return `0x${prefix}${lenHex}${bodyHex}` as Hex
    }

    const rawRlpEncodedTx = (
      overrides: Record<number, Hex> = {},
      level: MlDsaLevel = 65,
    ): Hex => {
      const tx = boundInlineTx(level)
      const encodedFields: Hex[] = [
        toRlp('0x01'), // 0: chainId
        toRlp('0x2a'), // 1: nonce
        toRlp('0x3b9aca00'), // 2: maxPriorityFeePerGas
        toRlp('0x04a817c800'), // 3: maxFeePerGas
        toRlp('0x5208'), // 4: gasLimit
        toRlp(tx.to!.toLowerCase() as Hex), // 5: to
        toRlp('0x0de0b6b3a7640000'), // 6: value
        toRlp('0xcafe'), // 7: input
        toRlp([]), // 8: accessList
        toRlp(tx.sender.toLowerCase() as Hex), // 9: sender
        toRlp(numberToHex(level)), // 10: mlDsaLevel
        toRlp(tx.pubkey!), // 11: pubkey
        toRlp(tx.mlDsaSignature), // 12: mlDsaSignature
      ]
      for (const [idx, val] of Object.entries(overrides)) {
        encodedFields[Number(idx)] = val
      }
      return concat(['0x70', encodeRlpListRaw(encodedFields)])
    }

    // Baseline check: unmodified raw RLP matches canonical encoding and accepts uppercase hex.
    const canonical65 = encodeMlDsaTransaction(boundInlineTx(65))
    expect(rawRlpEncodedTx()).toBe(canonical65)
    expect(
      decodeMlDsaTransaction(`0x${canonical65.slice(2).toUpperCase()}` as Hex),
    ).toEqual(decodeMlDsaTransaction(canonical65))

    const nonCanonicalPayloads: Hex[] = [
      // Non-canonical single-byte string (0x81 0x01 for chainId = 1)
      rawRlpEncodedTx({ 0: '0x8101' }),
      // Non-canonical single-byte string (0x81 0x2c for mlDsaLevel = 44)
      rawRlpEncodedTx({ 10: '0x812c' }, 44),
      // Non-canonical long length prefix for a short string (0xb8 0x02 0xca 0xfe for input)
      rawRlpEncodedTx({ 7: '0xb802cafe' }),
      // Leading zero byte in RLP length prefix (0xb9 0x00 0x38 + 56 bytes for input)
      rawRlpEncodedTx({ 7: `0xb90038${'aa'.repeat(56)}` as Hex }),
      // Non-canonical long list prefix for empty accessList (0xf8 0x00 instead of 0xc0)
      rawRlpEncodedTx({ 8: '0xf800' }),
    ]

    const sendRawTransaction = vi.fn()
    const client = { sendRawTransaction }

    for (const payload of nonCanonicalPayloads) {
      expect(() => decodeMlDsaTransaction(payload)).toThrow(
        /Invalid ML-DSA transaction RLP/i,
      )
      expect(() =>
        decodeMlDsaTransaction(payload, { validateSender: false }),
      ).toThrow(/Invalid ML-DSA transaction RLP/i)
      expect(() => hashMlDsaTransaction(payload)).toThrow(
        /Invalid ML-DSA transaction RLP/i,
      )
      expect(() =>
        hashMlDsaTransaction(payload, { validateSender: false }),
      ).toThrow(/Invalid ML-DSA transaction RLP/i)
      await expect(sendMlDsaTransaction(client, payload)).rejects.toThrow(
        /Invalid ML-DSA transaction RLP/i,
      )
    }

    expect(sendRawTransaction).not.toHaveBeenCalled()

    // Also verify canonical round-trip enforcement independently of peer viem's
    // fromRlp strictness (e.g., older supported peer viem >= 2.0.0 such as 2.55.10).
    type RlpTree = Hex | RlpTree[]
    const permissiveFromRlp = (hex: Hex): RlpTree => {
      const raw = hex.slice(2)
      const bytes = new Uint8Array(raw.length / 2)
      for (let i = 0; i < bytes.length; i++) {
        bytes[i] = Number.parseInt(raw.slice(i * 2, i * 2 + 2), 16)
      }
      const toHexSlice = (start: number, end: number): Hex =>
        `0x${Array.from(bytes.slice(start, end), (b) => b.toString(16).padStart(2, '0')).join('')}` as Hex
      const readLen = (offset: number, lenOfLen: number): number => {
        let len = 0
        for (let i = 0; i < lenOfLen; i++) {
          len = len * 256 + bytes[offset + i]!
        }
        return len
      }
      const parseItem = (offset: number): [RlpTree, number] => {
        const prefix = bytes[offset]!
        if (prefix < 0x80) return [toHexSlice(offset, offset + 1), offset + 1]
        if (prefix <= 0xb7) {
          const len = prefix - 0x80
          const start = offset + 1
          return [toHexSlice(start, start + len), start + len]
        }
        if (prefix <= 0xbf) {
          const lenOfLen = prefix - 0xb7
          const len = readLen(offset + 1, lenOfLen)
          const start = offset + 1 + lenOfLen
          return [toHexSlice(start, start + len), start + len]
        }
        const [start, len] =
          prefix <= 0xf7
            ? [offset + 1, prefix - 0xc0]
            : [offset + 1 + (prefix - 0xf7), readLen(offset + 1, prefix - 0xf7)]
        const end = start + len
        const items: RlpTree[] = []
        let cursor = start
        while (cursor < end) {
          const [item, next] = parseItem(cursor)
          items.push(item)
          cursor = next
        }
        return [items, end]
      }
      return parseItem(0)[0]
    }

    vi.resetModules()
    vi.doMock('viem', async (importOriginal) => {
      const actual = await importOriginal<typeof import('viem')>()
      return {
        ...actual,
        fromRlp: permissiveFromRlp,
      }
    })
    try {
      const txModule = await import('../src/pqc/tx.js')
      for (const payload of nonCanonicalPayloads) {
        expect(() => txModule.decodeMlDsaTransaction(payload)).toThrow(
          /Invalid ML-DSA transaction RLP: non-canonical encoding/,
        )
        expect(() =>
          txModule.decodeMlDsaTransaction(payload, { validateSender: false }),
        ).toThrow(/Invalid ML-DSA transaction RLP: non-canonical encoding/)
        expect(() => txModule.hashMlDsaTransaction(payload)).toThrow(
          /Invalid ML-DSA transaction RLP: non-canonical encoding/,
        )
        await expect(
          txModule.sendMlDsaTransaction(client, payload),
        ).rejects.toThrow(
          /Invalid ML-DSA transaction RLP: non-canonical encoding/,
        )
      }
      expect(sendRawTransaction).not.toHaveBeenCalled()
    } finally {
      vi.doUnmock('viem')
      vi.resetModules()
    }
  })

  it('rejects non-canonical RLP integer leading zeros and out-of-range fields', () => {
    // Non-canonical leading zero for nonce=0 (`0x00` instead of `0x`)
    expect(() => decodeMlDsaTransaction(rawRlpTx({ 1: '0x00' }))).toThrow(
      /leading zero/i,
    )
    // Leading zero for nonce=1 (`0x0001`)
    expect(() => decodeMlDsaTransaction(rawRlpTx({ 1: '0x0001' }))).toThrow(
      /leading zero/i,
    )
    // 9-byte nonce (> u64)
    expect(() =>
      decodeMlDsaTransaction(rawRlpTx({ 1: repeatByte('01', 9) })),
    ).toThrow(/8-byte/i)
    // 17-byte maxFeePerGas (> u128)
    expect(() =>
      decodeMlDsaTransaction(rawRlpTx({ 3: repeatByte('01', 17) })),
    ).toThrow(/16-byte/i)
    // 33-byte value (> U256)
    expect(() =>
      decodeMlDsaTransaction(rawRlpTx({ 6: repeatByte('01', 33) })),
    ).toThrow(/32-byte/i)
    // Invalid `to` length (19 bytes)
    expect(() =>
      decodeMlDsaTransaction(rawRlpTx({ 5: repeatByte('42', 19) })),
    ).toThrow(/20 bytes/i)

    // Negative / overflow on encode
    expect(() =>
      encodeMlDsaTransaction(boundInlineTx(44, { nonce: -1n })),
    ).toThrow(/non-negative/i)
    expect(() =>
      encodeMlDsaTransaction(boundInlineTx(44, { gasLimit: 1n << 64n })),
    ).toThrow(/8-byte/i)
  })

  it('rejects invalid ML-DSA security level on encode and decode', () => {
    expect(() =>
      encodeMlDsaTransaction(
        boundInlineTx(65, { mlDsaLevel: 99 as MlDsaLevel }),
      ),
    ).toThrow(/unsupported ml-dsa/i)
    expect(() =>
      decodeMlDsaTransaction(rawRlpTx({ 10: '0x63', 11: '0x' })),
    ).toThrow(/unsupported ml-dsa/i)
    expect(() =>
      decodeMlDsaTransaction(rawRlpTx({ 10: '0x', 11: '0x' })),
    ).toThrow(/unsupported ml-dsa/i)
  })

  it('rejects wrong public key length on encode, decode, and validation', () => {
    const shortPk = repeatByte('aa', ML_DSA_65_PUBKEY_LEN - 1)
    const longPk = repeatByte('aa', ML_DSA_65_PUBKEY_LEN + 1)
    const level44Pk = repeatByte('aa', ML_DSA_44_PUBKEY_LEN)
    const shortPkAddr = getAddress(`0x${keccak256(shortPk).slice(-40)}`)
    const longPkAddr = getAddress(`0x${keccak256(longPk).slice(-40)}`)

    expect(() =>
      encodeMlDsaTransaction(
        boundInlineTx(65, {
          pubkey: shortPk,
          sender: shortPkAddr,
        }),
      ),
    ).toThrow(/public key length/i)
    expect(() =>
      encodeMlDsaTransaction(
        boundInlineTx(65, {
          pubkey: longPk,
          sender: longPkAddr,
        }),
      ),
    ).toThrow(/public key length/i)
    expect(() =>
      encodeMlDsaTransaction(
        boundInlineTx(65, {
          pubkey: level44Pk,
          sender: deriveMlDsaAddress(level44Pk, 44),
        }),
      ),
    ).toThrow(/public key length/i)

    expect(() =>
      decodeMlDsaTransaction(
        rawRlpTx({
          9: shortPkAddr.toLowerCase() as Hex,
          11: shortPk,
        }),
      ),
    ).toThrow(/public key length/i)

    expect(() =>
      validateMlDsaKeyMaterial(
        {
          mlDsaLevel: 65,
          pubkey: shortPk,
          mlDsaSignature: repeatByte('bb', ML_DSA_65_SIGNATURE_LEN),
        },
        { requireSignature: true },
      ),
    ).toThrow(/public key length/i)
  })

  it('rejects wrong signature length on encode, decode, and validation', () => {
    const shortSig = repeatByte('bb', ML_DSA_65_SIGNATURE_LEN - 1)
    const longSig = repeatByte('bb', ML_DSA_65_SIGNATURE_LEN + 1)

    expect(() =>
      encodeMlDsaTransaction(boundInlineTx(65, { mlDsaSignature: shortSig })),
    ).toThrow(/signature length/i)
    expect(() =>
      encodeMlDsaTransaction(boundInlineTx(65, { mlDsaSignature: longSig })),
    ).toThrow(/signature length/i)
    expect(() =>
      encodeMlDsaTransaction(boundInlineTx(65, { mlDsaSignature: '0x' })),
    ).toThrow(/signature length/i)

    expect(() => decodeMlDsaTransaction(rawRlpTx({ 12: shortSig }))).toThrow(
      /signature length/i,
    )
    expect(() => decodeMlDsaTransaction(rawRlpTx({ 12: '0x' }))).toThrow(
      /signature length/i,
    )
  })

  it('rejects zero sender and mismatched inline pubkey/sender', () => {
    const cachedZero = boundInlineTx(65, {
      pubkey: '0x',
      sender: zeroAddress,
    })
    expect(() => encodeMlDsaTransaction(cachedZero)).toThrow(/zero address/i)
    expect(() => signatureHash(cachedZero)).toThrow(/zero address/i)
    expect(() =>
      validateMlDsaDeclaredSender(cachedZero, { requireSignature: true }),
    ).toThrow(/zero address/i)
    expect(() =>
      decodeMlDsaTransaction(rawRlpTx({ 9: zeroAddress, 11: '0x' })),
    ).toThrow(/zero address/i)

    const mismatched = rustSampleTx()
    expect(() => encodeMlDsaTransaction(mismatched)).toThrow(
      /does not match declared sender/i,
    )
    expect(() => signatureHash(mismatched)).toThrow(
      /does not match declared sender/i,
    )
    expect(() =>
      validateMlDsaDeclaredSender(mismatched, { requireSignature: true }),
    ).toThrow(/does not match declared sender/i)
    expect(() =>
      decodeMlDsaTransaction(
        encodeMlDsaTransaction(mismatched, { validateSender: false }),
      ),
    ).toThrow(/does not match declared sender/i)
  })

  it('rejects malformed accessList RLP entries', () => {
    // Non-list accessList
    expect(() => decodeMlDsaTransaction(rawRlpTx({ 8: '0x01' }))).toThrow(
      /accessList/i,
    )
    // Bad address length inside accessList
    const badAddrAccess = concat([
      '0x70',
      toRlp([
        '0x01',
        '0x2a',
        '0x3b9aca00',
        '0x04a817c800',
        '0x5208',
        '0x',
        '0x',
        '0x',
        [['0x1234', []]],
        boundInlineTx(65).sender.toLowerCase() as Hex,
        '0x41',
        boundInlineTx(65).pubkey!,
        boundInlineTx(65).mlDsaSignature,
      ]),
    ])
    expect(() => decodeMlDsaTransaction(badAddrAccess)).toThrow(/address/i)

    // Bad storage key length (31 bytes)
    const badSlotAccess = concat([
      '0x70',
      toRlp([
        '0x01',
        '0x2a',
        '0x3b9aca00',
        '0x04a817c800',
        '0x5208',
        '0x',
        '0x',
        '0x',
        [
          [
            '0x000000000000000000000000000000000000aaaa',
            [repeatByte('01', 31)],
          ],
        ],
        boundInlineTx(65).sender.toLowerCase() as Hex,
        '0x41',
        boundInlineTx(65).pubkey!,
        boundInlineTx(65).mlDsaSignature,
      ]),
    ])
    expect(() => decodeMlDsaTransaction(badSlotAccess)).toThrow(/32-byte/i)
  })
})

describe('signMlDsaTransaction & sendMlDsaTransaction', () => {
  function mockSigner(
    level: MlDsaLevel,
    asyncSign = true,
  ): {
    signer: MlDsaSigner
    seenDigests: Hex[]
    address: Address
  } {
    const publicKey = repeatByte('cc', ML_DSA_KEY_SIZES[level].publicKey)
    const sig = repeatByte('dd', ML_DSA_KEY_SIZES[level].signature)
    const seenDigests: Hex[] = []
    const signer: MlDsaSigner = {
      level,
      publicKey,
      sign: (digest: Hex) => {
        seenDigests.push(digest)
        return asyncSign ? Promise.resolve(sig) : sig
      },
    }
    return { signer, seenDigests, address: deriveMlDsaAddress(publicKey) }
  }

  it('signs inline and cached-key transactions with sync and async signers', async () => {
    const { signer, seenDigests, address } = mockSigner(65, true)
    const unsigned = {
      chainId: 1980,
      nonce: 7,
      maxPriorityFeePerGas: 1_000_000_000n,
      maxFeePerGas: 5_000_000_000n,
      gasLimit: 50_000n,
      to: getAddress('0x0000000000000000000000000000000000000042'),
      value: 100n,
      input: '0xdeadbeef' as Hex,
    }

    const signedInline = await signMlDsaTransaction(unsigned, signer)
    expect(signedInline.transaction.sender).toBe(address)
    expect(signedInline.transaction.mlDsaLevel).toBe(65)
    expect(signedInline.transaction.pubkey).toBe(signer.publicKey)
    expect(seenDigests).toEqual([signedInline.signatureHash])
    expect(signedInline.signatureHash).toBe(
      signatureHash(signedInline.transaction),
    )
    expect(signedInline.serialized).toBe(
      encodeMlDsaTransaction(signedInline.transaction),
    )
    expect(signedInline.hash).toBe(keccak256(signedInline.serialized))
    expect(decodeMlDsaTransaction(signedInline.serialized)).toEqual(
      signedInline.transaction,
    )

    // Cached mode via options.includePublicKey: false with synchronous signer
    const syncMock = mockSigner(44, false)
    const signedCached = await signMlDsaTransaction(unsigned, syncMock.signer, {
      includePublicKey: false,
    })
    expect(signedCached.transaction.pubkey).toBe('0x')
    expect(signedCached.transaction.sender).toBe(syncMock.address)
    expect(mlDsaPublicKeyMode(signedCached.transaction)).toBe('cached')

    // Cached mode via explicit pubkey: '0x'
    const signedCachedExplicit = await signMlDsaTransaction(
      { ...unsigned, pubkey: '0x' },
      syncMock.signer,
    )
    expect(signedCachedExplicit.serialized).toBe(signedCached.serialized)
  })

  it('rejects mismatched signer metadata or invalid returned signature length', async () => {
    const { signer } = mockSigner(65)
    const base = {
      chainId: 1980,
      nonce: 0,
      maxPriorityFeePerGas: 1n,
      maxFeePerGas: 2n,
      gasLimit: 21_000n,
    }

    await expect(
      signMlDsaTransaction(
        {
          ...base,
          sender: getAddress('0x0000000000000000000000000000000000000099'),
        },
        signer,
      ),
    ).rejects.toThrow(/does not match signer address/i)

    await expect(
      signMlDsaTransaction({ ...base, mlDsaLevel: 44 }, signer),
    ).rejects.toThrow(/does not match signer level/i)

    await expect(
      signMlDsaTransaction(
        { ...base, pubkey: repeatByte('ee', ML_DSA_65_PUBKEY_LEN) },
        signer,
      ),
    ).rejects.toThrow(/does not match signer\.publicKey/i)

    const badSigSigner: MlDsaSigner = {
      ...signer,
      sign: () => repeatByte('dd', ML_DSA_65_SIGNATURE_LEN - 1),
    }
    await expect(signMlDsaTransaction(base, badSigSigner)).rejects.toThrow(
      /signature length/i,
    )
  })

  it('submits via viem sendRawTransaction or raw eth_sendRawTransaction request', async () => {
    const { signer } = mockSigner(87)
    const unsigned = {
      chainId: 1980,
      nonce: 1,
      maxPriorityFeePerGas: 1n,
      maxFeePerGas: 2n,
      gasLimit: 21_000n,
    }
    const signed = await signMlDsaTransaction(unsigned, signer)
    const fakeHash = repeatByte('99', 32) as Hash

    const sendRawTransaction = vi.fn().mockResolvedValue(fakeHash)
    const clientWithAction = { sendRawTransaction }

    await expect(sendMlDsaTransaction(clientWithAction, signed)).resolves.toBe(
      fakeHash,
    )
    expect(sendRawTransaction).toHaveBeenCalledWith({
      serializedTransaction: signed.serialized,
    })

    // Also accepts MlDsaTransactionInput, raw Hex, and (unsignedTx, signer)
    await expect(
      sendMlDsaTransaction(clientWithAction, signed.transaction),
    ).resolves.toBe(fakeHash)
    await expect(
      sendMlDsaTransaction(clientWithAction, signed.serialized),
    ).resolves.toBe(fakeHash)
    await expect(
      sendMlDsaTransaction(clientWithAction, unsigned, signer),
    ).resolves.toBe(fakeHash)

    // Fallback to raw client.request({ method: 'eth_sendRawTransaction' })
    const request = vi.fn().mockResolvedValue(fakeHash)
    await expect(
      sendMlDsaTransaction({ request }, signed.serialized),
    ).resolves.toBe(fakeHash)
    expect(request).toHaveBeenCalledWith({
      method: 'eth_sendRawTransaction',
      params: [signed.serialized],
    })

    // Rejects invalid raw tx before calling RPC
    await expect(
      sendMlDsaTransaction(clientWithAction, '0x02c0'),
    ).rejects.toThrow(/type byte/i)
  })
})

describe('ML-DSA precompile (0x...0300) calldata & result codecs', () => {
  it('matches canonical selectors and gas schedule from ml_dsa.rs', () => {
    expect(ML_DSA_PRECOMPILE_SELECTORS).toEqual({
      verify44: 0x01,
      verify65: 0x02,
      verify87: 0x03,
      registerKey: 0x04,
      getKey: 0x05,
      hasKey: 0x06,
      bindHybridKey: 0x07,
      getHybridKey: 0x08,
      rotateHybridKey: 0x09,
      getHybridKeyRotations: 0x0a,
    })
    expect(ML_DSA_HYBRID_KEY_BIND_DOMAIN).toBe('DIESIS_HYBRID_KEY_BIND_V1')
    expect(new TextEncoder().encode(ML_DSA_HYBRID_KEY_BIND_DOMAIN).length).toBe(
      25,
    )
    expect(ML_DSA_PRECOMPILE_GAS).toEqual({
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
    })

    expect(mlDsaVerifySelector(44)).toBe(0x01)
    expect(mlDsaVerifySelector(65)).toBe(0x02)
    expect(mlDsaVerifySelector(87)).toBe(0x03)

    expect(mlDsaVerifyGas(44)).toBe(3_000n)
    expect(mlDsaVerifyGas(65)).toBe(4_500n)
    expect(mlDsaVerifyGas(87)).toBe(6_500n)
    expect(() => mlDsaVerifyGas(99 as MlDsaLevel)).toThrow(
      /unsupported ml-dsa/i,
    )

    expect(mlDsaRegisterKeyGas(44)).toBe(860_000n)
    expect(mlDsaRegisterKeyGas(65)).toBe(1_260_000n)
    expect(mlDsaRegisterKeyGas(87)).toBe(1_660_000n)
    expect(mlDsaRegisterKeyGas(44)).toBe(40_000n + 625n * 1312n)
    expect(mlDsaRegisterKeyGas(65)).toBe(40_000n + 625n * 1952n)
    expect(mlDsaRegisterKeyGas(87)).toBe(40_000n + 625n * 2592n)
    expect(() => mlDsaRegisterKeyGas(99 as MlDsaLevel)).toThrow(
      /unsupported ml-dsa/i,
    )

    expect(mlDsaBindHybridKeyGas(44)).toBe(863_000n)
    expect(mlDsaBindHybridKeyGas(65)).toBe(1_264_500n)
    expect(mlDsaBindHybridKeyGas(87)).toBe(1_666_500n)
    for (const level of ML_DSA_LEVELS) {
      expect(mlDsaBindHybridKeyGas(level)).toBe(
        mlDsaVerifyGas(level) + mlDsaRegisterKeyGas(level),
      )
    }
    expect(() => mlDsaBindHybridKeyGas(99 as MlDsaLevel)).toThrow(
      /unsupported ml-dsa/i,
    )

    expect(mlDsaGetKeyGas(44)).toBe(90_300n)
    expect(mlDsaGetKeyGas(65)).toBe(132_300n)
    expect(mlDsaGetKeyGas(87)).toBe(174_300n)
    expect(mlDsaGetKeyGas(44)).toBe((2n + 1312n / 32n) * 2_100n)
    expect(mlDsaGetKeyGas(65)).toBe((2n + 1952n / 32n) * 2_100n)
    expect(mlDsaGetKeyGas(87)).toBe((2n + 2592n / 32n) * 2_100n)
    expect(() => mlDsaGetKeyGas(99 as MlDsaLevel)).toThrow(
      /unsupported ml-dsa/i,
    )
  })

  it.each([
    [44 as MlDsaLevel, '01', 3765],
    [65 as MlDsaLevel, '02', 5294],
    [87 as MlDsaLevel, '03', 7252],
  ])(
    'encodes verify calldata for ML-DSA-%d with selector 0x%s (%d bytes)',
    (level, selectorHex, expectedTotalBytes) => {
      const msgHash = repeatByte('12', 32)
      const sig = repeatByte('34', ML_DSA_KEY_SIZES[level].signature)
      const pk = repeatByte('56', ML_DSA_KEY_SIZES[level].publicKey)

      const calldata = encodeMlDsaVerifyCalldata(level, msgHash, sig, pk)
      expect(byteLen(calldata)).toBe(expectedTotalBytes)
      expect(calldata.slice(0, 4)).toBe(`0x${selectorHex}`)
      expect(calldata.slice(4, 68)).toBe(msgHash.slice(2))
      const sigEnd = 68 + ML_DSA_KEY_SIZES[level].signature * 2
      expect(calldata.slice(68, sigEnd)).toBe(sig.slice(2))
      expect(calldata.slice(sigEnd)).toBe(pk.slice(2))
    },
  )

  it('decodes verify and hasKey uint256 results and rejects invalid words', () => {
    const zeroWord = pad('0x00', { size: 32 })
    const oneWord = pad('0x01', { size: 32 })
    const twoWord = pad('0x02', { size: 32 })

    expect(decodeMlDsaVerifyResult(zeroWord)).toBe(false)
    expect(decodeMlDsaVerifyResult(oneWord)).toBe(true)
    expect(() => decodeMlDsaVerifyResult(twoWord)).toThrow(/0 or 1/i)
    expect(() => decodeMlDsaVerifyResult('0x01')).toThrow(/32-byte/i)

    expect(decodeMlDsaHasKeyResult(zeroWord)).toBe(false)
    expect(decodeMlDsaHasKeyResult(oneWord)).toBe(true)
    expect(() => decodeMlDsaHasKeyResult(twoWord)).toThrow(/0 or 1/i)
    expect(() => decodeMlDsaHasKeyResult('0x')).toThrow(/32-byte/i)
  })

  it.each([
    [44 as MlDsaLevel, '2c', 1314],
    [65 as MlDsaLevel, '41', 1954],
    [87 as MlDsaLevel, '57', 2594],
  ])(
    'encodes registerKey (0x04) calldata for ML-DSA-%d (level byte 0x%s, %d bytes)',
    (level, levelHex, expectedBytes) => {
      const pk = repeatByte('ab', ML_DSA_KEY_SIZES[level].publicKey)
      const calldata = encodeMlDsaRegisterKeyCalldata(level, pk)
      expect(byteLen(calldata)).toBe(expectedBytes)
      expect(calldata.slice(0, 6)).toBe(`0x04${levelHex}`)
      expect(calldata.slice(6)).toBe(pk.slice(2))
    },
  )

  it('encodes getKey (0x05), hasKey (0x06), and getHybridKey (0x08) calldata (21 bytes)', () => {
    const account = getAddress('0x000000000000000000000000000000000000AbCd')

    const getKeyData = encodeMlDsaGetKeyCalldata(account)
    expect(byteLen(getKeyData)).toBe(21)
    expect(getKeyData).toBe('0x05000000000000000000000000000000000000abcd')

    const hasKeyData = encodeMlDsaHasKeyCalldata(account)
    expect(byteLen(hasKeyData)).toBe(21)
    expect(hasKeyData).toBe('0x06000000000000000000000000000000000000abcd')

    const getHybridKeyData = encodeMlDsaGetHybridKeyCalldata(account)
    expect(byteLen(getHybridKeyData)).toBe(21)
    expect(getHybridKeyData).toBe(
      '0x08000000000000000000000000000000000000abcd',
    )
    expect(getHybridKeyData.slice(4)).toBe(getKeyData.slice(4))
  })

  it('computes canonical hybridKeyBindDigest matching ml_dsa.rs golden vectors', () => {
    // 53-byte preimage: b"DIESIS_HYBRID_KEY_BIND_V1" (25B) || chain_id_u64_be (8B) || caller (20B)
    const callerEc = getAddress('0xecececececececececececececececececececec')
    const expected1980Ec =
      '0x5a9029fef48ab20540fa650072bbf852800d61ee8af9575e5089efec0bc52cd5'
    expect(hybridKeyBindDigest(1980, callerEc)).toBe(expected1980Ec)
    expect(hybridKeyBindDigest(1980n, callerEc)).toBe(expected1980Ec)
    expect(
      hybridKeyBindDigest(
        1980n,
        '0xecececececececececececececececececececec' as Address,
      ),
    ).toBe(expected1980Ec)
    expect(
      hybridKeyBindDigest(
        1980n,
        '0xECECECECECECECECECECECECECECECECECECECEC' as Address,
      ),
    ).toBe(expected1980Ec)

    // Chain ID 1 with 0x11..11
    expect(
      hybridKeyBindDigest(
        1,
        getAddress('0x1111111111111111111111111111111111111111'),
      ),
    ).toBe('0x9b9062e315ceb05e671828a880cbce3799918828005dc61bbd909c40cfd37f76')

    // uint64 boundary values: 0 and 0xffffffffffffffff
    expect(hybridKeyBindDigest(0, zeroAddress)).toBe(
      '0x200e50c4429426b65972b272fc7b675612ad345da49c1e21a100179a2ce43de8',
    )
    expect(hybridKeyBindDigest(0n, zeroAddress)).toBe(
      '0x200e50c4429426b65972b272fc7b675612ad345da49c1e21a100179a2ce43de8',
    )
    expect(
      hybridKeyBindDigest(
        0xffffffffffffffffn,
        getAddress('0xffffffffffffffffffffffffffffffffffffffff'),
      ),
    ).toBe('0x970d5894961de5b755e90d89ed872ea62cfb7acbd38ac8ba257c375976a3fb37')

    // Sensitive to chainId and caller changes
    expect(hybridKeyBindDigest(1981n, callerEc)).not.toBe(expected1980Ec)
    expect(
      hybridKeyBindDigest(
        1980n,
        getAddress('0x0000000000000000000000000000000000000001'),
      ),
    ).not.toBe(expected1980Ec)
  })

  it('encodes hybrid key rotation as the node does', () => {
    const rotation = {
      chainId: 1980,
      caller: getAddress(`0x${'11'.repeat(20)}`),
      rotations: 2n,
      currentPublicKey: new Uint8Array(1952).fill(0xaa),
      newLevel: 87 as const,
      newPublicKey: new Uint8Array(2592).fill(0xbb),
    }
    expect(hybridKeyRotationDigest(rotation)).toBe(
      '0xe37a32966f5e0472d74cbe324e5ca7ffa7b5732731e70a5e7bcf538fd63c9aa2',
    )
    expect(() =>
      hybridKeyRotationDigest({
        ...rotation,
        currentPublicKey: new Uint8Array(1951),
      }),
    ).toThrow(/not an ML-DSA public key/)

    expect(mlDsaRotateHybridKeyGas(65, 87)).toBe(1_825_400n)
    expect(mlDsaRotateHybridKeyGas(87, 65)).toBe(1_867_400n)

    const signature = new Uint8Array(4627)
    const approval = new Uint8Array(3309)
    const calldata = encodeMlDsaRotateHybridKeyCalldata(
      87,
      rotation.newPublicKey,
      signature,
      65,
      approval,
    )
    expect(calldata.slice(0, 6)).toBe('0x0957')
    expect((calldata.length - 2) / 2).toBe(2 + 2592 + 4627 + 3309)
    expect(() =>
      encodeMlDsaRotateHybridKeyCalldata(
        87,
        rotation.newPublicKey,
        signature,
        65,
        signature,
      ),
    ).toThrow(/approval/)
    expect(encodeMlDsaGetHybridKeyRotationsCalldata(rotation.caller)).toBe(
      `0x0a${'11'.repeat(20)}`,
    )
  })

  it('rejects out-of-range chainId and invalid caller in hybridKeyBindDigest', () => {
    const validCaller = getAddress('0xecececececececececececececececececececec')
    expect(() => hybridKeyBindDigest(-1, validCaller)).toThrow(/uint64/i)
    expect(() => hybridKeyBindDigest(-1n, validCaller)).toThrow(/uint64/i)
    expect(() => hybridKeyBindDigest(1n << 64n, validCaller)).toThrow(/uint64/i)
    expect(() => hybridKeyBindDigest(1.5, validCaller)).toThrow(/safe integer/i)
    expect(() => hybridKeyBindDigest(Number.NaN, validCaller)).toThrow(
      /safe integer/i,
    )
    expect(() =>
      hybridKeyBindDigest(Number.POSITIVE_INFINITY, validCaller),
    ).toThrow(/safe integer/i)
    expect(() =>
      hybridKeyBindDigest(Number.MAX_SAFE_INTEGER + 1, validCaller),
    ).toThrow(/safe integer/i)

    expect(() => hybridKeyBindDigest(1980, '0x1234' as Address)).toThrow(
      /20-byte/i,
    )
    expect(() => hybridKeyBindDigest(1980, '0x' as Address)).toThrow(/20-byte/i)
    expect(() =>
      hybridKeyBindDigest(1980, 'not-an-address' as Address),
    ).toThrow(/20-byte/i)
    expect(() =>
      hybridKeyBindDigest(1980, repeatByte('aa', 21) as Address),
    ).toThrow(/20-byte/i)
  })

  it.each([
    [44 as MlDsaLevel, '2c', 3734],
    [65 as MlDsaLevel, '41', 5263],
    [87 as MlDsaLevel, '57', 7221],
  ])(
    'encodes bindHybridKey (0x07) calldata for ML-DSA-%d (level byte 0x%s, %d bytes)',
    (level, levelHex, expectedBytes) => {
      const pkLen = ML_DSA_KEY_SIZES[level].publicKey
      const sigLen = ML_DSA_KEY_SIZES[level].signature
      const pkHex = repeatByte('ab', pkLen)
      const sigHex = repeatByte('cd', sigLen)
      const pkBytes = new Uint8Array(pkLen).fill(0xab)
      const sigBytes = new Uint8Array(sigLen).fill(0xcd)

      const fromHex = encodeMlDsaBindHybridKeyCalldata(level, pkHex, sigHex)
      expect(byteLen(fromHex)).toBe(expectedBytes)
      expect(fromHex.slice(0, 6)).toBe(`0x07${levelHex}`)
      const pkEnd = 6 + pkLen * 2
      expect(fromHex.slice(6, pkEnd)).toBe(pkHex.slice(2))
      expect(fromHex.slice(pkEnd)).toBe(sigHex.slice(2))

      // Uppercase hex normalizes identically, and Uint8Array inputs produce identical bytes
      expect(
        encodeMlDsaBindHybridKeyCalldata(
          level,
          `0x${pkHex.slice(2).toUpperCase()}` as Hex,
          `0x${sigHex.slice(2).toUpperCase()}` as Hex,
        ),
      ).toBe(fromHex)
      expect(encodeMlDsaBindHybridKeyCalldata(level, pkBytes, sigBytes)).toBe(
        fromHex,
      )
      expect(encodeMlDsaBindHybridKeyCalldata(level, pkHex, sigBytes)).toBe(
        fromHex,
      )
      expect(encodeMlDsaBindHybridKeyCalldata(level, pkBytes, sigHex)).toBe(
        fromHex,
      )
    },
  )

  it('decodes getKey results for unregistered and all 3 registered levels', () => {
    const emptyResult = abiEncodeGetKey(0, '0x')
    expect(byteLen(emptyResult)).toBe(96)
    expect(decodeMlDsaGetKeyResult(emptyResult)).toEqual({
      registered: false,
      level: 0,
      publicKey: '0x',
    })

    for (const level of ML_DSA_LEVELS) {
      const pk = repeatByte('ef', ML_DSA_KEY_SIZES[level].publicKey)
      const encoded = abiEncodeGetKey(level, pk)
      expect(decodeMlDsaGetKeyResult(encoded)).toEqual({
        registered: true,
        level,
        publicKey: pk,
      })
    }
  })

  it('rejects malformed precompile inputs and getKey return payloads', () => {
    const msgHash = repeatByte('12', 32)
    const sig44 = repeatByte('34', ML_DSA_44_SIGNATURE_LEN)
    const pk44 = repeatByte('56', ML_DSA_44_PUBKEY_LEN)

    expect(() =>
      encodeMlDsaVerifyCalldata(99 as MlDsaLevel, msgHash, sig44, pk44),
    ).toThrow(/unsupported ml-dsa/i)
    expect(() => encodeMlDsaVerifyCalldata(44, '0x1234', sig44, pk44)).toThrow(
      /32-byte/i,
    )
    expect(() =>
      encodeMlDsaVerifyCalldata(44, msgHash, repeatByte('34', 10), pk44),
    ).toThrow(/signature length/i)
    expect(() =>
      encodeMlDsaVerifyCalldata(44, msgHash, sig44, repeatByte('56', 10)),
    ).toThrow(/public key length/i)

    expect(() => encodeMlDsaRegisterKeyCalldata(65, pk44)).toThrow(
      /public key length/i,
    )
    expect(() =>
      encodeMlDsaRegisterKeyCalldata(99 as MlDsaLevel, pk44),
    ).toThrow(/unsupported ml-dsa/i)
    expect(() => encodeMlDsaGetKeyCalldata('0x1234' as Address)).toThrow(
      /20-byte/i,
    )
    expect(() => encodeMlDsaHasKeyCalldata('0x1234' as Address)).toThrow(
      /20-byte/i,
    )
    expect(() => encodeMlDsaGetHybridKeyCalldata('0x1234' as Address)).toThrow(
      /20-byte/i,
    )

    // bindHybridKey rejections (invalid level, wrong pk/sig length in Hex & Uint8Array, malformed hex)
    expect(() =>
      encodeMlDsaBindHybridKeyCalldata(99 as MlDsaLevel, pk44, sig44),
    ).toThrow(/unsupported ml-dsa/i)
    expect(() =>
      encodeMlDsaBindHybridKeyCalldata(
        44,
        repeatByte('56', ML_DSA_44_PUBKEY_LEN - 1),
        sig44,
      ),
    ).toThrow(/public key length/i)
    expect(() =>
      encodeMlDsaBindHybridKeyCalldata(
        44,
        new Uint8Array(ML_DSA_44_PUBKEY_LEN + 1),
        sig44,
      ),
    ).toThrow(/public key length/i)
    expect(() =>
      encodeMlDsaBindHybridKeyCalldata(
        65,
        pk44,
        repeatByte('34', ML_DSA_65_SIGNATURE_LEN),
      ),
    ).toThrow(/public key length/i)
    expect(() =>
      encodeMlDsaBindHybridKeyCalldata(
        44,
        pk44,
        repeatByte('34', ML_DSA_44_SIGNATURE_LEN - 1),
      ),
    ).toThrow(/signature length/i)
    expect(() =>
      encodeMlDsaBindHybridKeyCalldata(
        44,
        pk44,
        new Uint8Array(ML_DSA_44_SIGNATURE_LEN + 1),
      ),
    ).toThrow(/signature length/i)
    expect(() =>
      encodeMlDsaBindHybridKeyCalldata(44, '0x123' as Hex, sig44),
    ).toThrow(/hex string or Uint8Array/i)
    expect(() =>
      encodeMlDsaBindHybridKeyCalldata(44, pk44, '0x123' as Hex),
    ).toThrow(/hex string or Uint8Array/i)

    // Malformed getKey results
    expect(() => decodeMlDsaGetKeyResult('0x')).toThrow(/at least 96/i)
    expect(() => decodeMlDsaGetKeyResult(repeatByte('00', 97))).toThrow(
      /32-byte-aligned/i,
    )

    // Bad offset (32 instead of 64)
    const badOffset = concat([
      pad(numberToHex(0), { size: 32 }),
      pad(numberToHex(32), { size: 32 }),
      pad(numberToHex(0), { size: 32 }),
    ])
    expect(() => decodeMlDsaGetKeyResult(badOffset)).toThrow(/offset/i)

    // Unknown level (99)
    const badLevel = abiEncodeGetKey(99, pk44)
    expect(() => decodeMlDsaGetKeyResult(badLevel)).toThrow(/level/i)

    // Level 0 with non-zero length
    const badEmpty = concat([
      pad(numberToHex(0), { size: 32 }),
      pad(numberToHex(64), { size: 32 }),
      pad(numberToHex(32), { size: 32 }),
      repeatByte('00', 32),
    ])
    expect(() => decodeMlDsaGetKeyResult(badEmpty)).toThrow(/empty/i)

    // Level 65 with level-44 pubkey length
    const wrongLen = abiEncodeGetKey(65, pk44)
    expect(() => decodeMlDsaGetKeyResult(wrongLen)).toThrow(/pubkey length/i)

    // Trailing word appended to valid level-44 getKey result
    const trailingWord = concat([
      abiEncodeGetKey(44, pk44),
      repeatByte('00', 32),
    ])
    expect(() => decodeMlDsaGetKeyResult(trailingWord)).toThrow(/byte length/i)
  })
})
