// 喜欢 shown beside 装了 (the player's ask, 2026-12-08: 「现在似乎只显示安装次数不显示喜欢次数？也加上吧」): an official
// item shows both of its daily numbers, 0 included (one the backend's numbers leave out has 0 and 0); a third-party one
// none. The details say 「N 人喜欢」 always, a like made says the number moves once a day, and 已安装 says both too.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const card = (id, name) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating: 'all', summary: `${name}的故事。`, tags: [], fileName: `${id}-1.0.0.png` }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: name, first_mes: '你好。', extensions: {} } }) })

async function serve(t, handler) {
  const server = http.createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

async function world(t) {
  const files = buildSource({ items: [card('someone.yanhuiguan', '雁回关'), card('someone.rain', '雨巷书店')], privateKeyPem: KEYS.privateKeyPem })
  const source = await serve(t, (req, res) => {
    const found = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(found ? 200 : 404)
    res.end(found ?? undefined)
  })
  const liked = new Set()
  const backend = await serve(t, (req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (p === '/v1/me') return json({ identity: { uid: 'u1', handle: 'me', name: '读者', avatar: null, role: 'user', since: '2026-12-05', about: '' }, notices: 0 })
    if (p === '/v1/me/creator') return json({ level: { code: 'l1', name: '新人' }, score: 0, next: null, title: null, titles: [], achievements: [], discord: {} })
    if (p.startsWith('/v1/authors/')) return json({ handle: 'someone', name: '江湖写手', about: '', since: '2026-11-20', followers: 0, keys: [], avatar: null })
    if (p.endsWith('/comments')) return json({ comments: [], count: 0 })
    if (p === '/v1/submissions') return json({ submissions: [] })
    if (p === '/v1/notices') return json({ notices: [] })
    if (p === '/v1/likes') return json({ items: [...liked] })
    if (p.startsWith('/v1/likes/')) {
      const id = decodeURIComponent(p.slice('/v1/likes/'.length))
      if (req.method === 'PUT') liked.add(id)
      else liked.delete(id)
      return json({ ok: true })
    }
    // The daily numbers list only what is above 0: 雨巷书店 is not in them.
    if (p === '/v1/stats') return json({ at: '2026-12-08', items: { 'someone.yanhuiguan': { installs: 5, likes: 0 } } })
    if (p === '/v1/last-comments') return json({ items: {} })
    if (p === '/v1/installs') return json({ ok: true })
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-likes-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'me', name: '读者', role: 'user', since: '2026-12-05' } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source }] }], backend: [`${backend}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method = 'GET', body) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST', {})
  await call('/api/workshop/refresh', 'POST')
  return { root, call }
}

test('an official item left out of the daily numbers has 0 and 0, not none', async t => {
  const { call } = await world(t)
  const items = (await call('/api/workshop/catalog')).items
  assert.deepEqual(Object.fromEntries(items.map(item => [item.id, item.counts])), { 'someone.yanhuiguan': { installs: 5, likes: 0 }, 'someone.rain': { installs: 0, likes: 0 } })
})

test('装了 and ♥ on the tiles, N 人喜欢 in the details, the once-a-day line after a like, both in 已安装 (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call } = await world(t)
  await call('/api/workshop/items/someone.yanhuiguan/install', 'POST', {})
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.click('#workshop-open')
  const metas = JSON.parse(await page.until("(() => { const tiles = [...document.querySelectorAll('.workshop-dialog .ws-tile')]; if (tiles.length < 2) return null; return JSON.stringify(Object.fromEntries(tiles.map(tile => [tile.querySelector('strong').textContent, tile.querySelector('.ws-tile-meta').textContent]))) })()"))
  assert.match(metas['雁回关'], /装了 5 次 · ♥ 0/)
  assert.match(metas['雨巷书店'], /装了 0 次 · ♥ 0/)

  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog .ws-tile')].find(tile => tile.textContent.includes('雨巷书店'))")
  const hero = JSON.parse(await page.until("(() => { const stats = document.querySelector('.workshop-dialog .ws-hero-stats'); const like = document.querySelector('.workshop-dialog .ws-like'); return stats && like ? JSON.stringify({ stats: stats.textContent, title: like.title, note: Boolean(document.querySelector('.ws-like-note')) }) : null })()"))
  assert.match(hero.stats, /装了 0 次 · 0 人喜欢/)
  assert.match(hero.title, /喜欢数每天更新一次/)
  assert.equal(hero.note, false, 'no line before a like')
  await page.click('.workshop-dialog .ws-like')
  assert.equal(await page.until("document.querySelector('.workshop-dialog .ws-like.on') && document.querySelector('.workshop-dialog .ws-like-note')?.textContent"), '喜欢数每天更新一次')

  await page.click('.workshop-dialog [data-tab="installed"]')
  const meta = await page.until("[...document.querySelectorAll('.workshop-dialog .ws-installed .ws-tile-meta')].map(one => one.textContent).find(text => text.includes('装了')) ?? null")
  assert.match(meta, /装了 5 次 · ♥ 0/)
})
