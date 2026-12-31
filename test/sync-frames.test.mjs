// 多端同步 of what a card's or a plugin's frames keep in their localStorage (server/frame-storage.mjs, plans/91 sync3
// 3.3): nobody is asked about it, a save is never put together out of two, and what gave way can be had back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createFrameStorage, FRAME_OWNER_CHARS, frameStorageName } from '../server/frame-storage.mjs'
import { createStore, writeJson } from '../server/store.mjs'
import { createApplier } from '../server/sync/apply.mjs'
import { createItems } from '../server/sync/items.mjs'
import { mergeParts, partHashes, partsOf, rebuild } from '../server/sync/parts.mjs'
import { card, instance, pairedPair } from './sync-helpers.mjs'

const now = async (x, id) => {
  const done = await x.ok(`/api/sync/peers/${id}/now`, { method: 'POST' })
  assert.deepEqual([done.errors, done.conflicts, done.held], [[], 0, 0])
  return done
}
const rel = owner => `frame-storage/${frameStorageName(owner)}`
const keep = async (x, owner, data, minutesAgo = 0) => {
  await x.put(rel(owner), { owner, data })
  const at = new Date(Date.now() - minutesAgo * 60_000)
  await utimes(x.file(rel(owner)), at, at)
}
const kept = async (x, owner) => (await x.read(rel(owner))).data
const trash = x => x.ok('/api/sync/trash')
const restore = (x, { batch, key }) => x.ok('/api/sync/trash/restore', { method: 'POST', body: { batch, key } })
/** A change as a card's page makes it. */
const write = (x, owner, key, value) => x.ok('/api/frame-storage/change', { method: 'POST', body: { owner, changes: [{ key, value }] } })
const pluginOf = (id, from) => ({ id, name: id, about: '', on: true, uses: [], hosts: [], pages: {}, from, unreviewed: true, installedAt: '2026-12-01T00:00:00.000Z' })

test('any key a frame may keep is a key of its own in a merge: __proto__, constructor', () => {
  const doc = text => ({ owner: 'c1', data: JSON.parse(text) })
  const parts = value => partsOf(value, 'frame', {})
  const start = doc('{"__proto__":"0","constructor":"0","a":"0","gone":"0"}')
  const mine = doc('{"__proto__":"mine","constructor":"0","a":"0","gone":"0"}')
  const theirs = doc('{"__proto__":"0","constructor":"theirs","a":"0","new":"1"}')
  const merged = mergeParts({ base: partHashes(parts(start), 'frame'), mine: parts(mine), theirs: parts(theirs), kind: 'frame' })
  assert.deepEqual(merged.conflicts, [])
  const { doc: out } = rebuild(merged.parts)
  assert.deepEqual(Object.entries(out.data).sort(), [['__proto__', 'mine'], ['a', '0'], ['constructor', 'theirs'], ['new', '1']])
  assert.equal(Object.getPrototypeOf(out.data), Object.prototype)
})

test('different keys changed on two devices go together; nothing is asked, nothing gives way', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await keep(a, 'c1', { gold: '10', bag: 'none', old: 'x', __proto: '1' }, 60)
  await now(b, idOfA)
  await keep(a, 'c1', { gold: '20', bag: 'none', old: 'x', __proto: '1' }, 5)
  await keep(b, 'c1', { gold: '10', bag: 'sword', __proto: '1', map: 'new' }, 2)
  assert.equal((await now(b, idOfA)).merged, 1)
  for (const x of [a, b]) {
    assert.deepEqual(await kept(x, 'c1'), { gold: '20', bag: 'sword', __proto: '1', map: 'new' })
    assert.deepEqual(await trash(x), [])
  }
  const again = await now(b, idOfA)
  assert.deepEqual([again.pulled, again.pushed, again.merged], [0, 0, 0])
})

