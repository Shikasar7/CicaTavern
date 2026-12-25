// ChatGPT 会员 as a provider (server/chatgpt/plan.mjs, socket.mjs) against a made-up OpenAI (chatgpt-fake.mjs).
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import net from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { inspect } from 'node:util'
import { createChatgptLogin } from '../server/chatgpt/login.mjs'
import { createChatgptPlan } from '../server/chatgpt/plan.mjs'
import { MESSAGE_MOST, openSocket } from '../server/chatgpt/socket.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createApp } from '../server/http.mjs'
import { addApi, complete } from '../server/providers.mjs'
import { httpError } from '../server/store.mjs'
import { frame, startFakeChatgpt } from './chatgpt-fake.mjs'

const root = await mkdtemp(path.join(tmpdir(), 'cica-chatgpt-plan-'))
after(() => rm(root, { recursive: true, force: true }))
let files = 0
const SOL = 'gpt-6.2-sol'
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
async function until(ready, what = 'it') {
  for (let i = 0; i < 400; i++) {
    if (ready()) return
    await pause(10)
  }
  assert.fail(`waited too long for ${what}`)
}

const fetchText = async (url, { method, headers, body, signal }) => {
  const res = await fetch(url, { method, headers, body, signal })
  return { status: res.status, text: await res.text() }
}

/** A plan with its own fake, signed in; `at.view` is what the login shows. */
async function setup(t, { words = 1, times = {}, view = { state: 'ready', email: 'player@example.test' }, ...options } = {}) {
  const fake = await startFakeChatgpt({ words })
  fake.valid = { access: 'access-token-first', refresh: 'r' }
  const at = { fake, view, token: 'access-token-first', forced: 0, renewed: 'access-token-first', learned: {}, changes: 0, listeners: new Set(), file: path.join(root, `${++files}`, 'chatgpt-plan.json') }
  at.login = {
    view: () => at.view,
    ready: () => at.view.state === 'ready',
    async bearer({ force = false } = {}) {
      if (at.view.state !== 'ready') throw Object.assign(httpError(401, '还没登录 ChatGPT'), { code: 'signed_out' })
      if (force) {
        at.forced++
        at.token = at.renewed
      }
      return at.token
    },
    onChange(listener) {
      at.listeners.add(listener)
      return () => at.listeners.delete(listener)
    },
  }
  at.become = next => {
    at.view = next
    for (const listener of at.listeners) listener()
  }
  at.plan = createChatgptPlan({ file: at.file, login: at.login, endpoints: fake.endpoints, fetchText, learnContext: async heard => void Object.assign(at.learned, heard), onChange: () => at.changes++, times: { waits: [5, 5], ...times }, ...options })
  t.after(async () => {
    at.plan.close()
    await fake.close()
  })
  // As providers.mjs complete() calls it: what providers() gives, whether or not a list was read.
  at.ask = (request, provider = {}, more) => at.plan.complete({ id: 'chatgpt-plan', api: 'chatgpt-plan', name: 'ChatGPT 会员', thinking: '', timeout: 0, ...provider }, SOL, { system: '你是叙述者。', messages: [{ role: 'user', content: '开始' }], ...request }, more)
  return at
}
const user = content => ({ role: 'user', content })
const said = content => ({ role: 'assistant', content })
/** What a call throws; it may hold no token. */
async function refused(at, promise) {
  const error = await promise.then(() => assert.fail('it went through'), one => one)
  assert.doesNotMatch(inspect(error, { showHidden: true, depth: 9 }), /access-token/, 'no token in an error')
  return error
}

test('request: the system prompt first as a developer message, and nothing the service refuses', async t => {
  const at = await setup(t)
  const shown = []
  let data = 0
  const messages = [user('一'), said('二'), { role: 'system', content: '记住' }, { ...user('看图'), pictures: [{ type: 'image/png', data: 'AAAA' }, { type: 'image/jpeg', data: 'BBBB' }] }]
  const result = await at.ask(
    { messages, maxTokens: 500, webSearch: true, reasoning: { thinking: 'adaptive', effort: 'max' }, onDelta: text => shown.push(text), onData: () => data++ },
    { temperature: 0.8, topP: 0.5, frequencyPenalty: 1, maxTokens: 900, extraBody: { user: 'x', metadata: {}, truncation: 'auto' } },
  )
  const [body] = at.fake.seen.requests
  assert.deepEqual(body, {
    type: 'response.create', model: SOL, store: false, reasoning: { effort: 'xhigh' },
    input: [
      { role: 'developer', content: '你是叙述者。' }, user('一'), said('二'), { role: 'developer', content: '记住' },
      { role: 'user', content: [{ type: 'input_text', text: '图 1' }, { type: 'input_image', image_url: 'data:image/png;base64,AAAA' }, { type: 'input_text', text: '图 2' }, { type: 'input_image', image_url: 'data:image/jpeg;base64,BBBB' }, { type: 'input_text', text: '看图' }] },
    ],
  })
  assert.equal(result.text, '收到 5 条。雨落在瓦上，阿澄把铜钥匙推了过来。')
  assert.equal(shown.join(''), result.text)
  assert.ok(shown.length > 3 && data > shown.length, 'as it comes')
  assert.deepEqual({ ...result, text: '', usage: null }, { text: '', usage: null, model: SOL, stopReason: 'completed', ended: true, reasoned: false, reasoning: '', search: null })
  assert.ok(result.usage.input > 0 && result.usage.output > 0)
  assert.equal(at.fake.seen.unmasked, 0)
  assert.equal(at.fake.seen.upgrades[0].headers.authorization, 'Bearer access-token-first')
  assert.equal('origin' in at.fake.seen.upgrades[0].headers, false)
})

