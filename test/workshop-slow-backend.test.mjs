// 我的 and 关注 with a slow backend (an Android phone's report, 2026-12-07: they took a while to come): the page comes at
// once from what is on this device, each of the backend's parts says 正在读取… until it comes, then is put in its place.
// The fake backend holds its answers until the test lets them go, so nothing here depends on how fast the machine is.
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
const card = (id, name) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.png` }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: name, first_mes: '你好。', extensions: {} } }) })

async function serve(t, handler) {
  const server = http.createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

test('我的 and 关注 come at once with a slow backend; each part says 正在读取… and is filled in when it comes; the level kept for the window (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const files = buildSource({ items: [card('someone.yanhuiguan', '雁回关'), card('mei.tea', '茶馆说书人')], privateKeyPem: KEYS.privateKeyPem })
  const source = await serve(t, (req, res) => {
    const found = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(found ? 200 : 404)
    res.end(found ?? undefined)
  })
  // The slow parts wait for `release`; the rest answer at once.
  let release
  let held = new Promise(resolve => { release = resolve })
  const slow = new Set(['/v1/submissions', '/v1/me/creator', '/v1/notices', '/v1/follows'])
  const asked = []
  const backend = await serve(t, async (req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    asked.push(p)
    if (slow.has(p)) await held
    const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (p === '/v1/me') return json({ identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-05' }, notices: 0 })
    if (p === '/v1/me/creator') return json({ level: { code: 'l2', name: '小有名气' }, score: 150, next: { at: 300, name: '远近闻名' }, title: null, titles: [], achievements: [], discord: {} })
    if (p === '/v1/submissions') return json({ submissions: [{ id: 's1', itemId: 'me.north', version: '1.0.0', name: '北境设定集', status: 'published', at: '2026-12-06T00:00:00Z' }] })
    if (p === '/v1/notices') return json({ notices: [{ id: 'n1', kind: 'review', text: '「北境设定集」审核通过了', at: '2026-12-06T00:00:00Z', read: false }] })
    if (p === '/v1/follows') return json({ handles: ['someone', 'mei'] })
    if (p.startsWith('/v1/authors/')) return json({ handle: p.split('/').pop(), name: '', since: '2026-11-20', followers: 0, keys: [], avatar: null })
    if (p === '/v1/stats') return json({ at: '2026-12-07', items: {} })
    if (p === '/v1/last-comments') return json({ items: {} })
    if (p === '/v1/likes') return json({ items: [] })
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-slow-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', role: 'user', since: '2026-12-05' } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source }] }], backend: [`${backend}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    release()
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = (p, method = 'GET', body) => fetch(`${root}${p}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST', {})
  await call('/api/workshop/refresh', 'POST')

  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  // Every wait for what it waits on, never a set time (the release check's full runs failed this test now and then).
  const { until } = page
  // 关注 kept on this device from before (one author); then the app started again with it. The page before the reload
  // is marked, so the wait is for the new one to have started, not the old one still answering.
  await page.evaluate("window.__beforeReload = true; localStorage.setItem('cicatavern.workshop.follows', JSON.stringify(['someone'])); location.reload()")
  await until("!window.__beforeReload && document.readyState === 'complete' && Boolean(document.documentElement.dataset.edition)")
  // Opened on 浏览 (the 设置 row's way): the button's dot for the followed author's new items would lead to 关注 (2026-12-08).
  await page.evaluate("dispatchEvent(new CustomEvent('cicatavern:workshop', { detail: {} }))")
  await until("document.querySelectorAll('.workshop-dialog .ws-tile').length === 2")
  // A tab clicked in the same go as it is found (the window may draw itself again between a look and a click).
  const tab = key => page.click(`.workshop-dialog .ws-tabs [data-tab=${key}]`)
  // page.once with the window as `d`: read in the same go as the condition it is read on (drawn again in between, it
  // is empty for a moment; seen: the 发布作品 block missing just after the wait for it had passed).
  const inWindow = expression => `(d => d && (${expression}))(document.querySelector('.workshop-dialog'))`
  const once = (condition, read) => page.once(inWindow(condition), inWindow(read))

  // 我的 while the backend holds: who I am, 发布作品, the key, and 正在读取… in the two places that wait (通知 are the
  // toolbar's 小喇叭 since 2026-12-08: asked when the window opens, counted on it once they come).
  await tab('mine')
  // (Waited for as a whole: under load the window may be drawn again once, behind, while the sources are read.)
  const waiting = await once(
    "d.querySelector('.ws-profile') && d.querySelectorAll('.ws-loading').length === 2 && d.querySelectorAll('.ws-pending h3').length === 1",
    "{ name: d.querySelector('.ws-profile-name')?.textContent, publish: Boolean(d.querySelector('.ws-publish-cta')), pending: [...d.querySelectorAll('.ws-pending h3')].map(h => h.textContent), submissions: Boolean(d.querySelector('.ws-submissions .ws-loading')) }",
  )
  assert.equal(waiting.name, '雨夜写卡人')
  assert.ok(waiting.publish)
  assert.deepEqual(waiting.pending, ['等级与成就'])
  assert.ok(waiting.submissions)
  // All three asked at once, not one after another: each reaches the backend while the others are still held (one
  // asked only after another came back would never come; a request on its way is waited for).
  for (const end = Date.now() + 30000; !['/v1/me/creator', '/v1/submissions', '/v1/notices'].every(part => asked.includes(part)) && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 100))
  for (const part of ['/v1/me/creator', '/v1/submissions', '/v1/notices']) assert.ok(asked.includes(part), `${part} asked while the others wait`)

  // Let go: each part in its place, no 正在读取… left.
  release()
  const filled = await once(
    "d.querySelector('.ws-creator') && d.querySelector('.ws-submissions') && !d.querySelector('.ws-loading') && !d.querySelector('.ws-bell-count').hidden",
    "{ creator: d.querySelector('.ws-creator').textContent, submissions: d.querySelector('.ws-submissions').textContent, notices: d.querySelector('.ws-bell-count').textContent }",
  )
  assert.match(filled.creator, /小有名气/)
  assert.match(filled.submissions, /北境设定集.*已上架/)
  assert.equal(filled.notices, '1', 'the unread one counted on the 小喇叭')

  // Held again: back to 我的, the level is there at once (kept for the window) while the rest waits.
  held = new Promise(resolve => { release = resolve })
  await tab('browse')
  await until("document.querySelectorAll('.workshop-dialog .ws-tile').length === 2")
  await tab('mine')
  const again = await once(
    "d.querySelector('.ws-profile') && d.querySelectorAll('.ws-loading').length === 1",
    "{ creator: Boolean(d.querySelector('.ws-creator')), loading: d.querySelectorAll('.ws-loading').length }",
  )
  assert.ok(again.creator, 'the level kept from before, at once')
  assert.equal(again.loading, 1, '投稿 waits; the level does not')
  release()

  // 关注 while the backend holds: the author kept here at once; the backend's list, when it comes, drawn again.
  held = new Promise(resolve => { release = resolve })
  await tab('following')
  const kept = await once("d.querySelectorAll('.ws-follow-chip').length === 1", "d.querySelector('.ws-follow-chip').textContent")
  assert.match(kept, /@someone$/)
  release()
  await until("document.querySelectorAll('.workshop-dialog .ws-follow-chip').length === 2")
})
