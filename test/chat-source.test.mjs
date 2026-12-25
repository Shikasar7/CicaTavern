import test from 'node:test'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRecentChatText, readChatText } from '../server/chat-source.mjs'
import { createStore } from '../server/store.mjs'

const block = 512 * 1024
async function scratch(t) {
  const dir = await mkdtemp(join(tmpdir(), 'tavern-chat-source-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
  return dir
}

test('large UTF-8 chat text, original bytes and digest agree at each split (including invalid input)', async t => {
  const file = join(await scratch(t),'text.json')
  const check = async data => {
    await writeFile(file, data)
    const expected = await readFile(file, 'utf8')
    const handoff = {}
    assert.ok(await readChatText(file, { native: true, handoff }) === expected)
    assert.equal(handoff.digest, createHash('sha256').update(data).digest('hex'))
    assert.ok(await readChatText(file, { native: false }) === expected)
  }
  for (const c of ['é', '茶', '𠮷']) {
    const encoded = Buffer.from(c)
    for (let n = 1; n < encoded.length; n++) {
      const data = Buffer.alloc(2*block+encoded.length-n, 0x41)
      encoded.copy(data, block-n)
      encoded.copy(data, 2*block-n)
      await check(data)
    }
  }
  for (const tail of [[0xc2], [0xf0,0x90,0x80], [0xf5,0x90,0x80,0x80], [0xff], [0x80,0x80,0x80,0x80], [0xed,0xa0,0x80]]) {
    const data = Buffer.alloc(2*block, 0x41)
    Buffer.from(tail).copy(data, block-1)
    Buffer.from(tail).copy(data, data.length-tail.length)
    await check(data)
  }
  await check(Buffer.from('\ufeff' + '🪄中\u0000文e\u0301'.repeat(90000)))
})

test('both read paths keep first-form chat text, exact JSON order, and the normal recovery copy', async t => {
  const dir = await scratch(t)
  const title = chat => chat.title
  const store = createStore(dir,{ nativeChatReads:true, reuseOpening:true, summarizeChat:title })
  await store.init()
  const file = join(store.dirs.chats,'large.json')
  const chat = { id:'large', title:'夜话', updatedAt:'2026-01-01', nodes:{ root:{ id:'root', parent:null, text:'繁星🌟'.repeat(120000) } } }
  const original = JSON.stringify(chat, null, 1)
  await writeFile(file, original)
  assert.equal((await store.chatHeads(null, title))[0].summary, chat.title)
  assert.equal(JSON.stringify(await store.getChat('large',{preview:true})), JSON.stringify(chat))
  assert.equal(JSON.stringify((await store.listChats())[0]), JSON.stringify(chat))
  assert.equal(await readFile(file, 'utf8'), original)
  await writeFile(file, original.replace('繁星','繁\u0000星'))
  const damaged = []
  store.onDamaged(entry => damaged.push(entry))
  assert.equal(JSON.stringify(await store.getChat('large')), JSON.stringify(chat))
  assert.equal(damaged.length, 1)
  const copy = (await readdir(store.dirs.chats)).find(f => f.startsWith('large.json.bad-'))
  assert.equal(await readFile(join(store.dirs.chats, copy),'utf8'),original.replace('繁星','繁\u0000星'))
})

test('portable reads validate every byte and never lend a preview to a writer', async t => {
  const dir = await scratch(t)
  const file = join(dir, 'chats', 'portable.json')
  let listed // keep the hint alive for this test only
  const title = chat => { listed = chat; return chat.title }
  const store = createStore(dir, { nativeChatReads: false, reuseOpening: true, summarizeChat: title })
  await store.init()
  const source = { id: 'portable', title: '旧城', nodes: { root: { id: 'root', parent: null, text: '灯火🌟'.repeat(160000) } } }
  const json = JSON.stringify(source, null, 1)
  await writeFile(file, json)
  const reads = []
  const read = fs.readFile
  const hook = t.mock.method(fs, 'readFile', async (name, options) => {
    const data = await read(name, options)
    if (name === file) reads.push({ mode: Buffer.isBuffer(data) ? 'whole' : 'decoded', bytes: data.length })
    return data
  })
  const open = fs.open
  const watch = t.mock.method(fs, 'open', async (name, ...args) => {
    const handle = await open(name, ...args)
    if (name === file) {
      const item = { mode: 'compare', bytes: 0 }
      reads.push(item)
      const original = handle.read.bind(handle)
      handle.read = async (...args) => {
        const part = await original(...args)
        item.bytes += part.bytesRead
        return part
      }
    }
    return handle
  })
  syncBuiltinESMExports()
  try {
    await store.chatHeads(null, title)
    const opened = await store.getChat(source.id, { preview: true })
    assert.ok(opened === listed)
    opened.title = 'not saved'
    const writable = await store.getChat(source.id)
    assert.ok(writable !== opened)
    assert.equal(JSON.stringify(writable), JSON.stringify(source))
    const bytes = Buffer.byteLength(json)
    assert.deepEqual(reads, [
      { mode: 'whole', bytes }, { mode: 'compare', bytes }, { mode: 'compare', bytes },
    ])
  } finally {
    watch.mock.restore()
    hook.mock.restore()
    syncBuiltinESMExports()
  }
  assert.ok((await readFile(file, 'utf8')) === json)
})

test('portable source matches every byte through EOF, not a previous stamp, prefix or mutable tree', async t => {
  const dir = await scratch(t)
  const file = join(dir, 'chats', 'one.json')
  let listed
  const summarize = chat => { listed = chat; return chat.title }
  const store = createStore(dir, { summarizeChat: summarize, reuseOpening: true })
  await store.init()
  const story = title => JSON.stringify({ id: 'one', text: 'x'.repeat(3*block + 17), title, nodes: {} })
  const replace = async title => {
    await writeFile(file, story(title))
    await fs.utimes(file, 1000, 1000)
  }
  await replace('一')
  await store.chatHeads(null, summarize)
  await replace('二')
  const writable = await store.getChat('one')
  assert.equal(writable.title, '二')
  writable.title = 'local'
  // Reading the new bytes must not lend the tree from the old opening.
  const shown = await store.getChat('one', { preview: true })
  assert.notEqual(shown, listed)
  assert.equal(shown.title, '二')
  await fs.appendFile(file, '!')
  await assert.rejects(store.getChat('one'), { status: 500 })
  await replace('三')
  assert.equal((await store.getChat('one')).title, '三')
  await store.deleteChat('one')
  await assert.rejects(store.getChat('one'), { status: 404 })
})

test('portable verification tolerates short reads but never accepts a concurrent append', async t => {
  const dir = await scratch(t)
  const file = join(dir, 'chats', 'growing.json')
  const summarize = chat => chat.title
  const store = createStore(dir, { summarizeChat: summarize, reuseOpening: true })
  await store.init()
  await writeFile(file, JSON.stringify({ id: 'growing', title: 'start', text: 'a'.repeat(3*block) }))
  await store.chatHeads('', summarize)
  const snapshot = await store.getChat('growing')
  const open = fs.open
  let partial = 0, grow = false, closed = 0
  const hook = t.mock.method(fs, 'open', async (name, ...args) => {
    const handle = await open(name, ...args)
    if (name !== file) return handle
    const read = handle.read.bind(handle)
    const close = handle.close.bind(handle)
    handle.read = async (buf, start, size, pos) => {
      const result = await read(buf, start, Math.min(size, 123457), pos)
      partial++
      if (grow && !pos) await fs.appendFile(name, '!')
      return result
    }
    handle.close = async () => { await close(); closed++ }
    return handle
  })
  syncBuiltinESMExports()
  try {
    assert.deepEqual(await store.getChat('growing'), snapshot)
    assert.ok(partial > 10, 'all short reads are checked')
    grow = true
    await assert.rejects(store.getChat('growing'), { status: 500 })
    assert.equal(closed, 2)
  } finally {
    hook.mock.restore()
    syncBuiltinESMExports()
  }
})

test('portable source has one bounded lifetime and never accepts a different byte sequence as proof', async t => {
  const folder = await scratch(t)
  const first = join(folder, 'first.json')
  const other = join(folder, 'other.json')
  const recent = createRecentChatText()
  const read = (file, handoff) => readChatText(file, { native: false, recent, handoff })
  const input = Buffer.alloc(block * 2, 0x61)
  input[0] = 0xff
  await writeFile(first, input)
  await writeFile(other, input)
  const mark = {}
  const text = await read(first, mark)
  assert.ok(mark.ticket)
  const stale = { ...mark, value: {} }
  // Both invalid bytes produce the same replacement character.
  input[0] = 0xfe
  await writeFile(first, input)
  assert.ok(await read(first, stale) === text)
  assert.ok(!stale.hit)
  const next = {}
  await read(first, next)
  await read(other, {})
  assert.ok(await read(first, { ...next, value: {} }) === text, 'another file evicted this source')
  const last = {}
  await read(first, last)
  const after = Date.now() + 4000
  const clock = t.mock.method(Date, 'now', () => after)
  try {
    assert.ok(await read(first, { ...last, value: {} }) === text, 'expired')
  } finally { clock.mock.restore() }
  for (const n of [16, 28 * 1024 * 1024]) {
    await writeFile(first, Buffer.alloc(n, 0x61))
    const proof = {}
    assert.equal((await read(first, proof)).length, n)
    assert.equal(proof.ticket, undefined, 'small input or >80 MiB including its UTF-16 text')
  }
})

test('portable source never promotes a repaired JSON hint and leaves the original available', async t => {
  const dir = await scratch(t)
  let listed
  const summarize = chat => { listed = chat; return chat.title }
  const store = createStore(dir, { summarizeChat: summarize, reuseOpening: true })
  await store.init()
  const file = join(store.dirs.chats, 'old.json')
  const text = JSON.stringify({ id: 'old', title: 'A B', text: 'x'.repeat(block * 2) }).replace('A B', 'A\x01B')
  await writeFile(file, text)
  await store.chatHeads(null, summarize)
  const preview = await store.getChat('old', { preview: true })
  assert.notEqual(preview, listed)
  assert.equal(preview.title, 'A\x01B')
  const copies = (await readdir(store.dirs.chats)).filter(f => f.startsWith('old.json.bad-'))
  assert.equal(copies.length, 1)
  assert.ok(await readFile(file, 'utf8') === text)
  assert.ok(await readFile(join(store.dirs.chats, copies[0]), 'utf8') === text)
})

test('ordinary writer reads do not seed a new large source after a save', async t => {
  const dir = await scratch(t)
  const summarize = chat => chat.title
  const store = createStore(dir, { summarizeChat: summarize, reuseOpening: true })
  await store.init()
  const file = join(store.dirs.chats, 'long.json')
  const chat = { id: 'long', nodes: {}, chunk: 'x'.repeat(block * 2), title: 'one', updatedAt: '2025-01-01' }
  await writeFile(file, JSON.stringify(chat))
  await store.chatHeads(null, summarize)
  // A byte-identical replacement still ends the list's lease.
  await store.saveChat(chat, { keepTime: true })
  const read = fs.readFile
  let count = 0
  const hook = t.mock.method(fs, 'readFile', (path, ...args) => {
    if (path === file) count++
    return read(path, ...args)
  })
  syncBuiltinESMExports()
  try {
    const first = await store.getChat('long')
    first.title = 'not saved'
    assert.equal((await store.getChat('long')).title, 'one')
    assert.equal(count, 2)
  } finally {
    hook.mock.restore()
    syncBuiltinESMExports()
  }
})
