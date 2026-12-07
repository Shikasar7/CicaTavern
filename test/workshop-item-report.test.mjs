// 工坊的成人内容规则 (用户 2026-12-07): an item of the official sources (成人源 too) reported with a reason from the list
// and a note, what the app passes to the backend and what it keeps out, and the page's dialog run for real in a browser;
// the publish form's picture rule following the rating, and the 18+ 投稿说明's new lines.
// A fake backend records what it is sent; keys are made here; nothing leaves the machine.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { ITEM_REPORT_REASONS, keyPrint, newKeyPair, OFFICIAL, OFFICIAL_ADULT } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const ADULT = newKeyPair()
const THIRD = newKeyPair()
const CARD = (id, name, rating) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating, fileName: `${id}-1.0.0.png` }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: name, first_mes: '你好。', extensions: {} } }) })

async function host(t, files, routes = {}) {
  const state = { hits: [] }
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const hit = { method: req.method, path: url.pathname, body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null }
    state.hits.push(hit)
    const route = Object.entries(routes).find(([key]) => new RegExp(`^${key}$`).test(`${req.method} ${url.pathname}`))
    if (route) {
      const answer = await route[1](hit)
      res.writeHead(answer?.status ?? 200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(answer?.body ?? answer))
    }
    const body = files?.get(decodeURIComponent(url.pathname.slice(1)))
    res.writeHead(body ? 200 : 404, body ? {} : { 'content-type': 'application/json' })
    res.end(body ?? '{"error":"not-found"}')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  state.base = `http://127.0.0.1:${server.address().port}`
  return state
}

