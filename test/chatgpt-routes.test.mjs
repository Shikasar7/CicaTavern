// ChatGPT 会员 in the app (server/http.mjs, origin.mjs): signing in from the page, whole turns over the made-up OpenAI
// (chatgpt-fake.mjs), who may use the plan (the four switches), and where its sign-in must never turn up.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { access, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { startFakeChatgpt } from './chatgpt-fake.mjs'
import { currentOrigin, runWithOrigin } from '../server/origin.mjs'
import { normalizeProvider, providerChoices, resolveRef } from '../server/providers.mjs'
import { redact, savedSecrets } from '../server/diagnostics.mjs'
import { createItems } from '../server/sync/items.mjs'
import { openZipFile } from '../server/backup-zip.mjs'

const SOL = 'chatgpt-plan/gpt-6.2-sol'
const UPDATE = '<UpdateVariable>\n<JSONPatch>[{"op":"replace","path":"/体力","value":80}]</JSONPatch>\n</UpdateVariable>'
const CHOICES = '<choices>\nA. 跟上去\nB. 叫住她\nC. 留在原地\nD. 回头看一眼\n</choices>'
const until = async (what, ready) => {
  for (let n = 0; n < 200; n++) {
    const value = await ready()
    if (value) return value
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  assert.fail(`never came: ${what}`)
}

/** The app on a folder of its own. `as('192.168.1.8', work)`: `work` as if it came from that address. */
async function tavern(t, { edition = 'release', settings = {}, fake = null } = {}) {
  fake ??= await startFakeChatgpt({ words: 0 })
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-chatgpt-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition, chatgpt: { endpoints: fake.endpoints } })
  const server = await app.listen({ port: 0 })
  let from = null
  server.prependListener('request', req => {
    if (from) Object.defineProperty(req.socket, 'remoteAddress', { value: from, configurable: true })
    else delete req.socket.remoteAddress
  })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await fake.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ subscription: 'off', autoFillChoices: false, privacyNotice: 1, ...settings })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (pathname, method = 'GET', body) => fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const call = async (pathname, method, body) => {
    const res = await send(pathname, method, body)
    return { status: res.status, body: await res.json() }
  }
  const events = async (pathname, body) => (await (await send(pathname, 'POST', body)).text()).split('\n\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  const as = async (address, work) => {
    from = address
    try {
      return await work()
    } finally {
      from = null
    }
  }
  /** The whole way in: the page asks for the address, the browser goes there and is sent back. */
  const signIn = async () => {
    const { body } = await call('/api/chatgpt/login', 'POST', {})
    await (await fetch(body.url)).text()
    return until('the sign-in', async () => {
      const { body: view } = await call('/api/chatgpt')
      return view.state === 'ready' && view
    })
  }
  const importCard = async (extensions = {}, entries = []) => (await call('/api/cards/import', 'POST', { filename: 'c.json', data: Buffer.from(JSON.stringify({
    spec: 'chara_card_v2', data: { name: '阿澄', description: '守着旧书店的人。'.repeat(200), first_mes: '雨还在下。', character_book: { entries }, extensions },
  })).toString('base64') })).body
  const chatWith = async card => (await call('/api/chats', 'POST', { cardId: card.id })).body
  const turn = async (chat, input = '我推开门。') => {
    const { body: now } = await call(`/api/chats/${chat.id}`)
    return events(`/api/chats/${chat.id}/turn`, { parentId: now.path.at(-1).id, input })
  }
  return { fake, root, app, server, send, call, events, as, signIn, importCard, chatWith, turn }
}

const MVU = [
  { id: 0, comment: '[InitVar]初始变量', content: '体力: 50', keys: [], constant: true, enabled: false },
  { id: 1, comment: '[mvu_update]变量输出格式', content: '每次回复结尾输出 <UpdateVariable><JSONPatch>…</JSONPatch></UpdateVariable>。', keys: [], constant: true, enabled: true },
]
const said = events => events.find(event => event.type === 'done')?.chat.path.at(-1)
const refusal = events => events.find(event => event.type === 'error')

