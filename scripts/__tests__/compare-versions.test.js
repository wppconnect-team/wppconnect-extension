const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/compareVersions.ts')).href

test('a pre-release ranks below its release', async () => {
  const { compareVersions } = await import(moduleUrl)

  assert.ok(compareVersions('1.0.134-beta.1', '1.0.134') < 0)
  assert.ok(compareVersions('1.0.134', '1.0.134-beta.1') > 0)
  assert.equal(compareVersions('1.0.134-beta.1', '1.0.134-beta.1'), 0)
})

test('orders pre-release identifiers like semver', async () => {
  const { compareVersions } = await import(moduleUrl)

  assert.ok(compareVersions('1.0.0-alpha', '1.0.0-alpha.1') < 0)
  assert.ok(compareVersions('1.0.0-alpha.1', '1.0.0-beta') < 0)
  assert.ok(compareVersions('1.0.0-beta.2', '1.0.0-beta.11') < 0)
  assert.ok(compareVersions('1.0.0-1', '1.0.0-alpha') < 0)
})

test('compares release cores and v prefixes as before', async () => {
  const { compareVersions } = await import(moduleUrl)

  assert.ok(compareVersions('v1.0.134', '1.0.133') > 0)
  assert.equal(compareVersions('1.0.133', '1.0.133'), 0)
  assert.equal(compareVersions('1.0', '1.0.0'), 0)
  assert.ok(compareVersions('1.0.10', '1.0.9') > 0)
})

test('ignores build metadata', async () => {
  const { compareVersions } = await import(moduleUrl)

  assert.equal(compareVersions('1.2.3+build.5', '1.2.3'), 0)
  assert.ok(compareVersions('1.2.3-beta.1+sha.abc', '1.2.3-beta.1') === 0)
  assert.ok(compareVersions('1.2.3-beta.1+sha.abc', '1.2.3') < 0)
})
