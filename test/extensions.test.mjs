// 扩展 on the server (server/extensions.mjs, plans/86 第 3 节): what a .cicaext may be, installing and updating, on by
// device, the note of a start under way, going back and undoing that, deleting and undoing that, ctx.storage, serving,
// and the backup's own kind.
import assert from 'node:assert/strict'
import test from 'node:test'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createBackup } from '../server/backup.mjs'
import { createZipWriter } from '../server/backup-zip.mjs'
import { cardRaw, rawOfPicture, withoutCard, writeCardPng } from '../server/cards.mjs'
import { featuresOf } from '../server/edition.mjs'
import { createExtensions } from '../server/extensions.mjs'
import { createApp } from '../server/http.mjs'
import { zipEntries } from '../server/update/zip.mjs'

// The app's own version, major and minor: an extension tried on this one.
const NOW = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')).version.split('.').slice(0, 2).join('.')
const manifest = more => ({ format: 'cicatavern-extension', version: 1, id: 'big-bubbles', name: '大气泡', release: '1.0.0', about: '换掉消息气泡', main: 'index.js', style: 'style.css', app: { min: '4.0', tested: NOW }, ...more })
const pack = (more = {}, files = {}) => zipEntries(Object.entries({ 'manifest.json': JSON.stringify(manifest(more)), 'index.js': 'export function activate() {}', 'style.css': '.msg{}', ...files }).filter(([, text]) => text !== null).map(([name, text]) => ({ name, data: Buffer.from(text) }))).toString('base64')
const CHAT = (text, updatedAt = '2026-11-03T00:00:00.000Z') => ({ id: 't1', title: '夜', cardId: 'c1', createdAt: updatedAt, updatedAt, bookIds: [], nodes: { root: { id: 'root', parent: null, role: 'system' }, n1: { id: 'n1', parent: 'root', role: 'assistant', text } } })

async function start(t, { edition = 'release', prepare } = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'extensions-'))
  await prepare?.(dataRoot)
  const app = createApp({ dataRoot, proxy: 'off', edition })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(base + pathname, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const post = (pathname, body = {}) => call(pathname, { method: 'POST', body })
  const put = (pathname, body = {}) => call(pathname, { method: 'PUT', body })
  const at = rel => path.join(dataRoot, ...rel.split('/'))
  const write = async (rel, data) => {
    await mkdir(path.dirname(at(rel)), { recursive: true })
    await writeFile(at(rel), typeof data === 'string' || Buffer.isBuffer(data) ? data : JSON.stringify(data))
  }
  const text = async () => (await app.store.getChat('t1')).nodes.n1.text
  return { app, base, dataRoot, call, post, put, at, write, text }
}
const begin = one => one.post('/api/extensions/start', { device: 'pc' }).then(answer => answer.body)

test('only the editions that say so have extensions', async t => {
  for (const edition of ['personal', 'release', 'android']) assert.equal(featuresOf(edition).extensions, true, edition)
  const one = await start(t)
  assert.equal((await one.call('/api/status')).body.extensions, 0)
})

test('what a file has to be', async t => {
  const one = await start(t)
  const refused = async (data, code) => {
    const { status, body } = await one.post('/api/extensions/inspect', { data })
    assert.equal(body.code, code, JSON.stringify(body))
    assert.ok(status >= 400 && /[\u4e00-\u9fff]/.test(body.error))
    assert.equal((await one.post('/api/extensions', { data, device: 'pc' })).body.code, code)
  }
  await refused(Buffer.from('no zip').toString('base64'), 'not-extension')
  await refused(zipEntries([{ name: 'a.txt', data: Buffer.from('a') }]).toString('base64'), 'not-extension')
  await refused(pack({ format: 'cicatavern-plugin' }), 'not-extension')
  await refused(pack({ version: 2 }), 'newer')
  await refused(pack({ id: 'Big Bubbles' }), 'not-extension')
  await refused(pack({ id: 'con' }), 'not-extension')
  await refused(pack({ main: 'gone.js' }), 'not-extension')
  await refused(pack({ style: 'gone.css' }), 'not-extension')
  await refused(pack({ app: { min: '9.1' } }), 'needs-app')
  for (const name of ['../out.js', '/etc/x.js', 'a/../../b.js', 'C:/x.js', 'nul:/x']) await refused(pack({}, { [name]: 'x' }), 'bad-path')
  // Small on disk, far too large unpacked.
  const parts = []
  const zip = createZipWriter(async part => { parts.push(part) })
  await zip.addBuffer('manifest.json', Buffer.from(JSON.stringify(manifest())))
  for (let i = 0; i < 3; i++) await zip.addBuffer(`${i}.txt`, Buffer.alloc(40 * 1024 * 1024))
  await zip.finish()
  await refused(Buffer.concat(parts).toString('base64'), 'too-big')
  assert.deepEqual(await readdir(one.at('extensions')).catch(() => []), [])
  // Zipped with its folder, and a Mac's own files in it.
  const inFolder = zipEntries([['big/manifest.json', JSON.stringify(manifest())], ['big/index.js', '1'], ['big/style.css', ''], ['__MACOSX/big/._index.js', 'x']].map(([name, text]) => ({ name, data: Buffer.from(text) }))).toString('base64')
  const seen = (await one.post('/api/extensions/inspect', { data: inFolder })).body
  assert.deepEqual([seen.id, seen.files, seen.tested, seen.here], ['big-bubbles', 3, true, null])
})

