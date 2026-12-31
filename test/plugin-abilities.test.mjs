// 插件的权限, each ability by itself (plans/86 第一段): one the player turned off is refused on the page, in the overlay's
// channel, by the server's routes and in the sandbox, with `not-allowed` and without a word; on again it works as it
// did. Kept with the plugin's answers, so an update, 撤销, an export and an older app on another device leave it be; the
// answers an app before this one kept with a print of what the plugin could do are carried over.
process.env.CARD_SCRIPTS_FIRE_MS = '400'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { browserPath, openPage } from './browser-page.mjs'

const { createApp } = await import('../server/http.mjs')
const { createPlugins, PLUGIN_FORMAT } = await import('../server/plugins.mjs')
const { createStore } = await import('../server/store.mjs')
const { grantOf, transportGrants } = await import('../server/transport-grants.mjs')

const END = '</' + 'script>'
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const pluginFile = (name, scripts, pages = {}) => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts, pages })
const b64 = json => Buffer.from(JSON.stringify(json)).toString('base64')
const REPLY = '她点头。\n<UpdateVariable><JSONPatch>[{"op":"replace","path":"/心情","value":"好"}]</JSONPatch></UpdateVariable>'

async function setup(t, { dataRoot = null, proxy = 'off' } = {}) {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: REPLY }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = dataRoot ?? await mkdtemp(path.join(tmpdir(), 'tavern-abilities-'))
  const app = createApp({ dataRoot: root, proxy, edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (p, method = 'GET', body = undefined) => {
    const res = await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const ok = async (...args) => {
    const { status, body } = await call(...args)
    assert.equal(status, 200, `${args[0]}: ${body.error}`)
    return body
  }
  const upload = (json, more = {}) => ok('/api/plugins/import', 'POST', { filename: 'x.json', data: b64(json), ...more })
  const card = await ok('/api/cards/import', 'POST', { filename: 'c.json', data: b64({ spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '蝉鸣。\n<initvar>\n心情: 平\n</initvar>', extensions: {} } }) })
  const provider = await ok('/api/providers', 'POST', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await ok('/api/settings', 'PUT', { model: `${provider.id}/writer`, privacyNotice: 1 })
  const chat = await ok('/api/chats', 'POST', { cardId: card.id })
  const turn = async () => {
    const latest = await ok(`/api/chats/${chat.id}`)
    const res = await fetch(`${base}/api/chats/${chat.id}/turn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ parentId: latest.path.at(-1).id, input: '你好' }) })
    assert.match(await res.text(), /"type":"done"/)
    return ok(`/api/chats/${chat.id}`)
  }
  return { app, root, base, call, ok, upload, card, chat, turn, provider }
}

// On the server at each turn: counts, puts a word in for the model, reads the 记忆簿 (each refusal's code told in a notice).
const BUSY = `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, async variables => {
  variables.stat_data.计数 = (variables.stat_data.计数 || 0) + 1
  try { injectPrompts([{ id: 'x', position: 'in_chat', depth: 0, role: 'system', content: '记得下雨' }]) } catch (error) { toastr.info('指示:' + error.code) }
  try { await CicaTavern.memory.list(); toastr.info('记忆:行') } catch (error) { toastr.info('记忆:' + error.code) }
})`

test('one ability turned off: the server\'s routes and the sandbox refuse it by code, nothing said or logged; on again it works; the plugin\'s file and print are as they were', async t => {
  const { app, call, ok, upload, chat, turn } = await setup(t)
  const file = pluginFile('多面手', [script('忙', BUSY)], { panel: { title: '面板', html: `<p>面板</p><script>fetch('https://a.example/x'); CicaTavern.chat.messages(); CicaTavern.voice.speak('x')${END}` } })
  const { id, uses } = await upload(file)
  await ok(`/api/plugins/${id}`, 'PUT', { on: true })
  for (const code of ['vars', 'inject', 'system', 'audio', 'net', 'history', 'panel']) assert.ok(uses.includes(code), code)
  const text = () => chat && ok(`/api/chats/${chat.id}`).then(view => view.path.at(-1).scriptNotes?.map(note => note.text) ?? [])
  assert.equal((await turn()).path.at(-1).state.计数, 1)
  assert.deepEqual(await text(), ['记忆:行'])
  const injected = async () => ((await app.store.getChat(chat.id)).scriptInjections ?? []).length
  assert.equal(await injected(), 1)
  const exported = await ok(`/api/plugins/${id}/file`)
  const logged = async () => (await ok('/api/diagnostics/report', 'POST', {})).text ?? ''

  // What cannot be: one it did not declare, one answered elsewhere, one that is no ability.
  for (const code of ['book', 'send', 'remote', 'nothing', '']) assert.equal((await call(`/api/plugins/${id}/abilities`, 'PUT', { code, on: false })).status, 400, code)
  assert.equal((await call('/api/plugins/nope/abilities', 'PUT', { code: 'vars', on: false })).status, 404)

  const off = ['vars', 'inject', 'system', 'audio', 'net', 'history', 'panel']
  for (const code of off) await ok(`/api/plugins/${id}/abilities`, 'PUT', { code, on: false })
  assert.equal(await injected(), 0, 'what it had put in goes')
  for (const view of [(await ok('/api/plugins'))[0], (await ok('/api/global-scripts')).plugins[0]]) {
    assert.deepEqual(view.off, uses.filter(code => off.includes(code)))
    assert.deepEqual([view.uses, view.hosts, view.offHosts, view.pages], [uses.filter(code => !off.includes(code)), [], ['a.example'], {}])
  }
  const refused = [
    [`/api/plugins/${id}/read`, 'POST', { chat: chat.id, what: 'memory' }],
    [`/api/plugins/${id}/voice`, 'POST', { text: '你好', service: 'browser' }],
    [`/api/chats/${chat.id}/frame-api`, 'POST', { what: 'messages', plugin: id }],
    [`/api/plugins/${id}/pages/panel`],
  ]
  for (const args of refused) {
    const answer = await call(...args)
    assert.deepEqual([answer.status, answer.body.code], [403, 'not-allowed'], `${args[0]}: ${answer.body.error}`)
    assert.match(answer.body.error, /玩家在权限里关掉了插件「多面手」的「/)
  }
  // Not declared is another thing.
  assert.equal((await call(`/api/chats/${chat.id}/frame-api`, 'POST', { what: 'memory', plugin: id, args: {} })).body.code, 'undeclared')
  // Its script on the server: its change dropped, its calls refused by code, no warning of the app's.
  assert.equal((await turn()).path.at(-1).state.计数, 1)
  assert.deepEqual(await text(), ['指示:not-allowed', '记忆:not-allowed'])
  assert.equal(await injected(), 0)
  const log = await logged()
  assert.match(log, /没有声明/, 'what it did not declare is there')
  assert.doesNotMatch(log, /关掉了插件|not-allowed/, 'what the player turned off is not')

  // Its record is as it came: what goes out (导出, 发布, the workshop's 本地改过) has its page and all it declares.
  assert.deepEqual(await ok(`/api/plugins/${id}/file`), exported)
  assert.deepEqual((await app.store.getGlobalScripts()).plugins[0].uses, uses)
  // Looked at again as a new version of itself, it brings nothing new.
  assert.deepEqual((await upload(file, { check: true })).matches[0].more, { uses: [], hosts: [], code: false })

  // An update that brings one more: the others stay off, the new one is on and marked; and 撤销 leaves them.
  const saved = await upload(pluginFile('多面手', [script('忙', `${BUSY}\nCicaTavern.plugins.emit('a')`)], file.pages), { replace: id })
  assert.equal(saved.on, true)
  const now = (await ok('/api/plugins'))[0]
  assert.deepEqual([now.off.length, now.added, now.uses.includes('plugins')], [off.length, ['plugins'], true])
  await ok(`/api/plugins/${id}/undo`, 'POST', { backup: saved.backup })
  assert.equal((await ok('/api/plugins'))[0].off.length, off.length)

  for (const code of off) await ok(`/api/plugins/${id}/abilities`, 'PUT', { code, on: true })
  assert.deepEqual((await ok('/api/plugins'))[0].uses, uses)
  assert.equal((await turn()).path.at(-1).state.计数, 2)
  assert.deepEqual(await text(), ['记忆:行'])
  assert.equal(await injected(), 1)
})

// The print of 4.0.0 and before (transport-grants.mjs olderPrint, written here as they wrote it).
const oldPrint = plugin => createHash('sha256').update(JSON.stringify({ at: plugin.installedAt, uses: [...plugin.uses].sort(), hosts: [...plugin.hosts].sort() })).digest('hex').slice(0, 24)

test('an update keeps every answer: sending, the model, an address, the request hooks, a paid voice; those an older app gave a print to are carried over first', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-abilities-old-'))
  const hooks = 'CicaTavern.transport.register({ beforeRequest() {} }); CicaTavern.voice.speak("x"); generate({}); fetch("https://a.example/x"); triggerSlash("/trigger")'
  const before = createPlugins(createStore(root))
  const plugin = await before.importJson(pluginFile('老插件', [script('s', hooks)]), '')
  const other = await before.importJson(pluginFile('没答过的', [script('s', hooks)]), '')
  await writeFile(path.join(root, 'transport-grants.json'), JSON.stringify({ [plugin.id]: { decision: 'allow', print: oldPrint(plugin) }, [other.id]: { decision: 'allow', print: 'of-what-it-was-once' } }))
  await writeFile(path.join(root, 'voice-grants.json'), JSON.stringify({ [`${plugin.id}:elevenlabs`]: { decision: 'deny', print: oldPrint(plugin) } }))

  const { call, ok, upload, app } = await setup(t, { dataRoot: root })
  await ok(`/api/plugins/${plugin.id}`, 'PUT', { on: true })
  for (const [kind, decision, origin] of [['send', 'allow'], ['generate', 'allow'], ['relay', 'deny', 'https://a.example']]) await ok('/api/global-scripts/permissions', 'PUT', { plugin: plugin.id, kind, decision, origin })
  const answers = async () => ({
    kept: (await app.store.getGlobalScripts()).scriptPermissions.byPlugin[plugin.id],
    transport: (await ok('/api/plugins/transport')).grants,
    voice: (await call(`/api/plugins/${plugin.id}/voice`, 'POST', { text: '你好', service: 'elevenlabs' })).body.error,
  })
  const first = await answers()
  assert.deepEqual(first.kept, { send: 'allow', generate: 'allow', relay: { 'https://a.example': 'deny' } })
  assert.deepEqual(first.transport, { [plugin.id]: 'allow' }, 'the one its answer was to; an answer to what a plugin was once is none')
  assert.match(first.voice, /没有允许/)
  // More abilities, one address more.
  const saved = await upload(pluginFile('老插件', [script('s', `${hooks}; fetch("https://b.example/x"); getVariables(); CicaTavern.memory.list()`)]), { replace: plugin.id })
  assert.deepEqual([saved.on, saved.added, saved.hosts], [true, ['vars', 'system'], ['a.example', 'b.example']])
  assert.deepEqual(await answers(), first)
  // Uninstalled, all of it goes.
  await ok(`/api/plugins/${plugin.id}`, 'DELETE')
  for (const file of ['transport-grants.json', 'voice-grants.json']) assert.ok(!(await readFile(path.join(root, file), 'utf8')).includes(plugin.id), file)
})

test('a switch, an answer and the choice of its model at the same moment: each is kept', async t => {
  const { app, ok, upload, provider } = await setup(t)
  const { id } = await upload(pluginFile('忙人', [script('s', 'generate({}); getVariables(); fetch("https://a.example/x")')]))
  for (let i = 0; i < 5; i++) {
    const on = i % 2 === 1
    await Promise.all([
      ok(`/api/plugins/${id}/abilities`, 'PUT', { code: 'vars', on }),
      ...[1, 2, 3].map(n => ok('/api/global-scripts/permissions', 'PUT', { plugin: id, kind: 'relay', decision: 'allow', origin: `https://a.example:${i}${n}` })),
      ok(`/api/plugins/${id}/model`, 'PUT', { model: on ? null : `${provider.id}/writer` }),
      ok(`/api/plugins/${id}`, 'PUT', { on }),
    ])
    const meta = await app.store.getGlobalScripts()
    const kept = meta.scriptPermissions.byPlugin[id]
    assert.deepEqual([kept.off, Object.keys(kept.relay).length, Boolean(meta.pluginModels?.[id]), meta.plugins[0].on], [on ? [] : ['vars'], 3 * (i + 1), !on, on])
  }
})

