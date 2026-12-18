// 预设参与压缩 (plans/57 第一节): a preset's 压缩要求 and 记忆要求 put together with the app's own words in one place:
// the task's words (or the preset's in their place) → the preset's asks → (the plugins', later) → the player's → the
// output format, never replaced; 8000 characters at most; an entry switched off is not used; a compaction whose reply is
// no archive by them is asked again by the app's own words alone, and its archive says which asks it used.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { assembleTask, presetAsk, PRESET_ASKS_MAX } from '../server/task-asks.mjs'
import { directSummaryInstruction, summaryInstruction } from '../server/recap.mjs'
import { memoryOnlyInstruction, memoryRequest, tidyInContext, tidyRequest } from '../server/memory.mjs'
import { createApp } from '../server/http.mjs'

const NAMES = { user: '旅人', char: '小雨' }
const preset = (uses, prompts = [
  { id: 'main', content: '主', enabled: true },
  { id: 'a', name: '章节', content: '存档按章写，{{char}}的视角。', enabled: true },
  { id: 'b', name: '数字', content: '记下{{getvar::金币}}枚金币。', enabled: true },
  { id: 'off', name: '关着', content: '不该出现', enabled: false },
]) => ({ id: 'p1', name: '我的预设', prompts, uses })

test('a preset\'s asks: its entries for the task, on, in order, macros in; none for a built-in; at most 8000 characters', () => {
  const ask = presetAsk(preset({ compact: ['b', 'a', 'off'], memory: [], replace: {} }), 'compact', { names: NAMES, state: {}, vars: { local: { 金币: 12 }, global: {} } })
  assert.deepEqual(ask, { text: '记下12枚金币。\n\n存档按章写，小雨的视角。', ids: ['b', 'a'], presetId: 'p1', presetName: '我的预设', replace: false, truncated: false })
  assert.equal(presetAsk(preset({ compact: ['off'], memory: [], replace: {} }), 'compact'), null, 'switched off: not used')
  assert.equal(presetAsk(preset(undefined), 'compact'), null)
  assert.equal(presetAsk({ ...preset({ compact: ['a'] }), builtin: true }, 'compact'), null)
  assert.equal(presetAsk(preset({ compact: ['a'], memory: [], replace: { compact: true } }), 'compact').replace, true)
  const long = presetAsk(preset({ compact: ['x'] }, [{ id: 'x', content: '长'.repeat(9000), enabled: true }]), 'compact')
  assert.equal(long.text.length, PRESET_ASKS_MAX)
  assert.equal(long.truncated, true)
})

test('put together: the task → the preset → the plugins → the player → the format; replacing takes only the task\'s words', () => {
  const ask = { text: '预设的话', ids: ['a'], presetId: 'p', presetName: 'P', replace: false }
  const text = assembleTask({ what: '系统的话', ask, plugins: ['<插件的要求>'], note: '玩家的话', format: '最后的格式' })
  const order = ['系统的话', '<预设的附加要求>\n预设的话', '<插件的要求>', '玩家的话', '最后的格式'].map(part => text.indexOf(part))
  assert.ok(order.every((at, i) => at >= 0 && (i === 0 || at > order[i - 1])), text)
  assert.match(text, /以上是预设「P」给这类任务加的要求，照着做；和这项任务本身的说明、输出格式冲突的地方，以任务说明和输出格式为准。/)
  const replaced = assembleTask({ what: '系统的话', ask: { ...ask, replace: true }, note: '玩家的话', format: '最后的格式' })
  assert.equal(replaced, '预设的话\n玩家的话\n最后的格式')
  assert.equal(assembleTask({ what: 'A', format: 'B' }), 'A\nB')
  // In the app's own requests: the format and its tags stay whatever the preset says.
  for (const replace of [false, true]) {
    const one = { ...ask, replace }
    const archive = summaryInstruction(NAMES, '', '玩家的话', one)
    assert.match(archive, /只输出存档本身，放在 <剧情存档> 和 <\/剧情存档> 之间。$/)
    assert.match(archive, /预设的话/)
    assert.equal(/1\. 人物：出场过的重要人物/.test(archive), !replace, 'the system\'s words of what to write go when replaced')
    assert.ok(archive.indexOf('预设的话') < archive.indexOf('玩家的话'))
    assert.match(directSummaryInstruction('', one), /只输出摘要本身，放在 <剧情存档> 和 <\/剧情存档> 之间。$/)
    for (const memory of [memoryRequest(NAMES, [], one), memoryOnlyInstruction(NAMES, [], one), tidyInContext(NAMES, [], 3, '你好', null, one), tidyRequest(NAMES, [], [{ turn: 1, user: 'a', reply: 'b' }], true, one).user]) {
      assert.match(memory, /格式：每条第一行是「\[类别\] 标题 \| 关键词」/, 'the line format stays')
      assert.match(memory, /<记忆条目>/)
      assert.match(memory, /预设的话/)
    }
  }
  // Replacing in a tidy keeps which turns it is about.
  assert.match(tidyInContext(NAMES, [], 3, '你好', null, { ...ask, replace: true }), /只整理最近 3 轮/)
})

