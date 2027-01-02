// 关联 Discord (the user, 2027-01-02): an account that signs in by e-mail or GitHub joins its Discord one, so that its
// level can be shown there. The backend wants the login that began it all the way and answers with one more login for the
// same account: the app keeps its own and gives the new one back. A fake backend with those rules here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { DISCORD } from '../web/shared/manual.js'

const STATE = 'a'.repeat(48)
const MINE = 'the-login-here'
const EXTRA = 'one-more-login'

async function world(t, { taken = false } = {}) {
  const identity = { uid: 'u1', handle: 'tester', name: 'Tester', avatar: null, role: 'user', since: '2026-12-05', about: '', keys: [] }
  const state = { linked: false, on: false, began: null, loggedOut: [], ready: false }
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
    const bearer = (req.headers.authorization ?? '').replace('Bearer ', '')
    const json = (value, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(value))
    }
    const at = `${req.method} ${new URL(req.url, 'http://x').pathname.replace('/v1', '')}`
    if (at === 'POST /login/oauth/start') {
      state.began = { ...body, bearer }
      return json({ url: 'about:blank', state: STATE })
    }
    if (at === 'POST /login/oauth/poll') {
      if (state.began?.link && bearer !== state.began.bearer) return json({ error: 'link', message: '请用发起绑定的设备完成操作' }, 403)
      if (!state.ready) return json({ waiting: true })
      if (body.code === undefined) return json({ confirm: true })
      if (body.code !== 'K7P2QX') return json({ error: 'code', message: '确认码不对' }, 400)
      if (taken) return json({ error: 'oauth-taken', message: '这个第三方账号已绑定其他身份' }, 409)
      state.linked = true
      return json({ token: EXTRA, identity, created: false })
    }
    if (at === 'POST /logout') {
      state.loggedOut.push(bearer)
      return json({ ok: true })
    }
    if (![MINE, EXTRA].includes(bearer) && at.includes('/me')) return json({ error: 'login', message: '登录凭据无效' }, 401)
    if (at === 'GET /me') return json({ identity, notices: 0 })
    if (at === 'PUT /me/creator') state.on = body.discord === true
    if (at.endsWith(' /me/creator')) {
      return json({ level: { key: 'xinke', name: '新客' }, score: 0, next: { name: '常客', at: 10 }, title: null, titles: [], achievements: [],
        discord: { available: true, linked: state.linked, on: state.on, inServer: null, invite: null, congrats: false } })
    }
    if (at === 'GET /submissions') return json({ submissions: [] })
    if (at === 'GET /notices') return json({ notices: [] })
    json({ error: 'not-found' }, 404)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => { server.closeAllConnections?.(); server.close() })
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-link-'))
  const sessionFile = path.join(dataRoot, 'workshop', 'session.json')
  await mkdir(path.dirname(sessionFile), { recursive: true })
  await writeFile(sessionFile, JSON.stringify({ token: MINE, identity }))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [], backend: [`http://127.0.0.1:${server.address().port}/v1`] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, body, method = 'POST') => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', { privacyNotice: 1 }, 'PUT')
  await call('/api/workshop/agree', {})
  return { root, state, call, token: async () => JSON.parse(await readFile(sessionFile, 'utf8')).token }
}

test('关联 Discord: asked for with the login here from start to end; the login here stays, the one more is given back', async t => {
  const { call, state, token } = await world(t)
  await call('/api/workshop/login/oauth', { provider: 'discord', link: true })
  assert.deepEqual(state.began, { provider: 'discord', link: true, bearer: MINE })
  state.ready = true
  assert.deepEqual((await call('/api/workshop/login/oauth/poll', { state: STATE, link: true })).body, { confirm: true })
  const wrong = await call('/api/workshop/login/oauth/poll', { state: STATE, code: 'AAAAAA', link: true })
  assert.match(wrong.body.error, /确认码不对：/)
  const done = await call('/api/workshop/login/oauth/poll', { state: STATE, code: 'K7P2QX', link: true })
  assert.deepEqual([done.status, done.body], [200, { linked: true }], 'no token to the page')
  assert.equal(await token(), MINE)
  assert.deepEqual(state.loggedOut, [EXTRA])
})