test('撤销 of a replacement an older app made, which switched the plugin off and forgot its answers: both back as they were kept, but what was refused or turned off since', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-abilities-undo-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  const plugins = createPlugins(store)
  const old = pluginFile('手记', [script('s', 'CicaTavern.transport.register({ beforeRequest() {} }); CicaTavern.memory.list()')])
  const { id } = await plugins.importJson(old, '')
  const before = await plugins.setOn(id, true)
  const now = await plugins.importJson(pluginFile('手记', [script('s', `${old.scripts[0].content}; generate({}); getVariables()`)]), '', { replace: id })
  // As 4.0.0 left it: off, no answers, those of the version before in its backup.
  const backup = path.join(root, 'plugin-backups', id, now.backup)
  const kept = JSON.parse(await readFile(backup, 'utf8'))
  await writeFile(backup, JSON.stringify({ ...kept, backup: { record: before, answers: { send: 'allow', generate: 'allow' }, transport: { decision: 'allow', print: oldPrint(before) }, put: { at: now.updatedAt, off: true } } }))
  await plugins.setOn(id, false)
  await plugins.setAbility(id, 'system', false)
  const meta = await store.getGlobalScripts()
  meta.scriptPermissions.byPlugin[id].generate = 'deny'
  await store.saveGlobalScripts(meta)
  const back = await plugins.undo(id, now.backup)
  assert.deepEqual([back.on, back.uses], [true, ['transport', 'system']])
  assert.deepEqual((await store.getGlobalScripts()).scriptPermissions.byPlugin[id], { send: 'allow', generate: 'deny', off: ['system'] })
  assert.equal(grantOf(await transportGrants(store), back), 'allow')
})

