// What is new, and where (the user, 2026-12-10: 「让红点能够追踪到是哪一块的红点，点击哪里可以消掉。通知里的内容也要直接能跳转
// 到对应位置」, and with several at once 「在默认页具体来源处也加上红点……可以一个一个去看」): the workshop button's dot has the same
// four sources as the marks inside (已安装, 关注, the 小喇叭, 我的发布), each cleared on its own, the button's last; a notice
// leads where its kind says, and says why when that is not there.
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
const skip = !browserPath() && 'no Chrome or Edge here'
const cardPng = name => writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name, description: `${name}的设定`, first_mes: '你好。', extensions: {} } })
const item = (id, name, version, more = {}) => ({ meta: { id, type: 'card', name, version, rating: 'all', summary: `${name}。`, fileName: `${id}-${version}.png`, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z', ...more }, bytes: cardPng(`${name} ${version}`) })
const at = n => new Date(Date.UTC(2026, 11, 8, 12) - n * 60_000).toISOString()
const SUBMISSIONS = [
  // Returned, then handed in again and up: a notice about the first still says why it came back.
  { id: 'sub_2', itemId: 'me.work', version: '1.1.0', name: '我的作品', type: 'card', status: 'published', at: at(1) },
  { id: 'sub_1', itemId: 'me.work', version: '1.0.0', name: '我的作品', type: 'card', status: 'returned', reason: '分级不对', at: at(9) },
  { id: 'sub_3', itemId: 'me.down', version: '1.0.0', name: '下架的', type: 'card', status: 'revoked', reason: '搬运', appeal: { id: 'a_1', at: at(3), answer: '维持下架', answeredAt: at(2) }, at: at(5) },
]
const NOTICES = {
  review: { kind: 'review', text: '投稿已退回：分级不对', ref: 'sub_1' },
  appeal: { kind: 'appeal', text: '维持下架', ref: 'a_1' },
  comment: { kind: 'comment', text: '你的条目 me.work 有一条新评论', ref: 'me.work#c_9' },
  // As written before comments had their id in it.
  reply: { kind: 'reply', text: '有人回复了你在 me.work 下的评论', ref: 'me.work' },
  level: { kind: 'level', text: '升到了「常客」', ref: 'level:changke' },
  achievement: { kind: 'achievement', text: '获得成就「开张大吉」', ref: 'opening' },
  key: { kind: 'key', text: '你的作者钥匙换了', ref: 'abcd' },
  goneItem: { kind: 'comment', text: '你的条目 me.gone 有一条新评论', ref: 'me.gone#c_1' },
  goneComment: { kind: 'comment', text: '你的条目 me.work 有一条新评论', ref: 'me.work#c_deleted' },
  goneSubmission: { kind: 'review', text: '投稿已通过审核', ref: 'sub_gone' },
  system: { kind: 'system', text: '以后才有的一种', ref: 'sub_1' },
}

async function world(t, { updates = true, follow = true, notices = ['level'], creator = true } = {}) {
  const items = version => [item('some.card', '雁回关', version), item('me.work', '我的作品', '1.1.0'), ...(follow ? [item('friend.new', '朋友的新作', '1.0.0', { updatedAt: '2026-12-08T00:00:00.000Z' })] : []), item('friend.old', '朋友的旧作', '1.0.0')]
  let files = buildSource({ items: items('1.0.0'), privateKeyPem: KEYS.privateKeyPem, serial: 1 })
  const identity = { uid: 'u1', handle: 'me', name: '雨夜写卡人', avatar: null, role: 'user', since: '2026-12-01', about: '', keys: [] }
  const state = {
    notices: notices.map((name, i) => ({ id: `n${i}`, at: at(i), read: false, ...(NOTICES[name] ?? { kind: 'system', text: `通知 ${name}` }) })),
    achievements: creator ? [{ code: 'opening', name: '开张大吉', about: '第一个条目', at: at(1), seen: false }] : [],
    read: [], down: false,
  }
  const comments = Array.from({ length: 30 }, (_, i) => ({ id: `c_${i}`, author: { uid: `r${i}`, handle: `r${i}`, name: `读者${i}` }, text: `评论 ${i}`, at: at(i), state: 'shown', useful: 0, replies: [] }))
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    const chunks = []
    req.on('data', chunk => chunks.push(chunk)).on('end', () => {
      const json = (value, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)) }
      const body = chunks.length && url.pathname.startsWith('/v1/') ? JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') : {}
      if (url.pathname === '/v1/me') return json({ identity, notices: 0 })
      if (url.pathname === '/v1/logout') return json({ ok: true })
      if (url.pathname === '/v1/follows') return json({ handles: ['friend'] })
      if (url.pathname === '/v1/submissions') return json({ submissions: SUBMISSIONS })
      if (url.pathname === '/v1/stats') return json({ at: '2026-12-10', items: {} })
      if (url.pathname === '/v1/items/me.work/comments') return json({ comments, count: comments.length })
      if (url.pathname === '/v1/notices') return json({ notices: state.notices })
      if (url.pathname === '/v1/notices/read') {
        if (state.down) return json({ error: 'internal', message: '坏了' }, 500)
        state.read.push(body)
        for (const one of state.notices) if (body.all || body.ids?.includes(one.id)) one.read = true
        return json({ ok: true })
      }
      if (url.pathname === '/v1/me/creator') {
        for (const one of state.achievements) if (body.seen?.includes(one.code)) one.seen = true
        return json({ level: { key: 'xinke', name: '新客' }, score: 1, next: { name: '常客', at: 10 }, title: null, titles: [], achievements: state.achievements, discord: {} })
      }
      const file = files.get(decodeURIComponent(url.pathname.slice(1)))
      res.writeHead(file ? 200 : 404)
      res.end(file ?? undefined)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const base = `http://127.0.0.1:${server.address().port}`
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-dots-'))
  await mkdir(path.join(dataRoot, 'workshop'), { recursive: true })
  await writeFile(path.join(dataRoot, 'workshop', 'session.json'), JSON.stringify({ token: 't', identity }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base }] }], backend: [`${base}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async pathname => (await fetch(`${root}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: '{}' })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  await call('/api/workshop/agree')
  await call('/api/workshop/refresh')
  assert.ok((await call('/api/workshop/items/some.card/install')).installed)
  if (updates) {
    files = buildSource({ items: items('1.1.0'), privateKeyPem: KEYS.privateKeyPem, serial: 2 })
    await call('/api/workshop/refresh')
  }
  return { root, state }
}

