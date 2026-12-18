// 暗账、床位、让伙计离开 (docs/2026-12-15_模拟经营重设计 第 13、19.3 节).
import assert from 'node:assert/strict'
import test from 'node:test'
import { OPTIONAL_PARTS, cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, estimateDailyRevenue, eventMoneyBase, forecastOf, resolveSimBook, simStateOf, startSimState } from '../web/shared/sim/engine.js'
import { agendaOf } from '../web/shared/sim/calendar.js'
import { canWork, crewOf, goneFrom, inCrew } from '../web/shared/sim/crew.js'
import { endingFits } from '../web/shared/sim/endings.js'
import { chooseSimEvent, cleanSimEvents, drawSimEvent, ignoreSimEvent, unmet } from '../web/shared/sim/events.js'
import { COOLS_TO, HEAT_AT, HELD, SHADOW_EVENTS, closeShadow, comingFor, coolingOf, holdOne, jobPay, jobTerms, lodgerOffer, moveHeat, openShadow, ransomOf, runTerms, shutOn, shadowOf, shadowOpen, shareOf } from '../web/shared/sim/shadow.js'
import { BEDS, BEDS_MORE, bedsLeft, bedsOf, takeOn, waitFor } from '../web/shared/sim/staff.js'
import { simTurn, simPrompt } from '../server/sim.mjs'

const RAW = {
  level: 'on', archetype: 'estate', baseAp: 5, startFunds: 50000, length: 56,
  slots: [
    { id: 'hall', name: '大堂', kind: 'service', baseIncome: 100 }, { id: 'rooms', name: '客房', kind: 'service', baseIncome: 60 },
    { id: 'drawer', name: '暗格', kind: 'intel', unlocked: false, unlockCost: 100 }, { id: 'kitchen', name: '后厨', kind: 'craft' },
  ],
  catalog: [{ id: 'rice', name: '米', kind: 'crop', tier: 'normal', days: 1, tags: ['粮'] }, { id: 'noodle', name: '面', kind: 'product', from: 'rice', tier: 'normal', days: 1, tags: ['菜'] }],
  cast: [{ name: '阿白', stats: { arms: 16, wits: 18 }, initialBond: 60 }, { name: '阿青', initialBond: 40 }],
  recruits: [{ names: ['甲一', '甲二', '甲三', '甲四', '甲五', '甲六', '甲七', '甲八'], star: 1 }, { name: '乙一', star: 3 }],
  recruit: { start: 10 },
  factions: [{ name: '官府', members: ['捕头'], rivals: ['船帮'] }, { name: '船帮', members: ['船老大'] }],
  debt: { name: '赎店', total: 10000, due: 49 },
  endings: [{ id: 'taken', name: '押走', kind: 'bad', when: { caught: 2 } }, { id: 'king', name: '暗王', kind: 'hidden', when: { did: { runs: 2, jobs: 1 }, heatBelow: 30 } }, { id: 'plainly', name: '平常', kind: 'venue' }],
  events: [
    { id: 'guest-2', title: '住客的事', kind: 'story', when: { chained: true }, options: [{ label: '留', win: [{ id: 'heat', size: 'large' }] }, { label: '送', win: [{ id: 'heat', size: 'small', minus: true }] }] },
    { id: 'third', title: '熟客', kind: 'story', when: { did: { salt: 2 }, forced: true }, options: [{ label: '好', win: [] }, { label: '不', win: [] }] },
  ],
  beds: 'rooms',
  ventures: {
    name: '暗账', heat: '风声', place: 'drawer', law: '官府',
    goods: [{ id: 'salt', name: '私盐', grade: 1, rep: [{ faction: '船帮', size: 'small' }, { faction: '官府', size: 'medium', minus: true }] }, { id: 'leaf', name: '草叶', grade: 9, rep: [] }],
    jobs: [{ id: 'barn', name: '粮仓', take: 'store', item: '米', stats: ['arms', 'wits', 'host'], rep: [{ faction: '官府', size: 'large', minus: true }], intel: ['换班', '狗洞'] }, { id: 'pawn', name: '当铺', take: 'debt', stats: ['wits'] }, { id: 'odd', name: '怪地方', take: 'gold' }],
    lodgers: [{ id: 'boy', name: '少年', event: 'guest-2' }, { id: 'nobody', name: '没有事的人', event: 'missing' }],
    minds: [{ who: '阿青', on: 'salt', size: 'medium', minus: true }, { who: '阿白', on: 'jobs', helps: true }, { who: '阿白', on: 'nothing', size: 'small' }],
  },
}
const book = resolveSimBook(RAW)
const base = sim => eventMoneyBase(book, sim.day)
const start = () => applySimOps(startSimState(book), book, [{ op: 'unlock_slot', slotId: 'drawer' }]).sim
const play = (sim, ops, seedBase = 's') => applySimOps(sim, book, ops, { seedBase })
const close = { op: 'open_day' }
/** A seed whose load (or job) comes out as wanted. */
const seedWhere = fits => {
  for (let n = 0; n < 400; n++) if (fits(`s${n}`)) return `s${n}`
  throw new Error('no such seed')
}

