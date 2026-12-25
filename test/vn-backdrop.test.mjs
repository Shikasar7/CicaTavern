// 自选背景 (视觉小说模式): one picture the player picks for a card, from 图库 or their own file, shown in every
// place or only where no background has been drawn; changed, kept across a restart, and taken off again.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createStore } from '../server/store.mjs'
import { createMedia } from '../server/media.mjs'
import { createScenes } from '../server/scenes.mjs'
import { createGallery } from '../server/gallery.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { backdropFor, matchScene } from '../web/shared/vn.js'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
// The same picture with bytes after its end: another file, still a PNG.
const PNG2 = Buffer.concat([PNG, Buffer.from('other')])
const url = buffer => `data:image/png;base64,${buffer.toString('base64')}`

test('自选背景: which picture is behind the story, by scope', () => {
  const scenes = [{ id: 'a', name: '雨巷', aliases: [], file: 'a-111111.png' }, { id: 'b', name: '码头', aliases: [], file: '' }]
  const at = place => matchScene(place, scenes)
  // Nothing picked: the place's own picture, or none.
  assert.equal(backdropFor(at('雨巷'), null), scenes[0])
  assert.equal(backdropFor(at('书店'), null), null)
  assert.equal(backdropFor(at('码头'), null), null, 'a scene with no picture shows none')
  // 所有场景: the picked one everywhere, drawn places too, and where the story names no place.
  const all = { file: 'own-aaaaaa.png', scope: 'all' }
  for (const place of ['雨巷', '码头', '书店', '']) assert.deepEqual(backdropFor(at(place), all), { file: 'own-aaaaaa.png', own: true, position: 'center' }, place)
  // 还没有背景的场景: a place with a picture keeps it; the rest show the picked one.
  const missing = { file: 'own-aaaaaa.png', scope: 'missing' }
  assert.equal(backdropFor(at('雨巷'), missing), scenes[0])
  // 显示哪一段 goes with the picked picture, never with a scene's own.
  assert.deepEqual(backdropFor(at('书店'), { ...missing, position: 'end' }), { file: 'own-aaaaaa.png', own: true, position: 'end' })
  assert.equal(backdropFor(at('雨巷'), { ...missing, position: 'end' }), scenes[0])
  for (const place of ['码头', '书店', '']) assert.deepEqual(backdropFor(at(place), missing), { file: 'own-aaaaaa.png', own: true, position: 'center' }, place)
})

async function tavern(t, dataRoot) {
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const stop = () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
  }
  t.after(stop)
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  return { base, call, stop }
}

