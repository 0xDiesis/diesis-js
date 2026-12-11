import { describe, expect, it } from 'vitest'
import { createPublicClient, custom, InternalRpcError } from 'viem'
import { patronageActions } from '../src/patronage/index.js'
import {
  patronageActions as rootPatronageActions,
  diesisPublicActions,
} from '../src/index.js'

// Independent synthetic source-derived DTOs, not emitted/ABI/golden/live logs.
// Native44bed gas_grants.rs uses bare JSON u64/u32, not U256 quantities.
// patron_index/tests.rs audited_events: contributor is indexed, amount word(1).
// topic0 below is deliberately a placeholder; no kind/topic/data ABI assertion.
// Vitest transpiles these annotations; source/package consumer tsc proves types.
type RecordValue = Record<string, any>
type Request = { method: string; params?: unknown }
type HistoryMethods = { getPatronHistory?: (params?: unknown) => Promise<any> }
type Category =
  | 'query'
  | 'cursor'
  | 'integer'
  | 'page'
  | 'event'
  | 'identity'
  | 'continuation'
const hash = (value: number) => `0x${value.toString(16).padStart(64, '0')}`
const grant = `0x${'11'.repeat(32)}`
const campaign = `0x${'12'.repeat(32)}`
const account = `0x${'22'.repeat(20)}`
const otherAccount = `0x${'33'.repeat(20)}`
const maxSafe = Number.MAX_SAFE_INTEGER
const u32Max = 0xffffffff
const u64Max = (1n << 64n) - 1n
const pageFields = [
  'anchorBlockNumber',
  'anchorBlockHash',
  'retentionFloorBlockNumber',
  'retentionFloorBlockHash',
  'events',
  'next',
]
const eventFields = [
  'blockNumber',
  'blockHash',
  'transactionHash',
  'transactionIndex',
  'logIndex',
  'kind',
  'grantId',
  'campaignId',
  'account',
  'topics',
  'data',
]
const cursorFields = [
  'anchorBlockNumber',
  'anchorBlockHash',
  'blockNumber',
  'transactionIndex',
  'logIndex',
]
const kinds = [
  'grantContributed',
  'grantReserved',
  'grantReservationCancelled',
  'grantSettled',
  'settledBurnAccrued',
  'grantWithdrawn',
  'referralGrantSet',
  'accountGrantAssigned',
  'grantAuthorizationSet',
  'grantAuthorizationRevoked',
  'grantGasLimitsUpdated',
  'paused',
  'stakingAddressUpdated',
  'campaignRegistered',
  'campaignRevocationSet',
  'campaignOwnerRotated',
  'campaignVoucherClaimed',
  'campaignVoucherRevoked',
  'burnFlushed',
  'burnFlushFailed',
]
function event(
  blockNumber = 5,
  transactionIndex = 0,
  logIndex = 0,
): RecordValue {
  return {
    blockNumber,
    blockHash: hash(blockNumber),
    transactionHash: hash(50 + blockNumber),
    transactionIndex,
    logIndex,
    kind: 'grantContributed',
    grantId: grant,
    campaignId: null,
    account,
    topics: [hash(999), grant, `0x${'00'.repeat(12)}${account.slice(2)}`],
    data: hash(1),
  }
}
function page(events: RecordValue[] = [event()]): RecordValue {
  return {
    anchorBlockNumber: 10,
    anchorBlockHash: hash(10),
    retentionFloorBlockNumber: 1,
    retentionFloorBlockHash: hash(1),
    events,
    next: null,
  }
}
function requestCursor(overrides: RecordValue = {}): RecordValue {
  return {
    anchorBlockNumber: 10n,
    anchorBlockHash: hash(10),
    blockNumber: 4n,
    transactionIndex: 0,
    logIndex: 0,
    ...overrides,
  }
}
function nextCursor(
  row: RecordValue = event(),
  overrides: RecordValue = {},
): RecordValue {
  return {
    anchorBlockNumber: 10,
    anchorBlockHash: hash(10),
    blockNumber: row.blockNumber,
    transactionIndex: row.transactionIndex,
    logIndex: row.logIndex,
    ...overrides,
  }
}
function jsonBoundary(value: unknown): any {
  return JSON.parse(JSON.stringify(value))
}
// Expected projection is constructed from independent valid literals only;
// no production decoder/validator manufactures either expected DTO or errors.
function expectedPage(value: RecordValue): RecordValue {
  return {
    anchorBlockNumber: BigInt(value.anchorBlockNumber),
    anchorBlockHash: value.anchorBlockHash,
    retentionFloorBlockNumber: BigInt(value.retentionFloorBlockNumber),
    retentionFloorBlockHash: value.retentionFloorBlockHash,
    events: value.events.map((row: RecordValue) => ({
      blockNumber: BigInt(row.blockNumber),
      blockHash: row.blockHash,
      transactionHash: row.transactionHash,
      transactionIndex: row.transactionIndex === 0 ? 0 : row.transactionIndex,
      logIndex: row.logIndex === 0 ? 0 : row.logIndex,
      kind: row.kind,
      grantId: row.grantId,
      campaignId: row.campaignId,
      account: row.account,
      topics: [...row.topics],
      data: row.data,
    })),
    next:
      value.next === null
        ? null
        : {
            anchorBlockNumber: BigInt(value.next.anchorBlockNumber),
            anchorBlockHash: value.next.anchorBlockHash,
            blockNumber: BigInt(value.next.blockNumber),
            transactionIndex:
              value.next.transactionIndex === 0
                ? 0
                : value.next.transactionIndex,
            logIndex: value.next.logIndex === 0 ? 0 : value.next.logIndex,
          },
  }
}
function fixture(response: unknown, mode: 'leaf' | 'root' | 'public' = 'leaf') {
  const requests: Request[] = []
  const rawRequests: Request[] = []
  const base = createPublicClient({
    transport: custom(
      {
        request: async (request) => {
          rawRequests.push(request)
          requests.push(jsonBoundary(request))
          return jsonBoundary(response)
        },
      },
      { retryCount: 0 },
    ),
  })
  const factory =
    mode === 'public'
      ? diesisPublicActions
      : mode === 'root'
        ? rootPatronageActions
        : patronageActions
  return {
    actions: base.extend(factory) as unknown as HistoryMethods,
    requests,
    rawRequests,
  }
}
function direct(response: unknown) {
  const requests: Request[] = []
  const actions = patronageActions({
    request: async (request: Request) => {
      requests.push(request)
      return response
    },
  } as never) as unknown as HistoryMethods
  return { actions, requests }
}
function requireHistory(actions: HistoryMethods) {
  // Precise healthy-runtime RED; never invoke an absent method/TypeError.
  expect(
    typeof actions.getPatronHistory,
    'getPatronHistory is exposed by the real existing decorator',
  ).toBe('function')
  return actions.getPatronHistory!
}
async function rejected(call: () => Promise<unknown>, category: Category) {
  let pending: Promise<unknown> | undefined
  expect(() => {
    pending = call()
  }).not.toThrow()
  expect(pending).toBeInstanceOf(Promise)
  let didReject = false
  let failure: unknown
  await pending!.then(
    () => {},
    (error: unknown) => {
      didReject = true
      failure = error
    },
  )
  expect(didReject).toBe(true)
  expect(failure).toBeInstanceOf(Error)
  expect(failure).not.toBeInstanceOf(TypeError)
  expect((failure as Error).message).toBe(`Invalid patron history ${category}`)
}
async function badQuery(value: unknown, category: Category) {
  const f = direct(page())
  const read = requireHistory(f.actions)
  await rejected(() => read(value), category)
  expect(f.requests).toEqual([])
}
async function badPage(value: unknown, category: Category, query?: unknown) {
  const f = direct(value)
  const read = requireHistory(f.actions)
  await rejected(() => read(query), category)
  expect(f.requests).toHaveLength(1)
  expect(f.requests[0].method).toBe('diesis_getPatronHistory')
}
function inheritedField(value: RecordValue, key: string): RecordValue {
  const own = { ...value }
  const inherited = own[key]
  delete own[key]
  return Object.assign(Object.create({ [key]: inherited }), own)
}
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((complete) => {
    resolve = complete
  })
  return { promise, resolve }
}

