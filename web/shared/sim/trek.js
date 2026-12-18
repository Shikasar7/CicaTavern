// 外出 (creator-kit/tutorial/04a-模拟经营.md): a card that writes `areas` has places the keeper can go out to for the better part
// of a day, with a few of the house along and so much to eat. It is walked a stop at a time, each with two ways to go at it;
// what comes of each is settled there and then by the roll of the day alone, so the page walks the same road the server does
// from the list of choices (`picks`). At the far end is whoever is master there, who goes up on the wall as a 头目 (bouts.js),
// and once beaten, something good. Pure, shared by the page and the server: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { chanceOf, judge, randomFrom, seedOf } from '../game/dice.js'
import { beastBars, beastDef, beastHelp, gainBeast, tasteOf } from './beasts.js'
import { wallOn } from './bouts.js'
import { canWork, charmLevel, dieOf, gradeOf, leavePlace, statOf } from './crew.js'
import { moveBond } from './factions.js'
import { albumHelp } from './ledger.js'
import { gainExp } from './staff.js'
import { countOf, takeMany } from './stock.js'
import { putAway, thingOf } from './stuff.js'

const MAX_AREAS = 8
/** What a day out takes of the keeper's time; a walk for its own sake, half of it. */
export const TREK = { ap: 2, stroll: 1, most: 3, exp: 15, bond: 2, walk: 5, share: 0.7 }
/** What can be done at a stop, how often each is to be had, and what of the food it takes. */
export const WAYS = { gather: { w: 3, food: 1 }, search: { w: 3, food: 1 }, fight: { w: 2, food: 1 }, rest: { w: 1, food: 2 } }
const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
const lines = (raw, most, max) => (Array.isArray(raw) ? raw : []).map(one => clip(one, max)).filter(Boolean).slice(0, most)

/**
 * A card's `areas`: [{ id, name, note?, grade? (the 品级 it takes), rank (1 to 3: how hard the rolls are), stops (3 to 6), finds: [{ item, w }],
 * spoils?: [{ item, w }] (off whoever bars the way), prize?: [{ item, count }] (at the far end, once its master is beaten), foes: [names],
 * beasts?: [ids], tales?: [lines], sights?: [lines] (what is to be seen, a stop each) }]. With a 地契 that opens it (`opens.areas`), only once that is bought.
 */
export function cleanAreas(raw, known, beasts = []) {
  const seen = new Set()
  const weighed = list => (Array.isArray(list) ? list : []).map(one => ({ item: known(clip(one?.item))?.id ?? '', w: whole(one?.w, 1, 20, 1) })).filter(one => one.item).slice(0, 8)
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_AREAS).map((item, i) => {
    const finds = weighed(item?.finds), spoils = weighed(item?.spoils)
    return {
      id: cleanId(item?.id, `area-${i + 1}`), name: clip(item?.name, 12), ...(clip(item?.note, 80) ? { note: clip(item.note, 80) } : {}),
      ...(whole(item?.grade, 0, 4, 0) ? { grade: whole(item.grade, 0, 4, 0) } : {}), rank: whole(item?.rank, 1, 3, 1), stops: whole(item?.stops, 3, 6, 4),
      finds, spoils: spoils.length ? spoils : finds,
      prize: (Array.isArray(item?.prize) ? item.prize : []).map(one => ({ item: known(clip(one?.item))?.id ?? '', count: whole(one?.count, 1, 9, 1) })).filter(one => one.item).slice(0, 3),
      foes: lines(item?.foes, 6, 24), beasts: (Array.isArray(item?.beasts) ? item.beasts : []).map(id => beasts.find(one => one.id === id || one.name === id)?.id).filter(Boolean).slice(0, 4),
      tales: lines(item?.tales, 12, 160), sights: lines(item?.sights, 8, 80),
    }
  }).filter(item => item.name && item.finds.length && !seen.has(item.id) && seen.add(item.id))
}
/** What the house takes along: { food: [tags, what goes first of all first], salve: a thing's id }; or null. */
export function cleanProvisions(raw, known) {
  const food = [...new Set((Array.isArray(raw?.food) ? raw.food : [raw?.food]).map(tag => clip(tag, 10)).filter(Boolean))].slice(0, 4)
  return food.length ? { food, ...(known(clip(raw?.salve))?.id ? { salve: known(clip(raw.salve)).id } : {}) } : null
}