test('what a card writes of it is kept within bounds, and a card that writes none has none', () => {
  const { ventures, beds } = cleanSimBook(RAW)
  assert.equal(ventures.goods[1].grade, 4)
  assert.deepEqual(ventures.jobs[0].stats, ['arms', 'wits'])
  assert.equal(ventures.jobs[2].take, 'coin')
  assert.deepEqual(ventures.lodgers.map(one => one.id), ['boy'], 'a guest whose event is not there is not either')
  assert.deepEqual(ventures.minds.map(one => one.on), ['salt', 'jobs'])
  assert.equal(beds, 'rooms')
  const { ventures: _, ...honest } = RAW
  assert.equal(cleanSimBook(honest).ventures, undefined)
  assert.equal(resolveSimBook(honest).events.some(event => event.shadow || event.builtin === 'visit'), false)
  assert.deepEqual(cleanSimBook(cleanSimBook(RAW)).ventures, ventures, 'cleaned again it is the same')
})

test('it opens with its place, and nothing can be done before', () => {
  const shut = startSimState(book)
  assert.equal(shadowOpen(shut, book), false)
  assert.equal(play(shut, [{ op: 'run', id: 'salt', who: '阿白' }]).dropped.length, 1)
  assert.equal(shadowOpen(start(), book), true)
})

test('夹带: the money goes out, whoever takes it is away from every post, and comes home on the day with more', () => {
  const sim = start()
  const terms = runTerms(sim, book, 'salt', '阿白', base(sim))
  const sent = play(sim, [{ op: 'assign', slotId: 'hall', who: '阿白' }, { op: 'run', id: 'salt', who: '阿白' }]).sim
  assert.equal(sent.funds, sim.funds - terms.cost)
  assert.equal(sent.ap, sim.ap - 1)
  assert.equal(goneFrom(sent, '阿白'), 'run')
  assert.equal(canWork(sent, book, '阿白'), false)
  assert.equal(sent.slots.find(slot => slot.id === 'hall').staff, '')
  assert.equal(agendaOf(sent, book).find(item => item.kind === 'run').day, sim.day + terms.days)
  for (const op of [{ op: 'talk_cast', who: '阿白' }, { op: 'dismiss', who: '阿白' }, { op: 'assign', slotId: 'hall', who: '阿白' }, { op: 'run', id: 'leaf', who: '阿白' }]) assert.equal(play(sent, [op]).dropped.length, 1, op.op)
  const home = seed => { let now = sent; for (let i = 0; i < terms.days; i++) now = play(now, [close], seed).sim; return now }
  const told = seed => home(seed).lastReport.shadow?.find(one => one.kind === 'run')
  const good = home(seedWhere(seed => told(seed).ok))
  const report = good.lastReport.shadow.find(one => one.kind === 'run')
  assert.equal(report.money, terms.pay)
  assert.equal(goneFrom(good, '阿白'), '')
  assert.equal(shadowOf(good).done.salt, 1)
  assert.equal(shadowOf(good).done.runs, 1)
  assert.deepEqual(report.bonds, [{ who: '阿青', amount: -5 }])
  assert.ok(report.rep.some(side => side.name === '官府' && side.amount < 0))
  // Stopped, there is no money in it; the one who carried it gets away, or is held.
  const bad = seedWhere(seed => !told(seed).ok && told(seed).held)
  assert.equal(goneFrom(home(bad), '阿白'), 'held')
  assert.equal(told(bad).money, undefined)
  assert.deepEqual(home(bad), home(bad), 'the same chat comes to the same')
})

