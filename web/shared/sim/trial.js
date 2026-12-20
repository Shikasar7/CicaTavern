// 模拟检查 (docs/2026-12-15_模拟经营重设计 第 8.4 节): a card's venue played through many times by players who choose as
// they go, some with care and some without, to see what its author cannot by reading: the endings nobody comes to, the
// day money runs short, how often there is a 招贤帖. And what in a book points at nobody. Nothing is sent to any model.
// Pure, shared by the page and the server: no DOM, no clock.
import { randomFrom, seedOf } from '../game/dice.js'
import { KEEPER_ARTS, SIM_STATS, artsOpen, canWork, MAX_SLOT, PATHS, PATH_AT, POST_STAT, crewAt, crewOf, seatsOf, statOf, wornBy } from './crew.js'
import { bidOf, marketOf } from './calendar.js'
import { giftWorth } from './dossier.js'
import { GEAR_SLOTS, bearerOf, gearById, shelfOf } from './gear.js'
import { PLAIN_ENDING, atEnding, hasEndings } from './endings.js'
import { riseOf } from './rise.js'
import { applySimOps, currentGoalOf, eventMoneyBase, resolveSimBook, simStateOf, upgradeCost } from './engine.js'
import { maySign } from './renown.js'
import { deedsNow, deedsOn } from './deeds.js'
import { buysNow, dueDeeds, netOf, spareWays } from './next.js'
import { fillMenus, kindsOpen, mixForDay, patronsOn, sellable, sharesOf } from './patrons.js'
import { countOf } from './stock.js'
import { batchAt, batchOn, daysAt, makeable, plotsAt } from './yield.js'
import { HEAT_AT, HELD, ableTonight, heatOf, jobTerms, jobWait, jobsThisSeason, lodgerOffer, mayHush, pleaders, ransomOf, runTerms, shadowOf, shadowOpen } from './shadow.js'
import { chanceFor, pendingEventOf, sendable, takenBy, unmet } from './events.js'
import { TREK, areasNow, areasOn, foodAt, salvesAt, trekBars, walkRoad } from './trek.js'
import { offersNow } from './ledger.js'
import { dishChoices, feastNow, feastsOn, laidOn } from './feasts.js'
import { beastsOf, mealsFor, nextForm, postsFor } from './beasts.js'
import { hasAll, isStuff, spicesAt } from './stuff.js'
import { goesDown, knowsTaste, suits, tastesOn, vipNow } from './tastes.js'
import { wallNow, wallOn } from './bouts.js'
import { forgeOf, forgeOn } from './forge.js'
import { factionById, factionTiersOf, memberNames, repOf } from './factions.js'

/** How many games a check is. Of ten, three go for one of the endings, four are played with care, three without. */
export const TRIAL_RUNS = 200
const kindOfGame = n => (n % 10 < 3 ? 'aimed' : n % 10 < 7 ? 'careful' : 'careless')
/** 暗账 (shadow.js): of ten, six keep honest books, two take a load now and then, two live by it. */
const shadowOfGame = n => ['none', 'some', 'none', 'none', 'some', 'bold', 'none', 'none', 'bold', 'none'][n % 10]
const SIZE = { small: 1, medium: 2, large: 3 }
/** A game of a card with no endings is followed this long. */
const OPEN_DAYS = 56
const LONGEST = 130

/** The book as a story with fights would have it: those who come by after one, the two who have something to say. */
export function trialBook(raw) {
  const book = { ...raw, level: 'on', bindings: undefined }
  // A wall of notices by rank is part of how such a house goes on: its foes are taken to be in the rules.
  const foes = (raw?.bounties ?? []).some(item => item?.rank) ? Object.fromEntries(raw.bounties.flatMap(item => (item.fight ?? []).map(foe => [foe.name, {}]))) : null
  return resolveSimBook(book, null, null, { gameBook: { level: 'full', ...(foes ? { foes } : {}) } })
}

/**
 * One game, played to its ending (or OPEN_DAYS): everything ready taken in, rooms kept busy, events chosen on as they
 * come, some of what is left over put into the house. 'careless' leaves about half of it undone, 'usual' a fifth; 'aimed' goes for one
 * of the endings, and chooses what brings its people, its sides and its marks nearer.
 * `watch(sim, book)` is called after each closing, for whoever measures the way there; `onOp(op, result, sim)` after each
 * operation that came off, the closings among them.
 * → { ending, bond, day, short (the first day money did not do), draws, four (the day of the first four-star), funds, debt, seen }
 */
