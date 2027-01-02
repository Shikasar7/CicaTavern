// 模拟经营 (plans/40): what the venue settles reaches the card's variables and the kept board once, through the
// real applyWrites and the engine's own turn; the page and the server read the book alike; a card without sim.json
// is told and kept exactly as before.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { access, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, createChat, editMessage, exportStory, importStory, readStory } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { normalizePlan, withCardOptions } from '../server/forge/prompts.mjs'
import { cardJson, newCard } from '../server/forge/write.mjs'
import { createRulebooks } from '../server/game.mjs'
import { createApp } from '../server/http.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createSimbooks, settledSim, simTurn } from '../server/sim.mjs'
import { applyWrites } from '../server/state.mjs'
import { createStore } from '../server/store.mjs'
import { simbookOf } from '../server/cards.mjs'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { bondTierOf, bondTiersOf, collectSimBonuses, moneyInner, moneyScaleOf, moneyShown, nextBondTier } from '../web/shared/sim/effects.js'
import { applySimOps, resolveSimBook, settleSimReply, simStateOf, simStateWrites, startSimState, syncBondUnlocks } from '../web/shared/sim/engine.js'

const CARD = { id: 'card-1', name: '临川楼记', media: { roster: [{ name: '苏绾' }] } }
const BOOK = { level: 'on', archetype: 'estate' }
const DAY_OPS = [{ op: 'plant', slotId: 'rehearse-1', itemId: 'tea-leaf' }, { op: 'assign', slotId: 'pavilion-1', who: '苏绾' }, { op: 'open_day' }]

/** One turn as the engine takes it: simTurn, its writes through applyWrites, the reply's own update, settledSim. */
function playTurn(chat, parent, ops, { reply = '夜雨渐歇。', replied = state => state, book = BOOK, card = CARD, gameBook = null } = {}) {
  const turn = simTurn(chat, parent, '', { ops }, { simBook: book, card, path: [parent], gameBook })
  const userNode = { id: 'u1', parent: parent.id, role: 'user', simOps: turn.ops, simWrites: turn.writes }
  const finalState = replied(applyWrites(parent.state, turn.writes))
  const { sim } = settledSim(book, [parent], userNode, reply, finalState, { card, chatId: chat.id, gameBook })
  return { turn, userNode, finalState, sim }
}

test('P1-1: what a turn settles is written to the bound variables through applyWrites, a described one keeping its words', () => {
  const state = { 主角: { 银两: [300, '当前盘缠'] }, 角色: { 苏绾: { 好感度: 55 } }, 世界: { 第几天: 1 } }
  const parent = { id: 'root', role: 'assistant', state }
  const { turn, finalState } = playTurn({ id: 'chat-w' }, parent, DAY_OPS)
  assert.ok(turn.writes.length >= 3)
  for (const write of turn.writes) {
    assert.equal(write.op, 'replace')
    assert.equal(typeof write.value, 'number', 'a number, so the engine keeps it with the reply’s writes')
  }
  assert.ok(turn.after.funds !== 300)
  assert.deepEqual(finalState.主角.银两, [turn.after.funds, '当前盘缠'])
  assert.equal(finalState.角色.苏绾.好感度, 56)
  assert.equal(finalState.世界.第几天, 2)
  // Nothing done on the board: nothing written. A binding that names no number: left alone, not made.
  assert.deepEqual(simTurn({ id: 'chat-w' }, parent, '只是聊聊', null, { simBook: BOOK, card: CARD, path: [parent] }).writes, [])
  const stray = cleanSimBook({ ...BOOK, bindings: { money: '主角.没有这个' }, cast: [{ name: '苏绾' }] })
  const after = applySimOps(simStateOf(stray, null, state), stray, [{ op: 'plant', slotId: 'rehearse-1', itemId: 'tea-leaf' }]).sim
  assert.deepEqual(simStateWrites(stray, state, after), [])
})