test('the same load again and again sells for less, until it is left alone a week', () => {
  const sim = { ...start(), shadow: { ...shadowOf(null), glut: { salt: { n: 3, day: 1 } } } }
  const fresh = runTerms(start(), book, 'salt', '阿青', 1000).pay
  assert.ok(runTerms(sim, book, 'salt', '阿青', 1000).pay < fresh)
  assert.equal(runTerms({ ...sim, day: 9 }, book, 'salt', '阿青', 1000).pay, fresh)
})

test('动手: looked at first it is likelier; what it comes to is known only as the day closes', () => {
  const sim = start()
  const job = book.ventures.jobs[0]
  const before = jobTerms(sim, book, job, ['阿白']).chance
  const seen = play(sim, [{ op: 'scout', id: 'barn' }, { op: 'scout', id: 'barn' }])
  assert.equal(seen.dropped.length, 1, 'once a day')
  assert.match(seen.notes[0], /换班/)
  assert.equal(jobTerms(seen.sim, book, job, ['阿白']).chance, before + 8)
  assert.ok(jobTerms(sim, book, job, ['阿白', '阿青']).chance > before)
  const set = play(sim, [{ op: 'job', id: 'barn', crew: ['阿白', '阿青'] }])
  assert.equal(set.sim.funds, sim.funds, 'nothing has come of it yet')
  assert.equal(play(set.sim, [{ op: 'job', id: 'pawn', crew: ['阿青'] }]).dropped.length, 1, 'one a night')
  const night = seed => play(set.sim, [close], seed).sim
  const told = seed => night(seed).lastReport.shadow.find(one => one.kind === 'job')
  const won = night(seedWhere(seed => told(seed).tier === 'win'))
  assert.equal(won.lastReport.shadow[0].money, jobPay(set.sim, job, base(sim)))
  assert.equal(won.stock.find(item => item.name === '米').count, 6)
  assert.equal(play(won, [{ op: 'job', id: 'barn', crew: ['阿青'] }]).dropped.length, 1, 'not the same place again so soon')
  const lost = night(seedWhere(seed => told(seed).tier === 'fail'))
  const { held } = lost.lastReport.shadow[0]
  assert.equal(goneFrom(lost, held), 'held')
  assert.ok(shadowOf(lost).heat > shadowOf(won).heat)
})

test('a job at the pawnshop takes something off what is owed', () => {
  const set = play(start(), [{ op: 'job', id: 'pawn', crew: ['阿白'] }]).sim
  const seed = seedWhere(one => play(set, [close], one).sim.lastReport.shadow[0].tier === 'win')
  assert.equal(play(set, [close], seed).sim.debt, 9000)
})

