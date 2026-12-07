// SillyTavern's chat as a card reads it off the page (#chat, a .mes a floor, its text in .mes_text): a 小手机 or a status
// bar that finds the latest reply's status block there, not through getChatMessages. Run in a real browser (the frame's
// own script, as the page makes it); skipped where there is no Chrome or Edge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { frameShim } from '../web/compat.js'
import { browserPath, openPage } from './browser-page.mjs'

const REPLY = '好。\n<StatusBlock>\n体力: 72\n地点: 雨巷\n</StatusBlock>\n<img src="x" onerror="window.ran = 1"><script>window.ran = 2</script>'
const MESSAGES = [
  { message_id: 0, name: '青', role: 'assistant', message: '开场' },
  { message_id: 1, name: '你', role: 'user', message: '走吧' },
  { message_id: 2, name: '青', role: 'assistant', message: REPLY },
]
const context = extra => ({ names: { user: '你', char: '青' }, frame: 'f1', messageId: 2, lastId: 2, vars: { latest: {}, message: {} }, viewport: { height: 800, width: 1200 }, messages: MESSAGES, ...extra })
// What the frame told the page about its window (a script's frame: shown or put away).
const LISTEN = `<script>window.views = []; addEventListener('message', event => { if (event.data && event.data.op === 'scriptView') views.push(event.data.args.visible) })</script>`
const page = ctx => `<!doctype html><html><head><meta charset="utf-8"></head><body>${LISTEN}${frameShim(ctx)}<script>window.ready = true</script></body></html>`
// A script that makes pages of its own, as 小手机 scripts do: a status page that reads the chat through frameElement.__host
// and is refreshed from here, and a card that reads parent.SillyTavern, changes a floor in place and saves the chat.
const END = '</' + 'script>'
const STATUS_PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div id="out"></div><div style="height:240px"></div><script>
const host = window.frameElement && window.frameElement.__host
const latest = () => { const c = host ? host.chat() : []; for (let i = c.length - 1; i >= 0; i--) if (/<StatusBlock>/.test(c[i] && c[i].mes || '')) return i; return -1 }
window.refresh = () => {
  const f = host && host.floor != null ? host.floor : latest()
  const text = f < 0 ? '还没有状态栏' : (host.chat()[f].mes.match(/体力: \\d+/) || [''])[0] + '@' + f
  document.getElementById('out').textContent = text
  if (host && host.report) host.report(text)
  if (host && host.resize) host.resize(document.documentElement.scrollHeight)
}
refresh()
${END}</body></html>`
const CARD_PAGE = `<!DOCTYPE html><html><head><script>window.SillyTavern = parent.SillyTavern.getContext();${END}</head><body><div style="height:180px">卡</div><script>
window.edit = async () => { const msg = SillyTavern.chat[2]; msg.mes = msg.mes.replace('体力: 72', '体力: 80'); await SillyTavern.saveChat() }
${END}</body></html>`
const MAKER = `<script>
window.saved = []
window.resized = []
window.measured = []
window.reported = []
setChatMessages = async list => { saved.push(...list) }
const chatLog = () => parent.SillyTavern.getContext().chat
const status = document.createElement('iframe')
status.__host = { chat: chatLog, floor: null, report: text => reported.push(text), save: (id, text) => setChatMessages([{ message_id: id, message: text }]), resize: height => { resized.push(height); status.style.height = height + 'px' } }
status.srcdoc = ${JSON.stringify(STATUS_PAGE).split('</').join('<\\/')}
document.body.append(status)
const card = document.createElement('iframe')
card.setAttribute('srcdoc', ${JSON.stringify(CARD_PAGE).split('</').join('<\\/')})
card.addEventListener('load', () => {
  const doc = card.contentDocument
  const fit = () => { measured.push(Math.ceil(doc.body.getBoundingClientRect().bottom)); card.style.height = measured.at(-1) + 'px' }
  new card.contentWindow.ResizeObserver(fit).observe(doc.body)
  fit()
})
document.body.append(card)
window.frames2 = { status, card }
${END}`
// The script's frame, sandboxed as the app makes it, answers what the test asks of it (the page cannot reach into it);
// the page keeps what the frame asks of the app (agentTavernCall).
const ANSWER = `<script>addEventListener('message', async e => { if (e.data && e.data.ask) { let value; try { value = await (0, eval)(e.data.ask) } catch (error) { value = 'error: ' + error } parent.postMessage({ answer: e.data.seq, value }, '*') } }); parent.postMessage({ frameReady: true }, '*')${END}`
const attribute = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const SCRIPT_FRAME = `<!doctype html><html><head><meta charset="utf-8"></head><body>${frameShim(context({ scriptFrame: true }))}${MAKER}${ANSWER}</body></html>`
const ASKING = `<script>
window.calls = []
addEventListener('message', e => { if (e.data && e.data.agentTavernCall) calls.push({ op: e.data.op, args: e.data.args }) })
// Asked once the frame listens (it says so); an answer that never comes is null after a while, not a wait for ever.
window.ask = code => new Promise(resolve => {
  const seq = Math.random()
  const timer = setTimeout(() => { removeEventListener('message', on); resolve(null) }, 5000)
  function on(e) { if (e.data && e.data.answer === seq) { clearTimeout(timer); removeEventListener('message', on); resolve(e.data.value) } }
  addEventListener('message', on)
  document.getElementById('f').contentWindow.postMessage({ ask: code, seq }, '*')
})
addEventListener('message', e => { if (e.data && e.data.frameReady) window.ready = true })
${END}`
// A frame that imports SillyTavern's script.js from beside "SillyTavern's page", as some phones do (to know whether a
// reply is being written): a module put in its head, as theirs is.
const IMPORTER = `<script>
const module = document.createElement('script')
module.type = 'module'
module.textContent = 'import { isGenerating } from ' + JSON.stringify(new URL('./script.js', document.baseURI).href) + '; window.isGen = isGenerating'
module.onerror = () => { window.isGen = 'failed' }
document.head.appendChild(module)
${END}`
const BUSY_FRAME = `<!doctype html><html><head><meta charset="utf-8"></head><body>${frameShim(context({ scriptFrame: true, generating: false }))}${IMPORTER}${ANSWER}</body></html>`
const PAGES = {
  '/busy.html': `<!doctype html><html><head><meta charset="utf-8"></head><body><iframe id="f" sandbox="allow-scripts" srcdoc="${attribute(BUSY_FRAME)}"></iframe>${ASKING}</body></html>`,
  '/message.html': page(context()),
  '/script.html': page(context({ scriptFrame: true, stubChat: true })),
  '/pages.html': `<!doctype html><html><head><meta charset="utf-8"></head><body><iframe id="f" sandbox="allow-scripts" srcdoc="${attribute(SCRIPT_FRAME)}"></iframe>${ASKING}</body></html>`,
}
// The chat moved on: a reply with the status changed.
const MOVED = { lastId: 4, latest: {}, messages: [...MESSAGES, { message_id: 3, name: '你', role: 'user', message: '再走' }, { message_id: 4, name: '青', role: 'assistant', message: '<StatusBlock>体力: 60</StatusBlock>' }] }

test("a card reading the chat off SillyTavern's page finds each floor's text, its status block too (drawn in a browser)", { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async () => {
  const server = createServer((request, response) => {
    const body = PAGES[new URL(request.url, 'http://x').pathname]
    if (!body) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const ready = async view => {
    const till = Date.now() + 30000
    for (;;) {
      if (await view.evaluate('window.ready === true').catch(() => false)) return
      assert.ok(Date.now() < till, 'the page did not load')
      await new Promise(resolve => setTimeout(resolve, 50))
    }
  }
  const message = await openPage(`${base}/message.html`)
  try {
    await ready(message)
    // A message's frame: "SillyTavern's page" (parent.document) has the chat, this frame's page does not show it.
    const read = await message.evaluate(`(async () => {
      await new Promise(resolve => setTimeout(resolve, 200))
      const chat = parent.document.getElementById('chat')
      const floors = [...parent.document.querySelectorAll('#chat .mes')]
      return {
        floors: floors.map(mes => [mes.getAttribute('mesid'), mes.getAttribute('is_user'), mes.getAttribute('ch_name'), mes.classList.contains('last_mes')]),
        status: parent.document.querySelector('#chat .last_mes .mes_text statusblock')?.textContent ?? null,
        text: parent.document.querySelector('.mes[mesid="2"] .mes_text').textContent,
        html: chat.innerHTML,
        byClass: parent.document.getElementsByClassName('mes_text').length,
        shown: document.getElementById('chat'),
        ran: window.ran ?? null,
      }
    })()`)
    assert.deepEqual(read.floors, [['0', 'false', '青', false], ['1', 'true', '你', false], ['2', 'false', '青', true]])
    assert.match(read.status, /体力: 72\n地点: 雨巷/)
    assert.match(read.text, /^好。[\s\S]*体力: 72/)
    assert.match(read.html, /<statusblock>/i, 'its tags as elements, as the regexes would find them')
    assert.equal(read.byClass, 3)
    assert.equal(read.shown, null, 'not put on the frame\'s own page')
    assert.equal(read.ran, null, 'nothing in the text runs')
    assert.doesNotMatch(read.html, /<script|onerror|src=/i)
    // The chat moved on: the next look finds the new reply.
    const moved = await message.evaluate(`(async () => {
      postMessage({ agentTavernChat: ${JSON.stringify(MOVED)} }, '*')
      for (let i = 0; i < 100 && parent.document.querySelector('#chat .last_mes').getAttribute('mesid') !== '4'; i++) await new Promise(resolve => setTimeout(resolve, 50))
      return [parent.document.querySelector('#chat .last_mes').getAttribute('mesid'), parent.document.querySelector('#chat .last_mes .mes_text').textContent]
    })()`)
    assert.deepEqual(moved, ['4', '体力: 60'])
  } finally {
    await message.close()
  }
  const script = await openPage(`${base}/script.html`)
  try {
    await ready(script)
    // A script's frame: its stand-in chat (where a status bar puts itself) has the floors up to the latest reply, hidden,
    // and the window stays put away till the script puts something there.
    const read = await script.evaluate(`(async () => {
      await new Promise(resolve => setTimeout(resolve, 200))
      const floors = [...document.querySelectorAll('#chat .mes')]
      const before = { views: [...views], status: document.querySelector('#chat .last_mes .mes_text statusblock')?.textContent ?? null, text: document.querySelector('#chat .last_mes .mes_text').textContent, floors: floors.map(mes => [mes.getAttribute('mesid'), mes.hidden]), seen: document.querySelector('#chat').innerText.trim() }
      document.querySelector('#chat .last_mes .mes_text').insertAdjacentHTML('beforeend', '<div class="bar">状态栏</div>')
      for (let i = 0; i < 100 && views.at(-1) !== true; i++) await new Promise(resolve => setTimeout(resolve, 50))
      postMessage({ agentTavernChat: ${JSON.stringify(MOVED)} }, '*')
      for (let i = 0; i < 100 && document.querySelector('#chat .last_mes').getAttribute('mesid') !== '4'; i++) await new Promise(resolve => setTimeout(resolve, 50))
      return { ...before, after: [...views], kept: document.querySelectorAll('#chat .bar').length, last: document.querySelector('#chat .last_mes').getAttribute('mesid'), moved: document.querySelector('#chat .last_mes .mes_text statusblock')?.textContent ?? null, count: document.querySelectorAll('#chat .mes').length }
    })()`)
    assert.match(read.status, /体力: 72/)
    assert.match(read.text, /体力: 72/)
    assert.deepEqual(read.floors, [['0', true], ['1', true], ['2', false]])
    assert.equal(read.seen, '', 'the text is there to read, never shown in the window')
    assert.ok(!read.views.includes(true), 'nothing of its own yet: the window stays put away')
    assert.equal(read.after.at(-1), true, 'what the script put there shows')
    assert.equal(read.kept, 1, 'and stays when the chat moves on')
    assert.equal(read.last, '4')
    assert.equal(read.moved, '体力: 60')
    assert.equal(read.count, 5)
  } finally {
    await script.close()
    server.close()
  }
})

test("a page a card's script makes of its own reaches back as in SillyTavern: the chat, its frame's functions, saveChat (drawn in a browser)", { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async () => {
  const server = createServer((request, response) => {
    const body = PAGES[new URL(request.url, 'http://x').pathname]
    if (!body) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}/pages.html`)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  // Asked again till it holds (a busy machine is slow to pass messages along), then the last answer.
  const until = async (read, holds) => {
    let value
    for (const till = Date.now() + 10000; Date.now() < till; await wait(100)) if (holds((value = await read()))) break
    return value
  }
  try {
    const till = Date.now() + 30000
    for (;;) {
      if (await view.evaluate('window.ready === true').catch(() => false)) break
      assert.ok(Date.now() < till, 'the page did not load')
      await wait(50)
    }
    const ask = code => view.evaluate(`window.ask(${JSON.stringify(code)})`)
    // Loaded: the status page read the chat through frameElement.__host (its getter a copy, its other functions here).
    // Waited for until all three are in: under a full test run the resize can come after the first height was measured
    // (it failed once so, 2026-12-06), and the wait stopped at the height.
    let first = null
    for (const till2 = Date.now() + 20000; Date.now() < till2; await wait(100)) {
      first = await ask('JSON.stringify({ reported, resized, measured })')
      const now = first ? JSON.parse(first) : null
      if (now && now.reported.length && now.resized.at(-1) > 200 && now.measured.at(-1) >= 180) break
    }
    assert.ok(first, 'the frame answered')
    const loaded = JSON.parse(first)
    assert.deepEqual(loaded.reported, ['体力: 72@2'])
    assert.ok(loaded.resized.at(-1) > 200, 'its resize, called there, ran here')
    assert.ok(loaded.measured.at(-1) >= 180, "its height, measured here through contentDocument and its window's ResizeObserver")
    // The card's page changes floor 2 in SillyTavern.chat and saves the chat: the floor is written.
    await ask('frames2.card.contentWindow.edit(), 1')
    const calls = await until(() => view.evaluate('JSON.stringify(window.calls)'), text => /体力: 80/.test(text))
    assert.ok(JSON.parse(calls).some(call => call.op === 'editMessage' && call.args.messageId === 2 && /体力: 80/.test(call.args.text)), calls)
    // The chat moved on; this frame refreshes the page, which reads the new chat.
    await view.evaluate(`document.getElementById('f').contentWindow.postMessage({ agentTavernChat: ${JSON.stringify(MOVED)} }, '*')`)
    const moved = await until(() => ask('frames2.status.contentWindow.refresh(), JSON.stringify(reported)'), text => (text || '').includes('60@4'))
    assert.equal(JSON.parse(moved).at(-1), '体力: 60@4')
    // A floor set from here reaches it with the call.
    await ask('frames2.status.__host.floor = 2, frames2.status.contentWindow.refresh(), 1')
    assert.equal(JSON.parse(await until(() => ask('JSON.stringify(reported)'), text => JSON.parse(text || '[]').at(-1) === '体力: 72@2')).at(-1), '体力: 72@2')
    assert.equal(await ask('typeof frames2.status.srcdoc === "string" && !frames2.status.srcdoc.includes("agentTavernNested")'), true, 'its srcdoc reads back as it was set')
  } finally {
    await view.close()
    server.close()
  }
})