test('origin: the player here by default; a patch goes over what is around it and follows the work it starts', async () => {
  assert.deepEqual(currentOrigin(), { kind: 'user', remote: false })
  const seen = await runWithOrigin({ remote: true }, () => runWithOrigin({ kind: 'background' }, async () => {
    await new Promise(resolve => setTimeout(resolve, 5))
    return currentOrigin()
  }))
  assert.deepEqual(seen, { kind: 'background', remote: true })
  assert.deepEqual(currentOrigin(), { kind: 'user', remote: false })
})

test('routes: signed in from this computer only; the models, their context and the mark come with it', async t => {
  const { fake, app, call, as, signIn } = await tavern(t)
  const { body: out } = await call('/api/chatgpt')
  assert.deepEqual(out, { available: true, local: true, state: 'out', email: '', error: null, models: [], background: false, others: false, scripts: false, noticed: false })
  assert.deepEqual([fake.seen.token.length, fake.seen.models, fake.seen.upgrades.length], [0, 0, 0], 'nothing went out before anybody asked')

  // Another device: may look, and no more.
  await as('192.168.1.8', async () => {
    const { status, body } = await call('/api/chatgpt')
    assert.deepEqual([status, body.available, body.local, body.state], [200, true, false, 'out'])
    assert.ok(!('email' in body) && !('error' in body))
    for (const [method, at] of [['POST', '/login'], ['POST', '/cancel'], ['POST', '/logout'], ['POST', '/models'], ['PUT', '']]) assert.equal((await call(`/api/chatgpt${at}`, method, { others: true })).status, 403, at)
  })
  assert.equal((await call('/api/chatgpt')).body.others, false)

  const started = (await call('/api/chatgpt/login', 'POST', {})).body
  assert.equal(started.state, 'waiting')
  assert.ok(started.url.startsWith(fake.endpoints.authorize))
  assert.equal((await call('/api/chatgpt/cancel', 'POST', {})).body.state, 'out')

  const view = await signIn()
  assert.equal(view.email, 'player@example.test')
  assert.deepEqual(view.models.map(model => model.id), ['gpt-6.3-astra', 'gpt-6.2-sol'])
  await as('192.168.1.8', async () => assert.ok(!('email' in (await call('/api/chatgpt')).body)))
  const { choices } = (await call('/api/models')).body
  const sol = choices.find(choice => choice.id === SOL)
  assert.deepEqual([sol.plan, sol.group, sol.search, sol.pictures, sol.context.window], [true, 'ChatGPT 会员', null, undefined, 500000])
  assert.deepEqual((await call('/api/providers')).body.providers, [], 'not one of those set up by hand')
  assert.equal((await app.store.getModelContext())['chatgpt-plan/gpt-6.3-astra'], 272000)

  // The list again; one that fails says so and the old one stays.
  fake.mode = 'models_down'
  assert.ok((await call('/api/chatgpt/models', 'POST', {})).status >= 500)
  const failed = (await call('/api/chatgpt')).body
  assert.equal(failed.models.length, 2)
  assert.equal(failed.error.code, 'models')
  fake.mode = ''
  assert.equal((await call('/api/chatgpt/models', 'POST', {})).body.error, null)

  const changed = (await call('/api/chatgpt', 'PUT', { background: true, noticed: true, state: 'x' })).body
  assert.deepEqual([changed.background, changed.others, changed.scripts, changed.noticed, changed.state], [true, false, false, true, 'ready'])
})

test('two turns read the cache on one connection; signed out, the chat is told so and nothing is sent', async t => {
  const { fake, call, signIn, importCard, chatWith, turn } = await tavern(t, { settings: { model: SOL } })
  await signIn()
  const chat = await chatWith(await importCard())
  const first = said(await turn(chat))
  assert.match(first.text, /阿澄把铜钥匙推了过来/)
  assert.equal(first.usage.cacheRead, 0)
  const second = said(await turn(chat, '我接过钥匙。'))
  assert.ok(second.usage.cacheRead > 0, 'the second turn read what the first one wrote')
  assert.equal(fake.seen.upgrades.length, 1)
  const body = fake.seen.requests.at(-1)
  assert.equal(body.store, false)
  assert.equal(body.input[0].role, 'developer')
  for (const key of ['temperature', 'top_p', 'max_output_tokens', 'instructions', 'user', 'metadata', 'prompt_cache_key']) assert.ok(!(key in body), key)

  const { body: out } = await call('/api/chatgpt/logout', 'POST', {})
  assert.deepEqual([out.revoked, out.state, out.models], [true, 'out', []])
  const asked = fake.seen.requests.length
  const error = refusal(await turn(chat, '还在吗？'))
  assert.match(error.message, /还没登录 ChatGPT/)
  assert.doesNotMatch(error.message, /已经删除/)
  assert.equal(fake.seen.requests.length, asked)
})