for (const newer of ['a', 'b']) {
  test(`one key changed on both: the newer copy whole, never a mixture; the other is in the bin and comes back whole (newer on ${newer.toUpperCase()})`, async t => {
    const { a, b, idOfA } = await pairedPair(t)
    await a.put('cards/c1/card.json', card('c1', 'Lin'))
    await keep(a, 'c1', { gold: '100', bag: 'none' }, 60)
    await now(b, idOfA)
    // One bought something; the other played on without it.
    const bought = { gold: '40', bag: 'sword' }
    const played = { gold: '130', bag: 'none' }
    await keep(a, 'c1', newer === 'a' ? played : bought, newer === 'a' ? 1 : 9)
    await keep(b, 'c1', newer === 'b' ? played : bought, newer === 'b' ? 1 : 9)
    await now(b, idOfA)
    for (const x of [a, b]) assert.deepEqual(await kept(x, 'c1'), played)
    const [won, lost] = newer === 'a' ? [a, b] : [b, a]
    assert.deepEqual(await trash(won), [])
    const [row, ...more] = await trash(lost)
    assert.deepEqual([row.key, row.label, row.replaced, more], [`frame:${frameStorageName('c1')}`, 'Lin', true, []])
    // Put back it is the player's own choice: on both, whichever was the newer.
    await restore(lost, row)
    assert.deepEqual(await kept(lost, 'c1'), bought)
    assert.deepEqual(await trash(lost), [])
    await now(b, idOfA)
    for (const x of [a, b]) assert.deepEqual(await kept(x, 'c1'), bought)
  })
}

test('two devices that meet with a store each: what only one has is added, else the newer stays; two that do not fit in one are not joined', async t => {
  const long = 'x'.repeat(FRAME_OWNER_CHARS * 0.6)
  const { a, b, idOfA } = await pairedPair(t)
  await keep(a, 'joined', { a: '1', same: '1' }, 5)
  await keep(b, 'joined', { b: '1', same: '1' }, 1)
  await keep(a, 'clash', { a: '1', same: '1' }, 5)
  await keep(b, 'clash', { b: '1', same: '2' }, 1)
  await keep(a, 'long', { a: long }, 1)
  await keep(b, 'long', { b: long }, 5)
  await now(b, idOfA)
  for (const x of [a, b]) {
    assert.deepEqual(await kept(x, 'joined'), { a: '1', b: '1', same: '1' })
    assert.deepEqual(await kept(x, 'clash'), { b: '1', same: '2' })
    assert.deepEqual(Object.keys(await kept(x, 'long')), ['a'])
  }
  assert.deepEqual([(await trash(a)).map(one => one.key), (await trash(b)).map(one => one.key)], [[`frame:${frameStorageName('clash')}`], [`frame:${frameStorageName('long')}`]])
})

test('a store goes on with the time it was written, not that of its arrival: the newer of three devices wins through a third', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await keep(a, 'c1', { gold: '0' }, 60)
  await now(b, idOfA)
  const c = await instance(t)
  const { code } = await a.ok('/api/sync/pairing', { method: 'POST' })
  const { id } = await c.ok('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port: a.app.sync.serverPort(), code } })
  await now(c, id)
  await keep(b, 'c1', { gold: 'older, by B' }, 20)
  await keep(c, 'c1', { gold: 'newer, by C' }, 10)
  // A has B's from now on, written there just now.
  await now(b, idOfA)
  assert.ok(Date.now() - (await stat(a.file(rel('c1')))).mtimeMs > 15 * 60_000)
  await now(c, id)
  await now(b, idOfA)
  for (const x of [a, b, c]) assert.deepEqual(await kept(x, 'c1'), { gold: 'newer, by C' })
})

test('a card and a preset restored from the 同步回收站 bring what their frames kept; it is no row of its own, and is written to again', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('presets/p1.json', { id: 'p1', name: 'Pre', prompts: [] })
  await write(a, 'c1', 'hp', '7')
  await write(a, 'preset:p1', 'tone', 'dark')
  await now(b, idOfA)
  // One at a time: both at once would wait to be confirmed.
  await a.ok('/api/cards/c1', { method: 'DELETE' })
  await now(b, idOfA)
  await a.ok('/api/presets/p1', { method: 'DELETE' })
  await now(b, idOfA)
  assert.deepEqual(await Promise.all(['c1', 'preset:p1'].map(owner => b.has(rel(owner)))), [false, false])
  const rows = await trash(b)
  assert.deepEqual(rows.map(one => one.label).sort(), ['Lin', 'Pre'])
  for (const row of rows) await restore(b, row)
  assert.deepEqual([await kept(b, 'c1'), await kept(b, 'preset:p1')], [{ hp: '7' }, { tone: 'dark' }])
  assert.deepEqual(await trash(b), [])
  await now(b, idOfA)
  assert.deepEqual([await kept(a, 'c1'), await kept(a, 'preset:p1')], [{ hp: '7' }, { tone: 'dark' }])
  // Deleted on A itself a moment ago: what its page saves counts again.
  for (const [x, value] of [[a, '8'], [b, '9']]) {
    await write(x, 'c1', 'hp', value)
    await write(x, 'preset:p1', 'tone', value)
    assert.deepEqual([await kept(x, 'c1'), await kept(x, 'preset:p1')], [{ hp: value }, { tone: value }])
  }
})

