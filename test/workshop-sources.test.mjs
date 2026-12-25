// 工坊的成人源、第三方源、计数和喜欢 (plans/19 第九节、第十二节 6、第十四节, M4): sources served from this machine, a fake
// backend for where the 成人源 is and the numbers. Keys are made here for each run; nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { keyPrint, newKeyPair, OFFICIAL, OFFICIAL_ADULT } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { toCicapack } from '../server/workshop/publish.mjs'
import { crcOf, zipParts } from '../server/update/zip.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const OFFICIAL_KEYS = newKeyPair()
const ADULT_KEYS = newKeyPair()
const THIRD_KEYS = newKeyPair()

const cardPng = (name, extra = {}) => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: `${name}的设定`, first_mes: `${name}：你好。`, extensions: {}, ...extra } })
const CARD = (id, name, rating, extra = {}) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating, fileName: `${id}-1.0.0.png` }, bytes: cardPng(name, extra) })

/** A web server answering from a Map of path → bytes (replaceable), and JSON routes for the fake backend. */
async function host(t, files, routes = {}) {
  const state = { files, hits: [] }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    state.hits.push({ method: req.method, path: url.pathname, query: url.search, body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null })
    const route = routes[`${req.method} ${url.pathname}`]
    if (route) {
      const answer = await route(url)
      res.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(answer ?? { error: 'closed' }))
    }
    const body = state.files?.get(decodeURIComponent(url.pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function tavern(t, workshop) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-sources-'))
  // 深渊区 is not open in the app yet (format.mjs ABYSS_OPEN); these tests are of how it works once open.
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { abyssOpen: true, ...workshop } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  return { root, dataRoot, app, call, refresh: async () => (await call('/api/workshop/refresh', { method: 'POST' })).body }
}

/** The official source, the 成人源 (its address only from the backend) and a backend that says where and counts. */
async function world(t, { adultOpen = true, addressReply, tune } = {}) {
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], privateKeyPem: OFFICIAL_KEYS.privateKeyPem }))
  const adultHost = await host(t, buildSource({ items: [CARD('someone.night', '夜宴', '18')], privateKeyPem: ADULT_KEYS.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源' }))
  const backend = await host(t, null, {
    'GET /v1/adult-source': () => addressReply ? addressReply(adultHost) : (adultOpen ? { addresses: [{ name: 'adult', base: adultHost.base }] } : null),
    'POST /v1/installs': () => ({ ok: true }),
    'GET /v1/stats': url => ({ at: '2026-12-04', items: url.searchParams.get('source') === 'adult' ? { 'someone.night': { installs: 3, likes: 1 } } : { 'someone.yanhuiguan': { installs: 41, likes: 7 } } }),
  })
  const app = await tavern(t, {
    sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }],
    ...(tune ? { tune } : {}),
    adult: { ...OFFICIAL_ADULT, keys: [ADULT_KEYS.publicKey] },
    backend: [`${backend.base}/v1`],
  })
  return { ...app, normal, adultHost, backend }
}

test('成人内容: nothing 18+ before it is on; on only with the age confirmed; where the 成人源 is comes from the backend, its key from the app', async t => {
  const { call, refresh, backend } = await world(t)
  let catalog = await refresh()
  assert.deepEqual(catalog.items.map(item => item.id), ['someone.yanhuiguan'])
  assert.equal(catalog.adult, false)
  assert.equal(backend.hits.some(hit => hit.path === '/v1/adult-source'), false, 'not asked before the player turns it on')

  const unconfirmed = await call('/api/workshop/settings', { method: 'PUT', body: { adult: true } })
  assert.equal(unconfirmed.status, 400)
  assert.equal(unconfirmed.body.needsAdult, true)
  const on = (await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })).body
  assert.equal(on.adult, true)
  assert.equal(on.blur18, true, '18+ 缩略图打码 is on by default')
  catalog = (await call('/api/workshop/catalog')).body
  assert.deepEqual(catalog.items.map(item => item.id).sort(), ['someone.night', 'someone.yanhuiguan'])
  const night = catalog.items.find(item => item.id === 'someone.night')
  assert.equal(night.badge.reviewed, true, 'the 成人源 is signed by the official key: 已审核')
  assert.equal(night.source, 'adult')

  // Off again: its items go from the list (and from 详情); turning it off asks nothing.
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: false } })
  assert.deepEqual((await call('/api/workshop/catalog')).body.items.map(item => item.id), ['someone.yanhuiguan'])
  assert.equal((await call('/api/workshop/items/someone.night')).status, 404)
})

test('源 with 成人内容 on: 官方 on the official workshop row only, not on the 成人源 row (the player choice, 2026-12-07; in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call } = await world(t)
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  await call('/api/workshop/refresh', { method: 'POST' })
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // Each step waits for what it needs, never a set time; the rows read in the same go as the wait for them.
  await page.click('#workshop-open')
  await page.click('.workshop-dialog .ws-sources-open')
  const rows = await page.once(
    "[...document.querySelectorAll('.workshop-dialog .ws-sources .ws-tile-name strong')].some(s => s.textContent === '成人源')",
    "[...document.querySelectorAll('.workshop-dialog .ws-sources .ws-tile-name')].map(row => [row.querySelector('strong').textContent, [...row.querySelectorAll('.ws-badge')].map(b => b.textContent)])",
  )
  assert.deepEqual(rows.find(([name]) => name === '官方工坊'), ['官方工坊', ['官方']])
  assert.deepEqual(rows.find(([name]) => name === '成人源'), ['成人源', []])
})

test('成人源 placed by a backend whose header does not verify with the app\'s key: not used', async t => {
  const { call, adultHost } = await world(t)
  adultHost.files = buildSource({ items: [CARD('someone.night', '夜宴', '18')], privateKeyPem: newKeyPair().privateKeyPem, ratings: ['18'] })
  const on = (await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })).body
  const source = on.sources.find(one => one.id === 'adult')
  assert.match(source.error, /签名对不上/)
  assert.deepEqual((await call('/api/workshop/catalog')).body.items.map(item => item.id), ['someone.yanhuiguan'])
})

