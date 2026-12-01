// 查看提示词's 分项大小 (engine.promptBreakdown): the parts add up to what the next request carries ahead of its own message.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, createChat } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { splitBlocks } from '../server/prompt-parts.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createStore } from '../server/store.mjs'
import { normalizeBook } from '../server/worldbook.mjs'

const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))

async function fakeModel(t) {
  const requests = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `第${requests.length}次回复。` }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return { baseURL: `http://127.0.0.1:${server.address().port}/v1`, requests }
}

test('the parts: the prefix, the preset lead once, the opening and lore by block, the replies; as the next request has them', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-parts-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const fake = await fakeModel(t)
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: fake.baseURL, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const book = normalizeBook({ name: '雪国', entries: { 0: { uid: 0, key: ['灯笼'], content: '灯笼是祖母留下的。' } } }, 'x', { standalone: true })
  await store.saveBook(book)
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '林雪', description: '林雪是邮局职员。', first_mes: '雪下了一整夜。'.repeat(20) } })
  card.worldbookIds = [book.id]
  await store.saveCard(card)
  const engine = createEngine(store, { proxy: null })
  const created = await createChat(store, card.id)
  // The preset's messages ahead of the history (withLead): counted once, as their own part.
  const chat = await store.getChat(created.id)
  chat.presetLead = [{ role: 'user', content: '照规范写。' }, { role: 'assistant', content: '明白。' }]
  await store.saveChat(chat)
  const turn = async input => {
    const tip = activePath(await store.getChat(created.id)).at(-1)
    await engine.runTurn(created.id, { parentId: tip.id, input }, () => {})
  }
  await turn('你好')
  await turn('提着灯笼的人是谁？')

  const info = await engine.promptBreakdown(created.id)
  const part = key => info.parts.find(item => item.key === key)
  assert.equal(info.turns, 2)
  assert.equal(part('lead').count, 2)
  assert.equal(part('lead').chars, '照规范写。'.length + '明白。'.length)
  assert.equal(part('block:开场').count, 1)
  assert.ok(part('block:开场').chars > '雪下了一整夜。'.length * 20)
  assert.equal(part('block:世界书').count, 1)
  assert.equal(part('block:玩家输入').count, 2)
  assert.equal(part('replies').count, 2)

  // The next request: the system message, then exactly what the parts counted, then its own new message.
  await turn('我们走吧')
  const sent = fake.requests.at(-1).messages
  const ahead = sent.slice(0, -1).reduce((sum, message) => sum + textOf(message.content).length, 0)
  // Less only the blank lines between a message's blocks, which no part holds.
  const between = sent.slice(0, -1).filter(message => message.role === 'user').reduce((sum, message) => {
    const text = textOf(message.content)
    return sum + text.length - splitBlocks(text).reduce((kept, block) => kept + block.text.length, 0)
  }, 0)
  assert.ok(between < 40)
  assert.equal(info.chars, ahead - between)
})