test('request: no system prompt, no empty message; thinking off is asked for as such', async t => {
  const at = await setup(t)
  await at.ask({ system: ' ', onReasoning() {} }, { thinking: 'off' })
  assert.deepEqual(at.fake.seen.requests[0].input, [user('开始')])
  assert.deepEqual(at.fake.seen.requests[0].reasoning, { effort: 'none' })
})

test('thinking: its summary is asked for and shown only when wanted', async t => {
  const at = await setup(t)
  const thoughts = []
  const shown = await at.ask({ reasoning: { effort: 'low' }, onReasoning: text => thoughts.push(text) })
  assert.deepEqual(at.fake.seen.requests[0].reasoning, { effort: 'low', summary: 'auto' })
  assert.deepEqual([thoughts.join(''), shown.reasoning, shown.reasoned, shown.usage.thinking], ['先想好雨声。', '先想好雨声。', true, 6])
  const quiet = await at.ask({ reasoning: { effort: 'low' } })
  assert.deepEqual([at.fake.seen.requests[1].reasoning, quiet.reasoning, quiet.reasoned], [{ effort: 'low' }, '', false])
})

test('cache: the next turn and a regenerate go on the same connection, and read it', async t => {
  const at = await setup(t)
  const first = await at.ask({ messages: [user('一')] })
  assert.equal(first.usage.cacheRead, 0)
  const next = { messages: [user('一'), said(first.text), user('二')] }
  const second = await at.ask(next)
  assert.ok(second.usage.cacheRead >= first.usage.input - 2, 'the turn before is read')
  const again = await at.ask(next)
  assert.equal(again.usage.input, 0, 'a regenerate reads all of it')
  assert.equal(at.fake.seen.upgrades.length, 1)
  const [one, two] = at.fake.seen.requests
  assert.equal(JSON.stringify(two.input.slice(0, one.input.length)), JSON.stringify(one.input), 'the beginning is the same to the byte')
})

test('connections: two at once take two, and each story goes back to its own', async t => {
  const at = await setup(t)
  const a = { system: '甲的设定', messages: [user('甲')] }
  const b = { system: '乙的设定', messages: [user('乙')] }
  await Promise.all([at.ask(a), at.ask(b)])
  assert.equal(at.fake.seen.upgrades.length, 2)
  for (const one of [b, a, b]) assert.equal((await at.ask(one)).usage.input, 0, 'on the connection that has it')
  // Another story: on one of its own, the two there are left as they were.
  assert.equal((await at.ask({ system: '丙的设定', messages: [user('丙')] })).usage.cacheRead, 0)
  assert.equal(at.fake.seen.upgrades.length, 3)
  for (const one of [a, b]) assert.equal((await at.ask(one)).usage.input, 0)
})

test('connections: the longest beginning wins over a shorter one', async t => {
  const at = await setup(t)
  const long = [user('一'), said('二'), user('三'.repeat(400))]
  await Promise.all([at.ask({ messages: [user('一'), said('别的'), user('岔路')] }), at.ask({ messages: long })])
  assert.ok((await at.ask({ messages: [...long, said('四'), user('五')] })).usage.input < 100)
  assert.equal(at.fake.seen.upgrades.length, 2)
})

test('connections: a helper does not take the one a story is on, so the next turn still reads its cache', async t => {
  const at = await setup(t, { words: 20 })
  const first = await at.ask({ messages: [user('一')] })
  const helper = n => at.ask({ system: `小活 ${n}`, messages: [user('写提示词')] })
  const [, second] = await Promise.all([helper(0), at.ask({ messages: [user('一'), said(first.text), user('二')] })])
  assert.ok(second.usage.cacheRead > 0)
  // One after another, each unlike the last: no more than six in all, and the story keeps its own.
  for (let n = 1; n < 9; n++) await helper(n)
  assert.ok(at.fake.sockets.size <= 6)
  assert.ok((await at.ask({ messages: [user('一'), said(first.text), user('二'), said(second.text), user('三')] })).usage.cacheRead >= second.usage.input)
})

test('connections: no more than six; the seventh waits, and can be stopped while it does', async t => {
  const at = await setup(t, { words: 15 })
  const stop = new AbortController()
  const six = Array.from({ length: 6 }, (_, i) => at.ask({ system: `设定 ${i}` }))
  const stopped = at.ask({ system: '不等了', signal: stop.signal })
  const seventh = at.ask({ system: '第七个' })
  const eighth = at.ask({ system: '第八个' })
  await until(() => at.fake.seen.requests.length === 6, 'six requests')
  stop.abort()
  assert.equal((await refused(at, stopped)).name, 'AbortError')
  assert.equal(at.fake.seen.requests.length, 6, 'stopped before its turn')
  for (const result of await Promise.all([...six, seventh, eighth])) assert.ok(result.text)
  assert.equal(at.fake.seen.upgrades.length, 6)
  assert.equal(at.fake.seen.requests.length, 8)
  assert.equal(at.fake.seen.requests.some(body => body.input[0].content === '不等了'), false)
  // The place of the stopped one was given up: there is room for six again.
  await Promise.all(Array.from({ length: 7 }, () => at.ask({})))
  assert.equal(at.fake.seen.upgrades.length, 6)
})

