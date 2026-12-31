// @ts-check
// 伙计的招募与养成 (docs/2026-12-15_模拟经营重设计 第 3 节): whom a card lets the venue take on (`recruits`), drawing them
// with the game's own 招贤帖 (nothing to do with real money), and how they grow. The odds are the rules' and no card
// can change them; a draw is made from the chat, the day and how many were drawn before, so a reply made again gives
// the same people. Pure, shared by the page and the server.
// Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { DEFAULT_STAT, LEARNED, LEARN_AT, PEAK_STAR, SIM_STATS, canWork, charmLevel, goneFrom, hasLeft, inCrew, leavePlace, personOf } from './crew.js'
import { CHARMS } from './gear.js'
import { SEASONS, bondTiersOf, cleanSimEffects } from './effects.js'
import { factionOf, factionTiersOf, neutralRank, repOf, repTierOf } from './factions.js'
import { tuned, tunedAt } from './tune.js'

// Of a hundred draws, how many are of one to four stars; drawn so many without a four-star, each draw after is likelier
// to be one, and by so many it is one; what someone of a star starts with over the four stats together: the card's
// 数值表 (tune.js recruit.*).
/** Drawn this many without a four-star, each draw after is likelier to be one. */
export const likelierAfter = book => tuned(book, 'recruit.pityFrom')
/** By this many it is one. */
export const sureAt = book => tuned(book, 'recruit.sureAt')
/** What a star's own 特长 may cost (effects.js, small 1, medium 2, large 3). */
const TRAIT_POINTS = [1, 2, 2, 3]
// How many of a star a card's pool may have, and in all: the card's 数值表 (tune.js caps.*), 40/40/12/6 and 60 unless it says otherwise.
export const MAX_STAFF = 24
/**
 * 床位: how many can live at the venue, by the level of the place its card says they sleep in (`beds`); a lively one
 * (the first of its two ways) has room for four more. A card that says none has MAX_STAFF. A board from before there
 * were beds keeps as many as it had people (`sim.bedsHad`), so nobody is turned out.
 */
export const BEDS = [8, 11, 14, 18, 22]
export const BEDS_MORE = 4
export function bedsOf(sim, book) {
  if (!book?.beds) return MAX_STAFF
  const slot = (sim?.slots ?? []).find(one => one.id === book.beds)
  const beds = slot?.unlocked ? BEDS[Math.max(1, Math.min(BEDS.length, slot.level || 1)) - 1] + (slot.path === 'busy' ? BEDS_MORE : 0) : BEDS[0]
  return Math.max(beds, Math.min(MAX_STAFF, sim?.bedsHad ?? 0))
}
export const bedsLeft = (sim, book) => Math.max(0, bedsOf(sim, book) - Object.keys(sim?.staff ?? {}).length)
const MOST_WAITING = 10
export const MAX_RANK = 5
/** 招贤帖 the venue may buy in seven days, and what one costs, as a share of the money that counts there now. */
// How many a week, and what one costs, as a share of the money that counts there now; the 经验 of a day at work, a
// lesson and a 心得, and what a lesson costs; 招贤帖 given back for letting someone go, by star (less than they cost to
// find, so none are to be had by it), and the 好感 it costs: the card's 数值表 (tune.js recruit.*, staff.*).
export const tokensAWeek = book => tuned(book, 'recruit.tokensAWeek')
export const dismissBond = book => tuned(book, 'recruit.dismissBond')

const clip = (value, max = 24) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const words = (raw, most, max = 10) => [...new Set((Array.isArray(raw) ? raw : []).map(item => clip(item, max)).filter(Boolean))].slice(0, most)

// What someone whose card names no 特长 is good for, by what they lean to.
const PLAIN_TRAITS = {
  craft: { name: '手艺扎实', effect: { id: 'quality_up', size: 'small' } },
  host: { name: '见人三分笑', effect: { id: 'add_base', size: 'small' } },
  arms: { name: '身板结实', effect: { id: 'mood_care', size: 'small' } },
  wits: { name: '心思活络', effect: { id: 'haggle_edge', size: 'small' } },
}

/**
 * Whom a card lets the venue take on: { name, star, role, lean, trait, likes?, note?, look?, season?, canJoin?, foe? }.
 * One with `foe` is never drawn: that is who one of that kind of foe turns out to be, tamed and kept at the venue
 * (house.js housedAs).
 * One written with `names` instead of `name` is that many people alike but for the name (跑堂, 护院: those with no
 * story of their own). At most 6 of four stars, 12 of three and 60 in all, unless the card's 数值表 says otherwise (caps.*).
 */
