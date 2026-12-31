// @ts-check
// 阵营与来客 (docs/2026-12-15_模拟经营重设计 第 6.1、6.2 节): the sides of a card's world, how the venue stands with
// each (声望, −100 to 100, in tiers the card may name its own way), who of them comes in on a day, and how far a
// person's bond can go while their side is against the venue. Pure, shared by the page and the server.
// Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { charmLevel, crewOf, goneFrom, inCrew, powerAt } from './crew.js'
import { bondTierOf, bondTiersOf } from './effects.js'

/** The tiers of 声望 a card that names none has: the lowest from −100, each from where it starts. */
export const FACTION_TIERS = [
  { name: '死敌', at: -100 },
  { name: '敌视', at: -59 },
  { name: '冷淡', at: -29 },
  { name: '中立', at: 0 },
  { name: '友善', at: 20 },
  { name: '敬重', at: 50 },
  { name: '莫逆', at: 80 },
]
const MAX_FACTIONS = 24
const MAX_MEMBERS = 16
/** Who of a side may come in on a day: at most this many people. */
export const MOST_GUESTS = 3
/** A side two tiers from the bottom or lower holds its people's bond below the venue's third tier (信赖). */
const HELD_BELOW = 2

const clip = (value, max = 24) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const cleanId = (value, fallback) => {
  const s = String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24)
  return s || fallback
}
const names = (raw, most, max = 24) => [...new Set((Array.isArray(raw) ? raw : []).map(item => clip(typeof item === 'string' ? item : item?.name, max)).filter(Boolean))].slice(0, most)
const clampRep = value => Math.max(-100, Math.min(100, Math.round(Number(value) || 0)))

/**
 * A card's sides: { id, name, stance?, note?, members, likes, rivals, allies, rep (where the venue starts with it) }.
 * A rival or ally that is not one of the sides is left out; a side is not its own rival.
 */
export function cleanFactions(raw) {
  const list = (Array.isArray(raw) ? raw : []).filter(item => item && typeof item === 'object' && clip(item.name, 16)).slice(0, MAX_FACTIONS)
  const seen = new Set()
  const out = list.map((item, index) => ({
    id: cleanId(item.id, cleanId(item.name, `faction-${index + 1}`)),
    name: clip(item.name, 16),
    ...(clip(item.stance, 8) ? { stance: clip(item.stance, 8) } : {}),
    ...(clip(item.note, 80) ? { note: clip(item.note, 80) } : {}),
    members: names(item.members, MAX_MEMBERS),
    likes: names(item.likes, 4, 10),
    rivals: names(item.rivals, 8),
    allies: names(item.allies, 8),
    ...(Number(item.rep) ? { rep: clampRep(item.rep) } : {}),
    ...(item.holdsBond === false ? { holdsBond: false } : {}),
    // 好处和为难 (sides.js): checked against the places by the book's own cleaning.
    ...Object.fromEntries(['friend', 'sworn', 'hostile'].map(key => [key, clip(item[key], 40)]).filter(([, value]) => value)),
    ...(clip(item.feud, 120) ? { feud: clip(item.feud, 120) } : {}),
    // Whom it sends when it comes to blows: one of the card's 敌人图鉴 (sides.js feudEvents).
    ...(clip(item.foe) ? { foe: clip(item.foe) } : {}),
  })).filter(faction => !seen.has(faction.id) && seen.add(faction.id))
  const ids = new Map(out.flatMap(faction => [[faction.id, faction.id], [faction.name, faction.id]]))
  for (const faction of out) {
    faction.rivals = [...new Set(faction.rivals.map(ref => ids.get(ref)).filter(id => id && id !== faction.id))]
    faction.allies = [...new Set(faction.allies.map(ref => ids.get(ref)).filter(id => id && id !== faction.id && !faction.rivals.includes(id)))]
  }
  return out
}

