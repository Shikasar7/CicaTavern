// 已安装 says what to update and folds its rows (the player's ask, 2026-12-08: 「希望工坊更新提示看到红点后点进去能有
// 指路，最好有个已安装的待更新页，然后能更直观看到哪些更新了」「已安装里一些文字过多的插件/mod描述等我希望可以折叠只
// 显示条目名且默认折叠」): the button's dot for updates opens 已安装 on 有更新, its tab carries the number, a row shows
// 1.0.0 → 1.1.0 and what changed in a block of its own, 全部更新 ends in a sheet that leads to each row, and the rows
// are one line until opened, what matters said on that line.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const card = (id, name, version = '1.0.0', meta = {}) => ({ meta: { id, type: 'card', name, version, rating: 'all', summary: `${name}的故事。`, tags: [], fileName: `${id}-${version}.png`, ...meta }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: `${name} ${version}`, first_mes: '你好。', extensions: {} } }) })
const book = (version = '1.0.0') => ({ meta: { id: 'someone.north', type: 'worldbook', name: '北境设定集', version, rating: 'all', fileName: `someone.north-${version}.json` }, bytes: Buffer.from(JSON.stringify({ name: '北境设定集', entries: { 0: { uid: 0, key: ['北境'], content: `北境很冷。${version}`, comment: '地点' } } })) })
const plugin = () => ({
  meta: { id: 'someone.dice', type: 'plugin', name: '骰子', version: '1.0.0', rating: 'all', fileName: 'someone.dice-1.0.0.json', scripts: { read: true } },
  bytes: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '骰子', about: '掷骰子。'.repeat(40), scripts: [{ type: 'script', enabled: true, name: '骰子', id: '骰子', content: 'let a = 1', info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })),
})
const FIRST = [card('someone.yanhuiguan', '雁回关'), card('someone.rain', '雨巷书店'), book(), plugin()]
const SECOND = [card('someone.yanhuiguan', '雁回关', '1.1.0', { changes: '加了一个新结局。\n修了第二幕的错字。' }), card('someone.rain', '雨巷书店'), book('1.1.0'), plugin()]

