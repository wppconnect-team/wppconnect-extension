const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/LogStore.ts')).href

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function createDelayedStorage (initial = [], delayMs = 5) {
  let stored = initial.slice()
  let failNextSet = false
  let failNextGet = false
  return {
    async getLogs () {
      if (failNextGet) {
        failNextGet = false
        throw new Error('storage read failed')
      }
      const snapshot = stored.slice()
      await sleep(delayMs)
      return snapshot
    },
    async setLogs (logs) {
      await sleep(delayMs)
      if (failNextSet) {
        failNextSet = false
        throw new Error('storage quota exceeded')
      }
      stored = logs.slice()
    },
    snapshot () {
      return stored.slice()
    },
    failNextSet () {
      failNextSet = true
    },
    failNextGet () {
      failNextGet = true
    }
  }
}

const entry = id => ({
  id: `log-${id}`,
  level: 2,
  message: `message ${id}`,
  attachment: false,
  contact: 'synthetic-contact'
})

test('concurrent appends are serialized so no log entry is lost', async () => {
  const { createLogStore } = await import(moduleUrl)
  const storage = createDelayedStorage()
  const store = createLogStore(storage)

  await Promise.all(Array.from({ length: 20 }, (_, index) => store.append(entry(index))))

  const stored = storage.snapshot()
  assert.equal(stored.length, 20)
  assert.deepEqual(stored.map(log => log.id), Array.from({ length: 20 }, (_, index) => `log-${index}`))
})

test('stored logs are capped to the newest entries', async () => {
  const { createLogStore, MAX_STORED_LOGS } = await import(moduleUrl)
  assert.equal(MAX_STORED_LOGS, 300)

  const storage = createDelayedStorage()
  const store = createLogStore(storage, 3)

  await Promise.all(Array.from({ length: 5 }, (_, index) => store.append(entry(index))))

  const stored = storage.snapshot()
  assert.deepEqual(stored.map(log => log.id), ['log-2', 'log-3', 'log-4'])
})

test('a failed write does not block later appends', async () => {
  const { createLogStore } = await import(moduleUrl)
  const storage = createDelayedStorage()
  const store = createLogStore(storage)

  storage.failNextSet()
  await assert.rejects(store.append(entry('failed')), /storage quota exceeded/)
  await store.append(entry('ok'))

  assert.deepEqual(storage.snapshot().map(log => log.id), ['log-ok'])
})

test('a failed read does not block later appends', async () => {
  const { createLogStore } = await import(moduleUrl)
  const storage = createDelayedStorage([entry('existing')])
  const store = createLogStore(storage)

  storage.failNextGet()
  await assert.rejects(store.append(entry('failed')), /storage read failed/)
  await store.append(entry('ok'))

  assert.deepEqual(storage.snapshot().map(log => log.id), ['log-existing', 'log-ok'])
})