export const areasOn = book => Boolean(book?.areas?.length && book?.provisions)
export const areaById = (book, id) => (book?.areas ?? []).find(item => item.id === id) ?? null
const trekOf = sim => sim?.trek ?? {}
/** Whoever is master of a place, as a 头目 the wall can have; null where the card has none, or its fights are off. */
const masterOf = (book, id) => (wallOn(book) ? book.bounties.find(item => item.boss && item.area === id) ?? null : null)
/** Whether the way to its far end is free. */
export const bossHere = (sim, book, id) => !masterOf(book, id) || (trekOf(sim).won ?? []).includes(id)
export const foundBoss = (sim, id) => (trekOf(sim).found ?? []).includes(id)
/** Every place there is, and why it cannot be gone to: [{ area, why: '' | 'deed' | 'grade', deed? }]. */
export const areasNow = (sim, book) => (book?.areas ?? []).map(area => {
  const deed = (book.deeds ?? []).find(one => one.opens.areas?.includes(area.id) && !(sim?.deeds ?? []).includes(one.id))
  return { area, why: deed ? 'deed' : gradeOf(sim) < (area.grade ?? 0) ? 'grade' : '', ...(deed ? { deed } : {}) }
})
/** Whether the day's going out is done. */
export const wentOut = sim => sim?.out?.day === sim?.day
const foodRank = (book, pile) => { const at = (book?.provisions?.food ?? []).findIndex(tag => (pile.tags ?? []).includes(tag)); return pile.stale || at < 0 ? -1 : at }
export const foodAt = (sim, book) => countOf(sim?.stock, pile => foodRank(book, pile) >= 0)
/** So many meals out of the store (in place): what keeps best for the road first, then what is cheapest. */
function eat(sim, book, count) {
  const piles = sim.stock.filter(pile => foodRank(book, pile) >= 0).sort((a, b) => foodRank(book, a) - foodRank(book, b) || a.price - b.price || a.star - b.star)
  for (const pile of piles) {
    const n = Math.min(count, pile.count)
    pile.count -= n
    count -= n
  }
  sim.stock = sim.stock.filter(pile => pile.count > 0)
}
export const salvesAt = (sim, book) => countOf(sim?.stock, pile => pile.itemId === book?.provisions?.salve)
/** More food than is carried, where a beast of the house carries it. */
export const carried = (sim, book) => beastHelp(sim, book, 'carry') + albumHelp(sim, book, 'carry')

const DCS = [0, 9, 12, 15]
const pickOf = (list, roll) => {
  let at = roll * list.reduce((sum, one) => sum + one.w, 0)
  return list.find(one => (at -= one.w) < 0) ?? list[0]
}
/** The two ways at a stop, by the day, the place and how far along it is. */
function waysAt(rand) {
  const first = pickOf(Object.entries(WAYS).map(([id, way]) => ({ id, w: way.w })), rand()).id
  const second = pickOf(Object.entries(WAYS).filter(([id]) => id !== first).map(([id, way]) => ({ id, w: way.w })), rand()).id
  return [first, second]
}
const bestOf = (sim, book, crew, stat) => ['', ...crew].map(name => ({ name, value: statOf(sim, book, name, stat) + 2 * charmLevel(sim, book, name, 'luck') })).sort((a, b) => b.value - a.value)[0]

/**
 * The road as far as it has been walked: { area, steps: [{ ways, way, ok?, by?, got: [{ item, count }], beast?, tale?, foe?, hurt?, salved?, … }],
 * next: { ways, able: [bool, bool], sight } | null, food, salves, end: '' | 'home' (nothing left to eat) | 'lair' (the master of the place
 * found) | 'prize' }. Nothing on the board is touched: trek() does that, once it is over.
 */
