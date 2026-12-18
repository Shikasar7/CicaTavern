// 切磋 (plans/29-切磋): the mark's flag, a settle that leaves nothing behind, experience once a story day (kept by the
// server), CicaTavern.spar in a card's frame, and 试招 that keeps nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { createApp } from '../server/http.mjs'
import { attemptSetup, autoAction, fieldFoes, startBattle, step } from '../web/shared/game/battle.js'
import { encounterSetup, fightLine, fightResult, sparDayOf, sparOf, sparRefused } from '../web/shared/game/encounter.js'
import { cutAtGate, gateOf, markableName, parseChoice, sparMark, withoutGameMarks } from '../web/shared/game/marks.js'
import { applyOps, cleanRulebook, sheetOf, sheetOnPath, startSheet } from '../web/shared/game/sheet.js'
import { frameSheet } from '../web/shared/game/sheet-view.js'
import { frameShim } from '../web/compat.js'
import { gamePrompt } from '../server/game.mjs'

const HOLD = { name: '销魂引', kind: 'charm', stages: ['一', '二', '三'] }
const BOOK = cleanRulebook({ level: 'full', start: { skills: ['强击'] }, foes: { 白缨: { looks: '', moves: [], holds: [HOLD] } } })

test('the mark: 切磋 or 点到为止 makes a fight a 切磋, anywhere in it; without it, a fight as ever', () => {
  const foes = [{ name: '白缨', count: 1, tier: 'elite' }]
  assert.deepEqual(gateOf('她抱拳。\n【战斗|白缨:精英|切磋】'), { kind: 'battle', foes, spar: true })
  assert.deepEqual(gateOf('【战斗|白缨:精英|点到为止】'), { kind: 'battle', foes, spar: true })
  assert.deepEqual(gateOf('【战斗|白缨:精英｜切磋｜开局:先手】'), { kind: 'battle', foes, opening: { first: true }, spar: true })
  assert.deepEqual(gateOf('【战斗|白缨:精英|开局:先手|切磋】'), { kind: 'battle', foes, opening: { first: true }, spar: true }, 'after 开局 too')
  assert.deepEqual(gateOf('【战斗|白缨:精英】'), { kind: 'battle', foes }, 'no flag: a real fight')
  assert.deepEqual(gateOf('【战斗|灰狼×2:杂兵|狼王:精英】').spar, undefined)
  assert.equal(gateOf('【战斗|切磋】'), null, 'a flag is no foe')
  assert.deepEqual(parseChoice('C. 讨教几招【战斗|白缨:精英|切磋】').fight, { kind: 'battle', foes, spar: true })
  assert.equal(withoutGameMarks('她抱拳。【战斗|白缨:精英|切磋】'), '她抱拳。')
  assert.deepEqual(gateOf(sparMark('白缨')), { kind: 'battle', foes, spar: true }, 'the mark the server puts on reads back')
  assert.equal(cutAtGate('她抱拳。【战斗|白缨:精英|切磋】\n她赢了。').text, '她抱拳。【战斗|白缨:精英|切磋】')
  assert.equal(markableName('白缨'), true)
  for (const name of ['', 'a|b', '白缨:精英', '【白缨】', 'x'.repeat(41)]) assert.equal(markableName(name), false, name)
})

const setupFor = ({ spar = { day: 1, first: true }, seed = 'spar', practice = false } = {}) => ({
  seed,
  difficulty: 'normal',
  foes: fieldFoes([{ name: '白缨', count: 1, tier: 'elite', holds: [HOLD], from: '白缨' }]),
  player: { life: 60, maxLife: 100, energy: 30, maxEnergy: 30, modifiers: { body: 0, grace: 0, mind: 0 }, charm: 0, skills: [{ name: '强击', kind: 'strike' }], things: [] },
  ...(spar ? { spar } : {}),
  ...(practice ? { practice: true } : {}),
})

