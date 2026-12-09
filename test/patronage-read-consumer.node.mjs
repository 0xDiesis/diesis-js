import assert from 'node:assert/strict'
import test from 'node:test'
import { createPublicClient, custom } from 'viem'
import * as root from '@diesis/sdk'
import * as patronage from '@diesis/sdk/patronage'

const grantId = `0x${'01'.padStart(64, '0')}`
const secondGrantId = `0x${'02'.padStart(64, '0')}`
const maximum = `0x${'f'.repeat(64)}`
const maxUint256 = (1n << 256n) - 1n
const hash = (value) => `0x${value.toString(16).padStart(64, '0')}`
const account = `0x${'22'.repeat(20)}`

const entries = [
  { name: 'root public extension', decorator: root.diesisPublicActions },
  { name: 'patronage subpath', decorator: patronage.patronageActions },
]

function grantWire(id = grantId) {
  return {
    grantId: id,
    balance: '0x20000000000001',
    totalContributed: maximum,
    totalSpent: '0x0',
    paused: false,
  }
}

function historyWire() {
  return {
    anchorBlockNumber: 10,
    anchorBlockHash: hash(10),
    retentionFloorBlockNumber: 1,
    retentionFloorBlockHash: hash(1),
    events: [
      {
        blockNumber: 5,
        blockHash: hash(5),
        transactionHash: hash(55),
        transactionIndex: 0,
        logIndex: 0,
        kind: 'grantContributed',
        grantId,
        campaignId: null,
        account,
        topics: [hash(999), grantId, `0x${'00'.repeat(12)}${account.slice(2)}`],
        data: hash(1),
      },
    ],
    next: null,
  }
}

test('built root and patronage entry points share the actual decorator', () => {
  assert.equal(root.patronageActions, patronage.patronageActions)
  assert.equal(typeof root.diesisPublicActions, 'function')
  assert.equal(typeof patronage.patronageActions, 'function')
})

for (const { name, decorator } of entries) {
  test(`${name}: built dist resolves and decodes grant, batch, and history smoke calls`, async () => {
    const requests = []
    const client = createPublicClient({
      transport: custom(
        {
          request: async ({ method, params }) => {
            requests.push({ method, params })
            if (method === 'diesis_getGrant') return grantWire(grantId)
            if (method === 'diesis_getGrants')
              return [grantWire(secondGrantId), grantWire(grantId)]
            if (method === 'diesis_getPatronHistory') return historyWire()
            throw new Error(`Unexpected fixture request ${method}`)
          },
        },
        { retryCount: 0 },
      ),
    }).extend(decorator)

    const grant = await client.getGrant({ grantId })
    assert.equal(grant.balance, 9007199254740993n)
    assert.equal(grant.totalContributed, maxUint256)
    assert.equal(grant.totalSpent, 0n)
    assert.equal(grant.paused, false)

    const grants = await client.getGrants({
      grantIds: [secondGrantId, grantId],
    })
    assert.deepEqual(
      grants.map((item) => item.grantId),
      [secondGrantId, grantId],
    )

    const page = await client.getPatronHistory({ limit: 1 })
    assert.equal(page.anchorBlockNumber, 10n)
    assert.equal(page.events[0].blockNumber, 5n)
    assert.equal(page.next, null)

    assert.deepEqual(requests, [
      { method: 'diesis_getGrant', params: [grantId] },
      {
        method: 'diesis_getGrants',
        params: [{ grantIds: [secondGrantId, grantId] }],
      },
      { method: 'diesis_getPatronHistory', params: [{ limit: 1 }] },
    ])
  })
}