export function walkRoad(sim, book, { area: id, crew = [], food = 0, salves = 0, picks = [] }, seedBase = 'sim') {
  const area = areaById(book, id)
  const road = { area, steps: [], next: null, food: food + carried(sim, book), salves, end: '' }
  const heard = trekOf(sim).tales?.[id] ?? []
  const told = [], last = area.stops - 1
  for (let at = 0; at < area.stops; at++) {
    const rand = randomFrom(seedOf('sim-trek', seedBase, String(sim.day), id, String(at)))
    if (at === last) {
      road.end = bossHere(sim, book, id) ? 'prize' : 'lair'
      if (road.end === 'prize') road.steps.push({ way: 'prize', got: area.prize.length ? area.prize.map(one => ({ ...one })) : [{ item: pickOf(area.finds, rand()).item, count: 3 }] })
      else road.steps.push({ way: 'lair', got: [] })
      return road
    }
    if (road.food < 1) { road.end = 'home'; return road }
    const ways = waysAt(rand), able = ways.map(way => road.food >= WAYS[way].food)
    const pick = picks[at]
    const sight = area.sights.length ? area.sights[(seedOf('sim-sight', seedBase, String(sim.day), id) + at) % area.sights.length] : ''
    if (pick !== 0 && pick !== 1) { road.next = { ways, able, sight, at }; return road }
    if (!able[pick]) { road.end = 'home'; return road }
    const way = ways[pick], step = { ways, way, got: [], ...(sight ? { sight } : {}) }
    road.food -= WAYS[way].food
    const find = (list, count = 1) => step.got.push({ item: pickOf(list, rand()).item, count })
    const roll = stat => {
      const best = bestOf(sim, book, crew, stat)
      const judged = judge(1 + Math.floor(rand() * 20), dieOf(best.value) + Math.max(0, Math.min(2, crew.length - 1)), DCS[area.rank])
      step.by = best.name
      return judged.tier !== 'fail'
    }
    const fight = () => {
      step.foe = area.foes.length ? area.foes[Math.floor(rand() * area.foes.length)] : ''
      const won = roll('arms')
      if (won) find(area.spoils, 2)
      else if (road.salves > 0) { road.salves -= 1; step.salved = true }
      else step.hurt = crew.length ? crew[Math.floor(rand() * crew.length)] : ''
      return won
    }
    if (way === 'gather') find(area.finds, rand() < 0.35 ? 2 : 1)
    else if (way === 'rest') step.ok = true
    else if (way === 'fight') step.ok = fight()
    else {
      step.ok = roll('wits')
      if (step.ok) {
        const left = area.tales.map((_, i) => i).filter(i => !heard.includes(i) && !told.includes(i))
        const meets = area.beasts.filter(one => !beastBars(sim, book, one) && !road.steps.some(other => other.beast))
        const luck = rand()
        if (meets.length && luck < 0.4) step.beast = meets[Math.floor(rand() * meets.length)]
        else if (left.length && luck < 0.75) { step.tale = left[Math.floor(rand() * left.length)]; told.push(step.tale); find(area.finds) }
        else find(area.finds, 2)
      } else step.found = fight()
    }
    road.steps.push(step)
  }
  return road
}

/** Who can come along: up to it today, and not only just. */
export const trekkers = (sim, book, names) => names.every(name => canWork(sim, book, name)) && new Set(names).size === names.length

export function trekDoor(sim, book) {
  const stroll = sim.ap < TREK.ap && areasNow(sim, book).some(one => !one.why && bossHere(sim, book, one.area.id))
  return trekBars(sim, book, { stroll })
}

/** Why nobody can set out now: 'none' (nowhere open) | 'done' | 'ap' | 'food' | ''. */
export function trekBars(sim, book, { stroll = false } = {}) {
  if (!areasOn(book) || !areasNow(sim, book).some(one => !one.why)) return 'none'
  if (wentOut(sim)) return 'done'
  if (sim.ap < (stroll ? TREK.stroll : TREK.ap)) return 'ap'
  return foodAt(sim, book) + carried(sim, book) < 1 ? 'food' : ''
}

/**
 * A day out (in place), by the list of choices. → { area, road, crew, got: [{ item, name, count }], ups, stroll? } or null when it cannot be.
 * `op`: { area, crew, food, salves, picks, stroll }.
 */