test('被扣的人: bought back, spoken for, or fetched; left there, they find their own way and think less of the keeper', () => {
  const sim = start()
  holdOne(sim, book, '阿白')
  const cost = ransomOf(sim, '阿白', base(sim))
  assert.equal(cost, Math.round(shareOf(sim, base(sim)) * HELD.share))
  assert.ok(ransomOf({ ...sim, day: sim.day + 3 }, '阿白', base(sim)) > cost)
  const paid = play(sim, [{ op: 'ransom', who: '阿白' }]).sim
  assert.equal(paid.funds, sim.funds - cost)
  assert.equal(canWork(paid, book, '阿白'), true)
  assert.equal(play(sim, [{ op: 'plead', who: '阿白', side: '船帮' }]).dropped.length, 1, 'nobody thinks that well of the house')
  const asked = play({ ...sim, rep: { 官府: 0, 船帮: 50 } }, [{ op: 'plead', who: '阿白', side: '船帮' }]).sim
  assert.deepEqual([asked.rep.船帮, asked.rep.官府], [30, 0])
  assert.equal(goneFrom(asked, '阿白'), '')
  const out = play(sim, [{ op: 'rescue', who: '阿白', crew: ['阿青'] }]).sim
  const seed = seedWhere(one => play(out, [close], one).sim.lastReport.shadow[0].tier === 'win')
  assert.equal(goneFrom(play(out, [close], seed).sim, '阿白'), '')
  const late = { ...structuredClone(sim), day: sim.day + HELD.days }
  assert.deepEqual(openShadow(late, book)[0], { kind: 'back', who: '阿白' })
  assert.ok(late.cast.阿白.bond < 60 && late.cast.阿白.bond > 0)
  // One who came to work and never grew close does not come back.
  const hired = start()
  takeOn(hired, book, '甲一', 'draw')
  holdOne(hired, book, '甲一')
  hired.day += HELD.days
  assert.deepEqual(openShadow(hired, book)[0], { kind: 'left', who: '甲一' })
  assert.equal(inCrew(hired, book, '甲一'), false)
})

test('someone held and dear is visited once; nobody else is in that event\'s way', () => {
  const sim = start()
  sim.cast.阿白.bond = 80
  holdOne(sim, book, '阿白')
  const { event } = drawSimEvent(sim, book)
  assert.equal(event.builtin, 'visit')
  assert.equal(event.who, '阿白')
  holdOne(sim, book, '阿青')
  const log = { ...sim, eventLog: { [event.id]: { count: 1, last: sim.day } } }
  assert.notEqual(drawSimEvent(log, book).event?.builtin, 'visit')
})

test('风声 falls by the day, faster when things are quiet; high enough, it brings someone, and hushed in time it does not', () => {
  const sim = start()
  moveHeat(sim, 60)
  const quiet = coolingOf(sim, book).reduce((sum, one) => sum + one.by, 0)
  assert.equal(quiet, 4)
  assert.equal(coolingOf({ ...sim, shadow: { ...sim.shadow, last: sim.day } }, book).reduce((sum, one) => sum + one.by, 0), 2)
  closeShadow(sim, book)
  assert.equal(shadowOf(sim).heat, 56)
  sim.day += 1
  const [due] = openShadow(sim, book)
  assert.equal(due.what, 'search')
  assert.deepEqual(comingFor(sim), { what: 'search', day: due.day })
  assert.ok(agendaOf(sim, book).some(item => item.shadow === 'search'))
  // Worse is worse: the raid takes the search's place.
  const worse = structuredClone(sim)
  moveHeat(worse, 20)
  openShadow(worse, book)
  assert.equal(comingFor(worse).what, 'raid')
  moveHeat(sim, -30)
  assert.deepEqual(openShadow(sim, book), [{ kind: 'calm' }])
  assert.equal(comingFor(sim), null)
})

test('what heat brings cools it, whatever was chosen; taken away twice, it is over', () => {
  const sim = { ...start(), pending: { id: SHADOW_EVENTS.seize, day: 1 } }
  moveHeat(sim, 95)
  const event = book.events.find(one => one.id === SHADOW_EVENTS.seize)
  assert.deepEqual(unmet(sim, book, event.options[2].when), [{ id: 'sworn' }])
  const result = ignoreSimEvent(sim, book, { moneyBase: base(sim) })
  assert.ok(result.effects.some(effect => effect.id === 'caught'))
  assert.equal(shadowOf(sim).heat, COOLS_TO)
  assert.ok(sim.slots.filter(slot => slot.unlocked).every(slot => slot.damaged === 2))
  assert.equal(endingFits(sim, book, { caught: 2 }), false)
  sim.pending = { id: SHADOW_EVENTS.seize, day: 1 }
  ignoreSimEvent(sim, book)
  assert.equal(endingFits(sim, book, { caught: 2 }), true)
  // A favour is between the house and the one side asked.
  const friend = { ...start(), rep: { 官府: 0, 船帮: 50 }, pending: { id: SHADOW_EVENTS.seize, day: 1 } }
  const asked = chooseSimEvent(friend, book, { eventId: SHADOW_EVENTS.seize, option: 2 })
  assert.equal(asked.result.effects[0].amount, -20)
  assert.equal(friend.rep.官府, 0)
})