test('stop: at once, midway or before a word, and that connection is not used again', async t => {
  const at = await setup(t, { words: 30 })
  const stop = new AbortController()
  let shown = ''
  const error = await refused(at, at.ask({ signal: stop.signal, onDelta: text => { shown += text; stop.abort() } }))
  assert.equal(error.name, 'AbortError')
  assert.equal(error.status, undefined)
  assert.equal(shown, '收到 2')
  await until(() => at.fake.sockets.size === 0, 'the connection to close')
  const early = new AbortController()
  early.abort()
  assert.equal((await refused(at, at.ask({ signal: early.signal }))).name, 'AbortError')
  at.fake.mode = 'silent'
  const silent = new AbortController()
  const waiting = at.ask({ signal: silent.signal })
  await until(() => at.fake.seen.requests.length === 2, 'the request')
  silent.abort()
  assert.equal((await refused(at, waiting)).name, 'AbortError')
  at.fake.mode = ''
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.upgrades.length, 3)
})

test('stop by a time limit says so', async t => {
  const at = await setup(t)
  at.fake.mode = 'silent'
  const error = await refused(at, at.ask({ signal: AbortSignal.timeout(60) }))
  assert.deepEqual([error.name, error.code], ['AbortError', 'ETIMEDOUT'])
})

test('a small helper: stopped once it is past its limit, only when it is bounded', async t => {
  const at = await setup(t)
  at.fake.reply(() => '雨'.repeat(400))
  const cut = await at.ask({ maxTokens: 50, boundedOutput: true })
  assert.equal(cut.stopReason, 'max_output_tokens')
  assert.ok(cut.text.length > 50 && cut.text.length < 60)
  const whole = await at.ask({ maxTokens: 50 })
  assert.deepEqual([whole.stopReason, whole.text.length], ['completed', 400])
  at.fake.mode = 'incomplete'
  const incomplete = await at.ask({})
  assert.deepEqual([incomplete.stopReason, incomplete.ended], ['max_output_tokens', true])
})

test('connection lost before a word: once more on a new one', async t => {
  const at = await setup(t)
  await at.ask({})
  at.fake.next = ['die_before']
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.upgrades.length, 2)
  assert.equal(at.fake.seen.requests.length, 3)
  at.fake.mode = 'die_before'
  const error = await refused(at, at.ask({}))
  assert.equal(error.status, 502)
  assert.match(error.message, /连不上 ChatGPT.*ECONNRESET/)
  assert.equal(at.fake.seen.requests.length, 5, 'twice, no more')
})

test('connection lost before a word but after some thinking: the page starts over', async t => {
  const at = await setup(t)
  at.fake.reply(() => '好。')
  at.fake.next = ['die_thinking']
  let [restarts, thoughts] = [0, '']
  const result = await at.ask({ onReasoning: text => { thoughts += text }, onRestart: () => { restarts++; thoughts = '' } })
  assert.deepEqual([restarts, thoughts, result.reasoning, result.text], [1, '先想好雨声。', '先想好雨声。', '好。'])
})

test('connection lost midway: said as such, not asked again', async t => {
  const at = await setup(t)
  at.fake.mode = 'die_midway'
  let shown = ''
  const error = await refused(at, at.ask({ onDelta: text => { shown += text } }))
  assert.equal(shown, '收到 2 条。雨')
  assert.equal(error.status, 502)
  assert.equal(error.providerStatus, undefined, 'a break upstream, as the engine tells one (rescueKind)')
  assert.match(error.message, /写到中途，连接断开了/)
  assert.equal(at.fake.seen.requests.length, 1)
})

test('silence: given up after the 超时, before a word or midway', async t => {
  const at = await setup(t)
  at.fake.mode = 'silent'
  const error = await refused(at, at.ask({}, { timeout: 0.3 }))
  assert.deepEqual([error.status, error.gaveUp], [502, 300])
  assert.match(error.message, /一直没开始回答/)
  assert.equal(at.fake.seen.requests.length, 1)
  at.fake.mode = 'stall'
  const midway = await refused(at, at.ask({}, { timeout: 0.3 }))
  assert.equal(midway.gaveUp, 300)
  assert.match(midway.message, /写到中途，连着/)
})

test('a connection the server closed while it was idle: the next request goes on a new one', async t => {
  const at = await setup(t)
  await at.ask({})
  at.fake.drop()
  assert.ok((await at.ask({})).text, 'at once, maybe before the close is seen')
  at.fake.drop()
  await until(() => at.fake.sockets.size === 0, 'the close')
  await pause(20)
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.upgrades.length, 3)
})

test('a connection that has been used for too long is replaced', async t => {
  const at = await setup(t)
  await at.ask({})
  at.fake.error = [400, 'websocket_connection_limit_reached', 'Responses websocket connection limit reached (60 minutes). Create a new websocket connection to continue.']
  at.fake.next = ['error']
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.upgrades.length, 2)
  // Said between requests: gone before the next one.
  for (const socket of at.fake.sockets) socket.write(frame(JSON.stringify({ type: 'error', status: 400, error: { code: 'websocket_connection_limit_reached', message: 'x' } })))
  await until(() => at.fake.sockets.size === 0, 'the connection to close')
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.requests.length, 4)
})

