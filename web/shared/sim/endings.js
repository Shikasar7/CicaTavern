// @ts-check
// 结局 (docs/2026-12-15_模拟经营重设计 第 6.3、6.4 节): how a game at the venue ends. A card that writes `endings` has a
// game of so many days (`length`, 56 by default: four seasons); on the last of them the rules say which ending it came
// to, and some (mostly bad ones) may come before. One of the venue and, if the player and someone have told each other
// so, one of the two of them. After it the player may go on (无尽), with no more endings. What has been reached is kept
// beside the card (server/sim-endings.mjs), not in the story. Also here: the debt a card may put on the venue, and
// wages. Pure, shared by the page and the server: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { crewOf, goneFrom, inCrew, leavePlace, powerAt, gradeOf, hasArt } from './crew.js'
import { bondTiersOf, moneyInner } from './effects.js'
import { cleanDid, didAll } from './events.js'
import { bondOf, factionOf, factionTiersOf, repFits, repOf, repTierOf } from './factions.js'
import { caughtOf, heatOf } from './shadow.js'
import { tuned, tunedAt } from './tune.js'

export const ENDING_KINDS = ['venue', 'hidden', 'bad', 'bond']
export const DEFAULT_LENGTH = 56
const MAX_ENDINGS = 40
/** 考核 of a game with a length: what the small ones ask of the season's, and what is paid of each when it is met. */
export const SMALL_SHARE = 0.45
const PAID = { small: 0.45, big: 0.8 }
// What a day's work costs, by star, as a share of the money that counts at the venue now (engine.js eventMoneyBase),
// and a little more for each level; how many days running unpaid before someone leaves, and what each costs in 好感:
// the card's 数值表 (tune.js wages.*).

const clip = (value, max = 24) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const cleanId = (value, fallback) => {
  const s = String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24)
  return s || fallback
}
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
const names = (raw, most) => [...new Set((Array.isArray(raw) ? raw : []).map(item => clip(item)).filter(Boolean))].slice(0, most)
const record = raw => (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {})

/** A count of sides at a tier: { tier, count }. */
function cleanCount(raw) {
  const tier = clip(raw?.tier, 8)
  return tier ? { tier, count: whole(raw.count, 1, 24, 1) } : null
}

/** What an ending asks for. Everything written must hold; nothing written always does. */
function cleanWhen(raw) {
  const when = record(raw)
  const bond = Object.fromEntries(Object.entries(record(when.bond)).map(([who, at]) => [clip(who), whole(at, 0, 100, 0)]).filter(([who]) => who).slice(0, 4))
  const rep = Object.fromEntries(Object.entries(record(when.rep)).map(([ref, want]) => [clip(ref), typeof want === 'number' ? whole(want, -100, 100, 0) : clip(want, 12)]).filter(([ref, want]) => ref && want !== '').slice(0, 6))
  return {
    ...(Number(when.minDay) >= 1 ? { minDay: whole(when.minDay, 1, 999, 1) } : {}),
    // In the card's own money, as its author counts it.
    ...(Number.isFinite(Number(when.money)) && when.money !== undefined && when.money !== null ? { money: Number(when.money) } : {}),
    ...(Number(when.fame) >= 1 ? { fame: whole(when.fame, 1, 10, 1) } : {}),
    ...(Number(when.grade) >= 2 ? { grade: whole(when.grade, 1, 5, 1) } : {}),
    ...(Object.keys(bond).length ? { bond } : {}),
    ...(Object.keys(rep).length ? { rep } : {}),
    // 至少几家到某一档; 没有一家在某一档以下 (that tier included).
    ...(cleanCount(when.sides) ? { sides: cleanCount(when.sides) } : {}),
    ...(clip(when.noneBelow, 8) ? { noneBelow: clip(when.noneBelow, 8) } : {}),
    // 至少几家结了死仇 (the lowest tier there is).
    ...(Number(when.hated) >= 1 ? { hated: whole(when.hated, 1, 24, 1) } : {}),
    ...(names(when.flags, 6).length ? { flags: names(when.flags, 6) } : {}),
    ...(names(when.notFlags, 6).length ? { notFlags: names(when.notFlags, 6) } : {}),
    ...(names(when.staff, 6).length ? { staff: names(when.staff, 6) } : {}),
    ...(Number(when.crew) >= 1 ? { crew: whole(when.crew, 1, 24, 1) } : {}),
    ...(when.debt === 'paid' || when.debt === 'owed' ? { debt: when.debt } : {}),
    ...(Number(when.missed) >= 1 ? { missed: whole(when.missed, 1, 9, 3) } : {}),
    // 暗账 (shadow.js): what has come off how often, 风声 no higher than this, how many times taken away.
    ...(cleanDid(when.did) ? { did: cleanDid(when.did) } : {}),
    ...(Number.isFinite(Number(when.heatBelow)) && when.heatBelow ? { heatBelow: whole(when.heatBelow, 1, 100, 30) } : {}),
    ...(Number(when.caught) >= 1 ? { caught: whole(when.caught, 1, 9, 2) } : {}),
    ...(Number(when.unpaid) >= 1 ? { unpaid: whole(when.unpaid, 1, 30, 5) } : {}),
  }
}

