// Ordinary sync hashes only the node. Check that local memory edits and receipts
// remain useful in a re-merge, without a new protocol or access to real chats.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeChat, MEMORY_PART, memoryStamp, partHashes, partsOf } from '../server/sync/parts.mjs'
import { canUndoMemory, MAX_ENTRIES, memoryOf, memoryRecord, retainEditedBook, trimLog } from '../server/memory-snapshot.mjs'
import { applyMemoryOps, installLog, writeMemory, revision } from '../server/memory-write.mjs'

const note = (id, text = '旧记录', more = {}) => ({ id, kind: 'event', title: id, keys: [], text, ...more })
const chat = (entries = [note('灯塔')]) => ({ id: 'chat', nodes: { root: { id: 'root', sel: null, role: 'assistant', text: '开场', memory: { entries, turns: 1 } } } })
const nodeOf = doc => doc.nodes.root
const book = doc => memoryOf([nodeOf(doc)])
const item = (doc, id) => book(doc).entries.find(e => e.id === id)
function edit(doc, op) {
  const path = [nodeOf(doc)]
  writeMemory(path, { nodeId: 'root', baseRevision: revision(path), ops: [op] })
  return book(doc).lastOp
}
function tidy(doc, notes) {
  const { snapshot, log } = applyMemoryOps(book(doc), [notes], { actor: 'tidy', turns: 3 })
  nodeOf(doc).memory = snapshot
  installLog(nodeOf(doc), log)
}
function merge(base, a, b, primary = 'mine') {
  const side = doc => ({ doc: structuredClone(doc), files: {} })
  return mergeChat({ base: partHashes(partsOf(base, 'chat'), 'chat'), mine: side(a), theirs: side(b), primary }).doc
}
function stable(base, a, b) {
  const result = merge(base, a, b)
  assert.deepEqual(merge(base, b, a), result, 'symmetric')
  assert.deepEqual(merge(base, a, b, 'theirs'), result, 'primary does not decide the book')
  for (const peer of [a, b, result]) {
    assert.deepEqual(merge(base, result, peer), result, 'retry sends no duplicate changes')
    assert.deepEqual(merge(base, peer, result), result, 'retry from the other endpoint')
  }
  return result
}

test('simultaneous manual and automatic edits: player wins; recoverable alternative never widens the audience', () => {
  const base = chat()
  const a = structuredClone(base)
  const b = structuredClone(base)
  edit(a, { type: 'edit', id: '灯塔', entry: note('灯塔', '手改，钥匙已归还。', { story: { knownBy: ['沈砚', '青禾'], muted: true } }) })
  tidy(b, { entries: [note('灯塔', '第一次整理')] })
  tidy(b, { entries: [note('灯塔', '第二次整理', { story: { knownBy: ['沈砚', '阿澈'] } })] })
  item(b, '灯塔').at = '2099-01-01T00:00:00.000Z'
  assert.ok(item(b, '灯塔').rev > item(a, '灯塔').rev)
  const result = stable(base, a, b)
  const winner = item(result, '灯塔')
  assert.equal(winner.text, '手改，钥匙已归还。')
  assert.deepEqual(winner.story, { knownBy: ['沈砚'], muted: true })
  const sync = nodeOf(result).memoryLog.find(r => r.actor === 'sync')
  assert.equal(sync.changes[0].before.text, '第二次整理')
  assert.equal(canUndoMemory(book(result), sync), true)
  edit(result, { type: 'undo', opId: sync.opId })
  assert.equal(item(result, '灯塔').text, '第二次整理')
  assert.deepEqual(item(result, '灯塔').story, winner.story)
  assert.equal(canUndoMemory(book(result), sync), false)
  assert.deepEqual(merge(base, result, a), result)
  assert.throws(() => edit(result, { type: 'undo', opId: sync.opId }), /变动/)
})

