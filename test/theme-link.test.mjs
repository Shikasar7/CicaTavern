// 让 agent 来改 (server/theme-link.mjs, plans/42): the theme open in the maker lent to an agent on this computer. It reaches
// that draft and nothing more, is told what did not come out as asked, sees pictures, and is out when the player says so.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createThemeLink } from '../server/theme-link.mjs'
import { PART_NUMBERS, cleanTheme, themePictures } from '../web/shared/theme-pack.js'
import { browserPath, openPage } from './browser-page.mjs'

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const url = `data:image/png;base64,${PNG.toString('base64')}`
const DRAFT = { name: '', vn: { base: 'plain', box: { fill: '#17181d', ink: '#f5f2ea' } }, pictures: {} }

async function app(t, options = {}) {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-link-'))
  const tavern = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [] }, ...options })
  const server = await tavern.listen({ port: 0 })
  t.after(async () => {
    tavern.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body, headers = {} } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1', ...headers }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json().catch(() => null) }
  }
  return { call, base }
}
/** As an agent asks: its token, no header of the page's. */
const agentOf = (at, token) => async (pathname, { method = 'GET', body, headers = {} } = {}) => {
  const res = await fetch(`${at}${pathname}`, { method, headers: { authorization: `Bearer ${token}`, ...headers }, body: body === undefined || Buffer.isBuffer(body) ? body : JSON.stringify(body) })
  const type = res.headers.get('content-type')
  return { status: res.status, type, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) }
}

test('only with the token, only as no web page, and only that one draft', async t => {
  const { call, base } = await app(t)
  const bare = await fetch(`${base}/api/theme-agent/draft`)
  assert.equal(bare.status, 401, 'nothing is lent till the player lends it')
  const link = (await call('/api/theme-link', { method: 'POST', body: { json: DRAFT } })).body
  assert.equal(link.url, `${base}/api/theme-agent`)
  const agent = agentOf(link.url, link.token)
  assert.equal((await agent('/draft')).status, 200)
  assert.equal((await agentOf(link.url, `${link.token}x`)('/draft')).status, 401)
  for (const headers of [{ origin: 'https://x.invalid' }, { 'sec-fetch-site': 'same-origin' }]) assert.equal((await agent('/draft', { headers })).status, 403, 'a page in a browser')
  assert.equal((await fetch(`${base}/api/settings`, { method: 'PUT', headers: { authorization: `Bearer ${link.token}` }, body: '{}' })).status, 403, 'the token opens nothing else')
  for (const pathname of ['/themes', '/draft/x']) assert.equal((await agent(pathname)).status, 404)
  // Lent again: the one before is out.
  const next = (await call('/api/theme-link', { method: 'POST', body: { json: DRAFT } })).body
  assert.equal((await agent('/draft')).status, 401)
  assert.equal((await call(`/api/theme-link/${link.id}/next?after=0`)).status, 410)
  await call(`/api/theme-link/${next.id}`, { method: 'DELETE' })
  assert.equal((await agentOf(next.url, next.token)('/draft')).status, 401)
  assert.deepEqual((await call('/api/themes')).body, [], 'and nothing was kept by any of it')
})

test('where everyone needs a token (the phone apps) nothing is lent', async t => {
  const { call } = await app(t, { accessToken: 'secret-of-the-app' })
  assert.equal((await call('/api/theme-link', { method: 'POST', headers: { 'x-agent-tavern-key': 'secret-of-the-app' }, body: { json: DRAFT } })).status, 400)
})

