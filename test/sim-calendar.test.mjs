// 日程 (web/shared/sim/calendar.js): the days a card writes, the notices placed by the chat's seed, the day's market,
// days agreed on, and the one list the page and the model read.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { simPrompt } from '../server/sim.mjs'
import { applySimOps, estimateDailyRevenue, eventMoneyBase, settleSimReply, simStateOf, withoutSimMarks } from '../web/shared/sim/engine.js'
import { DATE_AHEAD, FESTIVAL_MULT, LOCKDOWN_MULT, addAgenda, agendaOf, askForDay, bidOf, canMeet, cleanBirthdays, cleanCalendar, cleanNotices, closeAgenda, dateWith, dayHas, dayMults, marketOf, noteTrade, noticesOf, onDay } from '../web/shared/sim/calendar.js'

const CALENDAR = cleanCalendar([
  { name: '端午', kind: 'festival', day: 19, tag: '佳酿' },
  { name: '花朝', kind: 'festival', day: 8 },
  { id: 'fair', name: '云游商人', kind: 'peddler', day: 6, to: 7 },
  { id: 'sale', name: '永利公拍', kind: 'auction', day: 12 },
])
const NOTICES = cleanNotices([{ name: '锁城', kind: 'lockdown', days: 2 }, { name: '征粮', kind: 'notice' }])
const BOOK = { ...cleanSimBook({ level: 'on', archetype: 'estate', cast: [{ name: '苏绾' }, { name: '白缨' }] }), calendar: CALENDAR, notices: NOTICES }
const board = (more = {}) => ({ ...simStateOf(BOOK, null, null, { seedBase: 'c' }), ...more })

test('days and notices as a card writes them: in order, ids given, what is wrong left out or put right', () => {
  assert.deepEqual(CALENDAR.map(item => item.day), [6, 8, 12, 19])
  assert.deepEqual(cleanCalendar(CALENDAR), CALENDAR, 'cleaned twice is cleaned once')
  assert.deepEqual(cleanCalendar([{ name: '', day: 3 }, { name: '无日子' }, null, 'x']), [])
  assert.deepEqual(cleanCalendar([{ id: 'a', name: '甲', day: 3, to: 1, kind: '??' }, { id: 'a', name: '乙', day: 4 }]), [{ id: 'a', name: '甲', kind: 'notice', day: 3 }])
  assert.equal(cleanCalendar([{ name: '甲', day: 3, to: 90 }])[0].to, 9)
  assert.deepEqual(cleanNotices(NOTICES), NOTICES)
  assert.deepEqual(cleanBirthdays({ 苏绾: 12, 白缨: 'x' }), { 苏绾: 12 })
  assert.equal(cleanBirthdays([]), null)
})

test('a day about an event of its own is listed once, whatever the two are called', () => {
  const events = [{ id: 'tea', title: '满街都是卖花的人', when: { day: 8 }, text: '一。', options: [{ label: '买一枝' }] }]
  const listed = calendar => agendaOf({ ...board(), day: 5 }, { ...BOOK, notices: [], events, calendar: cleanCalendar(calendar) }).filter(item => item.day === 8 && item.kind !== 'goal').map(item => item.name ?? item.title)
  assert.deepEqual(listed([{ name: '花朝节', kind: 'festival', day: 8, tells: 'tea' }]), ['花朝节'])
  assert.deepEqual(listed([{ name: '花朝节', kind: 'festival', day: 8 }]).sort(), ['满街都是卖花的人', '花朝节'].sort(), 'another matter on the same day stays')
})

test('notices fall the same way for the same chat, off each other, the first days and what is taken', () => {
  for (let i = 0; i < 60; i++) {
    const placed = noticesOf(BOOK, `seed-${i}`)
    assert.deepEqual(noticesOf({ ...BOOK }, `seed-${i}`), placed)
    assert.ok(placed.length)
    const days = placed.flatMap(item => Array.from({ length: (item.to ?? item.day) - item.day + 1 }, (_, n) => item.day + n))
    assert.equal(new Set(days).size, days.length)
    for (const day of days) {
      assert.ok(day >= 5 && day % BOOK.goals.everyDays !== 0)
      assert.ok(!CALENDAR.some(item => day >= item.day && day <= (item.to ?? item.day)))
    }
  }
})

