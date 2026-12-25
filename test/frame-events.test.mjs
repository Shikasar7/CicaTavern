// CicaTavern.events (plans/76 第一批; web/shared/frame-events.js): what the open chat became, told to the frames each
// with a number: read off the chat before and after, so whoever changed it; a turn's start always with its end, and how
// it ended; an event a frame did not hear shown as `missed`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { createChatEvents, FRAME_EVENT_KINDS, pathEvents } from '../web/shared/frame-events.js'
import { browserPath, openPage } from './browser-page.mjs'
import { frame } from './frame-vm.mjs'

const node = (id, text = id, role = /^u/.test(id) ? 'user' : 'assistant') => ({ id, role, text, raw: text })
const floors = (...ids) => ids.map(id => node(id))
const short = events => events.map(one => [one.kind, one.messageId ?? one.from, ...(one.nodeId ? [one.nodeId] : [])])

test('pathEvents: added, edited and removed floors by themselves; anything else a branch from its first floor', () => {
  const was = floors('r', 'u1', 'a1')
  assert.deepEqual(pathEvents(was, floors('r', 'u1', 'a1')), [])
  assert.deepEqual(pathEvents(was, floors('r', 'u1', 'a1', 'u2', 'a2')), [
    { kind: 'message.added', nodeId: 'u2', messageId: 3, role: 'user' }, { kind: 'message.added', nodeId: 'a2', messageId: 4, role: 'assistant' },
  ])
  assert.deepEqual(short(pathEvents(was, [node('r'), node('u1', '改了'), node('a1')])), [['message.edited', 1, 'u1']])
  assert.deepEqual(short(pathEvents(was, [node('r'), node('u1'), { ...node('a1'), raw: '只有原文变' }])), [['message.edited', 2, 'a1']])
  assert.deepEqual(short(pathEvents(was, floors('r', 'a1'))), [['message.removed', 1, 'u1']], 'a floor in the middle')
  assert.deepEqual(short(pathEvents(was, floors('r'))), [['message.removed', 1, 'u1'], ['message.removed', 2, 'a1']], 'a rollback')
  assert.deepEqual(short(pathEvents(floors('r', 'a1'), was)), [['chat.branch', 1]], 'a floor put back in the middle')
  assert.deepEqual(short(pathEvents(was, floors('r', 'u1', 'a9'))), [['chat.branch', 2]], 'another reply')
  assert.deepEqual(short(pathEvents(was, floors('r', 'u9', 'a9', 'u10'))), [['chat.branch', 1]])
  const long = floors('r', ...Array.from({ length: 30 }, (_, i) => `a${i}`))
  assert.deepEqual(short(pathEvents(floors('r'), long)), [['chat.branch', 1]], 'many at once')
})

test('createChatEvents: each start with one end, by how it is known to end or by what it left', () => {
  const told = []
  const events = createChatEvents((kind, detail) => told.push([kind, detail]))
  const take = () => told.splice(0)
  const chat = (id, ...ids) => ({ id, path: floors(...ids) })
  events.look({ chat: null, writing: false })
  assert.deepEqual(take(), [], 'nothing open, nothing said')
  events.look({ chat: chat('c1', 'r'), writing: false })
  assert.deepEqual(take(), [], 'another chat: its frames are made anew, with it as it is')
  events.look({ chat: chat('c1', 'r'), writing: true })
  events.look({ chat: chat('c1', 'r'), writing: true })
  assert.deepEqual(take(), [['generation.start', { chatId: 'c1', resumed: false }]])
  events.ending('c1', { reason: 'cut', nodeId: 'a1' })
  events.look({ chat: chat('c1', 'r', 'u1', 'a1'), writing: false })
  assert.deepEqual(take().map(([kind, one]) => [kind, one.reason ?? one.messageId, one.nodeId]), [['message.added', 1, 'u1'], ['message.added', 2, 'a1'], ['generation.end', 'cut', 'a1']])
  // Written by another device: nobody said how it ended.
  events.look({ chat: chat('c1', 'r', 'u1', 'a1'), writing: true })
  events.look({ chat: chat('c1', 'r', 'u1', 'a1', 'u2', 'a2'), writing: false })
  assert.deepEqual(take().at(-1), ['generation.end', { chatId: 'c1', reason: 'done', nodeId: 'a2', messageId: 4 }])
  events.look({ chat: chat('c1', 'r', 'u1', 'a1', 'u2', 'a2'), writing: true })
  events.look({ chat: chat('c1', 'r', 'u1', 'a1', 'u2', 'a2'), writing: false })
  assert.deepEqual(take().at(-1), ['generation.end', { chatId: 'c1', reason: 'error', nodeId: null, messageId: null }])
  // Left while it is written, and come back to: nobody there to hear the end; written on, it ends as any does.
  events.look({ chat: chat('c1', 'r'), writing: true })
  take()
  events.look({ chat: chat('c2', 'r'), writing: false })
  events.look({ chat: null, writing: false })
  assert.deepEqual(take(), [])
  events.look({ chat: chat('c1', 'r'), writing: true })
  events.look({ chat: chat('c1', 'r', 'u1', 'a1'), writing: false })
  assert.deepEqual(take().map(([kind]) => kind), ['generation.start', 'message.added', 'message.added', 'generation.end'])
})

