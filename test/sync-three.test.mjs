// 多端同步 among three devices, each paired with the two others (plans/89): it comes to rest with nothing lost or doubled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cp, mkdir, rename, utimes, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { call, createSyncServer, hello, postJson } from '../server/sync/channel.mjs'
import { mergeChat, partHashes, partsOf } from '../server/sync/parts.mjs'
import { frameStorageName } from '../server/frame-storage.mjs'
import { memoryOf } from '../server/memory-snapshot.mjs'
import { installLog, applyMemoryOps, revision, writeMemory } from '../server/memory-write.mjs'
import { card, chat, instance, nodes, PNG } from './sync-helpers.mjs'

const writer = root => async (rel, data) => {
  const file = path.join(root, ...rel.split('/'))
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, Buffer.isBuffer(data) ? data : JSON.stringify(data, null, 1))
}
const book = (id, content = 'x') => ({ id, name: id, entries: [{ uid: 0, content, comment: 'e0', keys: ['k'] }] })
const library = async root => {
  const put = writer(root)
  await put('cards/k1/card.json', card('k1', 'K1'))
  await put('cards/k1/avatar.png', PNG)
  await put('chats/c1.json', chat('c1', 'k1', nodes('u0', 'a1', 'u2', 'a3')))
  for (const id of ['w1', 'w2', 'w3', 'w4']) await put(`worldbooks/${id}.json`, book(id))
}
const pairUp = async (hub, client) => {
  const { code } = await hub.ok('/api/sync/pairing', { method: 'POST' })
  return (await client.ok('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port: hub.app.sync.serverPort(), code } })).id
}
const now = async (from, id) => {
  const done = await from.ok(`/api/sync/peers/${id}/now`, { method: 'POST' })
  assert.deepEqual(done.errors, [])
  return done
}
const anyPort = () => 41000 + Math.floor(Math.random() * 8000)
/** Three devices, A and B listening. `sync.ca()`: C syncs with A. `triangle: false`: C and B are not paired yet. */
async function three(t, { triangle = true, prepareB, prepareC, extraA, extraB } = {}) {
  const port = anyPort()
  const [a, b, c] = await Promise.all([instance(t, { discoveryPort: port, prepare: library, extra: extraA }), instance(t, { discoveryPort: port + 1, prepare: prepareB, extra: extraB }), instance(t, { discoveryPort: port + 2, prepare: prepareC })])
  for (const [x, body] of [[a, { name: 'A', serve: true }], [b, { name: 'B', serve: true }], [c, { name: 'C' }]]) await x.ok('/api/sync/device', { method: 'PUT', body })
  const ids = { ba: await pairUp(a, b), ca: await pairUp(a, c) }
  if (triangle) ids.cb = await pairUp(b, c)
  const sync = { ba: () => now(b, ids.ba), ca: () => now(c, ids.ca), cb: () => now(c, ids.cb) }
  if (triangle) for (const pair of ['ba', 'ca', 'cb']) await sync[pair]()
  return { a, b, c, ids, sync }
}
const edit = async (x, rel, change) => {
  const doc = await x.read(rel)
  change(doc)
  await x.put(rel, doc)
}
const textsOf = async x => Object.values((await x.read('chats/c1.json')).nodes).filter(node => node.role !== 'system').map(node => node.text).sort()
/** Rounds until a whole round changes nothing. */
async function settle(sync, order, most = 8) {
  for (let round = 0; round < most; round++) {
    let busy = 0
    for (const pair of order) {
      const done = await sync[pair]()
      busy += done.pulled + done.pushed + done.merged + done.deleted
    }
    if (!busy) return round
  }
  return Infinity
}

for (const order of [['ca', 'cb', 'ba'], ['cb', 'ba', 'ca'], ['ba', 'ca', 'cb']]) {
  test(`one message changed on two devices while the third goes on: two versions do not go round for ever (${order.join(' ')})`, async t => {
    const { a, b, c, sync } = await three(t)
    await edit(a, 'chats/c1.json', doc => { doc.nodes.n1.text = 'by A'; doc.updatedAt = '2026-12-02T00:00:00.000Z' })
    await edit(c, 'chats/c1.json', doc => { doc.nodes.n1.text = 'by C'; doc.updatedAt = '2026-12-05T00:00:00.000Z' })
    await sync.ba()
    await edit(b, 'chats/c1.json', doc => { doc.nodes.n3.text = 'by B, later'; doc.updatedAt = '2026-12-09T00:00:00.000Z' })
    assert.ok(await settle(sync, order) <= 4)
    const [one, two, last] = await Promise.all([a, b, c].map(x => x.read('chats/c1.json')))
    assert.deepEqual(two, one)
    assert.deepEqual(last, one)
    // Both versions, each of them once.
    assert.deepEqual(await textsOf(a), ['by A', 'by B, later', 'by C', 'u0', 'u2'])
  })
}

test('all three went on with one chat: three branches on each, in one round', async t => {
  const { a, b, c, sync } = await three(t)
  for (const [x, name] of [[a, 'A'], [b, 'B'], [c, 'C']]) {
    await edit(x, 'chats/c1.json', doc => { doc.nodes[`new${name}`] = { id: `new${name}`, parent: 'n3', role: 'user', text: `on ${name}`, sel: null, createdAt: doc.createdAt } })
  }
  assert.ok(await settle(sync, ['ba', 'ca', 'cb']) <= 2)
  for (const x of [a, b, c]) assert.deepEqual(await textsOf(x), ['a1', 'a3', 'on A', 'on B', 'on C', 'u0', 'u2'])
})

test('the memory book changed on A while C played on: the change is in the book C goes by, on all three', async t => {
  const { a, b, c, sync } = await three(t)
  const path = (doc, id) => {
    const out = []
    for (let node = doc.nodes[id]; node; node = doc.nodes[node.parent]) out.unshift(node)
    return out
  }
  const change = (doc, id, op) => writeMemory(path(doc, id), { nodeId: id, baseRevision: revision(path(doc, id)), ops: [op] })
  await edit(a, 'chats/c1.json', doc => { for (const id of ['lamp', 'ring']) change(doc, 'n3', { type: 'add', entry: { kind: 'event', title: id, keys: [], text: 'old' } }) })
  await sync.ba()
  await sync.ca()
  await edit(a, 'chats/c1.json', doc => {
    const [lamp, ring] = doc.nodes.n3.memory.entries
    change(doc, 'n3', { type: 'edit', id: lamp.id, entry: { kind: 'event', title: 'lamp', keys: [], text: 'by the player' } })
    change(doc, 'n3', { type: 'delete', id: ring.id })
    doc.updatedAt = '2026-12-02T00:00:00.000Z'
  })
  await edit(c, 'chats/c1.json', doc => {
    doc.nodes.n4 = { id: 'n4', parent: 'n3', role: 'user', text: 'on C', sel: 'n5', createdAt: doc.createdAt }
    doc.nodes.n5 = { id: 'n5', parent: 'n4', role: 'assistant', text: 'answered', sel: null, createdAt: doc.createdAt }
    const { snapshot, log } = applyMemoryOps(memoryOf(path(doc, 'n5')), [{ entries: [{ kind: 'event', title: 'later', keys: [], text: 'new' }] }], { actor: 'tidy', turns: 3 })
    doc.nodes.n5.memory = snapshot
    installLog(doc.nodes.n5, log)
    doc.updatedAt = '2026-12-03T00:00:00.000Z'
  })
  assert.ok(await settle(sync, ['cb', 'ba', 'ca']) <= 2)
  for (const x of [a, b, c]) {
    const book = memoryOf(path(await x.read('chats/c1.json'), 'n5'))
    assert.deepEqual(book.entries.map(entry => [entry.title, entry.text]).sort(), [['lamp', 'by the player'], ['later', 'new']])
    assert.deepEqual(book.blocked.map(entry => entry.title), ['ring'])
  }
})

test('what is switched to and fro is not taken for a version going round', async t => {
  const { a, b, c, sync } = await three(t)
  for (let i = 0; i < 5; i++) {
    for (const content of ['night', 'day']) {
      await b.put('worldbooks/w1.json', book('w1', content))
      for (const pair of ['cb', 'ca', 'ba']) await sync[pair]()
      for (const x of [a, b, c]) assert.equal((await x.read('worldbooks/w1.json')).entries[0].content, content)
    }
  }
})

// `late`: how long the answers of A and B are under way. The one who asks takes their clocks to be that much behind, so
// its times and theirs are not to be told apart nearer than that.
const lateBy = late => ({ clock: () => Date.now() - late })
const frameFile = `frame-storage/${frameStorageName('k1')}`
/** C keeps `buff` and takes it away again while B writes `gold`. `ago`: the writes were that many minutes apart, long before the syncs. */
async function buffAndGold(t, late, ago = 0) {
  const { a, b, c, sync } = await three(t, { extraA: lateBy(late), extraB: lateBy(late) })
  let left = 4 * ago
  const write = async (x, key, value) => {
    await x.ok('/api/frame-storage/change', { method: 'POST', body: { owner: 'k1', changes: [{ key, value }] } })
    if (!ago) return
    const then = new Date(Date.now() - left * 60_000)
    left -= ago
    await utimes(x.file(frameFile), then, then)
  }
  await write(a, 'hp', '1')
  for (const pair of ['ba', 'ca', 'cb']) await sync[pair]()
  await write(c, 'buff', 'on')
  await sync.ca()
  await write(b, 'gold', '9')
  await write(c, 'buff', null)
  await sync.cb()
  const rounds = await settle(sync, ['ba', 'ca', 'cb'])
  const all = await Promise.all([a, b, c].map(async x => (await x.read(frameFile)).data))
  assert.ok(rounds <= 5, `${rounds} rounds; A, B, C: ${JSON.stringify(all)}`)
  assert.deepEqual([all[1], all[2]], [all[0], all[0]])
  assert.equal(await c.app.sync.totalPending(), 0)
  return all[0]
}

for (const late of [0, 40, 300]) {
  test(`a key a card kept and took away again while the others wrote: it does not go round for ever, and nobody is asked (answers ${late} ms late)`, async t => {
    const kept = await buffAndGold(t, late)
    assert.deepEqual([kept.hp, kept.gold], ['1', '9'])
  })
}

test('a key a card took away stays away on all three, the others having written meanwhile: what was merged last is known by its time', async t => {
  assert.deepEqual(await buffAndGold(t, 300, 10), { hp: '1', gold: '9' })
})

test('deleted on A and B: C, paired with B afterwards, does not bring it back; what C changed or B restored stays', async t => {
  const { a, b, c, ids, sync } = await three(t, { triangle: false })
  await sync.ba()
  await sync.ca()
  // One at a time: three of four at once would wait to be confirmed.
  for (const id of ['w1', 'w2', 'w3']) {
    await a.ok(`/api/worldbooks/${id}`, { method: 'DELETE' })
    await sync.ba()
    assert.equal(await b.has(`worldbooks/${id}.json`), false)
  }
  await edit(c, 'worldbooks/w2.json', doc => { doc.entries[0].content = 'changed on C' })
  const batch = (await b.ok('/api/sync/history')).find(one => one.items.some(item => item.key === 'book:w3' && item.deleted))
  await b.app.sync.restore(batch.id, 'book:w3')
  ids.cb = await pairUp(b, c)
  const cb = () => now(c, ids.cb)
  await cb()
  for (const x of [b, c]) {
    assert.equal(await x.has('worldbooks/w1.json'), false)
    assert.equal((await x.read('worldbooks/w2.json')).entries[0].content, 'changed on C')
    assert.equal(await x.has('worldbooks/w3.json'), true)
  }
  // In C's 同步回收站, and put back from there it stays.
  const from = (await c.ok('/api/sync/history')).find(one => one.items.some(item => item.key === 'book:w1' && item.deleted))
  await c.app.sync.restore(from.id, 'book:w1')
  await cb()
  await cb()
  for (const x of [b, c]) assert.equal(await x.has('worldbooks/w1.json'), true)
})

test('the device the deletion was made on remembers it too, whoever ran the sync', async t => {
  const { a, b, c, sync } = await three(t, { triangle: false, prepareC: library })
  await sync.ba()
  await a.ok('/api/worldbooks/w1', { method: 'DELETE' })
  await sync.ba()
  assert.equal(await b.has('worldbooks/w1.json'), false)
  // C has a copy of its own, and has never synced with A.
  await sync.ca()
  assert.equal(await a.has('worldbooks/w1.json'), false)
  assert.equal(await c.has('worldbooks/w1.json'), false)
})

test('what was deleted is remembered over a restart, for 30 days', async t => {
  const { a, sync } = await three(t, { triangle: false })
  await sync.ba()
  await a.ok('/api/worldbooks/w1', { method: 'DELETE' })
  await sync.ba()
  await a.app.sync.stop()
  const kept = await a.read('sync/recent.json')
  assert.deepEqual(kept.gone.map(({ key }) => key), ['book:w1'])
  for (const [days, back] of [[29, false], [31, true]]) {
    const recent = { placed: [], gone: kept.gone.map(one => ({ ...one, at: Date.now() - days * 24 * 3600 * 1000 })) }
    const hub = await instance(t, { discoveryPort: anyPort(), prepare: root => writer(root)('sync/recent.json', recent) })
    const other = await instance(t, { discoveryPort: anyPort(), prepare: library })
    await hub.ok('/api/sync/device', { method: 'PUT', body: { serve: true } })
    await now(other, await pairUp(hub, other))
    assert.equal(await hub.has('worldbooks/w1.json'), back)
    assert.equal(await other.has('worldbooks/w1.json'), back)
    assert.equal(await hub.has('worldbooks/w2.json'), true)
  }
})

for (const [action, side, wanted] of [['replace', 'mine', 'C desc'], ['replace', 'theirs', 'A desc'], ['merge', 'mine', 'C desc']]) {
  test(`one card changed on two devices is asked about once: answered with A (${action}, ${side}), B is not asked`, async t => {
    const { a, b, c, ids, sync } = await three(t)
    await edit(a, 'cards/k1/card.json', doc => { doc.description = 'A desc' })
    await edit(c, 'cards/k1/card.json', doc => { doc.description = 'C desc' })
    await sync.ba()
    await sync.ca()
    await sync.cb()
    assert.equal(await c.app.sync.totalPending(), 2)
    await c.ok(`/api/sync/peers/${ids.ca}/resolve`, { method: 'POST', body: { key: 'card:k1', action, side } })
    assert.equal(await c.app.sync.totalPending(), 0)
    // B before it heard of it from A.
    await sync.cb()
    await sync.ba()
    await sync.ca()
    for (const x of [a, b, c]) {
      assert.equal((await x.read('cards/k1/card.json')).description, wanted)
      assert.equal(await x.app.sync.totalPending(), 0)
    }
  })
}

test('a version kept beside a message goes once it is in its place; played on, it stays', () => {
  const start = chat('c1', 'k1', nodes('u0', 'a1', 'u2'))
  const base = partHashes(partsOf(start, 'chat', {}), 'chat')
  const said = text => {
    const doc = structuredClone(start)
    doc.nodes.n1.text = text
    return doc
  }
  // One device kept A's in place with C's beside it, another C's with A's beside it.
  const merge = (mine, theirs) => mergeChat({ base, mine: { doc: mine, files: {} }, theirs: { doc: theirs, files: {} }, primary: 'mine' }).doc
  const withA = merge(said('A'), said('C'))
  const withC = merge(said('C'), said('A'))
  const texts = doc => Object.values(doc.nodes).filter(node => node.parent === 'n0').map(node => node.text).sort()
  assert.deepEqual(texts(withA), ['A', 'C'])
  assert.deepEqual(texts(merge(withA, withC)), ['A', 'C'])
  // The one beside was being looked at: the same text in its place is, now.
  const beside = Object.values(withC.nodes).find(node => node.parent === 'n0' && node.text === 'A').id
  const looking = structuredClone(withA)
  looking.nodes[beside] = structuredClone(withC.nodes[beside])
  looking.nodes.n0.sel = beside
  assert.equal(merge(looking, withC).nodes.n0.sel, 'n1')
  const played = structuredClone(withC)
  played.nodes.more = { id: 'more', parent: beside, role: 'user', text: 'on with A', sel: null }
  assert.equal(merge(withA, played).nodes[beside].text, 'A')
})

const drop = (x, id) => x.ok(`/api/worldbooks/${id}`, { method: 'DELETE' })
const have = (list, id) => Promise.all(list.map(x => x.has(`worldbooks/${id}.json`)))
/** A device of its own, paired with a listening one. → { x, sync } */
async function another(t, hub, prepare) {
  const x = await instance(t, { discoveryPort: anyPort(), prepare })
  const id = await pairUp(hub, x)
  return { x, id, sync: () => now(x, id) }
}

for (const order of [['ca', 'cb', 'ba'], ['ca', 'ba', 'cb'], ['cb', 'ca', 'ba'], ['ba', 'ca', 'cb']]) {
  test(`made on A, given to B and by B to C, then deleted on A: it does not come back (${order.join(' ')})`, async t => {
    const { a, b, c, sync } = await three(t)
    await a.put('worldbooks/w9.json', book('w9'))
    await sync.ba()
    await sync.cb()
    assert.deepEqual(await have([a, b, c], 'w9'), [true, true, true])
    // A and C never had it in common: nothing between the two says it was deleted.
    await drop(a, 'w9')
    assert.ok(await settle(sync, order) <= 2)
    assert.deepEqual(await have([a, b, c], 'w9'), [false, false, false])
    // Kept for 30 days where a sync deleted it.
    assert.ok((await c.ok('/api/sync/trash')).some(one => one.key === 'book:w9'))
  })
}

for (const order of [['ca', 'cb', 'ba'], ['cb', 'ba', 'ca'], ['ba', 'ca', 'cb']]) {
  test(`deleted on all three and put back on one: it is on all three again, whichever way (${order.join(' ')})`, async t => {
    const { a, b, c, sync } = await three(t)
    const everywhere = async id => {
      const done = await drop(a, id)
      await sync.ba()
      const { batch } = (await b.ok('/api/sync/trash')).find(one => one.key === `book:${id}`)
      await sync.ca()
      await sync.cb()
      assert.deepEqual(await have([a, b, c], id), [false, false, false])
      return { changeId: done.changeId, batch }
    }
    const ways = {
      async 'the bin of A'({ changeId }) { await a.ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: {} }) },
      async 'the 同步回收站 of B'({ batch }, id) { await b.ok('/api/sync/trash/restore', { method: 'POST', body: { batch, key: `book:${id}` } }) },
      async '撤销这次 on B'({ batch }) { await b.ok(`/api/sync/history/${batch}/undo`, { method: 'POST' }) },
      async 'a backup read on A'() {
        const { upload } = await fetch(`${a.base}/api/backup/upload`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip }).then(res => res.json())
        await a.ok('/api/backup/import', { method: 'POST', body: { upload, include: ['books'], conflict: 'keep' } })
        while ((await a.ok('/api/backup/import')).state === 'running') await new Promise(resolve => setTimeout(resolve, 25))
      },
    }
    const made = await a.ok('/api/backup/export', { method: 'POST', body: { include: ['books'] } })
    const zip = Buffer.from(await fetch(`${a.base}${made.path}`).then(res => res.arrayBuffer()))
    for (const [i, [name, putBack]] of Object.entries(ways).entries()) {
      const id = `w${i + 1}`
      await putBack(await everywhere(id), id)
      assert.ok(await settle(sync, order) <= 2, name)
      assert.deepEqual(await have([a, b, c], id), [true, true, true], name)
    }
    // Deleted once more, that counts again.
    await everywhere('w1')
    const { x, sync: with4 } = await another(t, b, library)
    await with4()
    assert.deepEqual(await have([b, x], 'w1'), [false, false])
    assert.deepEqual(await have([b, x], 'w2'), [true, true])
  })
}