/** The app open, 关注 known on this device and last looked at on 12-05; what the helpers below read. */
async function browser(t, root, size) {
  const page = await openPage(`${root}/?mute`, size)
  t.after(() => page.close())
  if (size) {
    await page.resize(size.width, size.height)
    assert.equal(await page.evaluate('innerWidth'), size.width)
  }
  await page.evaluate("localStorage.setItem('cicatavern.workshop.follows', '[\"friend\"]'); localStorage.setItem('cicatavern.workshop.followSeen', String(Date.parse('2026-12-05')))")
  const marks = "Object.fromEntries([...document.querySelectorAll('.workshop-dialog .ws-count-dot:not([hidden])')].map(one => [one.dataset.dot, one.textContent]))"
  const me = {
    page,
    marks: () => page.evaluate(`JSON.stringify(${marks})`).then(JSON.parse),
    marksAre: async expected => {
      const want = JSON.stringify(Object.entries(expected).sort())
      await page.until(`JSON.stringify(Object.entries(${marks}).sort()) === ${JSON.stringify(want)}`, 15000).catch(async error => { throw new Error(`${error.message}\n${JSON.stringify(await me.marks())}`) })
    },
    outside: () => page.evaluate("document.getElementById('workshop-open').classList.contains('has-dot') ? document.getElementById('workshop-open').title : ''"),
    // The window open and done reading what it reads at opening. `plain`: not from the button (which goes to what is new).
    open: async ({ plain = false } = {}) => {
      if (plain) await page.evaluate("dispatchEvent(new CustomEvent('cicatavern:workshop', { detail: {} }))")
      else await page.click('#workshop-open')
      await page.until("document.querySelector('.workshop-dialog[open] .ws-refresh') && !document.querySelector('.workshop-dialog[open] .ws-refresh').disabled")
    },
    close: async () => {
      await page.click('.workshop-dialog[open] .ws-close')
      await page.until("!document.querySelector('.workshop-dialog[open]')")
    },
    tab: key => page.click(`.workshop-dialog[open] .ws-tabs [data-tab=${key}]`),
    // The tab it is on, once drawn (opened again, the window shows its last page until then).
    onTab: key => page.until(`document.querySelector('.workshop-dialog[open] .ws-tabs .active')?.dataset.tab === '${key}' && !document.querySelector('.workshop-dialog[open] .ws-refresh').disabled`, 15000),
  }
  return me
}
const inView = selector => `(node => { if (!node) return false; const r = node.getBoundingClientRect(); const box = document.querySelector('.workshop-dialog[open] .ws-body').getBoundingClientRect(); return r.top >= box.top - 2 && r.top < box.bottom - 10 })(document.querySelector(${JSON.stringify(selector)}))`
const shoot = async (page, name) => {
  if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, `${name}.png`), await page.screenshot())
}

