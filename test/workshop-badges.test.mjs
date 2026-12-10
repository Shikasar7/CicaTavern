// 成就徽章 (the user, 2026-12-10: 「让成就有自己的图标 漂亮一些 可以像徽章一样在主页编辑展示」): each achievement's own drawing;
// up to six on an author's page as they chose and ordered them (never chosen: the rarest, then the newest; chosen none:
// none); the window to choose them in, by mouse, finger and keys. The backend here is a stand-in that keeps to its rules.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { register } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const file = new URL('../web/workshop-badges.js', import.meta.url)
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    if (context.parentURL === ${JSON.stringify(file.href)} && specifier === '/i18n.js') return { shortCircuit: true, url: 'data:text/javascript,export const t = (parts, ...values) => parts.reduce((all, part, i) => all + part + (i < values.length ? values[i] : ""), "")' }
    return next(specifier, context)
  }
`)}`)
const { badgeSvg, badgeWords, shownBadges, usualBadges } = await import(file.href)

const ALL = ['opening', 'understood', 'responsive', 'fresh', 'craft', 'versatile', 'installs-100', 'branches', 'installs-1000', 'pioneer', 'monthly', 'helper']
const newestFirst = codes => codes.map((code, i) => ({ code, name: code, at: new Date(Date.UTC(2026, 11, 20 - i)).toISOString() }))