test('the phone app has none of it', async t => {
  const { root, app, call } = await tavern(t, { edition: 'android' })
  assert.equal(app.features.chatgptLogin, false)
  for (const [method, at] of [['GET', ''], ['PUT', ''], ['POST', '/login'], ['POST', '/logout']]) assert.equal((await call(`/api/chatgpt${at}`, method, method === 'GET' ? undefined : {})).status, 404, at)
  assert.deepEqual((await readdir(root)).filter(name => name.startsWith('chatgpt')), [])
})

test('from another device: only with its switch on; the connections go with the server', async t => {
  const { fake, server, call, as, signIn, importCard, chatWith, turn } = await tavern(t, { settings: { model: SOL } })
  await signIn()
  const chat = await chatWith(await importCard())
  const error = await as('192.168.1.8', async () => refusal(await turn(chat)))
  assert.equal(error.status, 403)
  assert.equal(fake.seen.requests.length, 0)
  await call('/api/chatgpt', 'PUT', { others: true })
  assert.ok(await as('192.168.1.8', async () => said(await turn(chat))))
  assert.equal(fake.seen.requests.length, 1)
  assert.equal(fake.sockets.size, 1)
  server.close()
  server.closeAllConnections()
  await until('the connection to close', () => fake.sockets.size === 0)
})

test('自动补写: with the background switch off it is left out without a word, by hand it works; on, it is done', async t => {
  const { fake, app, call, signIn, importCard, chatWith, turn } = await tavern(t, { settings: { model: SOL, autoFillChoices: true } })
  fake.reply(body => {
    const asked = JSON.stringify(body.input.at(-1))
    return /漏写/.test(asked) ? UPDATE : /暂停扮演/.test(asked) ? CHOICES : '她点点头。'
  })
  await signIn()
  const chat = await chatWith(await importCard({}, MVU))
  const quiet = await turn(chat)
  assert.ok(!quiet.some(event => ['filling', 'choosing'].includes(event.type)))
  assert.equal(fake.seen.requests.length, 1)
  assert.ok(!(await app.diagnostics.activity()).some(entry => /没成功/.test(entry.detail ?? '')), 'nothing went wrong')

  const node = said(quiet)
  assert.equal((await call(`/api/chats/${chat.id}/nodes/${node.id}/fill-update`, 'POST', {})).body.path.at(-1).state.体力, 80)

  await call('/api/chatgpt', 'PUT', { background: true })
  const done = await turn(chat, '走吧。')
  assert.ok(done.some(event => event.type === 'filling') && done.some(event => event.type === 'choosing'))
  assert.equal(said(done).state.体力, 80)
  assert.equal(said(done).rewroteChoices.auto, true)
})

