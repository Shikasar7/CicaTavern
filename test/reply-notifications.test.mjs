// Real, isolated server and streamed provider. The phone's channel deliberately
// outlives the requesting HTTP connection. No personal data or external model.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { replyActivity, replyReceipts } from '../server/reply-activity.mjs'
import { completeReply } from '../web/shared/reply-completion.js'
import { browserPath, openPage } from './browser-page.mjs'

test('a saved reply must be complete, still current, and contain an answer', () => {
  const good = { id: 'a', role: 'assistant', raw: 'A private reply.' }
  const view = (...nodes) => ({ path: nodes })
  assert.equal(completeReply(view(good), 'a'), true)
  for (const change of [{ role: 'user' }, { raw: ' ' }, { truncated: 'stopped' }, { truncated: true }, { thoughtOnly: 'end' }]) {
    assert.equal(completeReply(view({ ...good, ...change }), 'a'), false)
  }
  assert.equal(completeReply(view(good), 'a', { stopped: false }), false)
  assert.equal(completeReply(view(good, { ...good, id: 'b' }), 'a'), false)
  assert.equal(completeReply(view(), 'a'), false)
})

test('a receipt is private to a single request and a later attempt retires it', () => {
  const receipts = replyReceipts()
  const ticket = 'a'.repeat(24)
  const done = { nodeId: 'n', chat: { path: [{ id: 'n', role: 'assistant', raw: 'Saved.' }] } }
  const first = receipts.start('a', ticket)
  assert.deepEqual(receipts.forRead('a', ticket), { running: true })
  assert.deepEqual(receipts.forRead('b', ticket), {})
  assert.deepEqual(receipts.forRead('a', null), {})
  first(done)
  first()
  assert.deepEqual(receipts.forRead('a', ticket), { replyReady: 'n' })
  assert.deepEqual(receipts.forRead('a', 'b'.repeat(24)), {})
  receipts.start('a', '') // Another page without notifications
  assert.deepEqual(receipts.forRead('a', ticket), {})
  const late = receipts.start('a', ticket)
  const latest = receipts.start('a', 'b'.repeat(24))
  late(done)
  assert.deepEqual(receipts.forRead('a', ticket), {})
  latest({ ...done, cut: { stopped: true } })
  assert.deepEqual(receipts.forRead('a', 'b'.repeat(24)), {})
})

test('Android activity is one short status per phase and no text, even on retries or two chats', () => {
  const signals = []
  const start = id => replyActivity(signal => signals.push(signal), id)
  const one = start('one'), two = start('two')
  one.hear({ type: 'reasoning', text: 'private' })
  for (let n = 0; n < 500; n++) one.hear({ type: 'delta', text: 'private' })
  one.hear({ type: 'retrying', provider: 'private' })
  two.close()
  one.hear({ type: 'restart' })
  one.hear({ type: 'delta', text: 'private' })
  one.hear({ type: 'written' })
  one.hear({ type: 'choosing' })
  const done = { type: 'done', nodeId: 'id', chat: { path: [{ id: 'id', role: 'assistant', text: 'private' }] } }
  one.hear(done)
  one.hear(done)
  one.close()
  two.hear(done)
  assert.deepEqual(signals.filter(s => s.chatId === 'one').map(s => s.phase), ['begin', 'thinking', 'writing', 'waiting', 'writing', 'saving', 'done'])
  assert.deepEqual(signals.filter(s => s.chatId === 'two').map(s => s.phase), ['begin', 'end'])
  assert.notEqual(signals[0].turn, signals[1].turn)
  assert.doesNotMatch(JSON.stringify(signals), /private/)
})

