// 导出角色卡 → 带上图片和设置 (server/card-pack.mjs): the zip of a card with the parts ticked, and that zip
// imported: the pictures, the cast, the 正则集 and the settings are on the new card; what was not ticked is not;
// the card file inside is the one SillyTavern reads; a zip that is no pack, or names files it should not, is refused
// or passed over.
import assert from 'node:assert/strict'
import test from 'node:test'
import { access, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { PACK_MANIFEST, cleanParts } from '../server/card-pack.mjs'
import { readPngText, writeCardPng } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { crcOf, zipEntries as writeZip } from '../server/update/zip.mjs'
import { MOOD_ID, WARDROBE_MAX } from '../web/shared/closet.js'
import { zipData, zipEntries } from '../web/shared/zip.js'

// A one-pixel PNG, a tiny JPEG's first bytes with filler, a WebP header: enough for the app's picture checks.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7), Buffer.from([0xff, 0xd9])])
const url = (buffer, type) => `data:image/${type};base64,${buffer.toString('base64')}`
const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雨宿', description: '雨夜便利店', first_mes: '雨下起来了。', extensions: {} } }

async function setup(t) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'card-pack-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const upload = async zip => {
    const res = await fetch(`${base}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: zip })
    return { status: res.status, body: await res.json() }
  }
  const download = async pathname => Buffer.from(await (await fetch(`${base}${pathname}`)).arrayBuffer())
  return { app, call, upload, download, dataRoot }
}

/** A card with everything a pack can take: cast with a reference picture, sprite, expression, scene, cover, foe picture, skill picture, a 正则集, settings. */
async function dressedCard({ call }) {
  const png = writeCardPng(PNG, CARD)
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: '雨宿.png', data: png.toString('base64') } })).body
  const id = card.id
  const media = (await call(`/api/cards/${id}/media`, { method: 'PUT', body: { style: 'watercolor', voice: 'edge:zh-CN-XiaoyiNeural', otherVoice: '-', cardSelf: 'none', roster: [{ name: '林小雨', kind: 'girl', looks: 'black hair', lora: 'xiaoyu.safetensors', voice: 'edge:zh-CN-XiaoxiaoNeural' }, { name: '老周', kind: 'boy' }] } })).body
  const [girl, boss] = media.roster
  assert.equal((await call(`/api/cards/${id}/roster/${girl.id}/ref`, { method: 'PUT', body: { image: url(PNG, 'png') } })).status, 200)
  assert.equal((await call(`/api/cards/${id}/sprites/${girl.id}`, { method: 'PUT', body: { image: url(PNG, 'png') } })).status, 200)
  assert.equal((await call(`/api/cards/${id}/sprites/${girl.id}/expressions/smile`, { method: 'PUT', body: { image: url(PNG, 'png') } })).status, 200)
  assert.equal((await call(`/api/cards/${id}/scenes`, { method: 'POST', body: { name: '晴空便利店', aliases: ['便利店'], image: url(JPEG, 'jpeg') } })).status, 200)
  assert.equal((await call(`/api/cards/${id}/cover-art`, { method: 'PUT', body: { image: url(JPEG, 'jpeg') } })).status, 200)
  assert.equal((await call(`/api/cards/${id}/foes/image`, { method: 'PUT', body: { name: '雨妖', image: url(PNG, 'png') } })).status, 200)
  assert.equal((await call(`/api/cards/${id}/skills/image`, { method: 'PUT', body: { name: '强击', image: url(PNG, 'png') } })).status, 200)
  const set = (await call('/api/regex/sets', { method: 'POST', body: { name: '雨夜美化', scripts: [{ scriptName: '去掉括号', findRegex: '/（.*?）/g', replaceString: '' }] } })).body
  assert.equal((await call(`/api/regex/sets/${set.id}/cards`, { method: 'PUT', body: { ids: [id] } })).status, 200)
  return { id, girl, boss, set }
}

const namesIn = zip => zipEntries(zip).map(entry => entry.name).sort()
const fileIn = async (zip, name) => Buffer.from(await zipData(zip, zipEntries(zip).find(entry => entry.name === name), bytes => zlib.inflateRawSync(bytes)))

test('sprites take their roster along; unknown parts are dropped', () => {
  assert.deepEqual(cleanParts(['sprites', 'nonsense', 'cover']), ['roster', 'sprites', 'cover'])
  assert.deepEqual(cleanParts(['foes']), ['rules', 'foes'])
  assert.deepEqual(cleanParts(['skills']), ['rules', 'skills'])
  assert.deepEqual(cleanParts(null), [])
})

test('a card says what it has to take along, and a pack with everything puts it all on the imported card', async t => {
  const ctx = await setup(t)
  const { id, girl, set } = await dressedCard(ctx)
  const { call, upload, download } = ctx

  const survey = (await call(`/api/cards/${id}/pack`)).body
  assert.deepEqual(survey.parts.map(part => part.key), ['roster', 'sprites', 'scenes', 'cover', 'rules', 'foes', 'skills', 'regex', 'settings'])
  assert.equal(survey.parts.find(part => part.key === 'sprites').count, 2)
  assert.equal(survey.parts.find(part => part.key === 'roster').count, 2)
  assert.ok(survey.parts.find(part => part.key === 'scenes').bytes > 0)
  assert.equal(survey.max, 500 * 1024 * 1024)

  const made = (await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: survey.parts.map(part => part.key) } })).body
  assert.equal(made.name, '雨宿.zip')
  const zip = await download(made.path)
  assert.equal(zip.length, made.size)
  const names = namesIn(zip)
  assert.ok(names.includes('card.png') && names.includes(PACK_MANIFEST) && names.includes('cover.jpg') && names.includes(`roster/${girl.id}.png`))
  assert.equal(names.filter(name => name.startsWith('sprites/')).length, 2)
  assert.equal(names.filter(name => name.startsWith('scenes/')).length, 1)
  assert.equal(names.filter(name => name.startsWith('foes/')).length, 1)
  assert.equal(names.filter(name => name.startsWith('skills/')).length, 1)
  // The card file is the SillyTavern PNG: the card in its text, the attached 正则集 not flattened into it.
  const inside = JSON.parse(Buffer.from(readPngText(await fileIn(zip, 'card.png')).chara ?? readPngText(await fileIn(zip, 'card.png')).ccv3, 'base64').toString('utf8'))
  assert.equal(inside.data.name, '雨宿')
  assert.equal((inside.data.extensions.regex_scripts ?? []).length, 0)

  const sent = await upload(zip)
  assert.equal(sent.status, 200)
  assert.equal(sent.body.name, '雨宿')
  assert.equal(sent.body.previous.id, id)
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.body.pack } })).body
  assert.notEqual(fresh.id, id)
  assert.deepEqual(fresh.arrived, { roster: 2, sprites: 2, scenes: 1, cgs: 0, stickers: 0, cover: true, look: 0, images: 0, files: 0, rules: true, foes: 1, skills: 1, regexSets: 1, settings: true, styles: 0 })
  // The token is spent.
  assert.equal((await call('/api/cards/import', { method: 'POST', body: { pack: sent.body.pack } })).status, 410)

  const media = (await call(`/api/cards/${fresh.id}/media`)).body
  assert.equal(media.style, 'watercolor')
  assert.equal(media.voice, 'edge:zh-CN-XiaoyiNeural')
  assert.equal(media.otherVoice, '-')
  assert.equal(media.cardSelf, 'none')
  const cast = media.roster.find(entry => entry.name === '林小雨')
  assert.equal(cast.id, girl.id)
  assert.equal(cast.ref, true)
  assert.equal(cast.lora, 'xiaoyu.safetensors')
  const sprites = (await call(`/api/cards/${fresh.id}/sprites`)).body
  assert.ok(JSON.stringify(sprites).includes(girl.id))
  assert.ok(JSON.stringify(sprites).includes('smile'))
  const scenes = (await call(`/api/cards/${fresh.id}/scenes`)).body.scenes
  assert.equal(scenes.length, 1)
  assert.equal(scenes[0].name, '晴空便利店')
  assert.ok((await download(`/api/scenes/${fresh.id}/${scenes[0].file}`)).equals(JPEG))
  assert.ok(fresh.coverArt > 0)
  assert.ok((await download(`/api/cards/${fresh.id}/cover-art`)).equals(JPEG))
  const book = (await call(`/api/cards/${fresh.id}/game`)).body
  assert.match(book.foes['雨妖'].file, /^foe-[0-9a-f]{12}\.png$/)
  // 技能特写: the skill's picture came along, under a name of the new card's own.
  assert.match(book.skillPictures['强击'], /^skill-[0-9a-f]{12}\.png$/)
  assert.ok((await download(`/api/skills/${fresh.id}/${book.skillPictures['强击']}`)).equals(PNG))
  // The same set, attached to both cards: not a second copy.
  const { sets } = (await call('/api/regex')).body
  assert.equal(sets.length, 1)
  assert.deepEqual([...sets[0].cardIds].sort(), [id, fresh.id].sort())
  assert.equal(sets[0].id, set.id)
})

test('only what was ticked goes; without the settings the cast leaves its LoRAs and voices behind', async t => {
  const ctx = await setup(t)
  const { id, girl } = await dressedCard(ctx)
  const { call, upload, download } = ctx
  const made = (await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['sprites'] } })).body
  assert.deepEqual(made.included, ['roster', 'sprites'])
  const zip = await download(made.path)
  const names = namesIn(zip)
  assert.ok(!names.some(name => name.startsWith('scenes/') || name.startsWith('foes/') || name === 'cover.jpg'))
  const manifest = JSON.parse((await fileIn(zip, PACK_MANIFEST)).toString('utf8'))
  assert.equal(manifest.roster.find(entry => entry.id === girl.id).lora, '')
  assert.equal(manifest.settings, undefined)
  assert.equal(manifest.regexSets, undefined)

  const sent = await upload(zip)
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.body.pack } })).body
  // A new version of a card here inherits the older one's media; the pack's own parts are what `arrived` counts.
  assert.deepEqual(fresh.arrived, { roster: 2, sprites: 2, scenes: 0, cgs: 0, stickers: 0, cover: false, look: 0, images: 0, files: 0, rules: false, foes: 0, skills: 0, regexSets: 0, settings: false, styles: 0 })
})

test('a pack with nothing ticked is the card alone, and still imports', async t => {
  const ctx = await setup(t)
  const { id } = await dressedCard(ctx)
  const { call, upload, download } = ctx
  const zip = await download((await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: [] } })).body.path)
  assert.deepEqual(namesIn(zip), ['card.png', PACK_MANIFEST].sort())
  const sent = await upload(zip)
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.body.pack, replace: id } })).body
  assert.equal(fresh.id, id)
  assert.equal(fresh.updated, '雨宿')
})

test('a zip that is no pack is only looked through; files the manifest should not name are passed over', async t => {
  const ctx = await setup(t)
  const { call, upload } = ctx
  const entry = (name, data) => ({ name, data: Buffer.from(data), when: new Date(), crc: crcOf(Buffer.from(data)) })
  // Someone else's zip (card-bundle.mjs): what it has, for the window; it cannot go in as a card.
  const plain = await upload(writeZip([entry('readme.txt', 'hello')]))
  assert.equal(plain.status, 200)
  assert.equal(plain.body.kind, 'bundle')
  assert.deepEqual(plain.body.survey.others, ['readme.txt'])
  assert.equal((await call('/api/cards/import', { method: 'POST', body: { pack: plain.body.pack } })).status, 400)
  assert.equal((await upload(Buffer.from('not a zip at all'))).status, 400)

  const card = writeCardPng(PNG, CARD)
  const manifest = {
    format: 'cicatavern-card-pack', version: 1, name: '雨宿', card: 'card.png', parts: ['roster', 'sprites', 'scenes', 'cover', 'regex'],
    roster: [{ id: 'abcdef12', name: '林小雨', kind: 'girl' }],
    refs: ['abcdef12', '../../evil'],
    // A path out of the folder, a file that is no picture, a member not on the roster.
    sprites: { abcdef12: { file: '../../../evil.png' }, zzzzzz99: { file: 'ghost-aaaaaa.png' } },
    expressions: { abcdef12: { smile: { file: 'text-aaaaaa.png' }, sneer: { file: 'ok-aaaaaa.png' } } },
    scenes: [{ id: '../x', name: '坏', file: 'a-aaaaaa.png' }, { id: 'good1', name: '后巷', file: 'good1-aaaaaa.png' }],
    cover: true,
    regexSets: [{ name: '空的', scripts: [] }],
  }
  const zip = writeZip([
    { name: 'card.png', data: card, when: new Date(), crc: crcOf(card) },
    entry(PACK_MANIFEST, JSON.stringify(manifest)),
    { name: 'roster/abcdef12.png', data: PNG, when: new Date(), crc: crcOf(PNG) },
    entry('sprites/text-aaaaaa.png', 'this is text, not a picture'),
    { name: 'sprites/ghost-aaaaaa.png', data: PNG, when: new Date(), crc: crcOf(PNG) },
    { name: 'scenes/good1-aaaaaa.png', data: PNG, when: new Date(), crc: crcOf(PNG) },
    // Named cover.jpg, but a PNG inside.
    { name: 'cover.jpg', data: PNG, when: new Date(), crc: crcOf(PNG) },
  ])
  const sent = await upload(zip)
  assert.equal(sent.status, 200)
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.body.pack } })).body
  assert.deepEqual(fresh.arrived, { roster: 1, sprites: 0, scenes: 1, cgs: 0, stickers: 0, cover: false, look: 0, images: 0, files: 0, rules: false, foes: 0, skills: 0, regexSets: 0, settings: false, styles: 0 })
  const media = (await call(`/api/cards/${fresh.id}/media`)).body
  assert.equal(media.roster.length, 1)
  assert.equal(media.roster[0].ref, true)
  assert.equal((await call(`/api/cards/${fresh.id}/scenes`)).body.scenes[0].name, '后巷')
})

const cardIn = async zip => {
  const text = readPngText(await fileIn(zip, 'card.png'))
  return JSON.parse(Buffer.from(text.chara ?? text.ccv3, 'base64').toString('utf8'))
}

test('游戏规则设置 goes when ticked and stays behind when not; over a card with rules of its own, the pack wins', async t => {
  const ctx = await setup(t)
  const { id } = await dressedCard(ctx)
  const { call, upload, download } = ctx
  assert.equal((await call(`/api/cards/${id}/game`, { method: 'PUT', body: { level: 'full' } })).status, 200)

  // Not ticked: the card file has no rule book, and a new card made from it plays without rules.
  const bare = await download((await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['scenes'] } })).body.path)
  assert.equal((await cardIn(bare)).data.extensions.cicatavern?.game, undefined)
  assert.equal(JSON.parse((await fileIn(bare, PACK_MANIFEST)).toString('utf8')).rules, undefined)

  // Ticked: in the card file and in the manifest; the foes' pictures stay unless ticked too.
  const made = (await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['rules'] } })).body
  assert.deepEqual(made.included, ['rules'])
  const zip = await download(made.path)
  assert.equal((await cardIn(zip)).data.extensions.cicatavern.game.level, 'full')
  const manifest = JSON.parse((await fileIn(zip, PACK_MANIFEST)).toString('utf8'))
  assert.equal(manifest.rules.level, 'full')
  assert.equal(manifest.rules.foes['雨妖'].file, undefined)
  assert.equal(manifest.rules.skillPictures, undefined)
  assert.equal((await cardIn(zip)).data.extensions.cicatavern.game.skillPictures, undefined)
  assert.ok(!namesIn(zip).some(name => name.startsWith('foes/') || name.startsWith('skills/')))

  // The card's own rules changed since; updating it in place from the pack puts the pack's back, its foe picture kept.
  await call(`/api/cards/${id}/game`, { method: 'PUT', body: { level: 'off' } })
  const picture = (await call(`/api/cards/${id}/game`)).body.foes['雨妖'].file
  const sent = await upload(zip)
  const updated = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.body.pack, replace: id } })).body
  assert.equal(updated.arrived.rules, true)
  const book = (await call(`/api/cards/${id}/game`)).body
  assert.equal(book.level, 'full')
  assert.equal(book.foes['雨妖'].file, picture)
  // …and the skill pictures it had, which the pack did not bring.
  assert.match(book.skillPictures['强击'], /^skill-[0-9a-f]{12}\.png$/)
})

test('模拟经营 goes with 游戏规则设置: in the pack, and over the one the card has when it is updated in place', async t => {
  const ctx = await setup(t)
  const { id } = await dressedCard(ctx)
  const { call, upload, download } = ctx
  const put = body => call(`/api/cards/${id}/sim`, { method: 'PUT', body })
  assert.equal((await put({ level: 'on', words: { venue: '渡口茶铺' }, bindings: { day: '茶铺.天数' } })).status, 200)
  const bare = await download((await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['scenes'] } })).body.path)
  assert.equal(JSON.parse((await fileIn(bare, PACK_MANIFEST)).toString('utf8')).sim, undefined)
  const zip = await download((await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['rules'] } })).body.path)
  assert.equal(JSON.parse((await fileIn(zip, PACK_MANIFEST)).toString('utf8')).sim.words.venue, '渡口茶铺')
  await put({ words: { venue: '改过的' }, bindings: {} })
  const sent = await upload(zip)
  const updated = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.body.pack, replace: id } })).body
  assert.equal(updated.arrived.rules, true)
  const book = (await call(`/api/cards/${id}/sim`)).body
  assert.equal(book.words.venue, '渡口茶铺')
  assert.equal(book.bindings.day, '茶铺.天数')
})

test('表情包 go with their cast: each member\'s pack and its pictures, onto the imported card', async t => {
  const ctx = await setup(t)
  const { call, upload, download } = ctx
  const { id, girl } = await dressedCard(ctx)
  const made = (await call(`/api/cards/${id}/stickers/${girl.id}`, { method: 'POST' })).body
  const happy = made.packs[girl.id].items.find(item => item.mood === '开心')
  assert.equal((await call(`/api/cards/${id}/stickers/${girl.id}/items/${happy.id}/image`, { method: 'PUT', body: { image: url(PNG, 'png') } })).status, 200)
  const survey = (await call(`/api/cards/${id}/pack`)).body
  assert.equal(survey.parts.find(part => part.key === 'stickers').count, 1)
  assert.deepEqual(cleanParts(['stickers']), ['roster', 'stickers'])
  const pack = (await call(`/api/cards/${id}/pack`, { method: 'POST', body: { include: ['stickers'] } })).body
  const zip = await download(pack.path)
  assert.equal(namesIn(zip).filter(name => name.startsWith('stickers/')).length, 1)
  const sent = await upload(zip)
  const fresh = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.body.pack } })).body
  assert.equal(fresh.arrived.stickers, 1)
  const view = (await call(`/api/cards/${fresh.id}/stickers`)).body
  assert.equal(view.packs[girl.id].items.length, 15)
  const arrived = view.packs[girl.id].items.find(item => item.mood === '开心')
  assert.ok(arrived.file)
})

// ─── 换装间 (plans/85) ──────────────────────────────────────────────────

/** A picture of its own, told apart by its last bytes. */
const pic = n => Buffer.concat([PNG.subarray(0, 33), Buffer.from([n & 255, n >> 8])])
const picUrl = n => url(pic(n), 'png')
/** The number of a picture kept for a card. */
const numberIn = async (download, cardId, file) => (await download(`/api/sprites/${cardId}/${file}`)).subarray(33).readUInt16LE(0)
const ok = async (answer, status = 200) => {
  const got = await answer
  assert.equal(got.status, status, JSON.stringify(got.body))
  return got.body
}

/** A card with a full closet: a 表情 and a 动作 with pictures, one with none yet, faces in an outfit; 微动 and another style on some. */
async function closetCard({ call, dataRoot }, name = '雨宿') {
  const card = await ok(call('/api/cards/import', { method: 'POST', body: { filename: `${name}.png`, data: writeCardPng(PNG, { ...CARD, data: { ...CARD.data, name } }).toString('base64') } }))
  const at = `/api/cards/${card.id}`
  const roster = [{ id: 'girl01', name: '林小雨', kind: 'girl', wardrobe: [{ id: 'night1', name: '夜行衣', tags: 'black bodysuit', when: '夜里' }] }]
  await ok(call(`${at}/media`, { method: 'PUT', body: { roster } }))
  await writeFile(path.join(dataRoot, 'cards', card.id, 'art-styles.json'), JSON.stringify({ var: '', styles: [{ id: 'ink', name: '水墨' }, { id: 'aurora', name: '极光' }] }))
  const put = (where, body) => ok(call(`${at}/${where}`, { method: 'PUT', body }))
  await put('sprites/girl01', { image: picUrl(1) })
  await put('sprites/girl01/outfits/night1', { image: picUrl(2) })
  const smirk = (await ok(call(`${at}/closet/girl01/moods`, { method: 'POST', body: { name: '坏笑', kind: 'face', tags: 'smirk', image: picUrl(3) } }))).moodId
  const arms = (await ok(call(`${at}/closet/girl01/moods`, { method: 'POST', body: { name: '抱臂', kind: 'pose', tags: 'crossed arms', image: picUrl(4) } }))).moodId
  const sword = (await ok(call(`${at}/closet/girl01/moods`, { method: 'POST', body: { name: '拔剑', kind: 'pose' } }))).moodId
  await put('sprites/girl01/outfits/night1/expressions/smile', { image: picUrl(5) })
  await put(`sprites/girl01/outfits/night1/expressions/${smirk}`, { image: picUrl(6) })
  await put(`sprites/girl01/expressions/${smirk}`, { image: picUrl(7), style: 'aurora' })
  await put('sprites/girl01/live', { kind: 'dressed', key: 'night1:smile', depth: picUrl(8) })
  return { id: card.id, at, smirk, arms, sword }
}

const packOf = async ({ call, download }, id, include = ['sprites']) => download((await ok(call(`/api/cards/${id}/pack`, { method: 'POST', body: { include } }))).path)
const importPack = async ({ call, upload }, zip, replace = '') => ok(call('/api/cards/import', { method: 'POST', body: { pack: (await ok(upload(zip))).pack, ...(replace ? { replace } : {}) } }))
/** A pack with its manifest changed: fn(manifest) in place, and more files put in. */
async function repacked(zip, fn, more = []) {
  const files = []
  for (const name of namesIn(zip)) {
    let data = await fileIn(zip, name)
    if (name === PACK_MANIFEST) {
      const manifest = JSON.parse(data.toString('utf8'))
      fn(manifest)
      data = Buffer.from(JSON.stringify(manifest))
    }
    files.push({ name, data })
  }
  return writeZip([...files, ...more].map(file => ({ ...file, when: new Date(), crc: crcOf(file.data) })))
}

test('换装间 goes with the 立绘: moods, their pictures, each outfit\'s faces, 微动 and styles, the same on the imported card', async t => {
  const ctx = await setup(t)
  const { call } = ctx
  const { id, smirk, arms, sword } = await closetCard(ctx)
  const part = (await ok(call(`/api/cards/${id}/pack`))).parts.find(item => item.key === 'sprites')
  assert.equal(part.count, 7, 'every picture counted, the other style\'s too, the 微动 one with its picture')
  const zip = await packOf(ctx, id)
  assert.equal(namesIn(zip).filter(name => name.startsWith('sprites/')).length, 8)
  const manifest = JSON.parse((await fileIn(zip, PACK_MANIFEST)).toString('utf8'))
  assert.deepEqual(manifest.closet.moods.girl01.map(mood => [mood.id, mood.name, mood.kind, mood.tags]), [[smirk, '坏笑', 'face', 'smirk'], [arms, '抱臂', 'pose', 'crossed arms'], [sword, '拔剑', 'pose', '']])
  assert.equal(JSON.stringify([manifest.sprites, manifest.expressions, manifest.outfits]).includes(smirk), false, 'nothing of it where an older app would read')

  // On another device: here the new card would take the older one's closet over anyway (scenes.inherit).
  const there = await setup(t)
  const { download: fetched } = there
  const fresh = await importPack(there, zip)
  assert.equal(fresh.arrived.sprites, 7)
  const has = await ok(there.call(`/api/cards/${fresh.id}/sprites`))
  assert.deepEqual(has.closet.moods, (await ok(call(`/api/cards/${id}/sprites`))).closet.moods)
  const { own, dressed } = has.closet
  assert.deepEqual(Object.keys(own.girl01).sort(), [smirk, arms].sort())
  assert.equal(await numberIn(fetched, fresh.id, own.girl01[smirk].file), 3)
  assert.equal(await numberIn(fetched, fresh.id, own.girl01[smirk].styles.aurora.file), 7)
  assert.equal(await numberIn(fetched, fresh.id, own.girl01[arms].file), 4)
  assert.equal(await numberIn(fetched, fresh.id, dressed.girl01.night1.smile.file), 5)
  assert.equal(await numberIn(fetched, fresh.id, dressed.girl01.night1.smile.live.depth), 8)
  assert.equal(await numberIn(fetched, fresh.id, dressed.girl01.night1[smirk].file), 6)
  assert.equal(await numberIn(fetched, fresh.id, has.outfits.girl01.night1.file), 2)
  // Out again: the same closet.
  const again = JSON.parse((await fileIn(await packOf(there, fresh.id), PACK_MANIFEST)).toString('utf8'))
  assert.deepEqual(again.closet, manifest.closet)
})

test('a card with none of it packs as before; moods nobody has drawn still go', async t => {
  const ctx = await setup(t)
  const { call } = ctx
  const { id } = await dressedCard(ctx)
  assert.equal('closet' in JSON.parse((await fileIn(await packOf(ctx, id), PACK_MANIFEST)).toString('utf8')), false)
  const card = await ok(call('/api/cards/import', { method: 'POST', body: { filename: '空.png', data: writeCardPng(PNG, { ...CARD, data: { ...CARD.data, name: '空' } }).toString('base64') } }))
  await ok(call(`/api/cards/${card.id}/media`, { method: 'PUT', body: { roster: [{ id: 'girl01', name: '林小雨' }] } }))
  await ok(call(`/api/cards/${card.id}/closet/girl01/moods`, { method: 'POST', body: { name: '抱臂', kind: 'pose' } }))
  const there = await setup(t)
  const fresh = await importPack(there, await packOf(ctx, card.id))
  assert.equal((await ok(there.call(`/api/cards/${fresh.id}/sprites`))).closet.moods.girl01[0].name, '抱臂')
})

test('a pack over a card with a closet of its own: the same name is the same mood, a taken id gets a new one, no other picture is written over', async t => {
  const ctx = await setup(t)
  const { call, download, dataRoot } = ctx
  const { id, smirk, arms } = await closetCard(ctx)
  const zip = await packOf(ctx, id)
  const mine = await closetCard(ctx, '另一张')
  const put = (where, body) => ok(call(`${mine.at}/${where}`, { method: 'PUT', body }))
  await put(`sprites/girl01/expressions/${mine.smirk}`, { image: picUrl(33) })
  // 抱臂 renamed here, and the pack's 抱臂 given its id: another mood now. What the card has that the pack has not: a
  // mood, an outfit made here with a face in it, and the outfit new chats start in.
  await ok(call(`${mine.at}/closet/girl01/moods/${mine.arms}`, { method: 'PUT', body: { name: '叉腰' } }))
  const sulk = (await ok(call(`${mine.at}/closet/girl01/moods`, { method: 'POST', body: { name: '赌气', kind: 'face', image: picUrl(40) } }))).moodId
  const { outfitId } = await ok(call(`${mine.at}/closet/girl01/outfits`, { method: 'POST', body: { name: '嫁衣', image: picUrl(41) } }))
  await put(`sprites/girl01/outfits/${outfitId}/expressions/smile`, { image: picUrl(42) })
  await put('closet/girl01/start', { outfit: outfitId })
  const before = await ok(call(`${mine.at}/sprites`))
  const sulkFile = before.closet.own.girl01[sulk].file
  // The pack names its 立绘 and its 坏笑 as the files two other records of the card show, one in each letter case.
  const taken = { [`sprites/${sulkFile}`]: 0 }
  const clash = await repacked(zip, manifest => {
    manifest.closet = JSON.parse(JSON.stringify(manifest.closet).replaceAll(arms, mine.arms))
    manifest.sprites.girl01 = { file: sulkFile }
    manifest.closet.own.girl01[smirk] = { ...manifest.closet.own.girl01[smirk], file: before.closet.dressed.girl01[outfitId].smile.file.toUpperCase().replace('.PNG', '.png') }
  }, [{ name: Object.keys(taken)[0], data: pic(50) }, { name: `sprites/${before.closet.dressed.girl01[outfitId].smile.file.toUpperCase().replace('.PNG', '.png')}`, data: pic(51) }])

  await importPack(ctx, clash, mine.id)
  const after = await ok(call(`${mine.at}/sprites`))
  const { moods, own, dressed } = after.closet
  assert.deepEqual(moods.girl01.map(mood => mood.name), ['坏笑', '叉腰', '拔剑', '赌气', '抱臂'])
  const idOf = name => moods.girl01.find(mood => mood.name === name).id
  assert.equal(idOf('坏笑'), mine.smirk)
  assert.equal(idOf('叉腰'), mine.arms)
  assert.match(idOf('抱臂'), MOOD_ID)
  assert.equal(new Set(moods.girl01.map(mood => mood.id)).size, 5)
  const number = file => numberIn(download, mine.id, file)
  assert.equal(await number(own.girl01[mine.smirk].file), 51, 'the pack\'s picture, under the card\'s id')
  assert.equal(await number(dressed.girl01.night1[mine.smirk].file), 6)
  assert.equal(await number(own.girl01[idOf('抱臂')].file), 4)
  assert.equal(await number(own.girl01[mine.arms].file), 4, 'the card\'s own, its picture untouched')
  assert.equal(await number(after.sprites.girl01.file), 50)
  assert.equal(own.girl01[sulk].file, sulkFile)
  assert.equal(await number(sulkFile), 40)
  assert.equal(await number(after.outfits.girl01[outfitId].file), 41)
  assert.equal(await number(dressed.girl01[outfitId].smile.file), 42)
  const entry = (await ok(call(`${mine.at}/media`))).roster[0]
  assert.deepEqual(entry.wardrobe.map(item => item.name), ['夜行衣', '嫁衣'])
  assert.equal(entry.wearStart, outfitId)

  // A second time: nothing doubled.
  await importPack(ctx, clash, mine.id)
  assert.deepEqual((await ok(call(`${mine.at}/sprites`))).closet.moods.girl01.map(mood => mood.id), moods.girl01.map(mood => mood.id))

  // A pack from before there was any of this leaves the closet as it was, to the byte.
  const file = path.join(dataRoot, 'cards', mine.id, 'closet.json')
  const kept = await readFile(file, 'utf8')
  await importPack(ctx, await repacked(zip, manifest => delete manifest.closet), mine.id)
  assert.equal(await readFile(file, 'utf8'), kept)
})

test('a closet in a pack that is not as it should be: what cannot be used is passed over, and a card with none gets none', async t => {
  const ctx = await setup(t)
  const { call } = ctx
  const { id } = await dressedCard(ctx)
  const girl = (await ok(call(`/api/cards/${id}/media`))).roster[0].id
  const zip = await repacked(await packOf(ctx, id), manifest => {
    const [picture] = Object.values(manifest.sprites)
    manifest.closet = {
      moods: { [girl]: [{ id: 'xaaaaaaaaa', name: '坏笑' }, { id: '../../evil', name: '坏' }, { id: 'xbbbbbbbbb', name: '' }, null], ghost1: [{ id: 'xccccccccc', name: '没这个人' }] },
      own: { [girl]: { xaaaaaaaaa: { file: '../../../evil.png' }, xzzzzzzzzz: picture, smile: picture }, ghost1: { xccccccccc: picture } },
      dressed: { [girl]: { nosuch: { smile: picture } }, ghost1: 'no' },
    }
  })
  const there = await setup(t)
  for (const closet of ['nonsense', {}, { moods: 3, own: null, dressed: [] }]) {
    const none = await importPack(there, await repacked(await packOf(ctx, id), manifest => { manifest.closet = closet }))
    assert.equal(none.arrived.sprites, 2)
    await assert.rejects(access(path.join(there.dataRoot, 'cards', none.id, 'closet.json')))
  }
  const fresh = await importPack(there, zip)
  const { closet } = await ok(there.call(`/api/cards/${fresh.id}/sprites`))
  assert.deepEqual(closet, { moods: { [girl]: [{ id: 'xaaaaaaaaa', name: '坏笑', kind: 'face', tags: '' }] }, own: {}, dressed: {} })
})

test('取景 goes along in a pack; over a card, the pack\'s own comes first, else the player\'s stays', async t => {
  const ctx = await setup(t)
  const { call } = ctx
  const author = await closetCard(ctx)
  const framed = async (at, whole) => ok(call(`${at}/framing`, { method: 'PUT', body: { ids: ['girl01'], whole } }))
  const wholeOf = async id => (await ok(call(`/api/cards/${id}/media`))).roster[0].whole
  const silent = await packOf(ctx, author.id)
  await framed(author.at, true)
  const says = await packOf(ctx, author.id)
  assert.equal(await wholeOf((await importPack(ctx, says)).id), true)
  const mine = await closetCard(ctx, '另一张')
  await framed(mine.at, false)
  await importPack(ctx, silent, mine.id)
  assert.equal(await wholeOf(mine.id), false)
  await importPack(ctx, says, mine.id)
  assert.equal(await wholeOf(mine.id), true)
})

test('over a card whose 衣柜 is full, the pack\'s outfits come first', async t => {
  const ctx = await setup(t)
  const { call } = ctx
  const { id } = await closetCard(ctx)
  const zip = await packOf(ctx, id)
  const mine = await closetCard(ctx, '另一张')
  const wardrobe = Array.from({ length: WARDROBE_MAX }, (_, i) => ({ id: `made${i}`, name: `第${i}套`, tags: 'dress' }))
  await ok(call(`${mine.at}/media`, { method: 'PUT', body: { roster: [{ id: 'girl01', name: '林小雨', wardrobe }] } }))
  await importPack(ctx, zip, mine.id)
  const names = (await ok(call(`${mine.at}/media`))).roster[0].wardrobe.map(item => item.name)
  assert.equal(names.length, WARDROBE_MAX)
  assert.deepEqual(names.slice(0, 2), ['夜行衣', '第0套'])
})

test('a pack\'s outfit of a name the player gave one of their own: theirs stays, pictures, faces and all, under the next free name', async t => {
  const ctx = await setup(t)
  const { call, download, dataRoot } = ctx
  const author = await closetCard(ctx)
  const swim = (await ok(call(`${author.at}/closet/girl01/outfits`, { method: 'POST', body: { name: '泳装', image: picUrl(60) } }))).outfitId
  await ok(call(`${author.at}/closet/girl01/outfits/night1`, { method: 'PUT', body: { name: '黑衣' } }))
  const zip = await packOf(ctx, author.id)
  const mine = await closetCard(ctx, '另一张')
  const own = (await ok(call(`${mine.at}/closet/girl01/outfits`, { method: 'POST', body: { name: '泳装', image: picUrl(61) } }))).outfitId
  await ok(call(`${mine.at}/sprites/girl01/outfits/${own}/expressions/smile`, { method: 'PUT', body: { image: picUrl(62) } }))
  await ok(call(`${mine.at}/closet/girl01/start`, { method: 'PUT', body: { outfit: own } }))
  // Twice: no second copy.
  for (let i = 0; i < 2; i++) {
    await importPack(ctx, zip, mine.id)
    // The next change of the cast lets go of the pictures of what is gone.
    const { roster } = await ok(call(`${mine.at}/media`))
    await ok(call(`${mine.at}/media`, { method: 'PUT', body: { roster } }))
    assert.deepEqual(roster[0].wardrobe.map(item => [item.id, item.name]), [['night1', '黑衣'], [swim, '泳装'], [own, '泳装 2']])
    assert.equal(roster[0].wearStart, own)
    assert.deepEqual(roster[0].wardrobe[0].was, ['夜行衣'], 'one the author renamed is still found by the old name')
    const view = await ok(call(`${mine.at}/sprites`))
    assert.equal(await numberIn(download, mine.id, view.outfits.girl01[own].file), 61)
    assert.equal(await numberIn(download, mine.id, view.outfits.girl01[swim].file), 60)
    assert.equal(await numberIn(download, mine.id, view.closet.dressed.girl01[own].smile.file), 62)
    await access(path.join(dataRoot, 'cards', mine.id, 'sprites', view.outfits.girl01[own].file))
  }
})