test('idle: pinged while it lives, let go when it does not answer or was not used for long', async t => {
  const at = await setup(t, { times: { ping: 30, pong: 600 } })
  await at.ask({})
  await until(() => at.fake.seen.pings >= 4, 'pings')
  assert.equal(at.fake.sockets.size, 1)
  await at.ask({})
  assert.equal(at.fake.seen.upgrades.length, 1)
  at.fake.mode = 'no_pong'
  await until(() => at.fake.sockets.size === 0, 'the silent connection to go')
  at.fake.mode = ''
  await at.ask({})
  assert.equal(at.fake.seen.upgrades.length, 2)

  const brief = await setup(t, { times: { ping: 20, idle: 100 } })
  await brief.ask({})
  await until(() => brief.fake.sockets.size === 0, 'the unused connection to go')
})

test('idle: a ping unanswered as a request comes ends that connection, not the request', async t => {
  const at = await setup(t, { times: { ping: 30, pong: 80 } })
  await at.ask({})
  at.fake.mode = 'no_pong'
  const before = at.fake.seen.pings
  await until(() => at.fake.seen.pings > before, 'a ping')
  at.fake.next = ['silent']
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.upgrades.length, 2)
})

test('a connection that died without a word is found out as the next request goes, not at the 超时', async t => {
  // Never pinged while idle: only the request itself asks.
  const at = await setup(t, { times: { ping: 60_000, pong: 80 } })
  await at.ask({})
  at.fake.mode = 'no_pong'
  at.fake.next = ['silent']
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.upgrades.length, 2)
})

test('another proxy, or refused for where it comes from: the old connection is not used again', async t => {
  const at = await setup(t)
  const wrong = http.createServer((req, res) => res.writeHead(502).end())
  await new Promise(resolve => wrong.listen(0, '127.0.0.1', resolve))
  t.after(() => wrong.close())
  await at.ask({}, {}, { proxy: null })
  await at.ask({}, {}, { proxy: '' })
  assert.equal(at.fake.seen.upgrades.length, 1, 'no proxy is no proxy')
  await at.ask({}, {}, { proxy: `http://127.0.0.1:${wrong.address().port}` })
  assert.equal(at.fake.seen.upgrades.length, 2)
  at.fake.next = ['not_eligible']
  await refused(at, at.ask({}, {}, { proxy: null }))
  const before = at.fake.seen.upgrades.length
  await at.ask({}, {}, { proxy: null })
  assert.equal(at.fake.seen.upgrades.length, before + 1)
})

test('singleAttempt (a plugin tidying the memory): sent once, bounded, on a connection not kept', async t => {
  const at = await setup(t)
  const provider = { id: 'chatgpt-plan', api: 'chatgpt-plan', name: 'ChatGPT 会员', thinking: '', timeout: 0, maxTokens: 0 }
  addApi('chatgpt-plan', at.plan.complete)
  const once = maxTokens => complete(provider, SOL, { system: '整理', messages: [user('开始')], maxTokens }, { singleAttempt: true })
  await at.ask({})
  assert.ok((await once(4000)).text)
  assert.equal(at.fake.seen.upgrades.length, 2, 'not on one kept from before')
  await until(() => at.fake.sockets.size === 1, 'its connection to go')
  for (const mode of ['die_before', 'refuse_503']) {
    at.fake.mode = mode
    const { length } = at.fake.seen.upgrades
    await refused(at, once(4000))
    assert.equal(at.fake.seen.upgrades.length, length + 1, mode)
  }
  at.fake.mode = ''
  at.fake.reply(() => '雨'.repeat(3000))
  const cut = await once(100)
  assert.equal(cut.truncated, true)
  assert.ok(cut.text.length < 1000)
})

test('after a sleep: a connection not heard from is not trusted', async t => {
  const at = await setup(t)
  await at.ask({})
  const { now } = Date
  t.after(() => { Date.now = now })
  Date.now = () => now() + 5 * 60_000
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.upgrades.length, 2)
})

test('messages in pieces, with a ping between and a character cut in two', async t => {
  const at = await setup(t)
  at.fake.mode = 'split'
  const result = await at.ask({})
  assert.equal(result.text, '收到 2 条。雨落在瓦上，阿澄把铜钥匙推了过来。')
  await until(() => at.fake.seen.pongs >= 6, 'pongs')
  assert.equal(at.fake.seen.unmasked, 0)
})

test('sign-in refused: renewed once, then said', async t => {
  const at = await setup(t)
  at.renewed = 'access-token-second'
  at.fake.valid = { access: 'access-token-second' }
  assert.ok((await at.ask({})).text)
  assert.deepEqual([at.forced, at.fake.seen.upgrades.length], [1, 2])
  // A renewal leaves the connections there are alone.
  assert.ok((await at.ask({})).text)
  assert.equal(at.fake.seen.upgrades.length, 2)

  const other = await setup(t)
  other.fake.mode = 'refuse_401'
  const error = await refused(other, other.ask({}))
  assert.deepEqual([error.status, error.providerStatus, other.forced, other.fake.seen.upgrades.length], [502, 401, 1, 2])
  assert.match(error.message, /重新登录/)
})