test('installed on for the device it was installed on, served at an address of its version', async t => {
  const one = await start(t)
  const made = await one.post('/api/extensions', { data: pack(), device: 'pc' })
  assert.equal(made.status, 200, JSON.stringify(made.body))
  assert.deepEqual(made.body.items.map(item => [item.id, item.on, item.tested, Boolean(item.before)]), [['big-bubbles', true, true, true]])
  assert.equal((await one.call('/api/extensions?device=phone')).body.items[0].on, false)
  assert.equal((await one.call('/api/status')).body.extensions, 1)
  assert.deepEqual((await one.post('/api/extensions/start', { device: 'phone' })).body.load, [])
  const { load } = await begin(one)
  assert.match(load[0].main, /^\/extensions\/big-bubbles\/[0-9a-f]{16}\/index\.js$/)
  const res = await fetch(one.base + load[0].main)
  assert.equal(await res.text(), 'export function activate() {}')
  assert.match(res.headers.get('content-type'), /^text\/javascript/)
  assert.match(res.headers.get('cache-control'), /immutable/)
  for (const bad of ['/extensions/big-bubbles/0000000000000000/index.js', load[0].main.replace('index.js', '..%2f..%2f..%2fsettings.json'), load[0].main.replace('index.js', 'gone.js')]) assert.equal((await fetch(one.base + bad)).status, 404, bad)
})

test('an update keeps the version before; the same file again changes nothing', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  const first = (await one.call('/api/extensions?device=pc')).body.items[0]
  assert.equal((await one.post('/api/extensions/inspect', { data: pack() })).body.here.same, true)
  const again = (await one.post('/api/extensions', { data: pack(), device: 'phone' })).body
  assert.equal(again.items[0].before.at, first.before.at, 'the snapshot from before it was first installed is worth more')
  const updated = (await one.post('/api/extensions', { data: pack({ release: '1.1.0' }, { 'index.js': '2' }), device: 'pc' })).body
  assert.deepEqual([updated.updated, updated.items[0].release, updated.items[0].before.release, updated.items[0].before.first], [true, '1.1.0', '1.0.0', false])
  await one.post('/api/extensions', { data: pack({ release: '1.2.0' }, { 'index.js': '3' }), device: 'pc' })
  assert.equal((await readdir(one.at('extensions/big-bubbles'))).length, 2, 'the one before and this one')
})

test('a cut-off install leaves the old version working', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  // The folder of the new version cannot be made: a file stands in its place's way.
  const list = JSON.parse(await readFile(one.at('extensions.json'), 'utf8'))
  await rm(one.at('extensions/big-bubbles'), { recursive: true })
  await writeFile(one.at('extensions/big-bubbles'), 'in the way')
  const failed = await one.post('/api/extensions', { data: pack({ release: '2.0.0' }), device: 'pc' })
  assert.ok(failed.status >= 400)
  assert.deepEqual(JSON.parse(await readFile(one.at('extensions.json'), 'utf8')), list)
  assert.deepEqual((await readdir(one.at('extension-snapshots/big-bubbles'))).sort(), ['before.json', 'before.zip'])
})