for (const [where, size] of [['a computer', { width: 1200, height: 900 }], ['a phone', { width: 375, height: 812 }]]) {
  test(`all four at once: on 浏览 with a mark at each; looked at one by one each goes alone, the button's dot last; one left, the button goes straight there (in a browser, ${where})`, { skip, timeout: 180000 }, async t => {
    const { root, state } = await world(t)
    const b = await browser(t, root, size)
    await b.open({ plain: true })
    await b.marksAre({ updates: '1', follow: '1', notices: '1', creator: '1' })
    await b.close()
    await b.open()
    await b.onTab('browse')
    assert.equal(await b.outside(), '工坊：1 个有更新、关注的作者有新作、有未读通知、有新的等级或成就')
    // Each in sight without scrolling or opening anything, and said in words.
    await b.marksAre({ updates: '1', follow: '1', notices: '1', creator: '1' })
    const seen = JSON.parse(await b.page.evaluate("JSON.stringify([...document.querySelectorAll('.workshop-dialog .ws-count-dot[data-dot]')].map(mark => { const r = mark.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { label: mark.closest('button').getAttribute('aria-label'), shown: r.width >= 14 && r.left >= 0 && r.right <= innerWidth && mark.closest('button').contains(top) } }))"))
    assert.deepEqual(seen, [['已安装（1 个有更新）', true], ['关注（1 个新作品）', true], ['我的发布（1 个新的等级或成就）', true], ['通知（1 条未读）', true]].map(([label, shown]) => ({ label, shown })))
    await shoot(b.page, `dots-four-${size.width}`)

    // 关注: its new item marked; seen, only its mark goes.
    await b.tab('following')
    assert.deepEqual(JSON.parse(await b.page.until("(list => list.length ? JSON.stringify(list.map(one => one.querySelector('strong').textContent)) : null)([...document.querySelectorAll('.workshop-dialog .ws-tile-new')])")), ['朋友的新作'])
    await b.marksAre({ updates: '1', notices: '1', creator: '1' })
    assert.equal(await b.outside(), '工坊：1 个有更新、有未读通知、有新的等级或成就')
    // 通知: the line seen.
    await b.page.click('.ws-notices-open')
    await b.marksAre({ updates: '1', creator: '1' })
    await shoot(b.page, `dots-notices-${size.width}`)
    await b.page.evaluate("document.querySelector('.workshop-dialog[open]').dispatchEvent(new Event('cancel', { cancelable: true }))")
    // 我的发布: its card seen, still there this time.
    await b.tab('mine')
    await b.page.until("document.querySelector('.workshop-dialog .ws-unlock .ws-here')")
    await b.marksAre({ updates: '1' })
    assert.equal(state.achievements[0].seen, true)
    assert.equal(await b.page.evaluate("document.querySelector('.workshop-dialog .ws-unlock').textContent"), '获得「开张大吉」')
    // 已安装: looking is not enough.
    await b.tab('installed')
    await b.page.until("document.querySelector('.workshop-dialog [data-item=\"some.card\"] .ws-here')")
    await new Promise(resolve => setTimeout(resolve, 400))
    assert.deepEqual(await b.marks(), { updates: '1' })
    await b.tab('browse')
    await b.onTab('browse')
    assert.deepEqual(await b.marks(), { updates: '1' })
    await b.close()
    // One left: straight there.
    assert.equal(await b.outside(), '工坊：1 个有更新')
    await b.open()
    await b.onTab('installed')
    await b.page.until("document.querySelector('.workshop-dialog .ws-inst-filter[aria-pressed=true]')?.dataset.filter === 'update'", 5000)
    // 忽略这一版: the last mark, and the button's dot with it; 撤销 brings both back.
    await b.page.click('.workshop-dialog [data-item="some.card"] .ws-fold-toggle')
    await b.page.click('.workshop-dialog [data-item="some.card"] .ws-ignore')
    await b.marksAre({})
    assert.equal(await b.outside(), '')
    const row = JSON.parse(await b.page.until("(row => row?.querySelector('.ws-unignore') ? JSON.stringify({ line: row.querySelector('.ws-fold-line').textContent, here: Boolean(row.querySelector('.ws-here')), update: [...row.querySelectorAll('button')].some(one => one.textContent === '更新'), all: Boolean(document.querySelector('.ws-update-all')), fresh: Boolean(document.querySelector('.ws-inst-fresh')) }) : null)(document.querySelector('.workshop-dialog [data-item=\"some.card\"]'))"))
    assert.deepEqual(row, { line: '已忽略 1.1.0', here: false, update: true, all: false, fresh: false })
    await b.page.click('.workshop-dialog [data-item="some.card"] .ws-unignore')
    await b.marksAre({ updates: '1' })
  })
}

