// ChatGPT 会员's sign-in (server/chatgpt/login.mjs) against a made-up OpenAI (chatgpt-fake.mjs).
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { inspect } from 'node:util'
import { createChatgptLogin } from '../server/chatgpt/login.mjs'
import { startFakeChatgpt } from './chatgpt-fake.mjs'

const root = await mkdtemp(path.join(tmpdir(), 'cica-chatgpt-login-'))
after(() => rm(root, { recursive: true, force: true }))
const MINUTE = 60_000
let dirs = 0

/** A login with its own fake and file. `said` is all it let out; `secrets`, all that must not be in it. */
async function setup(t, options = {}) {
  const fake = await startFakeChatgpt()
  const file = path.join(root, `${++dirs}`, 'chatgpt-login.json')
  const at = { file, fake, late: 0, offline: false, said: [], secrets: new Set(), changes: 0 }
  const warn = console.warn
  console.warn = (...args) => at.said.push(args)
  const keep = (...values) => values.forEach(value => value && at.secrets.add(value))
  async function fetchText(url, { method, headers, body, signal }) {
    // As bad as a request's error can be: it quotes what was sent.
    if (at.offline) throw Object.assign(new TypeError(`fetch failed: ${url} ${body}`), { cause: Object.assign(new Error(body), { code: 'ECONNREFUSED' }) })
    const res = await fetch(url, { method, headers, body, signal })
    const text = await res.text()
    const got = JSON.parse(text)
    keep(got.access_token, got.refresh_token, got.id_token)
    return { status: res.status, text }
  }
  at.make = () => {
    const login = createChatgptLogin({ file, endpoints: fake.endpoints, fetchText, now: () => Date.now() + at.late, ...options })
    login.onChange(() => at.changes++)
    t.after(() => login.close())
    return login
  }
  at.login = at.make()
  at.saved = async () => JSON.parse(await readFile(file, 'utf8'))
  at.view = () => {
    const view = at.login.view()
    at.said.push(view)
    return view
  }
  /** What a call throws, kept to be looked through; `ok` when it does not. */
  at.refused = async promise => {
    const error = await promise.then(() => null, one => one)
    if (error) at.said.push(error, error.message, error.stack)
    return error ?? 'ok'
  }
  at.begin = async () => {
    const { url } = await at.login.begin()
    const query = new URL(url).searchParams
    keep(url, query.get('state'), query.get('nonce'), query.get('id_token_hint'))
    return { url, query }
  }
  /** The browser's part: → the callback's status and page. */
  at.browse = async url => {
    const sent = await fetch(url, { redirect: 'manual' })
    const back = sent.headers.get('location')
    keep(back, new URL(back).searchParams.get('code'))
    const res = await fetch(back)
    const page = await res.text()
    at.said.push(page)
    return { status: res.status, headers: res.headers, page }
  }
  at.done = async () => {
    for (let i = 0; at.login.view().state === 'waiting'; i++) {
      assert.ok(i < 500, 'the sign-in ends')
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    return at.view()
  }
  at.signIn = async (mode = '') => {
    fake.mode = mode
    const { url } = await at.begin()
    await at.browse(url)
    const view = await at.done()
    fake.mode = ''
    return view
  }
  t.after(async () => {
    console.warn = warn
    await fake.close()
    const all = at.said.map(one => (typeof one === 'string' ? one : inspect(one, { depth: 9, showHidden: true }))).join('\n')
    for (const secret of at.secrets) assert.ok(!all.includes(secret), 'nothing said holds a token, a code, a state or the sign-in address')
  })
  return at
}

const writeFileIn = async (file, data) => {
  await mkdir(path.dirname(file), { recursive: true })
  await writeFile(file, JSON.stringify(data))
}

const get = url => new Promise(resolve => {
  http.get(url, { agent: false }, res => { res.resume(); resolve(res.statusCode) }).on('error', error => resolve(error.code))
})

test('the whole sign-in: registers, checks, keeps the tokens in its own file', async t => {
  const at = await setup(t)
  assert.deepEqual(at.view(), { state: 'out', email: '' })
  assert.equal((await at.refused(at.login.bearer())).code, 'signed_out')
  const { url, query } = await at.begin()
  assert.equal(at.view().state, 'waiting')
  assert.match(query.get('redirect_uri'), /^http:\/\/127\.0\.0\.1:\d+\/auth\/callback$/)
  assert.equal(query.get('client_id'), 'dynamic_agent_client')
  assert.equal(query.get('agent_name_hint'), 'CicaTavern')
  assert.equal(query.has('id_token_hint'), false)
  assert.match(query.get('ext_agent_host_id'), /^urn:uuid:[0-9a-f-]{36}$/)
  assert.ok(query.get('scope').split(' ').includes('chatgpt.tokens.use.direct'))
  const back = await at.browse(url)
  assert.equal(back.status, 200)
  assert.equal(back.headers.get('cache-control'), 'no-store')
  assert.equal(back.headers.get('referrer-policy'), 'no-referrer')
  assert.deepEqual(await at.done(), { state: 'ready', email: 'player@example.test' })
  assert.equal(at.changes, 1)
  assert.equal(await at.login.bearer(), at.fake.valid.access)
  assert.notEqual(await get(query.get('redirect_uri')), 200, 'the address is gone')
  const saved = await at.saved()
  assert.equal(saved.client_id, 'oaiapp_test1')
  if (process.platform !== 'win32') assert.equal((await stat(at.file)).mode & 0o777, 0o600)
  assert.equal(existsSync(`${at.file}.tmp`), false)

  at.login = at.make()
  assert.equal(at.view().state, 'ready', 'and it is there after a restart')
  assert.equal(await at.login.bearer(), at.fake.valid.access)
})

test('signing in again uses the client ID it was given, the same host and a hint of who', async t => {
  const at = await setup(t)
  await at.signIn()
  const { id_token: hint } = await at.saved()
  assert.equal((await at.signIn()).state, 'ready')
  const [first, second] = at.fake.seen.authorize
  assert.equal(second.client_id, 'oaiapp_test1')
  assert.equal(second.ext_agent_host_id, first.ext_agent_host_id)
  assert.equal(second.id_token_hint, hint)
  assert.equal('agent_name_hint' in second, false)
  assert.notEqual(second.state, first.state)
  assert.notEqual(second.nonce, first.nonce)
  assert.notEqual(second.code_challenge, first.code_challenge)
  assert.equal(await at.login.bearer(), at.fake.valid.access)
  assert.equal(at.fake.seen.revoke.length, 0, 'the same account: nothing to take back')
})

test('a sign-in that goes wrong leaves the one before as it was', async t => {
  const at = await setup(t)
  await at.signIn()
  const [before, token] = [await readFile(at.file, 'utf8'), await at.login.bearer()]
  // no_client after account: only a new registration has a client ID to be given.
  for (const [mode, code] of [
    ['deny', 'access_denied'], ['nonce', 'bad_nonce'], ['signature', 'bad_signature'], ['issuer', 'bad_issuer'], ['audience', 'bad_audience'],
    ['expired', 'expired_id_token'], ['no_plan', 'no_plan'], ['account', 'other_account'], ['no_client', 'no_client_id'],
  ]) {
    const view = await at.signIn(mode)
    assert.equal(view.error?.code, code, mode)
    assert.ok(view.error.message, mode)
    assert.equal(view.state, 'ready', mode)
    assert.equal(view.email, 'player@example.test', mode)
    assert.equal(await at.login.bearer(), token, mode)
    assert.equal(await readFile(at.file, 'utf8'), before, mode)
  }
  assert.equal(at.changes, 1)
  assert.equal(at.fake.seen.revoke.length, 0)
  await at.begin()
  assert.equal(at.view().error, undefined, 'the next one starts clean')
})

test('with nothing signed in before, a sign-in that goes wrong keeps nothing', async t => {
  const at = await setup(t)
  for (const mode of ['deny', 'no_client', 'nonce', 'signature', 'issuer', 'audience', 'expired']) {
    assert.equal((await at.signIn(mode)).state, 'out', mode)
    assert.deepEqual(Object.keys(await at.saved()), ['ext_agent_host_id'], mode)
  }
})

test('OpenAI out of reach while signing in: said so, and nothing kept', async t => {
  const at = await setup(t)
  const { url } = await at.begin()
  at.offline = true
  await at.browse(url)
  const view = await at.done()
  assert.equal(view.state, 'out')
  assert.equal(view.error.code, 'offline')
  assert.match(view.error.message, /ECONNREFUSED/)
})

test('signed in without the plan: kept, and says so instead of a token', async t => {
  const at = await setup(t)
  assert.deepEqual(await at.signIn('no_plan'), { state: 'no-plan', email: 'player@example.test' })
  const error = await at.refused(at.login.bearer())
  assert.deepEqual([error.status, error.code], [401, 'no_plan'])
  assert.equal((await at.signIn()).state, 'ready')
})

test('another account: refused once, then registered anew, and the old one taken back', async t => {
  const at = await setup(t)
  await at.signIn()
  const old = await at.saved()
  assert.equal((await at.signIn('account')).error.code, 'other_account')
  assert.deepEqual(await at.signIn('account'), { state: 'ready', email: 'other@example.test' })
  const asked = at.fake.seen.authorize.at(-1)
  assert.equal(asked.client_id, 'dynamic_agent_client')
  assert.equal(asked.agent_name_hint, 'CicaTavern')
  assert.equal('id_token_hint' in asked, false)
  assert.equal(asked.ext_agent_host_id, old.ext_agent_host_id)
  assert.deepEqual(at.fake.seen.revoke.map(one => one.token), [old.refresh_token])
  assert.equal(await at.login.bearer(), at.fake.valid.access)
})

test('a client ID OpenAI no longer answers to: after a wait or a cancel the next sign-in registers anew', async t => {
  for (const how of ['cancel', 'timeout']) {
    const at = await setup(t, how === 'timeout' ? { waitMs: 60 } : {})
    await writeFileIn(at.file, { ext_agent_host_id: 'urn:uuid:x', client_id: 'gone', subject: 'old', expired: true })
    at.login = at.make()
    assert.equal((await at.begin()).query.get('client_id'), 'gone')
    if (how === 'cancel') at.login.cancel()
    else await at.done()
    assert.equal((await at.begin()).query.get('client_id'), 'dynamic_agent_client', how)
  }
  // Still signed in: nothing says the ID is no good.
  const at = await setup(t)
  await at.signIn()
  const { client_id: own } = await at.saved()
  await at.begin()
  assert.equal(at.login.ready(), true, 'the plan is there meanwhile')
  at.login.cancel()
  assert.equal((await at.begin()).query.get('client_id'), own)
})

test('two CicaTaverns on one folder: a token the other one renewed is taken over, not declared dead', async t => {
  const at = await setup(t)
  await at.signIn()
  const other = at.make()
  await new Promise(resolve => setTimeout(resolve, 5))
  await at.login.bearer({ force: true })
  assert.equal(await other.bearer({ force: true }), at.fake.valid.access)
  assert.equal(other.view().state, 'ready')
  assert.equal((await at.saved()).refresh_token, at.fake.valid.refresh)
})

test('a callback with a wrong state gets 400 and the wait goes on', async t => {
  const at = await setup(t)
  const { url, query } = await at.begin()
  const address = query.get('redirect_uri')
  assert.equal(await get(`${address}?code=x&state=wrong`), 400)
  assert.equal(await get(`${address}?error=access_denied`), 400)
  assert.equal(await get(address.replace('/auth/callback', '/')), 404)
  assert.equal(await get(address.replace('/auth/callback', '//?')), 404, 'an address that is no URL')
  assert.equal(at.view().state, 'waiting')
  await at.browse(url)
  assert.equal((await at.done()).state, 'ready')
})

test('the callback is taken once', async t => {
  const at = await setup(t)
  const { url } = await at.begin()
  const back = (await fetch(url, { redirect: 'manual' })).headers.get('location')
  const answers = await Promise.all([get(back), get(back), get(back)])
  assert.equal(answers.filter(status => status === 200).length, 1)
  assert.equal((await at.done()).state, 'ready')
  assert.equal(at.fake.seen.token.length, 1)
})

test('a second begin() makes the first one\'s address useless', async t => {
  const at = await setup(t)
  const first = await at.begin()
  const second = await at.begin()
  const back = (await fetch(first.url, { redirect: 'manual' })).headers.get('location')
  assert.notEqual(await get(back), 200)
  assert.equal(at.view().state, 'waiting')
  await at.browse(second.url)
  assert.equal((await at.done()).state, 'ready')
  // Both at once: one address, for the one that was asked for last.
  const both = await Promise.allSettled([at.login.begin(), at.login.begin()])
  assert.deepEqual(both.map(one => one.status), ['rejected', 'fulfilled'])
  assert.equal(both[0].reason.code, 'stopped')
})

test('the wait ends by itself, or when it is cancelled', async t => {
  const at = await setup(t, { waitMs: 40 })
  const { query } = await at.begin()
  const view = await at.done()
  assert.equal(view.state, 'out')
  assert.equal(view.error.code, 'timeout')
  assert.equal(await get(query.get('redirect_uri')), 'ECONNREFUSED')

  const other = await setup(t)
  const { query: asked } = await other.begin()
  other.login.cancel()
  assert.deepEqual(other.view(), { state: 'out', email: '' })
  assert.equal(await get(asked.get('redirect_uri')), 'ECONNREFUSED')
  other.login.cancel()
  assert.equal(other.changes, 0)
})

test('cancelled with the code already in: nothing is signed in', async t => {
  const at = await setup(t)
  const { url } = await at.begin()
  await at.browse(url)
  at.login.cancel()
  await new Promise(resolve => setTimeout(resolve, 150))
  assert.deepEqual(at.view(), { state: 'out', email: '' })
  assert.equal((await at.saved()).access_token, undefined)
})

test('a token about to run out is refreshed first, once for all who ask', async t => {
  const at = await setup(t)
  await at.signIn()
  const old = await at.saved()
  at.late = 54 * MINUTE
  assert.equal(await at.login.bearer(), old.access_token, 'six minutes left')
  at.late = 56 * MINUTE
  const got = await Promise.all([at.login.bearer(), at.login.bearer(), at.login.bearer()])
  assert.deepEqual(got, Array(3).fill(at.fake.valid.access))
  assert.notEqual(got[0], old.access_token)
  assert.equal(at.fake.seen.token.filter(one => one.grant_type === 'refresh_token').length, 1)
  assert.equal((await at.saved()).refresh_token, at.fake.valid.refresh)
  await at.login.bearer()
  assert.equal(await at.login.bearer({ force: true }), at.fake.valid.access)
  assert.equal(at.fake.seen.token.filter(one => one.grant_type === 'refresh_token').length, 2, 'force refreshes a good one')
  assert.equal(at.view().state, 'ready')
})

test('one who stops waiting for a refresh does not stop it for the others', async t => {
  const at = await setup(t)
  await at.signIn()
  at.late = 56 * MINUTE
  const stop = new AbortController()
  const [gone, stays] = [at.refused(at.login.bearer({ signal: stop.signal })), at.login.bearer()]
  stop.abort()
  assert.equal((await gone).name, 'AbortError')
  assert.equal(await stays, at.fake.valid.access)
  assert.equal((await at.refused(at.login.bearer({ signal: stop.signal }))).name, 'AbortError')
})

test('no refresh for now (503, offline): still signed in, and a token that is still good is used', async t => {
  const at = await setup(t)
  await at.signIn()
  const old = await at.saved()
  for (const down of ['refresh_down', 'offline']) {
    at.fake.mode = down
    at.offline = down === 'offline'
    at.late = 57 * MINUTE
    assert.equal(await at.login.bearer(), old.access_token, down)
    const forced = await at.refused(at.login.bearer({ force: true }))
    assert.deepEqual([forced.status, forced.code], [502, down === 'offline' ? 'offline' : 'http_503'], down)
    at.late = 61 * MINUTE
    assert.equal((await at.refused(at.login.bearer())).status, 502, down)
    assert.equal(at.view().state, 'ready', down)
    assert.deepEqual(await at.saved(), old, down)
  }
  at.fake.mode = ''
  at.offline = false
  assert.equal(await at.login.bearer(), at.fake.valid.access)
})

test('a refresh token OpenAI no longer knows: signed in no more, and says so', async t => {
  const at = await setup(t)
  await at.signIn()
  at.fake.mode = 'refresh_dead'
  at.late = 56 * MINUTE
  const error = await at.refused(at.login.bearer())
  assert.deepEqual([error.status, error.code], [401, 'expired'])
  assert.deepEqual(at.view(), { state: 'expired', email: 'player@example.test' })
  assert.equal(at.changes, 2)
  const saved = await at.saved()
  assert.equal(saved.access_token ?? saved.refresh_token, undefined)
  at.login = at.make()
  assert.equal(at.view().state, 'expired', 'after a restart too')
  at.late = 0
  assert.equal((await at.signIn()).state, 'ready')
})

test('signing out: taken back at OpenAI, or said that it was not, and gone here either way', async t => {
  const at = await setup(t)
  for (const mode of ['', 'revoke_down', 'offline']) {
    await at.signIn()
    const { refresh_token: token, ext_agent_host_id: host } = await at.saved()
    at.fake.mode = mode
    at.offline = mode === 'offline'
    const seen = at.changes
    assert.deepEqual(await at.login.signOut(), { revoked: mode === '' }, mode)
    at.offline = false
    if (mode !== 'offline') assert.equal(at.fake.seen.revoke.at(-1).token, token)
    assert.equal(at.changes, seen + 1)
    assert.deepEqual(at.view(), { state: 'out', email: '' })
    assert.deepEqual(await at.saved(), { ext_agent_host_id: host, client_id: 'oaiapp_test1', subject: 'user-1' })
    assert.equal((await at.refused(at.login.bearer())).code, 'signed_out')
  }
  const sent = at.fake.seen.revoke.length
  assert.deepEqual(await at.login.signOut(), { revoked: true }, 'nothing left to take back')
  assert.equal(at.fake.seen.revoke.length, sent)
})

test('signing out during a refresh takes back the token it brings', async t => {
  const at = await setup(t)
  await at.signIn()
  const wait = at.refused(at.login.bearer({ force: true }))
  await at.login.signOut()
  await wait
  assert.equal(at.fake.seen.revoke.at(-1).token, at.fake.valid.refresh)
  assert.equal(at.view().state, 'out')
  assert.equal((await at.saved()).refresh_token, undefined)
})

test('the file: a write cut off leaves the one before, a damaged one reads as signed out', async t => {
  const at = await setup(t)
  await at.signIn()
  const before = await readFile(at.file, 'utf8')
  // Closed half way through the temp file: the sign-in is the one before, and the next write goes through.
  await writeFile(`${at.file}.tmp`, before.slice(0, 40))
  at.login = at.make()
  assert.equal(at.view().state, 'ready')
  assert.equal(await at.login.bearer({ force: true }), at.fake.valid.access)
  assert.equal((await at.saved()).access_token, at.fake.valid.access)
  assert.equal(existsSync(`${at.file}.tmp`), false)

  // Nowhere to write to: the sign-in before stays, here and on disk; a refresh is still used.
  const kept = await readFile(at.file, 'utf8')
  const token = await at.login.bearer()
  await mkdir(`${at.file}.tmp`)
  assert.equal((await at.signIn()).error.code, 'not_saved')
  assert.equal(await at.login.bearer(), token)
  assert.equal(await readFile(at.file, 'utf8'), kept)
  await rm(`${at.file}.tmp`, { recursive: true })

  for (const bad of ['', before.slice(0, 40), '\0\0\0', 'null', '[]', '"x"']) {
    await writeFile(at.file, bad)
    at.login = at.make()
    assert.deepEqual(at.view(), { state: 'out', email: '' }, JSON.stringify(bad))
  }
  assert.equal((await at.signIn()).state, 'ready')
})

test('a refresh that cannot be saved is used all the same', async t => {
  const at = await setup(t)
  await at.signIn()
  await mkdir(`${at.file}.tmp`)
  assert.equal(await at.login.bearer({ force: true }), at.fake.valid.access)
  assert.equal(await at.login.bearer({ force: true }), at.fake.valid.access, 'and refreshed from')
})

test('close() leaves no timer and no listener: the process ends by itself', async () => {
  const file = path.join(root, 'close', 'chatgpt-login.json')
  const script = `
    import { connect } from 'node:net'
    import { createChatgptLogin } from ${JSON.stringify(new URL('../server/chatgpt/login.mjs', import.meta.url).href)}
    const login = createChatgptLogin({ file: ${JSON.stringify(file)}, fetchText: async () => { throw new Error('not asked') } })
    const { url } = await login.begin()
    // A browser's spare connection, which sends nothing.
    const spare = connect(new URL(new URL(url).searchParams.get('redirect_uri')).port, '127.0.0.1')
    spare.on('error', () => {})
    await new Promise(resolve => spare.once('connect', resolve))
    login.close()
    console.log('closed')`
  const out = await new Promise((resolve, reject) => execFile(process.execPath, ['--input-type=module', '-e', script], { timeout: 20_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout))))
  assert.equal(out.trim(), 'closed')
})
