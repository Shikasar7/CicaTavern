// 创作者等级、成就、称号、Discord (plans/19 第十三节 5) and the list's 排序 (第十节), the app's side: the five sorts and
// what each orders by, 最近回复 only when its times were read, the comment sort remembered; the ids sent for 最近回复
// only those the player sees (none of 深渊区 while it is closed); an achievement's item never named or opened where it must
// not be; the review script telling the backend of mods, 改编自 and takedowns for a violation. The backend's own rules
// (人气, levels, Discord) are tested in its repository.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { register } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL, OFFICIAL_ADULT } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { existsSync } from 'node:fs'
// The review script is the owner's own and not in the public repository (scripts/public-files.mjs): skipped there.
const review = existsSync(new URL('../scripts/workshop-review.mjs', import.meta.url)) ? await import('../scripts/workshop-review.mjs') : null
const noReview = !review && 'scripts/workshop-review.mjs is not in the public repository'

const workshop = new URL('../web/workshop.js', import.meta.url)
const community = new URL('../web/workshop-community.js', import.meta.url)
const I18N = 'data:text/javascript,export const locale = "zh"; export const lang = "zh"; export const t = (parts, ...values) => parts.reduce((out, part, i) => out + part + (i < values.length ? values[i] : ""), "")'
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    if (context.parentURL === ${JSON.stringify(workshop.href)} || context.parentURL === ${JSON.stringify(community.href)}) {
      if (specifier === '/i18n.js') return { shortCircuit: true, url: ${JSON.stringify(I18N)} }
      if (specifier === '/workshop-community.js') return { shortCircuit: true, url: ${JSON.stringify(community.href)} }
      if (specifier === '/workshop-uninstall.js') return { shortCircuit: true, url: 'data:text/javascript,export const BINNED = []; export const initUninstall = () => () => {}' }
      if (specifier === '/workshop-downloads.js') return { shortCircuit: true, url: 'data:text/javascript,export const initDownloads = () => ({ activeOf: () => null, keep: () => () => {}, panel: () => null, closePanel: () => {}, watch: async () => {}, started: () => {}, look: async () => ({ downloads: [] }), toolbarButton: () => null })' }
      if (specifier === '/workshop-proposals.js') return { shortCircuit: true, url: 'data:text/javascript,export const initProposals = () => ({ readCount: async () => null, detailBlock: () => null, minePanel: async () => null })' }
      if (specifier === '/workshop-badges.js') return { shortCircuit: true, url: 'data:text/javascript,export const initBadges = () => ({}); export const isBadge = code => !String(code).startsWith(%22level:%22); export const badgeWords = (code, one) => ({ name: one?.name, about: one?.about })' }
      if (specifier === '/shared/basic.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/basic.js', import.meta.url).href)} }
      if (specifier === '/shared/plugin-state.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/plugin-state.js', import.meta.url).href)} }
      if (specifier === '/shared/whatsnew.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/whatsnew.js', import.meta.url).href)} }
      if (specifier === '/shared/file-kind.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/file-kind.js', import.meta.url).href)} }
      if (specifier === '/shared/abilities.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/abilities.js', import.meta.url).href)} }
      if (specifier === '/shared/manual.js') return { shortCircuit: true, url: ${JSON.stringify(new URL('../web/shared/manual.js', import.meta.url).href)} }
    }
    return next(specifier, context)
  }
`)}`)
const { offeredSorts, readWorkshopSort, sortWorkshopItems } = await import(workshop.href)
const { achievementItem, commentSortOf, reviewAvatarSrc } = await import(community.href)

const memory = values => ({ getItem: key => values[key] ?? null, setItem: (key, value) => { values[key] = String(value) } })
const item = (id, extra = {}) => ({ id, updatedAt: '2026-12-01T00:00:00Z', createdAt: '2026-11-01T00:00:00Z', counts: null, ...extra })