test('events and endings can ask how often, and how quietly', () => {
  const { events } = cleanSimEvents([{ id: 'x', title: '甲', when: { did: { salt: 3 }, heat: 40 }, options: [{ label: '一', win: [{ id: 'heat', size: 'large' }, { id: 'caught' }, { id: 'favour' }, { id: 'shut' }] }, { label: '二' }] }])
  assert.deepEqual(events[0].when, { did: { salt: 3 }, heat: 40 })
  assert.deepEqual(events[0].options[0].win, [{ id: 'heat', size: 'large' }], 'what only the rules may do, a card cannot')
  const sim = { ...start(), shadow: { ...shadowOf(null), done: { salt: 2, runs: 2, jobs: 1 }, heat: 20 } }
  assert.equal(drawSimEvent(sim, book).event.id, 'third')
  assert.equal(endingFits(sim, book, book.endings[1].when), true)
  assert.equal(endingFits({ ...sim, shadow: { ...sim.shadow, heat: 31 } }, book, book.endings[1].when), false)
})

test('a guest who leaves no name pays by the night until who they are comes out', () => {
  const low = start()
  assert.equal(lodgerOffer(low, book), null)
  low.slots.find(slot => slot.id === 'drawer').level = 2
  assert.equal(lodgerOffer(low, book).id, 'boy')
  const housed = play(low, [{ op: 'lodge', id: 'boy' }]).sim
  assert.equal(lodgerOffer(housed, book), null)
  let now = play(housed, [close]).sim
  assert.ok(now.lastReport.shadow.some(one => one.kind === 'lodger' && one.money > 0))
  for (let i = 0; i < 3; i++) now = play(now, [close]).sim
  assert.equal(now.pending?.id, 'guest-2')
  now = play(now, [{ op: 'choose', eventId: 'guest-2', option: 1 }, close]).sim
  assert.equal(shadowOf(now).lodger, undefined)
  const gone = play(housed, [{ op: 'unlodge' }]).sim
  assert.equal(gone.scheduled.some(item => item.id === 'guest-2'), false)
})

test('床位: as many as the rooms hold; whoever is one too many waits and moves in when there is room', () => {
  const sim = start()
  assert.equal(bedsOf(sim, book), BEDS[0])
  const full = play(sim, [{ op: 'draw', count: 10 }], 'beds')
  const people = Object.keys(full.sim.staff).length
  assert.ok(people <= BEDS[0])
  const crowded = { ...structuredClone(full.sim), tokens: 10 }
  for (const name of ['甲一', '甲二', '甲三', '甲四', '甲五', '甲六', '甲七', '甲八']) takeOn(crowded, book, name, 'draw')
  assert.equal(bedsLeft(crowded, book), 0)
  crowded.waiting = [{ name: '乙一', origin: 'draw' }]
  delete crowded.staff.乙一
  const out = crewOf(crowded, book).find(person => person.name.startsWith('甲')).name
  while (Object.keys(crowded.staff).length > BEDS[0]) delete crowded.staff[Object.keys(crowded.staff).find(name => name !== out && name.startsWith('甲'))]
  while (Object.keys(crowded.staff).length < BEDS[0]) takeOn(crowded, book, ['甲一', '甲二', '甲三', '甲四', '甲五', '甲六', '甲七', '甲八'].find(name => !crowded.staff[name]), 'draw')
  const freed = play(crowded, [{ op: 'dismiss', who: out }])
  assert.ok(freed.sim.staff.乙一)
  assert.equal(freed.sim.waiting, undefined)
  assert.equal(freed.hires.at(-1).name, '乙一')
  const rooms = play(crowded, [{ op: 'upgrade_slot', slotId: 'rooms' }])
  assert.equal(bedsOf(rooms.sim, book), BEDS[1])
  assert.ok(rooms.sim.staff.乙一)
  assert.equal(bedsOf({ ...sim, slots: sim.slots.map(slot => (slot.id === 'rooms' ? { ...slot, level: 3, path: 'busy' } : slot)) }, book), BEDS[2] + BEDS_MORE)
})