export function playGame(book, seed, kind = 'careful', shady = 'none', watch = null, onOp = null) {
  const careful = kind !== 'careless'
  const seedBase = `trial:${seed}`
  const rand = randomFrom(seedOf(seedBase))
  const care = { careless: 0.55, usual: 0.8 }[kind] ?? 1
  const does = () => care === 1 || rand() < care
  const kindOf = new Map(book.slots.map(def => [def.id, def.kind]))
  const crops = book.catalog.filter(item => item.kind !== 'product')
  const products = book.catalog.filter(item => item.kind === 'product').sort((a, b) => b.price - a.price)
  const last = hasEndings(book) ? LONGEST : OPEN_DAYS
  const goals = (book.endings ?? []).filter(ending => ending.kind !== 'bad')
  const aim = kind === 'aimed' && goals.length ? goals[Math.floor(seed / 10) % goals.length] : null
  // Aiming at a romance now requires choosing it at closing, not drawing it.
  const invitation = aim?.kind === 'bond' ? book.events.find(event => event.heartEnding === aim.id) : null
  const wanted = new Set([aim?.who, ...Object.keys(aim?.when.bond ?? {})].filter(Boolean))
  const sides = aim ? (book.factions ?? []).filter(faction => Object.keys(aim.when.rep ?? {}).some(ref => ref === faction.id || ref === faction.name) || aim.when.sides || aim.when.noneBelow || faction.members.some(name => wanted.has(name))) : []
  const flags = new Set(aim?.when.flags ?? [])
  // How much an option brings the ending nearer: its people, its sides, its marks (and the chains that lead to them).
  const leads = new Set((book.events ?? []).filter(event => event.options.some(option => option.win.some(effect => effect.id === 'flag' && flags.has(effect.name)))).map(event => event.id))
  for (let grew = true; grew;) {
    const more = (book.events ?? []).filter(event => !leads.has(event.id) && event.options.some(option => option.win.some(effect => effect.id === 'next' && leads.has(effect.event))))
    more.forEach(event => leads.add(event.id))
    grew = more.length > 0
  }
  // What anyone who looks ahead takes when it is to be had: a 信物, and what raises a star.
  const worth = (option, event) => option.win.reduce((sum, effect) => sum
    + (careful && ['gear', 'dust', 'core'].includes(effect.id) ? 6 : 0)
    + (effect.id === 'beast' ? 9 : 0)
    + (careful && effect.id === 'next' && brings.has(effect.event) ? 6 : 0)
    + (effect.id === 'flag' && (flags.has(effect.name) || (aim?.when.notFlags ?? []).includes(effect.name)) ? (flags.has(effect.name) ? 9 : -9) : 0)
    + (effect.id === 'next' && leads.has(effect.event) ? 9 : 0)
    + (effect.id === 'bond' && wanted.has(effect.who ?? event.who) ? SIZE[effect.size] * (effect.minus ? -1 : 1) : 0)
    + (effect.id === 'join' && wanted.has(effect.who) ? 3 : 0)
    + (effect.id === 'rep' && sides.some(side => side.id === effect.faction || side.name === effect.faction) ? SIZE[effect.size] * (effect.minus ? -1 : 1) : 0), 0)
  const brings = new Set((book.events ?? []).filter(event => event.options.some(option => option.win.some(effect => ['gear', 'dust', 'core'].includes(effect.id)))).map(event => event.id))
  const style = !book.ventures ? 'none' : aim?.when.did ? 'bold' : shady
  let sim = simStateOf(book, null, null, { seedBase })
  const out = { ending: '', bond: '', day: 0, short: 0, draws: 0, four: 0, clear: 0, funds: 0, debt: 0, seen: {} }
  while (!atEnding(sim) && sim.day <= last) {
    const go = op => {
      const tried = applySimOps(sim, book, [op], { seedBase, own: true })
      if (tried.dropped.length) return null
      onOp?.(op, tried, sim)
      return tried
    }
    // With the day it is due coming near, one who looks ahead puts the debt before anything new.
    const pressed = careful && sim.debt > 0 && book.debt.due - sim.day <= 12
    const owing = () => (pressed ? sim.debt : 0)
    const spare = () => sim.funds - owing() - (currentGoalOf(book, sim.day)?.target ?? 0) * (careful ? 0.75 : 0.5)
    const batch = batchOn(book) && patronsOn(book)
    if (batch) go({ op: 'harvest_all' })
    else for (const slot of sim.slots) if (slot.status === 'ready') go({ op: 'harvest', slotId: slot.id })
    for (const order of sim.orders ?? []) if (!order.done && does()) go({ op: 'fulfill_order', orderId: order.id })
    // 柜台: looked at where it costs nothing or there is time for it, bought at a fair price what is worth it.
    for (const { id } of sim.visitors ?? []) {
      const visitor = () => sim.visitors.find(one => one.id === id)
      if (!does()) continue
      if (!visitor().appraised && sim.ap > 1) go({ op: 'appraise', visitorId: id })
      if (sim.funds > visitor().askPrice * 1.5 && (!visitor().appraised || visitor().traitMult >= 1.1)) go({ op: 'haggle', visitorId: id, stance: 'fair' })
    }
    const event = pendingEventOf(sim, book)
    if (event && does()) {
      const open = event.options.map((option, i) => ({ option, i })).filter(({ option }) => !unmet(sim, book, option.when).length && hasAll(sim, takenBy(book, option)))
      const best = Math.max(0, ...open.map(({ option }) => worth(option, event)))
      const among = best > 0 ? open.filter(({ option }) => worth(option, event) === best) : open
      const { option, i } = among[Math.floor(rand() * among.length)] ?? {}
      if (option) {
        const stat = option.check?.by === 'staff' ? option.check.stat : ''
        const who = stat ? [...crewOf(sim, book)].sort((a, b) => statOf(sim, book, b.name, stat) - statOf(sim, book, a.name, stat)).map(person => person.name) : ['']
        for (const name of who.slice(0, 4)) if (go({ op: 'choose', eventId: event.id, option: i, ...(name ? { who: name } : {}) })) break
      }
      out.seen[event.id] = (out.seen[event.id] ?? 0) + 1
    }
    if (book.recruits?.length) {
      const count = sim.tokens >= 10 ? 10 : sim.tokens > 0 && rand() < 0.15 ? 1 : 0
      const drawn = count ? go({ op: 'draw', count }) : null
      if (drawn) {
        out.draws += count
        if (!out.four && drawn.hires.some(hire => hire.star === 4)) out.four = sim.day
      }
      for (const person of crewOf(sim, book)) if (sim.staff[person.name]?.level >= 10 && !sim.staff[person.name].learned) go({ op: 'learn', who: person.name, option: 0 })
    }
    for (const person of crewOf(sim, book)) if (sim.staff[person.name]?.points) go({ op: 'raise', who: person.name })
    if (sim.keeper?.points) go({ op: 'raise', stat: 'host', count: 1 })
    if (artsOpen(sim)) go({ op: 'art', art: KEEPER_ARTS.filter(art => !sim.keeper.arts.includes(art))[Math.floor(rand() * 2)] })
    const aims = offersNow(sim, book)
    if (aims.length && does()) go({ op: 'pledge', id: aims[Math.floor(rand() * aims.length)].id })
    playSide(sim, book, go, { careful, does, rand, seedBase })
    if (areasOn(book)) playTrek(sim, book, go, { careful, does, rand, seedBase })
    if (batch) runHouse(sim, book, go, { careful, does, rand, seedBase })
    for (const slot of batch ? [] : sim.slots) if (!slot.unlocked && does() && spare() > (book.slots.find(def => def.id === slot.id)?.unlockCost ?? 220) * 1.6) go({ op: 'unlock_slot', slotId: slot.id })
    // One place after another is built up; the way it takes is any of the two.
    const next = sim.slots.filter(slot => slot.unlocked && (slot.level || 1) < MAX_SLOT).sort((a, b) => (b.level || 1) - (a.level || 1))
    const cheap = next.find(slot => spare() > upgradeCost(book, slot, sim.day) * 1.6)
    if (!batch && cheap && does()) go({ op: 'upgrade_slot', slotId: cheap.id })
    for (const slot of sim.slots) if ((slot.level || 1) >= PATH_AT && !slot.path && PATHS[kindOf.get(slot.id)]) go({ op: 'path', slotId: slot.id, path: PATHS[kindOf.get(slot.id)][rand() < 0.5 ? 0 : 1] })
    if (style !== 'none' && shadowOpen(sim, book)) playShadow(sim, book, go, { bold: style === 'bold', seedBase })
    for (const { id } of batch ? [] : sim.slots) {
      const now = () => sim.slots.find(slot => slot.id === id)
      const kind = kindOf.get(id)
      if (!now().unlocked || !does()) continue
      if (kind === 'craft' && now().status === 'idle') for (const item of products) if (go({ op: 'craft', slotId: id, itemId: item.id })) break
      // What this place grows (酒窖 its wine, 菜畦 the rest: the card's `makes`).
      const here = crops.filter(item => makeable(sim, book, book.slots.find(def => def.id === id)).includes(item))
      if (kind === 'grow' && now().status === 'idle' && here.length) go({ op: 'plant', slotId: id, itemId: here[Math.floor(rand() * here.length)].id })
      while (POST_STAT[kind] && crewAt(now()).length < seatsOf(now(), kind)) {
        const stat = POST_STAT[kind]
        const best = crewOf(sim, book).filter(person => (sim.cast[person.name]?.energy ?? 0) > 1 && !sim.slots.some(slot => slot.staff === person.name || slot.aides?.includes(person.name))).sort((a, b) => statOf(sim, book, b.name, stat) - statOf(sim, book, a.name, stat))[0]
        if (!best || !go({ op: 'assign', slotId: id, who: best.name })) break
      }
      if (kind === 'service' && !now().showcase && sim.stock[0]) go({ op: 'stock_service', slotId: id, itemId: sim.stock[0].itemId, star: sim.stock[0].star })
    }
    if (wallOn(book)) playWall(sim, book, go, { careful, does })
    if (beastsOf(sim).length) playBeasts(sim, book, go, { careful, does })
    for (const guest of [...(sim.guests ?? [])]) {
      // Where there is plenty they are given something they like.
      const bad = pile => Number(tastesOn(book) && knowsTaste(sim, book, guest.name, 'shuns') && goesDown(book, guest.name, pile.tags) === 'shunned')
      const dish = batch ? [...sim.stock].filter(pile => !pile.stale && !isStuff(book, pile.itemId) && !bad(pile)).sort((a, b) => Number((b.tags ?? []).some(tag => (factionById(book, guest.faction)?.likes ?? []).includes(tag))) - Number((a.tags ?? []).some(tag => (factionById(book, guest.faction)?.likes ?? []).includes(tag))) || a.price - b.price)[0] : sim.stock[0]
      if (dish && does()) go({ op: 'serve', who: guest.name, itemId: dish.itemId, star: dish.star })
      if (sim.ap > 0 && does()) go({ op: 'chat', who: guest.name })
    }
    // What is left of the day goes to someone of the house: the same one each time, as a player who likes them would.
    const dear = crewOf(sim, book).find(person => wanted.has(person.name)) ?? crewOf(sim, book)[Math.floor(seedOf(seedBase, 'dear') % Math.max(1, crewOf(sim, book).length))]
    if (does()) bringUp(sim, book, go, { dear, spare, seedBase })
    // What raises a star goes to that one too, as far as it will; only what is over, to the rest.
    while (dear && riseOf(sim, book, dear.name)?.able && go({ op: 'ascend', who: dear.name }));
    if (!dear || !riseOf(sim, book, dear.name)) for (const person of crewOf(sim, book)) if (riseOf(sim, book, person.name)?.able) go({ op: 'ascend', who: person.name })
    while (dear && sim.ap > 0 && does()) if (!go({ op: 'talk_cast', who: dear.name })) break
    for (const relic of batch ? [] : book.relics) if (!sim.unlockedRelics.includes(relic.id) && spare() > (relic.cost ?? 180) * 2) go({ op: 'buy_relic', relicId: relic.id })
    while (!deedsOn(book) && sim.debt > 0 && spare() + owing() > book.debt.total / 10) if (!go({ op: 'repay', count: 1 })) break
    if (!deedsOn(book) && sim.debt > 0 && book.debt.due - sim.day < 4) go({ op: 'repay', count: 10 })
    go({ op: 'open_day', ...(invitation ? { heartId: invitation.id } : {}) })
    watch?.(sim, book)
    if (!out.clear && book.debt && !sim.debt) out.clear = sim.day
    if (!out.short && (sim.lastReport?.goalResult?.passed === false || sim.unpaid > 0)) out.short = sim.lastReport.day
  }
  return { ...out, ending: sim.ending?.id ?? '', bond: sim.ending?.bond?.id ?? '', day: sim.ending?.day ?? sim.day - 1, funds: sim.funds, debt: sim.debt ?? 0, runs: sim.shadow?.done?.runs ?? 0, jobs: sim.shadow?.done?.jobs ?? 0, caught: sim.shadow?.caught ?? 0, grade: sim.grade ?? 0, keeper: sim.keeper?.level ?? 1, fame: sim.fameLevel, made: Object.keys(sim.mastery ?? {}).filter(id => maySign(sim, id, book)).length, pairs: Object.values(sim.pairs ?? {}).filter(days => days >= 7).length, ...(deedsOn(book) ? { deeds: sim.deeds.length } : {}) }
}

