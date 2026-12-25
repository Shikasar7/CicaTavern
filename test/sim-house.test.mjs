// A venue that makes by the batch and sells by the guest, put together: what the model is told of a day (server/sim-house.mjs),
// the day as the page shows it (web/shared/sim/serve.js), the page's closing and the server's one and the same, a whole
// game played, and the author's window leaving all of it as it was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'
import { readFileSync } from 'node:fs'
import { OPTIONAL_PARTS, cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, simStateOf, startSimState } from '../web/shared/sim/engine.js'
import { daySum, letterResult, sealedOf, showPlan, SHOW, unlike } from '../web/shared/sim/serve.js'
import { playGame, trialBook } from '../web/shared/sim/trial.js'
import { simPrompt, simTurn } from '../server/sim.mjs'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 800, moneyScale: 0.02, words: { venue: '客栈', money: '两', openBtn: '打烊' },
  goals: { everyDays: 7, seasons: [800, 2000, 4000, 6000], label: '税银', mild: true, event: 'knock' }, features: { counter: false, orders: true }, length: 28,
  endings: [{ id: 'kept', name: '店还在', when: { debt: 'paid' } }, { id: 'lost', name: '易主', kind: 'bad', when: { debt: 'owed', minDay: 24 } }],
  debt: { name: '赎店', to: '当铺', due: 24 },
  production: { perPlot: 2, start: [{ item: 'noodles', count: 4 }, { item: 'wine', count: 3 }] },
  patrons: {
    base: 8, tea: 5, big: 0.2, fresh: { days: 2, stale: 0.5 },
    kinds: [{ id: 'diner', name: '食客', wants: ['菜'] }, { id: 'drinker', name: '酒客', wants: ['酒'], also: { tag: '菜', chance: 0.5 } }, { id: 'lodger', name: '住客', wants: ['菜'] }],
    mixes: [{ id: 'plain', name: '寻常日子', note: '该来的都来', share: { diner: 6, drinker: 4 } }, { id: 'rain', name: '夜雨留客', share: { diner: 3, drinker: 7 }, more: 0.1 }],
  },
  deeds: [{ id: 'back', name: '后院', cost: 700, first: true, opens: { plots: { garden: 4 } } }, { id: 'up', name: '二楼', cost: 1200, opens: { seats: { hall: 8 }, kinds: ['lodger'] } }],
  upgrades: [150, 400, 900, 2000],
  grades: [{ name: '小店' }, { name: '有名', asks: [{ id: 'patrons', need: 10 }], gives: [{ id: 'rank', value: 2 }] }],
  slots: [{ id: 'hall', name: '大堂', kind: 'service', seats: { base: 14, perLevel: 4 } }, { id: 'garden', name: '菜畦', kind: 'grow' }, { id: 'kitchen', name: '后厨', kind: 'craft' }],
  catalog: [
    { id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, regrow: 3, tags: ['菜'] }, { id: 'grain', name: '高粱', kind: 'crop', tier: 'normal', days: 2, tags: ['粮'] },
    { id: 'noodles', name: '阳春面', kind: 'product', tier: 'cheap', days: 1, from: 'greens', tags: ['菜'] }, { id: 'wine', name: '烧刀子', kind: 'product', tier: 'normal', days: 1, from: 'grain', tags: ['酒'], keeps: 'ages' },
    { id: 'pot', name: '锅子', kind: 'product', tier: 'fine', days: 2, from: 'greens', tags: ['菜'], lockedByRecipe: true, rank: 2 },
  ],
  relics: [{ id: 'sign', name: '匾', starter: true, effects: [{ id: 'mood_care', size: 'small' }] }],
  cast: [{ name: '甲', initialBond: 0 }, { name: '乙', initialBond: 0 }, { name: '丙', initialBond: 0 }],
  events: [
    { id: 'knock', title: '衙门的人', kind: 'crisis', text: '来了', when: { chained: true }, options: [{ label: '认罚', win: [] }, { label: '讲理', win: [] }] },
    { id: 'lunch', title: '有人请饭', kind: 'daily', text: '请不请', when: { cooldown: 0 }, weight: 5, options: [{ label: '请', cost: { money: 'small' }, win: [{ id: 'fame', size: 'large' }] }, { label: '不请', win: [{ id: 'money', size: 'large' }] }] },
  ],
}
const BOOK = cleanSimBook(RAW)
const chat = { id: 'house-1' }
const parent = { id: 'p', state: null }
const turn = (ops, sim = null) => simTurn(chat, parent, '', { ops }, { simBook: RAW, path: sim ? [{ role: 'assistant', sim }] : [] })
const START = [{ op: 'assign', slotId: 'hall', who: '甲' }, { op: 'assign', slotId: 'garden', who: '乙' }, { op: 'assign', slotId: 'kitchen', who: '丙' }, { op: 'order', slotId: 'garden', itemId: 'greens' }, { op: 'order', slotId: 'kitchen', itemId: 'noodles' }]

