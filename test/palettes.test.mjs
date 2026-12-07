// 我的配色 (server/palettes.mjs, plans/19 第八节 4.1): saved, worn, written to a file and read back, and a 配色 from the
// workshop. Nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const half = (bg, ink, accent) => ({ bg, pane: bg, surface: bg, raised: bg, line: '#888888', 'line-soft': '#999999', ink, muted: '#777777', faint: '#999999', accent, 'accent-ink': '#ffffff', lamp: accent })
const LIGHT = half('#f6f1e7', '#2b2520', '#a0522d')
const DARK = half('#1c1a17', '#ece4d6', '#d08a5a')

async function app(t, sources = []) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-palettes-'))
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

test('我的配色: saved with the backdrop worn, worn again (with it or colours only), written to a file and read back', async t => {
  const { call } = await app(t)
  await call('/api/appearance/backdrop', { method: 'PUT', body: { image: `data:image/png;base64,${PNG.toString('base64')}` } })
  const saved = (await call('/api/palettes', { method: 'POST', body: { name: '秋天的旧书店', light: LIGHT, dark: DARK, withBackdrop: true } })).body
  assert.equal(saved.name, '秋天的旧书店')
  assert.match(saved.backdrop, /^palette-/)
  assert.equal((await call('/api/palettes', { method: 'POST', body: { name: 'x', light: { bg: '#fff' }, dark: DARK } })).status, 400, 'twelve colours each')

  // Another backdrop worn since: wearing the palette brings its own picture back, as a copy.
  await call('/api/appearance/backdrop', { method: 'DELETE' })
  let worn = (await call(`/api/palettes/${saved.id}/use`, { method: 'POST', body: {} })).body.appearance
  assert.equal(worn.style, 'custom')
  assert.equal(worn.custom.light.bg, '#f6f1e7')
  assert.match(worn.backdrop, /^backdrop-/)
  await call('/api/appearance/backdrop', { method: 'DELETE' })
  worn = (await call(`/api/palettes/${saved.id}/use`, { method: 'POST', body: { colorsOnly: true } })).body.appearance
  assert.equal(worn.backdrop, '', 'colours only: no picture')
  assert.equal((await call('/api/palettes')).body[0].backdrop, saved.backdrop, 'its own picture stays when the worn one goes')

  const file = (await call(`/api/palettes/${saved.id}/file`)).body
  assert.equal(file.format, 'cicatavern-palette')
  assert.match(file.backdrop, /^data:image\/png;base64,/)
  const back = (await call('/api/palettes/import', { method: 'POST', body: { json: file } })).body
  assert.equal(back.name, '秋天的旧书店')
  assert.equal((await call('/api/palettes/import', { method: 'POST', body: { json: { format: 'something-else' } } })).status, 400)
  await call(`/api/palettes/${saved.id}`, { method: 'DELETE' })
  assert.deepEqual((await call('/api/palettes')).body.map(one => one.id), [back.id])
})

test('a 配色 from the workshop: listed with its colours, installed into 我的配色, not worn', async t => {
  const palette = { format: 'cicatavern-palette', version: 1, name: '雨夜茶馆', light: LIGHT, dark: DARK }
  const files = buildSource({ items: [{ meta: { id: 'fan.rain-tea', type: 'palette', name: '雨夜茶馆', version: '1.0.0', rating: 'all', fileName: 'fan.rain-tea-1.0.0.json' }, bytes: Buffer.from(JSON.stringify(palette)) }], privateKeyPem: KEYS.privateKeyPem })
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
  assert.equal(catalog.items[0].swatch.light.bg, '#f6f1e7')
  const before = (await call('/api/settings')).body.appearance.style
  await call('/api/workshop/items/fan.rain-tea/install', { method: 'POST', body: {} })
  assert.deepEqual((await call('/api/palettes')).body.map(one => one.name), ['雨夜茶馆'])
  assert.equal((await call('/api/settings')).body.appearance.style, before, 'installing does not wear it')
  assert.equal((await call('/api/workshop/installed')).body.items[0].status, 'latest')
})