/** A seed on which the foe's hold lands before the fight is over, and the attacks up to it. */
function held(options) {
  for (let i = 0; i < 200; i++) {
    const setup = setupFor({ ...options, seed: `spar:${i}` })
    let state = startBattle(setup)
    const actions = []
    for (let j = 0; j < 60 && !state.hold && !state.over; j++) {
      actions.push({ kind: 'attack', target: 'foe-0' })
      state = step(state, actions.at(-1)).state
    }
    if (state.hold) return { setup, actions }
  }
  throw new Error('no seed')
}

const FELL = [{ kind: 'qte', ok: false }, { kind: 'qte', ok: false, give: true }, { kind: 'qte', ok: false }]

test('a 切磋 lost to 沦陷: the 缠斗 is told as it went, but no 处境, 印记, 沉沦 or 重伤, and life and energy as before', () => {
  const { setup, actions } = held()
  const fight = { over: 'lost', attempt: 0, actions: [...actions, ...FELL] }
  // The same fight for real leaves all of it: what the 切磋 leaves out is there to leave.
  const real = fightResult({ ...setup, spar: undefined }, fight)
  assert.ok(real.op.fell && real.op.brand && real.op.gave)
  const { battle, op } = fightResult(setup, fight)
  assert.equal(battle.spar, 'first')
  assert.equal(battle.holds[0].end, 'fall', 'the 缠斗 went three 层 deep, as in a real fight')
  assert.deepEqual(battle.fell, { by: '白缨', name: '销魂引' }, 'no 处境 to tell of')
  assert.equal(battle.brand, undefined)
  assert.equal(battle.gave, 1, 'giving in is the story\'s to write')
  for (const key of ['fell', 'brand', 'gave', 'eased', 'rallied', 'shock', 'tamed']) assert.equal(op[key], undefined, key)
  assert.equal(op.spar, true)
  assert.equal(op.experience, 25, 'lost: half of an 精英\'s 50')
  assert.equal(op.sparDay, 1)
  const sheet = { ...startSheet(BOOK), life: 60, energy: 12 }
  const after = applyOps(sheet, BOOK, [op]).sheet
  assert.equal(after.life, 60)
  assert.equal(after.energy, 12)
  assert.deepEqual(after.conditions ?? [], [], 'no 处境, no 重伤')
  assert.deepEqual(after.brands ?? [], [], 'no 印记, no 沉沦 counted')
  assert.equal(after.experience, 25)
  assert.equal(after.sparDay, 1)
  // The real one, for the difference.
  const hurt = applyOps(sheet, BOOK, [real.op]).sheet
  assert.ok(hurt.brands.length && hurt.conditions.length)
})

test('what the model is told of a 切磋: friendly, stopped short, nothing left; and the day\'s second says it was worth nothing', () => {
  const { setup, actions } = held()
  const { battle } = fightResult(setup, { over: 'lost', attempt: 0, actions: [...actions, ...FELL] })
  const told = gamePrompt({ sheet: startSheet(BOOK), fights: true, battle }, []).text
  assert.match(told, /这是一场切磋，点到为止：玩家输了/)
  assert.match(told, /事后不留处境、印记或伤势/)
  assert.match(told, /今天第一场切磋/)
  assert.doesNotMatch(told, /又深了一层|已经记进异常|写战败的后果/)
  const again = fightResult({ ...setup, spar: { day: 1, first: false } }, { over: 'lost', attempt: 0, actions: [...actions, ...FELL] }).battle
  assert.equal(again.spar, 'again')
  assert.equal(again.experience, 0)
  assert.match(gamePrompt({ sheet: startSheet(BOOK), fights: true, battle: again }, []).text, /今天已经切磋过了，这一场不再长经验/)
  assert.match(fightLine(again), /^切磋：战败，\d+ 回合$/)
  assert.match(gamePrompt({ sheet: startSheet(BOOK), fights: true, spar: '白缨' }, []).text, /找白缨切磋一场，点到为止.*【战斗\|白缨:精英\|切磋】 结束回复/)
})