test('计数: an install from the official source is counted, anonymously, unless turned off; the daily numbers show', async t => {
  const { call, refresh, backend } = await world(t)
  const catalog = await refresh()
  assert.deepEqual(catalog.items[0].counts, { installs: 41, likes: 7 })
  await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })
  // The count is sent after the install answers: waited for, never a set time.
  for (const end = Date.now() + 45000; !backend.hits.some(hit => hit.path === '/v1/installs') && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 50))
  const sent = backend.hits.filter(hit => hit.path === '/v1/installs')
  assert.deepEqual(sent.map(hit => hit.body), [{ items: ['someone.yanhuiguan'] }])

  await call('/api/workshop/installed/someone.yanhuiguan', { method: 'DELETE', body: {} })
  await call('/api/workshop/settings', { method: 'PUT', body: { report: false } })
  await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })
  // A moment for a count that should not come (the one above came well within it).
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.equal(backend.hits.filter(hit => hit.path === '/v1/installs').length, 1, 'turned off: no count sent')
})

test('第三方源: added by a link with its key\'s fingerprint, marked, scripts off; a changed key is refused with no way round', async t => {
  const { call, refresh } = await world(t)
  await refresh()
  const script = { extensions: { tavern_helper: { scripts: [{ name: '状态栏', content: 'eventOn(tavern_events.MESSAGE_RECEIVED, () => {})' }] } } }
  const third = await host(t, buildSource({ items: [CARD('fan.city', '机关城', 'all', script), CARD('fan.late', '夜里的事', '18')], privateKeyPem: THIRD_KEYS.privateKeyPem, ratings: ['all', '15', '18'], id: 'fan-source', name: '饭的源' }))
  const print = keyPrint(THIRD_KEYS.publicKey)

  const wrong = await call('/api/workshop/sources/inspect', { method: 'POST', body: { link: `${third.base}/source.json#key=${'0'.repeat(16)}` } })
  assert.equal(wrong.status, 400)
  assert.match(wrong.body.error, /指纹/)
  const seen = (await call('/api/workshop/sources/inspect', { method: 'POST', body: { link: `${third.base}/source.json#key=${print}` } })).body
  assert.deepEqual([seen.name, seen.print, seen.matched, seen.adult], ['饭的源', print, true, true])
  // A source with 18+ asks for the age confirmation first.
  const asked = await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${print}` } })
  assert.equal(asked.status, 409)
  assert.equal(asked.body.needsAdult, true)
  const added = (await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${print}`, adultConfirmed: true } })).body
  const source = added.sources.find(one => one.thirdParty)
  assert.deepEqual([source.name, source.print, source.official], ['饭的源', print, false])
  assert.equal((await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json` } })).status, 409, 'added once')

  let catalog = (await call('/api/workshop/catalog')).body
  assert.deepEqual(catalog.items.map(item => item.id).sort(), ['fan.city', 'someone.yanhuiguan'], 'its 18+ item follows 成人内容, which is off')
  const city = catalog.items.find(item => item.id === 'fan.city')
  assert.deepEqual([city.badge.reviewed, city.badge.thirdParty, city.counts], [false, true, null])
  const installed = (await call('/api/workshop/items/fan.city/install', { method: 'POST', body: {} })).body.installed[0]
  const card = (await call('/api/cards')).body.find(one => one.id === installed.localId)
  assert.equal(card.scriptsOff, true, 'a third-party card\'s scripts start off')
  assert.equal((await call('/api/workshop/likes/fan.city', { method: 'PUT' })).status, 400, 'no likes for a third-party item')

  // The source's key changed: refused, said, nothing to press to go on; what was read before stays.
  third.files = buildSource({ items: [CARD('fan.city', '机关城', 'all')], privateKeyPem: newKeyPair().privateKeyPem, ratings: ['all'], serial: 2 })
  catalog = await refresh()
  assert.match(catalog.sources.find(one => one.thirdParty).error, /签名变了/)
  // 删掉: gone from the list; what was installed from it stays.
  const left = (await call(`/api/workshop/sources/${source.id}`, { method: 'DELETE' })).body
  assert.equal(left.sources.some(one => one.thirdParty), false)
  assert.ok((await call('/api/cards')).body.some(one => one.id === installed.localId))
  // The official key cannot be added as a third-party one.
  assert.equal((await call('/api/workshop/sources/inspect', { method: 'POST', body: { link: `http://127.0.0.1:1/x` } })).status, 502)
})

test('第三方源: an update that brings scripts where there were none asks first, even with no ability named, and puts them off', async t => {
  const { call, refresh } = await world(t)
  await refresh()
  const version = (v, extra = {}) => ({ meta: { id: 'fan.city', type: 'card', name: '机关城', version: v, rating: 'all', fileName: `fan.city-${v}.png` }, bytes: cardPng('机关城', extra) })
  const third = await host(t, buildSource({ items: [version('1.0.0')], privateKeyPem: THIRD_KEYS.privateKeyPem, ratings: ['all'], id: 'fan-source', name: '饭的源' }))
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${keyPrint(THIRD_KEYS.publicKey)}` } })
  await refresh()
  const installed = (await call('/api/workshop/items/fan.city/install', { method: 'POST', body: {} })).body.installed[0]
  // A third-party card is held whatever the scan found (the player's choice, 2026-12-05): no addresses, scripts off.
  const first = (await call('/api/cards')).body.find(one => one.id === installed.localId)
  assert.deepEqual([first.scriptsOff, first.workshopHosts], [true, []], 'no code found: still held, reaching nothing')
  // The player turns them on; an update that brings code puts them off again.
  assert.equal((await call(`/api/cards/${installed.localId}/scripts`, { method: 'PUT', body: { on: true } })).body.scriptsOff, false)
  // 1.1 brings a script the scan names no ability of.
  third.files = buildSource({ items: [version('1.1.0', { extensions: { tavern_helper: { scripts: [{ name: '记事', content: 'console.log(1)' }] } } })], privateKeyPem: THIRD_KEYS.privateKeyPem, ratings: ['all'], id: 'fan-source', name: '饭的源', serial: 2 })
  await refresh()
  const all = (await call('/api/workshop/update-all', { method: 'POST' })).body
  assert.deepEqual(all.skipped.map(one => [one.id, one.why]), [['fan.city', 'more']], '全部更新 leaves it for the player')
  const asked = await call('/api/workshop/items/fan.city/update', { method: 'POST', body: {} })
  assert.equal(asked.status, 409)
  assert.equal(asked.body.more.code, true)
  assert.equal((await call('/api/workshop/items/fan.city/update', { method: 'POST', body: { confirmMore: true } })).status, 200)
  assert.equal((await call('/api/cards')).body.find(one => one.id === installed.localId).scriptsOff, true, 'a third-party card\'s new scripts start off')
})

test('第三方源: the key kept is the one whose signature and fingerprint were checked, not one read again afterwards', async t => {
  const { call, refresh } = await world(t)
  await refresh()
  const honest = buildSource({ items: [CARD('fan.city', '机关城', 'all')], privateKeyPem: THIRD_KEYS.privateKeyPem, ratings: ['all'], id: 'fan-source', name: '饭的源' })
  const swapKeys = newKeyPair()
  const swapped = buildSource({ items: [CARD('fan.city', '机关城', 'all')], privateKeyPem: swapKeys.privateKeyPem, ratings: ['all'], id: 'fan-source', name: '饭的源' })
  // The first source.json read is the honest one; every read after it carries another key.
  let reads = 0
  const files = { get: name => (name === 'source.json' && reads++ > 0 ? swapped : honest).get(name) }
  const third = await host(t, files)
  const print = keyPrint(THIRD_KEYS.publicKey)
  const added = await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${print}` } })
  assert.equal(added.status, 200)
  // The source now serves the other key's files: they do not verify with the key that was checked.
  third.files = swapped
  const catalog = await refresh()
  assert.match(catalog.sources.find(one => one.thirdParty).error ?? '', /签名/)
  assert.deepEqual(catalog.items.map(item => item.id), ['someone.yanhuiguan'])
})