test('多端同步: what is off goes along; from an older app that rewrote the answers or dropped an ability it does not know, both stay', async t => {
  const local = async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'tavern-abilities-sync-'))
    t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
    const store = createStore(root)
    return { store, plugins: createPlugins(store) }
  }
  const [here, there] = [await local(), await local()]
  const { id } = await here.plugins.importJson(pluginFile('手记', [script('s', 'CicaTavern.chat.messages(); CicaTavern.memory.add({}); getVariables()')]), '')
  await here.plugins.setAbility(id, 'history', false)
  await there.plugins.takePortable(await here.plugins.portable())
  const offOf = async side => (await side.plugins.list({ now: true }))[0].off
  assert.deepEqual(await offOf(there), ['history'])
  // On again there, and back: an empty list is a word too.
  await there.plugins.setAbility(id, 'history', true)
  await here.plugins.takePortable(await there.plugins.portable())
  assert.equal(await offOf(here), undefined)
  await here.plugins.setAbility(id, 'memoryWrite', false)
  // As 3.2.2 passes it on: the answers cleaned to what it knows, the record without abilities newer than it.
  const doc = await here.plugins.portable()
  const older = { ...doc, plugins: doc.plugins.map(({ added, ...one }) => ({ ...one, about: '改过', uses: one.uses.filter(code => !['history', 'memoryWrite'].includes(code)) })) }
  for (const answers of [{ ...doc.answers, byPlugin: { [id]: { send: 'allow' } } }, { ...doc.answers, byPlugin: {} }]) {
    await here.plugins.takePortable({ ...older, answers })
    const [one] = await here.plugins.list({ now: true })
    assert.deepEqual([one.about, one.uses, one.off], ['改过', ['vars', 'system', 'history'], ['memoryWrite']])
  }
  assert.deepEqual((await here.store.getGlobalScripts()).scriptPermissions.byPlugin[id], { off: ['memoryWrite'] })
})