describe('manual source-root/subpath Patron history native44bed contract', () => {
  it('retains healthy existing exports and Stage1 RPC behavior without new imports', async () => {
    expect(rootPatronageActions).toBe(patronageActions)
    expect(typeof diesisPublicActions).toBe('function')
    const requests: Request[] = []
    const actions = patronageActions({
      request: async (request: Request) => {
        requests.push(request)
        return {
          grantId: grant,
          balance: '0x0',
          totalContributed: '0x1',
          totalSpent: '0x0',
          paused: false,
        }
      },
    } as never)
    expect(await actions.getGrant({ grantId: grant as never })).toEqual({
      grantId: grant,
      balance: 0n,
      totalContributed: 1n,
      totalSpent: 0n,
      paused: false,
    })
    expect(requests).toEqual([{ method: 'diesis_getGrant', params: [grant] }])
  })

  it('exposes history on leaf/root/public with default limit 0 and omits undefined options', async () => {
    for (const mode of ['leaf', 'root', 'public'] as const) {
      const source = page([])
      const f = fixture(source, mode)
      const read = requireHistory(f.actions)
      expect(f.requests).toEqual([])
      expect(await read()).toEqual(expectedPage(source))
      expect(f.requests).toEqual([
        { method: 'diesis_getPatronHistory', params: [{ limit: 0 }] },
      ])
    }
    for (const value of [
      undefined,
      {},
      {
        fromBlock: undefined,
        toBlock: undefined,
        cursor: undefined,
        grantId: undefined,
        campaignId: undefined,
        account: undefined,
        limit: undefined,
      },
    ]) {
      const f = fixture(page([]))
      await requireHistory(f.actions)(value)
      expect(f.requests).toEqual([
        { method: 'diesis_getPatronHistory', params: [{ limit: 0 }] },
      ])
    }
  })
  it('captures a complete filter/cursor query as exact JSON numbers and retains valid spelling', async () => {
    const g = `0x${'Ab'.repeat(32)}`
    const c = `0x${'Cd'.repeat(32)}`
    const a = `0x${'Ab'.repeat(20)}`
    const source = page([
      {
        ...event(),
        grantId: g.toLowerCase(),
        campaignId: c.toLowerCase(),
        account: a.toLowerCase(),
      },
    ])
    const query = {
      fromBlock: 1n,
      toBlock: 10n,
      cursor: requestCursor(),
      grantId: g,
      campaignId: c,
      account: a,
      limit: 2,
    }
    const f = fixture(source)
    const read = requireHistory(f.actions)
    expect(await read(query)).toEqual(expectedPage(source))
    expect(f.requests).toEqual([
      {
        method: 'diesis_getPatronHistory',
        params: [
          {
            fromBlock: 1,
            toBlock: 10,
            cursor: {
              anchorBlockNumber: 10,
              anchorBlockHash: hash(10),
              blockNumber: 4,
              transactionIndex: 0,
              logIndex: 0,
            },
            grantId: g,
            campaignId: c,
            account: a,
            limit: 2,
          },
        ],
      },
    ])
  })
  it('snapshots mutable query filters/cursor/wire before a delayed response', async () => {
    const gate = deferred<unknown>()
    const requests: Request[] = []
    const actions = patronageActions({
      request: async (request: Request) => {
        requests.push(request)
        return gate.promise
      },
    } as never) as unknown as HistoryMethods
    const query = {
      fromBlock: 1n,
      toBlock: 10n,
      grantId: grant,
      cursor: requestCursor(),
      limit: 1,
    }
    const pending = requireHistory(actions)(query)
    query.fromBlock = 9n
    query.toBlock = 9n
    query.grantId = hash(90)
    query.cursor.blockNumber = 9n
    query.cursor.anchorBlockHash = hash(90)
    query.limit = 256
    gate.resolve(page())
    expect(await pending).toEqual(expectedPage(page()))
    expect(requests).toEqual([
      {
        method: 'diesis_getPatronHistory',
        params: [
          {
            fromBlock: 1,
            toBlock: 10,
            grantId: grant,
            cursor: {
              anchorBlockNumber: 10,
              anchorBlockHash: hash(10),
              blockNumber: 4,
              transactionIndex: 0,
              logIndex: 0,
            },
            limit: 1,
          },
        ],
      },
    ])
  })
})

