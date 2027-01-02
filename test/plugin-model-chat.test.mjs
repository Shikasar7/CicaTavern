// CicaTavern.model, .chat and the writing half of .memory (plans/84; server/plugin-api.mjs, web/frame-api.js), in the app
// itself: a plugin that rewrites the latest reply with the model the player picked, as one was handed in to do.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath, memoryView } from '../server/chats.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { PLUGIN_FORMAT, pluginNeedsApp, scanPlugin } from '../server/plugins.mjs'
import { addVersion, chatMessages, modelPlaces, writeEntry } from '../server/plugin-api.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const END = '</' + 'script>'
const ASK = `<body><button id="go">按</button><script>
window.addEventListener('message', async event => {
  if (!event.data?.run) return
  const said = { seen: [] }
  try { said.value = await (new Function('said', 'return (async () => {' + event.data.run + '})()'))(said) } catch (error) { said.code = error.code; said.error = error.message }
  parent.postMessage({ ran: event.data.n, said }, '*')
})
${END}</body>`
// What the panel is told to run is not in its file: the abilities are named here, as an author's code has them.
const USES = 'CicaTavern.model.list; CicaTavern.chat.info; CicaTavern.chat.messages; CicaTavern.chat.addVersion; CicaTavern.memory.add'
const plugin = { format: PLUGIN_FORMAT, version: 1, name: '重写', about: '', scripts: [], pages: { panel: { title: '重写', html: ASK.replace('<script>', `<script>/* */ if (0) { ${USES}; generate('') }\n`) } } }

