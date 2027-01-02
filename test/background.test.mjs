// 插件的后台任务 (server/background.mjs, plans/91): CicaTavern.background.register in the server's real sandbox, in the app
// itself: turns sent as the page sends them, with no page open. The model and the network a task reaches are here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath, memoryView } from '../server/chats.mjs'
import { beginAt, createBackground, dueByTurns, placeOf } from '../server/background.mjs'
import { registersBackground, scriptKind } from '../server/helper-scripts.mjs'
import { cleanPluginFile, pluginNeedsApp, PLUGIN_FORMAT, scanPlugin } from '../server/plugins.mjs'
import { currentOrigin, runWithOrigin } from '../server/origin.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { scanPieces } from '../server/workshop/scan.mjs'
import { API_VERSION, SINCE_4_0_1 } from '../web/shared/plugin-api.js'

const later = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(what, ms = 15000) {
  for (const end = Date.now() + ms; ;) {
    const value = await what()
    if (value) return value
    if (Date.now() > end) throw new Error(`never came: ${what}`)
    await later(15)
  }
}
/** A script with one task: `body` is its run(ctx). */
const task = (options, body, id = 'digest') => `CicaTavern.background.register({ id: '${id}', ${options}, async run(ctx) { ${body} } })`
// What a run was told, kept in the plugin's own storage in the order they came.
const NOTE = "const { entries } = await CicaTavern.plugin.storage.read({ prefix: 'run' }); await CicaTavern.plugin.storage.write([['run' + String(entries.length).padStart(3, '0'), JSON.stringify(ctx)]]);"

// ─── The scan ───────────────────────────────────────────────────────────────