describe('request preflight one-fault categories and bounds', () => {
  it('enforces strict own-data records and rejects unknown/symbol keys and getters on query and cursor', async () => {
    await badQuery({ scanBudget: 4096 }, 'query')
    await badQuery({ [Symbol('unknown')]: 1 }, 'query')
    await badQuery(inheritedField({ limit: 1 }, 'limit'), 'query')
    await badQuery({ cursor: requestCursor({ unknown: 0 }) }, 'cursor')
    await badQuery(
      { cursor: { ...requestCursor(), [Symbol('extra')]: true } },
      'cursor',
    )
    await badQuery(
      { cursor: inheritedField(requestCursor(), 'blockNumber') },
      'cursor',
    )

    let queryEvaluations = 0
    const withGetter = {}
    Object.defineProperty(withGetter, 'grantId', {
      enumerable: true,
      get() {
        queryEvaluations++
        return grant
      },
    })
    await badQuery(withGetter, 'query')
    expect(queryEvaluations).toBe(0)

    let cursorEvaluations = 0
    const accessorCursor = requestCursor()
    Object.defineProperty(accessorCursor, 'blockNumber', {
      enumerable: true,
      get() {
        cursorEvaluations++
        return 4n
      },
    })
    await badQuery({ cursor: accessorCursor }, 'cursor')
    expect(cursorEvaluations).toBe(0)
  })

  it('rejects malformed query shapes, filters, block heights, and limits before IO', async () => {
    for (const value of [null, [], false, 3, 'query'])
      await badQuery(value, 'query')
    for (const key of ['grantId', 'campaignId', 'account', 'cursor'])
      await badQuery({ [key]: null }, 'query')
    for (const key of ['grantId', 'campaignId']) {
      for (const value of [
        '0x1',
        `0X${'a'.repeat(64)}`,
        `0x${'g'.repeat(64)}`,
        ` ${grant}`,
        [grant],
        false,
      ])
        await badQuery({ [key]: value }, 'query')
    }
    for (const value of [
      `0x${'1'.repeat(39)}`,
      `0x${'g'.repeat(40)}`,
      [account],
      3,
    ])
      await badQuery({ account: value }, 'query')

    const badBlocks = [
      0,
      '1',
      1.5,
      -1n,
      u64Max,
      u64Max + 1n,
      BigInt(maxSafe) + 1n,
      null,
      false,
    ]
    for (const key of ['fromBlock', 'toBlock']) {
      for (const value of badBlocks) await badQuery({ [key]: value }, 'integer')
    }
    for (const value of [257, -1, 1.5, '1', null, Infinity, NaN, 1n])
      await badQuery({ limit: value }, 'integer')
  })

  it('accepts valid block endpoints, span bounds, and limits while rejecting invalid ranges', async () => {
    for (const value of [0n, BigInt(maxSafe)]) {
      for (const key of ['fromBlock', 'toBlock']) {
        const f = fixture(page([]))
        await requireHistory(f.actions)({ [key]: value })
        expect(f.requests[0]).toEqual({
          method: 'diesis_getPatronHistory',
          params: [{ [key]: Number(value), limit: 0 }],
        })
      }
    }
    for (const limit of [0, 1, 256]) {
      const f = fixture(page([]))
      await requireHistory(f.actions)({ limit })
      expect(f.requests[0].params).toEqual([{ limit }])
    }
    const f = fixture(page([]))
    await requireHistory(f.actions)({ fromBlock: 1n, toBlock: 10000n })
    expect(f.requests[0].params).toEqual([
      { fromBlock: 1, toBlock: 10000, limit: 0 },
    ])
    await badQuery({ fromBlock: 10n, toBlock: 1n }, 'query')
    await badQuery({ fromBlock: 0n, toBlock: 10000n }, 'query')
  })

  it('validates request cursor fields, integer bounds, and endpoint membership', async () => {
    for (const value of [[], false, 'cursor', 3])
      await badQuery({ cursor: value }, 'cursor')
    for (const key of cursorFields) {
      const missing = requestCursor()
      delete missing[key]
      await badQuery({ cursor: missing }, 'cursor')
    }
    for (const anchorBlockHash of ['0x1', null, undefined, [hash(10)]])
      await badQuery({ cursor: requestCursor({ anchorBlockHash }) }, 'cursor')

    const badBlocks = [0, '1', -1n, BigInt(maxSafe) + 1n, null, undefined]
    for (const key of ['anchorBlockNumber', 'blockNumber']) {
      for (const value of badBlocks)
        await badQuery({ cursor: requestCursor({ [key]: value }) }, 'integer')
    }
    for (const key of ['transactionIndex', 'logIndex']) {
      for (const value of [0, u32Max]) {
        const f = direct(page([]))
        await requireHistory(f.actions)({
          cursor: requestCursor({ [key]: value }),
        })
        expect(f.requests).toHaveLength(1)
      }
      for (const value of [
        -1,
        1.5,
        NaN,
        Infinity,
        u32Max + 1,
        0n,
        '0',
        null,
        undefined,
      ])
        await badQuery({ cursor: requestCursor({ [key]: value }) }, 'integer')
    }

    await badQuery({ cursor: requestCursor({ blockNumber: 11n }) }, 'cursor')
    await badQuery({ fromBlock: 5n, cursor: requestCursor() }, 'cursor')
    await badQuery({ toBlock: 3n, cursor: requestCursor() }, 'cursor')

    const f = fixture(page([]))
    await requireHistory(f.actions)({
      fromBlock: 4n,
      toBlock: 4n,
      cursor: requestCursor(),
    })
    expect(f.requests[0].params).toEqual([
      {
        fromBlock: 4,
        toBlock: 4,
        cursor: {
          anchorBlockNumber: 10,
          anchorBlockHash: hash(10),
          blockNumber: 4,
          transactionIndex: 0,
          logIndex: 0,
        },
        limit: 0,
      },
    ])
  })

  it('normalizes raw request -0 ordinals and limit before JSON crosses viem', async () => {
    const f = fixture(page([]))
    await requireHistory(f.actions)({
      limit: -0,
      cursor: requestCursor({ transactionIndex: -0, logIndex: -0 }),
    })
    const raw = (f.rawRequests[0].params as RecordValue[])[0]
    expect(raw.limit).toBe(0)
    expect(Object.is(raw.limit, -0)).toBe(false)
    for (const key of ['transactionIndex', 'logIndex']) {
      expect(raw.cursor[key]).toBe(0)
      expect(Object.is(raw.cursor[key], -0)).toBe(false)
    }
  })

  it('preserves request dual-fault error-category precedence', async () => {
    const cases: Array<{ value: unknown; category: Category }> = [
      {
        value: { extra: true, cursor: requestCursor({ logIndex: NaN }) },
        category: 'query',
      },
      { value: { grantId: null, limit: NaN }, category: 'query' },
      { value: { grantId: null, cursor: {} }, category: 'query' },
      { value: { cursor: {}, limit: NaN }, category: 'cursor' },
      {
        value: {
          grantId: '0x1',
          cursor: requestCursor({ anchorBlockHash: '0x1' }),
        },
        category: 'query',
      },
      { value: { grantId: '0x1', limit: NaN }, category: 'integer' },
      {
        value: { fromBlock: 9n, toBlock: 2n, cursor: requestCursor() },
        category: 'cursor',
      },
    ]
    for (const { value, category } of cases) await badQuery(value, category)
  })
})

