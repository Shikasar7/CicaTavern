import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { FACE_NAMES, assetIndexOf, frameAssets } from '../web/shared/frame-assets.js'
import { FRAME_ASSETS_SOURCE, frameShim } from '../web/compat.js'
import { matchScene, normalizePlace } from '../web/shared/vn.js'

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='

const INDEX = assetIndexOf({
  roster: [
    { id: 'r1', name: '沈青禾', aliases: '青禾，禾儿', wardrobe: [{ id: 'w1', name: '夜行衣' }, { id: 'w2', name: '嫁衣' }] },
    { id: 'r2', name: '陆衡', aliases: '' },
    { id: 'r3', name: '我', aliases: '', player: true },
  ],
  sprites: { r1: { file: 'r1-aaaaaa.png' }, r3: { file: 'r3-cccccc.png' } },
  expressions: { r1: { smile: { file: 'r1-smile-bbbbbb.png' } } },
  outfits: { r1: { w1: { file: 'r1-w1-dddddd.png' } } },
  scenes: [{ id: 's1', name: '旧城茶馆二楼', aliases: ['茶楼'], file: 's1-eeeeee.webp' }, { id: 's2', name: '无图之地', aliases: [], file: '' }],
  groups: [{ id: 'g1', name: '雨夜初遇', aliases: ['初遇'], note: '第一次见面', pictures: [{ file: 'g1-111111.png' }, { file: 'g1-222222.png' }] }, { id: 'g2', name: '空组', pictures: [] }],
})
const WHERE = { origin: 'http://192.168.1.5:8791', cardId: 'card1', key: 'f'.repeat(32), avatar: 'http://192.168.1.5:8791/api/cards/card1/avatar?fk=x' }
const at = file => `http://192.168.1.5:8791/api/${file}?fk=${'f'.repeat(32)}`

function check({ assetUrl, assetIndex }) {
  assert.equal(assetUrl({ sprite: '沈青禾' }), at('sprites/card1/r1-aaaaaa.png'))
  assert.equal(assetUrl({ sprite: '禾儿' }), at('sprites/card1/r1-aaaaaa.png'), 'an alias')
  assert.equal(assetUrl({ sprite: 'r1' }), at('sprites/card1/r1-aaaaaa.png'), 'the 名册 id')
  assert.equal(assetUrl({ sprite: '青禾', expression: '微笑' }), at('sprites/card1/r1-smile-bbbbbb.png'), 'an expression in its Chinese word')
  assert.equal(assetUrl({ sprite: '青禾', expression: 'joy' }), at('sprites/card1/r1-aaaaaa.png'), 'joy is 开心, not drawn: the 立绘')
  assert.equal(assetUrl({ sprite: '青禾', expression: 'smile', outfit: '夜行衣' }), at('sprites/card1/r1-w1-dddddd.png'), 'an outfit first, as the visual novel shows it')
  const renamed = frameAssets(assetIndexOf({ roster: [{ id: 'r1', name: '青禾', wardrobe: [{ id: 'w1', name: '夜行服', was: ['夜行衣'] }] }], sprites: { r1: { file: 'r1-aaaaaa.png' } }, outfits: { r1: { w1: { file: 'r1-w1-dddddd.png' } } } }), WHERE, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES })
  assert.match(renamed.assetUrl({ sprite: '青禾', outfit: '夜行衣' }), /r1-w1-dddddd/, 'renamed since: by its old name too')
  assert.equal(assetUrl({ sprite: '青禾', outfit: '嫁衣' }), at('sprites/card1/r1-aaaaaa.png'), 'an outfit not drawn: the 立绘')
  assert.equal(assetUrl({ sprite: '陆衡' }), '', 'someone with no picture')
  assert.equal(assetUrl({ sprite: '无名氏' }), '')
  assert.equal(assetUrl({ sprite: '{{user}}' }), at('sprites/card1/r3-cccccc.png'), 'the player')
  assert.equal(assetUrl({ scene: '茶馆二楼' }), at('scenes/card1/s1-eeeeee.webp'), 'a place matched as the visual novel matches it')
  assert.equal(assetUrl({ scene: '茶楼' }), at('scenes/card1/s1-eeeeee.webp'))
  assert.equal(assetUrl({ scene: '无图之地' }), '', 'a scene with no picture is not listed')
  assert.equal(assetUrl({ cg: '初遇' }), at('cgs/card1/g1-111111.png'))
  assert.equal(assetUrl({ cg: '雨夜初遇', index: 1 }), at('cgs/card1/g1-222222.png'))
  assert.equal(assetUrl({ cg: '雨夜初遇', index: 2 }), '')
  assert.equal(assetUrl({ cg: '空组' }), '')
  assert.equal(assetUrl({ avatar: true }), WHERE.avatar)
  assert.equal(assetUrl('青禾'), at('sprites/card1/r1-aaaaaa.png'), 'a bare name: a character first')
  assert.equal(assetUrl('茶楼'), at('scenes/card1/s1-eeeeee.webp'), 'else a scene')
  assert.equal(assetUrl(null), '')
  const all = assetIndex()
  assert.deepEqual(all.characters.map(item => item.name), ['沈青禾', '陆衡', '我'])
  assert.equal(all.characters[0].expressions.smile, at('sprites/card1/r1-smile-bbbbbb.png'))
  assert.deepEqual(all.characters[0].outfits, [{ id: 'w1', name: '夜行衣', url: at('sprites/card1/r1-w1-dddddd.png') }])
  assert.equal(all.characters[1].sprite, '')
  assert.equal(all.characters[2].player, true)
  assert.deepEqual(all.scenes, [{ id: 's1', name: '旧城茶馆二楼', aliases: ['茶楼'], url: at('scenes/card1/s1-eeeeee.webp') }])
  assert.deepEqual(all.cgs[0].pictures, [at('cgs/card1/g1-111111.png'), at('cgs/card1/g1-222222.png')])
  assert.equal(all.avatar, WHERE.avatar)
}

