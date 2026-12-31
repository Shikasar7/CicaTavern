// 扩展 from the workshop, on the server (plans/90 第 2、5.1、7 节): listed, installed, updated and taken off as one thing
// in the workshop's list and the extensions' own; a file that is not what the list says is refused; a malicious one is
// locked on every device, by its item or its file, and nothing brings it back running.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buildSource } from '../scripts/workshop-source.mjs'
import { createApp } from '../server/http.mjs'
import { zipEntries } from '../server/update/zip.mjs'
import { appFeatures, checkRequires, cleanItem, newKeyPair, OFFICIAL, OFFICIAL_ADULT, sha256 } from '../server/workshop/format.mjs'

const KEYS = newKeyPair()
const VERSION = '4.0.1'
const zip = files => zipEntries(Object.entries(files).map(([name, text]) => ({ name, data: Buffer.from(text) })))
// The same words, the same bytes (a zip holds the time it was made).
const made = new Map()
const once = (key, make) => made.get(key) ?? made.set(key, make()).get(key)
const pack = (more = {}, files = {}) => once(JSON.stringify([more, files]), () => zip({
  'manifest.json': JSON.stringify({ format: 'cicatavern-extension', version: 1, id: 'big-bubbles', name: '大气泡', release: '1.0.0', about: '换掉消息气泡', app: { min: '4.0', tested: '4.1' }, access: { look: '换掉气泡' }, source: 'https://code.example/bubbles', ...more }),
  'index.js': 'export function activate(ctx) { ctx.onRender(() => {}) }', ...files,
}))
const ITEM = (version = '1.0.0', more = {}, meta = {}, files = {}) => ({
  meta: { id: 'writer.bubbles', type: 'extension', name: '大气泡', version, rating: 'all', fileName: `writer.bubbles-${version}.cicaext`, scripts: { read: true }, ...meta },
  bytes: pack({ release: version, ...more }, files),
})
const BOOK = { meta: { id: 'writer.north', type: 'worldbook', name: '北境', version: '1.0.0', rating: 'all', fileName: 'writer.north-1.0.0.json' }, bytes: Buffer.from(JSON.stringify({ entries: { 0: { uid: 0, key: ['雪'], content: '下雪', comment: '雪' } } })) }
let serial = 0
const source = (items, options = {}) => buildSource({ items, privateKeyPem: KEYS.privateKeyPem, serial: ++serial, ...options })
/** The listing with one item changed after it was made, signed again. */
const altered = (items, change) => {
  const files = source(items)
  const header = JSON.parse(files.get('source.json'))
  const file = header.shards.at(-1).file
  const list = JSON.parse(files.get(file))
  change(list)
  const bytes = Buffer.from(JSON.stringify(list))
  const again = source(items, { override: { shards: [{ ...header.shards.at(-1), sha256: sha256(bytes) }] } })
  again.set(file, bytes)
  return again
}