const skip = browserPath() ? false : 'needs Chrome or Edge'
test('on the page: what is off is refused by code with no word to the player, has() as before; an address it declared is not asked about, one refused before stays refused', { skip, timeout: 120_000 }, async t => {
  const { app, base, ok, upload } = await setup(t)
  const TELL = `const tell = (name, value) => parent.postMessage({ tell: [name, value] }, '*'); const code = async run => { try { await run(); return 'ok' } catch (error) { return error.code || error.message } }`
  const page_ = body => `<body><p>面板在这</p><script>${TELL}\n${body}${END}</body>`
  const { id, uses } = await upload(pluginFile('探子', [script('没接住', "setInterval(() => { CicaTavern.chat.messages() }, 300)")], { panel: { title: '探子', html: page_(`(async () => {
    tell('history', await code(() => CicaTavern.chat.messages()))
    tell('messages', await code(() => setChatMessages([{ message_id: 0, message: '改了' }])))
    tell('undeclared', await code(() => CicaTavern['pan' + 'el'] && globalThis['inject' + 'Prompts']([{ id: 'x', position: 'in_chat', depth: 0, role: 'system', content: 'x' }])))
    tell('has', [CicaTavern.has('chat.messages'), CicaTavern.has('memory.list')])
    await fetch('https://declared.invalid/x').catch(() => {})
    await fetch('https://refused.invalid/x').catch(() => {})
    tell('net', true)
  })()`) } }))
  for (const need of ['history', 'messages', 'net', 'panel']) assert.ok(uses.includes(need), need)
  await ok(`/api/plugins/${id}`, 'PUT', { on: true })
  for (const code of ['history', 'messages']) await ok(`/api/plugins/${id}/abilities`, 'PUT', { code, on: false })
  await ok('/api/global-scripts/permissions', 'PUT', { plugin: id, kind: 'relay', decision: 'deny', origin: 'https://refused.invalid' })
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = {}; window.asked = []; window.confirm = text => { asked.push(text); return false }; addEventListener('message', e => { if (e.data?.tell) told[e.data.tell[0]] = e.data.tell[1] })" })
  await page.cdp('Page.navigate', { url: base + '/?mute' })
  await page.until('document.documentElement.dataset.edition')
  await page.evaluate("window.toasts = []; new MutationObserver(() => toasts.push(document.querySelector('#toast').textContent)).observe(document.querySelector('#toast'), { childList: true, characterData: true, subtree: true })")
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
  await page.until('told.net', 30000)
  const told = await page.evaluate('told')
  assert.deepEqual([told.history, told.messages, told.has], ['not-allowed', 'not-allowed', [true, true]])
  assert.deepEqual(await page.evaluate('asked'), [], 'no question about an address')
  const { relay } = (await app.store.getGlobalScripts()).scriptPermissions.byPlugin[id]
  assert.deepEqual(relay, { 'https://refused.invalid': 'deny', 'https://declared.invalid': 'allow' })
  const toasts = await page.evaluate("toasts.join('\\n')")
  assert.ok(!/关掉了|改消息|整段对话|not-allowed/.test(toasts), toasts)
  const log = JSON.stringify(await ok('/api/diagnostics/report', 'POST', {}))
  assert.ok(!/关掉了插件|not-allowed/.test(log), log)
})