// The model: a turn gets a line of story; a compaction gets an archive, unless the preset's asks say 写坏 (then none).
async function setup(t) {
  const asked = []
  // `parts`: the whole history is more than the model reads (413), so the compaction goes in halves.
  let parts = false
  const ARCHIVE = `<剧情存档>\n${'人物：小雨。经过：雨夜里两人在书店相遇，聊了很久的书和天气。'.repeat(8)}\n</剧情存档>\n<记忆条目>\n[人物] 小雨 | 雨\n书店的店员。\n</记忆条目>`
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const json = JSON.parse(body)
    const last = String(json.messages.at(-1)?.content ?? '')
    const compaction = last.includes('剧情存档')
    if (compaction) asked.push(last)
    const whole = json.messages.map(m => String(m.content ?? '')).join('\n')
    if (compaction && last.includes('断网')) {
      res.writeHead(500, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'upstream down' } }))
    }
    if (compaction && parts && whole.includes('你好') && whole.includes('下雨了')) {
      res.writeHead(413, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ error: { message: 'too long' } }))
    }
    const content = !compaction ? '她点头。' : last.includes('写坏') ? '她接着往下说故事。' : ARCHIVE
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-task-asks-'))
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
  await send('/api/settings', { model: `${provider.id}/writer`, memory: { enabled: true } }, 'PUT')
  const card = await (await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '小雨', description: '书店的店员', first_mes: '雨夜。', extensions: {} } })).json()
  /** A chat on a preset whose entries say `compact` (and `memory`), two turns written, then compacted. */
  const compacted = async (compact, { memory = null, enabled = true, failing = false, old = false } = {}) => {
    const imported = await (await upload('/api/presets/import', {
      prompts: [
        { identifier: 'main', role: 'system', content: '你是叙述者。' },
        { identifier: 'chatHistory', marker: true },
        { identifier: 'sum', name: '大总结', role: 'system', content: compact, enabled },
        ...(memory ? [{ identifier: 'mem', name: '记忆', role: 'system', content: memory }] : []),
      ],
      prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'chatHistory', enabled: true }, { identifier: 'sum', enabled }, ...(memory ? [{ identifier: 'mem', enabled: true }] : [])] }],
      uses: { compact: ['sum'], memory: memory ? ['mem'] : [] },
    })).json()
    const chat = await (await send('/api/chats', { cardId: card.id })).json()
    await send(`/api/chats/${chat.id}/preset`, { presetId: imported.id ?? imported.preset?.id })
    if (old) {
      const saved = await app.store.getChat(chat.id)
      delete saved.macroPolicy
      await app.store.saveChat(saved)
    }
    for (const input of ['你好', '下雨了']) {
      const latest = await get(`/api/chats/${chat.id}`)
      const text = await (await send(`/api/chats/${chat.id}/turn`, { parentId: latest.path.at(-1).id, input })).text()
      assert.match(text, /"type":"done"/)
    }
    asked.length = 0
    const done = await send(`/api/chats/${chat.id}/compact`, {})
    if (failing) return { status: done.status, asked: [...asked] }
    assert.equal(done.status, 200, await done.clone().text())
    const view = await get(`/api/chats/${chat.id}`)
    return { asks: view.path.at(-1).compaction?.asks ?? null, asked: [...asked], chat: view }
  }
  return { app, compacted, get, send, inParts: on => { parts = on } }
}