test('experience: the first 切磋 of a story day, won in full or lost by half; the rest that day none; an unknown day none', () => {
  assert.deepEqual(sparOf({}, 1), { day: 1, first: true })
  assert.deepEqual(sparOf({ sparDay: 1 }, 1), { day: 1, first: false })
  assert.deepEqual(sparOf({ sparDay: 1 }, 2), { day: 2, first: true })
  assert.deepEqual(sparOf({}, null), { day: null, first: false })
  const sheet = startSheet(BOOK)
  const gate = gateOf(sparMark('白缨'))
  const play = setup => {
    let state = startBattle(attemptSetup(setup, 0))
    const actions = []
    while (!state.over) {
      actions.push(autoAction(state))
      state = step(state, actions.at(-1)).state
    }
    return fightResult(setup, { over: state.over, attempt: 0, actions })
  }
  const first = play(encounterSetup(sheet, BOOK, gate, 'c', 'n1', { day: 3 }))
  assert.equal(first.op.experience, first.op.over === 'won' ? 50 : 25)
  const after = applyOps(sheet, BOOK, [first.op]).sheet
  assert.equal(after.sparDay, 3)
  const second = play(encounterSetup(after, BOOK, gate, 'c', 'n2', { day: 3 }))
  assert.equal(second.op.experience, 0)
  assert.equal(second.op.sparDay, undefined)
  assert.equal(applyOps(after, BOOK, [second.op]).sheet.experience, after.experience)
  assert.ok(play(encounterSetup(after, BOOK, gate, 'c', 'n3', { day: 4 })).op.experience > 0, 'the next day')
  assert.equal(play(encounterSetup(sheet, BOOK, gate, 'c', 'n4')).op.experience, 0, 'no day said')
  // A 切磋 starts fresh whatever the last real fight left, and leaves life and energy as they were (2026-12-11).
  const worn = { ...sheet, life: Math.max(1, Math.round(sheet.maxLife * 0.3)), ...(sheet.maxEnergy != null ? { energy: 0 } : {}) }
  const fresh = encounterSetup(worn, BOOK, gate, 'c', 'n6', { day: 5 })
  assert.equal(fresh.player.life, worn.maxLife)
  assert.equal(encounterSetup(worn, BOOK, { ...gate, spar: undefined }, 'c', 'n6').player.life, worn.life, 'a real fight keeps the wounds')
  const rested = applyOps(worn, BOOK, [play(fresh).op]).sheet
  assert.equal(rested.life, worn.life)
  if (sheet.maxEnergy != null) assert.equal(rested.energy, 0)
  // Nobody is caught in a 切磋.
  assert.ok(encounterSetup(sheet, { ...BOOK, tame: true }, { ...gate, spar: undefined }, 'c', 'n5').tame)
  assert.equal(encounterSetup(sheet, { ...BOOK, tame: true }, gate, 'c', 'n5').tame, undefined)
})

test('the story\'s day for a 切磋 is the one a new day\'s rest goes by', () => {
  const path = [{ role: 'assistant', text: '欢迎。' }, { role: 'user', text: '走' }, { role: 'assistant', text: '天黑了。' }]
  assert.equal(sparDayOf(path), 1)
  assert.equal(sparDayOf([...path, { role: 'user', text: '睡' }, { role: 'assistant', text: '次日清晨，鸡鸣。' }]), 2)
  assert.equal(sparDayOf([{ role: 'assistant', text: '已改', raw: '次日清晨，鸡鸣。' }]), 2, 'the page\'s nodes: the reply as written')
})

test('CicaTavern.sheet().spar.xpToday: whether the day\'s 切磋 experience is still to be had', () => {
  const sheet = sheetOf(BOOK, null, {})
  assert.deepEqual(frameSheet(sheet, BOOK, { day: 1 }).spar, { xpToday: true })
  assert.deepEqual(frameSheet({ ...sheet, sparDay: 1 }, BOOK, { day: 1 }).spar, { xpToday: false })
  assert.deepEqual(frameSheet({ ...sheet, sparDay: 1 }, BOOK, { day: 2 }).spar, { xpToday: true })
  assert.deepEqual(frameSheet(sheet, BOOK).spar, { xpToday: false }, 'the day unknown: the server would give none')
})

