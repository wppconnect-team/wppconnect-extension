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

function createSharedLock () {
  let tail = Promise.resolve()
  return async (_name, callback) => {
    const previous = tail
    let release
    tail = new Promise(resolve => { release = resolve })
    await previous
    try {
      return await callback()
    } finally {
      release()
    }
  }
}

test('two store instances backed by the same storage keep entries from both tabs', async () => {
  const { createLogStore } = await import(moduleUrl)
  const storage = createDelayedStorage([], 3)
  const runExclusive = createSharedLock()
  const tabA = createLogStore(storage, undefined, runExclusive)
  const tabB = createLogStore(storage, undefined, runExclusive)

  await Promise.all([
    ...Array.from({ length: 10 }, (_, index) => tabA.append(entry(`a-${index}`))),
    ...Array.from({ length: 10 }, (_, index) => tabB.append(entry(`b-${index}`)))
  ])

  const stored = storage.snapshot()
  assert.equal(stored.length, 20)
  assert.deepEqual(new Set(stored.map(log => log.id)), new Set([
    ...Array.from({ length: 10 }, (_, index) => `log-a-${index}`),
    ...Array.from({ length: 10 }, (_, index) => `log-b-${index}`)
  ]))
})

test('chrome storage adapter rejects failed log writes reported via lastError', async () => {
  const { createLogStorage, createLogStore } = await import(moduleUrl)
  let runtimeError
  let failWrites = true
  let stored = []
  const area = {
    get (_keys, callback) {
      callback({ logs: stored.slice() })
    },
    set (items, callback) {
      if (failWrites) runtimeError = { message: 'QUOTA_BYTES quota exceeded' }
      else stored = items.logs.slice()
      callback()
      runtimeError = undefined
    }
  }
  const storage = createLogStorage(area, () => runtimeError, 'logs')
  const store = createLogStore(storage)

  await assert.rejects(store.append(entry('quota')), /QUOTA_BYTES quota exceeded/)
  failWrites = false
  await store.append(entry('ok'))

  assert.deepEqual((await storage.getLogs()).map(log => log.id), ['log-ok'])
})

test('popup and content-script log clients share one background appender without losing entries', async () => {
  const { createLogAppendHandler, createLogClient, createLogStore } = await import(moduleUrl)
  const storage = createDelayedStorage([], 3)
  const handleMessage = createLogAppendHandler(createLogStore(storage))
  const sendToBackground = message => new Promise(resolve => {
    assert.equal(handleMessage(message, resolve), true)
  })
  const popupClient = createLogClient({ sendMessage: sendToBackground })
  const contentClient = createLogClient({ sendMessage: sendToBackground })

  await Promise.all([
    ...Array.from({ length: 10 }, (_, index) => popupClient.append(entry(`popup-${index}`))),
    ...Array.from({ length: 10 }, (_, index) => contentClient.append(entry(`content-${index}`)))
  ])

  const stored = storage.snapshot()
  assert.equal(stored.length, 20)
  assert.deepEqual(new Set(stored.map(log => log.id)), new Set([
    ...Array.from({ length: 10 }, (_, index) => `log-popup-${index}`),
    ...Array.from({ length: 10 }, (_, index) => `log-content-${index}`)
  ]))
})

test('log client rejects when background reports a storage failure', async () => {
  const { createLogClient } = await import(moduleUrl)
  const client = createLogClient({ sendMessage: async () => ({ ok: false, error: 'QUOTA_BYTES quota exceeded' }) })

  await assert.rejects(client.append(entry('quota')), /QUOTA_BYTES quota exceeded/)
})

test('log clients send one envelope and the background rejects nested envelopes', async () => {
  const { APPEND_LOG_MESSAGE_TYPE, createLogAppendHandler, createLogClient } = await import(moduleUrl)
  const log = entry('shape')
  const expected = { type: APPEND_LOG_MESSAGE_TYPE, log }
  const written = []
  const handler = createLogAppendHandler({
    async append(value) {
      written.push(value)
      return written
    }
  })
  const runtime = {
    sendMessage(message) {
      assert.equal(this, runtime)
      assert.deepEqual(message, expected)
      return new Promise(resolve => assert.equal(handler(message, resolve), true))
    }
  }

  assert.deepEqual(await createLogClient(runtime).append(log), [log])
  assert.equal(handler({ type: APPEND_LOG_MESSAGE_TYPE, log: expected }, assert.fail), false)
  assert.deepEqual(written, [log])
})

test('clear() waits for in-flight appends and removes logs in order', async () => {
  const { createLogStore } = await import(moduleUrl)
  const storage = createDelayedStorage([entry('existing')], 10)
  const store = createLogStore(storage)

  const inFlight = store.append(entry('before-clear'))
  const cleared = store.clear()
  const afterClear = store.append(entry('after-clear'))

  assert.deepEqual(await inFlight, [entry('existing'), entry('before-clear')])
  assert.deepEqual(await cleared, [])
  assert.deepEqual(await afterClear, [entry('after-clear')])
  assert.deepEqual(storage.snapshot(), [entry('after-clear')])
})

test('log client routes clear through one background handler and rejects failures', async () => {
  const { CLEAR_LOGS_MESSAGE_TYPE, createLogClient, createLogMessageHandler, createLogStore } = await import(moduleUrl)
  const storage = createDelayedStorage([entry('existing'), entry('older')], 2)
  const handler = createLogMessageHandler(createLogStore(storage))
  const runtime = {
    sendMessage(message) {
      return new Promise((resolve, reject) => {
        const handled = handler(message, response => {
          if (response.ok) resolve(response)
          else reject(new Error(response.error))
        })
        if (!handled) reject(new Error('unhandled log message'))
      })
    }
  }

  const client = createLogClient(runtime)
  const response = await runtime.sendMessage({ type: CLEAR_LOGS_MESSAGE_TYPE })
  assert.deepEqual(response, { ok: true, logs: [] })
  assert.deepEqual(await client.clear(), [])
  assert.deepEqual(storage.snapshot(), [])
  assert.deepEqual(await client.append(entry('fresh')), [entry('fresh')])

  assert.equal(handler({ type: CLEAR_LOGS_MESSAGE_TYPE, log: entry('nested') }, assert.fail), false)
  const failingClient = createLogClient({
    sendMessage: async () => ({ ok: false, error: 'Failed to save logs.' })
  })
  await assert.rejects(failingClient.clear(), /Failed to save logs/)
})