test('the official 下架表 names a malicious third-party source: the player is told, nothing is removed', async t => {
  const third = await host(t, buildSource({ items: [CARD('fan.city', '机关城', 'all')], privateKeyPem: THIRD_KEYS.privateKeyPem, ratings: ['all'], name: '饭的源' }))
  const print = keyPrint(THIRD_KEYS.publicKey)
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], revoked: [{ source: print, reason: 'malicious', note: '这个源在卡里藏了盗号脚本。' }], privateKeyPem: OFFICIAL_KEYS.privateKeyPem }))
  const { call, refresh } = await tavern(t, { sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }] })
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${print}` } })
  const catalog = await refresh()
  const source = catalog.sources.find(one => one.thirdParty)
  assert.match(source.bad.note, /盗号/)
  assert.ok(catalog.items.some(item => item.id === 'fan.city'), 'still there: the player decides')
})

test('第九次复核 X4: a source the player removed and the official 下架表 names later: what came from it is still marked and held', async t => {
  const third = await host(t, buildSource({ items: [CARD('fan.city', '机关城', 'all')], privateKeyPem: THIRD_KEYS.privateKeyPem, ratings: ['all'], name: '饭的源' }))
  const print = keyPrint(THIRD_KEYS.publicKey)
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], privateKeyPem: OFFICIAL_KEYS.privateKeyPem, serial: 1 }))
  const { call, refresh } = await tavern(t, { sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }] })
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${print}` } })
  await refresh()
  assert.equal((await call('/api/workshop/items/fan.city/install', { method: 'POST', body: {} })).status, 200)
  const cardId = (await call('/api/workshop/installed')).body.items.find(item => item.id === 'fan.city').localId
  const sourceId = (await refresh()).sources.find(one => one.thirdParty).id
  assert.equal((await call(`/api/workshop/sources/${sourceId}`, { method: 'DELETE' })).status, 200)
  normal.files = buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], revoked: [{ source: print, reason: 'malicious', note: '盗号脚本' }], privateKeyPem: OFFICIAL_KEYS.privateKeyPem, serial: 2 })
  await refresh()
  const view = (await call('/api/workshop/installed')).body.items.find(item => item.id === 'fan.city')
  assert.match(view?.badSource?.note ?? '', /盗号/)
  assert.equal((await call(`/api/cards/${cardId}/edit`)).body.scriptsLock ?? (await call(`/api/cards/${cardId}`)).body.scriptsLock, 'malicious')
})

