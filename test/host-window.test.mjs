// A card's code finds SillyTavern's window by whatever name it reaches for it (web/shared/host-window.js): window.top,
// which the browser lets nobody define again, as well as parent. The text first, then every way code comes into a frame,
// in a real browser (skipped where there is no Chrome or Edge).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'
import { HOST_CALL, reachHost, reachHostHtml } from '../web/shared/host-window.js'
import { STANDS_FOR } from '../web/shared/th-api.js'
import { browserPath, openPage } from './browser-page.mjs'

const END = '</' + 'script>'
const skip = browserPath() ? false : 'no Chrome or Edge on this machine'

test('the ways to the top window are passed through; everything else is left as written', () => {
  const same = code => assert.equal(reachHost(code), code)
  assert.equal(reachHost('window.top?.TavernHelper'), '__cicaHost(window).top?.TavernHelper')
  assert.equal(reachHost('[window.parent,window.top]'), '[window.parent,__cicaHost(window).top]')
  assert.equal(reachHost('window?.top.x;self . top;globalThis["top"]'), '__cicaHost(window)?.top.x;__cicaHost(self) . top;__cicaHost(globalThis)["top"]')
  assert.equal(reachHost('new window.top.Event("x")'), 'new (__cicaHost(window)).top.Event("x")')
  assert.equal(reachHost('return top.SillyTavern'), 'return __cicaHost(top).SillyTavern')
  assert.equal(HOST_CALL, '__cicaHost')
  // A place on the screen, a style, a file, a card's own names, a pattern.
  for (const code of ['rect.top + 1', 'const { top } = box; top.toFixed(1)', 'el.style.top = "3px"', 'myWindow.top', 'a.window.top', 'window.topbar', 'window.scrollTop', '"top.png"', '"#top.document"', '/window\\.top/', '.top{top:0}', 'window.parent.SillyTavern']) same(code)
  // Twice is as once, and lines keep their numbers.
  const code = 'a()\nwindow.top.b()\nnew window.top.C()\ntop.document'
  assert.equal(reachHost(reachHost(code)), reachHost(code))
  assert.equal(reachHost(code).split('\n').length, 4)
})

test('names a card gives something of its own keep it', () => {
  const window = {}
  const host = { SillyTavern: 'host', get top() { return host } }
  const context = vm.createContext({ [HOST_CALL]: from => (from === window ? host : from), window, out: [] })
  vm.runInContext(reachHost(`
    (function (self, top) { out.push(self.top, top.document); self.top = 7; out.push(self.top) })({ top: 5 }, { document: 6 })
    out.push(window.top.SillyTavern)
    const next = 1
    window.top.SillyTavern`), context)
  assert.deepEqual([...context.out], [5, 6, 7, 'host'])
})

test('in HTML: the scripts and what the tags do, not the text or the data', () => {
  const html = `<p>window.top.x</p><script>window.top.x${END}<script type="module">window.top.x${END}<script type="application/json">"window.top.x"${END}<a onclick="window.top.x()" title="window.top.x">window.top</a>`
  assert.equal(reachHostHtml(html), `<p>window.top.x</p><script>__cicaHost(window).top.x${END}<script type="module">__cicaHost(window).top.x${END}<script type="application/json">"window.top.x"${END}<a onclick="__cicaHost(window).top.x()" title="window.top.x">window.top</a>`)
})

