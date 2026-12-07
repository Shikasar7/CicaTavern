// 从文件装 mod (plans/35 第三节 1): a .cicamod made on this device, tried on the workshop card it names before it is
// handed in. 「本地 · 未审核」: no listing, no updates, never counted. Only on a card from the workshop (or one imported by
// hand that is a reviewed version); the same id takes the place of the one there, on or off as it was, a try-out and the
// workshop's alike; versions it names are said, not enforced. And the card picker's .cicapack comes in as a card of the
// player's own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { toCicapack } from '../server/workshop/publish.mjs'
import { crcOf, zipParts } from '../server/update/zip.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const BOOK = [{ id: 0, keys: ['雁回关'], content: '雁回关在北境。', comment: '地点', enabled: true }]
const cardPng = version => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: `第 ${version} 版的设定`, first_mes: '风沙很大。', character_book: { name: '雁回关', entries: BOOK }, extensions: {} } })
const CARD = { meta: { id: 'someone.yanhuiguan', type: 'card', name: '雁回关', version: '1.0.0', rating: '15', terms: { remix: true, repost: false, credit: true, source: '原创' }, fileName: 'someone.yanhuiguan-1.0.0.png' }, bytes: cardPng('1.0.0') }
const zipOf = files => Buffer.concat(zipParts(Object.entries(files).map(([name, data]) => ({ name, data: Buffer.from(data), when: new Date(), crc: crcOf(Buffer.from(data)) }))).parts)
const modFile = (content, more = {}) => toCicapack(zipOf({ 'mod.json': JSON.stringify({ format: 'cicatavern-mod', version: 1, for: 'someone.yanhuiguan', entries: { add: [{ keys: ['茶馆'], content, comment: '茶馆' }] }, ...more }) }))
const WORKSHOP_MOD = async () => ({ meta: { id: 'fan.tea', type: 'mod', name: '茶馆', version: '1.0.0', rating: '15', for: { id: 'someone.yanhuiguan', version: '>=1.0.0' }, fileName: 'fan.tea-1.0.0.cicamod' }, bytes: await modFile('工坊版的茶馆。') })

async function world(t, items) {
  const files = buildSource({ items, privateKeyPem: KEYS.privateKeyPem, serial: 1 })
  const asked = []
  const server = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
    asked.push(`${req.method} ${p}`)
    const body = files.get(p.slice(1))
    res.writeHead(body ? 200 : 404, { 'content-type': 'application/json' })
    res.end(body ?? '{}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const base = `http://127.0.0.1:${server.address().port}`
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-modfile-'))
  // The backend is this same server: what it is asked (an 安装计数) is seen.
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }], backend: [`${base}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const upload = async (bytes, name, query = {}) => {
    const res = await fetch(`${root}/api/workshop/mods/file?${new URLSearchParams({ name, ...query })}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-agent-tavern': '1' }, body: bytes })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  const cardText = async cardId => JSON.parse(await readFile(path.join(dataRoot, 'cards', cardId, 'card.json'), 'utf8'))
  return { call, upload, asked, cardText, root, app, dataRoot }
}