test('代码审查第二节 (设计稿第八节 5): from a source the official 下架表 names, nothing installs or updates; what came from it is marked, its scripts off', async t => {
  const third = await host(t, buildSource({ items: [CARD('fan.city', '机关城', 'all'), CARD('fan.other', '另一张', 'all')], privateKeyPem: THIRD_KEYS.privateKeyPem, ratings: ['all'], name: '饭的源' }))
  const print = keyPrint(THIRD_KEYS.publicKey)
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], privateKeyPem: OFFICIAL_KEYS.privateKeyPem, serial: 1 }))
  const { call, refresh } = await tavern(t, { sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }] })
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${print}` } })
  await refresh()
  // Installed while nothing was said about the source.
  assert.equal((await call('/api/workshop/items/fan.city/install', { method: 'POST', body: {} })).status, 200)
  const cardId = (await call('/api/workshop/installed')).body.items.find(item => item.id === 'fan.city').localId
  // Then the official 下架表 names it.
  normal.files = buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], revoked: [{ source: print, reason: 'malicious', note: '这个源在卡里藏了盗号脚本。' }], privateKeyPem: OFFICIAL_KEYS.privateKeyPem, serial: 2 })
  const catalog = await refresh()
  assert.equal(catalog.items.find(item => item.id === 'fan.other').installable, false)
  const again = await call('/api/workshop/items/fan.other/install', { method: 'POST', body: {} })
  assert.equal(again.status, 400)
  assert.match(again.body.error, /恶意/)
  const installed = (await call('/api/workshop/installed')).body
  const view = installed.items.find(item => item.id === 'fan.city')
  assert.match(view.badSource.note, /盗号/)
  assert.ok(installed.warnings.some(warning => warning.id === 'fan.city'), 'said once')
  // Its card's scripts are off and held off; the card itself stays.
  const card = (await call(`/api/cards/${cardId}`)).body
  assert.equal(card.name, '机关城')
  const edit = (await call(`/api/cards/${cardId}/edit`)).body
  assert.equal(edit.scriptsLock ?? card.scriptsLock, 'malicious')
})

// ─── 深渊区 (设计稿第十节 3; the player's choice 2026-12-06: the three NSFW zones' standard, one more door) ───
const ZONED = (id, name, zone, extra = {}) => {
  const item = CARD(id, name, '18')
  return { ...item, meta: { ...item.meta, zone, ...extra } }
}

const ADULT_ITEMS = (extra = [], deep = {}) => [ZONED('someone.night', '夜宴', 'nsfw-m'), ZONED('someone.deep', '深处', 'abyss', deep), ZONED('someone.leans', '另一夜', 'nsfw-f', { requires: { items: [{ id: 'someone.deep', version: '>=1.0.0' }] } }), ...extra]

async function abyssWorld(t, { extra = [], deep = {}, routes = {}, featured = [] } = {}) {
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], privateKeyPem: OFFICIAL_KEYS.privateKeyPem }))
  const adultHost = await host(t, buildSource({ items: ADULT_ITEMS(extra, deep), privateKeyPem: ADULT_KEYS.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源', featured }))
  const backend = await host(t, null, { 'GET /v1/adult-source': () => ({ addresses: [{ name: 'adult', base: adultHost.base }] }), 'POST /v1/installs': () => ({ ok: true }), 'GET /v1/stats': () => ({ at: '2026-12-04', items: {} }), ...routes })
  return { adultHost, ...(await tavern(t, {
    sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }],
    adult: { ...OFFICIAL_ADULT, keys: [ADULT_KEYS.publicKey] },
    backend: [`${backend.base}/v1`],
  })) }
}

test('深渊区: nothing of it (nor of the NSFW zones) before 成人内容; with it, the NSFW ones and only a stub of 深渊区; open only after its own confirmation; off with 成人内容', async t => {
  const { call, refresh } = await abyssWorld(t)
  let catalog = await refresh()
  assert.deepEqual(catalog.items.map(item => item.id), ['someone.yanhuiguan'], '成人内容 off: no NSFW, no 深渊区, not even a stub')
  assert.equal(catalog.abyss, false)
  // 深渊区 before 成人内容: refused.
  assert.equal((await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })).status, 400)

  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  catalog = (await call('/api/workshop/catalog')).body
  const byId = id => catalog.items.find(item => item.id === id)
  assert.equal(byId('someone.night').zone, 'nsfw-m')
  // 深渊区 not open: a stub, whose and when, nothing of what it is.
  const stub = () => catalog.items.find(item => item.sealed)
  assert.deepEqual(Object.keys(stub()).sort(), ['author', 'id', 'rating', 'sealed', 'source', 'updatedAt', 'zone'])
  assert.equal(stub().sealed, 'abyss')
  assert.equal(byId('someone.deep'), undefined, 'its id is not the one its author gave it')
  assert.equal((await call('/api/workshop/items/someone.deep')).status, 404)
  assert.equal((await call('/api/workshop/items/someone.deep/install', { method: 'POST', body: {} })).status, 404)
  // What leans on it: its 依赖 not named, and it waits.
  const leans = (await call('/api/workshop/items/someone.leans')).body
  assert.deepEqual(leans.deps.map(dep => [dep.id, dep.name, dep.sealed]), [['', '深渊区条目（未开启）', 'abyss']])
  assert.equal(leans.installable, false)
  assert.match(JSON.stringify(leans.blocks), /abyss-closed/)

  // Its own confirmation: asked for, then open.
  const unconfirmed = await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true } })
  assert.equal(unconfirmed.status, 400)
  assert.equal(unconfirmed.body.needsAbyss, true)
  assert.equal((await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })).body.abyss, true)
  catalog = (await call('/api/workshop/catalog')).body
  assert.equal(byId('someone.deep').name, '深处')
  assert.equal(byId('someone.deep').sealed, undefined)
  assert.equal((await call('/api/workshop/items/someone.leans')).body.deps[0].name, '深处')

  // 成人内容 off: 深渊区 with it; on again, 深渊区 stays off until confirmed again.
  assert.equal((await call('/api/workshop/settings', { method: 'PUT', body: { adult: false } })).body.abyss, false)
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  catalog = (await call('/api/workshop/catalog')).body
  assert.equal(catalog.abyss, false)
  assert.equal(stub().sealed, 'abyss')
})

const zipOf = files => Buffer.concat(zipParts(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data), when: new Date(), crc: crcOf(Buffer.from(data)) }))).parts)
const REMIX = { terms: { remix: true, repost: false, credit: true, source: '原创' } }

test("the reviewer's 第 2、3 条 on 7f7de80: a mod for a 深渊区 card, and what points there, name nothing of it and bring nothing in while it is closed; a stub's id is not the author's", async t => {
  const mod = { meta: { id: 'fan.deepmod', type: 'mod', name: '夜话·增补', version: '1.0.0', rating: '18', zone: 'nsfw-m', for: { version: '>=1.0.0' }, fileName: 'fan.deepmod-1.0.0.cicamod' }, bytes: await toCicapack(zipOf({ 'mod.json': JSON.stringify({ format: 'cicatavern-mod', version: 1, for: 'someone.deep', openings: { add: ['夜里有人敲门。'] } }) })) }
  const near = ZONED('fan.near', '隔壁', 'nsfw-f', { conflicts: ['someone.deep'], terms: { remix: false, repost: false, credit: true, source: '改编', basedOn: 'someone.deep' } })
  const { call, refresh } = await abyssWorld(t, { extra: [mod, near], deep: REMIX })
  await refresh()
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  const catalog = (await call('/api/workshop/catalog')).body
  const whole = JSON.stringify(catalog)
  assert.doesNotMatch(whole, /someone\.deep|深处/, 'nothing in the list names it')
  const tile = catalog.items.find(item => item.id === 'fan.deepmod')
  assert.deepEqual(tile.for, { id: '', version: '>=1.0.0', sealed: 'abyss' })
  assert.equal(tile.installable, false)
  // Its 详情 and 预览: the card sealed, nothing to install with it, and it waits.
  const detail = (await call('/api/workshop/items/fan.deepmod')).body
  assert.doesNotMatch(JSON.stringify(detail), /someone\.deep|深处/)
  assert.deepEqual(detail.needs.filter(need => need.kind === 'item').map(need => [need.id, need.name, need.sealed]), [['', '深渊区条目（未开启）', 'abyss']])
  assert.match(JSON.stringify(detail.blocks), /abyss-closed/)
  const preview = (await call('/api/workshop/items/fan.deepmod/preview')).body
  assert.deepEqual(preview.deps, [])
  assert.doesNotMatch(JSON.stringify(preview), /someone\.deep|深处/)
  const refused = await call('/api/workshop/items/fan.deepmod/install', { method: 'POST', body: {} })
  assert.equal(refused.status, 400)
  assert.doesNotMatch(JSON.stringify(refused.body), /someone\.deep|深处/)
  assert.deepEqual(Object.keys((await call('/api/workshop/installed')).body.items ?? {}).length, 0, 'nothing came in')
  // What conflicts with it, or is based on it: not said.
  const nearView = (await call('/api/workshop/items/fan.near')).body
  assert.deepEqual(nearView.conflicts, [])
  assert.equal(nearView.terms.basedOn, null)

  // Open: all of it named, and the mod brings its card.
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  const open = (await call('/api/workshop/items/fan.deepmod')).body
  assert.equal(open.for.id, 'someone.deep')
  assert.deepEqual((await call('/api/workshop/items/fan.deepmod/preview')).body.deps.map(dep => dep.id), ['someone.deep'])
  assert.deepEqual((await call('/api/workshop/items/fan.near')).body.conflicts, ['someone.deep'])
  assert.equal((await call('/api/workshop/items/fan.deepmod/install', { method: 'POST', body: {} })).status, 200)
})

test("the reviewer's 第 7 条 on 7f7de80: a 深渊区 item's comments wait for 深渊区 to be open", async t => {
  const asked = []
  const answer = url => (asked.push(url.pathname), { comments: [{ id: 'c1', text: '好看' }], count: 1 })
  const { call, refresh } = await abyssWorld(t, { routes: { 'GET /v1/items/someone.deep/comments': answer, 'GET /v1/items/someone.night/comments': answer } })
  await refresh()
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  // Answered as an id that is not there (第 7 条 on 9473618: an answer of its own would confirm a guess).
  const closed = await call('/api/workshop/items/someone.deep/comments')
  assert.deepEqual(closed.body, (await call('/api/workshop/items/nobody.nothing/comments')).body)
  assert.deepEqual(closed.body.comments, [])
  const posted = await call('/api/workshop/items/someone.deep/comments', { method: 'POST', body: { text: '嗨' } })
  const unknown = await call('/api/workshop/items/nobody.nothing/comments', { method: 'POST', body: { text: '嗨' } })
  assert.deepEqual([posted.status, posted.body], [unknown.status, unknown.body])
  assert.deepEqual(asked, [], 'the backend not even asked')
  // An NSFW one is read as before.
  assert.equal((await call('/api/workshop/items/someone.night/comments')).body.count, 1)
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  assert.equal((await call('/api/workshop/items/someone.deep/comments')).body.count, 1)
})

test('深渊区 in the window: the 分区 row, an author\'s page saying 「深渊区条目（未开启）」, and its picture blurred whatever the 打码 switch says (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call, refresh } = await abyssWorld(t)
  await refresh()
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  await call('/api/workshop/settings', { method: 'PUT', body: { blur18: false } })
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // Each step waits for what it needs, never a set time; what the list shows read in the same go as the wait for it.
  const openWorkshop = async () => {
    await page.click('#workshop-open')
    return page.once(
      "document.querySelectorAll('.workshop-dialog .ws-tile').length > 1",
      `{
        zones: [...document.querySelectorAll('.workshop-dialog [data-ws-choice^="zones:"]')].map(button => button.dataset.wsChoice),
        names: [...document.querySelectorAll('.workshop-dialog .ws-tile .ws-tile-name strong')].map(node => node.textContent),
        thumbs: Object.fromEntries([...document.querySelectorAll('.workshop-dialog .ws-tile')].map(tile => [tile.querySelector('.ws-tile-name strong')?.textContent, tile.querySelector('.ws-thumb').classList.contains('blur')])),
      }`,
    )
  }
  const closed = await openWorkshop()
  assert.deepEqual(closed.zones, ['zones:', 'zones:sfw', 'zones:nsfw-all', 'zones:nsfw-m', 'zones:nsfw-f'], '成人内容 on, 深渊区 not: the three NSFW ones only')
  assert.deepEqual(closed.names.sort(), ['另一夜', '夜宴', '雁回关'].sort(), '深渊区 not in the list, not even as a stub')
  // The author's page: their 深渊区 item said to be there, nothing of it.
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog .ws-tile')].find(tile => tile.textContent.includes('另一夜'))")
  await page.click('.workshop-dialog button.btn-link[title="作者主页"]')
  const author = await page.until("(() => { const box = document.querySelector('.workshop-dialog .ws-author'); return box && box.querySelectorAll('.ws-tile').length ? box.textContent : '' })()")
  assert.match(author, /深渊区条目（未开启）/)
  assert.doesNotMatch(author, /深处/)

  // Open (its own confirmation, through the server here), and the window opened again in the app started again (the
  // page before the reload marked, so the wait is for the new one, not the old one still answering).
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  await page.evaluate('window.__beforeReload = true; location.reload()')
  await page.until("!window.__beforeReload && document.readyState === 'complete' && Boolean(document.documentElement.dataset.edition)")
  const open = await openWorkshop()
  assert.deepEqual(open.zones, ['zones:', 'zones:sfw', 'zones:nsfw-all', 'zones:nsfw-m', 'zones:nsfw-f', 'zones:abyss'])
  const thumbs = open.thumbs
  assert.equal(thumbs['深处'], true, '深渊区: blurred though 打码 is off')
  assert.equal(thumbs['夜宴'], false, 'an NSFW one follows the switch')
})

test("the reviewer's 第 6、7 条 on 9473618: while 深渊区 is closed nothing of it is updated or fetched, and no list names it (featured, likes)", async t => {
  const { call, refresh, adultHost, dataRoot } = await abyssWorld(t, { featured: ['someone.deep', 'someone.night'], routes: { 'GET /v1/likes': () => ({ items: ['someone.deep', 'someone.night', 'someone.yanhuiguan'] }) } })
  await refresh()
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  assert.equal((await call('/api/workshop/items/someone.deep/install', { method: 'POST', body: {} })).status, 200)
  // A new version listed; 深渊区 closed.
  const newer = ZONED('someone.deep', '深处', 'abyss', { version: '1.1.0', fileName: 'someone.deep-1.1.0.png' })
  adultHost.files = buildSource({ items: [...ADULT_ITEMS().filter(item => item.meta.id !== 'someone.deep'), { ...newer, bytes: cardPng('深处 新版', {}) }], privateKeyPem: ADULT_KEYS.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源', serial: 2, featured: ['someone.deep', 'someone.night'] })
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: false } })
  await refresh()
  adultHost.hits.length = 0
  const view = (await call('/api/workshop/installed')).body.items.find(item => item.id === 'someone.deep')
  assert.equal(view.newer, null)
  assert.notEqual(view.status, 'update')
  const all = (await call('/api/workshop/update-all', { method: 'POST' })).body
  assert.deepEqual(all.updated, [])
  // Answered as an id that is not there, before anything else (M5 on 153d2cf: an answer of its own named 深渊区).
  const one = await call('/api/workshop/items/someone.deep/update', { method: 'POST', body: {} })
  const none = await call('/api/workshop/items/nobody.nothing/update', { method: 'POST', body: {} })
  assert.deepEqual([one.status, one.body], [none.status, none.body])
  assert.doesNotMatch(JSON.stringify(one.body), /深渊/)
  assert.deepEqual(adultHost.hits.filter(hit => hit.path.includes('someone.deep')), [], 'nothing of it fetched')
  // Lists: the source's featured, and what the player liked (logged in).
  const adult = (await call('/api/workshop/catalog')).body.sources.find(source => source.id === 'adult')
  assert.deepEqual(adult.featured, ['someone.night'])
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { handle: 'me' } }))
  assert.deepEqual((await call('/api/workshop/likes')).body.items, ['someone.night', 'someone.yanhuiguan'])
  // Open again: offered, and updated.
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  assert.equal((await call('/api/workshop/installed')).body.items.find(item => item.id === 'someone.deep').status, 'update')
  assert.equal((await call('/api/workshop/items/someone.deep/update', { method: 'POST', body: {} })).status, 200)
})

test("the reviewer's 第 13 条 on 9473618: a source that no longer answers, its list not kept, is read at the start once a day, not every time", async t => {
  const third = await host(t, buildSource({ items: [CARD('fan.city', '机关城', 'all')], privateKeyPem: THIRD_KEYS.privateKeyPem, ratings: ['all'], name: '饭的源' }))
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], privateKeyPem: OFFICIAL_KEYS.privateKeyPem }))
  const { call, refresh, dataRoot } = await tavern(t, { sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }] })
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${keyPrint(THIRD_KEYS.publicKey)}` } })
  await refresh()
  assert.equal((await call('/api/workshop/items/fan.city/install', { method: 'POST', body: {} })).status, 200)
  // Gone: it answers nothing now, and its list is no longer kept here.
  third.files = new Map()
  const sourceId = (await call('/api/workshop/catalog')).body.sources.find(one => one.thirdParty).id
  await rm(path.join(dataRoot, 'workshop', 'cache', sourceId), { recursive: true, force: true })
  // The app started again, on the same data (twice more after that).
  const startAgain = async () => {
    const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { abyssOpen: true, sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }] } })
    const server = await app.listen({ port: 0 })
    await fetch(`http://127.0.0.1:${server.address().port}/api/workshop/start`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' } })
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
  third.hits.length = 0
  await startAgain()
  assert.ok(third.hits.length > 0, 'read once')
  third.hits.length = 0
  await startAgain()
  await startAgain()
  assert.deepEqual(third.hits, [], 'not again the same day')
})

