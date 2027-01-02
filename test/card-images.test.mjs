// 界面图 (plans/31): a card's own pictures by name. The names and the index as kept (shared/card-images.js); a card
// pack carrying them (images/ and the manifest's `images`) imported, exported and imported again, a newer pack's set
// taking the place of the older one; the frames' CicaTavern.assetIndex / assetUrl({ image }) and the frame key; and
// the 游戏菜单 finding an item's picture by its very name.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { PACK_MANIFEST } from '../server/card-pack.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { crcOf, zipEntries as writeZip } from '../server/update/zip.mjs'
import { zipData, zipEntries } from '../web/shared/zip.js'
import { MAX_CARD_IMAGES, cleanImageIndex, cleanImageName, imageList, imageNamed, itemPictureOf } from '../web/shared/card-images.js'
import { FACE_NAMES, assetIndexOf, frameAssets } from '../web/shared/frame-assets.js'
import { FRAME_ASSETS_SOURCE } from '../web/compat.js'
import { matchScene, normalizePlace } from '../web/shared/vn.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7), Buffer.from([0xff, 0xd9])])
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([40, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(32, 3)])
const GIF = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32, 1)])
const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '红尘剑心录', description: '江湖', first_mes: '雨落长街。', extensions: {} } }

test('a picture\'s name is cleaned and the index kept to its limits', () => {
  assert.equal(cleanImageName('  本命剑·凡铁  '), '本命剑·凡铁')
  assert.equal(cleanImageName('a/b\\c:d*e?f"g<h>i|j'), 'abcdefghij', 'what a file system or an address trips on')
  assert.equal(cleanImageName('回春\n丹\t 大'), '回春丹 大', 'control characters out, spaces run together')
  assert.equal(cleanImageName('剑'.repeat(60)), '剑'.repeat(40))
  assert.equal(cleanImageName('/:*'), '')
  assert.equal(cleanImageName(7), '')
  assert.equal(cleanImageName(' __proto__ '), '')

  const index = cleanImageIndex({
    '本命剑·凡铁': 'img-aaaaaa.webp',
    ' 本命剑·凡铁 ': 'img-bbbbbb.webp', // the same name once cleaned: the first wins
    '回春丹': 'img-cccccc.jpg',
    '动图': 'img-dddddd.gif', // not a kind kept
    '越界': '../evil.png',
    '': 'img-eeeeee.png',
    '空': 7,
  })
  assert.deepEqual(index, { '本命剑·凡铁': 'img-aaaaaa.webp', 回春丹: 'img-cccccc.jpg' })
  assert.deepEqual(cleanImageIndex(['img-aaaaaa.png']), {})
  assert.deepEqual(cleanImageIndex(null), {})
  const many = Object.fromEntries(Array.from({ length: MAX_CARD_IMAGES + 30 }, (_, i) => [`物品${i}`, `img-${String(i).padStart(6, '0')}.png`]))
  assert.equal(Object.keys(cleanImageIndex(many)).length, MAX_CARD_IMAGES)
  assert.deepEqual(imageList({ ' 回春丹': 'img-cccccc.jpg', '坏': 'x' }), [{ name: '回春丹', file: 'img-cccccc.jpg' }])
})

test('the 游戏菜单 shows a card\'s picture only for an item of that very name', () => {
  const images = [{ name: '回春丹', file: 'img-cccccc.jpg' }, { name: '本命剑·凡铁', file: 'img-aaaaaa.webp' }]
  assert.equal(itemPictureOf(images, 'card1', '回春丹'), '/api/images/card1/img-cccccc.jpg')
  assert.equal(itemPictureOf(images, 'card1', ' 回春丹 '), '/api/images/card1/img-cccccc.jpg', 'spaces at the ends aside')
  assert.equal(itemPictureOf(images, 'card1', '本命剑·凡铁'), '/api/images/card1/img-aaaaaa.webp')
  assert.equal(itemPictureOf(images, 'card1', '回春'), '', 'part of a name is not the name')
  assert.equal(itemPictureOf(images, 'card1', '大回春丹'), '')
  assert.equal(itemPictureOf(images, '', '回春丹'), '', 'no card')
  assert.equal(itemPictureOf(null, 'card1', '回春丹'), '', 'an older server sends no list')
  assert.equal(itemPictureOf([{ name: '毒', file: '../x.png' }], 'card1', '毒'), '', 'a file of another shape')
  assert.equal(imageNamed(images, '本命剑·凡铁').file, 'img-aaaaaa.webp')
})

