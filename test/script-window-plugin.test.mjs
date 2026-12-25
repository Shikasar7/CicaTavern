// A plugin's own script window (CicaTavern.scriptWindow, web/card-scripts.js pluginWindow, plans/75 第 4.1 节): opened
// from the plugin's panel as the player's word when the player clicked there, though the player had put it away; not
// popped up by a call the player did not click for once it was put away; put away by the plugin without that being the
// player's; and its panel and its script told each change once, with whose doing it was. Two plugins' windows each their
// own. The real page code and frames, clicked with the mouse, in a browser; skipped where there is no Chrome or Edge.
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
// A plugin's script: draws nothing until told to; says each change of its window, and what its own calls answered.
const SCRIPT = tag => `
const box = document.createElement('div')
box.style.cssText = 'padding: 20px; background: #eee; color: #222'
box.textContent = '${tag} 的工作台'
CicaTavern.scriptWindow.onChange(change => toastr.info('S${tag}:' + change.mode + '/' + change.by))
addEventListener('message', event => {
  const cmd = event.data && event.data.do
  if (cmd === 'draw') document.body.append(box)
  if (cmd === 'clear') box.remove()
  if (cmd === 'open') CicaTavern.scriptWindow.open({ size: event.data.size }).then(answer => toastr.info('SR${tag}:' + JSON.stringify(answer)))
  if (cmd === 'close') CicaTavern.scriptWindow.close().then(answer => toastr.info('SC${tag}:' + JSON.stringify(answer)))
})`
// A plugin's panel: one button over all of it that opens the window at the size last asked; the same without a click.
const PANEL = tag => `<style>html, body { margin: 0 } button { display: block; width: 160px; height: 50px }</style><button id="b">打开工作台</button><script>
let size = 'big'
const open = () => CicaTavern.scriptWindow.open({ size }).then(answer => toastr.info('PR${tag}:' + JSON.stringify(answer)))
CicaTavern.scriptWindow.onChange(change => toastr.info('P${tag}:' + change.mode + '/' + change.by))
document.getElementById('b').addEventListener('click', open)
addEventListener('message', event => {
  if (!event.data) return
  if (event.data.size) size = event.data.size
  if (event.data.panel === 'open') open()
  if (event.data.panel === 'mode') toastr.info('PM${tag}:' + CicaTavern.scriptWindow.mode())
})
${END}`
const GLOBAL = { page: [script('甲', SCRIPT('1'), { plugin: 'p1', buttons: ['工作台'] }), script('乙', SCRIPT('2'), { plugin: 'p2' })], server: [] }
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css">
<style>.panel { position: fixed; left: 10px; width: 160px; height: 50px; border: 0; z-index: 2147483000 }</style></head><body>
<div class="stage"></div><div id="composer"><div class="composer-box"></div></div>
<script>if (location.search.includes('away')) localStorage.setItem('agentTavernScriptsAway', JSON.stringify(['plugin/p1/甲']))${END}
<script type="module">
import { initCardScripts } from '/card-scripts.js'
import { frameListens, installFrameBridge } from '/compat.js'
import { htmlFrame, listenForFrameHeights } from '/render.js'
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
window.views = []
window.chat = { id: 'c1', cardId: 'card1', path: [] }
const frameContext = () => ({ names: { user: '你', char: '青' }, chatId: window.chat?.id ?? '', cardId: 'card1', messageId: 0, lastId: 0, vars: { latest: {}, message: {} }, viewport: { height: innerHeight, width: innerWidth }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }] })
const plugins = { p1: { id: 'p1', name: '一号', uses: ['buttons', 'panel'], hosts: [], on: true }, p2: { id: 'p2', name: '二号', uses: ['panel'], hosts: [], on: true }, p3: { id: 'p3', name: '三号', uses: ['panel'], hosts: [], on: true } }
// As app.js: the plugin's frames other than its windows.
const toPluginFrames = (id, message) => {
  for (const frame of document.querySelectorAll('iframe[data-card="' + CSS.escape('plugin:' + id) + '"]:not(.script-frame)')) if (frameListens(frame)) frame.contentWindow?.postMessage(message, '*')
}
const ui = initCardScripts({
  api: async url => (url.includes('global-scripts') ? ${JSON.stringify(GLOBAL)} : null),
  el,
  toast: text => toasts.push(text),
  getChat: () => window.chat,
  frameContext: () => frameContext(),
  ownerContext: () => ({}),
  serverEvent: async () => {},
  pluginOf: id => plugins[id] ?? null,
  toPluginFrames,
})
window.ui = ui
installFrameBridge({
  scriptView: (view, context) => { views.push(view); ui.scriptView(view, context) },
  scriptKey: (...args) => ui.scriptKey(...args),
  scriptError: () => {},
  reloadScripts: () => {},
  // As app.js: the frame's plugin, from its owner.
  pluginWindow: ({ action, size }, { card, frame, clicked }) => ui.pluginWindow(card.slice('plugin:'.length), { action, size }, { frame, clicked }),
  toast: (_level, text) => toasts.push(text),
  ids: () => ({ cardId: 'card1' }),
})
await ui.show(window.chat, { global: { sign: '1' } })
// Each plugin's panel, as plugins.js makes it: a frame of the plugin's own.
for (const [n, id] of [[1, 'p1'], [2, 'p2'], [3, 'p3']]) {
  const frame = htmlFrame(${JSON.stringify([1, 2, 3].map(n => PANEL(String(n)))).replace(/</g, '\\u003c')}[n - 1], { ...frameContext(), owner: 'plugin:' + id, storageOwner: 'plugin:' + id, plugin: true, hosts: [] })
  frame.removeAttribute('loading')
  frame.classList.add('panel')
  frame.id = 'panel-' + id
  frame.style.top = (10 + (n - 1) * 60) + 'px'
  document.body.append(frame)
}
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
    const inPage = code => view.evaluate(`(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms))
      const until = async test => { for (let i = 0; i < 300 && !test(); i++) await wait(50); return test() }
      const layer = document.querySelector('.script-layer')
      const mode = () => (!layer.classList.contains('open') ? 'away' : layer.classList.contains('full') ? 'full' : layer.classList.contains('docked') ? 'docked' : 'big')
      const shown = () => document.querySelector('.script-window-title').textContent
      const away = () => JSON.parse(localStorage.getItem('agentTavernScriptsAway') || '[]')
      const toScript = (key, message) => document.querySelector('iframe.script-frame[data-script="' + key + '"]').contentWindow.postMessage(message, '*')
      const toPanel = (id, message) => document.getElementById('panel-' + id).contentWindow.postMessage(message, '*')
      const said = prefix => toasts.filter(text => text.startsWith(prefix + ':')).map(text => text.slice(prefix.length + 1))
      // What a call answered, once it has.
      const answer = async (prefix, n) => { await until(() => said(prefix).length >= n); return JSON.parse(said(prefix)[n - 1] ?? 'null') }
      // The focus taken from any frame (what a click left there): a call after this is no click's.
      const unfocus = () => { document.activeElement?.blur?.(); document.body.focus() }
      ${code}
    })()`)
    // A real click of the mouse (the player's), in the middle of plugin `id`'s panel.
    const clickPanel = async id => {
      const at = JSON.parse(await view.evaluate(`JSON.stringify((({ x, y, width, height }) => ({ x: x + width / 2, y: y + height / 2 }))(document.getElementById('panel-${id}').getBoundingClientRect()))`))
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await view.cdp('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: 'left', clickCount: 1 })
    }
    await run(inPage, clickPanel)
  } finally {
    await view.close()
    server.close()
  }
}

