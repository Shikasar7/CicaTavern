// @ts-check
// 装备 (docs/2026-12-15_模拟经营重设计 第 12 节): what people of the venue carry. Two places each: a 家伙, which adds to
// what they can do, and a 饰物, with an effect of its own. The card names the things and their grade; what a grade comes to
// is here, so no card can write one that is too much. There is one of each. `sim.gear` = { own: [ids], worn: { name:
// { tool, charm } } } ('' is the keeper). What is worn is read in crew.js (statOf, charmLevel). Pure: no DOM, no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { SIM_STATS, inCrew, pathOn } from './crew.js'

export const GEAR_SLOTS = ['tool', 'charm']
/** 粗 好 精 绝: points a 家伙 adds in all, how much a 饰物 does (1 to 3), the price as a share of the small 考核. The best is never sold. */
const POINTS = [2, 3, 5, 7]
const LEVELS = [1, 2, 2, 3]
const PRICES = [0.15, 0.35, 0.8, 1.6]
const RESALE = 0.4
/** What a 饰物 can do, each where the rules already reckon it: by level 1, 2, 3. */
export const CHARMS = {
  ease: [4, 3, 2], // at a post, every so many days one that does not tire them
  quick: [4, 3, 2], // every so many days their place is a day ahead
  fine: [0.08, 0.15, 0.25], // likelier a better make
  greet: [0.08, 0.15, 0.25], // what their place takes
  luck: [1, 2, 3], // sent to do something, on the roll
  ward: [1, 2, 3], // days less in bed
  learn: [0.25, 0.5, 1], // more experience
  dear: [0.2, 0.4, 0.6], // bonds grow faster
  fresh: [1, 2, 3], // at a post, dishes in the store keep so many days longer (where goods are sold by the guest)
  face: [3, 2, 1], // at a post, every so many days their own side thinks better of the venue
}
export const CHARM_IDS = Object.keys(CHARMS)
/**
 * 信物: what only one person can carry, given once their 心结 is undone (an event's `gear`). Five points and a power of its
 * own, at work while they are at a post: crowd, more guests; shield, a 危机 turned away once in SHIELD_DAYS; watch, a
 * better guard; safe, who is hurt is back sooner; heal, one who rests gets up a day sooner; mend, what is broken put
 * right; steady, their own side's anger halved; temper, every side's less; reroll, a failure rolled again; grace, guests
 * warm faster; ears, what is hidden heard; haul, goods cost less; spare, a day no one tires; fame; price, goods of `tag`
 * sell dearer; calm, unpaid wages forgiven; tireless; duty, the 考核 takes less; forage, something brought in; swift, sent
 * without tiring; lore, all at work learn faster.
 */
export const POWERS = ['crowd', 'shield', 'watch', 'safe', 'heal', 'mend', 'steady', 'temper', 'reroll', 'grace', 'ears', 'haul', 'spare', 'fame', 'price', 'calm', 'tireless', 'duty', 'forage', 'swift', 'lore']
export const SHIELD_DAYS = 7
const MAX_GEAR = 120
const SHELF_DAYS = 3
const SHELF_SIZE = 4

const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback

/**
 * The things a card writes: { id, name, slot, grade, stat?: 'arms' | ['arms', 'host'], effect?, note?, start? }.
 * → the same with `stats` (what it adds) worked out, and for a 饰物 its `level`.
 */