for (const order of [['cb', 'ba', 'ca'], ['cb', 'ca', 'ba'], ['ba', 'cb', 'ca']]) {
  test(`put back on A, while C had followed the deletion and B heard of neither: it is on all three, and deleted again it goes (${order.join(' ')})`, async t => {
    const { a, b, c, sync } = await three(t)
    const { changeId } = await drop(a, 'w1')
    await sync.ca()
    assert.deepEqual(await have([a, b, c], 'w1'), [false, true, false])
    await a.ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: {} })
    assert.ok(await settle(sync, order) <= 3)
    assert.deepEqual(await have([a, b, c], 'w1'), [true, true, true])
    // The later of the two counts, on the one that followed too: a deletion made now is on all three.
    for (const x of [c, a]) {
      const again = await drop(x, 'w1')
      assert.ok(await settle(sync, order) <= 3)
      assert.deepEqual(await have([a, b, c], 'w1'), [false, false, false])
      if (x === a) break
      await x.ok(`/api/trash/${again.changeId}/restore`, { method: 'POST', body: {} })
      assert.ok(await settle(sync, order) <= 3)
      assert.deepEqual(await have([a, b, c], 'w1'), [true, true, true])
    }
  })
}

test('put back on A and heard of by B: C, which had followed the deletion, takes it back from B with A away', async t => {
  for (const asks of ['b', 'c']) {
    const { a, b, c, sync } = await three(t, { triangle: false })
    // Either way round: the one that asks, or the one asked, is told.
    if (asks === 'c') await b.ok('/api/sync/device', { method: 'PUT', body: { serve: true } })
    else await c.ok('/api/sync/device', { method: 'PUT', body: { serve: true } })
    await sync.ba()
    await sync.ca()
    const id = asks === 'c' ? await pairUp(b, c) : await pairUp(c, b)
    const bc = () => now(asks === 'c' ? c : b, id)
    await bc()
    const { changeId } = await drop(a, 'w1')
    await sync.ca()
    await a.ok(`/api/trash/${changeId}/restore`, { method: 'POST', body: {} })
    await sync.ba()
    await bc()
    assert.deepEqual(await have([a, b, c], 'w1'), [true, true, true], asks)
  }
})

