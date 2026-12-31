// A chat file in its second form (server/chat-form.mjs), which 4.0 writes and this version only reads: the chat comes
// out byte for byte, wherever a chat's file is read (opened, listed, backed up, synced, in 图库), and is saved in the
// first form again. One of a form not known here, or one that does not add up, is refused and stays as it is.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { isPacked, unpackChat } from '../server/chat-form.mjs'
import { createBackup } from '../server/backup.mjs'
import { createZipWriter, openZipFile } from '../server/backup-zip.mjs'
import { NOTICE, changeOf, packChat } from './chat-form-pack.mjs'
import { card, instance, pairedPair, PNG } from './sync-helpers.mjs'

const copy = value => JSON.parse(JSON.stringify(value))
const same = (a, b, why) => assert.equal(JSON.stringify(a), JSON.stringify(b), why)
const AT = '2026-12-01T00:00:00.000Z'

/** A story of `rounds` with a branch, variables that change a little each round and a board. */
function story(id = 'h1', rounds = 40) {
  const people = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`人物${i}`, { 好感: i, 近况: '昨夜守到三更，今晨起得很早' }]))
  const nodes = { root: { id: 'root', parent: null, role: 'assistant', text: '开场', display: '开场', state: { 银两: 1, people }, sel: 'u1', createdAt: AT } }
  let parent = 'root'
  for (let i = 1; i <= rounds; i++) {
    const state = { ...copy(nodes[parent].state), 银两: i }
    state.people[`人物${i % 60}`].好感 = 100 + i
    nodes[`u${i}`] = { id: `u${i}`, parent, role: 'user', text: `第${i}轮`, prompt: `发给模型的第${i}轮`, sel: `a${i}`, createdAt: AT }
    nodes[`a${i}`] = { id: `a${i}`, parent: `u${i}`, role: 'assistant', text: `她点了点头，没有说话。（第${i}回）`, display: `她点了点头，没有说话。（第${i}回）`, state, ...(i % 2 ? { sim: { day: i, log: Array.from({ length: Math.min(i, 8) }, (_, k) => `第${i - k}日`) } } : {}), sel: i < rounds ? `u${i + 1}` : null, createdAt: AT }
    if (i % 10 === 0) nodes[`b${i}`] = { id: `b${i}`, parent: `u${i}`, role: 'assistant', text: '旧版', display: '旧版。', state: {}, sel: null, createdAt: '2026-11-30T00:00:00.000Z' }
    parent = `a${i}`
  }
  return { id, cardId: 'c1', title: '北门', names: { char: 'Lin', user: 'Me' }, systemPrompt: '', nodes, createdAt: AT, updatedAt: AT }
}

test('a story comes out of the second form byte for byte, branches and all, and the file is much smaller', () => {
  const chat = story()
  const file = copy(packChat(chat))
  assert.ok(JSON.stringify(file).length < JSON.stringify(chat).length / 2)
  same(unpackChat(file), chat)
  assert.equal(unpackChat(chat), chat, 'one in the first form is the same object')
  assert.deepEqual([isPacked(file), isPacked(chat), isPacked(null)], [true, false, false])
})

test('keys keep their order and their names: the prompt shows them', () => {
  const pairs = [
    [{ 剑: 1, 药: 2, 酒: 3 }, { 药: 2, 酒: 3, 剑: 1 }],
    [{ a: 1, c: 3 }, { a: 1, b: 2, c: 3 }],
    [{ 2: 'b', 10: 'c', x: 1 }, { 1: 'a', 10: 'c', x: 1 }],
    [{ x: 1 }, JSON.parse('{"x":1,"__proto__":{"y":2},"constructor":3,"a.b":{"":0}}')],
    [{ x: 1 }, { $from: 'root', $c: 0 }],
    [{ $from: 'a', x: [1, { y: 1 }] }, { $from: 'b', x: [1, { y: 2 }] }],
    [[1, 2, 3], [2, 3, 4]], [['a', 'b', 'c'], ['a', 'c']], [[], ['a']], [{ a: [1] }, { a: { 0: 1 } }], [{ a: null }, {}], [{}, []],
  ]
  for (const [before, after] of pairs) {
    const chat = { id: 'x', createdAt: AT, nodes: { root: { id: 'root', parent: null, state: before }, a: { id: 'a', parent: 'root', state: after }, b: { id: 'b', parent: 'a', state: before } } }
    same(unpackChat(copy(packChat(chat))), chat, JSON.stringify([before, after]))
  }
})

