// 多端同步 of what plugins store (server/plugin-data.mjs, plans/91 sync3 3.4): its batches, for all chats and for each,
// and a workshop plugin's localStorage. Row by row the newer wins, and what a device lost or never had is not deleted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rename, rm, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createFrameStorage, frameStorageName } from '../server/frame-storage.mjs'
import { createPluginData } from '../server/plugin-data.mjs'
import { createStore, writeJson } from '../server/store.mjs'
import { createApplier } from '../server/sync/apply.mjs'
import { call } from '../server/sync/channel.mjs'
import { createItems } from '../server/sync/items.mjs'
import { card, chat, instance, legacyHub, nodes, pairedPair } from './sync-helpers.mjs'

const now = async (x, id) => {
  const done = await x.ok(`/api/sync/peers/${id}/now`, { method: 'POST' })
  assert.deepEqual([done.errors, done.conflicts, done.held], [[], 0, 0])
  return done
}
const quietNow = async (x, id) => {
  const done = await now(x, id)
  assert.deepEqual([done.pulled, done.pushed, done.merged, done.deleted], [0, 0, 0, 0])
}
const ITEM = 'maker.phone'
const pluginOf = (id, from, installedAt = '2026-12-01T00:00:00.000Z') => ({ id, name: 'Phone', about: '', on: true, uses: [], hosts: [], pages: {}, from, unreviewed: true, installedAt })
/** The plugin put in under `id` here: from the workshop, from a file, or as a backup of one from the workshop leaves it ('backup'). */
async function install(x, id, from = 'workshop', { installedAt, item = ITEM, source = 'official' } = {}) {
  await x.put('global-scripts.json', { helperList: [], plugins: [pluginOf(id, from === 'file' ? 'file' : 'workshop', installedAt)], scriptPermissions: {} })
  await x.put('global-scripts-text.json', { scripts: [] })
  if (from === 'workshop') await x.put('workshop/installed.json', { items: { [item]: { id: item, type: 'plugin', localId: id, source, version: '1.0.0', serial: 1, fileSha256: 'a'.repeat(64), rating: 'all', history: [] } }, undo: null })
}
const storage = (x, id, body) => x.ok(`/api/plugins/${id}/storage`, { method: 'POST', body: { chat: 'c1', ...body } })
const write = (x, id, entries, to = 'c1') => storage(x, id, { op: 'write', entries: Object.entries(entries), ...(to === '*' ? { scope: 'plugin' } : { chat: to }) })
const rows = async (x, id, from = 'c1') => Object.fromEntries((await storage(x, id, { op: 'read', ...(from === '*' ? { scope: 'plugin' } : { chat: from }) })).entries)
const local = async (x, id) => (await x.ok(`/api/frame-storage/owner?owner=plugin:${id}`)).data
const writeLocal = (x, id, key, value) => x.ok('/api/frame-storage/change', { method: 'POST', body: { owner: `plugin:${id}`, changes: [{ key, value }] } })
const batchRel = id => `frame-storage/batch-${frameStorageName(`plugin:${id}`)}`
const trash = x => x.ok('/api/sync/trash')
const restore = (x, { batch, key }) => x.ok('/api/sync/trash/restore', { method: 'POST', body: { batch, key } })
/** What a store last changed, moved back in time: { [chat or '*']: minutes ago }. */
async function older(x, id, minutes) {
  const file = await x.read(batchRel(id))
  for (const [to, ago] of Object.entries(minutes)) file.batch.at[to][1] = Date.now() - ago * 60_000
  await x.put(batchRel(id), file)
}
const library = async root => {
  await writeJson(path.join(root, 'cards', 'k1', 'card.json'), card('k1', 'K1'))
  await writeJson(path.join(root, 'cards', 'k2', 'card.json'), card('k2', 'K2'))
  for (const [id, of] of [['c1', 'k1'], ['c2', 'k2']]) await writeJson(path.join(root, 'chats', `${id}.json`), chat(id, of, nodes('u0', 'a1')))
}
/** A (listening, with the cards and chats) and B, the chats on both, the plugin put in on each. */
async function both(t, { a: onA = ['pa', 'workshop'], b: onB = ['pb', 'workshop'] } = {}) {
  const pair = await pairedPair(t, { prepareA: library })
  await now(pair.b, pair.idOfA)
  if (onA) await install(pair.a, ...onA)
  if (onB) await install(pair.b, ...onB)
  return { ...pair, sync: () => now(pair.b, pair.idOfA), quiet: () => quietNow(pair.b, pair.idOfA) }
}