test('a chat put back and changed since is opened: the device that had only followed its deletion does not take it away', async t => {
  const { a, b, c, sync } = await three(t)
  await a.ok('/api/chats/c1', { method: 'DELETE' })
  await sync.ca()
  const from = (await c.ok('/api/sync/trash')).find(one => one.key === 'chat:c1')
  await c.ok('/api/sync/trash/restore', { method: 'POST', body: { batch: from.batch, key: 'chat:c1' } })
  await sync.ba()
  assert.equal(await b.has('chats/c1.json'), false)
  await sync.ca()
  await edit(c, 'chats/c1.json', doc => { doc.nodes.n3.text = 'played on'; doc.updatedAt = '2026-12-09T00:00:00.000Z' })
  await c.app.sync.chatOpened('c1')
  await new Promise(resolve => setTimeout(resolve, 500))
  for (const x of [b, c]) assert.equal((await x.read('chats/c1.json')).nodes.n3.text, 'played on')
  assert.equal(await c.app.sync.totalPending(), 0)
})

test('a chat that came back here as another device opened it, and is deleted here next, stays deleted', async t => {
  const { a, c, sync } = await three(t)
  await a.ok('/api/chats/c1', { method: 'DELETE' })
  await sync.ca()
  const from = (await c.ok('/api/sync/trash')).find(one => one.key === 'chat:c1')
  await c.ok('/api/sync/trash/restore', { method: 'POST', body: { batch: from.batch, key: 'chat:c1' } })
  await c.app.sync.chatOpened('c1')
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.equal(await a.has('chats/c1.json'), true)
  await a.ok('/api/chats/c1', { method: 'DELETE' })
  await sync.ca()
  assert.deepEqual(await Promise.all([a, c].map(x => x.has('chats/c1.json'))), [false, false])
})

