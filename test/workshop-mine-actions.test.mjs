// 投过的作品 (the user, 2026-12-08): one row an item (its newest 投稿, 「线上是 …」 when an older version is up), and on
// each row the ways on by its state — 作品页 (only when a source read here lists it), 发布新版本 / 修改 / 修改后重投 straight
// into that work's publishing (its last 信息, the next version), 从工坊撤回, 申诉 — and, when the work is not on this
// device, what to do instead. On a phone the buttons go under the words.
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
const LISTED = (id, version) => ({ meta: { id, type: 'card', name: id, version, rating: '15', fileName: `${id}-${version}.png` }, bytes: cardPng(id) })
const INFO = name => ({ name, summary: '边关武侠。', description: '', ratingWhy: ['暴力'], tags: ['武侠'], language: 'zh', terms: { repost: false, remix: true, credit: true, source: '原创' } })
const at = day => `2026-12-0${day}T08:00:00.000Z`
const SUBMISSIONS = [
  { id: 's1', itemId: 'someone.alpha', version: '1.0.0', name: '甲', status: 'published', at: at(1) },
  { id: 's2', itemId: 'someone.beta', version: '1.0.0', name: '乙', status: 'passed', at: at(2) },
  { id: 's3', itemId: 'someone.gamma', version: '1.0.0', name: '丙', status: 'queued', at: at(3) },
  { id: 's4', itemId: 'someone.delta', version: '1.0.0', name: '丁', status: 'returned', reason: '分级不对', at: at(4) },
  { id: 's5', itemId: 'someone.eps', version: '1.0.0', name: '戊', status: 'rejected', reason: '搬运', at: at(5) },
  // The same item twice: 2.1.0 up, 2.2.0 being reviewed.
  { id: 's6', itemId: 'someone.eta', version: '2.1.0', name: '己', status: 'published', at: at(1) },
  { id: 's7', itemId: 'someone.eta', version: '2.2.0', name: '己', status: 'queued', at: at(6) },
]

async function world(t) {
  const files = buildSource({ items: [LISTED('someone.alpha', '1.0.0'), LISTED('someone.eta', '2.1.0')], privateKeyPem: KEYS.privateKeyPem })
  const asked = []
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    req.resume().on('end', () => {
      asked.push(`${req.method} ${url.pathname}`)
      const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
      const identity = { uid: 'u1', handle: 'someone', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-01', about: '', keys: [] }
      if (url.pathname === '/v1/me') return json({ identity, notices: 0 })
      if (url.pathname === '/v1/submissions') return json({ submissions: SUBMISSIONS })
      if (/^\/v1\/submissions\/s\d+$/.test(url.pathname) && req.method === 'DELETE') return json({ ok: true })
      if (url.pathname === '/v1/notices') return json({ notices: [] })
      if (url.pathname === '/v1/me/creator') return json({ level: null, score: 0, next: null, title: null, titles: [], achievements: [], discord: {} })
      if (url.pathname === '/v1/stats') return json({ at: '2026-12-08', items: {} })
      const body = files.get(decodeURIComponent(url.pathname.slice(1)))
      res.writeHead(body ? 200 : 404)
      res.end(body ?? undefined)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const base = `http://127.0.0.1:${server.address().port}`
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-mine-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'someone', name: '雨夜写卡人', role: 'user', since: '2026-12-01' } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }], backend: [`${base}/v1`] } })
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
    return res.json()
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  // The works on this device and what was published from them (as publish.mjs keeps it); 乙's card is gone.
  const local = {}
  for (const [id, name] of [['alpha', '甲'], ['gamma', '丙'], ['delta', '丁'], ['eps', '戊'], ['eta', '己'], ['phi', '庚']]) {
    local[id] = (await call('/api/cards/import', { method: 'POST', body: { filename: `${id}.png`, data: cardPng(name).toString('base64') } })).id
  }
  const record = (id, name, version, submission, extra = {}) => [`someone.${id}`, { itemId: `someone.${id}`, type: 'card', localId: local[id] ?? 'gone-card', name, version, info: id === 'gamma' ? { ...INFO(name), rating: '15', zone: 'sfw' } : INFO(name), submission, at: at(1), ...extra }]
  await writeFile(path.join(dataRoot, 'workshop', 'published.json'), JSON.stringify({ items: Object.fromEntries([
    record('alpha', '甲', '1.0.0', 's1'), record('beta', '乙', '1.0.0', 's2'), record('gamma', '丙', '1.0.0', 's3'), record('delta', '丁', '1.0.0', 's4'),
    record('eps', '戊', '1.0.0', 's5'), record('eta', '己', '2.2.0', 's7'),
    // Handed in as a file, not up yet.
    record('phi', '庚', '1.0.0', null, { exported: true, at: at(7) }),
  ]) }))
  return { root, asked }
}