export function cleanRecruits(raw, book = null) {
  const most = tuned(book, 'caps.recruits')
  const people = (Array.isArray(raw) ? raw : [])
    .filter(item => item && typeof item === 'object')
    .flatMap(item => (Array.isArray(item.names) ? words(item.names, 8, 24).map(name => ({ ...item, name })) : [item]))
  const seen = new Set()
  const perStar = [0, 0, 0, 0]
  const out = []
  for (const item of people) {
    const name = clip(item.name, 24)
    if (!name || seen.has(name) || out.length >= most) continue
    const star = Math.max(1, Math.min(4, Math.round(Number(item.star)) || 1))
    // Those only a fight can bring are no part of the draws, so not of their numbers either.
    const foe = clip(item.foe, 40)
    if (!foe && perStar[star - 1] >= tunedAt(book, 'caps.recruitsByStar', star - 1)) continue
    if (!foe) perStar[star - 1]++
    seen.add(name)
    const lean = SIM_STATS.includes(item.lean) ? item.lean : 'host'
    const [effect] = cleanSimEffects([item.trait?.effect], TRAIT_POINTS[star - 1])
    const trait = effect ? { name: clip(item.trait.name, 10) || PLAIN_TRAITS[lean].name, effect } : structuredClone(PLAIN_TRAITS[lean])
    const likes = words(item.likes, 3)
    out.push({
      name,
      star,
      role: clip(item.role, 16) || '伙计',
      lean,
      trait,
      ...(likes.length ? { likes } : {}),
      ...(clip(item.note, 60) ? { note: clip(item.note, 60) } : {}),
      ...(clip(item.look, 160) ? { look: clip(item.look, 160) } : {}),
      ...(SEASONS.includes(item.season) ? { season: item.season } : {}),
      ...(item.canJoin === true ? { canJoin: true } : {}),
      ...(item.free === true ? { free: true } : {}),
      ...(foe ? { foe } : {}),
    })
  }
  return out
}

/** How a card calls 招贤帖 and the four stars, and how many 招贤帖 a story starts with (0 to 10). */
export function cleanRecruitWords(raw) {
  const start = Math.round(Number(raw?.start))
  const stars = Array.isArray(raw?.stars) ? raw.stars.slice(0, 4).map(word => clip(word, 6)) : []
  return {
    token: clip(raw?.token, 8) || '招贤帖',
    start: raw?.start !== undefined && Number.isFinite(start) ? Math.max(0, Math.min(10, start)) : 5,
    ...(stars.length === 4 && stars.every(Boolean) ? { stars } : {}),
  }
}

// ─── One person's record ───────────────────────────────────────────────────

/** The stats someone starts with: what their star comes to in all, most of it where they lean, the rest as it falls. */
export function bornStats(name, star, lean, seedBase = 'sim', book = null) {
  const total = tunedAt(book, 'recruit.startPoints', star - 1)
  const most = Math.round(total * 0.42)
  const rest = SIM_STATS.filter(id => id !== lean)
  const stats = { [lean]: most }
  for (const id of rest) stats[id] = 3
  const rand = randomFrom(seedOf('sim-born', seedBase, name))
  for (let left = total - most - 9; left > 0; left--) {
    const room = rest.filter(id => stats[id] < most - 1)
    stats[room[Math.floor(rand() * room.length)]]++
  }
  return Object.fromEntries(SIM_STATS.map(id => [id, stats[id]]))
}

/** What someone leans to: as the card says, else the best of their stats. */
export function leanOf(book, name, stats = null) {
  const own = personOf(book, name)
  if (own.lean) return own.lean
  const from = stats ?? own.stats
  if (!from) return 'host'
  return [...SIM_STATS].sort((a, b) => (from[b] ?? DEFAULT_STAT) - (from[a] ?? DEFAULT_STAT))[0]
}

export const levelCapOf = (record, book = null) => tuned(book, 'staff.capBase') + tuned(book, 'staff.capPerStar') * record.star + tuned(book, 'staff.capPerRank') * record.rank + (record.star >= PEAK_STAR ? 2 : 0)
export const expToNext = (level, book = null) => tuned(book, 'staff.expBase') + tuned(book, 'staff.expPerLevel') * level

