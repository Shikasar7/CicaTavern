// 工坊的评论和社区 (plans/19 第十三节, M5), the app's side: what it passes to the backend and what it keeps out.
// A fake backend records what it is sent; keys are made here; nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { keyPrint, newKeyPair, OFFICIAL, OFFICIAL_ADULT } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const ADULT = newKeyPair()
const THIRD = newKeyPair()
const CARD = (id, name, rating) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating, fileName: `${id}-1.0.0.png` }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: name, first_mes: '你好。', extensions: {} } }) })

async function host(t, files, routes = {}) {
  const state = { files, hits: [] }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const hit = { method: req.method, path: url.pathname, query: url.search, auth: req.headers.authorization ?? null, body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null }
    state.hits.push(hit)
    const route = Object.entries(routes).find(([key]) => new RegExp(`^${key}$`).test(`${req.method} ${url.pathname}`))
    if (route) {
      const answer = await route[1](hit)
      res.writeHead(answer?.status ?? 200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(answer?.body ?? answer))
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

async function world(t) {
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], privateKeyPem: KEYS.privateKeyPem, notices: [{ id: 'next-type', kind: 'poll', text: '下一个做什么类型？', options: ['界面配色', '题材包'], until: '2099-01-01T00:00:00Z' }] }))
  const adultHost = await host(t, buildSource({ items: [CARD('someone.night', '夜宴', '18')], privateKeyPem: ADULT.privateKeyPem, ratings: ['18'], id: 'adult' }))
  const third = await host(t, buildSource({ items: [CARD('fan.city', '机关城', 'all')], privateKeyPem: THIRD.privateKeyPem, ratings: ['all'], name: '饭的源' }))
  const comment = { id: 'c_1', author: { uid: 'u_1', handle: 'fan', name: '饭', mark: null }, text: '好玩', at: '2026-12-04T00:00:00Z', edited: false, useful: 0, mine: false, myUseful: false, state: 'shown', pinned: false, replies: [] }
  const backend = await host(t, null, {
    'GET /v1/items/[^/]+/comments': () => ({ comments: [comment], count: 1 }),
    'POST /v1/items/[^/]+/comments': hit => ({ comment: { ...comment, id: 'c_2', text: hit.body.text, mine: true } }),
    'POST /v1/comments/[^/]+/report': () => ({ ok: true }),
    'GET /v1/adult-source': () => ({ addresses: [{ name: 'a', base: adultHost.base }] }),
    'GET /v1/polls/[^/]+': () => ({ counts: [2, 1], mine: null }),
    'PUT /v1/polls/[^/]+': hit => ({ counts: [2 + (hit.body.choice === 0), 1 + (hit.body.choice === 1)], mine: hit.body.choice }),
    'GET /v1/authors/[^/]+': () => ({ handle: 'someone', name: '某作者', about: '写武侠的。', since: '2026-12-01', followers: 3, keys: [] }),
    'PUT /v1/follows/[^/]+': () => ({ ok: true }),
    'GET /v1/follows': () => ({ handles: ['someone'] }),
    'POST /v1/error-reports': () => ({ ok: true, id: 'e_1' }),
    'GET /v1/stats': () => ({ at: '2026-12-04', items: {} }),
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-community-'))
  // Logged in already: the backend's token kept as the app keeps it.
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 'test-token', identity: { uid: 'u_9', handle: 'me', name: '我', role: 'user' } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }], adult: { ...OFFICIAL_ADULT, keys: [ADULT.publicKey] }, backend: [`${backend.base}/v1`] } })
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
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${keyPrint(THIRD.publicKey)}` } })
  const catalog = (await call('/api/workshop/refresh', { method: 'POST' })).body
  return { call, backend, catalog }
}

test('comments: read and written through the backend with the login; none for a third-party item; an 18+ item\'s only with 成人内容 on', async t => {
  const { call, backend } = await world(t)
  const list = (await call('/api/workshop/items/someone.yanhuiguan/comments')).body
  assert.equal(list.comments[0].text, '好玩')
  const read = backend.hits.find(hit => hit.path === '/v1/items/someone.yanhuiguan/comments')
  assert.equal(read.auth, 'Bearer test-token', 'the login goes along (mine, my 有用)')
  assert.equal(read.query, '', 'not an 18+ item: no adult=1')

  const posted = await call('/api/workshop/items/someone.yanhuiguan/comments', { method: 'POST', body: { text: '第三章的镖头去哪了？', replyTo: 'c_1' } })
  assert.equal(posted.body.comment.text, '第三章的镖头去哪了？')
  assert.deepEqual(backend.hits.find(hit => hit.method === 'POST' && hit.path.endsWith('/comments')).body, { text: '第三章的镖头去哪了？', replyTo: 'c_1' })
  await call('/api/workshop/comments/c_1/report', { method: 'POST', body: { reason: '剧透没提示'.repeat(50) } })
  assert.equal(backend.hits.find(hit => hit.path === '/v1/comments/c_1/report').body.reason.length, 200, 'a reason is cut to 200')

  // A third-party item: no comment section, nothing asked of the backend.
  const before = backend.hits.length
  assert.deepEqual((await call('/api/workshop/items/fan.city/comments')).body, { comments: [], count: 0, none: true })
  assert.equal((await call('/api/workshop/items/fan.city/comments', { method: 'POST', body: { text: '好' } })).status, 400)
  assert.equal(backend.hits.length, before)

  // An 18+ item: with 成人内容 off nothing is read; on, adult=1 asks for them.
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  assert.equal(backend.hits.filter(hit => hit.path === '/v1/items/someone.night/comments').length, 0)
  await call('/api/workshop/items/someone.night/comments')
  assert.equal(backend.hits.find(hit => hit.path === '/v1/items/someone.night/comments').query, '?adult=1')
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: false } })
  // Off again: the item is not listed, so it is not an official item to the app any more.
  assert.equal((await call('/api/workshop/items/someone.night/comments', { method: 'POST', body: { text: '好' } })).status, 400)
})

test('author pages, follows and polls go to the backend; a poll comes from the signed source with its options', async t => {
  const { call, backend, catalog } = await world(t)
  const poll = catalog.sources.find(source => source.official).notices.find(notice => notice.kind === 'poll')
  assert.deepEqual([poll.id, poll.options], ['next-type', ['界面配色', '题材包']])
  assert.deepEqual((await call('/api/workshop/polls/next-type', { method: 'PUT', body: { choice: 1 } })).body, { counts: [2, 2], mine: 1 })
  assert.equal((await call('/api/workshop/authors/someone')).body.followers, 3)
  await call('/api/workshop/follows/someone', { method: 'PUT' })
  assert.ok(backend.hits.some(hit => hit.method === 'PUT' && hit.path === '/v1/follows/someone'))
  assert.deepEqual((await call('/api/workshop/follows')).body.handles, ['someone'])
})

test('把这次错误发给作者: only what the page sends, with the app version, nothing else of the player\'s', async t => {
  const { call, backend } = await world(t)
  await call('/api/workshop/error-reports', { method: 'POST', body: { text: '下载失败：HTTP 502', context: { action: 'install', id: 'someone.yanhuiguan' } } })
  const sent = backend.hits.find(hit => hit.path === '/v1/error-reports').body
  assert.equal(sent.text, '下载失败：HTTP 502')
  assert.deepEqual(Object.keys(sent.context).sort(), ['action', 'app', 'id', 'platform'])
})