/**
 * The endings a card writes: { id, name, kind, text, epilogue?, hint?, early?, who?, priority, when }.
 * `text` is for the player, `epilogue` for the model that writes the last chapter, `hint` for the 图鉴 before it is
 * reached. `early`: judged at every closing, not only the last (a bad one is, unless it says otherwise). A `bond` one
 * needs `who`; the player and that person agree to it first (heartEvents).
 */
export function cleanEndings(raw) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : [])
    .filter(item => item && typeof item === 'object' && clip(item.name, 20))
    .map((item, index) => {
      const kind = ENDING_KINDS.includes(item.kind) ? item.kind : 'venue'
      const who = clip(item.who)
      const early = kind !== 'bond' && (kind === 'bad' ? item.early !== false : item.early === true)
      return {
        id: cleanId(item.id, `ending-${index + 1}`),
        name: clip(item.name, 20),
        kind,
        text: clip(item.text, 200),
        ...(clip(item.epilogue, 300) ? { epilogue: clip(item.epilogue, 300) } : {}),
        ...(clip(item.hint, 60) ? { hint: clip(item.hint, 60) } : {}),
        ...(early ? { early: true } : {}),
        ...(kind === 'bond' && who ? { who } : {}),
        priority: whole(item.priority, 0, 99, { hidden: 30, venue: 10, bad: 20, bond: 10 }[kind]),
        when: cleanWhen(item.when),
      }
    })
    // A bad one that asks for nothing would end the game on its first day; a bond one with nobody is nobody's.
    .filter(item => (item.kind !== 'bond' || item.who) && (!item.early || Object.keys(item.when).length) && !seen.has(item.id) && seen.add(item.id))
    .slice(0, MAX_ENDINGS)
}

export const cleanLength = raw => whole(raw, 14, 112, DEFAULT_LENGTH)

/** The season's 考核 as a card writes them: four, each at least the one before; else none (seasonsOf). */
export function cleanSeasons(raw) {
  const list = Array.isArray(raw) ? raw.slice(0, 4).map(value => whole(value, 80, 500000, 0)) : []
  return list.length === 4 && list.every((value, i) => value && (!i || value >= list[i - 1])) ? list : null
}

/** The four 考核 of a game with a length: the card's, else grown from its first. */
const seasonsOf = book => book.goals.seasons ?? [1, 2.4, 4.5, 7].map(times => Math.round((book.goals.baseTarget * times) / SMALL_SHARE))

