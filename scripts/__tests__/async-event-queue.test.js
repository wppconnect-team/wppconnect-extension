const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

globalThis.window = globalThis

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/AsyncEventQueue.ts')).href

function deferred () {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

async function waitFor (predicate, timeoutMs = 2000) {
  const startedAt = Date.now()
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error('Timed out waiting for queue state')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

test('items added after stop() still run while an in-flight handler finishes', async () => {
  const { AsyncEventQueue } = await import(moduleUrl)
  const queue = new AsyncEventQueue()
  const calls = []
  const firstStarted = deferred()
  const releaseFirst = deferred()

  queue.add({
    eventHandler: async (detail) => {
      calls.push(detail.name)
      if (detail.name === 'first') {
        firstStarted.resolve()
        await releaseFirst.promise
      }
    },
    detail: { name: 'first' }
  })
  await firstStarted.promise

  queue.add({ eventHandler: async (detail) => { calls.push(detail.name) }, detail: { name: 'discarded' } })
  queue.stop()
  queue.add({ eventHandler: async (detail) => { calls.push(detail.name) }, detail: { name: 'after-stop' } })

  releaseFirst.resolve()
  await waitFor(() => !queue.getStatus().isProcessing)
  assert.deepEqual(calls, ['first', 'after-stop'])
})

test('stop() discards queued items and reports them in the final status total', async () => {
  const { AsyncEventQueue } = await import(moduleUrl)
  const queue = new AsyncEventQueue()
  const firstStarted = deferred()
  const releaseFirst = deferred()

  queue.add({
    eventHandler: async () => {
      firstStarted.resolve()
      await releaseFirst.promise
    },
    detail: { name: 'first' }
  })
  await firstStarted.promise

  queue.add({ eventHandler: async () => {}, detail: { name: 'queued-1' } })
  queue.add({ eventHandler: async () => {}, detail: { name: 'queued-2' } })
  queue.stop()

  const stoppedStatus = queue.getStatus()
  assert.equal(stoppedStatus.remainingItems, 2)

  releaseFirst.resolve()
  await waitFor(() => !queue.getStatus().isProcessing)

  const status = queue.getStatus()
  assert.equal(status.processedItems, 1)
  assert.equal(status.failedItems, 0)
  assert.equal(status.remainingItems, 2)
  assert.equal(status.totalItems, 3)
})

test('queued items run sequentially and batch status only counts its own items', async () => {
  const { AsyncEventQueue } = await import(moduleUrl)
  const queue = new AsyncEventQueue()
  const order = []

  queue.add({ eventHandler: async (detail) => { order.push(detail.name) }, detail: { name: 'a1', batchId: 'a' } })
  queue.add({ eventHandler: async (detail) => { order.push(detail.name) }, detail: { name: 'b1', batchId: 'b' } })
  queue.add({ eventHandler: async (detail) => { order.push(detail.name) }, detail: { name: 'a2', batchId: 'a' } })

  await waitFor(() => !queue.getStatus().isProcessing)
  assert.deepEqual(order, ['a1', 'b1', 'a2'])

  const status = queue.getStatus()
  assert.equal(status.processedItems, 3)
  assert.equal(status.remainingItems, 0)
  assert.equal(status.totalItems, 3)

  const batchStatus = queue.getStatus('a')
  assert.equal(batchStatus.processedItems, 2)
  assert.equal(batchStatus.totalItems, 2)
  assert.equal(batchStatus.isProcessing, false)
})

test('status trims successful item payloads while keeping failed retry data', async () => {
  const { AsyncEventQueue } = await import(moduleUrl)
  const queue = new AsyncEventQueue()
  const successful = { contact: '5511999999999', message: 'hello', attachment: { base64: 'x'.repeat(200) }, buttons: [{ text: 'ok' }], delay: 0.01, hash: 7 }
  const failed = { contact: '5511888888888', message: 'retry me', attachment: null, buttons: [], delay: 2, hash: 9 }

  queue.add({ eventHandler: async () => {}, detail: successful })
  queue.add({ eventHandler: async () => { throw new Error('Number not on WhatsApp') }, detail: failed })
  await waitFor(() => !queue.getStatus().isProcessing)

  const status = queue.getStatus()
  assert.equal(status.items.length, 2)
  assert.deepEqual(status.items[0], { detail: { contact: '5511999999999' }, elapsedTime: status.items[0].elapsedTime })
  assert.deepEqual(status.items[1], { detail: failed, elapsedTime: status.items[1].elapsedTime, error: 'Number not on WhatsApp' })
})