test('who may ask for a 切磋: this card\'s page, full rules, one of the bestiary, nothing under way', () => {
  assert.equal(sparRefused(BOOK, '白缨'), '')
  assert.equal(sparRefused(BOOK, '白缨A'), '', 'a numbered one of the bestiary')
  assert.equal(sparRefused(BOOK, '白缨', { ownCard: false }), 'card')
  assert.equal(sparRefused(cleanRulebook({ ...BOOK, level: 'light' }), '白缨'), 'rules')
  assert.equal(sparRefused(null, '白缨'), 'rules')
  assert.equal(sparRefused(BOOK, '无名'), 'foe')
  assert.equal(sparRefused(BOOK, '白缨|首领'), 'foe')
  assert.equal(sparRefused(BOOK, '白缨', { busy: true }), 'busy')
})

function frameWindow() {
  const anything = () => {
    const proxy = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : proxy), apply: () => proxy, construct: () => proxy })
    return proxy
  }
  const box = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask, Promise, URL, URLSearchParams, structuredClone, TextEncoder, TextDecoder,
    document: anything(), addEventListener() {}, removeEventListener() {}, postMessage() {},
    location: { href: 'about:srcdoc' }, navigator: { userAgent: 'node' }, fetch: async () => ({}), Headers: class {}, Response: class {}, Request: class {},
    screen: { height: 800, width: 1200 }, innerHeight: 800, innerWidth: 1200, matchMedia: () => ({ matches: false, addEventListener() {} }),
    MutationObserver: class { observe() {} disconnect() {} }, ResizeObserver: class { observe() {} disconnect() {} }, requestAnimationFrame: fn => setTimeout(fn, 16),
  }
  box.window = box
  box.self = box
  return box
}

test('CicaTavern.spar in a card\'s frame: asks the page, and answers { ok, error } without ever throwing', async () => {
  const posted = []
  const listeners = []
  const box = frameWindow()
  const page = { postMessage: message => posted.push(message) }
  box.parent = page
  box.top = page
  box.addEventListener = (type, fn) => { if (type === 'message') listeners.push(fn) }
  const context = vm.createContext(box)
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const asked = () => posted.filter(message => message.op === 'spar')
  const answer = (message, reply) => listeners.forEach(fn => fn({ source: page, data: { agentTavernReply: 'f1', id: message.id, ...reply } }))
  const story = vm.runInContext('CicaTavern.spar("白缨")', context)
  const practice = vm.runInContext('CicaTavern.spar("白缨", { practice: true, tier: "boss" })', context)
  const [first, second] = asked()
  assert.equal(first.agentTavernCall, 'f1')
  assert.deepEqual(JSON.parse(JSON.stringify(first.args)), { name: '白缨', practice: false })
  assert.deepEqual(JSON.parse(JSON.stringify(second.args)), { name: '白缨', practice: true, tier: 'boss' })
  answer(first, { ok: true, value: { ok: true } })
  answer(second, { ok: false, error: '「白缨」不在敌人图鉴里' })
  assert.deepEqual(JSON.parse(JSON.stringify(await story)), { ok: true })
  assert.deepEqual(JSON.parse(JSON.stringify(await practice)), { ok: false, error: '「白缨」不在敌人图鉴里' }, 'a refusal is an answer, not a throw')
})