test('P1-2: the kept board is the turn played once: money spent once, the plot planted, the bond counted once', () => {
  // 40 pays for one 15 planting and not two: played again from the money already spent, 25 still pays, so the money
  // is the tighter case below (20: once is fine, a second time is refused and the plot would stay empty).
  const parent = { id: 'root', role: 'assistant', state: { 银两: 20, 角色: { 苏绾: { 好感度: 55 } } } }
  const chat = { id: 'chat-once' }
  const planted = playTurn(chat, parent, [{ op: 'plant', slotId: 'rehearse-1', itemId: 'tea-leaf' }])
  assert.equal(planted.finalState.银两, 5)
  assert.equal(planted.sim.funds, 5)
  assert.equal(planted.sim.slots.find(slot => slot.id === 'rehearse-1').status, 'working', 'paid for, so planted')
  assert.equal(planted.sim.ap, planted.turn.before.ap - 1)

  // A whole day: the board kept is the one the turn told the model about.
  const day = playTurn(chat, { ...parent, state: { 银两: [200, '盘缠'], 角色: { 苏绾: { 好感度: 55 } } } }, DAY_OPS)
  assert.equal(day.sim.day, 2)
  assert.equal(day.sim.funds, day.turn.after.funds)
  assert.deepEqual(day.finalState.银两, [day.turn.after.funds, '盘缠'])
  assert.equal(day.sim.cast.苏绾.bond, 56)
  assert.equal(day.finalState.角色.苏绾.好感度, 56)
  assert.deepEqual(day.sim.lastReport, day.turn.after.lastReport)
  assert.deepEqual(day.sim.slots, day.turn.after.slots)

  // The reply written again: the same board. Another branch from the same reply: its own.
  const again = playTurn(chat, { ...parent, state: { 银两: [200, '盘缠'], 角色: { 苏绾: { 好感度: 55 } } } }, DAY_OPS, { reply: '另一种写法。' })
  assert.deepEqual(again.sim, day.sim)
  const other = playTurn(chat, { ...parent, state: { 银两: [200, '盘缠'], 角色: { 苏绾: { 好感度: 55 } } } }, [{ op: 'talk_cast', who: '苏绾' }])
  assert.equal(other.sim.day, 1)
  assert.equal(other.sim.cast.苏绾.bond, 58)
  assert.equal(other.sim.funds, 200)

  // What the reply itself made of the money and the bond is added to what the turn settled.
  const tipped = playTurn(chat, { ...parent, state: { 银两: [200, '盘缠'], 角色: { 苏绾: { 好感度: 55 } } } }, DAY_OPS, {
    replied: state => ({ ...state, 银两: [state.银两[0] + 20, '盘缠'], 角色: { 苏绾: { 好感度: state.角色.苏绾.好感度 + 3 } } }),
  })
  assert.equal(tipped.sim.funds, day.sim.funds + 20)
  assert.equal(tipped.sim.cast.苏绾.bond, 59)
  assert.equal(tipped.sim.day, 2)
})

test('P1-3: with 游戏规则 on and no money bound here, the venue spends from the variable the rules call money', () => {
  // 盘缠 is no name the venue would guess; the rules bind it.
  const state = { 主角: { 盘缠: [120, '碎银'] } }
  const gameBook = { level: 'full', bindings: { money: '主角.盘缠' } }
  assert.equal(resolveSimBook(BOOK, CARD, state).bindings?.money, undefined)
  assert.equal(resolveSimBook(BOOK, CARD, state, { gameBook }).bindings.money, '主角.盘缠')
  assert.equal(resolveSimBook(BOOK, CARD, state, { gameBook: { ...gameBook, level: 'off' } }).bindings?.money, undefined, 'rules off: its own money')
  assert.equal(resolveSimBook({ ...BOOK, bindings: { money: '主角.私房' } }, CARD, state, { gameBook }).bindings.money, '主角.私房', 'its own binding comes first')
  const parent = { id: 'root', role: 'assistant', state }
  const { turn, finalState, sim } = playTurn({ id: 'chat-shared' }, parent, DAY_OPS, { gameBook })
  assert.equal(turn.before.funds, 120)
  assert.ok(turn.after.funds > 120 - 15)
  assert.deepEqual(finalState.主角.盘缠, [turn.after.funds, '碎银'], 'the day’s income is in the purse a fight’s spoils go to')
  assert.equal(sim.funds, turn.after.funds)
})