test('on the page: with 联网 off a call fails with `not-allowed` and the error log says nothing of it; an address only the proxy can look up is not asked about', { skip, timeout: 120_000 }, async t => {
  // The player's proxy: it knows the name this computer does not.
  const proxy = createServer((req, res) => res.writeHead(200, { 'content-type': 'text/plain' }).end('from ' + req.url))
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(done => { proxy.closeAllConnections(); proxy.close(done) }))
  const { app, base, ok, upload } = await setup(t, { proxy: `http://127.0.0.1:${proxy.address().port}` })
  const { id } = await upload(pluginFile('探子', [script('s', 'let a = 1')], { panel: { title: '探子', html: `<body><p>面板在这</p><script>(async () => {
    const told = await fetch('http://declared.invalid/x').then(res => res.text(), error => [error.name, error.code])
    parent.postMessage({ tell: ['net', told] }, '*')
  })()${END}</body>` } }))
  await ok(`/api/plugins/${id}`, 'PUT', { on: true })
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = {}; window.asked = []; window.confirm = text => { asked.push(text); return false }; addEventListener('message', e => { if (e.data?.tell) told[e.data.tell[0]] = e.data.tell[1] })" })
  const look = async () => {
    await page.cdp('Page.navigate', { url: base + '/?mute' })
    await page.until('document.documentElement.dataset.edition')
    await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
    await page.until('window.told?.net', 30000)
    return page.evaluate('told.net')
  }
  assert.equal(await look(), 'from http://declared.invalid/x')
  assert.deepEqual(await page.evaluate('asked'), [])
  // A no the player gave to it before still counts.
  await ok('/api/global-scripts/permissions', 'PUT', { plugin: id, kind: 'local', decision: 'deny', origin: 'http://declared.invalid' })
  assert.deepEqual(await look(), ['TypeError', null])
  await ok(`/api/plugins/${id}/abilities`, 'PUT', { code: 'net', on: false })
  assert.deepEqual(await look(), ['TypeError', 'not-allowed'])
  await new Promise(resolve => setTimeout(resolve, 500))
  const log = (await ok('/api/diagnostics/report', 'POST', {})).text
  assert.doesNotMatch(log, /declared\.invalid/)
  assert.equal((await app.store.getGlobalScripts()).plugins[0].hosts[0], 'declared.invalid')
})