/** What each tag is asked for a day, over the next three, with so many guests: what goes into the pot and the ground by. */
function wantedTags(sim, book, seedBase, guests) {
  const out = {}
  for (const [day, weight] of [[sim.day, 0.3], [sim.day + 1, 0.4], [sim.day + 2, 0.3]]) {
    for (const { kind, part } of sharesOf(sim, book, mixForDay(book, day, seedBase), { plain: true })) {
      const asks = kind.wants.filter(tag => book.catalog.some(item => item.tags.includes(tag)))
      for (const tag of asks) out[tag] = (out[tag] ?? 0) + (part * weight * guests) / asks.length
      if (kind.also) out[kind.also.tag] = (out[kind.also.tag] ?? 0) + part * weight * guests * kind.also.chance
    }
  }
  return out
}

/**
 * What the house would best make: so many a day of each thing it knows, the pots shared out to what brings most for the days it
 * takes as far as guests ask for it; and the crops that takes. → { make: Map(item → a day), grow: Map(item → a day) }
 */
function planOf(sim, book, seedBase) {
  // All who would have come, those who saw there was nothing and went among them.
  const guests = Math.max(8, (sim.lastReport?.patrons?.came ?? 8) + (sim.lastReport?.patrons?.left ?? 0))
  const left = wantedTags(sim, book, seedBase, guests)
  const defOf = id => book.slots.find(def => def.id === id)
  const pots = sim.slots.filter(slot => slot.unlocked && defOf(slot.id).kind === 'craft').map(slot => ({ slot, size: batchAt(slot, defOf(slot.id), sim, book) }))
  let room = pots.reduce((sum, pot) => sum + pot.size, 0)
  const all = room
  // Each pot only what its place makes (its `makes`): no 金创药 before there is a 药房.
  const fits = (pot, item) => makeable(sim, book, defOf(pot.slot.id)).includes(item)
  const days = item => Math.min(9, ...pots.filter(pot => fits(pot, item)).map(pot => daysAt(pot.slot, item, 0, book)))
  const make = new Map(), grow = new Map()
  const known = makeable(sim, book, { kind: 'craft' }).filter(item => pots.some(pot => fits(pot, item))).sort((a, b) => b.price / days(b) - a.price / days(a))
  for (const item of known) {
    const tag = item.tags.find(one => left[one] > 0.2)
    if (!tag || room <= 0) continue
    // Never all of it on one thing: something else runs out, or goes off.
    const n = Math.min(left[tag] * (item.keeps === 'fresh' ? 0.8 : 1), Math.min(room, all * 0.55) / days(item))
    make.set(item, n)
    left[tag] -= n
    room -= n * days(item)
    const from = book.catalog.find(one => one.id === item.from || one.name === item.from)
    if (from) grow.set(from, (grow.get(from) ?? 0) + n)
  }
  // What is left of what they ask for is met with what can be sold as it is picked.
  for (const item of makeable(sim, book, { kind: 'grow' })) for (const tag of item.tags) if (left[tag] > 0) { grow.set(item, (grow.get(item) ?? 0) + left[tag] * 0.8); left[tag] = 0 }
  return { make, grow }
}

