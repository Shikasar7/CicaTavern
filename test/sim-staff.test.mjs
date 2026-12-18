// 伙计 (docs/2026-12-15_模拟经营重设计 第 3 节, web/shared/sim/staff.js, crew.js): whom a card lets the venue take on, the
// odds and what is sure in drawing them, the same people for the same chat and day, growing (level, 突破, 心得, a second
// 特长), the posts and what each is worth, 护院 and 打探, 入伙, letting go, and boards from before there was any of it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { settledSim, simPrompt, simTurn } from '../server/sim.mjs'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { canWork, crewOf, dieOf, guardLeaves, hostMult, personOf, statOf } from '../web/shared/sim/crew.js'
import { collectSimBonuses } from '../web/shared/sim/effects.js'
import { applySimOps, estimateDailyRevenue, forecastOf, resolveSimBook, simStateOf, simStateWrites } from '../web/shared/sim/engine.js'
import { drawSimEvent } from '../web/shared/sim/events.js'
import { drawGuests } from '../web/shared/sim/factions.js'
import { sureAt, bornStats, cleanRecruits, drawOdds, drawPeople, expToNext, gainExp, joinEvents, learnChoices, levelCapOf, starRates, takeOn, tokenRewards } from '../web/shared/sim/staff.js'
const SURE_AT = sureAt(null)

const SLOTS = [
  { id: 'hall', name: '大堂', kind: 'service', baseIncome: 100 },
  { id: 'kitchen', name: '后厨', kind: 'craft' },
  { id: 'cellar', name: '酒窖', kind: 'grow' },
  { id: 'stable', name: '马厩', kind: 'guard' },
  { id: 'drawer', name: '暗格', kind: 'intel' },
  { id: 'yard', name: '练功院', kind: 'train' },
]
const POOL = [
  { name: '剑客甲', star: 4, lean: 'arms' },
  { name: '铁匠女', star: 4, lean: 'craft', role: '修东西的', trait: { name: '巧手', effect: { id: 'quality_up', size: 'large' } } },
  { name: '秦三娘', star: 3, lean: 'arms', role: '押货的', canJoin: true, note: '酒量比店里的酒缸大。', trait: { name: '干了这碗', effect: { id: 'mult_tag', size: 'medium', tag: '佳酿' } } },
  { name: '说书人', star: 3, lean: 'host', season: 'winter' },
  { names: ['阿苓', '老周'], star: 2, lean: 'craft', role: '杂役' },
  { names: ['小满', '阿福', '二牛'], star: 1, lean: 'host', role: '跑堂' },
]
const RAW = {
  level: 'on', archetype: 'estate', slots: SLOTS, cast: [{ name: '苏绾', stats: { host: 20 } }], recruits: POOL, recruit: { token: '江湖帖', start: 10 },
  factions: [{ id: 'biaoju', name: '四海镖局', members: ['秦三娘'], likes: ['佳酿'] }, { id: 'jian', name: '天剑山庄', members: ['剑客甲'] }],
}
const BOOK = cleanSimBook(RAW)
const board = (seedBase = 'chat-s', book = BOOK, vars = null) => simStateOf(book, null, vars, { seedBase })
const play = (sim, ops, seedBase = 'chat-s', book = BOOK) => applySimOps(sim, book, ops, { seedBase })