test('one source: the button goes where it is (关注; the 小喇叭 opened; 等级与成就 in view) (in a browser)', { skip, timeout: 180000 }, async t => {
  let out = await world(t, { updates: false, notices: [], creator: false })
  let b = await browser(t, out.root)
  // Known at the app's start, from what is kept here.
  await b.page.evaluate('location.reload()')
  await b.page.until("document.getElementById('workshop-open')?.classList.contains('has-dot')")
  await b.open()
  await b.onTab('following')
  await b.marksAre({})
  assert.equal(await b.outside(), '')
  await b.page.close()

  out = await world(t, { updates: false, follow: false, notices: ['level'], creator: false })
  b = await browser(t, out.root)
  await b.open()
  await b.marksAre({ notices: '1' })
  await b.close()
  await b.open()
  await b.page.until("document.querySelector('.workshop-dialog[open] .ws-notices-pop li')")
  await b.onTab('browse')
  await b.marksAre({})
  await b.page.close()

  out = await world(t, { updates: false, follow: false, notices: [], creator: true })
  b = await browser(t, out.root, { width: 375, height: 812 })
  await b.open()
  await b.marksAre({ creator: '1' })
  await b.close()
  await b.open()
  await b.onTab('mine')
  await b.page.until(inView('.ws-creator'))
  await b.marksAre({})
})

