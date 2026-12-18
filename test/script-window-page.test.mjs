// How the page shows a card script's window (web/card-scripts.js) as the script's frame reports what it draws: full over
// the app while it has a layer over its whole window, small again when the player shrinks it (and not pulled back while
// that layer stays), 全屏 to go back, Escape and the phone's back key to the script first, the 自动全屏 switch, and a
// window put away coming back for a layer the script opens anew. The real page code and the real frame, in a browser;
// skipped where there is no Chrome or Edge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { browserPath, openPage } from './browser-page.mjs'

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '../web')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }
const END = '</' + 'script>'

// The card's script: a galgame-like overlay the test opens and closes through messages; Escape closes it while `esc` is on.
const SCRIPT = `
const overlay = document.createElement('div')
overlay.style.cssText = 'position: fixed; inset: 0; background: #123; color: #fff'
overlay.textContent = '全屏的界面'
overlay.hidden = true
document.body.append(overlay)
let esc = true
addEventListener('keydown', event => { if (esc && event.key === 'Escape' && !overlay.hidden) overlay.hidden = true })
addEventListener('message', event => {
  const cmd = event.data && event.data.cmd
  if (cmd === 'open') overlay.hidden = false
  if (cmd === 'close') overlay.hidden = true
  if (cmd === 'noesc') esc = false
})
`
const LIST = { page: [{ name: '界面', content: SCRIPT, remote: false, buttons: [], events: [], data: {} }], server: [] }
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"></head><body>
<div class="stage"></div><div id="composer"><div class="composer-box"></div></div>
<script type="module">
import { initCardScripts } from '/card-scripts.js'
import { installFrameBridge } from '/compat.js'
import { listenForFrameHeights } from '/render.js'
// As app.js does: a frame whose page says hello at each load is one the page still talks to.
listenForFrameHeights()
const el = (tag, props = {}, kids = []) => {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (key === 'text') node.textContent = value
    else if (key === 'class') node.className = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'hidden') node.hidden = value
    else node.setAttribute(key, value)
  }
  node.append(...kids)
  return node
}
window.toasts = []
const chat = { id: 'c1', cardId: 'card1', path: [] }
const ui = initCardScripts({
  api: async url => (url.includes('script-buttons') ? ${JSON.stringify(LIST)} : null),
  el,
  toast: text => toasts.push(text),
  getChat: () => chat,
  frameContext: () => ({ names: { user: '你', char: '青' }, chatId: 'c1', cardId: 'card1', messageId: 0, lastId: 0, vars: { latest: {}, message: {} }, viewport: { height: innerHeight, width: innerWidth }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }] }),
  ownerContext: () => ({}),
  serverEvent: async () => {},
})
window.ui = ui
installFrameBridge({ scriptView: (view, context) => ui.scriptView(view, context), scriptKey: (key, context) => ui.scriptKey(key, context), toast() {}, ids: () => ({}) })
await ui.show(chat, { card: true })
window.ready = true
${END}</body></html>`

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'

test("a script's layer over its whole window: full over the app, shrunk by the player and not pulled back, Escape and back to the script first (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  const server = createServer(async (request, response) => {
    const name = new URL(request.url, 'http://x').pathname
    if (name === '/test.html') return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE)
    const file = path.join(WEB, name)
    if (!file.startsWith(WEB)) return response.writeHead(404).end()
    const body = await readFile(file).catch(() => null)
    if (!body) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': `${TYPES[path.extname(name)] ?? 'application/octet-stream'}; charset=utf-8` }).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}/test.html`)
  try {
    await view.until('window.ready === true', 30000)
    const inPage = code => view.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms))
      const until = async test => { for (let i = 0; i < 300 && !test(); i++) await wait(50); return test() }
      const layer = document.querySelector('.script-layer')
      const mode = () => (!layer.classList.contains('open') ? 'away' : layer.classList.contains('full') ? 'full' : layer.classList.contains('docked') ? 'docked' : 'big')
      const frame = () => document.querySelector('iframe.script-frame')
      const tell = cmd => frame().contentWindow.postMessage({ cmd }, '*')
      const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      const button = text => [...document.querySelectorAll('.script-window-tools button, .script-full-bar button')].find(b => b.textContent === text && !b.hidden && b.offsetParent)
      ${code}
    })()`)
    const steps = await inPage(`
      const out = {}
      await until(() => frame())
      await wait(1500)
      out.start = mode()
      // Asked again till it is heard: on a busy machine the script may not have started yet.
      await until(() => (tell('open'), mode() === 'full'))
      const box = frame().getBoundingClientRect()
      out.full = [mode(), Math.round(box.width) === innerWidth && Math.round(box.height) === innerHeight, Math.round(box.top)]
      out.told = toasts.length
      // Escape on the page: the script closes its layer; nothing left, the window goes away.
      esc()
      await until(() => mode() === 'away')
      out.escaped = mode()
      // Opened again, then shrunk by the player: docked, and it stays docked while the layer stays.
      tell('open')
      await until(() => mode() === 'full')
      button('缩小').click()
      await wait(1500)
      out.shrunk = [mode(), button('全屏') ? 'has 全屏' : 'no 全屏', button('自动全屏：开') ? 'switch on' : 'no switch']
      // 全屏 takes it back.
      button('全屏').click()
      out.again = mode()
      // A script that does nothing with Escape: the page shrinks the window.
      tell('noesc')
      await wait(200)
      esc()
      await until(() => mode() === 'docked')
      out.unhandled = mode()
      // The phone's back key, full: the script first, then shrunk; big: closed; docked: not taken.
      button('全屏').click()
      const taken = ui.back()
      await until(() => mode() === 'docked')
      out.back = [taken, mode(), ui.back()]
      // 自动全屏 off: closed and opened again, it stays small.
      button('自动全屏：开').click()
      tell('close')
      await until(() => mode() === 'away')
      // Shown once the script has heard it (a busy machine is slow); then a while, to see it does not go full.
      tell('open')
      await until(() => mode() !== 'away')
      await wait(1200)
      out.noAuto = mode()
      out.offSwitch = Boolean(button('自动全屏：关'))
      button('自动全屏：关').click()
      tell('close')
      await until(() => mode() === 'away')
      // Put away while full (收起): a chip; the script opening its layer anew brings it back full.
      tell('open')
      await until(() => mode() === 'full')
      button('收起').click()
      await until(() => mode() === 'away' && document.querySelector('.script-chips:not([hidden]) .script-chip'))
      out.putAway = [mode(), document.querySelectorAll('.script-chips:not([hidden]) .script-chip').length]
      tell('close')
      await until(() => mode() === 'away' && !document.querySelector('.script-chips:not([hidden]) .script-chip'))
      // Asked again till it is heard, as at the start: on a busy machine one sent while the script is still closing
      // its layer can go unheard.
      await until(() => (tell('open'), mode() === 'full'))
      out.reopened = mode()
      return out
    `)
    assert.equal(steps.start, 'away', 'nothing drawn yet: no window')
    assert.deepEqual(steps.full, ['full', true, 0], 'the frame covers the whole app')
    assert.equal(steps.told, 1, 'told once what happened')
    assert.equal(steps.escaped, 'away')
    assert.deepEqual(steps.shrunk, ['docked', 'has 全屏', 'switch on'])
    assert.equal(steps.again, 'full')
    assert.equal(steps.unhandled, 'docked')
    assert.deepEqual(steps.back, [true, 'docked', false])
    assert.equal(steps.noAuto, 'docked')
    assert.equal(steps.offSwitch, true)
    assert.deepEqual(steps.putAway, ['away', 1])
    assert.equal(steps.reopened, 'full', 'a layer opened anew is the script asking to be seen')
  } finally {
    await view.close()
    server.close()
  }
})