test('the model is told what sort of day it was, who came and what ran out, and never the guests one by one', () => {
  const info = turn([...START, { op: 'open_day' }])
  const told = simPrompt(info)
  const { patrons } = info.report
  assert.match(told, /寻常日子：该来的都来；食客最多|夜雨留客；酒客最多/)
  assert.match(told, new RegExp(`来了 ${patrons.came} 位客人，${patrons.served} 位吃上了`))
  assert.match(told, /没到打烊就卖断了：/)
  assert.match(told, /一口锅一次做一批/)
  assert.match(told, /赎店：地契赎回了 0 张，还有 2 张押在当铺（后院、二楼），第 24 天以前要赎完/)
  assert.doesNotMatch(told, /还欠当铺|触发加成|undefined|NaN/)
  assert.ok(!told.includes('"ticks"') && told.length < 4000)
  assert.match(info.input, /天黑掌灯/)
})

test('a deed bought, a 税银 not paid: each told as what it is', () => {
  const rich = turn([{ op: 'redeem', id: 'back' }])
  assert.match(simPrompt(rich), /从当铺手里赎回了「后院」的地契，菜畦多了 4 格/)
  // What is asked of the model is not put in the player's mouth.
  assert.match(rich.input, /赎回了「后院」/)
  assert.doesNotMatch(rich.input, /请写/)
  const poor = { ...startSimState(BOOK, null, { seedBase: chat.id }), day: 7, funds: 0 }
  const told = simPrompt(turn([{ op: 'open_day' }], poor))
  assert.match(told, /税银没交上/)
  assert.match(told, /明天衙门的人会上门。今天先别写他们来/)
})

test('a place that has none of it is told as it always was', () => {
  const { production: _, patrons: __, deeds: ___, grades: ____, ...plain } = RAW
  const told = simPrompt(simTurn(chat, parent, '', { ops: [{ op: 'open_day' }] }, { simBook: { ...plain, debt: { ...RAW.debt, total: 1900 } } }))
  assert.match(told, /还欠当铺 38 两/)
  assert.doesNotMatch(told, /一口锅一次做一批|位吃上了/)
})

test('the page’s own closing is the server’s: the same guests, the same money, whatever was chosen on the day', () => {
  let sim = simStateOf(BOOK, null, null, { seedBase: chat.id })
  sim = applySimOps(sim, BOOK, START, { seedBase: chat.id }).sim
  let chosen = 0
  for (let n = 0; n < 14; n++) {
    const ops = [{ op: 'harvest_all' }, { op: 'menu_same' }, { op: 'fill_posts' }, ...(sim.pending ? [{ op: 'choose', eventId: sim.pending.id, option: 1 }] : []), { op: 'open_day' }]
    chosen += Number(Boolean(sim.pending))
    const [here, there] = [false, true].map(reveal => applySimOps(sim, BOOK, ops, { seedBase: chat.id, reveal }).sim)
    assert.deepEqual(unlike(here.lastReport, there.lastReport), [], `day ${sim.day}`)
    assert.deepEqual(here.lastReport.ticks, there.lastReport.ticks)
    sim = there
  }
  assert.ok(chosen > 2)
  assert.deepEqual(unlike({ earned: 1, patrons: { came: 2 } }, { earned: 1, patrons: { came: 3 } }), [{ id: 'came', here: 2, there: 3 }])
})