test('a card deleted here and played on there: what its page wrote there stays, and is what the card restored here has', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await write(a, 'c1', 'hp', '7')
  await now(b, idOfA)
  const { changeId } = await a.ok('/api/cards/c1', { method: 'DELETE' })
  await write(b, 'c1', 'hp', '99')
  await now(b, idOfA)
  assert.equal(await b.has('cards/c1/card.json'), false)
  await a.ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: {} })
  await now(b, idOfA)
  for (const x of [a, b]) {
    assert.ok(await x.has('cards/c1/card.json'))
    assert.deepEqual(await kept(x, 'c1'), { hp: '99' })
  }
})

test('what gave way stays 30 days past the newest 20 syncs, of one key the last three; restoring a card leaves it alone', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const key = owner => `frame:${frameStorageName(owner)}`
  const old = async (id, days, items) => {
    await a.put(`sync/history/${id}/batch.json`, { id, at: new Date(Date.now() - days * 86400_000).toISOString(), peer: null, what: 'sync', notes: [], items })
    for (const one of items) for (const file of one.saved) await a.put(`sync/history/${id}/files/${file}`, { owner: 'x', data: { from: id } })
  }
  const gaveWay = owner => ({ key: key(owner), kind: 'cards', label: owner, existed: true, deleted: false, saved: [rel(owner)], added: [], bytes: 9e8, note: 'merge-lost', kinds: ['cards'] })
  for (const days of [29, 28, 27, 26, 25]) await old(`one-${days}`, days, [gaveWay('c1')])
  await old('other', 24, [gaveWay('c2'), { key: 'book:w', kind: 'books', label: 'w', existed: true, deleted: false, saved: ['worldbooks/w.json'], added: [], bytes: 1, note: '', kinds: ['books'] }])
  await old('too-old', 31, [gaveWay('c3')])
  await now(b, idOfA)
  for (let i = 0; i < 100 && (await a.has('sync/history/too-old/batch.json')); i++) await new Promise(resolve => setTimeout(resolve, 20))
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.deepEqual((await trash(a)).map(one => [one.batch, one.label, one.replaced]), [['other', 'c2', true], ['one-25', 'c1', true], ['one-26', 'c1', true], ['one-27', 'c1', true]])
  assert.deepEqual(await Promise.all(['one-29', 'one-28', 'one-27'].map(id => a.has(`sync/history/${id}/batch.json`))), [false, false, true])
  // Only what is in the bin is left of a batch.
  assert.deepEqual([await a.has(`sync/history/other/files/${rel('c2')}`), await a.has('sync/history/other/files/worldbooks/w.json')], [true, false])
  await restore(a, { batch: 'one-26', key: key('c1') })
  assert.deepEqual(await kept(a, 'c1'), { from: 'one-26' })
})

test('what a workshop plugin keeps is not sent: its id is another on each device; one from a file goes', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('workshop/installed.json', { items: { 'x.plugin': { id: 'x.plugin', type: 'plugin', localId: 'wplug', source: 'official', version: '1.0.0', serial: 1, fileSha256: 'a'.repeat(64), rating: 'all', history: [] } }, undo: null })
  await a.put('global-scripts.json', { helperList: [], plugins: [pluginOf('wplug', 'workshop'), pluginOf('fplug', 'file')], scriptPermissions: {} })
  await a.put('global-scripts-text.json', { scripts: [] })
  for (const id of ['wplug', 'fplug']) await keep(a, `plugin:${id}`, { v: id })
  await now(b, idOfA)
  assert.deepEqual([await b.has(rel('plugin:wplug')), await b.has(rel('plugin:fplug'))], [false, true])
  await now(b, idOfA)
  assert.deepEqual(await kept(a, 'plugin:wplug'), { v: 'wplug' })
})