/**
 * A day's running of a house that makes by the batch and sells by the guest: what money buys that makes it do more, people
 * at their posts, what each place makes, the 菜单. One with care looks at who is coming and what there is little of; one
 * without takes what comes to hand, and leaves things standing.
 */
function runHouse(sim, book, go, { careful, does, rand, seedBase }) {
  const base = currentGoalOf(book, sim.day)
  // 税银 is kept back as its day comes near.
  const kept = () => (base ? base.target * (base.daysLeft <= 1 ? 1 : base.daysLeft <= 3 ? 0.6 : 0.15) : 0)
  const deed = () => (deedsOn(book) ? deedsNow(sim, book).filter(one => !one.own && !one.before.length).sort((a, b) => a.cost - b.cost)[0] : null)
  const late = careful && sim.debt > 0 && sim.debt > netOf(sim) * Math.max(0, book.debt.due - sim.day - 3) * 0.45
  // The board itself says when a 地契 is to be had: nobody misses that.
  while (deed() && sim.funds - kept() >= deed().cost) if (!go({ op: 'redeem', id: deed().deed.id })) break
  // In the last week the board says before all else what is still owed, and even one who does not look ahead saves for that.
  const due = Boolean(dueDeeds(sim, book))
  for (let n = 0; n < 8 && !due && does(); n++) {
    const next = deed()
    const room = sim.funds - kept()
    // A 地契 a few days off is saved for; what is small beside it is bought all the same.
    const saving = next && (late || (next.cost - room) / netOf(sim) <= 3)
    const can = buysNow(sim, book).filter(one => one.what !== 'deed' && (one.what !== 'temper' || gearById(book, one.id).grade >= 3) && one.cost <= (saving ? Math.min(room, next.cost * 0.15) : room * (careful ? 0.8 : 0.95)))
    const worth = one => ({ forge: 6, recipe: 5, slot: 4, upgrade: 3, temper: 2.5, relic: 2 }[one.what] + (one.what === 'upgrade' ? ({ craft: 0.9, service: 0.6, grow: 0.5, store: 0.1 }[book.slots.find(def => def.id === one.id)?.kind] ?? 0) : 0) - one.cost / 4000)
    const pick = careful ? can.sort((a, b) => worth(b) - worth(a))[0] : can[Math.floor(rand() * can.length)]
    if (!pick || !go(pick.op)) break
  }
  if (does()) go({ op: 'fill_posts' })
  const kindOf = id => book.slots.find(def => def.id === id)
  const { make, grow } = planOf(sim, book, seedBase)
  const inStore = item => countOf(sim.stock, pile => pile.itemId === item.id && !pile.stale)
  const coming = (item, but) => sim.slots.reduce((sum, slot) => (slot.id !== but && slot.status !== 'idle' && slot.itemId === item.id ? sum + (slot.count ?? 0) * (item.kind === 'product' ? 1 : book.production.perPlot) * (1 + (slot.cuts ?? 0) * 0.5) : sum), 0)
  // How short of a thing the house is over the next days, in what it would bring.
  const lacks = (item, slot) => {
    const ahead = daysAt(slot, item, 0, book) + 2
    const size = item.kind === 'product' ? batchAt(slot, kindOf(slot.id), sim, book) : plotsAt(slot, kindOf(slot.id), sim, book) * book.production.perPlot
    const short = Math.min(size, ((item.kind === 'product' ? make : grow).get(item) ?? 0) * ahead - inStore(item) - coming(item, slot.id))
    if (item.kind === 'product') return (short * item.price) / daysAt(slot, item, 0, book)
    // A crop is worth what it goes into only as far as that is made; the rest is sold as it is picked.
    const into = [...make.entries()].filter(([one]) => one.from === item.id || one.from === item.name)
    const fed = Math.max(0, Math.min(short, into.reduce((sum, [, n]) => sum + n, 0) * ahead))
    return (fed * Math.max(item.price, ...into.map(([one]) => one.price)) + Math.max(0, short - fed) * item.price) / daysAt(slot, item, 0, book)
  }
  for (const { id } of sim.slots) {
    const slot = sim.slots.find(one => one.id === id), def = kindOf(id)
    if (!slot.unlocked || !['grow', 'craft'].includes(def.kind)) continue
    const pot = batchAt(slot, def, sim, book)
    const list = makeable(sim, book, def).filter(item => item.kind !== 'product' || !item.from || countOf(sim.stock, pile => pile.itemId === item.from && !pile.stale) >= Math.min(careful ? 4 : 1, pot) || (slot.began?.day === sim.day && slot.began.used.some(pile => pile.itemId === item.from)))
    const now = makeable(sim, book, def).find(item => item.id === slot.order?.itemId)
    if (!list.length || (now && !careful && rand() < 0.85 && !slot.stalled && (now.kind === 'product' || inStore(now) < 40))) continue
    // Even one who does not look ahead sows no more of what lies about in heaps.
    const short = list.filter(item => item.kind === 'product' || inStore(item) < 24)
    const some = short.length ? short : list
    const best = careful ? [...list].sort((a, b) => lacks(b, slot) - lacks(a, slot))[0] : some[Math.floor(rand() * some.length)]
    // What is on the 单子 stays unless something else is clearly wanted more, or it cannot go on.
    if (best.id !== now?.id && (!now || slot.stalled || slot.status === 'idle' || lacks(best, slot) > Math.max(1, lacks(now, slot)) * 1.2) && does()) go({ op: 'order', slotId: id, itemId: best.id })
    if (sim.slots.find(one => one.id === id).stalled === 'hands' && sim.ap > 0) go({ op: def.kind === 'grow' ? 'plant' : 'craft', slotId: id, itemId: sim.slots.find(one => one.id === id).order.itemId })
  }
  // The 菜单 is looked at when something on it has run out, or something better is not on it.
  const board = { ...sim, slots: sim.slots.map(slot => ({ ...slot })) }
  if (fillMenus(board, book) && does()) go({ op: 'menu_same' })
  if (careful) {
    // With no place empty, what is dearer and there is plenty of goes in for the cheapest another of its kind stands beside.
    const on = sim.slots.flatMap(slot => (slot.unlocked && slot.menu ? slot.menu.map(itemId => ({ slot, itemId })) : []))
    const asked = new Set(kindsOpen(sim, book).flatMap(one => one.wants))
    const thing = itemId => book.catalog.find(item => item.id === itemId)
    const better = sellable(sim).filter(one => one.count >= 3 && one.tags.some(tag => asked.has(tag)) && !on.some(other => other.itemId === one.itemId))[0]
    const worst = better && on.filter(one => thing(one.itemId) && thing(one.itemId).tags.some(tag => better.tags.includes(tag))).sort((x, y) => thing(x.itemId).price - thing(y.itemId).price)[0]
    if (worst && better.price > thing(worst.itemId).price * 1.3) go({ op: 'menu', slotId: worst.slot.id, items: worst.slot.menu.map(itemId => (itemId === worst.itemId ? better.itemId : itemId)) })
    // An hour over the dearest batch, now and then.
    const pot = sim.slots.filter(slot => slot.status === 'working' && !slot.tended && slot.count >= 4).sort((a, b) => (book.catalog.find(item => item.id === b.itemId)?.price ?? 0) * b.count - (book.catalog.find(item => item.id === a.itemId)?.price ?? 0) * a.count)[0]
    if (pot && sim.ap > 2 && rand() < 0.5) go({ op: 'tend', slotId: pot.id })
    // What there is plenty of from the hills goes into the rest.
    for (const slot of sim.slots.filter(one => one.status === 'working' && !one.tended && kindOf(one.id).kind === 'craft')) { const spice = spicesAt(sim, book).find(one => one.have > 6); if (spice) go({ op: 'tend', slotId: slot.id, itemId: spice.item.id }) }
  }
  // What is over: one with care gives some away at the door for the name of it and sends the rest to the pedlar; one without, whichever.
  for (let n = 0; n < 4 && (book.patrons.lots || book.patrons.alms) && does(); n++) {
    const spare = spareWays(sim, book, seedBase)
    const ways = (spare?.ways ?? []).filter(way => way === 'alms' || way === 'lot')
    const way = careful ? ways.find(one => one === 'alms') ?? ways[0] : ways[Math.floor(rand() * ways.length)]
    if (!way || !go({ op: way === 'alms' ? 'alms' : 'sell_stock', itemId: spare.itemId, count: spare.count })) break
  }
}
/**
 * What money left over does for the people of the house, as a player who looks after them would have it: what the shop,
 * the merchant and an auction have, each thing on whoever it suits, a lesson, a present for the one they like best.
 */