test('a board from before there were beds keeps everyone, and a card that says nothing of them has room as it had', () => {
  const old = startSimState(book)
  delete old.bedsHad
  for (let i = 0; i < 12; i++) old.staff[`旧人${i}`] = { origin: 'draw', star: 1, rank: 0, level: 1, exp: 0, stats: { craft: 9, host: 9, arms: 9, wits: 9 }, day: 1 }
  const read = simStateOf(book, old)
  assert.equal(Object.keys(read.staff).length, 14)
  assert.equal(bedsOf(read, book), 14)
  const { beds: _, ...plain } = RAW
  assert.equal(bedsOf(read, resolveSimBook(plain)), 24)
})

test('让 TA 走: one of the card\'s own partners can be let go too, and called back another day as they were', () => {
  const sim = start()
  sim.staff.阿白.level = 5
  const gone = play(sim, [{ op: 'assign', slotId: 'hall', who: '阿白' }, { op: 'dismiss', who: '阿白' }])
  assert.match(gone.notes.at(-1), /离开/)
  assert.equal(inCrew(gone.sim, book, '阿白'), false)
  assert.equal(crewOf(gone.sim, book).some(person => person.name === '阿白'), false)
  assert.equal(gone.sim.bonds.阿白, 50)
  assert.ok(estimateDailyRevenue(gone.sim, book).earned > 0)
  // Read again, and through a day, they are still gone.
  const next = simStateOf(book, play(gone.sim, [close]).sim)
  assert.equal(inCrew(next, book, '阿白'), false)
  assert.equal(next.cast.阿白, undefined)
  assert.equal(play(gone.sim, [{ op: 'recall', who: '阿白' }]).dropped.length, 1, 'not on the very day')
  const back = play(next, [{ op: 'recall', who: '阿白' }]).sim
  assert.equal(back.staff.阿白.level, 5)
  assert.equal(back.cast.阿白.bond, 50)
  assert.equal(back.left, undefined)
  assert.equal(canWork(back, book, '阿白'), true)
})

test('broken books are put right as the board is read', () => {
  const sim = { ...start(), shadow: { heat: 'much', runs: [{ id: 'salt', who: '阿白', day: 3, from: 1, pay: 10, risk: 5, heat: 8 }, { id: 'gone', who: '阿青', day: 3, pay: 1 }, null], held: [{ who: '阿白', day: 1 }, { who: '路人', day: 1 }], done: { salt: 'x', runs: 2 }, glut: 7, caught: -4, lodger: { id: 'nobody' }, tonight: { id: 'barn' } } }
  const { shadow } = simStateOf(book, sim)
  assert.equal(shadow.heat, 0)
  assert.equal(shadow.runs.length, 1)
  assert.deepEqual(shadow.held, [])
  assert.deepEqual(shadow.done, { runs: 2 })
  assert.equal(shadow.lodger, undefined)
  assert.equal(shadow.tonight, undefined)
  assert.equal(play(simStateOf(book, sim), [close]).openedDay, true)
  const { ventures: _, ...honest } = RAW
  assert.equal(simStateOf(resolveSimBook(honest), sim).shadow, undefined)
})

test('the model is told who left with what, what the night came to, and who is away', () => {
  const chat = { id: 'told' }
  const parent = { id: 'p', role: 'assistant', state: {}, sim: start() }
  const turn = simTurn(chat, parent, '', { ops: [{ op: 'run', id: 'salt', who: '阿白' }, { op: 'job', id: 'barn', crew: ['阿青'] }, close] }, { simBook: RAW, path: [parent] })
  const prompt = simPrompt(turn, [])
  assert.match(prompt, /私盐/)
  assert.match(prompt, /粮仓/)
  assert.match(prompt, /暗账/)
  assert.match(prompt, /不在店里的人：.*阿白/)
})

