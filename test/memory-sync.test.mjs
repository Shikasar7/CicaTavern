// Ordinary sync hashes only the node. Check that local memory edits and receipts
// remain useful in a re-merge, without a new protocol or access to real chats.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mergeChat, partHashes, partsOf } from '../server/sync/parts.mjs'
import { canUndoMemory, memoryOf, memoryRecord, trimLog } from '../server/memory-snapshot.mjs'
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
