const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/ScheduledExecutionStore.ts')).href
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function createExecution (overrides = {}) {
  return {
    id: 'exec-1',
    label: 'Daily archive',
    target: 'all chats',
    scheduledAt: 1_900_000_000_000,
    createdAt: 1_800_000_000_000,
    updatedAt: 1_800_000_000_000,
    status: 'scheduled',
    payload: { kind: 'archiveChats', delayMs: 250 },
    ...overrides
  }
}

function createDelayedStorage (initial = []) {
  let stored = structuredClone(initial)
  return {
    async getExecutions () {
      const snapshot = structuredClone(stored)
      await sleep(3)
      return snapshot
    },
    async setExecutions (executions) {
      await sleep(1)
      stored = structuredClone(executions)
    },
    snapshot () {
      return structuredClone(stored)
    }
  }
}

function createRunExclusive () {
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

test('two tabs racing to claim the same scheduled execution run it once', async () => {
  const { createScheduledExecutionStore } = await import(moduleUrl)
  const storage = createDelayedStorage([createExecution()])
  const runExclusive = createRunExclusive()
  const tabA = createScheduledExecutionStore(storage, runExclusive)
  const tabB = createScheduledExecutionStore(storage, runExclusive)

  const results = await Promise.all([tabA.claim('exec-1'), tabB.claim('exec-1')])
  const claimed = results.filter(Boolean)

  assert.equal(claimed.length, 1)
  assert.equal(claimed[0].status, 'running')
  assert.equal(storage.snapshot()[0].status, 'running')
})

test('scheduling another execution cannot overwrite an in-flight claim', async () => {
  const { createScheduledExecutionStore } = await import(moduleUrl)
  const storage = createDelayedStorage([createExecution()])
  const runExclusive = createRunExclusive()
  const tabA = createScheduledExecutionStore(storage, runExclusive)
  const tabB = createScheduledExecutionStore(storage, runExclusive)
  const second = createExecution({ id: 'exec-2', label: 'Second', scheduledAt: 1_900_000_100_000 })

  await Promise.all([tabA.claim('exec-1'), tabB.schedule(second)])

  const stored = storage.snapshot()
  assert.deepEqual(stored.map(execution => execution.id).sort(), ['exec-1', 'exec-2'])
  assert.equal(stored.find(execution => execution.id === 'exec-1').status, 'running')
})

test('claim only returns executions that are still scheduled', async () => {
  const { createScheduledExecutionStore } = await import(moduleUrl)
  const storage = createDelayedStorage([
    createExecution({ id: 'running', status: 'running' }),
    createExecution({ id: 'cancelled', status: 'cancelled' })
  ])
  const store = createScheduledExecutionStore(storage, createRunExclusive())

  assert.equal(await store.claim('running'), undefined)
  assert.equal(await store.claim('cancelled'), undefined)
  assert.equal(await store.claim('missing'), undefined)
})

test('schedule replaces an existing execution with the same id', async () => {
  const { createScheduledExecutionStore } = await import(moduleUrl)
  const storage = createDelayedStorage([createExecution()])
  const store = createScheduledExecutionStore(storage, createRunExclusive())
  const replacement = createExecution({ label: 'Updated', updatedAt: 1_800_000_000_001 })

  await store.schedule(replacement)

  assert.equal(storage.snapshot().length, 1)
  assert.equal(storage.snapshot()[0].label, 'Updated')
})

test('chrome storage adapter rejects when the claim write reports lastError', async () => {
  const { createScheduledExecutionStorage, createScheduledExecutionStore } = await import(moduleUrl)
  let runtimeError
  let setCalls = 0
  const area = {
    get (_keys, callback) {
      callback({ scheduledExecutions: [createExecution()] })
    },
    set (_items, callback) {
      setCalls += 1
      runtimeError = { message: 'QUOTA_BYTES quota exceeded' }
      callback()
      runtimeError = undefined
    }
  }
  const storage = createScheduledExecutionStorage(area, () => runtimeError, 'scheduledExecutions')
  const store = createScheduledExecutionStore(storage, createRunExclusive())

  await assert.rejects(store.claim('exec-1'), /QUOTA_BYTES quota exceeded/)
  assert.equal(setCalls, 1)
})

test('a failed claim write rejects before any execution work is dispatched', async () => {
  const { createScheduledExecutionStore } = await import(moduleUrl)
  const storage = createDelayedStorage([createExecution()])
  storage.setExecutions = async () => {
    throw new Error('storage write failed')
  }
  const store = createScheduledExecutionStore(storage, createRunExclusive())
  let dispatched = false

  await assert.rejects(store.claim('exec-1').then(claimed => {
    dispatched = Boolean(claimed)
    return claimed
  }), /storage write failed/)

  assert.equal(dispatched, false)
  assert.equal(storage.snapshot()[0].status, 'scheduled')
})