/** The card's partners are at work from the start: each has a record, made from what the card says (in place). */
export function syncStaff(sim, book) {
  sim.staff = { ...(sim.staff ?? {}) }
  for (const member of book?.cast ?? []) {
    if (sim.staff[member.name] || hasLeft(sim, member.name)) continue
    sim.staff[member.name] = {
      origin: 'start', star: member.star ?? 2, rank: 0, level: 1, exp: 0,
      stats: Object.fromEntries(SIM_STATS.map(id => [id, member.stats?.[id] ?? DEFAULT_STAT])), day: sim.day,
    }
  }
  sim.cast = { ...(sim.cast ?? {}) }
  for (const name of Object.keys(sim.staff)) if (!sim.cast[name]) sim.cast[name] = { bond: sim.bonds?.[name] ?? 0, energy: 3, inspired: false }
}

/**
 * Someone comes to work at the venue (in place): no longer a guest that day, their bond kept as it was.
 * `origin`: draw, join, tame or story. → the record, or null when they work there already or there is no room.
 * `star`, `lean`: what they are where the card does not say; `level`: the one they come with, as far as they can reach;
 * `arms`: what their 武艺 is at least.
 */
export function takeOn(sim, book, name, origin, { seedBase = 'sim', star: given = 3, lean: leans = '', level = 1, arms = 0 } = {}) {
  // One of the card's own who was let go comes back as they were, or not at all (callBack).
  if (!name || inCrew(sim, book, name) || hasLeft(sim, name) || !bedsLeft(sim, book)) return null
  const person = personOf(book, name)
  // One of a side's people the card wrote no more of is someone to reckon with: three stars.
  const star = person.star ?? given
  const lean = person.lean ?? (leans || SIM_STATS[seedOf('sim-lean', name) % 4])
  const record = { origin, star, rank: 0, level: 1, exp: 0, stats: bornStats(name, star, lean, seedBase, book), day: sim.day }
  sim.staff = { ...(sim.staff ?? {}), [name]: record }
  sim.cast = { ...(sim.cast ?? {}), [name]: { bond: sim.bonds?.[name] ?? 0, energy: 3, inspired: false } }
  if (sim.bonds && name in sim.bonds) {
    sim.bonds = { ...sim.bonds }
    delete sim.bonds[name]
  }
  sim.guests = (sim.guests ?? []).filter(guest => guest.name !== name)
  while (record.level < Math.min(level, levelCapOf(record, book))) gainExp(sim, book, name, expToNext(record.level, book))
  // One who comes with levels behind them has long made up their mind.
  placePoints(sim, book, name)
  if (arms > record.stats.arms) record.stats.arms = Math.min(GROWN_STAT, Math.round(arms))
  return record
}

/** Takes someone off everything of the house's (in place), their bond kept where it can still be read. */
export function walkOut(sim, book, name, less = 0) {
  const bond = Math.max(0, (sim.cast?.[name]?.bond ?? 0) - less)
  const partner = (book?.cast ?? []).some(member => member.name === name)
  if (partner) sim.left = { ...(sim.left ?? {}), [name]: { day: sim.day, record: sim.staff?.[name] ?? null } }
  sim.staff = { ...sim.staff }
  sim.cast = { ...sim.cast }
  delete sim.staff[name]
  delete sim.cast[name]
  for (const slot of sim.slots ?? []) leavePlace(slot, name)
  if (partner || factionOf(book, name) || book?.bindings?.bonds?.[name]) sim.bonds = { ...(sim.bonds ?? {}), [name]: bond }
}

/** Whoever waits for a bed (`sim.waiting`) moves in as far as there is room (in place). → their names */
export function letIn(sim, book, seedBase = 'sim') {
  const came = []
  while ((sim.waiting ?? []).length && bedsLeft(sim, book)) {
    const [next, ...rest] = sim.waiting
    sim.waiting = rest
    if (takeOn(sim, book, next.name, next.origin, { seedBase })) came.push(next.name)
  }
  if (sim.waiting && !sim.waiting.length) delete sim.waiting
  return came
}
/** Someone who would come but for a bed: kept on the list (in place). → whether they are on it. */
export function waitFor(sim, book, name, origin) {
  // Only where there are beds to wait for; one who asked to stay is never turned away for a long list.
  if (!book?.beds || bedsLeft(sim, book) || !name || inCrew(sim, book, name) || hasLeft(sim, name) || (sim.waiting ?? []).some(one => one.name === name) || (origin === 'draw' && (sim.waiting ?? []).length >= MOST_WAITING)) return false
  sim.waiting = [...(sim.waiting ?? []), { name, origin }]
  return true
}