test('the pool as a card writes it: people by name or by a list of names, a 特長 held to what their star may have, stars held to their numbers', () => {
  assert.deepEqual(BOOK.recruits.map(person => person.name), ['剑客甲', '铁匠女', '秦三娘', '说书人', '阿苓', '老周', '小满', '阿福', '二牛'])
  assert.deepEqual(cleanSimBook(BOOK), BOOK, 'cleaned twice is cleaned once')
  assert.deepEqual(BOOK.recruit, { token: '江湖帖', start: 10 })
  // A 特长 of three points on a one-star: more than they may have, so what their lean gives instead.
  const [over] = cleanRecruits([{ name: '甲', star: 1, lean: 'craft', trait: { name: '神技', effect: { id: 'quality_up', size: 'large' } } }])
  assert.deepEqual(over.trait, { name: '手艺扎实', effect: { id: 'quality_up', size: 'small' } })
  assert.equal(cleanRecruits(Array.from({ length: 9 }, (_, i) => ({ name: `四星${i}`, star: 4 }))).length, 6)
  assert.equal(cleanRecruits(Array.from({ length: 20 }, (_, i) => ({ name: `三星${i}`, star: 3 }))).length, 12)
  // A card that lets no one in has none of it.
  const plain = cleanSimBook({ level: 'on', cast: [{ name: '苏绾' }] })
  assert.equal('recruits' in plain || 'recruit' in plain, false)
  assert.equal(simStateOf(plain, null, null).tokens, 0)
  assert.equal(play(board('x', plain), [{ op: 'draw' }, { op: 'buy_token' }], 'x', plain).dropped.length, 2)
})

test('what someone starts with adds up to their star, most of it where they lean', () => {
  for (const [star, total] of [[1, 22], [2, 28], [3, 34], [4, 40]]) {
    const stats = bornStats('某人', star, 'arms', 'b')
    assert.equal(Object.values(stats).reduce((sum, n) => sum + n, 0), total)
    assert.ok(Object.entries(stats).every(([id, n]) => id === 'arms' || n < stats.arms), JSON.stringify(stats))
  }
})

test('the odds: 55/30/12/3, likelier after forty without a four-star, sure at fifty', () => {
  assert.deepEqual(starRates(0), [55, 30, 12, 3])
  assert.deepEqual(starRates(39), [55, 30, 12, 3])
  assert.equal(starRates(40)[3], 9)
  assert.equal(starRates(SURE_AT - 1)[3], 100)
  for (let pity = 0; pity < SURE_AT; pity++) assert.ok(Math.abs(starRates(pity).reduce((sum, rate) => sum + rate, 0) - 100) < 1e-9)
  // Four thousand first draws come near the odds.
  const count = [0, 0, 0, 0]
  for (let i = 0; i < 4000; i++) {
    const sim = { ...board(), tokens: 1, staff: {}, cast: {} }
    count[drawPeople(sim, BOOK, 1, { seedBase: `o${i}` })[0].star - 1]++
  }
  assert.ok(Math.abs(count[0] / 40 - 55) < 3 && Math.abs(count[1] / 40 - 30) < 3 && Math.abs(count[2] / 40 - 12) < 2 && Math.abs(count[3] / 40 - 3) < 1.2, count.join('/'))
  // Nobody goes fifty without one, and the count starts again after.
  for (let i = 0; i < 40; i++) {
    const sim = { ...board(), tokens: 200 }
    let dry = 0
    for (let n = 0; n < 120; n++) {
      dry = drawPeople(sim, BOOK, 1, { seedBase: `p${i}` })[0].star === 4 ? 0 : dry + 1
      assert.ok(dry < SURE_AT)
      assert.equal(sim.pity, dry)
    }
  }
})

test('ten at once has at least one of three stars; the same chat and day draw the same, and nothing is drawn without 招贤帖', () => {
  for (let i = 0; i < 60; i++) {
    const got = drawPeople({ ...board(), tokens: 10 }, BOOK, 10, { seedBase: `t${i}` })
    assert.equal(got.length, 10)
    assert.ok(got.some(hire => hire.star >= 3), `t${i}`)
  }
  const one = play(board(), [{ op: 'draw', count: 10 }])
  const two = play(board(), [{ op: 'draw', count: 10 }])
  assert.deepEqual(one.hires, two.hires)
  assert.equal(one.sim.tokens, 0)
  // Ten one by one are the first nine of ten at once: the last of a ten is the only one helped.
  const single = play(board(), Array.from({ length: 10 }, () => ({ op: 'draw' })))
  assert.deepEqual(single.hires.slice(0, 9), one.hires.slice(0, 9))
  assert.equal(play(one.sim, [{ op: 'draw' }]).dropped.length, 1)
  // What was done before a draw does not change whom it brings.
  assert.deepEqual(play(board(), [{ op: 'assign', slotId: 'hall', who: '苏绾' }, { op: 'draw', count: 10 }]).hires, one.hires)
})