test('上客: everyone is shown within the time there is, the sum climbs to the day’s takings, what ran out is said when it did', () => {
  const { report } = turn([...START, { op: 'open_day' }])
  const { list, length } = showPlan(report)
  assert.equal(list.filter(step => step.tick).length, report.ticks.length)
  assert.equal(list.at(-1).sum, report.earned)
  assert.ok(list.every((step, i) => !i || (step.at >= list[i - 1].at && step.sum >= list[i - 1].sum)))
  assert.ok(length <= SHOW.most + SHOW.big)
  const crowd = { ...report, ticks: Array.from({ length: 200 }, () => ({ kind: 'diner', itemId: 'x', item: '面', star: 1, sale: 10, tip: 0 })), soldOut: [], patrons: { came: 200 } }
  assert.ok(showPlan(crowd).length <= SHOW.most + 1)
  assert.deepEqual(showPlan({}).list, [])
  const sum = daySum(report)
  assert.deepEqual([sum.came, sum.missed, sum.best.sale > 0], [report.patrons.came, report.patrons.missed, true])
})

test('what only the server knows is sealed: a choice, someone sent out, an auction', () => {
  assert.deepEqual(sealedOf({ day: 3 }, []), [])
  assert.deepEqual(sealedOf({ day: 3, shadow: { tonight: {}, runs: [{ day: 4 }] } }, [{ op: 'choose' }, { op: 'trade', stance: 'fair' }, { op: 'open_day' }]).map(one => one.id), ['event', 'night', 'runs', 'bids'])
})

test('a whole game plays out: the house goes on by itself, the books always balance, the deeds and the debt agree', () => {
  const book = trialBook(RAW)
  for (const kind of ['careful', 'careless']) {
    let ops = 0
    const out = playGame(book, 3, kind, 'none', sim => {
      const { earned, ticks, patrons } = sim.lastReport
      assert.equal(earned, ticks.reduce((sum, tick) => sum + (tick.sale ?? 0) + (tick.tip ?? 0), 0) + patrons.came * 5)
      assert.equal(sim.debt, book.deeds.filter(deed => !sim.deeds.includes(deed.id)).reduce((sum, deed) => sum + deed.cost, 0))
      assert.ok(sim.funds >= 0 && sim.stock.every(pile => pile.count > 0))
    }, () => { ops += 1 })
    assert.ok(out.day >= 24 && ops > out.day, `${kind} ${JSON.stringify(out)}`)
  }
})