/** Another provider beside the plan: a chat-completions server that says `answer`; `asked` counts. */
async function otherProvider(t, app, answer) {
  const at = { asked: 0 }
  const server = http.createServer((req, res) => {
    req.resume().on('end', () => {
      at.asked++
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: answer }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  await app.store.saveProviders([normalizeProvider({ id: 'other', name: '别家', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'k', models: ['m1'] })])
  return at
}

test('自动补写 with a helper of another provider: the helper does it, the plan is not asked', async t => {
  const { fake, app, call, signIn, importCard, chatWith, turn } = await tavern(t, { settings: { model: SOL } })
  const other = await otherProvider(t, app, UPDATE)
  await signIn()
  await call('/api/media/settings', 'PUT', { helperModel: 'other/m1' })
  fake.reply(() => '她点点头。')
  const chat = await chatWith(await importCard({}, MVU))
  assert.equal(said(await turn(chat)).state.体力, 80)
  assert.deepEqual([other.asked, fake.seen.requests.length], [1, 1])
})

test('a chat moved off the plan is not sent there any more, by a card, a phone or 压缩上下文', async t => {
  const { fake, app, call, events, as, signIn, importCard, chatWith, turn } = await tavern(t, { settings: { model: SOL, autoFillUpdate: false } })
  const other = await otherProvider(t, app, `<剧情存档>\n别家写的。${'阿澄把铜钥匙推了过来，雨还在下。'.repeat(60)}\n</剧情存档>`)
  await signIn()
  const chat = await chatWith(await importCard())
  for (let n = 0; n < 8; n++) await turn(chat, `第 ${n + 1} 天。`)
  const before = fake.seen.requests.length
  assert.equal((await call(`/api/chats/${chat.id}`, 'PUT', { model: 'other/m1' })).status, 200)
  assert.match((await events(`/api/chats/${chat.id}/frame-generate`, { config: { user_input: '说点什么' } })).find(event => event.type === 'done').text, /别家写的/)
  assert.equal((await as('192.168.1.8', () => call(`/api/chats/${chat.id}/compact`, 'POST', {}))).status, 200)
  assert.equal(other.asked, 2)
  assert.equal(fake.seen.requests.length, before)
})

test('opened by its own LAN address, this computer is still this computer; the plan line is not for a device kept out', async t => {
  const { server, call, as, signIn } = await tavern(t)
  await signIn()
  const marked = async () => (await call('/api/models')).body.choices.find(choice => choice.id === SOL).plan === true
  assert.equal(await marked(), true)
  assert.equal(await as('192.168.1.8', marked), false)
  server.prependListener('request', req => Object.defineProperty(req.socket, 'localAddress', { value: '192.168.1.8', configurable: true }))
  assert.equal((await as('192.168.1.8', () => call('/api/chatgpt'))).body.local, true)
})

test('a relay that was given the plan\'s id before there was one keeps its automatic jobs', async t => {
  const { app } = await tavern(t)
  await app.store.saveProviders([{ ...normalizeProvider({ name: '中转', api: 'openai-completions', baseURL: 'https://relay.example.com/v1', apiKey: 'k', models: ['m'] }), id: 'chatgpt-plan' }])
  await app.store.saveSettings({ model: 'chatgpt-plan/m' })
  assert.equal(await app.engine.mayFillUnasked({}, {}), true)
})

test('边玩边整理: left out with the switch off, no error kept; by hand it is the player asking', async t => {
  const { fake, app, call, signIn, importCard, chatWith, turn } = await tavern(t, { settings: { model: SOL, memory: { enabled: true, tidy: { enabled: true, every: 5, model: 'chat' }, budget: 1500 } } })
  await signIn()
  const chat = await chatWith(await importCard())
  let last
  for (let n = 0; n < 5; n++) last = said(await turn(chat, `第 ${n + 1} 天。`))
  const settled = () => until('the tidy to end', () => !app.engine.isTidying(chat.id))
  await settled()
  assert.equal(await runWithOrigin({ kind: 'background' }, () => app.engine.tidyMemory(chat.id, last.id)), false)
  assert.equal(app.engine.tidyError(chat.id), null)
  assert.equal(fake.seen.requests.length, 5)
  // Asked for by hand: it goes out (the made-up model writes no entries, which is another matter).
  await call(`/api/chats/${chat.id}/memory/tidy`, 'POST', {})
  assert.ok(fake.seen.requests.length > 5)
  await settled()
  const before = fake.seen.requests.length
  await call('/api/chatgpt', 'PUT', { background: true })
  await turn(chat, '第 6 天。')
  await until('the tidy after the turn', () => fake.seen.requests.length > before + 1)
})

test('what the page asks by itself is refused with the switch off, the same asked for is not', async t => {
  const { fake, app, call, signIn, importCard, chatWith, turn } = await tavern(t, { settings: { model: SOL } })
  await signIn()
  const chat = await chatWith(await importCard())
  const node = said(await turn(chat))
  await call('/api/media/settings', 'PUT', { helperModel: SOL, promptSource: 'chat' })
  fake.reply(() => 'a rainy bookshop, a woman holding out a brass key')
  const prompt = `/api/chats/${chat.id}/nodes/${node.id}/image-prompt`
  const sent = () => fake.seen.requests.length
  const before = sent()
  assert.equal((await call(prompt, 'POST', { reply: node.text, auto: true })).status, 403)
  assert.equal((await call(prompt, 'POST', { reply: node.text, auto: true })).body.code, 'chatgpt_not_allowed')
  assert.equal((await call('/api/vn/expressions', 'POST', { lines: [{ speaker: '阿澄', text: '拿着。' }] })).status, 403)
  assert.equal((await call(`/api/chats/${chat.id}/game/foes`, 'POST', { names: ['野狗'] })).status, 403)
  assert.equal((await call(`/api/cards/${chat.cardId}/scenes/draw`, 'POST', { place: '旧书店', auto: true })).status, 403)
  await call(`/api/cards/${chat.cardId}/game`, 'PUT', { level: 'full' })
  assert.equal((await call(`/api/chats/${chat.id}/game/start`, 'POST', { action: 'read', auto: true })).status, 403)
  assert.equal((await call(`/api/chats/${chat.id}/game/things`, 'POST', { things: [{ name: '铜钥匙' }] })).status, 403)
  assert.equal(sent(), before)
  assert.deepEqual(await app.diagnostics.list(), [], 'a switch left off is no error for the log')
  assert.equal((await call(prompt, 'POST', { reply: node.text })).status, 200)
  assert.equal(sent(), before + 1)
  await call('/api/chatgpt', 'PUT', { background: true })
  assert.equal((await call(prompt, 'POST', { reply: node.text, auto: true })).status, 200)
})

test("a card's own calls to the model: refused with the scripts switch off, its page's and its script's; on, they go", async t => {
  const { fake, call, events, signIn, importCard, chatWith, turn } = await tavern(t, { settings: { model: SOL, autoFillUpdate: false } })
  await signIn()
  const content = `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, async variables => {
  try { variables.stat_data.总结 = await generate({ user_input: '用一句话总结' }) } catch (error) { variables.stat_data.总结错误 = error.message }
})`
  const card = await importCard({ tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '总结', id: 's', content, info: '', button: { enabled: true, buttons: [] } }] } })
  await call(`/api/cards/${card.id}/script-permissions`, 'PUT', { model: true })
  const chat = await chatWith(card)
  fake.reply(() => `她点点头。\n${UPDATE}`)
  const refused = said(await turn(chat))
  assert.equal(refused.state.总结, undefined)
  assert.ok(refused.state.总结错误)
  assert.equal(fake.seen.requests.length, 1, 'the turn itself is the player\'s')
  const frame = () => events(`/api/chats/${chat.id}/frame-generate`, { config: { user_input: '说点什么' } })
  assert.equal(refusal(await frame()).status, 403)
  assert.equal(fake.seen.requests.length, 1)

  await call('/api/chatgpt', 'PUT', { scripts: true })
  assert.match(said(await turn(chat, '再来。')).state.总结, /她点点头/)
  assert.match((await frame()).find(event => event.type === 'done').text, /她点点头/)
})