test('关联 Discord: one that is another workshop account\'s already is refused in words that say what to do; the login here stays', async t => {
  const { call, state, token } = await world(t, { taken: true })
  await call('/api/workshop/login/oauth', { provider: 'discord', link: true })
  state.ready = true
  const refused = await call('/api/workshop/login/oauth/poll', { state: STATE, code: 'K7P2QX', link: true })
  assert.equal(refused.status, 409)
  assert.match(refused.body.error, /已经连着另一个工坊账号/)
  assert.deepEqual([await token(), state.loggedOut], [MINE, []])
})

test('我的发布: 关联 Discord… opens a sheet, takes the code, and the switch can then be turned on (in a browser, a phone and a computer)', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  for (const size of [{ width: 390, height: 844 }, { width: 1200, height: 900 }]) {
    const { root, state } = await world(t)
    const page = await openPage(`${root}/?mute`, size)
    t.after(() => page.close())
    await page.evaluate('window.__opened = []; window.open = url => { window.__opened.push(url); return null }')
    await page.click('#workshop-open')
    // The way into the server: in the window's head on a computer, at the end of 浏览, and in 我的发布.
    const wide = size.width > 600
    await page.until("document.querySelector('.workshop-dialog[open] .ws-discord-end a')")
    assert.deepEqual(await page.evaluate("[...document.querySelectorAll('.ws-discord-open, .ws-discord-end a')].map(a => [a.href, a.target, a.getClientRects().length > 0])"), [[DISCORD, '_blank', wide], [DISCORD, '_blank', true]])
    assert.equal(await page.evaluate("(head => head.scrollWidth <= head.clientWidth)(document.querySelector('.ws-head'))"), true, `the head fits ${size.width}`)
    if (process.env.SCREENSHOTS) await writeFile(path.join(process.env.SCREENSHOTS, `discord-browse-${size.width}.png`), await page.screenshot())
    await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
    assert.equal(await page.once("document.querySelector('.ws-discord-join a')", "document.querySelector('.ws-discord-join a').href"), DISCORD)
    assert.equal(await page.once("document.querySelector('.ws-discord-link button')", "document.querySelector('.ws-discord input').disabled"), true, 'not before it is linked')
    await page.click('.ws-discord-link button')
    await page.click('.ws-link-sheet .ws-login-provider')
    await page.until("document.querySelector('.ws-link-sheet .ws-login-say').textContent.includes('确认码')")
    assert.deepEqual(await page.evaluate('window.__opened'), ['about:blank'])
    assert.equal(await page.evaluate("document.querySelector('.ws-link-sheet .ws-login-row').hidden"), true, 'no code to type yet')
    // Authorized on the web page.
    state.ready = true
    await page.until("!document.querySelector('.ws-link-sheet .ws-login-row').hidden")
    const fits = await page.evaluate("(() => { const s = document.querySelector('.ws-link-sheet'); const r = s.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && s.scrollWidth <= s.clientWidth })()")
    assert.equal(fits, true, `the sheet fits ${size.width}`)
    await page.evaluate("document.querySelector('.ws-link-sheet input').value = 'K7P2QX'")
    await page.click('.ws-link-sheet .ws-login-row button')
    await page.until("!document.querySelector('.ws-link-sheet') && document.querySelector('.ws-discord input:not(:disabled)') && !document.querySelector('.ws-discord-link')")
    await page.click('.ws-discord input')
    await page.until("document.querySelectorAll('.ws-discord input').length === 2 && document.querySelector('.ws-discord input').checked")
    assert.equal(state.on, true)
    if (process.env.SCREENSHOTS) {
      await page.evaluate("document.querySelector('.ws-discord').scrollIntoView({ block: 'center' })")
      await writeFile(path.join(process.env.SCREENSHOTS, `discord-mine-${size.width}.png`), await page.screenshot())
    }
    await page.close()
  }
})

test('我的发布 logged out: the way into the server is there, with what logging in adds; a workshop that does not answer leaves it there too', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 90000 }, async t => {
  const { root, call } = await world(t)
  await call('/api/workshop/logout')
  const page = await openPage(`${root}/?mute`, { width: 1200, height: 900 })
  t.after(() => page.close())
  await page.click('#workshop-open')
  await page.click('.workshop-dialog[open] .ws-tabs [data-tab=mine]')
  assert.equal(await page.once("document.querySelector('.ws-discord-join a')", "document.querySelector('.ws-discord-join a').href"), DISCORD)
  assert.match(await page.evaluate("document.querySelector('.ws-discord').textContent"), /登录工坊后能关联 Discord/)
  assert.equal(await page.evaluate("document.querySelector('.ws-discord input, .ws-discord button')"), null)
})
