// 下载列表 (the user, 2026-12-19: 「安装的内容如果过大，返回之后虽然还在安装 但是看不到进度，点开内容页面也只有重新安装的按钮，
// 最好有一个下载列表……像浏览器一样」): installs and updates kept by the server as a list (queued, downloading, done, failed,
// cancelled), shown by the page wherever it is and after it is loaded again.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createZipWriter } from '../server/backup-zip.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL, sha256 } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { leftWords, taskLine, taskShare, taskShort } from './workshop-downloads-words.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const MB = 1024 * 1024

async function pack(name) {
  const parts = []
  const zip = createZipWriter(buffer => { parts.push(Buffer.from(buffer)) })
  const files = [['card.png', writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: name, first_mes: '你好。', extensions: {} } })], ['cicatavern-pack.json', Buffer.from(JSON.stringify({ format: 'cicatavern-card-pack', version: 1 }))], ['images/filler.bin', Buffer.alloc(2 * MB, name)]]
  for (const [file, bytes] of files) await zip.addBuffer(file, bytes)
  await zip.addBuffer('files.json', Buffer.from(JSON.stringify({ format: 'cicatavern-pack-files', version: 1, files: files.map(([file, bytes]) => ({ path: file, size: bytes.length, sha256: sha256(bytes) })) })))
  await zip.finish()
  return Buffer.concat(parts)
}