test('trees grown at random come out the same', () => {
  let seed = 321
  const rnd = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  const KEYS = ['银两', 'a.b', '0', '7', '$from', '$c', '背包', '', '__proto__']
  const set = (o, k, value) => Object.defineProperty(o, k, { value, enumerable: true, configurable: true, writable: true })
  const value = d => (d === 0 || rnd(3) === 0 ? [0, '', '风雪', null, true, -1.5][rnd(6)] : rnd(2) ? Array.from({ length: rnd(4) }, () => value(d - 1)) : Array.from({ length: rnd(5) }).reduce(o => set(o, KEYS[rnd(KEYS.length)], value(d - 1)), {}))
  const next = from => {
    const out = copy(from)
    const key = KEYS[rnd(KEYS.length)]
    const way = rnd(3)
    const was = out[key]
    if (way !== 1) delete out[key]
    if (way !== 0) set(out, key, way === 2 && was !== undefined ? was : value(2))
    return out
  }
  for (let n = 0; n < 300; n++) {
    const nodes = { root: { id: 'root', parent: null, state: value(3) } }
    if (nodes.root.state === null || typeof nodes.root.state !== 'object' || Array.isArray(nodes.root.state)) nodes.root.state = {}
    for (let i = 1; i < 50; i++) {
      const parent = Object.keys(nodes)[rnd(4) ? i - 1 : rnd(i)]
      nodes[`n${i}`] = { id: `n${i}`, parent, state: next(nodes[parent].state), ...(rnd(2) ? { game: value(2) } : {}) }
    }
    const chat = { id: 'x', createdAt: AT, nodes }
    same(unpackChat(copy(packChat(chat, { chainMax: 1 + rnd(40) }))), chat, `tree ${n}`)
  }
  assert.equal(changeOf({ a: [1] }, { a: [1] }), 0)
})

test('what does not add up is refused, never read with something missing', () => {
  const pack = (nodes, fields = ['state']) => ({ id: 'x', nodes: {}, storedAs: 2, packed: { fields, nodes } })
  for (const file of [
    pack({ a: { id: 'a', state: { $from: 'gone', $c: 0 } } }),
    pack({ a: { id: 'a' }, b: { id: 'b', state: { $from: 'a', $c: 0 } } }),
    pack({ a: { id: 'a', state: { $from: 'b', $c: 0 } }, b: { id: 'b', state: { $from: 'a', $c: 0 } } }),
    pack({ a: { id: 'a', state: {} }, b: { id: 'b', state: { $from: 'a', $c: ['?'] } } }),
    { id: 'x', nodes: {}, storedAs: 2 },
  ]) assert.throws(() => unpackChat(file), { code: 'CHAT_BROKEN' })
  assert.throws(() => unpackChat({ id: 'x', nodes: {}, storedAs: 3, packed: {} }), { code: 'CHAT_NEWER' })
})

test('opened, listed and saved as any chat: the page gets the same, the file is in the first form after a save', async t => {
  const a = await instance(t)
  const chat = story()
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/plain.json', { ...chat, id: 'plain' })
  await a.put('chats/h1.json', packChat(chat))
  const [packed, plain] = [await a.ok('/api/chats/h1'), await a.ok('/api/chats/plain')]
  same({ ...packed, id: '' }, { ...plain, id: '' })
  const rows = await a.ok('/api/chats?cardId=c1')
  const [one, two] = ['h1', 'plain'].map(id => ({ ...rows.find(row => row.id === id), id: '' }))
  assert.equal(one.title, '北门')
  same(one, two)
  await a.ok('/api/chats/h1', { method: 'PUT', body: { title: '南门' } })
  const saved = await a.read('chats/h1.json')
  assert.deepEqual([saved.title, isPacked(saved)], ['南门', false])
  same(saved.nodes, chat.nodes)
})