function bringUp(sim, book, go, { dear, spare, seedBase }) {
  const base = eventMoneyBase(book, sim.day)
  for (const offer of marketOf(sim, book, base, seedBase)?.offers ?? []) {
    const stance = offer.what === 'dust' || offer.what === 'core' ? 'generous' : 'fair'
    const price = offer.limit ? bidOf(offer, stance) : offer.price
    if (!offer.done && ['gear', 'dust', 'core', 'insight', 'token'].includes(offer.what) && spare() > price * (offer.what === 'core' ? 1 : 1.3)) go({ op: 'trade', offer: offer.id, stance })
  }
  for (const { item, price, sold } of shelfOf(sim, book, base, seedBase)) if (!sold && spare() > price * 1.5) go({ op: 'buy_gear', gear: item.id })
  for (const item of (sim.gear?.own ?? []).map(id => gearById(book, id)).filter(item => GEAR_SLOTS.includes(item?.slot) && bearerOf(sim, item.id) === null).sort((a, b) => b.grade - a.grade)) {
    const stat = SIM_STATS.reduce((best, id) => ((item.stats[id] ?? 0) > (item.stats[best] ?? 0) ? id : best))
    const who = [...crewOf(sim, book)].sort((a, b) => statOf(sim, book, b.name, stat) - statOf(sim, book, a.name, stat)).find(person => (gearById(book, wornBy(sim, person.name)[item.slot])?.grade ?? 0) < item.grade)
    if (who) go({ op: 'wear', who: who.name, slot: item.slot, gear: item.id })
  }
  if (!dear) return
  while (sim.insight > 0) if (!go({ op: 'study', who: dear.name })) break
  const yard = sim.slots.find(slot => slot.unlocked && book.slots.find(def => def.id === slot.id)?.kind === 'train')
  if (yard && sim.ap > 1 && spare() > base * 0.2) go({ op: 'train', slotId: yard.id, who: dear.name })
  const present = (book.gifts ?? []).filter(gift => spare() > gift.cost * 3).sort((a, b) => giftWorth(sim, book, dear.name, b).gain - giftWorth(sim, book, dear.name, a).gain || a.cost - b.cost)[0]
  if (present) go({ op: 'gift', who: dear.name, gift: present.id })
}