test('a start not struck off: the next goes without them until the player says', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  await one.post('/api/extensions', { data: pack({ id: 'second', name: '第二个' }), device: 'pc' })
  let begun = await begin(one)
  assert.equal(begun.load.length, 2)
  await one.put('/api/extensions/device', { device: 'pc', ran: begun.at })
  begun = await begin(one)
  assert.equal(begun.load.length, 2, 'struck off: as ever')
  for (let i = 0; i < 2; i++) {
    const stopped = await begin(one)
    assert.deepEqual([stopped.load, stopped.stopped.why, stopped.stopped.latest], [[], 'unfinished', { id: 'second', name: '第二个' }], 'and stays so over a reload')
  }
  assert.equal((await one.call('/api/extensions?device=pc')).body.stopped.why, 'unfinished')
  assert.equal((await one.call('/api/extensions?device=phone')).body.stopped, null, 'this device only')
  // Only the last one off, the rest tried again.
  await one.put('/api/extensions/device', { device: 'pc', set: { second: false }, again: true })
  begun = await begin(one)
  assert.deepEqual(begun.load.map(item => item.id), ['big-bubbles'])
  // A second window took the first one's start for one that failed; the first says it got through.
  assert.equal((await begin(one)).stopped.why, 'unfinished')
  await one.put('/api/extensions/device', { device: 'pc', ran: begun.at })
  assert.equal((await begin(one)).load.length, 1)
})

test('the third start within two minutes goes without them on the phone app, and only there', async t => {
  const through = async (one, device) => {
    const begun = (await one.post('/api/extensions/start', { device })).body
    if (begun.at) await one.put('/api/extensions/device', { device, ran: begun.at })
    return begun
  }
  const phone = await start(t, { edition: 'android' })
  await phone.post('/api/extensions', { data: pack(), device: 'one' })
  // Its address, and so the name it gives itself, changes from start to start: one device all the same.
  assert.equal((await through(phone, 'one')).load.length, 1)
  assert.equal((await through(phone, 'two')).load.length, 1)
  assert.equal((await through(phone, 'three')).stopped.why, 'restarts')
  await phone.put('/api/extensions/device', { device: 'four', again: true })
  assert.equal((await through(phone, 'five')).load.length, 1)
  const desktop = await start(t)
  await desktop.post('/api/extensions', { data: pack(), device: 'pc' })
  for (let i = 0; i < 5; i++) assert.equal((await through(desktop, 'pc')).load.length, 1)
})

test('not tried on this major version: off once the app has moved on, said once, and the player may have it on', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack({ app: { tested: '3.2' } }), device: 'pc' })
  assert.equal((await one.call('/api/extensions?device=pc')).body.items[0].tested, false)
  assert.equal((await begin(one)).load.length, 1, 'switched on under this version')
  const devices = JSON.parse(await readFile(one.at('extensions-devices.json'), 'utf8'))
  devices.pc = { on: { 'big-bubbles': 3 }, run: null, starts: [] }
  await one.write('extensions-devices.json', devices)
  const begun = await begin(one)
  assert.deepEqual([begun.load, begun.outdated], [[], [{ id: 'big-bubbles', name: '大气泡' }]])
  assert.deepEqual((await begin(one)).outdated, [], 'once')
  await one.put('/api/extensions/device', { device: 'pc', set: { 'big-bubbles': true } })
  assert.equal((await begin(one)).load.length, 1)
})

test('a page that keeps loading itself again: without them after a few, on a computer as well', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  const left = async () => {
    const begun = await begin(one)
    if (begun.at) await one.put('/api/extensions/device', { device: 'pc', ran: begun.at, left: true })
    return begun
  }
  for (let i = 0; i < 4; i++) assert.equal((await left()).load.length, 1)
  // One that ran its time: they are counted anew.
  await one.put('/api/extensions/device', { device: 'pc', ran: (await begin(one)).at })
  for (let i = 0; i < 5; i++) assert.equal((await left()).load.length, 1)
  for (let i = 0; i < 2; i++) assert.equal((await left()).stopped.why, 'reloads')
  await one.put('/api/extensions/device', { device: 'pc', again: true })
  assert.equal((await left()).load.length, 1)
})