/** An official source with two 文件包, whose files stop half-way until `release()`; `broken`: answered with 404. */
async function world(t) {
  const items = []
  for (const [id, name] of [['someone.one', '第一张大卡'], ['someone.two', '第二张大卡']]) items.push({ meta: { id, type: 'card', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.cicapack` }, bytes: await pack(name) })
  const files = buildSource({ items, privateKeyPem: KEYS.privateKeyPem })
  const state = { held: true, broken: false, waiting: [] }
  state.release = () => {
    state.held = false
    for (const go of state.waiting.splice(0)) go()
  }
  const server = http.createServer((req, res) => {
    const key = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1))
    const body = files.get(key)
    if (!body || (state.broken && key.endsWith('.cicapack'))) return res.writeHead(404).end()
    res.writeHead(200, { 'content-length': body.length })
    if (!state.held || !key.endsWith('.cicapack')) return res.end(body)
    const half = Math.floor(body.length / 2)
    res.write(body.subarray(0, half))
    state.waiting.push(() => res.end(body.subarray(half)))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-downloads-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { downloadRetryMs: 0, sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${server.address().port}` }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body || method !== 'GET' ? JSON.stringify(body ?? {}) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', 'PUT', { privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST')
  await call('/api/workshop/refresh', 'POST')
  const tasks = async () => (await call('/api/workshop/downloads')).body.tasks
  const until = async check => {
    for (const end = Date.now() + 20000; ; await new Promise(resolve => setTimeout(resolve, 25))) {
      const list = await tasks()
      if (check(list)) return list
      if (Date.now() > end) throw new Error(`timed out: ${JSON.stringify(list)}`)
    }
  }
  return { root, call, state, tasks, until }
}

test('the list: one downloading with how much has come, the next queued; the queued one cancelled at once, the other finishing; ended ones cleared', async t => {
  const { call, state, tasks, until } = await world(t)
  const install = (id, ticket) => call(`/api/workshop/items/${id}/install`, 'POST', { ticket })
  const first = install('someone.one', 'a'.repeat(16))
  let list = await until(all => all[0]?.part?.received > 0)
  const second = install('someone.two', 'b'.repeat(16))
  list = await until(all => all.length === 2)
  assert.deepEqual(list.map(one => [one.ticket, one.itemId, one.kind, one.state, one.cancellable]), [['a'.repeat(16), 'someone.one', 'install', 'downloading', true], ['b'.repeat(16), 'someone.two', 'install', 'waiting', true]])
  assert.equal(list[0].name, '第一张大卡')
  assert.ok(list[0].part.total > 2 * MB && list[0].part.received < list[0].part.total)
  // The queued one, while the first still hangs.
  assert.equal((await call(`/api/workshop/downloads/tasks/${'b'.repeat(16)}/cancel`, 'POST')).status, 200)
  const stopped = await second
  assert.deepEqual([stopped.status, stopped.body.cancelled], [409, true])
  // Not an ended one's to cancel, nor one under way to clear.
  assert.equal((await call(`/api/workshop/downloads/tasks/${'b'.repeat(16)}/cancel`, 'POST')).status, 404)
  assert.deepEqual((await call('/api/workshop/downloads/clear', 'POST')).body.tasks.map(one => one.itemId), ['someone.one'])
  state.release()
  assert.equal((await first).status, 200)
  list = await tasks()
  assert.deepEqual(list.map(one => [one.state, one.cancellable, Boolean(one.ended), 'part' in one]), [['done', false, true, false]])
  assert.deepEqual((await call('/api/workshop/installed')).body.items.map(one => one.id), ['someone.one'], 'the cancelled one is not in')

  // One that fails says why; asked for what is not there, nothing is listed.
  state.broken = true
  assert.equal((await install('someone.two', 'c'.repeat(16))).status, 502)
  assert.equal((await install('someone.none', 'd'.repeat(16))).status, 404)
  list = await tasks()
  assert.deepEqual(list.map(one => one.state), ['done', 'failed'])
  assert.match(list[1].error, /下载失败/)
  assert.deepEqual((await call('/api/workshop/downloads/clear', 'POST', { ticket: 'a'.repeat(16) })).body.tasks.map(one => one.state), ['failed'])
  // Cancelled while it downloads: so it says.
  Object.assign(state, { broken: false, held: true })
  const third = install('someone.two', 'e'.repeat(16))
  await until(all => all.at(-1)?.part?.received > 0)
  assert.equal((await call(`/api/workshop/downloads/tasks/${'e'.repeat(16)}/cancel`, 'POST')).status, 200)
  assert.equal((await third).body.cancelled, true)
  assert.equal((await tasks()).at(-1).state, 'cancelled')
})

test('its words: how far, how fast, how long still; no share where the size is not known', () => {
  const size = n => `${Math.round(n / MB)} MB`
  const task = more => ({ itemId: 'a.b', kind: 'install', state: 'downloading', part: { id: 'p', itemId: 'a.b', name: 'x', received: 30 * MB, total: 120 * MB }, ...more })
  assert.equal(taskShare(task()), 25)
  assert.equal(taskShort(task()), '下载中 25%')
  assert.equal(taskLine(task(), { size, rate: 3 * MB }), '30 MB / 120 MB · 3 MB/s · 还要约 30 秒')
  assert.equal(taskLine(task({ part: { id: 'p', itemId: 'dep.x', name: '设定集', received: 5 * MB, total: 0 } }), { size }), '先下载它要用的「设定集」 · 已下 5 MB')
  assert.deepEqual([leftWords(0, 5), leftWords(100, 0), leftWords(600, 5), leftWords(1e6, 1)], ['', '', '还要约 2 分钟', '还要 1 小时以上'])
  assert.equal(taskShort(task({ state: 'working', kind: 'update', part: undefined })), '正在更新…')
  assert.equal(taskLine(task({ state: 'failed', error: '没网' }), { size }), '没装上：没网')
  // An update by its changed parts: said while it comes, and how little it was after.
  assert.equal(taskLine(task({ kind: 'update', part: { id: 'p', itemId: 'a.b', name: 'x', received: 3 * MB, total: 18 * MB, whole: 168 * MB } }), { size }), '3 MB / 18 MB · 只下变了的，整包 168 MB')
  assert.equal(taskLine({ kind: 'update', state: 'done', partial: { fetched: 18 * MB, whole: 168 * MB } }, { size }), '已更新，只下了变了的 18 MB（整包 168 MB）')
  assert.equal(taskLine({ kind: 'update', state: 'done' }, { size }), '已更新')
})

test('the page: left while it downloads, its card and its page say how far, not 安装; the list shows it, also after the app is loaded again; done, the page is told (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 240000 }, async t => {
  const { root, state } = await world(t)
  const page = await openPage(`${root}/?mute`, { width: 1200, height: 900 })
  t.after(() => page.close())
  const opened = async () => {
    await page.click('#workshop-open')
    await page.until("document.querySelectorAll('.workshop-dialog[open] .ws-tile').length === 2")
  }
  const tile = name => `[...document.querySelectorAll('.workshop-dialog[open] .ws-tile')].find(one => one.textContent.includes('${name}'))`
  await opened()
  await page.clickWhen(tile('第一张大卡'))
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-hero-actions .btn')].find(one => one.textContent === '安装…')")
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-preview .ws-actions .btn')].find(one => one.textContent === '安装')")
  await page.until("/%/.test(document.querySelector('.workshop-dialog[open] .ws-preview .ws-actions .btn.primary')?.textContent)")
  // Back twice: its page has no 安装 but how far it is, the list's card too, the toolbar counts it.
  await page.click('.workshop-dialog[open] .ws-back')
  assert.deepEqual(await page.once("document.querySelector('.workshop-dialog[open] .ws-hero-actions .ws-task-btn')", "[...document.querySelectorAll('.workshop-dialog[open] .ws-hero-actions .btn')].map(one => one.textContent.replace(/\\d+/, 'N'))"), ['下载中 N%', '喜欢'])
  await page.click('.workshop-dialog[open] .ws-back')
  assert.match(await page.once("document.querySelector('.workshop-dialog[open] .ws-task-chip')", "document.querySelector('.workshop-dialog[open] .ws-task-chip').textContent"), /^下载中 \d+%$/)
  await page.until("document.querySelector('.ws-downloads-open .ws-count-dot')?.textContent === '1'")
  // The list.
  await page.click('.ws-downloads-open')
  const listed = await page.once("document.querySelector('.ws-downloads-pop .ws-task')", "[...document.querySelectorAll('.ws-downloads-pop .ws-task')].map(one => ({ name: one.querySelector('.ws-task-name').textContent, state: one.dataset.state, line: one.querySelector('.ws-task-line').textContent, bar: Number(one.querySelector('[role=progressbar]').getAttribute('aria-valuenow')), act: one.querySelector('.ws-task-act').textContent }))")
  assert.equal(listed.length, 1)
  assert.deepEqual([listed[0].name, listed[0].state, listed[0].act], ['第一张大卡', 'downloading', '取消'])
  assert.match(listed[0].line, /MB \/ .*MB/)
  assert.ok(listed[0].bar > 20 && listed[0].bar < 80, `about half: ${listed[0].bar}`)
  // The app loaded again over it: it goes on, shown beside 创意工坊 and in the list.
  await page.evaluate('location.reload()').catch(() => {})
  await page.until("document.documentElement.dataset.edition && /%/.test(document.querySelector('#workshop-open > span')?.dataset.task)")
  await opened()
  await page.until("document.querySelector('.workshop-dialog[open] .ws-task-chip')")
  state.release()
  // Done without this page having asked: its card says so, the new card is in the pane, nothing under way any more.
  await page.until(`${tile('第一张大卡')}?.querySelector('.ws-chip')?.textContent === '已安装'`)
  await page.until("document.querySelector('#card-list')?.textContent.includes('第一张大卡') && document.querySelector('.ws-downloads-open .ws-count-dot').hidden && !document.querySelector('#workshop-open > span').dataset.task")
  // One that failed: 重试 there asks again and gets it.
  state.broken = true
  await page.clickWhen(tile('第二张大卡'))
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-hero-actions .btn')].find(one => one.textContent === '安装…')")
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-preview .ws-actions .btn')].find(one => one.textContent === '安装')")
  await page.until("[...document.querySelectorAll('.workshop-dialog[open] .ws-preview .ws-actions .btn')].some(one => one.textContent === '安装' && !one.disabled)")
  await page.click('.workshop-dialog[open] .ws-back')
  await page.click('.ws-downloads-open')
  await page.until("document.querySelector('.ws-downloads-pop .ws-task[data-state=failed]')")
  state.broken = false
  await page.clickWhen("[...document.querySelectorAll('.ws-downloads-pop .ws-task[data-state=failed] .btn')].find(one => one.textContent === '重试')")
  await page.until("[...document.querySelectorAll('.workshop-dialog[open] .ws-hero-actions .btn')].some(one => one.textContent === '已安装 · 查看')")
  // The list keeps both as done; cleared, it is empty and says what comes there.
  await page.click('.ws-downloads-open')
  await page.until("document.querySelectorAll('.ws-downloads-pop .ws-task[data-state=done]').length === 2")
  await page.click('.ws-downloads-clear')
  await page.until("!document.querySelector('.ws-downloads-pop .ws-task') && !document.querySelector('.ws-downloads-pop .ws-empty-line').hidden")
})