test('a .cicamod from a file goes on its workshop card as 本地 · 未审核; again replaces it; off stays off; never counted', async t => {
  const { call, upload, asked, cardText } = await world(t, [CARD])
  // No card for it yet: said which, nothing kept.
  const none = await upload(await modFile('第一版的茶馆。'), 'tea-house.cicamod')
  assert.equal(none.status, 404)
  assert.match(none.body.error, /给「雁回关」的：先从工坊装上这张卡/)
  assert.equal((await call('/api/workshop/installed')).body.items.length, 0)

  const card = (await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })).body.installed[0]
  const countedBefore = asked.filter(line => line.includes('/v1/installs')).length
  const first = await upload(await modFile('第一版的茶馆。', { forVersion: '>=2.0.0' }), 'tea-house.cicamod')
  assert.equal(first.status, 200, JSON.stringify(first.body))
  assert.equal(first.body.installed.id, 'local.tea-house')
  assert.equal(first.body.installed.status, 'local')
  assert.equal(first.body.installed.sourceName, '本地文件')
  assert.equal(first.body.installed.thirdParty, true)
  assert.equal(first.body.replaced, null)
  assert.deepEqual(first.body.notices, ['这个 mod 写的是给 >=2.0.0 版本的，你装的是 1.0.0'], 'out of the versions it names: on all the same, said')
  assert.deepEqual(first.body.installed.wants, { range: '>=2.0.0', have: '1.0.0' })
  assert.ok((await cardText(card.localId)).book.entries.some(entry => entry.content === '第一版的茶馆。'), 'on the card')
  // Held as a third-party mod's card is: its scripts off.
  assert.equal((await call('/api/cards')).body.find(one => one.id === card.localId).scriptsOff, true)

  // Turned off, then the file made again: the new one in its place, still off.
  assert.equal((await call('/api/workshop/mods/local.tea-house', { method: 'POST', body: { enabled: false } })).status, 200)
  const again = await upload(await modFile('第二版的茶馆。'), 'tea-house.cicamod')
  assert.equal(again.status, 200, JSON.stringify(again.body))
  assert.equal(again.body.replaced, 'local')
  assert.ok(again.body.notices.includes('替换了本地测试版'))
  const mods = (await call('/api/workshop/installed')).body.items.filter(one => one.type === 'mod')
  assert.deepEqual(mods.map(one => [one.id, one.enabled]), [['local.tea-house', false]], 'one, not two; off as it was')
  assert.ok(!(await cardText(card.localId)).book.entries.some(entry => /茶馆/.test(entry.content)), 'off: not on the card')
  await call('/api/workshop/mods/local.tea-house', { method: 'POST', body: { enabled: true } })
  assert.ok((await cardText(card.localId)).book.entries.some(entry => entry.content === '第二版的茶馆。'))

  // Never counted, never an update; removed like any mod.
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.equal(asked.filter(line => line.includes('/v1/installs')).length, countedBefore)
  assert.equal((await call('/api/workshop/installed')).body.items.find(one => one.id === 'local.tea-house').newer, null)
  assert.equal((await call('/api/workshop/installed/local.tea-house', { method: 'DELETE', body: {} })).status, 200)
  assert.ok(!(await cardText(card.localId)).book.entries.some(entry => /茶馆/.test(entry.content)))
})

test('the same id both ways: the workshop\'s takes a try-out\'s place and the other way round, on or off as it was', async t => {
  const { call, upload, cardText } = await world(t, [CARD, await WORKSHOP_MOD()])
  const card = (await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })).body.installed[0]
  // mod.json names its own id: the workshop item's.
  const tried = await upload(await modFile('本地试的茶馆。', { id: 'fan.tea' }), 'anything.cicamod')
  assert.equal(tried.body.installed.id, 'fan.tea')
  assert.equal(tried.body.installed.status, 'local')
  await call('/api/workshop/mods/fan.tea', { method: 'POST', body: { enabled: false } })
  // The workshop's detail does not take the try-out for itself installed.
  const detail = (await call('/api/workshop/items/fan.tea')).body
  assert.equal(detail.installed, null)
  assert.equal(detail.triedLocally, true)
  const installed = await call('/api/workshop/items/fan.tea/install', { method: 'POST', body: {} })
  assert.equal(installed.status, 200, JSON.stringify(installed.body))
  assert.equal(installed.body.replaced, 'local')
  let mods = (await call('/api/workshop/installed')).body.items.filter(one => one.type === 'mod')
  assert.deepEqual(mods.map(one => [one.id, one.source, one.enabled]), [['fan.tea', 'official', false]], 'the workshop\'s, off as the try-out was')
  // A try-out over the workshop's: said so.
  const back = await upload(await modFile('又改了一版。', { id: 'fan.tea' }), 'tea.cicamod')
  assert.equal(back.body.replaced, 'workshop')
  // The workshop's install it replaced is not 撤销's any more: undoing never takes the try-out off.
  assert.equal((await call('/api/workshop/installed')).body.undo, null)
  assert.ok(back.body.notices.includes('替换了工坊版'))
  mods = (await call('/api/workshop/installed')).body.items.filter(one => one.type === 'mod')
  assert.deepEqual(mods.map(one => [one.id, one.status, one.enabled]), [['fan.tea', 'local', false]])
  await call('/api/workshop/mods/fan.tea', { method: 'POST', body: { enabled: true } })
  assert.ok((await cardText(card.localId)).book.entries.some(entry => entry.content === '又改了一版。'))
})