test('scan: a plugin calling CicaTavern.background.register has `background`, by the whole name only; it runs on the server alone and needs this app', async () => {
  for (const code of [task('everyTurns: 5', ''), 'CicaTavern?.background?.register?.(x)', "CicaTavern['background']['register'](x)", '`${CicaTavern.background.register(x)}`']) {
    assert.equal(registersBackground(code), true, code)
    assert.equal(scriptKind('x', code), 'background', code)
  }
  for (const code of ['CicaTavern.background', '// CicaTavern.background.register(x)', "'CicaTavern.background.register(x)'", '/CicaTavern.background.register(x)/', 'background.register(x)', "el.style.background = 'red'"]) assert.equal(registersBackground(code), false, code)
  // MVU's events in the same script: a task still.
  assert.equal(scriptKind('x', `${task('everyTurns: 1', '')}; eventOn('compacted', f)`), 'background')

  const code = task('everyTurns: 5', "await CicaTavern.chat.messages(); await fetch('https://api.example.test/x'); await CicaTavern.model.generate({}); await CicaTavern.memory.add({}); await CicaTavern.chat.addVersion('')")
  const file = scripts => cleanPluginFile({ format: PLUGIN_FORMAT, version: 1, name: '摘要', scripts: scripts.map((content, i) => ({ name: `s${i}`, content })) })
  const scan = scanPlugin(file([code]))
  assert.deepEqual(scan.uses, ['messages', 'model', 'net', 'system', 'background', 'history', 'memoryWrite'])
  assert.deepEqual([scan.server, scan.page, scan.hosts], [1, 0, ['api.example.test']])
  assert.equal(pluginNeedsApp(file([code])).app, SINCE_4_0_1)
  const piece = [{ where: 'script', name: 'x', code }]
  assert.ok(!scanPieces(piece).uses.includes('background') && !scanPieces(piece, { card: true }).uses.includes('background'), 'only a plugin\'s')

  // Beside request hooks in one script it is not registered: the check says so.
  const mixed = `${code}; CicaTavern.transport.register({})`
  assert.equal(scriptKind('x', mixed), 'transport')
  const found = async scripts => (await checkItemFile({ type: 'plugin', name: 'x.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '摘要', scripts: scripts.map((content, i) => ({ name: `s${i}`, content })) })) })).findings.filter(one => one.code === 'plugin-background-mixed')
  assert.equal((await found([mixed])).length, 1)
  assert.equal((await found([code, 'CicaTavern.transport.register({})'])).length, 0)
})

// ─── Whose turn it is ───────────────────────────────────────────────────────

test('every N turns: the first run comes, a story gone on from an earlier turn is counted from where it parts, a branch seen before goes on from its own point', () => {
  const every = everyTurns => ({ everyTurns })
  /** Plays turns `from`…`to` on a branch (the ids before `from` are another's): the turns a run began at, with what it was told was done. */
  const play = (mark, given, users, from, to, name) => {
    const ran = []
    for (let turn = from; turn <= to; turn++) {
      users = [...users.slice(0, turn - 1), `${name}${turn}`]
      const place = { node: `r${turn}`, turn, users }
      if (!dueByTurns(given, mark, place).due) continue
      ran.push([turn, beginAt(mark, place, 'turns')])
      mark.points.at(-1).done = true
    }
    return { ran, users }
  }
  const mark = { points: [] }
  // Put in at turn 300 of a long story: not at once, then every five.
  const long = play(mark, every(5), Array.from({ length: 299 }, (_, i) => `a${i + 1}`), 300, 340, 'a')
  assert.deepEqual(long.ran, [[304, 0], [309, 304], [314, 309], [319, 314], [324, 319], [329, 324], [334, 329], [339, 334]])
  // Back to turn 331 and on another way: 330–334 of the other branch are not this one's.
  const other = play(mark, every(5), long.users, 332, 340, 'b')
  assert.deepEqual(other.ran, [[334, 329], [339, 334]])
  // Back to turn 3, where nothing was noted: from there on.
  assert.deepEqual(play(mark, every(5), other.users, 4, 14, 'c').ran, [[8, 0], [13, 8]])
  assert.ok(mark.points.length <= 20)
  // On the first branch again: from its own.
  assert.deepEqual(play(mark, every(5), long.users, 341, 346, 'a').ran, [[344, 339]])

  // A reply generated again: not read again every five, but every one is, as not done yet.
  const users = ['u1', 'u2']
  const five = { points: [{ turn: 2, user: 'u2', done: true }] }
  assert.equal(dueByTurns(every(2), five, { node: 'x', turn: 2, users }).due, false)
  const one = { points: [{ turn: 1, user: 'u1', done: true }, { turn: 2, user: 'u2', done: true }] }
  assert.equal(dueByTurns(every(1), one, { node: 'x', turn: 2, users }).due, true)
  assert.equal(beginAt(one, { node: 'x', turn: 2, users }, 'turns'), 1)
  // The player's own 现在跑一次 at a turn already done: there is nothing new, and one that fails does not undo it.
  assert.equal(beginAt(five, { node: 'x', turn: 2, users }, 'manual'), 2)
  assert.deepEqual(five.points, [{ turn: 2, user: 'u2', done: true }])

  // A message still without its reply is not a turn.
  const chat = { nodes: { root: { id: 'root', role: 'assistant', sel: 'u' }, u: { id: 'u', parent: 'root', role: 'user', sel: 'a' }, a: { id: 'a', parent: 'u', role: 'assistant', sel: 'v' }, v: { id: 'v', parent: 'a', role: 'user' } } }
  assert.deepEqual(placeOf(chat), { node: 'a', turn: 1, users: ['u'] })
})

// ─── In the app ─────────────────────────────────────────────────────────────

const PUBLIC = { address: '93.184.216.34', family: 4 }

/** The app, a chat, a model and an API, both here. */
async function start(t, { memory = { enabled: true }, times = {}, app: more = {} } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-background-'))
  const asked = []
  // What the model waits for before it answers a request whose last words say so.
  const gates = new Map()
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    const { messages } = JSON.parse(body)
    const words = messages.map(one => (typeof one.content === 'string' ? one.content : one.content.map(part => part.text ?? '').join('')))
    asked.push(words.at(-1))
    for (const [word, gate] of gates) if (words.at(-1).includes(word)) await gate
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const said = /<记忆条目>/.test(words.join('\n')) && !words.at(-1).startsWith('总结') ? '<记忆条目>\n[物品] 雨伞 | 伞\n借来的。\n</记忆条目>' : `答${asked.length}。`
    if (words.at(-1).includes('断掉')) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '写到一半' } }] })}\n\n`)
      return setTimeout(() => res.destroy(), 50)
    }
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: said } }] })}\n\n`)
    res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 30, completion_tokens: 5 } })}\n\ndata: [DONE]\n\n`)
  })
  // The API a task reaches: /slow never answers.
  const reached = []
  let gone = 0
  const api = createServer((req, res) => {
    reached.push(req.url)
    res.on('close', () => { if (!res.writableEnded) gone += 1 })
    if (req.url === '/slow') return
    res.end('{"weather":"雨"}')
  })
  await Promise.all([model, api].map(one => new Promise(resolve => one.listen(0, '127.0.0.1', resolve))))
  const net = { resolve: async () => [PUBLIC], dial: () => (_host, opts, done) => (opts.all ? done(null, [{ address: '127.0.0.1', family: 4 }]) : done(null, '127.0.0.1', 4)) }
  const make = () => createApp({ dataRoot: root, proxy: 'off', edition: 'release', background: { net, freeMs: 20, ...times }, ...more })
  let app = make()
  let server = await app.listen({ port: 0 })
  const down = async () => {
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await until(() => !app.background.busy())
  }
  t.after(async () => {
    await down()
    for (const one of [model, api]) {
      one.closeAllConnections()
      one.close()
    }
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const provider = normalizeProvider({ name: '某家', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'main', label: '大模型' }] })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/main`, subscription: 'off', memory, autoContinue: false, autoFillChoices: false })
  const url = where => `http://127.0.0.1:${server.address().port}${where}`
  const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (where, method = 'GET', body) => {
    const res = await fetch(url(where), { method, headers, body: body && JSON.stringify(body) })
    const json = await res.json()
    if (!res.ok) throw Object.assign(new Error(json.error), { code: json.code, status: res.status })
    return json
  }
  const upload = (where, json) => call(where, 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。', extensions: {} } })
  const { id: chatId } = await call('/api/chats', 'POST', { cardId: card.id })
  const story = async (id = chatId) => activePath(await app.store.getChat(id))
  const stream = async (kind, body, id = chatId) => {
    const text = await (await fetch(url(`/api/chats/${id}/${kind}`), { method: 'POST', headers, body: JSON.stringify(body) })).text()
    const events = text.split('\n\n').filter(Boolean).map(line => JSON.parse(line.slice(6)))
    const done = events.find(event => event.type === 'done')
    if (!done) throw new Error(events.find(event => event.type === 'error')?.message ?? text)
    return done
  }
  const file = (name, code) => ({ format: PLUGIN_FORMAT, version: 1, name, scripts: [code].flat().map((content, i) => ({ name: `s${i}`, content })) })
  const it = {
    root, call, upload, asked, gates, reached, card, chatId, story, file,
    port: api.address().port,
    get app() { return app },
    get gone() { return gone },
    /** The requests to /slow break off. */
    drop: () => api.closeAllConnections(),
    turn: async (input, { from = null, id = chatId } = {}) => (await stream('turn', { parentId: from ?? (await story(id)).at(-1).id, input }, id)).nodeId,
    again: async () => (await stream('regenerate', { userNodeId: (await story()).findLast(node => node.role === 'user').id })).nodeId,
    install: async (name, code) => {
      const { id } = await upload('/api/plugins/import', file(name, code))
      await call(`/api/plugins/${id}`, 'PUT', { on: true })
      return id
    },
    allow: (id, decision = 'allow') => call('/api/global-scripts/permissions', 'PUT', { plugin: id, kind: 'generate', decision }),
    /** The tasks' runs are over (those a turn just sent makes due have begun by the time it is asked: `idle` waits for that). */
    still: async () => {
      await later(150)
      await until(() => !app.background.busy(), 30000)
    },
    list: (id, chat = chatId) => call(`/api/plugins/${id}/background?chat=${chat}`),
    kept: async (id, prefix = '', chat = chatId) => Object.fromEntries((await call(`/api/plugins/${id}/storage`, 'POST', { chat, op: 'read', prefix })).entries),
    problems: async () => (await app.diagnostics.list()).filter(one => one.source !== 'turn').map(one => `${one.what}：${one.message}`),
    restart: async () => {
      await down()
      app = make()
      server = await app.listen({ port: 0 })
    },
  }
  it.runs = async (id, chat) => Object.values(await it.kept(id, 'run', chat)).map(one => JSON.parse(one))
  return it
}