/** The table of the season laid, and whoever came in without a name served. */
function playSide(sim, book, go, { careful, does, rand, seedBase }) {
  const table = feastsOn(book) ? feastNow(sim, book) : null
  if (table) laidOn(sim, table.feast).forEach(({ dish, laid }, i) => {
    const what = laid || !does() ? null : dishChoices(sim, book, dish)[0]
    // Put by out of plenty; as the day comes near, out of whatever there is.
    if (what && (table.left <= 3 || what.count >= dish.count * 2.5)) go({ op: 'lay', id: table.feast.id, dish: i, itemId: what.itemId })
  })
  if (!vipNow(sim, book, seedBase) || !does()) return
  const piles = sim.stock.filter(pile => !pile.stale && !isStuff(book, pile.itemId))
  const pile = (careful && piles.find(one => suits(vipNow(sim, book, seedBase), one))) || piles[Math.floor(rand() * piles.length)]
  if (pile) go({ op: 'treat', itemId: pile.itemId, star: pile.star })
}

/** A day out when there is the food, the hour and somebody to spare: to the farthest place open, taking what is sure when there is little to eat. */
function playTrek(sim, book, go, { careful, does, rand, seedBase }) {
  if (trekBars(sim, book) || sim.ap < TREK.ap || rand() > (careful ? 0.5 : 0.25) || !does()) return
  const free = crewOf(sim, book).filter(person => canWork(sim, book, person.name) && (sim.cast[person.name].energy ?? 0) > 1)
  // Whoever has no post goes first: a place left empty for the day costs more than it brings.
  const spare = free.filter(person => !sim.slots.some(slot => crewAt(slot).includes(person.name)))
  const crew = (spare.length ? [...spare] : free.filter(person => !sim.slots.some(slot => slot.staff === person.name && ['craft', 'service'].includes(book.slots.find(def => def.id === slot.id)?.kind)))).sort((a, b) => statOf(sim, book, b.name, 'arms') + statOf(sim, book, b.name, 'wits') - statOf(sim, book, a.name, 'arms') - statOf(sim, book, a.name, 'wits')).slice(0, 2).map(person => person.name)
  const open = areasNow(sim, book).filter(one => !one.why)
  const { area } = open[Math.floor(rand() * open.length)]
  const food = Math.min(foodAt(sim, book), area.stops), salves = Math.min(1, salvesAt(sim, book))
  if (!crew.length || food < 2) return
  const picks = []
  for (;;) {
    const { next } = walkRoad(sim, book, { area: area.id, crew, food, salves, picks }, seedBase)
    if (!next) break
    const like = { search: 3, gather: careful ? 2 : 3, fight: 1, rest: 0 }
    const best = like[next.ways[1]] > like[next.ways[0]] ? 1 : 0
    picks.push(next.able[best] ? best : 1 - best)
  }
  go({ op: 'trek', area: area.id, crew, food, salves, picks })
  if (sim.out?.met) {
    const meal = mealsFor(sim, book, sim.out.met)[0]
    if (meal) go({ op: 'tame', itemId: meal.pile.itemId })
  }
}

