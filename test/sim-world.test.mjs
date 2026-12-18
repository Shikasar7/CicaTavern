// 模拟经营 and the card's worldbook: whoever the venue says is in has their entry sent, though no one has named them yet.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { createChat } from '../server/chats.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createEngine } from '../server/engine.mjs'
import { createRulebooks } from '../server/game.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createSimbooks } from '../server/sim.mjs'
import { createStore } from '../server/store.mjs'

const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))

test('a guest the board names brings their worldbook entry; one who is not in does not', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sim-world-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '灯亮着。' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const entry = (name, content) => ({ keys: [name], secondary_keys: [], comment: name, content, constant: false, selective: false, insertion_order: 10, enabled: true, position: 'before_char', extensions: {} })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '渡口', description: '一间茶铺。', first_mes: '天亮了。', character_book: { name: '渡口', entries: [entry('老橹', '老橹只有一只耳朵。'), entry('周簿', '周簿的帽子是借的。')] } } })
  await store.saveCard(card)
  const simbooks = createSimbooks(store)
  // 周簿's side is at odds with the venue: he never comes in.
  await simbooks.change(card.id, { level: 'on', factions: [{ id: 'boat', name: '船帮', members: ['老橹'] }, { id: 'tax', name: '税吏', members: ['周簿'], rep: -80 }] })
  const engine = createEngine(store, { proxy: null }, null, { simbooks, rulebooks: createRulebooks(store) })
  const chat = await createChat(store, card.id)
  await engine.runTurn(chat.id, { parentId: 'root', input: '我打开门。', sim: { ops: [{ op: 'open_day' }] } }, () => {})
  const sent = requests.at(-1).messages.map(message => textOf(message.content)).join('\n')
  assert.match(sent, /老橹只有一只耳朵/)
  assert.doesNotMatch(sent, /周簿的帽子是借的/)
})
