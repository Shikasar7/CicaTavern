// 回复里的卡面由卡脚本接管 (plans/63): a card whose display regex puts its markup in a reply and whose Tavern Helper script
// finds it on SillyTavern's page to bind its buttons. The anchors (shared/th-api.js mirrorAnchors) are tested here as data;
// the copy in the script's window and the way back (compat.js frameMirror) in a real browser, two sandboxed frames and a
// page that passes their messages on as the app's does (compat.js installFrameBridge); skipped where there is no Chrome.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cardScriptsFor } from '../server/card-scripts.mjs'
import { cardFacts } from '../server/forge/check.mjs'
import { frameShim } from '../web/compat.js'
import { mirrorAnchors } from '../web/shared/th-api.js'
import { browserPath, openPage } from './browser-page.mjs'

test("a card's own markup its scripts look for, and nothing else", () => {
  const cover = '<div data-dpc="cover" class="dpc-cover"><div data-p="frame"><button data-dpc-start>开始</button></div></div>'
  const panel = '<details class="jx-history-panel"><summary>行卷</summary><div class="jx-history-hint">提示</div></details>'
  const code = `
    const COVER = '[data-dpc="cover"]'
    document.querySelectorAll(\`\${COVER}:not([data-ready])\`)
    $('.jx-history-panel[open]').closest('#chat > .mes')
    el.value; a.jx-history-hint; // a name after a name is no selector
    $('.custom-row, [data-close]')`
  assert.deepEqual(mirrorAnchors([code], [cover, panel]), ['.jx-history-panel', '[data-dpc]'])
  // Markup with a script of its own binds itself; a card with no script, or no markup, has none.
  assert.deepEqual(mirrorAnchors([code], [`${cover}<script>bind()</script>`]), [])
  assert.deepEqual(mirrorAnchors([], [cover]), [])
  assert.deepEqual(mirrorAnchors([code], ['纯文字']), [])
  // SillyTavern's custom- class prefix is taken off what a script writes, so it matches the regex's own class.
  assert.deepEqual(mirrorAnchors(["$('.custom-cxd-row')"], ['<div class="cxd-row">x</div>']), ['.cxd-row'])
  // Names every page has (row, close, data-id…) are no card's own.
  assert.deepEqual(mirrorAnchors(["$('.row'), $('[data-id]')"], ['<div class="row" data-id="1">x</div>']), [])
})

// 发版前审查 10: a card's anchors are read once per change of its scripts or of what it shows (kept by content, not length).
test("a card's anchors are kept until its scripts or what it shows change", async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-anchors-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const scripts = cardScriptsFor({ dirs: { root, cards: root }, avatarPath: id => path.join(root, id, 'avatar.png') })
  await mkdir(path.join(root, 'c'), { recursive: true })
  await scripts.remember('c', { data: { extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '卡面', id: 'k', content: "$('.dpc-cover, .dpc-cards').on('click', () => {})", info: '' }] } } } })
  const card = { id: 'c', helperScripts: 1, hasAvatar: false, regexScripts: [{ replaceString: '<div class="dpc-cover">x</div>' }], firstMes: '' }
  const first = await scripts.anchorsOf(card)
  assert.deepEqual(first, ['.dpc-cover'])
  assert.equal(await scripts.anchorsOf(card), first, 'read once')
  // The same length, another class: read again.
  card.regexScripts = [{ replaceString: '<div class="dpc-cards">x</div>' }]
  assert.deepEqual(await scripts.anchorsOf(card), ['.dpc-cards'])
})

// 发版前审查 15: 检查这张卡 says so of the scripts run on the page only, as the chat does (a script run on the server finds nothing there).
test('检查这张卡 reads the anchors of the page scripts only', () => {
  const card = { name: '卡', description: '', firstMes: '<div class="dpc-cover">x</div>', regexScripts: [], helperScripts: 1 }
  const page = { name: '卡面', enabled: true, content: "$('.dpc-cover').on('click', () => {})" }
  const server = { name: '变量', enabled: true, content: "eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, vars => { vars.note = '.dpc-cover' })" }
  assert.deepEqual(cardFacts(card, { helpers: [page] }).faceAnchors, ['.dpc-cover'])
  assert.deepEqual(cardFacts(card, { helpers: [server] }).faceAnchors, [])
})