test('排序: each of the five orders by what it says; 最近回复 only with its times read; the choice kept, an unknown one read as 最近更新', () => {
  const list = () => [
    item('a', { updatedAt: '2026-12-03T00:00:00Z', createdAt: '2026-10-01T00:00:00Z', counts: { installs: 5, likes: 1 } }),
    item('b', { updatedAt: '2026-12-01T00:00:00Z', createdAt: '2026-12-02T00:00:00Z', counts: { installs: 50, likes: 0 } }),
    item('c', { updatedAt: '2026-12-02T00:00:00Z', createdAt: '2026-11-15T00:00:00Z', counts: { installs: 1, likes: 9 } }),
    item('d', { updatedAt: '2026-12-04T00:00:00Z', createdAt: '2026-09-01T00:00:00Z' }),
  ]
  const ids = (sort, times) => sortWorkshopItems(list(), sort, times).map(one => one.id)
  // 最近更新: the later of updatedAt and createdAt (b's createdAt is after its updatedAt: as new as that).
  assert.deepEqual(ids('updated'), ['d', 'a', 'b', 'c'])
  // A source that stamps every item with the same updatedAt (when its listing was signed): the newest up comes first.
  const signed = '2026-12-08T04:52:38.859Z'
  assert.deepEqual(sortWorkshopItems([item('x', { updatedAt: signed, createdAt: '2026-12-01T00:00:00Z' }), item('y', { updatedAt: signed, createdAt: '2026-12-09T00:00:00Z' })], 'updated').map(one => one.id), ['y', 'x'])
  assert.deepEqual(ids('created'), ['b', 'c', 'a', 'd'])
  assert.deepEqual(ids('installs'), ['b', 'a', 'c', 'd'], 'none counted: after, by the date')
  assert.deepEqual(ids('likes'), ['c', 'a', 'b', 'd'])
  const times = new Map([['b', '2026-12-05T10:00:00Z'], ['c', '2026-12-05T09:00:00Z']])
  assert.deepEqual(ids('replied', times), ['b', 'c', 'd', 'a'], 'no comment: after, by the date')
  // Not read (the backend not reached): not offered, and ordered as 最近更新.
  assert.deepEqual(offeredSorts(false).map(([key]) => key), ['updated', 'created', 'likes', 'installs'])
  assert.deepEqual(offeredSorts(null).map(([key]) => key), ['updated', 'created', 'likes', 'installs'])
  assert.deepEqual(offeredSorts(times).map(([key]) => key), ['updated', 'created', 'replied', 'likes', 'installs'])
  assert.deepEqual(ids('replied', false), ids('updated'))
  // Kept on this device; nothing kept, or something else: 最近更新. No 名次 anywhere: the labels are the five sorts only.
  assert.equal(readWorkshopSort(memory({ agentTavernWorkshopSort: 'likes' })), 'likes')
  assert.equal(readWorkshopSort(memory({ agentTavernWorkshopSort: 'rank' })), 'updated')
  assert.equal(readWorkshopSort(memory({})), 'updated')
  assert.deepEqual(offeredSorts(times).map(([, label]) => label), ['最近更新', '最新上架', '最近回复', '最受喜欢', '装得最多'])
  // 评论区: 有用 by default, 最新 when picked.
  assert.equal(commentSortOf(memory({})), 'useful')
  assert.equal(commentSortOf(memory({ 'cicatavern.workshop.commentSort': 'new' })), 'new')
})

test('an achievement on an author\'s page: one of the 成人源 or 深渊区 says 「一个条目」 and opens nothing; another opens only when this app lists it', () => {
  const shown = new Map([['someone.yanhuiguan', {}]])
  assert.deepEqual(achievementItem({ code: 'installs-100', itemHidden: true }, shown), { text: '一个条目', id: null })
  assert.deepEqual(achievementItem({ code: 'installs-100', item: { id: 'someone.yanhuiguan', name: '雁回关' } }, shown), { text: '雁回关', id: 'someone.yanhuiguan' })
  assert.deepEqual(achievementItem({ code: 'installs-100', item: { id: 'someone.gone', name: '旧卡' } }, shown), { text: '旧卡', id: null }, 'not listed here: named, not opened')
  assert.equal(achievementItem({ code: 'opening' }, shown), null)
})

