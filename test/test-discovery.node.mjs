import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const sdkRoot = fileURLToPath(new URL('../', import.meta.url))

async function testInventory(directory, prefix = 'test') {
  const paths = []
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const relative = `${prefix}/${entry.name}`
    if (entry.isDirectory())
      paths.push(
        ...(await testInventory(path.join(directory, entry.name), relative)),
      )
    else if (/\.(test|spec)\.[cm]?[jt]sx?$/.test(entry.name))
      paths.push(relative)
  }
  return paths.sort()
}

function parseIncludeGlobs(viteConfigSource) {
  const block = viteConfigSource.match(
    /test:\s*\{[\s\S]*?include:\s*\[\s*((?:['"][^'"]+['"]\s*,?\s*)+)\]/u,
  )
  assert.ok(block, 'vite.config.ts must define test.include')
  const patterns = [...block[1].matchAll(/['"]([^'"]+)['"]/gu)].map(
    (match) => match[1],
  )
  assert.ok(patterns.length > 0, 'test.include must list at least one glob')
  return patterns
}

function parseExcludeGlobs(script) {
  return [...script.matchAll(/--exclude\s+(?:'([^']+)'|"([^"]+)"|(\S+))/gu)].map(
    (match) => match[1] ?? match[2] ?? match[3],
  )
}

test('SDK Vitest discovery config retains its suites, isolates opt-in proofs, and excludes downstream checkouts', async () => {
  const [viteConfigSource, manifestSource, inventory] = await Promise.all([
    readFile(path.join(sdkRoot, 'vite.config.ts'), 'utf8'),
    readFile(path.join(sdkRoot, 'package.json'), 'utf8'),
    testInventory(path.join(sdkRoot, 'test')),
  ])
  const manifest = JSON.parse(manifestSource)
  const includeGlobs = parseIncludeGlobs(viteConfigSource)
  const testScript = manifest.scripts?.test ?? ''
  const proverScript = manifest.scripts?.['test:prover'] ?? ''
  const excludeGlobs = parseExcludeGlobs(testScript)

  assert.ok(
    inventory.includes('test/privacy/real-proof.test.ts'),
    'real-proof.test.ts must remain in test inventory',
  )
  assert.ok(
    includeGlobs.some((glob) =>
      path.posix.matchesGlob('test/privacy/real-proof.test.ts', glob),
    ),
    'vite.config.ts test.include must match test/privacy/real-proof.test.ts',
  )
  assert.match(proverScript, /DIESIS_RUN_REAL_PROOFS=1/)
  assert.match(proverScript, /test\/privacy\/real-proof\.test\.ts/)

  const expected = inventory.filter(
    (name) =>
      !name.startsWith('test/browser/') &&
      name !== 'test/privacy/real-proof.test.ts',
  )
  const decoys = [
    'contracts-checkout/circuits/test/downstream.test.ts',
    'other-project/test/downstream.spec.ts',
    'root.test.ts',
    'node_modules/foreign/test/dependency.test.ts',
  ]

  const actual = [...inventory, ...decoys]
    .filter(
      (candidate) =>
        includeGlobs.some((glob) => path.posix.matchesGlob(candidate, glob)) &&
        !excludeGlobs.some((glob) => path.posix.matchesGlob(candidate, glob)),
    )
    .sort()

  assert.deepEqual(actual, expected)
})