export function cleanGear(raw) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).filter(item => item && typeof item === 'object' && clip(item.name, 16)).slice(0, MAX_GEAR).map((item, i) => {
    const keep = item.slot === 'keep' && clip(item.who, 24) && POWERS.includes(item.power)
    const slot = keep ? 'keep' : item.slot === 'charm' ? 'charm' : 'tool'
    const grade = keep ? 3 : Math.max(1, Math.min(4, Math.round(Number(item.grade)) || 1))
    const stat = [...new Set([item.stat].flat().filter(id => SIM_STATS.includes(id)))].slice(0, 2)
    const points = slot !== 'charm' ? POINTS[grade - 1] : grade >= 3 ? 1 : 0
    const on = slot !== 'charm' && !stat.length ? ['host'] : stat
    const stats = !points || !on.length ? {} : on.length === 1 || points === 1 ? { [on[0]]: points } : { [on[0]]: Math.ceil(points / 2), [on[1]]: Math.floor(points / 2) }
    return {
      id: cleanId(item.id, `gear-${i + 1}`), name: clip(item.name, 16), slot, grade, ...(on.length ? { stat: on } : {}), stats,
      ...(slot === 'charm' ? { effect: CHARM_IDS.includes(item.effect) ? item.effect : 'ease', level: LEVELS[grade - 1] } : {}),
      ...(keep ? { who: clip(item.who, 24), power: item.power, ...(clip(item.tag, 10) ? { tag: clip(item.tag, 10) } : {}) } : {}),
      ...(clip(item.note, 60) ? { note: clip(item.note, 60) } : {}),
      ...(item.start === true && !keep ? { start: true } : {}),
      // Had only from what happens, never for money.
      ...(item.gift === true && !keep ? { gift: true } : {}),
    }
  }).filter(item => !seen.has(item.id) && seen.add(item.id))
}

export const gearById = (book, id) => (book?.gear ?? []).find(item => item.id === id) ?? null
export const ownsGear = (sim, id) => (sim?.gear?.own ?? []).includes(id)
/** Whether a thing is the house's, or on its way to being: on the fire of its forge (forge.js). */
export const comingGear = (sim, id) => ownsGear(sim, id) || (sim?.slots ?? []).some(slot => slot.work?.gear === id)
/** Who has a thing on: a name, '' for the keeper, null for no one. */
export function bearerOf(sim, id) {
  for (const [who, on] of Object.entries(sim?.gear?.worn ?? {})) if (GEAR_SLOTS.some(slot => on?.[slot] === id)) return who
  return null
}
export const gearPrice = (item, moneyBase) => Math.max(5, Math.round(moneyBase * PRICES[item.grade - 1]))
export const gearResale = (item, moneyBase) => Math.max(2, Math.round(gearPrice(item, moneyBase) * RESALE))

/** 强化 (forge.js) of what is still there. */
function plusKept(sim, own) {
  const plus = Object.fromEntries(Object.entries(sim.gear?.plus && typeof sim.gear.plus === 'object' ? sim.gear.plus : {}).filter(([id, n]) => own.includes(id) && Number.isInteger(n) && n > 0 && n <= 9))
  return Object.keys(plus).length ? { plus } : {}
}

/** A board's things put right (in place): what the card has no more is gone, and so is what those who left had on. */
export function syncGear(sim, book) {
  if (!book?.gear?.length) {
    delete sim.gear
    return
  }
  const known = id => Boolean(gearById(book, id))
  const own = Array.isArray(sim.gear?.own) ? sim.gear.own : book.gear.filter(item => item.start).map(item => item.id)
  const worn = {}
  const taken = new Set()
  for (const [who, on] of Object.entries(sim.gear?.worn && typeof sim.gear.worn === 'object' ? sim.gear.worn : {})) {
    if (who && !inCrew(sim, book, who)) continue
    const kept = Object.fromEntries(GEAR_SLOTS.filter(slot => own.includes(on?.[slot]) && gearById(book, on[slot])?.slot === slot && !taken.has(on[slot]) && taken.add(on[slot])).map(slot => [slot, on[slot]]))
    if (Object.keys(kept).length) worn[who] = kept
  }
  // A 信物 is on its owner whenever they work here, and kept for them when they do not.
  for (const item of book.gear) if (item.slot === 'keep' && own.includes(item.id) && inCrew(sim, book, item.who)) worn[item.who] = { ...worn[item.who], keep: item.id }
  sim.gear = { own: [...new Set(own.filter(known))], worn, ...(sim.gear?.shelf ? { shelf: sim.gear.shelf } : {}), ...(sim.gear?.last ? { last: sim.gear.last } : {}), ...plusKept(sim, own) }
}