test('a side’s people come only once the venue stands well enough with it; with none of a star, its draws go to the next below', () => {
  const sim = board()
  assert.deepEqual(drawOdds(sim, BOOK).shut.map(person => person.name), ['剑客甲', '秦三娘'])
  sim.rep = { biaoju: 20, jian: 20 }
  assert.deepEqual(drawOdds(sim, BOOK).shut.map(person => person.name), ['剑客甲'], 'a four-star asks for a tier more')
  sim.rep.jian = 50
  assert.equal(drawOdds(sim, BOOK).shut.length, 0)
  const noFour = cleanSimBook({ ...RAW, recruits: POOL.filter(person => person.star !== 4) })
  assert.deepEqual(drawOdds(board('n', noFour), noFour).rates, [55, 30, 15, 0])
  // With no four-star to come, the count goes on, so the first day one will, they do.
  const dry = { ...board('n', noFour), tokens: 60 }
  for (let n = 0; n < 60; n++) drawPeople(dry, noFour, 1, { seedBase: 'n' })
  assert.equal(dry.pity, 60)
  assert.equal(drawPeople({ ...dry, tokens: 1 }, BOOK, 1, { seedBase: 'n' })[0].star, 4)
  // `free`: still one of theirs (a guest of theirs, their bond held by them), but comes whatever the side thinks.
  const loose = cleanSimBook({ ...RAW, recruits: POOL.map(person => (person.name === '剑客甲' ? { ...person, free: true } : person)) })
  assert.equal(loose.recruits.find(person => person.name === '剑客甲').free, true)
  assert.deepEqual(drawOdds(board('f', loose), loose).shut.map(person => person.name), ['秦三娘'])
})

test('someone drawn works here from then on; drawn again they break through, and past the last 突破 leave 心得', () => {
  const sim = { ...board(), tokens: 400 }
  const first = {}
  for (let n = 0; n < 400; n++) {
    const [hire] = drawPeople(sim, BOOK, 1, { seedBase: 'again' })
    const seen = first[hire.name] = (first[hire.name] ?? 0) + 1
    assert.equal(hire.kind, seen === 1 ? 'new' : seen <= 6 ? 'rank' : 'insight', `${hire.name} ${seen}`)
  }
  const 小满 = sim.staff.小满
  assert.equal(小满.rank, 5)
  assert.equal(levelCapOf(小满), 20)
  assert.ok(sim.insight > 0)
  assert.deepEqual(crewOf(sim, BOOK)[0].name, '苏绾', 'the card’s partners first')
  // 心得 is experience for anyone.
  const taught = play({ ...sim, insight: 1 }, [{ op: 'study', who: '苏绾' }, { op: 'study', who: '苏绾' }])
  assert.equal(taught.dropped.length, 1)
  assert.equal(taught.sim.staff.苏绾.level, 2)
})