test('读小说: each chapter goes out as who asked for it, whatever the queue was started by', async t => {
  const { fake, call, as, signIn } = await tavern(t, { settings: { model: SOL }, fake: await startFakeChatgpt({ words: 5 }) })
  await signIn()
  fake.reply(() => JSON.stringify({ lines: [], places: [], cast: [], cg: null }))
  const chapter = n => `第${n}章 雨\n\n${'雨落在瓦上，阿澄没有说话。\n\n'.repeat(12)}`
  const { body: made } = await call('/api/novel-vn', 'POST', { name: '雨城.txt', text: [1, 2, 3, 4, 5, 6].map(chapter).join('\n'), model: SOL })
  const states = async () => (await call(`/api/novel-vn/${made.cardId}`)).body.book.chapters
  await until('the import to be tried', async () => !(await call(`/api/novel-vn/${made.cardId}`)).body.book.job)
  const asked = fake.seen.requests.length
  assert.ok(asked > 0, 'the import is the player asking')
  await call(`/api/novel-vn/${made.cardId}/open`, 'POST', { chapter: 4 })
  await until('the chapter after the one opened', async () => (await states())[5].state === 'failed')
  assert.equal((await states())[4].state, 'done', 'opened by the player')
  assert.match((await states())[5].error, /会员/)
  assert.equal(fake.seen.requests.length, asked + 1, 'the one after it goes by the background switch')
  // Asked for by hand here, and one more from another device while those are under way: it waits in their queue.
  await call(`/api/novel-vn/${made.cardId}/mark`, 'POST', { from: 3, to: 5 })
  await as('192.168.1.8', () => call(`/api/novel-vn/${made.cardId}/mark`, 'POST', { from: 6, to: 6 }))
  await until('the queue to end', async () => !(await call(`/api/novel-vn/${made.cardId}`)).body.book.job)
  assert.deepEqual((await states()).slice(2).map(one => one.state), ['done', 'done', 'done', 'failed'])
})