test('P2-5: a partner’s tier-5 keepsake works once it hangs', () => {
  const book = cleanSimBook({ ...BOOK, cast: [{ name: '苏绾', specialty: '雅集', initialBond: 100, tier5Relic: { name: '定情玉佩', effects: [{ id: 'mult_all', size: 'large' }] } }] })
  const sim = startSimState(book, null, { seedBase: 'relic' })
  const relic = book.cast[0].tier5Relic
  assert.ok(sim.equippedRelics.includes(relic.id))
  assert.ok(collectSimBonuses(sim, book).sources.some(source => source.source === '定情玉佩' && source.effect.id === 'mult_all'))
  const without = { ...sim, equippedRelics: sim.equippedRelics.filter(id => id !== relic.id) }
  const earned = from => applySimOps(from, book, [{ op: 'open_day' }], { seedBase: 'relic' }).sim.lastReport.earned
  assert.ok(earned(sim) > earned(without))
})

test('P2-6: 模拟经营 not picked leaves no venue in the plan or the card', () => {
  // The planner wrote a venue all the same (the player took 模拟经营 back, or the model added one unasked).
  const plan = normalizePlan({
    name: '雨宿', summary: '深夜便利店。', user_role: { identity: '夜班店员' }, world: { kind: '真实', overview: '港城' },
    characters: [{ name: '林小雨', kind: 'core', identity: '雨女', personality: { base: '孤独', main: ['温柔'] } }],
    tracking: { enabled: false, variables: [] }, greetings: [{ title: '第一场雨', scene: '凌晨', situation: '她推门进来' }],
    sim: { archetype: 'bistro' },
  })
  assert.equal(plan.sim.archetype, 'bistro')
  const written = given => {
    const card = newCard(given)
    card.greetings = [{ title: 'a', text: '雨下起来了。' }]
    return cardJson(given, card)
  }
  const unpicked = withCardOptions(plan, { play: ['bond'] })
  assert.equal(Object.hasOwn(unpicked, 'sim'), false)
  assert.equal(simbookOf(written(unpicked)), null)
  const picked = withCardOptions(plan, { play: ['sim'] })
  assert.equal(picked.sim.level, 'on')
  assert.equal(simbookOf(written(picked))?.archetype, 'bistro')
})

test('P2-7: a world card with no roster: the page and the turn find the same partners, and none of it is saved', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'sim-cast-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '江湖', first_mes: '开场' } })
  card.media = { ...card.media, self: 'none' }
  await store.saveCard(card)
  const simbooks = createSimbooks(store)
  const stored = await simbooks.change(card.id, { level: 'on', archetype: 'estate', calibrate: true })
  assert.deepEqual(stored.cast, [])
  const state = { 角色: { 阿青: { 好感度: 30 }, 老周: { 好感度: 12 } }, 银两: 200 }
  // What the page's board does with the book it was sent (sim-board.js previewSimFor), and what the turn does.
  const paged = resolveSimBook(stored, await store.getCard(card.id), state)
  assert.deepEqual(paged.cast.map(member => member.name), ['阿青', '老周'])
  const parent = { id: 'root', role: 'assistant', state }
  const turn = simTurn({ id: 'chat-world' }, parent, '', { ops: [{ op: 'assign', slotId: 'pavilion-1', who: '阿青' }, { op: 'talk_cast', who: '老周' }] }, { simBook: stored, card: await store.getCard(card.id), path: [parent] })
  assert.deepEqual(turn.ops.map(op => op.op), ['assign', 'talk_cast'], 'neither is dropped')
  assert.deepEqual(turn.book, paged)
  // Saved again as the settings window sends it back: still no names or bindings of the story's in the file.
  const again = await simbooks.change(card.id, { ...stored, calibrate: true })
  assert.deepEqual(again.cast, [])
  assert.equal(again.bindings, undefined)
})

