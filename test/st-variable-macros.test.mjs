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
import { activePath, createChat, mountedInitWrites } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { renderPresetPrefix, renderPresetTailParts } from '../server/presets.mjs'
import { renderEntry } from '../server/prompt.mjs'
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
  const tail = renderPresetTailParts(preset, { card, persona: { description: '' }, names, vars: prefix.vars, globals: { 难度: '简单', 轮数: 2 } })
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

async function setup(t) {
  const requests = []
  const replies = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const json = JSON.parse(body)
    requests.push(JSON.stringify(json.messages))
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
  const engine = createEngine(store, { proxy: null }, null, { subscription: testSubscription(store, root, () => { throw new Error('no SDK here') }) })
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