test('a workshop plugin with another id on each device: what it keeps for all chats, for one, and its localStorage, both ways', async t => {
  const { a, b, sync, quiet } = await both(t)
  await write(a, 'pa', { contacts: 'Lin', __proto__x: '1' }, '*')
  await write(a, 'pa', { m1: 'hello' })
  await write(b, 'pb', { m9: 'on the other chat' }, 'c2')
  await writeLocal(a, 'pa', 'theme', 'dark')
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) {
    assert.deepEqual([await rows(x, id, '*'), await rows(x, id), await rows(x, id, 'c2'), await local(x, id)], [{ contacts: 'Lin', __proto__x: '1' }, { m1: 'hello' }, { m9: 'on the other chat' }, { theme: 'dark' }])
    assert.deepEqual(await trash(x), [])
  }
  // Only what its own device wrote: nothing under the other's id.
  assert.deepEqual((await readdir(path.join(b.dataRoot, 'frame-storage'))).sort(), [batchRel('pb'), `frame-storage/${frameStorageName('plugin:pb')}`].map(rel => rel.slice(14)).sort())
  await quiet()
  await write(b, 'pb', { m2: 'from the phone' })
  await storage(b, 'pb', { op: 'delete', keys: ['m1'] })
  await writeLocal(b, 'pb', 'theme', 'light')
  assert.equal((await sync()).pushed, 2)
  assert.deepEqual([await rows(a, 'pa'), await local(a, 'pa')], [{ m2: 'from the phone' }, { theme: 'light' }])
  await quiet()
})

test('two devices set up from one backup, which says nothing of the workshop: the plugin has the same id on both, and is known by it', async t => {
  const { a, b, sync, quiet } = await both(t, { a: ['same', 'workshop'], b: ['same', 'backup'] })
  for (const x of [a, b]) {
    await write(x, 'same', { contacts: 'Lin' }, '*')
    await write(x, 'same', { m1: 'hello' })
  }
  // Only the one that does not know of the workshop has any: not sent as the frames' either, whose file has that name on both.
  await writeLocal(b, 'same', 'theme', 'dark')
  await sync()
  assert.deepEqual(await local(a, 'same'), { theme: 'dark' })
  await write(a, 'same', { m2: 'by A' })
  await writeLocal(a, 'same', 'theme', 'by A')
  await sync()
  assert.deepEqual([await rows(b, 'same'), await local(b, 'same')], [{ m1: 'hello', m2: 'by A' }, { theme: 'by A' }])
  await write(b, 'same', { contacts: 'by B' }, '*')
  await writeLocal(b, 'same', 'size', 'by B')
  await sync()
  assert.deepEqual([await rows(a, 'same', '*'), await local(a, 'same')], [{ contacts: 'by B' }, { theme: 'by A', size: 'by B' }])
  await quiet()
})

test('both from the backup, neither knowing of the workshop: the same', async t => {
  const { a, b, sync, quiet } = await both(t, { a: ['same', 'backup'], b: ['same', 'backup'] })
  await write(a, 'same', { m1: 'hello' })
  await writeLocal(a, 'same', 'theme', 'dark')
  await sync()
  assert.deepEqual([await rows(b, 'same'), await local(b, 'same')], [{ m1: 'hello' }, { theme: 'dark' }])
  await quiet()
})

test('the old copy of a backup and one put in from the workshop beside it are two plugins; the one from the workshop is the other device\'s', async t => {
  const { a, b, sync } = await both(t, { a: ['old', 'workshop'], b: ['new', 'workshop'] })
  const scripts = await b.read('global-scripts.json')
  await b.put('global-scripts.json', { ...scripts, plugins: [pluginOf('old', 'workshop'), ...scripts.plugins] })
  await write(a, 'old', { m1: 'A' })
  await write(b, 'old', { m0: 'left alone' })
  await sync()
  assert.deepEqual([await rows(b, 'new'), await rows(b, 'old'), await rows(a, 'old')], [{ m1: 'A' }, { m0: 'left alone' }, { m1: 'A' }])
})

test('a plugin from a file comes with one sync and what it keeps with the next', async t => {
  const { a, b, sync, quiet } = await both(t, { a: ['f1', 'file'], b: null })
  await write(a, 'f1', { contacts: 'Lin' }, '*')
  await write(a, 'f1', { m1: 'hello' })
  await writeLocal(a, 'f1', 'theme', 'dark')
  await sync()
  await sync()
  assert.deepEqual([await rows(b, 'f1', '*'), await rows(b, 'f1'), await local(b, 'f1')], [{ contacts: 'Lin' }, { m1: 'hello' }, { theme: 'dark' }])
  await quiet()
})

test('only one device has the plugin: its data stays there till the other has it too', async t => {
  const { a, b, sync, quiet } = await both(t, { b: null })
  await write(a, 'pa', { m1: 'hello' })
  await quiet()
  await install(b, 'pb')
  await sync()
  assert.deepEqual([await rows(b, 'pb'), await rows(a, 'pa')], [{ m1: 'hello' }, { m1: 'hello' }])
})