const WHERE = { origin: 'http://192.168.1.5:8791', cardId: 'card1', key: 'f'.repeat(32), avatar: '' }
const at = file => `http://192.168.1.5:8791/api/images/card1/${file}?fk=${'f'.repeat(32)}`
const INDEX = assetIndexOf({
  scenes: [{ id: 's1', name: '回春丹', aliases: [], file: 's1-eeeeee.webp' }],
  images: { '本命剑·凡铁': 'img-aaaaaa.webp', 回春丹: 'img-cccccc.jpg', '坏/名': '../x.png' },
  game: { foes: { 炎狐: { file: 'foe-111111.webp' }, 无图: { type: '猛兽' } }, skillPictures: { 火球术: 'skill-222222.png', 空: '' } },
})

function checkFrame({ assetUrl, assetIndex }) {
  assert.equal(assetUrl({ image: '本命剑·凡铁' }), at('img-aaaaaa.webp'))
  assert.equal(assetUrl({ image: ' 回春丹 ' }), at('img-cccccc.jpg'))
  assert.equal(assetUrl({ image: '本命剑' }), '', 'by its whole name only')
  assert.equal(assetUrl({ image: '' }), '')
  assert.equal(assetUrl('回春丹'), 'http://192.168.1.5:8791/api/scenes/card1/s1-eeeeee.webp?fk=' + 'f'.repeat(32), 'a bare name is still a character or a scene')
  assert.deepEqual(assetIndex().images, [{ name: '本命剑·凡铁', url: at('img-aaaaaa.webp') }, { name: '回春丹', url: at('img-cccccc.jpg') }])
  // 游戏规则's pictures by name: a foe's (魔宠 and 形态 too) and a skill's.
  const keyed = `?fk=${'f'.repeat(32)}`
  assert.equal(assetUrl({ foe: '炎狐' }), `http://192.168.1.5:8791/api/foes/card1/foe-111111.webp${keyed}`)
  assert.equal(assetUrl({ foe: '无图' }), '', 'a foe with no picture')
  assert.equal(assetUrl({ foe: '火球术' }), '', 'a skill is not a foe')
  assert.equal(assetUrl({ skill: ' 火球术 ' }), `http://192.168.1.5:8791/api/skills/card1/skill-222222.png${keyed}`)
  assert.equal(assetUrl({ skill: '空' }), '')
  assert.deepEqual(assetIndex().foes, [{ name: '炎狐', url: `http://192.168.1.5:8791/api/foes/card1/foe-111111.webp${keyed}` }])
  assert.deepEqual(assetIndex().skills, [{ name: '火球术', url: `http://192.168.1.5:8791/api/skills/card1/skill-222222.png${keyed}` }])
}

test('CicaTavern.assetIndex lists the card\'s 界面图 and assetUrl({ image }) finds one by name, in the frame\'s copy too', () => {
  assert.deepEqual(INDEX.images, [{ name: '本命剑·凡铁', file: 'img-aaaaaa.webp' }, { name: '回春丹', file: 'img-cccccc.jpg' }])
  checkFrame(frameAssets(INDEX, WHERE, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES }))
  // eslint-disable-next-line no-new-func
  const make = new Function(`return ${FRAME_ASSETS_SOURCE}`)()
  checkFrame(make(INDEX, WHERE))
  // An index from before 界面图: none, and nothing breaks.
  const { images: _none, foes: _noFoes, skills: _noSkills, ...older } = INDEX
  assert.deepEqual(make(older, WHERE).assetIndex().images, [])
  assert.deepEqual(make(older, WHERE).assetIndex().foes, [])
  assert.equal(make(older, WHERE).assetUrl({ foe: '炎狐' }), '')
  assert.equal(make(older, WHERE).assetUrl({ image: '回春丹' }), '')
  assert.equal(make(null, WHERE).assetUrl({ image: '回春丹' }), '')
})

async function setup(t, accessToken) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'card-images-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', ...(accessToken ? { accessToken } : {}) })
  const server = await app.listen(accessToken ? { port: 0, listen: 'lan', host: '127.0.0.1' } : { port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const headers = { 'x-agent-tavern': '1', ...(accessToken ? { cookie: `tavern_key=${accessToken}` } : {}) }
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { ...headers, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const upload = async zip => (await fetch(`${base}/api/card-packs`, { method: 'POST', headers: { ...headers, 'content-type': 'application/zip' }, body: zip })).json()
  const download = async pathname => Buffer.from(await (await fetch(`${base}${pathname}`, { headers })).arrayBuffer())
  /** A pack the way a card's build script writes one, imported (`replace`: over that card). */
  const importPack = async (images, files, { replace = '', parts = ['images'] } = {}) => {
    const sent = await upload(packOf(images, files, parts))
    const res = await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack, ...(replace ? { replace } : {}) } })
    assert.equal(res.status, 200, JSON.stringify(res.body))
    return res.body
  }
  return { app, base, call, upload, download, importPack }
}