/** One of the card's own partners, let go before, comes back as they were (in place); not on the very day. → whether they did */
export function callBack(sim, book, name) {
  const gone = sim.left?.[name]
  if (!gone || gone.day === sim.day || !bedsLeft(sim, book)) return false
  const { [name]: _, ...rest } = sim.left
  sim.left = rest
  if (!Object.keys(rest).length) delete sim.left
  if (gone.record) sim.staff = { ...sim.staff, [name]: gone.record }
  sim.cast = { ...sim.cast, [name]: { bond: sim.bonds?.[name] ?? 0, energy: 3, inspired: false } }
  sim.bonds = { ...(sim.bonds ?? {}) }
  delete sim.bonds[name]
  syncStaff(sim, book)
  return true
}

export function dismissTokens(sim, book, name) {
  const record = sim.staff?.[name]
  if (record?.origin !== 'draw' || book.cast?.some(member => member.name === name)) return 0
  return tunedAt(book, 'recruit.dismissTokens', record.star - 1)
}

/**
 * Someone let go (in place), thinking less of the keeper: one of a side's people goes back to being a guest, one of the
 * card's own partners can be called back another day. → 招贤帖 given back, or -1 when they cannot be (on the road, held, or going out tonight).
 */
export function letGo(sim, book, name) {
  const record = sim.staff?.[name]
  if (!record || goneFrom(sim, name) || sim.shadow?.tonight?.crew?.includes(name)) return -1
  const back = dismissTokens(sim, book, name)
  walkOut(sim, book, name, dismissBond(book))
  // Only someone a 招贤帖 was spent on gives some back: one who stayed of their own accord (入伙), was tamed or came
  // with the story cost none, and asked to stay and let go again they would be 招贤帖 for nothing.
  if (!back) return 0
  sim.tokens = (sim.tokens ?? 0) + back
  return back
}

/** Experience for someone (in place), levelling them as far as it goes; each level is points for the player to place. → levels gained. */
export function gainExp(sim, book, name, amount) {
  const record = sim.staff?.[name]
  if (!record || !(amount > 0)) return 0
  const before = record.level
  const quick = charmLevel(sim, book, name, 'learn')
  record.exp += Math.round(amount * (quick ? 1 + CHARMS.learn[quick - 1] : 1))
  while (record.level < levelCapOf(record, book) && record.exp >= expToNext(record.level, book)) {
    record.exp -= expToNext(record.level, book)
    record.level++
    record.points = (record.points ?? 0) + tunedAt(book, 'staff.pointsByStar', record.star - 1)
  }
  // At the highest they can reach it stops filling, and waits for a 突破 to go on.
  record.exp = Math.min(record.exp, expToNext(record.level, book))
  return record.level - before
}

export const GROWN_STAT = 40
/** The same for someone of five stars (rise.js). */
export const PEAK_GROWN = 50
export const grownOf = record => ((record?.star ?? 0) >= PEAK_STAR ? PEAK_GROWN : GROWN_STAT)
/** Points placed (in place): `count` on one stat, or with none named all of them, most where they lean. → [[stat, points]] placed. */
export function placePoints(sim, book, name, stat = '', count = 1) {
  const record = sim.staff?.[name]
  const placed = {}
  if (!record) return []
  const lean = leanOf(book, name, record.stats)
  const rand = randomFrom(seedOf('sim-level', name, String(record.level), String(record.points ?? 0)))
  for (let left = stat ? count : record.points ?? 0; left > 0 && record.points > 0; left--) {
    const room = SIM_STATS.filter(id => record.stats[id] < grownOf(record) && (!stat || id === stat))
    if (!room.length) break
    const id = stat || (room.includes(lean) && rand() < 0.55 ? lean : room[Math.floor(rand() * room.length)])
    record.stats[id]++
    record.points--
    placed[id] = (placed[id] ?? 0) + 1
  }
  if (!record.points) delete record.points
  return Object.entries(placed)
}

/** The two 特长 someone may choose from at LEARN_AT: the same two each time they are looked at. */
export function learnChoices(name) {
  const ids = Object.keys(LEARNED)
  const rand = randomFrom(seedOf('sim-learn', name))
  const [first] = ids.splice(Math.floor(rand() * ids.length), 1)
  return [first, ids[Math.floor(rand() * ids.length)]]
}

export const canLearn = record => Boolean(record) && record.level >= LEARN_AT && !record.learned