test('conflicting manual edits keep the stricter of both policies, including disjoint lists', () => {
  const base = chat()
  const a = structuredClone(base), b = structuredClone(base)
  edit(a, { type: 'edit', id: '灯塔', entry: note('灯塔', '来自甲', { story: { knownBy: ['甲'] } }) })
  edit(b, { type: 'edit', id: '灯塔', entry: note('灯塔', '来自乙', { story: { knownBy: ['乙'], muted: true } }) })
  item(a, '灯塔').at = '2099-01-01T00:00:00.000Z'
  const merged = stable(base, a, b)
  assert.equal(item(merged, '灯塔').text, '来自甲')
  assert.deepEqual(item(merged, '灯塔').story, { knownBy: [], muted: true })
})

test('missing story preserves restrictions; explicit clearing takes effect even with a concurrent unrelated addition', () => {
  const base = chat([note('灯塔', '原文', { story: { knownBy: ['沈砚'], muted: true } })])
  edit(base, { type: 'edit', id: '灯塔', entry: note('灯塔', '旧版客户端的修改') })
  assert.deepEqual(item(base, '灯塔').story, { knownBy: ['沈砚'], muted: true })
  const a = structuredClone(base), b = structuredClone(base)
  edit(a, { type: 'edit', id: '灯塔', entry: note('灯塔', '已公开', { story: null }) })
  edit(b, { type: 'add', entry: note('另一个事件') })
  const result = stable(base, a, b)
  assert.equal(item(result, '灯塔').story, undefined)
  assert.equal(book(result).entries.length, 2)
  assert.equal(nodeOf(result).memoryLog.some(r => r.actor === 'sync'), false, 'a known predecessor is not a competing edit')
})

test('allowing a previously blocked title survives unrelated edits and can be undone independently', () => {
  const base = chat()
  edit(base, { type: 'delete', id: '灯塔' })
  const a = structuredClone(base), b = structuredClone(base)
  const release = edit(a, { type: 'allow', id: '灯塔' })
  edit(b, { type: 'add', entry: note('别的事') })
  const result = stable(base, a, b)
  assert.deepEqual(book(result).blocked, [])
  assert.equal(item(result, '灯塔'), undefined)
  assert.equal(book(result).entries.length, 1)
  const replay = structuredClone(result)
  tidy(replay, { entries: [note('灯塔', '新剧情')] })
  assert.equal(book(replay).entries.length, 2)
  edit(result, { type: 'undo', opId: release })
  assert.equal(book(result).blocked[0].title, '灯塔')
  assert.deepEqual(merge(base, result, a), result)
})

test('undoing an addition leaves only an id-specific receipt, not a ban on same-named events', () => {
  const base = chat([])
  const opId = edit(base, { type: 'add', entry: note('灯塔') })
  const id = book(base).entries[0].id
  const a = structuredClone(base), b = structuredClone(base)
  const undo = edit(a, { type: 'undo', opId })
  edit(b, { type: 'add', entry: note('灯塔', '同名的别件事') })
  const result = stable(base, a, b)
  assert.deepEqual(book(result).entries.map(e => e.text), ['同名的别件事'])
  assert.equal(item(result, id), undefined)
  assert.deepEqual(book(result).blocked, [])
  assert.equal(book(result).removed[0].id, id)
  assert.equal('title' in book(result).removed[0], false)
  assert.equal('text' in book(result).removed[0], false)
  edit(result, { type: 'undo', opId: undo })
  assert.equal(item(result, id).text, '旧记录')
  assert.equal(book(result).entries.length, 2)
})

test('deletions use positive evidence: identical legacy entries stay deleted; a concurrent edit stays live', () => {
  const base = chat()
  const a = structuredClone(base), b = structuredClone(base)
  edit(a, { type: 'delete', id: '灯塔' })
  edit(b, { type: 'add', entry: note('雨夜') })
  assert.equal(item(stable(base, a, b), '灯塔'), undefined)
  edit(b, { type: 'edit', id: '灯塔', entry: note('灯塔', '新内容') })
  const result = stable(base, a, b)
  assert.equal(item(result, '灯塔').text, '新内容')
  assert.deepEqual(book(result).blocked, [])
  const unknown = chat([])
  nodeOf(unknown).memory.blocked = [{ id: '灯塔', previous: null, title: '灯塔', rev: 50 }]
  const old = chat([note('灯塔', '未编号的旧版修改')])
  assert.equal(item(stable(base, unknown, old), '灯塔').text, '未编号的旧版修改')
})