test('the guide says where to ask, every request there is, and every field with its limits', async t => {
  const { call } = await app(t)
  const link = (await call('/api/theme-link', { method: 'POST', body: { json: DRAFT } })).body
  const { type, body } = await agentOf(link.url, link.token)('')
  const guide = body.toString('utf8')
  assert.match(type, /markdown/)
  assert.equal(guide.includes(link.token), false, 'not the token: it may be shown to others')
  for (const words of [link.url, 'PATCH /draft', 'PUT /pictures/', 'GET /shot', '`ui.round`（整数：0–220）', '`vn.box.frame.slice`（整数：1–50）', '`vn.choice`']) assert.ok(guide.includes(words), words)
  assert.equal(/undefined|\[object/.test(guide), false)
})

test('a change: only what it names, what did not come as asked told, what cannot stand refused whole', async t => {
  const { call } = await app(t)
  const link = (await call('/api/theme-link', { method: 'POST', body: { json: DRAFT } })).body
  const agent = agentOf(link.url, link.token)
  const patch = body => agent('/draft', { method: 'PATCH', body })
  const one = (await patch({ name: '圆规', vn: { box: { round: 400, glow: 9, ink: '#FFFFFF' }, hud: { fill: '#17181d', ink: '#222222' } }, css: 'x' })).body
  assert.deepEqual(one.ignored, [{ where: 'vn.box.round', asked: '400', now: PART_NUMBERS.round[1] }, { where: 'vn.box.glow', asked: '9', now: null }, { where: 'css', asked: 'x', now: null }])
  assert.deepEqual(one.unreadable.map(issue => issue.where), ['vn.hud.ink'])
  const { theme, rev } = (await agent('/draft')).body
  assert.deepEqual([theme.name, theme.vn.box.fill, theme.vn.box.ink, theme.vn.hud.fill], ['圆规', '#17181d', '#ffffff', '#17181d'], 'the rest stays')
  for (const [body, words] of [[{ ui: { light: { bg: '#ffffff' } } }, 'ui'], [{ vn: { base: 'sea' } }, 'vn.base'], [{ vn: { name: { fill: 'red' } } }, 'vn.name'], [{ vn: null }, 'ui'], [{}, '']]) {
    const refused = await patch(body)
    assert.deepEqual([refused.status, refused.body.error.includes(words)], [400, true], JSON.stringify(body))
  }
  assert.equal((await agent('/draft')).body.rev, rev, 'a refused change changed nothing')
  assert.equal((await patch({ rev: rev - 1, name: '旧' })).status, 409)
  assert.equal((await patch({ rev, vn: { hud: null } })).body.ok, true)
  assert.equal((await agent('/draft')).body.theme.vn.hud, null)
  assert.equal((await patch(JSON.parse('{"__proto__":{"polluted":1},"name":"x"}'))).status, 200)
  assert.equal({}.polluted, undefined)
})

test('pictures go in as files and are named; the page gets each once, and its own changes do not lose to old news', async t => {
  const { call } = await app(t)
  const link = (await call('/api/theme-link', { method: 'POST', body: { json: DRAFT } })).body
  const agent = agentOf(link.url, link.token)
  const next = async after => (await call(`/api/theme-link/${link.id}/next?after=${after}`)).body
  assert.equal((await agent('/pictures/frame', { method: 'PUT', body: Buffer.from('not a picture') })).status, 400)
  assert.equal((await agent('/pictures/a%2Fb', { method: 'PUT', body: PNG })).status, 400)
  assert.equal((await agent('/pictures/frame', { method: 'PUT', body: PNG })).status, 200)
  assert.equal((await agent('/draft', { method: 'PATCH', body: { vn: { box: { frame: { picture: 'frame', size: 30 } } } } })).status, 200)
  assert.deepEqual((await agent('/draft')).body.theme.pictures, { frame: { type: 'image/png', kb: 0 } }, 'by name, not by its bytes')
  const news = await next(0)
  assert.equal(news.messages.length, 1, 'two changes waiting: the last says it all')
  assert.deepEqual([news.messages[0].pictures.frame, news.messages[0].draft.vn.box.frame.picture, news.count], [url, 'frame', 2])
  await agent('/draft', { method: 'PATCH', body: { name: '又一次' } })
  const again = (await next(news.messages[0].n)).messages[0]
  assert.equal(again.pictures.frame, true, 'it has that one')
  // The page's own: with the version it stands on, or not at all.
  const json = { ...again.draft, name: '我改的', pictures: { frame: true } }
  assert.equal((await call(`/api/theme-link/${link.id}`, { method: 'PUT', body: { rev: again.rev - 1, json } })).body.late, true)
  // No theme at all, from the page or the agent: refused in words, not an error of the server's.
  assert.equal((await call(`/api/theme-link/${link.id}`, { method: 'PUT', body: { rev: again.rev } })).status, 400)
  assert.equal((await agent('/draft', { method: 'PATCH', body: Buffer.from('null') })).status, 400)
  assert.equal((await call(`/api/theme-link/${link.id}`, { method: 'PUT', body: { rev: again.rev, json } })).body.rev, again.rev + 1)
  const theme = (await agent('/draft')).body.theme
  assert.deepEqual([theme.name, theme.vn.box.frame.size], ['我改的', 30])
  assert.equal((await agent('/pictures/frame', { method: 'DELETE' })).status, 200)
  assert.equal((await agent('/draft')).body.theme.vn.box.frame, null, 'and what was framed by it is not any more')
})

test('a window gone without a word takes its link with it; a picture no window answers for is said so', async () => {
  let time = 0
  const link = createThemeLink({ guide: () => '', now: () => time, heldMs: 20, goneMs: 60, shotMs: 50 })
  const { token } = link.open(DRAFT)
  await assert.rejects(link.answer('GET', '/shot', new URLSearchParams(), null), { status: 503 })
  time = 61
  await new Promise(resolve => setTimeout(resolve, 150))
  assert.equal(link.knows(token), false)
})

test('with the window open: the agent changes it, sees it though the window is behind others, and the player has the last word', { skip: !browserPath(), timeout: 180000 }, async t => {
  let page = null
  const { call, base } = await app(t)
  t.after(() => page?.close())
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  page = await openPage(`${base}/`)
  await page.until("document.getElementById('toggle-theme').title")
  // What the page hands to the clipboard, read here as the player would paste it.
  await page.evaluate("Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.__copied = text } } })")
  await page.click('#toggle-theme')
  await page.clickWhen("[...document.querySelectorAll('.theme-dialog button')].find(b => b.textContent === '让 agent 做…')")
  await page.clickWhen("[...document.querySelectorAll('.tm-agent button')].find(b => b.textContent === '复制连接说明')")
  const words = await page.until('window.__copied')
  const [, token, at] = /Bearer ([\w-]+)" (http:\S+)/.exec(words)
  const agent = agentOf(at, token)
  const inside = "document.querySelector('.tm-stage iframe').contentDocument"
  await page.until(`${inside}?.documentElement.dataset.style === 'theme'`)
  assert.equal((await agent('/draft', { method: 'PATCH', body: { name: '海盐', ui: { round: 0, light: { bg: '#e8f1f2', accent: '#0b5563' } } } })).status, 200)
  await page.until(`${inside}.documentElement.dataset.t === 'round' && document.querySelector('.tm-head input').value === '海盐'`)
  await page.until("document.querySelector('.tm-agent-state').textContent.includes('改了 1 次')")
  // Behind another window a page draws no frames: its pictures come all the same.
  await page.evaluate("for (const frame of [window, document.querySelector('.tm-stage iframe').contentWindow]) frame.requestAnimationFrame = () => 0")
  const shot = await agent('/shot?part=ui&mode=light&size=phone')
  assert.deepEqual([shot.status, shot.type, shot.body[0], shot.body[1]], [200, 'image/jpeg', 0xff, 0xd8])
  assert.ok(shot.body.length > 5000)
  assert.equal((await agent('/shot?part=sea')).status, 400)
  // The player moves a slider: the agent reads it.
  await page.evaluate("(range => { range.value = 3; range.dispatchEvent(new Event('input')) })(document.querySelector('.tm-side input[aria-label=\"边线粗细\"]'))")
  for (let i = 0; ; i++) {
    const { theme } = (await agent('/draft')).body
    if (theme.ui.line === 3) break
    assert.ok(i < 100, "the player's change reaches the draft")
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  await page.clickWhen("[...document.querySelectorAll('.tm-agent button')].find(b => b.textContent === '换回连接前的样子')")
  await page.until(`${inside}.documentElement.dataset.t === ''`)
  assert.deepEqual((await call('/api/themes')).body, [], 'nothing is kept till 保存')
  await page.clickWhen("[...document.querySelectorAll('.tm-agent button')].find(b => b.textContent === '断开')")
  for (let i = 0; (await agent('/draft')).status !== 401; i++) {
    assert.ok(i < 100)
    await new Promise(resolve => setTimeout(resolve, 50))
  }
})

// Drive the maker's link with the two replies (PUT and long poll) released in either order.
async function maker() {
  const source = await readFile(new URL('../web/theme-maker.js', import.meta.url), 'utf8')
  const code = source.slice(source.indexOf('  /** The draft as the server'), source.indexOf('  // ─── Keeping it'))
  const draft = { name: '', ...cleanTheme(DRAFT) }
  const name = { value: '' }
  const pictures = {}
  const notices = []
  const sent = []
  let timer, deliver, reply
  const api = async (path, options) => {
    if (!options) return new Promise(resolve => { deliver = resolve })
    sent.push(structuredClone(options.body))
    if (options.method === 'POST') return { id: 'test', rev: 1 }
    return new Promise(resolve => { reply = resolve })
  }
  const make = new Function('draft', 'pictures', 'api', 'name', 'clean', 'themePictures', 'setTimeout', 'clearTimeout', 'toast', `
    let link = null, touched = false, typed = -Infinity
    const t = parts => parts.join(''), view = { part: 'vn' }
    const draw = () => {}, drawSide = draw, drawBar = draw, drawAgent = draw
    ${code}
    openLink()
    return () => link.changed()
  `)
  const changed = make(draft, pictures, api, name, () => cleanTheme(draft, key => pictures[key] ? key : ''), themePictures, fn => { timer = fn }, () => { timer = null }, note => notices.push(note))
  const tick = () => new Promise(resolve => setImmediate(resolve))
  await tick()
  return { draft, name, pictures, sent, notices, changed,
    async flush() { timer?.(); await tick() },
    async answer(value) { reply(value); await tick() },
    async news(rev, patch) {
      deliver({ messages: [{ n: rev, type: 'draft', rev, draft: { ...cleanTheme(DRAFT), ...patch }, pictures: {} }] })
      await tick()
    },
  }
}

test('the maker keeps pending fields across agent edits, including a late PUT', async () => {
  const m = await maker()
  m.name.value = m.draft.name = '自己的'
  m.draft.vn.box.solid = 57
  m.changed()
  await m.news(2, { name: '另一份', vn: cleanTheme({ vn: { ...DRAFT.vn, base: 'ink' } }).vn })
  assert.deepEqual([m.name.value, m.draft.name, m.draft.vn.box.solid, m.draft.vn.base], ['自己的', '自己的', 57, 'ink'])
  await m.flush()
  assert.equal(m.sent.at(-1).rev, 2)
  await m.answer({ rev: 3, late: true })
  await m.news(3, { name: '又一份' })
  await m.flush()
  assert.equal(m.sent.at(-1).rev, 3)
  assert.equal(m.sent.at(-1).json.name, '自己的')
  await m.answer({ rev: 4 })
  await m.news(5, { name: '已同步后' })
  assert.deepEqual([m.draft.name, m.name.value], ['已同步后', '已同步后'])
})

test('the link sends only pictures in use and reports an unsynced draft', async () => {
  const m = await maker()
  for (let i = 0; i < 18; i++) m.pictures['picture-' + i] = url
  m.draft.vn.box.frame = { picture: 'picture-17' }
  m.changed()
  await m.flush()
  assert.deepEqual(Object.keys(m.sent.at(-1).json.pictures), ['picture-17'])
  await m.answer(null)
  assert.match(m.notices.join(''), /未同步|没有同步/)
})

test('the poll can arrive before a PUT acknowledgement without losing the next local edit', async () => {
  const m = await maker()
  m.draft.name = '已发出'
  m.changed()
  await m.flush()
  m.draft.vn.box.solid = 61
  m.changed()
  await m.news(3, { name: '后来的改名' })
  await m.answer({ rev: 2 })
  await m.flush()
  const { rev, json } = m.sent.at(-1)
  assert.deepEqual([rev, json.name, json.vn.box.solid], [3, '后来的改名', 61])
})
