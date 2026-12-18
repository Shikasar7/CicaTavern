// A work handed in as a file and put up is in its author's 投过的作品 on every device (the user, 2026-12-10:
// 「让通过文件传的也能在我的发布中看到」): the backend lists it like one handed in online (its id `file-…`), one row with this
// device's export of it; an export above what is up says both; a computer with no record of it can go on with it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const cardPng = name => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: `${name}的设定`, first_mes: '你好。', extensions: {} } })
const TERMS = { repost: false, remix: true, credit: true, source: '原创' }
const INFO = { slug: 'sample', name: '雁回关', summary: '边关武侠。', description: '一座关。', version: '1.5.5', rating: '15', zone: 'sfw', ratingWhy: ['暴力'], tags: ['武侠'], terms: TERMS }
// As the backend answers for one put up from a file (its test/file-items.test.js holds it to this).
const UP = { id: 'file-0123456789ab', itemId: 'someone.sample', version: '1.5.5', name: '雁回关', type: 'card', status: 'published', at: '2026-12-09T08:00:00.000Z', decidedAt: '2026-12-09T08:00:00.000Z' }
const skip = !browserPath() && 'no Chrome or Edge here'

async function world(t, { submissions = [UP], loggedIn = true } = {}) {
  const files = buildSource({ items: [{ meta: { id: 'someone.sample', type: 'card', name: '雁回关', version: '1.5.5', rating: '15', zone: 'sfw', summary: '边关武侠。', description: '一座关。', tags: ['武侠'], terms: TERMS, fileName: 'someone.sample-1.5.5.png' }, bytes: cardPng('雁回关') }], privateKeyPem: KEYS.privateKeyPem })
  const state = { submissions, appeals: [] }
  const identity = { uid: 'u1', handle: 'someone', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-01', about: '', keys: [] }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    req.on('data', chunk => chunks.push(chunk)).on('end', () => {
      const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
      if (url.pathname === '/v1/me') return json({ identity, notices: 0 })
      if (url.pathname === '/v1/submissions') return json({ submissions: state.submissions })
      if (url.pathname === '/v1/appeals') { state.appeals.push(JSON.parse(Buffer.concat(chunks).toString('utf8'))); return json({ appeal: { id: 'a1', at: UP.at } }) }
      if (url.pathname === '/v1/notices') return json({ notices: [] })
      if (url.pathname === '/v1/me/creator') return json({ level: null, score: 0, next: null, title: null, titles: [], achievements: [], discord: {} })
      if (url.pathname === '/v1/stats') return json({ at: '2026-12-10', items: {} })
      const body = files.get(decodeURIComponent(url.pathname.slice(1)))
      res.writeHead(body ? 200 : 404)
      res.end(body ?? undefined)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const base = `http://127.0.0.1:${server.address().port}`
  // No published.json: a computer it was never published from.
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-file-works-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  if (loggedIn) await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }], backend: [`${base}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, body, method = 'POST') => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', {})
  await call('/api/workshop/refresh', {})
  const card = (await call('/api/cards/import', { filename: 'x.png', data: cardPng('雁回关 新电脑').toString('base64') })).body
  const exported = async info => {
    const made = await call('/api/workshop/publish/export', { type: 'card', localId: card.id, info, pledge: { ownWork: true }, handle: 'someone' })
    assert.equal(made.status, 200, JSON.stringify(made.body))
  }
  return { root, call, card, exported, state }
}

/** 我的发布's rows, the backend's part come. */
async function minePage(t, root, size) {
  const page = await openPage(`${root}/?mute`, size)
  t.after(() => page.close())
  if (size) await page.resize(size.width, size.height)
  await page.click('#workshop-open')
  await page.until("document.querySelector('.workshop-dialog[open] .ws-refresh') && !document.querySelector('.workshop-dialog[open] .ws-refresh').disabled")
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  return page
}
const LIST = '.workshop-dialog[open] .ws-submissions'
const rowsOf = page => page.once(`document.querySelector('${LIST} li, ${LIST} .ws-empty-block') && !document.querySelector('${LIST} .ws-loading')`, `[...document.querySelectorAll('${LIST} li')].map(li => ({ name: li.querySelector('strong').textContent, chip: li.querySelector('.ws-chip').textContent, meta: li.querySelector('.ws-tile-meta').textContent.split(' · ').slice(0, 2).join(' '), notes: [...li.querySelectorAll('.ws-inst-note')].map(p => p.textContent), buttons: [...li.querySelectorAll('button')].map(b => b.textContent) }))`)

for (const [where, size] of [['a computer', undefined], ['a phone', { width: 375, height: 812 }]]) {
  test(`on ${where} it was never published from: the work is in 投过的作品, 已上架; 选一个接着发… goes on with it, its last 信息 filled in, the next version (in a browser)`, { skip, timeout: 180000 }, async t => {
    const { root } = await world(t)
    const page = await minePage(t, root, size)
    assert.deepEqual(await rowsOf(page), [{ name: '雁回关', chip: '已上架', meta: 'someone.sample 1.5.5', notes: [], buttons: ['作品页', '选一个接着发…', '选文件更新…', '从工坊撤回'] }])
    assert.equal(await page.evaluate(`[...document.querySelectorAll('${LIST} button')].every(b => { const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth })`), true)
    if (process.env.SCREENSHOTS) {
      await page.evaluate(`document.querySelector('${LIST}').scrollIntoView({ block: 'center' })`)
      await writeFile(path.join(process.env.SCREENSHOTS, `files-fresh-${size?.width ?? 1200}.png`), await page.screenshot())
    }
    await page.click(`${LIST} .ws-relink-pick`)
    assert.match(await page.once("document.querySelector('dialog.ws-relink-dialog[open] .hint')", "document.querySelector('dialog.ws-relink-dialog[open] .hint').textContent"), /不是从这台设备发布的.*someone\.sample.*1\.5\.5/)
    await page.click('dialog.ws-relink-dialog[open] .ws-pick .btn')
    assert.equal(await page.once("document.querySelector('dialog.ws-publish[open] .ws-update-versions')", "document.querySelector('dialog.ws-publish[open] .ws-update-versions').textContent"), '线上 1.5.5→这次1.5.6')
    await page.click('dialog.ws-publish[open] .ws-update-edit')
    await page.until("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '填信息')")
    const fields = await page.once("document.querySelectorAll('dialog.ws-publish[open] .ws-field').length", "Object.fromEntries([...document.querySelectorAll('dialog.ws-publish[open] .ws-field')].map(f => [f.querySelector('span')?.textContent, f.querySelector('input, textarea')?.value]))")
    assert.deepEqual([fields['条目名'], fields['版本'], fields['名字'], fields['一句话简介'], fields['详细介绍'], fields['标签'], fields['来源']], ['sample', '1.5.6', '雁回关', '边关武侠。', '一座关。', '武侠', '原创'])
    await page.evaluate("document.querySelector('dialog.ws-publish[open]').close()")
    // Its row now goes straight on from here.
    await page.until(`[...document.querySelectorAll('${LIST} li button')].some(b => b.textContent === '发布新版本')`)
  })
}

test('with this device\'s export of it: one row, the backend\'s state; a newer export says what is up and what waits; once that is up, 已上架 again (in a browser)', { skip, timeout: 180000 }, async t => {
  const { root, exported, state } = await world(t, { submissions: [] })
  await exported(INFO)
  state.submissions = [UP]
  let page = await minePage(t, root)
  assert.deepEqual(await rowsOf(page), [{ name: '雁回关', chip: '已上架', meta: 'someone.sample 1.5.5', notes: [], buttons: ['作品页', '发布新版本', '选文件更新…', '从工坊撤回'] }])
  await page.close()
  await exported({ ...INFO, version: '1.6.0' })
  // The older one registered later than the newer was exported: the newer is still the row.
  state.submissions = [{ ...UP, at: '2099-01-01T00:00:00.000Z' }]
  page = await minePage(t, root)
  assert.deepEqual(await rowsOf(page), [{ name: '雁回关', chip: '已导出文件，等站长审核', meta: 'someone.sample 1.6.0', notes: ['已上架 1.5.5，已导出 1.6.0 等审核', '文件投稿的退回和拒绝不会显示在这里，站长会直接联系你。'], buttons: ['发布新版本', '选文件更新…'] }])
  await page.close()
  // The backend above this device's export (the next one handed in elsewhere): the backend's.
  state.submissions = [{ ...UP, id: 'file-aaaaaaaaaaaa', version: '1.7.0', at: '2026-12-10T00:00:00.000Z' }, UP]
  page = await minePage(t, root)
  assert.deepEqual((await rowsOf(page)).map(row => [row.chip, row.meta]), [['已上架', 'someone.sample 1.7.0']])
})

test('接着发 with no record here: only what the account handed in, of its kind, logged in; 申诉 names the 投稿 alone', async t => {
  const { call, card, state } = await world(t)
  const relink = body => call('/api/workshop/publish/relink', { type: 'card', localId: card.id, itemId: 'someone.sample', ...body })
  assert.equal((await relink({ itemId: 'other.sample' })).status, 404, 'not among the account\'s')
  const set = (await call('/api/regex/sets', { name: '正则', scripts: [] })).body
  assert.equal((await relink({ type: 'regex', localId: set.id })).status, 400)
  assert.equal((await relink({ localId: 'gone' })).status, 404)
  assert.deepEqual((await call('/api/workshop/published?remote=0', null, 'GET')).body.local, [], 'nothing kept of those')
  state.submissions = [UP, { ...UP, id: 'sub_1', version: '1.10.0', status: 'queued' }]
  assert.equal((await relink({})).status, 200)
  const prep = (await call('/api/workshop/publish/prepare', { type: 'card', localId: card.id })).body
  assert.deepEqual([prep.before.itemId, prep.before.info.summary, prep.nextVersion], ['someone.sample', '边关武侠。', '1.10.1'], 'above the newest handed in')
  await call('/api/workshop/appeal', { submission: UP.id, itemId: UP.itemId, text: '请复核' })
  assert.deepEqual(state.appeals, [{ submission: UP.id, text: '请复核' }], 'a backend that takes one or the other')

  const out = await world(t, { loggedIn: false })
  assert.equal((await out.call('/api/workshop/publish/relink', { type: 'card', localId: out.card.id, itemId: 'someone.sample' })).status, 404)
})
