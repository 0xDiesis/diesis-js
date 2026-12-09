import { createPublicClient, custom, type Hex } from 'viem'
import {
  diesisPublicActions,
  patronageActions as rootPatronageActions,
  type DiesisPublicActions,
  type GasGrant,
  type GetPatronHistoryParams,
  type PatronEventKind,
  type PatronHistoryCursor,
  type PatronHistoryEvent,
  type PatronHistoryPage,
} from '../../src/index.js'
import {
  patronageActions,
  type PatronageActions,
  type GasGrant as SubpathGasGrant,
  type GetPatronHistoryParams as SubpathGetPatronHistoryParams,
  type PatronEventKind as SubpathPatronEventKind,
  type PatronHistoryCursor as SubpathPatronHistoryCursor,
  type PatronHistoryEvent as SubpathPatronHistoryEvent,
  type PatronHistoryPage as SubpathPatronHistoryPage,
} from '../../src/patronage/index.js'

const first: Hex = `0x${'01'.padStart(64, '0')}`
const grantIds: readonly Hex[] = [first]
const publicClient = createPublicClient({
  transport: custom(
    {
      request: async () => {
        throw new Error('type fixture only')
      },
    },
    { retryCount: 0 },
  ),
}).extend(diesisPublicActions)
const leafClient = createPublicClient({
  transport: custom(
    {
      request: async () => {
        throw new Error('type fixture only')
      },
    },
    { retryCount: 0 },
  ),
}).extend(patronageActions)
const rootLeafClient = createPublicClient({
  transport: custom(
    {
      request: async () => {
        throw new Error('type fixture only')
      },
    },
    { retryCount: 0 },
  ),
}).extend(rootPatronageActions)

export function requests(
  publicActions: DiesisPublicActions,
  leafActions: PatronageActions,
) {
  const single: Promise<GasGrant> = publicClient.getGrant({ grantId: first })
  const batch: Promise<GasGrant[]> = publicClient.getGrants({ grantIds })
  const leafSingle: Promise<SubpathGasGrant> = leafClient.getGrant({
    grantId: first,
  })
  const leafBatch: Promise<SubpathGasGrant[]> = leafClient.getGrants({
    grantIds,
  })
  const rootLeafBatch: Promise<GasGrant[]> = rootLeafClient.getGrants({
    grantIds,
  })
  const publicTypeBatch: Promise<GasGrant[]> = publicActions.getGrants({
    grantIds,
  })
  const leafTypeBatch: Promise<SubpathGasGrant[]> = leafActions.getGrants({
    grantIds,
  })
  return {
    single,
    batch,
    leafSingle,
    leafBatch,
    rootLeafBatch,
    publicTypeBatch,
    leafTypeBatch,
  }
}

export function quantities(grant: GasGrant, subpath: SubpathGasGrant) {
  const balance: bigint = grant.balance
  const totalContributed: bigint = grant.totalContributed
  const totalSpent: bigint = grant.totalSpent
  const paused: boolean = grant.paused
  const rootCompatible: GasGrant = subpath
  const subpathCompatible: SubpathGasGrant = grant
  // @ts-expect-error quantities cannot accept JSON numbers
  grant.balance = 1
  // @ts-expect-error contributed quantity cannot accept JSON numbers
  grant.totalContributed = 1
  // @ts-expect-error spent quantity cannot accept JSON numbers
  grant.totalSpent = 1
  // @ts-expect-error paused remains boolean
  subpath.paused = 'false'
  return {
    balance,
    totalContributed,
    totalSpent,
    paused,
    rootCompatible,
    subpathCompatible,
  }
}

export function invalidRequests(maybe: GasGrant | null) {
  // @ts-expect-error a grant ID is hexadecimal text, not bigint
  publicClient.getGrant({ grantId: 1n })
  // @ts-expect-error grantIds is a readonly Hex array, not a scalar
  publicClient.getGrants({ grantIds: first })
  // @ts-expect-error subpath array items are hexadecimal text
  leafClient.getGrants({ grantIds: [1] })
  // @ts-expect-error getGrant never returns a synthetic nullable GrantInfo
  const required: GasGrant = maybe
  return required
}