test('each badge is drawn here alone, with gradients of its own name; one not known has a plain one and the backend\'s name', () => {
  const drawings = [...ALL, 'opening', 'from-the-future', '__proto__', 'constructor'].map(code => badgeSvg(code))
  const ids = drawings.flatMap(svg => [...svg.matchAll(/ id="([^"]+)"/g)].map(match => match[1]))
  assert.equal(new Set(ids).size, ids.length)
  for (const svg of drawings) {
    for (const [, used] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(svg.includes(` id="${used}"`), used)
    assert.doesNotMatch(svg, /https?:|href|<image|<script|undefined|NaN/)
    assert.equal(svg.replace(/<[^>]*>/g, ''), '', 'nothing but the drawing: no text, no line breaks')
  }
  const plain = svg => svg.replace(/ws-medal-\d+/g, '')
  assert.equal(new Set(ALL.map(code => plain(badgeSvg(code)))).size, 12)
  assert.equal(plain(badgeSvg('from-the-future')), plain(badgeSvg('__proto__')))
  assert.deepEqual(badgeWords('from-the-future', { name: '以后的', about: '以后才有' }), { name: '以后的', about: '以后才有' })
  assert.deepEqual(badgeWords('constructor'), { name: '成就', about: '' })
  assert.equal(badgeWords('opening', { name: 'x' }).name, '开张大吉')
})

test('never chosen: gold, silver, bronze, the newest first in each, six (a backend that does not say them too); chosen: that order, less what is gone; none is none', () => {
  const achievements = newestFirst(['responsive', 'versatile', 'understood', 'craft', 'pioneer', 'level:changke', 'fresh', 'opening', 'monthly'])
  const usual = ['pioneer', 'monthly', 'responsive', 'versatile', 'craft', 'fresh']
  assert.deepEqual(usualBadges(achievements), usual)
  assert.deepEqual(shownBadges({ achievements }), usual)
  assert.deepEqual(shownBadges({ achievements, badges: ['opening', 'helper', 'pioneer', 'level:changke'] }), ['opening', 'pioneer'])
  assert.deepEqual(shownBadges({ achievements, badges: [] }), [])
  assert.deepEqual(shownBadges(null), [])
})

const skip = !browserPath() && 'no Chrome or Edge here'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const KEYS = newKeyPair()
const GOT = [
  { code: 'monthly', name: '本月推荐', about: '站长推荐', at: '2026-12-09T00:00:00.000Z', item: { id: 'me.work', name: '我的作品', adult: false } },
  { code: 'from-the-future', name: '以后的成就', about: '以后才有的一种', at: '2026-12-08T00:00:00.000Z' },
  { code: 'fresh', name: '常来常新', about: '一个条目更新过 5 次', at: '2026-12-07T00:00:00.000Z' },
  { code: 'level:changke', name: '常客', about: '升到了「常客」', at: '2026-12-06T00:00:00.000Z' },
  { code: 'craft', name: '一门手艺', about: '同一种类发了 5 个', at: '2026-12-05T00:00:00.000Z' },
  { code: 'installs-1000', name: '万家灯火', about: '一个条目装过 1000 次', at: '2026-12-04T00:00:00.000Z' },
  { code: 'understood', name: '有人懂我', about: '第一次收到别人的评论', at: '2026-12-03T00:00:00.000Z' },
  { code: 'versatile', name: '样样都会', about: '发过 3 个种类', at: '2026-12-02T00:00:00.000Z' },
  { code: 'opening', name: '开张大吉', about: '第一个条目审核通过', at: '2026-12-01T00:00:00.000Z' },
]
const USUAL = ['monthly', 'installs-1000', 'fresh', 'craft', 'versatile', 'understood']

/** Two apps on one backend: mine, logged in, and a reader's, logged out. `keeps`: whether the backend knows of badges. */
async function world(t, { keeps = true, unseen = false, picked = null } = {}) {
  const card = writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '我的作品', description: 'x', first_mes: '你好。', extensions: {} } })
  const files = buildSource({ items: [{ meta: { id: 'me.work', type: 'card', name: '我的作品', version: '1.0.0', rating: 'all', summary: '一张卡。', fileName: 'me.work-1.0.0.png' }, bytes: card }], privateKeyPem: KEYS.privateKeyPem })
  const identity = { uid: 'u1', handle: 'me', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-01', about: '写点武侠。', keys: [] }
  const state = { picked, sent: [], achievements: GOT.map(one => ({ ...one, seen: !unseen })) }
  const shown = () => (state.picked ?? USUAL).filter(code => state.achievements.some(one => one.code === code))
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    req.on('data', chunk => chunks.push(chunk)).on('end', () => {
      const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
      const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') : {}
      const level = { key: 'changke', name: '常客' }
      if (url.pathname === '/v1/me') return json({ identity, notices: 0 })
      if (url.pathname === '/v1/me/creator') {
        if (req.method === 'PUT') state.sent.push(body)
        if ('badges' in body && keeps) state.picked = body.badges
        for (const one of state.achievements) if (body.seen?.includes(one.code)) one.seen = true
        return json({ level, score: 20, next: { name: '伙计', at: 100 }, title: null, titles: [], achievements: state.achievements, discord: {}, ...(keeps ? { badges: shown(), badgesPicked: state.picked !== null } : {}) })
      }
      if (url.pathname === '/v1/authors/me') return json({ handle: 'me', name: identity.name, about: identity.about, since: identity.since, keys: [], avatar: null, followers: 3, level, title: level, achievements: state.achievements.map(({ code, name, at }) => ({ code, name, at })), ...(keeps ? { badges: shown() } : {}) })
      if (url.pathname === '/v1/notices') return json({ notices: [{ id: 'n1', kind: 'achievement', text: '获得成就「本月推荐」', at: GOT[0].at, read: true, ref: 'monthly' }, { id: 'n2', kind: 'level', text: '升到了「常客」', at: GOT[3].at, read: true, ref: 'level:changke' }, { id: 'n3', kind: 'achievement', text: '获得成就「以后的成就」', at: GOT[1].at, read: true, ref: 'from-the-future' }] })
      if (url.pathname === '/v1/submissions') return json({ submissions: [] })
      if (url.pathname === '/v1/stats') return json({ at: '2026-12-10', items: {} })
      if (url.pathname === '/v1/items/me.work/comments') return json({ comments: [], count: 0 })
      const found = files.get(decodeURIComponent(url.pathname.slice(1)))
      res.writeHead(found ? 200 : 404)
      res.end(found ?? undefined)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const base = `http://127.0.0.1:${server.address().port}`
  const start = async loggedIn => {
    const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-badges-'))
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
    await app.store.saveSettings({ privacyNotice: 1 })
    for (const route of ['agree', 'refresh']) await fetch(`${root}/api/workshop/${route}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: '{}' })
    return root
  }
  return { mine: await start(true), reader: await start(false), state }
}

async function browser(t, root, { width = 1200, height = 900, theme = 'dark' } = {}) {
  const page = await openPage(`${root}/?mute`)
  t.after(() => page.close())
  await page.resize(width, height)
  await page.evaluate(`document.documentElement.dataset.theme = '${theme}'`)
  await page.evaluate("dispatchEvent(new CustomEvent('cicatavern:workshop', { detail: {} }))")
  await page.until("document.querySelector('.workshop-dialog[open] .ws-refresh') && !document.querySelector('.workshop-dialog[open] .ws-refresh').disabled")
  const codes = selector => `JSON.stringify([...document.querySelectorAll('${selector}')].map(node => node.dataset.code))`
  const b = {
    page,
    // The author's page, from their work.
    author: async () => {
      await page.clickWhen("document.querySelector('.workshop-dialog[open] .ws-tabs [data-tab=browse]')")
      await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-tile')].find(one => one.textContent.includes('我的作品'))")
      await page.clickWhen("[...document.querySelectorAll('.workshop-dialog[open] .ws-detail button')].find(one => /雨夜写卡人|^@?me$/.test(one.textContent.trim()))")
      await page.until("document.querySelector('.workshop-dialog[open] .ws-author .ws-achievements')")
    },
    mine: async () => {
      await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
      await page.until("document.querySelector('.workshop-dialog[open] .ws-creator .ws-achievements') && !document.querySelector('.workshop-dialog[open] .ws-loading')")
    },
    shelf: async () => JSON.parse(await page.evaluate(codes('.workshop-dialog[open] .ws-medals .ws-medal-button'))),
    shelfIs: want => page.until(`${codes('.workshop-dialog[open] .ws-medals .ws-medal-button')} === ${JSON.stringify(JSON.stringify(want))}`, 15000),
    places: async () => JSON.parse(await page.evaluate(codes('.ws-medal-edit .ws-medal-place'))),
    edit: async () => {
      await page.click('.workshop-dialog[open] .ws-medal-editor')
      await page.until("document.querySelector('.ws-medal-edit[open]')")
    },
    save: async () => {
      await page.click('.ws-medal-edit .ws-medal-save')
      await page.until("!document.querySelector('.ws-medal-edit')")
    },
    key: key => page.evaluate(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true }))`),
    shoot: async name => {
      if (!process.env.SCREENSHOTS) return
      await new Promise(resolve => setTimeout(resolve, 400))
      await writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())
    },
  }
  return b
}
const place = code => `.ws-medal-edit .ws-medal-place[data-code="${code}"]`
const pick = code => `.ws-medal-edit .ws-medal-pick[data-code="${code}"]`
const oneRow = "(list => { const tops = new Set(list.map(node => Math.round(node.getBoundingClientRect().top))); return tops.size === 1 && list.every(node => { const r = node.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.width >= 40 && Math.abs(r.width - r.height) < 2 }) })"

for (const size of [{ width: 1200, height: 900 }, { width: 375, height: 812 }]) {
  test(`an author's page, ${size.width} wide: never chosen, the usual six on one row; chosen, theirs, the same for everyone; none, none, all still under 全部成就 (in a browser)`, { skip, timeout: 180000 }, async t => {
    const { mine, reader, state } = await world(t)
    const b = await browser(t, reader, size)
    await b.author()
    assert.deepEqual(await b.shelf(), USUAL)
    assert.equal(await b.page.evaluate(`${oneRow}([...document.querySelectorAll('.workshop-dialog[open] .ws-medals .ws-medal-button')])`), true)
    assert.equal(await b.page.evaluate("Boolean(document.querySelector('.ws-medal-editor'))"), false, 'not theirs to edit')
    assert.equal(await b.page.evaluate("document.querySelector('.workshop-dialog[open] .ws-medal-button').getAttribute('aria-label')"), '本月推荐')
    await b.shoot(`badges-author-${size.width}-dark`)
    await b.page.evaluate("document.documentElement.dataset.theme = 'light'")
    await b.shoot(`badges-author-${size.width}-light`)
    // One looked at: what it is for and when. No item: the backend names none to others.
    await b.page.click('.workshop-dialog[open] .ws-medal-button[data-code="installs-1000"]')
    assert.deepEqual(JSON.parse(await b.page.until("(box => box ? JSON.stringify([...box.querySelectorAll('h2, p')].map(one => one.textContent)) : null)(document.querySelector('.ws-medal-card[open]'))")), ['万家灯火', '一个条目装过 1000 次', '2026-12-04 获得'])
    await b.page.clickWhen("document.querySelector('.ws-medal-card[open] .ws-actions .btn')")
    // Everything, folded: the one not known with the backend's name, the level only in words.
    await b.page.click('.workshop-dialog[open] .ws-all-achievements > summary')
    const all = JSON.parse(await b.page.evaluate("JSON.stringify([...document.querySelectorAll('.workshop-dialog[open] .ws-achievement')].map(one => [one.querySelector('strong').textContent, Boolean(one.querySelector('svg'))]))"))
    assert.equal(all.length, GOT.length)
    assert.deepEqual([all[1], all[3]], [['以后的成就', true], ['常客', false]])
    const ids = JSON.parse(await b.page.evaluate("JSON.stringify([...document.querySelectorAll('.ws-medal [id]')].map(one => one.id))"))
    assert.equal(new Set(ids).size, ids.length)

    state.picked = ['opening', 'from-the-future', 'monthly']
    await b.author()
    assert.deepEqual(await b.shelf(), state.picked)
    const own = await browser(t, mine, size)
    await own.author()
    assert.deepEqual(await own.shelf(), state.picked, 'the same to its author')
    state.picked = []
    await b.author()
    assert.deepEqual(await b.shelf(), [])
    assert.equal(await b.page.evaluate("document.querySelector('.workshop-dialog[open] .ws-all-achievements > summary').textContent"), `全部成就（${GOT.length}）`)
  })

  test(`编辑展示, ${size.width} wide: picked, ordered by buttons, keys and dragging, taken off; those not got are grey with how; saved, the page follows; 恢复默认 (in a browser)`, { skip, timeout: 180000 }, async t => {
    const { mine, state } = await world(t)
    const b = await browser(t, mine, size)
    await b.mine()
    await b.edit()
    assert.deepEqual(await b.places(), USUAL)
    assert.equal(await b.page.evaluate(`${oneRow}([...document.querySelectorAll('.ws-medal-edit .ws-medal-place')])`), true)
    assert.match(await b.page.evaluate("document.querySelector('.ws-medal-state').textContent"), /^现在是默认的/)
    const locked = JSON.parse(await b.page.evaluate("JSON.stringify([...document.querySelectorAll('.ws-medal-locked')].map(one => [one.dataset.code, one.querySelector('.muted').textContent, Boolean(one.querySelector('button') || one.closest('button'))]))"))
    assert.deepEqual(locked, [['responsive', '回复自己条目下的评论 30 条', false], ['installs-100', '一个条目装过 100 次', false], ['branches', '别人给你的卡做了 mod，或注明改编自你的条目', false], ['pioneer', '开门第一个月里发布的', false], ['helper', '帮忙审核和管理', false]])
    // Opened on its title, 保存 in sight; in a row of the list every badge at the same height.
    assert.equal(await b.page.evaluate("document.activeElement.tagName"), 'H2')
    assert.equal(await b.page.evaluate("(r => r.top > 0 && r.bottom <= innerHeight)(document.querySelector('.ws-medal-save').getBoundingClientRect())"), true)
    assert.equal(await b.page.evaluate("(rows => Object.values(rows).every(tops => new Set(tops).size === 1))([...document.querySelectorAll('.ws-medal-pool > li')].reduce((rows, li) => { const top = Math.round(li.getBoundingClientRect().top); rows[top] = [...(rows[top] ?? []), Math.round(li.querySelector('.ws-medal').getBoundingClientRect().top)]; return rows }, {}))"), true)
    await b.shoot(`badges-edit-${size.width}-dark`)
    await b.page.evaluate("document.documentElement.dataset.theme = 'light'")
    await b.shoot(`badges-edit-${size.width}-light`)
    // Full: one more is refused; one taken off makes room, and an unknown one may be shown too.
    await b.page.click(pick('opening'))
    await b.page.until("[...document.querySelectorAll('.toast')].some(one => one.textContent.includes('最多展示 6 枚'))")
    await b.page.click(pick('craft'))
    await b.page.click(pick('from-the-future'))
    assert.deepEqual(await b.places(), ['monthly', 'installs-1000', 'fresh', 'versatile', 'understood', 'from-the-future'])
    // The buttons: the focus stays on what can still be used.
    await b.page.click(place('installs-1000'))
    await b.page.click('.ws-medal-edit .ws-medal-back')
    assert.deepEqual((await b.places()).slice(0, 2), ['installs-1000', 'monthly'])
    assert.equal(await b.page.evaluate("document.activeElement.className"), 'btn small ws-medal-on')
    // The keys, on the badge itself.
    await b.page.evaluate(`document.querySelector(${JSON.stringify(place('monthly'))}).focus()`)
    await b.key('ArrowRight')
    await b.key('ArrowRight')
    assert.deepEqual((await b.places()).slice(0, 4), ['installs-1000', 'fresh', 'versatile', 'monthly'])
    assert.equal(await b.page.evaluate("document.querySelector('.ws-medal-edit [role=status]').textContent"), '「本月推荐」在第 4 个')
    assert.equal(await b.page.evaluate('document.activeElement.dataset.code'), 'monthly')
    await b.key('Delete')
    assert.equal((await b.places()).includes('monthly'), false)
    assert.equal(await b.page.evaluate("Boolean(document.activeElement.closest('.ws-medal-places'))"), true)
    // Dragged: a mouse on a computer, a finger on a phone.
    const middle = async code => JSON.parse(await b.page.evaluate(`(r => JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]))(document.querySelector(${JSON.stringify(place(code))}).getBoundingClientRect())`))
    const before = await b.places()
    const [from, to] = [await middle(before[4]), await middle(before[0])]
    const steps = Array.from({ length: 8 }, (_, i) => [from[0] + ((to[0] - from[0]) * (i + 1)) / 8, from[1] + 2])
    if (size.width < 600) {
      const touch = (type, points) => b.page.cdp('Input.dispatchTouchEvent', { type, touchPoints: points.map(([x, y]) => ({ x, y })) })
      await b.page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
      await touch('touchStart', [from])
      for (const step of steps) await touch('touchMove', [step])
      await touch('touchEnd', [])
    } else {
      const mouse = (type, [x, y]) => b.page.cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
      await mouse('mousePressed', from)
      for (const step of steps) await mouse('mouseMoved', step)
      await mouse('mouseReleased', steps.at(-1))
    }
    const order = [before[4], ...before.slice(0, 4)]
    await b.page.until(`JSON.stringify([...document.querySelectorAll('.ws-medal-edit .ws-medal-place')].map(node => node.dataset.code)) === ${JSON.stringify(JSON.stringify(order))}`, 5000)
    assert.equal(await b.page.evaluate("document.querySelectorAll('.ws-medal-edit .dragging').length"), 0)
    assert.equal(await b.page.evaluate(`document.querySelector(${JSON.stringify(`${pick(order[0])} .ws-medal-number`)}).textContent`), '1')
    assert.deepEqual(state.sent, [], 'nothing kept before 保存')
    await b.save()
    assert.deepEqual(state.sent, [{ badges: order }])
    await b.shelfIs(order)
    await b.author()
    assert.deepEqual(await b.shelf(), order)

    // From one's own page; none at all; 取消 keeps nothing; 恢复默认.
    await b.edit()
    for (const code of order) await b.page.click(pick(code))
    assert.match(await b.page.evaluate("document.querySelector('.ws-medal-state').textContent"), /^一枚都不展示/)
    await b.save()
    assert.deepEqual(state.picked, [])
    await b.page.until("document.querySelector('.workshop-dialog[open] .ws-author .ws-achievements') && !document.querySelector('.workshop-dialog[open] .ws-medals')")
    await b.edit()
    await b.page.click(pick('opening'))
    await b.page.clickWhen("[...document.querySelectorAll('.ws-medal-edit .ws-medal-actions button')].find(one => one.textContent === '取消')")
    await b.page.until("!document.querySelector('.ws-medal-edit')")
    assert.deepEqual(state.picked, [])
    await b.edit()
    await b.page.click('.ws-medal-edit .ws-medal-usual')
    assert.deepEqual(await b.places(), USUAL)
    await b.save()
    assert.equal(state.picked, null)
    await b.shelfIs(USUAL)
  })
}

test('a new one\'s card and its notice have its badge, a level\'s do not; mine name the item, and open it (in a browser)', { skip, timeout: 180000 }, async t => {
  const { mine } = await world(t, { unseen: true })
  const b = await browser(t, mine, { width: 375, height: 812 })
  await b.mine()
  const cards = JSON.parse(await b.page.evaluate("JSON.stringify([...document.querySelectorAll('.ws-unlock')].map(one => [one.textContent, Boolean(one.querySelector('.ws-medal svg'))]))"))
  assert.deepEqual([cards[0], cards[1], cards[3]], [['获得「本月推荐」：「我的作品」', true], ['获得「以后的成就」', true], ['升到了「常客」', false]])
  await b.shoot('badges-new-375')
  await b.page.click('.ws-notices-open')
  assert.deepEqual(JSON.parse(await b.page.until("(list => list.length ? JSON.stringify(list.map(one => Boolean(one.querySelector('.ws-medal svg')))) : null)([...document.querySelectorAll('.ws-notices-pop li')])")), [true, false, true])
  await b.shoot('badges-notices-375')
  await b.page.evaluate("document.querySelector('.workshop-dialog[open]').dispatchEvent(new Event('cancel', { cancelable: true }))")
  await b.page.click('.workshop-dialog[open] .ws-medal-button[data-code="monthly"]')
  await b.page.clickWhen("document.querySelector('.ws-medal-card[open] .ws-medal-item button')")
  await b.page.until("!document.querySelector('.ws-medal-card') && document.querySelector('.workshop-dialog[open] .ws-detail')?.textContent.includes('我的作品')")
})

test('a backend that does not keep them yet: the usual six are shown, with nothing to edit (in a browser)', { skip, timeout: 180000 }, async t => {
  const { mine } = await world(t, { keeps: false })
  const b = await browser(t, mine)
  await b.mine()
  // The usual rule here has no drawing for the unknown one, as the backend has no tier.
  assert.deepEqual(await b.shelf(), USUAL)
  assert.equal(await b.page.evaluate("Boolean(document.querySelector('.ws-medal-editor'))"), false)
  await b.author()
  assert.deepEqual(await b.shelf(), USUAL)
  assert.equal(await b.page.evaluate("Boolean(document.querySelector('.ws-medal-editor'))"), false)
})
