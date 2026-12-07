// A card frame (web/compat.js shimMain) run in a vm for tests: its requests to the page kept and answered.
import vm from 'node:vm'
import { frameShim } from '../web/compat.js'

export const settle = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param more - more of the frame's context (storage, storageRoom, scriptFrame…).
 * @param answer - (op, args) → what the page answers a request with (null by default).
 * → { context, run(code) → the requests it made, press(name), deliver(data) }.
 */
export function frame(more = {}, { answer = () => null } = {}) {
  const asked = []
  const listeners = []
  const anything = () => {
    const proxy = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : proxy), apply: () => proxy, construct: () => proxy })
    return proxy
  }
  const deliver = data => listeners.forEach(fn => fn({ source: page, data }))
  const page = {
    postMessage(message) {
      asked.push({ op: message.op, args: message.args })
      // Taken up by the page on a later turn, as a posted message is.
      if (message.id) setTimeout(() => deliver({ agentTavernReply: 'f1', id: message.id, ok: true, value: answer(message.op, message.args) }))
    },
  }
  const box = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, clearInterval, queueMicrotask, Promise, URL, URLSearchParams, structuredClone, TextEncoder, TextDecoder,
    // A scripts' window measures itself every second (compat.js): that keeps going, but does not keep the test running.
    setInterval: (...args) => {
      const timer = setInterval(...args)
      timer.unref?.()
      return timer
    },
    parent: page,
    document: anything(),
    addEventListener: (type, fn) => type === 'message' && listeners.push(fn),
    removeEventListener() {},
    postMessage() {},
    location: { href: 'about:srcdoc' },
    navigator: { userAgent: 'node' },
    // A frame cannot reach other sites itself (its CSP): the app relays what the player allows (compat.js frameFetch).
    fetch: async () => {
      throw new TypeError('Failed to fetch')
    },
    Headers, Response, Request, ReadableStream, DOMException,
    screen: { height: 800, width: 1200 },
    innerHeight: 800,
    innerWidth: 1200,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: fn => setTimeout(fn, 16),
  }
  box.window = box
  box.self = box
  box.top = page
  const context = vm.createContext(box)
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', key: 'k', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [{ message_id: 0, name: 'x', role: 'assistant', message: '开场' }, { message_id: 1, name: 'x', role: 'assistant', message: '回复' }], lastId: 1, ...more })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\/script>$/, ''), context, { timeout: 5000 })
  return {
    context,
    /** What running `code` asked of the page. */
    async run(code) {
      await settle(2)
      asked.length = 0
      try {
        const result = vm.runInContext(code, context, { timeout: 2000 })
        if (result && typeof result.catch === 'function') result.catch(() => {})
      } catch {}
      await settle(8)
      return asked.splice(0)
    },
    /** `code` run in the frame, its value or what it threw ({ threw: name }). */
    eval(code) {
      try {
        return vm.runInContext(code, context, { timeout: 2000 })
      } catch (error) {
        return { threw: error?.name ?? String(error) }
      }
    },
    /** A script button's press, as web/card-scripts.js pressOnPage sends it. */
    press: name => deliver({ agentTavernButton: name, args: [] }),
    deliver,
  }
}