test('put in here only now and started before the next sync: what it starts with does not take the place of what the player has on the other device', async t => {
  const { a, b, idOfA, sync, quiet } = await both(t, { b: null })
  await write(a, 'pa', { settings: 'the player\'s', contacts: 'Lin' }, '*')
  await write(a, 'pa', { m1: 'hello' })
  await writeLocal(a, 'pa', 'theme', 'the player\'s')
  await writeLocal(a, 'pa', 'book', 'long')
  await sync()
  await install(b, 'pb', 'workshop', { installedAt: new Date().toISOString() })
  // Only a chat opened between: that compares no more than the chat.
  await b.app.sync.chatOpened('c2')
  await write(b, 'pb', { settings: 'first', tips: 'seen' }, '*')
  await write(b, 'pb', { m1: 'first' })
  await writeLocal(b, 'pb', 'theme', 'first')
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) {
    assert.deepEqual([await rows(x, id, '*'), await rows(x, id), await local(x, id)], [{ settings: 'the player\'s', contacts: 'Lin', tips: 'seen' }, { m1: 'hello' }, { theme: 'the player\'s', book: 'long' }])
  }
  await quiet()
  // The other way round: put in on the listening device, which learns of it as it is asked.
  await install(b, 'pc', 'workshop', { item: 'maker.other', installedAt: new Date().toISOString() })
  await write(b, 'pc', { settings: 'the player\'s' }, '*')
  await writeLocal(b, 'pc', 'theme', 'the player\'s')
  await b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  await install(a, 'pd', 'workshop', { item: 'maker.other', installedAt: new Date().toISOString() })
  await write(a, 'pd', { settings: 'first' }, '*')
  await writeLocal(a, 'pd', 'theme', 'first')
  await sync()
  for (const [x, id] of [[a, 'pd'], [b, 'pc']]) assert.deepEqual([await rows(x, id, '*'), await local(x, id)], [{ settings: 'the player\'s' }, { theme: 'the player\'s' }])
})

test('a plugin from a file that writes as soon as it has come, before its data has: the player\'s stays', async t => {
  const { a, b, sync, quiet } = await both(t, { a: ['f1', 'file'], b: null })
  await write(a, 'f1', { settings: 'the player\'s' }, '*')
  await sync()
  await write(b, 'f1', { settings: 'first' }, '*')
  await sync()
  for (const x of [a, b]) assert.deepEqual(await rows(x, 'f1', '*'), { settings: 'the player\'s' })
  await quiet()
})

