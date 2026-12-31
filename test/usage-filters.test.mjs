// The usage dashboard's filters (server/usage.mjs): what each call was for, lines of 4.0 that do not say it told apart
// all the same, and what is left when it is narrowed by 用途, model, card and chat.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath } from '../server/chats.mjs'
import { createLedger } from '../server/usage.mjs'

const DAY = 24 * 60 * 60 * 1000
const now = Date.now()
// As 4.0 wrote them: no `kind`.
const line = (at, more = {}) => ({ type: 'turn', at: now - at, chatId: 'c1', chatTitle: '茶馆', cardId: 'k1', model: 'p/writer', input: 100, cacheRead: 300, cacheWrite: 0, output: 10, cost: null, firstTokenMs: 900, totalMs: 4000, forked: false, ...more })
const side = { firstTokenMs: null, totalMs: 800 }

async function ledgerOf(t, lines) {
  const root = await mkdtemp(path.join(tmpdir(), 'usage-filters-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 6 }))
  await writeFile(path.join(root, 'usage.jsonl'), lines.map(one => `${JSON.stringify(one)}\n`).join(''))
  return createLedger({ dirs: { root }, listChats: async () => [] })
}

test('lines that do not say what they were for are told apart by what they do say', async t => {
  const ledger = await ledgerOf(t, [
    line(9000),
    line(8000, { firstTokenMs: null, totalMs: null }),
    line(7000, side),
    line(6000, { ...side, forked: true }),
    line(5000, { chatId: 'forge-1', cardId: null, firstTokenMs: null, totalMs: null }),
    line(4000, { chatId: 'novel-k1', firstTokenMs: null, totalMs: null }),
    line(3000, { ...side, kind: 'plugin' }),
    line(2000, { kind: 'a-later-version-has-this' }),
  ])
  const { turns, filters } = await ledger.summary()
  assert.deepEqual(turns.map(one => one.kind), ['story', 'story', 'other', 'compact', 'create', 'novel', 'plugin', 'other'])
  assert.deepEqual(filters.kinds, [
    { id: 'story', turns: 2 }, { id: 'plugin', turns: 1 }, { id: 'compact', turns: 1 }, { id: 'create', turns: 1 }, { id: 'novel', turns: 1 }, { id: 'other', turns: 2 },
  ])
})

test('a 直连对话 is no deleted card, and the rounds 试玩体检 plays are 创作\'s', async t => {
  const ledger = await ledgerOf(t, [line(9000, { cardId: 'direct', chatTitle: '问个问题' })])
  const reply = { id: 'r', role: 'assistant', createdAt: new Date(now).toISOString(), model: 'p/writer', usage: { input: 1 }, timing: { firstTokenMs: 5, totalMs: 9 } }
  await ledger.recordTurn({ id: 't', title: '试玩体检：掌柜', cardId: 'k1', trial: true, nodes: {} }, reply)
  await ledger.recordTurn({ id: 'c1', title: '茶馆', cardId: 'k1', nodes: {} }, reply)
  const { filters, turns } = await ledger.summary({ cards: [{ id: 'k1', name: '掌柜' }] })
  assert.deepEqual(filters.cards.find(row => row.id === 'direct'), { id: 'direct', turns: 1, name: '直连对话', deleted: false })
  assert.deepEqual(turns.map(one => one.kind), ['story', 'create', 'story'])
})

test('narrowed, every number, chart and table is of those calls; each list is counted under the other picks', async t => {
  const ledger = await ledgerOf(t, [
    line(9000), line(8000, { ...side, kind: 'plugin', input: 5, cacheRead: 0 }),
    line(7000, { chatId: 'c2', chatTitle: '雨夜', cardId: 'k2', model: 'p/other' }),
    line(6000, { chatId: 'gone', chatTitle: '旧梦', cardId: 'k3' }),
    line(5000, { chatId: 'forge-1', chatTitle: '创作：新卡', cardId: null, model: null, firstTokenMs: null }),
    line(20 * DAY, { chatId: 'c4', chatTitle: '很久以前', cardId: 'k2' }),
  ])
  const known = { chats: [{ id: 'c1', title: '茶馆二' }, { id: 'c2', title: '雨夜' }, { id: 'c4', title: '很久以前' }], cards: [{ id: 'k1', name: '掌柜' }, { id: 'k2', name: '书生' }] }
  const ask = (only, days = 7) => ledger.summary({ ...known, days, only })

  const all = await ask({})
  assert.equal(all.period.turns, 5)
  assert.deepEqual(all.filters.cards, [
    { id: '', turns: 1, name: '', deleted: false }, { id: 'k3', turns: 1, name: '旧梦', deleted: true }, { id: 'k2', turns: 1, name: '书生', deleted: false }, { id: 'k1', turns: 2, name: '掌柜', deleted: false },
  ])
  assert.deepEqual(all.filters.chats.map(row => [row.id, row.title, row.card, row.deleted]), [['forge-1', '创作：新卡', '', false], ['gone', '旧梦', 'k3', true], ['c2', '雨夜', 'k2', false], ['c1', '茶馆二', 'k1', false]])

  const story = await ask({ kind: 'story', model: null })
  assert.deepEqual([story.period.turns, story.today.turns <= 3, story.turns.length, story.byChat.length], [3, true, 3, 3])
  assert.deepEqual(story.filters.kinds, all.filters.kinds, 'its own list is not narrowed by it')
  assert.deepEqual(story.filters.models, [{ id: 'p/writer', turns: 2, label: 'p/writer' }, { id: 'p/other', turns: 1, label: 'p/other' }])

  const both = await ask({ kind: 'plugin', card: 'k1' })
  assert.deepEqual([both.period.input, both.period.cacheRead, both.filters.chats.length, both.filters.models.length], [5, 0, 1, 1])
  const chat = await ask({ chat: 'c2' })
  assert.deepEqual([chat.turns.map(one => one.chatTitle), chat.filters.cards.length, chat.filters.models.length], [['雨夜'], 4, 1], 'a chat picked leaves the other cards to pick')
  // "None" is a value of its own.
  assert.deepEqual([(await ask({ card: '' })).period.turns, (await ask({ model: '' })).period.turns], [1, 1])

  // Picked, and nothing of it in these days: nothing shown, and the pick still in its list.
  const none = await ask({ chat: 'c4' })
  assert.deepEqual([none.period.turns, none.period.hit, none.filters.chats.find(row => row.id === 'c4')], [0, null, { id: 'c4', turns: 0, title: '很久以前', card: 'k2', deleted: false }])
  assert.equal((await ask({ chat: 'c4' }, 30)).period.turns, 1)
  assert.deepEqual((await ask({ kind: 'novel' })).filters.kinds.find(row => row.id === 'novel'), { id: 'novel', turns: 0 })
})

test('the app writes down what each call was for, and /api/usage narrows by it', { timeout: 60000 }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'usage-kinds-'))
  const model = createServer((req, res) => {
    let body = ''
    req.on('data', piece => (body += piece))
    req.on('end', () => {
      const text = body.includes('剧情存档') ? `<剧情存档>\n${'雪停了，两人在茶馆里约好三天后还伞。'.repeat(20)}\n</剧情存档>` : '雪停了。'
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: text }, finish_reason: 'stop' }], usage: { prompt_tokens: 50, completion_tokens: 5 } })}\n\ndata: [DONE]\n\n`)
    })
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    app.network?.stop()
    for (const one of [server, model]) {
      one.closeAllConnections?.()
      await new Promise(done => one.close(done))
    }
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, ...(body ? { body: JSON.stringify(body) } : {}) })
    const text = await answer.text()
    assert.ok(answer.ok, `${url}: ${text}`)
    return text.startsWith('{') ? JSON.parse(text) : text
  }
  const provider = await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await send('/api/settings', { model: `${provider.id}/writer`, privacyNotice: 1, memory: { enabled: false } }, 'PUT')
  const card = await send('/api/cards/import', { filename: 'x.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。' } })).toString('base64') })
  const { id } = await send('/api/chats', { cardId: card.id })
  for (const input of ['走吧', '再走走']) await send(`/api/chats/${id}/turn`, { parentId: activePath(await app.store.getChat(id)).at(-1).id, input })
  // A card's interface: inside the chat's own conversation, and by its own prompt alone; CicaTavern.model.generate.
  await send(`/api/chats/${id}/frame-generate`, { config: { user_input: '写一句' } })
  await send(`/api/chats/${id}/frame-generate`, { raw: true, config: { ordered_prompts: [{ role: 'user', content: '写一句' }] } })
  await send(`/api/chats/${id}/frame-generate`, { ask: { prompt: '写一句', context: 'none' } })
  await send(`/api/chats/${id}/compact`, {})

  const lines = (await readFile(path.join(root, 'usage.jsonl'), 'utf8')).trim().split('\n').map(one => JSON.parse(one).kind)
  // The replies came without choices, which the app then asked for by itself.
  assert.deepEqual(lines, ['story', 'fill', 'story', 'fill', 'plugin', 'plugin', 'plugin', 'compact'])
  const story = await send('/api/usage?days=7&kind=story', null, 'GET')
  assert.deepEqual([story.period.turns, story.turns.map(one => one.kind)], [2, ['story', 'story']])
  assert.deepEqual(story.filters.kinds, [{ id: 'story', turns: 2 }, { id: 'plugin', turns: 3 }, { id: 'compact', turns: 1 }, { id: 'fill', turns: 2 }])
  assert.deepEqual(story.filters.cards, [{ id: card.id, turns: 2, name: '茶馆', deleted: false }])
  assert.deepEqual(story.filters.models, [{ id: `${provider.id}/writer`, turns: 2, label: '本机 · writer' }], 'with the provider: two may have a model of the same name')
  assert.equal((await send(`/api/usage?days=7&chat=${id}&model=nobody`, null, 'GET')).period.turns, 0)
})