test('the review script tells the backend which mod is for which card, what is based on what, and each takedown for a violation once', { skip: noReview }, () => {
  const { creatorLinks, violationTakedowns } = review
  const items = {
    'a.png': { id: 'fan.more', type: 'mod', for: { id: 'someone.card', version: '>=1.0.0' } },
    'b.png': { id: 'fan.remix', type: 'card', terms: { basedOn: 'someone.card' } },
    'c.png': { id: 'someone.card', type: 'card', terms: { basedOn: null } },
    'd.json': { id: 'fan.web', type: 'plugin', terms: { basedOn: 'https://example.com/post/1' } },
  }
  assert.deepEqual(creatorLinks(items), [{ itemId: 'fan.more', of: 'someone.card', kind: 'mod' }, { itemId: 'fan.remix', of: 'someone.card', kind: 'remix' }])
  const revoked = [{ id: 'x.bad', reason: 'malicious' }, { id: 'x.rules', reason: 'rules' }, { id: 'x.mine', reason: 'author' }, { id: 'x.rating', reason: 'rating' }, { id: 'x.old', reason: 'copied', versions: ['1.0.0'] }]
  assert.deepEqual(violationTakedowns(revoked).map(entry => entry.id), ['x.bad', 'x.rules'])
  assert.deepEqual(violationTakedowns(revoked, ['x.bad']).map(entry => entry.id), ['x.rules'], 'told once')
})

// ─── the app's routes, with a fake backend ───

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const CARD = (id, name, rating, meta = {}) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating, fileName: `${id}-1.0.0.png`, ...meta }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: 'x', first_mes: '你好', extensions: {} } }) })
const OFFICIAL_KEYS = newKeyPair()
const ADULT_KEYS = newKeyPair()

async function host(t, files, routes = {}) {
  const state = { files, hits: [] }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null
    state.hits.push({ method: req.method, path: url.pathname, body })
    const route = routes[`${req.method} ${url.pathname}`]
    if (route) {
      const answer = await route(body)
      res.writeHead(answer ? 200 : 503, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(answer ?? { error: 'down' }))
    }
    const found = state.files?.get(decodeURIComponent(url.pathname.slice(1)))
    res.writeHead(found ? 200 : 404)
    res.end(found ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function world(t, routes) {
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15'), CARD('someone.city', '机关城', 'all')], privateKeyPem: OFFICIAL_KEYS.privateKeyPem }))
  const adult = await host(t, buildSource({ items: [CARD('someone.night', '夜宴', '18', { zone: 'nsfw-m' }), CARD('someone.deep', '深处', '18', { zone: 'abyss' })], privateKeyPem: ADULT_KEYS.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源' }))
  const backend = await host(t, null, { 'GET /v1/adult-source': () => ({ addresses: [{ name: 'adult', base: adult.base }] }), 'GET /v1/stats': () => ({ at: '2026-12-04', items: {} }), ...routes })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-creator-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { abyssOpen: true, sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }], adult: { ...OFFICIAL_ADULT, keys: [ADULT_KEYS.publicKey] }, backend: [`${backend.base}/v1`] } })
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
  await call('/api/workshop/refresh', { method: 'POST' })
  return { call, backend, dataRoot }
}

test('最近回复: only the ids the player sees go to the backend (none of 18+ with 成人内容 off, none of 深渊区 while it is closed), and only those come back; the backend not reached: an error, so the page leaves the sort out', async t => {
  let down = false
  const answer = body => (down ? null : { items: Object.fromEntries([...body.ids, 'someone.deep', 'other.thing'].map(id => [id, '2026-12-05T10:00:00.000Z'])) })
  const { call, backend } = await world(t, { 'POST /v1/last-comments': answer })
  const sent = () => backend.hits.filter(hit => hit.path === '/v1/last-comments').at(-1).body.ids.sort()
  let got = await call('/api/workshop/last-comments')
  assert.deepEqual(sent(), ['someone.city', 'someone.yanhuiguan'])
  assert.deepEqual(Object.keys(got.body.items).sort(), ['someone.city', 'someone.yanhuiguan'], 'what was not asked for never comes back')
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  got = await call('/api/workshop/last-comments')
  assert.deepEqual(sent(), ['someone.city', 'someone.night', 'someone.yanhuiguan'], '深渊区 closed: not named')
  assert.ok(!('someone.deep' in got.body.items))
  await call('/api/workshop/settings', { method: 'PUT', body: { abyss: true, abyssConfirmed: true } })
  await call('/api/workshop/last-comments')
  assert.deepEqual(sent(), ['someone.city', 'someone.deep', 'someone.night', 'someone.yanhuiguan'])
  down = true
  assert.notEqual((await call('/api/workshop/last-comments')).status, 200)
})

test('创作者: not logged in, nothing asked of the backend; logged in, mine is read; what the page sets is only the title, the two switches and what was seen', async t => {
  const puts = []
  const view = { score: 0, level: { key: 'xinke', name: '新客' }, next: { key: 'changke', name: '常客', at: 10 }, title: null, titles: [], achievements: [], discord: { available: false, linked: false, on: false, inServer: null, invite: null, congrats: false } }
  const { call, backend, dataRoot } = await world(t, { 'GET /v1/me/creator': () => view, 'PUT /v1/me/creator': body => (puts.push(body), view) })
  assert.deepEqual((await call('/api/workshop/creator')).body, { loggedIn: false })
  assert.equal(backend.hits.filter(hit => hit.path === '/v1/me/creator').length, 0)
  const { mkdir, writeFile } = await import('node:fs/promises')
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { handle: 'me' } }))
  assert.equal((await call('/api/workshop/creator')).body.discord.on, false, 'the switch off until turned on')
  await call('/api/workshop/creator', { method: 'PUT', body: { title: 'opening', discord: true, congrats: 'yes', seen: ['opening'], uid: 'someone-else', role: 'owner' } })
  assert.deepEqual(puts, [{ title: 'opening', discord: true, seen: ['opening'] }])
})

