// 通知 and 投过的作品 (the user, 2026-12-08: 「通知能单独放在右上角一个小喇叭图标里吗？投过的作品能按类别分类，分页展示……
// 被退回的也不能舍弃隐藏」): the 小喇叭 in the toolbar (logged in only, the unread counted, opened: marked read, a notice
// about a 投稿 to its row); 我的发布 with a summary (counts, 要处理); a page of its own by kind and state, searched, 20 a
// page, rows hidden on this device and found again.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const at = n => new Date(Date.UTC(2026, 11, 8, 12, 0, 0) - n * 60_000).toISOString()
// 22 plugins up, and one each of the rest; one from an older backend that does not say its kind (this device's record
// does: a plugin); a 申诉 answered.
function submissions() {
  return [
    { id: 's-ret', itemId: 'someone.ret', version: '1.0.0', name: '退回的卡', type: 'card', status: 'returned', reason: '分级不对', at: at(1) },
    { id: 's-rej', itemId: 'someone.rej', version: '1.0.0', name: '拒收的卡', type: 'card', status: 'rejected', reason: '搬运', at: at(2) },
    { id: 's-q', itemId: 'someone.queue', version: '1.0.0', name: '排队的预设', type: 'preset', status: 'queued', at: at(3) },
    { id: 's-app', itemId: 'someone.book', version: '1.0.0', name: '下架的世界书', type: 'worldbook', status: 'revoked', reason: '规则', appeal: { id: 'a1', at: at(4), answer: '维持下架', answeredAt: at(4) }, at: at(5) },
    { id: 's-nt', itemId: 'someone.notype', version: '1.0.0', name: '没写种类', status: 'published', at: at(6) },
    ...Array.from({ length: 22 }, (_, i) => ({ id: `s-p${i}`, itemId: `someone.p${String(i).padStart(2, '0')}`, version: '1.0.0', name: `插件${i}`, type: 'plugin', status: 'published', at: at(10 + i) })),
  ]
}

