const assert = require('node:assert/strict')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { test } = require('node:test')

const moduleUrl = pathToFileURL(path.join(__dirname, '../../src/utils/AsyncChromeMessageManager.ts')).href
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

class FakeWindow {
  constructor () {
    this.origin = 'https://web.whatsapp.com'
    this.location = { origin: this.origin }
    this.listeners = new Map()
  }

  addEventListener (type, listener) {
    const set = this.listeners.get(type) || new Set()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener (type, listener) {
    this.listeners.get(type)?.delete(listener)
  }

  postMessage (data) {
    const cloned = structuredClone(data)
    queueMicrotask(() => {
      for (const listener of [...(this.listeners.get('message') || [])]) {
        listener({ source: this, origin: this.origin, data: cloned })
      }
    })
  }

  setTimeout (callback, ms) {
    return setTimeout(callback, Math.min(ms || 0, 750))
  }

  clearTimeout (id) {
    clearTimeout(id)
  }
}

function installGlobals () {
  const fakeWindow = new FakeWindow()
  const runtimeListeners = new Set()
  const runtimeMessages = []

  globalThis.window = fakeWindow
  globalThis.chrome = {
    runtime: {
      onMessage: {
        addListener (listener) { runtimeListeners.add(listener) },
        removeListener (listener) { runtimeListeners.delete(listener) }
      },
      sendMessage (message) {
        runtimeMessages.push(structuredClone(message))
        return Promise.resolve()
      }
    },
    tabs: {
      query () {},
      sendMessage () {}
    }
  }

  return { fakeWindow, runtimeListeners, runtimeMessages }
}

test('concurrent same-type requests resolve with their own responses', async () => {
  installGlobals()
  const { default: AsyncChromeMessageManager } = await import(moduleUrl)
  const client = new AsyncChromeMessageManager('webpage')
  const server = new AsyncChromeMessageManager('webpage')
  server.addHandler('ECHO', async payload => {
    await sleep(payload.delay)
    return `reply:${payload.id}`
  })

  const [first, second] = await Promise.all([
    client.sendMessage('ECHO', { id: 'first', delay: 25 }),
    client.sendMessage('ECHO', { id: 'second', delay: 1 })
  ])

  assert.equal(first, 'reply:first')
  assert.equal(second, 'reply:second')
})

test('responses carrying another request id are ignored', async () => {
  const { fakeWindow } = installGlobals()
  const { default: AsyncChromeMessageManager } = await import(moduleUrl)
  const client = new AsyncChromeMessageManager('webpage')
  const server = new AsyncChromeMessageManager('webpage')
  server.addHandler('ECHO', async payload => {
    await sleep(payload.delay)
    return `reply:${payload.id}`
  })

  const pending = client.sendMessage('ECHO', { id: 'real', delay: 20 })
  fakeWindow.postMessage({ source: 'Wppconnect', type: 'ECHO_RESPONSE', payload: 'stale', requestId: 'another-request' })
  fakeWindow.postMessage({ source: 'Wppconnect', type: 'ECHO_RESPONSE', payload: 'uncorrelated' })

  assert.equal(await pending, 'reply:real')
})

test('extension message handlers echo the request id on responses', async () => {
  const { runtimeListeners, runtimeMessages } = installGlobals()
  const { default: AsyncChromeMessageManager } = await import(moduleUrl)
  const popupManager = new AsyncChromeMessageManager('popup')
  popupManager.addHandler('ECHO', payload => `reply:${payload.id}`)

  for (const listener of runtimeListeners) {
    await listener({ source: 'Wppconnect', type: 'ECHO', payload: { id: 'r1' }, requestId: 'request-1' })
  }

  await sleep(5)
  const response = runtimeMessages.find(message => message.type === 'ECHO_RESPONSE')
  assert.ok(response, 'expected an ECHO_RESPONSE runtime message')
  assert.equal(response.payload, 'reply:r1')
  assert.equal(response.requestId, 'request-1')
})

test('sendMessage honours a per-request timeout', async () => {
  installGlobals()
  const { default: AsyncChromeMessageManager } = await import(moduleUrl)
  const client = new AsyncChromeMessageManager('webpage')

  const startedAt = Date.now()
  await assert.rejects(client.sendMessage('ECHO', { id: 'unanswered' }, 10), /message timeout: ECHO/)
  assert.ok(Date.now() - startedAt < 400, 'expected the custom 10 ms timeout instead of the 60 s default')
})