test("the reviewer's L-c on b730d1a: a reported avatar is shown to an admin only by a name that is a sha256", () => {
  const sha = 'a'.repeat(64)
  assert.equal(reviewAvatarSrc(sha), `/api/workshop/moderation/avatars/${sha}`)
  for (const bad of ['../../api/settings', `${sha}?x=1`, 'A'.repeat(64), 'a'.repeat(63), null, 42]) assert.equal(reviewAvatarSrc(bad), null, String(bad))
})

test("the reviewer's L-d on b730d1a: past 100 links each is sent in a call of its own; each violation told is kept as told at once", { skip: noReview }, async () => {
  const { publishedCalls, tellRevoked } = review
  const links = Array.from({ length: 250 }, (_, i) => ({ itemId: `fan.m${i}`, of: 'someone.card', kind: 'mod' }))
  const calls = publishedCalls(['s1'], links)
  assert.deepEqual(calls.map(call => call.links.length), [100, 100, 50])
  assert.ok(calls.every(call => call.ids.length === 1))
  assert.deepEqual(calls.flatMap(call => call.links), links)
  assert.deepEqual(publishedCalls(['s1'], []), [{ ids: ['s1'], links: [] }])
  // The second call fails: the first is kept as told, so the next run tells only the others.
  const revoked = [{ id: 'x.a', reason: 'malicious' }, { id: 'x.b', reason: 'rules' }, { id: 'x.c', reason: 'copied' }]
  let saved = []
  let calls2 = 0
  const client = { call: async () => { if (++calls2 === 2) throw new Error('down') } }
  await assert.rejects(tellRevoked(client, revoked, [], async told => { saved = told }))
  assert.deepEqual(saved, ['x.a'])
  const sent = []
  assert.deepEqual(await tellRevoked({ call: async (_, __, body) => { sent.push(body.itemId) } }, revoked, saved, async told => { saved = told }), ['x.a', 'x.b', 'x.c'])
  assert.deepEqual(sent, ['x.b', 'x.c'])
  assert.deepEqual(saved, ['x.a', 'x.b', 'x.c'])
})
