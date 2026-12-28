const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/queueRetry.ts')).href

test('collects failed send-message items with their original payload', async () => {
  const { collectFailedMessages } = await import(moduleUrl)
  const status = {
    isProcessing: false,
    totalItems: 3,
    processedItems: 1,
    remainingItems: 0,
    elapsedTime: 100,
    sendingMessage: false,
    waiting: false,
    failedItems: 2,
    items: [
      { detail: { contact: '5511999999999', message: 'ok', attachment: null, buttons: [], delay: 1 }, elapsedTime: 10 },
      { detail: { contact: '5511888888888', message: 'retry me', attachment: null, buttons: [], delay: 2 }, elapsedTime: 10, error: 'Number not on WhatsApp' },
      { detail: { contact: '5511777777777', message: 'retry me too', attachment: null, buttons: [], delay: 3 }, elapsedTime: 10, error: 'Timeout' }
    ]
  }

  assert.deepEqual(collectFailedMessages(status), [
    { contact: '5511888888888', message: 'retry me', attachment: null, buttons: [], delay: 2 },
    { contact: '5511777777777', message: 'retry me too', attachment: null, buttons: [], delay: 3 }
  ])
})

test('fills defaults and skips failed items without a usable contact', async () => {
  const { collectFailedMessages } = await import(moduleUrl)
  const status = {
    items: [
      { detail: { contact: '5511999999999', message: 'retry', delay: 4 }, error: 'Timeout' },
      { detail: { contact: '', message: 'missing contact' }, error: 'Timeout' },
      { detail: null, error: 'Missing detail' }
    ]
  }

  assert.deepEqual(collectFailedMessages(status), [
    { contact: '5511999999999', message: 'retry', attachment: null, buttons: [], delay: 4 }
  ])
})

test('returns no retry payloads when the queue status is missing or has no failures', async () => {
  const { collectFailedMessages } = await import(moduleUrl)

  assert.deepEqual(collectFailedMessages(undefined), [])
  assert.deepEqual(collectFailedMessages({ items: [] }), [])
})

test('collects hash-based failed items using the QUEUE_STATUS detail shape', async () => {
  const { collectFailedMessages } = await import(moduleUrl)
  const status = {
    isProcessing: false,
    totalItems: 2,
    processedItems: 1,
    remainingItems: 0,
    elapsedTime: 100,
    sendingMessage: false,
    waiting: false,
    failedItems: 1,
    items: [
      { detail: { contact: '5511999999999', hash: 7, delay: 1, batchId: 'batch-1' }, elapsedTime: 10 },
      { detail: { contact: '5511888888888', hash: 42, delay: 2, scheduledAt: 123, batchId: 'batch-1' }, elapsedTime: 10, error: 'Number not on WhatsApp' }
    ]
  }

  assert.deepEqual(collectFailedMessages(status), [
    { contact: '5511888888888', message: '', attachment: null, buttons: [], delay: 2, hash: 42 }
  ])
})
