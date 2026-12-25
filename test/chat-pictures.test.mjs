// 聊天发图 (plans/73 第二版), 第 1 段: the pictures on a player's message, their files, and what must carry them along.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createEngine } from '../server/engine.mjs'
import { createStore } from '../server/store.mjs'
import { activePath, chatView, createChat, deleteMessage, editMessage } from '../server/chats.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { chatPictureFiles, jpegSize, MAX_PICTURE_BYTES, picturesOn, takePictures } from '../server/chat-pictures.mjs'
import { chatPackage, importChatPackage, savePackagePicture } from '../server/transfer.mjs'
import { mergeChat, partHashes, partsOf } from '../server/sync/parts.mjs'

/** Enough of a JPEG to be read as one: its start, an APP0 to step over, and the frame header with the size. */
const jpeg = (w, h, extra = '') => {
  const sof = Buffer.from([0xff, 0xc0, 0, 11, 8, 0, 0, 0, 0, 1, 1, 0x11, 0])
  sof.writeUInt16BE(h, 5)
  sof.writeUInt16BE(w, 7)
  return Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]), sof, Buffer.from(extra)])
}
const sent = (...args) => ({ data: jpeg(...args).toString('base64') })

async function storeAt(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-pictures-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  const files = id => readdir(path.join(root, 'media', id)).catch(() => [])
  return { root, store, files }
}

/** An engine with a model that answers, or fails when `down.now`. */
async function engineAt(t) {
  const at = await storeAt(t)
  const down = { now: false }
  const model = createServer(async (req, res) => {
    for await (const _ of req) { /* read to the end */ }
    if (down.now) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end('{"error":{"message":"no"}}')
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: '好的。' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => model.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await at.store.saveProviders([provider])
  await at.store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '白芷', first_mes: '你好，旅人。' } })
  await at.store.saveCard(card)
  const chat = await createChat(at.store, card.id)
  await at.store.saveChat(chat)
  const engine = createEngine(at.store, { proxy: null })
  const read = () => at.store.getChat(chat.id)
  const turn = async args => {
    const parentId = args.parentId ?? activePath(await read()).findLast(node => node.role === 'assistant').id
    const { nodeId } = await engine.runTurn(chat.id, { parentId, ...args }, () => {})
    const after = await read()
    return { reply: after.nodes[nodeId], asked: after.nodes[after.nodes[nodeId].parent] }
  }
  return { ...at, engine, chat, card, read, turn, down }
}

test('a JPEG is known by its content, with its size', () => {
  assert.deepEqual(jpegSize(jpeg(640, 480)), { w: 640, h: 480 })
  assert.equal(jpegSize(jpeg(0, 480)), null)
  for (const other of ['', 'GIF89a', '\u0089PNG\r\n', '<svg/>']) assert.equal(jpegSize(Buffer.from(other, 'latin1')), null)
  assert.equal(jpegSize(jpeg(640, 480).subarray(0, 12)), null, 'cut off before the size')
})

test('pictures are checked before any is written; the same one is one file, and a half-written one is put right', async t => {
  const { root, store, files } = await storeAt(t)
  const chat = { id: 'c', nodes: {} }
  await assert.rejects(takePictures(store, chat, [sent(8, 8), { data: 'bm90IGEgcGljdHVyZQ==' }]), /读不出来/)
  await assert.rejects(takePictures(store, chat, Array.from({ length: 5 }, (_, i) => sent(8, 8, String(i)))), /最多带 4 张/)
  await assert.rejects(takePictures(store, chat, [sent(8, 8, 'x'.repeat(MAX_PICTURE_BYTES))]), /太大/)
  await assert.rejects(takePictures(store, chat, [{ file: '../x.jpg' }]), /不在这个对话里/)
  assert.deepEqual(await files('c'), [])

  const [one, two, ...rest] = await takePictures(store, chat, [sent(8, 6), sent(4, 4), sent(8, 6)])
  assert.deepEqual([one.w, one.h, one.bytes, rest.length], [8, 6, jpeg(8, 6).length, 0])
  assert.match(one.file, /^u-[0-9a-f]{24}\.jpg$/)
  assert.deepEqual((await files('c')).sort(), [one.file, two.file].sort())
  await writeFile(path.join(root, 'media', 'c', one.file), 'half')
  assert.deepEqual(await takePictures(store, chat, [sent(8, 6)]), [one])
  assert.deepEqual(await readFile(path.join(root, 'media', 'c', one.file)), jpeg(8, 6))
  assert.deepEqual(await takePictures(store, chat, undefined), [])
})

