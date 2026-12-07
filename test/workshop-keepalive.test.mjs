// The workshop's connections kept open between requests (an Android phone's report, 2026-12-07: 我的 and 关注 slow).
// Node 18 (the phone app's) does not keep connections unless asked; Node 24 (here) does by default, so the default is
// put back to Node 18's for these tests: what is counted is what the workshop asks for itself. One connection for a
// page's several calls to the backend; the sources' small reads share theirs; a kept connection the server had just
// closed is tried again on a new one for a GET, never for a POST.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import https from 'node:https'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createBackend } from '../server/workshop/backend.mjs'
import { staleReuse } from '../server/workshop/agents.mjs'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

/** Node 18's default for the test's length: no connection kept unless an agent asks for it. */
function likeNode18(t) {
  const before = [http.globalAgent, https.globalAgent]
  http.globalAgent = new http.Agent({ keepAlive: false })
  https.globalAgent = new https.Agent({ keepAlive: false })
  t.after(() => {
    http.globalAgent.destroy()
    https.globalAgent.destroy()
    ;[http.globalAgent, https.globalAgent] = before
  })
}

async function counted(t, handler) {
  const state = { connections: 0, requests: 0 }
  const server = http.createServer((req, res) => {
    state.requests += 1
    handler(req, res, state)
  })
  server.on('connection', () => { state.connections += 1 })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

const json = (res, value) => {
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(value))
}

test('the backend: a page\'s several calls go on one connection, kept open between them', async t => {
  likeNode18(t)
  const server = await counted(t, (req, res) => json(res, { handle: 'someone', name: '江湖写手' }))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-keepalive-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const backend = createBackend({ root, addresses: () => [`${server.base}/v1`] })
  for (const handle of ['a', 'b', 'c', 'd']) assert.equal((await backend.author(handle)).handle, 'someone')
  assert.equal(server.requests, 4)
  assert.equal(server.connections, 1, 'one handshake for the four')
})

test('the backend: a kept connection the server had closed is tried again for a GET, not for a POST', async t => {
  likeNode18(t)
  let drop = 0
  const server = await counted(t, (req, res) => {
    // The next request to come is dropped as it arrives on its (kept) connection, once per `drop`.
    if (drop > 0 && req.url !== '/v1/authors/warm') {
      drop -= 1
      req.socket.destroy()
      return
    }
    json(res, req.method === 'POST' ? { ok: true } : { handle: 'someone' })
  })
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-keepalive-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const backend = createBackend({ root, addresses: () => [`${server.base}/v1`] })
  await backend.author('warm')
  drop = 1
  assert.equal((await backend.author('again')).handle, 'someone', 'the GET went again on a new connection')
  await backend.author('warm')
  drop = 1
  const before = server.requests
  await assert.rejects(backend.installs(['someone.yanhuiguan']), /连不上工坊后端/)
  assert.equal(server.requests - before, 1, 'the POST was not sent twice')
})

test('the sources: a listing and its pictures read on kept connections, not one each', async t => {
  likeNode18(t)
  const keys = newKeyPair()
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
  const items = ['a', 'b', 'c'].map(slug => ({ meta: { id: `someone.${slug}`, type: 'card', name: slug, version: '1.0.0', rating: 'all', fileName: `someone.${slug}-1.0.0.png` }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: slug, description: slug, first_mes: '你好。', extensions: {} } }) }))
  const files = buildSource({ items, privateKeyPem: keys.privateKeyPem })
  const source = await counted(t, (req, res) => {
    const found = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(found ? 200 : 404, found ? { 'content-length': found.length } : {})
    res.end(found ?? undefined)
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-keepalive-app-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [keys.publicKey], addresses: [{ name: 'a', base: source.base }] }], backend: ['http://127.0.0.1:9/v1'] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = (pathname, method = 'GET') => fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: method === 'POST' ? '{}' : undefined })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST')
  const catalog = await (await call('/api/workshop/refresh', 'POST')).json()
  assert.equal(catalog.items.length, 3)
  assert.ok(source.requests >= 3, `read: ${source.requests}`)
  assert.ok(source.connections <= 2, `${source.connections} connections for ${source.requests} reads (the header and its signature at once, then the rest on those)`)
})

test('a dropped kept connection is asked again for GET and HEAD only: a PUT or DELETE may have gone through (the release review)', () => {
  const req = { reusedSocket: true }
  const dropped = { code: 'ECONNRESET' }
  for (const method of ['GET', 'HEAD', 'get']) assert.equal(staleReuse(req, dropped, method), true, method)
  for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal(staleReuse(req, dropped, method), false, method)
  assert.equal(staleReuse({ reusedSocket: false }, dropped, 'GET'), false, 'a new connection is not retried')
})
