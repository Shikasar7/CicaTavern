import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createStore } from '../server/store.mjs'
import { activePath, chatView } from '../server/chats.mjs'
import { archiveBoards, playerRecord, projectRecord } from '../server/gameplay-record.mjs'
import { gameplayViews, turnActions } from '../web/gameplay-view.js'

test('open an old 3.2 branch without rewriting its operations, variables or boards', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'legacy-boards-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const store = createStore(root)
  await store.init()
  const { saved } = JSON.parse(await readFile(new URL('./golden/both.json', import.meta.url), 'utf8'))
  await store.saveChat(structuredClone(saved), { keepTime: true })
  const opened = await store.getChat(saved.id)
  const tip = activePath(opened).at(-1)
  const view = chatView(opened)
  const shown = view.path.at(-1)
  for (const key of ['state', 'game', 'sim']) assert.deepEqual(shown[key], saved.nodes[tip.id][key])
  assert.deepEqual(archiveBoards(activePath(opened)), { game: shown.game, sim: shown.sim })
  for (const floor of view.path.filter(f => f.role === 'user')) {
    const old = saved.nodes[floor.id]
    assert.deepEqual(floor.simOps, old.simOps)
    assert.deepEqual(floor.gameOps, old.gameOps)
  }
  assert.deepEqual(opened, saved)
  assert.deepEqual(await store.getChat(saved.id), saved)
  assert.deepEqual(playerRecord({}), {})
  assert.deepEqual(turnActions({ ops: [] }, []), {})
})

test('the public floor carries all gameplay slots, in adapter order, without private writes', () => {
  const root = {
    id: 'root', parent: null, role: 'assistant', display: 'start', text: 'start',
    game: {}, sim: { day: 8 }, gate: { kind: 'test' }, check: { passed: false },
    battle: {}, gameOps: [], simOps: [], auto: false, gameWrites: [], simWrites: [],
    globalWriteFailed: false, simSeen: ['internal'],
  }
  const chat = { nodes: { root }, systemPrompt: '' }
  const publicFields = projectRecord(root)
  const keys = Object.keys(publicFields)
  const [floor] = chatView(chat).path
  const order = Object.keys(floor)
  const first = order.indexOf('state') + 1
  assert.deepEqual(order.slice(first, first + keys.length), keys)
  for (const key of keys) assert.equal(floor[key], publicFields[key], key)
  const sent = JSON.parse(JSON.stringify(floor))
  for (const key of ['globalWriteFailed', 'gameWrites', 'simWrites', 'simSeen']) assert.ok(!Object.hasOwn(sent, key))
  root.globalWriteFailed = true
  root.gate = null
  const warning = JSON.parse(JSON.stringify(chatView(chat).path[0]))
  assert.equal(warning.globalWriteFailed, true)
  assert.equal(warning.auto, false)
  assert.ok(!Object.hasOwn(warning, 'gate'))
})

test('frame publications deduplicate by chat and projected data, not by redraw count', () => {
  let chat = { id: 'a', cardId: 'c' }
  const sent = []
  const book = { day: 1 }
  const bridge = gameplayViews({
    current: () => chat, rulesRunning: () => false, simRunning: () => true,
    simQueueOf: () => [], simSourcesFor: () => ({}),
    sim: { cardId:'c', book, mod: {
      previewSimFor: (_, book) => ({ preview: { day: book.day }, book }),
      frameSimView: preview => preview,
    } },
    broadcastSim: value => sent.push(value.day),
  })
  bridge.pushSim()
  bridge.pushSim()
  book.day++
  bridge.pushSim()
  chat = { ...chat, id: 'b' }
  bridge.pushSim()
  assert.deepEqual(sent, [1, 2, 2])
})