test("a card's script that imports SillyTavern's script.js for isGenerating hears whether a reply is being written (drawn in a browser)", { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async () => {
  const script = await readFile(new URL('../web/st-script.js', import.meta.url))
  const server = createServer((request, response) => {
    const name = new URL(request.url, 'http://x').pathname
    // As the app serves it (server/http.mjs): a module a frame of no origin may import.
    if (name === '/script.js') return response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'access-control-allow-origin': '*' }).end(script)
    const body = PAGES[name]
    if (!body) return response.writeHead(404).end()
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(body)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}/busy.html`)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  try {
    for (const till = Date.now() + 30000; !(await view.evaluate('window.ready === true').catch(() => false)); await wait(50)) assert.ok(Date.now() < till, 'the page did not load')
    const ask = code => view.evaluate(`window.ask(${JSON.stringify(code)})`)
    const until = async (code, want) => {
      let value
      for (const till = Date.now() + 10000; Date.now() < till; await wait(100)) if ((value = await ask(code)) === want) break
      return value
    }
    assert.equal(await until('typeof window.isGen === "function" ? isGen() : String(window.isGen)', false), false, 'imported, and nothing is being written')
    await view.evaluate(`document.getElementById('f').contentWindow.postMessage({ agentTavernBusy: true }, '*')`)
    assert.equal(await until('isGen()', true), true, 'the page says a reply is being written')
    await view.evaluate(`document.getElementById('f').contentWindow.postMessage({ agentTavernBusy: false }, '*')`)
    assert.equal(await until('isGen()', false), false, 'and that it is done')
  } finally {
    await view.close()
    server.close()
  }
})
