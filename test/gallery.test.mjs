// 图库 (server/gallery.mjs): every picture of every card and chat in one list; the ones picked as a zip.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { createChat } from '../server/chats.mjs'
import { createMedia } from '../server/media.mjs'
import { createScenes } from '../server/scenes.mjs'
import { createCardCgs } from '../server/card-cgs.mjs'
import { createGallery } from '../server/gallery.mjs'
import { createRulebooks } from '../server/game.mjs'
import { createStore } from '../server/store.mjs'
import zlib from 'node:zlib'
import { listZip, zipEntries } from '../server/update/zip.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const dataUrl = `data:image/png;base64,${PNG.toString('base64')}`

test('图库: 配图 of every chat, a card\'s 背景 and 立绘, newest first; a zip of the ones picked, in folders', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-gallery-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ name: '林雪/警官', description: '', first_mes: '你好' })
  await store.saveCard(card)
  const media = createMedia(store, {})
  const scenes = createScenes(store, { media })
  const cgs = createCardCgs(store)
  const gallery = createGallery(store, { scenes, media, cgs })
  assert.deepEqual((await gallery.list()).items, [])

  const chat = await createChat(store, card.id)
  const saved = await store.getChat(chat.id)
  const { mkdir, writeFile } = await import('node:fs/promises')
  await mkdir(path.join(root, 'media', chat.id), { recursive: true })
  await writeFile(path.join(root, 'media', chat.id, 'a1.png'), PNG)
  saved.nodes.root.media = { images: [{ file: 'a1.png', prompt: 'a quiet street', at: '2026-11-10T08:00:00.000Z' }] }
  await store.saveChat(saved)
  await scenes.add(card.id, { name: '雨巷', image: dataUrl })
  const cardNow = await store.getCard(card.id)
  cardNow.media = { ...(cardNow.media ?? {}), roster: [{ id: 'lx', name: '林雪', kind: 'girl', looks: 'short hair' }] }
  await store.saveCard(cardNow)
  await scenes.setSprite(card.id, 'lx', dataUrl)
  await scenes.setExpression(card.id, 'lx', 'shy', dataUrl)
  // 卡的 CG: a group of two.
  await cgs.bring(card.id, [{ name: '林雪-雨夜', note: '告白', pictures: [PNG, PNG] }])

  const { items } = await gallery.list()
  assert.deepEqual(items.map(item => item.kind).sort(), ['cg', 'cg', 'reply', 'scene', 'sprite', 'sprite'])
  assert.deepEqual(items.filter(item => item.kind === 'cg').map(item => [item.name, item.group, item.prompt]).sort(), [['林雪-雨夜 1', '林雪-雨夜', '告白'], ['林雪-雨夜 2', '林雪-雨夜', '告白']])
  assert.ok((await gallery.read(items.find(item => item.kind === 'cg').id)).equals(PNG))
  const reply = items.find(item => item.kind === 'reply')
  assert.deepEqual([reply.cardName, reply.chatId, reply.prompt, reply.src], ['林雪/警官', chat.id, 'a quiet street', `/api/media/${chat.id}/a1.png`])
  // 立绘 and expressions say whose and which face, for the 立绘 list (web/gallery.js).
  assert.deepEqual(items.filter(item => item.kind === 'sprite').map(item => [item.name, item.who, item.entryId, item.face]).sort(), [['林雪', '林雪', 'lx', 'neutral'], ['林雪·shy', '林雪', 'lx', 'shy']])
  assert.equal(items.find(item => item.kind === 'scene').name, '雨巷')
  assert.ok(items[0].at >= items.at(-1).at, 'newest first')

  // 衣柜: an outfit's 立绘 is listed under the same person, and deleted on its own.
  const dressed = await store.getCard(card.id)
  dressed.media = { ...dressed.media, roster: [{ ...dressed.media.roster[0], wardrobe: [{ id: 'sleep1', name: '睡衣', tags: 'pajamas' }] }] }
  await store.saveCard(dressed)
  await scenes.setOutfit(card.id, 'lx', 'sleep1', dataUrl)
  const worn = (await gallery.list()).items.find(item => item.outfitId)
  assert.deepEqual([worn.kind, worn.name, worn.outfit, worn.entryId], ['sprite', '林雪·睡衣', '睡衣', 'lx'])
  assert.deepEqual(await gallery.remove([worn.id]), { removed: 1, missing: 0 })
  const left = (await gallery.list()).items
  assert.deepEqual([left.filter(item => item.kind === 'sprite').length, left.some(item => item.outfitId)], [2, false])

  const { parts, size, count, missing } = await gallery.exportZip([...items.map(item => item.id), 'reply:nochat:x.png'])
  const buffer = Buffer.concat(parts)
  assert.equal(size, buffer.length)
  assert.deepEqual([count, missing], [6, 1])
  const names = listZip(buffer).map(entry => entry.name).sort()
  assert.equal(names.length, 6)
  assert.ok(names.some(name => name.startsWith('林雪_警官/卡的CG/林雪-雨夜 1')), names.join(' '))
  assert.ok(names.every(name => name.startsWith('林雪_警官/')), names.join(' '))
  assert.ok(names.some(name => name.startsWith('林雪_警官/背景/雨巷')))
  assert.ok(names.some(name => name.startsWith('林雪_警官/立绘/林雪')))
  assert.ok(names.some(name => /^林雪_警官\/配图和CG\/.+\/2026-11-10-08-00-00\.png$/.test(name)))
  await assert.rejects(gallery.exportZip([]), /没有选图/)
  await assert.rejects(gallery.exportZip(['../../x']), /都已经不在了/)
})

