// 使用空间 (server/storage.mjs): what the data folder takes, by card and chat, then what belongs to no card.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { chatSummary, createChat } from '../server/chats.mjs'
import { cardOwnBytes, createStorage, sizeOf } from '../server/storage.mjs'
import { createStore } from '../server/store.mjs'

test('使用空间: each card with its parts and its chats (file and 配图), biggest first; the rest by part', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-storage-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const small = normalizeCard({ name: '小卡', description: '', first_mes: '你好' })
  const big = normalizeCard({ name: '大卡', description: '', first_mes: '你好' })
  await store.saveCard(small)
  await store.saveCard(big)
  await mkdir(path.join(root, 'cards', big.id, 'sprites'), { recursive: true })
  await writeFile(path.join(root, 'cards', big.id, 'sprites', 'a.png'), Buffer.alloc(50_000))
  await writeFile(path.join(root, 'cards', big.id, 'sprites.json'), '{}')
  const chat = await createChat(store, big.id)
  await mkdir(path.join(root, 'media', chat.id), { recursive: true })
  await writeFile(path.join(root, 'media', chat.id, 'p.png'), Buffer.alloc(30_000))
  // 配图 of a chat that is gone, and the voice cache.
  await mkdir(path.join(root, 'media', 'gone1234'), { recursive: true })
  await writeFile(path.join(root, 'media', 'gone1234', 'x.png'), Buffer.alloc(7_000))
  await mkdir(path.join(root, 'media', 'tts'), { recursive: true })
  await writeFile(path.join(root, 'media', 'tts', 'v.mp3'), Buffer.alloc(3_000))

  const { total, cards, others } = await createStorage(store, { summarize: chatSummary }).usage()
  assert.deepEqual(cards.map(card => card.name), ['大卡', '小卡'])
  const [first] = cards
  assert.equal(first.parts.sprites, 50_002)
  for (const card of cards) assert.equal(await cardOwnBytes(path.join(root, 'cards', card.id)), card.own)
  assert.equal(first.chats.length, 1)
  assert.equal(first.chats[0].id, chat.id)
  assert.equal(first.chats[0].media, 30_000)
  assert.equal(first.chats[0].bytes, first.chats[0].file + 30_000)
  assert.equal(first.bytes, first.own + 50_002 + first.chats[0].bytes)
  assert.equal(others.find(item => item.part === 'orphanMedia').bytes, 7_000)
  assert.equal(others.find(item => item.part === 'voice').bytes, 3_000)
  assert.equal(total, await sizeOf(root))
})

test('sidebar gets just ids and card-only bytes in one request without opening chat files', async t => {
  const { createApp } = await import('../server/http.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'cica-size-'))
  const app = createApp({ dataRoot: root, proxy: 'off' })
  const server = await app.listen({ port: 0, listen: 'local' })
  t.after(async () => {
    app.network.stop()
    await new Promise(done => { server.close(done); server.closeAllConnections() })
    await rm(root, {recursive:true, force:true, maxRetries:5})
  })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: 'x', first_mes: 'hello' } })
  await app.store.saveCard(card, Buffer.alloc(120))
  const url = 'http://127.0.0.1:' + server.address().port + '/api/storage'
  const full = await (await fetch(url)).json()
  const own = full.cards.find(item => item.id === card.id).own
  app.store.chatHeads = app.store.listCards = () => assert.fail('a size request should not parse chat or card JSON')
  const res = await fetch(url + '/card-sizes')
  assert.equal(res.status, 200)
  assert.deepEqual(await res.json(), { cards: [{id: card.id, own}] })
})

test('card size requests share a bounded pass, invalidate one card, and never publish a stale read', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-size-cache-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  const cards = []
  for (let i = 0; i < 17; i++) {
    const card = normalizeCard({ spec: 'chara_card_v2', data: { name: 'demo' + i, first_mes: 'hi' } })
    await store.saveCard(card)
    cards.push(card)
  }
  let calls = 0, active = 0, peak = 0, now = 0, invalidate = false, fail = false
  const { cardSizes } = createStorage(store, { summarize: chatSummary, now: () => now, measure: async dir => {
    calls++
    peak = Math.max(peak, ++active)
    try {
      const n = await cardOwnBytes(dir)
      if (fail && dir.endsWith(cards[0].id)) throw Error('unreadable')
      if (invalidate && dir.endsWith(cards[0].id)) {
        invalidate = false
        await store.saveCard(cards[0], Buffer.alloc(512))
      }
      return n
    } finally { active-- }
  } })
  const first = cardSizes()
  assert.equal(first, cardSizes())
  const read = async () => (await cardSizes()).cards.find(c => c.id === cards[0].id)?.own
  const before = (await first).cards.find(c => c.id === cards[0].id).own
  assert.ok(peak <= 8)
  assert.equal(await read(), before)
  assert.equal(calls, 17)
  await store.saveCard(cards[0], Buffer.alloc(120))
  assert.equal(await read(), before + 120)
  assert.equal(calls, 18)
  store.notify({kind:'card',id:cards[0].id})
  invalidate = true
  assert.equal(await read(), before + 512)
  assert.equal(calls, 20)
  await writeFile(store.avatarPath(cards[0].id), Buffer.alloc(200))
  now = 31000
  assert.equal(await read(), before + 200)
  assert.equal(calls, 37)
  store.notify({kind:'card'})
  fail = true
  assert.equal(await read(), null)
  assert.equal(calls, 54)
  fail = false
  assert.equal(await read(), before + 200)
  assert.equal(calls, 55)
  await store.deleteCard(cards[0].id)
  assert.equal(await read(), undefined)
})
