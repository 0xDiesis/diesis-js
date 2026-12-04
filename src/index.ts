// Chain definitions
export { diesis, diesisTestnet } from './chains.js'

// Addresses
export * as addresses from './addresses.js'
export {
  diesisContracts,
  type DiesisContractName,
} from './abi/bindings/contracts.js'

// Names
export {
  diesisNamehash,
  genesisPrecompileNames,
  nameServiceContracts,
  nameServiceRecordTypes,
  normalizeDiesisName,
  resolveGenesisPrecompileName,
  reverseResolveGenesisPrecompile,
} from './names.js'
export type { GenesisPrecompileName, NameServiceRecordType } from './names.js'

// Client action decorators
export {
  validatorShareReadActions,
  decodeValidatorShareBinding,
} from './validator-shares.js'
export type {
  ValidatorShareBinding,
  ValidatorShareBindingParams,
  ValidatorShareReadActions,
} from './validator-shares.js'
export {
  diesisPublicActions,
  type DiesisPublicActions,
  type RuntimeCapabilities,
  type PipelineStatus,
  type TransactionStatus,
  type TransactionLifecycle,
  type LifecycleStatus,
  type ExchangeActionStatus,
} from './actions/public.js'
export {
  diesisWalletActions,
  type DiesisWalletActions,
  type SyncTransactionReceipt,
} from './actions/wallet.js'

// Exchange
export * from './exchange/index.js'

// Intents
export {
  ORDER_INTENT_TYPES,
  getOrderIntentDomain,
  getOrderIntentTypedData,
  registerTradingKey,
  revokeTradingKey,
  signOrderIntent,
  signOrderIntentWithAccount,
  signTradingKeyAuthorization,
} from './intents/signing.js'
export {
  CANCEL_INTENT_TYPES,
  buildSignedCancelIntent,
  getCancelIntentDomain,
  getCancelIntentTypedData,
  signCancelIntent,
} from './intents/cancel.js'
export { OrderFlags } from './intents/types.js'
export type {
  BuildSignedCancelIntentArgs,
  OrderIntentAccount,
  OrderIntent,
  CancelIntent,
  CancelIntentAccount,
  RegisterTradingKeyParameters,
  RevokeTradingKeyParameters,
  SignedOrderIntent,
  SignedCancelIntent,
  TradingKeyAuthorization,
} from './intents/index.js'

// Bundles
export {
  bundleActions,
  BUNDLE_PLAN_TAG,
  BUNDLE_MEMBER_CONSENT_TYPES,
  canonicalBundle,
  consentDigest,
  consentDomain,
  encodeReserveBundle,
  ExecutionFlags,
  flagsFromWire,
  flagsToWire,
  planHash,
  planToWire,
  reservationValue,
  signMemberConsent,
} from './bundles/index.js'
export type {
  BundleConsentAccount,
  BundleFailure,
  BundleLifecycle,
  BundleManifestEntry,
  BundleMember,
  BundleMemberConsent,
  BundleMemberRole,
  BundleOrdering,
  BundlePaymentOutcome,
  BundlePaymentTerms,
  BundlePlan,
  BundleStatus,
  BundleStatusResult,
  ConsentDigestParams,
  PreparedBundle,
  StealthBundleInput,
  SubmitBundleInput,
  SubmitBundleMember,
  SubmitBundleResult,
} from './bundles/index.js'

// Patronage
export {
  patronageActions,
  campaignIdFor,
  campaignVoucherDigest,
  campaignVoucherDomain,
  CAMPAIGN_VOUCHER_TYPES,
  encodeClaimCampaignVoucher,
  encodeRegisterCampaign,
  encodeRevokeCampaignVoucher,
  encodeRotateCampaignOwner,
  encodeSetCampaignRevoked,
  signCampaignVoucher,
} from './patronage/index.js'
export type {
  CampaignVoucherAccount,
  CampaignVoucherV1,
  GasGrant,
  PatronEventKind,
  PatronHistoryCursor,
  GetPatronHistoryParams,
  PatronHistoryEvent,
  PatronHistoryPage,
} from './patronage/index.js'

// Settlement router
export {
  encodeRouterDeposit,
  encodeRouterWithdraw,
  encodeSetTokenAllowed,
  settlementRouter,
} from './settlement/index.js'