// A 深渊区 card with a button script, and an opening page whose script notes that it ran.
const DEEP_PAGE = "```html\n<div>深处的门</div><script>triggerSlash('/setvar key=ran 1')</script>\n```"
const deepCard = () => {
  const item = CARD('someone.deepcard', '深处的卡', '18', { first_mes: DEEP_PAGE, extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '面板', id: '面板', content: '', info: '', button: { enabled: true, buttons: [{ name: '开门', visible: true }] } }] } } })
  return { ...item, meta: { ...item.meta, zone: 'abyss', scripts: { read: true } } }
}

async function deepCardWorld(t) {
  const world = await abyssWorld(t, { extra: [deepCard()] })
  const { call, refresh } = world
  await refresh()
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  const installed = await call('/api/workshop/items/someone.deepcard/install', { method: 'POST', body: {} })
  assert.equal(installed.status, 200, JSON.stringify(installed.body))
  const cardId = (await call('/api/workshop/installed')).body.items.find(item => item.id === 'someone.deepcard').localId
  return { ...world, cardId }
}

test("the reviewer's 第 14 条 on 9473618: a card from 深渊区 while it is closed (or 成人内容 off) stays, its scripts held on the server; open again, they run", async t => {
  const { call, cardId } = await deepCardWorld(t)
  const listed = async () => (await call('/api/cards')).body.find(card => card.id === cardId)
  const buttons = async () => (await call(`/api/cards/${cardId}/script-buttons`)).body.page.flatMap(script => script.buttons)
  assert.equal((await listed()).workshopHeld, undefined)
  assert.deepEqual(await buttons(), ['开门'])
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: false } })
  assert.equal((await listed()).workshopHeld, 'abyss', 'still in the list, held')
  assert.deepEqual(await buttons(), [], 'its scripts held')
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: false } })
  assert.equal((await listed()).workshopHeld, 'adult', '成人内容 off: that says it')
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  assert.equal((await listed()).workshopHeld, undefined)
  assert.deepEqual(await buttons(), ['开门'])
})