// ── In a browser ──
const WEB = path.join(path.dirname(fileURLToPath(import.meta.url)), '../web')
const TYPES = { '.js': 'text/javascript', '.css': 'text/css' }
const context = { names: { user: '你', char: '青' }, chatId: 'c1', cardId: 'card1', messageId: 0, lastId: 0, vars: { latest: {}, message: {} }, books: { own: '青的书' }, viewport: { height: 800, width: 1200 }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }] }
// What each piece of code finds by window.top, said under its name.
const say = name => `;(() => { let found; try { const t = window.top; found = [t === window.parent, t !== window, t.TavernHelper.getCharWorldbookNames('current').primary, t.SillyTavern.getContext().extensionSettings.EjsTemplate.enabled, t.top === t, t.parent === t, typeof t.document.querySelector].join() } catch (error) { found = String(error) } window.said = { ...window.said, ${name}: found } })()`
const FOUND = 'true,true,青的书,true,true,true,function'
const body = `<div id="here"></div><button id="press" onclick="${say('handler').replace(/"/g, '&quot;')}">x</button>
<script>${say('inline')}${END}
<script type="module">addEventListener('unhandledrejection', event => parent.postMessage({ error: String(event.reason) }, '*'))
addEventListener('error', event => parent.postMessage({ error: event.message }, '*'))
${say('module')};
const add = make => { const script = document.createElement('script'); make(script); document.head.append(script) }
add(script => { script.text = ${JSON.stringify(say('text'))} })
add(script => { script.textContent = ${JSON.stringify(say('textContent'))} })
add(script => { script.append(document.createTextNode(${JSON.stringify(say('node'))})) })
document.getElementById('here').append(document.createRange().createContextualFragment('<script>' + ${JSON.stringify(say('fragment'))} + '</' + 'script>'))
document.getElementById('press').click()
await import(URL.createObjectURL(new Blob([${JSON.stringify(say('blob'))}], { type: 'text/javascript' })))
const data = document.createElement('script')
data.type = 'application/json'
data.textContent = '"window' + '.top"'
window.said.data = data.textContent
window.said.box = typeof document.body.getBoundingClientRect().top
window.said.event = new window.top.Event('x').type
const settings = SillyTavern.getContext().extensionSettings
settings.mine = { on: true }
SillyTavern.getContext().saveSettingsDebounced()
window.said.kept = localStorage.getItem('__extension_settings')
window.said.version = getTavernHelperVersion()
// A page of its own the card makes: its top is SillyTavern's window too.
const inner = document.createElement('iframe')
window.told = value => { window.said.nested = value; window.top.postMessage({ said: window.said }, '*') }
inner.__host = { told: value => window.told(value) }
inner.srcdoc = '<script>frameElement.__host.told([window.top === window.parent, window.top.SillyTavern.name2].join())</' + 'script>'
document.body.append(inner)
${END}`
const app = `<!doctype html><html><head><meta charset="utf-8"></head><body><script type="module">
import { htmlFrame } from '/render.js'
addEventListener('message', event => { if (event.data?.said) window.told = event.data.said; else if (event.data?.error) window.failed = event.data.error })
document.body.append(htmlFrame(${JSON.stringify(body).replace(/<\//g, '<\\/')}, ${JSON.stringify(context)}))
${END}</body></html>`

test('every way code comes into a card\'s frame finds the same window by top as by parent', { skip, timeout: 120000 }, async () => {
  const server = createServer(async (request, response) => {
    const at = new URL(request.url, 'http://x').pathname
    if (at === '/') return response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(app)
    const file = path.join(WEB, at)
    const found = file.startsWith(WEB) ? await readFile(file).catch(() => null) : null
    if (!found) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': `${TYPES[path.extname(at)] ?? 'application/octet-stream'}; charset=utf-8` }).end(found)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}/`)
  try {
    await view.until('Boolean(window.told || window.failed)', 30000)
    assert.equal(await view.evaluate("window.failed ?? ''"), '')
    assert.deepEqual(await view.evaluate('window.told'), {
      inline: FOUND, module: FOUND, text: FOUND, textContent: FOUND, node: FOUND, fragment: FOUND, handler: FOUND, blob: FOUND,
      data: '"window.top"', box: 'number', event: 'x', kept: '{"mine":{"on":true}}', version: STANDS_FOR.helper, nested: 'true,青',
    })
  } finally {
    await view.close()
    server.close()
  }
})
