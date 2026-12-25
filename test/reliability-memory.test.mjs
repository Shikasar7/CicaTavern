// Exercise the routes and the actual two-device apply path, not just a merge in memory.
import assert from 'node:assert/strict'
import test from 'node:test'
import { card, chat, instance, nodes, pairedPair } from './sync-helpers.mjs'
import { snapshotOf } from '../server/memory.mjs'
import { MEMORY_PART, memoryStamp, needsMemoryUpgrade } from '../server/sync/parts.mjs'

const item = title => ({ id: title, kind: 'event', title, text: title, keys: [], edited: true })
const read = side => side.ok('/api/chats/h/memory')
const titles = async side => (await read(side)).entries.map(e => e.title)
const change = (side, { nodeId, baseRevision }, op) => side.call('/api/chats/h/memory', { method: 'PUT', body: { nodeId, baseRevision, ops: [op] } })
const add = async (side, title, view) => change(side, view ?? await read(side), { type: 'add', entry: item(title) })
const seed = async (side, count = 1) => {
  await side.put('cards/c/card.json', card('c', 'Sample'))
  const tree = nodes('hello', 'reply')
  tree.n1.memory = snapshotOf(Array.from({ length: count }, (_, i) => item('e' + i)), { turns: 1, by: 'edit' })
  await side.put('chats/h.json', chat('h', 'c', tree))
}
const pair = async (t, count) => {
  const { a, b, idOfA } = await pairedPair(t)
  await seed(a, count)
  const post = (path, body) => b.ok('/api/sync/peers/' + idOfA + path, { method: 'POST', body })
  const sync = () => post('/now')
  assert.deepEqual((await sync()).errors, [])
  assert.equal((await read(b)).entries.length, count)
  return { a, b, post, sync }
}

test('mixed versions hold only unshared changes to a modern book, not ordinary turns and old books', () => {
  const doc = chat('h', 'c', nodes('start', 'reply'))
  const node = doc.nodes.n1
  const shared = { fp: 'initial', parts: {} }
  assert.equal(needsMemoryUpgrade(doc, 'changed', shared), false)
  node.memory = snapshotOf([item('legacy')], { turns: 1, by: 'edit' })
  assert.equal(needsMemoryUpgrade(doc, 'changed', shared), false)
  node.memory.ver = 1
  assert.equal(needsMemoryUpgrade(doc, 'changed', shared), true)
  assert.equal(needsMemoryUpgrade(doc, 'changed', shared, 1), false)
  shared.parts[MEMORY_PART] = memoryStamp(doc)
  doc.title = 'Only the title changed'
  assert.equal(needsMemoryUpgrade(doc, 'changed', shared), false)
  node.memory.entries = []
  node.memory.blocked = [{ id: 'legacy', title: 'legacy' }]
  assert.equal(needsMemoryUpgrade(doc, 'changed', shared), true)
  delete node.memory
  node.compaction = { memory: { entries: [{ ...item('archive'), story: { muted: true } }] } }
  assert.equal(needsMemoryUpgrade(doc, 'changed', undefined), true)
})

test('memory: two offline additions to one reply survive real sync, then another round trip', async t => {
  const { a, b, sync } = await pair(t, 1)
  assert.equal((await add(a, 'pc')).status, 200)
  assert.equal((await add(b, 'phone')).status, 200)
  const result = await sync()
  assert.equal(result.merged, 1)
  assert.equal(result.conflicts, 0)
  assert.deepEqual(result.errors, [])
  for (const side of [a, b]) assert.deepEqual((await titles(side)).sort(), ['e0', 'pc', 'phone'])
  assert.equal((await sync()).merged, 0)
  const entry = (await read(b)).entries.find(e => e.title === 'phone')
  assert.equal((await change(b, await read(b), { type: 'delete', id: entry.id })).status, 200)
  assert.equal((await add(a, 'pc2')).status, 200)
  assert.equal((await sync()).merged, 1)
  for (const side of [a, b]) assert.deepEqual((await titles(side)).sort(), ['e0', 'pc', 'pc2'])
})