test("a plugin's window the player put away: a call the player did not click for leaves it away and says so; a click in the plugin's panel opens it big, and it is no longer kept away (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('?away', async (inPage, clickPanel) => {
    const first = await inPage(`
      await until(() => document.querySelectorAll('iframe.script-frame').length === 2)
      await wait(600)
      toScript('plugin/p1/甲', { do: 'draw' })
      // Drawn, and put away before: a chip, no window.
      await until(() => document.querySelector('.script-chips:not([hidden])'))
      await wait(300)
      const before = { mode: mode(), away: away() }
      // The panel asks without a click: not opened; the chip shows itself for a moment.
      toPanel('p1', { panel: 'open' })
      const refused = await answer('PR1', 1)
      const peeked = Boolean(document.querySelector('.script-chips.out'))
      // Its own script asks the same: the same answer.
      toScript('plugin/p1/甲', { do: 'open' })
      const fromScript = await answer('SR1', 1)
      return { before, refused, peeked, fromScript, after: { mode: mode(), away: away() } }
    `)
    assert.deepEqual(first.before, { mode: 'away', away: ['plugin/p1/甲'] })
    assert.deepEqual(first.refused, { ok: false, mode: 'away', reason: 'dismissed' })
    assert.equal(first.peeked, true, 'its chip shows itself, for the player to see where it is')
    assert.deepEqual(first.fromScript, { ok: false, mode: 'away', reason: 'dismissed' })
    assert.deepEqual(first.after, { mode: 'away', away: ['plugin/p1/甲'] })
    await inPage('await wait(1800)') // the chips back behind their tab
    await clickPanel('p1')
    const second = await inPage(`
      const opened = await answer('PR1', 2)
      return { opened, mode: mode(), shown: shown(), away: away() }
    `)
    assert.deepEqual(second.opened, { ok: true, mode: 'big' })
    assert.equal(second.mode, 'big')
    assert.equal(second.shown, '甲（插件）')
    assert.deepEqual(second.away, [], 'no longer kept away on this device')
  })
})