test('every two turns with no page open: the first run, what it is told, a reply generated again, a restart, a reply that broke off, another branch', async t => {
  const it = await start(t)
  // A story of thirty turns before the plugin is there.
  const chat = await it.app.store.getChat(it.chatId)
  let parent = activePath(chat).at(-1)
  for (let i = 1; i <= 30; i++) {
    chat.nodes[`u${i}`] = { id: `u${i}`, parent: parent.id, role: 'user', text: `第${i}句`, createdAt: '2026-12-24T00:00:00.000Z' }
    chat.nodes[`a${i}`] = { id: `a${i}`, parent: `u${i}`, role: 'assistant', text: '嗯。', display: '嗯。', state: {}, createdAt: '2026-12-24T00:00:00.000Z' }
    parent.sel = `u${i}`
    chat.nodes[`u${i}`].sel = `a${i}`
    parent = chat.nodes[`a${i}`]
  }
  await it.app.store.saveChat(chat)
  const id = await it.install('摘要', task("title: '整理摘要', everyTurns: 2", NOTE))
  const other = await it.app.store.getChat(it.chatId).then(() => it.call('/api/chats', 'POST', { cardId: it.card.id }))

  await it.turn('三十一')
  await it.still()
  assert.deepEqual(await it.runs(id), [], 'not at once in a long story')
  const kept = async () => JSON.parse(await readFile(path.join(it.root, 'background-tasks.json'), 'utf8'))
  assert.deepEqual((await kept())[id][it.chatId].digest.points, [{ turn: 30, user: 'u30', done: false }], 'but noted at once')

  const second = await it.turn('三十二')
  await it.still()
  assert.deepEqual(await it.runs(id), [{ task: 'digest', reason: 'turns', chatId: it.chatId, nodeId: second, turn: 32, lastTurn: 0 }])
  const { tasks, problem } = await it.list(id)
  assert.equal(problem, '')
  assert.deepEqual({ ...tasks[0], at: null, last: { ...tasks[0].last, ms: 0 } }, { id: 'digest', title: '整理摘要', everyTurns: 2, idleMinutes: 0, running: false, at: null, ok: true, error: '', turn: 32, last: { ms: 0, model: 0, hosts: [] } })

  await it.again()
  await it.still()
  assert.equal((await it.runs(id)).length, 1, 'the same turn written again')

  await it.turn('三十三')
  await it.still()
  await it.restart()
  await it.turn('断掉')
  await it.still()
  assert.equal((await it.story()).at(-1).text, '写到一半')
  assert.equal((await it.runs(id)).length, 1, 'a reply that broke off is not in')
  await it.again().catch(() => {})
  const whole = (await it.story()).findLast(node => node.role === 'user')
  // Said another way it is whole.
  await it.turn('三十四', { from: whole.parent })
  await it.still()
  assert.deepEqual((await it.runs(id)).map(run => [run.turn, run.lastTurn]), [[32, 0], [34, 32]], 'counted on over the restart')

  // Back to turn 33 and on another way: 34 of the other branch was done, this one's is not.
  await it.turn('另一条路', { from: (await it.story()).findLast(node => node.role === 'user').parent })
  await it.still()
  assert.deepEqual((await it.runs(id)).map(run => [run.turn, run.lastTurn]), [[32, 0], [34, 32], [34, 32]])

  // Another chat counts for itself.
  await it.turn('一', { id: other.id })
  await it.turn('二', { id: other.id })
  await it.still()
  assert.deepEqual((await it.runs(id, other.id)).map(run => [run.chatId, run.turn, run.lastTurn]), [[other.id, 2, 0]])
  await it.call(`/api/chats/${other.id}`, 'DELETE')
  assert.deepEqual(Object.keys((await kept())[id]), [it.chatId])
  await it.call(`/api/plugins/${id}`, 'DELETE')
  assert.deepEqual(await kept(), {})
  assert.deepEqual(await it.problems(), [])
})

test('every reply counts one generated again too; a run that failed is made up for by the next', async t => {
  const it = await start(t)
  const id = await it.install('逐条', task('everyTurns: 1', `${NOTE} if (await CicaTavern.plugin.storage.read({ prefix: 'fail' }).then(kept => kept.entries.length)) throw new Error('没连上')`))
  await it.turn('一')
  await it.still()
  await it.again()
  await it.still()
  await it.call(`/api/plugins/${id}/storage`, 'POST', { chat: it.chatId, op: 'write', entries: [['fail', '1']] })
  await it.turn('二')
  await it.still()
  const [row] = (await it.list(id)).tasks
  assert.deepEqual([row.ok, row.error, row.turn], [false, '没连上', 2])
  assert.deepEqual(await it.problems(), ['插件「逐条」的后台任务「digest」：没连上'])
  await it.call(`/api/plugins/${id}/storage`, 'POST', { chat: it.chatId, op: 'delete', keys: ['fail'] })
  await it.turn('三')
  await it.still()
  assert.deepEqual((await it.runs(id)).map(run => [run.turn, run.lastTurn]), [[1, 0], [1, 0], [2, 1], [3, 1]])
})

