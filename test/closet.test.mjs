// 换装间 (plans/85), the server's part: the 表情 and 动作 a player adds, each outfit's own faces and the 衣柜 changed one
// outfit at a time. closet.json beside sprites.json, which never says a word of it; every route, what it refuses, and what
// each picture is asked for (against a local image API); the card's styles, 立绘微动, 抽图历史, a newer version of the card,
// and what new chats start in.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanMedia, createMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createScenes } from '../server/scenes.mjs'
import { createStore } from '../server/store.mjs'
import { MOODS_MAX, MOOD_ID, WARDROBE_MAX } from '../web/shared/closet.js'
import { dialogueFormatText } from '../web/shared/stage.js'

const HEAD = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex')
/** A picture of its own, told apart by its last bytes. */
const png = n => Buffer.concat([HEAD, Buffer.from([n & 255, n >> 8])])
const url = n => `data:image/png;base64,${png(n).toString('base64')}`

const ROSTER = [
  { id: 'nian01', name: '念念', looks: 'long black hair', outfit: 'grey cardigan, white shirt, loafers', wardrobe: [{ id: 'sleep1', name: '睡衣', tags: 'blue pajamas', when: '睡前' }, { id: 'dress1', name: '礼服', tags: '' }] },
  { id: 'zhou01', name: '老周', kind: 'boy', looks: 'grey beard', outfit: 'work clothes' },
  { id: 'player', name: '主角', player: true, kind: 'boy', looks: 'short hair' },
]
const ART = { var: '', styles: [{ id: 'ink', name: '水墨' }, { id: 'aurora', name: '极光' }] }