test('a festival raises what it asks for, a lockdown those who cannot leave', () => {
  assert.deepEqual(dayMults(BOOK, 8, new Set(), 'c'), [{ label: '花朝', mult: FESTIVAL_MULT }])
  assert.deepEqual(dayMults(BOOK, 19, new Set(['雅集']), 'c'), [])
  assert.deepEqual(dayMults(BOOK, 19, new Set(['佳酿']), 'c'), [{ label: '端午', mult: FESTIVAL_MULT }])
  const shut = Array.from({ length: 20 }, (_, i) => `s${i}`).map(seed => [seed, noticesOf(BOOK, seed).find(item => item.kind === 'lockdown')]).find(([, item]) => item)
  assert.deepEqual(dayMults(BOOK, shut[1].to, new Set(), shut[0]), [{ label: '锁城', mult: LOCKDOWN_MULT }])
  assert.equal(dayHas(BOOK, 7, 'peddler', 'c').id, 'fair')
  assert.deepEqual(onDay({}, 3), [])
})

test('the market is there only on its day, the same all day, and remembers what was taken', () => {
  assert.equal(marketOf(board({ day: 5 }), BOOK, 260, 'c'), null)
  const sim = board({ day: 6 })
  const market = marketOf(sim, BOOK, 260, 'c')
  assert.equal(market.kind, 'peddler')
  assert.ok(market.offers.length && market.offers.every(offer => offer.price > 0))
  assert.deepEqual(marketOf({ ...sim, day: 7 }, BOOK, 260, 'c'), market, 'the second day has the same goods')
  noteTrade(sim, market.entry, market.offers[0].id, true)
  assert.equal(marketOf({ ...sim, day: 7 }, BOOK, 260, 'c').offers[0].done, true)
  const sale = marketOf(board({ day: 12 }), BOOK, 260, 'c')
  assert.ok(sale.offers.every(lot => lot.limit > 0 && bidOf(lot, 'low') < bidOf(lot, 'fair') && bidOf(lot, 'fair') < bidOf(lot, 'generous')))
})

test('a day agreed on: from the second stage on, missed when not kept, kept out of the past', () => {
  const sim = board({ day: 3 })
  sim.cast.苏绾 = { ...sim.cast.苏绾, bond: 5 }
  assert.equal(canMeet(sim, BOOK, '苏绾'), false)
  sim.cast.苏绾.bond = 60
  assert.equal(canMeet(sim, BOOK, '苏绾'), true)
  assert.equal(canMeet(sim, BOOK, '没这个人'), false)
  addAgenda(sim, { kind: 'date', who: '苏绾', day: 4, by: 'you' })
  addAgenda(sim, { kind: 'note', text: '备酒', day: 5 })
  assert.equal(dateWith(sim, '苏绾').day, 4)
  assert.deepEqual(closeAgenda(sim), [])
  sim.day = 4
  assert.deepEqual(closeAgenda(sim), ['苏绾'])
  assert.deepEqual(sim.agenda.map(item => item.text), ['备酒'])
  let asked = 0
  for (let day = 1; day < 120; day++) {
    const one = board({ day })
    one.cast.苏绾 = { ...one.cast.苏绾, bond: 90 }
    if (!askForDay(one, BOOK, 'c')) continue
    asked++
    assert.ok(dateWith(one, '苏绾').day > day && dateWith(one, '苏绾').day <= day + DATE_AHEAD)
  }
  assert.ok(asked > 3 && asked < 40, `${asked}`)
})

test('the list is in order, with 考核 and what the card writes; a notice only once it is posted; hidden threads stay hidden', () => {
  const [seed, notice] = Array.from({ length: 20 }, (_, i) => `n${i}`).map(one => [one, noticesOf(BOOK, one)[0]]).find(([, one]) => one.day <= 12)
  const at = day => agendaOf(board({ day }), BOOK, { seedBase: seed })
  assert.ok(!at(notice.posted - 1).some(item => item.id === notice.id))
  assert.ok(at(notice.posted).some(item => item.id === notice.id))
  const list = at(1)
  assert.deepEqual(list.map(item => item.day), list.map(item => item.day).sort((a, b) => a - b))
  assert.ok(list.some(item => item.kind === 'goal' && item.day === BOOK.goals.everyDays))
  assert.ok(list.some(item => item.name === '花朝'))
  const threads = agendaOf(board({ day: 1, scheduled: [{ id: 'x', day: 3, hint: '有人要回来' }, { id: 'y', day: 4, quiet: true }] }), BOOK, { seedBase: seed }).filter(item => item.kind === 'follow')
  assert.deepEqual(threads.map(item => item.hint), ['有人要回来'])
  assert.deepEqual(agendaOf(null, BOOK), [])
})