/** 声望 tiers a card writes of its own: 3 to 7 of { name, at }, the first from −100, each higher; else none. */
export function cleanFactionTiers(raw) {
  if (!Array.isArray(raw)) return null
  const tiers = []
  for (const step of raw.slice(0, 7)) {
    const name = clip(step?.name, 8)
    const at = Math.round(Number(step?.at))
    if (!name || !Number.isFinite(at)) return null
    tiers.push({ name, at: tiers.length ? at : -100 })
  }
  if (tiers.length < 3 || tiers.some((step, i) => i && (step.at <= tiers[i - 1].at || step.at > 100))) return null
  return tiers
}

export const factionTiersOf = book => book?.factionTiers ?? FACTION_TIERS

/** The tier a 声望 is in: { name, at, rank (0 the lowest) }. */
export function repTierOf(rep, book) {
  const tiers = factionTiersOf(book)
  let rank = 0
  tiers.forEach((tier, i) => { if (clampRep(rep) >= tier.at) rank = i })
  return { ...tiers[rank], rank }
}

/** The tier that holds 0: from it up, a side's people come in; below it, they do not. */
export const neutralRank = book => repTierOf(0, book).rank

export const factionById = (book, id) => (book?.factions ?? []).find(faction => faction.id === id || faction.name === id) ?? null
/** The side a person is of, or null. */
export const factionOf = (book, name) => (book?.factions ?? []).find(faction => faction.members.includes(name)) ?? null
/** Everyone the card names in its sides. */
export const memberNames = book => [...new Set((book?.factions ?? []).flatMap(faction => faction.members))]

/** Where the venue stands with a side now. */
export const repOf = (sim, book, id) => {
  const faction = factionById(book, id)
  return faction ? clampRep(sim?.rep?.[faction.id] ?? faction.rep ?? 0) : 0
}

/** The sides as a new board starts with them (what the card says, or 0). */
export const startRep = book => Object.fromEntries((book?.factions ?? []).map(faction => [faction.id, faction.rep ?? 0]))

/**
 * 声望 moved with a side (in place): its allies move half as far the same way, its rivals half as far the other, one
 * step out and no further. → [{ id, delta }] for each that moved.
 */
export function changeRep(sim, book, id, delta) {
  const faction = factionById(book, id)
  if (!faction || !delta) return []
  sim.rep = { ...(sim.rep ?? {}) }
  const moved = []
  const move = (fid, by) => {
    const before = repOf(sim, book, fid)
    // 信物 (gear.js): someone at a post who speaks for the venue, to their own side or to all.
    const steady = by < 0 && powerAt(sim, book, 'steady')
    const softer = steady && factionOf(book, steady)?.id === fid ? 0.5 : by < 0 && powerAt(sim, book, 'temper') ? 0.75 : 1
    const after = clampRep(before + Math.trunc(by * softer))
    sim.rep[fid] = after
    if (after !== before) moved.push({ id: fid, delta: after - before })
  }
  move(faction.id, delta)
  const half = Math.trunc(delta / 2)
  if (half) {
    for (const ally of faction.allies) move(ally, half)
    for (const rival of faction.rivals) move(rival, -half)
  }
  return moved
}

/** A condition on 声望 as an event writes it: '>=友善', '<=敌视' (the card's tier names) or a number (at least). */
export function repFits(sim, book, id, want) {
  const rep = repOf(sim, book, id)
  if (typeof want === 'number') return rep >= want
  const m = /^(>=|<=)?\s*(.+)$/.exec(String(want ?? '').trim())
  if (!m) return true
  const tiers = factionTiersOf(book)
  const at = tiers.findIndex(tier => tier.name === m[2])
  // A tier the card does not have is one nobody is in.
  if (at < 0) return Number.isFinite(Number(m[2])) && (m[1] === '<=' ? rep <= Number(m[2]) : rep >= Number(m[2]))
  const rank = repTierOf(rep, book).rank
  return m[1] === '<=' ? rank <= at : rank >= at
}

// ─── Bonds ────────────────────────────────────────────────────────────────

/** A person's bond as the board keeps it: a partner's on their sheet, anyone else's in `bonds`. */
export function bondOf(sim, name) {
  if (sim?.cast?.[name]) return sim.cast[name].bond
  return sim?.bonds?.[name] ?? null
}