test('a reply generated again while its run is under way: that turn is taken again by the next, not counted as done', async t => {
  const it = await start(t)
  const id = await it.install('逐条', task('everyTurns: 1', `${NOTE} if (entries.length === 0) await fetch('http://api.example.test:${it.port}/slow').catch(() => {})`))
  await it.turn('一')
  await until(() => it.reached.length === 1)
  await it.again()
  await later(150)
  it.drop()
  await it.still()
  assert.deepEqual([(await it.list(id)).tasks[0].ok, (await it.runs(id)).length], [true, 1])
  await it.turn('二')
  await it.still()
  assert.deepEqual((await it.runs(id)).map(run => [run.turn, run.lastTurn]), [[1, 0], [2, 0]])
  await it.turn('三')
  await it.still()
  assert.equal((await it.runs(id)).at(-1).lastTurn, 2)
})

test('no plugin with the ability on: nothing is loaded and nothing kept', async t => {
  const it = await start(t)
  await it.install('别的', "CicaTavern.transport.register({ beforeRequest() {} })")
  const id = await it.install('关着', task('everyTurns: 1', NOTE))
  await it.call(`/api/plugins/${id}`, 'PUT', { on: false })
  const card = await it.upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '带脚本', first_mes: '好。', extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: 'x', content: task('everyTurns: 1', NOTE) }] } } } })
  await it.turn('一')
  const { id: chatId } = await it.call('/api/chats', 'POST', { cardId: card.id })
  await it.turn('一', { id: chatId })
  await it.still()
  assert.deepEqual(it.app.background.sandboxes(), { alive: 0, opened: 0 })
  assert.equal(await stat(path.join(it.root, 'background-tasks.json')).catch(() => null), null)
  assert.deepEqual(await it.list(id), { tasks: [], problem: '' })
})

test('what a task may do is what its plugin may: each thing as a page has it, what is not declared refused, the player\'s switch at the next call', async t => {
  const it = await start(t)
  const all = `
    const said = {}
    const keep = async (name, work) => { try { said[name] = await work() } catch (error) { said[name] = error.code } }
    said.setting = [ctx.getStorage('tone'), ctx.getStorage('none')]
    said.has = [CicaTavern.has('memory.add'), CicaTavern.has('panel.open'), CicaTavern.apiVersion]
    await keep('info', async () => (await CicaTavern.chat.info()).turns)
    await keep('messages', async () => (await CicaTavern.chat.messages({ from: -1 })).messages[0].text)
    await keep('usage', async () => (await CicaTavern.context.usage()).used > 0)
    await keep('archive', () => CicaTavern.context.archive())
    await keep('add', async () => (await CicaTavern.memory.add({ kind: 'thing', title: '伞', text: '借来的。' })).title)
    await keep('list', async () => (await CicaTavern.memory.list()).map(one => one.title))
    await keep('models', async () => (await CicaTavern.model.list())[0].label)
    await keep('generate', async () => (await CicaTavern.model.generate({ prompt: '总结', context: 'none' })).model)
    await keep('fetch', async () => { const res = await fetch('http://api.example.test:PORT/now', { method: 'POST', body: '雪' }); return [res.ok, res.headers.has('date'), (await res.json()).weather] })
    await keep('elsewhere', () => fetch('http://' + 'other.example' + '.test/'))
    await keep('here', () => fetch('http://127.0.0.1:PORT/'))
    await keep('body', () => fetch('http://api.example.test:PORT/', { method: 'POST', body: 'x'.repeat(2 * 1024 * 1024 + 1) }))
    await keep('timer', async () => { const from = Date.now(); clearTimeout(setTimeout(() => { said.cleared = false }, 5)); await new Promise(done => setTimeout(done, 60)); return Date.now() - from >= 55 })
    await keep('version', async () => (await CicaTavern.chat.addVersion('改过的话。', { nodeId: ctx.nodeId })).versions)
    await keep('update', async () => (await CicaTavern.memory.update((await CicaTavern.memory.list())[0].id, { text: '还了。' })).text)
    await CicaTavern.plugin.storage.write([['said', JSON.stringify(said)]], undefined, { scope: 'plugin' })
    await CicaTavern.plugin.post({ done: ctx.turn })`.replaceAll('PORT', it.port)
  const id = await it.install('全都用', task('everyTurns: 1', all))
  await it.call('/api/frame-storage/change', 'POST', { owner: `plugin:${id}`, changes: [{ key: 'tone', value: '冷' }] })
  // What an open page hears.
  const page = await fetch(`http://127.0.0.1:${it.app.bound().port}/api/presence`, { headers: { 'x-agent-tavern': '1' } })
  let heard = ''
  ;(async () => { for await (const part of page.body) heard += Buffer.from(part).toString('utf8') })().catch(() => {})
  assert.deepEqual((await it.call('/api/plugins/background')).ask, [{ id, name: '全都用' }], 'the model call is yet to be asked about')

  await it.turn('一')
  await it.still()
  const said = async () => JSON.parse((await it.call(`/api/plugins/${id}/storage`, 'POST', { chat: it.chatId, op: 'read', scope: 'plugin' })).entries[0][1])
  assert.deepEqual(await said(), {
    setting: ['冷', null], has: [true, false, API_VERSION], info: 1, messages: '答1。', usage: true, archive: null, add: '伞', list: ['伞'], models: '大模型', generate: 'not-allowed',
    fetch: [true, true, '雨'], elsewhere: 'undeclared', here: 'private-address', body: 'too-large', timer: true, version: 2, update: '还了。',
  })
  assert.match(heard, new RegExp(`data: ${JSON.stringify({ type: 'plugin', plugin: id, chatId: it.chatId, data: { done: 1 } }).replace(/[{}[\]]/g, '\\$&')}\n\n`))
  const tip = (await it.story()).at(-1)
  assert.equal(tip.text, '改过的话。')
  assert.equal(memoryView(await it.app.store.getChat(it.chatId)).entries[0].text, '还了。')
  assert.deepEqual((await it.list(id)).tasks[0].last.hosts, [{ host: `api.example.test:${it.port}`, ok: 1, failed: 0 }, { host: `127.0.0.1:${it.port}`, ok: 0, failed: 1 }])
  assert.deepEqual(it.reached, ['/now'])

  // Allowed by the player; the origin refused, the network off, the memory off.
  await it.allow(id)
  assert.deepEqual((await it.call('/api/plugins/background')).ask, [])
  await it.call('/api/global-scripts/permissions', 'PUT', { plugin: id, kind: 'relay', decision: 'deny', origin: `http://api.example.test:${it.port}` })
  await it.call(`/api/plugins/${id}/abilities`, 'PUT', { code: 'memoryWrite', on: false })
  await it.turn('二')
  await it.still()
  const then = await said()
  assert.deepEqual([then.generate, then.fetch, then.add, then.update], ['大模型', 'not-allowed', 'not-allowed', 'not-allowed'])
  assert.equal((await it.list(id)).tasks[0].last.model, 1)
  await it.call(`/api/plugins/${id}/abilities`, 'PUT', { code: 'net', on: false })
  await it.turn('三')
  await it.still()
  assert.equal((await said()).fetch, 'not-allowed')
  await it.call(`/api/plugins/${id}/abilities`, 'PUT', { code: 'background', on: false })
  const { opened } = it.app.background.sandboxes()
  await it.turn('四')
  await it.still()
  assert.equal(it.app.background.sandboxes().opened, opened)
  await page.body.cancel().catch(() => {})

  // Nothing declared but the task: everything else is refused by name.
  const bare = await it.install('没写', task('everyTurns: 1', "const chat = CicaTavern['ch' + 'at']; try { await chat['mess' + 'ages']() } catch (error) { await CicaTavern.plugin.storage.write([['code', error.code]]) }"))
  await it.turn('五')
  await it.still()
  assert.deepEqual(await it.kept(bare), { code: 'undeclared' })
  assert.deepEqual(await it.problems(), [])
})

