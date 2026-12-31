// @ts-check
// 升星: anyone of the house can be brought up to the top star, whatever they came as, and on from there by 突破. It
// takes 星辉 (`sim.dust`; a card calls it what it likes, `words.dust`), a rare thing: one at an auction, one for a
// season's big 考核, some from events (`dust`); and that they know the keeper well. Undoing someone's 心结 (their 信物
// given, gear.js) raises them once for nothing. Past all that is a fifth star, for the one or two a player gives
// everything to: every 突破 done, 好感 full, their 心结 undone, and a 星核 (`sim.core`, `words.core`), rarer still. Pure, shared by the page and the server.
import { PEAK_STAR, SIM_STATS, goneFrom, inCrew } from './crew.js'
import { bondTierOf, bondTiersOf } from './effects.js'
import { bondOf } from './factions.js'
import { keepsakeOf, ownsGear } from './gear.js'
import { MAX_RANK, grownOf, leanOf, levelCapOf } from './staff.js'
import { tunedAt } from './tune.js'

export const TOP_STAR = 4
/** What a star adds over the four stats: most of it where they lean. */
const LEAN_GAIN = 3
/** What the fifth adds: where they lean, and the rest. */
const PEAK_GAIN = { lean: 12, rest: 6 }
/** 好感 at which they will put their heart into it: the third stage. */
const CLOSE_TIER = 2

/** 星辉 the next step takes: as many as the stars they have, then one for each 突破; 0 when there is nowhere further. */
export const dustFor = record => (!record ? 0 : record.star < TOP_STAR ? record.star : record.rank < MAX_RANK ? 1 : 0)

/** Whether someone is at four stars with every 突破 done: only the fifth is left. */
const atDoor = record => Boolean(record) && record.star === TOP_STAR && record.rank >= MAX_RANK

/**
 * What the fifth star asks of someone, and how far each is: [{ id: 'rank' | 'bond' | 'knot' | 'core', have, need, done }].
 * One the card wrote no 信物 for has no 心结 to undo.
 */
export function peakNeeds(sim, book, who) {
  const record = sim.staff?.[who]
  const keepsake = keepsakeOf(book, who)
  return [
    { id: 'rank', have: record?.star >= TOP_STAR ? record.rank : 0, need: MAX_RANK },
    { id: 'bond', have: bondOf(sim, who) ?? 0, need: 100 },
    ...(keepsake ? [{ id: 'knot', have: Number(ownsGear(sim, keepsake.id)), need: 1 }] : []),
    { id: 'core', have: sim.core ?? 0, need: 1 },
  ].map(item => ({ ...item, done: item.have >= item.need }))
}

/**
 * The next step of someone: { to: 'star' | 'rank' | 'peak', cost, have, closeAt, close, able }, or null when they are at the top
 * or not of the house.
 */
export function riseOf(sim, book, who) {
  const record = inCrew(sim, book, who) ? sim.staff?.[who] : null
  if (atDoor(record)) {
    const needs = peakNeeds(sim, book, who)
    return { to: 'peak', cost: 1, needs, have: sim.core ?? 0, closeAt: 100, close: /** @type {typeof needs[number]} */ (needs.find(item => item.id === 'bond')).done, able: needs.every(item => item.done) && !goneFrom(sim, who) }
  }
  const cost = dustFor(record)
  if (!cost) return null
  const tiers = bondTiersOf(book)
  const closeAt = tiers[Math.min(CLOSE_TIER, tiers.length - 1)].at
  const have = sim.dust ?? 0, close = (bondOf(sim, who) ?? 0) >= closeAt
  return { to: record.star < TOP_STAR ? 'star' : 'rank', cost, have, closeAt, close, able: close && have >= cost && !goneFrom(sim, who) }
}

/** What that step gives: { stats: { <id>: n }, levels, points } (points: for the levels they have, as if they had been that star all along). */
export function riseGives(book, who, record) {
  const peak = atDoor(record)
  const next = peak || record.star < TOP_STAR ? { ...record, star: record.star + 1 } : { ...record, rank: record.rank + 1 }
  const levels = levelCapOf(next, book) - levelCapOf(record, book)
  const extra = tunedAt(book, 'staff.pointsByStar', next.star - 1) - tunedAt(book, 'staff.pointsByStar', record.star - 1)
  const points = Math.max(0, extra) * (record.level - 1)
  const lean = leanOf(book, who, record.stats)
  const gain = peak ? PEAK_GAIN : { lean: record.star < TOP_STAR ? LEAN_GAIN : 1, rest: 1 }
  return { stats: Object.fromEntries(SIM_STATS.map(id => [id, id === lean ? gain.lean : gain.rest])), levels, points, extra }
}

/** Raises someone a step (in place), paid for or not; the fifth star only when all it asks is there. → { kind: 'star' | 'rank' | 'peak', star, rank }, or null at the top. */
export function raise(sim, book, who) {
  const record = sim.staff?.[who]
  const peak = atDoor(record)
  if (peak ? !peakNeeds(sim, book, who).every(item => item.done || item.id === 'core') : !dustFor(record)) return null
  const kind = peak ? 'peak' : record.star < TOP_STAR ? 'star' : 'rank'
  const { stats, points } = riseGives(book, who, record)
  if (kind !== 'rank') record.star++
  else record.rank++
  for (const id of SIM_STATS) record.stats[id] = Math.max(record.stats[id], Math.min(grownOf(record), record.stats[id] + stats[id]))
  if (points) record.points = (record.points ?? 0) + points
  return { kind, star: record.star, rank: record.rank }
}

/** Those whose 信物 the keeper has, raised for it once each (in place): new ones, who came to the house after, boards from before. */
export function settleKnots(sim, book) {
  const out = []
  for (const [who, record] of Object.entries(sim.staff ?? {})) {
    const item = record.knot ? null : keepsakeOf(book, who)
    if (!item || !ownsGear(sim, item.id)) continue
    record.knot = true
    const step = atDoor(record) ? null : raise(sim, book, who)
    if (step) out.push({ who, ...step })
  }
  return out
}

/** The stage two people are at, for saying when it changes: its place among them and its name. */
export const stageOf = (sim, book, who) => { const tier = bondTierOf(bondOf(sim, who) ?? 0, book); return { at: tier.at, name: tier.name ?? '', tier: tier.tier } }