/** An image API drawing pictures 1000, 1001, …, and a helper that answers `fake.say` (words, or the request → words). */
async function fakeModels(t) {
  const fake = { asked: [], drawn: [], say: 'smirk, raised eyebrow', count: 1000, onDraw: null }
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const json = raw ? JSON.parse(raw) : null
    res.writeHead(200, { 'content-type': 'application/json' })
    if (req.url === '/v1/chat/completions') {
      const said = json.messages.map(message => message.content).join('\n')
      fake.asked.push(said)
      return res.end(JSON.stringify({ model: 'helper', choices: [{ message: { content: typeof fake.say === 'function' ? fake.say(said) : fake.say } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }))
    }
    fake.drawn.push({ url: req.url, prompt: json.prompt, image: json.image?.url ?? '' })
    await fake.onDraw?.()
    const picture = png(fake.count++).toString('base64')
    res.end(JSON.stringify(req.url.startsWith('/sdapi') ? { images: [picture] } : { data: [{ b64_json: picture }] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  fake.base = `http://127.0.0.1:${server.address().port}`
  return fake
}

async function tavern(t, { helper = true, roster = ROSTER, ...settings } = {}) {
  const fake = await fakeModels(t)
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-closet-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `${fake.base}/v1`, apiKey: 'sk-closet', models: ['helper'] })
  await app.store.saveProviders([provider])
  const use = more => app.store.saveSettings({ media: cleanMedia({ ...(helper ? { helperModel: `${provider.id}/helper` } : {}), imageProvider: provider.id, imageModel: 'img', sdUrl: fake.base, ...settings, ...more }) })
  await use()
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const importCard = async name => (await call('/api/cards/import', { method: 'POST', body: { filename: 'card.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name, description: '茶馆的女儿', first_mes: '欢迎光临。', alternate_greetings: ['【换装|念念|睡衣】她打着哈欠。'] } })).toString('base64') } })).body
  const { id } = await importCard('雨宿 v1')
  await call(`/api/cards/${id}/media`, { method: 'PUT', body: { roster } })
  const at = (...parts) => path.join(dataRoot, 'cards', id, ...parts)
  const json = async name => JSON.parse(await readFile(at(name), 'utf8').catch(() => 'null'))
  const files = async folder => (await readdir(at(folder)).catch(() => [])).sort()
  const bytes = async file => (await readFile(at('sprites', file)).catch(() => null))?.toString('hex') ?? null
  const mood = async (body, entry = 'nian01') => (await call(`/api/cards/${id}/closet/${entry}/moods`, { method: 'POST', body })).body
  return { fake, app, use, call, importCard, id, at, json, files, bytes, mood, card: `/api/cards/${id}`, sprites: `/api/cards/${id}/sprites/nian01`, closet: `/api/cards/${id}/closet/nian01` }
}

test('moods: added with a picture or none, given to others, changed, put in order, and gone with every picture of theirs', async t => {
  const { call, card, closet, sprites, mood, json, files, bytes } = await tavern(t)
  const spritesBefore = await json('sprites.json')
  const added = await mood({ name: ' 坏笑 ', kind: 'face', tags: 'smirk', image: url(1), to: ['zhou01', 'zhou01', 'nobody', 'nian01'] })
  assert.match(added.moodId, MOOD_ID)
  assert.deepEqual(added.closet.moods.nian01, [{ id: added.moodId, name: '坏笑', kind: 'face', tags: 'smirk' }])
  const own = added.closet.own.nian01[added.moodId]
  assert.equal(own.source, 'upload')
  assert.equal(await bytes(own.file), png(1).toString('hex'))
  // The other one has the same, under an id of its own and with no picture.
  assert.deepEqual(added.closet.moods.zhou01.map(item => [item.name, item.kind, item.tags]), [['坏笑', 'face', 'smirk']])
  assert.notEqual(added.closet.moods.zhou01[0].id, added.moodId)
  assert.equal(added.closet.own.zhou01, undefined)
  assert.deepEqual(added.expressions, {}, 'the app\'s own stay apart')
  assert.deepEqual(await json('sprites.json'), spritesBefore, 'sprites.json is not told')
  assert.deepEqual((await json('closet.json')).own.nian01[added.moodId].file, own.file)

  const arms = await mood({ name: '抱臂', kind: 'pose', to: ['zhou01'] })
  assert.deepEqual(arms.closet.moods.zhou01.map(item => item.name), ['坏笑', '抱臂'])
  for (const [body, says] of [[{ name: '坏 笑' }, /已经有/], [{ name: '微笑' }, /自带的表情/], [{ name: ' 【】 ' }, /先起个名字/], [{}, /先起个名字/], [{ name: '拔剑', image: 'data:image/png;base64,PHN2Zy8+' }, /PNG/]]) {
    const refused = await call(`${closet}/moods`, { method: 'POST', body })
    assert.equal(refused.status, 400)
    assert.match(refused.body.error, says)
  }
  assert.equal((await call(`${card}/closet/nobody/moods`, { method: 'POST', body: { name: '坏笑' } })).status, 404)
  assert.equal((await files('sprites')).length, 1, 'a refused one leaves no picture behind')

  let view = (await call(`${closet}/moods/${arms.moodId}`, { method: 'PUT', body: { name: '抱着手臂', tags: ' crossed arms ' } })).body
  assert.deepEqual(view.closet.moods.nian01[1], { id: arms.moodId, name: '抱着手臂', kind: 'pose', tags: 'crossed arms' })
  assert.equal((await call(`${closet}/moods/${arms.moodId}`, { method: 'PUT', body: { name: '坏笑' } })).status, 400)
  assert.equal((await call(`${closet}/moods/${arms.moodId}`, { method: 'PUT', body: { name: '抱着手臂', kind: 'face' } })).body.closet.moods.nian01[1].kind, 'face', 'its own name again is no other\'s')
  assert.equal((await call(`${closet}/moods/xaaaaaaaaa`, { method: 'PUT', body: { name: '谁' } })).status, 404)

  view = (await call(`${closet}/order`, { method: 'PUT', body: { moods: [arms.moodId] } })).body
  assert.deepEqual(view.closet.moods.nian01.map(item => item.id), [arms.moodId, added.moodId])
  assert.deepEqual(view.roster.map(entry => entry.id), ROSTER.map(entry => entry.id))

  // Its pictures in the usual clothes and in an outfit, and the old one of it, go with it; what else there is stays.
  await call(`${sprites}/outfits/sleep1`, { method: 'PUT', body: { image: url(2) } })
  await call(`${sprites}/outfits/sleep1/expressions/${added.moodId}`, { method: 'PUT', body: { image: url(3) } })
  await call(`${sprites}/outfits/sleep1/expressions/smile`, { method: 'PUT', body: { image: url(4) } })
  await call(`${sprites}/expressions/${added.moodId}`, { method: 'PUT', body: { image: url(5) } })
  assert.deepEqual(Object.keys((await call(`${card}/history`)).body.slots), [`face:nian01:${added.moodId}`])
  view = (await call(`${closet}/moods/${added.moodId}`, { method: 'DELETE' })).body
  assert.deepEqual(view.closet.moods.nian01.map(item => item.id), [arms.moodId])
  assert.equal(view.closet.own.nian01, undefined)
  assert.deepEqual(Object.keys(view.closet.dressed.nian01.sleep1), ['smile'])
  assert.deepEqual(await files('sprites'), [view.outfits.nian01.sleep1.file, view.closet.dressed.nian01.sleep1.smile.file].sort())
  assert.deepEqual((await call(`${card}/history`)).body.slots, {})
  assert.equal((await call(`${closet}/moods/${added.moodId}`, { method: 'DELETE' })).status, 404)

  for (let i = 0; i < MOODS_MAX - 1; i++) assert.equal((await call(`${closet}/moods`, { method: 'POST', body: { name: `第${i}个` } })).status, 200)
  assert.match((await call(`${closet}/moods`, { method: 'POST', body: { name: '多出来的' } })).body.error, new RegExp(String(MOODS_MAX)))
})

test('closet.json stays whole when an app before 4.0.0 writes sprites.json again, and goes when it is empty', async t => {
  const { call, card, closet, sprites, mood, json, at, files } = await tavern(t)
  const { moodId } = await mood({ name: '坏笑', tags: 'smirk', image: url(1) })
  await call(sprites, { method: 'PUT', body: { image: url(2) } })
  await call(`${sprites}/outfits/sleep1`, { method: 'PUT', body: { image: url(3) } })
  await call(`${sprites}/outfits/sleep1/expressions/angry`, { method: 'PUT', body: { image: url(4) } })
  const kept = await json('closet.json')
  assert.deepEqual(Object.keys(await json('sprites.json')), ['sprites', 'expressions', 'outfits'])
  // What 3.2.2 does to change any picture: reads its three lists, writes them again.
  const { sprites: own, expressions, outfits } = await json('sprites.json')
  await writeFile(at('sprites.json'), JSON.stringify({ sprites: own, expressions, outfits }))
  assert.deepEqual(await json('closet.json'), kept)
  const view = (await call(`${card}/sprites`)).body
  assert.deepEqual([Object.keys(view.closet.own.nian01), Object.keys(view.closet.dressed.nian01.sleep1)], [[moodId], ['angry']])
  // A change of the 立绘 here does not write it either.
  const text = await readFile(at('closet.json'), 'utf8')
  await call(`${sprites}/expressions/smile`, { method: 'PUT', body: { image: url(5) } })
  assert.equal(await readFile(at('closet.json'), 'utf8'), text)

  // One file two records show (a pack may do that): still there when the one in sprites.json lets go of it.
  const shared = view.closet.own.nian01[moodId].file
  const withShared = await json('sprites.json')
  withShared.expressions.nian01.sad = { file: shared }
  await writeFile(at('sprites.json'), JSON.stringify(withShared))
  await call(`${sprites}/expressions/sad`, { method: 'DELETE' })
  assert.ok((await files('sprites')).includes(shared))

  await call(`${closet}/moods/${moodId}`, { method: 'DELETE' })
  await call(`${sprites}/outfits/sleep1/expressions/angry`, { method: 'DELETE' })
  assert.equal(await json('closet.json'), null)
})

test('a change that fails half-way loses neither file, nor a picture', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-closet-half-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ name: '念念' })
  card.media = { roster: ROSTER }
  await store.saveCard(card)
  const scenes = createScenes(store, { media: {} })
  await scenes.setOutfit(card.id, 'nian01', 'sleep1', url(1))
  await scenes.setDressed(card.id, 'nian01', 'sleep1', 'smile', url(2))
  const { moodId } = await scenes.addMood(card.id, 'nian01', { name: '坏笑', image: url(3) })
  const folder = path.join(root, 'cards', card.id)
  const all = async () => [await readFile(path.join(folder, 'sprites.json'), 'utf8'), await readFile(path.join(folder, 'closet.json'), 'utf8'), (await readdir(path.join(folder, 'sprites'))).sort()]
  const before = await all()
  // Another style with none of the card's own to hang it on, once the picture is written.
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, 'art-styles.json'), JSON.stringify(ART))
  await assert.rejects(scenes.setDressed(card.id, 'nian01', 'sleep1', 'angry', url(4), 'aurora'), /默认画风/)
  await assert.rejects(scenes.addMood(card.id, 'nian01', { name: '坏笑', image: url(4) }), /已经有/)
  assert.deepEqual(await all(), before)
  // closet.json that cannot be read for the moment is not taken for an empty one and written over.
  await rm(path.join(folder, 'closet.json'))
  await mkdir(path.join(folder, 'closet.json'))
  await assert.rejects(scenes.addMood(card.id, 'nian01', { name: '抱臂' }))
  await assert.rejects(scenes.removeOutfit(card.id, 'nian01', 'sleep1'))
  assert.deepEqual((await readdir(path.join(folder, 'sprites'))).sort(), before[2])
  await rm(path.join(folder, 'closet.json'), { recursive: true })
  await writeFile(path.join(folder, 'closet.json'), before[1])
  assert.ok((await scenes.sprites(card.id)).closet.own.nian01[moodId])
})

test('a mood drawn: a 表情 changes the face, a 动作 the pose too; one with no tags gets them written and kept first', async t => {
  const { fake, use, call, sprites, closet, mood, bytes, card } = await tavern(t)
  const smirk = await mood({ name: '坏笑', tags: 'smirk, half-closed eyes' })
  const arms = await mood({ name: '抱臂', kind: 'pose' })
  // Nothing to draw it from: said before the helper is asked anything.
  const early = await call(`${sprites}/expressions/${arms.moodId}/draw`, { method: 'POST', body: {} })
  assert.equal(early.status, 400)
  assert.match(early.body.error, /先给念念画或上传立绘/)
  assert.equal(fake.asked.length, 0)
  await call(sprites, { method: 'PUT', body: { image: url(7) } })

  let view = (await call(`${sprites}/expressions/${smirk.moodId}/draw`, { method: 'POST', body: {} })).body
  const first = view.closet.own.nian01[smirk.moodId]
  assert.match(first.file, new RegExp(`^nian01-${smirk.moodId}-[0-9a-f]{6}\\.png$`))
  assert.equal(first.source, 'drawn')
  assert.equal(await bytes(first.file), png(1000).toString('hex'))
  assert.equal(fake.drawn[0].url, '/v1/images/edits')
  assert.equal(fake.drawn[0].image, url(7), 'drawn from the 立绘')
  assert.match(fake.drawn[0].prompt, /outfit, pose, framing.*change only the facial expression, to smirk, half-closed eyes/)
  assert.equal(fake.asked.length, 0, 'its tags are its own')

  fake.say = 'Sure, here are the tags:\n```\ncrossed arms, tilted head, smug\n```\nLet me know if you want changes!'
  view = (await call(`${sprites}/expressions/${arms.moodId}/draw`, { method: 'POST', body: {} })).body
  assert.equal(view.closet.moods.nian01[1].tags, 'crossed arms, tilted head, smug')
  assert.match(fake.asked[0], /a pose as English booru tags[\s\S]*Name: 抱臂/)
  assert.match(fake.drawn[1].prompt, /keep the same character, face, hair, outfit, framing, art style and the plain white background; change the pose and the facial expression, to: crossed arms, tilted head, smug/)
  assert.doesNotMatch(fake.drawn[1].prompt, /same pose|standing|looking at viewer/)
  await call(`${sprites}/expressions/${arms.moodId}/draw`, { method: 'POST', body: {} })
  assert.equal(fake.asked.length, 1, 'written once')

  // Written in tags: the same, without what a pose may contradict.
  await use({ promptStyle: 'tags' })
  await call(`${sprites}/expressions/${smirk.moodId}/draw`, { method: 'POST', body: {} })
  assert.match(fake.drawn.at(-1).prompt, /looking at viewer, standing.*same character, same outfit, same pose.*grey cardigan, white shirt, smirk/)
  await call(`${sprites}/expressions/${arms.moodId}/draw`, { method: 'POST', body: {} })
  assert.match(fake.drawn.at(-1).prompt, /upper body, cowboy shot, simple background, white background, full color, same character, same outfit, .*grey cardigan, white shirt, crossed arms/)
  assert.doesNotMatch(fake.drawn.at(-1).prompt, /same pose|standing|looking at viewer/)

  // Taken away while it is being drawn: no picture of nothing left behind.
  fake.onDraw = () => call(`${closet}/moods/${arms.moodId}`, { method: 'DELETE' })
  const gone = await call(`${sprites}/expressions/${arms.moodId}/draw`, { method: 'POST', body: {} })
  assert.equal(gone.status, 404)
  view = (await call(`${card}/sprites`)).body
  assert.deepEqual(Object.keys(view.closet.own.nian01), [smirk.moodId])
  assert.equal(view.drawing, null)
})

test('drawn by a way that cannot look at the 立绘: the pose without "standing", the outfit\'s clothes in words', async t => {
  const { fake, call, sprites, mood } = await tavern(t, { imageBackend: 'sdwebui', promptStyle: 'natural' })
  await call(sprites, { method: 'PUT', body: { image: url(7) } })
  const { moodId } = await mood({ name: '拔剑', kind: 'pose', tags: 'drawing sword' })
  const drawn = (await call(`${sprites}/expressions/${moodId}/draw`, { method: 'POST', body: {} })).body
  assert.match(drawn.note, /动作是按长相重新画的/)
  assert.match(fake.drawn[0].prompt, /half-body character sprite.*long black hair: grey cardigan, white shirt, drawing sword/)
  assert.doesNotMatch(fake.drawn[0].prompt, /same pose|standing|looking at viewer/)
  // An uploaded outfit with no tags: this way cannot see what it is, so its tags are written from its name first.
  await call(`${sprites}/outfits/dress1`, { method: 'PUT', body: { image: url(8) } })
  fake.say = 'red evening gown, bare shoulders'
  const dressed = (await call(`${sprites}/outfits/dress1/expressions/smile/draw`, { method: 'POST', body: {} })).body
  assert.match(fake.drawn[1].prompt, /red evening gown, bare shoulders, with a gentle/)
  assert.ok(dressed.closet.dressed.nian01.dress1.smile)
})

test('an outfit\'s own faces: drawn from its picture in its clothes, uploaded, taken away, kept apart from the usual ones', async t => {
  const { fake, call, sprites, closet, card, mood, files, app, id } = await tavern(t)
  const at = `${sprites}/outfits/sleep1/expressions`
  const early = await call(`${at}/smile/draw`, { method: 'POST', body: {} })
  assert.equal(early.status, 400)
  assert.match(early.body.error, /先画「睡衣」这一套的立绘/)
  await call(sprites, { method: 'PUT', body: { image: url(1) } })
  await call(`${sprites}/expressions/smile`, { method: 'PUT', body: { image: url(2) } })
  await call(`${sprites}/outfits/sleep1`, { method: 'PUT', body: { image: url(3) } })
  let view = (await call(`${at}/smile/draw`, { method: 'POST', body: {} })).body
  const smile = view.closet.dressed.nian01.sleep1.smile
  assert.match(smile.file, /^nian01-sleep1-smile-[0-9a-f]{6}\.png$/)
  assert.equal(view.expressions.nian01.smile.source, 'upload', 'the usual clothes\' smile is another')
  assert.equal(fake.drawn[0].image, url(3), 'from the outfit\'s own picture')
  assert.match(fake.drawn[0].prompt, /change only the facial expression, to a gentle, warm closed-mouth smile.*wearing blue pajamas, with a gentle/)
  assert.doesNotMatch(fake.drawn[0].prompt, /cardigan/)

  const arms = await mood({ name: '抱臂', kind: 'pose', tags: 'crossed arms' })
  view = (await call(`${at}/${arms.moodId}/draw`, { method: 'POST', body: {} })).body
  assert.ok(view.closet.dressed.nian01.sleep1[arms.moodId])
  assert.doesNotMatch(fake.drawn[1].prompt, /same pose|standing/)
  assert.equal(view.closet.own.nian01, undefined)

  // An uploaded outfit nobody described: its picture says what it is, and nothing is made up for the story's pictures.
  await call(`${sprites}/outfits/dress1`, { method: 'PUT', body: { image: url(4) } })
  assert.equal((await call(`${sprites}/outfits/dress1/expressions/sad/draw`, { method: 'POST', body: {} })).status, 200)
  assert.equal(fake.asked.length, 0)
  assert.equal((await app.store.getCard(id)).media.roster[0].wardrobe[1].tags, '')

  for (const [method, where, body] of [['PUT', `${at}/neutral`, { image: url(5) }], ['PUT', `${at}/xaaaaaaaaa`, { image: url(5) }], ['PUT', `${sprites}/outfits/nope/expressions/smile`, { image: url(5) }], ['DELETE', `${at}/weird`], ['POST', `${sprites}/outfits/nope/expressions/smile/draw`, {}], ['PUT', `${card}/sprites/zhou01/outfits/sleep1/expressions/smile`, { image: url(5) }]]) assert.equal((await call(where, { method, body })).status, 404, `${method} ${where}`)
  assert.equal((await call(`${at}/smile`, { method: 'PUT', body: { image: 'nope' } })).status, 400)
  view = (await call(`${at}/smile`, { method: 'DELETE' })).body
  assert.deepEqual(Object.keys(view.closet.dressed.nian01.sleep1), [arms.moodId])
  assert.equal((await files('sprites')).includes(smile.file), false)
  assert.equal((await call(`${at}/smile`, { method: 'DELETE' })).status, 200, 'none there is no trouble')

  // The outfit out of the 衣柜: all of it with it.
  view = (await call(`${closet}/outfits/sleep1`, { method: 'DELETE' })).body
  assert.deepEqual(Object.keys(view.closet.dressed.nian01), ['dress1'])
  assert.equal((await files('sprites')).some(file => file.includes('sleep1')), false)
})

test('the card\'s styles and 立绘微动 of a mood and of an outfit\'s face', async t => {
  const { call, sprites, card, mood, at, files } = await tavern(t)
  await writeFile(at('art-styles.json'), JSON.stringify(ART))
  const { moodId } = await mood({ name: '坏笑' })
  await call(`${sprites}/outfits/sleep1`, { method: 'PUT', body: { image: url(1) } })
  for (const where of [`${sprites}/expressions/${moodId}`, `${sprites}/outfits/sleep1/expressions/angry`]) {
    const of = view => (where.includes('outfits') ? view.closet.dressed.nian01?.sleep1?.angry : view.closet.own.nian01?.[moodId])
    const put = async body => (await call(where, { method: 'PUT', body }))
    assert.equal((await put({ image: url(2), style: 'aurora' })).status, 400, 'nothing of the card\'s own to hang it on')
    const own = of((await put({ image: url(3) })).body)
    const styled = of((await put({ image: url(4), style: 'aurora' })).body)
    assert.equal(styled.file, own.file)
    assert.ok(styled.styles.aurora.file)
    // The card's own replaced: the other style stays.
    const again = of((await put({ image: url(5), style: 'ink' })).body)
    assert.notEqual(again.file, own.file)
    assert.equal(again.styles.aurora.file, styled.styles.aurora.file)

    const live = where.includes('outfits') ? { kind: 'dressed', key: 'sleep1:angry' } : { kind: 'face', key: moodId }
    const moved = of((await call(`${sprites}/live`, { method: 'PUT', body: { ...live, file: again.file, blink: url(6), depth: url(7) } })).body)
    assert.deepEqual(Object.keys(moved.live).sort(), ['blink', 'depth'])
    const other = of((await call(`${sprites}/live`, { method: 'PUT', body: { ...live, style: 'aurora', blink: url(8) } })).body)
    assert.ok(other.styles.aurora.live.blink)
    assert.equal((await call(`${sprites}/live`, { method: 'PUT', body: { ...live, file: 'other.png', blink: url(6) } })).status, 409)
    assert.equal(of((await call(`${sprites}/live`, { method: 'PUT', body: { ...live, depth: null } })).body).live.depth, undefined)

    // Taken away in the one style, then altogether with all that hung on it.
    const bare = of((await call(`${where}?style=aurora`, { method: 'DELETE' })).body)
    assert.equal(bare.styles, undefined)
    assert.equal(bare.file, again.file)
    await put({ image: url(9), style: 'aurora' })
    const none = (await call(where, { method: 'DELETE' })).body
    assert.equal(of(none), undefined)
    assert.deepEqual(await files('sprites'), [none.outfits.nian01.sleep1.file])
  }
  for (const live of [{ kind: 'dressed', key: 'sleep1' }, { kind: 'dressed', key: 'nope:smile' }, { kind: 'dressed', key: 'sleep1:smile' }, { kind: 'face', key: 'xaaaaaaaaa' }]) {
    assert.equal((await call(`${sprites}/live`, { method: 'PUT', body: { ...live, blink: url(6) } })).status, 404)
  }
  assert.equal((await call(`${card}/sprites`)).body.artStyles.styles.length, 2)
})

test('抽图历史: a mood\'s and an outfit\'s face\'s old pictures, taken back to their place, and gone with the outfit and the person', async t => {
  const { call, sprites, card, closet, mood, bytes, files } = await tavern(t)
  const { moodId } = await mood({ name: '坏笑', image: url(1) })
  await call(`${sprites}/outfits/sleep1`, { method: 'PUT', body: { image: url(2) } })
  for (const n of [3, 4]) await call(`${sprites}/outfits/sleep1/expressions/smile`, { method: 'PUT', body: { image: url(n) } })
  await call(`${sprites}/expressions/${moodId}`, { method: 'PUT', body: { image: url(5) } })
  let { slots } = (await call(`${card}/history`)).body
  const places = [`dressed:nian01:sleep1:smile`, `face:nian01:${moodId}`]
  assert.deepEqual(Object.keys(slots).sort(), places)
  const back = (await call(`${card}/history/${slots[places[0]][0].file}/use`, { method: 'POST' })).body
  assert.equal(await bytes(back.closet.dressed.nian01.sleep1.smile.file), png(3).toString('hex'))
  assert.equal(back.closet.dressed.nian01.sleep1.smile.source, 'upload')
  const smirk = (await call(`${card}/history/${slots[places[1]][0].file}/use`, { method: 'POST' })).body
  assert.equal(await bytes(smirk.closet.own.nian01[moodId].file), png(1).toString('hex'))
  assert.deepEqual(Object.keys(smirk.history.slots).sort(), places, 'the ones they took the place of are kept instead')

  await call(`${closet}/outfits/sleep1`, { method: 'DELETE' })
  slots = (await call(`${card}/history`)).body.slots
  assert.deepEqual(Object.keys(slots), [places[1]])
  // Off the 名册: their moods and pictures go; the others' stay.
  const other = await mood({ name: '抽烟', image: url(6) }, 'zhou01')
  await call(`${card}/media`, { method: 'PUT', body: { roster: ROSTER.slice(1) } })
  const view = (await call(`${card}/sprites`)).body
  assert.deepEqual(view.closet, { moods: { zhou01: other.closet.moods.zhou01 }, own: { zhou01: other.closet.own.zhou01 }, dressed: {} })
  assert.deepEqual(await files('sprites'), [other.closet.own.zhou01[other.moodId].file])
  assert.deepEqual((await call(`${card}/history`)).body.slots, {})
})

test('the 衣柜 one outfit at a time: added, copied, changed, put in order, taken out; the usual one\'s tags', async t => {
  const { call, sprites, closet, card, bytes, files, app, id, json } = await tavern(t)
  await call(sprites, { method: 'PUT', body: { image: url(1) } })
  const added = await call(`${closet}/outfits`, { method: 'POST', body: { name: '泳装【】', tags: 'black swimsuit', when: '海边', image: url(2) } })
  assert.equal(added.status, 200)
  const { outfitId } = added.body
  assert.deepEqual(added.body.roster[0].wardrobe.at(-1), { id: outfitId, name: '泳装', tags: 'black swimsuit', when: '海边' })
  assert.deepEqual(added.body.roster, (await call(`${card}/media`)).body.roster, 'the cast as the page has it')
  assert.equal(await bytes(added.body.outfits.nian01[outfitId].file), png(2).toString('hex'))
  assert.equal(added.body.closet.moods.nian01, undefined)

  // A copy: its words and its picture, in files of its own; what is given is used instead.
  await call(`${sprites}/live`, { method: 'PUT', body: { kind: 'outfit', key: outfitId, blink: url(3) } })
  const copy = (await call(`${closet}/outfits`, { method: 'POST', body: { name: '泳装二', copyOf: outfitId, when: '泳池' } })).body
  assert.deepEqual(copy.roster[0].wardrobe.at(-1), { id: copy.outfitId, name: '泳装二', tags: 'black swimsuit', when: '泳池' })
  const [from, to] = [copy.outfits.nian01[outfitId], copy.outfits.nian01[copy.outfitId]]
  assert.notEqual(to.file, from.file)
  assert.notEqual(to.live.blink, from.live.blink)
  assert.equal(await bytes(to.file), await bytes(from.file))
  assert.equal(await bytes(to.live.blink), png(3).toString('hex'))
  const usual = (await call(`${closet}/outfits`, { method: 'POST', body: { name: '平时二', copyOf: 'usual' } })).body
  assert.equal(usual.roster[0].wardrobe.at(-1).tags, ROSTER[0].outfit)
  assert.equal(await bytes(usual.outfits.nian01[usual.outfitId].file), png(1).toString('hex'))

  const before = await files('sprites')
  for (const [body, status] of [[{ name: '睡衣' }, 400], [{ name: '平时' }, 400], [{ name: '' }, 400], [{ name: '雨衣', copyOf: 'nope' }, 404], [{ name: '雨衣', image: 'data:image/png;base64,PHN2Zy8+' }, 400]]) assert.equal((await call(`${closet}/outfits`, { method: 'POST', body })).status, status, JSON.stringify(body))
  assert.equal((await call(`${card}/closet/nobody/outfits`, { method: 'POST', body: { name: '雨衣' } })).status, 404)
  assert.deepEqual(await files('sprites'), before)

  let view = (await call(`${closet}/outfits/sleep1`, { method: 'PUT', body: { name: '棉睡衣', tags: 'cotton pajamas' } })).body
  assert.deepEqual(view.roster[0].wardrobe[0], { id: 'sleep1', name: '棉睡衣', tags: 'cotton pajamas', when: '睡前', was: ['睡衣'] })
  assert.equal((await call(`${closet}/outfits/sleep1`, { method: 'PUT', body: { name: '礼服' } })).status, 400)
  assert.equal((await call(`${closet}/outfits/nope`, { method: 'PUT', body: { name: '雨衣' } })).status, 404)
  view = (await call(`${closet}/outfits/usual`, { method: 'PUT', body: { name: '改名', tags: 'white dress' } })).body
  assert.equal(view.roster[0].outfit, 'white dress')
  assert.equal(view.roster[0].wardrobe.length, 5)

  view = (await call(`${closet}/order`, { method: 'PUT', body: { outfits: [copy.outfitId, 'dress1'] } })).body
  assert.deepEqual(view.roster[0].wardrobe.map(item => item.id), [copy.outfitId, 'dress1', 'sleep1', outfitId, usual.outfitId])
  view = (await call(`${closet}/outfits/${outfitId}`, { method: 'DELETE' })).body
  assert.equal(view.roster[0].wardrobe.some(item => item.id === outfitId), false)
  assert.equal(view.outfits.nian01[outfitId], undefined)
  assert.equal((await files('sprites')).includes(from.file), false)
  assert.equal(await bytes(to.file), png(2).toString('hex'), 'the copy keeps its own')
  assert.equal((await call(`${closet}/outfits/${outfitId}`, { method: 'DELETE' })).status, 404)
  assert.equal((await call(`${closet}/outfits/usual`, { method: 'DELETE' })).status, 404)
  assert.deepEqual(Object.keys(await json('sprites.json')), ['sprites', 'expressions', 'outfits'])

  for (let n = view.roster[0].wardrobe.length; n < WARDROBE_MAX; n++) assert.equal((await call(`${closet}/outfits`, { method: 'POST', body: { name: `第${n}套` } })).status, 200)
  assert.match((await call(`${closet}/outfits`, { method: 'POST', body: { name: '多出来的' } })).body.error, /衣柜满了/)
  assert.equal((await app.store.getCard(id)).media.roster[0].wardrobe.length, WARDROBE_MAX)
})

test('an outfit with no tags is drawn: written from its name first, and kept; without a helper model it says what to do', async t => {
  const { fake, call, sprites, app, id } = await tavern(t)
  await call(sprites, { method: 'PUT', body: { image: url(1) } })
  fake.say = 'Tags: red evening gown, gloves.'
  const drawn = await call(`${sprites}/outfits/dress1/draw`, { method: 'POST', body: {} })
  assert.equal(drawn.status, 200)
  assert.ok(drawn.body.outfits.nian01.dress1)
  assert.match(fake.asked[0], /an outfit as English booru tags[\s\S]*long black hair[\s\S]*Name: 礼服/)
  assert.match(fake.drawn[0].prompt, /change only the clothes, to: red evening gown, gloves/)
  assert.equal((await app.store.getCard(id)).media.roster[0].wardrobe[1].tags, 'red evening gown, gloves')

  const bare = await tavern(t, { helper: false })
  await bare.call(bare.sprites, { method: 'PUT', body: { image: url(1) } })
  const outfit = await bare.call(`${bare.sprites}/outfits/dress1/draw`, { method: 'POST', body: {} })
  assert.equal(outfit.status, 400)
  assert.match(outfit.body.error, /「礼服」还没写衣服的样子.*辅助模型/)
  const { moodId } = await bare.mood({ name: '坏笑' })
  const face = await bare.call(`${bare.sprites}/expressions/${moodId}/draw`, { method: 'POST', body: {} })
  assert.equal(face.status, 400)
  assert.match(face.body.error, /「坏笑」还没写画成什么样.*辅助模型/)
  assert.equal(bare.fake.drawn.length, 0)
  // Uploaded, it is worn and has faces of its own all the same.
  await bare.call(`${bare.sprites}/outfits/dress1`, { method: 'PUT', body: { image: url(2) } })
  assert.equal((await bare.call(`${bare.sprites}/outfits/dress1/expressions/smile/draw`, { method: 'POST', body: {} })).status, 200)
  assert.equal((await bare.call(`${bare.closet}/start`, { method: 'PUT', body: { outfit: 'dress1' } })).body.roster[0].wearStart, 'dress1')
})

test('words: the player\'s own turned into tags, not kept; what is missing is said', async t => {
  const { fake, call, card, app, id } = await tavern(t)
  fake.say = '<think>hm</think>{"tags": "crossed arms, glaring"}'
  const words = (await call(`${card}/closet/words`, { method: 'POST', body: { entry: 'nian01', kind: 'pose', name: '抱臂', text: '抱着手臂瞪人' } })).body
  assert.equal(words.tags, 'crossed arms, glaring')
  assert.match(words.model, /helper/)
  assert.match(fake.asked[0], /抱着手臂瞪人/)
  assert.equal((await call(`${card}/closet/words`, { method: 'POST', body: { entry: 'nobody', kind: 'pose', name: '抱臂' } })).status, 404)
  assert.equal((await call(`${card}/closet/words`, { method: 'POST', body: { entry: 'nian01', kind: 'hat', name: '帽子' } })).status, 400)
  assert.equal((await call(`${card}/closet/words`, { method: 'POST', body: { entry: 'nian01', kind: 'outfit' } })).status, 400)
  fake.say = '抱歉，我不能写这个。'
  assert.equal((await call(`${card}/closet/words`, { method: 'POST', body: { entry: 'nian01', kind: 'face', name: '坏笑' } })).status, 502)
  assert.equal((await app.store.getCard(id)).media.roster[0].wardrobe.length, 2)
})

test('新对话默认穿: a new chat starts in it, one there already does not change, and the 名册 form keeps the choice', async t => {
  const { call, closet, card, id, app } = await tavern(t)
  const start = async greetingIndex => (await call('/api/chats', { method: 'POST', body: { cardId: id, greetingIndex } })).body
  const now = async (chat, query = '') => Object.fromEntries((await call(`/api/chats/${chat.id}/wear${query}`)).body.people.map(person => [person.name, person.now.name]))
  const old = await start(0)
  assert.equal((await app.store.getChat(old.id)).nodes.root.wear, undefined)
  let view = (await call(`${closet}/start`, { method: 'PUT', body: { outfit: 'dress1' } })).body
  assert.equal(view.roster[0].wearStart, 'dress1')
  assert.ok(view.closet)
  assert.deepEqual(await now(old), { 念念: '平时' })
  const chat = await start(0)
  assert.deepEqual((await app.store.getChat(chat.id)).nodes.root.wear, { nian01: { id: 'dress1', name: '礼服' } })
  assert.deepEqual(await now(chat), { 念念: '礼服' })
  // An opening that dresses her itself is left to.
  const sleepy = await start(1)
  assert.equal((await app.store.getChat(sleepy.id)).nodes.root.wear, undefined)
  assert.deepEqual(await now(sleepy), { 念念: '睡衣' })
  // Another opening before anything is played: the same rule, unless the player has changed clothes since.
  const wearAt = async index => (await call(`/api/chats/${chat.id}/opening`, { method: 'POST', body: { index } }), (await app.store.getChat(chat.id)).nodes.root.wear)
  assert.equal(await wearAt(1), undefined)
  assert.deepEqual(await now(chat), { 念念: '睡衣' })
  assert.deepEqual(await wearAt(0), { nian01: { id: 'dress1', name: '礼服' } })
  await call(`/api/chats/${chat.id}/wear`, { method: 'PUT', body: { wear: { nian01: { id: 'usual' } } } })
  assert.deepEqual(await wearAt(1), { nian01: { id: 'usual', name: '平时' } })
  await wearAt(0)
  await call(`/api/chats/${chat.id}/wear`, { method: 'PUT', body: { wear: { nian01: { id: 'dress1' } } } })
  // The whole cast for the 换装间; without it only those with a wardrobe, as before.
  assert.deepEqual(await now(chat, '?all=1'), { 念念: '礼服', 老周: '平时', [(await app.store.getChat(chat.id)).names.user]: '平时' })

  // The form knows nothing of it; taken back in the 换装间, and gone with the outfit.
  const { roster } = (await call(`${card}/media`)).body
  await call(`${card}/media`, { method: 'PUT', body: { roster: roster.map(({ wearStart, ...entry }) => entry) } })
  assert.equal((await app.store.getCard(id)).media.roster[0].wearStart, 'dress1')
  view = (await call(`${closet}/start`, { method: 'PUT', body: { outfit: 'usual' } })).body
  assert.equal('wearStart' in view.roster[0], false)
  assert.equal((await app.store.getChat((await start(0)).id)).nodes.root.wear, undefined)
  assert.equal((await call(`${closet}/start`, { method: 'PUT', body: { outfit: 'nope' } })).status, 404)
  await call(`${closet}/start`, { method: 'PUT', body: { outfit: 'dress1' } })
  view = (await call(`${closet}/outfits/dress1`, { method: 'DELETE' })).body
  assert.equal('wearStart' in view.roster[0], false)
  assert.deepEqual(await now(chat), { 念念: '礼服' }, 'a chat in it still says so')
})

test('a newer version of the card has the moods, the outfits\' faces and their pictures', async t => {
  const { call, sprites, card, mood, importCard, id } = await tavern(t)
  const { moodId } = await mood({ name: '坏笑', image: url(1) })
  let newer = await importCard('雨宿 v2')
  assert.equal(newer.inherited, '雨宿 v1')
  assert.deepEqual((await call(`/api/cards/${newer.id}/sprites`)).body.closet, (await call(`${card}/sprites`)).body.closet, 'with no 立绘 at all')
  await call(`${sprites}/outfits/sleep1`, { method: 'PUT', body: { image: url(2) } })
  await call(`${sprites}/outfits/sleep1/expressions/smile`, { method: 'PUT', body: { image: url(3) } })
  await call(`/api/cards/${newer.id}`, { method: 'DELETE' })
  newer = await importCard('雨宿 v3')
  const [was, now] = [(await call(`${card}/sprites`)).body, (await call(`/api/cards/${newer.id}/sprites`)).body]
  assert.deepEqual(now, was)
  assert.notEqual(newer.id, id)
  // Its own from here on: the older one's picture taken away leaves this one's.
  await call(`${sprites}/expressions/${moodId}`, { method: 'DELETE' })
  assert.ok((await call(`/api/cards/${newer.id}/sprites`)).body.closet.own.nian01[moodId])
})

test('用辅助模型判断表情: a speaker\'s own moods go to the helper by id, and may come back as one', async t => {
  const { fake, call } = await tavern(t)
  const lines = [{ speaker: '念念', text: '「哼。」' }, null, { speaker: '老周', text: '「好。」' }]
  fake.say = '0: xabcdefghi\n2: smile'
  const plain = (await call('/api/vn/expressions', { method: 'POST', body: { lines } })).body
  assert.deepEqual(plain.labels, [null, null, 'smile'])
  assert.doesNotMatch(fake.asked[0], /xabcdefghi/)
  const own = (await call('/api/vn/expressions', { method: 'POST', body: { lines, moods: { 念念: [{ id: 'xabcdefghi', name: '坏笑【】' }, { id: 'nope', name: '坏' }, null], 路人: [{ id: 'xbbbbbbbbb', name: '发呆' }], 老周: 'x' } } })).body
  assert.deepEqual(own.labels, ['xabcdefghi', null, 'smile'])
  assert.match(fake.asked[1], /xabcdefghi \(坏笑\)/)
  assert.doesNotMatch(fake.asked[1], /nope|xbbbbbbbbb/)
})

test('an outfit renamed: a chat the story put it on in still has it on, whichever way it was renamed', async t => {
  const { call, closet, card, id } = await tavern(t)
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: id, greetingIndex: 1 } })).body
  const wearing = async () => (await call(`/api/chats/${chat.id}/wear`)).body.people[0]
  assert.deepEqual((await wearing()).now, { id: 'sleep1', name: '睡衣' })
  await call(`${closet}/outfits/sleep1`, { method: 'PUT', body: { name: '丝绸睡衣' } })
  const now = await wearing()
  assert.deepEqual(now.now, { id: 'sleep1', name: '丝绸睡衣' })
  assert.deepEqual(now.outfits.map(item => item.name), ['平时', '丝绸睡衣', '礼服'], 'no other of the old name beside it')
  // Renamed in the 名册 form, which sends neither `was` nor anything of it.
  const { roster } = (await call(`${card}/media`)).body
  const saved = (await call(`${card}/media`, { method: 'PUT', body: { roster: roster.map(entry => ({ ...entry, wardrobe: entry.wardrobe?.map(({ was, ...item }) => (item.id === 'sleep1' ? { ...item, name: '缎面睡衣' } : item)) })) } })).body
  assert.deepEqual(saved.roster[0].wardrobe[0].was, ['睡衣', '丝绸睡衣'])
  assert.deepEqual((await wearing()).now, { id: 'sleep1', name: '缎面睡衣' })
  assert.equal('was' in saved.roster[0].wardrobe[1], false)
})