test('a message keeps its pictures, with or without words; one without either is still refused', async t => {
  const { turn, read, files, chat } = await engineAt(t)
  const { reply, asked } = await turn({ input: '看这个', pictures: [sent(8, 6)] })
  assert.equal(asked.text, '看这个')
  assert.deepEqual(chatView(await read()).path.at(-2).pictures, [{ file: asked.pictures[0].file, w: 8, h: 6 }])
  const alone = await turn({ input: '', pictures: [sent(4, 4)] })
  assert.equal(alone.asked.text, '')
  assert.equal(alone.asked.pictures.length, 1)
  assert.equal((await files(chat.id)).length, 2)
  await assert.rejects(turn({ input: ' ' }), /输入不能为空/)
  const plain = await turn({ input: '没有图' })
  assert.equal('pictures' in plain.asked, false)

  // Written again: the same message, its pictures as they were, and nothing else taken.
  const again = await turn({ userNodeId: alone.asked.id, pictures: [sent(9, 9)] })
  assert.equal(again.asked.id, alone.asked.id)
  assert.deepEqual(again.asked.pictures, alone.asked.pictures)
  // 编辑重发: another message from the same place, with the picture this chat has.
  const resent = await turn({ parentId: asked.parent, input: '再看看', pictures: [{ file: asked.pictures[0].file }] })
  assert.deepEqual(resent.asked.pictures, asked.pictures)
  assert.notEqual(resent.reply.id, reply.id)
})

test('a turn that fails leaves no message, and sent again it uses the file it wrote', async t => {
  const { turn, read, files, chat, down } = await engineAt(t)
  down.now = true
  await assert.rejects(turn({ input: '看', pictures: [sent(8, 6)] }))
  assert.equal(Object.keys((await read()).nodes).length, 1)
  const written = await files(chat.id)
  assert.equal(written.length, 1)
  down.now = false
  const { asked } = await turn({ input: '看', pictures: [sent(8, 6)] })
  assert.deepEqual([asked.pictures[0].file], written)
  assert.deepEqual(await files(chat.id), written)
})

test('deleted, its pictures go with its words once the story goes on, but not one another message has', async t => {
  const { store, turn, read, files, chat } = await engineAt(t)
  const first = await turn({ input: '一', pictures: [sent(8, 6), sent(4, 4)] })
  const [shared, own] = first.asked.pictures.map(picture => picture.file)
  await turn({ input: '二', pictures: [{ file: shared }] })
  const now = await read()
  deleteMessage(now, first.asked.id)
  await store.saveChat(now)
  assert.equal((await files(chat.id)).length, 2, 'can still be undone')
  await turn({ input: '三' })
  const after = await read()
  assert.equal(after.nodes[first.asked.id].pictures, undefined)
  assert.deepEqual(chatPictureFiles(after), [shared])
  assert.deepEqual(await files(chat.id), [shared])
  await assert.rejects(turn({ input: '四', pictures: [{ file: own }] }), /不在这个对话里/)
})

test('the words of a message with a picture can be emptied, and written where there were none', () => {
  const chat = () => ({ id: 'c', nodes: { root: { id: 'root', role: 'assistant', text: '' }, u: { id: 'u', parent: 'root', role: 'user', text: '看', prompt: '<玩家输入>\n看\n</玩家输入>', pictures: [{ file: 'u-1.jpg' }] } } })
  const one = chat()
  editMessage(one, 'u', '')
  assert.deepEqual([one.nodes.u.text, one.nodes.u.prompt], ['', '<玩家输入>\n\n</玩家输入>'])
  assert.equal(editMessage(one, 'u', '写上').promptMissed, false)
  assert.equal(one.nodes.u.prompt, '<玩家输入>\n写上\n</玩家输入>')
  const direct = chat()
  Object.assign(direct.nodes.u, { text: '', prompt: '' })
  assert.equal(editMessage(direct, 'u', '写上').promptMissed, false)
  assert.equal(direct.nodes.u.prompt, '写上')
  const bare = chat()
  delete bare.nodes.u.pictures
  assert.throws(() => editMessage(bare, 'u', ''), /内容不能为空/)
})

