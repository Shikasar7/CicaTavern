// A 投稿 handed in as a file (只导出文件) in 我的发布 (the user, 2026-12-08: not there, so not to be managed or updated):
// kept on this device, shown logged in too, with what the official sources kept here say of it — 已上架 only when the
// listing is signed with this device's author key (not by its id alone), the 成人源 only with 成人内容 on — and the next
// 发布 is its next version.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL, OFFICIAL_ADULT } from '../server/workshop/format.mjs'
import { createAuthorKey } from '../server/workshop/author.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { ADULT_PLEDGE } from '../server/workshop/publish.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const OFFICIAL_KEYS = newKeyPair()
const ADULT_KEYS = newKeyPair()
const cardPng = name => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: `${name}的设定`, first_mes: '你好。', extensions: {} } })
const LISTED = (id, name, rating, version = '1.0.0') => ({ meta: { id, type: 'card', name, version, rating, ...(rating === '18' ? { zone: 'nsfw-all' } : {}), fileName: `${id}-${version}.png` }, bytes: cardPng(name) })
const INFO = { slug: 'yanhuiguan', name: '雁回关', summary: '边关武侠。', version: '1.0.0', rating: '15', zone: 'sfw', ratingWhy: ['暴力'], tags: ['武侠'], terms: { repost: false, remix: true, credit: true, source: '原创' } }

async function host(t, files, routes = {}) {
  const state = { files }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    req.resume().on('end', () => {
      const route = routes[`${req.method} ${url.pathname}`]
      if (route) {
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify(route()))
      }
      const body = state.files?.get(decodeURIComponent(url.pathname.slice(1)))
      res.writeHead(body ? 200 : 404)
      res.end(body ?? undefined)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

/** Logged in as `someone` at a backend that has no 投稿 of theirs (they were all handed in as files). */
async function world(t) {
  const normal = await host(t, buildSource({ items: [], privateKeyPem: OFFICIAL_KEYS.privateKeyPem }))
  const adult = await host(t, buildSource({ items: [], privateKeyPem: ADULT_KEYS.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源' }))
  const identity = { uid: 'u1', handle: 'someone', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-05', about: '', keys: [] }
  const backend = await host(t, null, {
    'GET /v1/adult-source': () => ({ addresses: [{ name: 'adult', base: adult.base }] }),
    'GET /v1/stats': () => ({ at: '2026-12-08', items: {} }),
    'GET /v1/me': () => ({ identity, notices: 0 }),
    'GET /v1/submissions': () => ({ submissions: [] }),
    'GET /v1/notices': () => ({ notices: [] }),
    'GET /v1/me/creator': () => ({ level: null, score: 0, next: null, title: null, titles: [], achievements: [], discord: {} }),
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-exported-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [OFFICIAL_KEYS.publicKey], addresses: [{ name: 'a', base: normal.base }] }], adult: { ...OFFICIAL_ADULT, keys: [ADULT_KEYS.publicKey] }, backend: [`${backend.base}/v1`] } })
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
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: cardPng('雁回关').toString('base64') } })).body
  const night = (await call('/api/cards/import', { method: 'POST', body: { filename: 'y.png', data: cardPng('夜宴').toString('base64') } })).body
  const exported = async (localId, info) => {
    const made = await call('/api/workshop/publish/export', { method: 'POST', body: { type: 'card', localId, info, pledge: { ownWork: true, ...(info.rating === '18' ? { adult: ADULT_PLEDGE } : {}) }, handle: 'someone' } })
    assert.equal(made.status, 200, JSON.stringify(made.body))
  }
  const mine = async () => Object.fromEntries((await call('/api/workshop/published')).body.local.map(one => [one.itemId, one]))
  // The sources as the site owner puts them up: listed by `key` (this device's, or another's), at `serial`.
  let serial = 1
  const listing = async ({ items = [], adultItems = [], revoked = [], key }) => {
    serial += 1
    const authors = { someone: { name: '雨夜写卡人', publicKey: key } }
    normal.files = buildSource({ items, revoked, authors, serial, privateKeyPem: OFFICIAL_KEYS.privateKeyPem })
    adult.files = buildSource({ items: adultItems, authors, serial, privateKeyPem: ADULT_KEYS.privateKeyPem, ratings: ['18'], id: 'adult', name: '成人源' })
    await call('/api/workshop/refresh', { method: 'POST' })
  }
  const deviceKey = async () => (await createAuthorKey(dataRoot).status()).publicKey
  return { root, call, card, night, exported, mine, listing, deviceKey }
}

