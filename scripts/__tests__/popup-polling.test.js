const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const pollingUrl = pathToFileURL(path.join(__dirname, '../../src/utils/polling.ts')).href
const snapshotsUrl = pathToFileURL(path.join(__dirname, '../../src/utils/statusSnapshots.ts')).href

test('status polling runs fast while active and backs off while idle', async () => {
  const {
    ACTIVE_POLL_DELAY_MS,
    IDLE_POLL_DELAY_MS,
    LOGS_POLL_DELAY_MS,
    SCHEDULED_POLL_DELAY_MS,
    getStatusPollDelayMs
  } = await import(pollingUrl)

  assert.equal(ACTIVE_POLL_DELAY_MS, 500)
  assert.equal(getStatusPollDelayMs(true), ACTIVE_POLL_DELAY_MS)
  assert.equal(getStatusPollDelayMs(false), IDLE_POLL_DELAY_MS)
  assert.equal(IDLE_POLL_DELAY_MS, 5000)
  assert.equal(LOGS_POLL_DELAY_MS, 30000)
  assert.equal(SCHEDULED_POLL_DELAY_MS, 15000)
})

function deferred () {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function flush () {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

function createFakeTimers () {
  let nextId = 1
  const pending = new Map()
  return {
    timers: {
      setTimeout (callback, delayMs) {
        const id = nextId++
        pending.set(id, { callback, delayMs })
        return id
      },
      clearTimeout (id) {
        pending.delete(id)
      }
    },
    delays () {
      return [...pending.values()].map(entry => entry.delayMs)
    },
    fireNext () {
      const next = pending.entries().next().value
      if (!next) return false
      const [id, entry] = next
      pending.delete(id)
      entry.callback()
      return true
    },
    pendingCount () {
      return pending.size
    }
  }
}

test('poller runs one task at a time and coalesces trigger calls made while it is busy', async () => {
  const { createSingleFlightPoller } = await import(pollingUrl)
  const fake = createFakeTimers()
  const gates = [deferred(), deferred()]
  let calls = 0

  const poller = createSingleFlightPoller({
    task: () => {
      const gate = gates[calls]
      calls += 1
      return gate.promise
    },
    getDelayMs: () => 500,
    timers: fake.timers
  })

  poller.start()
  assert.equal(calls, 1)

  poller.trigger()
  poller.trigger()
  poller.trigger()
  assert.equal(calls, 1)
  assert.equal(fake.pendingCount(), 0)

  gates[0].resolve()
  await flush()
  assert.equal(calls, 2)

  gates[1].resolve()
  await flush()
  assert.equal(calls, 2)
  assert.deepEqual(fake.delays(), [500])
})

test('poller uses the active or idle delay after each completed run', async () => {
  const { createSingleFlightPoller } = await import(pollingUrl)
  const fake = createFakeTimers()
  let calls = 0
  let busy = true

  const poller = createSingleFlightPoller({
    task: () => {
      calls += 1
    },
    getDelayMs: () => (busy ? 500 : 3000),
    timers: fake.timers
  })

  poller.start()
  await flush()
  assert.equal(calls, 1)
  assert.deepEqual(fake.delays(), [500])

  busy = false
  assert.equal(fake.fireNext(), true)
  await flush()
  assert.equal(calls, 2)
  assert.deepEqual(fake.delays(), [3000])

  assert.equal(fake.fireNext(), true)
  await flush()
  assert.equal(calls, 3)
  assert.deepEqual(fake.delays(), [3000])
});

test('poller uses the latest successful status response so the first active queue or archive poll starts fast', async () => {
  const { createSingleFlightPoller } = await import(pollingUrl)

  for (const scope of ['queue', 'archive']) {
    const fake = createFakeTimers()
    let calls = 0
    let committedProcessing = false

    const poller = createSingleFlightPoller({
      task: () => {
        calls += 1
        const status = { isProcessing: calls === 1 }
        // React has not committed the state update when the poller schedules next.
        queueMicrotask(() => { committedProcessing = status.isProcessing })
        return status
      },
      getDelayMs: status => (status?.isProcessing ? 500 : 5000),
      timers: fake.timers
    })

    poller.start()
    await flush()
    assert.equal(calls, 1, `${scope}: first request runs immediately`)
    assert.equal(committedProcessing, true)
    assert.deepEqual(fake.delays(), [500], `${scope}: first active response must schedule the active delay`)

    assert.equal(fake.fireNext(), true)
    await flush()
    assert.equal(calls, 2, `${scope}: second request runs after active delay`)
    assert.deepEqual(fake.delays(), [5000], `${scope}: idle response backs off`)
  }
});

test('poller keeps the delay from the latest successful status when a refresh fails', async () => {
  const { createSingleFlightPoller } = await import(pollingUrl)
  const fake = createFakeTimers()
  const errors = []
  let calls = 0

  const poller = createSingleFlightPoller({
    task: () => {
      calls += 1
      if (calls === 1) return { isProcessing: true }
      return Promise.reject(new Error('temporary disconnect'))
    },
    getDelayMs: status => (status?.isProcessing ? 500 : 5000),
    timers: fake.timers,
    onError: error => errors.push(error)
  })

  poller.start()
  await flush()
  assert.deepEqual(fake.delays(), [500])

  assert.equal(fake.fireNext(), true)
  await flush()
  assert.equal(errors.length, 1)
  assert.equal(errors[0].message, 'temporary disconnect')
  assert.deepEqual(fake.delays(), [500], 'failed refresh keeps the last successful active delay')
});

test('poller trigger runs immediately, cancels the pending timer, and stop cancels everything', async () => {
  const { createSingleFlightPoller } = await import(pollingUrl)
  const fake = createFakeTimers()
  const gate = deferred()
  let calls = 0

  const poller = createSingleFlightPoller({
    task: () => {
      calls += 1
      return calls === 1 ? gate.promise : undefined
    },
    getDelayMs: () => 500,
    timers: fake.timers
  })

  poller.start()
  gate.resolve()
  await flush()
  assert.equal(calls, 1)
  assert.equal(fake.pendingCount(), 1)

  poller.trigger()
  await flush()
  assert.equal(calls, 2)
  assert.equal(fake.pendingCount(), 1)

  poller.stop()
  assert.equal(fake.pendingCount(), 0)
  poller.trigger()
  await flush()
  assert.equal(calls, 2)
  assert.equal(fake.fireNext(), false)
})

test('poller ignores an in-flight result that settles after stop and reports task errors', async () => {
  const { createSingleFlightPoller } = await import(pollingUrl)
  const fake = createFakeTimers()
  const gate = deferred()
  const errors = []
  let calls = 0

  const poller = createSingleFlightPoller({
    task: () => {
      calls += 1
      if (calls === 1) return Promise.reject(new Error('storage read failed'))
      return gate.promise
    },
    getDelayMs: () => 500,
    timers: fake.timers,
    onError: error => errors.push(error)
  })

  poller.start()
  await flush()
  assert.equal(errors.length, 1)
  assert.equal(errors[0].message, 'storage read failed')
  assert.equal(fake.pendingCount(), 1)

  fake.fireNext()
  assert.equal(calls, 2)
  poller.stop()
  gate.resolve()
  await flush()
  assert.equal(fake.pendingCount(), 0)
})
test('poller resumes after stop and start while the previous task is still in flight', async () => {
  const { createSingleFlightPoller } = await import(pollingUrl)
  const fake = createFakeTimers()
  const gates = [deferred(), deferred()]
  let calls = 0
  let inFlight = 0
  let maxInFlight = 0

  const poller = createSingleFlightPoller({
    task: () => {
      const gate = gates[calls]
      calls += 1
      inFlight += 1
      maxInFlight = Math.max(maxInFlight, inFlight)
      return Promise.resolve(gate?.promise).finally(() => { inFlight -= 1 })
    },
    getDelayMs: () => 500,
    timers: fake.timers
  })

  poller.start()
  assert.equal(calls, 1)
  poller.stop()
  poller.start()
  assert.equal(calls, 1)
  assert.equal(fake.pendingCount(), 0)

  gates[0].resolve()
  await flush()
  assert.equal(calls, 2)
  assert.equal(inFlight, 1)
  assert.equal(maxInFlight, 1)
  assert.equal(fake.pendingCount(), 0)

  gates[1].resolve()
  await flush()
  assert.equal(maxInFlight, 1)
  assert.equal(fake.pendingCount(), 1)
  assert.deepEqual(fake.delays(), [500])
})

test('sameQueueStatus ignores fresh objects with identical visible state but detects progress changes', async () => {
  const { sameQueueStatus } = await import(snapshotsUrl)
  const base = {
    isProcessing: false,
    totalItems: 2,
    processedItems: 2,
    remainingItems: 0,
    elapsedTime: 1200,
    sendingMessage: false,
    waiting: false,
    failedItems: 0,
    items: [{ detail: { contact: 'a' }, elapsedTime: 10 }, { detail: { contact: 'b' }, elapsedTime: 12 }]
  }
  const copy = { ...base, items: base.items.map(item => ({ ...item, detail: { ...item.detail } })) }

  assert.equal(sameQueueStatus(base, copy), true)
  assert.equal(sameQueueStatus(base, { ...copy, processedItems: 1 }), false)
  assert.equal(sameQueueStatus(base, { ...copy, items: copy.items.slice(0, 1) }), false)
  assert.equal(sameQueueStatus(undefined, copy), false)
})

test('sameQueueStatus detects failed-item retry payload changes even when counters are unchanged', async () => {
  const { sameQueueStatus } = await import(snapshotsUrl)
  const base = {
    isProcessing: false,
    totalItems: 1,
    processedItems: 0,
    remainingItems: 0,
    elapsedTime: 100,
    sendingMessage: false,
    waiting: false,
    failedItems: 1,
    items: [{
      detail: { contact: '5511999999999', message: 'first', attachment: null, buttons: [], delay: 1 },
      elapsedTime: 12,
      error: 'Number not on WhatsApp'
    }]
  }
  const copy = {
    ...base,
    items: base.items.map(item => ({
      ...item,
      detail: { ...item.detail, attachment: item.detail.attachment, buttons: [...item.detail.buttons] }
    }))
  }

  assert.equal(sameQueueStatus(base, copy), true)
  assert.equal(sameQueueStatus(base, {
    ...base,
    items: [{ ...base.items[0], detail: { ...base.items[0].detail, contact: '5511888888888' } }]
  }), false)
  assert.equal(sameQueueStatus(base, {
    ...base,
    items: [{ ...base.items[0], detail: { ...base.items[0].detail, message: 'second' } }]
  }), false)
  assert.equal(sameQueueStatus(base, {
    ...base,
    items: [{ ...base.items[0], detail: { ...base.items[0].detail, attachment: { name: 'a', url: 'data:1' } } }]
  }), false)
  assert.equal(sameQueueStatus(base, {
    ...base,
    items: [{ ...base.items[0], detail: { ...base.items[0].detail, buttons: [{ id: 'b' }] } }]
  }), false)
})

test('sameArchiveStatus compares archive fields and detects changes', async () => {
  const { sameArchiveStatus } = await import(snapshotsUrl)
  const base = {
    isProcessing: true,
    phase: 'archiving',
    totalItems: 10,
    totalChats: 12,
    archivedChats: 2,
    processedItems: 3,
    remainingItems: 7,
    failedItems: 0,
    elapsedTime: 500,
    currentChat: 'chat-1',
    waiting: false,
    aborted: false,
    failedChats: []
  }

  assert.equal(sameArchiveStatus(base, { ...base, failedChats: [] }), true)
  assert.equal(sameArchiveStatus(base, { ...base, currentChat: 'chat-2' }), false)
  assert.equal(sameArchiveStatus(base, { ...base, phase: 'finished', isProcessing: false }), false)
  assert.equal(sameArchiveStatus(undefined, base), false)
})

test('sameLogs and sameScheduledExecutions compare persisted snapshots without relying on object identity', async () => {
  const { sameLogs, sameScheduledExecutions } = await import(snapshotsUrl)
  const logs = [
    { id: '1', level: 3, message: 'ok', attachment: false, contact: 'a', date: 'now', executionDetails: { label: 'x', status: 'completed' } },
    { id: '2', level: 1, message: 'bad', attachment: true, contact: 'b', date: 'now' }
  ]
  const logCopies = logs.map(log => ({ ...log, executionDetails: log.executionDetails ? { ...log.executionDetails } : undefined }))
  assert.equal(sameLogs(logs, logCopies), true)
  assert.equal(sameLogs(logs, [...logs.slice(0, 1), { ...logs[1], message: 'changed' }]), false)
  assert.equal(sameLogs(logs, logs.slice(0, 1)), false)
  assert.equal(sameLogs([], []), true)

  const executions = [
    { id: 'e1', label: 'daily', target: 'a', scheduledAt: 10, createdAt: 1, updatedAt: 5, status: 'scheduled', payload: { kind: 'archiveChats', delayMs: 100 } }
  ]
  const executionCopies = executions.map(item => ({ ...item, payload: { ...item.payload } }))
  assert.equal(sameScheduledExecutions(executions, executionCopies), true)
  assert.equal(sameScheduledExecutions(executions, [{ ...executions[0], status: 'running' }]), false)
  assert.equal(sameScheduledExecutions(executions, [{ ...executions[0], updatedAt: 6 }]), false)
  assert.equal(sameScheduledExecutions(executions, [{ ...executions[0], updatedAt: 6 }]), false)
  assert.equal(sameScheduledExecutions(executions, []), false)
})

test('snapshot comparisons detect hash, successful contact, payload and result changes', async () => {
  const { sameQueueStatus, sameScheduledExecutions } = await import(snapshotsUrl)
  const failedBase = {
    isProcessing: false,
    totalItems: 1,
    processedItems: 0,
    remainingItems: 0,
    elapsedTime: 100,
    sendingMessage: false,
    waiting: false,
    failedItems: 1,
    items: [{
      detail: { contact: '5511999999999', message: 'first', attachment: null, buttons: [], delay: 1, hash: 11 },
      elapsedTime: 12,
      error: 'Number not on WhatsApp'
    }]
  }
  assert.equal(sameQueueStatus(failedBase, {
    ...failedBase,
    items: [{ ...failedBase.items[0], detail: { ...failedBase.items[0].detail, hash: 12 } }]
  }), false)

  const sentBase = {
    isProcessing: false,
    totalItems: 1,
    processedItems: 1,
    remainingItems: 0,
    elapsedTime: 100,
    sendingMessage: false,
    waiting: false,
    failedItems: 0,
    items: [{ detail: { contact: '5511000000001', message: 'first' }, elapsedTime: 12 }]
  }
  assert.equal(sameQueueStatus(sentBase, {
    ...sentBase,
    items: [{ ...sentBase.items[0], detail: { ...sentBase.items[0].detail, contact: '5511000000002' } }]
  }), false)

  const execution = {
    id: 'e1',
    label: 'daily',
    target: 'a',
    scheduledAt: 10,
    createdAt: 1,
    updatedAt: 5,
    status: 'completed',
    payload: { kind: 'archiveChats', delayMs: 100 },
    result: { archived: 1 }
  }
  assert.equal(sameScheduledExecutions([execution], [{ ...execution, payload: { kind: 'archiveChats', delayMs: 200 } }]), false)
  assert.equal(sameScheduledExecutions([execution], [{ ...execution, result: { archived: 2 } }]), false)
})