test('in a frame: by kind, a list or *; the stream only by its name; missed said once to each listener', async () => {
  const { context, deliver, run } = frame()
  const { events } = context.CicaTavern
  const streams = async code => (await run(code)).filter(one => one.op === 'eventStream').map(one => one.args.on)
  assert.deepEqual([...events.kinds], [...FRAME_EVENT_KINDS])
  const heard = { all: [], one: [], list: [], stream: [] }
  const stops = [
    events.on('*', event => heard.all.push(event)),
    events.on('app.hidden', () => { throw new Error('a listener of its own') }),
    events.on('chat.branch', event => heard.one.push(event)),
    events.on(['chat.branch', 'app.hidden'], event => heard.list.push(event)),
  ]
  assert.equal(typeof events.on('*', null), 'function', 'no listener, no error')
  context.hearStream = event => heard.stream.push(event)
  assert.deepEqual(await streams("CicaTavern.events.on('*', () => {})()"), [], 'the stream not asked for')
  assert.deepEqual(await streams("stopStream = CicaTavern.events.on('generation.stream', hearStream); CicaTavern.events.on(['generation.stream'], () => {})()"), [true])
  const tell = (seq, kind, more = {}) => deliver({ agentTavernTold: { kind, seq, chatId: 'c', ...more } })
  tell(1, 'app.hidden')
  tell(2, 'generation.stream', { text: '一' })
  tell(4, 'app.visible')
  tell(5, 'chat.branch')
  tell(6, 'chat.branch')
  tell(7, 'nothing.known')
  const brief = list => list.map(one => [one.kind, one.seq, one.missed])
  assert.deepEqual(brief(heard.all), [['app.hidden', 1, false], ['app.visible', 4, true], ['chat.branch', 5, false], ['chat.branch', 6, false]])
  assert.deepEqual(brief(heard.one), [['chat.branch', 5, true], ['chat.branch', 6, false]], 'missed one it might have wanted, before the gap was over')
  assert.deepEqual(brief(heard.list), [['app.hidden', 1, false], ['chat.branch', 5, true], ['chat.branch', 6, false]])
  assert.deepEqual(brief(heard.stream), [['generation.stream', 2, false]])
  assert.deepEqual(await streams('stopStream(); stopStream()'), [false])
  stops.forEach(stop => stop())
  tell(8, 'chat.branch')
  assert.equal(heard.all.length, 4)
})