describe('direct page structural/integer/event decoding', () => {
  it('accepts all schema event kinds and nullable fields', async () => {
    const firstSource = page()
    const f0 = fixture(firstSource)
    const result = await requireHistory(f0.actions)()
    expect(result).toEqual(expectedPage(firstSource))
    expect(result.events[0].topics[2]).toBe(
      `0x${'00'.repeat(12)}${account.slice(2)}`,
    )
    expect(result.events[0].campaignId).toBeNull()
    expect(result.next).toBeNull()

    for (const kind of kinds) {
      const source = page([{ ...event(), kind }])
      expect(await requireHistory(fixture(source).actions)()).toEqual(
        expectedPage(source),
      )
    }
  })

  it('refuses invalid page, event, and next record shapes and missing required fields', async () => {
    for (const value of [null, undefined, [], false, 2, 'page'])
      await badPage(value, 'page')
    for (const value of [null, undefined, [], false, 2, 'event'])
      await badPage(page([value as any]), 'event')
    for (const value of [undefined, [], false, 2, 'next'])
      await badPage({ ...page(), next: value }, 'continuation', { limit: 1 })

    for (const key of pageFields) {
      const missing = page()
      delete missing[key]
      await badPage(missing, 'page')
    }
    for (const key of eventFields) {
      const missing = event()
      delete missing[key]
      await badPage(page([missing]), 'event')
    }
    for (const key of cursorFields) {
      const next = nextCursor()
      delete next[key]
      await badPage({ ...page(), next }, 'continuation', { limit: 1 })
    }
    await badPage(inheritedField(page(), 'anchorBlockHash'), 'page')

    for (const place of ['page', 'event', 'next', 'topic'] as const) {
      let evaluations = 0
      const value = page()
      let target: object = value
      let key: PropertyKey = 'anchorBlockNumber'
      if (place === 'event') {
        target = value.events[0]
        key = 'kind'
      } else if (place === 'next') {
        value.next = nextCursor()
        target = value.next
        key = 'blockNumber'
      } else if (place === 'topic') {
        target = value.events[0].topics
        key = '0'
      }
      Object.defineProperty(target, key, {
        enumerable: true,
        get() {
          evaluations++
          return 1
        },
      })
      await badPage(
        value,
        place === 'page' ? 'page' : place === 'next' ? 'continuation' : 'event',
        { limit: 1 },
      )
      expect(evaluations).toBe(0)
    }
  })

  it('refuses invalid page, event, and next integer fields and unsafe JSON u64s', async () => {
    const numberFaults = [
      -1,
      0.5,
      NaN,
      Infinity,
      maxSafe + 1,
      '5',
      '0x5',
      5n,
      null,
      undefined,
    ]
    for (const key of ['anchorBlockNumber', 'retentionFloorBlockNumber']) {
      for (const value of numberFaults)
        await badPage({ ...page(), [key]: value }, 'integer')
    }
    for (const key of ['blockNumber', 'transactionIndex', 'logIndex']) {
      for (const value of numberFaults)
        await badPage(page([{ ...event(), [key]: value }]), 'integer')
      if (key !== 'blockNumber')
        await badPage(page([{ ...event(), [key]: u32Max + 1 }]), 'integer')
    }
    for (const key of [
      'anchorBlockNumber',
      'blockNumber',
      'transactionIndex',
      'logIndex',
    ]) {
      for (const value of numberFaults)
        await badPage(
          { ...page(), next: nextCursor(event(), { [key]: value }) },
          'integer',
          { limit: 1 },
        )
      if (key.endsWith('Index'))
        await badPage(
          { ...page(), next: nextCursor(event(), { [key]: u32Max + 1 }) },
          'integer',
          { limit: 1 },
        )
    }

    const f = fixture({ ...page([]), anchorBlockNumber: maxSafe + 1 })
    const read = requireHistory(f.actions)
    await rejected(() => read(), 'integer')
    expect(f.requests).toEqual([
      { method: 'diesis_getPatronHistory', params: [{ limit: 0 }] },
    ])
  })

  it('accepts zero/MAX_SAFE_INTEGER wire heights and u32max ordinals', async () => {
    for (const height of [0, maxSafe]) {
      const row = { ...event(height, u32Max, u32Max), blockHash: hash(7) }
      const source = {
        ...page([row]),
        anchorBlockNumber: height,
        anchorBlockHash: hash(7),
        retentionFloorBlockNumber: height,
        retentionFloorBlockHash: hash(7),
      }
      const f = fixture(source)
      expect(await requireHistory(f.actions)()).toEqual(expectedPage(source))
    }

    const negZeroRow = { ...event(0, -0, -0), blockHash: hash(0) }
    const negZeroSource = {
      ...page([negZeroRow]),
      anchorBlockNumber: -0,
      anchorBlockHash: hash(0),
      retentionFloorBlockNumber: -0,
      retentionFloorBlockHash: hash(0),
      next: nextCursor(negZeroRow, {
        anchorBlockNumber: -0,
        anchorBlockHash: hash(0),
        blockNumber: -0,
        transactionIndex: -0,
        logIndex: -0,
      }),
    }
    const negZeroResult = await requireHistory(direct(negZeroSource).actions)({
      limit: 1,
    })
    expect(negZeroResult).toEqual(expectedPage(negZeroSource))
    expect(negZeroResult.anchorBlockNumber).toBe(0n)
    expect(negZeroResult.events[0].blockNumber).toBe(0n)
    for (const holder of [negZeroResult.events[0], negZeroResult.next])
      for (const key of ['transactionIndex', 'logIndex'])
        expect(Object.is(holder[key], -0)).toBe(false)
  })

  it('projects fresh exact output fields/arrays without altering or aliasing server values', async () => {
    const source = { ...page(), next: nextCursor(), extra: 'ignored' }
    source.events[0].extra = true
    source.next.extra = true
    const f = direct(source)
    const result = await requireHistory(f.actions)({ limit: 1 })
    expect(result).toEqual(expectedPage(source))
    expect(result).not.toBe(source)
    expect(result.events).not.toBe(source.events)
    expect(result.events[0]).not.toBe(source.events[0])
    expect(result.events[0].topics).not.toBe(source.events[0].topics)
    expect(result.next).not.toBe(source.next)
    expect(Object.keys(result).sort()).toEqual([...pageFields].sort())
    expect(Object.keys(result.events[0]).sort()).toEqual(
      [...eventFields].sort(),
    )
    expect(Object.keys(result.next).sort()).toEqual([...cursorFields].sort())
    result.events[0].topics[0] = hash(88)
    result.next.logIndex = 99
    expect(source.events[0].topics[0]).toBe(hash(999))
    expect(source.next.logIndex).toBe(0)
    expect(source.extra).toBe('ignored')
    expect(source.events[0].extra).toBe(true)
  })

  it('refuses malformed hashes, nullable fields, event kinds, and next anchor hash', async () => {
    for (const key of ['anchorBlockHash', 'retentionFloorBlockHash']) {
      for (const value of ['0x1', [hash(1)], null, false])
        await badPage({ ...page(), [key]: value }, 'page')
    }
    for (const key of ['blockHash', 'transactionHash']) {
      for (const value of ['0x1', [hash(1)], null, false])
        await badPage(page([{ ...event(), [key]: value }]), 'event')
    }
    for (const key of ['grantId', 'campaignId', 'account']) {
      const source = page([{ ...event(), [key]: null }])
      expect(await requireHistory(fixture(source).actions)()).toEqual(
        expectedPage(source),
      )
      for (const value of ['0x1', [], false, undefined])
        await badPage(page([{ ...event(), [key]: value }]), 'event')
    }
    for (const value of ['unknown', null, ['grantContributed'], 1])
      await badPage(page([{ ...event(), kind: value }]), 'event')
    for (const anchorBlockHash of ['0x1', null, undefined, [hash(10)]])
      await badPage(
        { ...page(), next: nextCursor(event(), { anchorBlockHash }) },
        'continuation',
        { limit: 1 },
      )
  })
})

