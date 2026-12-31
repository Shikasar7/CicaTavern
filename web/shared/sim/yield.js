// @ts-check
// 成批生产 (creator-kit/tutorial/04a-模拟经营.md): a card that writes `production` grows and makes by the batch. A
// 培育 place is so many plots, a 加工 one a pot of so many; each keeps a 单子 (`slot.order`: what it makes), and whoever is
// posted there sows and makes it again by themselves for as long as there is money and stuff for it. The keeper's own
// time is only spent where nobody is posted, or to see to a batch in person (`tended`). Without `production` nothing
// here is used. Pure, shared by the page and the server: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { beastHelp } from './beasts.js'
import { CHARMS } from './gear.js'
import { HANDS, canWork, charmLevel, crewAt, handsAt, makeBonus, powerAt, rapportAt, statOf } from './crew.js'
import { collectSimBonuses } from './effects.js'
import { noteMade } from './renown.js'
import { givesSum } from './sides.js'
import { addStockItem, countOf, takeMany } from './stock.js'

export const batchOn = book => Boolean(book?.production)

const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return value !== null && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
const part = (value, least, most, fallback) => {
  const n = Number(value)
  return value !== null && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}

/** { perPlot, goodHarvest, peak, start }: how much a plot brings, how often a batch comes out double, how often one of the best; what is in the store on the first day. */
export function cleanProduction(raw) {
  if (!raw || typeof raw !== 'object') return null
  const start = (Array.isArray(raw.start) ? raw.start : []).slice(0, 8).map(one => ({ item: String(one?.item ?? '').trim().slice(0, 24), count: whole(one?.count, 1, 30, 4) })).filter(one => one.item)
  return { perPlot: whole(raw.perPlot, 1, 6, 2), goodHarvest: part(raw.goodHarvest, 0, 0.5, 0.1), peak: part(raw.peak, 0, 0.3, 0.05), ...(start.length ? { start } : {}) }
}
/** `{ base, perLevel }` as a place writes it (its plots, its pot, its menu, its seats); a part of one a level will do. */
export const cleanGrowth = (raw, fallback, most = 40) => ({ base: whole(raw?.base, 1, most, fallback.base), perLevel: part(raw?.perLevel, 0, most, fallback.perLevel) })
export const PLOTS = { base: 4, perLevel: 2 }
export const BATCH = { base: 4, perLevel: 2 }
export const grownBy = (growth, level) => Math.floor(growth.base + growth.perLevel * (Math.max(1, level || 1) - 1))

/** What a 地契 already bought back adds to a place (deeds.js keeps the list on the board). */
const fromDeeds = (sim, book, key, slotId) => (book?.deeds ?? []).reduce((sum, deed) => ((sim?.deeds ?? []).includes(deed.id) ? sum + (deed.opens[key]?.[slotId] ?? 0) : sum), 0)
/** At the top level, and by the way that makes more: two plots over. */
const MORE = 2
/** How many plots a 培育 place has now. */
export const plotsAt = (slot, def, sim, book) => grownBy(def?.plots ?? PLOTS, slot?.level) + fromDeeds(sim, book, 'plots', slot?.id) + ((slot?.level || 1) >= 5 ? MORE : 0) + (slot?.path === 'wide' ? MORE : 0) + beastHelp(sim, book, 'harvest', slot?.id)
/** How many a 加工 place makes at once. */
export const batchAt = (slot, def, sim, book) => grownBy(def?.batch ?? BATCH, slot?.level) + fromDeeds(sim, book, 'plots', slot?.id) + ((slot?.level || 1) >= 5 ? MORE : 0) + beastHelp(sim, book, 'harvest', slot?.id)

/** How many of a thing a pot of so many makes: of the dearest kind only half. */
export const potFor = (item, batch) => (item?.tier === 'rare' ? Math.ceil(batch / 2) : batch)

/** Days a thing takes at a place: one fewer from level 4, and by the quick way; a batch never less than half of what it takes. */
export const daysAt = (slot, item, flat = 0, book = null) => Math.max(batchOn(book) ? Math.ceil(item.days / 2) : 1, item.days - flat - ((slot?.level || 1) >= 4 ? 1 : 0) - (slot?.path === 'quick' ? 1 : 0))
/** What making or growing a thing costs today (信物 haul: less, with its owner at work). */
export const costFor = (sim, book, item) => Math.max(1, Math.round((item?.cost ?? 0) * (powerAt(sim, book, 'haul') ? 0.85 : 1) * Math.max(0.5, 1 + givesSum(sim, book, 'costs'))))

/** How good the hands at a place are at a better make, with all that helps them there. */
export const handOf = (sim, book, slot) => handsAt(sim, book, slot, 'craft').reduce((sum, name, i) => sum + (canWork(sim, book, name) ? HANDS[i] * (makeBonus(statOf(sim, book, name, 'craft')) + (CHARMS.fine[charmLevel(sim, book, name, 'fine') - 1] ?? 0)) : 0), 0) + (slot.path === 'careful' || slot.path === 'rich' ? 0.2 : 0) + (rapportAt(sim, book, slot)?.gain ?? 0) + givesSum(sim, book, 'quality', slot.id)