async function world(t) {
  const normal = await host(t, buildSource({ items: [CARD('someone.yanhuiguan', '雁回关', '15')], privateKeyPem: KEYS.privateKeyPem }))
  const adultHost = await host(t, buildSource({ items: [CARD('someone.night', '夜宴', '18')], privateKeyPem: ADULT.privateKeyPem, ratings: ['18'], id: 'adult' }))
  const third = await host(t, buildSource({ items: [CARD('fan.city', '机关城', 'all')], privateKeyPem: THIRD.privateKeyPem, ratings: ['all'], name: '饭的源' }))
  const backend = await host(t, null, {
    // The backend's own rule (API.md): a note asking for it stands for the 6th new item of the day.
    'POST /v1/items/[^/]+/report': hit => (hit.body.note === '第六个' ? { status: 429, body: { error: 'rate', message: '操作太频繁，请稍后再试', retryAfter: 3600 } } : { ok: true }),
    'GET /v1/me': () => ({ identity: { uid: 'u_9', handle: 'me', name: '我', avatar: null, role: 'user', since: '2026-11-01' }, notices: 0 }),
    'GET /v1/items/[^/]+/comments': () => ({ comments: [], count: 0 }),
    'GET /v1/likes': () => ({ items: [] }),
    'GET /v1/authors/[^/]+': () => ({ handle: 'someone', name: '某作者', about: '', since: '2026-12-01', followers: 0, keys: [], avatar: null }),
    'GET /v1/adult-source': () => ({ addresses: [{ name: 'a', base: adultHost.base }] }),
    'GET /v1/stats': () => ({ at: '2026-12-07', items: {} }),
    'POST /v1/last-comments': () => ({ items: {} }),
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-item-report-'))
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
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/sources', { method: 'POST', body: { link: `${third.base}/source.json#key=${keyPrint(THIRD.publicKey)}` } })
  await call('/api/workshop/refresh', { method: 'POST' })
  return { root, call, backend, app }
}

const reportsSent = backend => backend.hits.filter(hit => hit.method === 'POST' && /^\/v1\/items\/[^/]+\/report$/.test(hit.path))

test('条目举报: a reason from the list and a note of at most 500 go to the backend; none for a third-party item or an 18+ one not shown; the 6th of a day said plainly', async t => {
  const { call, backend } = await world(t)
  const report = (id, body) => call(`/api/workshop/items/${id}/report`, { method: 'POST', body })
  // No reason, or one not on the list: refused here, nothing sent.
  assert.equal((await report('someone.yanhuiguan', {})).status, 400)
  assert.equal((await report('someone.yanhuiguan', { reason: 'spam' })).status, 400)
  assert.equal(reportsSent(backend).length, 0)
  // Every reason on the list goes; the note is cut to 500 characters (counted as characters, not UTF-16 units).
  for (const reason of ITEM_REPORT_REASONS) assert.equal((await report('someone.yanhuiguan', { reason })).status, 200, reason)
  assert.deepEqual(reportsSent(backend).map(hit => hit.body.reason), ITEM_REPORT_REASONS)
  assert.ok(reportsSent(backend).every(hit => hit.path === '/v1/items/someone.yanhuiguan/report' && !('note' in hit.body)), 'no note: none sent')
  await report('someone.yanhuiguan', { reason: 'explicit', note: `  ${'图'.repeat(499)}😀😀  ` })
  assert.equal(reportsSent(backend).at(-1).body.note, `${'图'.repeat(499)}😀`)
  // A third-party source's item: not the official backend's to hear of.
  const before = reportsSent(backend).length
  const third = await report('fan.city', { reason: 'repost' })
  assert.equal(third.status, 400)
  assert.match(third.body.error, /官方源和成人源/)
  // An 18+ item: not while 成人内容 is off (it is not shown); with it on, reported like any other.
  assert.equal((await report('someone.night', { reason: 'rating' })).status, 400)
  assert.equal(reportsSent(backend).length, before)
  await call('/api/workshop/settings', { method: 'PUT', body: { adult: true, adultConfirmed: true } })
  await call('/api/workshop/refresh', { method: 'POST' })
  assert.equal((await report('someone.night', { reason: 'real-person', note: '立绘是真人照片' })).status, 200)
  assert.deepEqual(reportsSent(backend).at(-1), { method: 'POST', path: '/v1/items/someone.night/report', body: { reason: 'real-person', note: '立绘是真人照片' } })
  // The backend's limit: said as what it is.
  const sixth = await report('someone.yanhuiguan', { reason: 'other', note: '第六个' })
  assert.equal(sixth.status, 429)
  assert.match(sixth.body.error, /今天已经举报了 5 个作品/)
})

test('条目举报 in the page: 举报 on an item\'s page, one reason required, the note, then 收到了 (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, backend } = await world(t)
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const until = async (expression, ms = 45000) => { // GitHub's builders are slow
    const end = Date.now() + ms
    for (;;) {
      const value = await page.evaluate(expression).catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`timed out: ${expression}`)
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }
  await new Promise(resolve => setTimeout(resolve, 2500))
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.getElementById('workshop-open').click()")
  await until("[...document.querySelectorAll('.workshop-dialog .ws-tile')].some(tile => tile.textContent.includes('雁回关'))")
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-tile')].find(tile => tile.textContent.includes('雁回关')).click()")
  await until("document.querySelector('.workshop-dialog .ws-report-item')")
  await page.evaluate("document.querySelector('.workshop-dialog .ws-report-item').click()")
  await until("document.querySelector('dialog.ws-report[open]')")
  const reasons = await page.evaluate("[...document.querySelectorAll('dialog.ws-report [role=radiogroup] label')].map(label => [label.querySelector('input').value, label.textContent])")
  assert.deepEqual(reasons, [['repost', '搬运或侵权'], ['rating', '分级不对'], ['explicit', '无码或露骨的图片'], ['real-person', '涉及真人'], ['script', '恶意脚本'], ['other', '其他']])
  assert.equal(await page.evaluate("document.querySelector('dialog.ws-report textarea').maxLength"), 500)
  assert.match(await page.evaluate("document.querySelector('dialog.ws-report h2').textContent"), /举报「雁回关」/)
  // 提交 with no reason: nothing sent, the dialog stays, the page says to pick one.
  const send = "[...document.querySelectorAll('dialog.ws-report button')].find(b => b.textContent === '提交').click()"
  await page.evaluate(send)
  await until("document.getElementById('toast')?.textContent.includes('先选一个举报原因')")
  assert.equal(reportsSent(backend).length, 0)
  assert.ok(await page.evaluate("Boolean(document.querySelector('dialog.ws-report[open]'))"))
  await page.evaluate("document.querySelector('dialog.ws-report input[value=explicit]').click(); document.querySelector('dialog.ws-report textarea').value = '第二张预览图没打码'")
  await page.evaluate(send)
  await until("document.getElementById('toast')?.textContent.includes('收到了，我们会尽快看')")
  assert.deepEqual(reportsSent(backend).map(hit => [hit.path, hit.body]), [['/v1/items/someone.yanhuiguan/report', { reason: 'explicit', note: '第二张预览图没打码' }]])
  await until("!document.querySelector('dialog.ws-report')") // closed and gone (its close event removes it)
  // A third-party item's page has no 举报.
  await page.evaluate("document.querySelector('.workshop-dialog .ws-back')?.click()")
  await until("[...document.querySelectorAll('.workshop-dialog .ws-tile')].some(tile => tile.textContent.includes('机关城'))")
  await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-tile')].find(tile => tile.textContent.includes('机关城')).click()")
  await until("document.querySelector('.workshop-dialog .ws-hero-title')?.textContent === '机关城'")
  assert.equal(await page.evaluate("document.querySelector('.workshop-dialog .ws-report-item')"), null)
})

test('发布 in the page: the pictures\' rule under the pictures follows the rating; the 18+ 投稿说明 has the new lines (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call } = await world(t)
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '夜宴', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  assert.ok(card?.id, JSON.stringify(card))
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const until = async (expression, ms = 45000) => { // GitHub's builders are slow
    const end = Date.now() + ms
    for (;;) {
      const value = await page.evaluate(expression).catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`timed out: ${expression}`)
      await new Promise(resolve => setTimeout(resolve, 200))
    }
  }
  await new Promise(resolve => setTimeout(resolve, 2500))
  await page.evaluate(`document.querySelectorAll('dialog[open]').forEach(d => d.close()); dispatchEvent(new CustomEvent('cicatavern:publish', { detail: { type: 'card', localId: ${JSON.stringify(card.id)} } }))`)
  const next = "[...document.querySelectorAll('.ws-publish .ws-actions button')].find(b => b.textContent === '下一步').click()"
  await until("[...document.querySelectorAll('.ws-publish .ws-actions button')].some(b => b.textContent === '下一步')")
  await page.evaluate(next)
  await until("document.querySelector('.ws-publish input[name=rating]')")
  const hint = "[...document.querySelectorAll('.ws-publish .ws-form .hint')].map(p => p.textContent).find(text => text.startsWith('缩略图和预览图'))"
  assert.equal(await page.evaluate(hint), '缩略图和预览图按全年龄的标准：15+ 的作品也一样。', 'no rating yet: as it was')
  await page.evaluate("document.querySelector('.ws-publish input[name=rating][value=\"18\"]').click()")
  assert.equal(await page.evaluate(hint), '缩略图和预览图不能有裸露，18+ 也一样；不合格的会退回。')
  await page.evaluate("document.querySelector('.ws-publish input[name=rating][value=\"15\"]').click()")
  assert.equal(await page.evaluate(hint), '缩略图和预览图按全年龄的标准：15+ 的作品也一样。')
  // Filled in as 18+, on to the 声明.
  await page.evaluate(`(() => {
    const fill = (label, value) => {
      const input = [...document.querySelectorAll('.ws-publish label.ws-field')].find(one => one.firstChild.textContent === label).querySelector('input, textarea')
      input.value = value
      input.dispatchEvent(new Event('input'))
    }
    fill('条目名', 'night')
    fill('一句话简介', '夜里的宴会。')
    fill('来源', '原创')
    document.querySelector('.ws-publish input[name=rating][value="18"]').click()
    document.querySelector('.ws-publish input[name=zone]').click()
    for (const key of ['repost', 'remix', 'credit']) document.querySelector('.ws-publish input[name=terms-' + key + '][value=yes]').click()
  })()`)
  await page.evaluate(next)
  await until("[...document.querySelectorAll('.ws-publish h3')].some(h => h.textContent === '成人投稿说明（逐条勾选）')")
  const lines = await page.evaluate("[...[...document.querySelectorAll('.ws-publish .ws-block')].find(block => block.querySelector('h3')?.textContent === '成人投稿说明（逐条勾选）').querySelectorAll('label.check-row')].map(label => label.textContent)")
  for (const line of ['禁止上传无码内容，以及任何涉及真人的色情内容。', '缩略图和预览图不能有裸露（18+ 作品也一样）。', '卡和文件包里的图露出性器官的地方必须已经打码，用不透明的码盖住，不能是半透明或细线。', '作品里的角色都是成年人，外观也是成年人；不含真实存在的人。']) assert.ok(lines.includes(line), `${line} in ${JSON.stringify(lines)}`)
  assert.ok(!lines.some(line => line.startsWith('封面图、预览图和卡里的图')), 'the old line is gone')
})