test('a 名册 read earlier and saved: what was put in the 衣柜 since stays with its pictures, what the form took out goes', async t => {
  const { call, closet, sprites, card, files } = await tavern(t)
  const { roster } = (await call(`${card}/media`)).body
  const form = entries => entries.map(entry => ({ ...entry, knownOutfits: (entry.wardrobe ?? []).map(item => item.id) }))
  const { outfitId } = (await call(`${closet}/outfits`, { method: 'POST', body: { name: '泳装', image: url(1) } })).body
  await call(`${sprites}/outfits/${outfitId}/expressions/smile`, { method: 'PUT', body: { image: url(2) } })
  const before = await files('sprites')
  assert.equal(before.length, 2)
  let saved = (await call(`${card}/media`, { method: 'PUT', body: { roster: form(roster).map(entry => ({ ...entry, volume: 80 })) } })).body
  assert.equal(saved.roster[0].volume, 80)
  assert.deepEqual(saved.roster[0].wardrobe.map(item => item.name), ['睡衣', '礼服', '泳装'])
  assert.equal('knownOutfits' in saved.roster[0], false)
  assert.deepEqual(await files('sprites'), before)
  // One of that name typed into the form meanwhile: both stay.
  const typed = form(roster)
  typed[0] = { ...typed[0], wardrobe: [roster[0].wardrobe[0], { id: 'typed1', name: '泳装', tags: 'bikini' }] }
  saved = (await call(`${card}/media`, { method: 'PUT', body: { roster: typed } })).body
  assert.deepEqual(saved.roster[0].wardrobe.map(item => [item.id, item.name]), [['sleep1', '睡衣'], ['typed1', '泳装'], [outfitId, '泳装 2']], 'the 礼服 taken out in the form is gone')
  assert.deepEqual(await files('sprites'), before)
  // Seen by the form and taken out in it.
  await call(`${card}/media`, { method: 'PUT', body: { roster: form(saved.roster).map(entry => ({ ...entry, wardrobe: entry.wardrobe?.filter(item => item.id !== outfitId) })) } })
  assert.deepEqual(await files('sprites'), [])
})

