const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

globalThis.window = globalThis

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/AsyncEventQueue.ts')).href

async function waitFor (predicate, timeoutMs = 1500) {
  const startedAt = Date.now()
  while (!predicate()) {
    if (Date.now() - startedAt > timeoutMs) throw new Error('Timed out waiting for queue state')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

async function freshQueue (name) {
  const mod = await import(`${moduleUrl}?case=${name}`)
  return mod.default
}

async function warmUp (queue) {
  let done = 0
  queue.add({ eventHandler: async () => { done += 1 }, detail: { delay: 0 } })
  queue.pause()
  queue.resume()
  await waitFor(() => done === 1)
}

test('resume() while an item is in flight releases the next item', async () => {
  const queue = await freshQueue('in-flight')
  await warmUp(queue)

  const order = []
  let release
  const gate = new Promise(resolve => { release = resolve })

  queue.add({
    eventHandler: async () => {
      order.push('first')
      await gate
    },
    detail: { delay: 0 }
  })
  await waitFor(() => order.length === 1)

  queue.add({ eventHandler: async () => { order.push('second') }, detail: { delay: 0 } })
  queue.pause()
  queue.resume()
  release()

  await waitFor(() => order.length === 2)
  assert.deepEqual(order, ['first', 'second'])
})

test('resume() clears a pause requested before the queue starts waiting', async () => {
  const queue = await freshQueue('before-wait')
  await warmUp(queue)

  let processed = 0
  queue.add({ eventHandler: async () => { processed += 1 }, detail: { delay: 0 } })
  queue.pause()
  queue.resume()

  await waitFor(() => processed === 1)
  assert.equal(processed, 1)
})

test('pause() holds queued items until resume() is called', async () => {
  const queue = await freshQueue('holds')
  const order = []
  let release
  const gate = new Promise(resolve => { release = resolve })

  queue.add({
    eventHandler: async () => {
      order.push('first')
      await gate
    },
    detail: { delay: 0 }
  })
  await waitFor(() => order.length === 1)

  queue.add({ eventHandler: async () => { order.push('second') }, detail: { delay: 0 } })
  queue.pause()
  release()

  await new Promise(resolve => setTimeout(resolve, 75))
  assert.deepEqual(order, ['first'])

  queue.resume()
  await waitFor(() => order.length === 2)
  assert.deepEqual(order, ['first', 'second'])
})
