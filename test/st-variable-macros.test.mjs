// SillyTavern's variable macros ({{setvar}}, {{getglobalvar}}, {{incglobalvar}}…) in worldbook entries and presets: the
// chat's and the app's variables read and written as SillyTavern does, the rules 修好这轮变量 hands a helper model read
// with them, and a book mounted after the chat began starting its own variables.
import { before, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, createChat, forkChat, mountedInitWrites } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { expandMacros, renderPresetPrefix, renderPresetTailParts } from '../server/presets.mjs'
import { renderEntry, replaceMacros } from '../server/prompt.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { applyWrites } from '../server/state.mjs'
import { initTemplates, templateSession } from '../server/template.mjs'
import { createStore } from '../server/store.mjs'
import { isDynamic, normalizeBook } from '../server/worldbook.mjs'
import { hasWriteMacros, objectVariables, replaceVariableMacros, writeVariableMacros } from '../web/shared/vars.js'
import { testSubscription } from './support/subscription.mjs'

before(() => initTemplates())

test('writeVariableMacros: in the order written, the innermost first, as SillyTavern runs them', () => {
  const stores = { local: { 次数: 2, 列表: '["甲"]' }, global: { 难度: '困难' } }
  const vars = objectVariables(stores, { 好感: 7 })
  const out = writeVariableMacros('{{getvar::次数}}{{incvar::次数}}/{{getvar::次数}}|{{setglobalvar::标记::{{getglobalvar::难度}}}}{{getglobalvar::标记}}|{{addvar::次数::5}}{{getvar::次数}}|{{addvar::名字::阿}}{{addvar::名字::青}}{{getvar::名字}}|{{addvar::列表::乙}}{{getvar::列表}}|{{decglobalvar::轮}}|{{hasvar::名字}}{{varexists::无}}{{hasglobalvar::难度}}|{{deletevar::名字}}{{hasvar::名字}}|{{getvar::stat_data.好感}}', vars)
  assert.equal(out, '23/3|困难|8|阿青|["甲","乙"]|-1|truefalsetrue|false|7')
  assert.deepEqual(stores, { local: { 次数: 8, 列表: '["甲","乙"]' }, global: { 难度: '困难', 标记: '困难', 轮: -1 } })
  // A text that writes nothing is left to replaceVariableMacros.
  assert.equal(writeVariableMacros('{{getvar::次数}}', vars), '{{getvar::次数}}')
  assert.equal(hasWriteMacros('{{flushglobalvar::x}}'), true)
  assert.equal(hasWriteMacros('{{getglobalvar::x}} {{get_global_variable::y}}'), false)
})

test('{{getglobalvar}} reads the app’s variables only', () => {
  const text = '{{getglobalvar::难度}}/{{getglobalvar::好感}}/{{getvar::stat_data.好感}}'
  assert.equal(replaceVariableMacros(text, { 好感: 3 }, { local: {}, global: { 难度: '困难' } }), '困难//3')
})

test('an entry with SillyTavern’s variable macros is rendered each turn, its writes the turn’s', () => {
  const entry = (content, uid = 1) => ({ uid, comment: '计数', content, keys: [], constant: true, enabled: true, position: 0, order: 1 })
  assert.equal(isDynamic(entry('难度：{{getglobalvar::难度}}')), true)
  assert.equal(isDynamic(entry('{{incglobalvar::来访}}')), true)
  assert.equal(isDynamic(entry('{{setvar::x::1}}')), true)
  assert.equal(isDynamic(entry('只有 {{char}}')), false)
  const session = templateSession({ state: { 好感: 1 }, local: { 见面: 1 }, global: { 来访: '4' }, names: { char: '阿青', user: '你' } })
  try {
    const first = renderEntry(entry('{{addglobalvar::来访::1}}第 {{getglobalvar::来访}} 次，{{setvar::见面::{{getglobalvar::来访}}}}见面 {{getvar::见面}}'), { state: { 好感: 1 }, names: { char: '阿青', user: '你' }, session })
    assert.equal(first.text, '第 5 次，见面 5')
    // {{incvar}} writes out the new value, as in SillyTavern.
    assert.equal(renderEntry(entry('{{incglobalvar::来访}}'), { state: {}, names: { char: '阿青', user: '你' }, session }).text, '6')
    // A template after it reads what the macros wrote.
    assert.equal(session.render('<%= getvar("来访", { scope: "global" }) %>/<%= getvar("见面", { scope: "local" }) %>').text, '6/5')
    const writes = session.writes()
    assert.deepEqual(applyWrites({ 来访: '4' }, writes.global), { 来访: 6 })
    assert.deepEqual(applyWrites({ 见面: 1 }, writes.local), { 见面: '5' })
  } finally {
    session.dispose()
  }
})