test('自选背景: uploaded or picked from 图库, its scope changed, kept across a restart, taken off', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-backdrop-'))
  t.after(() => rm(dataRoot, { recursive: true, force: true }))
  const first = await tavern(t, dataRoot)
  const { call, base } = first
  const json = { spec: 'chara_card_v2', data: { name: '雨宿', description: '茶馆的女儿', first_mes: '欢迎光临。' } }
  const { id } = (await call('/api/cards/import', { method: 'POST', body: { filename: 'card.json', data: Buffer.from(JSON.stringify(json)).toString('base64') } })).body
  const files = async () => (await readdir(path.join(dataRoot, 'cards', id, 'scenes')).catch(() => [])).sort()
  const backdrop = (body, method = 'PUT') => call(`/api/cards/${id}/backdrop`, { method, body })
  assert.equal((await call(`/api/cards/${id}/scenes`)).body.own, null)

  // Nothing picked yet: a scope alone is refused; so is something that is no picture.
  assert.equal((await backdrop({ scope: 'all' })).status, 400)
  assert.equal((await backdrop({ image: 'data:text/plain;base64,aGk=' })).status, 400)
  assert.equal((await backdrop({ gallery: 'scene:nobody:gone.png' })).status, 404)
  assert.deepEqual(await files(), [])

  // The player's own file, for every scene (the default).
  const up = (await backdrop({ image: url(PNG) })).body
  assert.match(up.own.file, /^own-[0-9a-f]{6}\.png$/)
  assert.deepEqual([up.own.scope, up.own.position, up.own.source], ['all', 'center', 'upload'])
  assert.deepEqual(up.scenes, [], 'no scene is made of it')
  const served = await fetch(`${base}/api/scenes/${id}/${up.own.file}`)
  assert.equal(served.headers.get('content-type'), 'image/png')
  assert.ok(Buffer.from(await served.arrayBuffer()).equals(PNG))

  // Only the scope changed: the same picture, used where no background has been drawn.
  const scoped = (await backdrop({ scope: 'missing' })).body
  assert.deepEqual([scoped.own.file, scoped.own.scope, scoped.own.at], [up.own.file, 'missing', up.own.at])
  assert.equal((await backdrop({ scope: 'nonsense' })).body.own.scope, 'missing', 'a scope that is none keeps the one it had')
  // 显示哪一段: the picture's left (or top), middle, right (or bottom); the scope stays, and the other way round.
  const moved = (await backdrop({ position: 'end' })).body
  assert.deepEqual([moved.own.file, moved.own.scope, moved.own.position], [up.own.file, 'missing', 'end'])
  assert.equal((await backdrop({ scope: 'missing' })).body.own.position, 'end')
  assert.equal((await backdrop({ position: 'sideways' })).body.own.position, 'end', 'a position that is none keeps the one it had')

  // 图库 lists it as one of the card's backgrounds, beside a scene's own picture.
  const scene = (await call(`/api/cards/${id}/scenes`, { method: 'POST', body: { name: '雨巷', image: url(PNG2) } })).body.scene
  const listed = (await call('/api/gallery')).body.items
  assert.deepEqual(listed.map(item => [item.kind, item.name, Boolean(item.own)]).sort(), [['scene', '自选背景', true], ['scene', '雨巷', false]])

  // Changed for a picture out of 图库: a copy of it, the scope kept, the old file gone.
  const picked = (await backdrop({ gallery: `scene:${id}:${scene.file}` })).body
  assert.notEqual(picked.own.file, up.own.file)
  assert.deepEqual([picked.own.scope, picked.own.position, picked.own.source], ['missing', 'center', 'gallery'], 'a new picture starts from its middle')
  assert.equal((await backdrop({ position: 'start' })).body.own.position, 'start')
  picked.own.position = 'start'
  assert.deepEqual(await files(), [picked.own.file, scene.file].sort())
  assert.ok(Buffer.from(await (await fetch(`${base}/api/scenes/${id}/${picked.own.file}`)).arrayBuffer()).equals(PNG2))
  // The scene it was picked from deleted: the copy stays.
  await call(`/api/cards/${id}/scenes/${scene.id}`, { method: 'DELETE' })
  assert.deepEqual(await files(), [picked.own.file])
  // A change of the scenes leaves it alone.
  const added = (await call(`/api/cards/${id}/scenes`, { method: 'POST', body: { name: '码头' } })).body
  assert.equal(added.own.file, picked.own.file)

  // The server started again: still there.
  first.stop()
  const second = await tavern(t, dataRoot)
  assert.deepEqual((await second.call(`/api/cards/${id}/scenes`)).body.own, picked.own)

  // 取消自选: gone, its file too; the scenes stay.
  const off = (await second.call(`/api/cards/${id}/backdrop`, { method: 'DELETE' })).body
  assert.equal(off.own, null)
  assert.deepEqual(off.scenes.map(one => one.name), ['码头'])
  assert.deepEqual(await files(), [])
  assert.equal((await second.call(`/api/cards/${id}/backdrop`, { method: 'DELETE' })).body.own, null, 'taken off twice is fine')
  assert.equal((await second.call('/api/cards/nobody/backdrop', { method: 'PUT', body: { image: url(PNG) } })).status, 404)
})