describe('bounded dense events/topics/data', () => {
  it('accepts dense events up to limit 256 and rejects overflow or nonarray/sparse events', async () => {
    for (const count of [0, 1, 256]) {
      const source = page(
        Array.from({ length: count }, (_, index) => event(5, 0, index)),
      )
      expect(
        await requireHistory(fixture(source).actions)({ limit: 0 }),
      ).toEqual(expectedPage(source))
    }
    await badPage(page([event(5, 0, 0), event(5, 0, 1)]), 'page', { limit: 1 })
    await badPage(
      page(Array.from({ length: 257 }, (_, index) => event(5, 0, index))),
      'page',
    )
    for (const value of [null, false, {}, new Array(1)])
      await badPage({ ...page(), events: value }, 'page')
    const inheritedEvents = new Array(1)
    Object.setPrototypeOf(
      inheritedEvents,
      Object.assign(Object.create(Array.prototype), { 0: event() }),
    )
    await badPage({ ...page(), events: inheritedEvents }, 'page')
    let slotEvaluations = 0
    const accessorEvents = [event()]
    Object.defineProperty(accessorEvents, '0', {
      get() {
        slotEvaluations++
        return event()
      },
    })
    await badPage({ ...page(), events: accessorEvents }, 'page')
    expect(slotEvaluations).toBe(0)
  })

  it('validates topic count/format and data byte bounds', async () => {
    for (const count of [1, 4]) {
      const source = page([
        {
          ...event(),
          topics: Array.from({ length: count }, (_, index) => hash(index)),
        },
      ])
      expect(await requireHistory(fixture(source).actions)()).toEqual(
        expectedPage(source),
      )
    }
    for (const value of [
      [],
      Array(5).fill(hash(1)),
      null,
      false,
      {},
      ['0x1'],
      new Array(1),
    ])
      await badPage(page([{ ...event(), topics: value }]), 'event')

    for (const bytes of [0, 65536]) {
      const source = page([{ ...event(), data: `0x${'ab'.repeat(bytes)}` }])
      expect(await requireHistory(fixture(source).actions)()).toEqual(
        expectedPage(source),
      )
    }
    for (const value of [
      '0xa',
      '0xgg',
      'ab',
      null,
      [],
      false,
      `0x${'ab'.repeat(65537)}`,
    ])
      await badPage(page([{ ...event(), data: value }]), 'event')
  })
})