test('边玩边整理 goes first and its notes stay; the task\'s own are added after', async t => {
  const it = await start(t, { memory: { enabled: true, tidy: { enabled: true, every: 5 } } })
  let open
  it.gates.set('记忆条目', new Promise(resolve => { open = resolve }))
  await it.install('记事', task('everyTurns: 5', "await CicaTavern.memory.add({ kind: 'event', title: '第' + ctx.turn + '夜', text: '下雨。' })"))
  for (const input of ['一', '二', '三', '四']) await it.turn(input)
  await it.still()
  const { opened } = it.app.background.sandboxes()
  await it.turn('五')
  await until(() => it.asked.length === 6)
  await later(200)
  assert.deepEqual(it.app.background.sandboxes(), { alive: 0, opened }, 'not while the tidy is out')
  open()
  await until(async () => memoryView(await it.app.store.getChat(it.chatId)).entries.length === 2)
  assert.deepEqual(memoryView(await it.app.store.getChat(it.chatId)).entries.map(one => one.title).sort(), ['第5夜', '雨伞'])
  await it.still()
})

test('a turn while a task waits: it is sent and kept as fast as without; what the task writes waits for the reply; on another branch by then, nothing is written', async t => {
  const it = await start(t)
  const id = await it.install('慢的', task('everyTurns: 1', `
    if (ctx.turn > 1) return
    await CicaTavern.model.generate({ prompt: '总结：慢', context: 'none' })
    try { await CicaTavern.memory.add({ kind: 'thing', title: '伞', text: '借来的。' }) } catch (error) { await CicaTavern.plugin.storage.write([['code', error.code]]) }`))
  await it.allow(id)
  const hold = word => {
    let open
    it.gates.set(word, new Promise(resolve => { open = resolve }))
    return () => {
      it.gates.delete(word)
      open()
    }
  }
  const memory = async () => memoryView(await it.app.store.getChat(it.chatId)).entries.map(one => one.title)

  const answer = hold('总结：慢')
  await it.turn('一')
  await until(() => it.asked.includes('总结：慢'))
  const from = Date.now()
  await it.turn('二')
  assert.ok(Date.now() - from < 5000 && it.app.background.busy(), 'the turn went by while the task was still waiting')

  // The third is being written as the task's answer comes: the memory goes in once it is saved, on that reply.
  const reply = hold('三号')
  const third = it.turn('三号')
  await until(() => it.asked.some(words => words.includes('三号')))
  answer()
  await later(300)
  assert.deepEqual(await memory(), [])
  reply()
  await third
  await until(async () => (await memory()).length)
  await it.still()
  assert.deepEqual([await memory(), await it.kept(id)], [['伞'], {}])
  assert.ok((await it.story()).at(-1).memory, 'on the newest reply')

  // Again in a chat of its own, and the first turn is written anew while it is out.
  const { id: chatId } = await it.call('/api/chats', 'POST', { cardId: it.card.id })
  const slow = hold('总结：慢')
  await it.turn('一', { id: chatId })
  await until(() => it.asked.filter(words => words === '总结：慢').length === 2)
  await it.turn('换个说法', { id: chatId, from: (await it.story(chatId))[0].id })
  slow()
  await it.still()
  assert.deepEqual([await it.kept(id, '', chatId), memoryView(await it.app.store.getChat(chatId)).entries], [{ code: 'changed' }, []])
})