/** Who can be given a lesson today: able to work, not taught yet today, and not at the highest they can reach. */
export const canTrain = (sim, book, name) => canWork(sim, book, name) && !(sim.trained ?? []).includes(name) && sim.staff?.[name]?.level < levelCapOf(sim.staff[name], book)

export const trainCost = (moneyBase, book = null) => Math.max(5, Math.round(moneyBase * tuned(book, 'staff.trainPrice')))
export const trainGain = (slotLevel, book = null) => Math.round(tuned(book, 'staff.trainExp') * (1 + 0.25 * ((slotLevel || 1) - 1)))

// ─── 招贤帖 ────────────────────────────────────────────────────────────────

const weekOf = day => Math.floor((Math.max(1, day) - 1) / 7)
export const tokenPrice = (moneyBase, book = null) => Math.max(5, Math.round(moneyBase * tuned(book, 'recruit.tokenPrice')))
/** How many more 招贤帖 may be bought this week. */
export const tokensLeft = (sim, book = null) => tokensAWeek(book) - (sim.bought?.week === weekOf(sim.day) ? sim.bought.count : 0)
export function noteBought(sim, count, book = null) {
  sim.bought = { week: weekOf(sim.day), count: tokensAWeek(book) - tokensLeft(sim, book) + count }
}

/**
 * 招贤帖 that come of how the venue does, counted at closing (in place): 3 for a 考核 passed, 1 for each level of
 * 口碑 first reached, 2 for each tier above neutral first reached with a side. Where a side stands at the first closing
 * is where the story began with it (an opening writes it in its variables), not a tier reached. → [{ why, count, faction? }]
 */
export function tokenRewards(sim, book, { passed = false } = {}) {
  if (!book?.recruits?.length) return []
  const given = []
  if (passed) given.push({ why: 'goal', count: 3 })
  const top = sim.fameTop ?? 1
  if (sim.fameLevel > top) given.push({ why: 'fame', count: sim.fameLevel - top })
  sim.fameTop = Math.max(top, sim.fameLevel)
  sim.repTop = { ...(sim.repTop ?? {}) }
  for (const faction of book.factions ?? []) {
    const rank = repTierOf(repOf(sim, book, faction.id), book).rank
    const was = Math.max(sim.repTop[faction.id] ?? rank, neutralRank(book))
    if (rank > was) given.push({ why: 'rep', count: 2 * (rank - was), faction: faction.name })
    sim.repTop[faction.id] = Math.max(was, rank)
  }
  sim.tokens = (sim.tokens ?? 0) + given.reduce((sum, item) => sum + item.count, 0)
  return given
}

// ─── Drawing ───────────────────────────────────────────────────────────────

/** The tier of 声望 a side must be at before someone of theirs will come: one above neutral, a four-star two (or the highest there is). null for one of no side, or one who comes whatever their side thinks (`free`). */
export function tierNeeded(book, person) {
  if (person.free || !factionOf(book, person.name)) return null
  const tiers = factionTiersOf(book)
  return tiers[Math.min(tiers.length - 1, neutralRank(book) + (person.star === 4 ? 2 : 1))]
}

export function willCome(sim, book, person) {
  const need = tierNeeded(book, person)
  return !need || repOf(sim, book, factionOf(book, person.name).id) >= need.at
}

/** The chance in a hundred of each star on the next draw, before who there is to draw is looked at. */
export function starRates(pity = 0, book = null) {
  // The card's odds as so many in a hundred, whatever they add up to.
  const given = tuned(book, 'recruit.odds'), sum = given.reduce((all, rate) => all + rate, 0)
  const odds = sum > 0 && sum !== 100 ? given.map(rate => (rate * 100) / sum) : sum > 0 ? given : [100, 0, 0, 0]
  const four = pity + 1 >= sureAt(book) ? 100 : Math.min(100, odds[3] + Math.max(0, pity + 1 - likelierAfter(book)) * tuned(book, 'recruit.pityStep'))
  const left = odds[3] < 100 ? (100 - four) / (100 - odds[3]) : 0
  return [...odds.slice(0, 3).map(rate => rate * left), four]
}

/** With no one of a star willing to come, its draws go to the next below, or with none below to the next above. */
function starWith(open, star) {
  for (let s = star; s >= 1; s--) if (open.some(person => person.star === s)) return s
  for (let s = star + 1; s <= 4; s++) if (open.some(person => person.star === s)) return s
  return 0
}