describe('index identity/order/range/filter and continuation contracts', () => {
  it('accepts floor/anchor boundary hashes and multiple ordered events in one block', async () => {
    const source = page([
      event(1),
      event(5, 0, 0),
      event(5, 0, 1),
      event(5, 1, 0),
      event(10),
    ])
    const f = fixture(source)
    expect(
      await requireHistory(f.actions)({ fromBlock: 1n, toBlock: 10n }),
    ).toEqual(expectedPage(source))
  })
  it('compares same-height/floor/anchor hash bytes case-insensitively while retaining report spelling', async () => {
    const upper = `0x${'Ab'.repeat(32)}`
    const lower = upper.toLowerCase()
    const source = {
      ...page([
        { ...event(10, 0, 0), blockHash: lower },
        { ...event(10, 0, 1), blockHash: upper },
      ]),
      anchorBlockHash: upper,
      retentionFloorBlockNumber: 10,
      retentionFloorBlockHash: lower,
    }
    const f = fixture(source)
    expect(await requireHistory(f.actions)()).toEqual(expectedPage(source))
  })
  it('accepts future-from empty terminal report without synthesizing range/finality claims', async () => {
    const f = fixture(page([]))
    expect(await requireHistory(f.actions)({ fromBlock: 11n })).toEqual(
      expectedPage(page([])),
    )
  })
  it('rejects floor above anchor as page and equal-height differing valid hashes as identity', async () => {
    await badPage({ ...page([]), retentionFloorBlockNumber: 11 }, 'page')
    await badPage(
      {
        ...page([]),
        retentionFloorBlockNumber: 10,
        retentionFloorBlockHash: hash(99),
      },
      'identity',
    )
    const source = {
      ...page([]),
      retentionFloorBlockNumber: 10,
      retentionFloorBlockHash: hash(10),
    }
    const f = fixture(source)
    expect(await requireHistory(f.actions)()).toEqual(expectedPage(source))
  })
  it('rejects strict key order regressions as page', async () => {
    for (const rows of [
      [event(), event()],
      [event(5, 0, 1), event(5, 0, 0)],
      [event(5, 1, 0), event(5, 0, 9)],
      [event(6), event(5)],
    ])
      await badPage(page(rows), 'page')
  })
  it('refuses semantic range, block-hash, and cursor-anchor contradictions as identity', async () => {
    const contradictions = [
      { source: page([event(0)]), query: undefined },
      { source: page([event(11)]), query: undefined },
      { source: page(), query: { fromBlock: 6n } },
      { source: page(), query: { toBlock: 4n } },
      {
        source: page([{ ...event(1), blockHash: hash(99) }]),
        query: undefined,
      },
      {
        source: page([{ ...event(10), blockHash: hash(99) }]),
        query: undefined,
      },
      {
        source: page([
          event(5, 0, 0),
          { ...event(5, 0, 1), blockHash: hash(99) },
        ]),
        query: undefined,
      },
      {
        source: { ...page(), anchorBlockNumber: 11 },
        query: { cursor: requestCursor() },
      },
      {
        source: { ...page(), anchorBlockHash: hash(99) },
        query: { cursor: requestCursor() },
      },
      {
        source: page(),
        query: { cursor: requestCursor({ blockNumber: 5n }) },
      },
      {
        source: page(),
        query: { cursor: requestCursor({ blockNumber: 6n }) },
      },
    ]
    for (const { source, query } of contradictions)
      await badPage(source, 'identity', query)
  })
  it('enforces grantId, campaignId, and account filters independently with null/mismatch refusal', async () => {
    for (const field of ['grantId', 'campaignId', 'account'] as const) {
      const filter =
        field === 'account' ? account : field === 'grantId' ? grant : campaign
      const row = { ...event(), [field]: filter }
      const source = page([row])
      expect(
        await requireHistory(fixture(source).actions)({ [field]: filter }),
      ).toEqual(expectedPage(source))
      await badPage(page([{ ...row, [field]: null }]), 'identity', {
        [field]: filter,
      })
      await badPage(
        page([
          { ...row, [field]: field === 'account' ? otherAccount : hash(99) },
        ]),
        'identity',
        { [field]: filter },
      )
    }
  })
  it('accepts mixed-case byte identities and enforces conjunctive filters', async () => {
    const g = `0x${'Ab'.repeat(32)}`
    const c = `0x${'Cd'.repeat(32)}`
    const a = `0x${'Ab'.repeat(20)}`
    const source = page([
      {
        ...event(),
        grantId: g.toLowerCase(),
        campaignId: c.toLowerCase(),
        account: a.toLowerCase(),
        blockHash: `0x${'Ef'.repeat(32)}`,
      },
    ])
    const query = { grantId: g, campaignId: c, account: a }
    const f = fixture(source)
    expect(await requireHistory(f.actions)(query)).toEqual(expectedPage(source))
    await badPage(
      page([{ ...source.events[0], campaignId: hash(99) }]),
      'identity',
      query,
    )
    const anchor = `0x${'Ab'.repeat(32)}`
    const anchored = { ...page([]), anchorBlockHash: anchor.toLowerCase() }
    const resumed = fixture(anchored)
    expect(
      await requireHistory(resumed.actions)({
        cursor: requestCursor({ anchorBlockHash: anchor }),
      }),
    ).toEqual(expectedPage(anchored))
  })
  it('accepts advanced retained floor at unchanged resumed anchor', async () => {
    const source = {
      ...page([event(6)]),
      retentionFloorBlockNumber: 5,
      retentionFloorBlockHash: hash(5),
    }
    const f = fixture(source)
    expect(
      await requireHistory(f.actions)({
        cursor: requestCursor({ blockNumber: 5n }),
      }),
    ).toEqual(expectedPage(source))
  })
  it('returns two manual contiguous source-shaped pages with a fixed retained anchor, then terminal null', async () => {
    const first = { ...page([event(5)]), next: nextCursor(event(5)) }
    const second = page([event(6)])
    const requests: Request[] = []
    let count = 0
    const base = createPublicClient({
      transport: custom(
        {
          request: async (request) => {
            requests.push(jsonBoundary(request))
            return jsonBoundary(count++ === 0 ? first : second)
          },
        },
        { retryCount: 0 },
      ),
    })
    const read = requireHistory(
      base.extend(patronageActions) as unknown as HistoryMethods,
    )
    const one = await read({
      fromBlock: 1n,
      toBlock: 10n,
      grantId: grant,
      limit: 1,
    })
    expect(count).toBe(1)
    expect(one).toEqual(expectedPage(first))
    const two = await read({
      fromBlock: 1n,
      toBlock: 10n,
      grantId: grant,
      cursor: one.next,
      limit: 1,
    })
    expect(two).toEqual(expectedPage(second))
    expect(two.next).toBeNull()
    expect(count).toBe(2)
    expect(requests).toEqual([
      {
        method: 'diesis_getPatronHistory',
        params: [{ fromBlock: 1, toBlock: 10, grantId: grant, limit: 1 }],
      },
      {
        method: 'diesis_getPatronHistory',
        params: [
          {
            fromBlock: 1,
            toBlock: 10,
            grantId: grant,
            cursor: {
              anchorBlockNumber: 10,
              anchorBlockHash: hash(10),
              blockNumber: 5,
              transactionIndex: 0,
              logIndex: 0,
            },
            limit: 1,
          },
        ],
      },
    ])
  })
  it('accepts fixed-anchor history after linear extension without automatically reanchoring', async () => {
    const source = page([event(6)])
    const f = fixture(source)
    expect(
      await requireHistory(f.actions)({
        toBlock: 11n,
        cursor: requestCursor({ blockNumber: 5n }),
      }),
    ).toEqual(expectedPage(source))
    expect(f.requests).toHaveLength(1)
  })
  it('accepts a full final next:null page and synthesizes no continuation', async () => {
    const f = fixture(page())
    const result = await requireHistory(f.actions)({ limit: 1 })
    expect(result.next).toBeNull()
    expect(f.requests).toHaveLength(1)
  })
  it('rejects continuation contradictions for empty, partial, anchor, or last-row mismatch', async () => {
    const cases = [
      { source: { ...page([]), next: nextCursor() }, query: { limit: 1 } },
      { source: { ...page(), next: nextCursor() }, query: { limit: 2 } },
      {
        source: {
          ...page(),
          next: nextCursor(event(), { anchorBlockNumber: 11 }),
        },
        query: { limit: 1 },
      },
      {
        source: {
          ...page(),
          next: nextCursor(event(), { anchorBlockHash: hash(99) }),
        },
        query: { limit: 1 },
      },
      {
        source: { ...page(), next: nextCursor(event(), { blockNumber: 6 }) },
        query: { limit: 1 },
      },
      {
        source: {
          ...page(),
          next: nextCursor(event(), { transactionIndex: 1 }),
        },
        query: { limit: 1 },
      },
      {
        source: { ...page(), next: nextCursor(event(), { logIndex: 1 }) },
        query: { limit: 1 },
      },
      {
        source: { ...page([]), next: nextCursor(event(4)) },
        query: { limit: 1, cursor: requestCursor() },
      },
    ]
    for (const { source, query } of cases)
      await badPage(source, 'continuation', query)
  })
  it('classifies nonempty resumed first<=cursor and matching last<=cursor as identity, not continuation', async () => {
    await badPage({ ...page(), next: nextCursor() }, 'identity', {
      limit: 1,
      cursor: requestCursor({ blockNumber: 5n }),
    })
  })
})