test('a task that computes on and on, or loops, or waits for nothing, is cut off: the reply under way, the turns after and another plugin\'s task go on', async t => {
  const it = await start(t, { times: { stretchMs: 400, runMs: 2500 } })
  const ids = {}
  for (const [name, body] of Object.entries({
    '死循环': 'for (;;);',
    '空等的循环': 'for (;;) await null',
    '接住再来': 'for (;;) { try { await (async () => { for (;;); })() } catch {} }',
    '等不到': 'await new Promise(() => {})',
    '不停地问': 'for (;;) await CicaTavern.plugin.storage.usage()',
    '一段一段地算': 'for (;;) { const end = Date.now() + 100; while (Date.now() < end); await new Promise(done => setTimeout(done, 0)) }',
    '没有等': "fetch('http://api.example.test:PORT/slow'); setTimeout(() => {}, 60000)".replace('PORT', it.port),
    '好的': NOTE,
  })) ids[name] = await it.install(name, task('everyTurns: 1', body))
  // One that never finishes loading.
  ids['加载不完'] = await it.install('加载不完', `for (;;); ${task('everyTurns: 1', '')}`)
  await it.turn('一')
  await until(() => it.app.background.busy())
  const from = Date.now()
  await it.turn('二')
  const took = Date.now() - from
  assert.equal((await it.story()).length, 5)
  assert.ok(took < 15000, `the second reply came in ${took} ms`)
  await it.still()
  const outcome = async name => {
    const { tasks: [row], problem } = await it.list(ids[name])
    return row ? [row.ok, row.error] : problem
  }
  const cut = '连续计算超过 0.4 秒，被打断了：把活分成几段，中间 await 一下'
  for (const name of ['死循环', '空等的循环', '接住再来']) assert.deepEqual(await outcome(name), [false, cut], name)
  assert.deepEqual(await outcome('等不到'), [false, '没有返回（在等一件这里不会发生的事）'])
  for (const name of ['不停地问', '一段一段地算']) assert.deepEqual(await outcome(name), [false, '超过 0 分钟没有做完，停下了'], name)
  assert.deepEqual(await outcome('没有等'), [true, ''])
  assert.deepEqual(await outcome('好的'), [true, ''])
  assert.equal(await outcome('加载不完'), `脚本「加载不完/s0」没有加载上：${cut}`)
  await until(() => it.gone === it.reached.length)
  assert.equal(it.app.background.sandboxes().alive, 0)
})

test('a loop trying again on what is refused at once, in a task or as its script loads: the server and the other plugins\' tasks go on', { timeout: 60000 }, async t => {
  const it = await start(t, { times: { stretchMs: 400, runMs: 2500 } })
  const loading = await it.install('加载时重试', `for (;;) { try { await CicaTavern.chat.info() } catch {} } ${task('everyTurns: 1', '')}`)
  const running = await it.install('运行时重试', task('everyTurns: 1', "for (;;) { try { await CicaTavern['ch' + 'at'].info() } catch {} }"))
  const good = await it.install('好的', task('everyTurns: 1', NOTE))
  await it.turn('一')
  await until(async () => (await it.runs(good)).length)
  await it.turn('二')
  await it.still()
  assert.match((await it.list(loading)).problem, /连续计算超过/)
  assert.equal((await it.list(running)).tasks[0].error, '超过 0 分钟没有做完，停下了')
  assert.equal((await it.runs(good)).length, 2)
  assert.equal(it.app.background.sandboxes().alive, 0)
})

test('unplugged, switched off, updated, stopped or its chat deleted while it runs: it ends at once, with what it had open', async t => {
  const it = await start(t)
  const wait = `await fetch('http://api.example.test:${it.port}/slow'); await CicaTavern.plugin.storage.write([['after', '1']])`
  const code = task('everyTurns: 1', wait)
  const ends = async (id, end) => {
    const before = it.gone
    await until(() => it.reached.length === before + 1)
    assert.equal(it.app.background.busy(), true)
    const from = Date.now()
    await end()
    await until(() => !it.app.background.busy(), 3000)
    assert.ok(Date.now() - from < 3000)
    await until(() => it.gone === before + 1)
    assert.equal(it.app.background.sandboxes().alive, 0)
  }
  const id = await it.install('等着', code)
  await it.turn('一')
  await ends(id, () => it.call(`/api/plugins/${id}`, 'PUT', { on: false }))
  await it.call(`/api/plugins/${id}`, 'PUT', { on: true })
  assert.deepEqual((await it.list(id)).tasks[0].error, '插件停用或更新了，任务停下了')
  await it.turn('二')
  await ends(id, () => it.call(`/api/plugins/${id}/abilities`, 'PUT', { code: 'background', on: false }))
  await it.call(`/api/plugins/${id}/abilities`, 'PUT', { code: 'background', on: true })
  await it.turn('三')
  await ends(id, async () => assert.equal((await it.call(`/api/plugins/${id}/background`, 'POST', { stop: true, chat: it.chatId })).tasks.length, 1))
  assert.equal((await it.list(id)).tasks[0].error, '已停下')
  await it.turn('四')
  // Another plugin installed changes nothing for it.
  await until(() => it.reached.length === 4)
  await it.install('旁边的', "CicaTavern.events.on('*', () => {})")
  await later(200)
  assert.equal(it.app.background.busy(), true)
  await ends(id, () => it.call('/api/plugins/import', 'POST', { filename: 'x.json', replace: id, data: Buffer.from(JSON.stringify(it.file('等着', `${code}\n// 新的一版`))).toString('base64') }))
  await it.turn('五')
  await ends(id, () => it.call(`/api/chats/${it.chatId}`, 'DELETE'))
  const { id: chatId } = await it.call('/api/chats', 'POST', { cardId: it.card.id })
  await it.turn('一', { id: chatId })
  await ends(id, () => it.call(`/api/plugins/${id}`, 'DELETE'))
  assert.deepEqual(await it.problems(), [])
})