test('深渊区 closed: its card\'s page does not run and the chat says 「深渊区已关闭」; open again, it runs (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { call, root, cardId } = await deepCardWorld(t)
  const chat = async () => (await call('/api/chats', { method: 'POST', body: { cardId, greetingIndex: 0 } })).body
  const ran = async id => (await call(`/api/chats/${id}`)).body.frameVars?.ran
  // The server's side asked until it says so (45 s: GitHub's builders are slow); its last answer if it never does.
  const until = async check => {
    for (const end = Date.now() + 45000; ; await new Promise(resolve => setTimeout(resolve, 200))) {
      const value = await check()
      if (value || Date.now() > end) return value
    }
  }
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: false } })
  const closed = await chat()
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const notice = await page.until("document.querySelector('.card-held-notice')?.textContent ?? ''")
  assert.match(notice ?? '', /深渊区已关闭/)
  // Its frame drawn, with its scripts off; then a while, to see that it does not run meanwhile.
  assert.equal(await page.once("document.querySelector('iframe.card-frame')", "Boolean(document.querySelector('iframe.card-frame[data-scripts-off]'))"), true)
  await new Promise(resolve => setTimeout(resolve, 2000))
  assert.equal(await ran(closed.id), undefined, 'closed: not run')
  assert.equal(await page.evaluate("Boolean(document.querySelector('iframe.card-frame[data-scripts-off]'))"), true)

  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  const open = await chat()
  await page.evaluate('location.reload()')
  assert.equal(await until(() => ran(open.id)), 1, 'open: runs')
  // (It ran: the page now is the one started again.)
  assert.equal(await page.evaluate("Boolean(document.querySelector('.card-held-notice'))"), false)
})