// ─── in the engine, and as the model is told ──────────────────────────────

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 5000, cast: [{ name: '苏绾', initialBond: 60 }, { name: '白缨', initialBond: 5 }],
  calendar: [{ id: 'feast', name: '花朝', kind: 'festival', day: 2 }, { id: 'sale', name: '公拍', kind: 'auction', day: 3 }, { id: 'fair', name: '云游商人', kind: 'peddler', day: 4 }],
  notices: [{ id: 'levy', name: '征粮', kind: 'notice', event: 'levy' }],
  events: [{ id: 'levy', title: '县里来征粮', options: [{ label: '交', win: [{ id: 'fame', size: 'small' }] }, { label: '不交', win: [] }] }],
}
const LIVE = cleanSimBook(RAW)
const start = (day = 1) => ({ ...simStateOf(LIVE, null, null, { seedBase: 'e' }), day, ap: 5 })
const run = (sim, ops, more = {}) => applySimOps(sim, LIVE, ops, { seedBase: 'e', ...more })

test('the book keeps its days, notices and birthdays, cleaned once and for all', () => {
  assert.deepEqual(cleanSimBook(LIVE), LIVE)
  assert.equal(LIVE.calendar.length, 3)
  assert.equal(cleanSimBook({ level: 'on' }).calendar, undefined)
})

test('a day agreed on: once with each, within a fortnight, moved only beforehand; kept it doubles on a festival, missed it costs', () => {
  const made = run(start(), [{ op: 'agree', who: '苏绾', day: 2 }, { op: 'agree', who: '苏绾', day: 3 }, { op: 'agree', who: '白缨', day: 3 }, { op: 'agree', who: '苏绾', day: 40 }])
  assert.deepEqual([made.done.length, made.dropped.length], [1, 3])
  const moved = run(made.sim, [{ op: 'postpone', who: '苏绾', day: 4 }, { op: 'postpone', who: '苏绾', day: 2 }]).sim
  const feast = { ...moved, day: 2 }
  assert.equal(run(feast, [{ op: 'postpone', who: '苏绾', day: 5 }]).dropped.length, 1, 'not on the day itself')
  const met = run(feast, [{ op: 'meet', who: '苏绾' }, { op: 'meet', who: '苏绾' }])
  assert.equal(met.sim.cast.苏绾.bond, 72)
  assert.equal(met.sim.ap, 4)
  assert.equal(met.dropped.length, 1)
  const stood = run(feast, [{ op: 'open_day' }]).sim
  assert.deepEqual(stood.lastReport.missed, ['苏绾'])
  assert.equal(stood.cast.苏绾.bond, 55)
  assert.equal(run(met.sim, [{ op: 'open_day' }]).sim.lastReport.missed, undefined)
})

test('an auction is sealed until the turn is sent; a price too low buys nothing and costs nothing; goods are had once', () => {
  const lot = marketOf(start(3), LIVE, eventMoneyBase(LIVE, 3), 'e').offers[0]
  const sealed = run(start(3), [{ op: 'trade', offer: lot.id, stance: 'generous' }], { reveal: false }).sim
  assert.equal(sealed.funds, 5000 - bidOf(lot, 'generous'))
  assert.equal(sealed.stock.length, start(3).stock.length, 'the page is not told')
  for (const stance of ['low', 'fair', 'generous']) {
    const price = bidOf(lot, stance), won = price >= lot.limit, after = run(start(3), [{ op: 'trade', offer: lot.id, stance }, { op: 'trade', offer: lot.id, stance }])
    assert.equal(after.sim.funds, won ? 5000 - price : 5000)
    assert.equal(after.sim.stock.some(item => item.itemId === lot.itemId && item.star === 4), won)
    assert.equal(after.dropped.length, 1)
    const closed = run(after.sim, [{ op: 'open_day' }]).sim
    assert.equal(closed.lastReport.bids[0].won, won)
    assert.equal(closed.lastReport.bids.length, 1)
  }
  const goods = marketOf(start(4), LIVE, eventMoneyBase(LIVE, 4), 'e').offers[0]
  const had = run(start(4), [{ op: 'trade', offer: goods.id }])
  assert.equal(had.sim.funds, 5000 - goods.price)
  assert.equal(run({ ...start(4), funds: 0 }, [{ op: 'trade', offer: goods.id }]).dropped.length, 1)
})

