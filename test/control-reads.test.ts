import { describe, expect, it } from 'vitest'
import { createPublicClient, custom } from 'viem'
import { exchangePublicActions } from '../src/exchange/actions.js'

// Literal expected RPC data follows native serde DTOs, not a production encoder.
const owner = '0x1111111111111111111111111111111111111111' as const
const key = '0x2222222222222222222222222222222222222222' as const
const marketId = `0x${'01'.repeat(32)}` as const
const secondMarketId = `0x${'02'.repeat(32)}` as const
const book = '0xd1e515000000000000000000000000000000590d' as const
const perpsBook = '0xd1e5150000000000000000000000000000009e29' as const
const orderId = `0x${'0'.repeat(48)}ffffffffffffffff` as const
const zeroAddress = `0x${'00'.repeat(20)}` as const
const zeroHash = `0x${'00'.repeat(32)}` as const
const blockHash = `0x${'a1'.repeat(32)}` as const
const indexDigest = `0x${'b2'.repeat(32)}` as const
const restrictedMask = `0x80${'00'.repeat(31)}` as const
const allMask = `0x${'ff'.repeat(32)}` as const
const maxU64 = '18446744073709551615'
const maxU256 =
  '115792089237316195423570985008687907853269984665640564039457584007913129639935'
const orderQuery = { owner, marketId, book, orderId }
const sessionQuery = { principal: owner, sessionKey: key }
const expiry = () => ({
  readVersion: 1,
  indexGeneration: maxU64,
  value: { identity: { ...orderQuery }, timeInForce: 1, expirySeconds: maxU64 },
})
const session = () => ({
  readVersion: 2,
  indexGeneration: maxU64,
  value: {
    principal: owner,
    sessionKey: key,
    authorizationGeneration: '9',
    blockTimestampSeconds: '100',
    status: 'authorized',
    actionScope: '2046',
    validUntilSeconds: '100',
    maxNotionalOrSpend: maxU256,
    allowedMarketsMask: restrictedMask,
    marketCount: 2,
    marketOrdinals: [
      { marketId, ordinal: 0, allowed: true },
      { marketId: secondMarketId, ordinal: 1, allowed: false },
    ],
    allAssignedAndFutureMarkets: false,
  },
})
function envelope(data: unknown, blockNumber: number | string = 42) {
  return { blockNumber, blockHash, indexDigest, data }
}
function setup(wire: unknown, failure?: Error) {
  const requests: unknown[] = []
  const client = createPublicClient({
    transport: custom(
      {
        request: async (request) => {
          requests.push(request)
          if (failure) throw failure
          return wire
        },
      },
      { retryCount: 0 },
    ),
  }).extend(exchangePublicActions)
  return { exchange: client.exchange, requests }
}
describe('native control reads', () => {
  it('retains original order identity while caller params mutate during transport', async () => {
    const params = { ...orderQuery }
    const requests: unknown[] = []
    let signalRequest!: () => void
    let resolveReply!: (wire: unknown) => void
    const requested = new Promise<void>((resolve) => {
      signalRequest = resolve
    })
    const reply = new Promise<unknown>((resolve) => {
      resolveReply = resolve
    })
    const client = createPublicClient({
      transport: custom(
        {
          request: async (request) => {
            requests.push(request)
            signalRequest()
            return reply
          },
        },
        { retryCount: 0 },
      ),
    }).extend(exchangePublicActions)
    const pending = client.exchange.getOrderExpiry(params)
    await requested
    Object.assign(params, {
      owner: key,
      marketId: secondMarketId,
      book: perpsBook,
      orderId: marketId,
    })
    resolveReply(envelope(expiry()))
    const result = await pending
    expect(requests).toEqual([
      { method: 'exchange_getOrderExpiry', params: [orderQuery] },
    ])
    expect(result.blockNumber).toBe(42n)
    expect(result.blockHash).toBe(blockHash)
    expect(result.indexDigest).toBe(indexDigest)
    expect(result.data.value?.identity).toEqual(orderQuery)
  })
  it('retains original session identity while caller params mutate during transport', async () => {
    const params = { ...sessionQuery }
    const requests: unknown[] = []
    let signalRequest!: () => void
    let resolveReply!: (wire: unknown) => void
    const requested = new Promise<void>((resolve) => {
      signalRequest = resolve
    })
    const reply = new Promise<unknown>((resolve) => {
      resolveReply = resolve
    })
    const client = createPublicClient({
      transport: custom(
        {
          request: async (request) => {
            requests.push(request)
            signalRequest()
            return reply
          },
        },
        { retryCount: 0 },
      ),
    }).extend(exchangePublicActions)
    const pending = client.exchange.getSessionAuthorization(params)
    await requested
    Object.assign(params, { principal: key, sessionKey: owner })
    resolveReply(envelope(session()))
    const result = await pending
    expect(requests).toEqual([
      { method: 'exchange_getSessionAuthorization', params: [sessionQuery] },
    ])
    expect(result.blockNumber).toBe(42n)
    expect(result.blockHash).toBe(blockHash)
    expect(result.indexDigest).toBe(indexDigest)
    expect(result.data.value.principal).toBe(owner)
    expect(result.data.value.sessionKey).toBe(key)
  })
  it('exposes additive exchange helpers on the accepted public action extension', () => {
    const { exchange } = setup(null)
    expect(typeof exchange.getOrderExpiry).toBe('function')
    expect(typeof exchange.getSessionAuthorization).toBe('function')
  })
  it('preserves exact anchor, decimal u64s and order query shape', async () => {
    const { exchange, requests } = setup(envelope(expiry(), maxU64))
    expect(await exchange.getOrderExpiry(orderQuery)).toEqual({
      blockNumber: BigInt(maxU64),
      blockHash,
      indexDigest,
      data: {
        readVersion: 1,
        indexGeneration: BigInt(maxU64),
        value: {
          identity: orderQuery,
          timeInForce: 1,
          expirySeconds: BigInt(maxU64),
        },
      },
    })
    expect(requests).toEqual([
      { method: 'exchange_getOrderExpiry', params: [orderQuery] },
    ])
  })
  it('keeps null expiry for native non-GTD TIFs (0, 2, 3)', async () => {
    for (const timeInForce of [0, 2, 3]) {
      const data = expiry()
      data.value.timeInForce = timeInForce
      data.value.expirySeconds = null as never
      expect(
        (await setup(envelope(data)).exchange.getOrderExpiry(orderQuery)).data
          .value,
      ).toEqual({ identity: orderQuery, timeInForce, expirySeconds: null })
    }
  })
  it('preserves explicit absent order with its indexed generation', async () => {
    const data = { readVersion: 1, indexGeneration: '0', value: null }
    expect(
      (await setup(envelope(data)).exchange.getOrderExpiry(orderQuery)).data,
    ).toEqual({ ...data, indexGeneration: 0n })
  })
  it('accepts native perps book and case-insensitive returned identity', async () => {
    const query = { ...orderQuery, book: perpsBook }
    const data = expiry()
    data.value.identity = {
      ...query,
      book: perpsBook.toUpperCase().replace('0X', '0x'),
    } as never
    expect(
      (
        await setup(envelope(data)).exchange.getOrderExpiry(query)
      ).data.value?.identity.book.toLowerCase(),
    ).toBe(perpsBook)
  })
  it('rejects malformed order data across identity, TIF, expiry, and version invariants', async () => {
    const mutations: Array<(d: any) => void> = [
      (d) => {
        d.value.identity.owner = key
      },
      (d) => {
        d.value.identity.marketId = secondMarketId
      },
      (d) => {
        d.value.identity.book = perpsBook
      },
      (d) => {
        d.value.identity.orderId = marketId
      },
      (d) => {
        d.value.timeInForce = 4
      },
      (d) => {
        d.value.timeInForce = '1'
      },
      (d) => {
        d.value.expirySeconds = null
      },
      (d) => {
        d.value.expirySeconds = '0'
      },
      (d) => {
        d.value.timeInForce = 0
      },
      (d) => {
        d.value.expirySeconds = 10
      },
      (d) => {
        d.value.expirySeconds = '0xff'
      },
      (d) => {
        d.value.expirySeconds = '18446744073709551616'
      },
      (d) => {
        d.readVersion = 2
      },
      (d) => {
        d.indexGeneration = 1
      },
      (d) => {
        d.indexGeneration = '01'
      },
      (d) => {
        delete d.value
      },
    ]
    for (const mutate of mutations) {
      const data = expiry()
      mutate(data)
      await expect(
        setup(envelope(data)).exchange.getOrderExpiry(orderQuery),
      ).rejects.toThrow()
    }
  })
  it('rejects invalid order queries before issuing a request', async () => {
    for (const query of [
      { ...orderQuery, owner: zeroAddress },
      { ...orderQuery, marketId: zeroHash },
      { ...orderQuery, orderId: zeroHash },
      { ...orderQuery, orderId: marketId },
      { ...orderQuery, book: owner },
      { ...orderQuery, orderId: '0x01' },
    ]) {
      const { exchange, requests } = setup(envelope(expiry()))
      await expect(exchange.getOrderExpiry(query as never)).rejects.toThrow()
      expect(requests).toEqual([])
    }
  })
  it('decodes independent session and index generations, inclusive time, U256 ceiling and MSB-first ordinals', async () => {
    const { exchange, requests } = setup(envelope(session()))
    const result = await exchange.getSessionAuthorization(sessionQuery)
    expect(result).toEqual({
      blockNumber: 42n,
      blockHash,
      indexDigest,
      data: {
        readVersion: 2,
        indexGeneration: BigInt(maxU64),
        value: {
          ...session().value,
          authorizationGeneration: 9n,
          blockTimestampSeconds: 100n,
          actionScope: 2046n,
          validUntilSeconds: 100n,
          maxNotionalOrSpend: BigInt(maxU256),
        },
      },
    })
    expect(requests).toEqual([
      { method: 'exchange_getSessionAuthorization', params: [sessionQuery] },
    ])
  })
  it('returns expired facts at strictly later canonical timestamp and zero uncapped ceiling', async () => {
    const data = session()
    data.value.blockTimestampSeconds = '101'
    data.value.status = 'expired'
    data.value.maxNotionalOrSpend = '0'
    expect(
      (
        await setup(envelope(data)).exchange.getSessionAuthorization(
          sessionQuery,
        )
      ).data.value.maxNotionalOrSpend,
    ).toBe(0n)
  })
  it.each([
    ['unbound', '0'],
    ['revoked', '9'],
  ])(
    'keeps explicit %s absence with registry ordinals',
    async (status, generation) => {
      const data: any = session()
      Object.assign(data.value, {
        status,
        authorizationGeneration: generation,
        actionScope: null,
        validUntilSeconds: null,
        maxNotionalOrSpend: null,
        allowedMarketsMask: null,
      })
      data.value.marketOrdinals[0].allowed = false
      expect(
        (
          await setup(envelope(data)).exchange.getSessionAuthorization(
            sessionQuery,
          )
        ).data.value.status,
      ).toBe(status)
    },
  )
  it('accepts all-ff future-market sentinel including an empty registry', async () => {
    const data = session()
    Object.assign(data.value, {
      allowedMarketsMask: allMask,
      marketCount: 0,
      marketOrdinals: [],
      allAssignedAndFutureMarkets: true,
    })
    expect(
      (
        await setup(envelope(data)).exchange.getSessionAuthorization(
          sessionQuery,
        )
      ).data.value.allAssignedAndFutureMarkets,
    ).toBe(true)
  })
  it('handles all 256 ordinals, including the last low bit', async () => {
    const data = session()
    data.value.allowedMarketsMask = `0x${'00'.repeat(31)}01` as never
    data.value.marketCount = 256
    data.value.marketOrdinals = Array.from({ length: 256 }, (_, ordinal) => ({
      marketId: `0x${(ordinal + 1).toString(16).padStart(64, '0')}` as never,
      ordinal,
      allowed: ordinal === 255,
    }))
    const rows = (
      await setup(envelope(data)).exchange.getSessionAuthorization(sessionQuery)
    ).data.value.marketOrdinals
    expect(rows[0].allowed).toBe(false)
    expect(rows[255].allowed).toBe(true)
  })
  it('rejects malformed session data across identity, scope, ceiling, status, and market-ordinal invariants', async () => {
    const mutations: Array<(d: any) => void> = [
      (d) => {
        d.value.principal = key
      },
      (d) => {
        d.value.sessionKey = owner
      },
      (d) => {
        d.readVersion = 1
      },
      (d) => {
        d.value.authorizationGeneration = 9
      },
      (d) => {
        d.value.authorizationGeneration = '18446744073709551616'
      },
      (d) => {
        d.value.authorizationGeneration = '0'
      },
      (d) => {
        d.value.blockTimestampSeconds = Number(maxU64)
      },
      (d) => {
        d.value.actionScope = '2048'
      },
      (d) => {
        d.value.actionScope = '1'
      },
      (d) => {
        d.value.actionScope = '0'
      },
      (d) => {
        d.value.actionScope = null
      },
      (d) => {
        d.value.validUntilSeconds = '0'
      },
      (d) => {
        d.value.blockTimestampSeconds = '101'
      },
      (d) => {
        d.value.status = 'expired'
      },
      (d) => {
        d.value.status = 'valid'
      },
      (d) => {
        d.value.maxNotionalOrSpend = null
      },
      (d) => {
        d.value.maxNotionalOrSpend = (BigInt(maxU256) + 1n).toString()
      },
      (d) => {
        d.value.allowedMarketsMask = `0x20${'00'.repeat(31)}`
      },
      (d) => {
        d.value.marketOrdinals[0].allowed = false
      },
      (d) => {
        d.value.marketOrdinals[1].allowed = 'false'
      },
      (d) => {
        d.value.marketOrdinals.pop()
      },
      (d) => {
        d.value.marketOrdinals[0].ordinal = 1
      },
      (d) => {
        d.value.marketOrdinals[1].marketId = marketId
      },
      (d) => {
        d.value.marketOrdinals[1].marketId = zeroHash
      },
      (d) => {
        d.value.marketCount = 257
      },
      (d) => {
        d.value.marketCount = '2'
      },
      (d) => {
        d.value.allAssignedAndFutureMarkets = true
      },
      (d) => {
        d.value.status = 'revoked'
      },
      (d) => {
        Object.assign(d.value, {
          status: 'unbound',
          actionScope: null,
          validUntilSeconds: null,
          maxNotionalOrSpend: null,
          allowedMarketsMask: null,
        })
        d.value.marketOrdinals[0].allowed = false
      },
      (d) => {
        Object.assign(d.value, {
          status: 'revoked',
          authorizationGeneration: '0',
          actionScope: null,
          validUntilSeconds: null,
          maxNotionalOrSpend: null,
          allowedMarketsMask: null,
        })
        d.value.marketOrdinals[0].allowed = false
      },
    ]
    for (const mutate of mutations) {
      const data = session()
      mutate(data)
      await expect(
        setup(envelope(data)).exchange.getSessionAuthorization(sessionQuery),
      ).rejects.toThrow()
    }
  })
  it('rejects invalid session queries and malformed outer envelope anchors', async () => {
    for (const query of [
      { principal: zeroAddress, sessionKey: key },
      { principal: owner, sessionKey: zeroAddress },
      { principal: owner, sessionKey: owner },
    ]) {
      const { exchange, requests } = setup(envelope(session()))
      await expect(exchange.getSessionAuthorization(query)).rejects.toThrow()
      expect(requests).toEqual([])
    }
    for (const block of [Number(maxU64), -1, '18446744073709551616']) {
      await expect(
        setup(envelope(expiry(), block)).exchange.getOrderExpiry(orderQuery),
      ).rejects.toThrow()
    }
    for (const field of ['blockHash', 'indexDigest'] as const) {
      const wire = envelope(session())
      ;(wire as any)[field] = '0x12'
      await expect(
        setup(wire).exchange.getSessionAuthorization(sessionQuery),
      ).rejects.toThrow()
    }
  })
  it('propagates native RPC failure with no fallback or second request', async () => {
    const { exchange, requests } = setup(
      null,
      new Error('canonical session read unavailable'),
    )
    await expect(
      exchange.getSessionAuthorization(sessionQuery),
    ).rejects.toThrow('canonical session read unavailable')
    expect(requests).toHaveLength(1)
  })
})