test('tried on this major version but not on this one: told, and it runs', async t => {
  const one = await start(t)
  const at = version => createExtensions(one.app.store, { version, backup: () => createBackup(one.app.store) })
  const tested = async (version, app) => (await at(version).inspect({ data: pack({ app }) })).tested
  assert.deepEqual([await tested('4.0.3', { tested: '4.0' }), await tested('4.1.2', { tested: '4.0' }), await tested('4.1.2', { tested: '4.1' }), await tested('4.1.2', { tested: '4' }), await tested('4.1.2', { tested: '5.0' })], [true, false, true, true, true])
  const later = at('4.1.2')
  assert.equal((await later.install({ data: pack({ app: { tested: '4.0' } }), device: 'pc', snapshot: false })).items[0].tested, false)
  const begun = await later.start({ device: 'pc' })
  assert.deepEqual([begun.load.length, begun.outdated], [1, []])
})

test('the app closed in the middle of going back: the next start finishes it, and the way back to the present is there', async t => {
  const one = await start(t, { prepare: async root => {
    for (const [rel, data] of [['chats/t1.json', CHAT('从前')], ['cards/c1/card.json', { id: 'c1', name: '雨宿', importedAt: '2026-11-01T00:00:00.000Z', description: '', creatorNotes: '', firstMes: '', alternateGreetings: [], tags: [], worldbookIds: [] }]]) {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true })
      await writeFile(path.join(root, rel), JSON.stringify(data))
    }
  } })
  const { store } = one.app
  const said = async words => store.saveChat({ ...(await store.getChat('t1')), nodes: CHAT(words).nodes })
  const backup = createBackup(store, {})
  const extensions = createExtensions(store, { version: '4.0.0', backup: () => backup })
  // Another process whose restoring never comes to an end, killed in it.
  const cutOff = async undo => {
    const code = `
      const [{ createStore }, { createBackup }, { createExtensions }] = await Promise.all(['store', 'backup', 'extensions'].map(name => import(new URL(name + '.mjs', ${JSON.stringify(new URL('../server/', import.meta.url).href)}))))
      const store = createStore(${JSON.stringify(one.dataRoot)})
      const backup = createBackup(store, {})
      setInterval(() => {}, 1000)
      await createExtensions(store, { version: '4.0.0', backup: () => ({ ...backup, restoreText: () => new Promise(() => {}) }) }).back('big-bubbles', { undo: ${undo} })`
    const child = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: 'inherit' })
    const gone = new Promise(resolve => child.once('exit', resolve))
    while (child.exitCode === null && !JSON.parse(await readFile(one.at('extension-snapshots/big-bubbles/undo.json'), 'utf8').catch(() => '{}')).going) await new Promise(resolve => setTimeout(resolve, 20))
    child.kill('SIGKILL')
    await gone
  }
  await extensions.install({ data: pack(), device: 'pc' })
  await said('后来的')
  await cutOff(false)
  const again = () => createExtensions(store, { version: '4.0.0', backup: () => backup }).settle()
  await again()
  assert.equal(await one.text(), '从前')
  assert.equal((await extensions.view('pc')).items[0].on, false)
  await said('退回以后又写了')
  await again()
  assert.equal(await one.text(), '退回以后又写了', 'finished once, not at every start')
  await cutOff(true)
  await again()
  assert.equal(await one.text(), '后来的')
  await extensions.back('big-bubbles', { undo: true })
  assert.equal(await one.text(), '退回以后又写了')
  assert.deepEqual((await readdir(one.at('extension-snapshots/big-bubbles'))).sort(), ['before.json', 'before.zip', 'undo.json', 'undo.zip'])
  // Closed after the first of the two files was moved aside: nothing was put back yet, and the way to it is still there.
  await rename(one.at('extension-snapshots/big-bubbles/undo.zip'), one.at('extension-snapshots/big-bubbles/from.zip'))
  await again()
  assert.ok((await extensions.view('pc')).items[0].undo)
  await extensions.back('big-bubbles', { undo: true })
  assert.equal(await one.text(), '后来的')
})