test('the author’s window keeps what it does not show: all four parts are known to be optional, and go through as they are', () => {
  for (const part of ['production', 'patrons', 'deeds', 'upgrades']) assert.ok(OPTIONAL_PARTS.includes(part) && BOOK[part], part)
  const sent = JSON.parse(JSON.stringify(BOOK))
  assert.deepEqual(cleanSimBook(sent), BOOK)
  // It lays what it has over what it was given, never a list of its own.
  assert.match(readFileSync(new URL('../web/sim-edit.js', import.meta.url), 'utf8'), /structuredClone\(/)
})

test('each choice and each bounty gets a separate addressed letter', () => {
  const letters = sealedOf({}, [{ op: 'choose', eventId: 'fest' }, { op: 'hunt', id: 'one' }, { op: 'hunt', id: 'two' }])
  assert.deepEqual(letters.map(one => one.eventId), ['fest', 'hunt-one', 'hunt-two'])
  const results = [{ id: 'hunt-two', builtin: 'hunt' }, { id: 'fest' }, { id: 'hunt-one', builtin: 'hunt' }]
  assert.deepEqual(letters.map(one => letterResult(one, results)), [results[1], results[2], results[0]])
})

// Browser paths, with the translation tag only; no DOM needed for these controls.
const webRoot = new URL('../web/', import.meta.url)
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(id, context, next) {
    if (!id.startsWith('/') || (!context.parentURL?.startsWith(${JSON.stringify(webRoot.href + 'sim-')}) && context.parentURL !== ${JSON.stringify(webRoot.href + 'crisp.js')})) return next(id, context)
    if (id === '/i18n.js') return { shortCircuit: true, url: 'data:text/javascript,export const t=String.raw,zh=t,lang="zh",locale="zh-CN"' }
    if (id === '/theme.js') return { shortCircuit: true, url: 'data:text/javascript,export const syncThemeColor=()=>{}' }
    return { shortCircuit: true, url: new URL(id.slice(1), ${JSON.stringify(webRoot.href)}).href }
  }
`)}`)

test('board reuses a read, not a same-length sale, undo or different game loadout', async () => {
  const { createBoardPreview, previewSimFor, frameSimView } = await import('../web/sim-board.js')
  const board = createBoardPreview()
  const gameBook = { level: 'full' }
  const opening = { role: 'assistant', id: 'root', state: {}, sim: startSimState(BOOK) }
  const input = { chat: { ...chat, path: [opening] }, rawBook: RAW, gameBook, ops: [], gameOps: [] }
  const sources = () => ({ gameBook, game: { sheet: { things: [{ name: '剑', count: 1 }], gear: { hand: input.gameOps[0]?.name } } } })
  const read = () => board.read(input, sources)
  const compare = () => {
    const expected = previewSimFor(input.chat, RAW, input.ops, sources())
    const actual = read()
    assert.deepEqual(actual, expected)
    assert.deepEqual(frameSimView(actual.preview, actual.book, chat.id), frameSimView(expected.preview, expected.book, chat.id))
    assert.strictEqual(board.read({ ...input, ops: structuredClone(input.ops), gameOps: structuredClone(input.gameOps) }, () => assert.fail('rebuilt the same sheet')), actual)
    return actual
  }
  const before = structuredClone(compare())
  input.ops = [{ op: 'sell_stock', itemId: 'wine', count: 1 }]
  const sale = compare()
  assert.ok(sale.preview.funds > before.preview.funds)
  input.ops[0].itemId = 'noodles'
  assert.notDeepEqual(compare().preview.stock, sale.preview.stock)
  input.ops = []
  assert.deepEqual(compare(), before)
  input.gameOps = [{ name: '剑' }]
  assert.equal(compare().view.things.剑, undefined)
  input.gameOps[0].name = '弓'
  assert.equal(compare().view.things.剑, 1)
  assert.deepEqual(opening.sim, startSimState(BOOK))
})

test('board drops the last preview on host edits, rule reload, branch and chat changes', async () => {
  const { createBoardPreview, previewSimFor } = await import('../web/sim-board.js')
  const board = createBoardPreview()
  const reply = { id: 'root', role: 'assistant', state: {}, sim: startSimState(BOOK) }
  const input = { chat: { ...chat, path: [reply] }, rawBook: RAW, ops: [], gameOps: null }
  const read = () => board.read(input, () => ({}))
  const original = read()
  reply.sim.funds += 123
  board.clear()
  assert.equal(read().preview.funds, original.preview.funds + 123)
  for (const change of [
    () => { input.rawBook = { ...RAW, words: { ...RAW.words, venue: '小店' } } },
    () => { reply.state = { 银两: 125 } },
    () => { input.chat.path = [{ ...reply, sim: { ...reply.sim, funds: 700 } }] },
    () => { input.chat = { ...input.chat, id: 'different' } },
  ]) {
    const old = read()
    change()
    const next = read()
    assert.notStrictEqual(next, old)
    assert.deepEqual(next, previewSimFor(input.chat, input.rawBook, []))
  }
  board.clear()
  assert.throws(() => board.read(input, () => { throw Error('sheet unavailable') }), /sheet unavailable/)
  assert.deepEqual(read(), previewSimFor(input.chat, input.rawBook, []))
})