test('the sign-in is in no backup, provider export, synced item or error report', async t => {
  const { fake, root, app, send, call, signIn } = await tavern(t, { settings: { model: SOL } })
  await signIn()
  await call('/api/chatgpt', 'PUT', { background: true })
  const kept = JSON.parse(await readFile(path.join(root, 'chatgpt-login.json'), 'utf8'))
  const secrets = [fake.valid.access, fake.valid.refresh, kept.id_token]
  assert.ok(secrets.every(secret => typeof secret === 'string' && JSON.stringify(kept).includes(secret)))
  const clean = (text, where) => {
    for (const secret of secrets) assert.ok(!text.includes(secret), where)
    assert.ok(!text.includes('chatgpt-login'), where)
  }

  const { body: exported } = await call('/api/providers/export', 'POST', {})
  assert.deepEqual(exported.archive.providers, [])
  clean(JSON.stringify(exported), 'the provider export')

  const { body: link } = await call('/api/backup/export', 'POST', { include: ['cards', 'chats', 'history', 'books', 'presets', 'settings', 'providers', 'keys', 'usage'] })
  const file = path.join(root, 'export.zip')
  await writeFile(file, Buffer.from(await (await send(link.path)).arrayBuffer()))
  const zip = await openZipFile(file)
  assert.ok(zip.entries.length > 1)
  for (const entry of zip.entries) {
    assert.doesNotMatch(entry.name, /chatgpt/)
    clean((await zip.read(entry)).toString('utf8'), entry.name)
  }
  await zip.close()

  const items = createItems(app.store, { root: path.join(root, 'sync') })
  const opts = { kinds: new Set(['cards', 'chats', 'books', 'presets', 'lists', 'settings', 'providers', 'keys', 'history']) }
  const listed = await items.list(opts)
  assert.ok(listed.items.size > 0)
  clean(JSON.stringify([...listed.items, ...listed.skip]), 'the synced items')
  clean(JSON.stringify(await items.readDoc('providers', opts)), 'the synced providers')
  assert.doesNotMatch(JSON.stringify(await items.readDoc('providers', opts)), /chatgpt-plan/)

  // Even a token some error quoted is taken out of the report.
  await app.diagnostics.record({ source: 'request', what: 'x', status: 500, message: `Bearer ${secrets[0]} and ${secrets[1]} and ${secrets[2]}` })
  const { text } = await app.diagnostics.report({})
  clean(text, 'the report')
  clean(redact(secrets.join(' '), await savedSecrets(root)), 'what is redacted')
  assert.doesNotMatch(await readFile(path.join(root, 'logs', 'activity.jsonl'), 'utf8'), /code_challenge|id_token_hint/)
  await access(path.join(root, 'chatgpt-plan.json'))
})

test('the plan\'s id is not for the player\'s own providers', () => {
  const own = normalizeProvider({ name: 'ChatGPT Plan', api: 'openai-completions', baseURL: 'https://relay.example.com/v1', apiKey: 'k', models: ['m'] })
  assert.equal(own.id, 'chatgpt-plan-2')
  assert.equal(providerChoices([own])[0].plan, undefined)
  assert.throws(() => resolveRef('gone/m', []), /已经删除/)
})