const END = '</' + 'script>'
const attribute = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const ANCHORS = ['[data-face]']
const base = extra => ({ names: { user: '你', char: '青' }, lastId: 2, messageId: 2, vars: { latest: {}, message: {} }, viewport: { height: 800, width: 1200 }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }, { message_id: 1, name: '你', role: 'user', message: '走' }, { message_id: 2, name: '青', role: 'assistant', message: '[FACE]' }], mirrorAnchors: ANCHORS, ...extra })
// What the test asks of a frame, answered from inside it (the page cannot reach into a sandboxed frame).
const ANSWER = `<script>addEventListener('message', async e => { if (e.data && e.data.ask) { let value; try { value = await (0, eval)(e.data.ask) } catch (error) { value = 'error: ' + error } parent.postMessage({ answer: e.data.seq, value }, '*') } })${END}`
// The reply's markup, as a display regex put it in (no script of its own); a picture whose handler runs in the reply only.
const FACE = '<p>正文</p><div data-face><input name="who"><button type="button">点我</button><span class="out">0</span><img src="x:" onerror="window.erred = (window.erred || 0) + 1"></div>'
// The card's script, as written for SillyTavern: it finds the face on "SillyTavern's page" and binds its button.
const SCRIPT = `<script>
const bind = () => {
  for (const face of parent.document.querySelectorAll('[data-face]:not([data-bound])')) {
    face.setAttribute('data-bound', '1')
    face.querySelector('button').addEventListener('click', () => {
      window.clicks = (window.clicks || 0) + 1
      face.querySelector('.out').textContent = '你好，' + face.querySelector('input').value
      face.querySelector('input').value = ''
    })
  }
}
new MutationObserver(bind).observe(document.body, { subtree: true, childList: true })
bind()
window.floor = () => parent.document.querySelector('[data-face]')?.closest('.mes')?.getAttribute('mesid') ?? null
// The test's: markup with code in it put in by the script.
window.addCode = () => {
  const out = parent.document.querySelector('[data-face] .out')
  out.insertAdjacentHTML('afterend', '<b class="added" onclick="x()">新</b>')
  const code = document.createElement('script')
  code.textContent = 'window.scriptRan = (window.scriptRan || 0) + 1'
  out.after(code)
  return true
}
${END}`
const doc = body => `<!doctype html><html><head><meta charset="utf-8"></head><body>${body}</body></html>`
// The test's: the player types a name and clicks.
const PLAYER = `<script>window.play = () => { const f = document.querySelector('[data-face]'); const i = f.querySelector('input'); i.value = '萧明'; i.dispatchEvent(new Event('input', { bubbles: true })); f.querySelector('button').click(); return true }${END}`
const MESSAGE = doc(`${frameShim(base({ frame: 'm1' }))}${FACE}${PLAYER}${ANSWER}`)
const WINDOW = doc(`${frameShim(base({ frame: 's1', scriptFrame: '卡的脚本', stubChat: true }))}${SCRIPT}${ANSWER}`)
// The page: passes on what the two say to each other as the app does (compat.js installFrameBridge), and keeps whether the
// script's window said it shows something (it must not, for a copy).
const HOST = `<!doctype html><html><head><meta charset="utf-8"></head><body>
<iframe id="m" sandbox="allow-scripts" srcdoc="${attribute(MESSAGE)}"></iframe>
<script>
window.views = []
const m = document.getElementById('m')
// The script's window comes a while after the reply, as the app starts it once the chat is drawn: what the reply sent
// before went to nobody.
const s = document.createElement('iframe')
s.id = 's'
s.setAttribute('sandbox', 'allow-scripts')
s.setAttribute('srcdoc', ${JSON.stringify(WINDOW).split('</').join('<\\/')})
setTimeout(() => document.body.append(s), 1500)
addEventListener('message', e => {
  const d = e.data || {}
  if (!d.agentTavernCall) return
  const args = d.args || {}
  if (e.source === s.contentWindow && d.op === 'scriptView') views.push(args.visible)
  if (e.source === m.contentWindow && (d.op === 'mirrorPut' || d.op === 'mirrorEvent')) s.contentWindow.postMessage({ agentTavernMirror: { ...args, op: d.op === 'mirrorPut' ? 'put' : 'event', frame: 'm1' } }, '*')
  if (e.source === s.contentWindow && d.op === 'mirrorPatch' && args.frame === 'm1') m.contentWindow.postMessage({ agentTavernMirrorPatch: { items: args.items } }, '*')
  if (e.source === s.contentWindow && d.op === 'mirrorHello') m.contentWindow.postMessage({ agentTavernMirrorAsk: true }, '*')
  if (e.source === s.contentWindow && d.op === 'mirrorAlive') s.contentWindow.postMessage({ agentTavernReply: d.agentTavernCall, id: d.id, ok: true, value: ['m1'] }, '*')
})
window.ask = (id, code) => new Promise(resolve => {
  const seq = Math.random()
  const timer = setTimeout(() => { removeEventListener('message', on); resolve(null) }, 5000)
  function on(e) { if (e.data && e.data.answer === seq) { clearTimeout(timer); removeEventListener('message', on); resolve(e.data.value) } }
  addEventListener('message', on)
  document.getElementById(id).contentWindow.postMessage({ ask: code, seq }, '*')
})
${END}</body></html>`

