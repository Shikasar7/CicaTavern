// An imported SillyTavern chat whose hidden round sits next to a line of the same side that is not hidden (a group chat,
// lines deleted): st-chat.mjs puts an empty line of the other side between them (3e21182), and the turn after the import
// sends no empty message to any API (Anthropic's and Gemini's own refuse one), the sides still taking turns and the
// hidden round left out (the release check on 3e21182). Each API type answered by a provider of its own here.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createStore } from '../server/store.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { normalizeProvider } from '../server/providers.mjs'

const gemini = text => `data: ${JSON.stringify({ modelVersion: 'm1', usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 }, candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }] })}\n\n`
const openai = text => `data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`
const anth = (type, rest) => `event: ${type}\ndata: ${JSON.stringify({ type, ...rest })}\n\n`
const anthropic = text => anth('message_start', { message: { model: 'm1', usage: { input_tokens: 20, output_tokens: 1 } } }) + anth('content_block_start', { index: 0, content_block: { type: 'text', text: '' } }) + anth('content_block_delta', { index: 0, delta: { type: 'text_delta', text } }) + anth('content_block_stop', { index: 0 }) + anth('message_delta', { delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } }) + anth('message_stop', {})
const ANSWER = { 'google-generative': gemini, 'openai-completions': openai, 'anthropic-messages': anthropic }

const header = { user_name: '小舟', character_name: '青', chat_metadata: {} }
const row = (is_user, mes, extra = {}) => ({ name: is_user ? '小舟' : '青', is_user, is_system: false, send_date: '2026-08-04T04:35:41.023Z', mes, ...extra })
const hide = { is_system: true }
const cases = {
  'hidden round then a lone reply': [row(false, '开场。'), row(true, '第一句。'), row(false, '第一回。'), row(true, '藏起来的话。', hide), row(false, '藏起来的回。', hide), row(false, '另一个角色说的。')],
  'a lone line then a hidden round': [row(false, '开场。'), row(true, '第一句。'), row(false, '第一回。'), row(true, '没人回的一句。'), row(true, '藏起来的话。', hide), row(false, '藏起来的回。', hide), row(true, '接着说。'), row(false, '回了。')],
}


/** A provider of `api` that answers every request at once and keeps what it was asked. */
async function provider(api) {
  const asked = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    asked.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(ANSWER[api]('好的。'))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const made = normalizeProvider({ name: 'Fake', api, baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test-1234567890abcd', models: [{ id: 'm1' }] })
  return { made, asked, server }
}

/** The turns a request carries, as [role, text], whatever the API's shape (its system prompt left out). */
const turnsOf = (api, body) => (api === 'google-generative'
  ? body.contents.map(c => [c.role, c.parts.map(p => p.text).join('')])
  : body.messages.filter(m => m.role !== 'system').map(m => [m.role, typeof m.content === 'string' ? m.content : m.content.map(b => b.text ?? '').join('')]))

for (const api of Object.keys(ANSWER)) {
  for (const [name, rows] of Object.entries(cases)) {
    test(`${api}, ${name}: the turn after the import sends no empty message, the sides taking turns, the hidden round left out`, async t => {
      const { made, asked, server } = await provider(api)
      const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-empty-'))
      const store = createStore(dataRoot)
      await store.init()
      await store.saveProviders([made])
      await store.saveSettings({ model: `${made.id}/m1`, subscription: 'off', autoFillChoices: false })
      const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '青', first_mes: '开场。' } })
      await store.saveCard(card)
      const running = await createApp({ dataRoot, proxy: 'off', edition: 'release' })
      const listening = await running.listen({ port: 0 })
      t.after(async () => {
        running.network.stop()
        listening.closeAllConnections?.()
        listening.close()
        server.closeAllConnections?.()
        server.close()
        await rm(dataRoot, { recursive: true, force: true }).catch(() => {})
      })
      const headers = { 'content-type': 'application/json', 'x-agent-tavern': '1' }
      const base = `http://127.0.0.1:${listening.address().port}`
      const text = [header, ...rows].map(r => JSON.stringify(r)).join('\n')
      const chat = await (await fetch(`${base}/api/chats/import-sillytavern`, { method: 'POST', headers, body: JSON.stringify({ cardId: card.id, filename: 'x.jsonl', text }) })).json()
      const out = await (await fetch(`${base}/api/chats/${chat.id}/turn`, { method: 'POST', headers, body: JSON.stringify({ parentId: chat.path.at(-1).id, input: '新的一句。' }) })).text()
      const done = out.split('\n\n').filter(l => l.startsWith('data: ')).map(l => JSON.parse(l.slice(6))).find(e => e.type === 'done' || e.type === 'error')
      assert.equal(done?.type, 'done')
      const turns = turnsOf(api, asked[0])
      assert.ok(turns.every(([, said]) => said.trim()), `no empty message: ${JSON.stringify(turns)}`)
      assert.ok(turns.every(([role], i) => i === 0 || role !== turns[i - 1][0]), `the sides take turns: ${JSON.stringify(turns.map(([role]) => role))}`)
      assert.ok(!turns.some(([, said]) => said.includes('藏起来')), 'the hidden round is not sent')
      assert.ok(turns.some(([, said]) => said.includes(name.startsWith('hidden') ? '另一个角色说的' : '没人回的一句')), 'the line beside it is')
    })
  }
}
