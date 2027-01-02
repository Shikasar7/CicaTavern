// 官方附加包 (server/addon-format.mjs, server/addons.mjs): only what the app's makers signed is taken; installed, switched
// off and on, updated, taken out, started again with the app; what its models say while it is off; one that is broken.
import assert from 'node:assert/strict'
import test from 'node:test'
import { generateKeyPairSync } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { ADDON_API, packAddon, readAddon } from '../server/addon-format.mjs'
import { featuresOf } from '../server/edition.mjs'
import { createApp } from '../server/http.mjs'
import { signLatest } from '../server/update/release.mjs'

const pair = () => {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return { publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64'), pem: privateKey.export({ type: 'pkcs8', format: 'pem' }) }
}
const KEY = pair()
const words = name => ({ name, about: `${name}…`, notice: ['先看这个'] })
const MAIN = `import { SAID } from './said.mjs'
export function createBackend(app) {
  const log = (globalThis.addonLog ??= [])
  log.push(['made', app.folder, typeof app.createTag, app.language()])
  return {
    api: 'echo',
    providers: () => [{ id: 'echo', name: 'Echo', api: 'echo', models: [{ id: 'one', label: 'One' }], headers: {}, note: '' }],
    complete: async (provider, model, request) => { log.push(['asked', model]); request.onDelta?.(SAID); return { text: SAID, usage: null, model, stopReason: 'end_turn' } },
    status: () => ({ ok: true, working: false, text: SAID }),
    refresh: () => { log.push(['refresh']) },
    forgetChat: id => { log.push(['forgot', id]) },
    forgetAll: () => { log.push(['forgetAll']) },
    close: () => { log.push(['closed']) },
  }
}
`
const payload = (more = {}, files = {}) => ({
  schema: 1, id: 'echo-back', provider: 'echo', release: '1.0.0', api: ADDON_API, platforms: [process.platform], words: { zh: words('回声'), en: words('Echo') },
  main: 'index.mjs', files: { 'index.mjs': MAIN, 'said.mjs': "export const SAID = '雨停了。'\n", ...files }, ...more,
})
const packed = (...args) => packAddon(payload(...args), KEY.pem).toString('base64')
const log = () => (globalThis.addonLog ??= [])

async function start(t, { dataRoot, edition = 'release' } = {}) {
  const root = dataRoot ?? await mkdtemp(path.join(tmpdir(), 'addons-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition, addons: { publicKey: KEY.publicKey } })
  const server = await app.listen({ port: 0 })
  const stop = async () => {
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
  }
  t.after(async () => {
    if (server.listening) await stop()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const call = async (pathname, { method = 'GET', body, language = 'zh-CN' } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1', 'accept-language': language }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const post = (pathname, body = {}) => call(pathname, { method: 'POST', body })
  const models = async () => (await call('/api/models')).body.choices.map(one => one.id)
  return { app, root, stop, call, post, models }
}

test('only the build for a computer has them', () => {
  assert.deepEqual(['personal', 'release', 'android'].map(edition => Boolean(featuresOf(edition).addons)), [false, true, false])
})

test('a file is taken only when its signature is ours, for this very purpose', () => {
  const read = (bytes, options) => readAddon(bytes, { publicKey: KEY.publicKey, ...options })
  const refusal = (bytes, code, options) => assert.throws(() => read(bytes, options), error => error.apiCode === code && /[\u4e00-\u9fff]/.test(error.message), code)
  const good = packAddon(payload(), KEY.pem)
  assert.equal(read(good).id, 'echo-back')
  // Another's key; a changed file; a changed signature.
  refusal(packAddon(payload(), pair().pem), 'bad-signature')
  const outer = JSON.parse(good)
  const other = Buffer.from(JSON.stringify(payload({}, { 'said.mjs': 'evil' }))).toString('base64')
  refusal(Buffer.from(JSON.stringify({ ...outer, payload: other })), 'bad-signature')
  // Signed with the very key, as latest.json is: not for this.
  refusal(Buffer.from(JSON.stringify({ ...outer, signature: signLatest(Buffer.from(outer.payload, 'base64'), KEY.pem) })), 'bad-signature')
  refusal(good, 'bad-signature', { publicKey: undefined })
  for (const text of ['', 'PK', '{}', 'null', '[]', JSON.stringify({ ...outer, format: 'x' }), JSON.stringify({ ...outer, signature: 5 })]) refusal(Buffer.from(text), 'not-addon')
  refusal(good, 'not-here', { platform: 'amiga' })
  refusal(packAddon(payload({ api: ADDON_API + 1 }), KEY.pem), 'needs-app')
  // What would be written outside its folder, or run by another name, cannot even be packed.
  for (const name of ['../out.mjs', 'a/b.mjs', 'x.js', 'nul.mjs', 'C:x.mjs']) assert.throws(() => packAddon(payload({}, { [name]: '' }), KEY.pem), /files/, name)
  for (const more of [{ id: '../x' }, { provider: '' }, { main: 'gone.mjs' }, { release: '1' }, { words: { zh: words('x') } }]) assert.throws(() => packAddon(payload(more), KEY.pem))
})

test('installed, its models are there at once; off, on, looked at again, and taken out with all it kept', async t => {
  log().length = 0
  const one = await start(t)
  assert.equal((await one.call('/api/status')).body.features.addons, true)
  assert.deepEqual((await one.call('/api/addons')).body, { items: [], local: true })
  const found = (await one.post('/api/addons/inspect', { data: packed() })).body
  assert.deepEqual([found.name, found.release, found.notice, found.here], ['回声', '1.0.0', ['先看这个'], null])
  assert.deepEqual(await readdir(one.root).then(names => names.filter(name => /addon/.test(name))), [], 'looking installs nothing')
  const made = await one.post('/api/addons', { data: packed() })
  assert.equal(made.status, 200)
  const [item] = made.body.items
  assert.deepEqual([made.body.item, made.body.updated, item.on, item.failed, item.status, item.canCheck], ['echo-back', false, true, '', { ok: true, working: false, text: '雨停了。' }, true])
  assert.ok((await one.models()).includes('echo/one'))
  assert.equal((await one.call('/api/addons', { language: 'en-US' })).body.items[0].name, 'Echo')
  const provider = (await one.app.store.getProviders()).find(p => p.id === 'echo')
  assert.equal(provider.local, true)
  assert.ok(!(await one.call('/api/providers')).body.providers.some(p => p.id === 'echo'), 'nothing to set up there')
  assert.equal((await one.post('/api/addons/echo-back/check')).status, 200)
  assert.deepEqual(log().at(-1), ['refresh'])

  const { complete } = await import('../server/providers.mjs')
  const { resolveRef } = await import('../server/providers.mjs')
  const ask = async () => complete(provider, 'one', { system: '', messages: [{ role: 'user', content: '你好' }], onDelta: () => {} }, {})
  assert.equal((await ask()).text, '雨停了。')
  // Off: its models go, and a chat set to one is told why.
  const off = await one.call('/api/addons/echo-back', { method: 'PUT', body: { on: false } })
  assert.deepEqual([off.body.items[0].on, off.body.items[0].status], [false, null])
  assert.ok(!(await one.models()).includes('echo/one'))
  assert.deepEqual(log().at(-1), ['closed'])
  const now = await one.app.store.getProviders()
  assert.throws(() => resolveRef('echo/one', now), /「回声」停用了/)
  await assert.rejects(ask(), /停用/)
  await one.call('/api/addons/echo-back', { method: 'PUT', body: { on: true } })
  assert.ok((await one.models()).includes('echo/one'))

  await writeFile(path.join(one.root, 'addon-data', 'echo-back', 'kept.txt'), 'x')
  const gone = await one.call('/api/addons/echo-back', { method: 'DELETE' })
  assert.deepEqual(gone.body.items, [])
  assert.equal(gone.body.left, 0, 'an older add-on returns nothing')
  assert.deepEqual(log().slice(-2), [['forgetAll'], ['closed']])
  assert.ok(!existsSync(path.join(one.root, 'addon-data', 'echo-back')) && !existsSync(path.join(one.root, 'addons', 'echo-back')))
  assert.throws(() => resolveRef('echo/one', []), /已经删除/)
  assert.equal((await one.call('/api/addons/echo-back', { method: 'DELETE' })).status, 404)
})

test('it is there again with the app, as its file has it whatever was done to its code; a changed file is not run', async t => {
  const one = await start(t)
  await one.post('/api/addons', { data: packed() })
  const { list: [record] } = JSON.parse(await readFile(path.join(one.root, 'addons.json'), 'utf8'))
  const code = path.join(one.root, 'addons', 'echo-back', record.print)
  // A chat deleted is told to it.
  await one.app.store.saveChat({ id: 'c1', title: '', cardId: 'x', nodes: { root: { id: 'root', parent: null, role: 'system' } }, updatedAt: '' })
  await one.app.store.deleteChat('c1')
  assert.deepEqual(log().at(-1), ['forgot', 'c1'])
  await one.stop()
  await writeFile(path.join(code, 'said.mjs'), "export const SAID = '别的。'\n")
  await writeFile(path.join(code, 'more.mjs'), '')
  const two = await start(t, { dataRoot: one.root })
  assert.ok((await two.models()).includes('echo/one'))
  assert.match(await readFile(path.join(code, 'said.mjs'), 'utf8'), /雨停了/)
  assert.ok(!existsSync(path.join(code, 'more.mjs')))
  await two.stop()
  const file = path.join(one.root, 'addons', 'echo-back', `${record.print}.cicaaddon`)
  const outer = JSON.parse(await readFile(file, 'utf8'))
  await writeFile(file, JSON.stringify({ ...outer, payload: Buffer.from(JSON.stringify(payload({}, { 'said.mjs': 'evil' }))).toString('base64') }))
  const three = await start(t, { dataRoot: one.root })
  const [item] = (await three.call('/api/addons')).body.items
  assert.match(item.failed, /不能安装/)
  assert.ok(!(await three.models()).includes('echo/one'))
  // Installed again, it is well.
  assert.equal((await three.post('/api/addons', { data: packed() })).body.items[0].failed, '')
})

test('a missing or damaged list at startup leaves the installed files alone', async t => {
  const one = await start(t)
  await one.post('/api/addons', { data: packed() })
  await one.stop()
  const list = path.join(one.root, 'addons.json')
  const folder = path.join(one.root, 'addons', 'echo-back')
  const files = await readdir(folder)
  await writeFile(list, '{')
  for (const why of ['damaged', 'missing']) {
    const again = await start(t, { dataRoot: one.root })
    await again.stop()
    assert.ok(!existsSync(list))
    assert.deepEqual(await readdir(folder), files, why)
  }
  await writeFile(list, '{"list":[]}')
  const empty = await start(t, { dataRoot: one.root })
  await empty.stop()
  assert.ok(!existsSync(folder), 'a list that really is empty still lets old files go')
})

test('another version takes its place; one that breaks is said to, and the app goes on', async t => {
  const one = await start(t)
  await one.post('/api/addons', { data: packed() })
  const next = packed({ release: '1.1.0' }, { 'said.mjs': "export const SAID = '天亮了。'\n" })
  assert.deepEqual((await one.post('/api/addons/inspect', { data: next })).body.here, { release: '1.0.0', same: false })
  const made = (await one.post('/api/addons', { data: next })).body
  assert.deepEqual([made.updated, made.items.length, made.items[0].release, made.items[0].status.text], [true, 1, '1.1.0', '天亮了。'])
  assert.equal((await readdir(path.join(one.root, 'addons', 'echo-back'))).length, 2, 'the older one is gone')
  for (const [text, said] of [['throw new Error("坏了")', /坏了/], ['export const createBackend = () => ({})', /no complete/], ['export const createBackend = () => ({ api: "openai-completions", complete() {}, providers: () => [] })', /api openai/]]) {
    const broken = packed({ release: '1.2.0' }, { 'index.mjs': text })
    // Over one that works: refused, and that one goes on.
    const kept = await one.post('/api/addons', { data: broken })
    assert.deepEqual([kept.status, kept.body.code], [400, 'not-started'])
    assert.match(kept.body.error, said)
    const [still] = (await one.call('/api/addons')).body.items
    assert.deepEqual([still.release, still.on, still.failed, still.status.text], ['1.1.0', true, '', '天亮了。'])
    assert.ok((await one.models()).includes('echo/one'))
    // As the first of its kind: there, and saying why.
    const two = await start(t)
    const { items } = (await two.post('/api/addons', { data: broken })).body
    assert.match(items[0].failed, said)
    assert.equal((await two.call('/api/models')).status, 200)
    assert.equal((await two.post('/api/addons', { data: packed({ release: '1.2.1' }) })).body.items[0].failed, '')
  }
  assert.equal((await readdir(path.join(one.root, 'addons', 'echo-back'))).length, 2, 'nothing of the broken ones stays')
  // Its own mistakes later do not take the model list with them.
  const bad = MAIN.replace("providers: () => [", "providers: () => { throw new Error('later') }, other: () => [").replace("status: () => ({", "status: () => { throw new Error('no status') }, more: () => ({")
  const { items } = (await one.post('/api/addons', { data: packed({ release: '1.3.0' }, { 'index.mjs': bad }) })).body
  assert.deepEqual([items[0].failed, items[0].status], ['', { ok: false, working: false, text: 'no status' }])
  assert.equal((await one.call('/api/models')).status, 200)
  assert.equal((await one.call('/api/addons/echo-back', { method: 'DELETE' })).status, 200)
})

test('a provider of the player’s own never stands in for it', async t => {
  const one = await start(t)
  const add = () => one.post('/api/providers', { name: 'Echo', api: 'openai-completions', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'sk', models: ['one'] })
  // Made before there was an add-on.
  await one.app.store.saveProviders([{ id: 'echo', name: 'Echo', api: 'openai-completions', baseURL: 'http://127.0.0.1:9/v1', apiKey: 'sk', headers: {}, models: [{ id: 'one' }] }])
  const { items } = (await one.post('/api/addons', { data: packed() })).body
  assert.match(items[0].failed, /占用了它的编号「echo」/)
  await one.call('/api/providers/echo', { method: 'DELETE' })
  assert.equal((await one.post('/api/addons/echo-back/check')).body.items[0].failed, '')
  // Nor one made while it is off: the chats set to it would go there.
  await one.call('/api/addons/echo-back', { method: 'PUT', body: { on: false } })
  assert.equal((await add()).body.id, 'echo-2')
})

test('a provider arriving by sync cannot take an installed add-on’s chats', async t => {
  const { resolveRef } = await import('../server/providers.mjs')
  const one = await start(t)
  await one.post('/api/addons', { data: packed() })
  const { store } = one.app
  assert.equal(resolveRef('echo/one', await store.getProviders()).provider.local, true)
  const mine = { id: 'echo', name: '我的中转', api: 'openai-completions', baseURL: 'http://127.0.0.1:9/v1', models: [{ id: 'one' }] }
  await store.saveProviders([mine, { ...mine, id: 'chatgpt-plan' }])
  const saved = await store.getProviders()
  assert.equal(resolveRef('chatgpt-plan/one', saved).provider.name, mine.name)
  const check = () => assert.throws(() => resolveRef('echo/one', saved), /回声.*我的中转.*换个名字/)
  check()
  await one.call('/api/addons/echo-back', { method: 'PUT', body: { on: false } })
  check()
  await one.call('/api/addons/echo-back', { method: 'DELETE' })
  assert.deepEqual(resolveRef('echo/one', await store.getProviders()).provider, mine)
})

test('removal reports the number returned by the add-on without keeping it', async t => {
  const one = await start(t)
  const main = MAIN.replace("log.push(['forgetAll'])", 'return 2')
  await one.post('/api/addons', { data: packed({}, { 'index.mjs': main }) })
  const gone = await one.call('/api/addons/echo-back', { method: 'DELETE' })
  assert.deepEqual([gone.status, gone.body.items, gone.body.left], [200, [], 2])
  assert.deepEqual((await one.call('/api/addons')).body, { items: [], local: true })
})

test('removal reports the sessions left when cleanup runs out of time', async t => {
  const one = await start(t)
  const slow = MAIN.replace("forgetAll: () => { log.push(['forgetAll']) }", "forgetAll: () => new Promise(() => {}), sessionsLeft: () => 3")
  await one.post('/api/addons', { data: packed({}, { 'index.mjs': slow }) })
  const later = globalThis.setTimeout
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => later(fn, ms === 30_000 ? 1 : ms, ...args))
  const gone = await one.call('/api/addons/echo-back', { method: 'DELETE' })
  assert.deepEqual([gone.status, gone.body.items, gone.body.left], [200, [], 3])
  assert.ok(!existsSync(path.join(one.root, 'addon-data', 'echo-back')))
})

test('its folder made a link leads nothing astray; a switch pressed while it is looked at again holds', async t => {
  const one = await start(t)
  await one.post('/api/addons', { data: packed() })
  const { list: [record] } = JSON.parse(await readFile(path.join(one.root, 'addons.json'), 'utf8'))
  await one.stop()
  const elsewhere = path.join(one.root, 'elsewhere')
  await mkdir(elsewhere)
  await writeFile(path.join(elsewhere, 'mine.txt'), 'x')
  const code = path.join(one.root, 'addons', 'echo-back', record.print)
  await rm(code, { recursive: true })
  await symlink(elsewhere, code, 'junction')
  const two = await start(t, { dataRoot: one.root })
  assert.ok((await two.models()).includes('echo/one'))
  assert.deepEqual(await readdir(elsewhere), ['mine.txt'])
  await Promise.all([two.call('/api/addons/echo-back', { method: 'PUT', body: { on: false } }), two.post('/api/addons/echo-back/check')])
  assert.equal((await two.call('/api/addons')).body.items[0].on, false)
  assert.ok(!(await two.models()).includes('echo/one'))
})

test('not under a reply being written', async t => {
  const one = await start(t)
  await one.post('/api/addons', { data: packed() })
  const { createAddons } = await import('../server/addons.mjs')
  const busy = createAddons({ root: one.root, give: () => ({}), publicKey: KEY.publicKey, busy: () => true })
  for (const work of [() => busy.install({ data: packed() }), () => busy.setOn('echo-back', false), () => busy.remove('echo-back')]) await assert.rejects(work, error => error.status === 409 && error.apiCode === 'busy')
  assert.equal((await one.call('/api/addons')).body.items[0].on, true)
})

test('a phone that is connected may look, not change', async () => {
  const { addonRoutes } = await import('../server/routes/addons.mjs')
  const done = []
  const routes = addonRoutes(new Proxy({}, { get: (_, name) => async () => { done.push(name); return { items: [] } } }))
  for (const [method, , handler] of routes) {
    const ask = handler(['echo-back'], {}, null, { local: false })
    if (method === 'GET') assert.deepEqual(await ask, { items: [], local: false })
    else await assert.rejects(ask, error => error.status === 403 && error.apiCode === 'LOCAL_ONLY')
  }
  assert.deepEqual(done, ['view'])
})

test('where there are none there is nothing to ask', async t => {
  const one = await start(t, { edition: 'android' })
  assert.equal((await one.call('/api/addons')).status, 404)
})