test('what will not go on: not a mod, code from the web, an id another item has; the card changed here is asked about', async t => {
  const { call, upload } = await world(t, [CARD])
  const card = (await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })).body.installed[0]
  assert.match((await upload(Buffer.from('not a zip'), 'x.cicamod')).body.error, /读不出这个 mod/)
  const remote = await upload(await modFile('x', { scripts: { add: [{ name: '远程', content: 'import("https://example.invalid/x.js")' }] } }), 'remote.cicamod')
  assert.equal(remote.status, 400)
  assert.match(remote.body.error, /从网上加载代码/)
  assert.equal((await upload(await modFile('x', { id: 'someone.yanhuiguan' }), 'x.cicamod')).status, 409, 'the card\'s own id')
  // Changed here since: 409 with the choice, as the workshop's mods ask; 覆盖 goes on.
  await call(`/api/cards/${card.localId}/edit`, { method: 'PUT', body: { description: '我自己改的' } })
  const asked = await upload(await modFile('茶馆。'), 'tea.cicamod')
  assert.equal(asked.status, 409)
  assert.equal(asked.body.needsChoice, true)
  assert.equal((await call('/api/workshop/installed')).body.items.filter(one => one.type === 'mod').length, 0, 'nothing kept while asking')
  assert.equal((await upload(await modFile('茶馆。'), 'tea.cicamod', { choice: 'overwrite' })).status, 200)
})

