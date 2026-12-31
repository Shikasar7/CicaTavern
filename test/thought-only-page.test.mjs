// 只有思考的回复 (plans/91), on the page: what the floor says, the text picked out of the thinking in the editor, a script
// that does it by itself, and the visual novel. The app itself in a browser; skipped where there is no Chrome or Edge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath } from '../server/chats.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const END = '</' + 'script>'
const THOUGHT = '玩家要出门，她应该先推开门，再说外面冷。\n\n她推开门，回头看你：「外面冷。」'
const TEXT = '她推开门，回头看你：「外面冷。」\n<UpdateVariable><JSONPatch>[{"op":"delta","path":"/银两","value":-10}]</JSONPatch></UpdateVariable>'

// A plugin's panel: what it hears of the messages, and (with \`window.rescue\`) the text put in as SillyTavern's scripts do it.
const PANEL = `<body>听着<script>
const heard = []
// What it may do is read from its code: the variables it writes with the text are an ability of their own.
if (0) replaceVariables({}, { type: 'message' })
const tell = () => parent.postMessage({ heard }, '*')
for (const name of ['MESSAGE_RECEIVED', 'MESSAGE_EDITED', 'MESSAGE_SWIPED']) eventOn(tavern_events[name], async id => {
  const floor = getChatMessages(id)[0]
  heard.push(name + ':' + id + ':' + floor.message.length + ':' + String((floor.extra || {}).reasoning || '').length)
  tell()
  if (!window.rescue || name !== 'MESSAGE_RECEIVED' || floor.message) return
  await setChatMessages([{ message_id: id, message: window.rescue, data: { ...floor.data, stat_data: { 银两: 300, 记号: '脚本写的' } } }])
  heard.push('done')
  tell()
})
window.addEventListener('message', event => { if (event.data && event.data.version) CicaTavern.chat.addVersion(event.data.version).then(() => { heard.push('done'); tell() }) })
window.addEventListener('message', event => { if (event.data && event.data.rescue) { window.rescue = event.data.rescue; tell() } })
${END}</body>`
const plugin = { format: PLUGIN_FORMAT, version: 1, name: '听', about: '', scripts: [], pages: { panel: { title: '听', html: PANEL } } }

async function start(t, { width = 1280, height = 850 } = {}) {
  const model = createServer(async (req, res) => {
    for await (const part of req) void part
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const piece of THOUGHT.match(/[\s\S]{1,8}/g)) res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { reasoning_content: piece }, finish_reason: null }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 50 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(done => model.listen(0, '127.0.0.1', done))
  const root = await mkdtemp(path.join(tmpdir(), 'cica-thought-page-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    await page?.close()
    model.closeAllConnections(); model.close()
    app.network?.stop(); server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const provider = normalizeProvider({ name: '某家', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1', label: '大模型' }] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/m1`, subscription: 'off' })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。\n<initvar>\n银两: 300\n</initvar>', extensions: {} } })
  const { id: chatId } = await send('/api/chats', { cardId: card.id })
  const { id: pluginId } = await upload('/api/plugins/import', plugin)
  await send(`/api/plugins/${pluginId}`, { on: true }, 'PUT')
  page = await openPage(`${base}/?mute`, { width, height })
  await page.resize(width, height)
  await page.evaluate("window.confirm = () => true; window.heard = []; addEventListener('message', e => { if (e.data?.heard) heard = e.data.heard }); 0")
  // On a phone the list of cards is put away behind its button once a chat is open: the open chat is this one all the same.
  await page.until("document.querySelector('#transcript').textContent.includes('雨还在下')")
  const shot = async name => {
    if (!process.env.SCREENSHOTS) return
    await mkdir(process.env.SCREENSHOTS, { recursive: true })
    await writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())
  }
  const say = () => page.evaluate("document.querySelector('#input').value = '开门'; document.querySelector('#input').dispatchEvent(new Event('input')); document.querySelector('#composer').requestSubmit(); 0")
  return { app, page, card, chatId, pluginId, say, shot, read: () => app.store.getChat(chatId) }
}