/** 欠债: { name, to?, total, due }: what the venue owes, to whom, and by which day. In the venue's own count, as its prices. */
export function cleanDebt(raw) {
  const total = whole(raw?.total, 100, 1000000, 0)
  if (!total || !clip(raw.name, 16)) return null
  return { name: clip(raw.name, 16), ...(clip(raw.to, 16) ? { to: clip(raw.to, 16) } : {}), total, due: whole(raw.due, 7, 112, 49) }
}

export const hasEndings = book => Boolean(book?.endings?.length)

// ─── 考核 by season ─────────────────────────────────────────────────────────

/**
 * The 考核 of a day in a game with a length: every `everyDays` a small one, the last of each season a big one. Past the
 * last day (无尽) they stay as the last season's. → { stage, dueDay, target, big, paid (the share of it that is paid) }
 */
export function seasonGoalOf(book, day) {
  const every = book.goals.everyDays || 7
  const quarter = Math.max(every, Math.round(book.length / 4))
  const at = Math.max(1, day)
  const season = Math.floor((at - 1) / quarter)
  const inSeason = at - season * quarter
  const due = Math.min(quarter, Math.ceil(inSeason / every) * every)
  // What is left of a season after its last whole stretch goes with it.
  const big = due + every > quarter
  const dueDay = season * quarter + (big ? quarter : due)
  const target = seasonsOf(book)[Math.min(3, season)]
  return { stage: season * Math.max(1, Math.floor(quarter / every)) + Math.min(Math.max(1, Math.floor(quarter / every)), Math.ceil(inSeason / every)), dueDay, target: big ? target : Math.round(target * SMALL_SHARE), big, paid: big ? PAID.big : PAID.small }
}

// ─── Wages ────────────────────────────────────────────────────────────────

/** What the day's wages come to: of those who came to work, not the card's own partners. Only on a card that takes people on. */
export function wagesOf(sim, book, moneyBase = 260) {
  if (!book?.recruits?.length) return 0
  const partners = new Set((book.cast ?? []).map(member => member.name))
  return Math.round(Object.entries(sim?.staff ?? {}).filter(([name]) => !partners.has(name)).reduce((sum, [, one]) => sum + Math.max(1, moneyBase * tunedAt(book, 'wages.byStar', one.star - 1) * (1 + tuned(book, 'wages.perLevel') * (one.level - 1))), 0) * (hasArt(sim, 'thrift') ? 0.85 : 1))
}

/**
 * Pays the day's wages (in place). What cannot be paid is not owed, but remembered: each who went without thinks less of
 * the keeper, and after so many days running (wages.patience) the one with least to hold them goes. → { wages, paid, left? } or null.
 */
export function payWages(sim, book, moneyBase = 260, { calm = powerAt(sim, book, 'calm') } = {}) {
  const wages = wagesOf(sim, book, moneyBase)
  if (!wages) {
    sim.unpaid = 0
    return null
  }
  const paid = Math.min(Math.max(0, sim.funds), wages)
  sim.funds -= paid
  if (paid >= wages) {
    sim.unpaid = 0
    return { wages, paid }
  }
  sim.unpaid = (sim.unpaid ?? 0) + 1
  const partners = new Set((book.cast ?? []).map(member => member.name))
  const hired = Object.keys(sim.staff).filter(name => !partners.has(name))
  if (!calm) for (const name of hired) if (sim.cast[name]) sim.cast[name].bond = Math.max(0, (sim.cast[name].bond ?? 0) - tuned(book, 'wages.unpaidBond'))
  // Whoever is on the road or held is not there to walk out.
  const there = hired.filter(name => !goneFrom(sim, name))
  if (sim.unpaid % tuned(book, 'wages.patience') || !there.length) return { wages, paid }
  const left = there.sort((a, b) => (sim.cast[a]?.bond ?? 0) - (sim.cast[b]?.bond ?? 0) || sim.staff[a].star - sim.staff[b].star)[0]
  const bond = sim.cast[left]?.bond ?? 0
  sim.staff = { ...sim.staff }
  sim.cast = { ...sim.cast }
  delete sim.staff[left]
  delete sim.cast[left]
  for (const slot of sim.slots ?? []) leavePlace(slot, left)
  if (factionOf(book, left) || book.bindings?.bonds?.[left]) sim.bonds = { ...(sim.bonds ?? {}), [left]: bond }
  return { wages, paid, left }
}

