import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createFrameStorage } from '../server/frame-storage.mjs'
import { writeJson } from '../server/store.mjs'

async function folder(t) {
  const dir = await mkdtemp(path.join(tmpdir(), 'cica-batches-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

test('batches: isolation, bounded pages, migration, compare-and-set, concurrent legacy writes, failure and restart', async t => {
  const dir = await folder(t)
  let fail = false
  let storage = createFrameStorage(dir, { write: async (...args) => {
    if (fail) throw new Error('disk full')
    await writeJson(...args)
  } })
  const request = (op, extra = {}) => storage.plugin('p', 'chat1', { op, ...extra })
  const owner = 'plugin:p'
  await storage.change(owner, [{ key: 'old', value: 'saved' }])
  const entries = Array.from({ length: 100 }, (_, i) => [`memory/${i}`, String(i)])
  const first = await request('write', { entries })
  const pair = await Promise.allSettled(['A', 'B'].map(value => request('write', { entries: [['memory/end', value]], revision: first.revision })))
  assert.deepEqual(pair.map(p => p.status), ['fulfilled', 'rejected'])
  await Promise.all([storage.change(owner, [{ key: 'new', value: 'ok' }]), request('write', { entries: [['__proto__', 'safe']] })])
  assert.deepEqual((await storage.one(owner)).data, { old: 'saved', new: 'ok' })
  const page = await request('read', { prefix: 'memory/' })
  assert.equal(page.entries.length, 100)
  assert.deepEqual((await request('read', { after: page.next, revision: page.revision, prefix: 'memory/' })).entries, [['memory/end', 'A']])
  for (const [id, chat] of [['p', 'chat2'], ['q', 'chat1']]) assert.deepEqual((await storage.plugin(id, chat, { op: 'read' })).entries, [])
  await assert.rejects(request('grant', { expanded: true }))
  await assert.rejects(request('export'))
  await assert.rejects(request('write', { entries: [['a', '1'], ['b', 2]] }))
  await assert.rejects(request('write', { entries: [['a', 'x'.repeat(64_000)]] }))
  fail = true
  await assert.rejects(request('delete', { keys: ['__proto__'] }), /disk full/)
  storage = createFrameStorage(dir)
  assert.deepEqual((await request('read', { prefix: '__' })).entries, [['__proto__', 'safe']])
  assert.equal((await request('usage')).revision, page.revision)
  await storage.forget(owner)
  await assert.rejects(request('write', { entries: [['x', '1']] }))
})

test('quota is shared, legacy remains capped, revoke keeps data and permits deletion, clear preserves legacy', async t => {
  const storage = createFrameStorage(await folder(t))
  const owner = 'plugin:p'
  const admin = (op, expanded) => storage.plugin('p', null, { op, expanded }, { admin: true })
  const put = key => storage.plugin('p', 'a', { op: 'write', entries: [[key, 'x'.repeat(50_000)]] })
  await storage.change(owner, [{ key: 'old', value: 'y'.repeat(449_990) }])
  // The rest of the room as it comes, but for less than one of these.
  const others = Array.from({ length: 91 }, (_, n) => [`fill${n}`, 'x'.repeat(49_950)])
  await storage.takeRows(owner, 'z', { rows: Object.fromEntries(others) }, { check: () => true })
  const before = (await admin('usage')).batch
  const outcomes = await Promise.allSettled([put('a'), put('b')])
  assert.ok(outcomes.every(o => o.status === 'rejected'))
  assert.equal((await admin('usage')).batch, before)
  assert.equal((await admin('usage')).limit, 5_000_000)
  assert.equal((await admin('grant', true)).limit, 10_000_000)
  await Promise.all([put('a'), put('b')])
  assert.ok((await storage.change(owner, [{ key: 'extra', value: 'x'.repeat(51_000) }])).refused)
  assert.equal((await admin('grant', false)).readOnly, true)
  assert.equal((await admin('export')).rows.length, 93)
  await assert.rejects(put('c'))
  assert.ok((await storage.change(owner, [{ key: 'extra', value: '1' }])).refused)
  assert.equal((await storage.plugin('p', 'a', { op: 'read' })).entries.length, 1)
  await storage.plugin('p', 'a', { op: 'delete', keys: ['a'] })
  assert.equal((await admin('clear')).batch, 0)
  assert.equal((await storage.one(owner)).data.old.length, 449_990)
})

test('the expanded ceiling is per plugin across chats, inclusive, and a failed write cannot evict data', async () => {
  const { operate } = await import('../server/plugin-storage.mjs')
  const rows = Array.from({ length: 161 }, (_, n) => ['old-chat', String(n), 'x'.repeat(62_000)])
  const state = { expanded: true, rows, revision: 'a' }
  const run = entries => operate(state, 2, 'new-chat', { op: 'write', entries }, false)
  const spare = run([['new', '']]).result.remaining
  assert.equal(run([['new', 'y'.repeat(spare)]]).result.used, 10_000_000)
  assert.throws(() => run([['new', 'y'.repeat(spare + 1)]]), /10000001/)
  assert.equal(state.rows.length, 161)
  assert.equal(state.revision, 'a')
})

// The review of b33e044 (2026-12-14): a batch file held for a moment is not a damaged one; a damaged one stops only the
// batches, and the player can clear it (kept aside) from 数据与容量.
const batchName = async id => 'batch-' + (await import('../server/frame-storage.mjs')).frameStorageName(`plugin:${id}`)

test('a batch file held by another program for a moment is read again, not taken as damaged', async t => {
  const dir = await folder(t)
  await createFrameStorage(dir).plugin('p', 'chat1', { op: 'write', entries: [['k', 'v']] })
  let held = 3
  const storage = createFrameStorage(dir, { read: async (file, ...rest) => {
    if (path.basename(file).startsWith('batch-') && held-- > 0) throw Object.assign(new Error('held'), { code: 'EBUSY' })
    return readFile(file, ...rest)
  } })
  assert.deepEqual((await storage.plugin('p', 'chat1', { op: 'read' })).entries, [['k', 'v']])
  assert.ok(held <= 0, 'it was held, and read again')
})

test('a damaged batch file: localStorage still reads, writes and takes over; batches are refused; clear keeps it aside and starts again; uninstalling takes the copy too', async t => {
  const dir = await folder(t)
  const storage = createFrameStorage(dir)
  const owner = 'plugin:p'
  const admin = op => storage.plugin('p', null, { op }, { admin: true })
  await storage.change(owner, [{ key: 'old', value: 'saved' }])
  await storage.plugin('p', 'chat1', { op: 'write', entries: [['k', 'v']] })
  const file = path.join(dir, await batchName('p'))
  await writeFile(file, '{"owner":"plugin:p","batch":{"rows":[["chat1"')
  // The ordinary store goes on.
  assert.deepEqual(await storage.change(owner, [{ key: 'new', value: 'ok' }]), { room: 500_000 - JSON.stringify({ old: 'saved', new: 'ok' }).length })
  assert.deepEqual((await storage.one(owner)).data, { old: 'saved', new: 'ok' })
  assert.deepEqual(await storage.takeOver({ [owner]: { moved: '1' } }), { taken: [owner], left: {} })
  // Its own limit still holds.
  assert.ok((await storage.change(owner, [{ key: 'big', value: 'x'.repeat(500_000) }])).refused)
  // Batches: refused, told apart by a code, the file as it was.
  for (const request of [{ op: 'write', entries: [['a', '1']] }, { op: 'read' }, { op: 'usage' }]) {
    await assert.rejects(storage.plugin('p', 'chat1', request), error => error.status === 503 && error.storageCode === 'damaged')
  }
  await assert.rejects(admin('export'), error => error.storageCode === 'damaged' && /清空/.test(error.message))
  assert.equal(await readFile(file, 'utf8'), '{"owner":"plugin:p","batch":{"rows":[["chat1"')
  // Clear: the damaged file is kept beside it under another name, and the plugin starts with no batches.
  const cleared = await admin('clear')
  assert.equal(cleared.batch, 0)
  assert.equal(cleared.local, JSON.stringify({ old: 'saved', new: 'ok', moved: '1' }).length)
  const aside = (await readdir(dir)).filter(name => name.startsWith((path.basename(file)) + '.damaged-'))
  assert.equal(aside.length, 1)
  assert.equal(await readFile(path.join(dir, aside[0]), 'utf8'), '{"owner":"plugin:p","batch":{"rows":[["chat1"')
  await storage.plugin('p', 'chat1', { op: 'write', entries: [['a', '1']] })
  assert.deepEqual((await storage.plugin('p', 'chat1', { op: 'read' })).entries, [['a', '1']])
  assert.equal((await storage.one(owner)).data.old, 'saved')
  // Gone with its plugin, the copy kept aside too.
  await storage.forget(owner)
  assert.deepEqual((await readdir(dir)).filter(name => name.includes(path.basename(file))), [])
})

test('each refusal of a batch carries a code a plugin can tell apart', async t => {
  const storage = createFrameStorage(await folder(t))
  const request = (op, extra = {}) => storage.plugin('p', 'chat1', { op, ...extra })
  const code = async asked => asked.then(() => null, error => error.storageCode)
  await request('write', { entries: [['k', 'v']] })
  assert.equal(await code(request('write', { entries: [['k', 'w']], revision: 'stale' })), 'conflict')
  assert.equal(await code(request('write', { entries: [['big', 'x'.repeat(60_000)]] }).then(() => Promise.all(Array.from({ length: 84 }, (_, i) => request('write', { entries: [[`big${i}`, 'x'.repeat(60_000)]] }))))), 'quota')
  assert.equal(await code(request('write', { entries: [['k', 1]] })), 'invalid')
  assert.equal(await code(request('nothing')), 'invalid')
  assert.equal(await code(storage.plugin('no/such', 'chat1', { op: 'read' })), 'invalid')
  await storage.forget('plugin:p')
  assert.equal(await code(request('read')), 'unavailable')
})
