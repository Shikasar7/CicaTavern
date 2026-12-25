// 结局收集 and 图鉴 (server/plot-endings.mjs, server/sim-endings.mjs) are written once the chat is saved: a turn whose save
// fails leaves nothing in them, and sent again it is still the first time. The three places: a turn's venue ending, a
// turn's plot ending (turn-commit.mjs), and a plot ending the helper model finds afterwards (engine.mjs judgePlot).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import fs, { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, createChat } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { createRulebooks } from '../server/game.mjs'
import { changePlot } from '../server/plot.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createSimbooks } from '../server/sim.mjs'
import { createStore } from '../server/store.mjs'

const VENUE = {
  level: 'on', archetype: 'estate', words: { venue: '客栈', money: '两' }, length: 56,
  debt: { name: '赎回客栈', to: '当铺', total: 5000, due: 49 },
  cast: [{ name: '苏绾', initialBond: 10 }],
  endings: [
    { id: 'kept', name: '店还是你的', priority: 5, when: { debt: 'paid' }, text: '当票烧了。' },
    { id: 'lost', name: '客栈易主', kind: 'bad', when: { debt: 'owed', minDay: 49 }, text: '招牌摘了下来。' },
    { id: 'pair', name: '半枚铜钱', kind: 'bond', who: '苏绾', when: { bond: { 苏绾: 80 } }, text: '对上了。' },
  ],
}
const PLOTS = [{
  id: 'p1', name: '雨', start: 'a', scenes: [
    { id: 'a', title: '开头', what: '等雨停。', minTurns: 1, beats: [{ id: 'pa', text: '看见她' }], exits: [{ to: 'sea', when: '雨停了' }], next: 'sea' },
    { id: 'sea', title: '看海', what: '去海边。', minTurns: 1, ending: { kind: 'good', text: '把话说开' } },
  ],
}]
const CLOSE = { input: '', sim: { ops: [{ op: 'open_day' }] } }

async function setup(t, { plots = null, reply = () => '灯灭了。' } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-endings-saved-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply(body) }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const card = { ...normalizeCard({ spec: 'chara_card_v2', data: { name: '客栈', description: '古道上的客栈。', first_mes: '雪停了。' } }), ...(plots ? { plots } : {}) }
  await store.saveCard(card)
  const simbooks = createSimbooks(store)
  if (!plots) await simbooks.change(card.id, VENUE)
  // The disk is full: the saves `fails` picks throw, with nothing written.
  const real = store.saveChat
  const disk = { fails: null, hits: 0 }
  store.saveChat = async (chat, options) => {
    if (disk.fails?.(chat, await store.getChat(chat.id))) {
      disk.hits++
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
    }
    return real.call(store, chat, options)
  }
  const engine = createEngine(store, { proxy: null }, null, { simbooks, rulebooks: createRulebooks(store) })
  const chat = await createChat(store, card.id, 0, plots ? { plotId: plots[0].id } : {})
  const fresh = () => store.getChat(chat.id)
  const run = async options => {
    const { nodeId } = await engine.runTurn(chat.id, options, () => {})
    return (await fresh()).nodes[nodeId]
  }
  const kept = async name => JSON.parse(await readFile(path.join(store.dirs.cards, card.id, name), 'utf8').catch(() => '{}'))
  return { store, engine, card, chat, disk, fresh, run, kept }
}
/** A save that would put a new reply in the chat. */
const newReply = (chat, saved) => Object.values(chat.nodes).some(node => node.role === 'assistant' && !saved.nodes[node.id])

/** A story taken to its venue's last day. → the node the day is closed from */
async function lastDay({ store, chat, fresh, run }, more = {}) {
  const first = await run({ parentId: activePath(await fresh()).at(-1).id, input: '你好' })
  await store.withChat(chat.id, async () => {
    const now = await fresh()
    Object.assign(now.nodes[first.id].sim, { day: 56, debt: 0, funds: 4000, heart: 'pair', cast: { 苏绾: { bond: 100, energy: 3, inspired: false } }, ...more })
    await store.saveChat(now)
  })
  return first
}

test('a venue’s ending whose turn could not be saved is not in the 图鉴; sent again, it is the first time', async t => {
  const here = await setup(t)
  const from = await lastDay(here)
  const before = await here.fresh()
  // Observe successful atomic replacements, not just the contents (two writes
  // of the same album leave identical JSON). Only count this temporary store.
  const writes = []
  const album = path.join(here.store.dirs.cards, here.card.id, 'sim-endings.json')
  const story = path.join(here.store.dirs.chats, here.chat.id + '.json')
  const rename = fs.rename
  const spy = t.mock.method(fs, 'rename', async (src, dst) => {
    const result = await rename(src, dst)
    if (dst === album) writes.push('album')
    if (dst === story) writes.push('chat')
    return result
  })
  syncBuiltinESMExports()
  t.after(() => { spy.mock.restore(); syncBuiltinESMExports() })
  here.disk.fails = newReply
  await assert.rejects(here.run({ parentId: from.id, ...CLOSE }), /ENOSPC/)
  assert.equal(here.disk.hits, 1)
  assert.deepEqual(writes, [])
  assert.deepEqual(await here.fresh(), before)
  assert.deepEqual(await here.kept('sim-endings.json'), {})
  here.disk.fails = null
  const last = await here.run({ parentId: from.id, ...CLOSE })
  assert.deepEqual([last.sim.ending.id, last.sim.ending.bond.id, last.sim.ending.first], ['kept', 'pair', true])
  assert.deepEqual(Object.keys(await here.kept('sim-endings.json')).sort(), ['bond:苏绾', 'kept', 'pair'])
  assert.deepEqual(writes, ['chat', 'album'])
  await here.run({ userNodeId: last.parent })
  assert.deepEqual(writes, ['chat', 'album', 'chat'])
})