// ─── Judging ──────────────────────────────────────────────────────────────

/** Whether all an ending asks for is there. */
export function endingFits(sim, book, when = {}) {
  if (when.minDay && sim.day < when.minDay) return false
  if (when.money !== undefined && sim.funds < moneyInner(book, when.money)) return false
  if (when.fame && (sim.fameLevel ?? 1) < when.fame) return false
  if (when.grade && gradeOf(sim) + 1 < when.grade) return false
  for (const [who, at] of Object.entries(when.bond ?? {})) if ((bondOf(sim, who) ?? 0) < at) return false
  for (const [ref, want] of Object.entries(when.rep ?? {})) if (!(book.factions ?? []).some(faction => faction.id === ref || faction.name === ref) || !repFits(sim, book, ref, want)) return false
  const rankOf = name => factionTiersOf(book).findIndex(tier => tier.name === name)
  const ranks = (book.factions ?? []).map(faction => repTierOf(repOf(sim, book, faction.id), book).rank)
  if (when.sides && (rankOf(when.sides.tier) < 0 || ranks.filter(rank => rank >= rankOf(when.sides.tier)).length < when.sides.count)) return false
  if (when.hated && ranks.filter(rank => rank === 0).length < when.hated) return false
  if (when.noneBelow && ranks.some(rank => rank <= rankOf(when.noneBelow))) return false
  const flags = sim.flags ?? []
  if ((when.flags ?? []).some(flag => !flags.includes(flag)) || (when.notFlags ?? []).some(flag => flags.includes(flag))) return false
  if ((when.staff ?? []).some(who => !inCrew(sim, book, who))) return false
  if (when.crew && crewOf(sim, book).length < when.crew) return false
  if (when.debt && (!book.debt || (when.debt === 'paid') !== !(sim.debt > 0))) return false
  if (when.missed && (sim.goalMissed ?? 0) < when.missed) return false
  if (when.unpaid && (sim.unpaid ?? 0) < when.unpaid) return false
  if (when.did && !didAll(sim, when.did)) return false
  if (when.heatBelow && heatOf(sim) > when.heatBelow) return false
  if (when.caught && caughtOf(sim) < when.caught) return false
  return true
}

/** What a game that came to none of the card's own endings comes to. */
export const PLAIN_ENDING = { id: 'plain', builtin: 'plain', name: '日子照旧', kind: 'venue', text: '没有大富大贵，也没有散场。店还开着，灯还亮着，明天照旧有人推门进来。' }

// The last invitation is independent of who's visiting today. Keep each route's
// threshold (including the default bond tier) and recheck all ending requirements.
export function finalHeartChoices(sim, book) {
  if (sim.heart || sim.endless || sim.ending) return []
  return (book.events ?? []).filter(event => {
    if (event.builtin !== 'heart') return false
    const pair = endingById(book, event.heartEnding)
    return pair?.kind === 'bond' && endingFits(sim, book, event.when) && endingFits(sim, book, pair.when)
  })
}

/** An ending by its id, the plain one too. */
export const endingById = (book, id) => (id === PLAIN_ENDING.id ? PLAIN_ENDING : (book?.endings ?? []).find(ending => ending.id === id) ?? null)

/**
 * The ending the venue comes to as the day closes, if any: one called by an event (`asked`), an early one, or on the
 * game's last day the first of all that fit. None once one was reached. → the board's record of it, or null:
 * { id, name, kind, day, bond?, facts }
 */