async function serve(t, handler) {
  const server = http.createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

async function world(t) {
  const host = { files: buildSource({ items: FIRST, privateKeyPem: KEYS.privateKeyPem, serial: 1 }) }
  const source = await serve(t, (req, res) => {
    const found = host.files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(found ? 200 : 404)
    res.end(found ?? undefined)
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-inst-updates-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method = 'GET', body) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST', {})
  await call('/api/workshop/refresh', 'POST')
  for (const id of ['someone.yanhuiguan', 'someone.rain', 'someone.north', 'someone.dice']) {
    const done = await call(`/api/workshop/items/${id}/install`, 'POST', {})
    if (!done.installed) throw new Error(`${id}: ${JSON.stringify(done)}`)
  }
  // Two of them have a newer version now.
  host.files = buildSource({ items: SECOND, privateKeyPem: KEYS.privateKeyPem, serial: 2 })
  await call('/api/workshop/refresh', 'POST')
  return { root, call }
}

const ROWS = `JSON.stringify([...document.querySelectorAll('.workshop-dialog .ws-installed > li > .ws-fold')].map(row => ({ name: row.querySelector('strong').textContent, open: row.classList.contains('open'), expanded: row.querySelector('.ws-fold-toggle').getAttribute('aria-expanded'), line: row.querySelector('.ws-fold-line')?.textContent ?? '', tone: row.querySelector('.ws-fold-line')?.className.replace('ws-fold-line', '').trim() ?? '', height: Math.round(row.querySelector('.ws-fold-body').getBoundingClientRect().height), chips: [...row.querySelectorAll('.ws-fold-head .ws-chip')].map(chip => chip.textContent) })))`

test('the dot for updates leads to 已安装 on 有更新; rows folded; versions and changes; 全部更新 says what it did (in a browser, a phone)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root } = await world(t)
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  // The button says why its dot is on.
  assert.equal(await page.until("document.getElementById('workshop-open').classList.contains('has-dot') && document.getElementById('workshop-open').title"), '工坊：2 个有更新')
  await page.click('#workshop-open')
  const landed = JSON.parse(await page.until("(() => { const active = document.querySelector('.workshop-dialog .ws-tabs .active'); const on = document.querySelector('.workshop-dialog .ws-inst-filter[aria-pressed=\"true\"]'); return active && on && document.querySelectorAll('.workshop-dialog .ws-installed > li > .ws-fold').length ? JSON.stringify({ tab: active.dataset.tab, label: active.textContent, filter: on.dataset.filter, chips: [...document.querySelectorAll('.workshop-dialog .ws-inst-filter')].map(one => one.textContent), all: document.querySelector('.workshop-dialog .ws-update-all')?.textContent }) : null })()"))
  assert.deepEqual(landed, { tab: 'installed', label: '已安装2', filter: 'update', chips: ['全部（4）', '有更新（2）', '角色卡（2）', '插件（1）', '世界书（1）'], all: '全部更新（2）' })

  // Folded, one line each saying the versions in the accent.
  // While the list is drawn anew there is none of them for a moment, and every one of none is folded.
  // Read in the same go as they are there.
  const rows = JSON.parse(await page.once("(bodies => bodies.length > 0 && bodies.every(body => body.getBoundingClientRect().height < 0.5))([...document.querySelectorAll('.workshop-dialog .ws-installed > li > .ws-fold .ws-fold-body')])", ROWS))
  assert.deepEqual(rows.map(row => [row.name, row.open, row.expanded, row.line, row.tone, row.height]), [
    ['雁回关', false, 'false', '有更新 1.0.0 → 1.1.0', 'accent', 0],
    ['北境设定集', false, 'false', '有更新 1.0.0 → 1.1.0', 'accent', 0],
  ])

  // Opened: the head's line gone (the body says it), what changed in a block of its own, the buttons from its left edge (its border and padding), 删除 last.
  // Focused first (a key on it): the row opens in place, nothing drawn again, the focus where it was. Once the window has
  // read what it reads at opening (a list drawn again behind takes any focus with it; seen under load).
  await page.until("document.querySelector('.workshop-dialog .ws-refresh') && !document.querySelector('.workshop-dialog .ws-refresh').disabled")
  await page.until("(() => { const b = [...document.querySelectorAll('.workshop-dialog .ws-fold')].find(row => row.textContent.includes('雁回关'))?.querySelector('.ws-fold-toggle'); if (!b) return false; b.focus(); b.click(); return true })()")
  const opened = JSON.parse(await page.until("(() => { const row = [...document.querySelectorAll('.workshop-dialog .ws-fold')].find(one => one.textContent.includes('雁回关')); const block = row.querySelector('.ws-changes'); return row.classList.contains('open') && row.querySelector('.ws-fold-body').getBoundingClientRect().height > 40 && row.querySelector('.ws-fold-line').getBoundingClientRect().height < 0.5 ? JSON.stringify({ versions: block.querySelector('.ws-version-arrow').textContent, text: block.querySelector('p').textContent, focus: document.activeElement === row.querySelector('.ws-fold-toggle'), update: Boolean([...row.querySelectorAll('.ws-inst-actions button')].find(b => b.textContent === '更新')), last: [...row.querySelectorAll('.ws-inst-actions button')].at(-1).textContent, headLine: Math.round(row.querySelector('.ws-fold-line').getBoundingClientRect().height), left: Math.round(row.querySelector('.ws-inst-actions').getBoundingClientRect().left - row.getBoundingClientRect().left) }) : null })()"))
  assert.deepEqual(opened, { versions: '1.0.0 → 1.1.0', text: '加了一个新结局。\n修了第二幕的错字。', focus: true, update: true, last: '删除', headLine: 0, left: 11 })
  // The window drawn again behind (刷新, the focus left where it is): the row still open, its button focused again.
  await page.evaluate("document.querySelector('.workshop-dialog .ws-refresh').click()")
  await page.until("document.querySelector('.workshop-dialog .ws-refresh').disabled === false && document.querySelector('.workshop-dialog .ws-installed')")
  assert.equal(await page.until("(() => { const row = [...document.querySelectorAll('.workshop-dialog .ws-fold')].find(one => one.textContent.includes('雁回关')); return row?.classList.contains('open') && document.activeElement === row.querySelector('.ws-fold-toggle') ? 'kept' : null })()", 10000), 'kept')
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog .ws-fold')].find(row => row.textContent.includes('北境设定集'))?.querySelector('.ws-fold-chevron')")
  assert.equal(await page.until("[...document.querySelectorAll('.workshop-dialog .ws-fold.open .ws-changes p')].map(p => p.textContent).find(text => text === '没写改了什么') ?? null"), '没写改了什么')
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog .ws-fold')].find(row => row.textContent.includes('雁回关'))?.querySelector('.ws-fold-toggle')")
  await page.until("(() => { const row = [...document.querySelectorAll('.workshop-dialog .ws-fold')].find(one => one.textContent.includes('雁回关')); return !row.classList.contains('open') && row.querySelector('.ws-fold-toggle').getAttribute('aria-expanded') === 'false' && row.querySelector('.ws-fold-body').getBoundingClientRect().height < 0.5 })()")
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'installed-updates.png'), await page.screenshot())

  // 全部更新: the sheet says what was updated, from → to; the strip goes back to 全部 with 都是最新的了; 刚更新 on both.
  await page.click('.workshop-dialog .ws-update-all')
  const sheet = await page.until("(() => { const box = document.querySelector('dialog.ws-updated-sheet[open]'); return box ? [...box.querySelectorAll('.ws-updated-row')].map(row => row.textContent).join('|') : null })()")
  assert.equal(sheet, '雁回关1.0.0 → 1.1.0|北境设定集1.0.0 → 1.1.0')
  assert.doesNotMatch(await page.evaluate("document.querySelector('dialog.ws-updated-sheet').textContent"), /null|undefined/)
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'installed-update-all.png'), await page.screenshot())
  // A line leads to its row: opened there, lit.
  await page.clickWhen("[...document.querySelectorAll('dialog.ws-updated-sheet .ws-updated-row')].find(row => row.textContent.includes('北境设定集'))")
  const after = JSON.parse(await page.until("(() => { const row = [...document.querySelectorAll('.workshop-dialog .ws-fold')].find(one => one.textContent.includes('北境设定集')); return !document.querySelector('dialog.ws-updated-sheet') && row?.classList.contains('open') && row.classList.contains('ws-flash') ? JSON.stringify({ filter: document.querySelector('.workshop-dialog .ws-inst-filter[aria-pressed=\"true\"]').dataset.filter, fresh: document.querySelector('.workshop-dialog .ws-inst-fresh')?.textContent ?? '', tab: document.querySelector('.workshop-dialog .ws-tabs .active').textContent, updateChip: Boolean(document.querySelector('.workshop-dialog .ws-inst-filter[data-filter=\"update\"]')) }) : null })()"))
  assert.deepEqual(after, { filter: 'all', fresh: '都是最新的了', tab: '已安装', updateChip: false })
  const all = JSON.parse(await page.evaluate(ROWS))
  assert.deepEqual(all.map(row => [row.name, row.chips]), [['雁回关', ['最新', '刚更新']], ['雨巷书店', ['最新']], ['北境设定集', ['最新', '刚更新']], ['骰子', ['最新']]])
  // A plugin: its switch on the head, its long description folded away; the switch does not open the row.
  const dice = JSON.parse(await page.evaluate("(() => { const row = [...document.querySelectorAll('.workshop-dialog .ws-fold')].find(one => one.textContent.includes('骰子')); const head = row.querySelector('.ws-fold-head'); const sw = head.querySelector('.ws-inst-switch'); const r = row.getBoundingClientRect(), s = sw.getBoundingClientRect(), c = head.querySelector('.ws-fold-chevron').getBoundingClientRect(); return JSON.stringify({ open: row.classList.contains('open'), switchBeforeChevron: s.right <= c.left, sameRow: Math.abs((s.top + s.bottom) / 2 - (c.top + c.bottom) / 2) < 4, inside: s.right <= r.right && s.left >= r.left, headHeight: Math.round(head.getBoundingClientRect().height) }) })()"))
  assert.deepEqual({ ...dice, headHeight: dice.headHeight <= 64 }, { open: false, switchBeforeChevron: true, sameRow: true, inside: true, headHeight: true })
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog .ws-fold')].find(row => row.textContent.includes('骰子'))?.querySelector('.ws-inst-switch')")
  await page.until("[...document.querySelectorAll('.workshop-dialog .ws-fold')].find(row => row.textContent.includes('骰子'))?.querySelector('.ws-inst-switch.on')")
  assert.equal(await page.evaluate("[...document.querySelectorAll('.workshop-dialog .ws-fold')].find(row => row.textContent.includes('骰子')).classList.contains('open')"), false)
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'installed-all.png'), await page.screenshot())

  // Closed and opened again: 刚更新 is gone, the dot off.
  await page.click('.workshop-dialog .ws-close')
  assert.equal(await page.until("!document.getElementById('workshop-open').classList.contains('has-dot') && !document.querySelector('.workshop-dialog[open]')"), true)
  await page.click('#workshop-open')
  await page.until("document.querySelector('.workshop-dialog .ws-tabs .active')?.dataset.tab")
  await page.click('.workshop-dialog [data-tab="installed"]')
  // The list as it was is there until it is drawn anew.
  assert.equal(await page.until("document.querySelectorAll('.workshop-dialog .ws-installed > li > .ws-fold').length === 4 && !document.querySelector('.workshop-dialog .ws-just')"), true)
})