const itemOf = (book, ref) => (book?.catalog ?? []).find(item => item.id === ref || item.name === ref) ?? null
/** Whether the house knows how to make a thing: one that takes a 方子 only once it has it. */
export const knows = (sim, item) => Boolean(item) && (!item.lockedByRecipe || (sim?.unlockedRecipes ?? []).includes(item.id) || (sim?.unlockedRecipes ?? []).includes(item.name))
/**
 * Whether a place takes a thing at all: one whose `makes` names it (its id, its name or one of its tags), or any
 * when the card says nothing (酒窖 brews, 菜畦 grows; user 2026-12-17: 为什么菜地能酿酒，酒窖能种菜).
 */
export const fitsPlace = (def, item) => Boolean(item) && (!def?.makes?.length || def.makes.some(one => one === item.id || one === item.name || (item.tags ?? []).includes(one)))
/** What can be put on the 单子 of a place: crops at a 培育 one, products at a 加工 one, what the house knows. */
export const makeable = (sim, book, def) => (book?.catalog ?? []).filter(item => (def?.kind === 'grow' ? item.kind !== 'product' : def?.kind === 'craft' && item.kind === 'product') && fitsPlace(def, item) && knows(sim, item))

/** Stuff for the pot: the thing itself, not gone off. */
export const stuffFor = item => pile => (pile.itemId === item.from || pile.name === item.from) && !pile.stale
/** Whether someone who can work today is posted at a place. */
export const staffed = (sim, book, slot) => crewAt(slot).some(name => canWork(sim, book, name))

/**
 * How a batch of a place's 单子 would go now: { item, count (plots, or what comes out of the pot), cost, days, stalled }.
 * `stalled`: why not: 'funds', 'stock' (nothing to make it of), 'hands' (nobody posted), or '' when it would. null with
 * nothing on the 单子, or the place not free.
 */
export function batchPlan(sim, book, slot, { byKeeper = false, item: asked = null, flat = collectSimBonuses(sim, book).growFlat } = {}) {
  const def = (book?.slots ?? []).find(one => one.id === slot?.id)
  const item = asked ?? itemOf(book, slot?.order?.itemId)
  if (!item || !slot.unlocked || slot.damaged > 0 || slot.status !== 'idle' || !makeable(sim, book, def).includes(item)) return null
  const each = costFor(sim, book, item)
  const room = def.kind === 'grow' ? plotsAt(slot, def, sim, book) : potFor(item, batchAt(slot, def, sim, book))
  const stuff = def.kind === 'craft' && item.from ? countOf(sim.stock, stuffFor(item)) : room
  const count = Math.min(room, stuff, Math.floor(sim.funds / each))
  const stalled = !staffed(sim, book, slot) && !byKeeper ? 'hands' : stuff < 1 ? 'stock' : count < 1 ? 'funds' : ''
  return { item, count: stalled === 'hands' ? Math.max(0, count) : count, cost: each * Math.max(0, count), days: daysAt(slot, item, flat, book), stalled }
}

/**
 * Starts a batch of what is on a place's 单子 (in place), if there is someone, money and stuff for it; else notes why not
 * on the place (`slot.stalled`). `byKeeper`: the keeper does it in person, for a point of their time, where nobody is
 * posted. → the plan it went by, or null.
 */
export function startBatch(sim, book, slot, { byKeeper = false, flat = collectSimBonuses(sim, book).growFlat } = {}) {
  // A 单子 the place no longer takes (one put on before the card said what each place makes): taken off, so the
  // place asks for a new one instead of standing still unsaid.
  const def = (book?.slots ?? []).find(one => one.id === slot?.id)
  const ordered = slot?.order && (book?.catalog ?? []).find(item => item.id === slot.order.itemId)
  if (ordered && !fitsPlace(def, ordered)) {
    delete slot.order
    delete slot.stalled
    return null
  }
  const alone = !staffed(sim, book, slot)
  const plan = batchPlan(sim, book, slot, { byKeeper: byKeeper && alone && sim.ap >= 1, flat })
  if (!plan) return null
  if (plan.stalled) {
    slot.stalled = plan.stalled
    return null
  }
  const { item, count, cost, days } = plan
  if (alone) sim.ap -= 1
  sim.funds -= cost
  const used = item.kind === 'product' && item.from ? takeMany(sim.stock, stuffFor(item), count) : []
  delete slot.stalled
  delete slot.tended
  Object.assign(slot, { status: 'working', itemId: item.id, itemName: item.name, count, cuts: Math.max(0, (item.regrow ?? 1) - 1), daysLeft: days, totalDays: days, began: { day: sim.day, cost, used } })
  return plan
}

/** Whether a place's batch was only begun today and nothing done to it since: it can still be another. */
export const mayUndo = (sim, slot) => slot?.status === 'working' && slot.began?.day === sim.day && !slot.tended
/** Takes such a batch off again (in place): the money and the stuff go back where they came from. */
export function undoBatch(sim, slot) {
  sim.funds += slot.began.cost
  for (const pile of slot.began.used) addStockItem(sim.stock, pile, pile.count)
  clearPlace(slot)
}
function clearPlace(slot) {
  Object.assign(slot, { status: 'idle', itemId: '', itemName: '', daysLeft: 0, totalDays: 0 })
  delete slot.count
  delete slot.cuts
  delete slot.began
}