test('refusals, in words that say what to do', async t => {
  const at = await setup(t)
  const cases = [
    ['limit', 429, /会员额度，也可能是你给 CicaTavern 设的用量上限.*https:\/\/chatgpt\.com\/settings\/usage/],
    ['not_eligible', 403, /不能在其他应用里使用会员额度/],
    ['refuse_403', 403, /地区.*region not supported/],
    ['failed', undefined, /写到中途报错了：The model failed/],
  ]
  for (const [mode, status, words] of cases) {
    at.fake.mode = mode
    // Each on a connection of its own, for the refusals of a new one.
    at.become({ state: 'out' })
    at.become({ state: 'ready', email: 'player@example.test' })
    const before = at.fake.seen.upgrades.length
    const error = await refused(at, at.ask({}))
    assert.deepEqual([mode, error.status, error.providerStatus], [mode, 502, status])
    assert.match(error.message, words)
    assert.ok(error.detail, 'the official words are kept for the log')
    assert.equal(at.fake.seen.upgrades.length, before + 1, `${mode}: not asked again`)
  }
  at.fake.mode = 'limit'
  assert.match((await refused(at, at.ask({}))).detail, /Usage limit reached/)
  at.fake.mode = 'error'
  at.fake.error = [400, 'subscription_sharing_unsupported_capability', 'Unsupported parameter: tools', 'tools']
  const capability = await refused(at, at.ask({}))
  assert.match(capability.message, /不支持的内容。（tools：Unsupported/)
  assert.equal(capability.code, 'subscription_sharing_unsupported_capability')
})

test('a token a refusal quotes is taken out of it', async t => {
  const at = await setup(t)
  at.fake.mode = 'quote'
  const error = await refused(at, at.ask({}))
  assert.match(error.detail, /not allowed: Bearer …/)
})

test('a busy server: a wait, twice at most, told to the page', async t => {
  const at = await setup(t)
  at.fake.mode = 'refuse_503'
  const told = []
  assert.ok((await at.ask({ onRetry: info => { told.push(info); if (told.length === 2) at.fake.mode = '' } })).text)
  assert.deepEqual(told, [{ attempt: 1, of: 2, wait: 5 }, { attempt: 2, of: 2, wait: 5 }])
  at.become({ state: 'out' })
  at.become({ state: 'ready', email: 'player@example.test' })
  at.fake.mode = 'refuse_503'
  const before = at.fake.seen.upgrades.length
  const error = await refused(at, at.ask({}))
  assert.deepEqual([error.status, error.providerStatus, at.fake.seen.upgrades.length - before], [502, 503, 3])
  assert.match(error.message, /太忙/)
})

test('too long for the model: marked for 压缩上下文, and the size it names is kept', async t => {
  const at = await setup(t)
  at.fake.mode = 'error'
  at.fake.error = [400, 'context_length_exceeded', "Your input exceeds the context window of this model: maximum context length is 272,000 tokens"]
  const error = await refused(at, at.ask({}))
  assert.deepEqual([error.status, error.contextFull, error.providerStatus], [502, true, 400])
  assert.match(error.message, /压缩上下文/)
  assert.deepEqual(at.learned, { [`chatgpt-plan/${SOL}`]: 272000 })
})

test("the model's content check is left to the engine's own words", async t => {
  const at = await setup(t)
  at.fake.mode = 'error'
  at.fake.error = [400, 'content_policy_violation', 'This request was rejected']
  const error = await refused(at, at.ask({}))
  assert.deepEqual([error.status, error.providerStatus, error.message], [undefined, 400, 'content_policy_violation This request was rejected'])
})

test('thinking refused: left out, and from then on', async t => {
  const at = await setup(t)
  at.fake.mode = 'unsupported_effort'
  assert.ok((await at.ask({ reasoning: { effort: 'high' }, onReasoning() {} })).text)
  assert.deepEqual(at.fake.seen.requests.map(body => body.reasoning), [{ effort: 'high', summary: 'auto' }, undefined])
  await at.ask({ reasoning: { effort: 'high' }, onReasoning() {} })
  assert.equal(at.fake.seen.requests.length, 3)
  assert.equal(at.fake.seen.requests[2].reasoning, undefined)
  assert.equal(at.fake.seen.upgrades.length, 1, 'the connection is still good')
  // Another effort is another question.
  at.fake.mode = ''
  await at.ask({ reasoning: { effort: 'low' } })
  assert.deepEqual(at.fake.seen.requests[3].reasoning, { effort: 'low' })
  // Only the summary refused: the effort stays.
  at.fake.error = [400, 'subscription_sharing_unsupported_capability', 'Unsupported parameter: reasoning.summary', 'reasoning.summary']
  at.fake.next = ['error']
  await at.ask({ reasoning: { effort: 'low' }, onReasoning() {} })
  assert.deepEqual(at.fake.seen.requests.slice(4).map(body => body.reasoning), [{ effort: 'low', summary: 'auto' }, { effort: 'low' }])
})

test('signing out, or in as another: every connection goes; the same account keeps them', async t => {
  const at = await setup(t, { words: 20 })
  await at.ask({})
  at.become({ state: 'ready', email: 'player@example.test' })
  at.become({ state: 'expired', email: 'player@example.test' })
  at.become({ state: 'ready', email: 'player@example.test' })
  await at.ask({})
  assert.equal(at.fake.seen.upgrades.length, 1)
  at.become({ state: 'ready', email: 'other@example.test' })
  await until(() => at.fake.sockets.size === 0, 'the connection to close')
  at.fake.mode = 'silent'
  const waiting = at.ask({})
  await until(() => at.fake.seen.requests.length === 3, 'the request')
  at.become({ state: 'out', email: '' })
  const error = await refused(at, waiting)
  assert.deepEqual([error.status, error.code], [401, 'signed_out'])
  await until(() => at.fake.sockets.size === 0, 'the connection to close')
})