test('memory: a full book rejects the next item, and concurrent writes cannot replace the book', async t => {
  const a = await instance(t)
  await seed(a, 999)
  const before = await read(a)
  assert.equal((await add(a, 'last', before)).status, 200)
  assert.equal((await add(a, 'stale', before)).status, 409)
  const over = await add(a, 'over')
  assert.equal(over.status, 409)
  assert.match(over.body.error, /已满/)
  assert.equal((await read(a)).entries.length, 1000)
  assert.equal((await titles(a)).at(-1), 'last')
  const stored = (await a.read('chats/h.json')).nodes.n1.memory
  assert.equal(stored.entries.length, 1000)
  assert.equal(stored.entries.at(-1).title, 'last')
})

test('memory: after cancelling compression keep the player note, and do not edit a sibling branch', async t => {
  const a = await instance(t)
  await seed(a)
  const tree = nodes('hello', 'reply')
  tree.n1.compaction = { summary: 'story', at: new Date().toISOString(), turns: 1, memory: snapshotOf([item('auto')], { turns: 1, by: 'compaction' }) }
  await a.put('chats/h.json', chat('h', 'c', tree))
  assert.equal((await add(a, 'mine')).status, 200)
  await a.ok('/api/chats/h/compaction?nodeId=n1', { method: 'DELETE' })
  assert.deepEqual(await titles(a), ['auto', 'mine'])
  const saved = await a.read('chats/h.json')
  const more = nodes('hello', 'reply', 'next', 'answer')
  saved.nodes.n1.sel = 'n2'
  saved.nodes.n2 = more.n2
  saved.nodes.n3 = more.n3
  saved.nodes.n4 = { ...more.n3, id: 'n4', text: 'another answer' }
  await a.put('chats/h.json', saved)
  assert.equal((await add(a, 'A')).status, 200)
  const pick = nodeId => a.ok('/api/chats/h/select', { method: 'POST', body: { nodeId } })
  await pick('n4')
  assert.deepEqual(await titles(a), ['auto', 'mine'])
  await pick('n3')
  assert.deepEqual(await titles(a), ['auto', 'mine', 'A'])
})

test('memory: cancelling a 3.2.0 archive keeps its later in-place edits and leaves an untouched book reversible', async t => {
  const a = await instance(t)
  await seed(a)
  for (const [id, seconds, expected] of [['late', '11', true], ['untouched', '09', false]]) {
    const tree = nodes('hello', 'reply')
    tree.n1.compaction = { summary: 'story', at: '2026-12-01T00:00:10.000Z', turns: 1, memory: {
      at: '2026-12-01T00:00:' + seconds + '.000Z', by: 'compaction', turns: 1, entries: [item('legacy')],
    } }
    await a.put('chats/' + id + '.json', chat(id, 'c', tree))
    const result = await a.ok('/api/chats/' + id + '/compaction?nodeId=n1', { method: 'DELETE' })
    assert.equal(result.keptMemory, expected)
    const saved = await a.ok('/api/chats/' + id + '/memory')
    assert.deepEqual(saved.entries.map(e => e.title), expected ? ['legacy'] : [])
  }
})

test('memory: 999 common notes plus two independent additions cannot make an unimportable archive', async t => {
  const { a, b, post, sync } = await pair(t, 999)
  assert.equal((await add(a, 'pc')).status, 200)
  assert.equal((await add(b, 'phone')).status, 200)
  const done = await sync()
  assert.deepEqual(done.errors, [])
  assert.equal(done.merged, 0)
  assert.equal(done.conflicts, 1)
  const conflict = (await b.ok('/api/sync')).peers[0].conflicts[0]
  assert.equal(conflict.memoryOverflow, 1)
  assert.equal(conflict.canMerge, false)
  assert.equal(conflict.canCopy, true)
  for (const how of ['merge', 'newer']) await post('/resolve-all', { how })
  assert.equal((await titles(a)).at(-1), 'pc')
  assert.equal((await titles(b)).at(-1), 'phone')
  const copy = await post('/resolve', { key: 'chat:h', action: 'copy' })
  const id = copy.done.copied.slice(5)
  for (const side of [a, b]) {
    assert.equal((await titles(side)).at(-1), 'phone')
    const extra = await side.ok('/api/chats/' + id + '/memory')
    assert.equal(extra.entries.at(-1).title, 'pc')
  }
})
