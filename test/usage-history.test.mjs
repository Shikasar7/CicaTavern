import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createStore, writeJson } from '../server/store.mjs'
import { createServer } from 'node:http'
import { normalizeProvider } from '../server/providers.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { chatSummary, createChat } from '../server/chats.mjs'
import { packChat } from '../server/chat-pack.mjs'
import { createLedger } from '../server/usage.mjs'
import { instance } from './sync-helpers.mjs'

function story(id, title, turns = 2) {
  const text = '看着远处的山。'.repeat(300)
  const now = Date.now()
  const nodes = { root: { id: 'root', role: 'assistant', parent: null, text, display: text, state: {}, sel: id + 0 } }
  // Siblings, not a single active path. Both actual uses count.
  for (let i = 0; i < turns; i++) {
    const key = id + i
    nodes[key] = { id: key, role: 'assistant', parent: 'root', text, display: text, state: { text }, createdAt: new Date(now - 1000 + i).toISOString(), usage: { input: 2, output: i + 1 } }
  }
  return { id, title, cardId: 'c', nodes, updatedAt: new Date().toISOString() }
}

async function fixture(t) {
  const dir = await fs.mkdtemp(join(tmpdir(), 'usage-scan-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true, maxRetries: 6 }))
  const store = createStore(dir, { summarizeChat: chatSummary })
  await store.init()
  return { store, ledger: createLedger(store) }
}

async function observe(store, work) {
  const reads = []
  const { open, readFile } = fs
  const note = file => {
    if (String(file).startsWith(store.dirs.chats) && String(file).endsWith('.json')) reads.push(file)
  }
  fs.open = (file, mode, ...args) => {
    if (mode === 'r') note(file)
    return open(file, mode, ...args)
  }
  fs.readFile = (file, ...args) => { note(file); return readFile(file, ...args) }
  syncBuiltinESMExports()
  try {
    await work()
    return reads
  } finally {
    Object.assign(fs, { readFile, open })
    syncBuiltinESMExports()
  }
}

test('a first ledger counts every branch but does not reopen the snapshot just committed inside the lock', async t => {
  const { store, ledger } = await fixture(t)
  const archived = story('other', 'archive')
  const old = join(store.dirs.chats, 'other.json')
  const packed = packChat(archived)
  assert.equal(packed.storedAs, 2)
  await writeJson(old, packed)
  const current = story('live', 'current')
  const reads = await observe(store, () => store.withChat('live', async () => {
    await store.saveChat(current)
    await ledger.recordTurn(current, current.nodes.live1, { committed: true })
  }))
  assert.deepEqual(reads, [old])
  const summary = await ledger.summary()
  assert.equal(summary.period.turns, 4)
  assert.equal(summary.period.output, 6)
  assert.equal(summary.turns.filter(turn => turn.chatId === 'live').length, 2)
  assert.ok(summary.turns.every((turn, i) => !i || turn.at >= summary.turns[i - 1].at))
})

test('a side request or externally replaced file is never mistaken for the committed snapshot', async t => {
  for (const external of [false, true]) {
    const { store, ledger } = await fixture(t)
    const saved = story('live', 'issued')
    await store.saveChat(saved)
    const file = join(store.dirs.chats, 'live.json')
    if (external) await writeJson(file, story('live', 'replacement', 3))
    const reads = await observe(store, async () => {
      if (external) await ledger.recordTurn(saved, saved.nodes.live1, { committed: true })
      else await ledger.recordTurn({ id: 'live', title: 'helper' }, { createdAt: saved.updatedAt, usage: { output: 9 } })
    })
    assert.deepEqual(reads, [file])
    const summary = await ledger.summary()
    assert.equal(summary.period.turns, 3)
    if (external) assert.ok(summary.turns.every(t => t.chatTitle === 'replacement'))
    else assert.equal(summary.period.output, 12)
  }
})

test('usage titles follow the list without another full scan, including renames and deletion', async t => {
  const a = await instance(t)
  const chat = story('live', 'before')
  await a.app.store.saveChat(chat)
  const initial = await a.ok('/api/usage')
  assert.equal(initial.byChat[0].title, 'before')
  chat.title = 'after'
  await a.app.store.saveChat(chat)
  const reads = await observe(a.app.store, async () => {
    const summary = await a.ok('/api/usage')
    assert.equal(summary.byChat[0].title, 'after')
    assert.equal(summary.byChat[0].deleted, false)
  })
  assert.deepEqual(reads, [])
  await a.app.store.deleteChat(chat.id)
  const after = await a.ok('/api/usage')
  assert.equal(after.byChat[0].deleted, true)
  assert.equal(after.period.turns, 2)
})

test('two first commits sharing ledger initialization are each counted exactly once', async t => {
  const { store, ledger } = await fixture(t)
  const records = ['left', 'right'].map(id => story(id, id))
  await Promise.all(records.map(chat => store.saveChat(chat)))
  await Promise.all(records.map(chat => ledger.recordTurn(chat, chat.nodes[chat.id + '1'], { committed: true })))
  const summary = await ledger.summary()
  assert.equal(summary.period.turns, 4)
  assert.equal(summary.period.output, 6)
})

test('a real HTTP turn with a missing ledger reads the story twice, records its use and keeps the newest data', async t => {
  const a = await instance(t)
  let calls = 0
  const model = createServer((req, res) => {
    req.resume()
    calls++
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '欢迎回来' }, finish_reason: 'stop' }], usage: { prompt_tokens: 37, completion_tokens: 8 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => { model.closeAllConnections(); model.close() })
  const { store } = a.app
  const provider = normalizeProvider({ name: 'test', api: 'openai-completions', baseURL: 'http://127.0.0.1:' + model.address().port + '/v1', apiKey: 'test-only', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ subscription: 'off', model: provider.id + '/m1', autoFillUpdate: false, autoFillChoices: false })
  const card = normalizeCard({ name: 'Lin', first_mes: 'welcome' })
  await store.saveCard(card)
  const chat = await createChat(store, card.id)
  assert.equal(await a.has('usage.jsonl'), false)
  const post = async parentId => {
    const res = await a.ok('/api/chats/' + chat.id + '/turn', { method: 'POST', body: { parentId, input: '你好' } })
    const events = res.split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
    const done = events.filter(event => event.type === 'done')
    assert.equal(done.length, 1)
    return done[0].nodeId
  }
  const file = a.file('chats/' + chat.id + '.json')
  let parent = 'root'
  for (const count of [1, 2]) {
    const reads = await observe(store, async () => { parent = await post(parent) })
    assert.deepEqual(reads, [file, file])
    assert.equal(calls, count)
    const rows = (await a.ok('/api/usage')).period
    assert.equal(rows.turns, count)
    assert.equal(rows.output, 8 * count)
  }
  assert.equal((await store.getChat(chat.id)).nodes[parent].text, '欢迎回来')
})