test('levels: what each takes, points where someone leans, a 突破 to go past the highest; at 10 a second 特长, one of two', () => {
  const sim = board()
  takeOn(sim, BOOK, '铁匠女', 'draw', { seedBase: 'l' })
  const record = sim.staff.铁匠女
  const before = Object.values(record.stats).reduce((sum, n) => sum + n, 0)
  assert.equal(gainExp(sim, BOOK, '铁匠女', expToNext(1) - 1), 0)
  assert.equal(gainExp(sim, BOOK, '铁匠女', 1), 1)
  assert.equal(record.points, 2, 'two points a level for three stars and up, the player\'s to place')
  const raised = play(sim, [{ op: 'raise', who: '铁匠女', stat: 'wits', count: 1 }, { op: 'raise', who: '铁匠女' }, { op: 'raise', who: '铁匠女' }])
  assert.equal(raised.dropped.length, 1, 'no more than there are')
  assert.ok(raised.sim.staff.铁匠女.stats.wits > record.stats.wits)
  assert.equal(raised.sim.staff.铁匠女.points, undefined)
  assert.equal(Object.values(raised.sim.staff.铁匠女.stats).reduce((sum, n) => sum + n, 0), before + 2)
  gainExp(sim, BOOK, '铁匠女', 99999)
  assert.equal(record.level, 16)
  assert.ok(Object.values(record.stats).every(n => n <= 20))
  assert.equal(play(sim, [{ op: 'train', slotId: 'yard', who: '铁匠女' }]).dropped.length, 1, 'nothing to learn at the highest')
  const learned = play(sim, [{ op: 'learn', who: '铁匠女', option: 1 }, { op: 'learn', who: '铁匠女', option: 0 }])
  assert.equal(learned.dropped.length, 1, 'once')
  assert.equal(learned.sim.staff.铁匠女.learned, learnChoices('铁匠女')[1])
  assert.notEqual(...learnChoices('铁匠女'))
  // Both 特长 count only at a post.
  const idle = collectSimBonuses(learned.sim, BOOK).sources.filter(source => source.who === '铁匠女')
  assert.equal(idle.length, 0)
  const busy = collectSimBonuses(play(learned.sim, [{ op: 'assign', slotId: 'kitchen', who: '铁匠女' }]).sim, BOOK).sources.filter(source => source.who === '铁匠女')
  assert.deepEqual(busy.map(source => source.via), ['trait', 'learned'])
  assert.equal(busy[0].trait, '巧手')
})

test('posts: 待客 is the takings at a 营业 post (10 is the ×1.15 it always was), a day there is experience, a lesson more; a 练功 slot is no post', () => {
  assert.equal(hostMult(10), 1.15)
  assert.equal(hostMult(20), 1.5)
  assert.equal(hostMult(40), 1.8, 'past 20 a point is worth less')
  assert.deepEqual([10, 14, 20, 25, 40, 50].map(dieOf), [0, 2, 5, 6, 9, 11])
  const sim = board()
  const takings = who => estimateDailyRevenue(play(sim, [{ op: 'assign', slotId: 'hall', who }]).sim, BOOK).steps[0].value
  assert.equal(takings('苏绾'), 150)
  assert.equal(estimateDailyRevenue(sim, BOOK).steps[0].value, 100)
  const day = play(sim, [{ op: 'assign', slotId: 'hall', who: '苏绾' }, { op: 'open_day' }]).sim
  assert.equal(day.staff.苏绾.exp, 10)
  assert.equal(play(sim, [{ op: 'assign', slotId: 'yard', who: '苏绾' }]).dropped.length, 1)
  // One lesson a day in a slot of level 1, paid for, and nobody twice.
  const lesson = play(sim, [{ op: 'train', slotId: 'yard', who: '苏绾' }, { op: 'train', slotId: 'yard', who: '苏绾' }])
  assert.equal(lesson.dropped.length, 1)
  assert.equal(lesson.sim.staff.苏绾.level, 2)
  assert.equal(lesson.sim.ap, sim.ap - 1)
  assert.ok(lesson.sim.funds < sim.funds)
  assert.equal(play(play(lesson.sim, [{ op: 'open_day' }]).sim, [{ op: 'train', slotId: 'yard', who: '苏绾' }]).dropped.length, 0, 'and again the next day')
  // The report says who grew.
  const near = structuredClone(sim)
  near.staff.苏绾.exp = expToNext(1) - 10
  assert.deepEqual(play(near, [{ op: 'assign', slotId: 'hall', who: '苏绾' }, { op: 'open_day' }]).sim.lastReport.levelUps, [{ name: '苏绾', level: 2 }])
})