test("a plugin's window not put away opens at the size asked without a click; one with nothing drawn yet opens when it draws; a plugin with no script on the page is told so (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('', async inPage => {
    const result = await inPage(`
      await until(() => document.querySelectorAll('iframe.script-frame').length === 2)
      await wait(600)
      unfocus()
      // Nothing drawn: asked for docked, it opens docked once it draws.
      toPanel('p1', { panel: 'open', size: 'docked' })
      const early = await answer('PR1', 1)
      const stillAway = mode()
      toScript('plugin/p1/甲', { do: 'draw' })
      await until(() => mode() === 'docked')
      const drawn = mode()
      toPanel('p1', { panel: 'open', size: 'full' })
      const full = await answer('PR1', 2)
      // Still full a while after (what the script says again as it shows does not shrink it).
      await wait(800)
      const fullAfter = mode()
      toPanel('p1', { panel: 'open', size: 'big' })
      const big = await answer('PR1', 3)
      toPanel('p3', { panel: 'open' })
      const none = await answer('PR3', 1)
      toPanel('p1', { panel: 'mode' })
      await until(() => said('PM1').length)
      return { early, stillAway, drawn, full, fullAfter, big, bigMode: mode(), none, panelMode: said('PM1')[0], away: away() }
    `)
    assert.deepEqual(result.early, { ok: true, mode: 'away' }, 'taken, shown when it draws')
    assert.equal(result.stillAway, 'away')
    assert.equal(result.drawn, 'docked')
    assert.deepEqual(result.full, { ok: true, mode: 'full' })
    assert.equal(result.fullAfter, 'full')
    assert.deepEqual(result.big, { ok: true, mode: 'big' })
    assert.equal(result.bigMode, 'big')
    assert.deepEqual(result.none, { ok: false, mode: 'away', reason: 'no-script' })
    assert.equal(result.panelMode, 'big', "the panel's mode() is its plugin's window")
    assert.deepEqual(result.away, [])
  })
})

test("a plugin putting its window away is not the player's: no chip, nothing kept, the bar's button opens it, another window going does not bring it back (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('', async inPage => {
    const result = await inPage(`
      await until(() => document.querySelectorAll('iframe.script-frame').length === 2)
      await wait(600)
      unfocus()
      toScript('plugin/p1/甲', { do: 'draw' })
      await until(() => mode() === 'docked')
      toScript('plugin/p1/甲', { do: 'close' })
      const closed = await answer('SC1', 1)
      await wait(300)
      const afterClose = { mode: mode(), away: away(), chips: !document.querySelector('.script-chips').hidden }
      // Another plugin's window comes and the player puts it away: the one its plugin put away stays away.
      toScript('plugin/p2/乙', { do: 'draw' })
      await until(() => mode() === 'docked' && shown() === '乙（插件）')
      ;[...document.querySelectorAll('.script-window-tools button')].find(b => b.textContent === '收起').click()
      await wait(500)
      const afterOther = { mode: mode(), away: away() }
      // Its button on the bar: big.
      document.querySelector('.script-bar .script-btn').click()
      await until(() => mode() === 'big')
      return { closed, afterClose, afterOther, pressed: { mode: mode(), shown: shown() } }
    `)
    assert.deepEqual(result.closed, { ok: true, mode: 'away' })
    assert.deepEqual(result.afterClose, { mode: 'away', away: [], chips: false })
    assert.deepEqual(result.afterOther, { mode: 'away', away: ['plugin/p2/乙'] })
    assert.deepEqual(result.pressed, { mode: 'big', shown: '甲（插件）' })
  })
})