async function start(t) {
  const asked = []
  let gate = null
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const request = JSON.parse(body)
    const words = request.messages.map(one => (typeof one.content === 'string' ? one.content : one.content.map(part => part.text ?? '').join('')))
    asked.push({ model: request.model, max: request.max_tokens ?? request.max_completion_tokens, words })
    if (words.at(-1) === '拒绝上限') {
      res.writeHead(400, { 'content-type':'application/json' })
      return res.end(JSON.stringify({ error:{ message:'max_tokens exceeds maximum 500 tokens' } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = content => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
    send('她推开')
    if (gate && words.at(-1).includes('慢')) await gate
    await new Promise(done => setTimeout(done, 80))
    send('门。')
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: words.at(-1).includes('截断') ? 'length' : 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 5 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(done => model.listen(0, '127.0.0.1', done))
  const root = await mkdtemp(path.join(tmpdir(), 'cica-model-chat-'))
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
  const provider = normalizeProvider({ name: '某家', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'main', label: '大模型' }, { id: 'small', label: '小模型' }, { id: 'third', label: '第三个' }] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/main`, subscription: 'off', memory: { enabled: true }, media: { helperModel: `${provider.id}/small` } })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。', extensions: {} } })
  const { id: chatId } = await send('/api/chats', { cardId: card.id })
  const chat = await app.store.getChat(chatId)
  const root_ = activePath(chat)[0]
  chat.nodes.u = { id: 'u', parent: root_.id, role: 'user', text: '敲门', sel: 'a', createdAt: '2026-12-24T00:00:00.000Z' }
  chat.nodes.a = { id: 'a', parent: 'u', role: 'assistant', text: '她慢慢地推开了门。', display: '她慢慢地推开了门。', sel: null, state: { 心情: '平' }, model: `${provider.id}/main`, api: { provider: provider.id, model: 'main' }, createdAt: '2026-12-24T00:00:01.000Z' }
  root_.sel = 'u'
  await app.store.saveChat(chat)
  const { id: pluginId } = await upload('/api/plugins/import', plugin)
  await send(`/api/plugins/${pluginId}`, { on: true }, 'PUT')
  page = await openPage(`${base}/?mute`, { width: 1280, height: 850 })
  await page.resize(1280, 850)
  await page.evaluate("window.asks = []; window.confirm = text => { asks.push(text); return true }; window.ran = {}; addEventListener('message', e => { if (e.data?.ran) ran[e.data.ran] = e.data.said }); 0")
  await page.click(`#card-list li[data-id="${card.id}"]`)
  const frame = `document.querySelector('iframe[data-card="plugin:${pluginId}"]')`
  await page.until(`!!${frame}`, 8000)
  await new Promise(done => setTimeout(done, 800))
  let n = 0
  const run = async (code, { wait = true } = {}) => {
    const own = ++n
    await page.evaluate(`${frame}.contentWindow.postMessage({ run: ${JSON.stringify(code)}, n: ${own} }, '*'); 0`)
    const done = async () => {
      await page.until(`!!ran[${own}]`, 9000)
      return JSON.parse(await page.evaluate(`JSON.stringify(ran[${own}])`))
    }
    return wait ? done() : { done }
  }
  return { app, provider, chatId, pluginId, page, run, asked, frame, send, hold: () => { let open; gate = new Promise(done => { open = done }); return () => { gate = null; open() } }, read: () => app.store.getChat(chatId) }
}

test('the file is seen to need 4.0.0 and to do what it does', () => {
  assert.deepEqual(new Set(scanPlugin(plugin).uses), new Set(['messages', 'model', 'system', 'history', 'memoryWrite', 'panel']))
  assert.equal(pluginNeedsApp(plugin).app, '4.0.0')
  const only = code => pluginNeedsApp({ ...plugin, pages: { panel: { html: `<script>${code}${END}` } } }).app
  assert.equal(only('CicaTavern.model.generate({ prompt: 1 })'), '4.0.0')
  assert.equal(only("CicaTavern.model.budget({})"), '4.1.0')
  assert.equal(only("CicaTavern.model.quota()"), '4.1.0')
  assert.equal(only("CicaTavern?.model?.generate({ prompt:make('x'), queue:true })"), '4.1.0')
  assert.equal(only("CicaTavern.model['generate']({prompt:'one', 'queue':yes})"), '4.1.0')
  assert.equal(only("CicaTavern.model.generate({prompt:'one'}); other({queue:true})"), '4.0.0')
  assert.equal(only("CicaTavern?.chat?.['addVersion']('x')"), '4.0.0')
  assert.notEqual(only('generate({ user_input: 1 })'), '4.0.0')
})

test('first grant still saving: 13 batches cross the minute in order, no early dispatch or second question', { skip:!browserPath() }, async t => {
  const { page, run, asked } = await start(t)
  // Hold the first grant's PUT through completion of the two already sent calls.
  // Jump the monotonic clock near each expiry; timers and the bridge are real.
  await page.evaluate(`window.ms = 0; performance.now = () => ms
    const fetch0 = window.fetch
    const grant = new Promise(resolve => { window.saveGrant = resolve })
    window.lookups = 0
    window.fetch = async (url, init) => {
      if (String(url).endsWith('/global-scripts/permissions')) await grant
      const reply = await fetch0(url, init)
      if (String(url).endsWith('/frame-api') && JSON.parse(init.body).what === 'queueTarget') lookups++
      return reply
    }; 0`)
  const result = await run(`
    if ((await CicaTavern.model.quota()).remaining !== 10) throw Error('initial quota')
    window.finished = []
    window.all = Promise.all(Array.from({length:13}, (_,i) => CicaTavern.model.generate({
      id:'batch'+i, model:'helper', context:'none', prompt:'sample'+i, queue:true
    }).then(() => finished.push(i), e => finished.push(e.code))))
    await CicaTavern.model.generate({prompt:'canceled', id:'gone', queue:true}).catch(e => e.code)
  `, {wait:false})
  await page.until('lookups === 12', 5000)
  assert.equal((await run("return CicaTavern.model.stop('gone')")).value, 1)
  await result.done()
  const settled = n => run('while (finished.length < ' + n + ') await new Promise(r=>setTimeout(r,10)); return CicaTavern.model.quota()')
  const first = (await settled(2)).value
  assert.equal(first.queued, 11)
  assert.equal(first.inFlight, 0)
  assert.equal(asked.length, 2)
  await page.evaluate('ms = 59900; saveGrant(); 0')
  const tenth = (await settled(10)).value
  assert.equal(tenth.queued, 3)
  assert.equal(tenth.remaining, 0)
  assert.equal(tenth.resetInMs, 100)
  assert.equal((await run("return CicaTavern.model.generate({prompt:'no wait'})")).code, 'too-many')
  assert.equal(asked.length, 10)
  await page.evaluate('ms = 119800')
  const twelfth = (await settled(12)).value
  assert.equal(twelfth.queued, 1)
  await page.evaluate('ms = 119900')
  const last = (await settled(13)).value
  assert.equal(last.queued + last.inFlight, 0)
  assert.equal(last.remaining, 7)
  assert.equal(asked.length, 13)
  assert.deepEqual(asked.map(item => item.words.at(-1)).sort(), Array.from({length:13}, (_,i) => 'sample'+i).sort())
  assert.equal(await page.evaluate('asks.length'), 1)
})

test('page queue: quota is read-only, stop and AbortSignal remove only waiters, release drains FIFO', { skip:!browserPath() }, async t => {
  const { page, run, asked, hold } = await start(t)
  const quota = async () => (await run('return CicaTavern.model.quota()')).value
  assert.deepEqual(await quota(), { limit:10, windowMs:60000, concurrency:2, remaining:10, inFlight:0, queued:0, resetInMs:0, nextInMs:0, queueSupported:true })
  assert.equal(await page.evaluate('asks.length'), 0)
  assert.equal(asked.length, 0)
  const open = hold()
  t.after(open)
  const batch = await run(`
    window.abortCall = new AbortController()
    const ask = id => CicaTavern.model.generate({
      prompt:id, id, context:'none', queue:true,
      signal:id==='cancel' ? abortCall.signal : undefined,
    }).then(r => r.text, e => e.code)
    window.batch = Promise.all(['慢1','慢2','cancel','stop','third','fourth'].map(ask))
    return CicaTavern.model.quota()
  `)
  assert.equal(batch.value.inFlight, 2)
  assert.equal(batch.value.queued, 4)
  assert.equal(batch.value.nextInMs, null)
  assert.equal(batch.value.remaining, 8)
  assert.equal((await run("return CicaTavern.model.generate({prompt:'fail fast'})")).code, 'busy')
  assert.equal((await run("return CicaTavern.model.generate({prompt:'bad id', id:'third', queue:true})")).code, 'invalid')
  assert.equal((await run("abortCall.abort(); return CicaTavern.model.stop('stop')")).value, 1)
  assert.equal((await quota()).queued, 2)
  assert.equal((await run("return CicaTavern.model.stop('慢1')")).value, 1)
  const tail = await run('return batch', {wait:false})
  open()
  assert.deepEqual((await tail.done()).value, ['stopped','她推开门。','stopped','stopped','她推开门。','她推开门。'])
  assert.deepEqual(asked.map(item => item.words.at(-1)).filter(text => !text.startsWith('慢')).sort(), ['fourth','third'])
  const after = await quota()
  assert.equal(after.remaining, 6)
  assert.equal(after.queued + after.inFlight, 0)
  assert.ok(after.resetInMs > 0 && after.resetInMs <= 60000)
  assert.equal(after.nextInMs, 0)
  assert.equal(await page.evaluate('asks.length'), 1)
})

for (const reason of ['branch', 'permission', 'stop-all']) {
  test('waiting plugin prompt is not sent after ' + reason, { skip:!browserPath() }, async t => {
    const { run, asked, hold, app, read, pluginId, send } = await start(t)
    const open = hold()
    t.after(open)
    const result = await run(`
      window.result = Promise.all(['慢1','慢2','stale'].map(prompt =>
        CicaTavern.model.generate({prompt, queue:true, context:'none'}).then(r => 'done', e => e.code)))
      return CicaTavern.model.quota()
    `)
    assert.equal(result.value.queued, 1)
    if (reason === 'branch') {
      const chat = await read()
      addVersion(chat, '另一页切换到这个版本')
      await app.store.saveChat(chat)
    } else if (reason === 'permission') {
      await send('/api/global-scripts/permissions', {plugin:pluginId, kind:'generate', decision:'deny'}, 'PUT')
    } else {
      assert.equal((await run('return CicaTavern.model.stop()')).value, 3)
    }
    open()
    const outcomes = (await run('return result')).value
    if (reason === 'stop-all') assert.deepEqual(outcomes, ['stopped','stopped','stopped'])
    else assert.equal(outcomes.at(-1), reason === 'branch' ? 'chat-changed' : 'not-allowed')
    assert.ok(!asked.some(item => item.words.includes('stale')))
    const q = (await run('return CicaTavern.model.quota()')).value
    assert.equal(q.inFlight + q.queued, 0)
  })
}

test('closing the caller while resolving its queued target aborts the lookup and never sends it', { skip:!browserPath() }, async t => {
  const { run, page, asked, hold, frame } = await start(t)
  const open = hold()
  t.after(open)
  await page.evaluate(`
    const fetch0 = window.fetch
    window.signals = []
    window.sent = []
    const gate = new Promise(resolve => { window.releaseLookup = resolve })
    window.fetch = async (url, init) => {
      if (String(url).endsWith('/frame-generate')) {
        signals.push(init.signal)
        sent.push(JSON.parse(init.body).ask.prompt)
      }
      const response = await fetch0(url, init)
      if (String(url).endsWith('/frame-api') && JSON.parse(init.body).what === 'queueTarget') {
        signals.push(init.signal)
        await gate
      }
      return response
    }; 0`)
  const q = await run(`
    for (const prompt of ['慢1','慢2','never']) CicaTavern.model.generate({prompt, context:'none', queue:true}).catch(() => {})
    return CicaTavern.model.quota()
  `)
  assert.equal(q.value.queued, 1)
  await page.until('signals.length === 3')
  await page.evaluate(frame + '.remove()')
  await page.until('signals.every(signal => signal.aborted)')
  open()
  await page.evaluate('releaseLookup(); 0')
  assert.deepEqual(await page.evaluate('sent'), ['慢1','慢2'])
  assert.ok(asked.every(item => !item.words.includes('never')))
})

for (const model of ['helper', 'own', 'chat']) {
  test('queued ' + model + ' stays bound to its original target even when another page chooses a new one', { skip:!browserPath() }, async t => {
    const { app, page, provider, run, asked, hold, read, send, pluginId } = await start(t)
    const choose = name => send('/api/plugins/' + pluginId + '/model', {model:provider.id + '/' + name}, 'PUT')
    if (model === 'own') await choose('small')
    const open = hold()
    t.after(open)
    // Synchronise on the local read, not on a delay or the model's response.
    await page.evaluate(`window.captured = false; const fetch0 = window.fetch; window.fetch = async (url, init) => {
      const result = await fetch0(url, init)
      if (String(url).endsWith('/frame-api') && JSON.parse(init.body).what === 'queueTarget') window.captured = result.status
      return result
    }; 0`)
    const result = await run(`
      const ask = prompt => CicaTavern.model.generate({ prompt, model:'helper', context:'none' })
      window.blockers = Promise.all([ask('慢1'),ask('慢2')])
      window.waiter = CicaTavern.model.generate({ model:'${model}', context:'${model === 'chat' ? 'chat':'none'}', prompt:'old data', queue:true }).then(r => r.text, e => e.code)
      return CicaTavern.model.quota()
    `)
    assert.equal(result.value.queued, 1)
    await page.until('window.captured', 5000)
    assert.equal(await page.evaluate('window.captured'), 200)
    if (model === 'helper') {
      const settings = await app.store.getSettings()
      await app.store.saveSettings({...settings, media:{...settings.media, helperModel:provider.id+'/third'}})
    } else if (model === 'own') await choose('third')
    else {
      const chat = await read()
      const tip = activePath(chat).at(-1)
      tip.model = provider.id+'/third'
      tip.api.model = 'third'
      await app.store.saveChat(chat)
    }
    open()
    const reply = await run('await blockers; return waiter')
    assert.equal(reply.value, 'model-changed')
    assert.deepEqual(asked.map(x => x.model), ['small', 'small'])
    assert.equal((await run("return CicaTavern.model.generate({ prompt:'fresh', model:'" + model + "', context:'none' })")).value.model, '第三个')
  })
}

test('failed local selection read costs no slot, failed upstream call is not retried', { skip:!browserPath() }, async t => {
  const { page, run, asked, hold } = await start(t)
  const open = hold()
  t.after(open)
  await page.evaluate(`const fetch0 = window.fetch; window.fetch = (url, init) =>
    String(url).endsWith('/frame-api') && JSON.parse(init.body).what === 'queueTarget' ? Promise.resolve(new Response('{}')) : fetch0(url, init); 0`)
  assert.equal((await run(`
    const ask = prompt => CicaTavern.model.generate({ prompt, context:'none', queue:true })
    window.blockers = Promise.all([ask('慢1'), ask('慢2')])
    return ask('never')
  `)).code, 'failed')
  assert.equal((await run('return CicaTavern.model.quota()')).value.remaining, 8)
  open()
  await run('await blockers')
  assert.equal((await run("return CicaTavern.model.generate({prompt:'拒绝上限', context:'none', queue:true})")).code, 'failed')
  assert.equal(asked.length, 3)
  assert.equal(asked.at(-1).words.at(-1), '拒绝上限')
})

test('budget matches the actual output cap and does not call a model or disclose configuration', {skip:!browserPath()}, async t => {
  const { app, provider, run, asked, page } = await start(t)
  const estimate = async options => run('return CicaTavern.model.budget(' + JSON.stringify(options) + ')')
  assert.deepEqual((await estimate({})).value, { model:'chat', maxTokens:32000, upstreamMaxTokens:null })
  assert.equal((await estimate({model:'own'})).code,'no-model')
  assert.equal((await estimate({model:'helper',maxTokens:0})).code,'invalid')
  await app.store.saveProviders([{...provider,maxTokens:60000}])
  assert.deepEqual((await estimate({model:'helper'})).value, { model:'helper', maxTokens:60000, upstreamMaxTokens:null })
  assert.equal((await estimate({model:'helper',maxTokens:1000})).value.maxTokens,1000)
  assert.equal((await estimate({model:'helper',maxTokens:65536})).value.maxTokens,60000)
  assert.equal(await page.evaluate('asks.length'),0)
  assert.equal(asked.length,0)
  await run("return CicaTavern.model.generate({model:'helper',context:'none',prompt:'one'})")
  assert.equal(asked[0].max,60000)
  await app.store.saveProviders([{...provider,maxTokens:60000,extraBody:{max_tokens:8192}}])
  assert.equal((await estimate({model:'helper'})).value.maxTokens,8192)
})

test('a rewrite by the model the player picked, as a version beside the old one', { skip: browserPath() ? false : 'no Chrome or Edge on this machine' }, async t => {
  const { provider, page, run, asked, pluginId, read, hold, frame } = await start(t)
  assert.deepEqual((await run('return CicaTavern.model.list()')).value, [{ id: 'chat', label: '大模型', ready: true }, { id: 'helper', label: '小模型', ready: true }, { id: 'own', label: '', ready: false }])
  const info = (await run('return CicaTavern.chat.info()')).value
  assert.deepEqual([info.card, info.messages, info.turns, info.model], ['茶馆', 3, 1, '大模型'])

  // With the story by the helper; asked of the player once.
  const helped = await run("said.value = await CicaTavern.model.generate({ prompt: '重写', system: '你是编辑', model: 'helper', onText: text => said.seen.push(text) }); await new Promise(done => setTimeout(done, 50)); return said.value")
  assert.deepEqual(helped.value, { text: '她推开门。', model: '小模型', cut: false, usage: { input: 30, output: 5 } })
  assert.deepEqual([helped.seen[0], helped.seen.at(-1)], ['她推开', '她推开门。'], 'the whole text so far each time')
  assert.deepEqual([asked.at(-1).model, asked.at(-1).max], ['small', 32000], 'none asked for: room for a model that thinks')
  assert.ok(asked.at(-1).words.some(text => text.includes('她慢慢地推开了门')) && asked.at(-1).words.at(-1).endsWith('你是编辑\n\n重写'))
  // Only the words given, cut at the limit.
  const bare = await run("return CicaTavern.model.generate({ prompt: '截断', context: 'none', maxTokens: 100 })")
  assert.equal(bare.value.cut, true)
  assert.deepEqual([asked.at(-1).model, asked.at(-1).max, asked.at(-1).words], ['main', 100, ['截断']])
  assert.equal(await page.evaluate('asks.length'), 1)

  // One of its own: none picked is refused, not swapped; then the player picks, after a press in the plugin only.
  const calls = asked.length
  assert.equal((await run("return CicaTavern.model.generate({ prompt: 'x', model: 'own' })")).code, 'no-model')
  assert.equal((await run('return CicaTavern.model.pick()')).code, 'need-gesture')
  assert.equal(asked.length, calls)
  const at = JSON.parse(await page.evaluate(`(() => { const box = ${frame}.getBoundingClientRect(); return JSON.stringify([box.left + 20, box.top + 18]) })()`))
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
  const picking = await run('return CicaTavern.model.pick()', { wait: false })
  await page.until("!!document.querySelector('dialog.plugin-model[open] select')", 5000)
  await page.evaluate(`document.querySelector('dialog.plugin-model select').value = ${JSON.stringify(`${provider.id}/third`)}; 0`)
  await page.click('dialog.plugin-model .btn.primary')
  assert.deepEqual((await picking.done()).value, { label: '第三个' })
  assert.equal((await run("return CicaTavern.model.generate({ prompt: 'x', model: 'own', context: 'none' })")).value.model, '第三个')

  // Two at once, a third refused, stopped by the plugin.
  const open = hold()
  const first = await run("return CicaTavern.model.generate({ prompt: '慢', context: 'none', id: 'one' })", { wait: false })
  const second = await run("return CicaTavern.model.generate({ prompt: '慢', context: 'none', id: 'two' })", { wait: false })
  await new Promise(done => setTimeout(done, 300))
  assert.equal((await run("return CicaTavern.model.generate({ prompt: 'x', context: 'none' })")).code, 'busy')
  assert.equal((await run("return CicaTavern.model.stop('one')")).value, 1)
  assert.equal((await first.done()).code, 'stopped')
  open()
  assert.equal((await second.done()).value.text, '她推开门。')

  // The version: shown, its variables the old one's, the old one a swipe away; one meant for another reply is not written.
  const made = (await run("return CicaTavern.chat.addVersion('她推开门。', { nodeId: 'a' })")).value
  assert.equal(made.versions, 2)
  let chat = await read()
  assert.deepEqual([activePath(chat).at(-1).id, activePath(chat).at(-1).text, activePath(chat).at(-1).state], [made.nodeId, '她推开门。', { 心情: '平' }])
  await page.until("document.querySelector('#transcript').textContent.includes('她推开门。')", 5000)
  assert.equal((await run("return CicaTavern.chat.addVersion('又一版', { nodeId: 'a' })")).code, 'changed')
  assert.deepEqual((await run("return CicaTavern.chat.messages({ from: -1 })")).value.messages.map(one => [one.text, one.version, one.versions]), [['她推开门。', 1, 2]])
  await run("return CicaTavern.chat.showVersion('a')")
  assert.equal(activePath(await read()).at(-1).id, 'a')
  // Its text changed by setChatMessage and put back: the frame had heard of the change (it was skipped as no change).
  await run("await setChatMessage({ message: '改过的' }, 'latest')")
  assert.equal(activePath(await read()).at(-1).text, '改过的')
  await new Promise(done => setTimeout(done, 400))
  assert.equal((await run("return getChatMessages('-1')[0].message")).value, '改过的')
  await run("await setChatMessage({ message: '她慢慢地推开了门。' }, 'latest')")
  assert.equal(activePath(await read()).at(-1).text, '她慢慢地推开了门。')

  // The 记忆簿: written as the plugin's, undone by the player.
  const entry = (await run("return CicaTavern.memory.add({ kind: 'event', title: '敲门', text: '夜里有人敲门。', keys: ['门'] })")).value
  assert.equal((await run(`return CicaTavern.memory.update('${entry.id}', { text: '三更有人敲门。' })`)).value.title, '敲门')
  chat = await read()
  const view = memoryView(chat)
  assert.deepEqual(view.entries.map(one => [one.title, one.text, one.source, one.edited]), [['敲门', '三更有人敲门。', 'plugin', undefined]])
  assert.deepEqual([view.history[0].plugin, view.history[0].available], ['重写', true])
  assert.equal((await run("return CicaTavern.memory.update('none', { text: 'x' })")).code, 'not-found')

  // Kept for all chats, apart from this one's.
  await run("await CicaTavern.plugin.storage.write([['名册', '甲']], undefined, { scope: 'plugin' })")
  assert.deepEqual((await run('return CicaTavern.plugin.storage.read()')).value.entries, [])
  assert.deepEqual((await run("return CicaTavern.plugin.storage.read({ scope: 'plugin' })")).value.entries, [['名册', '甲']])
  assert.equal(pluginId.length > 0, true)
})

const story = () => ({ id: 'c', cardId: 'k', names: { user: '你', char: '她' }, nodes: {
  root: { id: 'root', parent: null, role: 'assistant', text: '开场', sel: 'u' },
  u: { id: 'u', parent: 'root', role: 'user', text: '问', sel: 'a' },
  a: { id: 'a', parent: 'u', role: 'assistant', text: '答', sel: null, state: { x: 1 }, usage: { output: 3 }, media: { images: [{ file: 'a.png' }] }, api: { model: 'm', truncated: true } },
} })

test('the model picked for a plugin stays when its choice is opened before the list is there, without it in the list, or cannot be read', { skip: browserPath() ? false : 'no Chrome or Edge on this machine' }, async t => {
  const { app, provider, pluginId, page, run, frame, send } = await start(t)
  const third = `${provider.id}/third`
  const url = `/api/plugins/${pluginId}/model`
  const kept = async () => (await app.store.getGlobalScripts()).pluginModels?.[pluginId] ?? null
  await send(url, { model: third }, 'PUT')
  // The page's requests: /api/models held or failing, the plugin's model slow or failing; what is written is counted.
  await page.evaluate(`window.puts = 0; window.how = {}; const real = window.fetch; window.fetch = async (to, options) => {
    if (to === '/api/models' && how.list) { if (how.list === 'fail') throw new Error('x'); await how.list }
    if (to === ${JSON.stringify(url)}) {
      if (options?.method === 'PUT') puts++
      else if (how.model === 'fail') throw new Error('x')
      else if (how.model) await new Promise(done => setTimeout(done, how.model))
    }
    return real(to, options)
  }; 0`)
  // The list as it is before the page has read it.
  const emptied = async how => {
    await page.evaluate(`window.emptied = false; import('/model-catalog.js').then(async one => { await one.loadCatalog(async () => ({ choices: [] }), true); ${how}; emptied = true }); 0`)
    await page.until('emptied', 5000)
  }
  const hold = "how.list = new Promise(done => { window.release = done })"
  const at = JSON.parse(await page.evaluate(`(() => { const box = ${frame}.getBoundingClientRect(); return JSON.stringify([box.left + 20, box.top + 18]) })()`))
  const ask = async () => {
    for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: at[0], y: at[1], button: 'left', clickCount: 1 })
    return run('return CicaTavern.model.pick()', { wait: false })
  }
  const open = async () => {
    const asked = await ask()
    await page.until("!!document.querySelector('dialog.plugin-model[open] select')", 5000)
    return asked
  }
  const shown = async () => JSON.parse(await page.evaluate("(() => { const select = document.querySelector('dialog.plugin-model select'); return JSON.stringify([select.value, select.selectedOptions[0]?.text]) })()"))
  const save = () => page.click('dialog.plugin-model .btn.primary')

  // Not read yet, and slow to say which was picked: shown all the same; saved unchanged, nothing is written.
  await emptied(`${hold}; how.model = 300`)
  let picking = await open()
  assert.equal((await shown())[0], third)
  await save()
  assert.deepEqual((await picking.done()).value, { label: '第三个' })
  assert.deepEqual([await kept(), await page.evaluate('puts')], [third, 0])

  // The list comes while it is open: its name is there, and what the player chose meanwhile stays chosen.
  picking = await open()
  await page.evaluate('release(); how = {}; 0')
  await page.until("document.querySelector('dialog.plugin-model select').options.length === 4", 5000)
  assert.deepEqual(await shown(), [third, '第三个'])
  await page.click('dialog.plugin-model .btn:not(.primary)')
  await picking.done()
  await emptied(hold)
  picking = await open()
  await page.evaluate("document.querySelector('dialog.plugin-model select').value = ''; release(); how = {}; 0")
  await page.until("document.querySelector('dialog.plugin-model select').options.length === 4", 5000)
  assert.equal((await shown())[0], '')
  // Taken back by the player: that is written.
  await save()
  assert.equal((await picking.done()).value, null)
  assert.deepEqual([await kept(), await page.evaluate('puts')], [null, 1])

  // One no longer in the list, and a list that cannot be read: said so, and kept.
  await send(url, { model: third }, 'PUT')
  await app.store.saveProviders([{ ...provider, models: provider.models.filter(one => one.id !== 'third') }])
  await emptied('0')
  picking = await open()
  await page.until("document.querySelector('dialog.plugin-model select').options.length === 4", 5000)
  assert.deepEqual(await shown(), [third, `${third}（不可用）`])
  await save()
  await picking.done()
  await emptied("how.list = 'fail'")
  picking = await open()
  await page.until("document.querySelector('dialog.plugin-model select').selectedOptions[0]?.text.includes('不可用')", 5000)
  await save()
  await picking.done()
  assert.deepEqual([await kept(), await page.evaluate('puts')], [third, 1])

  // Which one it has cannot be read: not opened, said so.
  await page.evaluate("how = { model: 'fail' }; 0")
  picking = await ask()
  await picking.done()
  assert.equal(await page.evaluate("!document.querySelector('dialog.plugin-model') && document.body.textContent.includes('没读到这个插件现在用的模型')"), true)
  assert.equal(await kept(), third)
})

test('addVersion: what is refused, and what the new one has', () => {
  const chat = story()
  const { nodeId } = addVersion(chat, ' 新的 ')
  const node = chat.nodes[nodeId]
  assert.deepEqual([node.text, node.state, node.usage, node.media, node.api.truncated], ['新的', { x: 1 }, { output: 3 }, undefined, undefined])
  assert.deepEqual(chat.nodes.a.media, { images: [{ file: 'a.png' }] })
  const code = (change, ...args) => {
    const other = story()
    change(other)
    try { addVersion(other, ...args); return null } catch (error) { return error.apiCode }
  }
  assert.equal(code(() => {}, '  '), 'invalid')
  assert.equal(code(c => { c.nodes.a.sdk = { sessionId: 's' } }, 'x'), 'subscription')
  assert.equal(code(c => { c.nodes.a.compaction = { summary: '' } }, 'x'), 'archived')
  assert.equal(code(c => { c.nodes.a.cut = true; c.nodes.b = { id: 'b', parent: 'a', role: 'user', text: 'x' } }, 'x'), 'folded')
  assert.equal(code(c => { c.nodes.u.sel = null; delete c.nodes.a }, 'x'), 'no-reply')
})

test('chatMessages pages the whole branch; the player\'s memories are not a plugin\'s to change; a place left empty stays so', () => {
  const chat = story()
  assert.deepEqual([chatMessages(chat, { limit: 2 }).next, chatMessages(chat, { from: 2 }).next], [2, null])
  assert.throws(() => chatMessages(chat, { from: 1.5 }), error => error.apiCode === 'invalid')
  chat.nodes.a.memory = { entries: [{ id: 'mine', kind: 'event', title: '我的', keys: [], text: '手写', edited: true }], turns: 1, blocked: [{ id: 'gone', title: '删过的' }] }
  const by = { plugin: 'P', history: [] }
  const refusedAs = run => { try { run(); return null } catch (error) { return error.apiCode } }
  assert.equal(refusedAs(() => writeEntry(chat, { op: 'update', id: 'mine', entry: { text: 'x' } }, by)), 'protected')
  assert.equal(refusedAs(() => writeEntry(chat, { op: 'remove', id: 'mine' }, by)), 'protected')
  assert.equal(refusedAs(() => writeEntry(chat, { op: 'add', entry: { kind: 'event', title: '删过的', text: 'x' } }, by)), 'protected')
  const { entry } = writeEntry(chat, { op: 'add', entry: { kind: 'event', title: '新的', text: 'x', edited: true, pinned: true } }, by)
  assert.deepEqual([entry.source, entry.edited, entry.pinned, entry.from], ['plugin', undefined, undefined, 1])
  writeEntry(chat, { op: 'remove', id: entry.id }, by)
  assert.deepEqual(memoryView(chat).blocked.map(one => one.title), ['删过的'], 'taken out by a plugin, it is not banned')
  const places = modelPlaces(chat, { settings: { model: 'claude', media: {} }, providers: [], own: 'gone/x' })
  assert.deepEqual(places, { chat: null, helper: null, own: null })
})