test('another ending reached after the failure: the 图鉴 has that one alone', async t => {
  const here = await setup(t)
  const from = await lastDay(here)
  here.disk.fails = newReply
  await assert.rejects(here.run({ parentId: from.id, ...CLOSE }), /ENOSPC/)
  here.disk.fails = null
  await here.store.withChat(here.chat.id, async () => {
    const now = await here.fresh()
    Object.assign(now.nodes[from.id].sim, { debt: 5000, funds: 0, heart: '', cast: { 苏绾: { bond: 10, energy: 3, inspired: false } } })
    await here.store.saveChat(now)
  })
  const last = await here.run({ parentId: from.id, ...CLOSE })
  assert.deepEqual([last.sim.ending.id, last.sim.ending.first], ['lost', true])
  assert.deepEqual(Object.keys(await here.kept('sim-endings.json')), ['lost'])
})

test('a 图鉴 that cannot be written does not cost the turn', async t => {
  const here = await setup(t)
  const from = await lastDay(here)
  await mkdir(path.join(here.store.dirs.cards, here.card.id, 'sim-endings.json'), { recursive: true })
  const last = await here.run({ parentId: from.id, ...CLOSE })
  assert.equal((await here.fresh()).nodes[last.id].sim.ending.id, 'kept')
})

/** Turns until one would reach the plot's ending, each tried first with the save failing. → that turn, saved after all */
async function toTheSea(here) {
  for (let turns = 0; turns < 6; turns++) {
    const options = { parentId: activePath(await here.fresh()).at(-1).id, input: '继续' }
    here.disk.fails = newReply
    await assert.rejects(here.run(options), /ENOSPC/)
    assert.deepEqual(await here.kept('plot-endings.json'), {}, 'nothing from a turn that was not kept')
    here.disk.fails = null
    const node = await here.run(options)
    if (node.plot?.ended) return node
  }
  return null
}

test('a plot’s ending the same: only once its turn is saved, and then the first time', async t => {
  const here = await setup(t, { plots: PLOTS, reply: () => '你看见她。\n<剧本进度 要点="1" 完成="是"/>' })
  const node = await toTheSea(here)
  assert.equal(node?.plot.first, true)
  assert.deepEqual(Object.keys((await here.kept('plot-endings.json')).p1), ['sea'])
  const again = await here.run({ userNodeId: node.parent })
  assert.deepEqual([Boolean(again.plot.ended), again.plot.first], [true, undefined], 'written again, no longer the first time')
})

test('an ending the helper model finds: not noted when the chat could not be saved with it', async t => {
  const here = await setup(t, { plots: PLOTS, reply: body => (body.includes('只回 JSON') ? '{"points": [1], "done": true, "exit": 1, "astray": false}' : '你看见她。') })
  const { engine, store, chat, disk, fresh, kept } = here
  await store.withChat(chat.id, async () => {
    const now = await fresh()
    changePlot(now, { action: 'settings', judge: 'helper', every: 2 }, activePath(now).at(-1))
    await store.saveChat(now)
  })
  const judgedNow = (now, saved) => Object.values(now.nodes).some(node => node.plot?.judged && !saved.nodes[node.id]?.plot?.judged)
  // The look under way is taken hold of as the turn ends, before it can be over.
  const turn = async options => {
    const { nodeId, chat: now } = await engine.runTurn(chat.id, options, () => {})
    return { node: now.nodes[nodeId], judged: engine.plotJudging(chat.id) }
  }
  const on = async () => ({ parentId: activePath(await fresh()).at(-1).id, input: '继续' })
  let found = null
  for (let looks = 0; looks < 4 && !found; looks++) {
    // Every other reply is looked at. The helper's word on this one is lost with the save; written again, it is looked at again.
    assert.equal((await turn(await on())).judged, null)
    disk.fails = judgedNow
    const lost = await turn(await on())
    await assert.rejects(lost.judged, /ENOSPC/)
    assert.deepEqual(await kept('plot-endings.json'), {})
    disk.fails = null
    const progress = await (await turn({ userNodeId: lost.node.parent })).judged
    if (progress?.ended) found = progress
  }
  assert.equal(found?.first, true)
  assert.deepEqual(Object.keys((await kept('plot-endings.json')).p1), ['sea'])
})
