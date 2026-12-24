<div align="center">

<img src="https://github.com/0xDiesis/diesis/raw/main/docs/diesis.png" alt="Diesis" width="120">

<pre>
 ___ ___ ___ ___ ___ ___
|   \_ _| __/ __|_ _/ __|
| |) | || _|\__ \| |\__ \
|___/___|___|___/___|___/
 -  -  -  -  -  -  -  -
</pre>

**The TypeScript SDK for Diesis**

Trade on the chain's built-in order books, let a sponsor pay your users' gas,
bundle transactions into one plan, and resolve `.ds` names. It all plugs into
the [viem](https://viem.sh) client you already use.

Chain ID `1980` · Token **DS** · Runtime **viem 2** · Language **TypeScript**

_Greek δίεσις: the smallest interval in music.<br>Diesis aims for the smallest interval between blocks._

</div>

---

## Why this SDK

Diesis builds trading, fee sponsorship, names, staking, and private transfers
into the chain itself. Each of those has its own RPC methods, precompile
addresses, and signing formats. This package wraps them so you call
`publicClient.exchange.getOrderBook()` instead of hand-encoding calldata.

- It extends viem clients with `.extend()`. No new client type to learn.
- Every system contract address and ABI ships as a typed constant.
- Signing helpers use the same EIP-712 field order and domains as the Rust
  node and the [Python SDK](https://github.com/0xDiesis/diesis-py). Both SDKs
  test their addresses and chain data against the same `canonical.json`.
- ABIs are generated from the Solidity sources for viem, wagmi, ethers, and
  web3.js.

## Install

Use Node `>=26.15.1` and pnpm `12.10.0`. The package is not on the npm registry.
The following immutable Git revision is an existing installed option and requires
authenticated Git access. It does not contain the new local reader or decoder.

```bash
pnpm add 'git+https://github.com/0xDiesis/diesis-js.git#8549f0c72da8a49658dca6d8ad10b247bc53f1a3' viem
```

Git installation runs `prepare` to compile TypeScript. Consume this source-only
work through its prebuilt local package after the repository's build and review:

```bash
pnpm add /absolute/path/to/diesis-sdk-0.2.0.tgz viem
```

The tarball contains compiled JavaScript, declarations, ABIs and canonical chain
data. Consumers do not need the contracts repository or ABI generator. For source
maintainers, `pnpm build` compiles the vendored bindings; ABI regeneration is a
separate `pnpm codegen` operation requiring the explicitly selected contracts
artifacts. Pack once after the final build with `pnpm pack --ignore-scripts`.
Run `node scripts/check-packed-consumer.mjs /absolute/path/to/diesis-sdk-0.2.0.tgz`
to install the artifact into a fresh consumer and check declarations and an
explicit deterministic HTTP RPC fixture. The delivery compatibility manifest
records exact source revisions and the package SHA-256. Fixture success is
package/request evidence, not running-node or financial-runtime qualification.
No new unpublished Git revision is an install option.

## Route and action authority

Read the [route/action matrix](docs/route-action-matrix.md) before choosing an
exchange submission path. It lists operation identities, method/version scope,
authoritative reads, missing action-level authority and unavailable behavior.
`getRuntimeCapabilities()` retains its execution/witness meaning.

## Structured signed-action errors

```typescript
import { decodeSignedActionError } from '@diesis/sdk/rpc-errors'

try {
  await walletClient.submitIntent({ intent })
} catch (cause) {
  const failure = decodeSignedActionError(cause)
  // Retain failure.original/code/message/data/cause for diagnostics.
  // Reconcile the original deterministic action identity before new submission.
  console.log(failure.status, failure.reason, failure.admission)
}
```

Version 1 accepts only `kind: 'signed-action-error'`, known reasons, their assigned
codes, `retryable: false` and `admission: 'unknown'`. Unknown versions, malformed
data, legacy raw errors and transport loss remain unknown. Wrapped viem causes
are preserved. English messages never grant retry/admission authority, and this
helper never dispatches. A timeout can hide an admitted submission.

## Ordinary on-chain Names observation

```typescript
import { readNativeName, type NativeNamesRpc } from '@diesis/sdk/names'

// Supply an explicit configured RPC adapter. It must enforce signal/deadline,
// bytes before buffering, redirect refusal and no provider fallback.
const rpc: NativeNamesRpc = configuredBoundedRpc
const observation = await readNativeName(
  rpc,
  {
    chainId: 1980,
    expectedGenesisHash: configuredGenesisHash,
    expectedRpcIdentity: configuredRpcRevision,
    current: () => requestGeneration === currentGeneration,
  },
  'alice.ds',
)
console.log(observation.owner, observation.recipient, observation.anchor)
```

This new local helper requires explicit ASCII `.ds` input, performs code and
registry checks with `{blockHash, requireCanonical: true}` selectors, then confirms
the same numbered hash/timestamp and chain/genesis/RPC identity. Unsupported
canonical selectors fail without a latest fallback. The total deadline is at
most 15 seconds and each response at most 262,144 bytes, with tighter caller bounds
allowed. The adapter must enforce those transport limits before decoding.

The version-1 wire uses decimal strings for block/timestamp/expiry/ownershipEpoch.
Owner and recipient are separate; expiry equality remains active, and zero expiry
is perpetual. Expired records can retain a stored recipient as observation data.
Unregistered, zero-record, no-resolver and unsupported custom-resolver states are
explicit. Missing code, wrong resolver registry, malformed replies and failed
reads throw `NativeNamesReadError`. No resolver or foreign suffix is guessed.

`verification: 'rpc-observation'` means a read observation. It is not certified
finality, an anti-reset guarantee or send authorization. Genesis is always
observed; an expected genesis/RPC identity is only verified when supplied. Wallets
must configure their own expected identity, retire stale generations, recheck
before review/approval and sign the exact reviewed address under existing policy.
No registration-secret, account or signing behavior changes here.

## Connect

**In short.** You make two clients. One reads from the chain. The other holds
your key and sends transactions. Diesis methods get added to both.

**Details.** `diesisPublicActions` adds exchange, bundle, patronage, privacy,
and node status reads. `diesisWalletActions` adds intent signing, synchronous
sends, and privacy writes. Both work with any viem transport. The `diesis` and
`diesisTestnet` chain objects carry the chain ID, native currency, and default
RPC URLs.

```typescript
import { createPublicClient, createWalletClient, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { diesis } from '@diesis/sdk/chains'
import { diesisPublicActions, diesisWalletActions } from '@diesis/sdk'

const publicClient = createPublicClient({
  chain: diesis,
  transport: http(),
}).extend(diesisPublicActions)

const walletClient = createWalletClient({
  account: privateKeyToAccount('0x...'),
  chain: diesis,
  transport: http(),
}).extend(diesisWalletActions)
```

| Network        | Chain ID | Export          |
| -------------- | -------- | --------------- |
| Diesis Mainnet | 1980     | `diesis`        |
| Diesis Testnet | 19803    | `diesisTestnet` |

`publicClient.getValidatorShareBinding({ validatorId: 1n, blockHash })`
observes the governed Position-to-ValidatorShare association at an exact
canonical block. Omit `blockHash` to select the current canonical head once.
The response retains decimal strings for chain identity, timestamps and
validator facts, and distinguishes verified, unbound, unsupported and invalid
bindings. Retired validator identity is separate from current registration.
The SDK checks the response against the requested validator, block and configured
client chain. Core verifies the supported contract runtimes and immutable
Position backlink; a verified observation still requires fresh operation
simulation before signing. The standalone `validatorShareReadActions` decorator
is also available from `@diesis/sdk/staking`.

## Read the exchange

**In short.** Diesis runs its order books inside the chain, like a stock
exchange that every node keeps a copy of. You can list markets, see who wants
to buy and sell at what price, and check your balances.

**Details.** These calls go to the `exchange_*` RPC methods and return typed
results with `bigint` amounts. `estimateFill` walks the current book and
reports what a market order of a given size would get, without placing
anything. A market ID is a hash of the base token, quote token, and market
type, so you can compute it offline with `marketId`.

```typescript
import { marketId, MarketType, Side } from '@diesis/sdk'

const marketSnapshot = await publicClient.exchange.getMarkets()
const market = marketSnapshot.data[0]
if (!market) throw new Error('No markets are available at this indexed block')

const book = await publicClient.exchange.getOrderBook({
  marketId: market.marketId,
  depth: 20,
})

const account = await publicClient.exchange.getAccount({ address: '0x...' })

const estimate = await publicClient.exchange.estimateFill({
  marketId: market.marketId,
  side: Side.Buy,
  amount: 1_000000000000000000n,
})

const id = marketId(baseToken, quoteToken, MarketType.Spot)
```

Market, book, account, trade and fill-estimate snapshots carry `.data` plus
`blockNumber`, `blockHash` and `indexDigest`. Retain those fields when comparing
indexed results. `getMarket` returns `null` when the market is absent.

Other reads on `publicClient.exchange` include `getMarket`, `getTrades`,
`getFundingRates`, `getMarkPrices`, and `getInsuranceFund`.

## Trade without gas

A supported, configured route can sponsor a signed order intent. This is not
an unconditional property of an account or of installing this SDK.

An order intent is EIP-712 typed data. Its verifying contract must match the
qualified route's target book; the example below uses `DIESIS_SPOT_BOOK`.
`submitIntent` invokes `diesis_submitIntent`. A valid signature or a perpetual
book ABI does not prove that the connected node admits that action through this
method. Check the route's supported methods and configuration first. An optional
conductor fee is bounded by `conductorFeeBps` and `maxConductorFee`.

```typescript
import { addresses, OrderFlags, OrderType, Side } from '@diesis/sdk'

const signedIntent = await walletClient.signOrderIntent(
  {
    trader: walletClient.account.address,
    marketId: '0x...',
    side: Side.Buy,
    orderType: OrderType.Limit,
    price: 50_000_000000000000000000n,
    amount: 1_000000000000000000n,
    triggerPrice: 0n,
    nonce: 1n,
    expiry: BigInt(Math.floor(Date.now() / 1000) + 3600),
    flags: OrderFlags.NONE,
    conductor: '0x0000000000000000000000000000000000000000',
    conductorFeeBps: 0,
    maxConductorFee: 0n,
  },
  addresses.DIESIS_SPOT_BOOK,
)

const intentHash = await walletClient.submitIntent({ intent: signedIntent })
```

### Check sponsorship before offering the action

Use an explicitly configured RPC endpoint and verify its chain ID and deployment
or genesis identity against the operator's supported tuple. Bind the account,
market, action and signing domain to that tuple. SDK bindings do not establish
that the connected node admits the operation.

There are distinct submission routes:

- Supported native DAG intent ingress uses its own admission contract. Do not
  apply the relay's queue rule to it or infer support from an ABI. Native
  orders must carry an expiry at most 600 seconds ahead; others fail with
  `native_order_expiry_required`, and good-till-cancelled orders belong on the
  EVM or V2 path. A native intent that is never executed behaves like a
  transaction dropped from a mempool: its status disappears and the signed body
  stays submittable until it expires. Invalidate its nonce (`cancelOrderNonce`
  or `cancelNonceWord`) to be certain it never executes.
- The sponsored relayer requires `DIESIS_EXCHANGE_RELAY_SUBMISSION=enabled`
  and an exclusively owned, funded relayer key. A default node has no such key
  and can reject sponsorship with a configuration error. Only its supported
  action set is admitted.
- Patron grants and vouchers have their own eligibility, budgets and consent.
  A grant balance is not an authoritative eligibility answer for this intent.

Show the actual payer and supported limits before signing. If those facts or the
route are unavailable, explain that sponsorship is unavailable. Do not silently
fall back to sender-paid execution or reinterpret the signed economic action.

For the sponsored relayer, persist the complete signed intent and its binding
before submission. It admits at most one non-finalized sponsored action per
verified principal. Keep the principal's queue blocked until the matching tracker
reports `finalized` or `terminal_expired`; those states release relay admission
capacity, not every form of financial authority. Direct EVM transactions and
native DAG ingress have separate admission rules.

If submission times out, retain the original. Obtain the exact action identity
using the producer's supported admission/recovery contract, then use
`getExchangeActionStatus({ actionHash })` for that identity. A transport error,
`null` result, empty read or unknown state cannot establish non-admission:
`null` can also mean a finalized tombstone aged out. Do not allocate a new intent,
nonce, or payment merely because a response was lost. A tracker error remains
unavailable. Keep relay action hashes distinct from EVM transaction hashes.

The [Core public RPC policy](https://github.com/0xDiesis/diesis/blob/main/docs/public-rpc.md)
defines the admitted methods, configuration and principal queue contract. Verify
that contract against the node version you actually connect to.

`signCancelIntent` and `buildSignedCancelIntent` cover gasless cancels.
`registerTradingKey` lets a hot key sign on behalf of a main account, within an
expiry and a notional cap.

## Trade directly with Exchange Actions V2

**In short.** Professional traders skip the relayer. They send a normal
transaction straight to the order book, and one transaction can hold a batch
of orders.

**Details.** A V2 batch is an ordinary signed EVM transaction to the spot or
perpetual book precompile. It has one sender and one transaction nonce. V2
adds no per-action signatures or action nonces. `atomicity` decides whether one
rejected action fails the whole batch.

```typescript
import {
  prepareExchangeActionsV2Transaction,
  sendExchangeActionsV2Transaction,
} from '@diesis/sdk/exchange'

const batch = {
  atomicity: 'atomicAll',
  actions: [
    {
      kind: 'place',
      clientActionId: '0x000102030405060708090a0b0c0d0e0f',
      marketId: '0x...',
      side: 'buy',
      orderKind: 'limit',
      timeInForce: { kind: 'gtc' },
      postOnly: false,
      reduceOnly: false,
      marginType: 'cross',
      priceTicks: 100n,
      quantityLots: 5n,
      maxFills: 2,
      maxPriceLevels: 1,
    },
  ],
} as const

// Returns `to`, `data`, and a zero `value` for simulation or gas estimation.
const request = prepareExchangeActionsV2Transaction({ book: 'spot', batch })
await publicClient.call({ ...request, account: walletClient.account.address })

// Signs locally, then submits the exact bytes with eth_sendRawTransaction.
const hash = await sendExchangeActionsV2Transaction(walletClient, {
  book: 'spot',
  batch,
  transaction: {
    nonce: 7,
    gas: 500_000n,
    maxFeePerGas: 100n,
    maxPriorityFeePerGas: 1n,
  },
})
```

The precompile returns a 96-byte tuple. Pass the batch's action count to
`decodeExchangeActionsV2Result`. It throws on a zero count, an over-limit
count, or accepted and rejected totals that don't add up, so a bad RPC
response can't pass as a result.

The wire codec and ABI do not prove that a runtime supports every perpetual
action. Check the operation's capability read before offering it to a user.

Session keys let a trading bot act for a principal within limits. V2 requires
two ordinary transactions, each sent on the same chain to the canonical
Settlement endpoint:

1. The key sends `prepareAcceptSessionKeyV2Transaction({ principal, ...terms })`.
2. After acceptance succeeds, the principal sends
   `prepareAuthorizeSessionKeyV2Transaction({ sessionKey, ...terms })` with the
   exact same terms.

```typescript
import {
  exchangeActionScopeV2,
  prepareAcceptSessionKeyV2Transaction,
  prepareAuthorizeSessionKeyV2Transaction,
} from '@diesis/sdk/exchange'

const terms = {
  actionScope: exchangeActionScopeV2(['cancelByOrderId']),
  validUntil: BigInt(Math.floor(Date.now() / 1000) + 3600),
  maxNotionalOrSpend: 0n,
  allowedMarketsMask: `0x${'ff'.repeat(32)}` as const,
}
const acceptance = prepareAcceptSessionKeyV2Transaction({ principal, ...terms })
// Submit acceptance from sessionKey and confirm successful inclusion.
const activation = prepareAuthorizeSessionKeyV2Transaction({
  sessionKey,
  ...terms,
})
// Submit activation from principal and confirm successful inclusion.
```

The principal and key must be distinct. The preparation helpers validate ABI
bounds; native execution checks current expiry, assigned market ordinals,
capacity and exact consent. Acceptance leaves identity and capacity unchanged.
It replaces earlier pending consent and binds the chain, Settlement endpoint,
principal, key, all terms and next authorization generation. Activation consumes
it once. Replacing active terms requires fresh consent; moving to another
principal requires detaching the current binding first. Ordinary caller
authentication supports both account and contract keys.

A key cancels pending consent by sending
`prepareCancelSessionKeyConsentV2Transaction({ sessionKey })` from itself. This
uses `revokeSessionKeyV2(sessionKey)` and also revokes any active binding. Either
the bound principal or key can send
`prepareRevokeSessionKeyV2Transaction({ sessionKey })`. Revocation clears consent
and the binding, advances the generation and releases retained capacity. Expiry
restores the key's direct identity, but capacity remains retained until explicit
revocation. Revocation also invalidates old generation-bound schedules.

Canonical contract revision `8e014d827e170a7b45897621158ce8e1c8fdd46f` has
no bound-session V3 method or native DXS3 execution route.
`prepareBoundSessionActionsTransaction`, `signBoundSessionActionsTransaction`
and `sendBoundSessionActionsTransaction` stop with an explicit unavailable error
before signing or submission. They never fall back to unbound V2 calls. The
DXS3 encoding, decoding and result-hash helpers remain available for offline
work; their output does not establish runtime support.

For offline bound batches, `authorizationGeneration` means the active
`getSessionAuthorization({ principal, sessionKey })` record's
`value.authorizationGeneration` after activation. Acceptance's returned next
generation does not establish an active binding. Keep this separate from
`indexGeneration`, which identifies the local read publication. A future bound
submission route still needs qualified native support and signed resource
limits, in addition to a matching principal and generation at execution.

A zero spend cap means no cap. A zero market mask allows no markets. The
all-ones sentinel explicitly allows every assigned and future market ordinal;
other masks may only select currently assigned ordinals, with ordinal zero at
bit 255. Expiry is inclusive at the native block timestamp. Cancel schedules
are regular V2 actions with a bounded market list, an expected renewal counter,
and bounded trigger chunks. The existing unversioned authorization and
revocation helper names remain deprecated aliases that emit the current V2
selectors; the retired selectors are never substituted.

### Add or release position collateral

`getPositionCollateral` returns the current materialized claim and the server's
addable and withdrawable amounts as decimal strings in quote-asset atomic
units. Check `active` and `eligible` before signing; when unavailable, the
amounts are `null` and `unavailableReason` explains why. An older runtime may
reject the RPC method. Do not substitute a local balance estimate for this
read. The bound can change before inclusion, and settlement checks it again.

A positive `collateralDelta` adds collateral from the owner's available global
settlement balance to an existing canonical perpetual position. A negative
value releases it back to that owner's global settlement balance. This is not
an external token deposit or withdrawal, and it does not create an isolated
position or change its size. Zero and values outside signed int256 are rejected.

```typescript
import { parseSignature } from 'viem'
import { DIESIS_PERPS_BOOK } from '@diesis/sdk/addresses'
import {
  computeActionsHash,
  computePerpRelayActionHash,
  encodeExchangeActionBatchV2,
  signPerpActions,
  type SignedPerpRelayEnvelope,
} from '@diesis/sdk/exchange'

const trader = walletClient.account.address
const marketId = '0x...' // canonical perpetual market ID
const availability = await publicClient.exchange.getPositionCollateral({
  user: trader,
  marketId,
})
if (
  !availability.active ||
  !availability.eligible ||
  availability.withdrawableCollateral === null
) {
  throw new Error(
    availability.unavailableReason ?? 'Collateral adjustment unavailable',
  )
}

const collateralDelta = -1_000_000n // release one million quote atomic units
if (-collateralDelta > BigInt(availability.withdrawableCollateral)) {
  throw new Error('Release exceeds the current server-computed bound')
}
const actions = encodeExchangeActionBatchV2({
  atomicity: 'atomicAll',
  actions: [
    {
      kind: 'adjustPositionCollateral',
      clientActionId: '0x000102030405060708090a0b0c0d0e0f',
      marketId,
      collateralDelta,
    },
  ],
})
const nonce = 42n // use a fresh owner nonce for each signed request
const expiry = BigInt(Math.floor(Date.now() / 1000) + 300)
const actionsHash = computeActionsHash(actions)
const rawSignature = await signPerpActions(
  walletClient.account,
  {
    trader,
    nonce,
    expiry,
    actionsHash,
  },
  diesis.id,
  DIESIS_PERPS_BOOK,
)
const { r, s, yParity } = parseSignature(rawSignature)
const signed: SignedPerpRelayEnvelope = {
  trader,
  nonce: `0x${nonce.toString(16)}`,
  expiry: Number(expiry),
  chainId: diesis.id,
  verifyingContract: DIESIS_PERPS_BOOK,
  actionsHash,
  actions,
  signature: { r, s, v: 27 + yParity },
}
const expectedActionHash = computePerpRelayActionHash(signed)
```

Send `signed` unchanged as the sole parameter to `diesis_submitIntent`. Persist
`expectedActionHash` before submission so a lost response can be reconciled;
compare any returned hash and use the relay receipt and action outcome to
determine success. The helper hashes the exact raw envelope, including hex
casing. It accepts string nonces and numeric fields within JavaScript's safe
integer range; other RPC payload forms need their own normalization.

A delegated session key needs the separate
`exchangeActionScopeV2(['adjustPositionCollateral'])` bit (tag 10). Earlier
place/cancel grants do not authorize collateral release. Session market scope
and absolute-amount limits still apply.

## Bundle transactions

**In short.** A bundle is a list of transactions that run in a fixed order as
one plan. Everyone whose transaction is in the list signs off on the whole
plan, and a separate payment covers the builder.

**Details.** The flow has four steps. `prepareBundle` binds the plan and
returns its hash. Each member signs an EIP-712 consent over the plan hash, its
index, and its transaction hash. The payer signs a reservation transaction that
calls `reserveBundle` on the escrow contract. `submitBundle` sends all of it.
`ExecutionFlags` control rollback. The payment transaction stays committed even
when bundled work rolls back.

```typescript
import { keccak256, type Hex } from 'viem'
import {
  ExecutionFlags,
  signMemberConsent,
  type BundlePlan,
  type SubmitBundleMember,
} from '@diesis/sdk'

const rawMemberTransaction = '0x...signedMemberTransaction' as Hex
const plan = {
  chainId: publicClient.chain.id,
  expiry: BigInt(Math.floor(Date.now() / 1000) + 60),
  flags: ExecutionFlags.STOP_ON_SUCCESS,
  payment: {
    payer: walletClient.account.address,
    maximumBuilderPayment: 1_000_000_000_000n,
    refundGasPrice: 1_000_000_000n,
    maximumRefund: 500_000_000_000n,
    escrowNonce: 1n,
  },
  orderedMembers: [
    {
      transactionHash: keccak256(rawMemberTransaction),
      gasAllowance: 250_000,
    },
  ],
} satisfies BundlePlan

const prepared = await publicClient.prepareBundle({ plan })
const signature = await signMemberConsent(walletClient.account, {
  planHash: prepared.planHash,
  memberIndex: 0,
  transactionHash: plan.orderedMembers[0].transactionHash,
  chainId: plan.chainId,
})

// Signed transaction that calls reserveBundle for this plan and payment.
const payment = '0x...signedReservationTransaction' as Hex
const members: SubmitBundleMember[] = [
  {
    rawTransaction: rawMemberTransaction,
    consent: {
      planHash: prepared.planHash,
      memberIndex: 0,
      transactionHash: plan.orderedMembers[0].transactionHash,
      signer: walletClient.account.address,
      signature,
    },
  },
]

const result = await publicClient.submitBundle({
  plan,
  planHash: prepared.planHash,
  payment,
  members,
})

const status = await publicClient.getBundleStatus({ planHash: result.planHash })
console.log(status.members, status.includedBlockNumber, status.failure)
```

`planHash`, `encodeReserveBundle`, and `reservationValue` compute the same
values offline if you'd rather not call the node.

## Sponsor gas

**In short.** An app can put DS into a gas grant, and the chain spends it on
fees for that app's users. New users can start before they own any DS.

**Details.** The Patron system contract holds grants and campaigns.
`getGrant` reads a grant's balance, contributions, spend, and pause state. A
campaign owner signs `CampaignVoucherV1` vouchers, and each one authorizes a
single beneficiary to call one target and one function selector, with caps on
transaction count, lifetime spend, and expiry. The `encode*` helpers build
calldata for registering, claiming, and revoking.

```typescript
import {
  campaignIdFor,
  encodeClaimCampaignVoucher,
  signCampaignVoucher,
  type CampaignVoucherV1,
} from '@diesis/sdk/patronage'

const grant = await publicClient.getGrant({ grantId: '0x...' })

const campaignId = campaignIdFor(owner.address, salt)
const voucher = {
  campaignId,
  beneficiary: '0x...',
  target: '0x...',
  selector: '0xa9059cbb',
  maxTransactions: 5,
  maxLifetimeSpend: 10_000_000_000_000_000n,
  expiry: BigInt(Math.floor(Date.now() / 1000) + 86_400),
  nonce: 1n,
} satisfies CampaignVoucherV1
const signature = await signCampaignVoucher(owner, voucher, diesis.id)
const data = encodeClaimCampaignVoucher(voucher, signature)
```

## Stake DS

**In short.** You lock DS with a validator to help secure the chain and earn
rewards. Your stake is a token you hold, and you can claim or restake rewards
whenever you like.

**Details.** Staking actions live on their own subpath and wrap the
`DiesisStaking` system contract. Each position is an ERC-721 token.
Unstaking is a two-step request and complete, with a checkpoint and time
cooldown between them.

```typescript
import { stakingReadActions, stakingWriteActions } from '@diesis/sdk/staking'

const staking = stakingReadActions(publicClient)
const validator = await staking.getValidator({ validatorId: 1n })
const rewards = await staking.getUnclaimedRewards({ tokenId: 42n })

const stakingWrites = stakingWriteActions(walletClient)
await stakingWrites.stake({ validatorId: 1n, amount: 100_000000000000000000n })
await stakingWrites.compoundRewards({ tokenId: 42n })
```

## Resolve `.ds` names

**In short.** `.ds` names work like web addresses for accounts. `alice.ds` is
easier to read and share than `0xd1e5...`.

**Details.** `normalizeDiesisName` lowercases and validates a name.
`diesisNamehash` computes the ENS-style node hash used by the registry and
resolver. Every system contract has a genesis name, such as
`diesis-spot-book.ds`, and those resolve offline with no RPC call.

```typescript
import {
  diesisNamehash,
  normalizeDiesisName,
  resolveGenesisPrecompileName,
} from '@diesis/sdk/names'

normalizeDiesisName('Alice.DS') // 'alice.ds'
diesisNamehash('alice.ds') // '0x82b9...1b17'
resolveGenesisPrecompileName('diesis-spot-book.ds')?.address
```

## Private transfers

**In short.** The shielded pool lets you move tokens without showing who paid
whom. You put funds in, and later take them out, and a zero-knowledge proof
shows the math adds up without revealing the details.

**Details.** `@diesis/sdk/privacy` has note creation, Poseidon hashing, the
Merkle tree, witness building, and Groth16 provers for the Transfer,
Withdrawal, and Association V1 circuits. Notes are encrypted to a recipient's
X-Wing key, which combines ML-KEM-768 and X25519. Proving runs in a Web Worker through
`@diesis/sdk/privacy/worker-runtime`. Reads such as
`publicClient.privacy.getShieldedPoolState()` and
`isShieldedNullifierSpent` come with `diesisPublicActions`. Writes such as
`walletClient.privacy.depositShielded` come with `diesisWalletActions`.

```typescript
import { createNoteV1, deriveCommitmentV1 } from '@diesis/sdk/privacy'

const note = await createNoteV1(ownerPublic)
const commitment = await deriveCommitmentV1(note)

const pool = await publicClient.privacy.getShieldedPoolState()
```

## Post-quantum signing and precompiles

**In short.** Applications can sign native type `0x70` (`TxMlDsa`) transactions,
bind or rotate a hybrid ML-DSA key on an account, and call the ML-DSA (`0x…0300`)
and stateless hash-based SLH-DSA (`0x…0301`) precompiles.

**Details.** `@diesis/sdk/pqc` exports NIST FIPS 204 ML-DSA-44/65/87 and FIPS 205
SLH-DSA key generation, local signers, EIP-2718 type `0x70` transaction codecs
(`signMlDsaTransaction`, `sendMlDsaTransaction`), hybrid key binding and rotation
helpers (`signHybridKeyBind`, `signHybridKeyRotation`), and precompile calldata
and gas helpers for both `0x…0300` and `0x…0301`. Type `0x70` transaction pool
admission, standard `eth_` RPC methods, and cross-node txpool gossip require a
node configured with ML-DSA transactions enabled (default on current nodes).
Generated contract bindings also expose `DiesisSecurityAccount` ML-DSA owner auth
and SLH-DSA emergency reset, plus `DiesisGovernanceTimelock` SLH-DSA guardian
controls.

```typescript
import {
  createMlDsaSigner,
  encodeSlhDsaVerifyCalldata,
  generateMlDsaKeyPair,
  generateSlhDsaKeyPair,
  signHybridKeyBind,
  signMlDsaTransaction,
  signSlhDsaDigest,
} from '@diesis/sdk/pqc'

const mlDsaKeys = generateMlDsaKeyPair(65)
const signer = createMlDsaSigner(65, mlDsaKeys.secretKey)

const bind = await signHybridKeyBind(19803n, accountAddress, signer)

const signedTx = await signMlDsaTransaction(
  {
    chainId: 19803n,
    nonce: 0n,
    maxPriorityFeePerGas: 1_000_000_000n,
    maxFeePerGas: 2_000_000_000n,
    gasLimit: 21_000n,
    to: recipientAddress,
    value: 10n ** 18n,
  },
  signer,
)

const slhKeys = generateSlhDsaKeyPair('sha2-128s')
const slhSig = signSlhDsaDigest('sha2-128s', slhKeys.secretKey, messageHash)
const verifyCalldata = encodeSlhDsaVerifyCalldata(
  'sha2-128s',
  messageHash,
  slhSig,
  slhKeys.publicKey,
)
```

## Check node status

`getRuntimeCapabilities` returns the node's configured and effective execution
modes and witness policy. `getTransactionStatus` returns `status`, numeric
`level`, `advisory` and stage timestamps such as `committedAtMs`; unknown hashes
return only `{ status: 'unknown', level: -1 }`. `getTransactionLifecycle` returns
branch-aware lineage, including orphaned and replaced publication episodes.
These observations do not grant execution authority or establish certified finality.
The legacy status `publicationStatus` and `publishedAtMs` derive from executed
level; use the lifecycle `published` transition to observe actual publication.

```typescript
const runtime = await publicClient.getRuntimeCapabilities()
const pipeline = await publicClient.getPipelineStatus()
const tx = await publicClient.getTransactionStatus({ hash: evmTransactionHash })
const lineage = await publicClient.getTransactionLifecycle({
  hash: evmTransactionHash,
})
const relay = await publicClient.getExchangeActionStatus({
  actionHash: relayActionHash,
})
```

The interfaces follow node commit `44bed910b4fd18c29e287ecd49a12982a90ac5bb`:
`crates/rpc/src/server/{mod.rs,handler/api.rs,capabilities.rs}`,
`tx_lifecycle.rs`, `exchange_relay.rs` and `pipeline_status.rs`, with pipeline
registration in `crates/node/src/run.rs`. Pipeline status preserves eight
camelCase fields and `backpressureMode` of `healthy` or `throttle`. RPC `u64` fields are JSON numbers;
values beyond JavaScript's safe integer range need a lossless JSON transport.
Block-number and consensus-round inputs reject values that ordinary JSON
cannot represent exactly.

## Verify account and storage state

`getStateProof` calls `diesis_getStateProof` for one account and up to 32
distinct storage slots at an exact block height. The response
(`schemaVersion: 2`) carries the canonical RLP header, the quorum-signed MPQ7
certificate and an EIP-1186 Merkle Patricia proof against the block's MPT state
root. `getStateProof` checks only that the response answers the request.

`verifyStateProof` authenticates the result against a block hash you already
trust. It requires the header to hash to that block hash and carry the
requested height, then follows the account path from the header's state root
and each slot path from the proven account's storage root. A missing account
returns `account: null`, and a missing slot returns zero. Any altered node,
value, root or header fails.

```typescript
import { verifyStateProof } from '@diesis/sdk'

const request = { blockNumber: 1234n, address, storageKeys: [slot] }
const proof = await publicClient.getStateProof(request)
const state = verifyStateProof(proof, request, { blockHash: trustedBlockHash })
state.account?.balance // bigint
state.storage[0].value // bigint
```

The SDK does not check the certificate's validator signatures. Take
`trustedBlockHash` from a source you already trust, never from the same
response. To authenticate the certificate against your own genesis committee
and epoch history, pass `{ request, expectedBlockHash, response }` to the node's
`diesis-state-proof-verify --mpt-trust-anchor PATH`. Standard `eth_getProof`
returns the same EIP-1186 proof without the header and certificate.

`walletClient.sendTransactionSync(serializedSignedTransaction)` sends signed
transaction bytes to `diesis_sendRawTransactionSync` and returns the node's
EIP-7966 receipt directly. It records inclusion observed by that node, not
certified finality, and that block may still be orphaned. It does not sign an unsigned object. An EVM transaction
hash, exchange relay action hash, ERC-4337 UserOperation hash and bundle execution
plan hash identify different objects: query the corresponding status surface.

### Read scaled market pricing

Spot and perpetual pricing V1 markets have a distinct market ID and an immutable
`priceDenominator`. Quantities remain raw base atoms; quote notional is
`priceTicks * (rawQuantity / priceDenominator)`. The lot grid guarantees exact
division. Legacy markets retain denominator one and their existing identities.

```typescript
import { quoteNotional } from '@diesis/sdk/exchange'

const pricing = await publicClient.exchange.getMarketPricing({
  marketId,
  blockHash: canonicalBlock.hash,
})
const quoteAtoms = quoteNotional(priceTicks, rawQuantity, pricing.data)
```

The read preserves its block and index anchor, decodes u64 values as bigints,
and checks the complete pricing metadata against the derived market identity.
An unavailable requested snapshot refuses; it never substitutes a newer block.
Discovery through `getMarket` and `getMarkets` also retains pricing fields.

Direct DXA2 preparation supports pricing V1 for spot and perpetual placement and
replacement. Set `pricingVersion: 1` on a placement or
`replacementPricingVersion: 1` on a cancel-replace. Preparation is offline and
does not query the node. Before dispatch, check that the connected runtime lists
version 1 in `spotPricingVersions` or `perpetualPricingVersions`, whichever
matches the book, and check the canonical market state and activation rules.
Unversioned signed spot intents and bound-session V3 do not support priced markets.

Operators list a priced perpetual through `createPerpLifecycle`:
`bidPricedPerpListing` commits the denominator with the listing bid, and
`initializePricedPerpMarket` creates the market after deployment and promotion.
Build the registration with `derivePricedMarketId`,
`encodePricedPerpOracleSources` and `computePricedPerpDeploymentEvidence`.
`getPerpRegistrationPricing` reads the recorded definition at the finalized
block. The node rejects priced listings until its perpetual margin guard is active.

Priced perpetual market summaries carry `isolatedRiskPolicyRevision: 1`.
`exchange.getPerpMarginMode({ user, marketId, orderId })` returns that revision and
the margin mode locked by the user's live position or order.

### Check ordinary native finalized inclusion

This recipe is for an **ordinary EVM transaction on Diesis**, using a qualified,
trusted RPC endpoint. It does not interpret a relay action hash, UserOperation,
bundle plan or Ethereum L1 receipt as the same object. It does not independently
verify a consensus proof. Configure the expected chain ID, genesis/deployment
identity and endpoint from the operator's qualified tuple; a chain ID alone does
not distinguish testnet resets.

Keep the original transaction hash and network identity across reloads. Fetch
these observations using the same configured client:

```typescript
const receipt = await publicClient.getTransactionReceipt({
  hash: evmTransactionHash,
})
const receiptBlock = await publicClient.getBlock({
  blockNumber: receipt.blockNumber,
})
const finalized = await publicClient.getBlock({ blockTag: 'finalized' })
const finalizedByNumber = await publicClient.getBlock({
  blockNumber: finalized.number,
})
const genesis = await publicClient.getBlock({ blockNumber: 0n })
```

These reads are inputs, not a settlement verifier. Apply the following checks:

1. Verify RPC chain ID and genesis/deployment identity against the stored expected
   network tuple. Refuse a mismatch or reset instead of adopting it automatically.
2. Verify the receipt's transaction hash is the original, its block number/hash
   agree with `receiptBlock`, and the full block contains that exact transaction.
   A receipt's success field alone is execution evidence.
3. Require a real `finalized` block number/hash and agreement with the numbered
   endpoint. If the receipt is above that anchor, report not finalized yet.
   Never use `latest - 1`, a publication height or confirmation count as a
   replacement for unavailable finality.
4. Bind inclusion to the captured finalized prefix. Verify the parent-hash chain
   from that exact anchor to the receipt block, or use an already validated,
   contiguous stored prefix with the same height/hash/network identity. Compare
   full block bodies with captured headers. Use bounded batches; if a traversal
   exceeds the configured budget, retain not-yet-verified state and continue
   read-only reconciliation. A height comparison alone is insufficient.
5. Recheck network identity before accepting the result. On mixed/malformed RPC
   identities, conflicting stored history or regressed anchors, halt settlement
   and preserve the original for operator reconciliation. Failed reads remain
   unavailable, not failed payments or permission to resend.
6. Only after exact finalized inclusion is verified, use receipt status to report
   finalized success or finalized execution failure. No additional probabilistic
   confirmation depth is required for native Diesis once that evidence exists.

Before integration, exercise unavailable/stalled finality, wrong network/reset,
receipt/block mismatch, changing bodies and restart/duplicate reconciliation.
The [Explorer finalized-ingestion contract](https://github.com/0xDiesis/diesis-explorer/blob/main/docs/native-finality.md)
is an existing application pattern for captured anchors, ancestry and conflicts.
This SDK exposes the observations above; it does not export a shared finalized
inclusion verifier. Implement and review the checks before releasing assets or
labelling an operation settled. Source recipes do not qualify a live endpoint.

The public `@diesis/sdk/exchange/results` subpath exports V2 result decoding,
ordered outcome commitment hashing, reason codes and outcome types. A decoded
result tuple is a count and commitment, not proof of execution authority.

## Addresses and ABIs

**In short.** Diesis system contracts live at fixed addresses that start with
`0xD1E515`. The SDK has all of them, plus the interface for each one, in a
form that works with viem, wagmi, ethers, or web3.js.

**Details.** `addresses` exports every system contract and precompile
address. `@diesis/sdk/abi` exports typed `as const` ABIs.
`@diesis/sdk/canonical.json` is the same address and chain data as JSON, for
tools that don't run TypeScript.

`diesisContracts` pairs each public system contract with its address and ABI,
so you never copy an address by hand. Spread an entry into viem or wagmi and
the function names, arguments, and return types are all inferred.

```typescript
import { createPublicClient, getContract, http } from 'viem'
import { diesis } from '@diesis/sdk/chains'
import { diesisContracts } from '@diesis/sdk/abi/viem'

const client = createPublicClient({ chain: diesis, transport: http() })
const staking = getContract({ ...diesisContracts.staking, client })
const rewards = await staking.read.unclaimedRewards([42n])
```

Each library's entry point also has generated wrappers for every public
contract, named after the contract.

| Entry point               | Library    | Wrapper                                           |
| ------------------------- | ---------- | ------------------------------------------------- |
| `@diesis/sdk/abi/viem`    | viem 2     | `getDiesisStakingContract(address, client)`       |
| `@diesis/sdk/abi/wagmi`   | wagmi 2, 3 | Hooks such as `useDiesisStakingStake(address)`    |
| `@diesis/sdk/abi/ethers`  | ethers 6   | `connectDiesisStaking(address, runner)`           |
| `@diesis/sdk/abi/ethers5` | ethers 5   | `connectDiesisStaking(address, signerOrProvider)` |
| `@diesis/sdk/abi/web3js`  | web3.js 4  | `createDiesisStaking(web3, address)`              |

Payable functions take a value in every wrapper. The ethers wrappers also
accept the usual overrides, such as `gasLimit` and `nonce`.

```typescript
import { parseEther, Wallet, JsonRpcProvider } from 'ethers'
import { connectDiesisStaking, diesisContracts } from '@diesis/sdk/abi/ethers'

const signer = new Wallet(
  privateKey,
  new JsonRpcProvider('https://rpc.0xdiesis.com'),
)
const staking = connectDiesisStaking(diesisContracts.staking.address, signer)

const { bonded } = await staking.nodeLedger(1n)
await staking.stake(1n, { value: parseEther('100') })
```

```typescript
import { parseEther } from 'viem'
import { diesisContracts, useDiesisStakingStake } from '@diesis/sdk/abi/wagmi'

const { write, isPending } = useDiesisStakingStake(
  diesisContracts.staking.address,
)
write({ toValidatorId: 1n }, { value: parseEther('100') })
```

```typescript
import { Web3 } from 'web3'
import { createDiesisStaking, diesisContracts } from '@diesis/sdk/abi/web3js'

const web3 = new Web3('https://rpc.0xdiesis.com')
const staking = createDiesisStaking(web3, diesisContracts.staking.address)
const rewards = await staking.methods.unclaimedRewards(42n).call() // bigint
```

ethers, wagmi, and web3 are optional peer dependencies. Install the one you
use.

## Subpath exports

Import only what you need.

| Path                                                 | Contents                                                |
| ---------------------------------------------------- | ------------------------------------------------------- |
| `@diesis/sdk`                                        | The client extensions and the most-used helpers         |
| `@diesis/sdk/chains`                                 | `diesis`, `diesisTestnet`                               |
| `@diesis/sdk/addresses`                              | System contract and precompile addresses                |
| `@diesis/sdk/canonical.json`                         | Chain and address data as JSON                          |
| `@diesis/sdk/names`                                  | `.ds` normalization, namehash, genesis names            |
| `@diesis/sdk/exchange`                               | Exchange reads, V2 actions, session keys                |
| `@diesis/sdk/intents`                                | Order, cancel, and trading key signing                  |
| `@diesis/sdk/bundles`                                | Bundle plans, consent, escrow encoding                  |
| `@diesis/sdk/patronage`                              | Gas grants and campaign vouchers                        |
| `@diesis/sdk/staking`                                | Staking reads and writes                                |
| `@diesis/sdk/privacy`                                | Shielded notes, trees, witnesses, provers               |
| `@diesis/sdk/privacy/worker-runtime`                 | Web Worker entry for proving                            |
| `@diesis/sdk/abi`                                    | Typed ABI constants                                     |
| `@diesis/sdk/abi/{viem,wagmi,ethers,ethers5,web3js}` | ABIs, `diesisContracts`, and typed wrappers per library |

## Develop

```bash
pnpm install
pnpm test          # unit tests
pnpm test:browser  # Playwright privacy tests
pnpm quality       # ABI drift check, lint, typecheck, format
```

`pnpm codegen` uses independently qualified artifacts from accepted contracts
revision `8e014d827e170a7b45897621158ce8e1c8fdd46f`. Set absolute paths before
running code generation or quality checks:

```bash
export DIESIS_ARTIFACT_PREFLIGHT=/absolute/path/preflight.json
export DIESIS_ARTIFACT_MANIFEST=/absolute/path/manifest.json
export DIESIS_ARTIFACTS_DIR=/absolute/path/qualified/out
export ABI_TYPEGEN=/absolute/path/verified/abi-typegen
pnpm codegen:check # reproduce without changing source
pnpm codegen       # regenerate the 47 ABIs and five wrapper targets
pnpm build         # emit JavaScript and declarations
pnpm test:consumer # check built package declarations and Exchange migration examples
```

The generator must be the independently verified raw abi-typegen 0.10.0 executable.
The pinned package's download script is denied; installation alone does not provide
that executable. No contracts checkout output or checked-in ABI fallback is used.
See [the qualification tooling guide](scripts/CODEGEN.md) for the separate Linux CI
and local qualification boundaries.

The public ABI barrels also export `AssociationVerifierV1Abi`,
`DiesisEpochAuthorityAbi`, `DiesisSecurityAccountAbi`,
`DiesisSecurityAccountFactoryAbi`, `TransferVerifierV1Abi`, and `WithdrawVerifierV1Abi`.

## License

MIT
