// 宏统一 (plans/58 第 1.1–1.3、1.6 节): a new chat is on the new macro rules (macroPolicy 2): {{time}}, {{lastMessage}},
// a card's fields and the like are filled in wherever its text is made, read only; an entry whose text as written changes
// each turn is worked out each turn where it stands (a constant one out of the prefix, a keyword one as it is matched);
// {{random}} in a constant entry is still drawn once for the prefix. A chat from before goes on exactly as it did until
// the player rebuilds it on the new rules; an automatic rebuild keeps its rules.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { MACRO_CONTEXT, MACRO_POLICY, perTurn, readOnlyMacros, usesNewMacros } from '../server/macros.mjs'
import { replaceMacros } from '../server/prompt.mjs'
import { createApp } from '../server/http.mjs'

test('read only: the new macros; what writes a variable left as it was; no field\'s macro inside a field (as the preset\'s cardField)', () => {
  const card = { description: '{{char}}在{{scenario}}等人，{{description}}', scenario: '雨夜的书店', mesExample: '' }
  const context = { card, persona: { description: '迷路的旅人' }, lastUser: '你好', lastChar: '欢迎', original: '原文' }
  const now = new Date(2026, 11, 18, 9, 5)
  const text = readOnlyMacros('{{date}} {{time}} {{weekday}} {{isodate}} {{isotime}}|{{lastMessage}}|{{lastCharMessage}}|{{persona}}|{{description}}|{{noop}}|{{original}}|{{setvar::a::1}}', context, value => value.replace('{{char}}', '小雨'), now)
  assert.equal(text, '2026年12月18日 09:05 星期五 2026-12-18 09:05|你好|欢迎|迷路的旅人|小雨在{{scenario}}等人，{{description}}||原文|{{setvar::a::1}}')
  // Through replaceMacros: only with a chat's context; without, as before.
  assert.equal(replaceMacros('{{char}}说{{lastMessage}}', { char: '小雨', user: '旅人' }), '小雨说{{lastMessage}}')
  assert.equal(replaceMacros('{{char}}说{{lastMessage}}', { char: '小雨', user: '旅人', [MACRO_CONTEXT]: context }), '小雨说你好')
  // Each turn by the text as written, a field of the card it names counting; a random draw does not.
  assert.equal(perTurn('现在是{{time}}'), true)
  assert.equal(perTurn('{{description}}', { description: '今天{{weekday}}' }), true)
  assert.equal(perTurn('{{description}}', { description: '安静' }), false)
  assert.equal(perTurn('{{random::晴,雨}}'), false)
  assert.equal(usesNewMacros('{{scenario}}'), true)
  assert.equal(usesNewMacros('{{char}}{{random::a,b}}'), false)
})

async function setup(t) {
  const asked = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    asked.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-macro-policy-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body, method = 'POST') => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const get = async p => (await send(p, undefined, 'GET')).json()
  const provider = await (await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })).json()
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const entry = (uid, more) => ({ id: uid, uid, keys: [], content: '', enabled: true, insertion_order: uid, comment: `条目${uid}`, ...more })
  const card = await (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: {
    name: '小雨', first_mes: '雨夜。', scenario: '雨夜的书店', extensions: {},
    character_book: { name: '书', entries: [
      entry(1, { constant: true, content: '钟上是{{time}}。' }),
      entry(2, { constant: true, content: '地点：{{scenario}}。' }),
      entry(3, { keys: ['茶'], content: '{{lastUserMessage}}——茶馆的规矩。' }),
      entry(4, { constant: true, content: '今天的天气：{{random::晴天,雨天}}。' }),
      entry(5, { constant: true, content: '深处的钟：{{time}}。', extensions: { position: 4, depth: 3 } }),
      entry(6, { constant: true, content: '深处的灯。', extensions: { position: 4, depth: 3 } }),
    ] },
  } })).toString('base64') })).json()
  /** One turn of `chatId` → the system prompt it went out with and the turn's own message. */
  const turn = async (chatId, input) => {
    const latest = await get(`/api/chats/${chatId}`)
    asked.length = 0
    assert.match(await (await send(`/api/chats/${chatId}/turn`, { parentId: latest.path.at(-1).id, input })).text(), /"type":"done"/)
    // The turn's own request (a follow-up, rewriting its choices, may come after it).
    const messages = asked[0].messages
    return { system: messages.filter(m => m.role === 'system').map(m => m.content).join('\n'), last: String(messages.at(-1).content), messages: messages.map(m => String(typeof m.content === 'string' ? m.content : JSON.stringify(m.content))) }
  }
  return { app, send, get, turn, card }
}