const entry = (name, data) => ({ name, data, when: new Date(), crc: crcOf(data) })
function packOf(images, files, parts) {
  const card = writeCardPng(PNG, CARD)
  const manifest = { format: 'cicatavern-card-pack', version: 1, name: CARD.data.name, card: 'card.png', parts, ...(images ? { images } : {}) }
  return writeZip([entry('card.png', card), entry(PACK_MANIFEST, Buffer.from(JSON.stringify(manifest))), ...Object.entries(files).map(([name, data]) => entry(name, data))])
}
const namesIn = zip => zipEntries(zip).map(item => item.name).sort()
const fileIn = async (zip, name) => Buffer.from(await zipData(zip, zipEntries(zip).find(item => item.name === name), bytes => zlib.inflateRawSync(bytes)))
const imagesOf = async (call, cardId) => {
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId } })).body
  return (await call(`/api/chats/${chat.id}/frame-info`)).body.assets.images
}

test('a card pack brings its 界面图, an export takes them along, and a newer pack\'s set takes the place of the older', async t => {
  const { app, call, upload, download, importPack } = await setup(t)
  const first = await importPack(
    { '本命剑·凡铁': 'image-1.webp', '回春丹': 'image-2.png', 'a/b:c': 'image-3.jpg', '假图': 'image-4.png', '动图': 'image-5.gif', '越界': '../evil.png', '不在包里': 'image-6.png' },
    { 'images/image-1.webp': WEBP, 'images/image-2.png': PNG, 'images/image-3.jpg': JPEG, 'images/image-4.png': Buffer.from('text, not a picture'), 'images/image-5.gif': GIF },
  )
  assert.equal(first.arrived.images, 3)
  const images = await imagesOf(call, first.id)
  assert.deepEqual(images.map(item => item.name), ['本命剑·凡铁', '回春丹', 'abc'])
  for (const item of images) assert.match(item.file, /^img-[0-9a-f]{12}\.(webp|png|jpg)$/)
  assert.ok((await download(`/api/images/${first.id}/${images[0].file}`)).equals(WEBP))
  assert.ok((await download(`/api/images/${first.id}/${images[1].file}`)).equals(PNG))

  // 导出: offered, and in the zip under images/ with the index in the manifest.
  const survey = (await call(`/api/cards/${first.id}/pack`)).body
  assert.deepEqual(survey.parts.find(part => part.key === 'images')?.count, 3)
  const made = (await call(`/api/cards/${first.id}/pack`, { method: 'POST', body: { include: ['images'] } })).body
  assert.deepEqual(made.included, ['images'])
  const zip = await download(made.path)
  const manifest = JSON.parse((await fileIn(zip, PACK_MANIFEST)).toString('utf8'))
  assert.deepEqual(Object.keys(manifest.images), ['本命剑·凡铁', '回春丹', 'abc'])
  assert.deepEqual(namesIn(zip).filter(name => name.startsWith('images/')), Object.values(manifest.images).map(file => `images/${file}`).sort())
  assert.ok((await fileIn(zip, `images/${manifest.images['回春丹']}`)).equals(PNG))
  // Not ticked: not in the zip.
  const bare = await download((await call(`/api/cards/${first.id}/pack`, { method: 'POST', body: { include: [] } })).body.path)
  assert.ok(!namesIn(bare).some(name => name.startsWith('images/')))

  // The export imported again: a new version of the card, with the same pictures under the same names.
  const sent = await upload(zip)
  const again = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack } })).body
  assert.equal(again.arrived.images, 3)
  const copied = await imagesOf(call, again.id)
  assert.deepEqual(copied.map(item => item.name), ['本命剑·凡铁', '回春丹', 'abc'])
  assert.ok((await download(`/api/images/${again.id}/${copied[1].file}`)).equals(PNG))

  // A newer version whose pack brings a set of its own: that set, and only it.
  const newer = await importPack({ '本命剑·精钢': 'image-1.png' }, { 'images/image-1.png': PNG })
  assert.equal(newer.inherited, CARD.data.name)
  assert.deepEqual((await imagesOf(call, newer.id)).map(item => item.name), ['本命剑·精钢'])
  // A newer version whose pack has no 界面图 keeps the older one's.
  const plain = await importPack(null, {}, { parts: [] })
  assert.deepEqual((await imagesOf(call, plain.id)).map(item => item.name), ['本命剑·精钢'])

  // Over a card in place: the set is replaced, the older files gone from its folder.
  const over = await importPack({ '回春丹': 'image-1.jpg', '金疮药': 'image-2.png' }, { 'images/image-1.jpg': JPEG, 'images/image-2.png': PNG }, { replace: first.id })
  assert.equal(over.id, first.id)
  assert.equal(over.arrived.images, 2)
  const now = await imagesOf(call, first.id)
  assert.deepEqual(now.map(item => item.name), ['回春丹', '金疮药'])
  assert.deepEqual((await readdir(path.join(app.store.dirs.cards, first.id, 'images'))).sort(), now.map(item => item.file).sort())
  assert.equal((await call(`/api/images/${first.id}/${images[0].file}`)).status, 404)
})