test('auto-removal does not return on retry, even after all undo logs are gone', () => {
  const base = chat()
  const a = structuredClone(base), b = structuredClone(base)
  tidy(a, { removed: ['灯塔'] })
  delete nodeOf(a).memoryLog
  edit(b, { type: 'add', entry: note('别的事') })
  const result = stable(base, a, b)
  assert.equal(item(result, '灯塔'), undefined)
  assert.deepEqual(book(result).blocked, [])
  tidy(result, { entries: [note('灯塔', '另一次去灯塔')] })
  assert.equal(book(result).entries.length, 2)
})

test('undo restores the original order, no-op edits and pinning do not create history or advance revisions', () => {
  const doc = chat(['甲', '乙', '丙', '丁'].map(id => note(id)))
  const before = structuredClone(doc)
  edit(doc, { type: 'edit', id: '乙', entry: note('乙') })
  edit(doc, { type: 'pin', id: '乙', pinned: false })
  assert.deepEqual(doc, before)
  const op = edit(doc, { type: 'edit', id: '乙', entry: note('乙', '更正') })
  const pin = edit(doc, { type: 'pin', id: '丙', pinned: true })
  edit(doc, { type: 'undo', opId: op })
  assert.equal(item(doc, '乙').text, '旧记录')
  assert.equal(item(doc, '丙').pinned, true)
  edit(doc, { type: 'undo', opId: pin })
  assert.equal(item(doc, '丙').pinned, undefined)
  assert.equal(item(doc, '丙').correction, undefined)
  tidy(doc, { removed: ['乙', '丙'], entries: [note('戊')] })
  const tidyId = book(doc).lastOp
  assert.deepEqual(book(doc).entries.map(e => e.title), ['甲', '丁', '戊'])
  edit(doc, { type: 'undo', opId: tidyId })
  assert.deepEqual(book(doc).entries.map(e => e.title), ['甲', '乙', '丙', '丁'])
})

test('history bounds apply to the complete UTF-8 record and to the array including separators', () => {
  const large = memoryRecord('id', 'time', 'sync', [{ id: 'n', before: note('n', '字'.repeat(90000)) }])
  assert.deepEqual(large.ids, ['n'])
  assert.equal(large.changes, undefined)
  assert.equal(canUndoMemory({ entries: [] }, large), false)
  const records = Array.from({ length: 60 }, (_, i) => memoryRecord(String(i), '', 'edit', [{ id: 'n' }]))
  assert.deepEqual(trimLog(records), records.slice(-50))
  const big = records.map(r => ({ ...r, text: '字'.repeat(35000) }))
  const trimmed = trimLog(big)
  assert.equal(trimmed.at(-1), big.at(-1))
  assert.ok(Buffer.byteLength(JSON.stringify(trimmed)) <= 1024 * 1024)
  assert.ok(Buffer.byteLength(JSON.stringify(big.slice(-trimmed.length - 1))) > 1024 * 1024)
})

test('more than 50 conflicts in a single merge keep the losing versions within the byte budget', () => {
  const base = chat(Array.from({ length: 66 }, (_, i) => note('n' + i)))
  const a = structuredClone(base), b = structuredClone(base)
  tidy(a, { entries: book(a).entries.map(e => ({ ...e, text: '版本甲' })) })
  tidy(b, { entries: book(b).entries.map(e => ({ ...e, text: '版本乙' })) })
  const result = stable(base, a, b)
  const logs = nodeOf(result).memoryLog.filter(r => r.actor === 'sync')
  assert.equal(logs.reduce((sum, r) => sum + r.count, 0), 66)
  assert.equal(new Set(logs.flatMap(r => r.changes.map(c => c.id))).size, 66)
  assert.ok(logs.every(r => canUndoMemory(book(result), r)))
  const first = logs[0]
  edit(result, { type: 'undo', opId: first.opId })
  for (const change of first.changes) assert.equal(item(result, change.id).text, change.before.text)
  assert.equal(canUndoMemory(book(result), first), false)
  assert.ok(logs.slice(1).every(r => canUndoMemory(book(result), r)))
})

