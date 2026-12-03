// 立绘微动 made in the app (plans/33): the server's half, the eyes of a 立绘's head and shoulders closed or half closed
// by the player's 画图方式 (server/media.mjs editEyes, POST /api/cards/:id/sprites/:entry/live/eyes). The crop goes as
// the picture to keep, the prompt as it is; each try has a time limit and one more try; a stop stops it; a 画图方式 that
// cannot edit a picture is refused rather than drawing something new.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard, writeCardPng } from '../server/cards.mjs'
import { cleanMedia, createMedia } from '../server/media.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createStore, httpError } from '../server/store.mjs'
import { createApp } from '../server/http.mjs'
import { EYE_PROMPTS } from '../web/shared/live-make.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const CROP = `data:image/png;base64,${PNG.toString('base64')}`
const CARD = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '红尘', description: '江湖', first_mes: '雨落。' } }
const ROSTER = [{ id: 'yunwei01', name: '云微', kind: 'girl', looks: 'black hair' }]

/** A store with a card and its 名册, and the media drawing with a fake backend of this install's own. */
async function setup(t, draw, { eyeTimes = { edit: 200 }, backend = 'fake' } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'live-eyes-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard(CARD)
  await store.saveCard(card, PNG)
  const calls = []
  const own = {
    id: 'fake',
    status: async () => ({ id: 'fake', name: 'Fake', ready: true, models: [], model: '' }),
    draw: async input => {
      calls.push(input)
      return draw(input, calls.length)
    },
  }
  const media = createMedia(store, { ownBackends: [own], eyeTimes })
  await media.saveCardMedia(card.id, { roster: ROSTER })
  await store.saveSettings({ media: cleanMedia({ imageBackend: backend }, {}, undefined, { backends: ['openai', 'gemini', 'comfy', 'novelai', 'sdwebui', 'fake'] }) })
  return { media, card, calls, store }
}

/** Waits for the signal (a backend that never answers), then fails as an aborted fetch does. */
const hang = ({ signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))

test('the crop is the picture to keep and the prompt is sent as it is; a square answer comes back as a data URL', async t => {
  const { media, card, calls } = await setup(t, () => ({ buffer: PNG, label: 'Fake 1', note: '' }))
  const out = await media.editEyes(card.id, 'yunwei01', { state: 'closed', crop: CROP })
  assert.equal(out.image, CROP)
  assert.equal(out.backend, 'Fake 1')
  assert.equal(calls.length, 1)
  assert.equal(calls[0].prompt, EYE_PROMPTS.closed)
  assert.equal(calls[0].shape, 'square')
  assert.equal(calls[0].references.length, 1)
  assert.ok(calls[0].references[0].equals(PNG), 'the crop, not the 人设图 or the avatar')
  await media.editEyes(card.id, 'yunwei01', { state: 'half', crop: CROP })
  assert.equal(calls[1].prompt, EYE_PROMPTS.half)
})

test('bad asks are refused before anything is drawn', async t => {
  const { media, card, calls } = await setup(t, () => ({ buffer: PNG, label: 'Fake' }))
  await assert.rejects(media.editEyes(card.id, 'yunwei01', { state: 'wink', crop: CROP }), /没有这种眼睛/)
  await assert.rejects(media.editEyes(card.id, 'nobody', { state: 'closed', crop: CROP }), /名单里没有这个角色/)
  await assert.rejects(media.editEyes(card.id, 'yunwei01', { state: 'closed', crop: 'data:text/plain;base64,aGk=' }), /PNG、JPG 或 WebP/)
  assert.equal(calls.length, 0)
})

test('a try that runs out of time is given up and tried once more', async t => {
  const { media, card, calls } = await setup(t, (input, n) => (n === 1 ? hang(input) : { buffer: PNG, label: 'Fake' }))
  const out = await media.editEyes(card.id, 'yunwei01', { state: 'closed', crop: CROP })
  assert.equal(out.tries, 2)
  assert.equal(calls.length, 2)
  assert.equal(calls[0].signal.aborted, true, 'the first one was stopped')
})

test('two tries out of time: an error that says so', async t => {
  const { media, card, calls } = await setup(t, hang)
  await assert.rejects(media.editEyes(card.id, 'yunwei01', { state: 'closed', crop: CROP }), error => error.status === 504 && /秒没有回来/.test(error.message))
  assert.equal(calls.length, 2)
})

test('a backend failing on the way is tried again; a refusal or a setting missing is not', async t => {
  const flaky = await setup(t, (input, n) => {
    if (n === 1) throw httpError(502, 'upstream reset')
    return { buffer: PNG, label: 'Fake' }
  })
  assert.equal((await flaky.media.editEyes(flaky.card.id, 'yunwei01', { state: 'closed', crop: CROP })).tries, 2)
  const refusing = await setup(t, () => {
    throw httpError(400, 'refused by moderation')
  })
  await assert.rejects(refusing.media.editEyes(refusing.card.id, 'yunwei01', { state: 'closed', crop: CROP }), /refused/)
  assert.equal(refusing.calls.length, 1)
  // Not a picture back.
  const words = await setup(t, () => ({ buffer: Buffer.from('not a picture'), label: 'Fake' }))
  await assert.rejects(words.media.editEyes(words.card.id, 'yunwei01', { state: 'closed', crop: CROP }), /返回的不是图片/)
})