test('P2-7/10: the sim routes send the book as kept, and a card that is not there is a 404 with nothing written', async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'sim-http-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${base}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  const made = await call('/api/cards/import', { method: 'POST', body: { filename: 'card.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', spec_version: '2.0', data: { name: '苏绾', description: '', first_mes: '开场', extensions: {} } })).toString('base64') } })
  assert.equal(made.status, 200, JSON.stringify(made.body))
  const id = made.body.id
  const saved = await call(`/api/cards/${id}/sim`, { method: 'PUT', body: { level: 'on', archetype: 'pawn' } })
  assert.equal(saved.status, 200)
  assert.deepEqual(saved.body.cast, [], 'the card’s own name is not written in as a partner')
  const read = await call(`/api/cards/${id}/sim`)
  assert.deepEqual(read.body, saved.body)
  assert.equal(read.body.bindings, undefined)

  assert.equal((await call('/api/cards/no-such-card/sim')).status, 404)
  assert.equal((await call('/api/cards/no-such-card/sim', { method: 'PUT', body: { level: 'on' } })).status, 404)
  await assert.rejects(access(path.join(dataRoot, 'cards', 'no-such-card')), 'no orphan folder')
})

test('P2-9: 【经营|口碑|0】 is nothing, and a reply brings at most two things', () => {
  const book = cleanSimBook(BOOK)
  const sim = startSimState(book, null, { seedBase: 'marks' })
  assert.equal(settleSimReply(sim, book, '【经营|口碑|0】').fame, sim.fame)
  assert.equal(settleSimReply(sim, book, '【经营|口碑】').fame, sim.fame)
  assert.equal(settleSimReply(sim, book, '【经营|口碑|+3】').fame, sim.fame + 3)
  assert.equal(settleSimReply(sim, book, '【经营|口碑|-2】').fame, sim.fame - 2)
  const many = settleSimReply(sim, book, '【奇物|星图|古董】【奇物|玉簪|首饰】【奇物|铜镜|古董】【奇物|残卷|孤品】')
  assert.deepEqual(many.stock.map(item => item.name), ['星图', '玉簪'])
})

test('P2-11: a damaged snapshot opens as a board, not as an exception', () => {
  const book = resolveSimBook(BOOK, CARD, null)
  for (const broken of [{ slots: null, cast: null }, { day: 'x', funds: null, stock: [null, 3], visitors: 'no', equippedRelics: null, cast: { 苏绾: null } }, { v: 1 }]) {
    const sim = simStateOf(book, broken, null, { seedBase: 'broken' })
    assert.equal(sim.slots.length, book.slots.length)
    assert.ok(sim.day >= 1 && Number.isFinite(sim.funds))
    assert.equal(typeof sim.cast.苏绾.bond, 'number')
    const next = applySimOps(sim, book, DAY_OPS, { seedBase: 'broken' })
    assert.equal(next.sim.day, sim.day + 1)
  }
  // A sound one is read as it is.
  const sound = applySimOps(startSimState(book, null, { seedBase: 'broken' }), book, DAY_OPS, { seedBase: 'broken' }).sim
  assert.deepEqual(simStateOf(book, sound, null, { seedBase: 'broken' }), sound)
})

// ─── through the engine ───────────────────────────────────────────────────

const textOf = content => (typeof content === 'string' ? content : content.map(part => part.text ?? '').join(''))

async function setup(t, { sim = BOOK, roster = [{ name: '苏绾' }] } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sim-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()
  const requests = []
  const replies = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: replies.shift() ?? '平常的一轮。' }, finish_reason: 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { name: '临川楼记', description: '苏绾是楼里的琴师。', first_mes: '雨打芭蕉。' } })
  card.media = { ...card.media, roster }
  await store.saveCard(card)
  const simbooks = createSimbooks(store)
  const rulebooks = createRulebooks(store)
  if (sim) await simbooks.change(card.id, sim)
  const engine = createEngine(store, { proxy: null }, null, { simbooks, rulebooks })
  const chat = await createChat(store, card.id)
  const turn = async (input, extra = {}) => {
    const tip = activePath(await store.getChat(chat.id)).at(-1)
    const { nodeId } = await engine.runTurn(chat.id, { parentId: tip.id, input, ...extra }, () => {})
    return (await store.getChat(chat.id)).nodes[nodeId]
  }
  return { store, engine, simbooks, rulebooks, card, chat, turn, requests, replies }
}