test('撤销这次 of a store stays undone: the older version, put back here, does not give way to the newer again', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await keep(a, 'c1', { gold: '0' }, 60)
  await now(b, idOfA)
  await keep(a, 'c1', { gold: '1' }, 40)
  await now(b, idOfA)
  await keep(a, 'c1', { gold: '2' }, 20)
  const { batch } = await now(b, idOfA)
  assert.deepEqual(await kept(b, 'c1'), { gold: '2' })
  await b.ok(`/api/sync/history/${batch}/undo`, { method: 'POST' })
  await now(b, idOfA)
  for (const x of [a, b]) assert.deepEqual(await kept(x, 'c1'), { gold: '1' })
})

test('a page saves in the very moment a sync puts a store there: neither is lost', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'sync-frame-turn-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  const frames = createFrameStorage(path.join(root, 'frame-storage'))
  await frames.change('c1', [{ key: 'tick', value: '0' }])
  const opts = { kinds: new Set(['cards']) }
  const items = createItems(store, { root: path.join(root, 'sync') })
  let saving = null
  const watched = { ...items, docHashNow: async (...args) => {
    const hash = await items.docHashNow(...args)
    saving ??= frames.change('c1', [{ key: 'tick', value: '1' }])
    await new Promise(resolve => setTimeout(resolve, 30))
    return hash
  } }
  const applier = createApplier(store, watched, { root: path.join(root, 'sync'), frameTurn: frames.turn })
  const key = `frame:${frameStorageName('c1')}`
  const { fp } = await items.describe(key, opts)
  const done = await applier.applyItem(applier.begin(), key, { doc: { owner: 'c1', data: { tick: '0', new: 'by the other' } }, files: {} }, { source: null, opts, expect: fp })
  await saving
  assert.equal(done.ok, true)
  assert.deepEqual(JSON.parse(await readFile(path.join(root, rel('c1')), 'utf8')).data, { tick: '1', new: 'by the other' })
})

test('a plugin uninstalled here and brought back by a sync keeps what it saves', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  await a.put('global-scripts.json', { helperList: [], plugins: [pluginOf('fplug', 'file')], scriptPermissions: {} })
  await a.put('global-scripts-text.json', { scripts: [] })
  await write(a, 'plugin:fplug', 'v', '1')
  await now(b, idOfA)
  await a.ok('/api/plugins/fplug', { method: 'DELETE' })
  const { batch } = await now(b, idOfA)
  await b.ok(`/api/sync/history/${batch}/undo`, { method: 'POST' })
  await now(b, idOfA)
  assert.deepEqual((await a.read('global-scripts.json')).plugins.map(one => one.id), ['fplug'])
  await write(a, 'plugin:fplug', 'v', '2')
  assert.deepEqual(await kept(a, 'plugin:fplug'), { v: '2' })
})

test('a store the hash cache of 4.0.0 knows without its owner is shown by name all the same', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'sync-frame-cache-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  await store.saveCard(card('c1', 'Lin'))
  await createFrameStorage(path.join(root, 'frame-storage')).change('c1', [{ key: 'hp', value: '7' }])
  const key = `frame:${frameStorageName('c1')}`
  const opts = { kinds: new Set(['cards']) }
  const { docHash } = await createItems(store, { root: path.join(root, 'sync') }).describe(key, opts)
  const info = await stat(path.join(root, rel('c1')))
  await writeJson(path.join(root, 'sync', 'hash-cache.json'), { files: {}, docs: { [rel('c1')]: { s: info.size, m: info.mtimeMs, ino: info.ino, ctime: info.ctimeMs, d: { full: docHash }, label: '', old: { full: [] }, mended: false } } })
  const item = await createItems(store, { root: path.join(root, 'sync') }).describe(key, opts)
  assert.deepEqual([item.label, item.docHash], ['Lin', docHash])
})