test('试招: the foe opens with its 擒技, and nothing comes of it: no experience, no day, nothing left', () => {
  const sheet = startSheet(BOOK)
  const gate = { kind: 'battle', foes: [{ name: '白缨', count: 1, tier: 'elite' }], spar: true }
  const setup = { ...encounterSetup(sheet, BOOK, gate, 'c', 'practice:1'), practice: true }
  assert.deepEqual(setup.spar, { day: null, first: false })
  for (let i = 0; i < 20; i++) {
    const seeded = { ...setup, seed: `practice:${i}` }
    let state = startBattle(seeded)
    const actions = []
    while (!state.hold && !state.over && actions.length < 3) {
      actions.push({ kind: 'guard' })
      state = step(state, actions.at(-1)).state
    }
    assert.ok(state.hold, `seed ${i}: held at once`)
    // 起手 (plans/38): the 擒技 is shown in the first round and comes in the second.
    assert.equal(state.round <= 3, true)
    const { op } = fightResult(seeded, { over: 'lost', attempt: 0, actions: [...actions, ...FELL] })
    assert.equal(op.experience, 0)
    assert.equal(op.sparDay, undefined)
    const after = applyOps(sheet, BOOK, [op]).sheet
    assert.deepEqual([after.life, after.energy, after.experience, after.sparDay, after.conditions.length, after.brands ?? []], [sheet.life, sheet.energy, 0, undefined, 0, []])
  }
  // Only 试招: a fight in the story is as likely to be held as ever.
  assert.equal(startBattle({ ...setup, practice: undefined }).units.some(unit => unit.holdFirst), false)
})

// ─── On the server: the turn that asks, the mark put on, the experience once a day ───────────────
async function tavern(t, replies) {
  const sent = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    sent.push(JSON.parse(body))
    const content = replies.shift() ?? '……'
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-spar-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    model.closeAllConnections()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, body, method = body === undefined ? 'GET' : 'POST') => {
    const res = await fetch(base + pathname, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await res.text()
    try {
      return { status: res.status, body: JSON.parse(text) }
    } catch {
      return { status: res.status, body: text }
    }
  }
  const provider = (await call('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'x', models: ['writer'] })).body
  await call('/api/settings', { model: `${provider.id}/writer`, autoFillChoices: false }, 'PUT')
  const file = Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '白缨', description: '镖局的女镖师', first_mes: '欢迎光临。' } })).toString('base64')
  const card = (await call('/api/cards/import', { filename: 'c.json', data: file })).body
  const chat = (await call('/api/chats', { cardId: card.id })).body
  const view = async () => (await call(`/api/chats/${chat.id}`)).body
  return { call, card, chat, sent, view }
}

const lastPrompt = request => request.messages.at(-1).content