test('a day through the engine: the variables, the kept board and a reply written again all agree', async t => {
  const { store, engine, chat, turn, requests, replies } = await setup(t)
  replies.push('她抬头看你。\n<state>{"主角": {"银两": [200, "盘缠"]}, "角色": {"苏绾": {"好感度": 55}}}</state>')
  const first = await turn('你好')
  assert.deepEqual(first.state.主角.银两, [200, '盘缠'])
  assert.equal(first.sim.funds, 200, 'the board reads the money the card keeps')
  assert.equal(first.sim.day, 1)

  replies.push('灯一盏盏亮起来。【经营|口碑|+2】')
  const day = await turn('', { sim: { ops: DAY_OPS } })
  const sent = textOf(requests.at(-1).messages.at(-1).content)
  assert.match(sent, /<本轮经营纪要>/)
  const told = Number(sent.match(/现存 (\d+) /)[1])
  assert.ok(told !== 200 && told > 200 - 15)
  assert.deepEqual(day.state.主角.银两, [told, '盘缠'], 'the variable has what the model was told')
  assert.equal(day.sim.funds, told, 'and so has the board')
  assert.equal(day.sim.day, 2)
  assert.equal(day.sim.slots.find(slot => slot.id === 'rehearse-1').status, 'ready', 'what was planted and paid for grew')
  assert.equal(day.state.角色.苏绾.好感度, 56)
  assert.equal(day.sim.cast.苏绾.bond, 56)
  assert.equal(day.sim.fame, first.sim.fame + 2 + 2)
  assert.ok(!day.display.includes('【经营'))

  // Written again from the same message: nothing settles twice.
  replies.push('换一种写法。【经营|口碑|+2】')
  const { nodeId } = await engine.runTurn(chat.id, { userNodeId: day.parent }, () => {})
  const again = (await store.getChat(chat.id)).nodes[nodeId]
  assert.deepEqual(again.sim, day.sim)
  assert.deepEqual(again.state, day.state)

  // The story's own tip on a turn that used the board: added to what the board settled.
  const before = again.sim.funds
  replies.push(`客人留下赏钱。\n<state>{"主角": {"银两": [${before - 15 + 30}, "盘缠"]}}</state>`)
  const tipped = await turn('', { sim: { ops: [{ op: 'plant', slotId: 'rehearse-1', itemId: 'tea-leaf' }, { op: 'harvest', slotId: 'rehearse-1' }] } })
  assert.equal(tipped.sim.funds, before + 15)
  assert.deepEqual(tipped.state.主角.银两, [before + 15, '盘缠'])

  // The player's own rewrite of a reply: the venue's marks stay out of what is shown.
  const fresh = await store.getChat(chat.id)
  const edited = editMessage(fresh, tipped.id, '改过的回复。【经营|口碑|+2】【奇物|铜镜|古董】')
  assert.equal(edited.node.display, '改过的回复。')
})

test('a story archive carries the venue: the story it starts goes on from that day', async t => {
  const { store, card, chat, turn } = await setup(t)
  await turn('', { sim: { ops: DAY_OPS } })
  const fresh = await store.getChat(chat.id)
  const tip = activePath(fresh).at(-1)
  // An archive is cut at a compaction: one is put on the opening, as 压缩 leaves it.
  fresh.nodes.root.compaction = { summary: '此前：接手了临川楼。', turns: 0, model: null, usage: null, at: new Date().toISOString(), recent: [] }
  const archive = exportStory(fresh, tip.id)
  assert.equal(archive.sim.day, 2)
  assert.deepEqual(archive.sim, tip.sim)
  const imported = await importStory(store, card.id, JSON.parse(JSON.stringify(archive)))
  assert.deepEqual(imported.nodes.root.sim, tip.sim)
  // An archive from before the venue: read as it always was.
  const { sim: _none, ...old } = archive
  assert.equal(readStory(old).sim, null)
  assert.equal(Object.hasOwn((await importStory(store, card.id, old)).nodes.root, 'sim'), false)
})