const FLOOR = "document.querySelector('#transcript .msg.latest')"

test('the floor says so with its thinking open; 从思考里取正文 opens it in the editor, and what is left is the reply', { skip, timeout: 120000 }, async t => {
  const { page, pluginId, say, shot, read } = await start(t)
  await page.until(`!!document.querySelector('iframe[data-card="plugin:${pluginId}"]')`, 10000)
  await new Promise(done => setTimeout(done, 800))
  await say()
  await page.until(`${FLOOR}?.textContent.includes('只有思考，没有正文')`, 15000)
  assert.equal(await page.evaluate(`${FLOOR}.querySelector('.msg-reasoning details').open`), true, 'shown and open, though 显示思考 is off')
  assert.ok((await page.evaluate(`${FLOOR}.querySelector('.reasoning-text').textContent`)).includes('先推开门'))
  assert.match(await page.evaluate("document.querySelector('#toast').textContent"), /模型只写了思考，没写正文/)
  assert.doesNotMatch(await page.evaluate(`${FLOOR}.querySelector('.msg-fixes').textContent`), /没写变量更新|继续生成|没写选项/)
  await shot('floor')
  await page.clickWhen(`[...${FLOOR}.querySelectorAll('.msg-fixes button')].find(one => one.textContent === '从思考里取正文')`)
  assert.equal(await page.until(`${FLOOR}.querySelector('textarea.edit-text')?.value`), THOUGHT)
  await shot('editor')
  await page.evaluate(`(() => { const area = ${FLOOR}.querySelector('textarea.edit-text'); area.value = ${JSON.stringify(TEXT)}; area.dispatchEvent(new Event('input')) })()`)
  await page.clickWhen(`${FLOOR}.querySelector('.edit-actions .primary')`)
  await page.until(`${FLOOR}?.querySelector('.msg-body')?.textContent.includes('外面冷')`, 10000)
  assert.match(await page.evaluate("document.querySelector('#toast').textContent"), /正文放进来了/)
  assert.doesNotMatch(await page.evaluate(`${FLOOR}.textContent`), /没有正文|JSONPatch/)
  assert.equal(await page.evaluate(`${FLOOR}.querySelector('.swipe').textContent`), '2 / 2')
  await shot('filled')
  assert.equal(activePath(await read()).at(-1).state.银两, 290)
  // The plugin heard of a reply twice (the empty one, then it with its text), and of no edit.
  await page.until('heard.length >= 2', 5000)
  const heard = await page.evaluate('JSON.stringify(heard)')
  assert.deepEqual(JSON.parse(heard).map(one => one.split(':').slice(0, 2).join(':')), ['MESSAGE_RECEIVED:2', 'MESSAGE_RECEIVED:2'], heard)
  assert.deepEqual(JSON.parse(heard).map(one => one.split(':')[2]), ['0', String(TEXT.length)], heard)
  assert.equal(JSON.parse(heard)[0].split(':')[3], String(THOUGHT.length), 'the thinking is there to read')
})

test('a script that puts the text in on MESSAGE_RECEIVED, with variables of its own: both are kept', { skip, timeout: 120000 }, async t => {
  const { page, pluginId, say, read } = await start(t)
  const frame = `document.querySelector('iframe[data-card="plugin:${pluginId}"]')`
  await page.until(`!!${frame}`, 10000)
  await new Promise(done => setTimeout(done, 800))
  await page.evaluate(`${frame}.contentWindow.postMessage({ rescue: ${JSON.stringify(TEXT)} }, '*'); 0`)
  await new Promise(done => setTimeout(done, 200))
  await say()
  await page.until("heard.includes('done')", 15000)
  await page.until(`${FLOOR}?.querySelector('.msg-body')?.textContent.includes('外面冷')`, 10000)
  let tip
  for (let i = 0; i < 50 && tip?.state?.记号 === undefined; i++) {
    await new Promise(done => setTimeout(done, 100))
    tip = activePath(await read()).at(-1)
  }
  assert.equal(tip.text, TEXT)
  assert.deepEqual(tip.state, { 银两: 300, 记号: '脚本写的' }, 'the script\'s own go over what the text came to')
  assert.equal((await page.evaluate("heard.filter(one => one.startsWith('MESSAGE_EDITED')).length")), 0)
})