export function trek(sim, book, op, seedBase = 'sim') {
  const area = areaById(book, op.area), crew = (op.crew ?? []).slice(0, TREK.most)
  const open = areasNow(sim, book).find(one => one.area.id === op.area)
  if (!area || !open || open.why || trekBars(sim, book, op) || !crew.length || !trekkers(sim, book, crew)) return null
  if (op.stroll && (crew.length !== 1 || !bossHere(sim, book, area.id))) return null
  const { salve: salveId } = book.provisions
  const food = op.stroll ? 1 : Math.min(op.food ?? 0, 12), salves = op.stroll ? 0 : Math.min(op.salves ?? 0, 6)
  if (foodAt(sim, book) < food || salvesAt(sim, book) < salves || food + carried(sim, book) < 1) return null
  const road = op.stroll ? null : walkRoad(sim, book, { area: area.id, crew, food, salves, picks: op.picks ?? [] }, seedBase)
  // Turned back before the first stop is not having gone at all.
  if (road && !road.steps.length) return null
  sim.ap -= op.stroll ? TREK.stroll : TREK.ap
  const eaten = op.stroll ? 1 : Math.max(0, Math.min(food, food + carried(sim, book) - road.food))
  if (eaten) eat(sim, book, eaten)
  if (road && salves > road.salves) takeMany(sim.stock, pile => pile.itemId === salveId, salves - road.salves)
  const ups = []
  for (const name of crew) {
    // They are back at their post tomorrow, if nobody has it (engine.js backToPosts).
    const slot = sim.slots.find(one => one.staff === name || one.aides?.includes(name))
    if (slot) { sim.cast[name].post = slot.id; leavePlace(slot, name) }
    sim.cast[name].bond = sim.cast[name].bond ?? 0
    moveBond(sim, book, name, op.stroll ? TREK.walk : TREK.bond)
    if (op.stroll) continue
    const rested = road.steps.filter(step => step.way === 'rest').length, hurt = road.steps.filter(step => step.hurt === name).length
    sim.cast[name].energy = Math.max(0, Math.min(3, (sim.cast[name].energy ?? 3) - 1 + rested - hurt))
    if (sim.staff?.[name] && gainExp(sim, book, name, TREK.exp + 5 * road.steps.filter(step => step.ok).length)) ups.push({ name, level: sim.staff[name].level })
  }
  const was = trekOf(sim)
  const met = road?.steps.find(step => step.beast)?.beast
  sim.out = { day: sim.day, area: area.id, who: crew, ...(met ? { met } : {}) }
  const got = new Map()
  for (const one of road?.steps.flatMap(step => step.got) ?? []) got.set(one.item, (got.get(one.item) ?? 0) + one.count)
  for (const [item, count] of got) putAway(sim, book, item, count)
  const tales = (road?.steps ?? []).filter(step => step.tale !== undefined).map(step => step.tale)
  const found = road?.end === 'lair' && !foundBoss(sim, area.id)
  sim.trek = {
    ...was, count: { ...(was.count ?? {}), [area.id]: (was.count?.[area.id] ?? 0) + 1 },
    ...(found ? { found: [...(was.found ?? []), area.id] } : {}),
    ...(tales.length ? { tales: { ...(was.tales ?? {}), [area.id]: [...(was.tales?.[area.id] ?? []), ...tales] } } : {}),
  }
  return { area, road, crew, got: [...got].map(([item, count]) => ({ item, name: thingOf(book, item)?.name ?? item, count })), tales: tales.map(i => area.tales[i]), ups, ...(met ? { met } : {}), ...(found ? { found: true } : {}), ...(op.stroll ? { stroll: true } : {}) }
}

/** How likely a beast met on the road comes home for a thing to eat, by what it makes of it and who is there to coax it. */
export function tameChance(sim, book, pile) {
  const def = beastDef(book, sim?.out?.met)
  if (!def) return 0
  const taste = tasteOf(def, pile)
  return taste === 'plain' ? 0 : Math.max(5, Math.min(95, (taste === 'loves' ? 75 : 45) + 2 * (bestOf(sim, book, sim.out.who ?? [], 'wits').value - 10)))
}
/** Holds something out to it (in place): it comes along, or is gone. → { def, ok, name } or null */
export function tameMet(sim, book, itemId, seedBase = 'sim') {
  const met = wentOut(sim) ? sim.out.met : ''
  const pile = (sim.stock ?? []).find(one => one.itemId === itemId), def = beastDef(book, met)
  if (!def || !pile || beastBars(sim, book, met)) return null
  const chance = tameChance(sim, book, pile)
  if (!chance) return null
  takeMany(sim.stock, one => one.itemId === itemId, 1)
  const { met: _, ...out } = sim.out
  sim.out = out
  const ok = randomFrom(seedOf('sim-tame', seedBase, String(sim.day), met))() * 100 < chance
  if (ok) gainBeast(sim, book, met)
  return { def, ok, name: pile.name }
}

/** A board's going out put right (in place). */
export function mendTrek(sim, book) {
  if (!areasOn(book)) {
    delete sim.trek
    delete sim.out
    return
  }
  const plain = value => value && typeof value === 'object' && !Array.isArray(value)
  if (sim.trek !== undefined && !plain(sim.trek)) delete sim.trek
  if (sim.out !== undefined && !(plain(sim.out) && Number.isFinite(sim.out.day) && Array.isArray(sim.out.who))) delete sim.out
}
/** How likely a way at a stop comes off with those who are along, in a hundred; 100 for one with no roll. */
export function wayChance(sim, book, areaId, crew, way) {
  const area = areaById(book, areaId), stat = { search: 'wits', fight: 'arms' }[way]
  return stat ? chanceOf(dieOf(bestOf(sim, book, crew, stat).value) + Math.max(0, Math.min(2, crew.length - 1)), DCS[area.rank]) : 100
}
