const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/AsyncStorageManager.ts')).href
const baseMessage = { message: 'hello world', attachment: null, buttons: [] }

test('calculateMessageHash is deterministic for the same payload', async () => {
  const { AsyncStorageManager } = await import(moduleUrl)
  assert.equal(
    AsyncStorageManager.calculateMessageHash({ ...baseMessage }),
    AsyncStorageManager.calculateMessageHash({ ...baseMessage })
  )
})

test('calculateMessageHash keeps anagrams and reordered payloads distinct', async () => {
  const { AsyncStorageManager } = await import(moduleUrl)
  const ab = AsyncStorageManager.calculateMessageHash({ ...baseMessage, message: 'ab' })
  const ba = AsyncStorageManager.calculateMessageHash({ ...baseMessage, message: 'ba' })
  assert.notEqual(ab, ba)
})

test('calculateMessageHash accounts for message, buttons and attachment metadata', async () => {
  const { AsyncStorageManager } = await import(moduleUrl)
  const hashes = new Set([
    AsyncStorageManager.calculateMessageHash({ message: 'same', attachment: null, buttons: [] }),
    AsyncStorageManager.calculateMessageHash({ message: 'same', attachment: { name: 'a.pdf', lastModified: 1, type: 'application/pdf', url: 'data:a' }, buttons: [] }),
    AsyncStorageManager.calculateMessageHash({ message: 'same', attachment: { name: 'b.pdf', lastModified: 1, type: 'application/pdf', url: 'data:b' }, buttons: [] }),
    AsyncStorageManager.calculateMessageHash({ message: 'same', attachment: null, buttons: [{ id: 'btn-1' }] })
  ])
  assert.equal(hashes.size, 4)
})

test('calculateMessageHash returns a non-negative safe integer', async () => {
  const { AsyncStorageManager } = await import(moduleUrl)
  const hash = AsyncStorageManager.calculateMessageHash({ ...baseMessage, message: 'x'.repeat(5000) })
  assert.ok(Number.isSafeInteger(hash))
  assert.ok(hash >= 0)
})