/** What the next draw can come to, as it is: { rates: [four numbers], open, shut } (people who will come, and who will not yet). */
export function drawOdds(sim, book) {
  const pool = (book?.recruits ?? []).filter(person => !person.foe)
  const open = pool.filter(person => willCome(sim, book, person))
  const rates = [0, 0, 0, 0]
  starRates(sim.pity ?? 0, book).forEach((rate, i) => {
    const star = starWith(open, i + 1)
    if (star) rates[star - 1] += rate
  })
  return { rates: rates.map(rate => Math.round(rate * 10) / 10), open, shut: pool.filter(person => !open.includes(person)) }
}

function drawOne(sim, book, { seedBase, atLeast = 1 }) {
  const { open } = drawOdds(sim, book)
  if (!open.length) return null
  const rand = randomFrom(seedOf('sim-draw', seedBase, String(sim.day), String(sim.drawn ?? 0)))
  const rates = starRates(sim.pity ?? 0, book)
  const roll = rand() * 100
  let star = 4
  // From the best down, so the last of a ten takes nothing from a four-star's chance.
  if (roll >= rates[3]) star = roll < rates[3] + rates[2] ? 3 : roll < rates[3] + rates[2] + rates[1] ? 2 : 1
  star = starWith(open, Math.max(star, atLeast))
  const pool = open.filter(person => person.star === star)
  const weight = person => (person.season && person.season === sim.season ? 3 : 1)
  let pick = rand() * pool.reduce((sum, person) => sum + weight(person), 0)
  const person = pool.find(item => (pick -= weight(item)) < 0) ?? pool[pool.length - 1]
  sim.drawn = (sim.drawn ?? 0) + 1
  sim.pity = star === 4 ? 0 : (sim.pity ?? 0) + 1
  const got = { name: person.name, star }
  const record = sim.staff?.[person.name]
  if (record) {
    if (record.rank < MAX_RANK) {
      record.rank++
      for (const id of SIM_STATS) record.stats[id] = Math.min(grownOf(record), record.stats[id] + 1)
      return { ...got, kind: 'rank', rank: record.rank }
    }
  } else if (takeOn(sim, book, person.name, 'draw', { seedBase })) return { ...got, kind: 'new' }
  // No bed left in the house: they wait for one. Nowhere further to go with them: what they knew stays, as 心得.
  else if (waitFor(sim, book, person.name, 'draw')) return { ...got, kind: 'wait' }
  sim.insight = (sim.insight ?? 0) + 1
  return { ...got, kind: 'insight' }
}

/**
 * Draws once or ten times, a 招贤帖 each (in place); of ten at least one is of three stars. → [{ name, star, kind:
 * 'new' | 'rank' | 'wait' | 'insight', rank? }], or null when there are too few 招贤帖 or no one will come.
 */
export function drawPeople(sim, book, count, { seedBase = 'sim' } = {}) {
  if ((sim.tokens ?? 0) < count || !drawOdds(sim, book).open.length) return null
  const got = []
  for (let n = 0; n < count; n++) {
    const floor = tuned(book, 'recruit.tenFloor')
    const last = count === 10 && n === 9 && !got.some(person => /** @type {{ star: number }} */ (person).star >= floor)
    got.push(drawOne(sim, book, { seedBase, atLeast: last ? floor : 1 }))
  }
  sim.tokens -= count
  return got
}

// ─── 入伙 ──────────────────────────────────────────────────────────────────

/**
 * The 入伙 events of the people the card lets join (`canJoin`): on a day such a one is in, their bond at the third
 * tier and their side at neutral or better, they may be asked to stay. Added to the book as it is read, never kept.
 */
export function joinEvents(book) {
  const third = bondTiersOf(book)[2]?.at ?? 50
  const neutral = factionTiersOf(book)[neutralRank(book)].at
  return (book?.recruits ?? []).filter(person => person.canJoin).map(person => {
    const faction = factionOf(book, person.name)
    return {
      id: `join-${person.name.slice(0, 19)}`,
      builtin: 'join',
      title: `${person.name}想留下来`,
      kind: 'story',
      text: `${person.name}打量着店里，话里话外，是想留下来帮忙。`,
      who: person.name,
      weight: 2,
      when: { bond: { [person.name]: third }, ...(faction ? { rep: { [faction.id]: neutral } } : {}), notStaff: [person.name], forced: true, cooldown: 7 },
      options: [
        { label: '请人留下', risk: 'safe', win: [{ id: 'join', who: person.name }] },
        { label: '先不急', risk: 'safe', win: [] },
      ],
      ignore: [],
    }
  })
}