test('护院 keeps trouble from the door (and puts nothing else in its place); 打探 hears of tomorrow as it will be', () => {
  const trouble = { id: 'thugs', title: '有人来收平安钱', kind: 'crisis', when: { cooldown: 0 }, options: [{ label: '给钱', win: [] }, { label: '不给', win: [] }] }
  const calm = { id: 'calm', title: '老客送来一坛酒', when: { cooldown: 0 }, options: [{ label: '收下', win: [] }, { label: '推辞', win: [] }] }
  const book = cleanSimBook({ ...RAW, events: [trouble, calm], cast: [{ name: '苏绾', stats: { arms: 20, wits: 14 } }] })
  assert.equal(guardLeaves(0), 1)
  assert.ok(guardLeaves(20) < 0.25 && guardLeaves(50) >= 0.09, 'past 19 it still helps, a little at a time')
  const sim = board('g', book)
  const guarded = play(sim, [{ op: 'assign', slotId: 'stable', who: '苏绾' }], 'g', book).sim
  const count = on => {
    const came = { thugs: 0, calm: 0 }
    for (let i = 0; i < 600; i++) {
      const { event } = drawSimEvent(on, book, { seedBase: `d${i}` })
      if (event) came[event.id]++
    }
    return came
  }
  const open = count(sim)
  const kept = count(guarded)
  assert.ok(kept.thugs < open.thugs * 0.4, `${open.thugs} → ${kept.thugs}`)
  assert.ok(Math.abs(kept.calm - open.calm) < open.calm * 0.25, `${open.calm} → ${kept.calm}`)
  // Listening: by what 机灵 comes to, who, what, and what could be done.
  assert.equal(forecastOf(sim, book, { seedBase: 'g' }), null)
  let heardOne = false
  let at = play(sim, [{ op: 'assign', slotId: 'drawer', who: '苏绾' }], 'g', book).sim
  for (let day = 0; day < 8; day++) {
    at.cast.苏绾.energy = 3
    at = play(at, [{ op: 'assign', slotId: 'drawer', who: '苏绾' }], 'g', book).sim
    const heard = forecastOf(at, book, { seedBase: 'g' })
    at = play(at, [{ op: 'open_day' }], 'g', book).sim
    assert.deepEqual(heard.guests, at.guests.map(({ name, faction }) => ({ name, faction })))
    assert.equal(heard.event?.title ?? null, at.pending ? book.events.find(event => event.id === at.pending.id).title : null)
    if (heard.event) {
      heardOne = true
      assert.equal(heard.event.options.length, 2)
    }
  }
  assert.ok(heardOne)
  const dull = cleanSimBook({ ...RAW, events: [trouble, calm], cast: [{ name: '苏绾', stats: { wits: 9 } }] })
  const heard = forecastOf(play(board('g', dull), [{ op: 'assign', slotId: 'drawer', who: '苏绾' }], 'g', dull).sim, dull, { seedBase: 'g' })
  assert.deepEqual(Object.keys(heard), ['score', 'guests'], 'below 10 only who comes')
})