test('a 切磋 from the card\'s page: the model is asked for it, the mark is put on if left out, and experience comes once a story day', async t => {
  const replies = [
    '白缨抱拳一笑。', // no mark: the server puts it on
    '你们各自收手，相视一笑。',
    '白缨摆开架势。\n【战斗|白缨:精英】\n她赢了。', // a mark without the flag, on a 切磋 turn: still a 切磋
    '次日清晨，鸡鸣。',
    '白缨又来了。',
    '收手。',
  ]
  const { call, card, chat, sent, view } = await tavern(t, replies)
  await call(`/api/cards/${card.id}/game`, { level: 'full', start: { skills: ['强击'] }, foes: { 白缨: { looks: '', moves: [], holds: [HOLD] } } }, 'PUT')
  const book = (await call(`/api/cards/${card.id}/game`)).body
  assert.deepEqual(book.foes.白缨.holds.map(hold => hold.name), ['销魂引'])
  const said = '（切磋）找白缨切磋一场，点到为止。'
  const ask = async () => {
    const tip = (await view()).path.at(-1)
    const answer = await call(`/api/chats/${chat.id}/turn`, { parentId: tip.id, input: said, game: { ops: [], spar: '白缨' } })
    assert.match(String(answer.body), /"type":"done"/)
    return (await view()).path.at(-1)
  }
  const settle = async stop => {
    const now = await view()
    const setup = encounterSetup(sheetOf(book, sheetOnPath(now.path), stop.state), book, stop.gate, chat.id, stop.id)
    let state = startBattle(setup)
    const actions = []
    while (!state.over) {
      actions.push(autoAction(state))
      state = step(state, actions.at(-1)).state
    }
    // What the page reports carries no experience: the server works it out.
    const answer = await call(`/api/chats/${chat.id}/turn`, { parentId: stop.id, game: { settle: true, ops: [], battle: { over: state.over, attempt: 0, actions, experience: 999 } } })
    assert.match(String(answer.body), /"type":"done"/)
    const after = await view()
    return { turn: after.path.at(-2), sheet: after.path.at(-1).game, over: state.over }
  }

  const stop = await ask()
  assert.match(lastPrompt(sent[0]), /找白缨切磋一场，点到为止.*【战斗\|白缨:精英\|切磋】 结束回复/)
  assert.doesNotMatch(lastPrompt(sent[0]), /玩家这一轮要动手|自己写的行动：他写的/)
  assert.deepEqual(stop.gate, { kind: 'battle', foes: [{ name: '白缨', count: 1, tier: 'elite' }], spar: true })
  assert.equal(stop.raw, '白缨抱拳一笑。\n\n【战斗|白缨:精英|切磋】')
  assert.equal(stop.text, '白缨抱拳一笑。')
  const before = stop.game
  const first = await settle(stop)
  assert.equal(first.turn.battle.spar, 'first')
  assert.equal(first.turn.battle.experience, first.over === 'won' ? 50 : 25)
  assert.match(first.turn.text, /^切磋：/)
  assert.equal(first.sheet.experience, first.turn.battle.experience)
  assert.equal(first.sheet.sparDay, 1)
  assert.equal(first.sheet.life, before.life, 'life as before the bout')
  assert.equal(first.sheet.energy, before.energy)
  assert.deepEqual([first.sheet.conditions.length, (first.sheet.brands ?? []).length], [0, 0])
  assert.match(lastPrompt(sent[1]), /这是一场切磋，点到为止/)

  const again = await ask()
  assert.equal(again.gate.spar, true, 'the model\'s own mark, made a 切磋')
  assert.equal(again.raw, '白缨摆开架势。\n【战斗|白缨:精英】')
  const second = await settle(again)
  assert.equal(second.turn.battle.spar, 'again')
  assert.equal(second.turn.battle.experience, 0)
  assert.equal(second.sheet.experience, first.sheet.experience, 'the same day: nothing more, whatever the page says')
  assert.match(lastPrompt(sent[3]), /今天已经切磋过了/)

  // 次日清晨: the next day, worth it again.
  const third = await settle(await ask())
  assert.equal(third.turn.battle.spar, 'first')
  assert.ok(third.sheet.experience > second.sheet.experience || third.sheet.level > second.sheet.level)
  assert.equal(third.sheet.sparDay, 2)
})

test('a 切磋 the server will not ask for: rules short of fights, or one not in the bestiary', async t => {
  const { call, card, chat, sent, view } = await tavern(t, [])
  await call(`/api/cards/${card.id}/game`, { level: 'full', foes: { 白缨: { looks: '', moves: [] } } }, 'PUT')
  const tip = (await view()).path.at(-1)
  const turn = spar => call(`/api/chats/${chat.id}/turn`, { parentId: tip.id, input: '（切磋）', game: { ops: [], spar } })
  for (const name of ['无名', '白缨|首领']) {
    const refused = await turn(name)
    assert.match(String(JSON.stringify(refused.body)), /现在不能切磋/, name)
  }
  await call(`/api/cards/${card.id}/game`, { level: 'light' }, 'PUT')
  assert.match(String(JSON.stringify((await turn('白缨')).body)), /现在不能切磋/)
  await call(`/api/cards/${card.id}/game`, { level: 'off' }, 'PUT')
  assert.match(String(JSON.stringify((await turn('白缨')).body)), /现在不能切磋/)
  assert.equal(sent.length, 0, 'the model was never asked')
})