test('on the page: 联网 turned off and on while its script window runs: the window is made again without its hosts, and with them; another plugin\'s stays', { skip, timeout: 120_000 }, async t => {
  const { base, ok, upload } = await setup(t)
  const ids = {}
  for (const name of ['甲', '乙']) {
    const { id } = await upload(pluginFile(name, [script(`${name}窗`, `document.title = 'x'; setInterval(() => { fetch('https://${name === '甲' ? 'a' : 'b'}.invalid/x').catch(() => {}) }, 60000)`)]))
    await ok(`/api/plugins/${id}`, 'PUT', { on: true })
    ids[name] = id
  }
  const page = await openPage(base + '/?mute')
  t.after(() => page.close())
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
  const window_ = name => `document.querySelector('iframe[data-script][data-card="plugin:${ids[name]}"]')`
  // A frame's page as it was made (render.js framePage).
  await page.evaluate("import('/render.js').then(({ framePage }) => { window.pageOf = frame => frame && framePage(frame) })")
  await page.until(`pageOf(${window_('甲')})?.includes('https://a.invalid ') && pageOf(${window_('乙')})?.includes('https://b.invalid ')`)
  await page.evaluate(`window.other = ${window_('乙')}; true`)
  await ok(`/api/plugins/${ids.甲}/abilities`, 'PUT', { code: 'net', on: false })
  await page.until(`${window_('甲')} && !pageOf(${window_('甲')}).includes('https://a.invalid ')`)
  await ok(`/api/plugins/${ids.甲}/abilities`, 'PUT', { code: 'net', on: true })
  await page.until(`pageOf(${window_('甲')})?.includes('https://a.invalid ')`)
  assert.equal(await page.evaluate(`window.other === ${window_('乙')} && window.other.isConnected`), true)
})

test('on the page: 播放声音 turned off stops what the plugin is playing and takes its tracks out; another\'s stay', { skip, timeout: 120_000 }, async t => {
  const { base, ok, upload } = await setup(t)
  const { id } = await upload(pluginFile('乐师', [script('曲', "document.title = 'x'; playAudio('bgm', { url: 'https://a.invalid/one.mp3', title: '一' }); appendAudioList('ambient', [{ url: 'https://a.invalid/two.mp3', title: '二' }])")]))
  await ok(`/api/plugins/${id}`, 'PUT', { on: true })
  const page = await openPage(base + '/?mute')
  t.after(() => page.close())
  await page.evaluate("import('/compat.js').then(({ cardAudio }) => { window.audio = cardAudio; window.pauses = 0; const pause = Audio.prototype.pause; HTMLMediaElement.prototype.pause = function () { pauses++; return pause.call(this) } })")
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
  const lists = () => page.evaluate("['bgm', 'ambient'].map(type => audio({ action: 'list', type }))")
  await page.until("audio({ action: 'list', type: 'bgm' }).length && audio({ action: 'list', type: 'ambient' }).length")
  await page.evaluate("audio({ action: 'append', type: 'bgm', list: [{ url: 'https://b.invalid/three.mp3', title: '三' }] }, 'card')")
  assert.deepEqual(await lists(), [[{ url: 'https://a.invalid/one.mp3', title: '一' }, { url: 'https://b.invalid/three.mp3', title: '三' }], [{ url: 'https://a.invalid/two.mp3', title: '二' }]])
  await page.evaluate('pauses = 0')
  await ok(`/api/plugins/${id}/abilities`, 'PUT', { code: 'audio', on: false })
  await page.until("!audio({ action: 'list', type: 'ambient' }).length")
  assert.deepEqual(await lists(), [[{ url: 'https://b.invalid/three.mp3', title: '三' }], []])
  assert.deepEqual([await page.evaluate('pauses'), (await page.evaluate("audio({ action: 'current', type: 'bgm' })")).playing], [1, false])
})