test('入伙: a guest the card lets join, their bond at the third tier, asks to stay; let in, they are staff and their bond goes on; let go, a guest again', () => {
  const book = resolveSimBook(RAW, null, { 人物: { 秦三娘: { 情: 60 } } })
  assert.deepEqual(joinEvents(BOOK).map(event => event.who), ['秦三娘'])
  const vars = { 人物: { 秦三娘: { 情: 60 } } }
  const sim = { ...simStateOf(book, null, vars, { seedBase: 'j' }), day: 4, guests: [{ name: '秦三娘', faction: 'biaoju' }] }
  assert.equal(sim.bonds.秦三娘, 60)
  const { event } = drawSimEvent(sim, book, { seedBase: 'j' })
  assert.equal(event.builtin, 'join')
  assert.notEqual(drawSimEvent({ ...sim, bonds: { 秦三娘: 49 } }, book, { seedBase: 'j' }).event?.builtin, 'join', 'not before the third tier')
  assert.notEqual(drawSimEvent({ ...sim, rep: { biaoju: -5 } }, book, { seedBase: 'j' }).event?.builtin, 'join', 'nor with their side against the venue')
  assert.notEqual(drawSimEvent({ ...sim, guests: [] }, book, { seedBase: 'j' }).event?.builtin, 'join', 'nor on a day they are not in')
  const waiting = { ...sim, pending: { id: event.id, day: 4 } }
  const later = play(waiting, [{ op: 'choose', eventId: event.id, option: 1 }], 'j', book).sim
  assert.equal(later.staff.秦三娘, undefined)
  assert.notEqual(drawSimEvent({ ...later, day: 6 }, book, { seedBase: 'j' }).event?.builtin, 'join', 'asked to wait, they wait a week')
  assert.equal(drawSimEvent({ ...later, day: 11 }, book, { seedBase: 'j' }).event?.builtin, 'join')
  const joined = play(waiting, [{ op: 'choose', eventId: event.id, option: 0 }], 'j', book)
  assert.deepEqual(joined.events[0].effects, [{ id: 'join', who: '秦三娘', star: 3 }])
  assert.equal(joined.sim.staff.秦三娘.origin, 'join')
  assert.equal(joined.sim.cast.秦三娘.bond, 60)
  assert.equal(joined.sim.guests.length, 0)
  assert.equal(drawGuests({ ...joined.sim, day: 9 }, book).some(guest => guest.name === '秦三娘'), false)
  assert.notEqual(drawSimEvent({ ...joined.sim, day: 20 }, book, { seedBase: 'j' }).event?.builtin, 'join')
  // The card's variable goes on holding the bond, at work or let go.
  const warmer = play(joined.sim, [{ op: 'talk_cast', who: '秦三娘' }], 'j', book).sim
  assert.deepEqual(simStateWrites(book, vars, warmer, waiting).map(write => [write.path, write.value]), [['人物.秦三娘.情', 63]])
  const read = simStateOf(book, joined.sim, { 人物: { 秦三娘: { 情: 72 } } }, { seedBase: 'j' })
  assert.equal(read.cast.秦三娘.bond, 72)
  const posted = play(joined.sim, [{ op: 'assign', slotId: 'stable', who: '秦三娘' }], 'j', book).sim
  const gone = play(posted, [{ op: 'dismiss', who: '秦三娘' }, { op: 'dismiss', who: '苏绾' }], 'j', book)
  assert.equal(gone.dropped.length, 0, 'one of the card’s own partners can be let go too')
  assert.equal(gone.sim.bonds.秦三娘, 50)
  assert.equal(gone.sim.staff.秦三娘, undefined)
  assert.equal(gone.sim.slots.find(slot => slot.id === 'stable').staff, '')
  assert.equal(gone.sim.tokens, posted.tokens, 'one who stayed of their own accord cost no 招贤帖 and gives none back')
})

test('招贤帖: ten a week for money, some for 考核, 口碑 and a side’s 声望 the first time each is reached', () => {
  const rich = { ...board(), funds: 9999, tokens: 0 }
  const bought = play(rich, [{ op: 'buy_token', count: 10 }, { op: 'buy_token', count: 1 }])
  assert.equal(bought.dropped.length, 1)
  assert.equal(bought.sim.tokens, 10)
  assert.equal(play({ ...bought.sim, day: 7 }, [{ op: 'buy_token' }]).dropped.length, 1)
  assert.equal(play({ ...bought.sim, day: 8 }, [{ op: 'buy_token', count: 10 }]).dropped.length, 0, 'a new week')
  assert.equal(play({ ...rich, funds: 1 }, [{ op: 'buy_token' }]).dropped.length, 1)
  const sim = { ...board(), tokens: 0, rep: { biaoju: 0, jian: 25 } }
  assert.deepEqual(tokenRewards(sim, BOOK), [], 'where the story began with a side is nothing reached')
  Object.assign(sim, { fameLevel: 3, rep: { biaoju: 55, jian: 25 } })
  assert.deepEqual(tokenRewards(sim, BOOK, { passed: true }), [{ why: 'goal', count: 3 }, { why: 'fame', count: 2 }, { why: 'rep', count: 4, faction: '四海镖局' }])
  assert.equal(sim.tokens, 9)
  sim.rep.biaoju = 10
  tokenRewards(sim, BOOK)
  sim.rep.biaoju = 55
  assert.deepEqual(tokenRewards(sim, BOOK), [], 'falling back and getting there again gives nothing')
  // Letting someone go gives back less than they cost to find.
  const hired = board()
  takeOn(hired, BOOK, '小满', 'draw')
  assert.equal(play(hired, [{ op: 'dismiss', who: '小满' }]).sim.tokens, hired.tokens)
})