test('failed settings read offers retry instead of constructing a writable default form', async () => {
  const { openSimSettings } = await import('../web/sim-board.js')
  let retry, reads = 0
  await openSimSettings({ id: 'shop' }, {
    api: async () => { reads++; throw new Error('offline') }, el: () => assert.fail('editable form'),
    toast: (_, ms, options) => { retry = options.action.run },
  })
  await retry()
  assert.equal(reads, 2)
})

test('feed all picks again after the previous animal ate', async () => {
  const { beastCards } = await import('../web/sim-beasts.js')
  const { gainBeast } = await import('../web/shared/sim/beasts.js')
  const book = cleanSimBook({ ...RAW, slots: [...RAW.slots, { id: 'pen2', level: 2, kind: 'pen', name: '栏' }],
    beasts: ['a', 'b'].map(id => ({ id, name: id, likes: ['菜'], forms: [{ job: { id: 'guard', value: 1 } }] })) })
  let sim = startSimState(book)
  for (const id of ['a', 'b']) gainBeast(sim, book, id)
  for (const one of sim.beasts) one.fed = 0
  sim.stock = ['x', 'y'].map(itemId => ({ itemId, name: itemId, star: 1, price: 1, count: 1, tags: ['菜'] }))
  const tools = { el: (_, props) => props, pictureFor: () => '', goodOf: () => null, current: () => sim, toast() {},
    push: op => { sim = applySimOps(sim, book, [op]).sim } }
  beastCards(tools, sim, book).find(node => node.text === '都喂一遍').onclick()
  assert.equal(sim.beasts.filter(one => one.fed === sim.day).length, 2)
})

test('unknown tastes do not promise a bond gain; known tastes give a number', async () => {
  const { dishBond } = await import('../web/sim-board.js')
  const book = { ...BOOK, tastes: { A: { likes: [], shuns: ['酒'] } } }
  const sim = startSimState(book), dish = { itemId: 'greens', tags: ['菜'], star: 1 }
  assert.doesNotMatch(dishBond(sim, book, 'A', dish, false), /[+]/)
  sim.known = { A: ['shuns'] }
  assert.match(dishBond(sim, book, 'A', dish, false), /[+]/)
})

test('built-in standings use the UI vocabulary and custom names are verbatim', async () => {
  const { tierNames } = await import('../web/sim-tastes.js')
  assert.deepEqual(tierNames({ factionTiers: [{ name: '友善' }] }), ['友善'])
  assert.deepEqual(tierNames({}), ['死敌', '敌视', '冷淡', '中立', '友善', '敬重', '莫逆'])
})

test('empty store still draws house controls and gear before any stock list', () => {
  const board = readFileSync(new URL('../web/sim-board.js', import.meta.url), 'utf8')
  const store = board.slice(board.indexOf("} else if (activeTab === 'stock')"))
  assert.ok(store.includes('...storeRows(') && store.indexOf('...storeRows(') < store.indexOf('if (!preview.stock.length)'))
  assert.match(store, /storeRows[^]+?\.\.\.shop/)
})

test('fame opens the relic ledger and back first closes the deed sheet', () => {
  const board = readFileSync(new URL('../web/sim-board.js', import.meta.url), 'utf8')
  assert.match(board.match(/class: 'sim-fame'.*/)[0], /goPage\('relics'\)/)
  assert.match(board.slice(board.lastIndexOf('back() {')).split('closePops()')[0], /deedsOpen/)
})