test('in the app: a turn written, written anew, stopped, failed and left; edits, deletions, the panel, the background', { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async t => {
  // A model that answers by the player's last words, and holds 「慢」 until let go.
  let release = () => {}
  const model = createServer(async (req, res) => {
    let text = ''
    for await (const chunk of req) text += chunk
    const said = JSON.stringify(JSON.parse(text).messages.at(-1))
    if (said.includes('坏')) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end('{"error":{"message":"no"}}')
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const part = (content, stop = null) => res.write(`data: ${JSON.stringify({ choices: [{ delta: content ? { content } : {}, finish_reason: stop }] })}\n\n`)
    part('第一段。')
    if (said.includes('慢')) await new Promise(resolve => { release = resolve; res.on('close', resolve) })
    part('第二段。')
    part('', 'stop')
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'cica-frame-events-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    release()
    await page?.close()
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const provider = await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '事件卡', first_mes: '你好', extensions: {} } })
  const other = await send('/api/chats', { cardId: card.id })
  const chat = await send('/api/chats', { cardId: card.id })
  const listen = who => `CicaTavern.events.on('*', event => parent.postMessage({ told: '${who}', event }, '*'))`
  const plugin = await upload('/api/plugins/import', {
    format: PLUGIN_FORMAT, version: 1, name: '听众', about: '',
    scripts: [{ type: 'script', enabled: true, name: '听', id: 's', content: `${listen('script')}; CicaTavern.events.on('generation.stream', event => parent.postMessage({ told: 'stream', event }, '*'))`, info: '', button: { enabled: true, buttons: [] }, data: {} }],
    pages: { panel: { title: '面板', html: `<script>${listen('panel')}</` + 'script>' } },
  })
  await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')

  page = await openPage('about:blank')
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = { script: [], panel: [], stream: [] }; addEventListener('message', e => { if (e.data?.told) told[e.data.told].push(e.data.event) })" })
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('事件卡'))")
  await page.until("document.querySelector('#transcript').textContent.includes('你好')")
  await page.until("document.querySelectorAll('iframe[data-card^=\"plugin:\"][data-loaded]').length === 2")
  // What the script heard until `kind` came, taken out.
  let from = 0
  const until = async kind => {
    const at = await page.until(`(() => { const at = told.script.findIndex((one, i) => i >= ${from} && one.kind === ${JSON.stringify(kind)}); return at < 0 ? 0 : at + 1 })()`, 15000)
    const list = JSON.parse(await page.evaluate(`JSON.stringify(told.script.slice(${from}, ${at}))`))
    from = at
    return list
  }
  const brief = list => list.map(one => [one.kind, ...[one.reason, one.messageId, one.from, one.role, one.by].filter(value => value !== undefined)])
  const say = text => page.evaluate(`(() => { document.querySelector('#input').value = ${JSON.stringify(text)}; document.querySelector('#composer').requestSubmit() })()`)

  await say('走吧')
  const written = await until('generation.end')
  assert.deepEqual(brief(written), [['generation.start'], ['message.added', 1, 'user'], ['message.added', 2, 'assistant'], ['generation.end', 'done', 2]])
  assert.ok(written.every(one => one.chatId === chat.id))
  assert.equal(written.at(-1).nodeId, written.at(-2).nodeId)
  const panel = JSON.parse(await page.evaluate('JSON.stringify(told.panel)'))
  assert.deepEqual(brief(panel).slice(-4), brief(written), 'the panel heard the same')

  // Another reply in its place.
  await page.clickWhen("[...document.querySelectorAll('#transcript .msg:last-of-type button')].find(b => (b.title + b.textContent).includes('重新生成'))")
  assert.deepEqual(brief(await until('generation.end')), [['generation.start'], ['chat.branch', 2], ['generation.end', 'done', 2]])

  // The other device: an edit of the player's words, through the server alone.
  const saved = await app.store.getChat(chat.id)
  const user = Object.values(saved.nodes).find(one => one.role === 'user')
  await send(`/api/chats/${chat.id}/messages/${user.id}`, { text: '走吧，现在' }, 'PUT')
  const edited = await until('message.edited')
  assert.equal(edited.at(-1).messageId, 1)

  await say('坏')
  assert.deepEqual(brief(await until('generation.end')), [['generation.start'], ['generation.end', 'error', null]])
  await page.evaluate("document.querySelector('#input').value = ''")

  // Left as it is written, come back to, and let go.
  await say('慢慢来')
  await page.until('told.stream.some(one => one.text.includes("第一段"))', 15000)
  await page.clickWhen("document.querySelector('#chat-list li:not(.active) .item-title')")
  assert.deepEqual(brief(await until('generation.start')), [['generation.start']])
  await page.until("[...document.querySelectorAll('#chat-list li.active')].length === 1 && told.script.length", 5000)
  await page.until("document.querySelectorAll('iframe[data-card^=\"plugin:\"][data-loaded]').length === 2 && !document.querySelector('#transcript .msg.streaming')", 15000)
  await page.evaluate('told.stream.length = 0')
  await page.clickWhen("document.querySelector('#chat-list li:not(.active) .item-title')")
  // A new frame, told as it loads that this chat is being written; the reply so far goes on coming.
  const back = await until('generation.start')
  assert.deepEqual(back.map(one => [one.kind, one.resumed, one.seq, one.missed, one.chatId]), [['generation.start', true, 1, false, chat.id]])
  release()
  const after = brief(await until('generation.end'))
  assert.deepEqual(after, [['message.added', 3, 'user'], ['message.added', 4, 'assistant'], ['generation.end', 'done', 4]])

  // Stopped by the player.
  await say('慢慢来')
  await until('generation.start')
  await page.until('told.stream.at(-1).text === "第一段。"', 15000)
  await page.evaluate("document.querySelector('#stop')?.click()")
  assert.equal((await until('generation.end')).at(-1).reason, 'stopped')

  // The panel folded by the player: its own frames only, and still numbered without a gap.
  await page.evaluate("document.querySelector('.plugin-panel .panel-tools button').click()")
  assert.deepEqual(brief((await until('panel.change')).slice(-1)), [['panel.change', 'player']])
  await page.evaluate("Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }); document.dispatchEvent(new Event('visibilitychange'))")
  await until('app.hidden')
  await page.evaluate("delete document.hidden; document.dispatchEvent(new Event('visibilitychange'))")
  await until('app.visible')
  const all = JSON.parse(await page.evaluate("JSON.stringify([...told.script.slice(told.script.findLastIndex(one => one.resumed)), ...told.stream].map(one => one.seq).sort((a, b) => a - b))"))
  assert.deepEqual(all, all.map((_, i) => i + 1), 'every number once, none left out')
  assert.deepEqual(await page.evaluate('told.script.filter(one => one.missed).length'), 0)
})