// To be looked at: SCREENSHOTS=<folder>.
test('what it looks like', { skip: (!browserPath() && 'no Chrome or Edge here') || (!process.env.SCREENSHOTS && 'SCREENSHOTS not set'), timeout: 240000 }, async t => {
  await mkdir(process.env.SCREENSHOTS, { recursive: true })
  for (const [kind, width, height, style] of [['phone', 412, 907, 'glass'], ['phone-lamp', 412, 907, 'lamp'], ['desktop', 1200, 820, 'glass']]) {
    const { root, call, state, until } = await world(t)
    await call('/api/settings', 'PUT', { webFonts: false, appearance: { style } })
    state.broken = true
    await call('/api/workshop/items/someone.two/install', 'POST', { ticket: 'f'.repeat(16) })
    state.broken = false
    call('/api/workshop/items/someone.one/install', 'POST', { ticket: 'a'.repeat(16) }).catch(() => {})
    await until(all => all.some(one => one.part?.received > 0))
    call('/api/workshop/items/someone.two/install', 'POST', { ticket: 'b'.repeat(16) }).catch(() => {})
    const page = await openPage('about:blank')
    t.after(() => page.close())
    const mobile = kind !== 'desktop'
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile })
    await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: mobile })
    await page.cdp('Page.navigate', { url: `${root}/?mute` })
    await page.until("document.documentElement.dataset.edition && document.querySelector('#workshop-open > span')?.dataset.task")
    const settled = () => page.until("document.getAnimations().every(one => one.playState !== 'running' || one.effect?.getTiming().iterations === Infinity)", 5000).catch(() => {})
    const shot = async name => { await settled(); await writeFile(path.join(process.env.SCREENSHOTS, `${name}-${kind}.png`), await page.screenshot()) }
    if (mobile) await page.click('#toggle-left')
    await shot('dl-1-pane')
    await page.click('#workshop-open')
    await page.until("document.querySelector('.workshop-dialog[open] .ws-task-chip')")
    await shot('dl-2-browse')
    await page.click('.ws-downloads-open')
    await page.until("document.querySelectorAll('.ws-downloads-pop .ws-task').length === 2")
    await shot('dl-3-list')
    await page.clickWhen("[...document.querySelectorAll('.ws-downloads-pop .ws-task-name')].find(one => one.textContent === '第一张大卡')")
    await page.until("document.querySelector('.workshop-dialog[open] .ws-hero-actions .ws-task-btn')")
    await shot('dl-4-detail')
    state.release()
    await page.close()
  }
})
