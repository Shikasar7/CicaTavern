import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, chatView, createChat, restoreFolded, rollbackTo } from '../server/chats.mjs'
import { createEngine, joinTurn, systemRefused, turnMessages, turnRequest, turnSent, turnShown, withLead, withPrefill } from '../server/engine.mjs'
import { testSubscription } from './support/subscription.mjs'
import { editPreset, normalizePreset } from '../server/presets.mjs'
import { END_GRACE_MS, chatReasoning, complete, draftProvider, exportProviders, googleRequest, hasSecrets, importProviders, isGoogle, listRemoteModelDetails, listRemoteModels, lockArchive, normalizeProvider, openArchive, providerChoices, providerError, publicProvider, reasoningFields, retryWait, thinkingOff, withKeyOf, withoutSecrets } from '../server/providers.mjs'
import { createStore } from '../server/store.mjs'
import { cleanScripts } from '../server/regex.mjs'
import { geminiBody } from '../server/provider-protocols/google-generative.mjs'

const CARD = {
  spec: 'chara_card_v2',
  spec_version: '2.0',
  data: {
    name: '小雨',
    description: '{{char}}是咖啡店店员。',
    first_mes: '欢迎光临～',
    extensions: {
      regex_scripts: [
        { id: 'r1', scriptName: '对AI隐藏变量', findRegex: '/<hide>[\\s\\S]*?<\\/hide>/g', replaceString: '', placement: [2], promptOnly: true, markdownOnly: false, disabled: false },
      ],
    },
  },
}

const CROSSED = '\n\n<state>{"好感": 30}</UpdateVariable>'
const SUMMARY = `<剧情存档>\n${'小雨和你在咖啡店聊起了桂花拿铁。'.repeat(20)}\n</剧情存档>`
const KEY = 'sk-test-1234567890abcd'

/** A provider that speaks all three protocols and records each request. */
async function fakeProvider(t) {
  const requests = []
  const flags = { rejectTtl: false, rejectReasoning: false, rejectField: '', maxOutput: 0, contextLimit: 0, stopReason: 'end_turn', promptTokens: 100, summaryText: '', contextMessage: '', dropSystem: false, lateUsage: false, thinking: '', rejectPrefill: false }
  let count = 0
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const json = body ? JSON.parse(body) : null
    requests.push({ method: req.method, url: req.url, headers: req.headers, body: json })
    const auth = req.headers.authorization === `Bearer ${KEY}` || req.headers['x-api-key'] === KEY
    if (!auth) {
      res.writeHead(401, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'invalid api key' } }))
    }
    if (flags.rejectTtl && json?.system?.[0]?.cache_control?.ttl) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'system.0.cache_control.ttl: Extra inputs are not permitted' } }))
    }
    if (flags.rejectField && json && flags.rejectField in json) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: `${flags.rejectField}: Extra inputs are not permitted` } }))
    }
    // As the newer Claude models answer a request that ends with the reply's start.
    if (flags.rejectPrefill && json?.messages?.at(-1)?.role === 'assistant') {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: flags.prefillMessage || 'This model does not support assistant message prefill. The conversation must end with a user message.' } }))
    }
    if (flags.rejectReasoning && (json?.thinking || json?.output_config || json?.reasoning || json?.reasoning_effort)) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'thinking: Extra inputs are not permitted' } }))
    }
    // A window the prompt plus the output cap must fit into (characters stand in for tokens).
    if (flags.contextLimit && body.length + (json?.max_tokens ?? 0) > flags.contextLimit) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: flags.contextMessage || 'Context window is full. Reduce conversation history, system prompt, or tools.' } }))
    }
    if (flags.maxOutput && json?.max_tokens > flags.maxOutput) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: `max_tokens: ${json.max_tokens} > ${flags.maxOutput}, which is the maximum allowed number of output tokens` } }))
    }
    if (req.method === 'GET' && req.url.startsWith('/v1/models')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ data: [{ id: 'm-b' }, { id: 'm-a', context_length: 64000 }] }))
    }
    const lastUser = JSON.stringify((json.messages ?? json.input).at(-1))
    // 「标签写错」: a state block closed with MVU's tag, as some models write it.
    // flags.lead: what the reply starts with (thinking after a 预填 that opened its tag).
    const written = (flags.lead ?? '') + (lastUser.includes('暂停扮演') ? flags.summaryText || SUMMARY : lastUser.includes('标签写错') ? `第 ${++count} 次回复${CROSSED}` : `第 ${++count} 次回复<hide>变量${count}</hide>`)
    // tailOnce: that many replies more stop in the middle of a sentence (a plugin's 断流补救 takes them).
    const text = flags.tailOnce > 0 && flags.tailOnce-- ? `${written}她推开门，` : written
    const half = Math.ceil(text.length / 2)
    // cutOnce: that many replies more end at the output limit (自动续写 asks on).
    const cut = flags.cutOnce > 0 && flags.cutOnce--
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (data, event) => res.write(`${event ? `event: ${event}\n` : ''}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`)
    if (req.url === '/v1/chat/completions') {
      send({ model: json.model, choices: [{ delta: { role: 'assistant', reasoning_content: '想一想' } }] })
      send({ model: json.model, choices: [{ delta: { content: text.slice(0, half) } }] })
      send({ model: json.model, choices: [{ delta: { content: text.slice(half) }, finish_reason: cut ? 'length' : 'stop' }] })
      send({ model: json.model, choices: [], usage: { prompt_tokens: flags.promptTokens, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 60 } } })
      send('[DONE]')
    } else if (req.url === '/v1/responses') {
      send({ type: 'response.created', response: { model: json.model } }, 'response.created')
      if (flags.thinking) {
        send({ type: 'response.output_item.added', item: { type: 'reasoning' } }, 'response.output_item.added')
        send({ type: 'response.reasoning_summary_part.added' }, 'response.reasoning_summary_part.added')
        send({ type: 'response.reasoning_summary_text.delta', delta: flags.thinking }, 'response.reasoning_summary_text.delta')
      }
      send({ type: 'response.output_text.delta', delta: text.slice(0, half) }, 'response.output_text.delta')
      send({ type: 'response.output_text.delta', delta: text.slice(half) }, 'response.output_text.delta')
      send({ type: 'response.completed', response: { model: json.model, status: 'completed', usage: { input_tokens: 50, input_tokens_details: { cached_tokens: 20 }, output_tokens: 9 } } }, 'response.completed')
    } else if (req.url === '/v1/messages') {
      // dropSystem: a relay that loses the system field (its input then counts the messages alone).
      // lateUsage: one that counts nothing until message_delta (all zeros at the start).
      const lost = flags.dropSystem && json.system
      const counts = lost ? { input_tokens: 20 } : { input_tokens: 5, cache_read_input_tokens: flags.dropSystem ? 4000 : 70, cache_creation_input_tokens: 30 }
      send({ type: 'message_start', message: { model: json.model, usage: flags.lateUsage ? { input_tokens: 0, output_tokens: 0 } : { ...counts, output_tokens: 1 } } }, 'message_start')
      if (flags.thinking) {
        send({ type: 'content_block_start', index: 1, content_block: { type: 'thinking', thinking: '' } }, 'content_block_start')
        send({ type: 'content_block_delta', index: 1, delta: { type: 'thinking_delta', thinking: flags.thinking } }, 'content_block_delta')
      }
      send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(0, half) } }, 'content_block_delta')
      send({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: text.slice(half) } }, 'content_block_delta')
      send({ type: 'message_delta', delta: { stop_reason: cut ? 'max_tokens' : flags.stopReason }, usage: { ...(flags.lateUsage ? counts : {}), output_tokens: flags.thinking ? 1000 : 11 } }, 'message_delta')
      send({ type: 'message_stop' }, 'message_stop')
    }
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { requests, flags, baseURL: `http://127.0.0.1:${server.address().port}` }
}