test('自选背景: deleted from 图库 it is taken off; a newer version of the card takes it along', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-backdrop-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const media = createMedia(store, {})
  const scenes = createScenes(store, { media })
  const gallery = createGallery(store, { scenes, media })
  const card = normalizeCard({ name: '雨宿', description: '', first_mes: '你好' })
  const next = normalizeCard({ name: '雨宿 v2', description: '', first_mes: '你好' })
  await store.saveCard(card)
  await store.saveCard(next)
  const { own } = await scenes.setOwn(card.id, { image: url(PNG), scope: 'missing' })

  // The card has no scenes of its own: the picture and where it is used still go to the newer version.
  await scenes.inherit(card.id, next.id)
  assert.deepEqual((await scenes.list(next.id)).own, own)
  assert.ok((await scenes.readPicture(next.id, own.file)).data.equals(PNG))

  const item = (await gallery.list()).items.find(one => one.cardId === card.id)
  assert.equal(item.own, true)
  assert.deepEqual(await gallery.remove([item.id]), { removed: 1, missing: 0 })
  assert.equal((await scenes.list(card.id)).own, null)
  assert.equal(await scenes.readPicture(card.id, own.file), null)
  assert.deepEqual((await scenes.list(next.id)).own, own, 'the newer version keeps its copy')
})

// Run the reader's real cache and chapter planner without a browser or a drawing provider.
async function reader(api) {
  const source = await readFile(new URL('../web/vn.js', import.meta.url), 'utf8')
  const section = start => source.match(new RegExp('  async function ' + start + '\\([\\s\\S]*?\\n  }'))[0]
  const scenes = { lists: new Map(), own: new Map(), loading: new Map() }
  return new Function('api', 'scenes', 'matchScene', `
    const spritesOf = async () => ({}), loadRoster = async () => {}, namesFor = () => [], getChat = () => null
    const state = { roster: new Map() }, art = { failed: new Set() }
    ${section('scenesOf')}
    ${section('chapterArt')}
    return { scenesOf, chapterArt }
  `)(api, scenes, matchScene)
}

const need = { marked: true, chapter: 1, places: [{ place: '廊桥', n: 1 }], speakers: [] }

test('chapter backgrounds: all stops automatic drawing for that card only, not a manual request', async () => {
  const { chapterArt } = await reader(async path => ({ scenes: [], own: { scope: path.includes('/a/') ? 'all' : 'missing' } }))
  const wanted = [{ kind: 'scene', label: '廊桥' }]
  assert.deepEqual(await chapterArt('a', need, { dry: true }), [])
  assert.deepEqual(await chapterArt('a', need, { dry: true, urgent: true }), wanted)
  assert.deepEqual(await chapterArt('b', need, { dry: true }), wanted)
})

test('a failed scene read is retried, a successful empty list cached, no speculative drawing', async () => {
  let reads = 0
  const { scenesOf, chapterArt } = await reader(async () => {
    if (++reads === 1) throw new Error('offline')
    return { scenes: [], own: { scope: 'all' } }
  })
  const plan = await chapterArt('a', need, { dry: true })
  await scenesOf('a')
  await scenesOf('a')
  assert.equal(reads, 2)
  assert.deepEqual(plan, [])
  assert.deepEqual(await chapterArt('a', need, { dry: true }), [])
})

test('a queued chapter background is skipped if all was picked while it waited', async () => {
  const source = await readFile(new URL('../web/vn.js', import.meta.url), 'utf8')
  const run = source.match(/async function runJob\(cardId, job\) \{[^]*?\n  }/)[0]
  const sent = []
  const art = { jobs: new Map() }
  const scenes = { own: new Map([['a', { scope: 'all' }]]) }
  const runJob = new Function('art', 'scenes', 'fetch', `
    const getChat = () => null, drawChip = getChat, takeNext = getChat, noteDone = getChat, library = null, closetUi = null, justDrawn = new Set()
    ${run}
    return runJob
  `)(art, scenes, async url => { sent.push(url); return { ok: true, json: async () => ({}) } })
  const job = { key: 'scene:廊桥', url: 'background', spot: { chapter: 1 }, done() {} }
  await runJob('a', job)
  await runJob('a', { ...job, spot: null })
  assert.deepEqual(sent, ['background'])
})