test('a card with no sim.json is told and kept exactly as an engine without the venue does it', async t => {
  const { store, card, rulebooks, engine, chat, requests } = await setup(t, { sim: null })
  await assert.rejects(access(path.join(store.dirs.cards, card.id, 'sim.json')))
  const plain = createEngine(store, { proxy: null }, null, { rulebooks })
  const other = await createChat(store, card.id)
  const run = async (which, id, input) => {
    const { nodeId } = await which.runTurn(id, { parentId: activePath(await store.getChat(id)).at(-1).id, input }, () => {})
    const kept = await store.getChat(id)
    const reply = kept.nodes[nodeId]
    return { reply, user: kept.nodes[reply.parent], request: requests.at(-1) }
  }
  for (const input of ['你好', '今天生意如何？【经营|口碑|+2】']) {
    const preview = await engine.previewTurn(chat.id, { parentId: activePath(await store.getChat(chat.id)).at(-1).id, input })
    assert.deepEqual(preview, await plain.previewTurn(other.id, { parentId: activePath(await store.getChat(other.id)).at(-1).id, input }))
    assert.ok(!preview.prompt.includes('经营规则') && !preview.prompt.includes('当前铺面'))
    const withVenue = await run(engine, chat.id, input)
    const without = await run(plain, other.id, input)
    assert.deepEqual(withVenue.request.messages, without.request.messages, 'the same prompt')
    assert.equal(withVenue.user.prompt, without.user.prompt)
    for (const key of ['sim', 'simOps', 'simWrites']) assert.equal(Object.hasOwn(withVenue.user, key) || Object.hasOwn(withVenue.reply, key), false)
    assert.deepEqual(Object.keys(withVenue.user).sort(), Object.keys(without.user).sort())
    assert.deepEqual(Object.keys(withVenue.reply).sort(), Object.keys(without.reply).sort())
    assert.deepEqual(withVenue.reply.state, without.reply.state)
    assert.equal(withVenue.reply.display, without.reply.display)
  }
  // Operations sent to a card without the venue are nothing.
  const sent = await run(engine, chat.id, '照常说话')
  assert.equal(Object.hasOwn(sent.user, 'simOps'), false)
  await assert.rejects(access(path.join(store.dirs.cards, card.id, 'sim.json')), 'and no file is made for it')
})

// ─── 钱的尺度和好感分档 (docs/2026-12-15 模拟经营重设计 M0) ─────────────────────

test('moneyScale: what is shown and written is the card’s money, and reads back as the venue’s count it was', () => {
  for (const moneyScale of [0.01, 0.02, 0.05, 0.1, 0.25, 0.3, 1, 2, 7]) {
    const book = cleanSimBook({ ...BOOK, moneyScale })
    assert.equal(moneyScaleOf(book), moneyScale)
    for (let amount = 0; amount <= 5000; amount += 7) {
      const shown = moneyShown(book, amount)
      assert.equal(moneyInner(book, shown), amount, `${amount} at ${moneyScale} shows as ${shown}`)
    }
  }
  assert.equal(moneyShown(cleanSimBook({ ...BOOK, moneyScale: 0.1 }), 37), 3.7)
  // 1 is the venue's own numbers and is not kept; what is out of reach is brought into it.
  assert.equal('moneyScale' in cleanSimBook({ ...BOOK, moneyScale: 1 }), false)
  assert.equal('moneyScale' in cleanSimBook(BOOK), false)
  assert.equal(cleanSimBook({ ...BOOK, moneyScale: 0.001 }).moneyScale, 0.01)
  assert.equal(cleanSimBook({ ...BOOK, moneyScale: 99 }).moneyScale, 20)
  assert.equal('moneyScale' in cleanSimBook({ ...BOOK, moneyScale: -1 }), false)
})