test('a new chat: the new macros filled in; what changes each turn out of the prefix, the rest where it was', async t => {
  const { app, send, turn, card } = await setup(t)
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  assert.equal((await app.store.getChat(chat.id)).macroPolicy, MACRO_POLICY)
  const saved = await app.store.getChat(chat.id)
  assert.doesNotMatch(saved.systemPrompt, /钟上是/, 'the clock is no longer in the frozen prefix')
  assert.match(saved.systemPrompt, /地点：雨夜的书店。/, 'a field filled in, in the prefix')
  const drawn = /今天的天气：(晴天|雨天)。/.exec(saved.systemPrompt)?.[1]
  assert.ok(drawn, 'a random draw stays in the prefix, drawn once')
  const first = await turn(chat.id, '来一壶茶')
  assert.match(first.last, /钟上是\d\d:\d\d。/, 'the clock each turn')
  assert.match(first.last, /来一壶茶——茶馆的规矩。/, 'a keyword entry where it is matched, with the input filled in')
  assert.equal(/今天的天气：(晴天|雨天)。/.exec((await app.store.getChat(chat.id)).systemPrompt)?.[1], drawn, 'not drawn again')
  // A constant @深度 entry with the clock: worked out each turn, and still at its depth (not with the dynamic ones).
  assert.doesNotMatch(saved.systemPrompt, /深处的钟/)
  assert.doesNotMatch(/<动态设定>[\s\S]*?<\/动态设定>/.exec(first.last)?.[0] ?? '', /深处的钟/, 'not moved into the turn\'s dynamic setting')
  assert.match(first.last, /<世界书 深度="3">\n【条目5】\n深处的钟：\d\d:\d\d。/, 'a short history: at its depth\'s place, the turn\'s message')
  for (let i = 0; i < 2; i++) await turn(chat.id, `再来${i}`)
  const later = await turn(chat.id, '还要')
  const at = later.messages.findIndex(text => /深处的钟：\d\d:\d\d。/.test(text))
  assert.ok(at > 0, later.messages.join('\n---\n'))
  assert.equal(at, later.messages.findIndex(text => text.includes('深处的灯。')), 'where a static entry of the same depth goes')
  assert.ok(at < later.messages.length - 1)
})

test('a chat from before: as it was, the new macros left as written; an automatic rebuild keeps it; the player\'s rebuild moves it', async t => {
  const { app, send, get, turn, card } = await setup(t)
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  // As a chat from before the new rules is kept: no macroPolicy, its prefix as the old rules made it.
  const old = await app.store.getChat(chat.id)
  delete old.macroPolicy
  await app.store.saveChat(old)
  await send(`/api/chats/${chat.id}/preset`, { presetId: '' })
  const rebuilt = await app.store.getChat(chat.id)
  assert.equal(rebuilt.macroPolicy, undefined, 'an automatic rebuild keeps its rules')
  assert.match(rebuilt.systemPrompt, /钟上是\{\{time\}\}。/, 'the old rules: in the prefix, left as written')
  assert.match(rebuilt.systemPrompt, /地点：\{\{scenario\}\}。/)
  const before = await turn(chat.id, '来一壶茶')
  assert.match(before.last, /\{\{lastUserMessage\}\}——茶馆的规矩。/)
  assert.deepEqual(await get(`/api/chats/${chat.id}/macro-policy`), { policy: 1, current: MACRO_POLICY, usesNew: true })
  assert.deepEqual((await get(`/api/chats/${chat.id}?frameInfo=1`)).frameInfo.macroRules, { policy: 1, current: MACRO_POLICY, usesNew: true })
  // The player's rebuild: the new rules from now on.
  assert.equal((await send(`/api/chats/${chat.id}/macro-policy`)).status, 200)
  const now = await app.store.getChat(chat.id)
  assert.equal(now.macroPolicy, MACRO_POLICY)
  assert.doesNotMatch(now.systemPrompt, /钟上是/)
  assert.match(now.systemPrompt, /地点：雨夜的书店。/)
  const after = await turn(chat.id, '再来一壶茶')
  assert.match(after.last, /钟上是\d\d:\d\d。/)
  assert.deepEqual((await get(`/api/chats/${chat.id}/macro-policy`)).policy, MACRO_POLICY)
})

test('a chat from before whose card has the new macros only in its 作者注释 or a regex\'s replacement: offered the rebuild too', async t => {
  const { app, send, get } = await setup(t)
  const imported = async data => (await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '小晴', first_mes: '晴天。', extensions: {}, ...data } })).toString('base64') })).json()
  const policyOf = async card => {
    const chat = await (await send('/api/chats', { cardId: card.id })).json()
    const old = await app.store.getChat(chat.id)
    delete old.macroPolicy
    await app.store.saveChat(old)
    return (await get(`/api/chats/${chat.id}/macro-policy`)).usesNew
  }
  assert.equal(await policyOf(await imported({})), false)
  assert.equal(await policyOf(await imported({ post_history_instructions: '现在是{{time}}。' })), true)
  assert.equal(await policyOf(await imported({ extensions: { regex_scripts: [{ id: 'r1', scriptName: '日期', findRegex: '/今天/g', replaceString: '{{isodate}}', placement: [2] }] } })), true)
})

test('an entry naming {{persona}} whose description has the clock: worked out each turn too', async t => {
  const { app, send, turn } = await setup(t)
  await app.store.savePersona({ description: '此刻是{{time}}的旅人' })
  const card = await (await send('/api/cards/import', { filename: 'p.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: {
    name: '阿青', first_mes: '晨。', extensions: {},
    character_book: { name: '书', entries: [{ id: 1, uid: 1, keys: [], constant: true, enabled: true, insertion_order: 1, comment: '玩家', content: '来客：{{persona}}。' }] },
  } })).toString('base64') })).json()
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  assert.doesNotMatch((await app.store.getChat(chat.id)).systemPrompt, /来客：/, 'not frozen into the prefix')
  assert.match((await turn(chat.id, '你好')).last, /来客：此刻是\d\d:\d\d的旅人。/)
})