test('model calls: two at once, ten a minute, each on the bill', async t => {
  const it = await start(t)
  const id = await it.install('爱问', task('everyTurns: 1', `
    const queue = await CicaTavern.model.generate({ prompt:'不应发送', queue:true }).then(() => 'sent', e => e.code)
    if (queue !== 'unavailable' || CicaTavern.model.quota) throw Error('unexpected queue support')
    const ask = () => CicaTavern.model.generate({ prompt: '总结', context: 'none' }).then(() => 'ok', error => error.code)
    const out = (await Promise.all([ask(), ask(), ask()])).sort().reverse()
    for (let i = 0; i < 9; i++) out.push(await ask())
    await CicaTavern.plugin.storage.write([['out', out.join(' ')]])`))
  await it.allow(id)
  await it.turn('一')
  await it.still()
  assert.equal((await it.kept(id)).out, 'ok ok busy ok ok ok ok ok ok ok ok too-many')
  assert.equal(it.asked.filter(words => words === '总结').length, 10)
  assert.equal((await it.list(id)).tasks[0].last.model, 10)
})

test('现在跑一次: whatever the turns, once at a time; a task or a plugin that is not there is refused', async t => {
  const it = await start(t)
  const id = await it.install('两件', [task('everyTurns: 100', NOTE), task('idleMinutes: 100', NOTE, 'other')])
  await it.turn('一')
  await it.still()
  const { tasks } = await it.call(`/api/plugins/${id}/background`, 'POST', { chat: it.chatId, task: 'digest' })
  assert.deepEqual(tasks.map(one => [one.id, one.running]), [['digest', true], ['other', false]])
  await it.still()
  assert.deepEqual((await it.runs(id)).map(run => [run.reason, run.turn, run.lastTurn]), [['manual', 1, 0]])
  await assert.rejects(it.call(`/api/plugins/${id}/background`, 'POST', { chat: it.chatId, task: 'none' }), { status: 404 })
  await assert.rejects(it.call('/api/plugins/none/background', 'POST', { chat: it.chatId, task: 'digest' }), { status: 403 })
  await assert.rejects(it.call(`/api/plugins/${id}/background`, 'POST', { chat: 'none', task: 'digest' }), { status: 404 })

  // Written wrong: said, and that script is left out.
  const wrong = await it.install('写错', [task('everyTurns: 0', ''), task('title: "x"', '', 'b'), task('everyTurns: 1', '', 'c'), task('everyTurns: 1', '', 'c'), "import 'lodash'; CicaTavern.background.register({})", "await CicaTavern.chat.info(); CicaTavern.background.register({ id: 'd', everyTurns: 1, run() {} })"])
  const listed = await it.list(wrong)
  assert.deepEqual(listed.tasks.map(one => one.id), ['c'])
  assert.deepEqual(listed.problem.split('\n').map(line => line.replace(/^脚本「写错\/(s\d)」没有加载上：/, '$1 ')), [
    's0 后台任务「digest」的 everyTurns 要是 1 到 1000 的整数', 's1 后台任务「b」要写 everyTurns 或 idleMinutes', 's3 后台任务「c」登记了两次',
    's4 后台任务的脚本不能引用别的模块（lodash）', 's5 这里还没有对话：放进后台任务的 run 里',
  ])
})

test('停下 on one task: that one alone, in that chat; the one waiting behind it goes on', async t => {
  const it = await start(t)
  const id = await it.install('两件', [task('everyTurns: 100', 'await new Promise(done => setTimeout(done, 60000))'), task('everyTurns: 100', NOTE, 'other')])
  await it.turn('一')
  await it.still()
  const ask = body => it.call(`/api/plugins/${id}/background`, 'POST', { chat: it.chatId, ...body })
  await ask({ task: 'digest' })
  assert.deepEqual((await ask({ task: 'other' })).tasks.map(one => one.running), [true, true])
  await ask({ stop: true, task: 'digest', chat: 'none' })
  await later(100)
  assert.deepEqual((await it.list(id)).tasks.map(one => one.running), [true, true], 'another chat\'s')
  await ask({ stop: true, task: 'digest' })
  await it.still()
  assert.deepEqual((await it.list(id)).tasks.map(one => [one.ok, one.error]), [[false, '已停下'], [true, '']])

  // The one waiting stopped: gone from the line at once, not when the one before it is done, and it can be asked for again.
  await ask({ task: 'digest' })
  await ask({ task: 'other' })
  assert.deepEqual((await ask({ stop: true, task: 'other' })).tasks.map(one => one.running), [true, false])
  assert.deepEqual((await ask({ task: 'other' })).tasks.map(one => one.running), [true, true])
  await ask({ stop: true, task: 'digest' })
  await it.still()
  assert.equal((await it.runs(id)).length, 2, 'the one stopped did not run, the one asked for after it did')
  assert.deepEqual((await it.list(id)).tasks.map(one => one.running), [false, false])
})