test('a preset’s {{getglobalvar}} reads the app’s variables and its {{setglobalvar}} writes them', () => {
  const preset = {
    prompts: [
      { id: 'main', enabled: true, role: 'system', content: '难度={{getglobalvar::难度}}{{setglobalvar::开局::是}}；局部={{getvar::开局}}' },
      { id: 'chatHistory', enabled: true, marker: true },
      { id: 'jailbreak', enabled: true, role: 'system', content: '{{addglobalvar::轮数::1}}第{{getglobalvar::轮数}}轮，难度{{getglobalvar::难度}}' },
    ],
    formats: { wi: '{0}', personality: '{{personality}}', scenario: '{{scenario}}', exampleChat: '' },
  }
  const card = { description: '', personality: '', scenario: '', mesExample: '', systemPrompt: '', postHistoryInstructions: '' }
  const names = { char: '阿青', user: '你' }
  const globals = { 难度: '困难', 轮数: 2 }
  const prefix = renderPresetPrefix(preset, { card, persona: { description: '' }, names, globals })
  assert.equal(prefix.text, '难度=困难；局部=')
  assert.deepEqual(globals, { 难度: '困难', 轮数: 2, 开局: '是' })
  // A post-history paragraph that reads the app's variables goes with each turn, as they may change between turns.
  assert.equal(prefix.rules, '')
  const changes = []
  const tail = renderPresetTailParts(preset, { card, persona: { description: '' }, names, vars: prefix.vars, globals: { 难度: '简单', 轮数: 2 }, onGlobalMacro: (...args) => changes.push(args) })
  assert.deepEqual(changes, [['轮数', { before: 2, amount: 1 }]])
  assert.equal(tail.text, '第3轮，难度简单')
  assert.deepEqual(tail.globals, { 难度: '简单', 轮数: 3 })
})

test('mountedInitWrites: a book none of whose variables the chat has starts them; one it has some of does not', () => {
  const book = (id, content) => ({ id, entries: [{ uid: 0, comment: '[InitVar]', content, keys: [], constant: true, enabled: false, initvar: true }] })
  const names = { char: '阿青', user: '你' }
  const books = [book('card-1', '好感: 10\n金钱: 5'), book('weather', '天气: 晴\n气温: 20'), book('half', '金钱: 1\n声望: 0')]
  assert.deepEqual(applyWrites({ 好感: 12 }, mountedInitWrites(books, { 好感: 12 }, names)), { 好感: 12, 天气: '晴', 气温: 20, 金钱: 1, 声望: 0 })
  assert.deepEqual(mountedInitWrites(books, { 好感: 12, 金钱: 9, 天气: '雨' }, names), [])
})

// ─── Through a turn ──────────────────────────────────────────────────────

const block = ops => `<UpdateVariable>\n<JSONPatch>${JSON.stringify(ops)}</JSONPatch>\n</UpdateVariable>`
const KEY = 'sk-test-1234567890abcd'