const frame = (delta, finish_reason = null) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason }] })}\n\n`
const answer = res => res.end(frame({ content: '写好了。' }, 'stop') + 'data: [DONE]\n\n')

async function fixture(t, onReplyActivity) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-replies-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', onReplyActivity })
  const server = await app.listen({ port: 0 })
  let reply = answer
  const model = createServer(async (req, res) => {
    for await (const part of req) void part
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    reply(res)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  let page
  t.after(async () => {
    await page?.close()
    await app.sync.stop()
    app.network.stop()
    for (const one of [server, model]) {
      one.closeAllConnections?.()
      await new Promise(resolve => one.close(resolve))
    }
    await rm(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 })
  })
  const provider = normalizeProvider({ name: 'Private provider', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ model: `${provider.id}/m1`, privacyNotice: 1, subscription: 'off', autoFillChoices: false, autoFillUpdate: false, autoContinue: false })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: 'Private character', first_mes: 'Hello.' } })
  await app.store.saveCard(card)
  const base = `http://127.0.0.1:${server.address().port}`
  const post = (url, body) => fetch(base + url, {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000),
  })
  const chat = await (await post('/api/chats', { cardId: card.id })).json()
  return {
    app, chat, base, post, handle: fn => { reply = fn },
    turn: () => post(`/api/chats/${chat.id}/turn`, { parentId: 'root', input: 'private question' }),
    async page(script = '') {
      page = await openPage('about:blank')
      await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: script })
      await page.cdp('Page.navigate', { url: base })
      await page.until(`!!document.querySelector('#transcript .msg.assistant')`)
      return page
    },
  }
}

test('an Android completion follows the save even if the WebView disconnects in mid-stream', { timeout: 30000 }, async t => {
  const signals = []
  let finish
  const ended = new Promise(resolve => { finish = resolve })
  const f = await fixture(t, signal => {
    signals.push(signal)
    if (['done', 'end'].includes(signal.phase)) finish(signal.phase)
  })
  let pending
  f.handle(res => { pending = res; res.write(frame({ content: '私密内容。' })) })
  const reader = (await f.turn()).body.getReader()
  let text = ''
  while (!text.includes('"delta"')) {
    const next = await reader.read()
    assert.ok(!next.done, text)
    text += new TextDecoder().decode(next.value)
  }
  await reader.cancel()
  assert.ok(!signals.some(s => s.phase === 'done'))
  answer(pending)
  assert.equal(await ended, 'done')
  assert.equal(signals.filter(s => s.phase === 'done').length, 1)
  assert.doesNotMatch(JSON.stringify(signals), /私密|private/i)
  const saved = await (await fetch(f.base + '/api/chats/' + f.chat.id)).json()
  assert.match(saved.path.at(-1).text, /写好了/)
})

test('stopping a real turn clears progress without a completion', { timeout: 30000 }, async t => {
  const signals = []
  let reached
  const writing = new Promise(resolve => { reached = resolve })
  const f = await fixture(t, s => { signals.push(s.phase); if (s.phase === 'writing') reached() })
  f.handle(res => res.write(frame({ content: 'Part way' })))
  const response = f.turn()
  await writing
  await f.post(`/api/chats/${f.chat.id}/stop`, {})
  const text = await (await response).text()
  assert.match(text, /"stopped":true/)
  assert.equal(signals.at(-1), 'end')
  assert.ok(!signals.includes('done'))
})

const browser = { skip: browserPath() ? false : 'No test browser' }
const openAlerts = async page => {
  await page.click('#open-settings')
  await page.clickWhen(`[...document.querySelectorAll('#settings-dialog button')].find(b => b.offsetParent && b.textContent.trim().startsWith('更多'))`)
  await page.clickWhen(`[...document.querySelectorAll('#settings-dialog .menu-entry')].find(b => b.offsetParent && b.textContent.trim().startsWith('写完提醒'))`)
  await page.until(`!!document.getElementById('reply-alerts').offsetParent`)
}
const stub = `
  window.testAlerts = []
  window.testGrants = 0
  window.testFocus = true
  document.hasFocus = () => window.testFocus
  window.Notification = class {
    static permission = 'default'
    static async requestPermission() { testGrants++; return this.permission = 'granted' }
    constructor(title, options) { this.title = title; this.options = options; testAlerts.push(this) }
    close() { this.closed = true }
  }
`

const optedIn = stub + `
  localStorage.setItem('cicatavern.replyNotifications','1')
  Notification.permission = 'granted'
  testFocus = false
`