/** What `from` has now, as a backup read into `to`. */
async function backUp(from, to) {
  const include = ['cards', 'chats', 'presets']
  const { path: rel } = await from.ok('/api/backup/export', { method: 'POST', body: { include } })
  const zip = Buffer.from(await (await fetch(`${from.base}${rel}`)).arrayBuffer())
  return async () => {
    const sent = await (await fetch(`${to.base}/api/backup/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })).json()
    await to.ok('/api/backup/import', { method: 'POST', body: { upload: sent.upload, include, conflict: 'keep' } })
    for (let i = 0; i < 400; i++) {
      const { state, report } = await to.ok('/api/backup/import')
      if (state === 'done') return assert.deepEqual(report.failed, [])
      await new Promise(resolve => setTimeout(resolve, 25))
    }
    throw new Error('import never ended')
  }
}

test('a device set up from a backup that is older than what the first has played since: the first one\'s is the newer', async t => {
  const { a, b, idOfA, quiet } = await pairedPair(t, { prepareA: library }).then(pair => ({ ...pair, quiet: () => quietNow(pair.b, pair.idOfA) }))
  await install(a, 'pa')
  const ofCard = (x, value) => x.ok('/api/frame-storage/change', { method: 'POST', body: { owner: 'k1', changes: [{ key: 'gold', value }] } })
  const play = async value => {
    await write(a, 'pa', { gold: value }, '*')
    await write(a, 'pa', { gold: value })
    await writeLocal(a, 'pa', 'gold', value)
    await ofCard(a, value)
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  await play('at the backup')
  const read = await backUp(a, b)
  await play('since')
  await read()
  await now(b, idOfA)
  for (const x of [a, b]) {
    assert.deepEqual([await rows(x, 'pa', '*'), await rows(x, 'pa'), await local(x, 'pa'), (await x.ok('/api/frame-storage/owner?owner=k1')).data], Array(4).fill({ gold: 'since' }))
  }
  await quiet()
})

for (const between of [false, true]) {
  test(`uninstalled and put in again on one device: nothing is lost on either, its first settings do not take the place of the player's (${between ? 'with syncs' : 'no sync'} between)`, async t => {
    const { a, b, sync, quiet } = await both(t)
    await write(a, 'pa', { settings: 'the player\'s', contacts: 'Lin' }, '*')
    await write(a, 'pa', { m1: 'hello' })
    await writeLocal(a, 'pa', 'theme', 'the player\'s')
    await sync()
    await b.ok('/api/plugins/pb', { method: 'DELETE' })
    if (between) for (let i = 0; i < 2; i++) await sync()
    await install(b, 'pb2', 'workshop', { installedAt: new Date().toISOString() })
    // It starts, and writes what it starts with.
    await write(b, 'pb2', { settings: 'first', tips: 'seen' }, '*')
    await writeLocal(b, 'pb2', 'theme', 'first')
    await sync()
    for (const [x, id] of [[a, 'pa'], [b, 'pb2']]) {
      assert.deepEqual([await rows(x, id, '*'), await rows(x, id), await local(x, id)], [{ settings: 'the player\'s', contacts: 'Lin', tips: 'seen' }, { m1: 'hello' }, { theme: 'the player\'s' }])
    }
    await quiet()
    // And what is deleted from now on is deleted.
    await storage(b, 'pb2', { op: 'delete', keys: ['m1'] })
    await sync()
    assert.deepEqual(await rows(a, 'pa'), {})
  })
}

test('put in again on the listening device: the same', async t => {
  const { a, b, sync, quiet } = await both(t)
  await write(b, 'pb', { settings: 'the player\'s', contacts: 'Lin' }, '*')
  await write(b, 'pb', { m1: 'hello' })
  await sync()
  await a.ok('/api/plugins/pa', { method: 'DELETE' })
  await install(a, 'pa2', 'workshop', { installedAt: new Date().toISOString() })
  await write(a, 'pa2', { settings: 'first' }, '*')
  await sync()
  for (const [x, id] of [[a, 'pa2'], [b, 'pb']]) assert.deepEqual([await rows(x, id, '*'), await rows(x, id)], [{ settings: 'the player\'s', contacts: 'Lin' }, { m1: 'hello' }])
  await quiet()
})

test('rows changed on both go together, one row changed on both is the newer\'s; the other is in the bin, comes back, and there are three of it at most', async t => {
  const { a, b, sync, quiet } = await both(t)
  await write(a, 'pa', { gold: '1', bag: '-', gone: 'x' })
  await sync()
  await write(a, 'pa', { gold: 'older, by A', map: 'by A' })
  await storage(a, 'pa', { op: 'delete', keys: ['gone'] })
  await write(b, 'pb', { gold: 'newer, by B', bag: 'by B' })
  await older(a, 'pa', { c1: 5 })
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual(await rows(x, id), { gold: 'newer, by B', bag: 'by B', map: 'by A' })
  await quiet()
  assert.deepEqual(await trash(b), [])
  const [row] = await trash(a)
  assert.deepEqual([row.label, row.kind, row.replaced], ['Phone · chat c1', 'chats', true])
  await restore(a, row)
  assert.deepEqual(await rows(a, 'pa'), { gold: 'older, by A', bag: '-', map: 'by A' })
  await sync()
  assert.deepEqual(await rows(b, 'pb'), { gold: 'older, by A', bag: '-', map: 'by A' })
  for (let i = 0; i < 5; i++) {
    await write(a, 'pa', { gold: `A${i}` })
    await older(a, 'pa', { c1: 5 })
    await write(b, 'pb', { gold: `B${i}` })
    await sync()
  }
  assert.equal((await trash(a)).length, 3)
})

test('one chat written a moment ago does not make another, untouched for long, the newer', async t => {
  const { a, b, sync } = await both(t)
  await write(a, 'pa', { gold: '0' })
  await write(a, 'pa', { gold: '0' }, 'c2')
  await sync()
  await write(a, 'pa', { gold: 'long ago, by A' })
  await older(a, 'pa', { c1: 60 })
  await write(b, 'pb', { gold: 'lately, by B' })
  await older(b, 'pb', { c1: 5 })
  await write(a, 'pa', { gold: 'just now, by A' }, 'c2')
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual([await rows(x, id), await rows(x, id, 'c2')], [{ gold: 'lately, by B' }, { gold: 'just now, by A' }])
})

test('two that kept something before they met: all rows stay, of the same the newer; a store of 4.0.0 is as old as its file', async t => {
  const { a, b, sync, quiet } = await both(t)
  const old = async (x, id, kept, minutes) => {
    await x.put(batchRel(id), { owner: `plugin:${id}`, data: {}, batch: { expanded: false, revision: 'r', rows: Object.entries(kept).map(([key, value]) => ['c1', key, value]) } })
    const at = new Date(Date.now() - minutes * 60_000)
    await utimes(x.file(batchRel(id)), at, at)
  }
  await old(a, 'pa', { gold: 'A', a: '1' }, 5)
  await old(b, 'pb', { gold: 'B', b: '1' }, 60)
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual(await rows(x, id), { gold: 'A', a: '1', b: '1' })
  await quiet()
})

test('清空分批数据 empties the other device too, without waiting to be confirmed; it can be had back', async t => {
  const { a, b, sync, quiet } = await both(t)
  await write(a, 'pa', { contacts: 'Lin' }, '*')
  for (const id of ['c1', 'c2']) await write(a, 'pa', { m1: id }, id)
  await writeLocal(a, 'pa', 'theme', 'dark')
  await sync()
  await a.ok('/api/plugins/pa/storage-manage', { method: 'POST', body: { op: 'clear' } })
  assert.equal((await sync()).deleted, 3)
  assert.deepEqual([await rows(b, 'pb', '*'), await rows(b, 'pb'), await rows(b, 'pb', 'c2'), await local(b, 'pb')], [{}, {}, {}, { theme: 'dark' }])
  await quiet()
  // What the plugin writes next does not take the old rows out of the bin.
  await write(b, 'pb', { tips: 'seen' }, '*')
  const bin = await trash(b)
  assert.deepEqual(bin.map(one => [one.label, one.replaced ?? false]).sort(([one], [two]) => (one < two ? -1 : 1)), [['Phone', false], ['Phone · chat c1', false], ['Phone · chat c2', false]])
  await restore(b, bin.find(one => one.label === 'Phone · chat c1'))
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual([await rows(x, id), await rows(x, id, 'c2')], [{ m1: 'c1' }, {}])
})

test('deleted on one device and written to on the other: what was written stays', async t => {
  const { a, b, sync } = await both(t)
  await write(a, 'pa', { m1: 'hello' })
  await sync()
  await storage(a, 'pa', { op: 'delete', keys: ['m1'] })
  await write(b, 'pb', { m2: 'more' })
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual(await rows(x, id), { m1: 'hello', m2: 'more' })
})

test('a damaged batch file: all of the plugin\'s data stays out, said; cleared, it comes back from the other device', async t => {
  const { a, b, idOfA, sync, quiet } = await both(t)
  await write(a, 'pa', { m1: 'hello' })
  await writeLocal(a, 'pa', 'theme', 'dark')
  await sync()
  for (const [x, id] of [[b, 'pb'], [a, 'pa']]) {
    await x.put(batchRel(id), '{"owner"')
    await writeLocal(a, 'pa', 'theme', id)
    const done = await b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
    assert.deepEqual([done.errors.length, done.pulled, done.pushed, done.deleted], [1, 0, 0, 0])
    assert.match(done.errors[0].key, /^pdata:[0-9a-f]{40}$/)
    await x.ok(`/api/plugins/${id}/storage-manage`, { method: 'POST', body: { op: 'clear' } })
    await write(x, id, { m0: 'since' })
    await sync()
    for (const [one, as] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual([(await rows(one, as)).m1, (await rows(one, as)).m0, await local(one, as)], ['hello', 'since', { theme: id }])
    await quiet()
  }
})

test('a list of plugins that cannot be read keeps what they store where it is, and the rest goes', async t => {
  const { a, b, idOfA, sync, quiet } = await both(t)
  await write(a, 'pa', { m1: 'hello' })
  await sync()
  for (const x of [b, a]) {
    const list = await x.read('global-scripts.json')
    await x.put('global-scripts.json', '{"plug')
    await a.put('chats/c1.json', chat('c1', 'k1', nodes('u0', 'a1', x === a ? 'a' : 'b')))
    const done = await b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
    assert.deepEqual([done.errors.map(one => one.key), done.pulled, done.deleted], [['globals'], 1, 0])
    await x.put('global-scripts.json', list)
  }
  await quiet()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual(await rows(x, id), { m1: 'hello' })
})

test('a chat deleted takes what was kept for it along on both; one missing on a device is sent before its data', async t => {
  const { a, b, sync, quiet } = await both(t)
  await a.put('chats/c3.json', chat('c3', 'k1', nodes('u0')))
  await write(a, 'pa', { m1: 'new chat' }, 'c3')
  await write(a, 'pa', { m1: 'hello' })
  await sync()
  assert.deepEqual([await rows(b, 'pb', 'c3'), await rows(b, 'pb')], [{ m1: 'new chat' }, { m1: 'hello' }])
  await b.ok('/api/chats/c3', { method: 'DELETE' })
  await sync()
  assert.equal(await a.has('chats/c3.json'), false)
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual((await x.read(batchRel(id))).batch.rows, [['c1', 'm1', 'hello']])
  await quiet()
})

test('chats whose deletion was not wanted come back with what plugins kept for them', async t => {
  const { a, b, idOfA, sync } = await both(t)
  const ids = ['d1', 'd2', 'd3', 'd4']
  for (const id of ids) {
    await a.put(`chats/${id}.json`, chat(id, 'k1', nodes('u0')))
    await write(a, 'pa', { m1: id }, id)
  }
  await sync()
  for (const id of ids) await b.ok(`/api/chats/${id}`, { method: 'DELETE' })
  const held = await b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  assert.deepEqual([held.held, held.errors], [4, []])
  await b.ok(`/api/sync/peers/${idOfA}/deletes`, { method: 'POST', body: { apply: false } })
  await sync()
  for (const id of ids) assert.deepEqual([await rows(a, 'pa', id), await rows(b, 'pb', id)], [{ m1: id }, { m1: id }])
})

test('a chat that cannot be read keeps its plugins\' data where it is, and is the one named', async t => {
  const { a, b, idOfA, sync } = await both(t)
  await write(a, 'pa', { m1: 'hello' })
  await sync()
  // Damaged there: not known, so nothing about it is.
  await a.put('chats/c1.json', '{"id":"c1"')
  await write(a, 'pa', { m1: 'hello' }, 'c2')
  await write(b, 'pb', { m2: 'by B' })
  const done = await b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  assert.deepEqual(done.errors.map(one => one.key), ['chat:c1'])
  assert.deepEqual([(await a.read(batchRel('pa'))).batch.rows.filter(([id]) => id === 'c1'), await rows(b, 'pb', 'c2')], [[['c1', 'm1', 'hello']], { m1: 'hello' }])
})

test('only the cards ticked: what is kept for the other chats stays, and is not asked for by name either', async t => {
  const { a, b, idOfA, idOfB, sync, quiet } = await both(t)
  await a.ok(`/api/sync/peers/${idOfB}`, { method: 'PUT', body: { cards: ['k1'] } })
  await write(a, 'pa', { m1: 'c1' })
  await write(a, 'pa', { m1: 'c2' }, 'c2')
  await sync()
  assert.deepEqual([await rows(b, 'pb'), await rows(b, 'pb', 'c2')], [{ m1: 'c1' }, {}])
  await quiet()
  const { result } = await call(await connection(a, b, idOfA), 'manifest', { kinds: ['chats', 'presets'], plugins: [] })
  assert.deepEqual([result.plugins, Object.keys(result.items).filter(key => /^p(data|local):/.test(key))], [[], []])
  const theirs = await call(await connection(a, b, idOfA), 'manifest', { kinds: ['chats', 'presets'], plugins: [await namesOf(a)] })
  const [{ name }] = theirs.result.plugins
  assert.deepEqual(Object.keys(theirs.result.items).filter(key => key.startsWith('pdata:')), [`pdata:${name}.c1`])
  await assert.rejects(call(await connection(a, b, idOfA), 'item', { key: `pdata:${name}.c2`, kinds: ['chats'] }), /不同步这一项/)
})
const connection = async (a, b, idOfA) => {
  const peer = (await b.read('sync/peers.json')).peers.find(one => one.id === idOfA)
  return { address: { host: '127.0.0.1', port: a.app.sync.serverPort() }, me: (await b.read('sync/device.json')).id, peer: idOfA, key: peer.key }
}
const namesOf = async x => {
  const store = createStore(x.dataRoot)
  const installed = await x.read('workshop/installed.json')
  const [[id, record]] = Object.entries(installed.items)
  const workshopIds = async () => ({ items: new Map([[`plugin|${record.localId}`, id]]), sources: new Map([[`plugin|${record.localId}`, record.source]]) })
  return (await createPluginData({ store, frameStorage: createFrameStorage(path.join(x.dataRoot, 'frame-storage')), workshopIds }).names())[0]
}

test('opening a chat brings what plugins keep for it first, and only that', async t => {
  const { a, b, sync } = await both(t)
  await write(a, 'pa', { m1: 'hello' })
  await sync()
  await write(a, 'pa', { m1: 'newer' })
  await write(a, 'pa', { m1: 'other chat' }, 'c2')
  assert.deepEqual(await b.app.sync.chatOpened('c1'), { updated: true })
  assert.deepEqual([await rows(b, 'pb'), await rows(b, 'pb', 'c2')], [{ m1: 'newer' }, {}])
})

test('the room the player gave a plugin goes along, and is taken back', async t => {
  const { a, b, sync, quiet } = await both(t)
  const grant = (x, id, expanded) => x.ok(`/api/plugins/${id}/storage-manage`, { method: 'POST', body: { op: 'grant', expanded } })
  const usage = (x, id) => storage(x, id, { op: 'usage' })
  await grant(a, 'pa', true)
  await write(a, 'pa', { m1: 'hello' }, '*')
  await sync()
  assert.equal((await usage(b, 'pb')).expanded, true)
  await grant(b, 'pb', false)
  await write(a, 'pa', { m2: 'more' }, '*')
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) assert.deepEqual([(await usage(x, id)).expanded, await rows(x, id, '*')], [false, { m1: 'hello', m2: 'more' }])
  await quiet()
})

test('many rows, and as much as a plugin may keep, go over', async t => {
  const { a, b, sync, quiet } = await both(t)
  await a.ok('/api/plugins/pa/storage-manage', { method: 'POST', body: { op: 'grant', expanded: true } })
  const kept = await a.read(batchRel('pa'))
  const many = Array.from({ length: 5000 }, (_, i) => ['c1', `m${i}`, String(i)])
  kept.batch.rows = [...many, ...Array.from({ length: 78 }, (_, i) => ['c2', `big${i}`, '字'.repeat(60_000)])]
  await a.put(batchRel('pa'), kept)
  await sync()
  const got = (await b.read(batchRel('pb'))).batch.rows
  assert.equal(got.filter(([id]) => id === 'c1').length, 5000)
  assert.equal(got.filter(([id, , value]) => id === 'c2' && value.length === 60_000).length, 78)
  await quiet()
  await write(a, 'pa', { m0: 'by A' })
  await write(b, 'pb', { m1: 'by B' })
  await sync()
  for (const [x, id] of [[a, 'pa'], [b, 'pb']]) {
    const now = new Map((await x.read(batchRel(id))).batch.rows.filter(([one]) => one === 'c1').map(([, key, value]) => [key, value]))
    assert.deepEqual([now.size, now.get('m2')], [5000, '2'])
  }
  await quiet()
})

test('three devices: a change and a deletion go round through the third, and come to rest', async t => {
  const { a, b, sync, quiet } = await both(t)
  const c = await instance(t)
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const { id } = await c.ok('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port: a.app.sync.serverPort(), code } })
  await now(c, id)
  await install(c, 'pc')
  await write(a, 'pa', { gold: '0', gone: 'x' })
  await sync()
  await now(c, id)
  await write(b, 'pb', { gold: 'older, by B' })
  await older(b, 'pb', { c1: 20 })
  await write(c, 'pc', { gold: 'newer, by C' })
  await older(c, 'pc', { c1: 10 })
  await storage(a, 'pa', { op: 'delete', keys: ['gone'] })
  await older(a, 'pa', { c1: 30 })
  await sync()
  await now(c, id)
  await sync()
  for (const [x, as] of [[a, 'pa'], [b, 'pb'], [c, 'pc']]) assert.deepEqual(await rows(x, as), { gold: 'newer, by C' })
  await storage(c, 'pc', { op: 'delete', keys: ['gold'] })
  await now(c, id)
  await sync()
  for (const [x, as] of [[a, 'pa'], [b, 'pb'], [c, 'pc']]) assert.deepEqual(await rows(x, as), {})
  await quietNow(c, id)
  await quiet()
})

test('with a version that knows nothing of it, neither is asked or told anything; the rest goes as ever', async t => {
  const a = await instance(t, { prepare: library })
  const b = await instance(t)
  await a.ok('/api/sync/device', { method: 'PUT', body: { name: 'A', serve: true } })
  const { port, seen } = await legacyHub(t, a)
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const { id } = await b.ok('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code } })
  await install(a, 'pa')
  await install(b, 'pb')
  await now(b, id)
  await write(a, 'pa', { m1: 'A' })
  await writeLocal(a, 'pa', 'theme', 'A')
  await write(b, 'pb', { m1: 'B' })
  await write(b, 'pb', { m1: 'B' }, '*')
  await quietNow(b, id)
  assert.deepEqual([await rows(a, 'pa'), await rows(b, 'pb'), await rows(a, 'pa', '*')], [{ m1: 'A' }, { m1: 'B' }, {}])
  assert.deepEqual(seen.flatMap(one => one.keys).filter(key => /^p(data|local):/.test(key)), [])
  assert.ok(seen.every(one => one.plugins === undefined))
  assert.equal(await b.has('chats/c1.json'), true)
})

test('gone back to a version without it for a while, nothing is taken as deleted', async t => {
  const { a, b, idOfA, sync, quiet } = await both(t)
  await write(a, 'pa', { m1: 'hello' })
  await sync()
  const peers = await b.read('sync/peers.json')
  const conn = await connection(a, b, idOfA)
  const { result } = await call(conn, 'manifest', { kinds: peers.peers[0].include })
  assert.deepEqual([result.plugins, [...result.gone, ...Object.keys(result.items), ...Object.keys(result.skip)].filter(key => key.startsWith('pdata:'))], [undefined, []])
  // 4.0.0 writes the file again without the times.
  const file = await b.read(batchRel('pb'))
  delete file.batch.at
  file.batch.rows.push(['c1', 'm2', 'by 4.0.0'])
  await b.put(batchRel('pb'), file)
  await sync()
  assert.deepEqual(await rows(a, 'pa'), { m1: 'hello', m2: 'by 4.0.0' })
  await quiet()
})

test('撤销这次 takes what came with a sync out again; with the plugin gone it says so and stops at nothing', async t => {
  const { a, b, sync } = await both(t)
  await write(a, 'pa', { m1: 'one' })
  await sync()
  await write(a, 'pa', { m1: 'two' })
  const { batch } = await sync()
  await b.ok(`/api/sync/history/${batch}/undo`, { method: 'POST' })
  assert.deepEqual(await rows(b, 'pb'), { m1: 'one' })
  await sync()
  assert.deepEqual(await rows(a, 'pa'), { m1: 'one' })
  await write(a, 'pa', { m1: 'three' })
  const last = await sync()
  await b.ok('/api/plugins/pb', { method: 'DELETE' })
  assert.equal((await b.ok(`/api/sync/history/${last.batch}/undo`, { method: 'POST' })).changed.length, 1)
})

/** One device's parts, without the network: what a sync writes, met by a save of the plugin's in the same moment. */
async function alone(t, id = 'p') {
  const root = await mkdtemp(path.join(tmpdir(), 'sync-plugin-turn-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  await library(root)
  const store = createStore(root)
  await store.init()
  await store.saveGlobalScripts({ ...(await store.getGlobalScripts()), plugins: [pluginOf(id, 'file')] })
  const frames = createFrameStorage(path.join(root, 'frame-storage'))
  const pluginData = createPluginData({ store, frameStorage: frames, workshopIds: async () => ({ items: new Map(), sources: new Map() }) })
  const items = createItems(store, { root: path.join(root, 'sync'), pluginData })
  const [[name]] = await pluginData.names()
  return { root, store, frames, pluginData, items, name }
}

test('a plugin saves in the very moment a sync puts its data there: neither is lost, and it is told the store changed', async t => {
  const { root, store, frames, pluginData, items, name } = await alone(t)
  const first = await frames.plugin('p', 'c1', { op: 'write', entries: [['m1', 'hello']] })
  const key = `pdata:${name}.c1`
  const opts = { kinds: new Set(['chats']) }
  let saving = null
  const watched = { ...items, docHashNow: async (...args) => {
    const hash = await items.docHashNow(...args)
    saving ??= Promise.allSettled([
      frames.plugin('p', 'c1', { op: 'write', entries: [['m3', 'by the plugin']] }),
      frames.plugin('p', 'c1', { op: 'write', entries: [['m4', 'x']], revision: first.revision }),
    ])
    await new Promise(resolve => setTimeout(resolve, 30))
    return hash
  } }
  const applier = createApplier(store, watched, { root: path.join(root, 'sync'), pluginData })
  const { fp } = await items.describe(key, opts)
  const done = await applier.applyItem(applier.begin(), key, { doc: { rows: { m1: 'hello', m2: 'by the sync' } }, files: {} }, { source: null, opts, expect: fp })
  const [saved, stale] = await saving
  assert.deepEqual([done.ok, saved.status, stale.reason?.storageCode], [true, 'fulfilled', 'conflict'])
  assert.deepEqual(Object.fromEntries((await frames.plugin('p', 'c1', { op: 'read' })).entries), { m1: 'hello', m2: 'by the sync', m3: 'by the plugin' })
  // Saved before the sync got there: left as it is, for the next run.
  const late = await applier.applyItem(applier.begin(), key, { doc: { rows: {} }, files: {} }, { source: null, opts, expect: fp })
  assert.equal(late.stale, true)
})

test('nothing is written for a chat or a plugin that is not here', async t => {
  const { frames, pluginData, name, root } = await alone(t)
  const still = async () => true
  assert.equal(await pluginData.write(`pdata:${name}.nowhere`, { rows: { a: '1' } }, { still }), false)
  assert.equal(await pluginData.write(`pdata:${'0'.repeat(40)}`, { rows: { a: '1' } }, { still }), false)
  assert.equal(await pluginData.write(`pdata:${name}`, { rows: { a: '1' } }, { still }), true)
  await frames.forget('plugin:p')
  assert.equal(await pluginData.write(`pdata:${name}`, { rows: { a: '2' } }, { still }), false)
  assert.deepEqual(await readdir(path.join(root, 'frame-storage')), [])
})

test('a row that no store could hold is refused, and the file stays readable', async t => {
  const { frames, pluginData, name, root } = await alone(t)
  await frames.plugin('p', '*', { op: 'write', entries: [['a', '1']] })
  const file = path.join(root, batchRel('p'))
  const before = await readFile(file, 'utf8')
  await assert.rejects(pluginData.write(`pdata:${name}`, { rows: { a: 1 } }, { still: async () => true }))
  assert.equal(await readFile(file, 'utf8'), before)
  await rename(file, `${file}.away`)
  assert.equal(await pluginData.read(`pdata:${name}`), null)
})