test('deleted here and not synced since: a device paired now does not bring it back; one it changed, or one damaged here, comes', async t => {
  const { a, b, sync } = await three(t, { triangle: false })
  await sync.ba()
  await drop(a, 'w1')
  await drop(a, 'w2')
  await rename(a.file('worldbooks/w3.json'), a.file(`worldbooks/w3.json.bad-${Date.now()}`))
  const { x, sync: withA } = await another(t, a, async root => {
    await library(root)
    await writer(root)('worldbooks/w2.json', book('w2', 'changed there'))
  })
  await withA()
  assert.deepEqual(await have([a, x], 'w1'), [false, false])
  assert.equal((await a.read('worldbooks/w2.json')).entries[0].content, 'changed there')
  assert.deepEqual(await have([a, x], 'w3'), [true, true])
  await sync.ba()
  assert.equal(await b.has('worldbooks/w1.json'), false)
})

for (const unpaired of [true, false]) {
  test(`paired anew, what was deleted on either stays deleted (${unpaired ? 'unpaired first' : 'over the old pairing'})`, async t => {
    const { a, b, ids, sync } = await three(t, { triangle: false })
    await sync.ba()
    await drop(a, 'w1')
    await drop(b, 'w2')
    if (unpaired) await b.ok(`/api/sync/peers/${ids.ba}`, { method: 'DELETE' })
    ids.ba = await pairUp(a, b)
    await sync.ba()
    for (const id of ['w1', 'w2']) assert.deepEqual(await have([a, b], id), [false, false])
    assert.deepEqual(await have([a, b], 'w3'), [true, true])
  })
}