test('stopped by the page: the backend is stopped and nothing is tried again', async t => {
  const { media, card, calls } = await setup(t, hang, { eyeTimes: { edit: 60000 } })
  const controller = new AbortController()
  const asked = media.editEyes(card.id, 'yunwei01', { state: 'closed', crop: CROP }, controller.signal)
  // Once the backend is drawing (on a loaded machine that takes a while).
  for (let i = 0; i < 200 && !calls.length; i++) await new Promise(resolve => setTimeout(resolve, 10))
  controller.abort()
  await assert.rejects(asked)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].signal.aborted, true)
})

test('a 画图方式 that cannot edit a picture makes no eyes: NovelAI, SD WebUI, an images model without edits', async t => {
  const { media, card, calls, store } = await setup(t, () => ({ buffer: PNG, label: 'Fake' }))
  assert.equal(await media.editsPicture(await media.settings()), true)
  for (const backend of ['novelai', 'sdwebui']) {
    const chosen = await media.settingsFor({ backend })
    assert.equal(await media.editsPicture(chosen), false, backend)
    await assert.rejects(media.editEyes(card.id, 'yunwei01', { state: 'closed', crop: CROP }, null, { backend }), /不能照着图改/)
  }
  await store.saveSettings({ media: cleanMedia({ imageBackend: 'openai', imageModel: 'moss-image-1' }, (await store.getSettings()).media) })
  assert.equal(await media.editsPicture(await media.settings()), false, 'MOSS-Image only generates')
  // A ComfyUI workflow without a reference picture neither (the simple mode has none).
  assert.equal(await media.editsPicture(await media.settingsFor({ backend: 'comfy' })), false)
  assert.equal(calls.length, 0)
})

test('POST …/live/eyes: an images API whose model cannot edit is refused, never drawn anew without the picture', async t => {
  // An OpenAI-compatible relay: generations work, edits answer 404 for this model (grok2api with only a Web account).
  const seen = []
  const fake = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const json = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    seen.push({ url: req.url, json })
    res.writeHead(req.url === '/v1/images/edits' && json.model === 'gen-only' ? 404 : 200, { 'content-type': 'application/json' })
    if (req.url === '/v1/images/edits' && json.model === 'gen-only') return res.end(JSON.stringify({ error: { message: '模型不存在' } }))
    res.end(JSON.stringify({ data: [{ b64_json: PNG.toString('base64') }] }))
  })
  await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
  t.after(() => fake.close())
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'live-eyes-http-'))
  const store = createStore(dataRoot)
  await store.init()
  const provider = normalizeProvider({ name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'sk-live-eyes-test', models: ['helper'] })
  await store.saveProviders([provider])
  await store.saveSettings({ media: cleanMedia({ imageBackend: 'openai', imageProvider: provider.id, imageModel: 'gen-only' }) })
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, body, method = 'POST') => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const card = (await call('/api/cards/import', { filename: '红尘.png', data: writeCardPng(PNG, CARD).toString('base64') })).body
  const roster = (await call(`/api/cards/${card.id}/media`, { roster: [{ name: '云微', kind: 'girl', looks: 'black hair' }] }, 'PUT')).body.roster
  const asked = await call(`/api/cards/${card.id}/sprites/${roster[0].id}/live/eyes`, { kind: 'sprite', state: 'closed', crop: CROP })
  assert.equal(asked.status, 400)
  assert.match(asked.body.error, /不能照着图改/)
  assert.equal(seen.filter(item => item.url === '/v1/images/generations').length, 0, 'not drawn anew')
  // With a model that edits: the crop goes to /images/edits with the prompt as it is.
  const edited = await call(`/api/cards/${card.id}/sprites/${roster[0].id}/live/eyes`, { kind: 'sprite', state: 'half', crop: CROP, choice: { backend: 'openai', model: 'grok-imagine-image-edit' } })
  assert.equal(edited.status, 200, JSON.stringify(edited.body))
  assert.match(edited.body.image, /^data:image\/png;base64,/)
  const edit = seen.filter(item => item.url === '/v1/images/edits').at(-1)
  assert.equal(edit.json.prompt, EYE_PROMPTS.half)
  assert.equal(edit.json.model, 'grok-imagine-image-edit')
  // What the page asks before showing the cost.
  const can = await call('/api/media/draws-from-picture', { backend: 'novelai' })
  assert.equal(can.body.editsPicture, false)
  assert.equal(can.body.backend, 'novelai')
})
