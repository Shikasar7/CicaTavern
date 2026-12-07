// 外观库 (server/looks.mjs, plans/19 第八节 4.2): a card's 定制外观 kept apart with its decorations, tried on another card
// as the draft of its 定制外观, written to a file and read back (cleaned as a card's look is), and a look from the
// workshop. Nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const PIC = `data:image/png;base64,${PNG.toString('base64')}`
const KEYS = newKeyPair()
const BAR = { title: '状态', fields: [{ path: '主角.生命', label: '生命', show: 'meter', min: 0, max: 100 }] }
const SKIN = { name: '借书卡', css: '.status-bar { border: 2px dashed #8a6d3b; background-image: var(--pic-decor-corner) }\n.status-title::before { content: "№ " }' }
const card = (name, statusBar) => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: name, first_mes: '你好。', extensions: { cicatavern: { status_bar: statusBar } } } }).toString('base64')

async function app(t, sources = []) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-looks-'))
  const tavern = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources } })
  const server = await tavern.listen({ port: 0 })
  t.after(async () => {
    tavern.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  return { call, base }
}

test('外观库: a card\'s look kept with its decoration, tried on another card as its draft, out to a file and back', async t => {
  const { call, base } = await app(t)
  const a = (await call('/api/cards/import', { method: 'POST', body: { filename: 'a.png', data: card('甲', { ...BAR, skin: SKIN }) } })).body
  await call(`/api/cards/${a.id}/look-pictures`, { method: 'PUT', body: { token: '--pic-decor-corner', image: PIC } })
  const b = (await call('/api/cards/import', { method: 'POST', body: { filename: 'b.png', data: card('乙', BAR) } })).body
  assert.equal((await call('/api/looks', { method: 'POST', body: { cardId: b.id } })).status, 400, 'a card without a look has nothing to keep')

  const kept = (await call('/api/looks', { method: 'POST', body: { cardId: a.id } })).body
  assert.equal(kept.name, '借书卡')
  assert.deepEqual(kept.decor, ['--pic-decor-corner'])

  const draft = (await call(`/api/looks/${kept.id}/try`, { method: 'POST', body: { cardId: b.id } })).body
  assert.equal(draft.skin.name, '借书卡')
  assert.match(draft.skin.css, /dashed/)
  assert.ok((await call(`/api/cards/${b.id}/look-pictures`)).body.pictures.some(one => one.token === '--pic-decor-corner'), 'its decoration came along')
  assert.equal((await call(`/api/cards/${b.id}/edit`)).body.statusBar?.skin ?? null, null, 'nothing in the card till it is worn and saved')

  const file = (await call(`/api/looks/${kept.id}/file`)).body
  assert.equal(file.format, 'cicatavern-look')
  assert.match(file.pictures['--pic-decor-corner'], /^data:image\/png;base64,/)
  // A file whose styles load things from the web: cleaned as a card's look is.
  const dirty = { ...file, name: '外来的', skin: { ...file.skin, css: `@import url("https://evil.example/x.css");\n${file.skin.css}\n.status-bar { background: url("https://evil.example/a.png") }` } }
  const read = (await call('/api/looks/import', { method: 'POST', body: { json: dirty } })).body
  const again = (await call(`/api/looks/${read.id}/file`)).body
  assert.doesNotMatch(again.skin.css, /evil\.example|@import/)
  assert.match(again.skin.css, /dashed/)

  const previews = (await call(`/api/looks/${kept.id}/previews`, { method: 'PUT', body: { images: [PIC, PIC] } })).body.previews
  assert.equal(previews.length, 2)
  assert.equal((await fetch(`${base}${previews[0]}`)).status, 200)
  await call(`/api/looks/${kept.id}`, { method: 'DELETE' })
  assert.deepEqual((await call('/api/looks')).body.map(one => one.name), ['外来的'])
})

test('a 状态栏外观 from the workshop goes into 外观库', async t => {
  const look = { format: 'cicatavern-look', version: 1, name: '借书卡', skin: SKIN, pictures: { '--pic-decor-corner': PIC } }
  const files = buildSource({ items: [{ meta: { id: 'fan.library-card', type: 'look', name: '借书卡', version: '1.0.0', rating: 'all', fileName: 'fan.library-card-1.0.0.json' }, bytes: Buffer.from(JSON.stringify(look)) }], privateKeyPem: KEYS.privateKeyPem })
  const server = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const { call } = await app(t, [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${server.address().port}` }] }])
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const catalog = (await call('/api/workshop/refresh', { method: 'POST' })).body
  assert.equal(catalog.items[0].contains.pictures, 1)
  await call('/api/workshop/items/fan.library-card/install', { method: 'POST', body: {} })
  const list = (await call('/api/looks')).body
  assert.deepEqual([list[0].name, list[0].decor], ['借书卡', ['--pic-decor-corner']])
  assert.equal((await call('/api/workshop/installed')).body.items[0].status, 'latest')
})