async function world(t, { loggedIn = true } = {}) {
  // The notices as the backend writes them (schema.sql review_notice): no name, the 投稿's id as ref.
  const REAL = [['投稿已退回：分级不对', 's-ret'], ['投稿已通过审核', 's-p0'], ['投稿已通过审核', 's-gone']]
  const state = { submissions: submissions(), notices: Array.from({ length: 11 }, (_, i) => ({ id: `n${i}`, at: at(i), text: REAL[i]?.[0] ?? `通知 ${i}`, read: false, kind: REAL[i] ? 'review' : 'system', ...(REAL[i] ? { ref: REAL[i][1] } : {}) })), read: [] }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    req.on('data', chunk => chunks.push(chunk)).on('end', () => {
      const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
      const identity = { uid: 'u1', handle: 'someone', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-01', about: '', keys: [] }
      if (url.pathname === '/v1/me') return json({ identity, notices: state.notices.filter(one => !one.read).length })
      if (url.pathname === '/v1/submissions') return json({ submissions: state.submissions })
      if (url.pathname === '/v1/notices') return json({ notices: state.notices })
      if (url.pathname === '/v1/notices/read') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        state.read.push(body)
        for (const one of state.notices) if (body.all || body.ids?.includes(one.id)) one.read = true
        return json({ ok: true })
      }
      if (url.pathname === '/v1/me/creator') return json({ level: null, score: 0, next: null, title: null, titles: [], achievements: [], discord: {} })
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('{"error":"not-found"}')
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-mine-page-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  if (loggedIn) await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'someone', name: '雨夜写卡人', role: 'user', since: '2026-12-01' } }))
  // This device's record of the one whose kind the backend does not say.
  await writeFile(path.join(dataRoot, 'workshop', 'published.json'), JSON.stringify({ items: { 'someone.notype': { itemId: 'someone.notype', type: 'plugin', localId: 'gone', name: '没写种类', version: '1.0.0', info: {}, submission: 's-nt', at: at(6) } } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [], backend: [`http://127.0.0.1:${server.address().port}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = (pathname, method = 'GET') => fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: method === 'POST' ? '{}' : undefined })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST')
  return { root, state }
}

async function workshopPage(t, root, size) {
  const page = await openPage(`${root}/?mute`, size)
  t.after(() => page.close())
  await page.click('#workshop-open')
  await page.until("document.querySelector('.workshop-dialog[open] .ws-tabs [data-tab=mine]')")
  return page
}
const ROWS = "[...document.querySelectorAll('.workshop-dialog[open] .ws-subs-list li[data-item]')].map(li => li.dataset.item.split('.')[1])"
const pageOf = page => page.once("document.querySelector('.workshop-dialog[open] .ws-subs-list li[data-item], .workshop-dialog[open] .ws-subs-list .ws-empty-line')", `({ rows: ${ROWS}, at: document.querySelector('.workshop-dialog[open] .ws-page-at')?.textContent ?? null })`)
const chipOf = (row, key) => `document.querySelector('.workshop-dialog[open] ${row} .ws-choice[data-key="${key}"]')`

test('通知: the 小喇叭 only logged in; its count (9+); opened, the unread marked read (shown unread this time), the count gone; Esc closes it, not the window (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const out = await world(t, { loggedIn: false })
  let page = await workshopPage(t, out.root)
  assert.equal(await page.evaluate("Boolean(document.querySelector('.workshop-dialog[open] .ws-notices-open'))"), false, 'logged out: none')
  await page.close()

  const { root, state } = await world(t)
  page = await workshopPage(t, root)
  assert.equal(await page.once("document.querySelector('.ws-notices-open .ws-bell-count:not([hidden])')", "document.querySelector('.ws-notices-open .ws-bell-count').textContent"), '9+')
  // Between 刷新 and 关闭.
  assert.deepEqual(await page.evaluate("[...document.querySelector('.workshop-dialog[open] .ws-tools').children].map(n => [...n.classList].find(c => ['ws-refresh', 'ws-notices-open', 'ws-close'].includes(c))).filter(Boolean)"), ['ws-refresh', 'ws-notices-open', 'ws-close'])
  // Once the window has read what it reads at opening: drawn again behind, the panel just opened went with it (seen under load).
  await page.until("document.querySelector('.workshop-dialog .ws-refresh') && !document.querySelector('.workshop-dialog .ws-refresh').disabled")
  await page.click('.ws-notices-open')
  const opened = await page.once("document.querySelector('.workshop-dialog[open] .ws-notices-pop li')", "({ unread: document.querySelectorAll('.ws-notices-pop li.unread').length, link: document.querySelectorAll('.ws-notices-pop li.ws-notice-link').length, count: true })")
  // All eleven fit: seen, the count gone.
  await page.until("document.querySelector('.ws-bell-count').hidden")
  assert.deepEqual(opened, { unread: 11, link: 3, count: true }, 'drawn as unread this time, the count gone')
  for (const end = Date.now() + 10000; state.read.flatMap(one => one.ids ?? []).length < 11 && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(new Set(state.read.flatMap(one => one.ids ?? [])).size, 11, 'marked read by their ids')
  // Esc: the panel closes, the window stays.
  await page.evaluate("document.querySelector('.workshop-dialog[open]').dispatchEvent(new Event('cancel', { cancelable: true }))")
  await page.until("!document.querySelector('.ws-notices-pop') && document.querySelector('.workshop-dialog[open]')")
  // Opened again: read now.
  await page.click('.ws-notices-open')
  assert.equal(await page.once("document.querySelector('.ws-notices-pop li')", "document.querySelectorAll('.ws-notices-pop li.unread').length"), 0)
  // A click outside closes it.
  await page.evaluate("document.querySelector('.workshop-dialog[open] .ws-body').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")
  await page.until("!document.querySelector('.ws-notices-pop')")
})

test('the 小喇叭 tapped while the window still reads what it reads at opening: its panel stays open once that comes (in a browser, a phone and a computer)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  for (const size of [{ width: 390, height: 844 }, { width: 1200, height: 900 }]) {
    // A pending mark-read from the first browser must not clear the next browser's unread count.
    const { root } = await world(t)
    const page = await openPage(`${root}/?mute`, size)
    t.after(() => page.close())
    // A slow phone: the list the window reads at opening held until let go.
    await page.evaluate(`(() => {
      const real = window.fetch
      window.__held = []
      window.fetch = (url, ...rest) => String(url).includes('/api/workshop/catalog') && !window.__let
        ? new Promise(resolve => window.__held.push(() => resolve(real(url, ...rest))))
        : real(url, ...rest)
    })()`)
    await page.click('#workshop-open')
    await page.until("window.__held.length && document.querySelector('.workshop-dialog[open] .ws-refresh[disabled]') && document.querySelector('.workshop-dialog[open] .ws-bell-count:not([hidden])')")
    await page.click('.ws-notices-open')
    await page.until("document.querySelector('.workshop-dialog[open] .ws-notices-pop li')")
    await page.evaluate("document.querySelector('.ws-notices-pop').scrollTop = 40; window.__let = true; window.__held.splice(0).forEach(go => go())")
    // The window drawn again with what came: the panel still there, under the new 小喇叭, said open on it.
    const after = JSON.parse(await page.until("(() => { const refresh = document.querySelector('.workshop-dialog[open] .ws-refresh'); if (!refresh || refresh.disabled) return null; const pop = document.querySelector('.workshop-dialog[open] .ws-notices-pop'); const bell = document.querySelector('.workshop-dialog[open] .ws-notices-open'); return JSON.stringify({ pop: Boolean(pop), items: pop?.querySelectorAll('li').length ?? 0, expanded: bell?.getAttribute('aria-expanded'), under: pop && bell ? pop.getBoundingClientRect().top >= bell.getBoundingClientRect().bottom - 1 : false }) })()"))
    assert.deepEqual(after, { pop: true, items: 11, expanded: 'true', under: true }, JSON.stringify(size))
    // The lines seen are still marked read: the new 小喇叭's count goes. Waited for, as a line is marked a moment after it
    // has been in view (whenSeen), which a busy machine may not have reached when the window was drawn again.
    await page.until("document.querySelector('.workshop-dialog[open] .ws-notices-open .ws-bell-count')?.hidden")
    await page.close()
  }
})

test('a notice about a 投稿 says which: its name before what the backend says, from the 投稿 list (read with the notices when not read yet); one not found as it is (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root } = await world(t)
  const page = await workshopPage(t, root)
  // Straight to the 小喇叭: 投过的作品 never opened, its list read now.
  await page.click('.ws-notices-open')
  const lines = await page.once("document.querySelectorAll('.ws-notices-pop li').length === 11", "[...document.querySelectorAll('.ws-notices-pop li')].slice(0, 4).map(li => [li.querySelector('.ws-notice-name')?.textContent ?? null, li.querySelector('.ws-notice-text').textContent])")
  assert.deepEqual(lines, [
    ['「退回的卡」', '「退回的卡」投稿已退回：分级不对'],
    ['「插件0」', '「插件0」投稿已通过审核'],
    [null, '投稿已通过审核'],
    [null, '通知 3'],
  ])
  assert.ok(await page.evaluate("Number(getComputedStyle(document.querySelector('.ws-notice-name')).fontWeight) >= 600"), 'the name a little bolder')
})

test('a notice about a 投稿 opens 投过的作品 at its row, lit a moment (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root } = await world(t)
  const page = await workshopPage(t, root)
  await page.click('.ws-notices-open')
  await page.clickWhen("document.querySelector('.ws-notices-pop li.ws-notice-link')")
  const row = await page.once("document.querySelector('.workshop-dialog[open] .ws-subs-list li[data-item=\"someone.ret\"].ws-flash')", "(li => { const r = li.getBoundingClientRect(); return { inView: r.top >= 0 && r.bottom <= innerHeight, title: document.querySelector('.workshop-dialog[open] .ws-page-title')?.textContent } })(document.querySelector('.workshop-dialog[open] .ws-subs-list li[data-item=\"someone.ret\"]'))")
  assert.deepEqual(row, { inView: true, title: '投过的作品' })
})

test('我的发布: 全部（N）→, the counts by state, what wants me (at most three); 通知 no longer on the page (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root } = await world(t)
  const page = await workshopPage(t, root)
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  const summary = await page.once(
    "!document.querySelector('.workshop-dialog[open] .ws-submissions .ws-loading') && document.querySelector('.workshop-dialog[open] .ws-submissions li[data-item]')",
    "({ all: document.querySelector('.ws-subs-all').textContent, counts: [...document.querySelectorAll('.ws-subs-count')].map(b => b.textContent), rows: [...document.querySelectorAll('.workshop-dialog[open] .ws-submissions li[data-item]')].map(li => li.dataset.item.split('.')[1]), notices: [...document.querySelectorAll('.workshop-dialog[open] .ws-body h3')].some(h => h.textContent.startsWith('通知')) })",
  )
  assert.deepEqual(summary, {
    all: '全部（27）→',
    counts: ['待审核 1', '被退回 1', '拒收 1', '已上架 23', '已下架 1'],
    rows: ['ret', 'rej', 'book'],
    notices: false,
  })
  // A count: the page on that state.
  await page.clickWhen("[...document.querySelectorAll('.ws-subs-count')].find(b => b.textContent === '被退回 1')")
  assert.deepEqual((await pageOf(page)).rows, ['ret'])
})

test('投过的作品\'s page: kinds with how many (the backend not saying one: this device\'s record), states, search, 20 a page; a new choice back to the first page (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root } = await world(t)
  const page = await workshopPage(t, root)
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  await page.click('.workshop-dialog[open] .ws-subs-all')
  let now = await pageOf(page)
  assert.equal(now.rows.length, 20)
  assert.equal(now.at, '第 1/2 页')
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('.ws-subs-kinds .ws-choice')].map(b => b.textContent)"), ['全部 27', '角色卡 2', '插件 23', '预设 1', '世界书 1'])
  await page.click('.ws-page-next')
  now = await pageOf(page)
  assert.deepEqual([now.rows.length, now.at], [7, '第 2/2 页'])
  // Another kind: the first page again.
  await page.clickWhen(chipOf('.ws-subs-kinds', 'plugin'))
  now = await pageOf(page)
  assert.deepEqual([now.rows.length, now.at, now.rows.includes('notype')], [20, '第 1/2 页', true])
  await page.clickWhen(chipOf('.ws-subs-kinds', 'all'))
  // 要处理 on the page: 被退回 and 拒收.
  await page.clickWhen(chipOf('.ws-subs-states', 'todo'))
  assert.deepEqual((await pageOf(page)).rows, ['ret', 'rej'])
  await page.clickWhen(chipOf('.ws-subs-states', 'queued'))
  assert.deepEqual((await pageOf(page)).rows, ['queue'])
  // Search: names and ids.
  await page.clickWhen(chipOf('.ws-subs-states', 'all'))
  await page.evaluate("(s => { s.value = '插件1'; s.dispatchEvent(new Event('input', { bubbles: true })) })(document.querySelector('.ws-subs-search'))")
  now = await pageOf(page)
  assert.deepEqual([now.rows.slice().sort(), now.at], [['p01', 'p10', 'p11', 'p12', 'p13', 'p14', 'p15', 'p16', 'p17', 'p18', 'p19'], null])
  await page.evaluate("(s => { s.value = 'someone.queue'; s.dispatchEvent(new Event('input', { bubbles: true })) })(document.querySelector('.ws-subs-search'))")
  assert.deepEqual((await pageOf(page)).rows, ['queue'])
})

test('不再显示: gone at once, 撤销 brings it back; under 已隐藏 with 恢复显示; not counted; handed in again, the new 投稿 shows (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root, state } = await world(t)
  let page = await workshopPage(t, root)
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  await page.click('.workshop-dialog[open] .ws-subs-all')
  // What may be hidden: done with (退回、拒收、下架), not what is up or under way.
  const hideable = await page.once("document.querySelectorAll('.ws-subs-list li[data-item]').length === 20", "Object.fromEntries([...document.querySelectorAll('.ws-subs-list li[data-item]')].map(li => [li.dataset.item.split('.')[1], Boolean([...li.querySelectorAll('button')].find(b => b.textContent === '不再显示'))]))")
  assert.deepEqual([hideable.ret, hideable.rej, hideable.book, hideable.queue, hideable.notype], [true, true, true, false, false])
  await page.clickWhen(chipOf('.ws-subs-states', 'todo'))
  await page.until(`${ROWS}.join() === 'ret,rej'`)
  const hide = id => page.clickWhen(`[...document.querySelectorAll('.ws-subs-list li[data-item="someone.${id}"] button')].find(b => b.textContent === '不再显示')`)
  await hide('rej')
  await page.until(`${ROWS}.join() === 'ret'`)
  // 撤销 in the toast.
  await page.clickWhen("[...document.querySelectorAll('.toast .toast-link')].find(b => b.textContent === '撤销')")
  await page.until(`${ROWS}.includes('rej')`)
  await hide('rej')
  await page.until(`!${ROWS}.includes('rej')`)
  await page.clickWhen(chipOf('.ws-subs-states', 'hidden'))
  const hidden = await page.once("document.querySelector('.ws-subs-list li[data-item]')", "[...document.querySelectorAll('.ws-subs-list li[data-item]')].map(li => [li.dataset.item.split('.')[1], [...li.querySelectorAll('.ws-inst-actions button')].map(b => b.textContent)])")
  assert.deepEqual(hidden, [['rej', ['恢复显示']]])
  // 恢复显示: back where it was; hidden again for what follows.
  await page.clickWhen("[...document.querySelectorAll('.ws-subs-list li[data-item=\"someone.rej\"] button')].find(b => b.textContent === '恢复显示')")
  await page.until(`!${ROWS}.includes('rej')`)
  await page.clickWhen(chipOf('.ws-subs-states', 'todo'))
  await page.until(`${ROWS}.includes('rej')`)
  await hide('rej')
  await page.until(`!${ROWS}.includes('rej')`)
  // Not counted in 我的发布.
  await page.clickWhen("document.querySelector('.workshop-dialog[open] .ws-back')")
  const summary = await page.once("!document.querySelector('.workshop-dialog[open] .ws-submissions .ws-loading') && document.querySelector('.ws-subs-all')", "({ all: document.querySelector('.ws-subs-all').textContent, counts: [...document.querySelectorAll('.ws-subs-count')].map(b => b.textContent) })")
  assert.deepEqual(summary, { all: '全部（26）→', counts: ['待审核 1', '被退回 1', '已上架 23', '已下架 1'] })
  await page.close()

  // Handed in again: a new 投稿, shown though the last one is hidden.
  state.submissions.unshift({ id: 's-rej2', itemId: 'someone.rej', version: '1.0.1', name: '拒收的卡', type: 'card', status: 'queued', at: at(-1) })
  page = await workshopPage(t, root)
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  await page.click('.workshop-dialog[open] .ws-subs-all')
  const again = await pageOf(page)
  assert.ok(again.rows.includes('rej'), JSON.stringify(again))
  // What was hidden was that 投稿, not the item: under 已隐藏 nothing now (the item's newest is the new one).
  await page.clickWhen(chipOf('.ws-subs-states', 'hidden'))
  assert.deepEqual((await pageOf(page)).rows, [])
})

test('on a phone: the 小喇叭 in the top row, the kinds on a strip that scrolls, pages within the width (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const { root } = await world(t)
  const page = await workshopPage(t, root, { width: 390, height: 844 })
  const top = await page.once("document.querySelector('.ws-notices-open')", "(() => { const r = n => document.querySelector(n).getBoundingClientRect(); return { bell: Math.round(r('.ws-notices-open').top), close: Math.round(r('.ws-close').top), w: Math.round(r('.ws-notices-open').width) } })()")
  assert.equal(top.bell, top.close, 'in the top row')
  assert.ok(top.w >= 40, JSON.stringify(top))
  await page.click('.ws-notices-open')
  const sheet = await page.once("document.querySelector('.ws-notices-pop li')", "(r => ({ bottom: Math.round(innerHeight - r.bottom), left: Math.round(r.left), width: Math.round(r.width), inner: innerWidth }))(document.querySelector('.ws-notices-pop').getBoundingClientRect())")
  // From the bottom, the whole width (within the window's own 1 px edge).
  assert.ok(sheet.bottom <= 1 && sheet.left <= 1 && sheet.width >= sheet.inner - 4, JSON.stringify(sheet))
  // Over a shade, the page behind dimmed (the whole window, within its own edge); a tap on it closes the sheet.
  const shade = await page.evaluate("(b => b && { shown: getComputedStyle(b).display !== 'none', dim: getComputedStyle(b).backgroundColor, cover: b.getBoundingClientRect().height >= innerHeight - 4 })(document.querySelector('.ws-notices-backdrop'))")
  assert.ok(shade?.shown && shade.cover && /rgba\(0, 0, 0, 0\.\d+\)/.test(shade.dim), JSON.stringify(shade))
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, 'phone-notices-shade.png'), await page.screenshot())
  await page.evaluate("document.querySelector('.ws-notices-backdrop').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")
  await page.until("!document.querySelector('.ws-notices-pop') && !document.querySelector('.ws-notices-backdrop')")
  await page.click('.ws-notices-open')
  await page.until("document.querySelector('.ws-notices-pop li')")
  await page.click('.ws-notices-open')
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  await page.click('.workshop-dialog[open] .ws-subs-all')
  await pageOf(page)
  const layout = await page.evaluate("(() => { const strip = document.querySelector('.ws-subs-kinds'); const widest = Math.max(...[...document.querySelectorAll('.ws-subs-page *')].filter(n => !n.closest('.ws-subs-kinds')).map(n => n.getBoundingClientRect().right)); return { scrolls: getComputedStyle(strip).overflowX, oneLine: new Set([...strip.children].map(c => Math.round(c.getBoundingClientRect().top))).size, widest: Math.round(widest), inner: innerWidth, pager: Math.round(document.querySelector('.ws-page-next').getBoundingClientRect().height) } })()")
  assert.equal(layout.scrolls, 'auto')
  assert.equal(layout.oneLine, 1)
  assert.ok(layout.widest <= layout.inner, JSON.stringify(layout))
  assert.ok(layout.pager >= 40, JSON.stringify(layout))
  // To look at (SCREENSHOTS=<folder>): the page, and the 通知 sheet.
  if (process.env.SCREENSHOTS) {
    await writeFile(path.join(process.env.SCREENSHOTS, 'phone-submissions.png'), await page.screenshot())
    await page.click('.ws-notices-open')
    await page.until("document.querySelector('.ws-notices-pop li')")
    await writeFile(path.join(process.env.SCREENSHOTS, 'phone-notices.png'), await page.screenshot())
  }
})