/** What lives with the house seen to: fed, petted with an hour over, let grow, put where it does most. */
function playBeasts(sim, book, go, { careful, does }) {
  for (const { id } of [...beastsOf(sim)]) {
    const meal = mealsFor(sim, book, id)[0]
    if (meal && does()) go({ op: 'feed', beast: id, itemId: meal.pile.itemId })
    if (careful && sim.ap > 1 && does()) go({ op: 'pet', beast: id })
    if (nextForm(sim, book, id)?.ready) go({ op: 'evolve', beast: id })
    const places = postsFor(sim, book, id)
    if (places.length && !beastsOf(sim).find(one => one.id === id).post) go({ op: 'post_beast', beast: id, slotId: places[0].id })
  }
}

/** The notices on the wall seen to: a 头目 in person when it looks likely, the rest by whoever is best at it, or in person with an hour over. */
function playWall(sim, book, go, { careful, does }) {
  const posted = name => Number(sim.slots.some(slot => crewAt(slot).includes(name)))
  for (const { bounty, event, rest, sent } of wallNow(sim, book)) {
    if (rest || sent || sim.ap < 1 || !does()) continue
    const [send, own] = event.options
    const mine = chanceFor(sim, book, own)
    if (bounty.boss) {
      // A fight fought in person with three of the house along goes better than the bare roll of the keeper's.
      if (mine >= (careful ? 35 : 20)) go({ op: 'bout', kind: 'hunt', id: bounty.id })
      continue
    }
    const who = sendable(sim, book, send).map(one => ({ name: one.name, chance: chanceFor(sim, book, send, one.name) })).sort((a, b) => b.chance - a.chance || posted(a.name) - posted(b.name))[0]
    if (who && who.chance >= (careful ? 45 : 25)) go({ op: 'hunt', id: bounty.id, who: who.name })
  }
  const forge = forgeOn(book) ? forgeOf(sim, book) : null
  if (forge && !crewAt(forge).length && does()) go({ op: 'fill_posts' })
}

/** A day's doings in the shadow books: loads by whoever is good at it, a job when it looks likely, money for those held. */
function playShadow(sim, book, go, { bold, seedBase }) {
  const base = eventMoneyBase(book, sim.day)
  const keep = (currentGoalOf(book, sim.day)?.target ?? 0) * 0.5
  for (const { who } of shadowOf(sim).held) {
    const side = pleaders(sim, book).find(one => (sim.rep[one.id] ?? 0) > HELD.rep + 15)
    if (sim.funds - ransomOf(sim, who, base) > keep) go({ op: 'ransom', who })
    else if (side) go({ op: 'plead', who, side: side.id })
  }
  if (heatOf(sim) >= 30 && mayHush(sim)) go({ op: 'hush' })
  for (const side of book.factions ?? []) if ((sim.rep[side.id] ?? 0) < -35 && sim.funds > keep) go({ op: 'amends', who: side.id })
  // Nobody goes on with what makes a mortal enemy of a side but for the pay of it.
  const bears = one => one.rep.every(item => !item.minus || repOf(sim, book, item.faction) > (bold ? -55 : -30))
  const offer = lodgerOffer(sim, book, seedBase)
  if (offer && bold) go({ op: 'lodge', id: offer.id })
  // Those who are not at a post first: whoever brings the money in is missed.
  const posted = who => Number(sim.slots.some(slot => crewAt(slot).includes(who)))
  const able = () => ableTonight(sim, book).sort((a, b) => posted(a) - posted(b) || Math.max(statOf(sim, book, b, 'arms'), statOf(sim, book, b, 'wits')) - Math.max(statOf(sim, book, a, 'arms'), statOf(sim, book, a, 'wits')))
  if (bold && heatOf(sim) < HEAT_AT.raid - 10 && jobsThisSeason(sim, book) < 2) {
    const job = book.ventures.jobs.filter(one => !jobWait(sim, one.id) && bears(one)).map(one => ({ one, terms: jobTerms(sim, book, one, able().slice(0, 3)) })).sort((a, b) => b.terms.chance - a.terms.chance)[0]
    if (job?.terms.chance >= 60) go({ op: 'job', id: job.one.id, crew: able().slice(0, 3) })
    else if (job) go({ op: 'scout', id: job.one.id })
  }
  for (let n = shadowOf(sim).runs.length; n < (bold ? 2 : 1) && heatOf(sim) < (bold ? HEAT_AT.raid - 5 : HEAT_AT.search - 18); n++) {
    const who = able()[0]
    const load = who && book.ventures.goods.filter(bears).map(one => ({ one, terms: runTerms(sim, book, one.id, who, base) })).filter(({ terms }) => sim.funds - terms.cost > keep * 0.6).sort((a, b) => (b.terms.pay * (1 - b.terms.risk / 100) - b.terms.cost) / b.terms.days - (a.terms.pay * (1 - a.terms.risk / 100) - a.terms.cost) / a.terms.days)[0]
    if (!load || !go({ op: 'run', id: load.one.id, who })) break
  }
}

/** The games of a check, one at a time, so a page can show how far it is and stop: for (const game of trialGames(book)) … */
export function* trialGames(raw, runs = TRIAL_RUNS) {
  const book = trialBook(raw)
  for (let n = 0; n < runs; n++) yield playGame(book, n, kindOfGame(n), shadowOfGame(n))
}