// The book lies on messages and the latest one on the path is read: these change it on different messages.
const pathTo = (doc, id) => {
  const path = []
  for (let node = doc.nodes[id]; node; node = doc.nodes[node.parent]) path.unshift(node)
  return path
}
const bookAt = (doc, id) => memoryOf(pathTo(doc, id))
const at = (doc, id, title) => bookAt(doc, id).entries.find(e => e.id === title)
const play = (doc, id, parent, more = {}) => {
  doc.nodes[id] = { id, parent, role: 'assistant', text: id, sel: null, ...more }
  if (parent) doc.nodes[parent].sel = id
}
const story = (entries = [note('lamp'), note('ring')]) => {
  const doc = { id: 'chat', nodes: {} }
  play(doc, 'n0', null, { memory: { entries, turns: 1 } })
  return doc
}
const editAt = (doc, id, op) => {
  const path = pathTo(doc, id)
  writeMemory(path, { nodeId: id, baseRevision: revision(path), ops: [op] })
  return doc.nodes[id].memory.lastOp
}
const tidyAt = (doc, id, notes, actor = 'tidy') => {
  const { snapshot, log } = applyMemoryOps(bookAt(doc, id), [notes], { actor, turns: 3 })
  if (actor === 'compaction') doc.nodes[id].compaction = { summary: '前情', at: snapshot.at, memoryBase: bookAt(doc, id)?.ver ?? 0, memory: snapshot }
  else doc.nodes[id].memory = snapshot
  installLog(doc.nodes[id], log)
}
const contents = (doc, id) => bookAt(doc, id).entries.map(e => `${e.id}=${e.text}`).sort()

test('a book changed on an earlier message while the other device played on: the changes reach the later book', () => {
  const base = story()
  const phone = structuredClone(base), computer = structuredClone(base)
  editAt(phone, 'n0', { type: 'edit', id: 'lamp', entry: note('lamp', '玩家改的') })
  editAt(phone, 'n0', { type: 'add', entry: note('new', '玩家加的') })
  const added = phone.nodes.n0.memory.entries.find(e => e.title === 'new').id
  const gone = editAt(phone, 'n0', { type: 'delete', id: 'ring' })
  play(computer, 'n1', 'n0')
  play(computer, 'n2', 'n1')
  tidyAt(computer, 'n2', { entries: [note('later', '后来的事')] })
  const later = computer.nodes.n2.memory.entries.find(e => e.title === 'later').id
  const result = stable(base, phone, computer)
  assert.deepEqual(contents(result, 'n2'), [`${added}=玩家加的`, `${later}=后来的事`, 'lamp=玩家改的'].sort())
  assert.deepEqual(bookAt(result, 'n2').blocked.map(e => e.id), ['ring'])
  // Each side's own versions are what they were.
  assert.equal(at(computer, 'n2', 'lamp').text, '旧记录')
  // Still taken back from where the story is now.
  editAt(result, 'n2', { type: 'undo', opId: gone })
  assert.equal(at(result, 'n2', 'ring').text, '旧记录')
})

test('one entry changed on both messages: the player\'s stays, the other can be taken back from the change list', () => {
  const base = story()
  const phone = structuredClone(base), computer = structuredClone(base)
  editAt(phone, 'n0', { type: 'edit', id: 'lamp', entry: note('lamp', '玩家改的') })
  play(computer, 'n1', 'n0')
  tidyAt(computer, 'n1', { entries: [note('lamp', '整理改的')] })
  const result = stable(base, phone, computer)
  assert.equal(at(result, 'n1', 'lamp').text, '玩家改的')
  const sync = result.nodes.n1.memoryLog.find(r => r.actor === 'sync')
  assert.equal(sync.changes[0].before.text, '整理改的')
  editAt(result, 'n1', { type: 'undo', opId: sync.opId })
  assert.equal(at(result, 'n1', 'lamp').text, '整理改的')
})