test('a version before this one played on from the notice: the story is still there', async t => {
  const a = await instance(t)
  const file = packChat(story())
  file.title = '改过的名字'
  file.nodes.root.sel = 'x1'
  file.nodes.x1 = { id: 'x1', parent: 'root', role: 'user', text: '？', sel: null, createdAt: AT }
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', file)
  const view = await a.ok('/api/chats/h1')
  assert.equal(view.noticeEdited, true)
  assert.equal((await a.call('/api/chats/h1', { method: 'PUT', body: { title: 'x' } })).status, 409)
  same(await a.read('chats/h1.json'), file)
  assert.deepEqual([view.title, view.path.length, view.path.some(node => node.text === NOTICE)], ['改过的名字', 81, false])
})

test('a newer form, or a broken one, is told and left where it is', async t => {
  const a = await instance(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  const newer = { ...packChat(story('newer')), storedAs: 3 }
  const broken = packChat(story('broken'))
  delete broken.packed.nodes.root
  await a.put('chats/newer.json', newer)
  await a.put('chats/broken.json', broken)
  const rows = await a.ok('/api/chats?cardId=c1')
  assert.deepEqual(rows.map(row => row.id).sort(), ['broken', 'newer'])
  assert.deepEqual([(await a.call('/api/chats/newer')).status, (await a.call('/api/chats/broken')).status], [409, 500])
  assert.equal((await a.call('/api/chats/newer', { method: 'PUT', body: { title: 'x' } })).status, 409)
  same(await a.read('chats/newer.json'), newer)
  same(await a.read('chats/broken.json'), broken)
  assert.deepEqual((await readdir(path.join(a.dataRoot, 'chats'))).sort(), ['broken.json', 'newer.json'])
})

test('备份 takes it in the first form, and brings one in from a zip that has it in the second; 图库 finds its pictures', async t => {
  const chat = story()
  chat.nodes.a3.media = { images: [{ file: '0123456789abcdef.png', prompt: '北门', at: AT, backend: 'x' }] }
  const a = await instance(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', packChat(chat))
  await a.put('media/h1/0123456789abcdef.png', PNG)
  assert.ok(JSON.stringify(await a.ok('/api/gallery')).includes('0123456789abcdef.png'))
  const parts = []
  await createBackup(a.app.store).exportTo(['cards', 'chats'], async part => { parts.push(Buffer.from(part)) })
  const file = path.join(a.dataRoot, 'out.zip')
  await writeFile(file, Buffer.concat(parts))
  const zip = await openZipFile(file)
  t.after(() => zip.close().catch(() => {}))
  const kept = []
  for (const entry of zip.entries) kept.push([entry.name, await zip.read(entry, 1e9)])
  await zip.close()
  same(JSON.parse(kept.find(([name]) => name === 'data/chats/h1.json')[1].toString('utf8')), chat)

  // As a version before this one would have put it in: the file as it lay there.
  const older = []
  const writer = createZipWriter(async part => { older.push(Buffer.from(part)) })
  for (const [name, data] of kept) await writer.addBuffer(name, name === 'data/chats/h1.json' ? Buffer.from(JSON.stringify(packChat(chat))) : data)
  await writer.finish()
  const b = await instance(t)
  const oldZip = path.join(b.dataRoot, 'in.zip')
  await writeFile(oldZip, Buffer.concat(older))
  const backup = createBackup(b.app.store)
  await backup.startImport(oldZip, { include: ['cards', 'chats'] })
  for (let i = 0; i < 200 && !(await b.has('chats/h1.json')); i++) await new Promise(resolve => setTimeout(resolve, 25))
  const back = await b.read('chats/h1.json')
  assert.equal(isPacked(back), false)
  assert.equal(await readFile(path.join(b.dataRoot, 'chats/h1.json'), 'utf8'), JSON.stringify(back))
  same(back.nodes, chat.nodes)
})

test('多端同步 sends it as any chat, is then in step, and takes one it cannot read for neither changed nor deleted', async t => {
  const { a, b, idOfA } = await pairedPair(t)
  const now = () => b.ok(`/api/sync/peers/${idOfA}/now`, { method: 'POST' })
  const chat = story()
  await b.put('cards/c1/card.json', card('c1', 'Lin'))
  await b.put('chats/h1.json', packChat(chat))
  await now()
  const there = await a.read('chats/h1.json')
  assert.equal(isPacked(there), false)
  same(there.nodes, chat.nodes)
  // Written anew in the other form, the same story: nothing to send.
  await b.put('chats/h1.json', chat)
  assert.deepEqual((({ pulled, pushed, deleted, conflicts }) => ({ pulled, pushed, deleted, conflicts }))(await now()), { pulled: 0, pushed: 0, deleted: 0, conflicts: 0 })
  await b.put('chats/h1.json', { ...packChat(chat), storedAs: 3 })
  const left = await now()
  assert.deepEqual([left.deleted, left.pushed, await a.has('chats/h1.json'), (await b.read('chats/h1.json')).storedAs], [0, 0, true, 3])
})

test('a chat package an older app made of such a file is refused, not brought in as the notice', async t => {
  const { importChatPackage } = await import('../server/transfer.mjs')
  await assert.rejects(importChatPackage({}, { header: { format: 'agent-tavern-chat', chat: packChat(story()) } }), error => error.status === 400 && /重新导出/.test(String(error.message)))
})

test('a backup planned before a conversion never streams the notice or mixes revisions', async t => {
  const a = await instance(t)
  const chat = story()
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  const backup = createBackup(a.app.store)
  for (const changed of [false, true]) {
    await a.put('chats/h1.json', chat)
    const parts = []
    const job = backup.exportTo(['cards','chats'], async chunk => {
      if (!parts.length) await a.put('chats/h1.json', packChat(changed ? { ...chat, title:'changed' } : chat))
      parts.push(Buffer.from(chunk))
    })
    if (changed) await assert.rejects(job, /变动/)
    else {
      await job
      const file = path.join(a.dataRoot, 'race.zip')
      await writeFile(file, Buffer.concat(parts))
      const zip = await openZipFile(file)
      try {
        same(JSON.parse(await zip.read(zip.entries.find(e => e.name === 'data/chats/h1.json'))), chat)
      } finally { await zip.close() }
    }
  }
  const broken = packChat(chat)
  broken.packed.fields = []
  await a.put('chats/h1.json', broken)
  assert.deepEqual((await backup.checkExport(['chats'])).left, [{ kind:'chats', id:'h1', title:'', reason:'unreadable' }])
  assert.deepEqual((await backup.checkExport(['cards'])).left, [])
  same(await a.read('chats/h1.json'), broken)
})

test('backup preflight leaves out an unreadable chat or a guide that is not its chat\'s, says so, and keeps them in the survey', async t => {
  const a = await instance(t)
  const prepare = include => a.call('/api/backup/export', { method: 'POST', body: { include } })
  await a.put('chats/h1.json', '{')
  const { kinds } = await a.ok('/api/backup')
  assert.equal(kinds.find(kind => kind.key === 'chats').count, 1)
  assert.deepEqual((await prepare(['chats'])).body.left, [{ kind: 'chats', id: 'h1', title: '', reason: 'unreadable' }])
  assert.deepEqual((await prepare(['cards'])).body.left, [])
  await a.put('chats/h1.json', story())
  await a.put('guides/h1.json', { chatId: 'other', turns: [] })
  assert.deepEqual((await prepare(['chats'])).body.left, [{ kind: 'guides', id: 'h1', title: '北门', reason: 'unreadable' }])
  await a.put('guides/h1.json', { chatId: 'h1', turns: [] })
  const ready = await prepare(['chats'])
  assert.equal(ready.status, 200)
  assert.deepEqual(ready.body.left, [])
  const backup = createBackup(a.app.store)
  let changed = false
  await assert.rejects(backup.exportTo(['chats'], async () => {
    if (changed) return
    changed = true
    await a.put('guides/h1.json', { chatId: 'h1', turns: [{}] })
  }), /变动/)
  // Even a guide already omitted at preflight must not silently change into an intentional absence.
  await a.put('guides/h1.json', '{')
  const known = await backup.checkExport(['chats'])
  assert.equal(known.left[0].kind, 'guides')
  const same = await backup.exportTo(['chats'], () => {}, { expected: known })
  assert.deepEqual(same.left, known.left)
  await rm(a.file('guides/h1.json'))
  await assert.rejects(backup.exportTo(['chats'], () => assert.fail('must stop before writing'), { expected: known }), { status: 409 })
})

test('a chat past what an import reads stays out of a full backup with its pictures; the rest goes and it is said', async t => {
  const a = await instance(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/small.json', story('small', 3))
  const big = story('big', 1)
  big.nodes.a1.text = big.nodes.a1.display = '长'.repeat(23 * 1024 * 1024)
  await a.put('chats/big.json', big)
  await a.put('media/big/p.png', PNG)
  const backup = createBackup(a.app.store)
  const { left } = await backup.checkExport(['cards', 'chats'])
  assert.equal(left.length, 1)
  assert.deepEqual({ ...left[0], excess: left[0].excess > 0 }, { kind: 'chats', id: 'big', title: '北门', reason: 'large', excess: true })
  const parts = []
  const done = await backup.exportTo(['cards', 'chats'], async chunk => { parts.push(Buffer.from(chunk)) })
  assert.equal(done.left.length, 1)
  const file = path.join(a.dataRoot, 'left.zip')
  await writeFile(file, Buffer.concat(parts))
  const zip = await openZipFile(file)
  try {
    const names = zip.entries.map(e => e.name)
    assert.ok(names.includes('data/chats/small.json'))
    assert.ok(!names.some(name => name.includes('/big')))
    const manifest = JSON.parse(await zip.read(zip.entries.find(e => e.name === 'cicatavern-backup.json')))
    assert.deepEqual(manifest.items.chats.map(c => c.id), ['small'])
    assert.equal(manifest.left[0].id, 'big')
  } finally { await zip.close() }
  assert.equal(await a.has('chats/big.json'), true)
})

test('a chat that stops being one to take between the check and the download stops it, told to the page; one already told of does not', async t => {
  const a = await instance(t)
  await a.put('cards/c1/card.json', card('c1', 'Lin'))
  await a.put('chats/h1.json', story('h1'))
  await a.put('chats/h2.json', story('h2'))
  const prepare = async () => (await a.ok('/api/backup/export', { method: 'POST', body: { include: ['cards', 'chats'] } }))
  const get = path => fetch(a.base + path, { headers: { 'x-agent-tavern': '1' } })
  const stateOf = made => a.ok(made.path.replace('/exports/', '/export/'))
  const whole = await prepare()
  assert.deepEqual(await stateOf(whole), { state: 'waiting', error: '' })
  assert.equal((await get(whole.path)).status, 200)
  for (const spoil of [() => a.put('chats/h2.json', '{'), () => rm(a.file('chats/h2.json')), () => rm(a.file('guides/h2.json'))]) {
    await a.put('chats/h2.json', story('h2'))
    await a.put('guides/h2.json', { chatId: 'h2', turns: [] })
    const made = await prepare()
    assert.deepEqual(made.left, [])
    await spoil()
    const refused = await get(made.path)
    assert.equal(refused.status, 409)
    assert.match((await refused.json()).error, /重新导出/)
    const { state, error } = await stateOf(made)
    assert.equal(state, 'failed')
    assert.match(error, /重新导出/)
  }
  // Known of when it was asked for: the rest goes, and the other device is told too.
  await a.put('chats/h2.json', '{')
  const made = await prepare()
  assert.equal(made.left[0].id, 'h2')
  const zip = Buffer.from(await (await get(made.path)).arrayBuffer())
  assert.equal((await stateOf(made)).state, 'done')
  const file = path.join(a.dataRoot, 'told.zip')
  await writeFile(file, zip)
  const found = await createBackup(a.app.store).inspect(file)
  assert.deepEqual(found.left, [{ kind: 'chats', id: 'h2', title: '', reason: 'unreadable' }])
  assert.equal(found.kinds.find(kind => kind.key === 'chats').count, 1)
})

test('a guide changing only its embedded owner while exporting does not pass as an unchanged copy', async t => {
  const a = await instance(t)
  await a.put('chats/h1.json', story())
  const guide = 'guides/h1.json'
  await a.put(guide, { chatId: 'h1', turns: [] })
  let changed = false
  await assert.rejects(createBackup(a.app.store).exportTo(['chats'], async () => {
    if (changed) return
    changed = true
    await a.put(guide, { chatId: 'other', turns: [] })
  }), /变动/)
  assert.equal((await a.read(guide)).chatId, 'other')
})