test('图库 → 删除所选: each picture goes from where it lives; a reply’s goes with its old ones, a 立绘’s expressions stay', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-gallery-del-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ name: '林雪', description: '', first_mes: '你好' })
  await store.saveCard(card)
  const media = createMedia(store, {})
  const scenes = createScenes(store, { media })
  const cgs = createCardCgs(store)
  const gallery = createGallery(store, { scenes, media, cgs })
  const chat = await createChat(store, card.id)
  const saved = await store.getChat(chat.id)
  const { mkdir, writeFile, access } = await import('node:fs/promises')
  await mkdir(path.join(root, 'media', chat.id), { recursive: true })
  for (const file of ['a1.png', 'a0.png', 'b1.png']) await writeFile(path.join(root, 'media', chat.id, file), PNG)
  saved.nodes.root.media = { images: [{ file: 'a1.png', at: '2026-11-10T08:00:00.000Z', history: [{ file: 'a0.png' }] }, { file: 'b1.png', at: '2026-11-10T09:00:00.000Z' }] }
  await store.saveChat(saved)
  await scenes.add(card.id, { name: '雨巷', image: dataUrl })
  await scenes.add(card.id, { name: '邮局', image: dataUrl })
  const cardNow = await store.getCard(card.id)
  cardNow.media = { ...(cardNow.media ?? {}), roster: [{ id: 'lx', name: '林雪', kind: 'girl', looks: 'short hair' }] }
  await store.saveCard(cardNow)
  await scenes.setSprite(card.id, 'lx', dataUrl)
  await scenes.setExpression(card.id, 'lx', 'shy', dataUrl)
  await cgs.bring(card.id, [{ name: '雨夜', pictures: [PNG, PNG] }])

  const { items } = await gallery.list()
  const one = (kind, test = () => true) => items.find(item => item.kind === kind && test(item)).id
  const forgotten = []
  const picked = [one('reply', item => item.src.endsWith('a1.png')), one('scene', item => item.name === '雨巷'), one('sprite', item => item.face === 'neutral'), one('cg'), 'reply:nochat:x.png']
  const result = await gallery.remove(picked, { forget: async (chatId, file) => { forgotten.push(file) } })
  assert.deepEqual(result, { removed: 4, missing: 1 })
  const left = (await gallery.list()).items
  assert.deepEqual(left.map(item => [item.kind, item.name || item.src.split('/').pop()]).sort(), [['cg', '雨夜'], ['reply', 'b1.png'], ['scene', '邮局'], ['sprite', '林雪·shy']])
  assert.deepEqual(forgotten.sort(), ['a0.png', 'a1.png'])
  await assert.rejects(access(path.join(root, 'media', chat.id, 'a0.png')), 'its old one gone too')
  assert.deepEqual((await store.getChat(chat.id)).nodes.root.media.images.map(image => image.file), ['b1.png'])
  await assert.rejects(gallery.remove([]), /没有选图/)
})

test('zipEntries: stored entries any zip tool reads, the CRC right without zlib.crc32 (Node 18 on the phone)', t => {
  const own = zlib.crc32
  zlib.crc32 = undefined
  t.after(() => { zlib.crc32 = own })
  const zip = zipEntries([{ name: '图/一.png', data: PNG, when: new Date('2026-01-02T03:04:05') }, { name: 'b.txt', data: Buffer.from('hello'), when: new Date('x') }])
  const entries = listZip(zip)
  assert.deepEqual(entries.map(entry => [entry.name, entry.method, entry.size]), [['图/一.png', 0, PNG.length], ['b.txt', 0, 5]])
  assert.equal(entries[1].crc, 0x3610a686, 'crc32("hello")')
})

