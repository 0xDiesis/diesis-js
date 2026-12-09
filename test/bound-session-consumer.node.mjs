import assert from 'node:assert/strict'
import test from 'node:test'
import { decodeFunctionData } from 'viem'
import * as root from '@diesis/sdk'
import * as exchange from '@diesis/sdk/exchange'
import * as viem from '@diesis/sdk/abi/viem'

const principal = `0x${'11'.repeat(20)}`
const sessionKey = `0x${'22'.repeat(20)}`
const limits = { version: 3, maxEncodedBytes: 16384n, bindingCheckGas: 1000n }
const batch = {
  atomicity: 'atomicAll',
  actions: [
    {
      kind: 'cancelByOrderId',
      clientActionId: `0x${'33'.repeat(16)}`,
      marketId: `0x${'44'.repeat(32)}`,
      orderId: `0x${'55'.repeat(32)}`,
    },
  ],
}
const parameters = {
  principal,
  sessionKey,
  authorizationGeneration: 7n,
  batch,
  limits,
}

test('built root and Exchange entry points share bound-session and V2 session-key exports', () => {
  for (const name of [
    'encodeBoundSessionBatch',
    'decodeBoundSessionBatch',
    'prepareBoundSessionActionsTransaction',
    'exchangeActionScopeV2',
    'prepareAcceptSessionKeyV2Transaction',
    'prepareAuthorizeSessionKeyV2Transaction',
    'prepareRevokeSessionKeyV2Transaction',
    'prepareCancelSessionKeyConsentV2Transaction',
    'prepareAuthorizeSessionKeyTransaction',
    'prepareRevokeSessionKeyTransaction',
  ]) {
    assert.equal(typeof root[name], 'function', name)
    assert.equal(root[name], exchange[name], name)
  }
})

test('built root and Exchange execute bound-session and V2 consent smoke calls', () => {
  const encoded = root.encodeBoundSessionBatch(parameters, limits)
  assert.deepEqual(exchange.decodeBoundSessionBatch(encoded, limits), {
    principal,
    authorizationGeneration: 7n,
    batch,
  })
  assert.throws(
    () =>
      exchange.prepareBoundSessionActionsTransaction({
        ...parameters,
        book: 'spot',
      }),
    /bound-session submission is unavailable/,
  )

  const terms = {
    actionScope: exchange.exchangeActionScopeV2(['cancelByOrderId']),
    validUntil: 4_000n,
    maxNotionalOrSpend: 0n,
    allowedMarketsMask: `0x${'ff'.repeat(32)}`,
  }
  const request = root.prepareAuthorizeSessionKeyV2Transaction({
    sessionKey,
    ...terms,
  })
  assert.equal(request.to, viem.diesisContracts.settlement.address)
  assert.equal(request.value, 0n)
  assert.deepEqual(
    decodeFunctionData({
      abi: viem.diesisContracts.settlement.abi,
      data: request.data,
    }),
    {
      functionName: 'authorizeSessionKeyV2',
      args: [sessionKey, ...Object.values(terms)],
    },
  )
})
