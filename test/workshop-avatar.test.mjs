// 头像 (plans/19 第十三节 4), the app's side: what the page hands in is checked again here (webp or png by its first
// bytes, at most 200 KB) before it goes to the backend; avatars are fetched by this server and kept, checked against their
// name, and the page shows them only from here (never the backend's address), the first letter of the name when one does
// not load. The backend's rules (3 a day, reports, admins, account deletion) are tested in its repository.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { avatarKind } from '../server/workshop/avatars.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([30, 0, 0, 0]), Buffer.from('WEBPVP8L'), Buffer.alloc(18)])
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const KEYS = newKeyPair()
const CARD = (id, name) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.png` }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: 'x', first_mes: '你好', extensions: {} } }) })

async function serve(t, handler) {
  const server = http.createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

/** The app, a source with one item of `me`, and a fake backend whose avatars are `stored` (sha → bytes). */
async function world(t, { stored = new Map(), avatarOf = () => null } = {}) {
  const hits = []
  const files = buildSource({ items: [CARD('me.yanhuiguan', '雁回关')], privateKeyPem: KEYS.privateKeyPem })
  const source = await serve(t, (req, res) => {
    const found = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(found ? 200 : 404)
    res.end(found ?? undefined)
  })
  const backend = await serve(t, async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    hits.push({ method: req.method, path: url.pathname, body })
    const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    const avatar = /^\/v1\/avatars\/([a-f0-9]{64})$/.exec(url.pathname)
    if (avatar) {
      const bytes = stored.get(avatar[1])
      res.writeHead(bytes ? 200 : 404, { 'content-type': bytes ? 'image/png' : 'application/json' })
      return res.end(bytes ?? '{"error":"not-found"}')
    }
    if (url.pathname === '/v1/me/avatar') {
      if (req.method === 'PUT') stored.set(sha(body), body)
      return json({ identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', avatar: req.method === 'PUT' ? sha(body) : null } })
    }
    if (url.pathname === '/v1/me') return json({ identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', avatar: avatarOf('me'), role: 'user' }, notices: 0 })
    if (url.pathname.startsWith('/v1/authors/')) return json({ handle: 'me', name: '雨夜写卡人', about: '', since: '2026-11-01', keys: [], followers: 0, avatar: avatarOf('me') })
    if (url.pathname.endsWith('/comments')) return json({ comments: [{ id: 'c1', author: { uid: 'u2', handle: 'fan', name: '路人', avatar: avatarOf('fan') }, text: '好玩！', at: '2026-12-06T08:00:00.000Z', edited: false, useful: 0, state: 'shown', pinned: false, replies: [] }], count: 1 })
    if (url.pathname === '/v1/stats') return json({ at: '2026-12-06', items: {} })
    if (url.pathname === '/v1/last-comments') return json({ items: {} })
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-avatar-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', role: 'user' } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source }] }], backend: [`${backend}/v1`] } })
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
    const type = res.headers.get('content-type') ?? ''
    return { status: res.status, headers: res.headers, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) }
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  return { root, call, hits, backend, stored }
}

test('头像: a webp or png (by its first bytes) of at most 200 KB goes to the backend as it is; anything else is refused here', async t => {
  assert.equal(avatarKind(PNG), 'png')
  assert.equal(avatarKind(WEBP), 'webp')
  assert.equal(avatarKind(Buffer.from('\xff\xd8\xff\xe0 a jpeg', 'latin1')), null)
  const { call, hits } = await world(t)
  const put = await call('/api/workshop/me/avatar', { method: 'PUT', body: { data: PNG.toString('base64') } })
  assert.equal(put.status, 200)
  assert.equal(put.body.identity.avatar, sha(PNG))
  assert.deepEqual(hits.filter(hit => hit.path === '/v1/me/avatar').map(hit => [hit.method, sha(hit.body)]), [['PUT', sha(PNG)]], 'the bytes as they were')
  // A JPEG, or text dressed as an image: refused before the backend is asked.
  const before = hits.length
  assert.equal((await call('/api/workshop/me/avatar', { method: 'PUT', body: { data: Buffer.from('\xff\xd8\xff\xe0jpeg', 'latin1').toString('base64') } })).status, 400)
  assert.equal((await call('/api/workshop/me/avatar', { method: 'PUT', body: { data: Buffer.from('image/png, honest').toString('base64') } })).status, 400)
  const big = Buffer.concat([PNG, Buffer.alloc(200 * 1024)])
  assert.equal((await call('/api/workshop/me/avatar', { method: 'PUT', body: { data: big.toString('base64') } })).status, 413)
  assert.equal(hits.length, before)
  // 恢复默认.
  assert.equal((await call('/api/workshop/me/avatar', { method: 'DELETE' })).body.identity.avatar, null)
})

test('头像 shown from here: fetched once and kept, served as an image that cannot be sniffed as anything else; bytes that are not what the name says are refused', async t => {
  const good = sha(PNG)
  const stored = new Map([[good, PNG], ['f'.repeat(64), Buffer.from('not the image named')]])
  const { call, hits } = await world(t, { stored })
  let got = await call(`/api/workshop/avatar/${good}`)
  assert.equal(got.status, 200)
  assert.equal(got.headers.get('content-type'), 'image/png')
  assert.equal(got.headers.get('x-content-type-options'), 'nosniff')
  assert.match(got.headers.get('content-disposition') ?? '', /inline/)
  assert.ok(PNG.equals(got.body))
  got = await call(`/api/workshop/avatar/${good}`)
  assert.equal(hits.filter(hit => hit.path === `/v1/avatars/${good}`).length, 1, 'kept after the first time')
  assert.equal((await call(`/api/workshop/avatar/${'f'.repeat(64)}`)).status, 404)
  assert.equal((await call(`/api/workshop/avatar/${'a'.repeat(64)}`)).status, 404, 'none there')
  assert.equal((await call('/api/workshop/avatar/../../x')).status, 404)
})

test('头像 in the window: an item\'s author line and its comments show it from this app only, never the backend\'s address; one that does not load shows the first letter (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const mine = sha(PNG)
  const missing = 'e'.repeat(64)
  const { root, backend } = await world(t, { stored: new Map([[mine, PNG]]), avatarOf: handle => (handle === 'me' ? mine : missing) })
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // Each step waits for what it needs, never a set time (it failed now and then on a busy machine: the tile not drawn
  // yet when clicked, the comment's picture read before it had failed to load).
  await page.click('#workshop-open')
  await page.click('.workshop-dialog[open] .ws-tile')
  const seen = await page.once(
    "document.querySelector('.workshop-dialog[open] .ws-author-line .ws-avatar img') && document.querySelector('.workshop-dialog[open] .ws-comment-head .ws-avatar:not(:has(img))')",
    "{ line: document.querySelector('.workshop-dialog[open] .ws-author-line .ws-avatar img').getAttribute('src'), comment: (c => ({ img: Boolean(c.querySelector('img')), text: c.textContent }))(document.querySelector('.workshop-dialog[open] .ws-comment-head .ws-avatar')) }",
  ).catch(async error => {
    throw new Error(`${error.message}
${await page.evaluate("document.querySelector('.workshop-dialog')?.innerText.slice(0, 600)")}`)
  })
  assert.equal(seen.line, `/api/workshop/avatar/${mine}`, 'the author line: from this app')
  assert.deepEqual(seen.comment, { img: false, text: '路' }, 'the one that does not load: the first letter')
  // Listed once it has come, which on a busy machine is after the picture is in the page.
  await page.until(`performance.getEntriesByType('resource').some(entry => entry.name.endsWith('/api/workshop/avatar/${mine}'))`, 10000)
  // Nothing the page loaded came from the backend's address.
  const loaded = await page.evaluate('performance.getEntriesByType("resource").map(entry => entry.name)')
  assert.deepEqual(loaded.filter(name => name.startsWith(backend)), [])
  assert.ok(loaded.some(name => name.endsWith(`/api/workshop/avatar/${mine}`)))
})
