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
    assert.equal((await fetch(url.replace(/\?fk=.*/, ''))).status, 401, `no key, no cookie: ${url}`)
    assert.equal((await fetch(url.replace(/fk=\w+/, `fk=${otherInfo.avatarKey}`))).status, 401, `another card's key: ${url}`)
    assert.equal((await fetch(url, { method: 'HEAD' })).status, 401, 'only to read')
  }
  // This card's key on the other card's pictures.
  const theirs = frameAssets(otherInfo.assets, { origin: base, cardId: other.id, key: info.avatarKey, avatar: '' }, { normalize: normalizePlace, match: matchScene, faces: FACE_NAMES })
  for (const url of [theirs.assetUrl({ sprite: '青禾' }), theirs.assetUrl({ scene: '茶馆' }), theirs.assetUrl({ cg: '初遇' })]) assert.equal((await fetch(url)).status, 401, url)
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