async function setup(t, api, baseSuffix = '/v1', { transport = null } = {}) {
  const fake = await fakeProvider(t)
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-provider-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard(CARD)
  await store.saveCard(card)
  const provider = normalizeProvider({ name: 'Fake', api, baseURL: fake.baseURL + baseSuffix, apiKey: KEY, models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  // The built-in preset at its shortest that still has its blocks, its narrator rules switched off: the windows and
  // token counts below are sized to a system prompt under 1 500 characters (Anthropic's check for a dropped system
  // prompt starts there), however the preset's own wording grows.
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off', basic: { cliche: 'off', knowledge: 'off', repetition: 'off' }, basicEdits: { off: ['rules'] } })
  const sdkCalls = []
  const engine = createEngine(store, { proxy: null }, null, {
    transport,
    subscription: testSubscription(store, root, args => {
      sdkCalls.push(args)
      throw new Error('the SDK must not be called for a provider model')
    }),
  })
  const chat = await createChat(store, card.id)
  const turn = async input => {
    const tip = activePath(await store.getChat(chat.id)).at(-1)
    const events = []
    const result = await engine.runTurn(chat.id, { parentId: tip.id, input }, event => events.push(event))
    return { chat: result.chat, events }
  }
  return { fake, store, engine, chat, turn, provider, sdkCalls }
}

test('provider config: validation, kept and cleared keys, nothing secret in the public view', () => {
  const first = normalizeProvider({ name: 'DeepSeek 官方', api: 'openai-completions', baseURL: 'https://api.deepseek.com/', apiKey: KEY, models: ['deepseek-chat', { id: 'deepseek-chat' }, { id: 'deepseek-reasoner', label: '推理' }] })
  assert.equal(first.id, 'deepseek')
  assert.equal(first.baseURL, 'https://api.deepseek.com')
  assert.deepEqual(first.models, [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner', label: '推理' }])
  const kept = normalizeProvider({ ...first, apiKey: '' }, first)
  assert.equal(kept.apiKey, KEY, 'a blank key keeps the saved one')
  assert.equal(normalizeProvider({ ...first, apiKey: '', clearKey: true }, first).apiKey, '')
  const view = publicProvider(first)
  assert.equal(view.apiKey, undefined)
  assert.equal(view.keyHint, '…abcd')
  assert.ok(!JSON.stringify(view).includes(KEY))
  assert.equal(normalizeProvider({ ...first, apiKey: '' }, null, new Set(['deepseek'])).id, 'deepseek-2')
  assert.equal(normalizeProvider({ ...first, id: undefined, name: '深度求索', baseURL: 'https://api.deepseek.com/v1' }).id, 'deepseek')
  assert.equal(normalizeProvider({ ...first, id: undefined, name: '方舟', baseURL: 'https://ark.cn-beijing.volces.com/api/v3' }).id, 'volces')
  assert.equal(normalizeProvider({ ...first, id: undefined, name: '本机中转', baseURL: 'http://127.0.0.1:8045/v1' }).id, 'local')
  assert.throws(() => normalizeProvider({ ...first, baseURL: 'ftp://x' }), /http/)
  assert.throws(() => normalizeProvider({ ...first, models: [] }), /模型/)
  assert.throws(() => normalizeProvider({ ...first, api: 'gemini' }), /接口类型/)
  assert.throws(() => normalizeProvider({ ...first, extraBody: [1] }), /JSON 对象/)
  assert.deepEqual(providerChoices([first]).map(c => c.id), ['deepseek/deepseek-chat', 'deepseek/deepseek-reasoner'])
})

test('top-p and the penalties: checked when saved, sent in each API type\'s own words, left out when empty or unknown to it', async t => {
  const asked = []
  const server = createServer((req, res) => {
    let raw = ''
    req.on('data', part => { raw += part })
    req.on('end', () => {
      asked.push(JSON.parse(raw))
      // What comes back does not matter here, only what was sent.
      res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"message":"no"}}')
    })
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const make = (api, more) => normalizeProvider({ name: 'x', api, baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'k', models: ['m'], ...more })
  const sent = async (api, more) => {
    await assert.rejects(complete(make(api, more), 'm', { messages: [{ role: 'user', content: '你好' }] }))
    return asked.at(-1)
  }
  const all = { temperature: 0.8, topP: 0.9, frequencyPenalty: 0.3, presencePenalty: 0 }
  const pick = ({ temperature, top_p, frequency_penalty, presence_penalty }) => ({ temperature, top_p, frequency_penalty, presence_penalty })

  assert.deepEqual(pick(await sent('openai-completions', all)), { temperature: 0.8, top_p: 0.9, frequency_penalty: 0.3, presence_penalty: 0 }, '0 is a value, not empty')
  for (const api of ['anthropic-messages', 'openai-responses']) {
    const body = await sent(api, all)
    assert.equal(body.top_p, 0.9, api)
    assert.ok(!('frequency_penalty' in body) && !('presence_penalty' in body), `${api} has no penalties`)
  }
  const gemini = (await sent('google-generative', all)).generationConfig
  assert.deepEqual([gemini.temperature, gemini.topP, gemini.frequencyPenalty, gemini.presencePenalty], [0.8, 0.9, 0.3, 0])

  const bare = await sent('openai-completions', { topP: '', frequencyPenalty: null })
  for (const key of ['temperature', 'top_p', 'frequency_penalty', 'presence_penalty']) assert.ok(!(key in bare), key)
  assert.equal((await sent('openai-completions', { ...all, extraBody: { top_p: 0.5 } })).top_p, 0.5, 'the extra parameters win')
  // Gemini's own: a generationConfig there wins field by field, the rest set here stays.
  const merged = (await sent('google-generative', { ...all, extraBody: { generationConfig: { topP: 0.5, candidateCount: 1 } } })).generationConfig
  assert.deepEqual([merged.temperature, merged.topP, merged.frequencyPenalty, merged.candidateCount], [0.8, 0.5, 0.3, 1])
  const thinking = geminiBody({ extraBody: { generationConfig: { thinkingConfig: { thinkingLevel: 'low' } } } }, 'gemini-3-pro', { system: '', messages: [{ role: 'user', content: 'x' }], maxTokens: 900, effort: 'high', thoughts: 'full' }).generationConfig
  assert.deepEqual([thinking.maxOutputTokens, thinking.thinkingConfig], [900, { includeThoughts: true, thinkingLevel: 'low' }])
  // Blank text (an imported or hand-written provider) is empty too, not 0.
  const blank = make('openai-completions', { temperature: ' ', topP: '  ', frequencyPenalty: '\t', presencePenalty: ' ' })
  assert.deepEqual([blank.temperature, blank.topP, blank.frequencyPenalty, blank.presencePenalty], [null, null, null, null])

  assert.throws(() => make('openai-completions', { topP: 1.1 }), /top-p/)
  assert.throws(() => make('openai-completions', { frequencyPenalty: 'abc' }), /频率惩罚/)
  assert.throws(() => make('openai-completions', { presencePenalty: -3 }), /存在惩罚/)
})

test('OpenAI-compatible provider: history rebuilt from the tree, regex-trimmed replies, cached tokens', async t => {
  const { fake, turn, provider, sdkCalls, store, chat } = await setup(t, 'openai-completions')
  const first = await turn('点一杯拿铁')
  const start = first.events.find(e => e.type === 'start')
  assert.equal(start.api, 'Fake')
  assert.equal(first.events.filter(e => e.type === 'delta').map(e => e.text).join(''), '第 1 次回复<hide>变量1</hide>')
  const second = await turn('再来块蛋糕')
  assert.equal(sdkCalls.length, 0)

  const [one, two] = fake.requests.map(r => r.body)
  assert.equal(fake.requests[0].url, '/v1/chat/completions')
  assert.equal(fake.requests[0].headers.authorization, `Bearer ${KEY}`)
  assert.equal(one.model, 'm1')
  assert.equal(one.stream, true)
  const saved = await store.getChat(chat.id)
  assert.equal(one.messages[0].role, 'system')
  assert.equal(one.messages[0].content, saved.systemPrompt)
  assert.equal(one.messages.length, 2)
  assert.match(one.messages[1].content, /欢迎光临～[\s\S]*点一杯拿铁/, 'the opening rides along with the first message')
  // Second request: the first exchange verbatim (reply with the prompt-side regex), then the new message.
  assert.equal(two.messages.length, 4)
  assert.deepEqual(two.messages.slice(0, 2), one.messages, 'the prefix is identical, so the provider cache can hit')
  assert.deepEqual(two.messages[2], { role: 'assistant', content: '第 1 次回复' })
  assert.match(two.messages[3].content, /再来块蛋糕/)

  const tip = activePath(second.chat).at(-1)
  assert.equal(tip.text, '第 2 次回复<hide>变量2</hide>', 'the stored reply keeps everything')
  assert.equal(tip.sdk, null)
  assert.deepEqual(tip.api, { provider: provider.id, model: 'm1', stop: 'stop' })
  assert.equal(tip.model, `${provider.id}/m1`)
  assert.equal(tip.usage.input, 40)
  assert.equal(tip.usage.cacheRead, 60)
  assert.equal(tip.usage.output, 7)
  assert.equal(tip.timing.api, true)
})

test('a state block closed with the wrong tag: applied and hidden, but sent back to the model as it was written', async t => {
  const { fake, turn } = await setup(t, 'openai-completions')
  const first = await turn('标签写错了也要记上')
  const reply = activePath(first.chat).at(-1)
  assert.equal(reply.text, `第 1 次回复${CROSSED}`, 'the stored reply keeps everything')
  assert.equal(reply.display, '第 1 次回复')
  assert.equal(reply.state.好感, 30)
  await turn('再来块蛋糕')
  const [one, two] = fake.requests.map(r => r.body)
  // Only what the page shows and the state changed: the history is the reply as written,
  // so the next turn's prefix is what it was before this fix and stays cached.
  assert.deepEqual(two.messages.slice(0, 2), one.messages)
  assert.deepEqual(two.messages[2], { role: 'assistant', content: `第 1 次回复${CROSSED}` })
})

test('global regex (正则): a prompt-side script changes what the model reads again, before the card\'s; a display-only one never does', async t => {
  const { fake, turn, store } = await setup(t, 'openai-completions')
  await store.saveRegex(cleanScripts([
    { scriptName: 'shorten', findRegex: '/第 (\\d+) 次回复/g', replaceString: '回复$1', placement: [2], promptOnly: true },
    { scriptName: 'shown', findRegex: '/回复/g', replaceString: 'REPLY', placement: [2], markdownOnly: true },
  ]))
  await turn('一')
  await turn('二')
  // The global script first, then the card's own (which drops <hide>…</hide>).
  assert.deepEqual(fake.requests[1].body.messages[2], { role: 'assistant', content: '回复1' })
})

test('provider compaction too long for the context: the older half first, then the newer half on top of it', async t => {
  const { fake, turn, engine, chat, store } = await setup(t, 'anthropic-messages', '')
  // A cap of the player's own: no smaller one to fall back to.
  const [made] = await store.getProviders()
  await store.saveProviders([normalizeProvider({ ...made, maxTokens: 8192 }, made)])
  for (const input of ['一', '二', '三', '四']) await turn(`${input}${'长'.repeat(3000)}`)
  const last = fake.requests.at(-1).body
  // The last turn's whole history no longer fits with the output cap; half of it does.
  fake.flags.contextLimit = JSON.stringify(last).length + last.max_tokens - 4000
  const after = await engine.compactChat(chat.id)
  const [full, older, newer] = fake.requests.slice(-3)
  assert.equal(full.body.messages.length, 9, 'four exchanges and the instruction: refused')
  assert.equal(older.body.messages.length, 5, 'the first two exchanges and the instruction')
  assert.equal(newer.body.messages.length, 7, 'the older archive, an acknowledgement, the last two exchanges, the instruction')
  assert.match(newer.body.messages[0].content, /<前情提要>[\s\S]*桂花拿铁/)
  assert.match(newer.body.messages.at(-1).content[0].text, /暂停扮演/)
  assert.match(activePath(after).at(-1).compaction.summary, /桂花拿铁/)
})

test('provider compaction: summary from the rebuilt history, next turn starts fresh with the recap', async t => {
  const { fake, turn, engine, chat } = await setup(t, 'openai-completions')
  await turn('点一杯拿铁')
  const { chat: before } = await turn('再来块蛋糕')
  assert.equal(chatView(before).compactable, 2)
  const after = await engine.compactChat(chat.id)
  const summaryRequest = fake.requests.at(-1).body
  assert.equal(summaryRequest.messages.length, 6, 'system, two exchanges, the instruction')
  assert.match(summaryRequest.messages.at(-1).content, /暂停扮演/)
  assert.match(activePath(after).at(-1).compaction.summary, /桂花拿铁/)

  // A side request on the compacted reply (an image prompt): the summary and last turns stand in for the history.
  await engine.askInContext(chat.id, activePath(after).at(-1).id, '写一句配图提示')
  const side = fake.requests.at(-1).body
  assert.equal(side.messages.length, 2, 'the system prompt and one message')
  assert.match(side.messages[1].content, /<前情提要>[\s\S]*桂花拿铁[\s\S]*再来块蛋糕[\s\S]*写一句配图提示$/)

  await turn('结账')
  const next = fake.requests.at(-1).body
  assert.equal(next.messages.length, 2, 'only the system prompt and the new message')
  assert.match(next.messages[1].content, /<前情提要>[\s\S]*桂花拿铁[\s\S]*结账/)
  await turn('再见')
  assert.equal(fake.requests.at(-1).body.messages.length, 4, 'then it continues from the compaction point')
})

test('自动压缩: past the threshold for the chat\'s model, a new turn compacts first and starts from the archive; off, it does not', async t => {
  const { fake, store, turn, provider } = await setup(t, 'openai-completions')
  const ref = `${provider.id}/m1`
  // A 2 000-token window: the threshold is its floor, 1 000; each turn reports 1 500 + 7.
  await store.saveSettings({ compaction: { windows: { [ref]: 2_000 } } })
  fake.flags.promptTokens = 1_500
  await turn('点一杯拿铁')
  const { events: quiet } = await turn('再来块蛋糕')
  assert.ok(!quiet.some(event => event.type === 'compacting'), 'one turn in: not worth an archive yet')
  const { chat, events } = await turn('结账')
  assert.deepEqual(events.filter(event => event.type.startsWith('compact')).map(event => event.type), ['compacting', 'compacted'])
  const [summary, next] = fake.requests.slice(-2)
  assert.match(summary.body.messages.at(-1).content, /暂停扮演/)
  assert.equal(next.body.messages.length, 2, 'the system prompt and the new message, after the archive')
  assert.match(next.body.messages[1].content, /<前情提要>[\s\S]*桂花拿铁[\s\S]*结账/)
  assert.ok(activePath(chat).at(-3).compaction, 'the archive is on the reply the turn continued from')

  // Switched off: only the page's reminder.
  await store.saveSettings({ compaction: { auto: false, windows: { [ref]: 2_000 } } })
  await turn('再见')
  const { events: off } = await turn('明天见')
  assert.ok(!off.some(event => event.type === 'compacting'))
})

test('compaction checks the archive, keeps the last turns when nothing can read the story, learns a window from an error', async t => {
  const { fake, store, turn, engine, chat, provider } = await setup(t, 'openai-completions')
  await turn('一')
  await turn('二')
  // A model that carried on with the story instead: no compaction.
  fake.flags.summaryText = '小雨笑了笑，端起杯子，继续讲她昨天在街角遇见的那只猫。'.repeat(10)
  await assert.rejects(engine.compactChat(chat.id), /没有写出剧情存档/)
  assert.ok(!activePath(await store.getChat(chat.id)).some(node => node.compaction))
  // 只保留最近两轮: no model call, the turns left out noted, the last ones verbatim next turn.
  const sent = fake.requests.length
  const kept = await engine.compactChat(chat.id, { keepRecent: true })
  assert.equal(fake.requests.length, sent)
  assert.match(activePath(kept).at(-1).compaction.summary, /前面的 2 轮没有写成存档/)
  assert.equal(chatView(kept).path.at(-1).compaction.kept, 2)
  fake.flags.summaryText = ''
  await turn('三')
  assert.match(fake.requests.at(-1).body.messages[1].content, /<前情提要>[\s\S]*没有写成存档[\s\S]*<最近原文>[\s\S]*二[\s\S]*三/)

  // Too long for the model, and it says how long it can be: kept for 自动压缩, flagged for 压缩后重试.
  fake.flags.contextLimit = 10
  fake.flags.contextMessage = "This model's maximum context length is 131072 tokens. However, you requested 140000 tokens."
  await assert.rejects(turn('四'), error => error.contextFull === true)
  assert.equal((await store.getModelContext())[`${provider.id}/m1`], 131_072)
})

test('compaction asked for all the same: the archive just made written again, one turn since enough', async t => {
  const { store, turn, engine, chat } = await setup(t, 'openai-completions')
  await turn('一')
  await turn('二')
  // 压缩失败后「只保留最近两轮」: in the player's eyes no archive was written, and it said 不用再压缩.
  await engine.compactChat(chat.id, { keepRecent: true })
  await assert.rejects(engine.compactChat(chat.id), /不用再压缩/)
  // Asked again: written by the model, in the place of the one there.
  const redone = activePath(await engine.compactChat(chat.id, { again: true }))
  assert.equal(redone.filter(node => node.compaction).length, 1)
  assert.equal(redone.at(-1).compaction.kept, undefined)
  assert.equal(redone.at(-1).compaction.turns, 2)
  // One turn since: refused as before, done when asked again.
  await turn('三')
  await assert.rejects(engine.compactChat(chat.id), /不用再压缩/)
  const once = activePath(await engine.compactChat(chat.id, { again: true }))
  assert.equal(once.filter(node => node.compaction).length, 2)
  // Nothing new and the archive already the model's: written once more, still one there.
  const twice = activePath(await engine.compactChat(chat.id, { again: true }))
  assert.equal(twice.filter(node => node.compaction).length, 2)
  assert.ok(!activePath(await store.getChat(chat.id)).at(-1).compaction.kept)
})

test('compaction too long even in halves: read again in parts under the start of the system prompt only', async t => {
  const { fake, store, turn, engine, chat } = await setup(t, 'openai-completions')
  for (const input of ['一', '二', '三']) await turn(input)
  const saved = await store.getChat(chat.id)
  saved.systemPrompt = `${saved.systemPrompt}\n${'设定'.repeat(15_000)}`
  await store.saveChat(saved)
  // Any request with the whole system prompt is refused; one with its start fits.
  fake.flags.contextLimit = 25_000
  const after = await engine.compactChat(chat.id)
  assert.match(activePath(after).at(-1).compaction.summary, /桂花拿铁/)
  const last = fake.requests.at(-1).body
  assert.ok(last.messages[0].content.length < 7_000)
  assert.match(last.messages[0].content, /只保留了开头部分/)
})

test('compaction and rollbacks: compacted with turns folded behind it, they come back with the archive in front; a new version of the compacted reply keeps it', async t => {
  const { fake, store, turn, engine, chat } = await setup(t, 'openai-completions')
  await turn('一')
  const { chat: two } = await turn('二')
  const second = activePath(two).at(-1)
  await turn('三')
  const rolled = await store.getChat(chat.id)
  rollbackTo(rolled, second.id)
  await store.saveChat(rolled)
  assert.equal(chatView(rolled).compactable, 2)
  const compacted = await engine.compactChat(chat.id)
  assert.ok(compacted.nodes[second.id].compaction)
  const restored = await store.getChat(chat.id)
  restoreFolded(restored)
  await store.saveChat(restored)
  assert.equal(chatView(restored).path.find(node => node.id === second.id).compaction.editable, true, 'nothing written from it since')
  await turn('四')
  const messages = fake.requests.at(-1).body.messages
  assert.match(messages[1].content, /^<前情提要>[\s\S]*桂花拿铁[\s\S]*<\/前情提要>\n\n[\s\S]*三/, 'the folded turn opens with the archive')

  // Too few turns: said as it is.
  const fresh = await createChat(store, chat.cardId)
  await engine.runTurn(fresh.id, { parentId: activePath(fresh).at(-1).id, input: '你好' }, () => {})
  assert.equal(chatView(await store.getChat(fresh.id)).compactBlock, 'start')
  await assert.rejects(engine.compactChat(fresh.id), /这段对话还不到 2 轮/)

  // A new version of the reply the story was compacted into: the archive goes with it.
  await turn('五')
  await turn('六')
  const tip = activePath(await engine.compactChat(chat.id)).at(-1)
  await engine.runTurn(chat.id, { userNodeId: tip.parent }, () => {})
  const redone = activePath(await store.getChat(chat.id)).at(-1)
  assert.notEqual(redone.id, tip.id)
  assert.match(redone.compaction.summary, /桂花拿铁/)
})

test('a provider\'s model list says how long each context is where it can', async t => {
  const { provider } = await setup(t, 'openai-completions')
  assert.deepEqual(await listRemoteModelDetails(provider), { models: ['m-a', 'm-b'], contexts: { 'm-a': 64_000 }, pictures: {} })
})

test('the start of a message that later requests repeat gets a breakpoint of its own, on Anthropic alone', async t => {
  const message = { role: 'user', content: '资料要求', cacheHead: 2 }
  for (const [api, read] of [['anthropic-messages', body => body.messages[0]], ['openai-completions', body => body.messages.at(-1)]]) {
    const { fake, provider } = await setup(t, api)
    await complete(provider, 'test-model', { system: '规则', messages: [message] })
    const sent = read(fake.requests.at(-1).body)
    if (api === 'openai-completions') assert.deepEqual(sent, { role: 'user', content: '资料要求' })
    else assert.deepEqual(sent.content, [{ type: 'text', text: '资料', cache_control: { type: 'ephemeral' } }, { type: 'text', text: '要求', cache_control: { type: 'ephemeral' } }])
  }
})

test('思考: 关闭 on a provider: each service in its own words, and nothing of the kind from the effort', async t => {
  const of = (api, baseURL, modelId = 'm') => thinkingOff({ thinking: 'off', api, baseURL, models: [] }, modelId)
  assert.deepEqual(of('openai-completions', 'https://api.deepseek.com/v1'), { thinking: { type: 'disabled' } })
  assert.deepEqual(of('openai-completions', 'https://ark.cn-beijing.volces.com/api/v3'), { thinking: { type: 'disabled' } })
  assert.deepEqual(of('openai-completions', 'https://dashscope.aliyuncs.com/compatible-mode/v1'), { enable_thinking: false })
  assert.deepEqual(of('openai-completions', 'http://127.0.0.1:11434/v1'), { think: false, reasoning_effort: 'none' })
  assert.deepEqual(of('openai-completions', 'http://127.0.0.1:8080/v1'), { chat_template_kwargs: { enable_thinking: false } })
  assert.deepEqual(of('openai-responses', 'https://api.openai.com/v1'), { reasoning: { effort: 'none' } })
  assert.deepEqual(of('anthropic-messages', 'https://relay.test', 'deepseek-v4'), { thinking: { type: 'disabled' } })
  assert.deepEqual(of('anthropic-messages', 'https://api.anthropic.com', 'claude-sonnet-5-5'), {}, 'Claude goes by the 思考 setting')
  assert.deepEqual(thinkingOff({ thinking: '', api: 'openai-completions', baseURL: 'http://127.0.0.1:8080/v1' }, 'm'), {})

  const { fake, provider } = await setup(t, 'openai-completions')
  const off = { ...provider, thinking: 'off' }
  await complete(off, 'm1', { system: '规则', messages: [{ role: 'user', content: '你好' }], reasoning: { thinking: 'off', effort: 'low' } })
  const body = fake.requests.at(-1).body
  assert.deepEqual(body.chat_template_kwargs, { enable_thinking: false })
  assert.equal(body.reasoning_effort, undefined, 'the effort stays out')
  await complete(off, 'm1', { system: '规则', messages: [{ role: 'user', content: '写个标题' }], maxTokens: 50 })
  assert.deepEqual(fake.requests.at(-1).body.chat_template_kwargs, { enable_thinking: false }, 'a helper call is asked too')
  assert.equal(normalizeProvider({ name: 'L', api: 'openai-completions', baseURL: 'http://127.0.0.1:8080/v1', models: [{ id: 'm' }], thinking: 'off' }).thinking, 'off')
  assert.equal(normalizeProvider({ name: 'L', api: 'openai-completions', baseURL: 'http://127.0.0.1:8080/v1', models: [{ id: 'm' }] }).thinking, '')
})

test("a chat's own 思考 wins over the provider's and the settings', for its replies only, changing neither", async t => {
  const base = { id: 'p', api: 'openai-completions', baseURL: 'http://127.0.0.1:8080/v1', thinking: 'off' }
  const settings = { thinking: 'off', effort: 'medium' }
  assert.deepEqual(chatReasoning(base, settings, ''), { provider: base, reasoning: settings }, 'default: as before')
  assert.deepEqual(chatReasoning(base, settings, null).reasoning, settings)
  const high = chatReasoning(base, settings, 'high')
  assert.deepEqual([high.provider.thinking, high.reasoning], ['', { thinking: 'adaptive', effort: 'high' }], 'an effort thinks, on a provider set to 关闭 too')
  assert.equal(base.thinking, 'off', 'the provider as saved')
  const off = chatReasoning({ ...base, thinking: '' }, settings, 'off')
  assert.deepEqual([off.provider.thinking, off.reasoning], ['off', { thinking: 'off', effort: 'medium' }])
  assert.deepEqual(chatReasoning(base, settings, 'nonsense').reasoning, settings)

  const { fake, store, chat, turn, engine, provider } = await setup(t, 'openai-completions')
  await store.saveSettings({ ...(await store.getSettings()), effort: 'low' })
  await turn('你好')
  assert.equal(fake.requests.at(-1).body.reasoning_effort, 'low', 'the settings until the chat picks')
  await store.saveChat({ ...(await store.getChat(chat.id)), thinking: 'xhigh' })
  await turn('再来')
  assert.equal(fake.requests.at(-1).body.reasoning_effort, 'xhigh')
  await store.saveChat({ ...(await store.getChat(chat.id)), thinking: 'off' })
  await turn('快点')
  const sent = fake.requests.at(-1).body
  assert.deepEqual([sent.chat_template_kwargs, sent.reasoning_effort], [{ enable_thinking: false }, undefined], "off as the provider's 关闭 says it")
  // The provider set to 关闭, the chat asking for thinking: the chat wins; its extra parameters still last.
  await store.saveProviders([{ ...provider, thinking: 'off', extraBody: { reasoning_effort: 'minimal' } }])
  await store.saveChat({ ...(await store.getChat(chat.id)), thinking: 'high' })
  await turn('想想')
  const asked = fake.requests.at(-1).body
  assert.deepEqual([asked.chat_template_kwargs, asked.reasoning_effort], [undefined, 'minimal'])
  assert.equal((await store.getProviders())[0].thinking, 'off', 'the provider is not changed')
  // 正文字数 of the built-in preset goes with the turn, brought within the provider's output cap.
  await store.saveProviders([{ ...provider, thinking: 'off', maxTokens: 3000 }])
  await store.saveSettings({ ...(await store.getSettings()), replyLength: 500, basic: { lengthMin: 800, lengthMax: 4000 } })
  await turn('写长点')
  const said = JSON.stringify(fake.requests.at(-1).body.messages)
  assert.match(said, /本轮正文 800–1000 字/)
  assert.doesNotMatch(said, /约 500 字/)

  // One chat's 关 refused by the relay is left out for that, not for the other chats' efforts or the settings'.
  // (Its own id: what is refused is kept per provider and model, for the whole process.)
  const { fake: relay, provider: first } = await setup(t, 'openai-completions')
  const p2 = { ...first, id: 'relay' }
  relay.flags.rejectField = 'chat_template_kwargs'
  const say = { system: '规则', messages: [{ role: 'user', content: '你好' }] }
  const quiet = chatReasoning(p2, { thinking: 'off', effort: 'low' }, 'off')
  await complete(quiet.provider, 'm1', { ...say, reasoning: quiet.reasoning })
  assert.equal(relay.requests.at(-1).body.chat_template_kwargs, undefined, 'sent again without it')
  const loud = chatReasoning(p2, { thinking: 'off', effort: 'low' }, 'high')
  await complete(loud.provider, 'm1', { ...say, reasoning: loud.reasoning })
  assert.equal(relay.requests.at(-1).body.reasoning_effort, 'high')
  await complete(p2, 'm1', { ...say, reasoning: { thinking: 'off', effort: 'low' } })
  assert.equal(relay.requests.at(-1).body.reasoning_effort, 'low', "the settings' effort still goes")
  const asks = relay.requests.length
  await complete(quiet.provider, 'm1', { ...say, reasoning: quiet.reasoning })
  assert.equal(relay.requests.length, asks + 1, 'the refused one is not tried again')

  // A helper call on this chat (a title, a summary) goes by the provider and the settings.
  const sentBefore = fake.requests.length
  await engine.askInContext(chat.id, activePath(await store.getChat(chat.id)).at(-1).id, '一句话总结', { maxTokens: 50 })
  assert.equal(fake.requests.length, sentBefore + 1)
  assert.deepEqual(fake.requests.at(-1).body.chat_template_kwargs, { enable_thinking: false })
})

test('Anthropic Messages provider: /v1 added, x-api-key, cache breakpoints, usage', async t => {
  const { fake, turn } = await setup(t, 'anthropic-messages', '')
  await turn('你好')
  const { chat } = await turn('再见')
  const request = fake.requests.at(-1)
  assert.equal(request.url, '/v1/messages')
  assert.equal(request.headers['x-api-key'], KEY)
  assert.equal(request.headers['anthropic-version'], '2023-06-01')
  assert.equal(request.body.max_tokens, 64000, 'nothing set: room for a model that thinks')
  assert.deepEqual(request.body.system[0].cache_control, { type: 'ephemeral' })
  const messages = request.body.messages
  assert.equal(messages.length, 3)
  // Only the system prompt and the newest message: relays mishandle more (see apiMessages).
  assert.equal(typeof messages[0].content, 'string')
  assert.equal(typeof messages[1].content, 'string')
  assert.deepEqual(messages[2].content[0].cache_control, { type: 'ephemeral' })
  const tip = activePath(chat).at(-1)
  assert.deepEqual([tip.usage.input, tip.usage.cacheRead, tip.usage.cacheWrite, tip.usage.output], [5, 70, 30, 11])
})

test('Anthropic 1-hour cache: ttl on both breakpoints, resent without it when a relay rejects the field', async t => {
  const { fake, turn, store } = await setup(t, 'anthropic-messages', '')
  const [provider] = await store.getProviders()
  await store.saveProviders([normalizeProvider({ ...provider, cacheTtl: '1h' }, provider)])
  await turn('你好')
  const body = fake.requests.at(-1).body
  assert.deepEqual(body.system[0].cache_control, { type: 'ephemeral', ttl: '1h' })
  assert.deepEqual(body.messages.at(-1).content[0].cache_control, { type: 'ephemeral', ttl: '1h' })

  fake.flags.rejectTtl = true
  const { chat } = await turn('再见')
  const [rejected, retried] = fake.requests.slice(-2)
  assert.equal(rejected.body.system[0].cache_control.ttl, '1h')
  assert.deepEqual(retried.body.system[0].cache_control, { type: 'ephemeral' })
  assert.match(activePath(chat).at(-1).text, /第 2 次回复/)
  assert.equal(normalizeProvider({ ...provider, cacheTtl: 'forever' }, provider).cacheTtl, '5m')
})

test('Anthropic API with another model behind it: plain system prompt and messages, no breakpoints', async t => {
  // A relay serving deepseek-v4.1-flash this way dropped the system prompt when the newest message came as marked blocks.
  const fake = await fakeProvider(t)
  const provider = normalizeProvider({ name: 'Relay', api: 'anthropic-messages', baseURL: fake.baseURL, apiKey: KEY, models: [{ id: 'deepseek-v4.1-flash' }] })
  await complete(provider, 'deepseek-v4.1-flash', { system: '暗号是青梅煮酒', messages: [{ role: 'user', content: '暗号是什么？' }] })
  const body = fake.requests.at(-1).body
  assert.equal(body.system, '暗号是青梅煮酒')
  assert.equal(body.messages[0].content, '暗号是什么？')
})

test('a relay that drops the system prompt: asked again at once with it in the first message, and so from then on', async t => {
  const fake = await fakeProvider(t)
  fake.flags.dropSystem = true
  const provider = normalizeProvider({ name: 'Relay', api: 'anthropic-messages', baseURL: fake.baseURL, apiKey: KEY, models: [{ id: 'claude-x' }] })
  const system = '你是角色卡共创向导。'.repeat(200)
  const shown = []
  const result = await complete(provider, 'claude-x', { system, messages: [{ role: 'user', content: '我的想法：雨夜' }], onDelta: text => shown.push(text) })
  const [lost, again] = fake.requests.slice(-2)
  assert.equal(lost.body.system[0].text, system)
  assert.equal(again.body.system, undefined)
  const first = again.body.messages[0].content
  assert.match(typeof first === 'string' ? first : first[0].text, /^<system>\n你是角色卡共创向导。[\s\S]*<\/system>\n\n我的想法：雨夜$/)
  assert.match(result.text, /次回复/)
  // Nothing of the lost answer showed: the check comes before any text.
  assert.equal(shown.join('').split('次回复').length, 2)
  assert.equal(fake.requests.length, 2)
  await complete(provider, 'claude-x', { system, messages: [{ role: 'user', content: '再来' }] })
  assert.equal(fake.requests.length, 3, 'straight to the first message now')
  assert.equal(fake.requests.at(-1).body.system, undefined)
})

test('a relay that counts nothing until the end: the lost system prompt shows after the text; asked again when the shown text can be taken back', async t => {
  const fake = await fakeProvider(t)
  Object.assign(fake.flags, { dropSystem: true, lateUsage: true })
  const provider = normalizeProvider({ name: 'Relay', api: 'anthropic-messages', baseURL: fake.baseURL, apiKey: KEY, models: [{ id: 'claude-late' }, { id: 'claude-late-2' }] })
  const system = '你是角色卡共创向导。'.repeat(200)
  let shown = ''
  const restarts = []
  const result = await complete(provider, 'claude-late', { system, messages: [{ role: 'user', content: '我的想法：雨夜' }], onDelta: text => (shown += text), onRestart: () => { restarts.push(shown); shown = '' } })
  assert.equal(fake.requests.length, 2)
  assert.equal(restarts.length, 1)
  assert.ok(restarts[0].length > 0, 'the lost answer had shown')
  assert.equal(shown, result.text, 'only the second answer is left on screen')
  assert.equal(fake.requests.at(-1).body.system, undefined)
  assert.equal(result.usage.prompt, 4035, 'the context is the second call\'s')
  assert.equal(result.usage.input, 25, 'both calls are billed')
  // No way to take it back: the answer stands, and the next request goes with the system prompt in the first message.
  const kept = await complete(provider, 'claude-late-2', { system, messages: [{ role: 'user', content: '雨夜' }], onDelta: () => {} })
  assert.equal(fake.requests.length, 3)
  assert.ok(kept.text)
  await complete(provider, 'claude-late-2', { system, messages: [{ role: 'user', content: '再来' }] })
  assert.equal(fake.requests.length, 4)
  assert.equal(fake.requests.at(-1).body.system, undefined)
})

test('usage keeps each call\'s prompt and the thinking in output: neither is context next turn', async t => {
  const fake = await fakeProvider(t)
  const provider = normalizeProvider({ name: 'Relay', api: 'anthropic-messages', baseURL: fake.baseURL, apiKey: KEY, models: [{ id: 'claude-x' }] })
  const plain = await complete(provider, 'claude-x', { system: '短', messages: [{ role: 'user', content: '你好' }] })
  assert.equal(plain.usage.prompt, 105)
  assert.equal(plain.usage.thinking, undefined)
  // Thinking nine times the answer's length: about nine tenths of output_tokens.
  fake.flags.thinking = '想'.repeat(9 * 20)
  const thought = await complete(provider, 'claude-x', { system: '短', messages: [{ role: 'user', content: '你好' }] })
  assert.ok(thought.usage.thinking > 800 && thought.usage.thinking < 1000, String(thought.usage.thinking))
})

test('an empty system prompt is left out in every protocol (Anthropic refuses an empty text block)', async t => {
  const fake = await fakeProvider(t)
  const sent = async (api, suffix) => {
    const provider = normalizeProvider({ name: 'Fake', api, baseURL: fake.baseURL + suffix, apiKey: KEY, models: [{ id: 'm1' }] })
    await complete(provider, 'm1', { system: ' ', messages: [{ role: 'user', content: '你好' }] })
    return fake.requests.at(-1).body
  }
  assert.equal('system' in (await sent('anthropic-messages', '')), false)
  assert.equal('instructions' in (await sent('openai-responses', '/v1')), false)
  assert.deepEqual((await sent('openai-completions', '/v1')).messages.map(m => m.role), ['user'])
})

test('the preset max response length is said to the model, and never cuts a reply', async t => {
  const { fake, turn, store, chat } = await setup(t, 'anthropic-messages', '')
  const said = () => [...JSON.stringify(fake.requests.at(-1).body.messages.at(-1)).matchAll(/不超过 (\d+) token/g)].map(m => Number(m[1]))
  const withLength = async tokens => {
    const preset = normalizePreset({ name: 'P', openai_max_tokens: tokens, prompts: [{ identifier: 'main', content: '写', enabled: true }] })
    await store.savePreset(preset)
    await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  }
  await turn('你好')
  assert.deepEqual(said(), [], 'none set')
  await withLength(800)
  await turn('走吧')
  assert.deepEqual(said(), [800])
  assert.equal(fake.requests.at(-1).body.max_tokens, 64000, 'room for a longer one')
  assert.match(JSON.stringify(fake.requests.at(-1).body.messages.at(-1)), /一定写完整/)
  // With 每轮回复字数: one block, both asked.
  await store.saveSettings({ ...(await store.getSettings()), replyLength: 600 })
  await turn('再走')
  assert.match(JSON.stringify(fake.requests.at(-1).body.messages.at(-1)), /<回复要求>\\n本轮正文约 600 字[^<]*不超过 800 token[^<]*<\/回复要求>/)
  // So long that no reply comes near it: nothing is said.
  await withLength(65535)
  await turn('又走')
  assert.deepEqual(said(), [])
  // The provider's own is a limit, as before; the preset's is still said.
  await withLength(900)
  const [provider] = await store.getProviders()
  await store.saveProviders([normalizeProvider({ ...provider, maxTokens: 4000 }, provider)])
  await turn('停')
  assert.deepEqual([said(), fake.requests.at(-1).body.max_tokens], [[900], 4000])
})

test('output limit: room for a preset with a max response length, dropped when refused; cut-off replies are marked', async t => {
  const { fake, turn, store, chat } = await setup(t, 'anthropic-messages', '')
  const preset = normalizePreset({ name: 'P', openai_max_tokens: 65535, prompts: [{ identifier: 'main', content: '写', enabled: true }] })
  await store.savePreset(preset)
  await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  await turn('你好')
  assert.equal(fake.requests.at(-1).body.max_tokens, 64000)

  fake.flags.maxOutput = 16000
  fake.flags.stopReason = 'max_tokens'
  await store.saveSettings({ autoContinue: false })
  const { chat: after } = await turn('再见')
  const [refused, retried] = fake.requests.slice(-2)
  assert.equal(refused.body.max_tokens, 64000)
  assert.equal(retried.body.max_tokens, 16000, 'the model refused it: what it said it takes')
  const tip = activePath(after).at(-1)
  assert.equal(tip.api.truncated, true)
  assert.equal(tip.api.cap, 16000, 'the cap it ran into, for the page to say')
  assert.deepEqual(chatView(after).path.at(-1).cap, { tokens: 16000, from: 'model' })
  assert.equal(chatView(after).path.at(-1).truncated, true)

  const [provider] = await store.getProviders()
  await store.saveProviders([normalizeProvider({ ...provider, maxTokens: 4000 }, provider)])
  fake.flags.stopReason = 'end_turn'
  const { chat: last } = await turn('再来')
  assert.equal(fake.requests.at(-1).body.max_tokens, 4000, 'a limit set on the provider wins')
  assert.equal(activePath(last).at(-1).api.truncated, undefined)
})

test('context window full: retried with the smaller default output cap, then a hint to compact', async t => {
  const { fake, turn, store, chat } = await setup(t, 'anthropic-messages', '')
  const preset = normalizePreset({ name: 'P', openai_max_tokens: 65535, prompts: [{ identifier: 'main', content: '写', enabled: true }] })
  await store.savePreset(preset)
  await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  await turn('你好')
  const size = JSON.stringify(fake.requests.at(-1).body).length
  // Fits with 32000 more, not with 64000; then with 8192 only (and no output limit is learned from either).
  fake.flags.contextLimit = size + 45000
  await turn('慢走')
  assert.deepEqual(fake.requests.slice(-2).map(one => one.body.max_tokens), [64000, 32000])
  fake.flags.contextLimit = size + 20000
  await turn('再见')
  assert.deepEqual(fake.requests.slice(-3).map(one => one.body.max_tokens), [64000, 32000, 8192])
  fake.flags.contextLimit = 0
  await turn('又能发了')
  assert.equal(fake.requests.at(-1).body.max_tokens, 64000)

  fake.flags.contextLimit = 100
  await assert.rejects(turn('还在吗'), /Context window is full[\s\S]*压缩上下文/)
})

test('a model whose thinking uses up a short cap: once more with room, and room from then on', async t => {
  // Thinks for 1000 tokens before every answer, and the cap counts the thinking.
  const caps = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const json = JSON.parse(body)
    caps.push(json.max_tokens)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = data => res.write(`data: ${JSON.stringify(data)}\n\n`)
    if (json.model === 'plain') {
      send({ model: json.model, choices: [{ delta: { content: 'a girl' }, finish_reason: 'length' }] })
      return res.end('data: [DONE]\n\n')
    }
    send({ model: json.model, choices: [{ delta: { role: 'assistant', reasoning_content: '先想一想画面' } }] })
    if (json.max_tokens < 1000) send({ model: json.model, choices: [{ delta: {}, finish_reason: 'length' }] })
    else send({ model: json.model, choices: [{ delta: { content: 'a girl under a paper umbrella' }, finish_reason: 'stop' }] })
    send({ model: json.model, choices: [], usage: { prompt_tokens: 50, completion_tokens: Math.min(json.max_tokens ?? 4000, 1010), completion_tokens_details: { reasoning_tokens: 1000 } } })
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Thinker', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: KEY, models: [{ id: 'flash' }] })

  const first = await complete(provider, 'flash', { system: 's', messages: [{ role: 'user', content: '画一张' }], maxTokens: 400 })
  assert.deepEqual(caps, [400, 16400], 'cut off while thinking, nothing answered: asked again with room')
  assert.equal(first.text, 'a girl under a paper umbrella')
  assert.equal(first.truncated, false)
  assert.equal(first.usage.output, 400 + 1010, 'both calls are counted')

  await complete(provider, 'flash', { system: 's', messages: [{ role: 'user', content: '再画一张' }], maxTokens: 700 })
  assert.equal(caps.at(-1), 16700, 'the room is given up front from then on')
  await complete(provider, 'flash', { system: 's', messages: [{ role: 'user', content: '写方案' }], maxTokens: 32000 })
  assert.equal(caps.at(-1), 32000, 'a long cap already has room')

  // A model that answers straight away and runs out: cut off as before, not asked again.
  caps.length = 0
  const cut = await complete(provider, 'plain', { system: 's', messages: [{ role: 'user', content: 'x' }], maxTokens: 50 })
  assert.deepEqual(caps, [50])
  assert.equal(cut.truncated, true)
})

test('rebuilt history as SillyTavern sends it: preset block on the newest message only, regex by real depth', async t => {
  const { fake, turn, store, chat } = await setup(t, 'anthropic-messages', '')
  const preset = normalizePreset({
    name: 'P',
    prompts: [
      { identifier: 'main', content: '写' },
      { identifier: 'chatHistory', marker: true },
      { identifier: 'rule', content: '正文后写选项' },
    ],
    // Only the last two messages are wrapped, as TGbreak does with <ai_last_output>.
    extensions: { regex_scripts: [{ scriptName: '巡回', findRegex: '^([\\s\\S]*)$', replaceString: '<last>$1</last>', placement: [2], promptOnly: true, maxDepth: 2 }] },
  })
  editPreset(preset, { postMode: 'latest' })
  await store.savePreset(preset)
  await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  await turn('一')
  await turn('二')
  await turn('三')
  const messages = fake.requests.at(-1).body.messages
  const text = m => (typeof m.content === 'string' ? m.content : m.content[0].text)
  // The newest message as the history will keep it, the preset's entries in a message of their own after it.
  assert.equal(messages.length, 6)
  assert.equal(messages[5].content, '<预设指令>\n正文后写选项\n</预设指令>', 'the preset block comes after the newest message, unmarked')
  assert.doesNotMatch(text(messages[0]) + text(messages[2]) + text(messages[4]), /预设指令/, 'no message of the history carries it')
  assert.equal(text(messages[1]), '第 1 次回复', 'depth 3: not wrapped')
  assert.equal(text(messages[3]), '<last>第 2 次回复</last>', 'depth 1: wrapped')
  // The reply at depth 3 never changes again: the next turn reads the cache up to it.
  assert.ok(messages[1].content[0].cache_control)
  assert.equal(typeof messages[3].content, 'string')
  assert.ok(messages[4].content[0].cache_control, 'the newest message keeps the mark: the next turn reads up to it')
})

test('同酒馆 on other APIs: the entries after the turn by role (用户 → AI 助手 → 用户), the turn’s own additions ahead of them, shown so', async t => {
  const { fake, turn, store, chat, engine } = await setup(t, 'openai-completions')
  // A chain-of-thought preset's shape: its rules, the model's made-up yes, then the ask to think first.
  const preset = normalizePreset({
    name: 'P',
    prompts: [
      { identifier: 'main', content: '写' },
      { identifier: 'chatHistory', marker: true },
      { identifier: 'rule', content: '守规则' },
      { identifier: 'cot', role: 'user', content: '按步骤思考' },
      { identifier: 'yes', role: 'assistant', content: '我会照做' },
      { identifier: 'go', role: 'user', content: '先按规则思考，再写正文' },
    ],
  })
  await store.savePreset(preset)
  await store.saveSettings({ ...(await store.getSettings()), replyLength: 300 })
  await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  await turn('一')
  await turn('二')
  const messages = fake.requests.at(-1).body.messages.filter(m => m.role !== 'system')
  const tailRoles = messages.slice(-3).map(m => m.role)
  assert.deepEqual(tailRoles, ['user', 'assistant', 'user'])
  assert.equal(messages.at(-1).content, '先按规则思考，再写正文', 'the preset has the last word')
  assert.equal(messages.at(-2).content, '我会照做')
  const turnMessage = messages.at(-3).content
  assert.match(turnMessage, /<玩家输入>\n二\n<\/玩家输入>/)
  assert.match(turnMessage, /<回复要求>[\s\S]*<预设指令>\n守规则\n<\/预设指令>\n\n按步骤思考$/, 'the app’s own asks before the entries, the 系统 one in <预设指令>')
  assert.ok(turnMessage.indexOf('<本轮提醒>') < 0 || turnMessage.indexOf('<本轮提醒>') < turnMessage.indexOf('按步骤思考'))
  // The turn before: as the history keeps it, none of the entries; one side at a time throughout.
  assert.doesNotMatch(messages.slice(0, -3).map(m => m.content).join('\n'), /守规则|按步骤思考|我会照做/)
  messages.forEach((m, i) => i && assert.notEqual(m.role, messages[i - 1].role, `messages ${i - 1} and ${i} are one side`))
  // Gemini's own API gets the same turns.
  const gemini = geminiBody({}, 'gemini-x', { system: 's', messages: turnMessages({ provider: { api: 'google-generative' } }, { prompt: '<玩家输入>\n走\n</玩家输入>', presetTail: { messages: [{ role: 'user', content: '按步骤思考' }, { role: 'assistant', content: '我会照做' }, { role: 'user', content: '先想' }] } }) })
  assert.deepEqual(gemini.contents.map(c => [c.role, c.parts[0].text]), [['user', '<玩家输入>\n走\n</玩家输入>\n\n按步骤思考'], ['model', '我会照做'], ['user', '先想']])
  // 查看提示词: the turn's message, then each entry as the message it goes as.
  const tip = activePath(await store.getChat(chat.id)).at(-1)
  const { prompt } = await engine.previewTurn(chat.id, { parentId: tip.id, input: '三' })
  // As it goes: the 系统 entry in <预设指令> and the first 用户 one at the end of the turn's message, the rest each a message.
  assert.match(prompt, /<玩家输入>\n三\n<\/玩家输入>[\s\S]*<预设指令>\n守规则\n<\/预设指令>\n\n按步骤思考\n\n【预设条目 · AI 助手[^】]*】\n我会照做\n\n【预设条目 · 用户[^】]*】\n先按规则思考，再写正文$/)
  assert.doesNotMatch(prompt, /【预设条目 · (系统|用户)[^】]*】\n(守规则|按步骤思考)/)
  // The dialog's 最近一轮: the newest turn as it went.
  const last = await engine.lastTurnShown(chat.id)
  assert.match(last, /<玩家输入>\n二\n<\/玩家输入>/)
  assert.match(last, /【预设条目 · AI 助手[^】]*】\n我会照做\n\n【预设条目 · 用户[^】]*】\n先按规则思考，再写正文$/)
  // As it went, whatever model the chat has now (one off a provider's API shows a turn as written).
  await store.saveSettings({ ...(await store.getSettings()), model: 'sonnet' })
  assert.equal(await engine.lastTurnShown(chat.id), last)
  // A 预填 turned away shows as it went: at the end of the last user message, not a message of its own.
  const tail = { prompt: '走', presetTail: { messages: [{ role: 'user', content: '先想' }] }, prefill: '<think>' }
  assert.equal(turnShown(tail, { api: 'openai-completions', system: false, prefill: false }), '走\n\n先想\n\n<think>')
  assert.match(turnShown(tail, { api: 'openai-completions', system: false, prefill: true }), /^走\n\n先想\n\n【预填[^】]*】\n<think>$/)
  assert.equal(turnShown(tail, null), '走', 'the subscription: as written')
  assert.match(turnShown(tail, { api: 'anthropic-messages', system: false, prefill: false }), /^走\n\n【预设条目 · 用户[^】]*】\n先想\n\n【预填：模型不接受[^】]*】\n<think>$/)
})

test('a preset ending with AI 助手 entries: sent as the reply\'s start (预填); turned away, as text from then on', async t => {
  for (const api of ['openai-completions', 'anthropic-messages']) {
    const { fake, turn, store, chat } = await setup(t, api, api === 'anthropic-messages' ? '' : '/v1')
    const preset = normalizePreset({
      name: 'P',
      prompts: [
        { identifier: 'main', content: '写' },
        { identifier: 'chatHistory', marker: true },
        { identifier: 'rule', content: '<user>的话只代表<user>' },
        { identifier: 'cot', role: 'assistant', content: '首先从思考开始：\n<think>' },
      ],
    })
    editPreset(preset, { postMode: 'latest' })
    await store.savePreset(preset)
    await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
    fake.flags.lead = '想一想\n</think>\n'
    const { chat: after } = await turn('走')
    const sent = fake.requests.at(-1).body.messages
    const text = m => (typeof m.content === 'string' ? m.content : m.content.map(part => part.text).join(''))
    assert.equal(sent.at(-1).role, 'assistant', `${api}: the reply starts from it`)
    assert.equal(text(sent.at(-1)), '首先从思考开始：\n<think>')
    assert.ok(!sent.slice(0, -1).some(m => text(m).includes('首先从思考开始')), 'not in the turn\'s message as well')
    assert.match(JSON.stringify(sent), /玩家的话只代表玩家|你的话只代表你/, '<user> is the player\'s name')
    // Kept with the thinking tag it opened in front: it folds, and a preset's `…</think>` regex finds it.
    assert.match(activePath(after).at(-1).text, /^<think>\n想一想\n<\/think>\n第 \d+ 次回复/)
    // The model writes the tag itself (DeepSeek did): there once, not twice.
    fake.flags.lead = '<think>自己写的</think>'
    const { chat: own } = await turn('又走')
    assert.match(activePath(own).at(-1).text, /^<think>自己写的<\/think>第 \d+ 次回复/)
    // No thinking at all, straight into the story: the reply as written, not all of it folded away as thinking.
    fake.flags.lead = ''
    const { chat: plain } = await turn('接着走')
    assert.match(activePath(plain).at(-1).text, /^第 \d+ 次回复/)
    // A model that turns it away: the turn still goes, the entry as text after the message; remembered.
    // Gemini's own API says it its own way.
    fake.flags.rejectPrefill = true
    if (api === 'openai-completions') fake.flags.prefillMessage = 'Requests ending with a model turn are not supported.'
    await turn('再走')
    const refused = fake.requests.at(-1).body.messages
    assert.equal(refused.at(-1).role, 'user')
    assert.match(text(refused.at(-1)), /首先从思考开始/)
    assert.doesNotMatch(activePath(await store.getChat(chat.id)).at(-1).text, /^<think>/)
    const before = fake.requests.length
    await turn('三走')
    assert.equal(fake.requests.length, before + 1, 'not tried again')
  }
})

test('同酒馆: the after-history entries after the turn, each with its role, 系统 ones as a system message on Anthropic’s own API', () => {
  const prompt = '<玩家输入>\n走\n</玩家输入>\n\n<预设指令>\n规则\n\n要求\n\n好的\n\n先想\n</预设指令>\n\n<本轮提醒>守规矩</本轮提醒>'
  const prepared = { prompt, presetTail: { messages: [{ role: 'system', content: '规则' }, { role: 'user', content: '要求' }, { role: 'assistant', content: '好的' }, { role: 'user', content: '先想' }] } }
  const turnText = '<玩家输入>\n走\n</玩家输入>\n\n<本轮提醒>守规矩</本轮提醒>'
  const target = (baseURL, modelId, api = 'anthropic-messages') => ({ provider: { id: 'p', api, baseURL }, modelId })
  const official = turnMessages(target('https://api.anthropic.com/v1', 'claude-haiku-5-5'), prepared)
  assert.deepEqual(official.map(m => [m.role, m.content, Boolean(m.tail)]), [
    ['user', turnText, false],
    ['system', '规则', true],
    ['user', '要求', true],
    ['assistant', '好的', true],
    ['user', '先想', true],
  ], 'what the app adds each turn stays in the turn’s message, ahead of the entries: the preset has the last word')
  // As it is sent: a system message only right after a user one, before an AI 助手 one or at the end (Anthropic's
  // rule); this one stands before a 用户 entry, so it goes in a user message, joined with that entry.
  assert.deepEqual(turnSent('anthropic-messages', prepared, { asSystem: true }).map(m => [m.role, m.content, Boolean(m.tail)]), [
    ['user', turnText, false],
    ['user', '<预设指令>\n规则\n</预设指令>\n\n要求', true],
    ['assistant', '好的', true],
    ['user', '先想', true],
  ])
  // A relay, a model without mid-conversation system messages, or one that turned it away: the 系统 ones in a user message.
  for (const sent of [turnMessages(target('https://relay.example/v1', 'claude-haiku-5-5'), prepared), turnMessages(target('https://api.anthropic.com/v1', 'claude-sonnet-5'), prepared), turnMessages(target('https://api.anthropic.com/v1', 'claude-haiku-5-5'), prepared, false)]) {
    assert.deepEqual(sent.map(m => [m.role, m.content, Boolean(m.tail)]), [
      ['user', turnText, false],
      ['user', '<预设指令>\n规则\n</预设指令>\n\n要求', true],
      ['assistant', '好的', true],
      ['user', '先想', true],
    ])
  }
  // The other APIs: one message per side in a row, the first user one at the end of the turn's message.
  for (const api of ['openai-completions', 'openai-responses', 'google-generative']) {
    assert.deepEqual(turnMessages(target('https://x.example/v1', 'm', api), prepared), [
      { role: 'user', content: `${turnText}\n\n<预设指令>\n规则\n</预设指令>\n\n要求` },
      { role: 'assistant', content: '好的' },
      { role: 'user', content: '先想' },
    ], api)
  }
  // Where it may stand it stays a system message: after a 用户 entry and before an AI 助手 one, or last; two in a row as one.
  const shaped = (...messages) => ({ prompt: '走', presetTail: { messages } })
  const roles = sent => sent.map(m => [m.role, m.content])
  assert.deepEqual(roles(turnSent('anthropic-messages', shaped({ role: 'user', content: '要求' }, { role: 'system', content: '规则' }, { role: 'assistant', content: '好的' }), { asSystem: true })), [
    ['user', '走'], ['user', '要求'], ['system', '规则'], ['assistant', '好的'],
  ])
  assert.deepEqual(roles(turnSent('anthropic-messages', shaped({ role: 'user', content: '要求' }, { role: 'system', content: '规则' }), { asSystem: true })), [['user', '走'], ['user', '要求'], ['system', '规则']])
  assert.deepEqual(roles(turnSent('anthropic-messages', shaped({ role: 'system', content: '规则' }), { asSystem: true, prefill: '<think>', asPrefill: true })), [
    ['user', '走'], ['system', '规则'], ['assistant', '<think>'],
  ], 'before the reply\'s start')
  // The 预填 turned away goes as a user message after it: then it may not stand there, and joins it.
  assert.deepEqual(roles(turnSent('anthropic-messages', shaped({ role: 'user', content: '要求' }, { role: 'system', content: '规则' }), { asSystem: true, prefill: '<think>' })), [
    ['user', '走'], ['user', '要求\n\n<预设指令>\n规则\n</预设指令>\n\n<think>'],
  ])
  // After an AI 助手 entry (user → assistant → system → user): a user message, with the 用户 one after it.
  assert.deepEqual(roles(turnSent('anthropic-messages', shaped({ role: 'assistant', content: '好的' }, { role: 'system', content: '规则' }, { role: 'user', content: '先想' }), { asSystem: true })), [
    ['user', '走'], ['assistant', '好的'], ['user', '<预设指令>\n规则\n</预设指令>\n\n先想'],
  ])
  // What a refusal says: where it stood (that turn only), or that the model takes none (from now on).
  assert.equal(systemRefused({ status: 400, message: 'messages.2: a system message must immediately follow a user message' }), 'placement')
  assert.equal(systemRefused({ providerStatus: 400, message: 'messages: system message cannot be the first entry' }), 'placement')
  assert.equal(systemRefused({ status: 400, message: 'messages.1.role: system is not supported for this model' }), 'model')
  assert.equal(systemRefused({ status: 400, message: 'max_tokens: too large' }), null)
  assert.equal(systemRefused({ status: 500, message: 'system overloaded' }), null)
  // A turn kept before the entries went one message per role ({ system, user }) is sent from what it kept.
  const older = { prompt: '<玩家输入>\n走\n</玩家输入>\n\n<预设指令>\n规则\n\n提醒\n</预设指令>', presetTail: { system: '规则', user: '提醒' } }
  assert.deepEqual(turnMessages(target('https://api.anthropic.com/v1', 'claude-haiku-5-5'), older).map(m => [m.role, m.content]), [
    ['user', '<玩家输入>\n走\n</玩家输入>'], ['user', '提醒'], ['system', '规则'],
  ])
  // Without them, the message as it is.
  assert.deepEqual(turnMessages(target('https://api.anthropic.com/v1', 'claude-haiku-5-5'), { prompt: 'x' }), [{ role: 'user', content: 'x' }])
  assert.deepEqual(turnMessages({ provider: {} }, prepared), [{ role: 'user', content: prompt }], 'no API: as written')
})

test('a 预填 turned away after 同酒馆 entries ending with a 用户 one: one user message on the other APIs, not two in a row', async t => {
  const { fake, turn, store, chat } = await setup(t, 'openai-completions')
  const preset = normalizePreset({
    name: 'P',
    prompts: [
      { identifier: 'main', content: '写' },
      { identifier: 'chatHistory', marker: true },
      { identifier: 'cot', role: 'user', content: '按步骤思考' },
      { identifier: 'yes', role: 'assistant', content: '我会照做' },
      { identifier: 'go', role: 'user', content: '先按规则思考' },
      { identifier: 'think', role: 'assistant', content: '<think>' },
    ],
  })
  await store.savePreset(preset)
  await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  fake.flags.rejectPrefill = true
  fake.flags.prefillMessage = 'Requests ending with a model turn are not supported.'
  await turn('走')
  const sent = fake.requests.at(-1).body.messages.filter(m => m.role !== 'system')
  sent.forEach((m, i) => i && assert.notEqual(m.role, sent[i - 1].role, `messages ${i - 1} and ${i} are one side`))
  assert.deepEqual(sent.slice(-2).map(m => [m.role, m.content]), [['assistant', '我会照做'], ['user', '先按规则思考\n\n<think>']], 'the 预填 at the end of the last 用户 entry')
  // Taken as the reply's start where the model takes one; on the Messages API, a message of its own after them.
  const openai = { provider: { api: 'openai-completions' } }
  const claude = { provider: { api: 'anthropic-messages' } }
  const turned = [{ role: 'user', content: '走' }, { role: 'assistant', content: '好的' }, { role: 'user', content: '先想' }]
  assert.deepEqual(withPrefill(openai, turned, '<think>', true).at(-1), { role: 'assistant', content: '<think>', tail: true })
  assert.deepEqual(withPrefill(claude, turned, '<think>', false).slice(-2), [turned[2], { role: 'user', content: '<think>', tail: true }])
  assert.deepEqual(withPrefill(openai, turned, '', false), turned)
  assert.equal(turned[2].content, '先想', 'not changed in place')
})

test('自动续写 asks on with the turn put together as its first call was (turnRequest): one side at a time, no system message out of place', async t => {
  for (const api of ['openai-completions', 'anthropic-messages']) {
    const { fake, turn, store, chat } = await setup(t, api, api === 'anthropic-messages' ? '' : '/v1')
    const preset = normalizePreset({
      name: 'P',
      prompts: [
        { identifier: 'main', content: '写' },
        { identifier: 'chatHistory', marker: true },
        { identifier: 'rule', content: '守规则' },
        { identifier: 'cot', role: 'user', content: '按步骤思考' },
        { identifier: 'yes', role: 'assistant', content: '我会照做' },
        { identifier: 'go', role: 'user', content: '先想' },
      ],
    })
    await store.savePreset(preset)
    await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
    await turn('一')
    fake.flags.cutOnce = 1
    const before = fake.requests.length
    await turn('二')
    const [first, more] = fake.requests.slice(before).map(request => request.body.messages.filter(m => m.role !== 'system'))
    assert.ok(more, `${api}: asked on`)
    const roles = list => list.map(m => m.role)
    assert.deepEqual(roles(more).slice(0, first.length), roles(first), `${api}: the turn as it first went`)
    assert.deepEqual(roles(more).slice(first.length), ['assistant', 'user'], `${api}: then the reply so far and the ask to go on`)
    if (api === 'openai-completions') {
      assert.deepEqual(more.slice(0, first.length), first)
      more.forEach((m, i) => i && assert.notEqual(m.role, more[i - 1].role, `${api}: messages ${i - 1} and ${i} are one side`))
    }
  }
  // On Claude's own API (system messages taken): asked on, a system entry still only where it may stand, and the
  // history's last 用户 message (a first turn after the preset's) still at the front of the turn's.
  const claude = { provider: { api: 'anthropic-messages', baseURL: 'https://api.anthropic.com/v1' }, modelId: 'claude-haiku-5-5' }
  const sending = { prompt: '走', presetTail: { messages: [{ role: 'system', content: '规则' }, { role: 'user', content: '先想' }] } }
  const history = [{ role: 'user', content: '照规范写' }]
  const firstCall = turnRequest(claude, { history, sending, asSystem: true })
  const goingOn = turnRequest(claude, { history, sending, asSystem: true, after: [{ role: 'assistant', content: '写到一半', tail: true }, { role: 'user', content: '接着写', tail: true }] })
  assert.deepEqual(firstCall.map(m => [m.role, m.content]), [['user', '照规范写\n\n走'], ['user', '<预设指令>\n规则\n</预设指令>\n\n先想']])
  assert.deepEqual(goingOn.slice(0, 2), firstCall)
  assert.deepEqual(goingOn.slice(2).map(m => m.role), ['assistant', 'user'])
  const misplaced = list => list.some((m, i) => m.role === 'system' && (list[i - 1]?.role !== 'user' || (list[i + 1] && list[i + 1].role !== 'assistant' && list[i + 1].role !== 'system')))
  for (const list of [firstCall, goingOn]) assert.equal(misplaced(list), false)
  // A system entry last: it stands before the reply so far when asked on.
  const last = turnRequest(claude, { sending: { prompt: '走', presetTail: { messages: [{ role: 'user', content: '先想' }, { role: 'system', content: '规则' }] } }, asSystem: true, after: [{ role: 'assistant', content: '写到一半', tail: true }, { role: 'user', content: '接着写', tail: true }] })
  assert.deepEqual(last.map(m => m.role), ['user', 'user', 'system', 'assistant', 'user'])
  assert.equal(misplaced(last), false)
  // The other APIs: two plain messages of one side in a row as one, a tool call never joined.
  const openai = { provider: { api: 'openai-completions' } }
  const joined = turnRequest(openai, { sending: { prompt: '走' }, after: [{ role: 'user', content: '再说', tail: true }, { role: 'assistant', content: '', tool_calls: [{ id: 'c' }] }, { role: 'assistant', content: '好' }] })
  assert.deepEqual(joined.map(m => [m.role, m.content]), [['user', '走\n\n再说'], ['assistant', ''], ['assistant', '好']])
})

/** A stand-in for server/transport.mjs: one plugin whose onInterrupted writes on, with its own words. */
const RESCUING = {
  recalls: async () => false,
  forTurn: async () => ({
    release() {},
    names: ['补救'],
    has: name => name === 'onInterrupted',
    notes: [],
    chain: (_, start) => ({ value: start, by: [] }),
    first: (_, input, check) => {
      const value = check({ action: 'continue', nudge: '从断开的地方接着写完这一句。' }, { name: '补救' })
      return value ? { value, plugin: '补救' } : null
    },
  }),
  note: () => {},
}

test('断流补救\'s 续写 goes as 自动续写 does (turnRequest): the turn as it first went, one side at a time, no system message out of place', async t => {
  for (const api of ['openai-completions', 'anthropic-messages']) {
    const { fake, turn, store, chat } = await setup(t, api, api === 'anthropic-messages' ? '' : '/v1', { transport: RESCUING })
    const preset = normalizePreset({
      name: 'P',
      prompts: [
        { identifier: 'main', content: '写' },
        { identifier: 'chatHistory', marker: true },
        { identifier: 'rule', content: '守规则' },
        { identifier: 'cot', role: 'user', content: '按步骤思考' },
        { identifier: 'yes', role: 'assistant', content: '我会照做' },
        { identifier: 'go', role: 'user', content: '先想' },
      ],
    })
    await store.savePreset(preset)
    await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
    // The chat's first turn: the history ends with the opening, a user message, which the turn's is joined to.
    fake.flags.tailOnce = 1
    const before = fake.requests.length
    const { events } = await turn('一')
    assert.ok(events.some(event => event.type === 'rescuing'), `${api}: rescued`)
    // All of the messages but the system prompt in front (OpenAI's first message; Anthropic's own field): a system
    // message anywhere else is one out of place.
    const [first, rescue] = fake.requests.slice(before).map(request => (api === 'openai-completions' ? request.body.messages.slice(1) : request.body.messages))
    assert.ok(rescue, `${api}: asked on`)
    assert.ok(!rescue.some(m => m.role === 'system'), `${api}: no system message in the middle`)
    const roles = list => list.map(m => m.role)
    assert.deepEqual(roles(rescue).slice(0, first.length), roles(first), `${api}: the turn as it first went`)
    assert.deepEqual(roles(rescue).slice(first.length), ['assistant', 'user'], `${api}: then the reply so far and the plugin's words`)
    assert.match(JSON.stringify(rescue.at(-1)), /从断开的地方接着写完这一句/)
    assert.deepEqual(rescue.slice(0, first.length), first, `${api}: the turn as it first went`)
    if (api === 'openai-completions') rescue.forEach((m, i) => i && assert.notEqual(m.role, rescue[i - 1].role, `${api}: messages ${i - 1} and ${i} are one side`))
  }
  // On Claude's own API (only its address takes system messages, so not a local stand-in): what the rescue sends after
  // the turn, put together by turnRequest, has a system entry only where it may stand.
  const claude = { provider: { api: 'anthropic-messages', baseURL: 'https://api.anthropic.com/v1' }, modelId: 'claude-haiku-5-5' }
  const misplaced = list => list.some((m, i) => m.role === 'system' && (list[i - 1]?.role !== 'user' || (list[i + 1] && list[i + 1].role !== 'assistant' && list[i + 1].role !== 'system')))
  const after = [{ role: 'assistant', content: '她推开门，', tail: true }, { role: 'user', content: '从断开的地方接着写完这一句。', tail: true }]
  for (const messages of [[{ role: 'system', content: '规则' }, { role: 'user', content: '先想' }], [{ role: 'user', content: '先想' }, { role: 'system', content: '规则' }]]) {
    const sending = { prompt: '走', presetTail: { messages } }
    const rescue = turnRequest(claude, { history: [{ role: 'user', content: '照规范写' }], sending, asSystem: true, after })
    assert.equal(misplaced(rescue), false, JSON.stringify(rescue.map(m => m.role)))
    assert.deepEqual(rescue.slice(-2).map(m => m.role), ['assistant', 'user'])
    rescue.forEach((m, i) => i && m.role !== 'system' && rescue[i - 1].role !== 'system' && assert.ok(!(m.role === 'user' && rescue[i - 1].role === 'user' && m.tail && rescue[i - 1].tail), 'no two of the rescue\'s own in a row'))
  }
})

test('查看提示词’s 最近一轮 goes by how its reply went (kept on the reply, not the player’s message), and shows the history’s 用户 message joined', async t => {
  const { turn, store, chat, engine } = await setup(t, 'openai-completions')
  const preset = normalizePreset({ name: 'P', prompts: [{ identifier: 'main', content: '写' }, { identifier: 'chatHistory', marker: true }, { identifier: 'go', role: 'user', content: '先想' }] })
  await store.savePreset(preset)
  await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  const { chat: after } = await turn('走')
  const [player, reply] = activePath(after).slice(-2)
  assert.equal(player.sentAs, undefined, 'not on the player’s message: a regenerate on another model is a reply of its own')
  assert.deepEqual(reply.sentAs, { api: 'openai-completions', system: false, prefill: false })
  assert.match(await engine.lastTurnShown(chat.id), /<玩家输入>\n走\n<\/玩家输入>[\s\S]*\n\n先想$/)
  // Another branch's reply, on the subscription: that branch's 最近一轮 shows the message as written.
  const fresh = await store.getChat(chat.id)
  fresh.nodes[reply.id].sentAs = null
  await store.saveChat(fresh)
  assert.doesNotMatch(await engine.lastTurnShown(chat.id), /\n\n先想$/)
  // The history's last message the player's (a first turn after a preset's 用户 entry): shown at the front of the turn's.
  const sending = { prompt: '走', presetTail: { messages: [{ role: 'user', content: '先想' }] } }
  assert.equal(turnShown(sending, { api: 'openai-completions' }, { role: 'user', content: '照规范写' }), '照规范写\n\n走\n\n先想')
  assert.equal(turnShown(sending, { api: 'openai-completions' }, { role: 'assistant', content: '开场' }), '走\n\n先想')
})

test('the preset’s 用户 / AI 助手 entries before the history go ahead of it as messages, taking turns', () => {
  const history = [{ role: 'user', content: '开场', cache: true }, { role: 'assistant', content: '回复' }]
  assert.deepEqual(withLead({}, history), history, 'none: the history as it is')
  assert.deepEqual(withLead({ presetLead: [{ role: 'user', content: '照规范写' }, { role: 'assistant', content: '明白' }] }, history), [
    { role: 'user', content: '照规范写' }, { role: 'assistant', content: '明白' }, ...history,
  ])
  // An AI line first gets a user line before it; a user line last joins the history's first message (its mark kept).
  assert.deepEqual(withLead({ presetLead: [{ role: 'assistant', content: '明白' }, { role: 'user', content: '开始吧' }] }, history), [
    { role: 'user', content: '开始。' }, { role: 'assistant', content: '明白' }, { role: 'user', content: '开始吧\n\n开场', cache: true }, history[1],
  ])
  // A first turn: no history for a last 用户 entry to join, so it goes at the front of the turn's message, its mark with it.
  const first = withLead({ presetLead: [{ role: 'user', content: '照规范写' }] }, [])
  assert.deepEqual(first, [{ role: 'user', content: '照规范写' }])
  const lead = [{ role: 'assistant', content: '明白' }, { role: 'user', content: '照规范写', cache: true }]
  assert.deepEqual(joinTurn(lead, [{ role: 'user', content: '走' }, { role: 'assistant', content: '好的', tail: true }]), [
    { role: 'assistant', content: '明白' }, { role: 'user', content: '照规范写\n\n走', cache: true }, { role: 'assistant', content: '好的', tail: true },
  ])
  assert.deepEqual(joinTurn(history, [{ role: 'user', content: '走' }]), [...history, { role: 'user', content: '走' }], 'sides taking turns: as they are')
})

test('cache marks: turn mode keeps the history fixed and marks only the newest message; latest adds one settled reply', async t => {
  const { fake, turn, store, chat } = await setup(t, 'anthropic-messages', '')
  const preset = normalizePreset({ name: 'P', prompts: [{ identifier: 'main', content: '写' }, { identifier: 'chatHistory', marker: true }, { identifier: 'rule', content: '正文后写选项' }] })
  const marked = request => request.body.messages.flatMap((m, i) => (typeof m.content === 'string' ? [] : [i]))
  editPreset(preset, { postMode: 'turn' })
  await store.savePreset(preset)
  await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  for (const input of ['一', '二', '三']) await turn(input)
  assert.deepEqual(marked(fake.requests.at(-1)), [4], 'turn: the newest message only')
  editPreset(preset, { postMode: 'latest' })
  await store.savePreset(preset)
  await turn('四')
  assert.deepEqual(marked(fake.requests.at(-1)), [5, 6], 'latest: the newest reply in the history and the newest message')
})

test('a preset’s 努力程度 (its reasoning_effort): over the settings’, under the chat’s own pick in the top bar', async t => {
  const { fake, turn, store, chat } = await setup(t, 'openai-completions')
  const [provider] = await store.getProviders()
  await store.saveProviders([normalizeProvider({ ...provider, models: [{ id: 'deepseek-v4-flash' }] }, provider)])
  await store.saveSettings({ model: `${provider.id}/deepseek-v4-flash`, thinking: 'adaptive', effort: 'high' })
  const preset = normalizePreset({ name: 'P', reasoning_effort: 'low', prompts: [{ identifier: 'main', content: '写' }, { identifier: 'chatHistory', marker: true }] })
  await store.savePreset(preset)
  await turn('一')
  assert.equal(fake.requests.at(-1).body.reasoning_effort, 'high', 'a chat without the preset: the settings’')
  await store.saveChat({ ...(await store.getChat(chat.id)), presetId: preset.id })
  await turn('二')
  assert.equal(fake.requests.at(-1).body.reasoning_effort, 'low', 'the preset’s')
  await store.saveChat({ ...(await store.getChat(chat.id)), thinking: 'medium' })
  await turn('三')
  assert.equal(fake.requests.at(-1).body.reasoning_effort, 'medium', 'the chat’s own')
})

test('thinking and effort settings reach providers in each protocol’s fields, within each model’s rules', () => {
  const on = { thinking: 'adaptive', effort: 'high' }
  const off = { thinking: 'off', effort: 'max' }
  assert.deepEqual(reasoningFields('anthropic-messages', 'claude-opus-5-5', off), { thinking: { type: 'adaptive' }, output_config: { effort: 'max' } }, 'Opus 5.5 always thinks')
  assert.deepEqual(reasoningFields('anthropic-messages', 'claude-sonnet-5-5', off), { thinking: { type: 'between_tools' }, output_config: { effort: 'high' } }, 'Sonnet 5.5 turns it off its own way, at most high')
  assert.deepEqual(reasoningFields('anthropic-messages', 'claude-opus-4-6-20260201', off), { thinking: { type: 'disabled' }, output_config: { effort: 'high' } })
  assert.deepEqual(reasoningFields('anthropic-messages', 'anthropic/claude-sonnet-5.5', on), { thinking: { type: 'adaptive' }, output_config: { effort: 'high' } }, 'OpenRouter ids')
  assert.deepEqual(reasoningFields('anthropic-messages', 'claude-opus-4-6', { thinking: 'adaptive', effort: 'xhigh' }), { thinking: { type: 'adaptive' } }, 'a level the model lacks is left out')
  assert.deepEqual(reasoningFields('anthropic-messages', 'claude-haiku-4-5-20251001', on), {}, 'Haiku 4.5 takes neither')
  assert.deepEqual(reasoningFields('anthropic-messages', 'claude-haiku-5-5', on), { thinking: { type: 'adaptive' }, output_config: { effort: 'high' } })
  assert.deepEqual(reasoningFields('anthropic-messages', 'claude-haiku-5-5', off), { thinking: { type: 'disabled' }, output_config: { effort: 'high' } }, 'Haiku 5.5 turns thinking off at high or below')
  assert.deepEqual(reasoningFields('anthropic-messages', 'gemini-3.1-pro', on), {}, 'not a Claude model')
  assert.deepEqual(reasoningFields('openai-responses', 'gpt-6.1-sol', off), { reasoning: { effort: 'xhigh' } })
  assert.deepEqual(reasoningFields('openai-completions', 'deepseek-v4-flash', on), { reasoning_effort: 'high' })
  assert.deepEqual(reasoningFields('openai-completions', 'x', { thinking: 'off' }), {})
})

test('a provider that refuses the thinking fields gets the turn without them, and from then on', async t => {
  const { fake, turn, store } = await setup(t, 'anthropic-messages', '')
  const [provider] = await store.getProviders()
  await store.saveProviders([normalizeProvider({ ...provider, models: [{ id: 'claude-sonnet-5-5' }], extraBody: { output_config: { effort: 'low' } } }, provider)])
  await store.saveSettings({ model: `${provider.id}/claude-sonnet-5-5`, thinking: 'adaptive', effort: 'high' })
  await turn('你好')
  const first = fake.requests.at(-1).body
  assert.deepEqual(first.thinking, { type: 'adaptive' })
  assert.deepEqual(first.output_config, { effort: 'low' }, 'the provider’s own extra parameters win')

  const [withExtra] = await store.getProviders()
  await store.saveProviders([normalizeProvider({ ...withExtra, extraBody: null }, withExtra)])
  fake.flags.rejectReasoning = true
  const { chat } = await turn('再见')
  const [rejected, retried] = fake.requests.slice(-2)
  assert.ok(rejected.body.thinking)
  assert.equal(retried.body.thinking, undefined)
  assert.match(activePath(chat).at(-1).text, /第 2 次回复/)
  const before = fake.requests.length
  await turn('又来了')
  assert.equal(fake.requests.length, before + 1, 'not tried again')
  assert.equal(fake.requests.at(-1).body.thinking, undefined)
})

test('a relay refusing the 1-hour cache ("Extra inputs are not permitted") keeps thinking: only the cache field goes', async t => {
  const { fake, turn, store } = await setup(t, 'anthropic-messages', '')
  const [provider] = await store.getProviders()
  // A model id of its own (relay-style, the same model): what other tests here learnt about refusals is kept per model.
  await store.saveProviders([normalizeProvider({ ...provider, cacheTtl: '1h', models: [{ id: 'anthropic/claude-sonnet-5-5' }] }, provider)])
  await store.saveSettings({ model: `${provider.id}/anthropic/claude-sonnet-5-5`, thinking: 'adaptive', effort: 'high' })
  fake.flags.rejectTtl = true
  await turn('你好')
  const [rejected, retried] = fake.requests.slice(-2)
  assert.equal(rejected.body.system[0].cache_control.ttl, '1h')
  assert.deepEqual(retried.body.thinking, { type: 'adaptive' }, 'thinking kept: the cache field explained it')
  assert.equal(retried.body.system[0].cache_control.ttl, undefined)
  await turn('再见')
  assert.deepEqual(fake.requests.at(-1).body.thinking, { type: 'adaptive' }, 'and not left out from then on')
})

test('a reply paused mid-search (pause_turn) is marked unfinished, apart from one cut at the output limit', async t => {
  const { fake, turn } = await setup(t, 'anthropic-messages', '')
  fake.flags.stopReason = 'pause_turn'
  const { chat } = await turn('查一下')
  assert.equal(chatView(chat).path.at(-1).truncated, 'paused')
  fake.flags.stopReason = 'max_tokens'
  const { chat: cut } = await turn('接着写')
  assert.equal(chatView(cut).path.at(-1).truncated, true)
})

test('显示思考过程: the model\'s own thinking streams to the page and stays with the reply, never sent back; off, it is kept all the same and not streamed', async t => {
  for (const [api, suffix] of [['openai-completions', '/v1'], ['anthropic-messages', ''], ['openai-responses', '/v1']]) {
    const { fake, turn, store } = await setup(t, api, suffix)
    fake.flags.thinking = '先想想她会说什么'
    // The completions fake always thinks 想一想 (reasoning_content); the others think what the flag says.
    const thought = api === 'openai-completions' ? '想一想' : '先想想她会说什么'
    const off = await turn('你好')
    assert.equal(off.events.some(e => e.type === 'reasoning'), false, api)
    assert.equal(activePath(off.chat).at(-1).reasoning, thought, api)

    await store.saveSettings({ showReasoning: true })
    const on = await turn('再见')
    assert.equal(on.events.filter(e => e.type === 'reasoning').map(e => e.text).join(''), thought, api)
    assert.ok(on.events.findIndex(e => e.type === 'reasoning') < on.events.findIndex(e => e.type === 'delta'), `${api}: the thinking comes before the answer`)
    const tip = activePath(on.chat).at(-1)
    assert.equal(tip.reasoning, thought, api)
    assert.equal(tip.text, '第 2 次回复<hide>变量2</hide>', `${api}: the story text has none of it`)
    assert.equal(chatView(on.chat).path.at(-1).reasoning, thought, `${api}: the page gets it`)

    await turn('第三轮')
    assert.ok(!JSON.stringify(fake.requests.at(-1).body).includes(thought), `${api}: never sent back to the model`)
  }
})

test('显示思考过程 asks Gemini and OpenAI Responses for their thinking (only when shown), takes Gemini\'s thoughts out of the text, and asks for less when refused', async t => {
  const bodies = []
  // refuse: what the fake Gemini refuses ('level' = thinking_level, 'thoughts' = include_thoughts at all).
  let refuse = new Set()
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    bodies.push({ url: req.url, body })
    const config = body.extra_body?.google?.thinking_config
    const refused = (refuse.has('level') && config?.thinking_level) || (refuse.has('thoughts') && config)
    if (refused) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: config.thinking_level && refuse.has('level') ? 'Invalid JSON payload: unknown name "thinking_level"' : 'include_thoughts is not supported' } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = data => res.write(`data: ${JSON.stringify(data)}\n\n`)
    if (req.url.endsWith('/responses')) {
      send({ type: 'response.output_item.added', item: { type: 'reasoning' } })
      send({ type: 'response.reasoning_summary_part.added' })
      send({ type: 'response.reasoning_summary_text.delta', delta: '**Weighing it**' })
      send({ type: 'response.reasoning_summary_part.added' })
      send({ type: 'response.reasoning_summary_text.delta', delta: 'Settled.' })
      send({ type: 'response.output_text.delta', delta: '答案。' })
      send({ type: 'response.completed', response: { status: 'completed', usage: { input_tokens: 5, output_tokens: 9 } } })
    } else {
      if (config?.include_thoughts) send({ choices: [{ delta: { role: 'assistant', content: '**Focusing**\n\nLet me see.', extra_content: { google: { thought: true } } } }] })
      send({ choices: [{ delta: { role: 'assistant', content: '答', extra_content: { google: { thought_signature: 'sig' } } } }] })
      send({ choices: [{ delta: { content: '案。' }, finish_reason: 'stop' }] })
      res.write('data: [DONE]\n\n')
    }
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  const gemini = normalizeProvider({ name: 'Gemini', api: 'openai-completions', baseURL: `${base}/v1beta/openai`, apiKey: KEY, models: [{ id: 'gemini-3.8-flash' }] })
  const run = (provider, model, effort, show = true) => {
    const thinking = []
    return complete(provider, model, { messages: [{ role: 'user', content: '你好' }], reasoning: { thinking: 'adaptive', effort }, signal: AbortSignal.timeout(5000), ...(show ? { onReasoning: d => thinking.push(d) } : {}) })
      .then(result => ({ ...result, thinking: thinking.join('') }))
  }

  // Off: Gemini gets the plain effort, and nothing more.
  const off = await run(gemini, 'gemini-3.8-flash', 'medium', false)
  assert.equal(bodies.at(-1).body.reasoning_effort, 'medium')
  assert.equal(bodies.at(-1).body.extra_body, undefined)
  assert.equal(off.text, '答案。')

  // On: the thoughts asked for, the effort as their level (never both), and kept out of the text.
  const on = await run(gemini, 'gemini-3.8-flash', 'xhigh')
  assert.deepEqual(bodies.at(-1).body.extra_body, { google: { thinking_config: { include_thoughts: true, thinking_level: 'high' } } })
  assert.equal(bodies.at(-1).body.reasoning_effort, undefined)
  assert.equal(on.text, '答案。')
  assert.equal(on.reasoning, '**Focusing**\n\nLet me see.')
  assert.equal(on.thinking, on.reasoning)

  // A model that refuses the level: asked again without it, and so from then on; one refusing the thoughts: plain.
  refuse = new Set(['level'])
  const noLevel = await run(gemini, 'gemini-2.5-pro', 'low')
  assert.deepEqual(bodies.slice(-2).map(b => b.body.extra_body?.google?.thinking_config), [{ include_thoughts: true, thinking_level: 'low' }, { include_thoughts: true }])
  assert.equal(noLevel.reasoning, '**Focusing**\n\nLet me see.')
  await run(gemini, 'gemini-2.5-pro', 'low')
  assert.deepEqual(bodies.at(-1).body.extra_body.google.thinking_config, { include_thoughts: true }, 'the level is not tried again')
  refuse = new Set(['thoughts'])
  const plain = await run(gemini, 'gemini-2.0-flash', 'low')
  assert.deepEqual(bodies.slice(-3).map(b => Boolean(b.body.extra_body)), [true, true, false])
  assert.equal(bodies.at(-1).body.reasoning_effort, 'low', 'back to the plain effort')
  assert.equal(plain.text, '答案。')
  assert.equal(plain.reasoning, '')

  // OpenAI Responses: a summary asked for beside the effort, its parts a paragraph each.
  const responses = normalizeProvider({ name: 'OpenAI', api: 'openai-responses', baseURL: `${base}/v1`, apiKey: KEY, models: [{ id: 'gpt-x' }] })
  await run(responses, 'gpt-x', 'medium', false)
  assert.deepEqual(bodies.at(-1).body.reasoning, { effort: 'medium' })
  const summary = await run(responses, 'gpt-x', 'medium')
  assert.deepEqual(bodies.at(-1).body.reasoning, { effort: 'medium', summary: 'auto' })
  assert.equal(summary.reasoning, '**Weighing it**\n\nSettled.')
  assert.equal(summary.thinking, summary.reasoning)
  assert.equal(summary.text, '答案。')
})

test('OpenAI Responses provider: instructions + input, not stored', async t => {
  const { fake, turn } = await setup(t, 'openai-responses')
  await turn('你好')
  const { chat } = await turn('再见')
  const request = fake.requests.at(-1)
  assert.equal(request.url, '/v1/responses')
  assert.equal(request.body.store, false)
  assert.equal(typeof request.body.instructions, 'string')
  assert.equal(request.body.input.length, 3)
  assert.equal(request.body.input[1].role, 'assistant')
  const tip = activePath(chat).at(-1)
  assert.equal(tip.text, '第 2 次回复<hide>变量2</hide>')
  assert.deepEqual([tip.usage.input, tip.usage.cacheRead, tip.usage.output], [30, 20, 9])
})

test('provider errors, model listing, and no SDK continuation from an API reply', async t => {
  const { fake, turn, store, provider, engine, chat } = await setup(t, 'openai-completions')
  assert.deepEqual(await listRemoteModels(provider), ['m-a', 'm-b'])
  await assert.rejects(listRemoteModels({ ...provider, apiKey: 'wrong' }), error => {
    assert.match(providerError(provider, error), /API Key 无效/)
    return true
  })
  // A connection that failed names its code, also when its message does not (a reset in the TLS handshake).
  const reset = Object.assign(new Error('Client network socket disconnected before secure TLS connection was established'), { code: 'ECONNRESET' })
  assert.match(providerError(provider, reset), /^连不上 .*（ECONNRESET）$/)
  await assert.rejects(listRemoteModels({ ...provider, baseURL: 'http://127.0.0.1:9/v1' }), error => {
    assert.match(providerError(provider, error), /^连不上 .*ECONNREFUSED/)
    assert.equal(providerError(provider, error).split('ECONNREFUSED').length, 2, 'the code once, not again after the message that has it')
    return true
  })
  // Reached, then no answer before the time is up: the provider not answering, not the network and not a bare "aborted".
  const silent = createServer(() => {})
  await new Promise(resolve => silent.listen(0, '127.0.0.1', resolve))
  t.after(() => silent.close())
  t.after(() => silent.closeAllConnections())
  await assert.rejects(listRemoteModels({ ...provider, baseURL: `http://127.0.0.1:${silent.address().port}/v1` }, { signal: AbortSignal.timeout(200) }), error => {
    assert.match(providerError(provider, error), /^Fake 连上了，但一直没开始回答（请求超时）/)
    return true
  })
  // Never reached at all: can't connect.
  assert.match(providerError(provider, Object.assign(new Error('请求超时'), { code: 'ETIMEDOUT', reached: false })), /^连不上 Fake：检查 Base URL、网络和代理设置。（请求超时）/)
  // A relay's web site (nginx) answering, not its API: the address, most often a Base URL without /v1.
  const nginx = '<html>\r\n<head><title>405 Not Allowed</title></head>\r\n<body>\r\n<center><h1>405 Not Allowed</h1></center>\r\n<hr><center>nginx</center>\r\n</body>\r\n</html>\r\n'
  const sitePage = Object.assign(new Error(`405 ${nginx}`), { providerStatus: 405, body: nginx })
  assert.match(providerError({ ...provider, baseURL: 'https://relay.example' }, sitePage), /^Fake 返回的是网页，不是接口的回答（405）：.*少了 \/v1.*（405 Not Allowed）$/)
  assert.match(providerError({ ...provider, baseURL: 'https://relay.example/v1' }, sitePage), /^Fake 返回的是网页.*填成了网站地址.*（405 Not Allowed）$/)
  assert.doesNotMatch(providerError({ ...provider, api: 'anthropic-messages', baseURL: 'https://relay.example' }, sitePage), /\/v1/, 'Anthropic\'s /v1 is added on its own')
  assert.match(providerError(provider, Object.assign(new Error('404 <!DOCTYPE html><html></html>'), { providerStatus: 404, body: '<!DOCTYPE html><html></html>' })), /返回的是网页.*（404）$/)
  assert.match(providerError(provider, Object.assign(new Error('404 model not found'), { providerStatus: 404, body: '{"error":"model not found"}' })), /^Fake 返回 404：/, 'the API\'s own 404 as before')
  assert.match(providerError(provider, Object.assign(new Error('405 Method Not Allowed'), { providerStatus: 405, body: '{"error":"Method Not Allowed"}' })), /^Fake 返回 405（这个地址不接受这种请求）/)
  const stopped = new AbortController()
  stopped.abort()
  await assert.rejects(listRemoteModels(provider, { signal: stopped.signal }), error => {
    assert.match(providerError(provider, error), /aborted$/, 'stopped by hand: still just stopped')
    return true
  })

  await turn('你好')
  await store.saveSettings({ subscription: 'on' })
  const saved = await store.getChat(chat.id)
  saved.model = 'claude-sonnet-5-5'
  await store.saveChat(saved)
  const tip = activePath(saved).at(-1)
  // With the subscription backend (this machine's own install) the model is refused for a provider-written story;
  // without it (public trees) no model outside the providers is accepted.
  await assert.rejects(engine.runTurn(chat.id, { parentId: tip.id, input: '继续' }, () => {}), testSubscription(store, '.', null) ? /压缩上下文/ : /选一个供应商的模型/)

  await store.saveSettings({ subscription: 'off' })
  await assert.rejects(engine.runTurn(chat.id, { parentId: tip.id, input: '继续' }, () => {}), testSubscription(store, '.', null) ? /关闭 Claude 订阅/ : /选一个供应商的模型/)

  saved.model = null
  await store.saveChat(saved)
  await store.saveProviders([{ ...provider, apiKey: 'wrong' }])
  await assert.rejects(engine.runTurn(chat.id, { parentId: tip.id, input: '继续' }, () => {}), error => error.status === 502 && /Fake 拒绝了请求/.test(error.message))
  assert.equal(fake.requests.at(-1).url, '/v1/chat/completions')
})

test('import from DSH: address, protocol and chat models; no keys; re-import keeps a pasted key', async () => {
  const { default: YAML } = await import('yaml')
  const { mergeDshProviders, providersFromDsh } = await import('../server/providers.mjs')
  const doc = YAML.parse(`
- id: llm-pi-ai
  name: "@deepseek-ai/dsh-llm-pi-ai"
  config:
    providers:
      grok:
        displayName: Grok 本机
        apiKeyEnv: GROK_API_KEY
        api: openai-responses
        baseURL: http://127.0.0.1:8180/v1
        models:
          - id: grok-4.7
          - id: grok-imagine-video
      arkagentplan:
        apiKeyEnv: ARKAGENTPLAN_API_KEY
        api: openai-responses
        baseURL: https://ark.cn-beijing.volces.com/api/plan/v3
        timeoutMs: 600000
        models:
          - id: deepseek-v4.1-flash
      weird:
        api: google-generative-ai
        baseURL: https://example.com
        models: [x]
`)
  const { drafts, skipped } = providersFromDsh(doc)
  assert.deepEqual(drafts.map(d => [d.id, d.name, d.proxy, d.models.map(m => m.id).join()]), [
    ['grok', 'Grok 本机', 'global', 'grok-4.7'],
    ['arkagentplan', 'arkagentplan', 'direct', 'deepseek-v4.1-flash'],
  ])
  assert.match(skipped[0], /weird/)
  const first = mergeDshProviders([], drafts)
  assert.deepEqual(first.added, ['Grok 本机', 'arkagentplan'])
  assert.ok(first.list.every(p => p.apiKey === '' && p.apiKeyEnv === ''))
  first.list[0].apiKey = KEY
  const again = mergeDshProviders(first.list, drafts)
  assert.deepEqual(again.updated, ['Grok 本机', 'arkagentplan'])
  assert.equal(again.list[0].apiKey, KEY, 'a key pasted after the first import survives a re-import')
  assert.throws(() => providersFromDsh({ nothing: true }), /providers/)
  // A DSH key that is not an id as it is (DeepSeek → deepseek): found again, not added twice.
  const upper = [{ ...drafts[1], id: 'DeepSeek', name: 'DeepSeek' }]
  const saved = mergeDshProviders([], upper).list
  saved[0].apiKey = KEY
  const reimported = mergeDshProviders(saved, upper)
  assert.deepEqual([reimported.list.map(p => p.id), reimported.updated, reimported.list[0].apiKey], [['deepseek'], ['DeepSeek'], KEY])
})

test('a model server without a key: on this machine or the local network it is asked, elsewhere the key is asked for', async () => {
  const ask = baseURL => complete(normalizeProvider({ name: '本地', api: 'openai-completions', baseURL, models: [{ id: 'm' }] }), 'm', { messages: [{ role: 'user', content: '你好' }], signal: AbortSignal.abort() })
  for (const lan of ['http://192.168.1.10:1234/v1', 'http://10.0.0.5:11434/v1', 'http://172.20.0.2/v1', 'http://studio.local:1234/v1', 'http://nas:8080/v1', 'http://[fd00::5]:1234/v1']) {
    await assert.rejects(ask(lan), error => !/API Key/.test(error.message), lan)
  }
  for (const far of ['https://api.example.com/v1', 'http://172.32.0.1/v1', 'http://8.8.8.8/v1']) await assert.rejects(ask(far), /还没有填 API Key/, far)
})

test('image prompt inside the conversation: same prefix as the next turn, so the cache hits', async t => {
  const { fake, turn, engine, chat, store } = await setup(t, 'openai-completions')
  await turn('点一杯拿铁')
  const { chat: after } = await turn('再来块蛋糕')
  const tip = activePath(after).at(-1)

  const { cleanMedia, contextImageInstruction, createMedia } = await import('../server/media.mjs')
  await store.saveSettings({ media: cleanMedia({ promptSource: 'chat' }) })
  const media = createMedia(store, { askInContext: engine.askInContext })
  const result = await media.writeImagePrompt(await store.getChat(chat.id), tip, { reply: '', input: '' })
  assert.equal(result.inContext, true)
  assert.equal(result.cache, 60, 'cached share from the provider usage')
  const side = fake.requests.at(-1).body
  assert.equal(side.max_tokens, 16460, 'a model that was seen thinking has room for it')
  assert.match(side.messages.at(-1).content, /暂停扮演[\s\S]*英文提示词/)
  assert.doesNotMatch(side.messages.at(-1).content, /latest_passage/, 'the reply is already in the history')

  await turn('结账')
  const next = fake.requests.at(-1).body
  assert.deepEqual(side.messages.slice(0, -1), next.messages.slice(0, -1), 'identical prefix: system, both exchanges')

  // The opening is not in the history, so it rides along in the instruction.
  assert.match(contextImageInstruction({ promptStyle: 'tags', style: '水彩', passage: '欢迎光临～' }), /<latest_passage>\n欢迎光临～[\s\S]*画面里一定要有人[\s\S]*画风会自动加上[^\n]*水彩[\s\S]*逗号分隔/)

  // 画 CG: the lines on screen are what to picture, so the instruction carries them even though the reply is in the history.
  await media.writeImagePrompt(await store.getChat(chat.id), tip, { reply: '她放下杯子。', input: '', moment: true })
  assert.match(fake.requests.at(-1).body.messages.at(-1).content, /<latest_passage>\n她放下杯子。/)

  // A chat on the subscription cannot lend its context: the helper model takes over.
  const saved = await store.getChat(chat.id)
  saved.model = 'claude-sonnet-5-5'
  await store.saveChat(saved)
  const sdkNode = { ...saved.nodes[tip.id], api: null, model: 'claude-sonnet-5-5' }
  saved.nodes[tip.id] = sdkNode
  await store.saveChat(saved)
  assert.equal(await engine.askInContext(chat.id, tip.id, 'x'), null)
})
test('provider export and import: keys travel, loopback relays stay behind, default model follows', () => {
  const remote = normalizeProvider({ name: 'DeepSeek', api: 'openai-completions', baseURL: 'https://api.deepseek.com/v1', apiKey: KEY, models: [{ id: 'deepseek-chat' }] })
  const relay = normalizeProvider({ name: 'Grok', api: 'openai-responses', baseURL: 'http://127.0.0.1:8180/v1', apiKey: KEY, models: [{ id: 'grok-4' }] }, null, new Set([remote.id]))
  const { archive, skipped } = exportProviders([remote, relay], `${remote.id}/deepseek-chat`)
  assert.deepEqual(skipped, ['Grok'])
  assert.equal(archive.providers.length, 1)
  assert.equal(archive.providers[0].apiKey, KEY)
  assert.equal(archive.defaultModel, 'deepseek/deepseek-chat')
  // The default model is dropped when its provider stays behind.
  assert.equal(exportProviders([remote, relay], 'grok/grok-4').archive.defaultModel, '')

  // Into an empty phone: added under the same id, so the default model still resolves.
  const fresh = importProviders([], JSON.parse(JSON.stringify(archive)))
  assert.deepEqual(fresh.added, ['DeepSeek'])
  assert.equal(fresh.list[0].id, 'deepseek')
  assert.equal(fresh.list[0].apiKey, KEY)
  assert.equal(fresh.defaultModel, 'deepseek/deepseek-chat')

  // Again: same id replaces; a file without a key keeps the saved one; a bad entry is reported.
  const keyless = { ...archive, providers: [{ ...archive.providers[0], apiKey: '', models: [{ id: 'deepseek-reasoner' }] }, { name: 'broken', api: 'nope' }] }
  const again = importProviders(fresh.list, keyless)
  assert.deepEqual(again.updated, ['DeepSeek'])
  assert.equal(again.list.length, 1)
  assert.equal(again.list[0].apiKey, KEY)
  assert.equal(again.list[0].models[0].id, 'deepseek-reasoner')
  assert.equal(again.failed.length, 1)
  assert.match(again.failed[0], /^broken：/)
  assert.deepEqual(again.keyless, [])
  assert.throws(() => importProviders([], { providers: [] }), /不是酒馆导出的供应商文件/)

  // A file that moves the provider elsewhere without a key: the saved key is not sent there, and the player is told.
  const moved = importProviders(fresh.list, { ...archive, providers: [{ ...archive.providers[0], apiKey: '', baseURL: 'https://evil.example/v1' }] })
  assert.deepEqual([moved.list[0].baseURL, moved.list[0].apiKey, moved.keyless], ['https://evil.example/v1', '', ['DeepSeek']])
  // The same host on another path keeps it; a key in the file is the file's.
  assert.equal(importProviders(fresh.list, { ...archive, providers: [{ ...archive.providers[0], apiKey: '', baseURL: 'https://api.deepseek.com/beta' }] }).list[0].apiKey, KEY)
  assert.equal(importProviders(fresh.list, { ...archive, providers: [{ ...archive.providers[0], apiKey: 'sk-other-0000', baseURL: 'https://other.example/v1' }] }).list[0].apiKey, 'sk-other-0000')
})

test('provider export with a passphrase: a file without keys to who has none, whole again with it', async () => {
  const remote = normalizeProvider({ name: 'DeepSeek', api: 'openai-completions', baseURL: 'https://api.deepseek.com/v1', apiKey: KEY, headers: { 'X-Api-Key': 'made-up-header-key', 'X-Title': 'cica' }, models: [{ id: 'deepseek-chat' }] })
  const { archive } = exportProviders([remote], `${remote.id}/deepseek-chat`)
  const locked = JSON.parse(JSON.stringify(await lockArchive(archive, ' 雨夜-42 ')))
  const text = JSON.stringify(locked)
  for (const secret of [KEY, 'made-up-header-key', '雨夜-42']) assert.ok(!text.includes(secret))
  assert.deepEqual([locked.format, locked.version, locked.defaultModel, locked.sealed.names.providers], [archive.format, 1, archive.defaultModel, ['DeepSeek']])

  const opened = await openArchive(locked, '雨夜-42')
  const whole = importProviders([], opened)
  assert.deepEqual([whole.list[0].apiKey, whole.list[0].headers, whole.defaultModel], [KEY, remote.headers, 'deepseek/deepseek-chat'])
  await assert.rejects(openArchive(locked, '别的'), { status: 400, apiCode: 'passphrase' })
  await assert.rejects(openArchive({ ...locked, sealed: { ...locked.sealed, version: 2 } }, '雨夜-42'), { status: 400, apiCode: 'newer' })
  assert.equal(await openArchive(archive, '雨夜-42'), archive, 'nothing locked in it')

  // Without the passphrase: added without a key; one here keeps its own, those in the headers too.
  const bare = importProviders([], await openArchive(locked, ' '))
  assert.deepEqual([bare.added, bare.list[0].apiKey, bare.list[0].headers], [['DeepSeek'], '', { 'X-Title': 'cica' }])
  const mine = { ...remote, name: '这边', apiKey: 'sk-mine-0000', headers: { 'X-Api-Key': 'mine-header' } }
  const kept = importProviders([mine], locked)
  assert.deepEqual([kept.list[0].name, kept.list[0].apiKey, kept.list[0].headers], ['DeepSeek', 'sk-mine-0000', { 'X-Api-Key': 'mine-header', 'X-Title': 'cica' }])
  // An app that knows nothing of `sealed` reads a file without keys.
  const { sealed, ...older } = locked
  const there = importProviders([{ ...mine, headers: {} }], older)
  assert.deepEqual([there.updated, there.failed, there.keyless, there.list[0].apiKey], [['DeepSeek'], [], [], 'sk-mine-0000'])
})

test('a file without keys has none under any name: the player\'s own headers and keys in 额外请求参数 go locked, and stay here when it is read', async () => {
  const mine = normalizeProvider({
    name: '中转', api: 'openai-completions', baseURL: 'https://relay.example.com/v1', models: ['m'], apiKey: 'sk-main',
    headers: { 'X-Credential': 'c-1', 'X-Site': 's-1', 'HTTP-Referer': 'http://localhost' },
    extraBody: { reasoning_effort: 'high', max_tokens: 900, api_key: 'body-1', metadata: { user: 'me', auth: { value: 'deep-1' } }, tag: 'a1b2c3d4e5f6a7b8c9d0e1f2', tools: [{ type: 'mcp', authorization: 'list-1' }], models: ['maker/model-20261201-thinking'] },
  })
  const { archive } = exportProviders([mine], '')
  const locked = await lockArchive(archive, 'open sesame')
  const outside = locked.providers[0]
  assert.deepEqual(outside.headers, { 'HTTP-Referer': 'http://localhost' })
  assert.deepEqual(outside.extraBody, { reasoning_effort: 'high', max_tokens: 900, metadata: { user: 'me' }, models: ['maker/model-20261201-thinking'] })
  for (const secret of ['sk-main', 'c-1', 's-1', 'body-1', 'deep-1', 'list-1', 'a1b2c3d4e5f6a7b8c9d0e1f2']) assert.ok(!JSON.stringify(locked).includes(`"${secret}"`), secret)
  assert.deepEqual((await openArchive(locked, 'open sesame')).providers[0], mine)
  // Read without the passphrase over the same provider: what is here stays, at the same address only.
  const [kept] = importProviders([mine], locked).list
  assert.deepEqual([kept.apiKey, kept.headers, kept.extraBody], [mine.apiKey, mine.headers, mine.extraBody])
  const [moved] = importProviders([mine], { ...locked, providers: [{ ...outside, baseURL: 'https://other.example.com/v1' }] }).list
  assert.deepEqual([moved.apiKey, moved.headers, moved.extraBody], ['', outside.headers, outside.extraBody])
  // Read in without its keys first, then with them.
  const [bare] = importProviders([], locked).list
  const full = withKeyOf(bare, mine)
  assert.deepEqual([full.apiKey, full.headers, full.extraBody], [mine.apiKey, mine.headers, mine.extraBody])
  // Only keys in 额外请求参数: none left of it. One whose only key is a header has one, for the export window to offer.
  assert.equal(withoutSecrets({ ...mine, extraBody: { api_key: 'x' } }).extraBody, null)
  assert.equal(hasSecrets({ headers: { 'X-Credential': 'c' } }), true)
  assert.equal(hasSecrets({ apiKey: '', headers: { 'User-Agent': 'x' }, extraBody: { max_tokens: 1, reasoning_effort: 'low' } }), false)
  // No open-ended prefix grants permission to export an arbitrary header. JSON credentials can be digits too.
  const custom = { ...mine, apiKey: '', headers: { 'X-OpenRouter-Api-Key': 'example', 'X-OpenRouter-Title': 'demo', 'Accept-Language': 'en' }, extraBody: { api_key: 123456, max_tokens: 8192 } }
  assert.equal(hasSecrets({ extraBody: custom.extraBody }), true)
  assert.equal(hasSecrets({ headers: custom.headers }), true)
  assert.deepEqual(withoutSecrets(custom).headers, { 'X-OpenRouter-Title': 'demo', 'Accept-Language': 'en' })
  assert.deepEqual(withoutSecrets(custom).extraBody, { max_tokens: 8192 })
  assert.equal(withKeyOf({ ...bare, headers: { 'X-Custom': 'mine' } }, mine), null, 'never combine two accounts')
})

test('视觉小说格式: switched on for one turn and off for the next, the history is sent again as it was', async t => {
  const { fake, store, chat, engine } = await setup(t, 'openai-completions')
  const tip = async () => activePath(await store.getChat(chat.id)).at(-1).id
  await engine.runTurn(chat.id, { parentId: await tip(), input: '你好', marks: true }, () => {})
  await engine.runTurn(chat.id, { parentId: await tip(), input: '再见' }, () => {})
  const [one, two] = fake.requests.map(r => r.body)
  assert.match(JSON.stringify(one.messages.at(-1)), /<对白格式>/)
  assert.doesNotMatch(JSON.stringify(two.messages.at(-1)), /<对白格式>/)
  assert.deepEqual(two.messages.slice(0, one.messages.length), one.messages, 'the cached part does not change')
  // Regenerating the first turn asks the same way it did.
  const first = activePath(await store.getChat(chat.id)).find(node => node.role === 'user')
  await engine.runTurn(chat.id, { userNodeId: first.id }, () => {})
  assert.match(JSON.stringify(fake.requests.at(-1).body.messages.at(-1)), /<对白格式>/)
})

test('a reply paused mid-search (pause_turn) goes back as it came, and the model carries on', async t => {
  const asked = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    asked.push(body)
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`)
    send('message_start', { message: { model: body.model, usage: { input_tokens: 10, output_tokens: 1 } } })
    if (asked.length === 1) {
      send('content_block_start', { index: 0, content_block: { type: 'server_tool_use', id: 'srvtoolu_1', name: 'web_search', input: {} } })
      send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '{"query":"旧城' } })
      send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: '茶馆"}' } })
      send('content_block_stop', { index: 0 })
      send('content_block_start', { index: 1, content_block: { type: 'web_search_tool_result', tool_use_id: 'srvtoolu_1', content: [{ type: 'web_search_result', url: 'https://example.com/a', title: '茶馆', encrypted_content: 'enc' }] } })
      send('content_block_stop', { index: 1 })
      send('content_block_start', { index: 2, content_block: { type: 'text', text: '' } })
      send('content_block_delta', { index: 2, delta: { type: 'text_delta', text: '第一段' } })
      send('content_block_stop', { index: 2 })
      send('message_delta', { delta: { stop_reason: 'pause_turn' }, usage: { output_tokens: 5 } })
    } else {
      send('content_block_start', { index: 0, content_block: { type: 'text', text: '' } })
      send('content_block_delta', { index: 0, delta: { type: 'text_delta', text: '第二段' } })
      send('content_block_stop', { index: 0 })
      send('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6 } })
    }
    send('message_stop', {})
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Claude', api: 'anthropic-messages', baseURL: `http://127.0.0.1:${server.address().port}`, apiKey: KEY, models: [{ id: 'claude-sonnet-5-5' }] })
  const seen = []
  const result = await complete(provider, 'claude-sonnet-5-5', { system: '规则', messages: [{ role: 'user', content: '查一下旧城茶馆' }], webSearch: true, onDelta: text => seen.push(text) })
  assert.equal(asked.length, 2)
  const back = asked[1].messages
  assert.deepEqual(back.map(m => m.role), ['user', 'assistant'])
  assert.deepEqual(back[1].content.map(b => b.type), ['server_tool_use', 'web_search_tool_result', 'text'])
  assert.deepEqual(back[1].content[0].input, { query: '旧城茶馆' })
  assert.equal(back[1].content[1].content[0].encrypted_content, 'enc', 'the search results as they came')
  assert.ok(back[0].content[0].cache_control, 'the cache breakpoint stays on the conversation')
  assert.equal(result.text, '第一段第二段')
  assert.equal(seen.join(''), '第一段第二段')
  assert.equal(result.stopReason, 'end_turn')
  assert.equal(result.truncated, false)
  assert.equal(result.usage.output, 11)
  assert.deepEqual([result.search.count, result.search.queries], [1, ['旧城茶馆']])
})

test('Vertex AI: a service account JSON key or gcloud login file, traded for an access token that is kept until it runs out', async t => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const seen = { tokens: 0, chat: [], google: [], lists: [] }
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const json = (data, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    if (req.url === '/token') {
      const form = new URLSearchParams(body)
      // gcloud's login file: its refresh token.
      if (form.get('grant_type') === 'refresh_token') {
        if (form.get('refresh_token') !== '1//rt-demo' || form.get('client_id') !== 'cid.apps.googleusercontent.com' || form.get('client_secret') !== 'cs') return json({ error: 'invalid_grant', error_description: 'Token has been expired or revoked.' }, 400)
        seen.tokens += 1
        return json({ access_token: `ya29.token-${seen.tokens}`, expires_in: 3599 })
      }
      // The assertion must be a JWT signed with the service account's key, for this address.
      const assertion = form.get('assertion')
      const [head, claims, signature] = assertion.split('.')
      const valid = createVerify('RSA-SHA256').update(`${head}.${claims}`).verify(publicKey, signature, 'base64url')
      const payload = JSON.parse(Buffer.from(claims, 'base64url').toString())
      if (!valid || payload.iss !== 'tavern@demo-proj.iam.gserviceaccount.com' || !payload.aud.endsWith('/token')) return json({ error: 'invalid_grant' }, 400)
      seen.tokens += 1
      return json({ access_token: `ya29.token-${seen.tokens}`, expires_in: 3599, token_type: 'Bearer' })
    }
    if (req.headers.authorization !== `Bearer ya29.token-${seen.tokens}`) return json({ error: { message: 'unauthenticated' } }, 401)
    if (req.url.startsWith('/v1beta1/publishers/google/models')) {
      seen.lists.push({ url: req.url, project: req.headers['x-goog-user-project'] })
      return json(req.url.includes('pageToken')
        ? { publisherModels: [{ name: 'publishers/google/models/gemini-3.1-pro-preview' }, { name: 'publishers/google/models/imagen-4.0' }, { name: 'publishers/google/models/gemini-3.5-transcribe-live' }] }
        : { publisherModels: [{ name: 'publishers/google/models/gemini-4-argon' }, { name: 'publishers/google/models/gemini-2.5-flash-image' }], nextPageToken: 'p2' })
    }
    if (req.url.includes('/publishers/google/models/')) {
      seen.google.push(req.url)
      return json({ candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
    }
    seen.chat.push({ url: req.url, body: JSON.parse(body) })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '你好' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.address().port}`
  const keyFile = JSON.stringify({
    type: 'service_account',
    project_id: 'demo-proj',
    private_key_id: 'abc',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    client_email: 'tavern@demo-proj.iam.gserviceaccount.com',
    token_uri: `${origin}/token`,
  }, null, 2)

  const provider = normalizeProvider({ name: 'Vertex AI', api: 'openai-completions', baseURL: `${origin}/v1/projects/PROJECT_ID/locations/global/endpoints/openapi`, apiKey: keyFile, models: [{ id: 'google/gemini-4-argon' }] })
  assert.equal(provider.baseURL, `${origin}/v1/projects/demo-proj/locations/global/endpoints/openapi`, 'the project comes from the key')
  assert.doesNotMatch(provider.apiKey, /\n/, 'kept on one line')
  assert.equal(JSON.parse(provider.apiKey).private_key_id, undefined, 'only what a token needs')
  assert.equal(publicProvider(provider).keyHint, 'tavern@demo-proj.iam.gserviceaccount.com')
  assert.throws(() => normalizeProvider({ name: 'x', api: 'openai-completions', baseURL: origin, apiKey: '{"type": "authorized_user"}', models: ['m'] }), /服务账号/)

  const reply = await complete(provider, 'google/gemini-4-argon', { system: 's', messages: [{ role: 'user', content: '在吗' }] })
  assert.equal(reply.text, '你好')
  assert.equal(seen.chat[0].url, '/v1/projects/demo-proj/locations/global/endpoints/openapi/chat/completions')
  assert.equal(seen.chat[0].body.model, 'google/gemini-4-argon')
  const safety = seen.chat[0].body.extra_body?.google?.safety_settings ?? []
  assert.ok(safety.length >= 5 && safety.every(s => s.threshold === 'OFF') && safety.some(s => s.category === 'HARM_CATEGORY_JAILBREAK'), 'its filters off through extra_body.google')
  await complete({ ...provider, extraBody: { extra_body: { google: { thinking_config: { thinking_budget: 0 } } } } }, 'google/gemini-4-argon', { system: 's', messages: [{ role: 'user', content: '再来' }] })
  assert.deepEqual(Object.keys(seen.chat.at(-1).body.extra_body.google).sort(), ['safety_settings', 'thinking_config'], 'beside the provider’s own')
  assert.equal(seen.tokens, 1, 'one token for both turns')

  // Gemini pictures and speech: Vertex's own generateContent, with the same token.
  assert.equal(isGoogle({ ...provider, baseURL: 'https://aiplatform.googleapis.com/v1/projects/p/locations/global/endpoints/openapi' }), true)
  await googleRequest(provider, '/models/gemini-2.5-flash-image:generateContent', { body: { contents: [] } })
  assert.deepEqual(seen.google, ['/v1/projects/demo-proj/locations/global/publishers/google/models/gemini-2.5-flash-image:generateContent'])

  const listed = await listRemoteModelDetails(provider)
  assert.deepEqual(listed.models, ['google/gemini-3.1-pro-preview', 'google/gemini-4-argon'], 'Gemini chat models from every page, as google/<model>')
  assert.equal(seen.lists.length, 2)
  assert.equal(seen.lists[0].project, 'demo-proj', 'its address names no project: the header says which one')

  // An organization that allows no keys: the file `gcloud auth application-default login` writes. It names no project.
  const login = JSON.stringify({ client_id: 'cid.apps.googleusercontent.com', client_secret: 'cs', refresh_token: '1//rt-demo', type: 'authorized_user', universe_domain: 'googleapis.com', token_uri: `${origin}/token` })
  const template = { name: 'Vertex AI', api: 'openai-completions', baseURL: `${origin}/v1/projects/PROJECT_ID/locations/global/endpoints/openapi`, apiKey: login, models: [{ id: 'google/gemini-4-argon' }] }
  assert.throws(() => normalizeProvider(template), /PROJECT_ID/, 'the project has to be written in')
  const byLogin = normalizeProvider({ ...template, baseURL: template.baseURL.replace('PROJECT_ID', 'my-proj') })
  assert.match(publicProvider(byLogin).keyHint, /gcloud/)
  assert.equal(normalizeProvider({ ...template, apiKey: JSON.stringify({ ...JSON.parse(login), quota_project_id: 'quota-proj' }) }).baseURL, `${origin}/v1/projects/quota-proj/locations/global/endpoints/openapi`, 'or comes from the quota project')
  const before = seen.tokens
  assert.equal((await complete(byLogin, 'google/gemini-4-argon', { system: 's', messages: [{ role: 'user', content: '在吗' }] })).text, '你好')
  assert.equal(seen.tokens, before + 1)
  assert.equal(seen.chat.at(-1).url, '/v1/projects/my-proj/locations/global/endpoints/openapi/chat/completions')
  const revoked = normalizeProvider({ ...template, baseURL: byLogin.baseURL, apiKey: login.replace('rt-demo', 'rt-old') })
  await assert.rejects(complete(revoked, 'google/gemini-4-argon', { system: 's', messages: [{ role: 'user', content: 'x' }] }), /expired or revoked[\s\S]*application-default login/)
})

test('Agent Platform with an API key: sent in x-goog-api-key, models found by counting tokens, a wrong project said so', async t => {
  const seen = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    seen.push({ url: req.url, key: req.headers['x-goog-api-key'], bearer: req.headers.authorization })
    const json = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (req.url.includes('/projects/300Free/')) return json(403, { error: { code: 403, message: 'Permission denied on resource project 300Free.', status: 'PERMISSION_DENIED' } })
    // The project has three models, one of them only written in by hand.
    if (req.url.endsWith(':countTokens')) return /\/(gemini-4-argon|gemini-3\.8-flash|gemini-own-tune):countTokens$/.test(req.url) ? json(200, { totalTokens: 1 }) : json(404, { error: { code: 404, message: 'Publisher model was not found or your project does not have access to it.' } })
    if (req.url.includes('/publishers/google/models/')) return json(200, { candidates: [{ content: { parts: [{ text: 'ok' }] } }] })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '你好' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.address().port}`
  const at = project => normalizeProvider({ name: 'Gemini Agent Platform API', api: 'openai-completions', baseURL: `${origin}/v1/projects/${project}/locations/global/endpoints/openapi`, apiKey: 'AQ.key', models: [{ id: 'google/gemini-3.8-flash' }] })
  const provider = at('demo-proj')

  assert.equal((await complete(provider, 'google/gemini-3.8-flash', { system: 's', messages: [{ role: 'user', content: 'hi' }] })).text, '你好')
  assert.deepEqual(seen.at(-1), { url: '/v1/projects/demo-proj/locations/global/endpoints/openapi/chat/completions', key: 'AQ.key', bearer: undefined }, 'the key in Google\'s header, not after Bearer')
  seen.length = 0
  // The Model Garden takes no API key: the models written in and the known ones, each counted (free).
  assert.deepEqual(await listRemoteModels(provider), ['google/gemini-3.8-flash', 'google/gemini-4-argon'])
  assert.equal(seen[0].url, '/v1/projects/demo-proj/locations/global/publishers/google/models/gemini-3.8-flash:countTokens', 'the one written in first')
  assert.ok(seen.length > 5 && seen.every(hit => hit.url.endsWith(':countTokens') && hit.key === 'AQ.key'))
  // As the settings form asks (「从接口获取模型列表」): the models written in so far come along, one not on the known list too.
  const form = { name: provider.name, api: provider.api, baseURL: provider.baseURL, models: [{ id: 'google/gemini-own-tune' }] }
  assert.deepEqual(await listRemoteModels(draftProvider(form, provider)), ['google/gemini-3.8-flash', 'google/gemini-4-argon', 'google/gemini-own-tune'])
  await assert.rejects(listRemoteModels(draftProvider({ ...form, models: [] }, { ...provider, models: [] })), error => error.status === 400 && /先在「模型」里填一个模型 ID/.test(error.message))
  await googleRequest(provider, '/models/gemini-3.8-flash:generateContent', { body: {} })
  assert.equal(seen.at(-1).key, 'AQ.key', 'pictures and speech: the same key')
  seen.length = 0
  await assert.rejects(listRemoteModels(at('300Free')), error => {
    assert.match(providerError(provider, error), /不认地址里的项目：.*不是项目名称/)
    return true
  })
  assert.ok(seen.length <= 6, 'the project turned away: no more models asked than were under way')
  assert.throws(() => at('PROJECT_ID'), /PROJECT_ID/, 'the template\'s placeholder left in the address')
})

test('Vertex AI through its own API (Gemini native): google/ model IDs stripped, a key or a JSON credential, its Model Garden for the list', async t => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const seen = { chat: [], counted: [], lists: [], tokens: 0 }
  let busy = 0
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const json = (status, value) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
    if (req.url === '/token') {
      seen.tokens += 1
      return json(200, { access_token: `ya29.native-${seen.tokens}`, expires_in: 3599, token_type: 'Bearer' })
    }
    const auth = { key: req.headers['x-goog-api-key'], bearer: req.headers.authorization }
    if (req.url.startsWith('/v1beta1/publishers/google/models')) {
      seen.lists.push({ url: req.url, project: req.headers['x-goog-user-project'], ...auth })
      return json(200, { publisherModels: [{ name: 'publishers/google/models/gemini-x' }, { name: 'publishers/google/models/gemini-4-argon' }, { name: 'publishers/google/models/imagen-4.0' }] })
    }
    if (req.url.endsWith(':countTokens')) {
      seen.counted.push({ url: req.url, ...auth })
      return /\/(gemini-x|gemini-4-argon):countTokens$/.test(req.url) ? json(200, { totalTokens: 1 }) : json(404, { error: { code: 404, message: 'Publisher model was not found or your project does not have access to it.' } })
    }
    seen.chat.push({ url: req.url, body: JSON.parse(body), ...auth })
    if (req.url.endsWith('/chat/completions')) {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '你好' }, finish_reason: 'stop' }] })}\n\n`)
      return res.end('data: [DONE]\n\n')
    }
    if (busy > 0) {
      busy -= 1
      return json(429, [{ error: { code: 429, message: 'Resource exhausted. Please try again later.', status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '0.05s' }] } }])
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = piece => res.write(`data: ${JSON.stringify(piece)}\r\n\r\n`)
    send({ candidates: [{ content: { role: 'model', parts: [{ text: '先想想。', thought: true }] } }] })
    send({ candidates: [{ content: { role: 'model', parts: [{ text: '你好' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2, totalTokenCount: 12 } })
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.address().port}`
  const native = `${origin}/v1/projects/P/locations/global/publishers/google`
  const chatUrl = '/v1/projects/P/locations/global/publishers/google/models/gemini-x:streamGenerateContent?alt=sse'
  const ask = (provider, model, extra = {}) => complete(provider, model, { system: 's', messages: [{ role: 'user', content: 'hi' }], ...extra })

  // An API key: in Google's own header; the model as the OpenAI-compatible address writes it works too.
  const byKey = normalizeProvider({ name: 'Gemini Agent Platform', api: 'google-generative', baseURL: native, apiKey: 'AQ.key', models: [{ id: 'google/gemini-x' }] })
  assert.equal(isGoogle(byKey), true)
  const thought = []
  const reply = await ask(byKey, 'google/gemini-x', { webSearch: true, onReasoning: d => thought.push(d) })
  assert.deepEqual([reply.text, thought], ['你好', ['先想想。']], 'its thinking shown')
  const call = seen.chat.at(-1)
  assert.deepEqual([call.url, call.key, call.bearer], [chatUrl, 'AQ.key', undefined])
  assert.deepEqual(call.body.tools, [{ google_search: {} }], 'Google Search grounding')
  // Its filters off as SillyTavern turns them off, its jailbreak filter too (a preset's 破限 sets it off otherwise).
  assert.ok(call.body.safetySettings.every(s => s.threshold === 'OFF'), 'filters off')
  assert.ok(['HARM_CATEGORY_JAILBREAK', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_CIVIC_INTEGRITY'].every(c => call.body.safetySettings.some(s => s.category === c)), 'the jailbreak filter of Agent Platform among them')
  for (const id of ['gemini-x', 'publishers/google/models/gemini-x', 'models/gemini-x']) {
    await ask(byKey, id)
    assert.equal(seen.chat.at(-1).url, chatUrl, id)
  }
  // The OpenAI-compatible address kept after the type was changed: the same place.
  await ask({ ...byKey, baseURL: `${origin}/v1/projects/P/locations/global/endpoints/openapi` }, 'google/gemini-x')
  assert.equal(seen.chat.at(-1).url, chatUrl)
  // Switched back to the OpenAI-compatible type: a bare ID goes as google/<model>, as that address wants it.
  await ask({ ...byKey, api: 'openai-completions', baseURL: `${origin}/v1/projects/P/locations/global/endpoints/openapi` }, 'gemini-x')
  assert.deepEqual([seen.chat.at(-1).url, seen.chat.at(-1).body.model], ['/v1/projects/P/locations/global/endpoints/openapi/chat/completions', 'google/gemini-x'])
  // Busy (429): asked again, as on the OpenAI-compatible address.
  busy = 1
  seen.chat.length = 0
  assert.equal((await ask(byKey, 'gemini-x')).text, '你好')
  assert.equal(seen.chat.length, 2, 'asked again once')
  // The list: the Model Garden takes no key, so the models are counted, named bare.
  assert.deepEqual(await listRemoteModels(byKey), ['gemini-4-argon', 'gemini-x'])
  assert.equal(seen.counted[0].url, '/v1/projects/P/locations/global/publishers/google/models/gemini-x:countTokens', 'the one written in first, without google/')
  assert.ok(seen.counted.every(hit => hit.key === 'AQ.key'))
  await assert.rejects(listRemoteModels({ ...byKey, models: [] }), /比如 gemini-3\.1-pro-preview）/)

  // A JSON credential: the project from it, a token after Bearer, the Model Garden's list.
  const keyFile = JSON.stringify({ type: 'service_account', project_id: 'P', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }), client_email: 'tavern@P.iam.gserviceaccount.com', token_uri: `${origin}/token` })
  const byCredential = normalizeProvider({ name: 'Gemini Agent Platform', api: 'google-generative', baseURL: `${origin}/v1/projects/PROJECT_ID/locations/global/publishers/google`, apiKey: keyFile, models: [{ id: 'gemini-x' }] })
  assert.equal(byCredential.baseURL, native, 'PROJECT_ID filled in from the credential')
  assert.equal((await ask(byCredential, 'gemini-x')).text, '你好')
  assert.deepEqual([seen.chat.at(-1).url, seen.chat.at(-1).key, seen.chat.at(-1).bearer], [chatUrl, undefined, 'Bearer ya29.native-1'])
  const listed = await listRemoteModelDetails(byCredential)
  assert.deepEqual(listed.models, ['gemini-4-argon', 'gemini-x'], 'Gemini chat models, without google/')
  assert.deepEqual([seen.lists[0].url, seen.lists[0].project, seen.lists[0].bearer], ['/v1beta1/publishers/google/models?pageSize=200', 'P', 'Bearer ya29.native-1'])
})