test('an outfit or a person taken out while their picture is drawn: refused, and no picture left behind', async t => {
  const { fake, call, sprites, closet, card, files, json } = await tavern(t)
  await call(sprites, { method: 'PUT', body: { image: url(1) } })
  const before = await files('sprites')
  fake.onDraw = () => call(`${closet}/outfits/sleep1`, { method: 'DELETE' })
  const outfit = await call(`${sprites}/outfits/sleep1/draw`, { method: 'POST', body: {} })
  assert.deepEqual([outfit.status, outfit.body.error], [404, '没有这套衣服'])
  assert.deepEqual(await files('sprites'), before)
  fake.onDraw = async () => call(`${card}/media`, { method: 'PUT', body: { roster: (await call(`${card}/media`)).body.roster.filter(entry => entry.id !== 'zhou01') } })
  const person = await call(`${card}/sprites/zhou01/draw`, { method: 'POST', body: {} })
  assert.deepEqual([person.status, person.body.error], [404, '名单里没有这个角色'])
  assert.deepEqual(await files('sprites'), before)
  assert.deepEqual(Object.keys((await json('sprites.json')).sprites), ['nian01'])
})

test('a face of an uploaded outfit with no tags: they are written when the model picked never gets the picture', async t => {
  const { fake, call, sprites, app, id } = await tavern(t)
  await call(`${sprites}/outfits/dress1`, { method: 'PUT', body: { image: url(1) } })
  fake.say = 'red evening gown, bare shoulders'
  // An images API model with no edits: only the words say what she wears.
  const media = (await app.store.getSettings()).media
  await app.store.saveSettings({ media: { ...media, imageModel: 'moss-image-v1' } })
  assert.equal((await call(`${sprites}/outfits/dress1/expressions/smile/draw`, { method: 'POST', body: {} })).status, 200)
  assert.equal(fake.asked.length, 1)
  assert.match(fake.drawn[0].prompt, /red evening gown, bare shoulders/)
  assert.equal((await app.store.getCard(id)).media.roster[0].wardrobe[1].tags, 'red evening gown, bare shoulders')
})