test('a chat package carries the player\'s pictures, and takes only those its messages have', async t => {
  const { store, turn, read, chat, card } = await engineAt(t)
  const { asked } = await turn({ input: '看', pictures: [sent(8, 6)] })
  const [{ file }] = asked.pictures
  const buffer = await chatPackage(store, chat.id)
  const start = buffer.indexOf('\n', buffer.indexOf('\n') + 1) + 1
  const end = start + Number(buffer.subarray(buffer.indexOf('\n') + 1, start - 1).toString())
  const header = JSON.parse(buffer.subarray(start, end).toString('utf8'))
  assert.deepEqual(header.media.map(m => m.file), [file])
  const [m] = header.media

  const other = await storeAt(t)
  await other.store.saveCard({ ...card, id: 'other' })
  const { chat: brought } = await importChatPackage(other.store, { header })
  await savePackagePicture(other.store, brought.id, file, buffer.subarray(end + m.offset, end + m.offset + m.length))
  assert.deepEqual(await readFile(path.join(other.root, 'media', brought.id, file)), jpeg(8, 6))
  await assert.rejects(savePackagePicture(other.store, brought.id, 'u-other.jpg', jpeg(8, 6)), /没有这张图/)

  // Someone else's package with something else in the field: the chat opens, without it.
  assert.deepEqual(picturesOn({ pictures: 'x' }), [])
  assert.deepEqual(picturesOn({ pictures: [null, { file: '../a.jpg' }, { file: 7 }, { file: 'u-1.jpg' }] }), [{ file: 'u-1.jpg' }])
  assert.equal((await read()).nodes[asked.id].pictures.length, 1)
})

test('a fork has the pictures of the turns it keeps, and only those; deleting the first chat leaves them', async t => {
  const { root, store, turn, chat, files } = await engineAt(t)
  const first = await turn({ input: '一', pictures: [sent(8, 6)] })
  await turn({ input: '二', pictures: [sent(4, 4)] })
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(() => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
  })
  const call = async (pathname, method, body) => (await fetch(`http://127.0.0.1:${server.address().port}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body ?? {}) })).json()
  const fork = await call(`/api/chats/${chat.id}/fork`, 'POST', { nodeId: first.reply.id })
  assert.equal(fork.error, undefined)
  assert.deepEqual(await files(fork.id), first.asked.pictures.map(picture => picture.file))
  await call(`/api/chats/${chat.id}`, 'DELETE')
  assert.deepEqual(await files(chat.id), [])
  assert.equal((await files(fork.id)).length, 1)
  assert.equal((await store.getChat(fork.id)).nodes[first.asked.id].pictures.length, 1)
})

test('synced, a picture still on a message keeps its file though one side no longer had it', () => {
  const picture = { file: 'u-1.jpg', w: 8, h: 6, bytes: 9 }
  const doc = extra => ({ id: 'c', nodes: { root: { id: 'root', role: 'assistant', text: '' }, u: { id: 'u', parent: 'root', role: 'user', text: '看', pictures: [picture] }, ...extra } })
  const rel = 'media/c/u-1.jpg'
  const base = { doc: doc(), files: { [rel]: 'h' } }
  const hashes = partHashes(partsOf(base, 'chat'), 'chat')
  const theirs = { doc: doc({ a: { id: 'a', parent: 'u', role: 'assistant', text: '好' } }), files: { [rel]: 'h' } }
  for (const primary of ['mine', 'theirs']) {
    const merged = mergeChat({ base: hashes, mine: { doc: doc(), files: {} }, theirs, primary })
    assert.deepEqual(merged.doc.nodes.u.pictures, [picture])
    assert.equal(merged.files[rel], 'h')
  }
})