/** Everyone whose bond is at its last stage (满好感: where a partner gives the venue their 信物). */
export const fullBonds = (sim, book) => [...Object.entries(sim?.cast ?? {}).map(([name, st]) => [name, st?.bond]), ...Object.entries(sim?.bonds ?? {})]
  .filter(([, bond]) => bondTierOf(bond, book).tier >= 5).map(([name]) => name).filter((name, i, all) => all.indexOf(name) === i)

/** The highest a bond can be raised to now: below the third tier while one's side is two tiers from the bottom or lower. */
export function bondCapOf(sim, book, name) {
  const faction = factionOf(book, name)
  if (!faction || faction.holdsBond === false) return 100
  if (repTierOf(repOf(sim, book, faction.id), book).rank >= HELD_BELOW) return 100
  const third = bondTiersOf(book)[2]
  return third ? third.at - 1 : 100
}

/**
 * Moves a person's bond (in place), never raising it past what their side allows; a bond already over that (the story
 * put it there) is left where it is. A person the board has no bond for yet starts from 0.
 * → how far it moved.
 */
export function moveBond(sim, book, name, delta) {
  const step = bondStep(sim, book, name, delta)
  if (!name || !delta) return 0
  const after = (bondOf(sim, name) ?? 0) + step
  if (sim.cast?.[name]) sim.cast[name].bond = after
  else sim.bonds = { ...(sim.bonds ?? {}), [name]: after }
  return step
}

/** How far it would really move: what they wear, and where it is full for now. */
export function bondStep(sim, book, name, delta) {
  if (!name || !delta) return 0
  const before = bondOf(sim, name) ?? 0
  // 讨喜 (gear.js): whoever wears it warms to the keeper faster.
  const dear = delta > 0 ? charmLevel(sim, book, name, 'dear') : 0
  let after = Math.max(0, Math.min(100, before + Math.round(delta * (1 + dear * 0.2))))
  if (delta > 0) after = Math.max(before, Math.min(after, bondCapOf(sim, book, name)))
  return after - before
}

// ─── Guests ───────────────────────────────────────────────────────────────

/**
 * Who of the sides comes in on a day: those not working at the venue, from sides at the neutral tier or above, the
 * better the venue stands with a side the likelier its people; one to three of them. The same chat and day, the same.
 * → [{ name, faction }]
 */
export function drawGuests(sim, book, { seedBase = 'sim' } = {}) {
  const staff = new Set(crewOf(sim, book).map(member => member.name))
  const neutral = neutralRank(book)
  const pool = []
  // One the player has got close to comes by more often, whatever their side thinks.
  const tiers = bondTiersOf(book)
  const closeness = name => tiers.filter(tier => tier.at > 0 && (bondOf(sim, name) ?? 0) >= tier.at).length
  for (const faction of book?.factions ?? []) {
    const rank = repTierOf(repOf(sim, book, faction.id), book).rank
    if (rank < neutral) continue
    for (const name of faction.members) if (!staff.has(name)) pool.push({ name, faction: faction.id, weight: (1 + rank - neutral) * (1 + closeness(name)) })
  }
  if (!pool.length) return []
  const rand = randomFrom(seedOf('sim-guests', seedBase, String(sim.day)))
  const count = Math.min(pool.length, MOST_GUESTS, 1 + (rand() < 0.55 ? 1 : 0) + (rand() < 0.2 ? 1 : 0))
  const guests = []
  for (let n = 0; n < count; n++) {
    const left = pool.filter(item => !guests.some(guest => guest.name === item.name))
    const total = left.reduce((sum, item) => sum + item.weight, 0)
    let roll = rand() * total
    const picked = left.find(item => (roll -= item.weight) < 0) ?? left[left.length - 1]
    guests.push({ name: picked.name, faction: picked.faction })
  }
  return guests
}

/** Is someone at the venue today: one who works there, or a guest who came in. */
export const presentAt = (sim, book, name) => (inCrew(sim, book, name) && !goneFrom(sim, name)) || (sim?.guests ?? []).some(guest => guest.name === name)