test('which ways of drawing are sent the picture itself', async t => {
  const store = createStore(await mkdtemp(path.join(tmpdir(), 'tavern-sends-')))
  t.after(() => rm(store.dirs.root, { recursive: true, force: true }))
  await store.init()
  const media = createMedia(store, {})
  const sends = given => media.sendsPicture(cleanMedia(given))
  assert.equal(await sends({ imageBackend: 'novelai', naiModel: 'nai-diffusion-5-full' }), true, 'its reference picture')
  const picked = async model => media.sendsPicture(await media.settingsFor({ backend: 'novelai', model }))
  assert.deepEqual([await picked('nai-diffusion-5-full'), await picked('nai-diffusion-4-5-full'), await picked('nai-diffusion-4-full')], [true, true, false])
  assert.deepEqual([await sends({ imageBackend: 'openai', imageModel: 'gpt-image-1' }), await sends({ imageBackend: 'openai', imageModel: 'moss-image-v1' }), await sends({ imageBackend: 'sdwebui' })], [true, false, false])
})

test('what she could use in the clothes of then goes out of the older messages with the clothes; a chat without a 衣柜 sends the same words', async t => {
  const { fake, call, app, id } = await tavern(t)
  const [{ id: provider }] = await app.store.getProviders()
  await app.store.saveSettings({ model: `${provider}/helper` })
  const made = (await call('/api/chats', { method: 'POST', body: { cardId: id, greetingIndex: 0 } })).body
  const format = dialogueFormatText({ moods: { 念念: ['坏笑'] } })
  const sent = async prompt => {
    const chat = await app.store.getChat(made.id)
    const [root] = Object.keys(chat.nodes)
    chat.nodes.u1 = { id: 'u1', role: 'user', parent: root, text: '坐', prompt, createdAt: new Date().toISOString() }
    chat.nodes.a1 = { id: 'a1', role: 'assistant', parent: 'u1', text: '好。', createdAt: new Date().toISOString() }
    chat.head = 'a1'
    await app.store.saveChat(chat)
    await app.engine.askInContext(made.id, 'a1', '一句话总结')
    return fake.asked.at(-1)
  }
  const dressed = await sent(`坐\n\n${format}\n\n<穿着>\n现在：念念 — 平时\n</穿着>`)
  assert.doesNotMatch(dressed, /<穿着>|坏笑/)
  assert.ok(dressed.includes(dialogueFormatText({})), 'the format around it as it was, without that line')
  assert.ok((await sent(`坐\n\n${format}`)).includes(format))
})