test('chat.addVersion on it: the page tells of a reply come in, as for a text put in by an edit; one further back does not say its variables will follow', { skip, timeout: 120000 }, async t => {
  const { page, pluginId, say, read } = await start(t)
  const frame = `document.querySelector('iframe[data-card="plugin:${pluginId}"]')`
  await page.until(`!!${frame}`, 10000)
  await new Promise(done => setTimeout(done, 800))
  await say()
  await page.until(`${FLOOR}?.textContent.includes('只有思考，没有正文')`, 15000)
  assert.match(await page.evaluate(`${FLOOR}.querySelector('.msg-fixes').innerHTML`), /变量会按它算好/)
  await say()
  await page.until("document.querySelectorAll('#transcript .msg-reasoning').length === 2 && !!document.querySelector('#transcript .msg.latest .msg-fixes')", 15000)
  const back = await page.evaluate("[...document.querySelectorAll('#transcript .msg-facts')].map(one => one.title).join()")
  assert.match(back, /点「修改」，留下要的部分保存。后面已经接着写了，变量不会按它重算/)
  assert.doesNotMatch(back, /从思考里取正文/, 'no such button there')
  await page.evaluate(`heard = []; ${frame}.contentWindow.postMessage({ version: ${JSON.stringify(TEXT)} }, '*'); 0`)
  await page.until("heard.includes('done')", 10000)
  const tip = activePath(await read()).at(-1)
  assert.equal(tip.state.银两, 290)
  const heard = JSON.parse(await page.evaluate('JSON.stringify(heard)'))
  assert.deepEqual(heard.slice(2), [`MESSAGE_RECEIVED:4:${TEXT.length}:${THOUGHT.length}`, 'done'])
})

test('on a phone\'s width, and in the visual novel: said where it can be seen, 从思考里取正文 goes straight to it', { skip, timeout: 120000 }, async t => {
  const { page, card, say, shot } = await start(t, { width: 390, height: 780 })
  await page.evaluate(`localStorage.setItem('cicatavern.vnMode', JSON.stringify(['${card.id}'])); localStorage.setItem('cicatavern.vnRulesOffer', JSON.stringify({ never: true })); window.before = true`)
  await page.cdp('Page.reload')
  // The page begun anew, not the one going: a busy machine is slow to let go of it.
  await page.until("!window.before && document.querySelector('.stage.vn-on') && document.querySelector('.vn-text')?.textContent.trim()", 30000)
  await say()
  await page.until("[...document.querySelectorAll('#toast .toast-link')].some(one => one.textContent === '看这一楼')", 20000)
  await shot('vn')
  assert.ok(await page.until("[...document.querySelectorAll('.vn button')].some(one => one.textContent === '从思考里取正文')", 5000), 'and there still when the notice is gone')
  assert.equal(await page.evaluate("document.querySelector('.vn-turn-hint').textContent"), '这一轮只有思考，没有正文')
  assert.equal(await page.evaluate("[...document.querySelectorAll('.vn button')].some(one => one.textContent === '补写选项')"), false)
  await page.clickWhen("[...document.querySelectorAll('.vn button')].find(one => one.textContent === '从思考里取正文')")
  await page.until(`${FLOOR} && ${FLOOR}.getClientRects().length > 0`, 5000)
  await new Promise(done => setTimeout(done, 500))
  await shot('phone')
  assert.ok(await page.evaluate(`${FLOOR}.textContent.includes('只有思考，没有正文')`))
  await page.until(`${FLOOR}.querySelector('textarea.edit-text')?.value`)
  await shot('phone-editor')
})