test('signing out while a connection is being opened: that one is not used either', async t => {
  const at = await setup(t)
  const { bearer } = at.login
  at.login.bearer = async options => {
    const token = await bearer(options)
    at.become({ state: 'out', email: '' })
    return token
  }
  const error = await refused(at, at.ask({}))
  assert.equal(error.status, 401)
  assert.equal(at.fake.seen.requests.length, 0)
})

test('who may use it: other devices, work nobody asked for, and scripts only when switched on', async t => {
  let who = { kind: 'user', remote: false }
  const at = await setup(t, { origin: () => who })
  assert.deepEqual(at.plan.settings(), { background: false, others: false, scripts: false, noticed: false })
  await at.ask({})
  for (const [asking, name, words] of [
    [{ kind: 'user', remote: true }, 'others', /从我的其他设备打开时也能用/],
    [{ kind: 'background', remote: false }, 'background', /自动做的小活也用会员额度/],
    [{ kind: 'scripts', remote: false }, 'scripts', /卡片、脚本和插件也能用/],
  ]) {
    who = asking
    assert.equal(at.plan.admits(), false)
    const error = await refused(at, at.ask({}))
    assert.deepEqual([error.status, error.code], [403, 'chatgpt_not_allowed'])
    assert.match(error.message, words)
    const before = at.fake.seen.requests.length
    assert.equal((await at.plan.change({ [name]: true }))[name], true)
    assert.equal(at.plan.admits(), true)
    await at.ask({})
    assert.equal(at.fake.seen.requests.length, before + 1)
    await at.plan.change({ [name]: false })
  }
  await at.plan.change({ background: true })
  who = { kind: 'background', remote: true }
  assert.match((await refused(at, at.ask({}))).message, /其他设备/, 'both must be allowed')
})

test('settings: the four switches, kept in a file with nothing secret', async t => {
  const at = await setup(t)
  assert.equal(existsSync(at.file), false)
  await at.plan.change({ others: 1, models: [], nonsense: true })
  assert.equal(existsSync(at.file), false, 'nothing of it is a switch')
  await at.plan.change({ noticed: true, scripts: true })
  await at.plan.refreshModels()
  assert.equal(at.changes, 2)
  const saved = await readFile(at.file, 'utf8')
  assert.doesNotMatch(saved, /access-token/)
  const again = createChatgptPlan({ file: at.file, login: at.login, endpoints: at.fake.endpoints, fetchText })
  t.after(() => again.close())
  assert.deepEqual(again.settings(), { background: false, others: false, scripts: true, noticed: true })
  assert.deepEqual(again.providers(), at.plan.providers())
  await writeFile(at.file, '{"models": 5, "others": "yes"')
  const damaged = createChatgptPlan({ file: at.file, login: at.login, endpoints: at.fake.endpoints, fetchText })
  t.after(() => damaged.close())
  assert.deepEqual([damaged.settings().others, damaged.providers()], [false, []])
})

test('models: the listed ones, their context told; a failure leaves the list there is', async t => {
  const at = await setup(t)
  assert.deepEqual(at.plan.providers(), [])
  await at.plan.refreshModels()
  const [provider] = at.plan.providers()
  assert.deepEqual([provider.id, provider.api, provider.name], ['chatgpt-plan', 'chatgpt-plan', 'ChatGPT 会员'])
  assert.deepEqual(provider.models, [{ id: 'gpt-6.3-astra', label: 'GPT-6.3-Astra' }, { id: SOL, label: 'GPT-6.2-Sol' }])
  assert.deepEqual(at.learned, { 'chatgpt-plan/gpt-6.3-astra': 272000, [`chatgpt-plan/${SOL}`]: 500000 })
  at.fake.mode = 'models_down'
  assert.equal((await refused(at, at.plan.refreshModels())).providerStatus, 503)
  at.fake.mode = 'models_401'
  assert.equal((await refused(at, at.plan.refreshModels())).providerStatus, 401)
  assert.equal(at.forced, 1)
  at.fake.mode = ''
  at.renewed = 'access-token-second'
  at.fake.valid = { access: 'access-token-second' }
  await at.plan.refreshModels()
  assert.equal(at.plan.providers()[0].models.length, 2)
  for (const state of ['out', 'waiting', 'no-plan', 'expired']) {
    at.view = { state }
    assert.deepEqual(at.plan.providers(), [], state)
  }
  const offline = await setup(t, { fetchText: async (url, { headers }) => { throw new Error(`fetch failed ${headers.authorization}`) } })
  assert.match((await refused(offline, offline.plan.refreshModels())).message, /连不上 ChatGPT/)
})

test('what comes is handed on in the context of its own request, and a caller that fails ends only its request', async t => {
  const at = await setup(t)
  const context = new AsyncLocalStorage()
  const seen = new Set()
  await context.run('first', () => at.ask({}))
  await context.run('second', () => at.ask({ onDelta: () => seen.add(context.getStore()) }))
  assert.deepEqual([...seen], ['second'])
  const error = await refused(at, at.ask({ onDelta() { throw httpError(418, '界面出错') } }))
  assert.equal(error.status, 418)
  assert.ok((await at.ask({})).text)
})