test('CicaTavern.assetUrl finds a card\'s 立绘, 表情, 衣柜, 场景 and CG by name, each address with the frame key', () => {
  check(frameAssets(INDEX, WHERE, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES }))
})

test('the frame\'s copy needs nothing from the page: built from its own text, it answers the same', () => {
  // eslint-disable-next-line no-new-func
  const make = new Function(`return ${FRAME_ASSETS_SOURCE}`)()
  check(make(INDEX, WHERE))
  assert.equal(make(null, WHERE).assetUrl({ sprite: '青禾' }), '', 'an older server sends no index')
  assert.deepEqual(make(null, WHERE).assetIndex().characters, [])
  const shim = frameShim({ frame: 'f1', messageId: 0, cardId: 'card1', assets: { ...INDEX, key: 'k' } })
  assert.ok(shim.includes('function normalizePlace') && shim.includes('function matchScene'), 'the frame gets the matching it uses')
  assert.equal((shim.match(/<\/script/gi) ?? []).length, 1, 'nothing in it ends the tag early')
})

// 换装间 (plans/85): moods of the player's own and an outfit's faces, in the card's own style and another.
const CLOSET = assetIndexOf({
  roster: [{ id: 'r1', name: '沈青禾', wardrobe: [{ id: 'w1', name: '夜行衣' }, { id: 'w2', name: '嫁衣' }] }, { id: 'r2', name: '陆衡' }],
  sprites: { r1: { file: 'base.png' }, r2: { file: 'lu.png' } },
  expressions: { r1: { smile: { file: 'smile.png' }, sad: { file: 'sad.png' } } },
  outfits: { r1: { w1: { file: 'w1.png' }, w2: { file: 'w2.png' } } },
  closet: {
    moods: { r1: [{ id: 'xaaaaaaaaa', name: '坏笑', kind: 'face', tags: '' }, { id: 'xbbbbbbbbb', name: '抱臂', kind: 'pose', tags: '' }, { id: 'xccccccccc', name: '拔剑', kind: 'pose', tags: '' }] },
    own: { r1: { xaaaaaaaaa: { file: 'smirk.png', styles: { aurora: { file: 'smirk-aurora.png' } } } } },
    dressed: { r1: { w1: { smile: { file: 'w1-smile.png' }, xbbbbbbbbb: { file: 'w1-arms.png', styles: { aurora: { file: 'w1-arms-aurora.png' } } } } } },
  },
  art: { var: '', styles: [{ id: 'ink', name: '水墨' }, { id: 'aurora', name: '极光' }] },
})