export function historyRequests(
  publicActions: DiesisPublicActions,
  leafActions: PatronageActions,
) {
  const cursor: PatronHistoryCursor = {
    anchorBlockNumber: 10n,
    anchorBlockHash: first,
    blockNumber: 5n,
    transactionIndex: 0,
    logIndex: 1,
  }
  const params: GetPatronHistoryParams = {
    fromBlock: 1n,
    toBlock: 10n,
    cursor,
    limit: 2,
  }
  const publicHistory: Promise<PatronHistoryPage> =
    publicClient.getPatronHistory(params)
  const leafHistory: Promise<SubpathPatronHistoryPage> =
    leafClient.getPatronHistory(params)
  const rootLeafHistory: Promise<PatronHistoryPage> =
    rootLeafClient.getPatronHistory(params)
  const publicTypeHistory: Promise<PatronHistoryPage> =
    publicActions.getPatronHistory(params)
  const leafTypeHistory: Promise<SubpathPatronHistoryPage> =
    leafActions.getPatronHistory(params)
  const subpathCursor: SubpathPatronHistoryCursor = cursor
  const subpathParams: SubpathGetPatronHistoryParams = params
  return {
    publicHistory,
    leafHistory,
    rootLeafHistory,
    publicTypeHistory,
    leafTypeHistory,
    subpathCursor,
    subpathParams,
  }
}

export function historyFields(
  page: PatronHistoryPage,
  event: PatronHistoryEvent,
) {
  const height: bigint = page.anchorBlockNumber
  const floor: bigint = page.retentionFloorBlockNumber
  const eventHeight: bigint = event.blockNumber
  const transactionIndex: number = event.transactionIndex
  const logIndex: number = event.logIndex
  const grantId: Hex | null = event.grantId
  const campaignId: Hex | null = event.campaignId
  const account: Hex | null = event.account
  const next: PatronHistoryCursor | null = page.next
  const subpathEvent: SubpathPatronHistoryEvent = event
  const subpathPage: SubpathPatronHistoryPage = page
  const kind: SubpathPatronEventKind = event.kind
  const allKinds: readonly PatronEventKind[] = [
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
  return {
    height,
    floor,
    eventHeight,
    transactionIndex,
    logIndex,
    grantId,
    campaignId,
    account,
    next,
    subpathEvent,
    subpathPage,
    kind,
    allKinds,
  }
}

export function invalidHistoryTypes(
  page: PatronHistoryPage,
  cursor: PatronHistoryCursor,
  event: PatronHistoryEvent,
) {
  // @ts-expect-error public block input is bigint, not number
  const wrongBlock: GetPatronHistoryParams = { fromBlock: 1 }
  // @ts-expect-error cursor ordinals are numbers, not bigint
  const wrongOrdinal: PatronHistoryCursor = { ...cursor, logIndex: 1n }
  // @ts-expect-error the native event kind union is closed
  const wrongKind: PatronEventKind = 'unknown'
  // @ts-expect-error next is legitimately nullable
  const requiredNext: PatronHistoryCursor = page.next
  // @ts-expect-error nullable event identities cannot become required hashes
  const requiredGrant: Hex = event.grantId
  // @ts-expect-error response heights are decoded bigint values
  const numberHeight: number = event.blockNumber
  // @ts-expect-error a cursor requires all five fields
  publicClient.getPatronHistory({ cursor: { anchorBlockNumber: 10n } })
  // @ts-expect-error limit is a number, not hexadecimal text
  leafClient.getPatronHistory({ limit: '0x1' })
  return {
    wrongBlock,
    wrongOrdinal,
    wrongKind,
    requiredNext,
    requiredGrant,
    numberHeight,
  }
}