test("a card's script binds its face in a reply through the copy in its window, and nothing runs twice (drawn in a browser)", { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async () => {
  const server = createServer((request, response) => {
    if (new URL(request.url, 'http://x').pathname !== '/') return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(HOST)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}/`)
  const askUntil = (id, code, ms = 15000) => view.until(`window.ask(${JSON.stringify(id)}, ${JSON.stringify(code)}).then(value => value ? JSON.stringify({ value }) : null)`, ms).then(text => JSON.parse(text).value)
  try {
    // The copy is under its floor in the stand-in chat, the script bound it, and that came back to the reply.
    assert.equal(await askUntil('s', 'window.floor()'), '2')
    assert.equal(await askUntil('m', "document.querySelector('[data-face]').getAttribute('data-bound')"), '1')
    // Typed and clicked in the reply: the script answers there, once.
    await view.evaluate(`window.ask('m', 'window.play()')`)
    assert.equal(await askUntil('m', "(() => { const t = document.querySelector('[data-face] .out').textContent; return t !== '0' && t })()"), '你好，萧明')
    assert.equal(await askUntil('m', "document.querySelector('[data-face] input').value === '' && 'cleared'"), 'cleared', 'a value the script set comes back too')
    assert.equal(await view.evaluate("window.ask('s', 'window.clicks')"), 1)
    // What the script puts in comes back without code, and the copy is not what its window shows (only its own drawing
    // would open it).
    await view.evaluate(`window.ask('s', 'window.addCode()')`)
    assert.equal(await askUntil('m', "(() => { const b = document.querySelector('[data-face] .added'); return b && JSON.stringify([b.textContent, b.hasAttribute('onclick'), document.querySelectorAll('[data-face] script').length]) })()"), JSON.stringify(['新', false, 0]))
    // The picture's handler ran in the reply, once (its own markup), never in the copy; the script's code only where it put it.
    assert.equal(await view.evaluate("window.ask('m', 'window.erred')"), 1)
    assert.equal(await view.evaluate("window.ask('s', 'window.erred ?? 0')"), 0)
    assert.equal(await view.evaluate("window.ask('m', 'window.scriptRan ?? 0')"), 0)
    assert.ok(!(await view.evaluate('window.views')).includes(true), 'the script\'s window stays put away')
  } finally {
    await view.close()
    server.close()
  }
})