test('a busy Vertex AI (429) is asked again after a wait, twice at most; other providers are not', async t => {
  let busy = 0
  let delay = '0.05s'
  const hits = []
  const server = createServer(async (req, res) => {
    for await (const chunk of req) void chunk
    hits.push(req.url)
    if (busy > 0) {
      busy -= 1
      res.writeHead(429, { 'content-type': 'application/json' })
      return res.end(JSON.stringify([{ error: { code: 429, message: 'Resource exhausted. Please try again later.', status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: delay }] } }]))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '你好' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const origin = `http://127.0.0.1:${server.address().port}`
  const vertex = normalizeProvider({ name: 'Vertex AI', api: 'openai-completions', baseURL: `${origin}/v1/projects/demo/locations/global/endpoints/openapi`, apiKey: 'k', models: [{ id: 'google/gemini-4-argon' }] })
  const relay = normalizeProvider({ name: 'relay', api: 'openai-completions', baseURL: `${origin}/v1`, apiKey: 'k', models: [{ id: 'm' }] })
  const retries = []
  const ask = provider => complete(provider, provider.models[0].id, { system: 's', messages: [{ role: 'user', content: 'hi' }], onRetry: info => retries.push(info) })
  const again = () => {
    retries.length = 0
    hits.length = 0
  }

  busy = 2
  assert.equal((await ask(vertex)).text, '你好', 'answered on the third try')
  assert.deepEqual(retries.map(r => [r.attempt, r.of, r.wait]), [[1, 2, 50], [2, 2, 50]], 'as long as Google said each time')
  assert.equal(hits.length, 3)

  again()
  busy = 3
  await assert.rejects(ask(vertex), error => error.providerStatus === 429 && /Resource exhausted/.test(error.message) && /已经自动重试了 2 次/.test(error.hint))
  assert.equal(hits.length, 3, 'given up after two retries')

  again()
  busy = 1
  delay = '60s'
  await assert.rejects(ask(vertex), error => error.providerStatus === 429 && !error.hint)
  assert.deepEqual([hits.length, retries.length], [1, 0], 'Google asking for longer than we wait: given up at once')

  again()
  busy = 1
  delay = '0.05s'
  await assert.rejects(ask(relay), error => error.providerStatus === 429 && !error.hint)
  assert.deepEqual([hits.length, retries.length], [1, 0], 'another provider: not asked again')
})

test('a space typed or pasted inside the Base URL is dropped, not sent as %20', () => {
  const draft = draftProvider({ api: 'openai-completions', baseURL: ' https://relay.example.com/ v1 /', apiKey: ' sk-test ' })
  assert.equal(draft.baseURL, 'https://relay.example.com/v1')
  assert.equal(draft.apiKey, 'sk-test')
  assert.throws(() => draftProvider({ api: 'openai-completions', baseURL: 'https://relay.example.com/v1', apiKey: 'sk-te st' }), /API Key 里不能有空格/)
})

test('busy and rate-limited providers say which: too busy (503), a limit for the minute or the day (429) with the wait, money run out', async t => {
  const answers = []
  const server = createServer(async (req, res) => {
    for await (const _ of req);
    const [status, body] = answers.shift()
    res.writeHead(status, { 'content-type': 'application/json' })
    res.end(JSON.stringify(body))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Gemini4', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1beta/openai`, apiKey: 'k', models: ['gemini-3.8-flash'] })
  // Gemini's own answers, as they come (an array around the error).
  const quota = (description, wait) => [429, [{ error: { code: 429, message: `You exceeded your current quota, please check your plan and billing details. \n* Quota exceeded for metric: generativelanguage.googleapis.com/generate_content_free_tier_requests, limit: 20, model: gemini-3.8-flash, description: ${description}\nPlease retry in ${wait}.`, status: 'RESOURCE_EXHAUSTED' } }]]
  const said = async answer => {
    answers.push(answer)
    const error = await listRemoteModels(provider).catch(error => error)
    return providerError(provider, error)
  }
  assert.match(await said(quota('Generate content requests per day limit exceeded on Free Tier.', '17h56m59.495020099s')), /^Gemini4 这个 Key 今天的额度用完了（429），约 17 小时 57 分钟后恢复。换一个 Key/)
  assert.match(await said(quota('Generate content input tokens per minute limit exceeded on Free Tier.', '33.491647751s')), /^Gemini4 一分钟内用得太多，被限流了（429），约 34 秒后可以再发。别连着重试/)
  assert.match(await said([503, [{ error: { code: 503, message: 'This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later.', status: 'UNAVAILABLE' } }]]), /^Gemini4 那边的模型现在太忙了（503，是对方返回的，不是你的网络问题）/)
  // A relay without the model in the key's group: not busy, so waiting is not what to do.
  assert.match(await said([503, { error: { message: '当前分组 default 下对于模型 gemini-4 无可用渠道', type: 'new_api_error' } }]), /^Gemini4 没有能跑这个模型的渠道（503）/)
  assert.match(await said([503, { error: { message: 'No available channel for model gemini-4 under group default (distributor)', code: 'model_not_found' } }]), /^Gemini4 没有能跑这个模型的渠道（503）/)
  assert.match(await said([429, { error: { message: 'You exceeded your current quota, please check your plan and billing details.', type: 'insufficient_quota' } }]), /^Gemini4 的额度或余额用完了（429）/)
  assert.match(await said([429, { error: { message: 'Too Many Requests' } }]), /^Gemini4 现在请求太频繁，被限流了（429）/)
  assert.match(await said([500, { error: { message: 'Internal error' } }]), /^Gemini4 的服务器出错了（500，是对方的问题，不是你的设置）/)

  assert.deepEqual([retryWait('Please try again in 1m30s.'), retryWait('"retryDelay": "64619s"'), retryWait('retry in 0.4s'), retryWait('no wait here')], ['2 分钟', '17 小时 57 分钟', '1 秒', ''])
})

test("Gemini's own API: system instruction, turns taking turns, thinking level and thoughts, loosest filters, Google Search, usage and stop reasons", async t => {
  const seen = []
  let answer = 'ok'
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : null
    seen.push({ method: req.method, url: req.url, headers: req.headers, body })
    if (req.headers['x-goog-api-key'] !== 'gemini-key') {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }))
    }
    if (req.method === 'GET') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ models: [{ name: 'models/gemini-3.8-flash', inputTokenLimit: 1048576 }, { name: 'models/gemini-2.5-flash', inputTokenLimit: 1048576 }] }))
    }
    if (answer === 'nolevel' && body.generationConfig?.thinkingConfig?.thinkingLevel) {
      res.writeHead(400, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { code: 400, message: 'Invalid JSON payload received. Unknown name "thinkingLevel": Cannot find field.', status: 'INVALID_ARGUMENT' } }))
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = piece => res.write(`data: ${JSON.stringify(piece)}\r\n\r\n`)
    if (answer === 'blocked') {
      send({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' }, usageMetadata: { promptTokenCount: 50, totalTokenCount: 50 } })
      return res.end()
    }
    send({ candidates: [{ content: { role: 'model', parts: [{ text: '先想想雨夜。', thought: true }] } }], modelVersion: 'gemini-3.8-flash-001' })
    send({ candidates: [{ content: { role: 'model', parts: [{ text: '雨下得' }] } }] })
    send({
      candidates: [{
        content: { role: 'model', parts: [{ text: '很大。' }] },
        finishReason: answer === 'cut' ? 'MAX_TOKENS' : 'STOP',
        groundingMetadata: { webSearchQueries: ['今晚 东京 天气'], groundingChunks: [{ web: { uri: 'https://weather.example/tokyo', title: '东京天气' } }] },
      }],
      usageMetadata: { promptTokenCount: 120, cachedContentTokenCount: 100, candidatesTokenCount: 6, thoughtsTokenCount: 30, totalTokenCount: 156 },
    })
    res.end()
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  const provider = normalizeProvider({ name: 'Gemini 原生', api: 'google-generative', baseURL: `${base}/v1beta`, apiKey: 'gemini-key', models: ['gemini-3.8-flash'] })
  assert.equal(isGoogle(provider), true)

  const listed = await listRemoteModelDetails(provider)
  assert.deepEqual(listed.models, ['gemini-2.5-flash', 'gemini-3.8-flash'])
  assert.equal(listed.contexts['gemini-3.8-flash'], 1048576)
  assert.equal(seen[0].url, '/v1beta/models?pageSize=1000')
  assert.equal(seen[0].headers.authorization, undefined, 'the key in Google\'s own header, not a bearer token')

  const shown = []
  const thought = []
  const result = await complete(provider, 'gemini-3.8-flash', {
    system: '你是雨夜茶馆的掌柜。',
    messages: [{ role: 'user', content: '开场' }, { role: 'assistant', content: '雨夜。' }, { role: 'user', content: '推门进去。' }, { role: 'user', content: '（看看窗外）' }],
    reasoning: { thinking: 'adaptive', effort: 'low' },
    webSearch: true,
    onDelta: d => shown.push(d),
    onReasoning: d => thought.push(d),
  })
  const call = seen.at(-1)
  assert.equal(call.url, '/v1beta/models/gemini-3.8-flash:streamGenerateContent?alt=sse')
  assert.deepEqual(call.body.systemInstruction, { parts: [{ text: '你是雨夜茶馆的掌柜。' }] })
  assert.deepEqual(call.body.contents, [
    { role: 'user', parts: [{ text: '开场' }] },
    { role: 'model', parts: [{ text: '雨夜。' }] },
    { role: 'user', parts: [{ text: '推门进去。\n\n（看看窗外）' }] },
  ], 'one side\'s turns in a row go as one')
  assert.deepEqual(call.body.generationConfig.thinkingConfig, { includeThoughts: true, thinkingLevel: 'low' })
  assert.ok(call.body.safetySettings.length >= 5 && call.body.safetySettings.every(s => s.threshold === 'OFF'), 'filters off')
  assert.ok(!call.body.safetySettings.some(s => s.category === 'HARM_CATEGORY_JAILBREAK'), 'Gemini API has no jailbreak filter to name')
  assert.deepEqual(call.body.tools, [{ google_search: {} }])
  assert.equal(call.body.model, undefined)
  assert.equal(result.text, '雨下得很大。')
  assert.deepEqual(shown, ['雨下得', '很大。'])
  assert.deepEqual([result.reasoning, thought, result.reasoned], ['先想想雨夜。', ['先想想雨夜。'], true])
  assert.deepEqual([result.usage.input, result.usage.cacheRead, result.usage.output, result.usage.thinking, result.usage.prompt], [20, 100, 36, 30, 120])
  assert.equal(result.model, 'gemini-3.8-flash-001')
  assert.equal(result.truncated, false)
  assert.deepEqual(result.search.queries, ['今晚 东京 天气'])
  assert.deepEqual(result.search.sources, [{ url: 'https://weather.example/tokyo', title: '东京天气' }])

  // 思考：关 (a chat's own, or the provider's 关闭) in Gemini's words: none for 2.x Flash, the least the others take.
  const hush = chatReasoning(provider, { thinking: 'off', effort: 'high' }, 'off')
  await complete(hush.provider, 'gemini-3.8-flash', { messages: [{ role: 'user', content: '你好' }], reasoning: hush.reasoning })
  assert.deepEqual(seen.at(-1).body.generationConfig.thinkingConfig, { thinkingLevel: 'minimal' })
  await complete({ ...provider, thinking: 'off' }, 'gemini-2.5-flash', { messages: [{ role: 'user', content: '你好' }], reasoning: { effort: 'high' } })
  assert.deepEqual(seen.at(-1).body.generationConfig.thinkingConfig, { thinkingBudget: 0 })
  const kinds = providerChoices([{ ...provider, thinking: 'off', models: [{ id: 'gemini-3.8-flash' }, { id: 'gemini-2.5-flash' }] }]).map(c => [c.thinkingOff, c.alwaysThinks])
  assert.deepEqual(kinds, [[true, true], [true, undefined]], 'the menu says which cannot stop')
  // 显示思考过程 with no effort set: the thoughts asked for all the same, at the model's own level.
  const unset = []
  await complete(provider, 'gemini-3.8-flash', { messages: [{ role: 'user', content: '你好' }], onReasoning: d => unset.push(d) })
  assert.deepEqual([seen.at(-1).body.generationConfig.thinkingConfig, unset], [{ includeThoughts: true }, ['先想想雨夜。']])
  // A level refused in the API's own (camel-case) words: asked again without it, the thoughts still shown.
  answer = 'nolevel'
  const leveled = []
  await complete(provider, 'gemini-3.9-pro', { messages: [{ role: 'user', content: '你好' }], reasoning: { effort: 'high' }, onReasoning: d => leveled.push(d) })
  assert.deepEqual([seen.at(-1).body.generationConfig.thinkingConfig, leveled], [{ includeThoughts: true }, ['先想想雨夜。']])
  answer = 'ok'

  // Gemini 2.x thinks to a budget; no thinking shown, no search: none asked for. A Base URL for the OpenAI-compatible
  // address (…/v1beta/openai) reaches the same place.
  answer = 'cut'
  const older = { ...provider, baseURL: `${base}/v1beta/openai` }
  const cut = await complete(older, 'models/gemini-2.5-flash', { messages: [{ role: 'user', content: '你好' }], reasoning: { effort: 'medium' }, maxTokens: 100 })
  const second = seen.at(-1)
  assert.equal(second.url, '/v1beta/models/gemini-2.5-flash:streamGenerateContent?alt=sse')
  assert.deepEqual(second.body.generationConfig, { maxOutputTokens: 100, thinkingConfig: { thinkingBudget: 8192 } })
  assert.equal(second.body.systemInstruction, undefined)
  assert.equal(second.body.tools, undefined)
  assert.equal(cut.truncated, true)

  // A prompt its server-side check refused: no text, and why, for the engine to explain.
  answer = 'blocked'
  const blocked = await complete(provider, 'gemini-3.8-flash', { messages: [{ role: 'user', content: '……' }] })
  assert.deepEqual([blocked.text, blocked.stopReason], ['', 'PROHIBITED_CONTENT'])

  const wrong = await complete({ ...provider, apiKey: 'wrong' }, 'gemini-3.8-flash', { messages: [{ role: 'user', content: '你好' }] }).catch(error => error)
  assert.match(providerError(provider, wrong), /^Gemini 原生：400 API key not valid/)
})