test('going back: a card made since keeps its preset, one that had no SillyTavern JSON has none again', async t => {
  const one = await start(t)
  const { store } = one.app
  const png = writeCardPng(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), { spec: 'chara_card_v3', data: { character_version: '9' } })
  const cardOf = (id, more) => ({ id, name: id, importedAt: '2026-11-01T00:00:00.000Z', description: '', creatorNotes: '', firstMes: '', alternateGreetings: [], tags: [], worldbookIds: [], ...more })
  await store.savePreset({ id: 'p1', name: '细写', prompts: [], params: {}, regexScripts: [], importedAt: '2026-01-01' })
  await store.saveCard(cardOf('c1'), withoutCard(png))
  await store.saveCard(cardOf('c2'))
  await store.saveSettings({ cardPresets: { c1: 'p1' } })
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  // Written since: into its picture, or beside it; a card made since; and one of then given a preset.
  await one.write('cards/c1/avatar.png', png)
  await one.write('cards/c2/source.json', { data: { character_version: '9' } })
  await store.saveCard(cardOf('c3'))
  await store.saveSettings({ cardPresets: { c1: 'p1', c2: 'p1', c3: 'p1', c4: 'gone' } })
  const back = await one.post('/api/extensions/big-bubbles/back', { device: 'pc' })
  assert.deepEqual([back.body.report.failed, back.body.report.skipped], [[], []])
  assert.deepEqual((await store.getSettings()).cardPresets, { c1: 'p1', c3: 'p1' })
  assert.deepEqual([await cardRaw(store, await store.getCard('c1')), await cardRaw(store, await store.getCard('c2'))], [null, null])
  assert.equal(rawOfPicture(await readFile(one.at('cards/c1/avatar.png'))), null)
})

test('going back to before it, and undoing that: the words, its version, what it kept, where it was on', async t => {
  const one = await start(t, { prepare: async root => {
    for (const [rel, data] of [['chats/t1.json', CHAT('从前')], ['cards/c1/card.json', { id: 'c1', name: '雨宿', importedAt: '2026-11-01T00:00:00.000Z', description: '', creatorNotes: '', firstMes: '', alternateGreetings: [], tags: [], worldbookIds: [] }]]) {
      await mkdir(path.dirname(path.join(root, rel)), { recursive: true })
      await writeFile(path.join(root, rel), JSON.stringify(data))
    }
  } })
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  await one.put('/api/extensions/big-bubbles/storage', { set: { size: 1 } })
  const said = async words => one.app.store.saveChat({ ...(await one.app.store.getChat('t1')), nodes: CHAT(words).nodes })
  await said('玩了一会')
  await one.post('/api/extensions', { data: pack({ release: '1.1.0' }, { 'index.js': '2' }), device: 'phone' })
  await one.put('/api/extensions/big-bubbles/storage', { set: { size: 9 } })
  await said('坏了')
  const back = await one.post('/api/extensions/big-bubbles/back', { device: 'pc' })
  assert.equal(back.status, 200, JSON.stringify(back.body))
  assert.deepEqual(back.body.report, { failed: [], skipped: [], keyless: [] })
  assert.equal(await one.text(), '玩了一会')
  const item = back.body.items[0]
  assert.deepEqual([item.release, item.on, Boolean(item.undo)], ['1.0.0', true, true])
  assert.equal((await one.call('/api/extensions?device=phone')).body.items[0].on, false)
  assert.deepEqual((await one.call('/api/extensions/big-bubbles/storage')).body.data, { size: 1 })
  const begun = await begin(one)
  assert.equal(await (await fetch(one.base + begun.load[0].main)).text(), 'export function activate() {}')
  // Undone, with a floor written since: that one can be come back to as well.
  await said('退回以后又写了')
  const undone = await one.post('/api/extensions/big-bubbles/back', { undo: true, device: 'phone' })
  assert.equal(undone.status, 200, JSON.stringify(undone.body))
  assert.equal(await one.text(), '坏了')
  assert.deepEqual([undone.body.items[0].release, undone.body.items[0].on], ['1.1.0', true])
  assert.deepEqual((await one.call('/api/extensions/big-bubbles/storage')).body.data, { size: 9 })
  await one.post('/api/extensions/big-bubbles/back', { undo: true })
  assert.equal(await one.text(), '退回以后又写了')
})

test('back to before it was first installed: it stays in the list, off everywhere', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  await one.app.store.saveSettings({ replyLength: 900 })
  const { body } = await one.post('/api/extensions/big-bubbles/back', { device: 'pc' })
  assert.deepEqual([body.items.length, body.items[0].on, body.items[0].before.first], [1, false, true])
  assert.equal((await one.app.store.getSettings()).replyLength, 0)
  assert.equal((await one.post('/api/extensions/gone/back')).body.code, 'not-found')
})