test('a card frame opens its own card\'s 界面图 with its key, without a cookie, and not another card\'s', async t => {
  const key = 'k'.repeat(32)
  const { base, call, importPack } = await setup(t, key)
  const card = await importPack({ '回春丹': 'image-1.png' }, { 'images/image-1.png': PNG })
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id } })).body
  const info = (await call(`/api/chats/${chat.id}/frame-info`)).body
  const other = await importPack({ '回春丹': 'image-1.png' }, { 'images/image-1.png': PNG })
  const otherChat = (await call('/api/chats', { method: 'POST', body: { cardId: other.id } })).body
  const otherInfo = (await call(`/api/chats/${otherChat.id}/frame-info`)).body

  const own = frameAssets(info.assets, { origin: base, cardId: card.id, key: info.avatarKey, avatar: '' }, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES })
  const url = own.assetUrl({ image: '回春丹' })
  assert.ok(url.includes(`/api/images/${card.id}/`), url)
  const res = await fetch(url)
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('content-type'), 'image/png')
  assert.equal(own.assetIndex().images[0].url, url)
  assert.equal((await fetch(url.replace(/\?fk=.*/, ''))).status, 401, 'no key, no cookie')
  assert.equal((await fetch(url.replace(/fk=\w+/, `fk=${otherInfo.avatarKey}`))).status, 401, 'another card\'s key')
})

test('one 界面图 at a time: put in by name, replaced under the same name, taken away, kept to the limit', async t => {
  const { call, download, importPack } = await setup(t)
  const card = await importPack({ '回春丹': 'image-1.png' }, { 'images/image-1.png': PNG })
  const dataUrl = data => `data:image/png;base64,${data.toString('base64')}`
  let res = await call(`/api/cards/${card.id}/images`, { method: 'PUT', body: { name: ' 本命剑·凡铁 ', image: `data:image/jpeg;base64,${JPEG.toString('base64')}` } })
  assert.equal(res.status, 200, JSON.stringify(res.body))
  assert.deepEqual(Object.keys(res.body.images), ['回春丹', '本命剑·凡铁'])
  const first = res.body.images['本命剑·凡铁']
  assert.match(first, /^img-[0-9a-f]{12}\.jpg$/)
  // Replaced: a new file, the old one gone.
  res = await call(`/api/cards/${card.id}/images`, { method: 'PUT', body: { name: '本命剑·凡铁', image: dataUrl(PNG) } })
  const second = res.body.images['本命剑·凡铁']
  assert.notEqual(second, first)
  assert.equal((await call(`/api/images/${card.id}/${first}`)).status, 404, 'the replaced file is gone')
  assert.deepEqual((await call(`/api/cards/${card.id}/images`)).body.images, res.body.images)
  assert.deepEqual((await imagesOf(call, card.id)).map(item => item.name), ['回春丹', '本命剑·凡铁'])
  assert.equal((await download(`/api/images/${card.id}/${second}`)).length, PNG.length)
  // Refused: no name, not a picture.
  assert.equal((await call(`/api/cards/${card.id}/images`, { method: 'PUT', body: { name: '/:*', image: dataUrl(PNG) } })).status, 400)
  assert.equal((await call(`/api/cards/${card.id}/images`, { method: 'PUT', body: { name: '动图', image: `data:image/png;base64,${GIF.toString('base64')}` } })).status, 400)
  // Taken away by name.
  res = await call(`/api/cards/${card.id}/images/${encodeURIComponent('回春丹')}`, { method: 'DELETE' })
  assert.equal(res.status, 200)
  assert.deepEqual(Object.keys(res.body.images), ['本命剑·凡铁'])
  assert.equal((await call(`/api/cards/${card.id}/images/${encodeURIComponent('回春丹')}`, { method: 'DELETE' })).status, 404)
  assert.equal((await call('/api/cards/nope/images', { method: 'PUT', body: { name: 'a', image: dataUrl(PNG) } })).status, 404)
})