test('a 表情 or 动作 of the player\'s own is asked for by its name, and an outfit shows its own faces', () => {
  // eslint-disable-next-line no-new-func
  const inFrame = new Function(`return ${FRAME_ASSETS_SOURCE}`)()
  for (const make of [index => frameAssets(index, WHERE, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES }), index => inFrame(index, WHERE)]) {
    const { assetUrl, assetIndex } = make(CLOSET)
    const sprite = (expression, outfit) => assetUrl({ sprite: '沈青禾', expression, ...(outfit ? { outfit } : {}) }).split('/').pop().split('?')[0]
    assert.equal(sprite('坏笑'), 'smirk.png')
    assert.equal(sprite(' 坏 笑'), 'smirk.png', 'spaces aside')
    assert.equal(sprite('xaaaaaaaaa'), 'smirk.png', 'by its id')
    assert.equal(sprite('抱臂'), 'base.png', 'only drawn in the outfit')
    assert.equal(sprite('拔剑'), 'base.png', 'not drawn at all')
    assert.equal(sprite('微笑'), 'smile.png')
    assert.equal(sprite('抱臂', '夜行衣'), 'w1-arms.png')
    assert.equal(sprite('微笑', '夜行衣'), 'w1-smile.png')
    assert.equal(sprite('坏笑', '夜行衣'), 'w1-smile.png', 'the nearest face that outfit has, as on the stage')
    assert.equal(sprite('难过', '夜行衣'), 'w1.png', 'never back to the usual clothes')
    assert.equal(sprite('微笑', '嫁衣'), 'w2.png')
    assert.equal(assetUrl({ sprite: '陆衡', expression: '坏笑' }), at('sprites/card1/lu.png'), 'someone else\'s')
    const [shen, lu] = assetIndex().characters
    assert.deepEqual(shen.moods, [{ id: 'xaaaaaaaaa', name: '坏笑', kind: 'face', url: at('sprites/card1/smirk.png') }])
    assert.deepEqual(Object.keys(shen.expressions), ['smile', 'sad'], 'the app\'s own, as before')
    assert.deepEqual(shen.outfits, [
      { id: 'w1', name: '夜行衣', url: at('sprites/card1/w1.png'), expressions: { smile: at('sprites/card1/w1-smile.png') }, moods: [{ id: 'xbbbbbbbbb', name: '抱臂', kind: 'pose', url: at('sprites/card1/w1-arms.png') }] },
      { id: 'w2', name: '嫁衣', url: at('sprites/card1/w2.png') },
    ])
    assert.equal('moods' in lu, false)
  }
  const aurora = frameAssets(CLOSET, { ...WHERE, style: { base: 'aurora' } }, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES })
  assert.equal(aurora.assetUrl({ sprite: '沈青禾', expression: '坏笑' }), at('sprites/card1/smirk-aurora.png'))
  assert.equal(aurora.assetUrl({ sprite: '沈青禾', expression: '抱臂', outfit: '夜行衣' }), at('sprites/card1/w1-arms-aurora.png'))
  assert.equal(aurora.assetUrl({ sprite: '沈青禾', expression: '微笑', outfit: '夜行衣' }), at('sprites/card1/w1-smile.png'), 'none in this style: the card\'s own')
  // A card with none of it is told of as before.
  assert.deepEqual(assetIndexOf({ roster: [{ id: 'r1', name: '沈青禾' }], sprites: { r1: { file: 'a.png' } }, closet: { moods: {}, own: {}, dressed: {} } }).characters, [{ id: 'r1', name: '沈青禾', aliases: [], sprite: 'a.png' }])
})