test('a lost desktop stream: both immediate read-back and a later poll alert the sending tab once', browser, async t => {
  const f = await fixture(t)
  let pending
  f.handle(res => { pending = res; res.write(frame({ content: 'In progress.' })) })
  const page = await f.page(optedIn + `
    const fetchReal = window.fetch
    window.reads = []
    window.cutEarly = true
    window.fetch = async (url, options) => {
      const result = await fetchReal(url, options)
      if (String(url).includes('replyTicket=')) window.reads.push((await result.clone().json()).running)
      if (!String(url).endsWith('/turn')) return result
      if (window.cutEarly) await result.body.cancel()
      else await result.text()
      return new Response('', {status: 200, headers: result.headers})
    }
  `)
  const send = () => page.evaluate(`document.querySelector('#input').value='Hello';document.querySelector('#send').click()`)
  await send()
  await page.until('reads.includes(true)')
  answer(pending)
  await page.until('testAlerts.length === 1 && !document.querySelector(".msg.streaming")')
  assert.deepEqual(await page.evaluate('reads.slice(-1)'), [false])
  f.handle(answer)
  await page.evaluate('cutEarly = false')
  await send()
  await page.until('testAlerts.length === 2 && !document.querySelector(".msg.streaming")')
  assert.deepEqual(await page.evaluate('[testAlerts[0].closed, testAlerts[1].title,document.title]'), [true, '回复写好了', '（1）回复写好了 · CicaTavern'])
  assert.equal(JSON.stringify(await f.app.store.getChat(f.chat.id)).includes('replyTicket'), false)
})

test('an Android restart checks the marked chat even when a different chat opens', async () => {
  const source = await readFile(new URL('../web/app.js', import.meta.url), 'utf8')
  const code = source.slice(source.indexOf('function markTurn('), source.indexOf('function renderBattery('))
  const chat = { id: 'one', path: [] }, ui = { chat }
  const notices = []
  let mark
  const storage = { getItem: () => mark, setItem: (_, value) => { mark = value }, removeItem: () => { mark = null } }
  const { markTurn, sayTurnStopped } = new Function('ui', 'localStorage', 'api', 'toast', `
    const android = {}, TURN_MARK = 'turnInProgress', t = String.raw, backgroundHelp = () => {}
    ${code}
    return { markTurn, sayTurnStopped }
  `)(ui, storage, async url => { assert.equal(url, '/api/chats/one'); return chat }, text => notices.push(text))
  const check = async (reply, running, warn, old = false) => {
    ui.chat = chat
    markTurn(true, chat.id)
    if (old) mark = '1'
    ui.chat = { id: 'two', path: [] }
    chat.running = running
    chat.path = [{ role: 'assistant', createdAt: '2099-01-01T00:00:00.000Z', ...reply }]
    await sayTurnStopped()
    assert.equal(mark, null)
    assert.equal(notices.splice(0).length, Number(warn))
  }
  await check({}, false, false)
  await check({ closed: true }, false, true)
  await check({ truncated: 'length' }, false, true)
  await check({ createdAt: '2000-01-01T00:00:00.000Z' }, false, true)
  await check({ closed: true }, true, false)
  await check({}, false, true, true)
})

test('a progress tap during editing offers a return without announcing completion', async () => {
  const source = await readFile(new URL('../web/reply-notifications.js', import.meta.url), 'utf8')
  const offer = source.match(/function offerAfterEditing\(id\) \{[^]*?\n  }/)[0]
  const notices = []
  let changed, visited
  class Observer { constructor(fn) { changed = fn } observe() {} }
  new Function('MutationObserver', 'toast', 'visit', `
    let waiting
    const t = String.raw, document = {}, current = () => 'other', blocked = () => false, resetVisit = () => {}
    ${offer}
    offerAfterEditing('writing')
  `)(Observer, (text, ms, options) => notices.push({ text, ...options }), id => { visited = id })
  changed()
  assert.deepEqual(notices.map(one => one.text), ['先完成当前操作，再切到那段对话', '可以切过去了'])
  assert.equal(notices[1].action.text, '回到对话')
  notices[1].action.run()
  assert.equal(visited, 'writing')
})