test('on the page: a plugin turned off after its sound has ended: the card\'s own music, playing again by itself, goes on', { skip, timeout: 120_000 }, async t => {
  const { base } = await setup(t)
  const page = await openPage(base + '/?mute')
  t.after(() => page.close())
  // The page's player, its tracks ended by hand: [what plays, whether it does].
  await page.evaluate(`import('/compat.js').then(({ cardAudio, stopAudioOf }) => {
    window.made = []
    const Real = window.Audio
    window.Audio = function () { const one = new Real(); one.on = false; Object.defineProperty(one, 'paused', { get: () => !one.on }); one.play = () => { one.on = true; return Promise.resolve() }; one.pause = () => { one.on = false }; made.push(one); return one }
    window.call = (action, more, by) => cardAudio({ action, type: 'bgm', ...more }, by)
    window.play = (name, by) => call('play', { audio: { url: 'https://a.invalid/' + name, title: name } }, by)
    window.over = () => made[0].dispatchEvent(new Event('ended'))
    window.off = () => stopAudioOf(by => by === 'plugin:p')
    window.now = () => [call('current').title, made[0].on]
    window.fresh = () => { call('settings', { settings: { mode: 'repeat_all' } }); call('replace', { list: ['one', 'two'].map(title => ({ url: 'https://a.invalid/' + title, title })) }, 'card'); play('one', 'card') }
  })`)
  await page.until('window.fresh')
  const after = work => page.evaluate(`fresh(); ${work}; now()`)
  assert.deepEqual(await after("play('ding', 'plugin:p'); over(); off()"), ['one', true])
  // Off while it sounds: the card's music comes back at once; with 只放一首 nothing does.
  assert.deepEqual(await after("play('ding', 'plugin:p'); off()"), ['one', true])
  assert.deepEqual((await after("play('ding', 'plugin:p'); call('settings', { settings: { mode: 'play_one_and_stop' } }); off()"))[1], false)
  // The card's list has come to a track the plugin put in.
  assert.deepEqual(await after("call('append', { list: [{ url: 'https://a.invalid/p', title: 'p' }] }, 'plugin:p'); over(); over(); if (now()[0] !== 'p') throw new Error(now()[0]); off()"), ['one', true])
  // Paused by the player or the card: it stays so.
  assert.deepEqual((await after("play('ding', 'plugin:p'); call('pause'); off()"))[1], false)
})

test('on the page: a macro declared while 给模型加指示 is off is kept on the chat, for when it is on again', { skip, timeout: 120_000 }, async t => {
  const { base, ok, upload, chat, app } = await setup(t)
  const { id } = await upload(pluginFile('宏', [script('页面', "document.title = 'x'; registerMacroLike({ name: '页面宏', text: '页面的字' })")]))
  await ok(`/api/plugins/${id}`, 'PUT', { on: true })
  await ok(`/api/plugins/${id}/abilities`, 'PUT', { code: 'inject', on: false })
  const page = await openPage(base + '/?mute')
  t.after(() => page.close())
  await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
  const window_ = `document.querySelector('iframe[data-script][data-card="plugin:${id}"]')`
  await page.until(window_)
  const kept = async () => ((await app.store.getChat(chat.id)).scriptMacros ?? []).map(one => [one.name, one.text])
  for (let i = 0; i < 100 && !(await kept()).length; i++) await new Promise(resolve => setTimeout(resolve, 100))
  assert.deepEqual(await kept(), [['页面宏', '页面的字']])
})
