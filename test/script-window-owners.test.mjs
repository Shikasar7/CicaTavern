// The windows of a chat's page scripts (web/card-scripts.js): one for the card's scripts together, one for each global
// script; a press of a button reaching its own script only; each script's variables saved as its own; the global
// scripts changed making only their window again; a window put away before the card's scripts shared one still put away;
// another frame's event reaching a window without popping it up; a script that keeps reloading its window stopped. The
// real page code and frames, in a browser; skipped where there is no Chrome or Edge.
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
const script = (name, content, extra = {}) => ({ name, id: `id-${name}`, content, remote: false, buttons: [], events: [], data: {}, ...extra })
const CARD = {
  page: [
    script('甲', `const p = document.createElement('div'); p.textContent = '甲的面板'; document.body.append(p); eventOnButton('同名', () => toastr.info('A-press')); eventOn('ping', () => toastr.info('A-ping')); replaceVariables({ a: 1 }, { type: 'script' }); eventOnButton('预设', () => toastr.info('P-' + getLoadedPresetName())); addEventListener('from-card', () => toastr.info('A-heard')); addEventListener('close', () => toastr.info('A-close')); addEventListener('message', event => { if (event instanceof CustomEvent) toastr.info('A-fake-message') })`, { buttons: ['同名', '预设'], events: ['ping'] }),
    script('乙', `eventOnButton('同名', () => toastr.info('B-press')); eventOnButton('开面板', () => { const p = document.createElement('div'); p.textContent = '乙的面板'; document.body.append(p) }); eventOnButton('重载', () => reloadIframe())`, { buttons: ['同名', '开面板', '重载'] }),
  ],
  server: [],
}
// A global script that reloads its window as soon as it is loaded, again and again.
const GLOBAL = sign => ({ page: [script('全', `toastr.info('G-loaded-${sign}'); addEventListener('from-card', () => toastr.info('G-heard')); setTimeout(() => reloadIframe(), 50)`)], server: [] })
// A message's page of the card: it dispatches events on "SillyTavern's window", one of its own and one under the browser's name.
const MESSAGE_PAGE = `<p>开场</p><script>setInterval(() => { parent.dispatchEvent(new CustomEvent('from-card')); parent.dispatchEvent(new CustomEvent('close')); parent.dispatchEvent(new CustomEvent('message', { detail: 1 })) }, 400)${END}`
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"></head><body>
<div class="stage"></div><div id="composer"><div class="composer-box"></div></div>
<script>if (location.search.includes('away')) localStorage.setItem('agentTavernScriptsAway', JSON.stringify(['card1/甲']))${END}
<script type="module">
import { initCardScripts } from '/card-scripts.js'
import { installFrameBridge } from '/compat.js'
import { htmlFrame, listenForFrameHeights } from '/render.js'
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
window.logs = []
window.globalSign = '1'
const lists = { card: ${JSON.stringify(CARD)}, global: { 1: ${JSON.stringify(GLOBAL(1))}, 2: ${JSON.stringify(GLOBAL(2))} } }
const chat = { id: 'c1', cardId: 'card1', path: [] }
const frameContext = () => ({ names: { user: '你', char: '青' }, chatId: 'c1', cardId: 'card1', messageId: 0, lastId: 0, vars: { latest: {}, message: {} }, viewport: { height: innerHeight, width: innerWidth }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }] })
const ui = initCardScripts({
  api: async url => (url.includes('/api/cards/') ? lists.card : url.includes('global-scripts') ? lists.global[window.globalSign] : url.includes('/th-preset') ? { loaded: 'preset-' + window.globalSign, names: [], inUse: {} } : null),
  el,
  toast: text => toasts.push(text),
  getChat: () => chat,
  frameContext: () => frameContext(),
  ownerContext: () => ({}),
  serverEvent: async () => {},
  logError: (message, stack) => logs.push([message, stack]),
})
window.ui = ui
window.chat = chat
installFrameBridge({ ...Object.fromEntries(['scriptView', 'scriptKey', 'scriptError', 'reloadScripts'].map(name => [name, (...args) => ui[name](...args)])), toast: (_level, text) => toasts.push(text), ids: () => ({ cardId: 'card1' }) })
await ui.show(chat, { card: true, cardName: '青', global: { sign: '1' } })
const messageFrame = htmlFrame(${JSON.stringify(MESSAGE_PAGE).replace(/</g, '\\u003c')}, frameContext())
messageFrame.removeAttribute('loading')
document.body.append(messageFrame)
window.ready = true
${END}</body></html>`

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'

async function withPage(query, run) {
  const server = createServer(async (request, response) => {
    const name = new URL(request.url, 'http://x').pathname
    if (name === '/test.html') return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGE)
    const file = path.join(WEB, name)
    const body = file.startsWith(WEB) ? await readFile(file).catch(() => null) : null
    if (!body) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': `${TYPES[path.extname(name)] ?? 'application/octet-stream'}; charset=utf-8` }).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}/test.html${query}`)
  try {
    await view.until('window.ready === true', 30000)
    await run(code => view.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms))
      const until = async test => { for (let i = 0; i < 300 && !test(); i++) await wait(50); return test() }
      const layer = document.querySelector('.script-layer')
      const mode = () => (!layer.classList.contains('open') ? 'away' : layer.classList.contains('full') ? 'full' : layer.classList.contains('docked') ? 'docked' : 'big')
      const button = (label, n = 0) => [...document.querySelectorAll('.script-bar .script-btn')].filter(b => b.textContent === label)[n]
      const windows = () => [...document.querySelectorAll('iframe.script-frame')].map(f => ({ key: f.dataset.script, scripts: JSON.parse(f.dataset.scripts || '[]'), id: f.dataset.frame }))
      ${code}
    })()`))
  } finally {
    await view.close()
    server.close()
  }
}

test("a chat's page scripts: the card's in one window, each global one in its own; buttons, variables and events each the right script's (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('', async inPage => {
    const result = await inPage(`
      await until(() => windows().length === 2 && toasts.some(t => t.startsWith('G-loaded')))
      await until(() => mode() !== 'away')
      const out = { windows: windows(), title: document.querySelector('.script-window-title').textContent, buttons: [...document.querySelectorAll('.script-bar .script-btn')].map(b => b.textContent) }
      // Another frame's event: heard, nothing pops up big.
      const before = mode()
      await ui.deliver('ping', [], 'elsewhere')
      await until(() => toasts.includes('A-ping'))
      out.delivered = [before, mode()]
      // The first 同名 is 甲's: only 甲 hears it.
      await wait(600)
      button('同名').click()
      await until(() => toasts.includes('A-press'))
      await wait(300)
      out.pressed = toasts.filter(t => /-press$/.test(t))
      // That press drew nothing: the window, with 甲's panel on it, stays small. One that draws more shows it big.
      out.afterPress = mode()
      // Its script reloads the window while it is small: made again, it comes back small.
      const firstFrame = windows().find(w => w.key === 'card1').id
      button('重载').click()
      await until(() => { const now = windows().find(w => w.key === 'card1')?.id; return Boolean(now) && now !== firstFrame && mode() !== 'away' })
      await wait(400)
      out.afterReload = mode()
      button('开面板').click()
      await until(() => mode() === 'big')
      out.afterDraw = mode()
      out.saved = JSON.parse(localStorage.getItem('agent-tavern:th-vars') || '{}').script || {}
      // A script reloading its window over and over: made again three times, then left.
      await wait(3500)
      out.reloads = toasts.filter(t => t === 'G-loaded-1').length
      // The global scripts changed: their window is made again, the card's keeps running.
      const cardFrame = windows().find(w => w.key === 'card1').id
      window.globalSign = '2'
      await ui.show(chat, { card: true, cardName: '青', global: { sign: '2' } })
      out.changed = await until(() => toasts.includes('G-loaded-2'))
      out.after = { card: windows().find(w => w.key === 'card1')?.id === cardFrame, global: windows().filter(w => w.key.startsWith('global/')).length }
      // The card's window, kept, reads the chat's presets as they are now.
      await wait(1500)
      button('预设').click()
      await until(() => toasts.some(t => t.startsWith('P-')))
      out.preset = toasts.find(t => t.startsWith('P-'))
      // The card's script reloads its window once: the global one's reloads are not counted against it.
      button('重载').click()
      out.cardReloaded = await until(() => { const now = windows().find(w => w.key === 'card1')?.id; return Boolean(now) && now !== cardFrame })
      // What the card's page dispatched on "SillyTavern's window": the card's scripts hear it, another owner's do not; nothing under the browser's own names.
      await until(() => toasts.includes('A-heard'))
      await until(() => toasts.includes('A-close'))
      out.heard = { card: toasts.includes('A-heard'), plain: toasts.includes('A-close'), global: toasts.includes('G-heard'), fake: toasts.includes('A-fake-message') }
      // A window between its pages (it said goodbye, render.js marks it leaving) is told nothing: whatever page is
      // loading there would get the event.
      // (What it answers is not heard either, so what is sent to it is counted on the frame itself.)
      const leaving = document.querySelector('iframe.script-frame[data-script="card1"]')
      leaving.dataset.leaving = ''
      const sent = []
      Object.defineProperty(leaving, 'contentWindow', { configurable: true, get: () => ({ postMessage: message => sent.push(message) }) })
      await ui.deliver('ping', [], 'elsewhere')
      await wait(800)
      out.leavingPings = sent.filter(message => message?.agentTavernEvent?.type === 'ping').length
      delete leaving.contentWindow
      delete leaving.dataset.leaving
      return out
    `)
    const keys = result.windows.map(w => w.key).sort()
    assert.deepEqual(keys, ['card1', 'global/全'], 'one window for the card, one for the global script')
    assert.deepEqual(result.windows.find(w => w.key === 'card1').scripts, ['card1/甲', 'card1/乙'])
    assert.equal(result.title, '「青」的脚本')
    assert.deepEqual(result.buttons, ['同名', '预设', '同名', '开面板', '重载'])
    assert.deepEqual(result.pressed, ['A-press'], 'a button of the same name of another script stays still')
    assert.deepEqual(result.saved['card1/甲'], { a: 1 })
    assert.deepEqual(result.delivered, ['docked', 'docked'], 'an event is not a press: nothing pops up big')
    assert.equal(result.reloads, 4, 'loaded, then made again three times, and no more')
    assert.equal(result.afterPress, 'docked', "a press that draws nothing does not show the window big for another script's panel")
    assert.equal(result.afterReload, 'docked', 'a window its script reloads comes back as it was shown')
    assert.equal(result.afterDraw, 'big', 'more drawn after a press: shown big')
    assert.equal(result.changed, true, 'a script changed to code of the same length is started again')
    assert.deepEqual(result.after, { card: true, global: 1 })
    assert.equal(result.preset, 'P-preset-2', 'a window kept running is told the presets read again')
    assert.deepEqual(result.heard, { card: true, plain: true, global: false, fake: false }, "an event on SillyTavern's window stays with its owner's scripts")
    assert.equal(result.leavingPings, 0, 'a window between its pages is told nothing')
    assert.equal(result.cardReloaded, true, "each window's reloads are counted apart")
  })
})

test('a window put away before the card\'s scripts shared one stays put away (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('?away', async inPage => {
    const result = await inPage(`
      await until(() => windows().length === 2)
      await until(() => document.querySelector('.script-chips:not([hidden]) .script-chip'))
      await wait(500)
      const chips = [...document.querySelectorAll('.script-chips:not([hidden]) .script-chip')].map(b => b.textContent)
      // Brought back: the record it was kept under goes.
      document.querySelector('.script-chips .script-chip').click()
      await until(() => JSON.parse(localStorage.getItem('agentTavernScriptsAway') || '[]').length === 0)
      return { chips, shown: document.querySelector('.script-window-title').textContent, away: JSON.parse(localStorage.getItem('agentTavernScriptsAway') || '[]') }
    `)
    assert.deepEqual(result.chips, ['「青」的脚本'])
    assert.equal(result.shown, '「青」的脚本')
    assert.deepEqual(result.away, [])
  })
})

test('a script that fails as it starts: told once for its window, cut short, and each failure whole in 错误日志 (drawn in a browser)', { skip, timeout: 120000 }, async () => {
  await withPage('', async inPage => {
    const result = await inPage(`
      await until(() => windows().some(w => w.key === 'card1'))
      const frame = windows().find(w => w.key === 'card1').id
      const long = '$(async function () { ' + 'x'.repeat(300) + ' }) is not a function'
      ui.scriptError({ script: '乙', message: long, line: 12, stack: 'TypeError: …' }, { frame })
      ui.scriptError({ script: '乙', message: long, line: 12, stack: 'TypeError: …' }, { frame })
      ui.scriptError({ script: '甲', message: '甲坏了' }, { frame })
      return { toasts: toasts.filter(t => t.includes('出错了')), logs }
    `)
    assert.equal(result.toasts.length, 1, 'one notice for the window')
    assert.ok(result.toasts[0].startsWith('脚本「乙」出错了：$(async function'))
    assert.ok(result.toasts[0].length < 160, 'the notice is cut short')
    assert.equal(result.logs.length, 2, 'each failure once in the log')
    assert.equal(result.logs[0][0], `「青」的脚本「乙」第 12 行：$(async function () { ${'x'.repeat(300)} }) is not a function`)
    assert.equal(result.logs[0][1], 'TypeError: …')
    assert.equal(result.logs[1][0], '「青」的脚本「甲」：甲坏了')
  })
})
