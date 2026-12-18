// Integration: let the real engine save the chat but fail the separate settings write.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createChat, activePath } from '../server/chats.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { browserPath, openPage } from './browser-page.mjs'

async function setup(t, { conflict = false } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-turn-warning-'))
  const app = createApp({dataRoot:root, proxy:'off'})
  // Every request the model gets: the reply, then what follows a reply (here 补选项, one request). Never the reply again.
  let calls = 0
  const model = createServer((req, res) => {
    req.resume()
    calls++
    const answer = { model: 'm1', choices: [{ delta: { content: 'saved-answer' }, finish_reason: 'stop' }] }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end('data: ' + JSON.stringify(answer) + '\n\ndata: [DONE]\n\n')
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const server = await app.listen({ port: 0, listen: 'local' })
  const pages = []
  t.after(async () => {
    for (const page of pages) await page.close()
    app.network.stop()
    for (const s of [server, model]) await new Promise(done => { s.close(done); s.closeAllConnections() })
    await rm(root, { recursive:true, force:true, maxRetries:5, retryDelay:150 })
  })
  const base = 'http://127.0.0.1:' + server.address().port
  const fake = normalizeProvider({ name:'Fake', api:'openai-completions', baseURL:'http://127.0.0.1:' + model.address().port + '/v1', apiKey:'test-only', models:[{ id:'m1' }] })
  await app.store.saveProviders([fake])
  await app.store.saveSettings({ model:fake.id + '/m1', subscription:'off', globalVars:{ visits:4 }, autoFillChoices:true, autoFillUpdate:true })
  const card = normalizeCard({ spec:'chara_card_v2', spec_version:'2.0', data:{
    name:'Tavern', description:'demo', first_mes:'welcome',
    character_book:{ entries:[{ id:1, content:'{{addglobalvar::visits::1}}{{setglobalvar::mode::hard}}Count {{getglobalvar::visits}}', keys:[], constant:true, enabled:true }] },
  } })
  await app.store.saveCard(card)
  const chat = await createChat(app.store, card.id)
  const update = app.store.updateSettings.bind(app.store)
  app.store.updateSettings = (change, options) => update(async current => {
    // Another chat deleted the counter while this reply was being written: only the counter is in conflict.
    if (conflict) return change({ ...current, globalVars:{ other:1 } })
    const patch = await change(current)
    if (patch.globalVars?.visits === 5) throw Object.assign(new Error('private-synthetic-path'), { code:'EACCES' })
    return patch
  }, options)
  async function open() {
    const page = await openPage(base + '/?mute')
    pages.push(page)
    await page.until("!document.querySelector('#send').disabled && document.querySelector('#transcript').textContent.includes('welcome')")
    return page
  }
  const send = () => fetch(base + '/api/chats/' + chat.id + '/turn', {
    method:'POST', headers:{ 'content-type':'application/json', 'x-agent-tavern':'1' },
    body:JSON.stringify({ parentId:activePath(chat).at(-1).id, input:'one-message' }),
  })
  return { app, chat, base, open, send, calls: () => calls }
}

test('a failed global save sends one done event with a marker and a redacted activity entry; what follows a reply still follows', async t => {
  const { app, chat, base, send, calls } = await setup(t)
  const response = await send()
  const text = await response.text()
  const events = text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  const done = events.filter(item => item.type === 'done')
  assert.equal(done.length, 1, text.slice(-300))
  assert.equal(events.some(item => item.type === 'error'), false)
  // The reply is whole and saved: its 选项 are asked for as after any reply, before the one done event.
  assert.ok(events.findIndex(item => item.type === 'choosing') > -1, 'the follow-up ran')
  assert.ok(events.findIndex(item => item.type === 'choosing') < events.findIndex(item => item.type === 'done'))
  assert.deepEqual(done[0].warnings, [{code:'GLOBAL_WRITE_FAILED',stage:'settings',turnId:done[0].nodeId,retryable:false}])
  assert.equal(done[0].chat.path.at(-1).globalWriteFailed, true)
  const read = await (await fetch(base + '/api/chats/' + chat.id)).json()
  assert.equal(read.path.at(-1).globalWriteFailed, true)
  assert.equal((await app.store.getSettings()).globalVars.visits, 4)
  const warning = (await app.diagnostics.activity()).find(item => item.detail?.includes('GLOBAL_WRITE_FAILED'))
  assert.equal(warning.level, 'warn')
  assert.ok(warning.detail.includes(done[0].nodeId))
  assert.match(warning.detail, /EACCES/)
  assert.doesNotMatch(text + JSON.stringify(warning), /private-synthetic-path/)
  assert.doesNotMatch(JSON.stringify(warning), /visits|one-message|saved-answer/)
  assert.equal(calls(), 2, 'the reply and its follow-up, the reply never asked for twice')
})

test('the saved reply carries the warning on the sending page and after reloading', {skip: !browserPath()}, async t => {
  const { open, calls } = await setup(t)
  const page = await open()
  await page.evaluate("document.querySelector('#input').value = 'hello';document.querySelector('#composer').requestSubmit()")
  const shown = "document.querySelector('#transcript')?.textContent.includes('全局变量未保存')"
  await page.until(shown, 10000)
  await page.cdp('Page.reload')
  await page.until(shown, 10000)
  assert.ok(await page.evaluate("document.querySelector('#transcript').textContent.includes('saved-answer')"))
  assert.equal(calls(), 2, 'the reply and its follow-up, the reply never asked for twice')
})

test('losing the done event recovers the warning on reread; a second page sees it too', { skip: !browserPath() }, async t => {
  const { open, calls } = await setup(t)
  const page = await open()
  const other = await open()
  await page.evaluate(`{
    const request = window.fetch
    window.fetch = async (url, options) => {
      const response = await request(url, options)
      if (!url.endsWith('/turn')) return response
      await response.text()
      return new Response('', {headers:{'content-type':'text/event-stream'}})
    }
    document.querySelector('#input').value = 'interrupt'
    document.querySelector('#composer').requestSubmit()
  }`)
  const warning = "document.querySelector('#transcript').textContent.includes('全局变量未保存')"
  await page.until(warning, 15000)
  await other.until(warning, 15000)
  assert.equal(calls(), 2, 'the reply and its follow-up, the reply never asked for twice')
})

test('a background warning belongs only to its conversation, even after switching back', { skip: !browserPath() }, async t => {
  const { app, chat, open, calls } = await setup(t)
  const another = await createChat(app.store, chat.cardId)
  another.title = 'Another'
  another.updatedAt = '2020-01-01T00:00:00Z'
  await app.store.saveChat(another, { keepTime:true })
  const page = await open()
  const title = await page.evaluate("document.querySelector('#chat-title').textContent")
  assert.notEqual(title, 'Another')
  await page.evaluate(`{
    const request = window.fetch
    window.fetch = async (url, options) => {
      if (url.endsWith('/turn')) await new Promise(resolve => { window.resumeTurn = resolve })
      return request(url, options)
    }
    document.querySelector('#input').value = 'background'
    document.querySelector('#composer').requestSubmit()
  }`)
  await page.until('!!window.resumeTurn')
  await page.clickWhen("[...document.querySelectorAll('#chat-list .item-title')].find(n => n.textContent === 'Another')")
  await page.until("document.querySelector('#chat-title').textContent === 'Another'")
  await page.evaluate('window.resumeTurn()')
  await page.until("document.querySelector('#toast').textContent.includes('本轮全局变量未保存')", 15000)
  assert.ok((await page.evaluate("document.querySelector('#toast').textContent")).includes(title))
  const warning = "document.querySelector('#transcript').textContent.includes('全局变量未保存')"
  assert.equal(await page.evaluate(warning), false)
  await page.clickWhen("[...document.querySelectorAll('#chat-list .item-title')].find(n => n.textContent !== 'Another')")
  await page.until(warning, 15000)
  assert.equal(calls(), 2, 'the reply and its follow-up, the reply never asked for twice')
})

test('a counter deleted meanwhile is the only write left out: the turn\'s other globals are saved, with the same warning', async t => {
  const { app, send, calls } = await setup(t, { conflict: true })
  const text = await (await send()).text()
  const events = text.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  const done = events.filter(item => item.type === 'done')
  assert.equal(done.length, 1, text.slice(-300))
  assert.deepEqual(done[0].warnings, [{code:'GLOBAL_WRITE_FAILED',stage:'settings',turnId:done[0].nodeId,retryable:false}])
  assert.equal(done[0].chat.path.at(-1).globalWriteFailed, true)
  assert.deepEqual((await app.store.getSettings()).globalVars, { other:1, mode:'hard' })
  const warning = (await app.diagnostics.activity()).find(item => item.detail?.includes('GLOBAL_WRITE_FAILED'))
  assert.match(warning.detail, /GLOBAL_CONFLICT/)
  assert.ok(events.some(item => item.type === 'choosing'))
  assert.equal(calls(), 2)
})