async function minePage(t, root, size) {
  const page = await openPage(`${root}/?mute`, size)
  t.after(() => page.close())
  await page.click('#workshop-open')
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  // 投过的作品's own page (我的发布 shows three at most since 2026-12-08).
  await page.click('.workshop-dialog[open] .ws-subs-all')
  // The backend's part come (正在读取… gone) and the rows drawn.
  await page.until("!document.querySelector('.workshop-dialog[open] .ws-subs-list .ws-loading') && document.querySelectorAll('.workshop-dialog[open] .ws-subs-list li[data-item]').length")
  return page
}
const ROWS = "Object.fromEntries([...document.querySelectorAll('.workshop-dialog[open] .ws-subs-list li[data-item]')].map(li => [li.dataset.item.split('.')[1], { chip: li.querySelector('.ws-chip')?.textContent, online: li.querySelector('.ws-online')?.textContent ?? null, buttons: [...li.querySelectorAll('.ws-inst-actions button')].map(b => b.textContent) }]))"
const rowButton = (id, text) => `[...document.querySelectorAll('.workshop-dialog[open] .ws-subs-list li[data-item="someone.${id}"] .ws-inst-actions button')].find(b => b.textContent === ${JSON.stringify(text)})`

test('投过的作品: one row an item, the buttons its state gives; 作品页 only for what a source read here lists (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root } = await world(t)
  const page = await minePage(t, root)
  const rows = await page.once("document.querySelectorAll('.workshop-dialog[open] .ws-subs-list li[data-item]').length === 7", ROWS)
  assert.deepEqual(rows, {
    phi: { chip: '已导出文件，等站长审核', online: null, buttons: ['发布新版本', '选文件更新…'] },
    eta: { chip: '待审核', online: '线上是 2.1.0', buttons: ['修改', '选文件更新…', '撤回投稿'] },
    // Done with: 不再显示 too (hidden on this device, 2026-12-08).
    eps: { chip: '拒收', online: null, buttons: ['申诉', '不再显示'] },
    delta: { chip: '被退回', online: null, buttons: ['修改后重投', '选文件更新…', '申诉', '不再显示'] },
    gamma: { chip: '待审核', online: null, buttons: ['修改', '选文件更新…', '撤回投稿'] },
    // 乙's card is gone from this device: 选一个接着发… in place of 发布新版本 (接上, 2026-12-10).
    beta: { chip: '已通过，等发布', online: null, buttons: ['选一个接着发…', '选文件更新…'] },
    alpha: { chip: '已上架', online: null, buttons: ['作品页', '发布新版本', '选文件更新…', '从工坊撤回'] },
  })
  // 从工坊撤回 keeps its red.
  assert.ok(await page.evaluate(`${rowButton('alpha', '从工坊撤回')}.classList.contains('danger')`))
  // 作品页: the item's page in the workshop.
  await page.clickWhen(rowButton('alpha', '作品页'))
  await page.until("document.querySelector('.workshop-dialog[open] .ws-detail') && document.querySelector('.workshop-dialog[open]').textContent.includes('someone.alpha')")
})