/** Every place that has a 单子 and stands idle with someone there goes on with it (in place). → [{ slotId, item, count, cost }] */
export function keepGoing(sim, book) {
  if (!batchOn(book)) return []
  const out = []
  const flat = collectSimBonuses(sim, book).growFlat
  for (const slot of sim.slots ?? []) {
    if (!slot.order || slot.status !== 'idle') continue
    const plan = startBatch(sim, book, slot, { flat })
    if (plan) out.push({ slotId: slot.id, item: plan.item, count: plan.count, cost: plan.cost })
  }
  return out
}

/** The make of one piece. `t` from 0 (no one, a bare place) to 1 (the best hands in the best place): one in five hundred of the best, up to twice what the card asks for. */
const SHARES = { three: [0.09, 0.35], two: [0.3, 0.4] }
const SKILL_FULL = 2.8
export const skillAt = (skill, level = 1) => Math.max(0, Math.min(1, (skill + 0.06 * (Math.max(1, level) - 1)) / SKILL_FULL))
export function unitOdds(skill, level = 1, peak = 0.05) {
  const t = skillAt(skill, level)
  const four = peak * (0.2 + 1.8 * t)
  const three = SHARES.three[0] + (SHARES.three[1] - SHARES.three[0]) * t
  const two = SHARES.two[0] + (SHARES.two[1] - SHARES.two[0]) * t
  return [1 - four - three - two, two, three, four]
}
export function rollUnitStar(rand, skill, level = 1, peak = 0.05) {
  const [, two, three, four] = unitOdds(skill, level, peak)
  const roll = rand()
  return roll < four ? 4 : roll < four + three ? 3 : roll < four + three + two ? 2 : 1
}

/**
 * Takes in what a place has ready (in place): each piece rolls its own make, by the place, the thing and the day alone,
 * and the whole batch may come out double. A changed 单子 takes precedence over another free cut.
 * → { slotId, itemId, name, stars: [how many of each], count, good, tended, step (renown.js noteMade) }, or null.
 */
export function harvestBatch(sim, book, slot, { seedBase = 'sim', bonuses = collectSimBonuses(sim, book) } = {}) {
  const item = itemOf(book, slot?.itemId) ?? itemOf(book, slot?.itemName)
  if (!slot || slot.status !== 'ready' || !item) return null
  const { perPlot, goodHarvest, peak } = book.production
  const rolls = key => randomFrom(seedOf('sim-harvest', seedBase, String(sim.day), slot.id, item.id, String(key)))
  const good = rolls('good')() < goodHarvest
  const count = (slot.count || 1) * (item.kind === 'product' ? 1 : perPlot) * (good ? 2 : 1)
  const skill = bonuses.qualityBonus + handOf(sim, book, slot) + 0.1 * beastHelp(sim, book, 'quality', slot.id)
  const stars = [0, 0, 0, 0]
  for (let i = 0; i < count; i++) stars[Math.min(4, rollUnitStar(rolls(i), skill, slot.level, peak) + (slot.tended ? 1 : 0)) - 1] += 1
  stars.forEach((n, i) => addStockItem(sim.stock, { itemId: item.id, name: item.name, star: i + 1, price: item.price, tags: item.tags }, n))
  const out = { slotId: slot.id, itemId: item.id, name: item.name, stars, count, good, ...(slot.tended ? { tended: true } : {}), step: noteMade(sim, item.id, count, book) }
  delete slot.tended
  if (slot.cuts > 0 && (!slot.order || slot.order.itemId === item.id)) {
    const days = daysAt(slot, item, bonuses.growFlat, book)
    Object.assign(slot, { status: 'working', cuts: slot.cuts - 1, daysLeft: days, totalDays: days })
    delete slot.began
  } else clearPlace(slot)
  return out
}

/** A place's batch, put right on a board from before there were any, or a damaged one (in place). */
export function mendBatch(slot, book) {
  if (!batchOn(book)) {
    for (const key of ['order', 'count', 'cuts', 'tended', 'stalled', 'began']) delete slot[key]
    return
  }
  if (slot.order && !itemOf(book, slot.order.itemId)) delete slot.order
  if (slot.status === 'idle') {
    delete slot.count
    delete slot.cuts
  } else {
    // What was sown one by one is one plot of it.
    if (!(Number.isInteger(slot.count) && slot.count > 0)) slot.count = 1
    if (!(Number.isInteger(slot.cuts) && slot.cuts >= 0)) slot.cuts = 0
    // The house goes on with what it was at.
    if (!slot.order && itemOf(book, slot.itemId)) slot.order = { itemId: slot.itemId }
  }
  if (slot.began && !(Number.isFinite(slot.began.day) && Number.isFinite(slot.began.cost) && Array.isArray(slot.began.used))) delete slot.began
  if (slot.tended !== true) delete slot.tended
  if (!['funds', 'stock', 'hands'].includes(slot.stalled)) delete slot.stalled
}
