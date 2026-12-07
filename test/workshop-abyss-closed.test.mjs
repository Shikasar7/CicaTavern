// 深渊区 not open yet (用户 2026-12-07:「一开始先不开深渊区了，让那个选项无法打勾好了，发布的时候也不能选」; format.mjs
// ABYSS_OPEN): its switch in 源 shown and greyed out (暂未开放), the settings refuse it, one turned on before taken as
// off, publishing and the shared checks (so the review) refuse it. Opened (a test passes workshop.abyssOpen), all as
// before: those tests are in workshop-sources, -zones, -trust-marks, -creator and -review.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { ABYSS_OPEN } from '../server/workshop/format.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { ADULT_PLEDGE } from '../server/workshop/publish.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const cardPng = writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '夜行', description: '夜里的故事。', first_mes: '夜深了。', extensions: {} } })
const INFO = { slug: 'night', name: '夜行', summary: '夜里的故事。', version: '1.0.0', rating: '18', zone: 'abyss', ratingWhy: ['性'], tags: [], terms: { repost: false, remix: true, credit: true, source: '原创' } }

async function world(t, { abyssOpen, prefs = null } = {}) {
  // A backend that says who is logged in (发布 asks for it) and nothing else.
  const backend = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (p === '/v1/me') return json({ identity: { uid: 'u1', handle: 'me', name: '写卡人', avatar: null, role: 'user', since: '2026-12-05', about: '' }, notices: 0 })
    if (p === '/v1/submissions') return json({ submissions: [] })
    if (p === '/v1/notices') return json({ notices: [] })
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  await new Promise(resolve => backend.listen(0, '127.0.0.1', resolve))
  t.after(() => { backend.closeAllConnections?.(); backend.close() })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-abyss-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'me', name: '写卡人', role: 'user', since: '2026-12-05' } }))
  if (prefs) await writeFile(path.join(dataRoot, 'workshop', 'sources.json'), JSON.stringify(prefs))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [], adult: { id: 'adult-test', keys: [], addresses: [] }, backend: [`http://127.0.0.1:${backend.address().port}/v1`], ...(abyssOpen === undefined ? {} : { abyssOpen }) } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST', {})
  return { root, call }
}

test('the switch: closed in the app as it ships', () => {
  assert.equal(ABYSS_OPEN, false)
})

test('closed: the settings refuse 深渊区, one turned on before is off; opened, it turns on as before', async t => {
  const closed = await world(t, { prefs: { agreed: true, adult: true, adultAt: '2026-12-01T00:00:00Z', abyss: true, abyssAt: '2026-12-01T00:00:00Z' } })
  let status = (await closed.call('/api/workshop')).body
  assert.equal(status.adult, true)
  assert.equal(status.abyss, false, 'turned on before: taken as off')
  assert.equal(status.abyssAvailable, false)
  const refused = await closed.call('/api/workshop/settings', 'PUT', { abyss: true, abyssConfirmed: true })
  assert.equal(refused.status, 400)
  assert.match(refused.body.error, /深渊区暂未开放/)
  status = (await closed.call('/api/workshop')).body
  assert.equal(status.abyss, false)

  const open = await world(t, { abyssOpen: true })
  await open.call('/api/workshop/settings', 'PUT', { adult: true, adultConfirmed: true })
  const on = await open.call('/api/workshop/settings', 'PUT', { abyss: true, abyssConfirmed: true })
  assert.equal(on.status, 200, JSON.stringify(on.body))
  assert.deepEqual([on.body.abyss, on.body.abyssAvailable], [true, true])
})

