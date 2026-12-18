import test from 'node:test'
import assert from 'node:assert/strict'
import { SIM_ARCHETYPES, cleanSimBook, withDynamicCast } from '../web/shared/sim/archetypes.js'
import { bondTierOf, cleanSimEffects } from '../web/shared/sim/effects.js'
import {
  applySimOps,
  guessSimBindings,
  settleSimReply,
  simStateOf,
  simStateWrites,
  simulateEconomy,
  startSimState,
  withoutSimMarks,
} from '../web/shared/sim/engine.js'

test('cleanSimBook & cleanSimEffects: enforces budget caps and drops broken recipe loops', () => {
  const overBudget = cleanSimEffects([
    { id: 'mult_all', size: 'large' }, // 3 pts
    { id: 'add_base', size: 'medium' }, // 2 pts -> exceeds budget 3, dropped
    { id: 'invented_by_ai', size: 'small' }, // unknown -> dropped
  ], 3)
  assert.equal(overBudget.length, 1)
  assert.equal(overBudget[0].id, 'mult_all')

  const book = cleanSimBook({
    level: 'on',
    archetype: 'farm',
    catalog: [
      { id: 'ghost-wine', name: '幽灵酒', kind: 'product', from: 'non-existent-crop', tier: 'fine', days: 2 },
    ],
  })
  // Broken `from` reference automatically degrades to a directly producible crop so the player never deadlocks
  assert.equal(book.catalog[0].kind, 'crop')
  assert.equal(book.catalog[0].from, undefined)
})

test('all 4 archetypes (estate, farm, pawn, bistro) run 30-day economy simulation smoothly without warnings', () => {
  for (const archetype of SIM_ARCHETYPES) {
    const base = withDynamicCast(cleanSimBook({ level: 'on', archetype }), ['苏绾', '陆沉'])
    const summary = simulateEconomy(base, { days: 30, calibrate: true })
    assert.ok(summary.totalEarned > 800, `${archetype} should generate healthy 30-day earnings (got ${summary.totalEarned})`)
    assert.ok(summary.goalsPassed >= 3, `${archetype} should pass periodic assessments after calibration (got ${summary.goalsPassed})`)
    assert.equal(summary.goalWarnings, 0, `${archetype} calibrated curve should not hit unwinnable warnings`)
  }
})

test('turn loop: harvest, craft, gift to raise bond tier -> unlocks secret recipe & stepped mult steps', () => {
  const book = withDynamicCast(cleanSimBook({
    level: 'on',
    archetype: 'estate',
    cast: [
      {
        name: '苏绾',
        specialty: '雅集',
        likes: ['雅集', '佳酿'],
        initialBond: 45,
        tier3Recipe: '醉月桂花酿',
      },
    ],
  }), [])

  let sim = startSimState(book, null, { seedBase: 'chat-1' })
  assert.equal(sim.day, 1)

  // Day 1: plant 1-day tea-leaf in rehearse-1, assign 苏绾 to pavilion-1, and open_day
  const day1 = applySimOps(sim, book, [
    { op: 'plant', slotId: 'rehearse-1', itemId: 'tea-leaf' },
    { op: 'assign', slotId: 'pavilion-1', who: '苏绾' },
    { op: 'open_day' },
  ], { seedBase: 'chat-1' })

  assert.equal(day1.openedDay, true)
  assert.equal(day1.sim.day, 2)
  assert.ok(day1.sim.lastReport.earned > 0)
  // Mult steps include base + wood-plaque add_base + 苏绾驻场 mult_tag
  assert.ok(day1.sim.lastReport.steps.some(s => s.kind === 'base'))
  assert.ok(day1.sim.lastReport.steps.some(s => s.kind === 'mult' && s.label.includes('苏绾')))
  // Tea-leaf (1 day) matured at end of day 1!
  const rehearseSlot = day1.sim.slots.find(s => s.id === 'rehearse-1')
  assert.equal(rehearseSlot.status, 'ready')

  // Day 2: harvest tea-leaf -> gift to 苏绾 and a talk (initial 45 + 1 duty = 46; liked gift +2, talk +3 -> crosses 50 Trust!)
  const day2 = applySimOps(day1.sim, book, [
    { op: 'harvest', slotId: 'rehearse-1' },
    { op: 'gift', who: '苏绾', itemId: 'tea-leaf' },
    { op: 'talk_cast', who: '苏绾' },
  ], { seedBase: 'chat-1' })

  assert.ok(day2.sim.cast['苏绾'].bond >= 50)
  assert.equal(bondTierOf(day2.sim.cast['苏绾'].bond).tier, 3)
  assert.ok(day2.sim.unlockedRecipes.includes('醉月桂花酿'))
  assert.equal(day2.sim.cast['苏绾'].inspired, true)
})