/** The 信物 the card has for someone, or null. */
export const keepsakeOf = (book, who) => (book?.gear ?? []).find(item => item.slot === 'keep' && item.who === who) ?? null
/** A power that works once in so many days: whether it may today; `noteUse`, that it did (in place). */
export const mayUse = (sim, power, day, every) => day - (sim.gear?.last?.[power] ?? -99) >= every
export function noteUse(sim, power, day) {
  sim.gear = { ...sim.gear, last: { ...(sim.gear.last ?? {}), [power]: day } }
}

/** A thing comes to the venue (in place). → whether it is new there. */
export function gainGear(sim, book, id) {
  if (!gearById(book, id)) return false
  if (!sim.gear) syncGear(sim, book)
  if (ownsGear(sim, id)) return false
  sim.gear = { ...sim.gear, own: [...sim.gear.own, id] }
  if (gearById(book, id).slot === 'keep') syncGear(sim, book)
  return true
}

/** Puts a thing on someone (off whoever had it), or with no `id` takes off what is in `slot` (in place). → whether anything changed. */
export function wearGear(sim, book, who, slot, id = '') {
  const item = id ? gearById(book, id) : null
  if ((who && !inCrew(sim, book, who)) || !sim.gear || (id && (!item || !ownsGear(sim, id)))) return false
  const place = item ? item.slot : slot
  if (!GEAR_SLOTS.includes(place) || (sim.gear.worn[who]?.[place] ?? '') === id) return false
  const worn = Object.fromEntries(Object.entries(sim.gear.worn).map(([name, on]) => [name, Object.fromEntries(Object.entries(on).filter(([, one]) => !id || one !== id))]))
  worn[who] = { ...(worn[who] ?? {}) }
  if (id) worn[who][place] = id
  else delete worn[who][place]
  sim.gear = { ...sim.gear, worn: Object.fromEntries(Object.entries(worn).filter(([, on]) => Object.keys(on).length)) }
  return true
}

/** The best grade to be had for money today (where a card has a forge the best but one is not: it is made, or won): more as the venue is better known and the year goes on. @param {any} sim @param {any} [book] */
export const gradeFor = (sim, book = null) => ((sim.day >= 28 || (sim.fameLevel ?? 1) >= 6) && !book?.blueprints ? 3 : sim.day >= 8 || (sim.fameLevel ?? 1) >= 3 ? 2 : 1)

/** What is for sale this time round (the same for SHELF_DAYS, kept as it was once something is bought): [{ item, price, sold }]. */
export function shelfOf(sim, book, moneyBase, seedBase = 'sim') {
  if (!book?.gear?.length) return []
  const round = Math.floor((sim.day - 1) / SHELF_DAYS)
  const ids = sim.gear?.shelf?.round === round ? sim.gear.shelf.ids : drawnFrom(sim, book, randomFrom(seedOf('sim-shelf', seedBase, String(round))), SHELF_SIZE, 1, gradeFor({ ...sim, day: round * SHELF_DAYS + 1 }, book))
  return ids.map(id => gearById(book, id)).filter(Boolean).map(item => ({ item, price: Math.round(gearPrice(item, moneyBase) * (pathOn(sim, 'doors') ? 0.9 : 1)), sold: comingGear(sim, item.id) }))
}
export const shelfLeft = day => SHELF_DAYS - ((day - 1) % SHELF_DAYS)
export function keepShelf(sim, ids) {
  sim.gear = { ...sim.gear, shelf: { round: Math.floor((sim.day - 1) / SHELF_DAYS), ids } }
}

/** So many things not at the venue yet, of the grades asked for, by the roll. `also`: one that counts as not there (just bought). */
export function drawnFrom(sim, book, rand, count, least, most, also = '') {
  const pool = (book.gear ?? []).filter(item => item.slot !== 'keep' && !item.gift && item.grade >= least && item.grade <= most)
  const out = []
  while (pool.length && out.length < count) {
    const [item] = pool.splice(Math.floor(rand() * pool.length), 1)
    if (!comingGear(sim, item.id) || item.id === also) out.push(item.id)
  }
  return out
}
