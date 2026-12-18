// 自定义思考标签 (plans/58 第 2.2–2.5 节): a script's getPresetManager('reasoning').savePreset with a pair of its own is
// kept on the chat's preset (at most 3, literal names, none FOLD_TAG already takes); each reply keeps the tags of when it
// was written and is folded and left out of its story text by them, whatever the preset becomes; add_to_prompts stays
// true (the thinking goes back with the history unless the preset's regex takes it out).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { cleanReasoningTags, editPreset, exportPreset, importOwnPreset, normalizePreset, presetDetail, REASONING_TAGS_MAX } from '../server/presets.mjs'
import { displayText } from '../server/state.mjs'
import { createApp } from '../server/http.mjs'
import { frame } from './frame-vm.mjs'
import { browserPath, openPage } from './browser-page.mjs'

test('kept: literal names, none FOLD_TAG takes, at most 3; through an export; taken away in the window', () => {
  assert.equal(REASONING_TAGS_MAX, 3)
  assert.deepEqual(cleanReasoningTags(['think', '思考', 'scratch', 'scratch', 'a.b', '<x>', 'note-1', 'plan_2', 'more']), ['scratch', 'note-1', 'plan_2'])
  const preset = normalizePreset({ prompts: [{ identifier: 'main', content: '主' }] }, '测试')
  editPreset(preset, { reasoningTags: ['scratch'] })
  assert.deepEqual(presetDetail(preset).reasoningTags, ['scratch'])
  assert.deepEqual(importOwnPreset(JSON.parse(JSON.stringify(exportPreset(preset)))).reasoningTags, ['scratch'])
  editPreset(preset, { reasoningTags: [] })
  assert.equal(preset.reasoningTags, undefined)
  // The story text: without the reply's own thinking; another reply's tags are not this one's.
  assert.equal(displayText('<scratch>想一想</scratch>她点头。', ['scratch']), '她点头。')
  assert.equal(displayText('<scratch>想一想</scratch>她点头。'), '<scratch>想一想</scratch>她点头。')
})

test('in a frame: a pair of its own is kept through the page; a pattern or two names is refused; add_to_prompts stays true', async () => {
  const f = frame({}, { answer: op => (op === 'reasoningTag' ? ['scratch'] : null) })
  const asked = await f.run(`SillyTavern.getContext().getPresetManager('reasoning').savePreset('mine', { prefix: '<scratch>', suffix: '</scratch>' })`)
  assert.deepEqual(JSON.parse(JSON.stringify(asked.filter(one => one.op === 'reasoningTag'))), [{ op: 'reasoningTag', args: { name: 'scratch' } }])
  const refused = await f.run(`globalThis.r = SillyTavern.getContext().getPresetManager('reasoning').savePreset('bad', { prefix: '<a>', suffix: '</b>' }).then(() => 'ok', e => 'refused')`)
  assert.ok(!refused.some(one => one.op === 'reasoningTag'))
  assert.equal(await f.eval('r'), 'refused')
  assert.equal(f.eval('SillyTavern.getContext().powerUserSettings.reasoning.add_to_prompts'), true)
})

test('the server: kept on an imported preset, at most 3; refused on the app\'s own; each reply folds by its own', async t => {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '<scratch>先想想她会怎么说。</scratch>她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-reasoning-tags-'))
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
  const upload = (p, json) => send(p, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const provider = await (await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })).json()
  await send('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const preset = await (await upload('/api/presets/import', { prompts: [{ identifier: 'main', role: 'system', content: '你是叙述者。' }, { identifier: 'chatHistory', marker: true }] })).json()
  const presetId = preset.id ?? preset.preset?.id
  const tag = name => send(`/api/presets/${presetId}/reasoning-tags`, { name })
  assert.deepEqual((await (await tag('scratch')).json()).reasoningTags, ['scratch'])
  assert.deepEqual((await (await tag('scratch')).json()).reasoningTags, ['scratch'], 'once')
  assert.deepEqual((await (await tag('think')).json()).reasoningTags, ['scratch'], 'FOLD_TAG\'s already: not kept again')
  assert.equal((await tag('a.b')).status, 400)
  await tag('two')
  await tag('three')
  assert.equal((await tag('four')).status, 409)
  assert.equal((await send('/api/presets/basic/reasoning-tags', { name: 'x' })).status, 400)
  // A reply written on it keeps its tags, and its story text is without its thinking.
  const card = await (await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '小雨', first_mes: '雨夜。', extensions: {} } })).json()
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  await send(`/api/chats/${chat.id}/preset`, { presetId })
  const latest = await get(`/api/chats/${chat.id}`)
  const events = (await (await send(`/api/chats/${chat.id}/turn`, { parentId: latest.path.at(-1).id, input: '你好' })).text()).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6)))
  assert.ok(events.some(event => event.type === 'done'))
  // The reply being written is folded by the preset's tags (the start says them), the kept one by its own (the view has them).
  assert.deepEqual(events.find(event => event.type === 'start').reasoningTags, ['scratch', 'two', 'three'])
  const shown = (await get(`/api/chats/${chat.id}`)).path.at(-1)
  assert.equal(shown.raw, '<scratch>先想想她会怎么说。</scratch>她点头。')
  assert.deepEqual(shown.reasoningTags, ['scratch', 'two', 'three'])
  const saved = await app.store.getChat(chat.id)
  const reply = Object.values(saved.nodes).find(node => node.role === 'assistant' && node.id !== 'root')
  assert.deepEqual(reply.reasoningTags, ['scratch', 'two', 'three'])
  assert.equal(reply.display, '她点头。')
  // The preset forgets them: the reply keeps its own.
  await send(`/api/presets/${presetId}`, { reasoningTags: [] }, 'PUT')
  assert.deepEqual((await app.store.getChat(chat.id)).nodes[reply.id].reasoningTags, ['scratch', 'two', 'three'])
})