test('both played on, each its own way: a change made after the parting stays on its branch, one made before is on both', () => {
  const base = story()
  const phone = structuredClone(base), computer = structuredClone(base)
  play(phone, 'p1', 'n0')
  editAt(phone, 'p1', { type: 'edit', id: 'lamp', entry: note('lamp', '手机这条路上的') })
  play(computer, 'c1', 'n0')
  tidyAt(computer, 'c1', { entries: [note('later')] })
  const apart = merge(base, phone, computer)
  assert.equal(at(apart, 'p1', 'lamp').text, '手机这条路上的')
  assert.deepEqual(apart.nodes.p1.memory, phone.nodes.p1.memory)
  assert.deepEqual(apart.nodes.c1.memory, computer.nodes.c1.memory)
  // Changed on the message both went on from, before the phone wrote a book of its own further down.
  editAt(phone, 'n0', { type: 'edit', id: 'ring', entry: note('ring', '分开以前的') })
  const result = merge(base, phone, computer)
  assert.deepEqual(bookAt(merge(base, computer, phone), 'c1'), bookAt(result, 'c1'))
  assert.deepEqual(merge(base, result, computer), result)
  assert.equal(at(result, 'c1', 'ring').text, '分开以前的')
  assert.equal(at(result, 'c1', 'lamp').text, '旧记录')
  assert.deepEqual(result.nodes.p1.memory, phone.nodes.p1.memory)
})

test('an old book not changed is not joined into a later one, whatever else of its message changed', () => {
  const base = story()
  editAt(base, 'n0', { type: 'edit', id: 'lamp', entry: note('lamp', '第一版') })
  // Changed more often than an entry keeps its predecessors, then deleted: the first version is not known to be older.
  const rewrite = (doc, id) => {
    for (let i = 0; i < 6; i++) editAt(doc, id, { type: 'edit', id: 'lamp', entry: note('lamp', `改 ${i}`) })
    editAt(doc, id, { type: 'delete', id: 'lamp' })
  }
  const phone = structuredClone(base), computer = structuredClone(base)
  phone.nodes.n0.media = { images: [{ file: 'a.png' }] }
  play(computer, 'n1', 'n0')
  rewrite(computer, 'n1')
  assert.equal(at(stable(base, phone, computer), 'n1', 'lamp'), undefined)
  // The computer changed the earlier one as well: the two books differ, and still only one side changed any.
  computer.nodes.n1.memory = undefined
  rewrite(computer, 'n0')
  tidyAt(computer, 'n1', { entries: [note('later')] })
  const parts = { ...partHashes(partsOf(base, 'chat'), 'chat'), [MEMORY_PART]: memoryStamp(base) }
  const merged = mergeChat({ base: parts, mine: { doc: phone, files: {} }, theirs: { doc: computer, files: {} }, primary: 'mine' }).doc
  assert.equal(at(merged, 'n1', 'lamp'), undefined)
  // The two never synced this chat: nothing says which is the older.
  const unknown = mergeChat({ base: null, mine: { doc: structuredClone(story()), files: {} }, theirs: { doc: computer, files: {} }, primary: 'mine' }).doc
  assert.deepEqual(unknown.nodes.n1.memory, computer.nodes.n1.memory)
})

