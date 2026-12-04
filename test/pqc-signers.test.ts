import { keccak256, toHex, type Address, type Hex } from 'viem'
import { describe, expect, it } from 'vitest'

import {
  createMlDsaSigner,
  createSlhDsaSigner,
  decodeMlDsaTransaction,
  decodeSlhDsaVerifyResult,
  deriveMlDsaAddress,
  encodeSlhDsaVerifyCalldata,
  generateMlDsaKeyPair,
  generateSlhDsaKeyPair,
  ML_DSA_LEVELS,
  signHybridKeyBind,
  signHybridKeyRotation,
  signMlDsaDigest,
  signMlDsaTransaction,
  signSlhDsaDigest,
  SLH_DSA_KEY_SIZES,
  SLH_DSA_PRECOMPILE_ADDRESS,
  SLH_DSA_PRECOMPILE_GAS,
  SLH_DSA_PRECOMPILE_SELECTORS,
  verifyMlDsaSignature,
  verifySlhDsaSignature,
} from '../src/pqc/index.js'

const CALLER: Address = '0x1111111111111111111111111111111111111111'
const RECIPIENT: Address = '0x2222222222222222222222222222222222222222'

describe('ML-DSA local signer helpers', () => {
  it.each(ML_DSA_LEVELS)(
    'generates, signs, verifies, and signs type 0x70 tx for ML-DSA-%i',
    async (level) => {
      const seed = new Uint8Array(32).fill(level)
      const kp = generateMlDsaKeyPair(level, seed)
      expect(kp.level).toBe(level)
      expect(kp.address).toBe(deriveMlDsaAddress(kp.publicKey, level))

      const signer = createMlDsaSigner(level, kp.secretKey)
      expect(signer.publicKey).toBe(kp.publicKey)
      expect(signer.address).toBe(kp.address)

      const digest = keccak256(toHex(`diesis-ml-dsa-${level}`))
      const sig = signMlDsaDigest(level, kp.secretKey, digest)
      expect(verifyMlDsaSignature(level, kp.publicKey, digest, sig)).toBe(true)
      expect(signer.verify(digest, sig)).toBe(true)

      const wrongDigest = keccak256(toHex(`wrong-${level}`))
      expect(verifyMlDsaSignature(level, kp.publicKey, wrongDigest, sig)).toBe(
        false,
      )

      const signed = await signMlDsaTransaction(
        {
          chainId: 1980n,
          nonce: 0n,
          maxPriorityFeePerGas: 1_000_000_000n,
          maxFeePerGas: 2_000_000_000n,
          gasLimit: 100_000n,
          to: RECIPIENT,
          value: 1n,
        },
        signer,
      )
      const decoded = decodeMlDsaTransaction(signed.serialized)
      expect(decoded.sender).toBe(kp.address)
      expect(signer.verify(signed.signatureHash, decoded.mlDsaSignature)).toBe(
        true,
      )
    },
  )

  it('signs bindHybridKey and rotateHybridKey calldata end-to-end', async () => {
    const current = createMlDsaSigner(
      65,
      generateMlDsaKeyPair(65, new Uint8Array(32).fill(0x11)).secretKey,
    )
    const next = createMlDsaSigner(
      87,
      generateMlDsaKeyPair(87, new Uint8Array(32).fill(0x22)).secretKey,
    )

    const bind = await signHybridKeyBind(1980n, CALLER, current)
    expect(bind.calldata.startsWith('0x0741')).toBe(true)
    expect(current.verify(bind.digest, bind.signature)).toBe(true)

    const rotate = await signHybridKeyRotation(
      { chainId: 1980n, caller: CALLER, rotations: 0n },
      current,
      next,
    )
    expect(rotate.calldata.startsWith('0x0957')).toBe(true)
    expect(current.verify(rotate.digest, rotate.approval)).toBe(true)
    expect(next.verify(rotate.digest, rotate.newSignature)).toBe(true)
  })
})

describe('SLH-DSA precompile and local signer helpers', () => {
  it('matches canonical 0x...0301 address, selectors, sizes, and gas', () => {
    expect(SLH_DSA_PRECOMPILE_ADDRESS).toBe(
      '0x0000000000000000000000000000000000000301',
    )
    expect(SLH_DSA_PRECOMPILE_SELECTORS['sha2-128s']).toBe(0x01)
    expect(SLH_DSA_PRECOMPILE_SELECTORS['shake-256s']).toBe(0x08)
    expect(SLH_DSA_KEY_SIZES['sha2-128s']).toEqual({
      publicKey: 32,
      secretKey: 64,
      seed: 48,
      signature: 7_856,
    })
    expect(SLH_DSA_PRECOMPILE_GAS['sha2-128s']).toBe(95_000n)
    expect(SLH_DSA_PRECOMPILE_GAS['shake-256s']).toBe(275_000n)
  })

  it('generates, signs, verifies, and encodes calldata for SLH-DSA-SHA2-128f and SHAKE-128f', () => {
    for (const paramSet of ['sha2-128f', 'shake-128f'] as const) {
      const seed = new Uint8Array(SLH_DSA_KEY_SIZES[paramSet].seed).fill(0x33)
      const kp = generateSlhDsaKeyPair(paramSet, seed)
      const signer = createSlhDsaSigner(paramSet, kp.secretKey)
      expect(signer.publicKey).toBe(kp.publicKey)

      const digest = keccak256(toHex(`diesis-slh-${paramSet}`))
      const sig = signSlhDsaDigest(paramSet, kp.secretKey, digest)
      expect(verifySlhDsaSignature(paramSet, kp.publicKey, digest, sig)).toBe(
        true,
      )
      expect(signer.verify(digest, sig)).toBe(true)
      expect(signer.verify(keccak256(toHex('tampered')), sig)).toBe(false)

      const calldata = encodeSlhDsaVerifyCalldata(
        paramSet,
        digest,
        sig,
        kp.publicKey,
      )
      const expectedBytes =
        1 +
        32 +
        SLH_DSA_KEY_SIZES[paramSet].signature +
        SLH_DSA_KEY_SIZES[paramSet].publicKey
      expect((calldata.length - 2) / 2).toBe(expectedBytes)
    }
  })

  it('strictly decodes SLH-DSA verify results', () => {
    expect(decodeSlhDsaVerifyResult(`0x${'00'.repeat(31)}01` as Hex)).toBe(true)
    expect(decodeSlhDsaVerifyResult(`0x${'00'.repeat(32)}` as Hex)).toBe(false)
    expect(() =>
      decodeSlhDsaVerifyResult(`0x${'00'.repeat(31)}02` as Hex),
    ).toThrow()
    expect(() => decodeSlhDsaVerifyResult('0x01' as Hex)).toThrow()
  })
})