test('moneyScale: the bound money is read in the card’s money and written back in it, only when the turn changed it', () => {
  const book = cleanSimBook({ ...BOOK, moneyScale: 0.1, bindings: { money: '主角.银两' }, cast: [{ name: '苏绾' }] })
  const state = { 主角: { 银两: [20, '盘缠'] } }
  const start = simStateOf(book, null, state)
  assert.equal(start.funds, 200, '20 两 is 200 of the venue’s')
  const after = applySimOps(start, book, [{ op: 'plant', slotId: 'rehearse-1', itemId: 'tea-leaf' }]).sim
  assert.equal(after.funds, 185)
  const writes = simStateWrites(book, state, after, start)
  assert.deepEqual(writes.map(write => write.value), [18.5])
  assert.deepEqual(applyWrites(state, writes).主角.银两, [18.5, '盘缠'])
  assert.deepEqual(simStateWrites(book, state, start, start), [], 'nothing changed, nothing written')
})

test('bound money kept as a string ("200") is written back as a string, so what the venue spent stays spent', () => {
  const book = cleanSimBook({ ...BOOK, bindings: { money: '主角.银两' }, cast: [{ name: '苏绾' }] })
  const state = { 主角: { 银两: '200' } }
  const start = simStateOf(book, null, state)
  assert.equal(start.funds, 200)
  const after = applySimOps(start, book, [{ op: 'plant', slotId: 'rehearse-1', itemId: 'tea-leaf' }]).sim
  const writes = simStateWrites(book, state, after, start)
  assert.deepEqual(writes.map(write => write.value), [String(after.funds)])
  const next = applyWrites(state, writes)
  assert.equal(simStateOf(book, after, next).funds, after.funds, 'the next turn reads back what was spent')
  // An empty string or a yes/no is no money: the card's own start funds, not 0.
  assert.equal(simStateOf(book, null, { 主角: { 银两: '' } }).funds, simStateOf(book, null, {}).funds)
  assert.deepEqual(simStateWrites(book, { 主角: { 银两: '' } }, after, start), [])
})

test('bondTiers: a card’s own stages lie over the five the rewards hang on, the last of them the fifth', () => {
  const own = [{ name: '陌路', at: 0 }, { name: '相识', at: 15 }, { name: '知己', at: 35 }, { name: '倾心', at: 55 }, { name: '相许', at: 75 }]
  const book = cleanSimBook({ ...BOOK, bondTiers: own, cast: [{ name: '苏绾', tier3Recipe: '雨前龙井' }] })
  assert.deepEqual(book.bondTiers, own)
  assert.deepEqual(bondTiersOf(book).map(step => step.tier), [1, 2, 3, 4, 5])
  assert.equal(bondTierOf(40, book).name, '知己')
  assert.equal(bondTierOf(40, book).tier, 3)
  assert.equal(nextBondTier(40, book).at, 55)
  assert.equal(nextBondTier(80, book), null)
  // 知己 (the third) gives the recipe and 相许 (the last) the keepsake, as 信赖 and 知己 do with the venue's five.
  const sim = simStateOf(book, null, null)
  sim.cast.苏绾.bond = 36
  assert.ok(syncBondUnlocks(sim, book).sim.unlockedRecipes.includes('雨前龙井'))
  sim.cast.苏绾.bond = 75
  assert.ok(syncBondUnlocks(sim, book).unlocked.some(found => found.kind === 'relic'))
  // Fewer or more than five: spread over the five, first and last fixed.
  assert.deepEqual(bondTiersOf({ bondTiers: own.slice(0, 3) }).map(step => step.tier), [1, 3, 5])
  assert.deepEqual(bondTiersOf({ bondTiers: [...own, { name: '道侣', at: 90 }] }).map(step => step.tier), [1, 2, 3, 3, 4, 5])
  // What is not a ladder is none: the venue's five.
  for (const bad of [own.slice(0, 2), [own[0], own[2], own[1]], [...own.slice(0, 4), { name: '过头', at: 120 }], [{ name: '', at: 0 }, ...own.slice(1)]]) {
    assert.equal('bondTiers' in cleanSimBook({ ...BOOK, bondTiers: bad }), false)
  }
  assert.equal(cleanSimBook({ ...BOOK, bondTiers: [{ name: '甲', at: 9 }, { name: '乙', at: 30 }, { name: '丙', at: 60 }] }).bondTiers[0].at, 0, 'the first is from 0')
  assert.equal(bondTierOf(50).tier, 3, 'a book without its own: the five as they were')
})