export function judgeEnding(sim, book, { asked = '' } = {}) {
  if (!hasEndings(book) || sim.ending || sim.endless) return null
  const first = list => [...list].sort((a, b) => b.priority - a.priority)[0] ?? null
  const venue = book.endings.filter(ending => ending.kind !== 'bond')
  const fits = list => list.filter(ending => endingFits(sim, book, ending.when))
  const found = endingById(book, asked)
    ?? (sim.day >= book.length ? first(fits(venue)) ?? PLAIN_ENDING : first(fits(venue.filter(ending => ending.early))))
  if (!found || found.kind === 'bond') return null
  // 情缘: whoever the player and they agreed on, if it still holds; not with the house lost.
  const pair = sim.heart ? endingById(book, sim.heart) : null
  const bond = pair && found.kind !== 'bad' && endingFits(sim, book, pair.when) ? pair : null
  return { id: found.id, name: found.name, kind: found.kind, day: sim.day, ...(bond ? { bond: { id: bond.id, name: bond.name, who: bond.who } } : {}), facts: factsOf(sim, book) }
}

/** The numbers of the game, for the page's ending card and the model's last chapter. `funds` in the venue's count. */
export function factsOf(sim, book) {
  const people = [...new Set([...Object.keys(sim.cast ?? {}), ...Object.keys(sim.bonds ?? {})])].map(name => ({ name, bond: bondOf(sim, name) ?? 0 })).filter(one => one.bond > 0).sort((a, b) => b.bond - a.bond)
  const sides = (book.factions ?? []).map(faction => ({ name: faction.name, rep: repOf(sim, book, faction.id) })).filter(side => side.rep).sort((a, b) => b.rep - a.rep)
  return {
    funds: sim.funds,
    fame: sim.fameLevel ?? 1,
    passed: sim.goalsPassed ?? 0,
    missed: sim.goalWarnings ?? 0,
    crew: crewOf(sim, book).length,
    people: people.slice(0, 3),
    best: sides[0]?.rep > 0 ? sides[0].name : '',
    worst: sides.length && sides[sides.length - 1].rep < 0 ? sides[sides.length - 1].name : '',
    ...(book.debt ? { debt: Math.max(0, sim.debt ?? 0) } : {}),
  }
}

/** Whether the board waits for the player to say whether to go on: nothing else is done on it till then. */
export const atEnding = sim => Boolean(sim?.ending) && !sim.endless

// ─── 表明心意 ──────────────────────────────────────────────────────────────

/**
 * 表明心意 belongs to the player's own actions and the final invitation, outside the daily draw.
 * Once said it goes with the venue's ending. Added to the book as it is read
 * (engine.js resolveSimBook), never kept.
 */
export function heartEvents(book) {
  const last = bondTiersOf(book)[bondTiersOf(book).length - 1].at
  return (book?.endings ?? []).filter(ending => ending.kind === 'bond').map(ending => {
    const { bond, rep, flags, notFlags, staff, minDay } = ending.when
    return {
      id: `heart-${ending.id.slice(0, 18)}`,
      builtin: 'heart',
      heartEnding: ending.id,
      title: `和${ending.who}的话`,
      kind: 'story',
      text: `打烊以后，${ending.who}没有走。灯底下只剩你们两个，有些话再不说，就一直不说了。`,
      who: ending.who,
      weight: 1,
      when: { bond: { ...(bond ?? {}), [ending.who]: bond?.[ending.who] ?? last }, ...(rep ? { rep } : {}), ...(flags ? { flags } : {}), ...(notFlags ? { notFlags } : {}), ...(staff ? { staff } : {}), ...(minDay ? { minDay } : {}), heartFree: true, cooldown: 10 },
      options: [
        { label: '说出来', risk: 'safe', win: [{ id: 'heart', ending: ending.id }] },
        { label: '放在心里', risk: 'safe', win: [] },
      ],
      ignore: [],
    }
  })
}