test('a card frame opens its own card\'s 立绘, 场景 and CG with its key, without a cookie, and nothing else with it', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-frame-assets-'))
  const key = 'k'.repeat(32)
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', accessToken: key })
  const server = await app.listen({ port: 0, listen: 'lan', host: '127.0.0.1' })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const signedIn = { cookie: `tavern_key=${key}`, 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (method, url, body) => {
    const res = await fetch(`${base}${url}`, { method, headers: signedIn, ...(body ? { body: JSON.stringify(body) } : {}) })
    assert.equal(res.status, 200, `${method} ${url}: ${await res.clone().text()}`)
    return res.json()
  }
  const importCard = name => call('POST', '/api/cards/import', { filename: `${name}.json`, data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name, first_mes: '你好。' } })).toString('base64') })
  const card = await importCard('青禾')
  const other = await importCard('阿砚')
  for (const id of [card.id, other.id]) {
    const saved = await app.store.getCard(id)
    saved.media = { ...saved.media, roster: [{ id: 'qh', name: '沈青禾', aliases: '青禾', wardrobe: [{ id: 'yx', name: '夜行衣' }] }] }
    await app.store.saveCard(saved)
    await call('PUT', `/api/cards/${id}/sprites/qh`, { image: PNG })
    await call('PUT', `/api/cards/${id}/sprites/qh/expressions/smile`, { image: PNG })
    await call('PUT', `/api/cards/${id}/sprites/qh/outfits/yx`, { image: PNG })
    await call('POST', `/api/cards/${id}/scenes`, { name: '茶馆', image: PNG })
    const group = (await call('POST', `/api/cards/${id}/cgs`, { name: '初遇' })).groups.at(-1)
    await call('POST', `/api/cards/${id}/cgs/${group.id}/pictures`, { image: PNG })
  }
  const chat = await call('POST', '/api/chats', { cardId: card.id })
  const info = await call('GET', `/api/chats/${chat.id}/frame-info`)
  const otherChat = await call('POST', '/api/chats', { cardId: other.id })
  const otherInfo = await call('GET', `/api/chats/${otherChat.id}/frame-info`)

  const own = frameAssets(info.assets, { origin: base, cardId: card.id, key: info.avatarKey, avatar: '' }, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES })
  const urls = [own.assetUrl({ sprite: '青禾' }), own.assetUrl({ sprite: '青禾', expression: 'smile' }), own.assetUrl({ sprite: '青禾', outfit: '夜行衣' }), own.assetUrl({ scene: '茶馆' }), own.assetUrl({ cg: '初遇' })]
  assert.equal(new Set(urls).size, 5, `five pictures: ${urls.join(' ')}`)
  for (const url of urls) {
    const res = await fetch(url)
    assert.equal(res.status, 200, url)
    assert.match(res.headers.get('content-type'), /^image\//)
    assert.equal(res.headers.get('access-control-allow-origin'), '*', `a texture of its own frame: ${url}`)
    assert.equal((await fetch(url.replace(/\?fk=.*/, ''))).status, 401, `no key, no cookie: ${url}`)
    assert.equal((await fetch(url.replace(/fk=\w+/, `fk=${otherInfo.avatarKey}`))).status, 401, `another card's key: ${url}`)
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 401, 'only to read')
  }
  // This card's key on the other card's pictures.
  const theirs = frameAssets(otherInfo.assets, { origin: base, cardId: other.id, key: info.avatarKey, avatar: '' }, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES })
  for (const url of [theirs.assetUrl({ sprite: '青禾' }), theirs.assetUrl({ scene: '茶馆' }), theirs.assetUrl({ cg: '初遇' })]) assert.equal((await fetch(url)).status, 401, url)
  // To the page itself nothing changes, nor does a key open the card's whole file to be read.
  const signed = { headers: { 'x-agent-tavern-key': await app.store.ensureAccessToken() } }
  for (const url of [urls[0].replace(/\?fk=.*/, ''), urls[0].replace(/fk=\w+/, `fk=${otherInfo.avatarKey}`), `${base}/api/cards/${card.id}/avatar?whole&fk=${info.avatarKey}`]) {
    assert.equal((await fetch(url, signed)).headers.get('access-control-allow-origin'), null, url)
  }
  // Nothing but the pictures: not the lists, not the card.
  for (const url of [`/api/cards/${card.id}/sprites`, `/api/cards/${card.id}/scenes`, `/api/cards/${card.id}/cgs`, `/api/cards/${card.id}`, `/api/chats/${chat.id}/frame-info`]) {
    assert.equal((await fetch(`${base}${url}?fk=${info.avatarKey}`)).status, 401, url)
  }
})