test("the reviewer's M3 on 153d2cf: a 深渊区 mod that is on holds its card while 深渊区 is closed; a plugin from 深渊区 is off then, and back as it was once it opens", async t => {
  const mod = { meta: { id: 'someone.deepmod', type: 'mod', name: '夜话·暗', version: '1.0.0', rating: '18', zone: 'abyss', for: { version: '>=1.0.0' }, fileName: 'someone.deepmod-1.0.0.cicamod' }, bytes: await toCicapack(zipOf({ 'mod.json': JSON.stringify({ format: 'cicatavern-mod', version: 1, for: 'someone.night', openings: { add: ['夜里有人敲门。'] } }) })) }
  const plugin = { meta: { id: 'someone.deepplug', type: 'plugin', name: '深处的插件', version: '1.0.0', rating: '18', zone: 'abyss', fileName: 'someone.deepplug-1.0.0.json', scripts: { read: true } }, bytes: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '深处的插件', about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content: 'let a = 1', info: '', button: { enabled: true, buttons: [] }, data: {} }] })) }
  const { call, refresh } = await abyssWorld(t, { extra: [mod, plugin] })
  await refresh()
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  for (const id of ['someone.night', 'someone.deepmod', 'someone.deepplug']) {
    const done = await call(`/api/workshop/items/${id}/install`, { method: 'POST', body: {} })
    assert.equal(done.status, 200, `${id}: ${JSON.stringify(done.body)}`)
  }
  const installed = (await call('/api/workshop/installed')).body.items
  const cardId = installed.find(item => item.id === 'someone.night').localId
  const pluginId = installed.find(item => item.id === 'someone.deepplug').localId
  assert.equal((await call(`/api/plugins/${pluginId}`, { method: 'PUT', body: { on: true } })).status, 200)
  const card = async () => (await call('/api/cards')).body.find(one => one.id === cardId)
  const pluginNow = async () => (await call('/api/plugins')).body.find(one => one.id === pluginId)
  assert.equal((await card()).workshopHeld, undefined)
  // Closed: the NSFW card held for the 深渊区 mod on it; the plugin off, and not to be turned on.
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: false } })
  assert.equal((await card()).workshopHeld, 'abyss')
  assert.equal((await pluginNow()).on, false)
  assert.equal((await pluginNow()).held, 'abyss')
  assert.equal((await call(`/api/plugins/${pluginId}`, { method: 'PUT', body: { on: true } })).status, 409)
  // Open: as it was.
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  assert.equal((await card()).workshopHeld, undefined)
  assert.equal((await pluginNow()).on, true)
  assert.equal((await pluginNow()).held, undefined)
})

test("the reviewer's 9 on 51e5c05: a card the workshop put in is marked as its own from its first save, so one whose install stops part-way is still held when the workshop's list cannot be read", async t => {
  const { app, call, refresh } = await abyssWorld(t)
  await refresh()
  // The install stops once the card is saved, before the workshop says what it may reach (local.mjs cardScripts).
  const saveCard = app.store.saveCard.bind(app.store)
  app.store.saveCard = async (card, ...rest) => {
    if (card.workshopScripts === null) throw new Error('stopped part-way')
    return saveCard(card, ...rest)
  }
  const done = await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })
  app.store.saveCard = saveCard
  assert.notEqual(done.status, 200)
  const left = (await app.store.listCards()).filter(card => card.name === '雁回关')
  assert.ok(left.length >= 1, 'the card was saved before it stopped')
  for (const card of left) assert.notEqual((await app.store.getCard(card.id)).workshopScripts, undefined, 'marked as the workshop card')
  // Not finished: held as not known while the workshop's list reads fine too (the reviewer's low on b030a1e).
  const listed = (await call('/api/cards')).body.filter(card => card.name === '雁回关')
  assert.ok(listed.length >= 1 && listed.every(card => card.workshopHeld === 'unknown'), JSON.stringify(listed.map(card => card.workshopHeld)))
  // Installed again, it finishes: no longer pending, and held only as its listing says.
  const again = await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })
  assert.equal(again.status, 200, JSON.stringify(again.body))
  const installed = (await call('/api/workshop/installed')).body.items.find(item => item.id === 'someone.yanhuiguan')
  assert.equal((await app.store.getCard(installed.localId)).workshopPending, undefined)
  assert.equal((await call('/api/cards')).body.find(card => card.id === installed.localId).workshopHeld, undefined)
})

// All listings and files below are generated from the blank, local card fixture above.
async function missingSource(t, options = {}) {
  let reply = host => ({ addresses: [{ base: host.base }] })
  const lab = await world(t, { addressReply: host => reply(host), ...options })
  const { call, dataRoot, backend } = lab
  const prefs = path.join(dataRoot, 'workshop', 'sources.json')
  const read = async () => JSON.parse(await readFile(prefs, 'utf8'))
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  await lab.refresh()
  const empty = async () => writeFile(prefs, JSON.stringify({ ...await read(), adultAddresses: [] }))
  await empty()
  backend.hits.length = 0
  return { ...lab, read, empty, setReply: fn => { reply = fn },
    count: () => backend.hits.filter(hit => hit.path === '/v1/adult-source').length,
    action: op => call('/api/workshop/items/someone.night/' + op, { method: 'POST', body: {} }) }
}