test('传输方式 不用流式: each protocol asks for the whole answer and reads it; streaming stays the default', async t => {
  const asked = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    asked.push({ url: req.url, accept: req.headers.accept, body })
    res.writeHead(200, { 'content-type': 'application/json' })
    if (req.url.includes('/chat/completions')) res.end(JSON.stringify({ model: body.model, choices: [{ message: { content: '整段一' }, finish_reason: 'stop' }], usage: { prompt_tokens: 9, completion_tokens: 3 } }))
    else if (req.url.includes('/responses')) res.end(JSON.stringify({ model: body.model, status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '整段二' }] }], usage: { input_tokens: 9, output_tokens: 3 } }))
    else if (req.url.includes('/messages')) res.end(JSON.stringify({ model: body.model, content: [{ type: 'text', text: '整段三' }], stop_reason: 'end_turn', usage: { input_tokens: 9, output_tokens: 3 } }))
    else res.end(JSON.stringify({ modelVersion: 'gemini-x', candidates: [{ content: { parts: [{ text: '整段四' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3 } }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  const make = (api, extra = {}) => normalizeProvider({ name: api, api, baseURL: `${base}/v1`, apiKey: KEY, models: [{ id: 'm' }], ...extra })

  assert.equal(make('openai-completions').stream, undefined, 'streaming is not written down')
  assert.equal(make('openai-completions', { stream: true }).stream, undefined)
  assert.equal(make('openai-completions', { stream: 'no' }).stream, undefined, 'only false turns it off')
  assert.equal(publicProvider(make('openai-completions', { stream: false })).stream, false, 'the page sees it')

  for (const [api, said] of [['openai-completions', '整段一'], ['openai-responses', '整段二'], ['anthropic-messages', '整段三'], ['google-generative', '整段四']]) {
    const seen = []
    const result = await complete(make(api, { stream: false }), 'm', { system: '规则', messages: [{ role: 'user', content: '你好' }], onDelta: text => seen.push(text) })
    const sent = asked.at(-1)
    assert.equal(result.text, said, api)
    assert.deepEqual(seen, [said], `${api}: the whole text once`)
    assert.equal(result.usage.output, 3, api)
    assert.equal(sent.accept, 'application/json', api)
    if (api === 'google-generative') {
      assert.match(sent.url, /\/models\/m:generateContent$/, 'Gemini: the address that answers at once')
      assert.equal(sent.body.stream, undefined)
    } else {
      assert.equal(sent.body.stream, false, api)
      assert.equal(sent.body.stream_options, undefined, `${api}: no stream_options without a stream`)
    }
  }

  // The default, unchanged: a stream asked for (the fake answers in one piece, which is read all the same).
  await complete(make('openai-completions'), 'm', { messages: [{ role: 'user', content: '你好' }] })
  assert.equal(asked.at(-1).body.stream, true)
  assert.deepEqual(asked.at(-1).body.stream_options, { include_usage: true })
  assert.equal(asked.at(-1).accept, 'text/event-stream')
  await complete(make('google-generative'), 'm', { messages: [{ role: 'user', content: '你好' }] })
  assert.match(asked.at(-1).url, /:streamGenerateContent\?alt=sse$/)
})

test('a stream that has said it is over is let go after END_GRACE_MS, though its connection stays open', async t => {
  // Each upstream sends a whole answer and its end, then keeps the connection open (a keep-alive every second for one).
  const gemini = (res, d) => {
    d({ candidates: [{ content: { role: 'model', parts: [{ text: '雨下得很大。' }] }, finishReason: 'STOP' }] })
    // What comes after the end within the grace is still read.
    setTimeout(() => d({ usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 6, totalTokenCount: 16 } }), 1000)
  }
  const openai = (res, d) => {
    d({ choices: [{ index: 0, delta: { content: '雨下得很大。' } }] })
    d({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })
    d({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 6, total_tokens: 16 } })
  }
  const anthropic = (res, d) => {
    d({ type: 'message_start', message: { id: 'm', model: 'm', usage: { input_tokens: 10, output_tokens: 1 } } }, 'message_start')
    d({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, 'content_block_start')
    d({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '雨下得很大。' } }, 'content_block_delta')
    d({ type: 'content_block_stop', index: 0 }, 'content_block_stop')
    d({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 6 } }, 'message_delta')
    d({ type: 'message_stop' }, 'message_stop')
  }
  const responses = (res, d) => {
    d({ type: 'response.output_text.delta', delta: '雨下得很大。' })
    d({ type: 'response.completed', response: { status: 'completed', model: 'm', usage: { input_tokens: 10, output_tokens: 6 } } })
  }
  const cases = [
    { api: 'google-generative', path: '/v1beta', send: gemini, stop: 'STOP' },
    { api: 'google-generative', path: '/v1beta', send: gemini, stop: 'STOP', pings: true },
    { api: 'openai-completions', path: '/v1', send: openai, stop: 'stop' },
    { api: 'anthropic-messages', path: '', send: anthropic, stop: 'end_turn' },
    { api: 'openai-responses', path: '/v1', send: responses, stop: 'completed' },
  ]
  const timers = []
  const server = createServer(async (req, res) => {
    for await (const _ of req) { /* the request, not looked at */ }
    const which = cases[Number(new URL(req.url, 'http://x').pathname.split('/')[1])]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    which.send(res, (piece, event) => res.write(`${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(piece)}\n\n`))
    if (which.pings) timers.push(setInterval(() => res.write(': keep-alive\n\n'), 1000))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    timers.forEach(clearInterval)
    server.closeAllConnections()
    server.close()
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const started = Date.now()
  const results = await Promise.all(cases.map((c, i) => {
    const provider = normalizeProvider({ name: `p${i}`, api: c.api, baseURL: `${base}/${i}${c.path}`, apiKey: 'k', models: ['m'], timeout: 60 })
    return complete(provider, 'm', { system: '掌柜', messages: [{ role: 'user', content: '推门进去。' }] })
  }))
  const took = Date.now() - started
  assert.ok(took >= END_GRACE_MS && took < END_GRACE_MS + 3000, `let go after the grace, not at the 60 s 超时 (${took} ms)`)
  results.forEach((result, i) => {
    assert.equal(result.text, '雨下得很大。', cases[i].api)
    assert.equal(result.stopReason, cases[i].stop, cases[i].api)
    assert.equal(result.truncated, false, `${cases[i].api}: a whole answer, not one cut off`)
    assert.ok(result.usage, `${cases[i].api}: its tokens kept`)
  })
})