test('a notification clicked while editing stays actionable, and deleting an unread chat clears it', browser, async t => {
  const f = await fixture(t)
  const page = await f.page(optedIn)
  const check = page.evaluate
  const send = () => check(`document.querySelector('#input').value='Hello';document.querySelector('#send').click()`)
  const away = async () => {
    await page.click('#card-list .direct-item')
    await page.until(`!!document.querySelector('#card-list .direct-item.active')`)
  }
  await send()
  await page.until('testAlerts.length === 1 && !document.querySelector(".msg.streaming")')
  await away()
  await openAlerts(page)
  await check('testFocus = true; testAlerts[0].onclick()')
  assert.equal(await check(`document.querySelector('#settings-dialog').open`), true)
  assert.match(await check("document.querySelector('#toast').textContent"), /先完成当前操作，再切到那段对话/)
  await check(`document.querySelector('#settings-dialog').close()`)
  await page.until("document.querySelector('#toast').textContent.includes('可以切过去了')")
  await page.clickWhen(`[...document.querySelectorAll('#toast button')].find(b => b.textContent === '回到对话')`)
  await page.until(`!!document.querySelector('#card-list .active:not(.direct-item)') && document.title === 'CicaTavern'`)
  await check('testFocus = false')
  await send()
  await page.until('testAlerts.length === 2 && !document.querySelector(".msg.streaming")')
  assert.match(await check('document.title'), /回复写好了/)
  await check('window.confirm=()=>true')
  await page.click('#chat-list .active [title="删除对话"]')
  await page.until(`document.title === 'CicaTavern' && testAlerts[1].closed`)
})

test('Android controls: the system controls promotion separately, disabled channels cannot promise alerts', browser, async t => {
  const f = await fixture(t)
  const page = await f.page(stub + `
    document.cookie='cicatavern_bridge=test'
    window.access = {mode:'live',access:'granted',progress:'settings'}
    window.AgentTavernAndroid = {
      replyState: key=>key === 'test' ? JSON.stringify(access) : '',
      replyViewing() {}, takeReply() {return ''},
      replySettings(key,channel){ if(key==='test') window.opened = channel },
    }
  `)
  await page.resize(360, 750)
  await openAlerts(page)
  const check = page.evaluate
  const change = (access,progress) => check(`Object.assign(window.access, ${JSON.stringify({ access, progress })}); window.dispatchEvent(new Event('cicatavern-replies'))`)
  await page.click('#reply-promotion-settings')
  assert.equal(await check('window.opened'), 'promotion')
  assert.match(await check(`document.querySelector('#reply-progress-hint').innerText`), /流体云/)
  await change('granted','auto')
  assert.equal(await check(`document.querySelector('#reply-promotion-settings').hidden`), true)
  await change('granted','blocked')
  assert.equal(await check(`document.querySelector('#reply-progress-settings').hidden`), false)
  assert.match(await check(`[...document.querySelectorAll('#settings-dialog .menu-entry')].find(n=>n.textContent.includes('写完提醒')).textContent`), /只在写完时通知/)
  await change('channel','blocked')
  assert.deepEqual(await check(`['reply-progress-options','reply-test','reply-progress-settings'].map(id=>document.getElementById(id).hidden)`), [true,true,true])
  await page.click('#reply-settings')
  assert.equal(await check('window.opened'), 'done')
  await change('blocked','normal')
  await page.click('#reply-settings')
  assert.equal(await check('window.opened'), 'app')
  assert.equal(await check('testGrants'), 0)
})

test('a truncated reply in another chat never says it is ready; the desktop fallback opens a complete one', browser, async t => {
  const signals = []
  const f = await fixture(t, value => signals.push(value.phase))
  let pending
  f.handle(res => { pending = res; res.write(frame({ content: 'A private answer.' })) })
  const page = await f.page(optedIn + `Notification.permission = 'denied'`)
  const leave = async count => {
    await page.evaluate(`document.querySelector('#input').value='Hello';document.querySelector('#send').click()`)
    await page.until(`document.querySelector('.msg.streaming')?.textContent.includes('private answer')`)
    await page.click('#card-list .direct-item')
    await page.until(`!!document.querySelector('#card-list .direct-item.active')`)
    assert.equal(signals.filter(type => type === 'writing').length, count)
  }
  await leave(1)
  pending.end(frame({}, 'length') + 'data: [DONE]\n\n')
  await page.until(`!document.querySelector('#chat-list .busy-dot') && !document.querySelector('.msg.streaming')`)
  await page.clickWhen(`[...document.querySelectorAll('#card-list li')].find(n => n.textContent.includes('Private character'))`)
  await page.until(`!!document.querySelector('#transcript .msg.assistant') && !document.querySelector('.msg.streaming') && !document.querySelector('#send').disabled`)
  assert.equal(signals.at(-1), 'end')
  assert.equal(await page.evaluate(`document.getElementById('reply-unread').hidden`), true)
  assert.doesNotMatch(await page.evaluate(`document.getElementById('toast').textContent`), /这一轮写好了/)
  await leave(2)
  answer(pending)
  await page.until(`!document.getElementById('reply-unread').hidden`)
  await page.evaluate('testFocus=true')
  await page.click('#reply-unread')
  await page.until(`!!document.querySelector('#card-list .active:not(.direct-item)') && document.title === 'CicaTavern'`)
  assert.equal(await page.evaluate('testAlerts.length'), 0)
})

