// 回复里的卡面由卡脚本接管 (plans/63), 发版前审查: the page's own code (web/card-scripts.js, compat.js installFrameBridge,
// render.js htmlFrame) with a reply's frame and the card's scripts' window, the player's clicks and keys real ones (the
// browser's own, through its debugging socket). A box ticked once; its label clicked; a choice the script takes back; a
// form sent with Enter, the field the script cleared while it has the focus; a <details> shut with Enter on its summary;
// a link that goes nowhere; a page turned by
// the script's SillyTavern class names; a style the script puts before the face; the reply's frame loaded again (as the
// visual novel moves it where the browser has no moveBefore) keeping what was done; a floor gone, a frame gone; the
// script's own button in its window under nothing; the window made before the card's anchors were known.
// Skipped where there is no Chrome or Edge.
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
// What the test asks of a frame, answered from inside it.
const ANSWER = `<script>addEventListener('message', async e => { if (e.data && e.data.ask) { let value; try { value = await (0, eval)(e.data.ask) } catch (error) { value = 'error: ' + error } parent.postMessage({ answer: e.data.seq, value }, '*') } })${END}`
// The reply, as a display regex put it in.
const FACE = `<p>正文</p><div data-face style="padding:8px">
<label class="lbl" style="display:inline-block;padding:4px"><input type="checkbox" class="box"><span class="words">选项文字</span></label>
<input type="checkbox" class="veto">
<form class="f"><input class="name"><button type="submit">确定</button></form>
<a href="#" class="link">链接</a>
<button type="button" class="show">翻页</button>
<div class="step hidden">第二页</div>
<span class="tab">标签</span>
<details class="more"><summary class="sum">更多</summary>内容</details>
<span class="log"></span>
<div style="height:1600px"></div>
</div><style>.hidden { display: none }</style>
<script>addEventListener('click', e => { if (e.target.closest && e.target.closest('.link')) window.linkPrevented = e.defaultPrevented })${END}${ANSWER}`
// The card's script, as written for SillyTavern: it finds the face on "SillyTavern's page" and binds it.
const SCRIPT = `
window.counts = { boxInput: 0, boxChange: 0, boxClick: 0, submit: 0, toggle: 0 }
const bind = () => {
  for (const face of parent.document.querySelectorAll('[data-face]:not([data-bound])')) {
    face.setAttribute('data-bound', '1')
    const style = parent.document.createElement('style')
    style.textContent = '.made-by-script { color: red }'
    face.before(style)
    const box = face.querySelector('.box')
    box.addEventListener('input', () => counts.boxInput++)
    box.addEventListener('change', () => counts.boxChange++)
    box.addEventListener('click', () => counts.boxClick++)
    face.querySelector('.veto').addEventListener('change', e => { e.target.checked = false })
    face.querySelector('.f').addEventListener('submit', e => {
      e.preventDefault()
      counts.submit++
      const name = face.querySelector('.name')
      face.querySelector('.log').textContent = 'submit:' + name.value
      name.value = ''
    })
    face.querySelector('.more').addEventListener('toggle', () => counts.toggle++)
    face.querySelector('.link').addEventListener('click', e => { e.preventDefault(); face.querySelector('.log').textContent = 'link' })
    face.querySelector('.show').addEventListener('click', () => {
      face.querySelector('.step').classList.remove('custom-hidden')
      face.querySelector('.tab').classList.add('custom-active')
    })
  }
}
new MutationObserver(bind).observe(document.body, { subtree: true, childList: true })
bind()
const own = document.createElement('button')
own.id = 'own'
own.textContent = '自己的按钮'
document.body.append(own)
addEventListener('message', async e => { if (e.data && e.data.ask) { let value; try { value = await (0, eval)(e.data.ask) } catch (error) { value = 'error: ' + error } window.top.postMessage({ answer: e.data.seq, value }, '*') } })
`
const CARD = { page: [{ name: '卡面', id: 'face', content: SCRIPT, remote: false, buttons: [], events: [], data: {} }], server: [] }
const MESSAGES = [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }, { message_id: 1, name: '你', role: 'user', message: '走' }, { message_id: 2, name: '青', role: 'assistant', message: '[FACE]' }]
const PAGE = `<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/style.css"></head><body>
<div class="stage"></div><div id="composer"><div class="composer-box"></div></div><div id="transcript" style="width:700px"></div>
<script type="module">
import { initCardScripts } from '/card-scripts.js'
import { installFrameBridge, broadcastChat } from '/compat.js'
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
window.anchorsKnown = !location.search.includes('late')
const messages = ${JSON.stringify(MESSAGES)}
const chat = { id: 'c1', cardId: 'card1', path: [] }
const frameContext = (anchors = window.anchorsKnown) => ({ names: { user: '你', char: '青' }, chatId: 'c1', cardId: 'card1', messageId: 2, lastId: 2, vars: { latest: {}, message: {} }, viewport: { height: innerHeight, width: innerWidth }, messages, mirrorAnchors: anchors ? ['[data-face]'] : null })
const ui = initCardScripts({
  api: async url => (url.includes('/api/cards/') ? ${JSON.stringify(CARD)} : null),
  el,
  toast: text => toasts.push(text),
  getChat: () => chat,
  frameContext: () => frameContext(),
  ownerContext: () => ({}),
  serverEvent: async () => {},
})
window.ui = ui
window.broadcastChat = broadcastChat
window.messages = messages
installFrameBridge({ ...Object.fromEntries(['scriptView', 'scriptKey', 'scriptError', 'reloadScripts'].map(name => [name, (...args) => ui[name](...args)])), toast: (_level, text) => toasts.push(text), ids: () => ({ cardId: 'card1' }) })
const reply = htmlFrame(${JSON.stringify(FACE).replace(/</g, '\\u003c')}, frameContext(true))
reply.removeAttribute('loading')
reply.id = 'reply'
document.getElementById('transcript').append(reply)
await ui.show(chat, { card: true, cardName: '青' })
window.ask = (frame, code) => new Promise(resolve => {
  const seq = Math.random()
  const timer = setTimeout(() => { removeEventListener('message', on); resolve(null) }, 5000)
  function on(e) { if (e.data && e.data.answer === seq) { clearTimeout(timer); removeEventListener('message', on); resolve(e.data.value) } }
  addEventListener('message', on)
  frame.contentWindow.postMessage({ ask: code, seq }, '*')
})
window.replyFrame = () => document.getElementById('reply')
window.scriptFrame = () => document.querySelector('iframe.script-frame')
// Where an element of the reply is on this page: the frame's place and the element's in it.
window.spot = async selector => {
  const inner = await ask(replyFrame(), 'JSON.stringify(document.querySelector(' + JSON.stringify(selector) + ').getBoundingClientRect())')
  const r = JSON.parse(inner)
  const f = replyFrame().getBoundingClientRect()
  return { x: Math.round(f.left + r.left + Math.min(r.width - 2, Math.max(2, r.width * 0.75))), y: Math.round(f.top + r.top + r.height / 2) }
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
    const inReply = (code, ms = 8000) => view.until(`window.ask(replyFrame(), ${JSON.stringify(code)}).then(value => value ? JSON.stringify({ value }) : null)`, ms).then(text => JSON.parse(text).value)
    const inScript = (code, ms = 8000) => view.until(`(scriptFrame() ? window.ask(scriptFrame(), ${JSON.stringify(code)}) : Promise.resolve(null)).then(value => value ? JSON.stringify({ value }) : null)`, ms).then(text => JSON.parse(text).value)
    const click = async selector => {
      const { x, y } = await view.evaluate(`window.spot(${JSON.stringify(selector)})`)
      for (const type of ['mousePressed', 'mouseReleased']) await view.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
    }
    const key = async (keyName, code, keyCode, text) => {
      await view.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: keyName, code, windowsVirtualKeyCode: keyCode, ...(text ? { text } : {}) })
      await view.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: keyName, code, windowsVirtualKeyCode: keyCode })
    }
    await run({ view, inReply, inScript, click, key })
  } finally {
    await view.close()
    server.close()
  }
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms))

test("a reply's card face, worked by the player with real clicks and keys, and the card's script in its window answering it (drawn in a browser)", { skip, timeout: 180000 }, async () => {
  await withPage('', async ({ view, inReply, inScript, click, key }) => {
    // Bound through the copy; the style the script put before the face is no part of what comes back.
    assert.equal(await inReply("document.querySelector('[data-face]')?.getAttribute('data-bound')"), '1')
    await wait(300)
    assert.equal(await inReply("String(Boolean(document.querySelector('[data-face] .box')))"), 'true', 'the face is still the face (审查 14)')

    // The script's own button in its window: under nothing (审查 11).
    assert.equal(await inScript("(() => { const b = document.getElementById('own'); const r = b.getBoundingClientRect(); return String(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === b) })()"), 'true')
    // …and the copy, taller than the window, makes nothing scroll there.
    assert.equal(await inScript("(() => { const c = document.getElementById('chat'); return String(c.scrollHeight <= c.clientHeight) })()"), 'true')

    // Its label's words clicked: ticked, the script hears one click, one input, one change (审查 5).
    await click('.lbl .words')
    assert.equal(await inReply("String(document.querySelector('.box').checked)"), 'true')
    await wait(600)
    assert.equal(await inReply("String(document.querySelector('.box').checked)"), 'true', 'it stays ticked')
    assert.deepEqual(JSON.parse(await inScript('JSON.stringify(counts)')), { boxInput: 1, boxChange: 1, boxClick: 1, submit: 0, toggle: 0 })
    // The box itself clicked: once more of each.
    await click('.box')
    await wait(600)
    assert.equal(await inReply("String(document.querySelector('.box').checked)"), 'false')
    assert.deepEqual(JSON.parse(await inScript('JSON.stringify(counts)')), { boxInput: 2, boxChange: 2, boxClick: 2, submit: 0, toggle: 0 })

    // A choice the script takes back: taken back here too, though it has the focus (审查 4, 9).
    await click('.veto')
    assert.equal(await inReply("document.querySelector('.veto').checked === false && document.activeElement === document.querySelector('.veto') ? 'back' : null"), 'back')

    // Typed and sent with Enter: the script has it once, and the field it cleared is cleared here while typed in (审查 6, 9).
    await click('.name')
    await view.cdp('Input.insertText', { text: '萧明' })
    await wait(200)
    await key('Enter', 'Enter', 13, '\r')
    assert.equal(await inReply("document.querySelector('.log').textContent || null"), 'submit:萧明')
    assert.equal(await inReply("document.querySelector('.name').value === '' && document.activeElement === document.querySelector('.name') ? 'cleared' : null"), 'cleared')
    assert.equal(JSON.parse(await inScript('JSON.stringify(counts)')).submit, 1)

    // A <details> opened by a click on its summary and closed with Enter on it (the key clicks it): the script hears both.
    await click('.sum')
    assert.equal(await inReply("document.querySelector('.more').open ? 'open' : null"), 'open')
    await key('Enter', 'Enter', 13, '\r')
    assert.equal(await inReply("document.querySelector('.more').open ? null : 'shut'"), 'shut')
    assert.equal(await inScript("counts.toggle === 2 && !parent.document.querySelector('.more').open ? 'both' : null"), 'both')

    // A link the script answers: goes nowhere from the reply (审查 7).
    await click('.link')
    assert.equal(await inReply("document.querySelector('.log').textContent === 'link' ? 'link' : null"), 'link')
    assert.equal(await inReply('String(window.linkPrevented)'), 'true')

    // The page turned with SillyTavern's class names (审查 8).
    await click('.show')
    assert.equal(await inReply("(() => { const s = document.querySelector('.step'), t = document.querySelector('.tab'); return !s.classList.contains('hidden') && t.classList.contains('active') ? 'turned' : null })()"), 'turned')

    // The reply's frame loaded again (taken out and put back, as the visual novel does without moveBefore): it shows what
    // was done, not the face as it first was (审查 2).
    await view.evaluate("(() => { const f = replyFrame(); const parent = f.parentNode; parent.insertBefore(f, null); return true })()")
    await wait(1500)
    assert.equal(await inReply("(() => { const s = document.querySelector('.step'); return s && !s.classList.contains('hidden') && document.querySelector('[data-face]').getAttribute('data-bound') === '1' ? 'kept' : null })()", 15000), 'kept')
    // …and still answers the player.
    await click('.box')
    assert.equal(await inReply("String(document.querySelector('.box').checked)"), 'true')
    await wait(400)
    assert.equal(JSON.parse(await inScript('JSON.stringify(counts)')).boxChange, 3)

    // The chat back to floor 1: no floor 2 left behind in the stand-in chat; and on to floor 2 again, the copy under it (审查 1).
    await view.evaluate("broadcastChat({ lastId: 1, messages: messages.slice(0, 2), latest: {}, changed: false })")
    assert.equal(await inScript("document.querySelectorAll('#chat .mes[mesid=\"2\"]').length === 0 ? 'none' : null"), 'none')
    await view.evaluate("broadcastChat({ lastId: 2, messages, latest: {}, changed: false })")
    assert.equal(await inScript("parent.document.querySelector('[data-face]')?.closest('.mes')?.getAttribute('mesid') ?? null"), '2')

    // The reply's frame taken away: its copy goes at once, not 15 seconds on (审查 1). (Not right after the chat was
    // told of, which looks again 1.5 seconds on.)
    await wait(2000)
    await view.evaluate('replyFrame().remove(), true')
    assert.equal(await inScript("parent.document.querySelector('[data-face]') === null ? 'gone' : null", 3000), 'gone')
  })
})

test("the card's scripts' window made before the card's anchors were known takes them up when they come (drawn in a browser)", { skip, timeout: 120000 }, async () => {
  await withPage('?late', async ({ view, inReply, inScript }) => {
    assert.equal(await inScript("String(Boolean(document.getElementById('own')))"), 'true')
    await view.evaluate('window.anchorsKnown = true, ui.frameInfoChanged(), true')
    assert.equal(await inReply("document.querySelector('[data-face]')?.getAttribute('data-bound')", 15000), '1')
  })
})