test('a compaction by the preset\'s asks: sent with them, recorded; no archive by them, asked again without; switched off, not used', async t => {
  const { compacted } = await setup(t)
  const good = await compacted('存档按章写。', { memory: '只记人物。' })
  assert.equal(good.asked.length, 1)
  assert.match(good.asked[0], /<预设的附加要求>\n存档按章写。/)
  assert.match(good.asked[0], /<预设的附加要求>\n只记人物。/)
  assert.deepEqual(good.asks.compact, { presetId: good.asks.compact.presetId, presetName: good.asks.compact.presetName, ids: ['sum'], replace: false })
  assert.equal(good.asks.memory.dropped, undefined)
  // The turns never had it.
  const fresh = await compacted('写坏它。')
  assert.equal(fresh.asked.length, 2, 'asked again')
  assert.match(fresh.asked[0], /写坏它/)
  assert.doesNotMatch(fresh.asked[1], /写坏它|预设的附加要求/)
  assert.equal(fresh.asks.compact.dropped, true)
  assert.ok(fresh.chat.path.at(-1).compaction.summary.length > 0, 'compacted all the same')
  // Both tries were billed: the usage counts the two.
  const once = good.chat.path.at(-1).compaction.usage
  const twice = fresh.chat.path.at(-1).compaction.usage
  assert.ok(Object.keys(once).some(key => typeof once[key] === 'number' && once[key] > 0))
  for (const key of Object.keys(once)) if (typeof once[key] === 'number') assert.equal(twice[key], once[key] * 2, key)
  const off = await compacted('不该用上。', { enabled: false })
  assert.equal(off.asks, null)
  assert.doesNotMatch(off.asked[0], /不该用上/)
})

test('in parts: a half not an archive by the preset\'s asks is asked again without them, as a whole one is', async t => {
  const { compacted, inParts } = await setup(t)
  inParts(true)
  const done = await compacted('写坏它。')
  assert.match(done.asked[0], /写坏它/)
  assert.ok(done.asked.slice(1).some(text => !/写坏它|预设的附加要求/.test(text)), 'asked again without the asks')
  assert.equal(done.asks.compact.dropped, true)
  assert.ok(done.chat.path.at(-1).compaction.summary.length > 0, 'compacted all the same')
})

test('the provider failing is no archive by the asks: not asked again without them', async t => {
  const { compacted, inParts } = await setup(t)
  inParts(true)
  const done = await compacted('断网。', { failing: true })
  assert.equal(done.status, 502)
  assert.ok(done.asked.every(text => /断网/.test(text)), 'never asked without the asks')
})

test('the new macros in the asks and the player\'s 附加要求: filled in, read only, on the new rules; a chat from before as it was', async t => {
  const { app, compacted } = await setup(t)
  await app.store.updateSettings(current => ({ toolPrompts: { ...current.toolPrompts, memory: '玩家记得：今天{{isodate}}。' } }))
  const ask = '按{{isodate}}记日期；最后一句是「{{lastCharMessage}}」；{{char}}是{{description}}。'
  const fresh = await compacted(ask)
  assert.match(fresh.asked[0], /按\d{4}-\d\d-\d\d记日期；最后一句是「她点头。」；小雨是书店的店员。/)
  assert.match(fresh.asked[0], /玩家记得：今天\d{4}-\d\d-\d\d。/)
  const old = await compacted(ask, { old: true })
  assert.match(old.asked[0], /按\{\{isodate\}\}记日期；最后一句是「\{\{lastCharMessage\}\}」；小雨是\{\{description\}\}。/, 'as it was: only the names')
  assert.match(old.asked[0], /玩家记得：今天\{\{isodate\}\}。/)
})
