// What the 插件挑记忆 tests share (plugin-recall.test.mjs, and subscription-plugin-recall.test.mjs, which stays out of the
// public source with the subscription it needs): a plugin that picks, the memory book, an app and engine on the same data.
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createStore } from '../server/store.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { activePath } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { createFrameStorage } from '../server/frame-storage.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createTransport } from '../server/transport.mjs'

export const picks = (body, options = '') => `CicaTavern.memory.provideRecall(ctx => { ${body} }${options && `, ${options}`})`

export const ENTRIES = [
  { id: 'watch', kind: 'thing', title: '祖母的怀表', keys: ['怀表'], text: '银色，停在三点十七分。', from: 1, to: 1 },
  { id: 'snow', kind: 'person', title: '林雪', keys: ['林雪'], text: '邮局职员，话少。', from: 1, to: 2 },
  { id: 'promise', kind: 'promise', title: '看海之约', keys: ['看海'], text: '周末一起去看海。', from: 2, to: 2, story: { state: 'open' } },
  { id: 'secret', kind: 'event', title: '塔顶', keys: ['灯塔'], text: '钥匙藏在塔顶。', from: 2, to: 2, story: { knownBy: ['林雪'] } },
  { id: 'muted', kind: 'event', title: '旧事', keys: ['旧事'], text: '不要再提。', from: 1, to: 1, story: { muted: true } },
]
export const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))
export const pastOf = text => /<往事>\n([\s\S]*?)\n<\/往事>/.exec(text)?.[1] ?? null

/** An app to install plugins in, and an engine on the same data whose sandboxes and error log the test sees. */
export async function setup(t, { memory = { enabled: true }, compacted = true, entries = ENTRIES, subscription = null } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-recall-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  const asked = []
  let hang = false
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    asked.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '雪还在下。' } }] })}\n\n`)
    if (hang) return
    res.end(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off', memory, autoContinue: false })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '林雪', first_mes: '雪下了一整夜。' } })
  await store.saveCard(card)
  const app = await createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(() => {
    app.network.stop()
    for (const server of [listening, model]) {
      server.closeAllConnections?.()
      server.close()
    }
  })
  const call = async (where, method = 'GET', body) => {
    const res = await fetch(`http://127.0.0.1:${listening.address().port}${where}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) })
    const json = await res.json()
    if (!res.ok) throw new Error(json.error)
    return json
  }
  const problems = []
  const frameStorage = createFrameStorage(path.join(root, 'frame-storage'))
  const transport = createTransport(store, { frameStorage, onProblem: (plugin, text) => problems.push(`${plugin}：${text}`) })
  t.after(() => transport.close())
  const engine = createEngine(store, { proxy: null }, null, { transport, subscription: subscription?.(store, root) ?? null })
  const { id: chatId } = await call('/api/chats', 'POST', { cardId: card.id })
  const path_ = async () => activePath(await store.getChat(chatId))
  /** A turn after the newest reply, or after `from`: { nodeId, prompt: the player's message as it went, node: that message }. */
  const turn = async (input, from = null) => {
    const { nodeId } = await engine.runTurn(chatId, { parentId: from ?? (await path_()).at(-1).id, input }, () => {})
    const chat = await store.getChat(chatId)
    const node = chat.nodes[chat.nodes[nodeId].parent]
    return { nodeId, node, prompt: asked.length ? textOf(asked.at(-1).messages.at(-1).content) : node.prompt }
  }
  if (!subscription) {
    await turn('收下怀表')
    await turn('约好看海')
  } else for (const input of ['收下怀表', '约好看海']) await turn(input)
  const chat = await store.getChat(chatId)
  const tip = activePath(chat).at(-1)
  tip.memory = { entries, turns: 2, by: 'manual', at: new Date().toISOString() }
  if (compacted) tip.compaction = { summary: '你在旧邮局遇见了林雪。'.repeat(10), turns: 2, at: new Date().toISOString() }
  await store.saveChat(chat)
  const install = async (name, code, { allow = false, more = [] } = {}) => {
    const file = { format: 'cicatavern-plugin', version: 1, name, scripts: [code, ...more].map((content, i) => ({ name: `s${i}`, content })) }
    const { id } = await call('/api/plugins/import', 'POST', { filename: 'x.json', data: Buffer.from(JSON.stringify(file)).toString('base64') })
    await call(`/api/plugins/${id}`, 'PUT', { on: true })
    if (allow) await call(`/api/plugins/${id}/transport`, 'PUT', { decision: 'allow' })
    return id
  }
  const off = id => call(`/api/plugins/${id}`, 'PUT', { on: false })
  return { store, engine, transport, problems, frameStorage, call, chatId, tip: tip.id, path: path_, turn, install, off, asked, hangs: value => (hang = value) }
}