// ─── What a review found (2026-12-16) ───

test('nobody hears beforehand what the night or the road comes to, and the order people are named in changes nothing', () => {
  const sim = start()
  sim.slots.find(slot => slot.id === 'drawer').staff = '阿白'
  for (const name of ['阿白', '阿青']) sim.cast[name].bond = 85
  const plan = crew => play(sim, [{ op: 'job', id: 'barn', crew }]).sim
  for (let n = 0; n < 60; n++) {
    const one = plan(['阿白', '阿青']), other = plan(['阿青', '阿白'])
    assert.deepEqual(play(one, [close], `o${n}`).sim.lastReport.shadow, play(other, [close], `o${n}`).sim.lastReport.shadow)
    assert.ok(!forecastOf(one, book, { seedBase: `o${n}` })?.event?.title?.includes('牢'))
  }
  // The page closes the day before the server has: what is still to be found out stays as it was.
  const seen = applySimOps(plan(['阿白']), book, [close], { seedBase: 'o1', reveal: false }).sim
  assert.ok(shadowOf(seen).tonight)
  assert.equal(seen.lastReport.shadow, undefined)
  const due = { ...start(), shadow: { ...shadowOf(null), runs: [{ id: 'salt', who: '阿白', from: 1, day: 2, pay: 900, risk: 5, heat: 8 }] } }
  assert.equal(shadowOf(applySimOps(due, book, [close], { reveal: false }).sim).runs.length, 1)
})

test('a save with a load by a job\'s name, a night by a load\'s, a run without its heat or someone held tomorrow opens and closes', () => {
  const broken = shadow => simStateOf(book, { ...start(), shadow: { ...shadowOf(null), ...shadow } })
  for (const shadow of [{ runs: [{ id: 'barn', who: '阿白', from: 1, day: 2, pay: 1, risk: 1, heat: 1 }] }, { tonight: { id: 'salt', crew: ['阿白'] } }, { runs: [{ id: 'salt', who: '阿白', from: 1, day: 2, pay: 10, risk: 5 }] }, { held: [{ who: '阿白', day: 10 }] }, { lodger: { id: 'salt', day: 1 } }, { tonight: { rescue: '阿白', crew: ['阿青'] } }]) {
    const sim = broken(shadow)
    assert.deepEqual([sim.shadow.runs.length, sim.shadow.held.length, sim.shadow.tonight, sim.shadow.lodger], [0, 0, undefined, undefined])
    const closed = play(sim, [close]).sim
    assert.ok(Number.isFinite(closed.shadow.heat) && Number.isFinite(closed.funds))
  }
})

test('one of the card\'s own who was let go comes back only as they were', () => {
  const gone = play(start(), [{ op: 'dismiss', who: '阿白' }]).sim
  assert.equal(takeOn(gone, book, '阿白', 'join'), null)
  assert.equal(waitFor(gone, book, '阿白', 'join'), false)
})

test('an edited book without beds or shadow books takes them out of the kept one', () => {
  const kept = cleanSimBook(RAW)
  const { beds: _, ventures: __, debt: ___, ...edited } = kept
  const saved = cleanSimBook({ ...kept, ...Object.fromEntries(OPTIONAL_PARTS.map(key => [key, null])), ...edited })
  assert.deepEqual([saved.beds, saved.ventures, saved.debt], [undefined, undefined, undefined])
  assert.deepEqual(cleanSimBook({ ...kept, ...Object.fromEntries(OPTIONAL_PARTS.map(key => [key, null])), ...kept }), kept, 'what is there stays')
})

test('with no beds written a full house still turns the next into 心得', () => {
  const { beds: _, ventures: __, ...plain } = RAW
  const old = resolveSimBook(plain)
  const sim = startSimState(old)
  for (let i = 0; Object.keys(sim.staff).length < 24; i++) sim.staff[`人${i}`] = { origin: 'draw', star: 1, rank: 0, level: 1, exp: 0, stats: { craft: 9, host: 9, arms: 9, wits: 9 }, day: 1 }
  const drawn = applySimOps(sim, old, [{ op: 'draw', count: 1 }], { seedBase: 'full' })
  assert.equal(drawn.hires[0].kind, 'insight')
  assert.equal(drawn.sim.waiting, undefined)
})

