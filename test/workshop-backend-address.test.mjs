// 工坊后端的地址只有一个来处 (2026-12-06, the player's test instance): the official listing names backend A, the built-in
// default is B. Every call to the backend — logging in and its polling, the account, comments, likes, follows, polls,
// 投稿 and its uploads, notices, counts — goes to A: in the run that read the listing, after a restart before the
// listing is read again, and with the cache gone. B is never asked. Two fake backends on this machine record what they get.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const CARD = { meta: { id: 'someone.yanhuiguan', type: 'card', name: '雁回关', version: '1.0.0', rating: '15', fileName: 'someone.yanhuiguan-1.0.0.png' }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '雁回关', description: '边关', first_mes: '起风了。', extensions: {} } }) }

/** A server on this machine: files from a Map, or (a backend) a JSON answer for anything, each request recorded. */
async function host(t, files = null) {
  const state = { hits: [] }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    for await (const chunk of req) void chunk
    state.hits.push(`${req.method} ${url.pathname}`)
    if (files) {
      const body = files.get(decodeURIComponent(url.pathname.slice(1)))
      res.writeHead(body ? 200 : 404)
      return res.end(body ?? undefined)
    }
    const route = url.pathname.replace(/^\/v1/, '')
    const answer = route === '/login/oauth/start' ? { url: 'https://example.invalid/authorize', state: 's'.repeat(48) }
      : route === '/login/oauth/poll' ? { waiting: true }
        : route === '/login/email' ? { ticket: 't' }
          : route === '/login/email/verify' ? { token: 'session-token-for-test', identity: { uid: 'u_1', handle: 'demo', name: '演示', keys: [] } }
            : route === '/me' ? { identity: { uid: 'u_1', handle: 'demo', name: '演示', keys: [] } }
              : {}
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(answer))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function tavern(t, dataRoot, workshop) {
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop })
  const server = await app.listen({ port: 0 })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  const close = async () => {
    app.network.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
  }
  return { call, close }
}

/** Every route of the app that talks to the backend, called once (answers do not matter, where they went does). */
async function everything(call) {
  await call('/api/workshop/login/email', { method: 'POST', body: { email: 'demo@example.com' } })
  await call('/api/workshop/login/resend', { method: 'POST', body: { ticket: 't', via: 'other' } })
  await call('/api/workshop/login/oauth', { method: 'POST', body: { provider: 'github' } })
  await call('/api/workshop/login/oauth/poll', { method: 'POST', body: { state: 's'.repeat(48) } })
  await call('/api/workshop/login/verify', { method: 'POST', body: { ticket: 't', code: '123456' } })
  await call('/api/workshop/account')
  await call('/api/workshop/me')
  await call('/api/workshop/me', { method: 'PUT', body: { about: '你好' } })
  await call('/api/workshop/sessions')
  await call('/api/workshop/likes')
  await call('/api/workshop/likes/someone.yanhuiguan', { method: 'PUT' })
  await call('/api/workshop/likes/someone.yanhuiguan', { method: 'DELETE' })
  await call('/api/workshop/items/someone.yanhuiguan/comments')
  await call('/api/workshop/items/someone.yanhuiguan/comments', { method: 'POST', body: { text: '好卡' } })
  await call('/api/workshop/comments/c1', { method: 'PUT', body: { text: '好卡！' } })
  await call('/api/workshop/comments/c1/useful', { method: 'PUT' })
  await call('/api/workshop/comments/c1/report', { method: 'POST', body: { reason: 'spam' } })
  await call('/api/workshop/comments/c1', { method: 'DELETE' })
  await call('/api/workshop/authors/demo')
  await call('/api/workshop/follows')
  await call('/api/workshop/follows/demo', { method: 'PUT' })
  await call('/api/workshop/polls/p1')
  await call('/api/workshop/polls/p1', { method: 'PUT', body: { choice: 0 } })
  await call('/api/workshop/error-reports', { method: 'POST', body: { text: '出错了' } })
  await call('/api/workshop/published')
  await call('/api/workshop/submissions/s1', { method: 'DELETE' })
  await call('/api/workshop/appeal', { method: 'POST', body: { submission: 's1', text: '请再看看' } })
  await call('/api/workshop/notices')
  await call('/api/workshop/notices/read', { method: 'POST', body: { all: true } })
  await call('/api/workshop/logout', { method: 'POST', body: {} })
}

test('every backend call goes to the backend the listing names, also after a restart and with the cache gone; never to the built-in one', async t => {
  const named = await host(t)
  const builtIn = await host(t)
  const source = await host(t, buildSource({ items: [CARD], privateKeyPem: KEYS.privateKeyPem, override: { backend: [`${named.base}/v1`] } }))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-backend-address-'))
  t.after(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }))
  const workshop = { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source.base }] }], defaultBackend: [`${builtIn.base}/v1`] }

  // The run that reads the listing.
  const first = await tavern(t, dataRoot, workshop)
  await first.call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await first.call('/api/workshop/agree', { method: 'POST', body: {} })
  await first.call('/api/workshop/refresh', { method: 'POST' })
  await everything(first.call)
  await first.close()
  const firstHits = named.hits.length
  assert.ok(firstHits > 20, `the named backend got the calls (${firstHits})`)
  assert.deepEqual(builtIn.hits, [], 'the built-in backend got nothing')

  // A restart: nothing read yet, a login begun before it still polls.
  const read = source.hits.length
  const second = await tavern(t, dataRoot, workshop)
  await everything(second.call)
  await second.close()
  assert.equal(source.hits.length, read, 'the source was not read again')
  assert.ok(named.hits.length > firstHits, 'after a restart: to the named backend')
  assert.ok(named.hits.includes('POST /v1/login/oauth/poll'))
  assert.deepEqual(builtIn.hits, [], 'after a restart: nothing to the built-in one')

  // The cache cleared (设置 → 工坊 → 清除缓存): the backend the last good read named is remembered.
  await rm(path.join(dataRoot, 'workshop', 'cache'), { recursive: true, force: true })
  const third = await tavern(t, dataRoot, workshop)
  const before = named.hits.length
  await everything(third.call)
  await third.close()
  assert.ok(named.hits.length > before, 'with the cache gone: to the named backend')
  assert.deepEqual(builtIn.hits, [], 'with the cache gone: nothing to the built-in one')
})

test('a listing that names no backend, or no listing read yet: the built-in one', async t => {
  const builtIn = await host(t)
  const source = await host(t, buildSource({ items: [CARD], privateKeyPem: KEYS.privateKeyPem }))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-backend-address-'))
  t.after(() => rm(dataRoot, { recursive: true, force: true, maxRetries: 5 }))
  const app = await tavern(t, dataRoot, { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source.base }] }], defaultBackend: [`${builtIn.base}/v1`] })
  await app.call('/api/workshop/login/oauth', { method: 'POST', body: { provider: 'github' } })
  assert.deepEqual(builtIn.hits, ['POST /v1/login/oauth/start'], 'never read: the built-in one')
  await app.call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await app.call('/api/workshop/agree', { method: 'POST', body: {} })
  await app.call('/api/workshop/refresh', { method: 'POST' })
  await app.call('/api/workshop/login/oauth/poll', { method: 'POST', body: { state: 's'.repeat(48) } })
  await app.close()
  assert.equal(builtIn.hits.at(-1), 'POST /v1/login/oauth/poll', 'a listing without a backend: the built-in one')
})
