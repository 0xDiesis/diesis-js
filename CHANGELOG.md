# Changelog

## Unreleased

- `RuntimeCapabilities` drops `witnessPolicy`, `canonicalPass` and
  `downgradeReason`, which nodes no longer return. Both pricing version lists are
  always present.
- `decodeSignedActionError` recognizes `native_order_expiry_required` (code `-32015`):
  native DAG orders must carry an expiry at most 600 seconds ahead. Submit
  good-till-cancelled orders through the EVM or V2 path.
- Breaking (0.2.0): state proofs use Merkle Patricia trie proofs.
  `getStateProof` returns the `schemaVersion: 2` response from
  `diesis_getStateProof`: canonical header, MPQ7 certificate and EIP-1186
  account and storage proof. `verifyStateProof` authenticates the account and
  requested slots against a block hash the caller trusts. `getBlockWitness` is
  removed because nodes no longer serve `diesis_getBlockWitness`.
- Exchange reads now match native RPC responses. `getMarkets`, `getOrderBook`,
  `getAccount`, `getTrades` and `estimateFill` return indexed envelopes: use `.data`
  for values and retain `blockNumber`, `blockHash` and `indexDigest` for provenance.
  `getMarket` and `getMarketDeploymentState` can return `null`; operator balances
  are `bigint`. Recent trades expose price, quantity, side and block number.
- Replace the incompatible `exchange.deployPerp` payload helper and the unregistered
  `exchange.proposeMetadataUpdate` RPC convenience with reviewed direct contract
  calls. The native `exchange_deployPerp` RPC accepts a signed envelope and returns
  an action hash and status; the removed helper sent a different payload and expected
  a market ID. `createPerpLifecycle` supplies ordinary operator listing, bond, deployment,
  promotion and V1/V2/V3 initialization transactions using generated contract ABIs.
  It estimates gas, reads the pending nonce and checks the wallet context before
  dispatch. Its queue coordinates only calls made through that lifecycle instance.
- Exchange type migration: `PerpDeploymentState` is now a flat storage record,
  `DeployPerpParams` is removed, and `OrderBook` includes `marketId`.
  `TradingAccount` exposes required token balances and order/position counts instead
  of the former aggregate `available`, `lockedInOrders` and `lockedInMargin` fields.
  `TokenBalance`, `FundingRateInfo`, `InsuranceFundStatus` and `MarkPrice` amounts
  use `bigint`. Unsafe JSON numbers are rejected instead of silently rounded.
- DXA2 transactions accept explicit `pricingVersion: 1` on the spot and perpetual
  books. Check `spotPricingVersions` or `perpetualPricingVersions` in the runtime
  capabilities before dispatch. Omitted or zero pricing versions retain legacy
  DXA2 bytes.
- `createPerpLifecycle` adds `bidPricedPerpListing` and `initializePricedPerpMarket`
  for Pricing V1 perpetuals. `getPerpRegistrationPricing` reads a listing's recorded
  price definition.
- `exchange.getPerpMarginMode` reads the margin mode locked by a live perpetual
  position or order. Positions and market summaries expose `marginMode` and the
  isolated risk revision. `ExchangeReasonCode` adds `UnsupportedMarginMode`.

- Public ABI barrels now export AssociationVerifierV1Abi, DiesisEpochAuthorityAbi,
  TransferVerifierV1Abi and WithdrawVerifierV1Abi alongside the existing contracts.
- Code generation requires explicit qualified preflight, manifest and artifact
  paths plus an independently verified raw abi-typegen 0.7.0 executable. Dependency
  installation denies the generator download script and provides no implicit binary.
- CI builds published JavaScript and declarations explicitly after quality checks.
