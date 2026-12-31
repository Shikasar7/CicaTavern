// What a card's script draws taller than its window (web/card-scripts.js) scrolls: put on its page, or in the stand-in
// chat (web/compat.js), where an iPhone scrolls by touch only a box that takes touches itself. In a real browser;
// skipped where there is no Chrome or Edge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { frameShim } from '../web/compat.js'
import { browserPath, openPage } from './browser-page.mjs'

const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '../web')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html' }
const END = '</' + 'script>'
const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const context = extra => ({ names: { user: '你', char: '青' }, chatId: 'c1', cardId: 'card1', messageId: 0, lastId: 0, vars: { latest: {}, message: {} }, viewport: { height: 800, width: 1200 }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }], ...extra })

// A tall panel, gone once it is scrolled: the page, which cannot look into the frame, sees its window go away.
const tall = where => `
const panel = document.createElement('div')
panel.style.cssText = 'height: 1500px; background: linear-gradient(#a33, #33a)'
panel.textContent = '很长的界面'
${where}.append(panel)
document.addEventListener('scroll', () => panel.remove(), true)
`
const app = script => `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"></head><body>
<div class="stage"></div><div id="composer"><div class="composer-box"></div></div>
<script type="module">
import { initCardScripts } from '/card-scripts.js'
import { installFrameBridge } from '/compat.js'
import { listenForFrameHeights } from '/render.js'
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
const chat = { id: 'c1', cardId: 'card1', path: [] }
const list = ${JSON.stringify({ page: [{ name: '界面', content: script, remote: false, buttons: [], events: [], data: {} }], server: [] })}
const ui = initCardScripts({ api: async url => (url.includes('script-buttons') ? list : null), el, toast() {}, getChat: () => chat, frameContext: () => (${JSON.stringify(context())}), ownerContext: () => ({}), serverEvent: async () => {} })
installFrameBridge({ scriptView: (view, ctx) => ui.scriptView(view, ctx), scriptKey() {}, toast() {}, ids: () => ({}) })
await ui.show(chat, { card: true })
window.ready = true
${END}</body></html>`
const PAGES = {
  '/body': app(tall('document.body')),
  '/chat': app(tall("document.querySelector('#chat .last_mes .mes_text')")),
  '/stub': `<!doctype html><html><head><meta charset="utf-8"></head><body>${frameShim(context({ frame: 'f1', scriptFrame: '界面', scripts: [], stubChat: true }))}<script>window.ready = true${END}</body></html>`,
}

async function withPage(name, run) {
  const server = createServer(async (request, response) => {
    const at = new URL(request.url, 'http://x').pathname
    if (PAGES[at]) return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(PAGES[at])
    const file = path.join(WEB, at)
    const body = file.startsWith(WEB) ? await readFile(file).catch(() => null) : null
    if (!body) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': `${TYPES[path.extname(at)] ?? 'application/octet-stream'}; charset=utf-8` }).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}${name}`)
  try {
    await view.until('window.ready === true', 30000)
    await run(view)
  } finally {
    await view.close()
    server.close()
  }
}

for (const [name, what] of [['/body', 'on its page'], ['/chat', 'in the stand-in chat']]) {
  test(`a script's panel taller than its small window, ${what}, scrolls`, { skip, timeout: 120000 }, () => withPage(name, async view => {
    await view.until("document.querySelector('.script-layer.docked.open iframe.script-frame.shown')", 30000)
    const at = await view.evaluate("(() => { const b = document.querySelector('iframe.script-frame').getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 } })()")
    // Turned again till it is heard: a frame just shown may not take the first.
    let away = false
    for (let i = 0; i < 40 && !away; i++) {
      await view.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at, deltaX: 0, deltaY: 120 })
      await new Promise(resolve => setTimeout(resolve, 300))
      away = await view.evaluate("!document.querySelector('.script-layer').classList.contains('open')")
    }
    assert.ok(away, 'the panel was scrolled')
  }))
}

test('the stand-in chat takes touches only while it has something to scroll and no page of the script lies under it', { skip, timeout: 120000 }, () => withPage('/stub', async view => {
  const seen = await view.evaluate(`(async () => {
    const stub = document.getElementById('chat')
    const until = async takes => { for (let i = 0; i < 200 && stub.style.pointerEvents !== takes; i++) await new Promise(r => setTimeout(r, 50)); return stub.style.pointerEvents }
    const out = [await until('none')]
    const panel = document.createElement('div')
    panel.style.height = '3000px'
    panel.textContent = '状态栏'
    stub.querySelector('.last_mes .mes_text').append(panel)
    out.push(await until('auto'))
    // A floating button is over the chat, not under it.
    const ball = document.createElement('div')
    ball.innerHTML = '<button style="position: fixed; right: 0; top: 0">球</button>'
    document.body.append(ball)
    await new Promise(r => setTimeout(r, 700))
    out.push(stub.style.pointerEvents)
    const own = document.createElement('p')
    own.textContent = '脚本自己的页面'
    document.body.append(own)
    out.push(await until('none'))
    own.remove()
    out.push(await until('auto'))
    panel.style.height = '20px'
    out.push(await until('none'))
    return out
  })()`)
  assert.deepEqual(seen, ['none', 'auto', 'auto', 'none', 'auto', 'none'])
}))