test('with the real sign-in: a token gone bad is renewed, and signing out closes the connection', async t => {
  const fake = await startFakeChatgpt({ words: 1 })
  const login = createChatgptLogin({ file: path.join(root, `${++files}`, 'chatgpt-login.json'), endpoints: fake.endpoints, fetchText })
  const plan = createChatgptPlan({ file: path.join(root, `${files}`, 'chatgpt-plan.json'), login, endpoints: fake.endpoints, fetchText })
  t.after(async () => {
    plan.close()
    login.close()
    await fake.close()
  })
  const ask = () => plan.complete({ id: 'chatgpt-plan', api: 'chatgpt-plan' }, SOL, { messages: [user('在吗')] })
  await assert.rejects(ask(), { status: 401, code: 'signed_out' })
  const ready = new Promise(resolve => login.onChange(resolve))
  await fetch((await login.begin()).url)
  await ready
  fake.valid = { ...fake.valid, access: 'revoked-elsewhere' }
  assert.ok((await ask()).text)
  assert.equal(fake.sockets.size, 1)
  await login.signOut()
  await until(() => fake.sockets.size === 0, 'the connection to close')
  await assert.rejects(ask(), { status: 401, code: 'signed_out' })
})

test('through the app\'s proxy: the tunnel is asked for, and a proxy that fails is named', async t => {
  const seen = []
  const proxy = net.createServer(socket => {
    socket.on('error', () => {})
    socket.once('data', chunk => {
      seen.push(chunk.toString('latin1').split('\r\n')[0])
      socket.end('HTTP/1.1 502 Bad Gateway\r\n\r\n')
    })
  })
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => proxy.close())
  const address = `http://127.0.0.1:${proxy.address().port}`
  const at = await setup(t, { proxy: () => address })
  at.fake.endpoints.socket = 'wss://openai.test/v1/responses'
  const error = await refused(at, at.ask({}))
  assert.deepEqual(seen, ['CONNECT openai.test:443 HTTP/1.1', 'CONNECT openai.test:443 HTTP/1.1'])
  assert.match(error.message, /网络代理/)
})