test("each change of a plugin's window told once to its panel and its script, with whose doing it was: 收起, Escape, 缩小, the plugin's own, another chat (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('', async (inPage, clickPanel) => {
    const step = code => inPage(code)
    await step(`
      await until(() => document.querySelectorAll('iframe.script-frame').length === 2)
      await wait(600)
      unfocus()
      toScript('plugin/p1/甲', { do: 'draw' })
      await until(() => mode() === 'docked')
      toPanel('p1', { panel: 'open', size: 'big' })
      await until(() => mode() === 'big')
      // Escape: the player's, and put away as by 收起.
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await until(() => mode() === 'away')
      await wait(1800)
    `)
    await clickPanel('p1')
    await step(`
      await until(() => mode() === 'big')
      ;[...document.querySelectorAll('.script-window-tools button')].find(b => b.textContent === '收起').click()
      await until(() => mode() === 'away')
      await wait(1800)
      toPanel('p1', { size: 'full' })
      await wait(100)
    `)
    await clickPanel('p1')
    const result = await step(`
      await until(() => mode() === 'full')
      ;[...document.querySelectorAll('.script-full-bar button')].find(b => b.textContent === '缩小').click()
      await until(() => mode() === 'docked')
      toScript('plugin/p1/甲', { do: 'close' })
      await until(() => mode() === 'away')
      unfocus()
      toPanel('p1', { panel: 'open', size: 'big' })
      await until(() => mode() === 'big')
      await wait(300)
      // Shown again after it was away: the script's frame said what it has once more, for the page to set right.
      const again = views.filter(view => view.again).length
      window.chat = { id: 'c2', cardId: 'card1', path: [] }
      await ui.show(window.chat, { global: { sign: '1' } })
      await until(() => said('P1').at(-1) === 'away/app')
      await wait(500)
      return { panel: said('P1'), script: said('S1'), again }
    `)
    const BEFORE_CHAT = ['docked/app', 'big/plugin', 'away/player', 'big/plugin', 'away/player', 'full/plugin', 'docked/player', 'away/plugin', 'big/plugin']
    assert.deepEqual(result.panel, [...BEFORE_CHAT, 'away/app'], 'the panel: each change once, with whose doing it was')
    assert.deepEqual(result.script, BEFORE_CHAT, 'the script: each change of its own window once (its frame goes with the chat)')
    assert.ok(result.again >= 1, `the window shown again had its frame say what it has once more: ${result.again}`)
  })
})

test("two plugins' windows each their own: one's click does not open the other's, the other put away by the player stays so, and hears that it went for another (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('', async (inPage, clickPanel) => {
    await inPage(`
      await until(() => document.querySelectorAll('iframe.script-frame').length === 2)
      await wait(600)
      unfocus()
      // Plugin 2's window drawn, then put away by the player.
      toScript('plugin/p2/乙', { do: 'draw' })
      await until(() => mode() === 'docked' && shown() === '乙（插件）')
      ;[...document.querySelectorAll('.script-window-tools button')].find(b => b.textContent === '收起').click()
      await until(() => mode() === 'away')
      toScript('plugin/p1/甲', { do: 'draw' })
      await until(() => mode() === 'docked' && shown() === '甲（插件）')
      ;[...document.querySelectorAll('.script-window-tools button')].find(b => b.textContent === '收起').click()
      await until(() => mode() === 'away')
      await wait(1800)
    `)
    // A click in plugin 1's panel: its own window, not plugin 2's.
    await clickPanel('p1')
    const result = await inPage(`
      await until(() => mode() === 'big')
      const one = { shown: shown(), away: away() }
      // Plugin 2 asks while the focus is still in plugin 1's panel: not its click.
      toPanel('p2', { panel: 'open' })
      const two = await answer('PR2', 1)
      return { one, two, after: { mode: mode(), shown: shown(), away: away() } }
    `)
    assert.deepEqual(result.one, { shown: '甲（插件）', away: ['plugin/p2/乙'] })
    assert.deepEqual(result.two, { ok: false, mode: 'away', reason: 'dismissed' })
    assert.deepEqual(result.after, { mode: 'big', shown: '甲（插件）', away: ['plugin/p2/乙'] })
    await inPage('await wait(1800)')
    await clickPanel('p2')
    const last = await inPage(`
      await until(() => mode() === 'big' && shown() === '乙（插件）')
      await wait(300)
      return { away: away(), one: said('P1').at(-1), two: said('P2').at(-1) }
    `)
    assert.deepEqual(last.away, [])
    assert.equal(last.one, 'away/app', "plugin 1's window went for another's: not the player putting it away")
    assert.equal(last.two, 'big/plugin')
  })
})