async function setup(t, { ledger = null, onSaveWarning = null, onRequest = null } = {}) {
  const requests = []
  const replies = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const json = JSON.parse(body)
    requests.push(JSON.stringify(json.messages))
    if (onRequest && await onRequest(requests.length, res)) return
    const text = replies.shift() ?? `好的。\n${block([{ op: 'replace', path: '/好感', value: 13 }])}`
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ model: json.model, choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\n`)
    res.write(`data: ${JSON.stringify({ model: json.model, choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-st-vars-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({
    spec: 'chara_card_v2', spec_version: '2.0',
    data: {
      name: '阿青', description: '茶馆老板娘。', first_mes: '坐吧。',
      character_book: { entries: [
        { id: 0, comment: '[InitVar]初始变量', content: '好感: 10\n金钱: 50', keys: [], constant: true, enabled: false },
        { id: 1, comment: '[mvu_update]变量更新规则', content: '每次回复结尾输出 <UpdateVariable><JSONPatch>…</JSONPatch></UpdateVariable>。\n本周目难度：{{getglobalvar::难度}}，好感每轮最多 +{{getglobalvar::好感步长}}。', keys: [], constant: true, enabled: true, position: 4 },
        { id: 2, comment: '全局计数', content: '{{setglobalvar::上次游玩::雨夜茶馆}}{{addglobalvar::来访次数::1}}这是第 {{getglobalvar::来访次数}} 次来到茶馆。{{setvar::本局::有}}', keys: [], constant: true, enabled: true },
      ] },
    },
  })
  await store.saveCard(card)
  const weather = normalizeBook({ name: '天气系统', entries: {
    0: { uid: 0, comment: '[InitVar]天气', content: '天气: 晴\n气温: 20', key: [], constant: true, disable: true, order: 0, position: 0 },
    1: { uid: 1, comment: '[mvu_update]天气规则', content: '每轮在 JSONPatch 里维护 /天气 和 /气温。', key: [], constant: true, disable: false, order: 95, position: 4 },
  } }, '天气系统', { standalone: true })
  await store.saveBook(weather)
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: KEY, models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off', autoFillUpdate: false, globalVars: { 难度: '困难', 好感步长: '3', 来访次数: '4' } })
  const engine = createEngine(store, { proxy: null }, ledger, { onSaveWarning, subscription: testSubscription(store, root, () => { throw new Error('no SDK here') }) })
  const chat = await createChat(store, card.id)
  const turn = async input => {
    const tip = activePath(await store.getChat(chat.id)).at(-1)
    return (await engine.runTurn(chat.id, { parentId: tip.id, input }, () => {})).chat
  }
  return { requests, replies, store, engine, chat, turn, provider, weather }
}

test('a turn: the worldbook’s macros are filled in, what they write is kept, the rules read the app’s variables', async t => {
  const { requests, store, chat, turn } = await setup(t)
  assert.doesNotMatch((await store.getChat(chat.id)).systemPrompt, /globalvar/, 'not frozen in the prefix as written')
  const after = await turn('要一杯热茶')
  const sent = requests.at(-1)
  assert.doesNotMatch(sent, /\{\{\w*var::/, 'no macro reaches the model')
  assert.match(sent, /本周目难度：困难，好感每轮最多 \+3/)
  assert.match(sent, /这是第 5 次来到茶馆/)
  const settings = await store.getSettings()
  assert.equal(settings.globalVars.来访次数, 5)
  assert.equal(settings.globalVars.上次游玩, '雨夜茶馆')
  assert.equal(after.frameVars.本局, '有')
  await turn('再来一杯')
  assert.match(requests.at(-1), /这是第 6 次来到茶馆/, 'each turn runs them once')
  assert.equal((await store.getSettings()).globalVars.来访次数, 6)
})

test('a book mounted after the chat began starts its variables; 修好 by a helper model reads the rules with the app’s variables', async t => {
  const { requests, replies, store, engine, chat, turn, provider, weather } = await setup(t)
  await turn('要一杯热茶')
  await store.updateSettings(() => ({ globalBookIds: [weather.id] }))
  replies.push(`雨下大了。\n${block([{ op: 'replace', path: '/天气', value: '雨' }, { op: 'delta', path: '/气温', value: -5 }])}`)
  const tip = activePath(await turn('看看窗外')).at(-1)
  assert.equal(tip.state.天气, '雨')
  assert.equal(tip.state.气温, 15, 'the change lands on the book’s starting value, not on nothing')
  assert.match(requests.at(-1), /气温/, 'the model is shown the variables with the new ones')
  // The reply as a subscription wrote it: its context cannot be borrowed, the helper model gets the rules.
  const saved = await store.getChat(chat.id)
  saved.nodes[tip.id].api = false
  await store.saveChat(saved)
  await store.updateSettings(() => ({ model: 'sonnet', media: { helperModel: `${provider.id}/m1` } }))
  replies.push(block([{ op: 'replace', path: '/天气', value: '雨' }, { op: 'replace', path: '/气温', value: 14 }]))
  const fixed = await engine.fixUpdate(chat.id, tip.id)
  const asked = requests.at(-1)
  assert.match(asked, /<变量规则>/)
  assert.match(asked, /本周目难度：困难/)
  assert.match(asked, /\\"天气\\": \\"晴\\"/, 'the variables before the turn hold the book’s')
  assert.equal(fixed.nodes[tip.id].state.气温, 14)
  assert.equal((await store.getSettings()).globalVars.来访次数, 6, 'reading the rules for the fix writes nothing')
})

// Only a reply that reached disk can carry a partial-success warning. Exercise
// the same global counter as the ordinary macro tests, without touching user data.
test('a failed chat write does not apply the turn’s global variables', async t => {
  const { chat, engine, store } = await setup(t)
  const before = activePath(chat)
  store.saveChat = async () => { throw new Error('simulated chat write failure') }
  await assert.rejects(engine.runTurn(chat.id, { parentId: before.at(-1).id, input: 'hello' }, () => {}))
  assert.equal(activePath(await store.getChat(chat.id)).length, before.length)
  assert.equal((await store.getSettings()).globalVars.来访次数, '4')
})

test('a failed settings write is reported without losing the reply or repeating the request', async t => {
  const { chat, engine, store, requests } = await setup(t)
  const before = activePath(chat)
  const error = Object.assign(new Error('private-synthetic-path'), { code: 'ENOSPC' })
  store.updateSettings = async () => { throw error }
  const result = await engine.runTurn(chat.id, { parentId: before.at(-1).id, input: 'hello' }, () => {})
  const saved = activePath(await store.getChat(chat.id))
  assert.equal(saved.length, before.length + 2)
  assert.equal(saved.at(-1).id, result.nodeId)
  assert.equal((await store.getSettings()).globalVars.来访次数, '4')
  assert.equal(requests.length, 1)
  assert.deepEqual(result.warnings, [{ code: 'GLOBAL_WRITE_FAILED', stage: 'settings', turnId: result.nodeId, retryable: false }])
  // Reopening the saved chat is not permission to reapply a failed change.
  const reopened = createStore(store.dirs.root)
  await reopened.init()
  assert.equal(activePath(await reopened.getChat(chat.id)).at(-1).globalWriteFailed, true)
  assert.equal((await reopened.getSettings()).globalVars.来访次数, '4')
  assert.equal(requests.length, 1)
})

test('a usage ledger failure is not a failed variable write', async t => {
  let calls = 0
  const ledger = { async recordTurn() { calls++; throw new Error('ledger write failed') } }
  const { chat, engine, store } = await setup(t, { ledger })
  const result = await engine.runTurn(chat.id, { parentId: activePath(chat).at(-1).id, input: 'hello' }, () => {})
  assert.equal(calls, 1)
  assert.equal(result.warnings, undefined)
  assert.equal((await store.getSettings()).globalVars.来访次数, 5)
})

test('if the marker and diagnostics also fail, the saved reply still comes back with a safe warning', async t => {
  const events = []
  const { chat, engine, store, requests } = await setup(t, { onSaveWarning: warning => {
    events.push(warning)
    throw new Error('log unavailable')
  } })
  const save = store.saveChat.bind(store)
  let saved = false
  store.saveChat = async (...args) => {
    if (saved) throw new Error('disk full')
    const result = await save(...args)
    saved = true
    return result
  }
  store.updateSettings = async () => { throw Object.assign(new Error('private-synthetic-path'), { code: 'ENOSPC' }) }
  const result = await engine.runTurn(chat.id, { parentId: activePath(chat).at(-1).id, input: 'hello' }, () => {})
  assert.equal(activePath(await store.getChat(chat.id)).at(-1).id, result.nodeId)
  assert.equal(requests.length, 1)
  assert.equal(result.warnings[0].code, 'GLOBAL_WRITE_FAILED')
  assert.deepEqual(events, [{ ...result.warnings[0], reason: 'ENOSPC' }])
})

test('two chats can write +1 over the same snapshot without losing one of the visits', async t => {
  let release
  const gate = new Promise(done => { release = done })
  let timedOut = false
  const { chat, engine, store, requests } = await setup(t, { onRequest: async count => {
    if (count === 2) release()
    await gate
  } })
  const run = next => engine.runTurn(next.id, { parentId: activePath(next).at(-1).id, input: 'hello' }, () => {})
  const other = await createChat(store, chat.cardId)
  const timer = setTimeout(() => { timedOut = true; release() }, 15000)
  try {
    const results = await Promise.all([run(chat), run(other)])
    assert.ok(results.every(result => !result.warnings))
    assert.equal(timedOut, false, 'both requests must reach the provider before either finishes')
  } finally {
    clearTimeout(timer)
  }
  assert.equal(requests.length, 2)
  for (const text of requests) assert.match(text, /这是第 5 次来到茶馆/)
  const parallel = (await store.getSettings()).globalVars.来访次数
  await store.updateSettings(current => ({ globalVars: { ...current.globalVars, 来访次数: '4' } }))
  await run(await createChat(store, chat.cardId))
  await run(await createChat(store, chat.cardId))
  assert.equal((await store.getSettings()).globalVars.来访次数, 6, 'serial control')
  assert.equal(parallel, 6, 'concurrent increments')
})

test('serial macro semantics: numeric strings, missing values, nesting, concatenation and scopes', () => {
  const stores = { local: { score: 10 }, global: { score: '4', bag: [], items: '["A"]', tag: 'level', nested: { n: 1 }, empty: '', gone: 3 } }
  const vars = objectVariables(stores)
  writeVariableMacros('{{incvar::score}}{{addglobalvar::score::-2}}{{incglobalvar::empty}}{{decglobalvar::missing}}{{addglobalvar::bag::X}}{{addglobalvar::items::B}}{{addglobalvar::tag::2}}{{incglobalvar::nested.n}}{{deleteglobalvar::gone}}', vars)
  assert.deepEqual(stores.local, { score:11 })
  assert.deepEqual(stores.global, { score:2, empty:1, missing:-1, bag:['X'], items:'["A","B"]', tag:'level2', nested:{ n:2 } })
  writeVariableMacros('{{setglobalvar::score::20}}{{incglobalvar::score}}', vars)
  assert.equal(stores.global.score, 21)
})

test('a template records only explicit global macro arithmetic, with writes visible inside the prompt', () => {
  const events = []
  const session = templateSession({ global: { n:'4', label:'A', items:[1,2] }, onGlobalMacro:(...args) => events.push(args) })
  try {
    assert.equal(session.variableMacros('{{incglobalvar::n}}/{{decglobalvar::n}}/{{getglobalvar::n}}'), '5/4/4')
    session.variableMacros('{{incvar::n}}{{addglobalvar::label::2}}{{setglobalvar::n::4}}{{deleteglobalvar::label}}')
    assert.deepEqual(events, [['n', { before:'4', amount:1 }], ['n', { before:5, amount:-1 }], ['label', undefined], ['n', undefined], ['label', undefined]])
  } finally {
    session.dispose()
  }
})

test('cancelling before any text leaves the global counter alone; a saved partial counts once', { timeout: 20000 }, async t => {
  let stop
  const { store, chat, engine, requests } = await setup(t, { onRequest: async (n, res) => {
    if (n === 1) {
      stop()
      res.end()
    } else {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: ' + JSON.stringify({ choices: [{ delta:{ content:'partial' } }] }) + '\n\n')
      res.end('data: ' + JSON.stringify({ error: { message:'interrupted' } }) + '\n\n')
    }
    return true
  } })
  stop = () => engine.stop(chat.id)
  const run = () => engine.runTurn(chat.id, { parentId:activePath(chat).at(-1).id, input:'hello' }, () => {}, {keepCut:true})
  await assert.rejects(run(), { status:499 })
  assert.equal((await store.getSettings()).globalVars.来访次数, '4')
  const kept = await run()
  assert.ok(kept.cut)
  assert.equal((await store.getSettings()).globalVars.来访次数, 5)
  assert.equal(requests.length, 2)
})

test('regenerating and opening a fork do not replay prompt increments; a new turn on it does', async t => {
  const { store, chat, engine, turn, requests } = await setup(t)
  const first = await turn('hello')
  const user = activePath(first).at(-2)
  const again = await engine.runTurn(chat.id, { userNodeId: user.id }, () => {})
  const fork = forkChat(again.chat, again.nodeId)
  await store.saveChat(fork)
  assert.equal((await store.getSettings()).globalVars.来访次数, 5)
  await engine.runTurn(fork.id, { parentId:again.nodeId, input:'again' }, () => {})
  assert.equal((await store.getSettings()).globalVars.来访次数, 6)
  assert.equal(requests.length, 3)
})

test('an intervening type change never resurrects a number over a new value', async t => {
  let change
  const { store, chat, engine, requests } = await setup(t, { onRequest: async () => { await change() } })
  change = () => store.updateSettings(() => ({ globalVars:{ 来访次数:'paused', other:12 } }))
  const result = await engine.runTurn(chat.id, { parentId:activePath(chat).at(-1).id, input:'hello' }, () => {})
  assert.equal(result.warnings[0].code, 'GLOBAL_WRITE_FAILED')
  // The counter stays what the other chat made it; the turn's own plain write (not a counter) is saved all the same.
  assert.deepEqual((await store.getSettings()).globalVars, { 来访次数:'paused', other:12, 上次游玩:'雨夜茶馆' })
  assert.equal(requests.length, 1)
})

test('commit re-reads under the chat lock; written precedes saving, and a regeneration keeps the original writers', async t => {
  const events = []
  const writers = Array.from({ length: 12 }, (_, i) => 'plugin:p' + i)
  const { store, chat, engine } = await setup(t, {
    ledger: { recordTurn: async () => { events.push('usage') } },
    onRequest: async count => {
      if (count !== 1) return
      // Another actor edits unrelated chat state while the model is answering.
      const fresh = await store.getChat(chat.id)
      fresh.frameVars = { ...fresh.frameVars, concurrent: 'preserve' }
      await store.saveChat(fresh)
    },
  })
  const { withChat, getChat, saveChat, updateSettings } = store
  let inside = false
  store.withChat = (id, work) => withChat.call(store, id, async () => {
    inside = true
    try { return await work() } finally { inside = false }
  })
  store.getChat = (...args) => {
    if (inside) events.push('read')
    return getChat.apply(store, args)
  }
  store.saveChat = (...args) => {
    if (inside) events.push('chat')
    return saveChat.apply(store, args)
  }
  store.updateSettings = (change, options) => {
    if (options?.globalTurnId) events.push('globals')
    return updateSettings.call(store, change, options)
  }
  const emit = event => events.push(event.type)
  const result = await engine.runTurn(chat.id, {
    parentId: activePath(chat).at(-1).id, input: '第一版', by: [null, writers[0], ...writers],
  }, emit)
  assert.deepEqual(events, ['start', 'delta', 'written', 'read', 'chat', 'globals', 'usage'])
  const saved = await store.getChat(chat.id)
  assert.equal(saved.frameVars.concurrent, 'preserve')
  assert.equal(saved.frameVars.本局, '有')
  const user = activePath(saved).at(-2)
  assert.deepEqual(user.pluginEdits, writers.slice(0, 11))
  assert.equal(activePath(saved).at(-1).id, result.nodeId)
  events.length = 0
  const other = await engine.runTurn(chat.id, { userNodeId: user.id }, emit)
  assert.deepEqual(events, ['start', 'delta', 'written', 'read', 'chat', 'usage'])
  assert.notEqual(other.nodeId, result.nodeId)
  assert.equal(other.chat.nodes[result.nodeId].parent, user.id)
  assert.equal(other.chat.nodes[other.nodeId].parent, user.id)
  assert.deepEqual(other.chat.nodes[user.id].pluginEdits, writers.slice(0, 11))
  assert.equal((await store.getSettings()).globalVars.来访次数, 5)
})

test('{{getvar}} reads the same with or without a writing macro beside it, and a name with a dot is one name or a path', () => {
  const names = { char: '阿青', user: '你' }
  const entry = content => ({ uid: 1, comment: '', content, keys: [], constant: true, enabled: true, position: 0, order: 1 })
  const session = templateSession({ state: { 好感: 7 }, local: { 'a.b': '整名', 甲: { 乙: '路径' } }, global: { '难度.战斗': '高' }, names })
  try {
    const of = content => renderEntry(entry(content), { state: { 好感: 7 }, names, session }).text
    const reads = '[{{getvar::好感}}][{{getvar::stat_data.好感}}][{{getvar::a.b}}][{{getvar::甲.乙}}][{{getglobalvar::难度.战斗}}]'
    assert.equal(of(reads), '[][7][整名][路径][高]')
    assert.equal(of(`{{setvar::x::1}}${reads}`), '[][7][整名][路径][高]')
    assert.equal(of('{{setvar::a.b::改}}{{getvar::a.b}}'), '改')
    assert.equal(of('{{getvar::a.b}}'), '改')
  } finally {
    session.dispose()
  }
  const ctx = { names, vars: { 甲: { 乙: '路径' } }, globals: {} }
  assert.equal(expandMacros('{{getvar::甲.乙}}|{{setvar::a.b::1}}{{getvar::a.b}}', ctx), '路径|1')
  assert.deepEqual(ctx.vars, { 甲: { 乙: '路径' }, 'a.b': '1' }, 'a preset writes the name as it is, as SillyTavern does')
})

test('{{pick}} draws wherever {{random}} does; {{isodate}} is this device’s own day', () => {
  assert.match(replaceMacros('{{pick::甲::乙}}', { char: '', user: '' }), /^[甲乙]$/)
  assert.match(expandMacros('{{pick::甲::乙}}', { names: { char: '', user: '' }, vars: {} }), /^[甲乙]$/)
  const now = new Date()
  const two = n => String(n).padStart(2, '0')
  assert.equal(expandMacros('{{isodate}}', { names: {}, vars: {} }), `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`)
})