test('卡片界面代码: a card\'s @frame-ui entries come to its frames as one script by address, with its key and nothing else', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-frame-ui-'))
  const key = 'k'.repeat(32)
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', accessToken: key })
  const server = await app.listen({ port: 0, listen: 'lan', host: '127.0.0.1' })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const signedIn = { cookie: `tavern_key=${key}`, 'content-type': 'application/json', 'x-agent-tavern': '1' }
  const call = async (method, url, body) => {
    const res = await fetch(`${base}${url}`, { method, headers: signedIn, ...(body ? { body: JSON.stringify(body) } : {}) })
    assert.equal(res.status, 200, `${method} ${url}: ${await res.clone().text()}`)
    return res.json()
  }
  const importCard = name => call('POST', '/api/cards/import', { filename: `${name}.json`, data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name, first_mes: '你好。' } })).toString('base64') })
  const card = await importCard('红尘')
  const plain = await importCard('素卡')
  const entry = (comment, content, extra = {}) => ({ uid: comment, comment, content, keys: [], enabled: false, constant: false, ...extra })
  const saved = await app.store.getCard(card.id)
  saved.book = { id: 'b1', name: '红尘', entries: [entry('世界观', '江湖'), entry('@frame-ui', 'window.UI = Vue.createApp'), entry('@frame-ui.css', 'document.head.append(1)'), entry('@frame-ui-empty', '  ')] }
  await app.store.saveCard(saved)

  const chat = await call('POST', '/api/chats', { cardId: card.id })
  const info = await call('GET', `/api/chats/${chat.id}/frame-info`)
  assert.match(info.frameUi.v, /^[0-9a-f]{16}$/)
  assert.deepEqual(info.frameUi.libs, ['vue'], 'what the code uses, which the page cannot see before the frame loads it')
  const plainChat = await call('POST', '/api/chats', { cardId: plain.id })
  const plainInfo = await call('GET', `/api/chats/${plainChat.id}/frame-info`)
  assert.equal(plainInfo.frameUi, null, 'a card with none')

  const src = `${base}/api/cards/${card.id}/frame-ui.js?fk=${info.avatarKey}&v=${info.frameUi.v}`
  const res = await fetch(src, { headers: { origin: 'null' } })
  assert.equal(res.status, 200)
  assert.match(res.headers.get('content-type'), /^text\/javascript/)
  assert.match(res.headers.get('cache-control'), /immutable/)
  assert.equal(res.headers.get('access-control-allow-origin'), '*', 'its errors readable in the frame')
  assert.equal(await res.text(), 'window.UI = Vue.createApp\n;\ndocument.head.append(1)', 'the @frame-ui entries in order, nothing else')
  assert.equal((await fetch(src.replace(/&v=\w+/, '&v=old'))).headers.get('cache-control'), 'no-cache', 'an old version\'s address is not kept')
  assert.equal((await fetch(src.replace(/\?.*/, ''))).status, 401, 'no key')
  assert.equal((await fetch(src.replace(/fk=\w+/, `fk=${plainInfo.avatarKey}`))).status, 401, 'another card\'s key')
  assert.equal((await fetch(`${base}/api/cards/${plain.id}/frame-ui.js?fk=${plainInfo.avatarKey}`)).status, 404)

  // Changed: another version, another address.
  saved.book.entries[1].content = 'window.UI = 2'
  await app.store.saveCard(saved)
  const after = await call('GET', `/api/chats/${chat.id}/frame-info`)
  assert.notEqual(after.frameUi.v, info.frameUi.v)
  assert.deepEqual(after.frameUi.libs, [])
})

test('the code a frame loads brings the libraries it uses, though the frame\'s own HTML names none', async () => {
  const { libraryTags } = await import('../web/compat.js')
  assert.equal(libraryTags('<div><!-- @frame-ui --></div>'), '')
  const tags = libraryTags('<div><!-- @frame-ui --></div>', false, ['vue', 'jquery'])
  assert.match(tags, /vue\.global/)
  assert.match(tags, /jquery\.min/)
  assert.doesNotMatch(libraryTags('<div></div>', false, ['vue']), /jquery|lodash|tailwind/)
})
