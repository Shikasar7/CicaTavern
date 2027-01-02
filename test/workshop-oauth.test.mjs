// 工坊的 Discord / GitHub 登录 (plans/19-工坊代码审查 第一节 11): the backend finishes it only with the code its sign-in page
// showed, typed in the app. The app passes the backend's { confirm } on, sends the code typed, and words the backend's
// refusals (a wrong code, the 7 days after an account was deleted) in the player's language. A fake backend here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'

const STATE = 'a'.repeat(48)

async function fakeBackend(t) {
  const polls = []
  const server = http.createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}
    const url = new URL(req.url, 'http://x')
    const answer = (status, json) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(json))
    }
    if (url.pathname === '/v1/login/oauth/start') return answer(200, { url: 'https://example.invalid/authorize', state: STATE })
    if (url.pathname === '/v1/login/oauth/poll') {
      polls.push(body)
      if (body.code === undefined) return answer(200, { confirm: true })
      if (body.code === 'COOLDN') return answer(429, { error: 'cooldown', message: '这个账号刚注销', retryAfter: 3 * 86400 - 5 })
      if (body.code !== 'K7P2QX') return answer(400, { error: 'code', message: '确认码不对' })
      return answer(200, { token: 'session-token-for-test', identity: { uid: 'u_1', handle: null, name: '新作者' }, created: true })
    }
    answer(404, { error: 'not-found' })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { base: `http://127.0.0.1:${server.address().port}/v1`, polls }
}

test('Discord / GitHub 登录: confirmed only with the code typed; a wrong one and the cooldown are said plainly', async t => {
  const backend = await fakeBackend(t)
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-oauth-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [], backend: [backend.base] } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, body) => {
    const res = await fetch(`${root}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    return { status: res.status, body: await res.json() }
  }
  const started = await call('/api/workshop/login/oauth', { provider: 'github' })
  assert.equal(started.body.state, STATE)
  // The page has been said yes to: the app is told to ask for the code, and is not logged in.
  const asked = await call('/api/workshop/login/oauth/poll', { state: STATE })
  assert.deepEqual(asked.body, { confirm: true })
  const wrong = await call('/api/workshop/login/oauth/poll', { state: STATE, code: 'AAAAAA' })
  assert.equal(wrong.status, 400)
  assert.match(wrong.body.error, /确认码不对：/)
  const cooling = await call('/api/workshop/login/oauth/poll', { state: STATE, code: 'COOLDN' })
  assert.equal(cooling.status, 429)
  assert.match(cooling.body.error, /3 天后/)
  const done = await call('/api/workshop/login/oauth/poll', { state: STATE, code: 'K7P2QX' })
  assert.equal(done.status, 200, JSON.stringify(done.body))
  assert.equal(done.body.account.loggedIn, true)
  assert.deepEqual(backend.polls.map(one => one.code ?? null), [null, 'AAAAAA', 'COOLDN', 'K7P2QX'])
})

test('the sign-in page retries a lost poll, but says when refused or out of time', async () => {
  const source = await readFile(new URL('../web/workshop.js', import.meta.url), 'utf8')
  const steps = source.match(/function oauthSteps\([^]*?\n  }/)[0]
  for (const end of [400, 403, 'timeout', 'confirm']) {
    let tick, now = 0, polls = 0
    const say = {}
    const api = async url => {
      if (!url.endsWith('/poll')) return { state: STATE }
      if (!polls++) throw TypeError('offline')
      if (polls === 2) throw Object.assign(Error('network'), { status: 502 })
      if (end === 'confirm') return { confirm: true }
      throw Object.assign(Error('refused'), { status: end })
    }
    const { open, confirmRow } = new Function('api', 'say', 'setInterval', 'clearInterval', 'Date', `
      const el = () => ({ isConnected: true, focus() {} }), guard = fn => fn, window = { open() {} }, t = String.raw
      ${steps}
      return oauthSteps({ say, kept: {} })
    `)(api, say, fn => tick = fn, () => { tick = null }, { now: () => now })
    await open('github')
    await tick()
    assert.ok(tick)
    await tick()
    assert.ok(tick)
    if (end === 'timeout') now = 600000
    await tick()
    assert.equal(tick, null)
    if (end === 'confirm') assert.equal(confirmRow.hidden, false)
    else assert.match(say.textContent, /失效.*再.*按钮/)
    assert.equal(polls, end === 'timeout' ? 2 : 3)
  }
})