test('anyone at work can be sent on an event, and events can give 招贤帖 and experience, or ask who works here', () => {
  const book = cleanSimBook({ ...RAW, events: [{
    id: 'thugs', title: '有人闹事', when: { day: 2, staff: ['小满'] },
    options: [{ label: '派人去', risk: 'risky', check: { stat: 'arms', by: 'staff', dc: 'easy' }, win: [{ id: 'token', size: 'medium' }, { id: 'exp', size: 'medium' }], lose: [] }, { label: '算了', win: [] }],
  }] })
  const without = play(board('w', book), [{ op: 'open_day' }], 'w', book).sim
  assert.equal(without.pending, null, 'nobody called 小满 here')
  const sim = board('w', book)
  takeOn(sim, book, '小满', 'draw')
  const waiting = play(sim, [{ op: 'open_day' }], 'w', book).sim
  assert.equal(waiting.pending.id, 'thugs')
  assert.ok(canWork(waiting, book, '小满'))
  waiting.staff.小满.stats.arms = 20
  let won = 0
  for (let i = 0; i < 12; i++) {
    const played = play(waiting, [{ op: 'choose', eventId: 'thugs', option: 0, who: '小满' }], `w${i}`, book)
    const [result] = played.events
    assert.equal(result.check.value, 20, 'rolled on what they have grown to')
    if (!result.ok) continue
    won++
    assert.equal(played.sim.tokens, waiting.tokens + 2)
    assert.deepEqual(result.effects[1], { id: 'exp', size: 'medium', who: '小满', amount: 50, level: 2 })
  }
  assert.ok(won > 6)
})

test('whom a draw brought on the page is whom the server brings, whatever an event chosen on before it comes to', () => {
  const book = cleanSimBook({ ...RAW, events: [{ id: 'gift', title: '镖局送礼', when: { day: 2 }, options: [{ label: '收下', risk: 'gamble', win: [{ id: 'rep', faction: 'biaoju', size: 'large' }] }, { label: '推辞', win: [] }] }] })
  let differ = 0
  for (let i = 0; i < 30; i++) {
    const seedBase = `v${i}`
    const waiting = play(board(seedBase, book), [{ op: 'open_day' }], seedBase, book).sim
    const ops = [{ op: 'choose', eventId: 'gift', option: 0 }, { op: 'draw', count: 10 }]
    const page = applySimOps(waiting, book, ops, { seedBase, reveal: false })
    const server = applySimOps(waiting, book, ops, { seedBase })
    assert.deepEqual(server.hires, page.hires)
    assert.deepEqual(server.sim.staff, page.sim.staff)
    assert.equal(server.sim.rep.biaoju, 25)
    // With the choice told first, 秦三娘 would have been among those who come.
    const told = applySimOps(applySimOps(waiting, book, ops.slice(0, 1), { seedBase }).sim, book, ops.slice(1), { seedBase })
    if (JSON.stringify(told.hires) !== JSON.stringify(server.hires)) differ++
  }
  assert.ok(differ > 0)
})