test('发布新版本 goes straight into that work\'s publishing, its 信息 filled in, the next version; 修改 leaves the one being reviewed where it is till the new one is handed in; a work not here says so and offers one to continue with (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, asked } = await world(t)
  let page = await minePage(t, root)
  await page.clickWhen(rowButton('alpha', '发布新版本'))
  // Its last 信息 has no 分级 (not all there): the steps, not the one page.
  await page.until("[...document.querySelectorAll('dialog.ws-publish[open] p')].some(p => p.textContent.includes('someone.alpha 1.0.0'))")
  // On to 填信息 (clicked until it is there: a click may land while the step draws itself).
  await page.until("[...document.querySelectorAll('dialog.ws-publish[open] h2')].some(h => h.textContent === '填信息') || ((b => b && !b.disabled && (b.click(), false))(document.querySelector('dialog.ws-publish[open] .ws-actions .btn.primary')))")
  const fields = await page.once("document.querySelectorAll('dialog.ws-publish[open] .ws-field').length", "Object.fromEntries([...document.querySelectorAll('dialog.ws-publish[open] .ws-field')].map(f => [f.querySelector('span')?.textContent, f.querySelector('input, textarea')?.value]))")
  assert.equal(fields['版本'], '1.0.1')
  assert.equal(fields['名字'], '甲')
  assert.equal(fields['一句话简介'], '边关武侠。')
  await page.evaluate("document.querySelector('dialog.ws-publish[open]').close()")
  await page.close()

  // 修改 of one being reviewed: its 发布更新, which says the one waiting gives way to it; nothing is taken back for opening it.
  page = await minePage(t, root)
  await page.clickWhen(rowButton('gamma', '修改'))
  await page.until("[...document.querySelectorAll('dialog.ws-publish[open] p')].some(p => p.textContent.startsWith('1.0.0 还在审核，提交后会换成这一份'))")
  assert.equal(await page.evaluate("document.querySelector('dialog.ws-publish[open] .ws-submit').textContent"), '换成这一版提交')
  assert.ok(!asked.some(one => one.startsWith('DELETE')), asked.join(' '))
  await page.evaluate("document.querySelector('dialog.ws-publish[open]').close()")

  // 乙's card is no longer on this device: the row says so; 选一个接着发… offers the cards here with no record of their
  // own (none: every other card here has one), and nothing is opened.
  assert.equal(await page.evaluate(`document.querySelector('.workshop-dialog[open] .ws-subs-list li[data-item="someone.beta"] .ws-gone')?.textContent`), '原来的卡不在了')
  await page.clickWhen(rowButton('beta', '选一个接着发…'))
  assert.equal(await page.once("document.querySelector('dialog.ws-relink-dialog[open]')", "document.querySelector('dialog.ws-relink-dialog[open] .ws-empty')?.textContent"), '这台设备上没有可以接上的：先把它导入回来。')
  assert.equal(await page.evaluate("Boolean(document.querySelector('dialog.ws-publish[open]'))"), false)
})

test('on a phone the buttons go under the words, the words keep their width (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root } = await world(t)
  const page = await minePage(t, root, { width: 390, height: 844 })
  const box = await page.once(
    "document.querySelector('.workshop-dialog[open] .ws-subs-list li[data-item=\"someone.alpha\"] .ws-inst-actions button')",
    "(li => { const body = li.querySelector('.ws-inst-body').getBoundingClientRect(); const actions = li.querySelector('.ws-inst-actions').getBoundingClientRect(); const row = li.getBoundingClientRect(); return { below: actions.top >= body.bottom - 1, bodyWidth: body.width / row.width, right: Math.max(...[...li.querySelectorAll('.ws-inst-actions button')].map(b => b.getBoundingClientRect().right)), width: row.right } })(document.querySelector('.workshop-dialog[open] .ws-subs-list li[data-item=\"someone.alpha\"]'))",
  )
  assert.ok(box.below, JSON.stringify(box))
  assert.ok(box.bodyWidth > 0.8, `the words keep the row's width: ${JSON.stringify(box)}`)
  assert.ok(box.right <= box.width + 1, JSON.stringify(box))
})