test('no snapshot could be made: it says so, and goes on only when told to', async t => {
  const one = await start(t)
  await one.write('extension-snapshots', 'a file where the folder should be')
  const failed = await one.post('/api/extensions', { data: pack(), device: 'pc' })
  assert.equal(failed.body.code, 'snapshot-failed')
  assert.equal((await one.call('/api/extensions')).body.items.length, 0)
  const made = await one.post('/api/extensions', { data: pack(), device: 'pc', snapshot: false })
  assert.deepEqual([made.status, made.body.items[0].before], [200, null])
})

test('deleted, it can come back until the next start; then nothing of it is left', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  await one.put('/api/extensions/big-bubbles/storage', { set: { a: 1 } })
  const gone = (await one.call('/api/extensions/big-bubbles?device=pc', { method: 'DELETE' })).body
  assert.deepEqual([gone.items, gone.removed.map(item => item.id)], [[], ['big-bubbles']])
  assert.deepEqual((await begin(one)).load, [])
  const back = (await one.post('/api/extensions/big-bubbles/undo', { device: 'pc' })).body
  assert.deepEqual([back.items[0].on, Boolean(back.items[0].before), back.removed], [true, true, []])
  assert.deepEqual((await one.call('/api/extensions/big-bubbles/storage')).body.data, { a: 1 })
  await one.call('/api/extensions/big-bubbles', { method: 'DELETE' })
  const app = createApp({ dataRoot: one.dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  app.network.stop()
  server.close()
  for (const rel of ['extensions/big-bubbles', 'extension-data/big-bubbles.json', 'extension-snapshots/big-bubbles']) assert.equal(await stat(one.at(rel)).catch(() => null), null, rel)
  assert.equal((await one.post('/api/extensions/big-bubbles/undo')).body.code, 'gone')
})

test('what it keeps: key by key, two pages at once losing nothing', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack(), device: 'pc' })
  await Promise.all(Array.from({ length: 8 }, (_, i) => one.put('/api/extensions/big-bubbles/storage', { set: { [`k${i}`]: i } })))
  const { data } = (await one.put('/api/extensions/big-bubbles/storage', { unset: ['k0'] })).body
  assert.deepEqual(Object.keys(data).sort(), ['k1', 'k2', 'k3', 'k4', 'k5', 'k6', 'k7'])
  assert.equal((await one.call('/api/extensions/nobody/storage')).status, 404)
})

test('a backup takes them as a kind of their own; read in, they are off on every device', async t => {
  const one = await start(t)
  await one.post('/api/extensions', { data: pack({}, { 'img/杯.png': 'png' }), device: 'pc' })
  await one.put('/api/extensions/big-bubbles/storage', { set: { size: 4 } })
  const rows = (await one.call('/api/backup')).body.kinds.filter(kind => kind.key === 'extensions')
  assert.equal(rows[0].count, 1)
  const made = await one.post('/api/backup/export', { include: ['extensions'] })
  const zip = Buffer.from(await (await fetch(one.base + made.body.path)).arrayBuffer())
  const bring = async (to, conflict) => {
    const res = await fetch(`${to.base}/api/backup/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })
    const found = await res.json()
    await to.post('/api/backup/import', { upload: found.upload, include: ['extensions'], conflict })
    for (;;) {
      const { body } = await to.call('/api/backup/import')
      if (body.state !== 'running') return { found, report: body.report }
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  }
  const two = await start(t)
  assert.equal((await two.call('/api/backup')).body.kinds.some(kind => kind.key === 'extensions'), false, 'no row where there are none')
  let { report } = await bring(two, 'keep')
  assert.deepEqual([report.added.extensions, report.failed], [1, []])
  const item = (await two.call('/api/extensions?device=pc')).body.items[0]
  assert.deepEqual([item.name, item.on], ['大气泡', false])
  await two.put('/api/extensions/device', { device: 'pc', set: { 'big-bubbles': true } })
  const { load } = await begin(two)
  assert.equal(await (await fetch(two.base + load[0].main.replace('index.js', encodeURI('img/杯.png')))).text(), 'png')
  assert.deepEqual((await two.call('/api/extensions/big-bubbles/storage')).body.data, { size: 4 })
  const kept = await bring(two, 'keep')
  assert.deepEqual([kept.report.kept.extensions, kept.found.kinds.find(kind => kind.key === 'extensions').here], [1, 1])
  ;({ report } = await bring(two, 'replace'))
  assert.equal(report.replaced.extensions, 1)
  assert.equal((await two.call('/api/extensions?device=pc')).body.items[0].on, false)
})