// The user, 2026-12-23: with many cards the workshop's buttons felt stuck. A tab opens with what is known; the answer
// behind it is drawn when it says something new.
test('a tab opens at once, before 已安装 is read again (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, call } = await world(t)
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.until("document.getElementById('workshop-open').classList.contains('has-dot')")
  await page.click('#workshop-open')
  await page.until("document.querySelector('.workshop-dialog .ws-installed') && !document.querySelector('.workshop-dialog .ws-refresh').disabled")
  await page.click('.workshop-dialog [data-tab="browse"]')
  await page.until("document.querySelector('.workshop-dialog .ws-grid')")
  await page.evaluate("(() => { const real = window.fetch; window.fetch = (url, ...rest) => String(url).endsWith('/api/workshop/installed') ? new Promise(done => { window.letGo = () => done(real(url, ...rest)) }) : real(url, ...rest) })()")
  await page.click('.workshop-dialog [data-tab="installed"]')
  const held = "(() => { const tab = document.querySelector('.workshop-dialog .ws-tabs .active')?.dataset.tab; const rows = document.querySelectorAll('.workshop-dialog .ws-installed > li').length; return tab === 'installed' && rows && window.letGo ? rows : null })()"
  // 有更新, where the button's dot led: two of them.
  assert.equal(await page.until(held), 2)
  // Deleted elsewhere meanwhile: gone once the answer is in.
  await call('/api/workshop/installed/someone.yanhuiguan', 'DELETE')
  await page.evaluate('window.letGo()')
  assert.equal(await page.until("document.querySelectorAll('.workshop-dialog .ws-installed > li').length === 1"), true)
})