/** What a device of a version before 4.0.1 answers: B, but for the list of what was deleted there. → its port */
async function asBefore(t, b) {
  const at = { host: '127.0.0.1', port: b.app.sync.serverPort() }
  const { deviceId } = await hello(at)
  const keyOf = async id => (await b.read('sync/peers.json')).peers.find(peer => peer.id === id)?.key ?? null
  const pair = Object.fromEntries(['start', 'seal', 'open', 'finish'].map(step => [step, body => postJson(at, `/sync/v1/pair/${step}`, body)]))
  const server = createSyncServer({
    hello: () => hello(at), pair, keyOf,
    async call(me, op, args, payload) {
      const answer = await call({ address: at, me, peer: deviceId, key: await keyOf(me) }, op, args, payload)
      if (op === 'manifest') delete answer.result.deleted
      return answer
    },
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.closeAllConnections?.()
    server.close()
  })
  return server.address().port
}

test('with a device that does not say what it deleted, a missing item is a new one, as before', async t => {
  const { a, b, c, sync } = await three(t, { triangle: false })
  await sync.ba()
  await sync.ca()
  await drop(b, 'w1')
  await drop(c, 'w2')
  const port = await asBefore(t, b)
  const { code } = await b.ok('/api/sync/pairing', { method: 'POST' })
  const { id } = await c.ok('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code } })
  await now(c, id)
  for (const one of ['w1', 'w2']) assert.deepEqual(await have([b, c], one), [true, true])
})

test('30 days after a deletion it does nothing more, and an old base does not start them again', async t => {
  let time = Date.now()
  const clock = () => time
  const { a, sync } = await three(t, { triangle: false, extraA: { clock } })
  await sync.ba()
  // B is away from here on: its base goes on naming all three.
  for (const id of ['w1', 'w2']) await drop(a, id)
  await sync.ca()
  time += 29 * 24 * 3600 * 1000
  await drop(a, 'w3')
  await sync.ca()
  time += 2 * 24 * 3600 * 1000
  await a.put('worldbooks/w2.json', book('w2'))
  await sync.ca()
  await a.app.sync.stop()
  assert.deepEqual((await a.read('sync/recent.json')).gone.map(one => [one.key, Boolean(one.back)]).sort(), [['book:w1', false], ['book:w2', true], ['book:w3', false]])
  const again = await instance(t, { discoveryPort: anyPort(), prepare: root => cp(a.dataRoot, root, { recursive: true }), extra: { clock } })
  const { x, sync: withA } = await another(t, again, library)
  await withA()
  assert.deepEqual(await have([again, x], 'w1'), [true, true])
  assert.deepEqual(await have([again, x], 'w3'), [false, false])
})

for (const by of ['a', 'b']) {
  test(`many deleted on ${by.toUpperCase()} and the player keeps them: they are back on all three and nothing is asked again`, async t => {
    const devices = await three(t)
    const { a, b, c, ids, sync } = devices
    const books = ['w1', 'w2', 'w3', 'w4']
    for (const id of books) await drop(devices[by], id)
    assert.equal((await sync.ba()).held, 4)
    const kept = await b.ok(`/api/sync/peers/${ids.ba}/deletes`, { method: 'POST', body: { apply: false } })
    assert.deepEqual([kept.held, kept.deleted], [0, 0])
    for (const id of books) assert.deepEqual(await have([a, b, c], id), [true, true, true])
    for (const pair of ['cb', 'ca', 'ba']) {
      const done = await sync[pair]()
      assert.deepEqual([done.held, done.deleted, done.conflicts], [0, 0, 0])
    }
    for (const id of books) assert.deepEqual(await have([a, b, c], id), [true, true, true])
  })
}

test('one partner long not seen has an older version in its base: the one last here is what counts as deleted', async t => {
  const { a, c, sync } = await three(t, { triangle: false })
  await sync.ba()
  await sync.ca()
  // B is away; C has the new version, and gives it to a fourth device.
  await a.put('worldbooks/w1.json', book('w1', 'new'))
  await sync.ca()
  await c.ok('/api/sync/device', { method: 'PUT', body: { serve: true } })
  const d = await another(t, c)
  await d.sync()
  await drop(a, 'w1')
  const id = await pairUp(a, d.x)
  await now(d.x, id)
  assert.deepEqual(await have([a, d.x], 'w1'), [false, false])
  await sync.ca()
  assert.equal(await c.has('worldbooks/w1.json'), false)
})

for (const by of ['a', 'b']) {
  test(`a card no longer synced with B (unticked on ${by.toUpperCase()}), then deleted on A and C: B keeps its own, and ticked again it comes back`, async t => {
    const { a, b, c, ids, sync } = await three(t, { triangle: false })
    await a.put('cards/k2/card.json', card('k2', 'K2'))
    await a.put('chats/c2.json', chat('c2', 'k2', nodes('u0', 'a1')))
    await sync.ba()
    await sync.ca()
    const { id } = (await a.ok('/api/sync')).peers.find(peer => peer.name === 'B')
    const tick = cards => (by === 'a' ? a : b).ok(`/api/sync/peers/${by === 'a' ? id : ids.ba}`, { method: 'PUT', body: { cards } })
    const there = () => Promise.all([a, b, c].flatMap(x => ['cards/k2/card.json', 'chats/c2.json'].map(rel => x.has(rel))))
    await tick(['k1'])
    await a.ok('/api/chats/c2', { method: 'DELETE' })
    await a.ok('/api/cards/k2', { method: 'DELETE' })
    await sync.ca()
    await sync.ba()
    assert.deepEqual(await there(), [false, false, true, true, false, false])
    await tick(null)
    await sync.ba()
    await sync.ca()
    assert.deepEqual(await there(), [true, true, true, true, true, true])
  })
}

test('paired anew, the pictures are not read again: the other device waits for the answer', async t => {
  const { a, sync } = await three(t, { triangle: false })
  await sync.ba()
  await a.app.sync.stop()
  // Copied to another place, every file has a new identity: nothing kept of it counts.
  const moved = await instance(t, { discoveryPort: anyPort(), prepare: root => cp(a.dataRoot, root, { recursive: true }) })
  const before = await moved.read('sync/hash-cache.json')
  assert.ok(before.files['cards/k1/avatar.png'])
  const id = (await moved.ok('/api/sync')).peers.find(peer => peer.name === 'B').id
  await moved.ok(`/api/sync/peers/${id}`, { method: 'DELETE' })
  await moved.app.sync.stop()
  assert.deepEqual(await moved.read('sync/hash-cache.json'), before)
})