test('handed in as a file: kept here, waiting; up in the official source signed with this device\'s key: 已上架, else not; 下架 says so; the next 发布 is its next version', async t => {
  const { call, card, exported, mine, listing, deviceKey } = await world(t)
  await exported(card.id, INFO)
  let it = (await mine())['someone.yanhuiguan']
  assert.deepEqual([it.exported, it.submission, it.listed, it.version], [true, null, 'review', '1.0.0'])

  // Listed under that id, by someone else's key: not mine.
  await listing({ items: [LISTED('someone.yanhuiguan', '雁回关', '15')], key: newKeyPair().publicKey })
  assert.equal((await mine())['someone.yanhuiguan'].listed, 'review', 'the id alone is not taken as mine')
  // By this device's key: 已上架.
  await listing({ items: [LISTED('someone.yanhuiguan', '雁回关', '15')], key: await deviceKey() })
  assert.equal((await mine())['someone.yanhuiguan'].listed, 'published')
  // 下架.
  await listing({ items: [LISTED('someone.yanhuiguan', '雁回关', '15')], revoked: [{ id: 'someone.yanhuiguan', reason: 'author' }], key: await deviceKey() })
  assert.equal((await mine())['someone.yanhuiguan'].listed, 'revoked')

  // The next 发布: its next version, as for one handed in online.
  const next = (await call('/api/workshop/publish/prepare', { method: 'POST', body: { type: 'card', localId: card.id } })).body
  assert.deepEqual([next.before?.itemId, next.nextVersion], ['someone.yanhuiguan', '1.0.1'])
  // That version handed in as a file too, the source still at 1.0.0: waiting again.
  await listing({ items: [LISTED('someone.yanhuiguan', '雁回关', '15')], key: await deviceKey() })
  await exported(card.id, { ...INFO, version: '1.0.1' })
  it = (await mine())['someone.yanhuiguan']
  assert.deepEqual([it.version, it.listed], ['1.0.1', 'review'], 'an older version up is not this one')
})

test('an 18+ one goes to the 成人源: read there only with 成人内容 on (what is kept, no connection of its own)', async t => {
  const { call, night, exported, mine, listing, deviceKey } = await world(t)
  await exported(night.id, { ...INFO, slug: 'night', name: '夜宴', rating: '18', zone: 'nsfw-all', ratingWhy: ['性'] })
  await listing({ adultItems: [LISTED('someone.night', '夜宴', '18')], key: await deviceKey() })
  assert.equal((await mine())['someone.night'].listed, 'review', '成人内容 off: not looked for')
  const on = await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  assert.equal(on.status, 200, JSON.stringify(on.body))
  await call('/api/workshop/refresh', { method: 'POST' })
  assert.equal((await mine())['someone.night'].listed, 'published')
})

test('我的发布, logged in: the file one is in 投过的作品 (waiting, and that a return or a refusal is not said here); once up, 已上架 with 从工坊撤回 (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, card, exported, listing, deviceKey } = await world(t)
  await exported(card.id, INFO)
  const open = async () => {
    const page = await openPage(`${root}/?mute`)
    t.after(() => page.close())
    await page.click('#workshop-open')
    await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
    return page
  }
  const row = "[...document.querySelectorAll('.workshop-dialog[open] .ws-submissions li')].find(li => li.textContent.includes('someone.yanhuiguan'))"
  let page = await open()
  // Read once the backend's part has come (正在读取… gone): the file one is still there, not replaced by its list.
  const waiting = await page.once(`!document.querySelector('.workshop-dialog[open] .ws-submissions .ws-loading') && ${row}`, `(li => ({ chip: li.querySelector('.ws-chip').textContent, note: li.querySelector('.ws-inst-note')?.textContent ?? '', buttons: [...li.querySelectorAll('button')].map(b => b.textContent) }))(${row})`)
  assert.deepEqual(waiting, { chip: '已导出文件，等站长审核', note: '文件投稿的退回和拒绝不会显示在这里，站长会直接联系你。', buttons: ['发布新版本', '选文件更新…'] })
  // What the summary leaves out (no 正在读取…, no 要你处理的) is not drawn as the word null.
  const list = "document.querySelector('.workshop-dialog[open] .ws-submissions')"
  assert.doesNotMatch(await page.once(`${list} && !${list}.querySelector('.ws-loading')`, `${list}.textContent`), /null/)
  await page.close()

  await listing({ items: [LISTED('someone.yanhuiguan', '雁回关', '15')], key: await deviceKey() })
  page = await open()
  const up = await page.once(`!document.querySelector('.workshop-dialog[open] .ws-submissions .ws-loading') && ${row}`, `(li => ({ chip: li.querySelector('.ws-chip').textContent, note: Boolean(li.querySelector('.ws-inst-note')), buttons: [...li.querySelectorAll('button')].map(b => b.textContent) }))(${row})`)
  assert.deepEqual(up, { chip: '已上架', note: false, buttons: ['作品页', '发布新版本', '选文件更新…', '从工坊撤回'] })
})