/**
 * What the games came to. → { runs, days, endings: [{ id, count, early }] (every ending of the card's, the plain one if
 * reached), never: [ids], lost (games ending badly), short: { games, day }, drawsPerWeek, four: { games, day }, unseen: [event ids] }
 */
export function tally(raw, games) {
  const book = trialBook(raw)
  const mean = list => (list.length ? Math.round(list.reduce((sum, n) => sum + n, 0) / list.length) : 0)
  const all = [...(book.endings ?? []), PLAIN_ENDING]
  const endings = hasEndings(book) ? all.map(ending => {
    const hit = games.filter(game => (ending.kind === 'bond' ? game.bond : game.ending) === ending.id)
    return { id: ending.id, name: ending.name, kind: ending.kind, count: hit.length }
  }).filter(ending => ending.id !== PLAIN_ENDING.id || ending.count) : []
  const bad = new Set(endings.filter(ending => ending.kind === 'bad').map(ending => ending.id))
  const days = games.reduce((sum, game) => sum + game.day, 0)
  const short = games.filter(game => game.short)
  const four = games.filter(game => game.four)
  return {
    runs: games.length,
    endings,
    never: endings.filter(ending => !ending.count).map(ending => ending.id),
    lost: games.filter(game => bad.has(game.ending)).length,
    short: { games: short.length, day: mean(short.map(game => game.short)) },
    drawsPerWeek: days ? Math.round((games.reduce((sum, game) => sum + game.draws, 0) / days) * 70) / 10 : 0,
    four: { games: four.length, day: mean(four.map(game => game.four)) },
    unseen: (book.events ?? []).filter(event => !event.builtin && !games.some(game => game.seen[event.id])).map(event => event.id),
  }
}

/**
 * What in a book points at nobody or nothing: [{ in: 'event' | 'ending', id, title, kind: 'who' | 'faction' | 'tier' |
 * 'flag' | 'ending' | 'slot', name }]. A flag counts as there when some effect, or the game's own words, can set it.
 */
export function simProblems(book) {
  const out = []
  const people = new Set([...(book.cast ?? []).map(one => one.name), ...memberNames(book), ...(book.recruits ?? []).map(one => one.name)])
  const tiers = new Set(factionTiersOf(book).map(tier => tier.name))
  const effects = (book.events ?? []).flatMap(event => [...event.ignore, ...event.options.flatMap(option => [...option.win, ...(option.lose ?? [])])])
  // Some are there from the opening (starts), some come of two clues put together (mystery.js).
  const flags = new Set([...effects.filter(effect => effect.id === 'flag' && !effect.minus).map(effect => effect.name), ...(book.starts ?? []).flatMap(one => one.flags), ...(book.mysteries ?? []).flatMap(one => one.links.map(link => link.flag))])
  const endings = new Set((book.endings ?? []).map(ending => ending.id))
  const slots = new Set((book.slots ?? []).map(slot => slot.id))
  const look = (where, item, title) => {
    const said = (kind, name) => { if (!out.some(one => one.id === item.id && one.kind === kind && one.name === name)) out.push({ in: where, id: item.id, title, kind, name }) }
    const person = name => { if (name && !people.has(name)) said('who', name) }
    const tier = want => {
      const name = typeof want === 'string' ? want.replace(/^[<>]=\s*/, '') : ''
      if (name && !tiers.has(name) && !Number.isFinite(Number(name))) said('tier', name)
    }
    const asks = when => {
      Object.keys(when?.bond ?? {}).forEach(person)
      ;(when?.staff ?? []).forEach(person)
      for (const [ref, want] of Object.entries(when?.rep ?? {})) {
        if (!factionById(book, ref)) said('faction', ref)
        tier(want)
      }
      if (when?.sides) tier(when.sides.tier)
      if (when?.noneBelow) tier(when.noneBelow)
      for (const flag of when?.flags ?? []) if (!flags.has(flag)) said('flag', flag)
    }
    person(item.who)
    asks(item.when)
    for (const effect of [...(item.ignore ?? []), ...(item.options ?? []).flatMap(option => [...option.win, ...(option.lose ?? [])])]) {
      person(effect.who)
      if (effect.id === 'rep' && !factionById(book, effect.faction)) said('faction', effect.faction)
      if (effect.id === 'ending' && !endings.has(effect.ending)) said('ending', effect.ending)
      if (effect.id === 'damage' && effect.slot && !slots.has(effect.slot)) said('slot', effect.slot)
      if (effect.id === 'gear' && !(book.gear ?? []).some(one => one.id === effect.gear)) said('gear', effect.gear)
    }
    const ids = new Set(['runs', 'jobs', ...[...(book.ventures?.goods ?? []), ...(book.ventures?.jobs ?? [])].map(one => one.id)])
    for (const id of Object.keys(item.when?.did ?? {})) if (!ids.has(id)) said('venture', id)
    for (const option of item.options ?? []) asks(option.when)
  }
  for (const event of book.events ?? []) look('event', event, event.title)
  for (const ending of book.endings ?? []) look('ending', ending, ending.name)
  // 暗账: whom it pleases, angers and is minded by.
  for (const one of [...(book.ventures?.goods ?? []), ...(book.ventures?.jobs ?? [])]) for (const item of one.rep) if (!factionById(book, item.faction)) out.push({ in: 'venture', id: one.id, title: one.name, kind: 'faction', name: item.faction })
  for (const mind of book.ventures?.minds ?? []) if (!people.has(mind.who)) out.push({ in: 'venture', id: mind.on, title: book.ventures.name ?? '暗账', kind: 'who', name: mind.who }) // i18n-ignore: what the card calls it
  if (book.ventures?.law && !factionById(book, book.ventures.law)) out.push({ in: 'venture', id: 'law', title: book.ventures.name ?? '暗账', kind: 'faction', name: book.ventures.law }) // i18n-ignore: what the card calls it
  return out
}
