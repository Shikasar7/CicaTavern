// A synthetic producer crosses the real story SSE, decoder, composer and
// frame bridge. No subscription, external model or file tool is invoked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { instance } from './sync-helpers.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, createChat } from '../server/chats.mjs'
import { emitTurn } from '../server/turn-events.mjs'

const types = [...new Set(readFileSync(new URL('./fixtures/turn-shapes.txt', import.meta.url), 'utf8')
  .trim().split(/\r?\n/).map(line => line.split(' ')[0]))].sort()
const start = {
  type: 'start', api: 'fixture', fork: false, newSession: false, trimmed: null, compacted: null,
  injected: [], templateErrors: [], by: '', watch: false, worldInfo: [{ title: 'north' }],
}
const phases = [
  { type: 'compacting', reason: 'turns', every: 10, used: 50, threshold: 50 },
  { type: 'compact_request', id: 'q1', nodeId: 'root', plugin: 'none' },
  { type: 'compacted', turns: 10, chars: 234 },
  start,
  { type: 'quiet', seconds: 12, begun: true },
  { type: 'quiet', seconds: 0 },
  { type: 'rate_limit', info: {} },
  { type: 'reasoning', text: 'old thought' },
  { type: 'delta', text: 'not the final reply' },
  { type: 'retrying', provider: 'fixture', attempt: 1, of: 2, wait: 50 },
  { type: 'restart' },
  { type: 'lookup', op: 'search_help', target: 'history', step: 1 },
  { type: 'page_request', id: 'r1', request: { messages: [] }, canUseTools: false },
  { type: 'tool', name: 'read_file', args: { path: 'example' }, said: 'looking', step: 1 },
  { type: 'tool_wait' },
  { type: 'tool_done', ok: true, step: 1, summary: { op: 'read', path: 'example' } },
  { type: 'rescuing', plugin: 'test', round: 1 },
  { type: 'restart' },
  { type: 'delta', text: '月色' },
  { type: 'continuing', round: 1 },
  { type: 'delta', text: '照进了院子。' },
  { type: 'written' },
]
const failure = [
  { type: 'compacting', reason: 'usage', used: 123, threshold: 110 },
  { type: 'compact_plugin_failed', name: 'fixture', message: 'fixture' },
  { type: 'compact_failed', message: 'fixture' },
  start,
  { type: 'delta', text: 'uncommitted' },
  { type: 'written' },
]
const prepare = [{ type: 'filling' }, { type: 'choosing' }]
const begin = ['message_sent', 'generation_started', 'world_info_activated']
const end = ['generation_ended', 'message_received', 'character_message_rendered']
const kinds = list => list.map(e => e.type)

test('the browser wire fixtures cover every recorded story event', () => {
  assert.equal(types.length, 24)
  assert.deepEqual([...new Set([...kinds(phases), ...kinds(failure), ...kinds(prepare), 'done', 'error'])].sort(), types)
})