test('a board from before there were 伙计 keeps all it had: its partners have records, its takings hold', () => {
  const old = board('o', cleanSimBook({ level: 'on', cast: [{ name: '苏绾' }], slots: SLOTS.slice(0, 3) }))
  for (const key of ['staff', 'tokens', 'pity', 'drawn', 'insight', 'trained', 'fameTop', 'repTop']) delete old[key]
  old.slots[0].staff = '苏绾'
  old.cast.苏绾.bond = 33
  const read = simStateOf(BOOK, old, null, { seedBase: 'o' })
  assert.equal(read.cast.苏绾.bond, 33)
  assert.deepEqual([read.staff.苏绾.origin, read.staff.苏绾.star, read.staff.苏绾.level], ['start', 2, 1])
  assert.equal(read.tokens, 10, 'a card that now takes people on gives the 招贤帖 a new story would have')
  assert.equal(estimateDailyRevenue(read, cleanSimBook({ level: 'on', cast: [{ name: '苏绾' }], slots: SLOTS.slice(0, 3) })).steps[0].value, 152, 'the ×1.15 it always was, and a little for how close they are')
  // Broken records are left out, and the partner's made anew.
  const broken = simStateOf(BOOK, { ...old, staff: { 苏绾: { star: 'x' }, 小满: null, 阿福: { star: 1, rank: 0, level: 3, exp: 0, stats: { craft: 5, host: 9, arms: 4, wits: 4 } } }, tokens: -4 }, null, { seedBase: 'o' })
  assert.deepEqual(Object.keys(broken.staff).sort(), ['苏绾', '阿福'].sort())
  assert.equal(statOf(broken, BOOK, '阿福', 'host'), 9)
  assert.equal(personOf(BOOK, '阿福').role, '跑堂')
})

test('the model is told who came and from where, and that only the board lets people in; a reply made again settles the same', () => {
  const chat = { id: 'chat-s' }
  const start = { id: 'root', role: 'assistant', state: {}, sim: board() }
  start.sim.rep.biaoju = 30
  const ops = [{ op: 'draw', count: 10 }, { op: 'open_day' }]
  const turn = simTurn(chat, start, '', { ops }, { simBook: RAW, path: [start] })
  const told = simPrompt(turn, [])
  assert.match(told, /谁在店里做事由盘面决定/)
  assert.match(told, /发出 10 张江湖帖招人/)
  const fresh = [...new Set(turn.hires.filter(hire => hire.kind === 'new').map(hire => hire.name))]
  assert.ok(fresh.length > 2)
  const line = /今天来店里投工、已经留下做事的：(.*)/.exec(told)[1]
  for (const name of fresh) assert.ok(line.includes(`${name}（`), name)
  // Only so many of a full house are told of.
  const people = /店内人物状态：(.*)。/.exec(told)[1].split('、')
  assert.ok(people.length <= 6)
  const user = { id: 'u', parent: 'root', role: 'user', simOps: turn.ops }
  const settled = settledSim(RAW, [start], user, '……', {}, { chatId: chat.id })
  assert.deepEqual(settled.sim.staff, turn.after.staff)
  assert.deepEqual(settledSim(RAW, [start], user, '另一种写法', {}, { chatId: chat.id }).sim.staff, settled.sim.staff)
  // A card with no one to take on is told none of it.
  const plain = simPrompt(simTurn(chat, { ...start, sim: undefined }, '你好', null, { simBook: { level: 'on', cast: [{ name: '苏绾' }] }, path: [] }), [])
  assert.doesNotMatch(plain, /投工|江湖帖|招贤帖/)
})

test('a card may say the rules\' own events in its own words', () => {
  const book = resolveSimBook({ level: 'on', archetype: 'estate', cast: [{ name: '苏绾' }], recruits: [{ name: '阿福', star: 2, canJoin: true }], says: { join: { text: '{who}倚在柜边不走。', options: ['留下吧'] }, nonsense: { text: 'x' } } })
  const join = book.events.find(event => event.builtin === 'join')
  assert.equal(join.text, '阿福倚在柜边不走。')
  assert.deepEqual(join.options.map(option => option.label), ['留下吧', '先不急'])
  assert.deepEqual(join.options[0].win, [{ id: 'join', who: '阿福' }], 'only the words are the card\'s')
  assert.deepEqual(Object.keys(book.says), ['join'])
  assert.deepEqual(cleanSimBook(cleanSimBook(book)).says, book.says)
})

test('dismissal quote matches origin and configured token return', async () => {
  const { dismissTokens } = await import('../web/shared/sim/staff.js')
  const book = { ...BOOK, tune: { 'recruit.dismissTokens': [0, 0, 7, 9] } }
  for (const origin of ['join', 'draw']) {
    const sim = { staff: { 客: { star: 3, origin } } }
    assert.equal(dismissTokens(sim, book, '客'), origin === 'draw' ? 7 : 0)
  }
})