test('the card picker\'s .cicapack: imported as a card of the player\'s own, as a .zip is', async t => {
  const { call, root } = await world(t, [])
  const manifest = JSON.stringify({ format: 'cicatavern-card-pack', version: 1, name: '茶馆说书人', card: 'card.png', parts: [] })
  const pack = await toCicapack(zipOf({ 'card.png': writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '茶馆说书人', description: '说书。', first_mes: '今天讲哪一段？', extensions: {} } }), 'cicatavern-pack.json': manifest }))
  const sent = await (await fetch(`${root}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: pack })).json()
  assert.equal(sent.name, '茶馆说书人')
  const card = (await call('/api/cards/import', { method: 'POST', body: { pack: sent.pack } })).body
  assert.equal(card.name, '茶馆说书人')
  assert.equal((await call('/api/workshop/installed')).body.items.length, 0, 'not among what the workshop installed')
  const page = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
  assert.match(/id="import-input" accept="([^"]+)"/.exec(page)[1], /\.cicapack/)
  assert.match(await readFile(new URL('../web/app.js', import.meta.url), 'utf8'), /\\\.\(zip\|cicapack\|charx\)\$/)
})

test('已安装 shows the way in, and a try-out as 本地 · 未审核 with what it says of versions, no 详情 (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { call, upload, root } = await world(t, [CARD])
  await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })
  assert.equal((await upload(await modFile('茶馆。', { forVersion: '>=2.0.0' }), 'tea-house.cicamod')).status, 200)
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const until = async (expression, ms = 45000) => { // GitHub's builders are slow
    const end = Date.now() + ms
    for (;;) {
      const value = await page.evaluate(expression).catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`timed out: ${expression}`)
      await new Promise(resolve => setTimeout(resolve, 150))
    }
  }
  await new Promise(resolve => setTimeout(resolve, 2000))
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.getElementById('workshop-open').click()")
  await until("document.querySelector('.workshop-dialog .ws-tabs [data-tab=installed]')")
  await page.evaluate("document.querySelector('.workshop-dialog .ws-tabs [data-tab=installed]').click()")
  await until("document.querySelector('.workshop-dialog .ws-mod')")
  assert.equal(await page.evaluate("document.querySelector('.workshop-dialog .ws-mod-file button').textContent"), '从文件装 mod…')
  const row = await page.evaluate("(() => { const mod = document.querySelector('.workshop-dialog .ws-mod'); return { text: mod.textContent, buttons: [...mod.querySelectorAll('button')].map(b => b.textContent) } })()")
  assert.match(row.text, /本地 · 未审核/)
  assert.match(row.text, /这个 mod 写的是给 >=2\.0\.0 版本的，你装的是 1\.0\.0/)
  assert.match(row.text, /从本机文件装的，没有经过审核/)
  assert.ok(!row.buttons.includes('详情'), 'nothing in the workshop to show')
  assert.ok(row.buttons.includes('卸载'))
})

// ─── the release review on 5e29318 ───────────────────────────────────────

test('撤销 after a mod from a file: never takes the card it is on away (a new id on the card just installed)', async t => {
  const { call, upload, cardText } = await world(t, [CARD])
  const card = (await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })).body.installed[0]
  assert.deepEqual((await call('/api/workshop/installed')).body.undo.ids, ['someone.yanhuiguan'])
  assert.equal((await upload(await modFile('茶馆。'), 'tea-house.cicamod')).status, 200)
  assert.equal((await call('/api/workshop/installed')).body.undo, null, '撤销 is gone with the mod from a file')
  await call('/api/workshop/undo', { method: 'POST' })
  assert.ok((await cardText(card.localId)).book.entries.some(entry => entry.content === '茶馆。'), 'the card and its mod both still there')
  assert.ok((await call('/api/workshop/installed')).body.items.some(one => one.id === 'someone.yanhuiguan'))
})

test('the workshop takes a try-out\'s place only as the same mod for the same card; else the id is taken (409)', async t => {
  const OTHER_CARD = { meta: { ...CARD.meta, id: 'someone.other', name: '别的卡', fileName: 'someone.other-1.0.0.png' }, bytes: cardPng('2.0.0') }
  const forOther = { meta: { id: 'fan.tea', type: 'mod', name: '茶馆', version: '1.0.0', rating: '15', for: { id: 'someone.other', version: '>=1.0.0' }, fileName: 'fan.tea-1.0.0.cicamod' }, bytes: await toCicapack(zipOf({ 'mod.json': JSON.stringify({ format: 'cicatavern-mod', version: 1, for: 'someone.other', entries: { add: [{ keys: ['茶'], content: '另一张卡的茶馆。', comment: '茶' }] } }) })) }
  const { call, upload } = await world(t, [CARD, OTHER_CARD, forOther])
  await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })
  await call('/api/workshop/items/someone.other/install', { method: 'POST', body: {} })
  assert.equal((await upload(await modFile('本地试的茶馆。', { id: 'fan.tea' }), 'tea.cicamod')).status, 200)
  // The workshop's fan.tea is for another card: not this try-out's place.
  assert.notEqual((await call('/api/workshop/items/fan.tea')).body.triedLocally, true)
  const refused = await call('/api/workshop/items/fan.tea/install', { method: 'POST', body: {} })
  assert.equal(refused.status, 409, JSON.stringify(refused.body))
  assert.match(refused.body.error, /编号「fan.tea」已经被另一个装过的条目用了/)
  const kept = (await call('/api/workshop/installed')).body.items.find(one => one.id === 'fan.tea')
  assert.deepEqual([kept.source, kept.for], ['local', 'someone.yanhuiguan'], 'the try-out stays as it was')
})

test('a mod from a file unpacking past what a third-party one may (200 MB; the official sources take 1000): taken, and put on again when switched, by the same limit', async t => {
  const { call, upload, cardText } = await world(t, [CARD])
  const card = (await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })).body.installed[0]
  const big = await toCicapack(zipOf({ 'mod.json': JSON.stringify({ format: 'cicatavern-mod', version: 1, for: 'someone.yanhuiguan', entries: { add: [{ keys: ['大'], content: '很大的茶馆。', comment: '大' }] } }), 'padding.bin': Buffer.alloc(201 * 1024 * 1024) }))
  const put = await upload(big, 'big.cicamod')
  assert.equal(put.status, 200, JSON.stringify(put.body))
  assert.equal((await call('/api/workshop/mods/local.big', { method: 'POST', body: { enabled: false } })).status, 200)
  const on = await call('/api/workshop/mods/local.big', { method: 'POST', body: { enabled: true } })
  assert.equal(on.status, 200, JSON.stringify(on.body))
  assert.ok((await cardText(card.localId)).book.entries.some(entry => entry.content === '很大的茶馆。'))
})

test('a mod from a file made again: one copy kept, the old one gone', async t => {
  const { call, upload, dataRoot } = await world(t, [CARD])
  await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })
  const files = () => readdir(path.join(dataRoot, 'workshop', 'cache', 'local', 'files')).catch(() => [])
  await upload(await modFile('第一版。'), 'tea.cicamod')
  await upload(await modFile('第二版。'), 'tea.cicamod')
  assert.equal((await files()).length, 1, `kept: ${(await files()).join(', ')}`)
})

test('清缓存 keeps what came from a file (nothing could fetch it again): the mod switches as before', async t => {
  const { call, upload, cardText, app, dataRoot } = await world(t, [CARD])
  const card = (await call('/api/workshop/items/someone.yanhuiguan/install', { method: 'POST', body: {} })).body.installed[0]
  await upload(await modFile('第二版。'), 'tea.cicamod')
  await app.workshop.clearCache()
  assert.equal((await readdir(path.join(dataRoot, 'workshop', 'cache', 'local', 'files')).catch(() => [])).length, 1)
  assert.equal((await call('/api/workshop/mods/local.tea', { method: 'POST', body: { enabled: false } })).status, 200)
  const again = await call('/api/workshop/mods/local.tea', { method: 'POST', body: { enabled: true } })
  assert.equal(again.status, 200, JSON.stringify(again.body))
  assert.ok((await cardText(card.localId)).book.entries.some(entry => entry.content === '第二版。'))
})