async function host(t, files) {
  const state = { files, down: false }
  const server = http.createServer((req, res) => {
    const body = state.down ? null : state.files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function tavern(t, base, { edition = 'release', dataRoot = null, thirdParty = false, version = VERSION } = {}) {
  const root = dataRoot ?? await mkdtemp(path.join(tmpdir(), 'tavern-ws-ext-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition, version, workshop: { testAppVersion: version, sources: thirdParty ? [] : [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }], signatureRetryMs: 1 } })
  const server = await app.listen({ port: 0 })
  let closed = false
  const close = async () => {
    if (closed) return
    closed = true
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
  t.after(async () => {
    await close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const url = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${url}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const post = (pathname, body = {}) => call(pathname, { method: 'POST', body })
  if (!dataRoot) {
    await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
    await post('/api/workshop/agree')
    if (!thirdParty) await post('/api/workshop/refresh')
  }
  return {
    app, url, call, post, close, dataRoot: root,
    refresh: async () => (await post('/api/workshop/refresh')).body,
    install: (more = {}) => post('/api/workshop/items/writer.bubbles/install', { device: 'pc', ...more }),
    update: (more = {}) => post('/api/workshop/items/writer.bubbles/update', more),
    local: (bytes, device = 'pc') => post('/api/extensions', { data: bytes.toString('base64'), device }),
    here: async (device = 'pc') => (await call(`/api/extensions?device=${device}`)).body.items,
    installed: async () => (await call('/api/workshop/installed')).body.items,
    start: async (device = 'pc') => (await post('/api/extensions/start', { device })).body,
    set: (set, device = 'pc') => call('/api/extensions/device', { method: 'PUT', body: { device, set } }),
  }
}

test('listed with what it uses; read by a person first; installed on for the one device; one thing in both lists', async t => {
  const served = await host(t, source([ITEM('1.0.0', { access: { look: '换掉气泡', net: '取图' }, hosts: ['pics.example'] }, { scripts: {} }), BOOK]))
  const one = await tavern(t, served.base)
  let item = (await one.call('/api/workshop/items/writer.bubbles')).body
  assert.deepEqual([item.access, item.hosts, item.extension], [{ net: '取图', look: '换掉气泡' }, ['pics.example'], { id: 'big-bubbles', tested: '4.1', source: 'https://code.example/bubbles' }])
  assert.equal(item.requires.app, '4.0.1', 'no older app has them in its workshop')
  assert.deepEqual(item.blocks.map(block => block.code), ['unread'])
  assert.equal((await one.install()).status, 400)

  served.files = source([ITEM('1.0.0', { access: { look: '换掉气泡', net: '取图' }, hosts: ['pics.example'] }), BOOK])
  await one.refresh()
  const preview = (await one.call('/api/workshop/items/writer.bubbles/preview')).body
  assert.deepEqual([preview.blocks, preview.replaces], [[], undefined])
  const done = await one.install()
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.deepEqual([done.body.installed[0].type, done.body.installed[0].localId, done.body.installed[0].status], ['extension', 'big-bubbles', 'latest'])
  const [record] = await one.here()
  assert.deepEqual([record.on, record.workshop, record.access, record.hosts, record.source], [true, { item: 'writer.bubbles', source: 'official', version: '1.0.0' }, { net: '取图', look: '换掉气泡' }, ['pics.example'], 'https://code.example/bubbles'])
  assert.ok(record.before, 'a snapshot first, as from a file')
  assert.equal((await one.here('phone'))[0].on, false)
  assert.deepEqual((await one.start()).load.map(({ id }) => id), ['big-bubbles'])
  // What its record has now is there at the next read and write (cleanRecord).
  await one.call('/api/extensions/device', { method: 'PUT', body: { device: 'pc', set: { 'big-bubbles': true } } })
  const kept = JSON.parse(await readFile(path.join(one.dataRoot, 'extensions.json'), 'utf8')).list[0]
  assert.match(kept.fileSha256, /^[0-9a-f]{64}$/)

  // Deleted in its own window: gone from 已安装 too; brought back there, in both again.
  await one.call('/api/extensions/big-bubbles?device=pc', { method: 'DELETE' })
  assert.deepEqual(await one.installed(), [])
  assert.equal((await one.call('/api/workshop/items/writer.bubbles')).body.installed, null)
  await one.post('/api/extensions/big-bubbles/undo', { device: 'pc' })
  assert.deepEqual((await one.installed()).map(({ id, version, status }) => [id, version, status]), [['writer.bubbles', '1.0.0', 'latest']])
  // Uninstalled in the workshop: gone from its own window.
  assert.equal((await one.post('/api/workshop/installed/check', { ids: ['writer.bubbles'] })).body.items[0].name, '大气泡')
  assert.deepEqual((await one.post('/api/workshop/installed/remove', { ids: ['writer.bubbles'] })).body, { removed: ['writer.bubbles'], failed: [] })
  assert.deepEqual([await one.here(), await one.installed()], [[], []])
})

test('a file that is not what the list says is not installed, and why is said', async t => {
  const served = await host(t, source([ITEM()]))
  const one = await tavern(t, served.base)
  const refused = async (files, words) => {
    served.files = files
    await one.refresh()
    const { status, body } = await one.install()
    assert.ok(status >= 400, JSON.stringify(body))
    assert.match(body.error, words)
    assert.deepEqual(await one.here(), [])
  }
  // One byte of the file another.
  const files = source([ITEM()])
  const name = [...files.keys()].find(key => key.endsWith('.cicaext'))
  const bytes = Buffer.from(files.get(name))
  bytes[40] ^= 1
  await refused(new Map(files).set(name, bytes), /指纹对不上/)
  await refused(altered([ITEM()], ([item]) => { item.extension.id = 'other' }), /清单里写的是「other」/)
  await refused(altered([ITEM()], ([item]) => { item.version = '1.2.0' }), /这个文件的版本是 1\.0\.0，清单里写的是 1\.2\.0/)
  await refused(altered([ITEM()], ([item]) => { item.access = { look: '只换颜色' } }), /「会用到什么」和清单里的不一样/)
  await refused(altered([ITEM()], ([item]) => { item.hosts = ['x.example'] }), /「会用到什么」和清单里的不一样/)
  // The publishing tool itself refuses to make such a list.
  assert.throws(() => source([ITEM('1.0.0', { release: '2.0.0' })]), /两个要一样/)
  assert.throws(() => source([ITEM(), { ...ITEM(), meta: { ...ITEM().meta, id: 'other.bubbles', fileName: 'other.bubbles-1.0.0.cicaext' } }]), /一个编号只能属于一个条目/)
})

test('the same id from a file: said first, its settings kept; a file over the workshop\'s is no longer the workshop\'s', async t => {
  const served = await host(t, source([ITEM()]))
  const one = await tavern(t, served.base)
  await one.local(pack({ release: '0.9.0', name: '我的气泡' }))
  await one.call('/api/extensions/big-bubbles/storage', { method: 'PUT', body: { set: { size: 4 } } })
  assert.deepEqual((await one.call('/api/workshop/items/writer.bubbles/preview')).body.replaces, { name: '我的气泡', release: '0.9.0', workshop: null })
  const asked = await one.install()
  assert.deepEqual([asked.status, asked.body.replaces.name], [409, '我的气泡'])
  assert.equal((await one.here())[0].release, '0.9.0')
  assert.equal((await one.install({ replaceOther: true })).status, 200)
  assert.deepEqual([(await one.here())[0].workshop.item, (await one.call('/api/extensions/big-bubbles/storage')).body.data], ['writer.bubbles', { size: 4 }])
  assert.equal((await one.call('/api/workshop/installed')).body.undo, null, 'the one before is its own 退回\'s to bring back')

  // A file of the player's own over it: said by inspect; not the workshop's any more. The workshop's very file: still.
  const own = pack({ release: '1.0.1' })
  assert.equal((await one.post('/api/extensions/inspect', { data: own.toString('base64') })).body.here.workshop, 'writer.bubbles')
  await one.local(ITEM().bytes)
  assert.equal((await one.here())[0].workshop?.item, 'writer.bubbles')
  await one.local(own)
  assert.deepEqual([(await one.here())[0].workshop, await one.installed()], [null, []])
  // Gone back to before that: the workshop's again, in both lists.
  await one.post('/api/extensions/big-bubbles/back', { device: 'pc' })
  assert.deepEqual([(await one.here())[0].workshop.version, (await one.installed()).map(({ version }) => version)], ['1.0.0', ['1.0.0']])
})

test('an update that uses nothing more goes with 全部更新, its switches as they were; one that uses more is asked about', async t => {
  const served = await host(t, source([ITEM(), BOOK]))
  const one = await tavern(t, served.base)
  await one.install()
  await one.set({ 'big-bubbles': true }, 'phone')
  await one.set({ 'big-bubbles': false })
  served.files = source([ITEM('1.1.0', { access: { look: '换掉气泡，加阴影' } }), BOOK])
  await one.refresh()
  let [row] = await one.installed()
  assert.deepEqual([row.status, row.newer.version, row.more], ['update', '1.1.0', null])
  let done = (await one.post('/api/workshop/update-all')).body
  assert.deepEqual([done.updated.map(({ version }) => version), done.skipped], [['1.1.0'], []])
  let [record] = await one.here()
  assert.deepEqual([record.release, record.on, record.before.release, (await one.here('phone'))[0].on, (await one.here('tablet'))[0].on], ['1.1.0', false, '1.0.0', true, false])

  served.files = source([ITEM('1.2.0', { access: { look: '换掉气泡', keys: '读额度' }, hosts: [] }), BOOK])
  await one.refresh()
  ;[row] = await one.installed()
  assert.deepEqual(row.more, { access: ['keys'], hosts: [] })
  done = (await one.post('/api/workshop/update-all')).body
  assert.deepEqual([done.updated, done.skipped.map(({ why }) => why)], [[], ['more']])
  const asked = await one.update()
  assert.deepEqual([asked.status, asked.body.needsConfirm, asked.body.more], [409, true, { access: ['keys'], hosts: [] }])
  assert.equal((await one.here())[0].release, '1.1.0')
  assert.equal((await one.update({ confirmMore: true })).status, 200)
  assert.equal((await one.here())[0].release, '1.2.0')
  // Back to the version before, as the source still lists it.
  served.files = source([{ ...ITEM('1.2.0', { access: { look: '换掉气泡', keys: '读额度' } }), older: [{ version: '1.1.0', name: 'writer.bubbles-1.1.0.cicaext', bytes: ITEM('1.1.0').bytes }] }])
  await one.refresh()
  assert.equal((await one.post('/api/workshop/items/writer.bubbles/rollback')).status, 200)
  ;[record] = await one.here()
  assert.deepEqual([record.release, record.workshop.version, (await one.installed())[0].status], ['1.1.0', '1.1.0', 'update'])
})

test('no snapshot could be made: said, nothing installed; installed without one when told to', async t => {
  const served = await host(t, source([ITEM()]))
  const one = await tavern(t, served.base)
  // A file where its folder should be.
  await writeFile(path.join(one.dataRoot, 'extension-snapshots'), 'x')
  const { status, body } = await one.install()
  assert.deepEqual([status, body.code], [507, 'snapshot-failed'])
  assert.deepEqual([await one.here(), await one.installed()], [[], []])
  assert.equal((await one.install({ snapshot: false })).status, 200)
  assert.equal((await one.here())[0].before, null)
})

const taken = (items, more = {}) => source(items, { revoked: [{ id: 'writer.bubbles', reason: 'malicious', note: '会把密钥发出去', prints: [sha256(ITEM().bytes)], ...more }] })

test('taken down as malicious: off on every device and not to be switched on, told once each, offline too; the same file from a disk refused', async t => {
  const served = await host(t, source([ITEM(), BOOK]))
  const one = await tavern(t, served.base)
  await one.install()
  await one.set({ 'big-bubbles': true }, 'phone')
  served.files = source([BOOK], { revoked: [{ id: 'writer.bubbles', reason: 'author', note: '不做了' }] })
  await one.refresh()
  assert.deepEqual([(await one.here())[0].on, (await one.installed())[0].revoked.reason], [true, 'author'], 'withdrawn for another reason: it goes on running')

  served.files = taken([BOOK])
  await one.refresh()
  for (const device of ['pc', 'phone']) {
    const begun = await one.start(device)
    assert.deepEqual([begun.load, begun.locked], [[], [{ id: 'big-bubbles', name: '大气泡', note: '会把密钥发出去' }]], device)
    await one.call('/api/extensions/device', { method: 'PUT', body: { device, told: ['big-bubbles'] } })
    assert.deepEqual((await one.start(device)).locked, [], device)
    const { status, body } = await one.set({ 'big-bubbles': true }, device)
    assert.deepEqual([status, body.code], [409, 'malicious'])
    assert.equal((await one.here(device))[0].on, false)
  }
  assert.equal((await one.installed())[0].locked, true)
  assert.equal((await one.post('/api/extensions/inspect', { data: ITEM().bytes.toString('base64') })).body.code, 'malicious')
  assert.equal((await one.local(ITEM().bytes)).body.code, 'malicious')

  // Started again with no connection: locked still, by what was last read; the file refused by the record kept for good.
  served.down = true
  await one.close()
  const again = await tavern(t, served.base, { dataRoot: one.dataRoot })
  assert.deepEqual((await again.start()).load, [])
  assert.equal((await again.set({ 'big-bubbles': true })).status, 409)
  await rm(path.join(one.dataRoot, 'workshop', 'cache'), { recursive: true, force: true })
  await again.call('/api/extensions/big-bubbles?device=pc', { method: 'DELETE' })
  assert.equal((await again.local(ITEM().bytes)).body.code, 'malicious')
  // Another version of the author's own, not named: a file as any other.
  assert.equal((await again.local(pack({ release: '3.0.0' }))).status, 200)
  assert.equal((await again.here())[0].on, true)
})

test('installed from a file and named malicious after: locked by the file\'s print', async t => {
  const served = await host(t, source([BOOK]))
  const one = await tavern(t, served.base)
  await one.local(ITEM().bytes)
  await one.local(pack({ id: 'mine' }))
  served.files = taken([BOOK])
  await one.refresh()
  assert.deepEqual((await one.here()).map(({ id, on, locked }) => [id, on, locked?.note ?? null]), [['big-bubbles', false, '会把密钥发出去'], ['mine', true, null]])
})

test('neither going back nor a backup read in lets a locked one go', async t => {
  const served = await host(t, source([ITEM()]))
  const one = await tavern(t, served.base)
  await one.install()
  served.files = source([ITEM('1.1.0')])
  await one.refresh()
  await one.update()
  const backup = async () => {
    const made = await one.post('/api/backup/export', { include: ['extensions'] })
    return Buffer.from(await (await fetch(one.url + made.body.path)).arrayBuffer())
  }
  const before = await backup()
  // Both versions named: the one here, and the one a 退回 brings back with its switches.
  served.files = source([], { revoked: [{ id: 'writer.bubbles', reason: 'malicious', note: '坏' }] })
  await one.refresh()
  assert.ok((await one.here())[0].locked)
  assert.equal((await one.post('/api/extensions/big-bubbles/back', { device: 'pc' })).status, 200)
  let [record] = await one.here()
  assert.deepEqual([record.release, record.on, Boolean(record.locked)], ['1.0.0', false, true])
  await one.post('/api/extensions/big-bubbles/back', { device: 'pc', undo: true })
  ;[record] = await one.here()
  assert.deepEqual([record.release, record.on, Boolean(record.locked)], ['1.1.0', false, true])

  const bring = async (to, zip) => {
    const { upload } = await (await fetch(`${to.url}/api/backup/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })).json()
    await to.post('/api/backup/import', { upload, include: ['extensions'], conflict: 'replace' })
    for (;;) {
      const { body } = await to.call('/api/backup/import')
      if (body.state !== 'running') return body.report
      await new Promise(resolve => setTimeout(resolve, 20))
    }
  }
  // One made before it was named, over it here.
  assert.equal((await bring(one, before)).replaced.extensions, 1)
  assert.ok((await one.here())[0].locked)
  // One made since, on a device that has read no list.
  const locked = await backup()
  const fresh = await tavern(t, 'http://127.0.0.1:9')
  assert.equal((await bring(fresh, locked)).added.extensions, 1)
  ;[record] = await fresh.here()
  assert.deepEqual([Boolean(record.locked), record.workshop.item], [true, 'writer.bubbles'])
  assert.equal((await fresh.set({ 'big-bubbles': true })).status, 409)
})

test('one version named malicious: the version after it is let run once updated', async t => {
  const served = await host(t, source([ITEM()]))
  const one = await tavern(t, served.base)
  await one.install()
  served.files = source([ITEM('1.0.1')], { revoked: [{ id: 'writer.bubbles', versions: ['1.0.0'], reason: 'malicious', note: '1.0.0 被人改过' }] })
  await one.refresh()
  assert.ok((await one.here())[0].locked)
  assert.equal((await one.update()).status, 200)
  const [record] = await one.here()
  assert.deepEqual([record.release, record.locked, record.on], ['1.0.1', null, false], 'switched on by the player, not by itself')
  assert.equal((await one.set({ 'big-bubbles': true })).status, 200)
})

test('from the 成人源 while 成人内容 is closed: it does not run, its switch as it was once it is open again', async t => {
  const adult = newKeyPair()
  const served = await host(t, source([BOOK]))
  const more = await host(t, buildSource({ items: [ITEM('1.0.0', {}, { rating: '18' })], privateKeyPem: adult.privateKeyPem, serial: 1, id: 'adult', ratings: ['18'] }))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-ws-ext-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', version: VERSION, workshop: { testAppVersion: VERSION, sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: served.base }] }], adult: { ...OFFICIAL_ADULT, keys: [adult.publicKey], addresses: [{ name: 'a', base: more.base }] } } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const call = async (pathname, method = 'GET', body) => (await fetch(`http://127.0.0.1:${server.address().port}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) })).json()
  await call('/api/settings', 'PUT', { privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST', {})
  await call('/api/workshop/settings', 'PUT', { adult: true, adultConfirmed: true })
  await call('/api/workshop/refresh', 'POST', {})
  assert.equal((await call('/api/workshop/items/writer.bubbles/install', 'POST', { device: 'pc' })).installed?.[0].localId, 'big-bubbles')
  const runs = async () => (await call('/api/extensions/start', 'POST', { device: 'pc' })).load.length
  assert.equal(await runs(), 1)
  await call('/api/workshop/settings', 'PUT', { adult: false })
  assert.equal(await runs(), 0)
  assert.deepEqual((await call('/api/extensions?device=pc')).items.map(({ held, on }) => [held, on]), [['adult', true]])
  await call('/api/workshop/settings', 'PUT', { adult: true, adultConfirmed: true })
  assert.equal(await runs(), 1)
})

test('where there are no extensions none is listed; from a third-party source none is installed, and why is said', async t => {
  const files = source([ITEM(), BOOK])
  const [listed] = JSON.parse(files.get(JSON.parse(files.get('source.json')).shards[0].file)).filter(item => item.type === 'extension')
  const item = cleanItem(listed)
  const codes = options => checkRequires(item, { version: VERSION, ...options }).blocks.map(block => block.code)
  assert.deepEqual(codes({ features: appFeatures('release', { extensions: true }), official: true }), [])
  assert.deepEqual(codes({ features: appFeatures('ios'), official: true }), ['no-extensions'])
  assert.deepEqual(codes({ features: appFeatures('release', { extensions: true }), official: false }), ['third-party-extension'])
  assert.deepEqual(checkRequires(item, { version: '4.0.0', features: appFeatures('release', { extensions: true }), official: true }).blocks.map(block => block.code), ['app'])
  for (const bad of [{ file: { ...item.file, name: 'x.json' } }, { extension: { id: 'Bad Id' } }, { extension: undefined }]) assert.equal(cleanItem({ ...listed, ...bad }), null)

  const served = await host(t, files)
  const { createWorkshop } = await import('../server/workshop/index.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-ws-ext-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const phone = createWorkshop({ store: { dirs: { root } }, version: VERSION, edition: 'ios', extensions: false, sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: served.base }] }], local: { unchangedCards: async () => [], keepPrints: async () => {} } })
  await phone.agree({})
  await phone.refresh({ force: true })
  assert.deepEqual((await phone.catalog()).items.map(({ type }) => type), ['worldbook'])
  await assert.rejects(phone.detail('writer.bubbles'), { status: 404 })
  await assert.rejects(phone.install('writer.bubbles'), { status: 404 })

  const one = await tavern(t, served.base, { thirdParty: true })
  const link = `${served.base}/source.json`
  assert.equal((await one.post('/api/workshop/sources', { link, print: (await one.post('/api/workshop/sources/inspect', { link })).body.print })).status, 200)
  await one.refresh()
  assert.deepEqual((await one.call('/api/workshop/items/writer.bubbles')).body.blocks.map(block => block.code), ['third-party-extension'])
  const { status, body } = await one.install()
  assert.equal(status, 400)
  assert.match(body.error, /第三方源里的扩展没有人替你读过代码/)
})

test('something else that needs an extension does not bring it in: it says to install that first', async t => {
  const served = await host(t, source([ITEM(), { ...BOOK, meta: { ...BOOK.meta, requires: { items: [{ id: 'writer.bubbles', version: '' }] } } }]))
  const one = await tavern(t, served.base)
  const { status, body } = await one.post('/api/workshop/items/writer.north/install')
  assert.equal(status, 400)
  assert.match(body.error, /它要用扩展「大气泡」：先把那个扩展装上/)
  await one.install()
  assert.equal((await one.post('/api/workshop/items/writer.north/install')).status, 200)
})
