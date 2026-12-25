// 工坊 on a phone (the designer's layout, 2026-12-07, after「乱、不美观」on an Android phone): run for real in a browser
// at a phone's width against a source and a backend on this machine. Three rows on top with icons, the kinds on a
// strip, the filters in a sheet from the bottom with their count and a line above the list, 发布 floating on 浏览 and
// 我的, empty pages that say what to do; and a computer's window as it was.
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
const card = (id, name, rating) => ({ meta: { id, type: 'card', name, version: '1.0.0', rating, summary: `${name}的故事。`, tags: ['武侠'], fileName: `${id}-1.0.0.png` }, bytes: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: name, first_mes: '你好。', extensions: {} } }) })
const BOOK = { meta: { id: 'someone.north', type: 'worldbook', name: '北境设定集', version: '1.0.0', rating: 'all', fileName: 'someone.north-1.0.0.json' }, bytes: Buffer.from(JSON.stringify({ name: '北境设定集', entries: { 0: { uid: 0, key: ['北境'], content: '北境很冷。', comment: '地点' } } })) }

async function serve(t, handler) {
  const server = http.createServer(handler)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  return `http://127.0.0.1:${server.address().port}`
}

async function world(t) {
  const files = buildSource({ items: [card('someone.yanhuiguan', '雁回关', '15'), card('someone.rain', '雨巷书店', 'all'), BOOK], privateKeyPem: KEYS.privateKeyPem })
  const source = await serve(t, (req, res) => {
    const found = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(found ? 200 : 404)
    res.end(found ?? undefined)
  })
  const backend = await serve(t, (req, res) => {
    const p = new URL(req.url, 'http://x').pathname
    const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
    if (p === '/v1/me') return json({ identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-05', about: '' }, notices: 0 })
    if (p === '/v1/me/creator') return json({ level: { code: 'l2', name: '小有名气' }, score: 150, next: { at: 300, name: '远近闻名' }, title: null, titles: [], achievements: [], discord: {} })
    if (p.startsWith('/v1/authors/')) return json({ handle: 'someone', name: '江湖写手', about: '', since: '2026-11-20', followers: 3, keys: [], avatar: null })
    if (p.endsWith('/comments')) return json({ comments: [], count: 0 })
    if (p === '/v1/submissions') return json({ submissions: [] })
    if (p === '/v1/notices') return json({ notices: [] })
    if (p === '/v1/likes') return json({ items: [] })
    if (p === '/v1/stats') return json({ at: '2026-12-07', items: {} })
    if (p === '/v1/last-comments') return json({ items: {} })
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{"error":"not-found"}')
  })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-phone-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity: { uid: 'u1', handle: 'me', name: '雨夜写卡人', role: 'user', since: '2026-12-05' } }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: source }] }], backend: [`${backend}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = (pathname, method = 'GET', body) => fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree', 'POST', {})
  await call('/api/workshop/refresh', 'POST')
  return root
}

async function opened(t, root, size) {
  const page = await openPage(`${root}/?mute`, size)
  t.after(() => page.close())
  // Each step waits for what it needs, never a set time (GitHub's builders are slow).
  await page.click('#workshop-open')
  await page.until("document.querySelectorAll('.workshop-dialog .ws-tile').length >= 3")
  return { page, until: page.until }
}

const shown = selector => `(() => { const n = document.querySelector(${JSON.stringify(selector)}); return Boolean(n) && getComputedStyle(n).display !== 'none' && n.getBoundingClientRect().width > 0 })()`

test('工坊 on a phone: three rows with icons, the kinds on a strip, the filters from the bottom with their count, 发布 floating, empty pages that say what to do (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const root = await world(t)
  const { page, until } = await opened(t, root, { width: 412, height: 915 })
  const evaluate = page.evaluate

  // The top: 创意工坊 and three icons of at least 44×44 with their names; the tabs the same width, 我的发布 said 我的.
  await until("!document.querySelector('.workshop-dialog .ws-refresh').disabled") // the reading behind the list done
  assert.match(await evaluate("getComputedStyle(document.querySelector('.workshop-dialog .ws-title'), '::after').content"), /创意工坊/)
  const tools = await evaluate("['.ws-sources-open', '.ws-refresh', '.ws-close'].map(s => { const b = document.querySelector('.workshop-dialog ' + s); const r = b.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), b.getAttribute('aria-label'), getComputedStyle(b.querySelector('.ws-tool-text')).display] })")
  assert.deepEqual(tools, [[44, 44, '源', 'none'], [44, 44, '刷新', 'none'], [44, 44, '关闭', 'none']])
  assert.equal(await evaluate(shown('.workshop-dialog .ws-publish-open')), false, '发布 is not on the top')
  const tabs = await evaluate("[...document.querySelectorAll('.workshop-dialog .ws-tabs button')].map(b => Math.round(b.getBoundingClientRect().width))")
  assert.equal(new Set(tabs).size, 1, `the tabs share the width: ${tabs}`)
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.workshop-dialog .ws-tabs [data-tab=mine]'), '::after').content"), '"我的"')
  assert.equal(await evaluate("document.querySelector('.workshop-dialog .ws-tabs [data-tab=mine]').textContent"), '我的发布', 'the words stay for the ear')
  // 浏览's row and the kinds' strip: one line that scrolls sideways; the kinds are not also in the list.
  assert.ok(await evaluate(shown('.workshop-dialog .ws-head .ws-search')))
  assert.ok(await evaluate("(() => { const s = document.querySelector('.workshop-dialog .ws-kind-strip'); return s.scrollWidth > s.clientWidth && s.offsetHeight < 60 })()"))
  assert.equal(await evaluate(shown('.workshop-dialog .ws-list > .ws-choices')), false)
  assert.equal(await evaluate("document.querySelector('.workshop-dialog .ws-active').textContent"), '最近更新', 'no filter: only the sort')
  assert.ok(await evaluate(shown('.workshop-dialog .ws-fab')))
  // Nothing wider than the screen (the strip scrolls inside itself).
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.workshop-dialog *')].filter(n => n.offsetParent && n.getBoundingClientRect().right > innerWidth + 1 && !n.closest('.ws-kind-strip')).map(n => n.className)"), [])

  // 筛选和排序: from the bottom; the sorts, then 更多 as rows; two filters on, then closed with 看 N 个结果.
  await page.click('.workshop-dialog .ws-filter-toggle')
  // Read once open and its slide up settled (no animation running in it).
  const sheet = await page.once("(d => Boolean(d) && d.getAnimations({ subtree: true }).every(a => a.playState !== 'running'))(document.querySelector('dialog.ws-sheet[open]'))", "(() => { const d = document.querySelector('dialog.ws-sheet'); const r = d.getBoundingClientRect(); return { bottom: Math.round(r.bottom), screen: innerHeight, height: r.height, sorts: [...d.querySelectorAll('.ws-sheet-chips')][0].querySelectorAll('button').length, groups: [...d.querySelectorAll('h3')].map(h => h.textContent) } })()")
  assert.equal(sheet.bottom, sheet.screen, 'at the bottom')
  assert.ok(sheet.height <= sheet.screen * 0.85 + 1, `at most 85% high: ${sheet.height} of ${sheet.screen}`)
  assert.ok(sheet.sorts >= 4)
  assert.deepEqual(sheet.groups, ['排序', '分区', '更多'])
  await evaluate("(() => { const s = [...document.querySelectorAll('dialog.ws-sheet .ws-sheet-row')].find(r => r.textContent.startsWith('分级')).querySelector('select'); s.value = '15'; s.dispatchEvent(new Event('change')) })()")
  await evaluate("[...document.querySelectorAll('dialog.ws-sheet .ws-toggle')].find(r => r.textContent.includes('只看已审核')).querySelector('input').click()")
  assert.equal(await evaluate("[...document.querySelectorAll('dialog.ws-sheet .ws-sheet-row')].find(r => r.textContent.startsWith('分级')).querySelector('.ws-sheet-value').textContent"), '15+')
  assert.equal(await evaluate("document.querySelector('dialog.ws-sheet .ws-sheet-done').textContent"), '看 1 个结果')
  await page.click('dialog.ws-sheet .ws-sheet-done')
  await until("!document.querySelector('dialog.ws-sheet')")
  assert.equal(await evaluate("document.querySelector('.workshop-dialog .ws-filter-count').textContent"), '2')
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.workshop-dialog .ws-active-chip')].map(b => b.getAttribute('aria-label'))"), ['去掉「15+」', '去掉「只看已审核」'])
  assert.equal(await evaluate("document.querySelectorAll('.workshop-dialog .ws-tile').length"), 1)
  await page.click('.workshop-dialog .ws-active-chip')
  await until("document.querySelectorAll('.workshop-dialog .ws-tile').length === 3")
  assert.equal(await evaluate("document.querySelector('.workshop-dialog .ws-filter-count').textContent"), '1')

  // Filtered to nothing: said so, and 清除筛选 brings everything back.
  await page.click('.workshop-dialog .ws-kind-strip [data-ws-choice="kinds:plugin"]')
  await until("document.querySelector('.workshop-dialog .ws-empty-state h3')?.textContent === '没有符合筛选的作品'")
  await page.clickWhen("[...document.querySelectorAll('.workshop-dialog .ws-empty-state button')].find(b => b.textContent === '清除筛选')")
  await until("document.querySelectorAll('.workshop-dialog .ws-tile').length === 3")
  assert.equal(await evaluate("document.querySelector('.workshop-dialog .ws-filter-count').hidden"), true)

  // 已安装: no 发布 there, no search row; its empty page has a way back to 浏览.
  await page.click('.workshop-dialog .ws-tabs [data-tab=installed]')
  await until("document.querySelector('.workshop-dialog .ws-empty-state h3')?.textContent === '还没有装过东西'")
  assert.equal(await evaluate(shown('.workshop-dialog .ws-fab')), false)
  assert.equal(await evaluate(shown('.workshop-dialog .ws-head .ws-search')), false)
  assert.ok(await evaluate("[...document.querySelectorAll('.workshop-dialog .ws-empty-state button')].some(b => b.textContent === '去浏览')"))

  // 我的: who I am, the date kept whole, 主页 and 换头像 side by side the same width; the level's bar; no floating 发布
  // (the page has its own 发布作品 block).
  await page.click('.workshop-dialog .ws-tabs [data-tab=mine]')
  const pair = await page.once("document.querySelector('.workshop-dialog .ws-profile-pair')", "[...document.querySelectorAll('.workshop-dialog .ws-profile-pair button')].map(b => [b.textContent, Math.round(b.getBoundingClientRect().width)])")
  assert.deepEqual(pair.map(([text]) => text), ['我的作者主页', '换头像'])
  assert.equal(pair[0][1], pair[1][1])
  assert.equal(await evaluate(shown('.workshop-dialog .ws-profile-home')), false)
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.workshop-dialog .ws-profile .ws-who-line > span')].map(s => [s.textContent, getComputedStyle(s).whiteSpace])"), [['@me', 'nowrap'], ['2026-12-05 加入', 'nowrap']])
  assert.equal(await page.once("document.querySelector('.workshop-dialog .ws-level-bar')", "document.querySelector('.workshop-dialog .ws-level-bar > span').style.width"), '50%')
  assert.equal(await evaluate(shown('.workshop-dialog .ws-fab')), false)
  // Back on 浏览, scrolled to the end: the floating 发布 clears the last row's badges.
  await page.click('.workshop-dialog .ws-tabs [data-tab=browse]')
  await until("document.querySelector('.workshop-dialog .ws-kind-strip') && document.querySelectorAll('.workshop-dialog .ws-tile').length === 3")
  assert.ok(await evaluate(shown('.workshop-dialog .ws-fab')))
  await evaluate("document.querySelector('.workshop-dialog .ws-body').scrollTo(0, 1e6)")
  // Read once scrolled to the end.
  const clear = await page.once("(b => b.scrollTop + b.clientHeight >= b.scrollHeight - 1)(document.querySelector('.workshop-dialog .ws-body'))", "(() => { const fab = document.querySelector('.workshop-dialog .ws-fab').getBoundingClientRect(); const badges = [...document.querySelectorAll('.workshop-dialog .ws-tile .ws-badges')].map(b => b.getBoundingClientRect()); return { fabTop: fab.top, lowest: Math.max(...badges.map(b => b.bottom)), covered: badges.filter(b => b.bottom > fab.top && b.right > fab.left).length } })()")
  assert.equal(clear.covered, 0, `the button covers no badge: ${JSON.stringify(clear)}`)
  assert.ok(clear.lowest <= clear.fabTop, `the last row ends above the button: ${JSON.stringify(clear)}`)
})

test('工坊 on a phone, opened again: drawn at once and once, its pictures the same ones; nothing behind it goes dark; the back key leaves an item for the list, then the window', { skip: !browserPath() && 'no Chrome or Edge on this machine' }, async t => {
  const root = await world(t)
  const { page, until } = await opened(t, root, { width: 412, height: 915 })
  const evaluate = page.evaluate
  await until("!document.querySelector('.workshop-dialog .ws-refresh').disabled")
  assert.deepEqual(await evaluate("(style => [style.backgroundColor, style.backdropFilter])(getComputedStyle(document.querySelector('.workshop-dialog'), '::backdrop'))"), ['rgba(0, 0, 0, 0)', 'none'])
  await page.click('.workshop-dialog .ws-tile')
  await until("document.querySelector('.workshop-dialog .ws-back')")
  assert.equal(await evaluate('window.agentTavernBack()'), true)
  await until("document.querySelectorAll('.workshop-dialog .ws-tile').length >= 3 && !document.querySelector('.workshop-dialog .ws-back')")
  assert.equal(await evaluate('window.agentTavernBack()'), true)
  assert.equal(await evaluate("document.querySelector('.workshop-dialog').open"), false)

  // In the same go as the click: the list is there already, not the empty window (or the page it was closed on) first.
  const now = await evaluate(`(() => {
    window.drawnAnew = 0
    new MutationObserver(records => { for (const { addedNodes } of records) for (const node of addedNodes) if (node.classList?.contains('ws-body')) drawnAnew++ }).observe(document.querySelector('.workshop-dialog'), { childList: true })
    document.querySelector('#workshop-open').click()
    return document.querySelector('.workshop-dialog').open && Boolean(document.querySelector('.workshop-dialog .ws-body'))
  })()`)
  assert.equal(now, true)
  await until("document.querySelectorAll('.workshop-dialog .ws-tile').length >= 3")
  await until("!document.querySelector('.workshop-dialog .ws-refresh').disabled")
  await new Promise(resolve => setTimeout(resolve, 600))
  assert.equal(await evaluate('drawnAnew'), 1)
  // Read again by hand: the pictures shown stay the same elements.
  await evaluate("window.pictures = [...document.querySelectorAll('.workshop-dialog .ws-tile img')]")
  await page.click('.workshop-dialog .ws-refresh')
  await until("!document.querySelector('.workshop-dialog .ws-refresh').disabled && drawnAnew > 1")
  assert.equal(await evaluate("pictures.every(one => one.isConnected)"), true)
})

test('工坊 on a computer stays as it was: 发布 on the top, the words on the buttons, no strip, no floating button (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const root = await world(t)
  const { page, until } = await opened(t, root, { width: 1200, height: 900 })
  const evaluate = page.evaluate
  // Its first read done (a busy machine is still 刷新中… when the page opens).
  await until("document.querySelector('.workshop-dialog .ws-refresh')?.textContent === '刷新'")
  assert.ok(await evaluate(shown('.workshop-dialog .ws-publish-open')))
  assert.equal(await evaluate(shown('.workshop-dialog .ws-fab')), false)
  assert.equal(await evaluate("document.querySelector('.workshop-dialog .ws-kind-strip')"), null)
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.workshop-dialog .ws-title'), '::after').content"), 'none')
  assert.deepEqual(await evaluate("['.ws-sources-open', '.ws-refresh'].map(s => [document.querySelector('.workshop-dialog ' + s).textContent, getComputedStyle(document.querySelector('.workshop-dialog ' + s + ' .ws-tool-icon')).display])"), [['源', 'none'], ['刷新', 'none']])
  assert.ok(await evaluate(shown('.workshop-dialog .ws-list > .ws-choices')), 'the kinds and 分区 above the list')
  assert.equal(await evaluate("document.querySelector('.workshop-dialog .ws-active')"), null)
})

test('琉璃 on a phone (the user, 2026-12-19: 「有些地方UI排版是乱的」): the drawer on one measure, a chat\'s actions in one ⋯; 工坊\'s buttons filled alike, an icon in its button\'s colour (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const root = await world(t)
  const call = async (pathname, method, body) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })).json()
  await call('/api/settings', 'PUT', { webFonts: false, appearance: { style: 'glass' } })
  const made = await call('/api/cards/import', 'POST', { filename: 'x.png', data: card('me.x', '雁回关', 'all').bytes.toString('base64') })
  await call('/api/chats', 'POST', { cardId: (made.card ?? made).id })
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Emulation.setDeviceMetricsOverride', { width: 412, height: 907, deviceScaleFactor: 1, mobile: true })
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
  await page.cdp('Page.navigate', { url: `${root}/?mute` })
  await page.until("document.documentElement.dataset.edition && document.querySelector('#chat-list li.active')")
  await page.click('#toggle-left')
  // Read once the drawer is all the way in.
  const drawer = await page.once("(p => p.parentElement.classList.contains('show-left') && p.getBoundingClientRect().left === 8)(document.querySelector('.pane.left'))", `(() => {
    const pane = document.querySelector('.pane.left').getBoundingClientRect()
    const sides = selector => { const box = document.querySelector(selector).getBoundingClientRect(); return [Math.round(box.left - pane.left), Math.round(pane.right - box.right)] }
    const entries = [...document.querySelectorAll('.pane-actions .import')].map(one => one.getBoundingClientRect())
    return {
      rows: ['#card-list li.active', '#chat-list li.active'].map(sides), search: sides('.card-search-row'),
      lefts: [...new Set(entries.map(box => Math.round(box.left)))].length, tops: [...new Set(entries.map(box => Math.round(box.top)))].length,
      buttons: [...document.querySelectorAll('#chat-list li.active button')].filter(one => one.offsetWidth).map(one => one.textContent),
    }
  })()`)
  assert.deepEqual(drawer, { rows: [[12, 12], [12, 12]], search: [12, 12], lefts: 2, tops: 2, buttons: ['⋯'] })
  await page.click('#chat-list li.active .chat-more')
  assert.deepEqual(await page.once("document.querySelector('.pop-menu')", "[...document.querySelectorAll('.pop-menu button')].map(one => one.textContent)"), ['导出对话', '重命名', '删除对话'])
  await page.clickWhen("[...document.querySelectorAll('.pop-menu button')].find(one => one.textContent === '导出对话')")
  await page.until("document.querySelector('.pop-menu')?.textContent.includes('.tavernchat')")

  await page.click('#workshop-open')
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=browse]')
  const browse = await page.once("document.querySelectorAll('.workshop-dialog .ws-tile').length >= 3", `(() => {
    const colour = (selector, what = 'color') => getComputedStyle(document.querySelector('.workshop-dialog ' + selector))[what]
    return { fab: colour('.ws-fab .ws-icon') === colour('.ws-fab'), line: colour('.ws-kind-strip .ws-choice', 'borderTopColor'), search: colour('.ws-search', 'borderTopLeftRadius'), wide: document.querySelector('.workshop-dialog .ws-body').scrollWidth <= innerWidth }
  })()`)
  assert.deepEqual(browse, { fab: true, line: 'rgba(0, 0, 0, 0)', search: '999px', wide: true })
  // An item's page: 安装 and 喜欢 in one row, the same height, from side to side.
  await page.click('.workshop-dialog .ws-tile')
  const hero = await page.once("document.querySelector('.workshop-dialog .ws-like')", `(() => {
    const boxes = [...document.querySelectorAll('.workshop-dialog .ws-hero-actions .btn')].map(one => one.getBoundingClientRect())
    return { n: boxes.length, tops: new Set(boxes.map(box => Math.round(box.top))).size, heights: new Set(boxes.map(box => Math.round(box.height))).size, left: Math.round(boxes[0].left), right: Math.round(document.querySelector('.workshop-dialog .ws-detail').getBoundingClientRect().right - boxes.at(-1).right) }
  })()`)
  assert.deepEqual(hero, { n: 2, tops: 1, heights: 1, left: 16, right: 0 })
})