test('the kit\'s sample: every five turns the story since the last note, that and no more, is noted', async t => {
  const it = await start(t)
  const id = await it.install('剧情速记', await readFile(new URL('../creator-kit/templates/plugin-background/src/background.js', import.meta.url), 'utf8'))
  await it.allow(id)
  for (const said of ['一', '二', '三', '四', '五']) await it.turn(`第${said}句`)
  await it.still()
  const notes = async () => Object.entries(await it.kept(id, 'note:'))
  const [[key, value], ...more] = await notes()
  assert.deepEqual(more, [])
  assert.equal(key, `note:${(await it.story()).at(-1).id}`)
  assert.equal(JSON.parse(value).turn, 5)
  const prompts = () => it.asked.filter(words => words.includes('故事：'))
  assert.match(prompts()[0], /第一句[\s\S]*第五句/)
  await it.turn('第六句')
  await it.call(`/api/plugins/${id}/background`, 'POST', { chat: it.chatId, task: 'digest' })
  await it.still()
  assert.equal(prompts().length, 2)
  assert.match(prompts()[1], /^玩家：第六句\n\n故事：/)
  assert.equal((await notes()).length, 2)
  // Nothing new: the model is not asked.
  await it.call(`/api/plugins/${id}/background`, 'POST', { chat: it.chatId, task: 'digest' })
  await it.still()
  assert.equal(prompts().length, 2)
  // More notes than one read gives: the last is still found.
  await it.call(`/api/plugins/${id}/storage`, 'POST', { chat: it.chatId, op: 'write', entries: Array.from({ length: 100 }, (_, i) => [`note:!${i}`, '{"turn":0,"text":""}']) })
  await it.turn('第七句')
  await it.call(`/api/plugins/${id}/background`, 'POST', { chat: it.chatId, task: 'digest' })
  await it.still()
  assert.match(prompts()[2], /^玩家：第七句\n\n故事：/)
  assert.deepEqual(await it.problems(), [])
})

test('when idle: once the time without a turn is up, begun again by one, not twice for the same', async t => {
  // A minute is 300 ms here.
  const it = await start(t, { times: { minuteMs: 300 } })
  const id = await it.install('歇着', task('idleMinutes: 3', NOTE))
  let open
  await it.turn('一')
  await later(500)
  it.gates.set('二号', new Promise(resolve => { open = resolve }))
  const second = it.turn('二号')
  await later(1300)
  assert.deepEqual(await it.runs(id), [], 'not while a reply is written, however long')
  open()
  await second
  await later(500)
  assert.deepEqual(await it.runs(id), [], 'nor right after')
  await until(async () => (await it.runs(id)).length)
  assert.deepEqual((await it.runs(id)).map(run => [run.reason, run.turn, run.lastTurn]), [['idle', 2, 0]])
  await it.again()
  await later(1500)
  assert.equal((await it.runs(id)).length, 1)
  await it.turn('三')
  await until(async () => (await it.runs(id)).length === 2)
  assert.deepEqual((await it.runs(id)).at(-1).lastTurn, 2)
})

test('when idle: each chat\'s run is in the origin of its own last turn, not of the turn that set the clock', async t => {
  const it = await start(t)
  await it.install('歇着', task('idleMinutes: 1', "await CicaTavern.model.generate({ prompt: 'x' })"))
  await it.allow((await it.call('/api/plugins'))[0].id)
  const { id: phone } = await it.call('/api/chats', 'POST', { cardId: it.card.id })
  await it.turn('一')
  await it.turn('一', { id: phone })
  const asked = {}
  const background = createBackground(it.app.store, {
    minuteMs: 200,
    host: {
      plugin: async id => ({ id, name: '歇着', uses: ['background', 'model'] }), writing: () => false, settings: async () => ({}),
      generate: async id => { asked[id] = currentOrigin().remote },
    },
  })
  for (const [id, remote] of [[it.chatId, false], [phone, true]]) await runWithOrigin({ remote }, async () => background.afterTurn(id, (await it.story(id)).at(-1).id))
  await until(() => Object.keys(asked).length === 2)
  assert.deepEqual(asked, { [it.chatId]: false, [phone]: true })
  await background.close()
})

test('a server left alone does not quit under a task, and closing it ends one', async t => {
  let quits = 0
  const it = await start(t, { app: { idleExitMs: 60, onShutdown: () => { quits += 1 } } })
  await it.install('等着', task('everyTurns: 1', `await fetch('http://api.example.test:${it.port}/slow')`))
  await it.turn('一')
  await until(() => it.reached.length === 1)
  quits = 0
  await later(500)
  assert.equal(quits, 0)
  it.app.background.stop((await it.call('/api/plugins'))[0].id)
  await until(() => quits)
})

test('two hundred runs leave no sandbox behind, however each ends', async t => {
  const it = await start(t, { times: { stretchMs: 300 } })
  const id = await it.install('多次', task('everyTurns: 100', `
    const held = 'x'.repeat(200000).split('')
    fetch('http://api.example.test:${it.port}/slow'); fetch('http://api.example.test:${it.port}/now').then(() => held)
    const { entries } = await CicaTavern.plugin.storage.read()
    const n = entries.length ? Number(entries[0][1]) + 1 : 1
    await CicaTavern.plugin.storage.write([['n', String(n)]])
    if (n % 3 === 0) throw new Error('x')
    if (n % 50 === 1) for (;;);`))
  await it.turn('一')
  let used = 0
  for (let i = 0; i < 200; i++) {
    await it.app.background.runNow(id, 'digest', it.chatId)
    await until(() => !it.app.background.busy())
    if (i === 60) used = process.memoryUsage().external + process.memoryUsage().arrayBuffers
  }
  assert.equal((await it.kept(id)).n, '200')
  assert.equal(it.app.background.sandboxes().alive, 0)
  const now = process.memoryUsage().external + process.memoryUsage().arrayBuffers
  assert.ok(now - used < 64 * 1024 * 1024, `${Math.round((now - used) / 1024 / 1024)} MB more`)
})