test('closed: 发布 refuses the 深渊区 zone and the shared checks (so the review) send it back; opened, it goes', async t => {
  const publish = async app => {
    const card = (await app.call('/api/cards/import', 'POST', { filename: 'card.png', data: cardPng.toString('base64') })).body
    return app.call('/api/workshop/publish/export', 'POST', { type: 'card', localId: card.id, handle: 'someone', pledge: { ownWork: true, adult: ADULT_PLEDGE }, info: INFO })
  }
  const closed = await world(t)
  const refused = await publish(closed)
  assert.equal(refused.status, 400)
  assert.match(refused.body.error, /深渊区暂未开放/)
  const open = await world(t, { abyssOpen: true })
  const accepted = await publish(open)
  assert.equal(accepted.status, 200, accepted.body.error)
  assert.equal(accepted.body.item.zone, 'abyss')

  const sample = { type: 'card', name: 'card.png', data: cardPng, item: { zone: 'abyss', scriptsWhy: {} } }
  const found = (await checkItemFile(sample)).findings.find(one => one.code === 'abyss-closed')
  assert.equal(found?.level, 'error')
  assert.equal((await checkItemFile({ ...sample, abyssOpen: true })).findings.find(one => one.code === 'abyss-closed'), undefined)
  assert.equal((await checkItemFile({ ...sample, item: { zone: 'nsfw-all' } })).findings.find(one => one.code === 'abyss-closed'), undefined)
})

test('closed, in the window: 源 shows the 深渊区 switch greyed out, 暂未开放; 发布\'s 分区 shows 深渊区 greyed out (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call } = await world(t, { prefs: { agreed: true, adult: true, adultAt: '2026-12-01T00:00:00Z', abyss: true } })
  await call('/api/cards/import', 'POST', { filename: 'card.png', data: cardPng.toString('base64') })
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  const until = async (expression, ms = 45000) => { // GitHub's builders are slow
    const end = Date.now() + ms
    for (;;) {
      const value = await page.evaluate(expression).catch(() => null)
      if (value) return value
      if (Date.now() > end) throw new Error(`timed out: ${expression}`)
      await new Promise(resolve => setTimeout(resolve, 150))
    }
  }
  await new Promise(resolve => setTimeout(resolve, 2000))
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close()); document.getElementById('workshop-open').click()")
  await until("document.querySelector('.workshop-dialog .ws-sources-open, .workshop-dialog [data-open=sources]') || [...document.querySelectorAll('.workshop-dialog button')].find(b => b.textContent.trim() === '源')")
  await page.evaluate("([...document.querySelectorAll('.workshop-dialog button')].find(b => b.textContent.trim() === '源')).click()")
  await until("document.querySelector('.workshop-dialog .ws-abyss input')")
  const abyss = await page.evaluate("(() => { const box = document.querySelector('.workshop-dialog .ws-abyss input'); return { disabled: box.disabled, checked: box.checked, text: box.closest('label').textContent } })()")
  assert.deepEqual([abyss.disabled, abyss.checked], [true, false], 'shown, not tickable, not ticked though it was on before')
  assert.match(abyss.text, /暂未开放/)

  // 发布 a card: on 填信息 with 18+ picked, 深渊区 is there and cannot be chosen.
  await page.evaluate("document.querySelector('.workshop-dialog .ws-publish-open').click()")
  await until("document.querySelector('.workshop-dialog .ws-pick .btn')")
  await page.evaluate("document.querySelector('.workshop-dialog .ws-pick .btn').click()")
  await until("document.querySelector('.ws-publish .ws-actions .btn.primary')")
  for (let i = 0; i < 3 && !(await page.evaluate("Boolean(document.querySelector('.ws-publish input[name=rating]'))")); i++) {
    await page.evaluate("document.querySelector('.ws-publish .ws-actions .btn.primary').click()")
    await new Promise(resolve => setTimeout(resolve, 400))
  }
  await until("document.querySelector('.ws-publish input[name=rating][value=\"18\"]')")
  await page.evaluate("document.querySelector('.ws-publish input[name=rating][value=\"18\"]').click()")
  await until("document.querySelector('.ws-publish input[name=zone][value=abyss]')")
  const zone = await page.evaluate("(() => { const box = document.querySelector('.ws-publish input[name=zone][value=abyss]'); return { disabled: box.disabled, text: box.closest('label').textContent, others: [...document.querySelectorAll('.ws-publish input[name=zone]:not([disabled])')].map(one => one.value) } })()")
  assert.equal(zone.disabled, true)
  assert.match(zone.text, /深渊区（暂未开放）/)
  assert.deepEqual(zone.others, ['nsfw-all', 'nsfw-m', 'nsfw-f'])
})