test('the later book is a compaction\'s: the change is in it, and stays when the compaction is undone', () => {
  const base = story()
  const phone = structuredClone(base), computer = structuredClone(base)
  editAt(phone, 'n0', { type: 'edit', id: 'lamp', entry: note('lamp', '玩家改的') })
  editAt(phone, 'n0', { type: 'delete', id: 'ring' })
  play(computer, 'n1', 'n0')
  tidyAt(computer, 'n1', { entries: [note('later')] }, 'compaction')
  const result = stable(base, phone, computer)
  assert.equal(at(result, 'n1', 'lamp').text, '玩家改的')
  assert.equal(at(result, 'n1', 'ring'), undefined)
  assert.equal(retainEditedBook(result.nodes.n1), true)
  delete result.nodes.n1.compaction
  assert.equal(at(result, 'n1', 'lamp').text, '玩家改的')
  assert.equal(at(result, 'n1', 'ring'), undefined)
})

test('the message with the later book had its text changed on both sides: the change is in both versions of it', () => {
  const base = story()
  play(base, 'n1', 'n0')
  const phone = structuredClone(base), computer = structuredClone(base)
  editAt(phone, 'n0', { type: 'edit', id: 'lamp', entry: note('lamp', '玩家改的') })
  phone.nodes.n1.text = '手机改的正文'
  computer.nodes.n1.text = '电脑改的正文'
  tidyAt(computer, 'n1', { entries: [note('later')] })
  for (const primary of ['mine', 'theirs']) {
    const result = merge(base, phone, computer, primary)
    const version = Object.values(result.nodes).find(node => node.text === '电脑改的正文')
    assert.deepEqual(bookAt(result, version.id).entries.map(e => e.text), ['玩家改的', '旧记录', '旧记录'])
    assert.equal(at(result, 'n1', 'lamp').text, '玩家改的')
    assert.deepEqual(merge(base, result, phone), result)
    assert.deepEqual(merge(base, result, computer), result)
  }
})

test('a later book that would go over the limit: nothing is merged', () => {
  const base = story([])
  const phone = structuredClone(base), computer = structuredClone(base)
  for (const id of ['a', 'b', 'c']) editAt(phone, 'n0', { type: 'add', entry: note(id) })
  play(computer, 'n1', 'n0', { memory: { entries: Array.from({ length: MAX_ENTRIES - 1 }, (_, i) => note(`n${i}`)), turns: 2, ver: 2 } })
  const side = doc => ({ doc, files: {} })
  const parts = partHashes(partsOf(base, 'chat'), 'chat')
  assert.deepEqual(mergeChat({ base: parts, mine: side(phone), theirs: side(computer), primary: 'mine' }), { memoryOverflow: 2 })
  assert.deepEqual(mergeChat({ base: parts, mine: side(computer), theirs: side(phone), primary: 'mine' }), { memoryOverflow: 2 })
})

test('one entry changed on the earlier message: the others there, long rewritten or gone in the later book, stay as they are now', () => {
  const base = story([])
  tidyAt(base, 'n0', { entries: [note('lamp'), note('ring'), note('key')] })
  const phone = structuredClone(base), computer = structuredClone(base)
  const named = (doc, node, title) => bookAt(doc, node).entries.find(e => e.title === title)
  const [lamp, ring] = ['lamp', 'ring'].map(title => named(base, 'n0', title).id)
  editAt(phone, 'n0', { type: 'edit', id: lamp, entry: note('lamp', '玩家改的') })
  // More often than an entry keeps its predecessors.
  let last = 'n0'
  for (let i = 1; i <= 6; i++) {
    play(computer, `n${i}`, last)
    last = `n${i}`
    tidyAt(computer, last, { entries: [note('ring', `戒指 ${i}`), note('key', `钥匙 ${i}`)] })
  }
  tidyAt(computer, last, { entries: [], removed: ['ring'] })
  // A long story drops its older books (thinSnapshots), what was changed by which operation stays.
  const thinned = structuredClone(computer)
  delete thinned.nodes.n0.memory
  for (const there of [computer, thinned]) {
    const result = stable(base, phone, there)
    assert.equal(named(result, last, 'lamp').text, '玩家改的')
    assert.equal(at(result, last, ring), undefined)
    assert.deepEqual(named(result, last, 'key'), named(computer, last, 'key'))
    assert.deepEqual(result.nodes[last].memoryLog, computer.nodes[last].memoryLog)
  }
})