for (const mode of ['plain', '1', '2', 'failed', 'stopped']) {
  test('the committed view precedes its end events, without replay: ' + mode, { skip: !browserPath(), timeout: 45000 }, async t => {
    const { app, base } = await instance(t)
    await app.store.saveSettings({ privacyNotice: 1, autoFillUpdate: false, autoFillChoices: false })
    const card = normalizeCard({ name: 'test', first_mes: 'hello' })
    await app.store.saveCard(card)
    const chat = await createChat(app.store, card.id)
    chat.nodes.root.state = { value: 0, words: 'old'.repeat(600) }
    await app.store.saveChat(chat)
    let confirm
    const gate = new Promise(resolve => { confirm = resolve })
    const stopped = mode === 'stopped'
    const failed = mode === 'failed' || stopped
    let stopRequested = false
    if (stopped) t.mock.method(app.engine, 'stop', id => {
      assert.equal(id, chat.id)
      stopRequested = true
      confirm()
      return true
    })
    const sequence = failed ? failure : phases
    const producer = t.mock.method(app.engine, 'runTurn', async (id, args, send, { onRead }) => {
      assert.equal(id, chat.id)
      const saved = await app.store.getChat(id)
      onRead(saved)
      for (const event of sequence) emitTurn(send, event)
      await gate
      if (failed) throw Object.assign(Error('fixture: not saved'), { status: stopped ? 499 : 409 })
      saved.nodes.root.sel = 'player'
      saved.nodes.player = { id: 'player', role: 'user', parent: 'root', text: args.input, sel: 'reply' }
      const text = '月色照进了院子。'
      saved.nodes.reply = { id: 'reply', role: 'assistant', text, display: text, parent: 'player', state: { ...saved.nodes.root.state, value: 1 } }
      await app.store.saveChat(saved)
      for (const event of prepare) emitTurn(send, event)
      return { chat: saved, nodeId: 'reply' }
    })
    const page = await openPage(base + '/?mute')
    t.after(() => page.close())
    try {
      await page.until("document.querySelector('#input:enabled') && document.querySelector('#transcript').textContent.includes('hello')")
      await page.evaluate(`(() => {
        const types = new Set(${JSON.stringify(types)})
        const parse = JSON.parse, request = window.fetch
        window.journal = { stream: [], frame: [], extra: [], version: 0 }
        JSON.parse = function (...args) {
          const e = parse(...args)
          if (types.has(e?.type) && typeof args[0] === 'string' && args[0].startsWith('{"type":')) {
            journal.stream.push(e.type)
            if (e.type === 'done') journal.version = e.sharedStates || (e.chat.path.some(n => n.sameState) ? 1 : 0)
          }
          return e
        }
        const mode = ${JSON.stringify(mode)}
        window.fetch = (url, options = {}) => {
          if (url === '/api/chats/${chat.id}/turn') {
            if (mode === 'plain') delete options.headers['x-shared-states']
            if (mode === '1') options.headers['x-shared-states'] = '1'
          } else if (url === '/api/chats/${chat.id}' && !options.headers?.['x-shared-states']) journal.extra.push(url)
          return request(url, options)
        }
        const frame = document.createElement('iframe')
        frame.hidden = true
        frame.className = 'card-frame'
        frame.dataset.loaded = 'true'
        document.body.append(frame)
        let latest
        frame.contentWindow.addEventListener('message', ({ data }) => {
          if (data.agentTavernChat) latest = data.agentTavernChat
          const e = data.agentTavernEvent
          if (e) journal.frame.push([e.type, latest?.lastId, latest?.latest?.value, e.args[0]])
        })
        document.querySelector('#input').value = 'only once'
        document.querySelector('#composer').requestSubmit()
      })()`)
      await page.until("journal.stream.includes('written') && journal.frame.length >= 3", 12000)
      assert.deepEqual(await page.evaluate('journal.stream'), kinds(sequence))
      assert.deepEqual(await page.evaluate('journal.frame.map(row => row[0])'), begin)
      assert.equal(await page.evaluate("document.querySelector('#input').disabled"), true)
      assert.equal(activePath(await app.store.getChat(chat.id)).length, 1)
      if (stopped) {
        await page.evaluate("document.querySelector('#stop').click()")
        await gate
        assert.equal(stopRequested, true)
      }
    } finally { confirm() }
    await page.until(`journal.stream.includes('${failed ? 'error' : 'done'}') && document.querySelector('#input:enabled') && journal.frame.length >= ${stopped ? 5 : failed ? 4 : 6}`, 12000)
    const log = await page.evaluate('journal')
    assert.deepEqual(log.stream, [...kinds(sequence), ...(failed ? ['error'] : [...kinds(prepare), 'done'])])
    assert.deepEqual(log.frame.map(row => row[0]), failed
      ? [...begin, 'generation_ended', ...(stopped ? ['generation_stopped'] : [])]
      : [...begin, ...end])
    assert.deepEqual(log.extra, [])
    assert.equal(producer.mock.callCount(), 1)
    assert.equal(await page.evaluate("document.querySelector('#input').value"), failed ? 'only once' : '')
    assert.equal(activePath(await app.store.getChat(chat.id)).length, failed ? 1 : 3)
    if (!failed) {
      assert.equal(log.version, Number(mode) || 0)
      assert.deepEqual(log.frame.slice(-3), end.map(name => [name, 2, 1, 2]))
      const transcript = await page.evaluate("document.querySelector('#transcript').textContent")
      assert.match(transcript, /月色照进了院子/)
      assert.doesNotMatch(transcript, /not the final reply|old thought/)
    }
  })
}