test('moneyScale through the engine: the variable, what the model is told and the kept board agree in the card’s money', async t => {
  const { store, engine, chat, turn, requests, replies } = await setup(t, { sim: { ...BOOK, moneyScale: 0.1 } })
  replies.push('她抬头看你。\n<state>{"主角": {"银两": [20, "盘缠"]}, "角色": {"苏绾": {"好感度": 55}}}</state>')
  const first = await turn('你好')
  assert.equal(first.sim.funds, 200)

  replies.push('灯一盏盏亮起来。')
  const day = await turn('', { sim: { ops: DAY_OPS } })
  const sent = textOf(requests.at(-1).messages.at(-1).content)
  const told = Number(sent.match(/现存 ([\d.]+) /)[1])
  assert.equal(told, moneyShown({ moneyScale: 0.1 }, day.sim.funds), 'the model is told the money in 两')
  assert.ok(day.sim.funds > 100 && Math.abs(told * 10 - day.sim.funds) < 1e-6, `the board counts in the venue's numbers, the card in 两 (${day.sim.funds} → ${told})`)
  assert.deepEqual(day.state.主角.银两, [told, '盘缠'])
  assert.equal(moneyInner({ moneyScale: 0.1 }, told), day.sim.funds)

  replies.push('换一种写法。')
  const { nodeId } = await engine.runTurn(chat.id, { userNodeId: day.parent }, () => {})
  const again = (await store.getChat(chat.id)).nodes[nodeId]
  assert.deepEqual(again.sim, day.sim)
  assert.deepEqual(again.state, day.state)
})

// Run the actual app handlers without starting the whole chat UI.
function handler(from, until, scope) {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replace(/\r/g, '')
  const start = app.indexOf(from)
  assert.ok(start >= 0)
  return Function(...Object.keys(scope), 'return ' + app.slice(start, app.indexOf(until, start)).trim())(...Object.values(scope))
}

test('story fight submits this tip’s venue actions and clears only on success', async () => {
  const chat = { id: 'test', cardId: 'a' }, ops = [{ op: 'draw' }]
  let sent, ok = false, cleared
  const settle = handler('guard(async (chat, tip, gate, ops, fight) =>', '\n\n/**', {
    guard: fn => fn, simQueueOf: () => ops, simRunning: () => true, sim: { cardId: 'a' }, markSimQueueSent: id => { cleared = id },
    vnUi: { marks: () => false }, rules: { play: { fightOutcome: () => null } }, generate: (_, body) => { sent = body; return ok },
    keepFight() {}, fightSpot() {}, fightPicked: null, ui: { busy: new Set() }, readingDevice: null,
  })
  const fight = () => settle(chat, { id: 'tip' }, { choice: 'fight' }, [], { over: 'win' })
  await fight()
  assert.deepEqual(sent.sim, { ops })
  assert.equal(cleared, undefined)
  ok = true
  await fight()
  assert.equal(cleared, chat.id)
})

test('switching venues hides the old book, retries failure and ignores late responses', async () => {
  const sim = { cardId: 'a', book: { level: 'on' }, mod: {} }
  const ui = { chat: { cardId: 'b' } }, requests = []
  const load = handler('async function loadSim(chat', '\n\n/**', {
    sim, ui, DIRECT_CARD: 'direct', hasSimHistory: () => false, pageSound: { make: async () => ({ useEffects() {} }) }, refreshSimBoard() {}, renderChat() {},
    api: () => new Promise((resolve, reject) => requests.push({ resolve, reject })),
  })
  const first = load(ui.chat)
  assert.equal(sim.book, null)
  requests[0].reject(new Error('offline'))
  await first
  const retry = load(ui.chat)
  assert.equal(requests.length, 2)
  ui.chat = { cardId: 'c' }
  const current = load(ui.chat)
  requests[2].resolve({ level: 'on', name: 'C' })
  await current
  requests[1].resolve({ level: 'on', name: 'B' })
  await retry
  assert.deepEqual([sim.cardId, sim.book.name], ['c', 'C'])
})