// Privacy
export { privacyReadActions, privacyWriteActions } from './privacy/actions.js'
export type {
  PrivacyProvider,
  PrivacyReadActions,
  PrivacyWriteActions,
  ShieldedPoolState,
} from './privacy/actions.js'

// Post-quantum (ML-DSA type 0x70 transactions & precompile, SLH-DSA precompile, local signers)
export {
  assertMlDsaLevel,
  assertSlhDsaParamSet,
  createMlDsaSigner,
  createSlhDsaSigner,
  decodeMlDsaGetKeyResult,
  decodeMlDsaHasKeyResult,
  decodeMlDsaTransaction,
  decodeMlDsaVerifyResult,
  decodeSlhDsaVerifyResult,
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
  encodeSlhDsaVerifyCalldata,
  expectedMlDsaPubkeyLength,
  expectedMlDsaSignatureLength,
  generateMlDsaKeyPair,
  generateSlhDsaKeyPair,
  hashMlDsaTransaction,
  hybridKeyBindDigest,
  hybridKeyRotationDigest,
  isMlDsaLevel,
  isSlhDsaParamSet,
  ML_DSA_44_PUBKEY_LEN,
  ML_DSA_44_SIGNATURE_LEN,
  ML_DSA_65_PUBKEY_LEN,
  ML_DSA_65_SIGNATURE_LEN,
  ML_DSA_87_PUBKEY_LEN,
  ML_DSA_87_SIGNATURE_LEN,
  ML_DSA_HYBRID_KEY_BIND_DOMAIN,
  ML_DSA_HYBRID_KEY_ROTATE_DOMAIN,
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
  signHybridKeyBind,
  signHybridKeyRotation,
  signMlDsaDigest,
  signMlDsaTransaction,
  signSlhDsaDigest,
  SLH_DSA_KEY_SIZES,
  SLH_DSA_PARAM_SETS,
  SLH_DSA_PRECOMPILE_ADDRESS,
  SLH_DSA_PRECOMPILE_GAS,
  SLH_DSA_PRECOMPILE_SELECTORS,
  slhDsaVerifyGas,
  slhDsaVerifySelector,
  validateMlDsaDeclaredSender,
  validateMlDsaKeyMaterial,
  verifyMlDsaSignature,
  verifySlhDsaSignature,
} from './pqc/index.js'
export type {
  HybridKeyRotation,
  LocalMlDsaSigner,
  LocalSlhDsaSigner,
  MlDsaAccessList,
  MlDsaAccessListItem,
  MlDsaGetKeyResult,
  MlDsaKeyPair,
  MlDsaLevel,
  MlDsaPublicKeyMode,
  MlDsaRawTransactionClient,
  MlDsaSigner,
  MlDsaTransaction,
  MlDsaTransactionBase,
  MlDsaTransactionInput,
  MlDsaValidationOptions,
  SignedHybridKeyBind,
  SignedHybridKeyRotation,
  SignedMlDsaTransaction,
  SignMlDsaTransactionOptions,
  SlhDsaKeyPair,
  SlhDsaParamSet,
  UnsignedMlDsaTransaction,
} from './pqc/index.js'

// Staking
export { stakingReadActions, stakingWriteActions } from './staking/actions.js'
export type {
  StakingReadActions,
  StakingWriteActions,
  ValidatorInfo,
  PositionInfo,
} from './staking/actions.js'

// ABIs
//
// Re-exported as a whole rather than as a hand-listed subset. The ABI barrel is
// generated from the contract artifacts, so any list restated here silently
// falls behind the moment a contract is added — the two drift apart with no
// error at either end. Forwarding the barrel makes the top level track
// generation by construction. `export *` is static, so tree-shaking and the
// emitted declarations are unaffected.
export * from './abi/index.js'

export * from './exchange/actions-v2-results.js'

export * from './names-read.js'
export * from './rpc-errors.js'
export {
  parseStateProof,
  stateProofRequest,
  verifyStateProof,
  STATE_PROOF_SCHEMA_VERSION,
  MAX_STATE_PROOF_STORAGE_KEYS,
  type AccountProof,
  type StateProof,
  type StateProofRequest,
  type StateProofStorageEntry,
  type VerifiedStateProof,
} from './state-proof.js'