test('图库: the 敌人图鉴\'s pictures are their own kind; exported in their folder; deleted, the foe stays in the bestiary', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-gallery-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ name: '雁回关', description: '', first_mes: '你好' })
  await store.saveCard(card)
  const media = createMedia(store, {})
  const scenes = createScenes(store, { media })
  const rulebooks = createRulebooks(store)
  const gallery = createGallery(store, { scenes, media, rulebooks })
  await rulebooks.learnFoes(card.id, { 山匪: { looks: 'bandit, scar', moves: ['劈砍'] }, 野狼: { looks: 'grey wolf', moves: [] } })
  await rulebooks.setFoePicture(card.id, '山匪', PNG)

  const { items } = await gallery.list()
  assert.deepEqual(items.map(item => [item.kind, item.name, item.prompt]), [['foe', '山匪', 'bandit, scar']])
  const [foe] = items
  assert.ok(foe.src.startsWith(`/api/foes/${card.id}/foe-`) && foe.src.endsWith(".png"), foe.src)
  assert.ok(foe.at)
  assert.ok((await gallery.read(foe.id)).equals(PNG))
  const zip = await gallery.exportZip([foe.id])
  const names = listZip(Buffer.concat(zip.parts)).map(entry => entry.name)
  assert.ok(names[0].startsWith('雁回关/敌人图鉴/山匪'), names[0])

  assert.deepEqual(await gallery.remove([foe.id]), { removed: 1, missing: 0 })
  assert.deepEqual((await gallery.list()).items, [])
  const book = await rulebooks.read(card.id)
  assert.deepEqual(Object.keys(book.foes).sort(), ['山匪', '野狼'])
  assert.equal(book.foes.山匪.file, undefined)
  assert.deepEqual(book.foes.山匪.moves, ['劈砍'])
})

test('图库: 换装间\'s pictures say whose, in which outfit and which face; each deleted alone, in its style or whole', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-gallery-closet-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ name: '雨宿', description: '', first_mes: '你好' })
  card.media = { roster: [{ id: 'lx', name: '林雪', kind: 'girl', looks: 'short hair', wardrobe: [{ id: 'sleep1', name: '睡衣', tags: 'pajamas' }] }] }
  await store.saveCard(card)
  const { readdir, writeFile } = await import('node:fs/promises')
  await writeFile(path.join(root, 'cards', card.id, 'art-styles.json'), JSON.stringify({ var: '', styles: [{ id: 'ink', name: '水墨' }, { id: 'aurora', name: '极光' }] }))
  const media = createMedia(store, {})
  const scenes = createScenes(store, { media })
  const gallery = createGallery(store, { scenes, media })
  await scenes.setSprite(card.id, 'lx', dataUrl)
  const { moodId } = await scenes.addMood(card.id, 'lx', { name: '坏笑', kind: 'face', image: dataUrl })
  await scenes.addMood(card.id, 'lx', { name: '没画的', kind: 'pose' })
  await scenes.setOutfit(card.id, 'lx', 'sleep1', dataUrl)
  await scenes.setDressed(card.id, 'lx', 'sleep1', 'smile', dataUrl)
  await scenes.setDressed(card.id, 'lx', 'sleep1', moodId, dataUrl)
  await scenes.setDressed(card.id, 'lx', 'sleep1', moodId, dataUrl, 'aurora')

  const list = async () => (await gallery.list()).items
  const items = await list()
  const said = item => [item.name, item.style, item.face]
  assert.deepEqual(items.map(said).sort(), [
    ['林雪', 'ink', 'neutral'], ['林雪·坏笑', 'ink', moodId], ['林雪·睡衣', 'ink', 'outfit:sleep1'],
    ['林雪·睡衣·坏笑', 'aurora', `dressed:sleep1:${moodId}`], ['林雪·睡衣·坏笑', 'ink', `dressed:sleep1:${moodId}`], ['林雪·睡衣·微笑', 'ink', 'dressed:sleep1:smile'],
  ].sort())
  assert.ok(items.every(item => item.kind === 'sprite' && item.who === '林雪' && item.entryId === 'lx' && item.at))
  const names = listZip(Buffer.concat((await gallery.exportZip(items.map(item => item.id))).parts)).map(entry => entry.name)
  assert.equal(names.filter(name => name.startsWith('雨宿/立绘/林雪·睡衣·坏笑')).length, 2)

  // In another style: just that one; the card's own with the rest of its styles.
  const find = (name, style = 'ink') => items.find(item => item.name === name && item.style === style).id
  assert.deepEqual(await gallery.remove([find('林雪·睡衣·坏笑', 'aurora')]), { removed: 1, missing: 0 })
  assert.equal((await list()).length, 5)
  assert.deepEqual(await gallery.remove([find('林雪·睡衣·坏笑'), find('林雪·坏笑')]), { removed: 2, missing: 0 })
  assert.deepEqual((await list()).map(item => item.name).sort(), ['林雪', '林雪·睡衣', '林雪·睡衣·微笑'])
  assert.equal((await readdir(path.join(root, 'cards', card.id, 'sprites'))).length, 3, 'their files gone with them')
  // The mood itself stays, to be drawn again; the outfit deleted leaves its faces, as the 立绘 leaves its own.
  assert.deepEqual((await scenes.sprites(card.id)).closet.moods.lx.map(mood => mood.name), ['坏笑', '没画的'])
  await gallery.remove([find('林雪·睡衣')])
  assert.deepEqual((await list()).map(item => item.name).sort(), ['林雪', '林雪·睡衣·微笑'])
})