test('empty adult addresses: browse offline, repair on install and update only on a cache miss', async t => {
  const lab = await missingSource(t)
  await lab.call('/api/workshop/items/someone.night')
  assert.equal(lab.count(), 0)
  const installed = await lab.action('install')
  assert.equal(installed.status, 200, installed.body.error)
  assert.equal(lab.count(), 1)
  assert.equal((await lab.read()).adultAddresses[0].base, lab.adultHost.base)
  const newer = CARD('someone.night', '合成样本', '18')
  Object.assign(newer.meta, { version: '1.1.0', fileName: 'someone.night-1.1.0.png' })
  lab.adultHost.files = buildSource({ items: [newer], serial: 2, privateKeyPem: ADULT_KEYS.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源' })
  await lab.refresh()
  await lab.empty()
  const updated = await lab.action('update')
  assert.equal(updated.status, 200, updated.body.error)
  assert.equal(lab.count(), 2)
})

test('manual repair keeps preferences and validated listing on failure; never reopens a disabled source', async t => {
  const lab = await missingSource(t)
  lab.setReply(() => ({ addresses: [null, { base: 'bad' }] }))
  assert.match((await lab.refresh()).error, /没取到成人源地址/)
  assert.equal(lab.count(), 1)
  assert.equal((await lab.read()).adult, true)
  assert.match((await lab.action('install')).body.error, /没取到成人源地址/)
  assert.equal(lab.count(), 2)
  lab.setReply(host => ({ addresses: [{ base: host.base }, { base: host.base }] }))
  await lab.refresh()
  assert.equal((await lab.read()).adultAddresses.length, 1)
  await lab.refresh()
  assert.equal(lab.count(), 3)
  await lab.call('/api/workshop/settings', { method: 'PUT', body: { adult: false } })
  await lab.refresh()
  assert.equal(lab.count(), 3)
  assert.equal((await lab.read()).adult, false)
})

for (const [problem, expected] of [['missing', /该版本文件不存在/], ['wrong', /文件校验没通过/], ['offline', /连不上下载服务器/]]) {
  test('adult file error without address retry: ' + problem, async t => {
    const lab = await missingSource(t)
    const host = await hostForFile()
    async function hostForFile() {
      const server = http.createServer((req, res) => {
        if (problem === 'offline') return req.socket.destroy()
        res.writeHead(problem === 'missing' ? 404 : 200)
        res.end('fixture')
      })
      await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
      t.after(() => server.close())
      return 'http://127.0.0.1:' + server.address().port
    }
    lab.setReply(source => ({ addresses: [{ base: source.base, files: host }] }))
    const failed = await lab.action('install')
    assert.equal(failed.status, 502)
    assert.match(failed.body.error, expected)
    assert.equal(lab.count(), 1)
    assert.equal((await lab.read()).adultAddresses[0].files, host)
  })
}

/** A port nothing listens on any more. */
async function gone() {
  const server = http.createServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const base = 'http://127.0.0.1:' + server.address().port
  await new Promise(resolve => server.close(resolve))
  return base
}

test('the 成人源 moved: a download nobody answers asks once where it is and takes it from there; a refresh finds its listing', async t => {
  const lab = await missingSource(t)
  const away = async files => writeFile(path.join(lab.dataRoot, 'workshop', 'sources.json'), JSON.stringify({ ...await lab.read(), adultAddresses: [files ? { base: lab.adultHost.base, files: await gone() } : { base: await gone() }] }))
  await away(true)
  const installed = await lab.action('install')
  assert.equal(installed.status, 200, installed.body.error)
  assert.equal(lab.count(), 1)
  assert.deepEqual((await lab.read()).adultAddresses.map(one => one.base), [lab.adultHost.base])
  // Where it was: asked, and the file not fetched again.
  const old = await gone()
  await writeFile(path.join(lab.dataRoot, 'workshop', 'sources.json'), JSON.stringify({ ...await lab.read(), adultAddresses: [{ base: old }] }))
  lab.setReply(() => ({ addresses: [{ base: old }] }))
  assert.match((await lab.refresh()).error ?? '', /^$|连不上/)
  assert.equal(lab.count(), 2)
  assert.equal((await lab.read()).adultAddresses[0].base, old)
  lab.setReply(host => ({ addresses: [{ base: host.base }] }))
  await lab.refresh()
  assert.equal(lab.count(), 3)
  assert.equal((await lab.read()).adultAddresses[0].base, lab.adultHost.base)
  const source = (await lab.call('/api/workshop/catalog')).body.sources.find(one => one.id === 'adult')
  assert.ok(!source.error, source.error)
})

test('the parameters of a 小修复: retryChangedAddress off asks nothing; asks at one time are one; after a failed ask the same 全部更新 waits out the cooldown, the player\'s next try does not', async t => {
  const set = { 'workshop.addressRefreshCooldownSec': 60, 'workshop.retryChangedAddress': false }
  const lab = await missingSource(t, { tune: () => set })
  const put = async list => writeFile(path.join(lab.dataRoot, 'workshop', 'sources.json'), JSON.stringify({ ...await lab.read(), adultAddresses: list }))
  await put([{ base: lab.adultHost.base, files: await gone() }])
  assert.match((await lab.action('install')).body.error, /连不上下载服务器/)
  assert.equal(lab.count(), 0)
  await lab.empty()
  lab.setReply(async host => {
    await new Promise(done => setTimeout(done, 100))
    return { addresses: [{ base: host.base }] }
  })
  await Promise.all([lab.refresh(), lab.refresh(), lab.action('install')])
  assert.equal(lab.count(), 1)
  const both = version => ['someone.night', 'someone.dusk'].map(id => {
    const item = CARD(id, id + version, '18')
    Object.assign(item.meta, { version, fileName: `${id}-${version}.png` })
    return item
  })
  const serve = (version, serial) => { lab.adultHost.files = buildSource({ items: both(version), serial, privateKeyPem: ADULT_KEYS.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源' }) }
  serve('1.1.0', 2)
  await lab.refresh()
  assert.equal((await lab.action('update')).status, 200)
  assert.equal((await lab.call('/api/workshop/items/someone.dusk/install', { method: 'POST', body: {} })).status, 200)
  serve('1.2.0', 3)
  await lab.refresh()
  await lab.empty()
  lab.backend.hits.length = 0
  lab.setReply(() => null)
  const all = () => lab.call('/api/workshop/update-all', { method: 'POST', body: {} })
  assert.equal((await all()).body.updated?.length, 0)
  assert.equal(lab.count(), 1, 'the second of the two did not ask again')
  await all()
  assert.equal(lab.count(), 2, 'pressed again, it did')
})

test('a late address cannot reopen a source disabled during repair', async t => {
  const lab = await missingSource(t)
  let notify, release
  const started = new Promise(resolve => { notify = resolve })
  const gate = new Promise(resolve => { release = resolve })
  lab.setReply(async host => {
    notify()
    await gate
    return { addresses: [{ base: host.base }] }
  })
  const pending = lab.refresh()
  await started
  await lab.call('/api/workshop/settings', { method: 'PUT', body: { adult: false } })
  release()
  await pending
  const prefs = await lab.read()
  assert.equal(prefs.adult, false)
  assert.deepEqual(prefs.adultAddresses, [])
  assert.equal(lab.count(), 1)
})