test('an iOS upgrade skips Android and desktop notices and keeps previous notes reachable', browser, async t => {
  const f = await fixture(t)
  const page = await f.page(`
    localStorage.setItem('cicatavern.seenVersion', JSON.stringify('4.0.1'))
    const realFetch = window.fetch
    window.fetch = async (url, init) => {
      if (url === '/whatsnew/notes.json') return Response.json({versions:[
        {version:'4.0.1',items:[{zh:{title:'Old notes',text:'Old features'}}]},
        {version:'4.1.0',items:[{not:['ios'],zh:{title:'Hidden on iOS',text:'New features'}}]}
      ]})
      const response = await realFetch(url, init)
      if (url === '/api/status') return Response.json({...await response.json(),version:'4.1.0',edition:'ios'})
      return response
    }
  `)
  await page.until(`JSON.parse(localStorage.getItem('cicatavern.seenVersion')) === '4.1.0'`)
  assert.equal(await page.evaluate(`document.querySelector('#whatsnew-open').classList.contains('unread')`), false)
  await page.click('#whatsnew-open')
  await page.until(`document.querySelector('dialog.whatsnew[open]')?.textContent.includes('Old notes')`)
})

test('desktop settings, own replies, focus, title fallback, clearing and privacy', browser, async t => {
  const f = await fixture(t)
  const page = await f.page(stub)
  const check = page.evaluate
  await openAlerts(page)
  assert.deepEqual(await check(`[testGrants,document.querySelector('#reply-alerts').checked,document.querySelector('#reply-progress-options').hidden]`), [0, false, true])
  await page.click('#reply-alerts')
  await page.until(`!document.querySelector('#reply-test').hidden`)
  assert.equal(await check('testGrants'), 1)
  await page.click('#reply-test')
  assert.equal(await check('testAlerts[0].title'), '测试通知')
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'reply-desktop.png'), await page.screenshot())
  await check(`document.querySelector('#settings-dialog').close()`)
  async function turn(count, focus) {
    await check(`testFocus = ${focus}; document.getElementById('input').value = 'private question'; document.querySelector('#send').click()`)
    await page.until(`document.querySelectorAll('#transcript .msg.assistant:not(.streaming)').length === ${count} && !document.querySelector('.msg.streaming')`)
  }
  await turn(2, true)
  assert.equal(await check('testAlerts.length'), 1, 'no interruption while reading')
  await turn(3, false)
  assert.equal(await check('testAlerts.length'), 2)
  assert.equal(await check('testAlerts[1].title'), '回复写好了')
  assert.doesNotMatch(await check('JSON.stringify(testAlerts)'), /[Pp]rivate|写好了。/)
  assert.match(await check('document.title'), /回复写好了/)
  await check("testFocus = true; testAlerts[1].onclick(); window.dispatchEvent(new Event('focus'))")
  assert.deepEqual(await check('[testAlerts[1].closed, document.title]'), [true, 'CicaTavern'])
  await check("Notification.permission = 'denied'")
  await turn(4, false)
  assert.equal(await check('testAlerts.length'), 2)
  assert.match(await check('document.title'), /回复写好了/)
  assert.equal(await check(`document.getElementById('reply-unread').hidden`), false)
  await openAlerts(page)
  assert.match(await check("document.querySelector('#reply-access').textContent"), /阻止通知/)
  assert.match(await check("document.querySelector('#reply-local-address').textContent"), /127\.0\.0\.1/)
  await page.click('#reply-alerts')
  assert.equal(await check('document.title'), 'CicaTavern')
  assert.equal(await check(`document.getElementById('reply-unread').hidden`), true)
  await check(`document.querySelector('#settings-dialog').close()`)
  await turn(5, false)
  assert.deepEqual(await check('[testGrants, testAlerts.length, document.title]'), [1, 2, 'CicaTavern'])
})