test('shut is shut: nothing sells for two days, whatever is in the store or opened meanwhile', () => {
  const sim = { ...start(), pending: { id: SHADOW_EVENTS.seize, day: 1 }, stock: [{ itemId: 'noodle', name: '面', star: 2, price: 200, tags: ['菜'], traitMult: 1, count: 5 }] }
  let now = play(sim, [close]).sim
  for (const day of [1, 2]) {
    assert.equal(now.lastReport.day, day)
    assert.equal(now.lastReport.earned, 0)
    assert.equal(shutOn(now), day === 1)
    if (day === 1) {
      assert.equal(estimateDailyRevenue(now, book).earned, 0)
      now = play(now, [close]).sim
    }
  }
  assert.ok(play(now, [close]).sim.lastReport.earned > 0)
})

test('bought back, nobody is visited in jail, and nobody goes to fetch them; a plan can be dropped', () => {
  const sim = start()
  sim.cast.阿白.bond = 80
  holdOne(sim, book, '阿白')
  sim.pending = { id: drawSimEvent(sim, book).event.id, day: sim.day }
  const set = play(sim, [{ op: 'rescue', who: '阿白', crew: ['阿青'] }]).sim
  assert.equal(play(set, [{ op: 'dismiss', who: '阿青' }]).dropped.length, 1, 'someone going out tonight is not let go')
  const free = play(set, [{ op: 'ransom', who: '阿白' }]).sim
  assert.equal(free.pending, null)
  assert.equal(shadowOf(free).tonight, undefined)
  assert.equal(free.ap, sim.ap)
  const dropped = play(set, [{ op: 'unplan' }]).sim
  assert.deepEqual([shadowOf(dropped).tonight, dropped.ap], [undefined, sim.ap])
})

test('the rules\' own events are theirs, and two people of one long name are still two', () => {
  const name = '很长很长的名字很长很长的名字很长很'
  const named = resolveSimBook({ ...RAW, cast: [{ name: `${name}甲` }, { name: `${name}乙` }], events: [...RAW.events, { id: 'shadow-seize', title: '冒名', options: [{ label: '一' }, { label: '二' }] }] })
  assert.equal(named.events.filter(event => event.id === 'shadow-seize').length, 1)
  assert.equal(named.events.find(event => event.id === 'shadow-seize').builtin, 'shadow-seize')
  const visits = named.events.filter(event => event.builtin === 'visit')
  assert.equal(new Set(visits.map(event => event.id)).size, visits.length)
})

test('going on after an ending, whoever was due home is home', () => {
  const sim = { ...start(), day: 56, shadow: { ...shadowOf(null), runs: [{ id: 'salt', who: '阿白', from: 54, day: 57, pay: 900, risk: 0, heat: 8 }] } }
  const ended = play(sim, [close]).sim
  assert.ok(ended.ending)
  assert.equal(shadowOf(ended).runs.length, 1)
  const on = play(ended, [{ op: 'continue' }])
  assert.equal(goneFrom(on.sim, '阿白'), '')
  assert.ok(on.notes.some(note => note.includes('阿白')))
  assert.equal(on.sim.funds, ended.funds + 900)
})

test('rooms opened at a high level let in those who wait', () => {
  const wide = resolveSimBook({ ...RAW, slots: RAW.slots.map(slot => (slot.id === 'rooms' ? { ...slot, unlocked: false, unlockCost: 100, level: 3 } : slot)) })
  const sim = startSimState(wide)
  for (const name of ['甲一', '甲二', '甲三', '甲四', '甲五', '甲六']) takeOn(sim, wide, name, 'draw')
  assert.equal(waitFor(sim, wide, '乙一', 'join'), true)
  assert.ok(applySimOps(sim, wide, [{ op: 'unlock_slot', slotId: 'rooms' }]).sim.staff.乙一)
})