test('only the notices that have been in view are marked read; the rest as they are scrolled to; not taken by the backend, still unread; 全部标为已读 all (in a browser)', { skip, timeout: 180000 }, async t => {
  const { root, state } = await world(t, { updates: false, follow: false, creator: false, notices: Array.from({ length: 60 }, (_, i) => String(i)) })
  const b = await browser(t, root, { width: 375, height: 812 })
  await b.open()
  await b.marksAre({ notices: '9+' })
  state.down = true
  await b.page.click('.ws-notices-open')
  await b.page.until("document.querySelectorAll('.ws-notices-pop li').length === 60")
  await new Promise(resolve => setTimeout(resolve, 700))
  assert.match(await b.page.evaluate("document.querySelector('.ws-notices-open').getAttribute('aria-label')"), /60 条未读/, 'not taken: unread again')
  state.down = false
  await b.page.evaluate("document.querySelector('.workshop-dialog[open]').dispatchEvent(new Event('cancel', { cancelable: true }))")
  await b.page.click('.ws-notices-open')
  const left = () => state.notices.filter(one => !one.read).length
  for (const end = Date.now() + 10000; left() === 60 && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 50))
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.ok(left() > 40 && left() < 60, `${left()} left`)
  assert.equal(state.notices.at(-1).read, false)
  assert.match(await b.page.evaluate("document.querySelector('.ws-notices-open').getAttribute('aria-label')"), new RegExp(`（${left()} 条未读）`))
  await b.page.evaluate("document.querySelector('.ws-notices-pop').scrollTop = 1e6")
  for (const end = Date.now() + 10000; !state.notices.at(-1).read && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(state.notices.at(-1).read, true)
  assert.ok(left() > 0, 'those passed over stay unread')
  await b.page.click('.ws-notices-all')
  await b.marksAre({})
  for (const end = Date.now() + 10000; left() && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal(left(), 0)
  assert.equal(await b.outside(), '')
})

test('logged out: what was the account\'s is no longer marked, the button\'s dot off (in a browser)', { skip, timeout: 180000 }, async t => {
  const { root } = await world(t, { updates: false })
  const b = await browser(t, root)
  await b.open({ plain: true })
  await b.marksAre({ follow: '1', notices: '1', creator: '1' })
  await b.page.evaluate(`fetch('/api/workshop/logout', { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: '{}' })`)
  await new Promise(resolve => setTimeout(resolve, 300))
  await b.tab('mine')
  await b.page.until("document.querySelector('.workshop-dialog .ws-login')")
  await b.marksAre({})
  assert.equal(await b.outside(), '')
})

test('a notice leads where its kind says, ← 返回 back to where it was opened; what is gone is said, and nothing opens; an unknown kind is only words (in a browser)', { skip, timeout: 180000 }, async t => {
  const names = Object.keys(NOTICES)
  const { root } = await world(t, { updates: false, follow: false, creator: false, notices: names })
  for (const size of [{ width: 1200, height: 900 }, { width: 375, height: 812 }]) {
    const b = await browser(t, root, size)
    await b.open()
    const line = name => `.ws-notices-pop li[data-notice="n${names.indexOf(name)}"]`
    const follow = async (name, key = false) => {
      await b.page.until("document.querySelector('.ws-notices-open')")
      if (!(await b.page.evaluate("Boolean(document.querySelector('.ws-notices-pop'))"))) await b.page.click('.ws-notices-open')
      await b.page.until(`document.querySelector(${JSON.stringify(line(name))})`)
      if (key) await b.page.evaluate(`document.querySelector(${JSON.stringify(line(name))}).focus(); document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`)
      else await b.page.click(line(name))
    }
    const back = async tab => {
      await b.page.click('.workshop-dialog[open] .ws-back')
      await b.page.until(`!document.querySelector('.workshop-dialog[open] .ws-back') && document.querySelector('.workshop-dialog[open] .ws-tabs .active')?.dataset.tab === '${tab}'`)
    }
    const toast = text => b.page.until(`[...document.querySelectorAll('.toast')].some(one => one.textContent.includes(${JSON.stringify(text)}))`)
    const closed = () => b.page.until("!document.querySelector('.ws-notices-pop')")

    // 审核: the item's row, with what the notice was about (an earlier 投稿 of it).
    await follow('review', true)
    await closed()
    const row = JSON.parse(await b.page.until("(li => li ? JSON.stringify([...li.querySelectorAll('.ws-inst-note')].map(p => p.textContent)) : null)(document.querySelector('.ws-subs-list li[data-item=\"me.work\"].ws-flash'))"))
    assert.deepEqual(row, ['通知说的是 1.0.0：被退回', '理由：分级不对'])
    await back('browse')
    // 申诉: the answer.
    await b.tab('installed')
    await b.page.until("document.querySelector('.workshop-dialog [data-item=\"some.card\"]')")
    await follow('appeal')
    assert.match(await b.page.until("document.querySelector('.ws-subs-list li[data-item=\"me.down\"].ws-flash')?.textContent"), /理由：搬运申诉的答复：维持下架/)
    await back('installed')
    // 评论: that very one; an old notice with only the item: the comments.
    await follow('comment')
    await b.page.until(inView('.ws-comment[data-comment="c_9"].ws-flash'))
    await shoot(b.page, `dots-comment-${size.width}`)
    await back('installed')
    await follow('reply')
    await b.page.until(inView('.ws-comments.ws-flash'))
    await follow('goneComment')
    await toast('那条评论已经不在了')
    await b.page.until(inView('.ws-comments'))
    await back('installed')
    // 等级、成就, 钥匙.
    for (const [name, selector] of [['level', '.ws-creator'], ['achievement', '.ws-creator'], ['key', '.ws-key']]) {
      await follow(name)
      await closed()
      await b.page.until(`!document.querySelector('.workshop-dialog .ws-loading') && ${selector === '.ws-key' ? `(r => r.bottom > 0 && r.bottom <= innerHeight + 2)(document.querySelector('.ws-key').getBoundingClientRect())` : inView(selector)}`)
      await b.onTab('mine')
      await back('installed')
    }
    // Not there: said, the panel still open, the page as it was.
    await follow('goneItem')
    await toast('「me.gone」现在在工坊里看不到')
    await follow('goneSubmission')
    await toast('这份投稿已经不在你的列表里了')
    await b.onTab('installed')
    assert.deepEqual([await b.page.evaluate("Boolean(document.querySelector('.ws-notices-pop'))"), await b.page.evaluate("Boolean(document.querySelector('.workshop-dialog .ws-back'))")], [true, false])
    // Those that lead somewhere say so; one of a kind not known does not.
    assert.deepEqual(JSON.parse(await b.page.evaluate("JSON.stringify([...document.querySelectorAll('.ws-notices-pop li')].map(li => [li.getAttribute('role') === 'button', Boolean(li.querySelector('.ws-notice-go'))]))")), names.map(name => [name !== 'system', name !== 'system']))
    await b.page.close()
  }
})

// The designer's review of 55acb9c: a return reason may be 2000 characters, its line then taller than the panel.
const LONG = '分级不对，'.repeat(400)
for (const size of [{ width: 375, height: 812 }, { width: 1200, height: 900 }]) {
  test(`a notice of 2000 characters: three lines in the panel, read once in view, the button's dot off; one that leads nowhere opens in place (in a browser, ${size.width} wide)`, { skip, timeout: 180000 }, async t => {
    const { root, state } = await world(t, { updates: false, follow: false, creator: false, notices: ['review', 'system'] })
    for (const one of state.notices) one.text = LONG
    const b = await browser(t, root, size)
    await b.open({ plain: true })
    await b.marksAre({ notices: '2' })
    await b.page.click('.ws-notices-open')
    await b.marksAre({})
    assert.equal(await b.outside(), '')
    const line = i => `document.querySelector('.ws-notices-pop li[data-notice="n${i}"]')`
    const tall = i => b.page.evaluate(`${line(i)}.getBoundingClientRect().height`)
    assert.ok(await tall(0) < 110 && await tall(1) < 140, `${await tall(0)}, ${await tall(1)}`)
    await shoot(b.page, `dots-long-${size.width}`)
    // It leads to its row, where the whole reason is; the other has no such place: 展开全文.
    assert.deepEqual([await b.page.evaluate(`Boolean(${line(0)}.querySelector('.ws-notice-more'))`), await b.page.evaluate(`${line(1)}.querySelector('.ws-notice-more').textContent`)], [false, '展开全文'])
    await b.page.click('.ws-notices-pop li[data-notice="n1"] .ws-notice-more')
    assert.ok(await tall(1) > 400)
    assert.deepEqual(JSON.parse(await b.page.evaluate(`(more => JSON.stringify([more.textContent, more.getAttribute('aria-expanded')]))(${line(1)}.querySelector('.ws-notice-more'))`)), ['收起', 'true'])
    await b.page.click('.ws-notices-pop li[data-notice="n1"] .ws-notice-more')
    assert.ok(await tall(1) < 140)
  })
}

test('what is taller than the panel counts as seen once it fills most of it (in a browser)', { skip, timeout: 180000 }, async t => {
  const { root, state } = await world(t, { updates: false, follow: false, creator: false, notices: ['review'] })
  state.notices[0].text = LONG
  const b = await browser(t, root, { width: 375, height: 812 })
  // The text not held to three lines: the rule itself.
  await b.page.evaluate("document.head.append(Object.assign(document.createElement('style'), { textContent: '.workshop-dialog .ws-notices .ws-notice-text { display: block !important; max-height: none !important }' }))")
  await b.open({ plain: true })
  await b.marksAre({ notices: '1' })
  await b.page.click('.ws-notices-open')
  await b.page.until("document.querySelector('.ws-notices-pop li')?.getBoundingClientRect().height > innerHeight")
  await b.marksAre({})
})

test('a notice clicked is read, seen or not, and no other; one whose target is gone too, its whole text shown then (in a browser)', { skip, timeout: 180000 }, async t => {
  const { root, state } = await world(t, { updates: false, follow: false, creator: false, notices: ['goneSubmission', 'key', 'level'] })
  state.notices[0].text = LONG
  const b = await browser(t, root)
  // Nothing is ever seen: only the click.
  await b.page.evaluate('window.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} }')
  await b.open({ plain: true })
  await b.marksAre({ notices: '3' })
  await b.page.click('.ws-notices-open')
  await b.page.click('.ws-notices-pop li[data-notice="n0"]')
  await b.marksAre({ notices: '2' })
  await b.page.until("document.querySelector('.ws-notices-pop li[data-notice=\"n0\"]').getBoundingClientRect().height > 300")
  assert.deepEqual(JSON.parse(await b.page.evaluate("JSON.stringify([...document.querySelectorAll('.ws-notices-pop li')].map(li => li.classList.contains('unread')))")), [false, true, true])
  await b.page.click('.ws-notices-pop li[data-notice="n1"]')
  await b.onTab('mine')
  await b.marksAre({ notices: '1' })
  for (const end = Date.now() + 10000; state.notices.filter(one => one.read).length < 2 && Date.now() < end;) await new Promise(resolve => setTimeout(resolve, 50))
  assert.deepEqual(state.notices.map(one => one.read), [true, true, false])
})
