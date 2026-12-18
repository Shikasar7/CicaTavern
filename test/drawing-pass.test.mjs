// A long chat's drawing reads once what is the same for all its messages (web/app.js drawingPass): the workshop's
// sources walk the whole chat, and with each message asking for them itself a chat of thousands of rounds took seconds
// to open (5,000 rounds: 4–5 s, most of it there; measured 2026-12-16).
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { createChat } from '../server/chats.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const ROUNDS = 120

/** A chat of `ROUNDS` rounds: a compaction partway, hidden rounds on both sides of it, a round that brought memories back. */
function longChat() {
  const nodes = { root: { id: 'root', parent: null, role: 'assistant', text: '开场', display: '开场', state: {}, createdAt: '2026-01-01T00:00:00.000Z' } }
  let parent = 'root'
  let clock = 0
  const stamp = () => new Date(Date.UTC(2026, 0, 1, 0, 0, ++clock)).toISOString()
  for (let i = 1; i <= ROUNDS; i++) {
    const user = { id: `u${i}`, parent, role: 'user', text: `第${i}轮`, createdAt: stamp() }
    const reply = { id: `a${i}`, parent: user.id, role: 'assistant', text: `回复${i}`, display: `回复${i}`, state: { n: i }, createdAt: stamp() }
    if (i === 20 || i === 80) Object.assign(user, { hidden: true }), Object.assign(reply, { hidden: true })
    if (i === 50) reply.compaction = { summary: '前情。', turns: 50, at: '2026-01-01T00:02:00.000Z' }
    if (i === 100) user.recalledTitles = ['旧事']
    nodes[user.id] = user
    nodes[reply.id] = reply
    parent = reply.id
  }
  return { id: 'c1', cardId: 'k1', title: 't', names: { char: '她', user: '你' }, systemPrompt: '', nodes, createdAt: '', updatedAt: '' }
}

test('a chat drawn whole (全部显示) asks for the workshop\'s sources once a drawing, not once a message (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-drawing-pass-'))
  const app = createApp({ dataRoot: root, proxy: 'off' })
  const server = await app.listen({ port: 0, listen: 'local' })
  let page = null
  t.after(async () => {
    await page?.close()
    app.network.stop()
    await new Promise(done => { server.close(done); server.closeAllConnections() })
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const home = normalizeCard({ name: 'home', first_mes: 'ready' })
  const card = normalizeCard({ name: 'target', first_mes: '开场' })
  for (const one of [card, home]) await app.store.saveCard(one)
  await app.store.saveChat({ ...longChat(), id: 'ab0123456789abcd', cardId: card.id, title: 'long', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z' }, { keepTime: true })
  // The other card's chat is the latest: the page opens on it, and the long one is opened with the recorder on.
  const first = await createChat(app.store, home.id)
  await app.store.saveChat({ ...first, title: 'home' })

  page = await openPage(`http://127.0.0.1:${server.address().port}/?mute`)
  await page.until("document.querySelector('#chat-title')?.textContent === 'home' && document.querySelector('#input:enabled')")
  await page.evaluate("import('/render.js').then(({ perf }) => perf.setOn(true))")
  await page.click(`#card-list li[data-id="${card.id}"]`)
  // Opened on its latest 40 rounds (plans/66); 全部显示 draws it whole, timed as an action of its own.
  await page.until(`document.querySelector('#chat-title')?.textContent === 'long' && document.querySelectorAll('#transcript .msg[data-id]').length === 80`)
  await page.until(`!document.querySelector('#send').disabled`)
  await page.evaluate(`import('/render.js').then(({ perf }) => { const end = perf.begin('whole'); [...document.querySelectorAll('.earlier-bar button')].find(b => b.textContent === '全部显示').click(); end() })`)
  const drawn = 2 * ROUNDS + 1
  await page.until(`document.querySelectorAll('#transcript .msg[data-id]').length === ${drawn}`)
  const spans = await page.until(`import('/render.js').then(({ perf }) => {
    const action = perf.actions().find(item => item.done && item.kind === 'whole' && item.spans.some(span => span.name === 'messages'))
    return action ? JSON.stringify(Object.fromEntries(action.spans.map(span => [span.name, span.count]))) : null
  })`).then(JSON.parse)
  // The 80 drawn already are kept as they were; every other message is drawn.
  assert.ok(spans.regex >= drawn - 80, `every message not drawn yet was drawn (${spans.regex} of ${drawn - 80})`)
  // A few askings (a drawing or two), never one a message.
  assert.ok(spans.sources >= 1 && spans.sources <= 6, `the sources asked for ${spans.sources} times for ${spans.regex} messages drawn`)

  // What a message's place in the chat decides is as before: the round that brought memories back says so, no other.
  const lines = await page.evaluate("JSON.stringify([...document.querySelectorAll('#transcript .msg:has(.recall-line)')].map(item => item.dataset.id))").then(JSON.parse)
  assert.deepEqual(lines, ['a100'])
  const hidden = await page.evaluate("JSON.stringify([...document.querySelectorAll('#transcript .msg.hidden-round')].map(item => item.dataset.id).sort())").then(JSON.parse)
  assert.deepEqual(hidden, ['a20', 'a80', 'u20', 'u80'])
})

test('one message drawn on its own still looks up its place and the sources itself', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  // The whole chat's drawing hands them in; nothing drawn keeps the pass.
  assert.match(app, /const pass = drawingPass\(chat, scripts, lastCompaction\)/)
  assert.match(app, /renderNode\(chat, node, node === lastAssistant, depth, pass, index\)/)
  assert.match(app, /const at = index \?\? chat\.path\.findIndex\(n => n\.id === node\.id\)/)
  assert.match(app, /const sources = pass \? pass\.sources\(\) : workshopSources\(chat, scripts\)/)
  const node = app.slice(app.indexOf('function renderNode('), app.indexOf('// When each reply\'s 想起 line'))
  assert.equal(node.split(/\bpass\b/).length - 1, 4, 'renderNode reads the pass at its start only (its parameter, replyDisplay, the last compaction twice): no button keeps it')
})
