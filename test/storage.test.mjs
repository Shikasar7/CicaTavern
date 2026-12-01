// 使用空间 (server/storage.mjs): what the data folder takes, by card and chat, then what belongs to no card.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { chatSummary, createChat } from '../server/chats.mjs'
import { createStorage, sizeOf } from '../server/storage.mjs'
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
  assert.equal(first.chats.length, 1)
  assert.equal(first.chats[0].id, chat.id)
  assert.equal(first.chats[0].media, 30_000)
  assert.equal(first.chats[0].bytes, first.chats[0].file + 30_000)
  assert.equal(first.bytes, first.own + 50_002 + first.chats[0].bytes)
  assert.equal(others.find(item => item.part === 'orphanMedia').bytes, 7_000)
  assert.equal(others.find(item => item.part === 'voice').bytes, 3_000)
  assert.equal(total, await sizeOf(root))
})