test('a festival is in the day\'s sum, as the page reckons it; a notice\'s event comes on its day and no other', () => {
  const plain = { ...LIVE, calendar: undefined }
  const sum = book => applySimOps(start(2), book, [{ op: 'open_day' }], { seedBase: 'e' }).sim.lastReport
  assert.equal(sum(LIVE).steps.at(-1).label, '花朝')
  assert.equal(estimateDailyRevenue(start(2), LIVE, { seedBase: 'e' }).earned, sum(LIVE).earned)
  assert.ok(sum(LIVE).earned > sum(plain).earned)
  let sim = start(), seen = []
  for (let i = 0; i < 40; i++) {
    sim = run(sim, [{ op: 'open_day' }]).sim
    if (sim.pending?.id === 'levy') seen.push(sim.day)
  }
  assert.deepEqual(seen, noticesOf(LIVE, 'e').map(item => item.day).filter(day => day <= 41))
})

test('the gates shut: no one new comes, and those who were in stay', () => {
  const book = cleanSimBook({ ...RAW, calendar: [], events: [], notices: [{ name: '锁城', kind: 'lockdown', days: 2 }], factions: [{ name: '镖局', members: ['秦三娘', '赵四', '钱五'] }] })
  const shut = noticesOf(book, 'e')[0]
  const before = { ...simStateOf(book, null, null, { seedBase: 'e' }), day: shut.day - 1, guests: [{ name: '赵四', faction: '镖局' }] }
  const inside = applySimOps(before, book, [{ op: 'open_day' }], { seedBase: 'e' }).sim
  assert.deepEqual([inside.guests, inside.visitors], [before.guests, []])
})

test('the model is told today and three days on, never the player\'s notes; a day the story agrees on goes on the calendar', () => {
  const sim = run(start(), [{ op: 'agree', who: '苏绾', day: 2 }, { op: 'note', day: 2, text: '备酒' }]).sim
  const told = simPrompt({ book: LIVE, before: sim, after: sim, ops: [], notes: [], seedBase: 'e' })
  assert.match(told, /日程：明天：花朝、掌柜和苏绾有约；后天：公拍；第 4 天：云游商人。/)
  assert.match(told, /【约定\|名字\|第N天】/)
  assert.doesNotMatch(told, /备酒/)
  const dates = text => settleSimReply(start(5), LIVE, text).agenda.map(({ who, day, by }) => ({ who, day, by }))
  assert.deepEqual(dates('好。【约定|苏绾|第8天】'), [{ who: '苏绾', day: 8, by: 'story' }])
  assert.deepEqual(dates('好。【约定|苏绾|3天后】'), [{ who: '苏绾', day: 8, by: 'story' }])
  for (const text of ['【约定|白缨|第8天】', '【约定|没这人|第8天】', '【约定|苏绾|第5天】', '【约定|苏绾|第60天】', '【约定|苏绾】']) assert.deepEqual(dates(text), [], text)
  assert.equal(withoutSimMarks('好。【约定|苏绾|第8天】'), '好。')
})

test('a gift on someone\'s birthday counts double', () => {
  const book = { ...LIVE, birthdays: { 苏绾: 3 } }
  const gain = day => {
    const sim = { ...start(day), stock: [{ itemId: 'x', name: '茶', star: 1, price: 10, tags: ['茶'], count: 1 }] }
    return applySimOps(sim, book, [{ op: 'gift', who: '苏绾', itemId: 'x' }], { seedBase: 'e' }).sim.cast.苏绾.bond - 60
  }
  assert.ok(gain(2) > 0)
  assert.equal(gain(3), gain(2) * 2)
})