test('through the app\'s proxy: a reply comes all the way', async t => {
  const seen = []
  const at = await setup(t)
  const target = new URL(at.fake.origin)
  // A name only the proxy knows: agentFor sends nothing on this computer through a proxy.
  const proxy = http.createServer()
  proxy.on('upgrade', (req, socket) => {
    seen.push(req.url)
    const lines = [`GET /v1/responses HTTP/1.1`]
    for (let i = 0; i < req.rawHeaders.length; i += 2) if (!/^proxy-/i.test(req.rawHeaders[i])) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`)
    const through = net.connect(Number(target.port), target.hostname, () => through.write(`${lines.join('\r\n')}\r\n\r\n`))
    through.on('error', () => {})
    socket.on('error', () => {})
    through.pipe(socket).pipe(through)
  })
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
  t.after(() => proxy.close())
  at.fake.endpoints.socket = 'ws://openai.test/v1/responses'
  assert.ok((await at.ask({}, {}, { proxy: `http://127.0.0.1:${proxy.address().port}` })).text)
  assert.deepEqual(seen, ['http://openai.test/v1/responses'])
})

test('in a turn: what was written stays when the connection breaks, goes silent or is stopped, as with any provider', async t => {
  const fake = await startFakeChatgpt({ words: 5 })
  const app = createApp({ dataRoot: path.join(root, `app-${++files}`), proxy: 'off', edition: 'release', chatgpt: { endpoints: fake.endpoints } })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await fake.close()
  })
  const send = (where, method = 'GET', body) => fetch(`http://127.0.0.1:${server.address().port}${where}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) })
  const call = async (...args) => (await send(...args)).json()
  await fetch((await call('/api/chatgpt/login', 'POST', {})).url)
  for (let i = 0; !(await call('/api/chatgpt')).models.length; i++) assert.ok(i < 200 && (await pause(10), true), 'signed in')
  await app.store.saveSettings({ subscription: 'off', model: `chatgpt-plan/${SOL}` })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '你好' } })
  await app.store.saveCard(card)
  const turn = async (mode, stop = false) => {
    fake.mode = mode
    const chat = await call('/api/chats', 'POST', { cardId: card.id })
    const res = await send(`/api/chats/${chat.id}/turn`, 'POST', { parentId: 'root', input: '走吧' })
    let all = ''
    let stopped = false
    for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
      all += chunk
      if (!stop || stopped || !all.includes('"type":"delta"')) continue
      stopped = true
      await call(`/api/chats/${chat.id}/stop`, 'POST', {})
    }
    const events = all.split('\n\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
    return { done: events.find(event => event.type === 'done'), error: events.find(event => event.type === 'error') }
  }
  const broken = await turn('die_midway')
  assert.deepEqual([broken.done.chat.path.at(-1).truncated, broken.done.cut.stopped, broken.error], ['broken', false, undefined])
  assert.match(broken.done.chat.path.at(-1).text, /^收到 \d+ 条/)
  assert.match(broken.done.cut.message, /写到中途，连接断开了/)
  const stopped = await turn('stall', true)
  assert.deepEqual([stopped.done.chat.path.at(-1).truncated, stopped.done.cut], ['stopped', { stopped: true, message: '' }])
  const nothing = await turn('limit')
  assert.equal(nothing.done, undefined)
  assert.match(nothing.error.message, /用量到上限了/)
  fake.error = [400, 'context_length_exceeded', 'too long']
  const full = await turn('error')
  assert.equal(full.error.contextFull, true)
  fake.error = [400, 'content_policy_violation', 'no']
  const filtered = await turn('error')
  assert.match(filtered.error.message, /安全过滤拦下了/)
  const whole = await turn('')
  assert.equal(whole.done.cut, undefined)
  assert.equal(whole.done.chat.path.at(-1).truncated, undefined)
})

/** A server that answers the handshake as `answer(key)` says, then does `then(socket)`. */
async function rawServer(t, answer, then = () => {}) {
  const server = net.createServer(socket => {
    socket.on('error', () => {})
    socket.once('data', chunk => {
      const key = /sec-websocket-key: (.+)\r\n/i.exec(chunk.toString('latin1'))[1]
      socket.write(answer(key))
      then(socket)
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return `ws://127.0.0.1:${server.address().port}/`
}
const accepted = key => `HTTP/1.1 101 Switching Protocols\r\nupgrade: websocket\r\nconnection: Upgrade\r\nsec-websocket-accept: ${crypto.createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')}\r\n\r\n`

test('socket: a handshake that does not add up is no connection', async t => {
  const wrong = await rawServer(t, () => accepted('another key'))
  await assert.rejects(openSocket(wrong, { timeout: 2000, onMessage() {}, onClose() {} }), /bad handshake/)
  const silent = await rawServer(t, () => '')
  await assert.rejects(openSocket(silent, { timeout: 50, onMessage() {}, onClose() {} }), { code: 'ETIMEDOUT' })
  const stop = new AbortController()
  const opening = openSocket(silent, { timeout: 5000, signal: stop.signal, onMessage() {}, onClose() {} })
  setTimeout(() => stop.abort(), 20)
  await assert.rejects(opening, { name: 'AbortError' })
})

test('socket: frames that come with the handshake, in single bytes, and long ones', async t => {
  const long = '雨'.repeat(30_000)
  const address = await rawServer(t, accepted, async socket => {
    socket.write(frame('早'))
    for (const byte of frame('一个字节一个字节来')) {
      socket.write(Buffer.from([byte]))
      await pause(1)
    }
    socket.write(Buffer.concat([frame(long), frame('x'.repeat(300)), frame(Buffer.from([0x03, 0xe9]), { opcode: 8 })]))
  })
  const got = []
  const error = await new Promise((resolve, reject) => openSocket(address, { timeout: 2000, onMessage: text => got.push(text), onClose: resolve }).catch(reject))
  assert.deepEqual(got, ['早', '一个字节一个字节来', long, 'x'.repeat(300)])
  assert.match(error.message, /1001/)
})

test('socket: what no server may send ends the connection, once', async t => {
  const huge = Buffer.alloc(10)
  huge[0] = 0x81
  huge[1] = 127
  huge.writeBigUInt64BE(BigInt(MESSAGE_MOST + 1), 2)
  const half = Buffer.alloc(MESSAGE_MOST / 2 + 1, 97)
  for (const [bytes, words] of [
    [Buffer.from([0xc1, 0x01, 0x61]), /bad frame/],
    [Buffer.from([0x81, 0x81, 1, 2, 3, 4, 5]), /bad frame/],
    [frame('x', { opcode: 0 }), /bad frame/],
    [Buffer.concat([frame('a', { fin: false }), frame('b')]), /bad frame/],
    [frame('x', { opcode: 3 }), /bad frame/],
    [huge, /too large/],
    [Buffer.concat([frame(half, { fin: false }), frame(half, { opcode: 0 })]), /too large/],
  ]) {
    const address = await rawServer(t, accepted, socket => socket.write(bytes))
    const closed = []
    await openSocket(address, { timeout: 5000, onMessage: () => assert.fail('no message'), onClose: error => closed.push(error) })
    await until(() => closed.length, 'the end')
    await pause(20)
    assert.equal(closed.length, 1)
    assert.match(closed[0].message, words)
  }
})

test('close(): what is under way fails, and the process can end', async t => {
  const at = await setup(t)
  at.fake.mode = 'silent'
  const under = at.ask({})
  await until(() => at.fake.seen.requests.length === 1, 'the request')
  at.plan.close()
  assert.equal((await refused(at, under)).status, 502)
  assert.equal((await refused(at, at.ask({}))).status, 503)
  assert.equal(at.listeners.size, 0)

  at.fake.mode = ''
  const code = `
    import { createChatgptPlan } from ${JSON.stringify(new URL('../server/chatgpt/plan.mjs', import.meta.url).href)}
    const plan = createChatgptPlan({ file: 'none.json', endpoints: { socket: process.argv[1] }, login: { view: () => ({ state: 'ready' }), bearer: async () => 'access-token-first', onChange: () => () => {} } })
    const { text } = await plan.complete({ api: 'chatgpt-plan' }, 'm', { messages: [{ role: 'user', content: 'x' }] })
    plan.close()
    console.log(text)`
  const child = spawn(process.execPath, ['--input-type=module', '-e', code, at.fake.endpoints.socket], { cwd: root })
  let out = ''
  child.stdout.on('data', chunk => { out += chunk })
  child.stderr.on('data', chunk => { out += chunk })
  const late = setTimeout(() => child.kill(), 15_000)
  const [exit] = await new Promise(resolve => child.on('close', (...how) => resolve(how)))
  clearTimeout(late)
  assert.equal(exit, 0, out)
  assert.match(out, /收到 1 条/)
})