describe('response ordered phase precedence, source-index errors and no fallback', () => {
  it('preserves response dual-fault error-category precedence', async () => {
    const missingPageField = page([{ ...event(), blockNumber: maxSafe + 1 }])
    delete missingPageField.anchorBlockHash
    const missingEventField = event()
    delete missingEventField.kind
    const cases: Array<{
      source: unknown
      category: Category
      query?: RecordValue
    }> = [
      { source: missingPageField, category: 'page' },
      {
        source: {
          ...page([missingEventField]),
          anchorBlockNumber: maxSafe + 1,
        },
        category: 'event',
      },
      {
        source: { ...page(), anchorBlockNumber: maxSafe + 1, next: {} },
        category: 'continuation',
        query: { limit: 1 },
      },
      {
        source: {
          ...page(),
          next: nextCursor(event(), {
            logIndex: u32Max + 1,
            anchorBlockHash: hash(99),
          }),
        },
        category: 'integer',
        query: { limit: 1 },
      },
      {
        source: {
          ...page([{ ...event(), topics: [] }]),
          anchorBlockNumber: maxSafe + 1,
        },
        category: 'event',
      },
      {
        source: page([{ ...event(), logIndex: NaN, kind: 'unknown' }]),
        category: 'integer',
      },
      {
        source: {
          ...page([{ ...event(), kind: 'unknown' }]),
          retentionFloorBlockNumber: 11,
          next: nextCursor(event(), { anchorBlockHash: hash(99) }),
        },
        category: 'event',
        query: { limit: 1 },
      },
      {
        source: {
          ...page([event(), event()]),
          next: nextCursor(event(), { anchorBlockHash: hash(99) }),
        },
        category: 'page',
        query: { limit: 2, grantId: hash(99) },
      },
      {
        source: { ...page(), next: nextCursor(event(), { logIndex: 1 }) },
        category: 'identity',
        query: { limit: 1, grantId: hash(99) },
      },
    ]
    for (const { source, category, query } of cases)
      await badPage(source, category, query)
  })

  it.each([
    {
      name: 'unconfigured index',
      message: 'Patron history reader is not configured',
    },
    { name: 'unavailable index', message: 'Patron history index unavailable' },
    {
      name: 'retained anchor membership',
      message: 'Patron history cursor anchor is no longer retained',
    },
    {
      name: 'fixed4096 scan/lookahead cap',
      message: 'Patron history scan budget exceeded',
    },
  ])(
    'propagates real viem native-shaped -32603 $name once without fallback',
    async ({ message }) => {
      const requests: Request[] = []
      const nativeError = { code: -32603, message }
      const base = createPublicClient({
        transport: custom(
          {
            request: async (request) => {
              requests.push(jsonBoundary(request))
              throw nativeError
            },
          },
          { retryCount: 0 },
        ),
      })
      const read = requireHistory(
        base.extend(patronageActions) as unknown as HistoryMethods,
      )
      let failure: unknown
      try {
        await read()
      } catch (error) {
        failure = error
      }
      expect(failure).toBeInstanceOf(InternalRpcError)
      expect((failure as InternalRpcError).code).toBe(-32603)
      expect((failure as Error).message).toContain(message)
      expect((failure as InternalRpcError).cause).toBe(nativeError)
      expect(requests).toEqual([
        { method: 'diesis_getPatronHistory', params: [{ limit: 0 }] },
      ])
    },
  )
  it('propagates direct request sentinel identity and permits only a later manual narrower query', async () => {
    const sentinel = new Error(
      'synthetic source-shaped scan-cap failure, not a live receipt',
    )
    const requests: Request[] = []
    let fail = true
    const actions = patronageActions({
      request: async (request: Request) => {
        requests.push(request)
        if (fail) throw sentinel
        return page([])
      },
    } as never) as unknown as HistoryMethods
    const read = requireHistory(actions)
    await expect(read({ fromBlock: 1n, toBlock: 10000n })).rejects.toBe(
      sentinel,
    )
    expect(requests).toHaveLength(1)
    fail = false
    expect(await read({ fromBlock: 1n, toBlock: 2n })).toEqual(
      expectedPage(page([])),
    )
    expect(requests).toEqual([
      {
        method: 'diesis_getPatronHistory',
        params: [{ fromBlock: 1, toBlock: 10000, limit: 0 }],
      },
      {
        method: 'diesis_getPatronHistory',
        params: [{ fromBlock: 1, toBlock: 2, limit: 0 }],
      },
    ])
  })
})