test('the page folds a reply\'s own thinking: while it is written (the start\'s tags) and once kept (the view\'s)', { skip: !browserPath() }, async t => {
  let release = null
  const held = new Promise(resolve => { release = resolve })
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const chunk = content => res.write(`data: ${JSON.stringify({ model: 'writer', choices: [{ delta: { content }, finish_reason: null }] })}\n\n`)
    chunk('<scratch>想好了要')
    await held
    chunk('说什么。<scratch>再想想</scratch>还在想</scratch>她点头。')
    res.end(`data: ${JSON.stringify({ model: 'writer', choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-reasoning-page-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let page = null
  let other = null
  t.after(async () => {
    release()
    await page?.close()
    await other?.close()
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body, method = 'POST') => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const upload = (p, json) => send(p, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const provider = await (await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })).json()
  await send('/api/settings', { model: `${provider.id}/writer`, autoFillChoices: false, autoFillUpdate: false }, 'PUT')
  const preset = await (await upload('/api/presets/import', { prompts: [{ identifier: 'main', role: 'system', content: '你是叙述者。' }, { identifier: 'chatHistory', marker: true }] })).json()
  const presetId = preset.id ?? preset.preset?.id
  await send(`/api/presets/${presetId}/reasoning-tags`, { name: 'scratch' })
  const card = await (await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '小雨', first_mes: '雨夜。', extensions: {} } })).json()
  const chat = await (await send('/api/chats', { cardId: card.id })).json()
  await send(`/api/chats/${chat.id}/preset`, { presetId })
  await app.store.saveSettings({ privacyNotice: 1 })
  page = await openPage(`${base}/?mute`)
  await page.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('小雨'))`)
  await page.until("!document.querySelector('#send').disabled && document.querySelector('#transcript').textContent.includes('雨夜')")
  await page.evaluate("document.querySelector('#input').value = '你好';document.querySelector('#composer').requestSubmit()")
  // The story's text, its folds left out.
  const story = selector => `(() => { const body = document.querySelector('${selector}'); if (!body) return null; const copy = body.cloneNode(true); copy.querySelectorAll('details').forEach(fold => fold.remove()); return { story: copy.textContent, folded: [...body.querySelectorAll('details')].map(fold => fold.textContent).join('') } })()`
  const live = await page.until(`(() => { const seen = ${story('.msg.streaming .msg-body')}; return seen?.folded.includes('想好了') && seen })()`)
  assert.doesNotMatch(live.story, /想好了|scratch/, 'the thinking being written is folded, not in the story')
  // A page coming back to the turn under way (another device, a dropped connection): told its tags.
  assert.deepEqual((await (await send(`/api/chats/${chat.id}`, undefined, 'GET')).json()).runningTags, ['scratch'])
  other = await openPage(`${base}/?mute`)
  await other.clickWhen(`[...document.querySelectorAll('li')].find(li => li.textContent.includes('小雨'))`)
  await other.until("document.querySelector('#transcript')?.textContent.includes('正在生成')")
  assert.doesNotMatch(await other.evaluate("document.querySelector('#transcript').textContent"), /想好了|scratch/)
  release()
  const elsewhere = await other.until(`(() => { if (document.querySelector('.msg.streaming')) return null; const seen = ${story('#transcript .msg.assistant:last-of-type .msg-body')}; return seen?.story.includes('她点头') && seen })()`)
  assert.doesNotMatch(elsewhere.story, /想好了|scratch|还在想/, 'the page that came back folds it too')
  assert.equal((await (await send(`/api/chats/${chat.id}`, undefined, 'GET')).json()).runningTags, undefined, 'done: no turn under way')
  const kept = await page.until(`(() => { if (document.querySelector('.msg.streaming')) return null; const seen = ${story('#transcript .msg.assistant:last-of-type .msg-body')}; return seen?.story.includes('她点头') && seen })()`)
  assert.doesNotMatch(kept.story, /想好了|scratch|还在想/, 'nested ones of its own name pair by depth: no tail in the story')
  assert.match(kept.folded, /想好了要说什么/)
  await page.cdp('Page.reload')
  const again = await page.until(`(() => { const seen = ${story('#transcript .msg.assistant:last-of-type .msg-body')}; return seen?.story.includes('她点头') && seen })()`)
  assert.doesNotMatch(again.story, /想好了|scratch|还在想/, 'drawn again from the view')
})