test('variable bindings & reply marks: syncs MVU money/bonds both ways and parses optional story marks', () => {
  const mvuState = {
    主角: { 银两: [300, '当前盘缠'] },
    角色: { 苏绾: { 好感度: 52 } },
    世界: { 第几天: 3 },
  }
  const bindings = guessSimBindings(mvuState, ['苏绾'])
  assert.equal(bindings.money, '主角.银两')
  assert.equal(bindings.day, '世界.第几天')
  assert.equal(bindings.bonds['苏绾'], '角色.苏绾.好感度')

  const book = cleanSimBook({ level: 'on', archetype: 'pawn', bindings, cast: [{ name: '苏绾' }] })
  const sim = simStateOf(book, null, mvuState, { seedBase: 'bind-test' })
  assert.equal(sim.funds, 300)
  assert.equal(sim.cast['苏绾'].bond, 52)

  // Spend funds via counter haggle and verify the write keeps the MVU [value, description] tuple: its number is
  // written in place (path.0), as server/state.mjs applyWrites plays it back
  const visitor = sim.visitors[0]
  const afterHaggle = applySimOps(sim, book, [{ op: 'haggle', visitorId: visitor.id, stance: 'fair' }], { seedBase: 'bind-test' }).sim
  const writes = simStateWrites(book, mvuState, afterHaggle)
  const moneyWrite = writes.find(w => w.path === '主角.银两.0')
  assert.deepEqual(moneyWrite, { op: 'replace', path: '主角.银两.0', value: afterHaggle.funds })

  // Story reply marks add special curiosity item and fame cleanly
  const reply = '外乡客临走前留下了一卷古图。【经营|口碑|+4】【奇物|残破星图|古董,孤品】'
  const settled = settleSimReply(afterHaggle, book, reply)
  assert.equal(settled.fame, afterHaggle.fame + 4)
  assert.ok(settled.stock.some(s => s.name === '残破星图'))
  assert.equal(withoutSimMarks(reply), '外乡客临走前留下了一卷古图。')
})

test('server/sim.mjs & cards.mjs: builds <本轮经营纪要>, preserves free-chat non-advance, and round-trips extensions.cicatavern.sim', async () => {
  const { simTurn, simPrompt, settledSim } = await import('../server/sim.mjs')
  const { sillyTavernCard, simbookOf } = await import('../server/cards.mjs')

  const card = {
    id: 'card-1',
    name: '临川楼记',
    description: '',
    personality: '',
    scenario: '',
    firstMes: '开场',
    mesExample: '',
    creatorNotes: '',
    systemPrompt: '',
    media: { roster: [{ name: '苏绾' }, { name: '陆沉' }] },
  }
  const parent = { id: 'root', role: 'assistant', state: { 银两: 200, 角色: { 苏绾: { 好感度: 55 } } } }
  const chat = { id: 'chat-sim-1', cardId: card.id }
  const rawBook = { level: 'on', archetype: 'estate' }

  // 1. Free chat turn (no sim.ops): does NOT advance day, emits <当前铺面> saying it stays on the same day
  const freeTurn = simTurn(chat, parent, '苏绾，今晚雨真大。', null, { simBook: rawBook, card, path: [parent] })
  assert.equal(freeTurn.openedDay, false)
  assert.equal(freeTurn.after.day, 1)
  const freePrompt = simPrompt(freeTurn, [])
  assert.match(freePrompt, /<经营规则>/)
  assert.match(freePrompt, /<当前铺面>/)
  assert.match(freePrompt, /当日时段内的自由交谈/)

  // 2. Operating turn (empty text + open_day): auto-synthesizes smooth action input, advances day, writes bound variables
  const opTurn = simTurn(chat, parent, '', {
    ops: [
      { op: 'plant', slotId: 'rehearse-1', itemId: 'tea-leaf' },
      { op: 'assign', slotId: 'pavilion-1', who: '苏绾' },
      { op: 'open_day' },
    ],
  }, { simBook: rawBook, card, path: [parent] })

  assert.equal(opTurn.openedDay, true)
  assert.equal(opTurn.after.day, 2)
  assert.ok(opTurn.input.includes('临川雅阁'))
  assert.ok(opTurn.writes.some(w => w.path === '银两'))
  const opPrompt = simPrompt(opTurn, [])
  assert.match(opPrompt, /<本轮经营纪要>/)
  assert.match(opPrompt, /打烊账单/)

  const userNode = { id: 'u1', parent: 'root', role: 'user', simOps: opTurn.ops }
  const { sim: nodeSim } = settledSim(rawBook, [parent], userNode, '夜雨渐歇。【经营|口碑|+3】', parent.state, { card, chatId: chat.id })
  assert.equal(nodeSim.day, 2)
  assert.ok(nodeSim.lastReport.earned > 0)

  // 3. SillyTavern export & import round-trip for extensions.cicatavern.sim
  const exported = sillyTavernCard({ ...card, sim: cleanSimBook(rawBook) })
  assert.equal(simbookOf(exported)?.archetype, 'estate')
  assert.equal(simbookOf(exported)?.level, 'on')
})

