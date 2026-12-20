// 事件抉择 (docs/2026-12-15_模拟经营重设计 第 4 节): things that happen at the venue and wait for the player to choose
// what to do, each choice with its cost, its risk and, for some, a roll. The rules draw them, roll them and settle what
// comes of them; the model only tells them. Pure, shared by the page and the server: no DOM, no clock.
//
// A card's `events` are of two kinds: one written as a line of text is a 氛围事件 (`moods`), told to the model on a day
// as it always was, with nothing to choose; one written as an object is an event with options (`events`).
// Runs on old WebViews too: no ??=, no \p{}.
import { givesSum } from './sides.js'
import { chanceOf, judge, randomFrom, seedOf } from '../game/dice.js'
import { DEFAULT_STAT, SIM_STATS, canWork, charmLevel, crewOf, guardLeaves, hasPower, leavePlace, pathOn, goneFrom, powerAt, inCrew, postScore, statOf, gradeOf, dieOf } from './crew.js'
import { SEASONS } from './effects.js'
import { bondOf, changeRep, factionById, moveBond, presentAt, repFits, repOf } from './factions.js'
import { beastBars, beastDef, gainBeast } from './beasts.js'
import { gainPrint, printById } from './forge.js'
import { fameLevelOf, tuned } from './tune.js'
import { gainGear, gearById } from './gear.js'
import { caughtOf, didOf, heatOf, holdOne, moveHeat, oweSide, pleaders, settled, shadowOf } from './shadow.js'
import { gainExp, takeOn, waitFor } from './staff.js'
import { hasAll, pileOf, stuffOf, takeAll, thingOf } from './stuff.js'
import { clueOf } from './mystery.js'
import { settleKnots } from './rise.js'
import { relicRoom } from './renown.js'

export const EVENT_KINDS = ['daily', 'guest', 'faction', 'crisis', 'story']
export const EVENT_RISKS = ['safe', 'risky', 'gamble']
/** How hard a check is: what d20 + the stat's modifier must come to (dice.js judge, 险胜 counting as getting there). */
export const EVENT_DCS = { easy: 8, normal: 13, hard: 17 }
export { SIM_STATS, statOf }
const SIZES = ['small', 'medium', 'large']
const SIZE_POINTS = { small: 1, medium: 2, large: 3 }
const MAX_MOODS = 20
const MAX_OPTIONS = 4
const MAX_EFFECTS = 4
const MAX_FLAGS = 140
const MAX_SCHEDULED = 12

/**
 * What an event can come to. `values` by size: money is a share of the money that counts at the venue now (the
 * current 考核 target), so it is worth as much on day 40 as on day 4; the rest are counts. `sign` ones can be a loss
 * (`minus`); `bad` ones only ever are.
 */
export const EVENT_EFFECTS = {
  // `huge` is only for the rules' own (shadow.js): a card cannot write it.
  money: { values: { small: 0.05, medium: 0.12, large: 0.25, huge: 0.6 }, sign: true },
  fame: { values: { small: 2, medium: 5, large: 10 }, sign: true },
  // 好感 comes over weeks, not in a few events (user 2026-12-17: 好感度升满一般需要 20 天以上).
  bond: { values: { small: 2, medium: 5, large: 10 }, sign: true },
  rep: { values: { small: 5, medium: 12, large: 25 }, sign: true },
  item: { values: { small: 1, medium: 2, large: 3 } },
  token: { values: { small: 1, medium: 2, large: 4 } },
  exp: { values: { small: 20, medium: 50, large: 100 } },
  // 升星 (rise.js): 星辉, what it takes to raise someone a star.
  dust: { values: { small: 1, medium: 2, large: 3 } },
  // 星核: the one thing a fifth star cannot do without.
  core: { values: { small: 1, medium: 1, large: 1 } },
  rest: { values: { small: 1, medium: 2, large: 4 }, bad: true },
  damage: { values: { small: 1, medium: 2, large: 3 }, bad: true },
  flag: {},
  next: {},
  // 装备 (gear.js): one of the card's things, by its id.
  gear: {},
  // 图纸 (forge.js), a 方子 the house has not (patrons, yield.js): by the card's own ids.
  blueprint: {},
  recipe: {},
  // 活物 (beasts.js): one comes to stay, by its id or its name.
  beast: {},
  // One of the card's 招牌, hung up if there is room.
  relic: {},
  join: {},
  // 结局 (endings.js): the card's ending the day closes to; two people who have said it.
  ending: {},
  heart: {},
  // 暗账 (shadow.js): 风声 up, or down (`minus`); someone held. The rest only the rules' own events do: a favour asked of
  // the side that thinks best of the house, an arrest, every door shut for two days.
  heat: { values: { small: 5, medium: 12, large: 25 }, sign: true },
  held: {},
  favour: {},
  caught: {},
  shut: {},
}
const RULES_ONLY = ['heart', 'favour', 'caught', 'shut']
export const SHUT_DAYS = 2
/** What a card may write. */
export const EVENT_EFFECT_IDS = Object.keys(EVENT_EFFECTS).filter(id => !RULES_ONLY.includes(id))

/**
 * What an option may promise for its risk: the good it can bring (points: small 1, medium 2, large 3) and, for one
 * with a roll, the least harm a failure must do. Too much good is cut down; too little harm is made up with money lost.
 */
export const RISK_BUDGET = { safe: { good: 2, bad: 0 }, risky: { good: 4, bad: 1 }, gamble: { good: 6, bad: 3 } }

const clip = (value, max = 24) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const cleanId = (value, fallback) => {
  const s = String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24)
  return s || fallback
}
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
const words = (raw, most, max = 24) => [...new Set((Array.isArray(raw) ? raw : []).map(item => clip(item, max)).filter(Boolean))].slice(0, most)

/** Is this effect a good one (counted against what an option may promise)? */
const isGood = effect => Boolean(EVENT_EFFECTS[effect.id]?.values) && !EVENT_EFFECTS[effect.id].bad && effect.id !== 'heat' && !effect.minus
const isBad = effect => Boolean(EVENT_EFFECTS[effect.id]?.bad) || (Boolean(effect.minus) && effect.id !== 'heat')
const pointsOf = (effects, which) => effects.filter(which).reduce((sum, effect) => sum + (SIZE_POINTS[effect.size] ?? 0), 0)

function cleanEffect(raw) {
  if (!raw || typeof raw !== 'object' || !EVENT_EFFECT_IDS.includes(raw.id)) return null
  const def = EVENT_EFFECTS[raw.id]
  const effect = { id: raw.id }
  if (def.values) effect.size = SIZES.includes(raw.size) ? raw.size : 'small'
  if (def.sign && raw.minus === true) effect.minus = true
  if (raw.id === 'bond' || raw.id === 'rest' || raw.id === 'exp' || raw.id === 'join' || raw.id === 'held') {
    const who = clip(raw.who, 24)
    if (who) effect.who = who
  }
  if (raw.id === 'rep') {
    effect.faction = clip(raw.faction, 24)
    if (!effect.faction) return null
  }
  if (raw.id === 'item') {
    effect.name = clip(raw.name, 24)
    if (!effect.name) return null
    // So many of it, where a size will not do (材料).
    if (Number(raw.count) >= 1) effect.count = whole(raw.count, 1, 12, 1)
  }
  if (raw.id === 'blueprint' || raw.id === 'recipe' || raw.id === 'beast' || raw.id === 'relic') {
    effect[raw.id] = cleanId(raw[raw.id], '')
    if (!effect[raw.id]) return null
  }
  if (raw.id === 'gear') {
    effect.gear = cleanId(raw.gear, '')
    if (!effect.gear) return null
  }
  if (raw.id === 'damage') {
    const slot = clip(raw.slot, 24)
    if (slot) effect.slot = slot
  }
  if (raw.id === 'flag') {
    effect.name = clip(raw.name, 24)
    if (!effect.name) return null
    if (raw.minus === true) effect.minus = true
  }
  if (raw.id === 'ending') {
    effect.ending = cleanId(raw.ending, '')
    if (!effect.ending) return null
  }
  if (raw.id === 'next') {
    effect.event = cleanId(raw.event, '')
    if (!effect.event) return null
    effect.days = whole(raw.days, 1, 14, 1)
    // 日程 (calendar.js): what the player is told is coming; `quiet`: nothing, until someone listens for them.
    if (clip(raw.hint, 24)) effect.hint = clip(raw.hint, 24)
    if (raw.quiet === true) effect.quiet = true
  }
  return effect
}

/** What comes of one thing: at most one piece of 装备 among it (a second, or one already there, would only be money). */
const cleanEffects = raw => {
  let given = false
  return (Array.isArray(raw) ? raw : []).map(cleanEffect).filter(effect => effect && (effect.id !== 'gear' || (!given && (given = true)))).slice(0, MAX_EFFECTS)
}

/** What a card gives for something done, outside an event: the same effects, as they are written, the good ones only. */
export const cleanGains = raw => cleanEffects(raw).filter(effect => !isBad(effect) && !['next', 'ending', 'held', 'join'].includes(effect.id))

/** Bring the good an option promises down to what its risk allows: the largest first, a step at a time. */
function withinGood(effects, budget) {
  const out = effects.map(effect => ({ ...effect }))
  while (pointsOf(out, isGood) > budget) {
    const biggest = out.filter(isGood).sort((a, b) => SIZE_POINTS[b.size] - SIZE_POINTS[a.size])[0]
    const at = SIZES.indexOf(biggest.size)
    if (at > 0) biggest.size = SIZES[at - 1]
    else out.splice(out.indexOf(biggest), 1)
  }
  return out
}

/** A failure that does less harm than its risk asks for: made up with money lost. */
function withBad(effects, least) {
  const out = effects.map(effect => ({ ...effect }))
  let short = least - pointsOf(out, isBad)
  if (short <= 0) return out
  const lost = out.find(effect => effect.id === 'money' && effect.minus)
  if (lost) {
    const reach = Math.min(3, SIZE_POINTS[lost.size] + short)
    short -= reach - SIZE_POINTS[lost.size]
    lost.size = SIZES[reach - 1]
  }
  while (short > 0 && out.length < MAX_EFFECTS + 1) {
    const size = SIZES[Math.min(3, short) - 1]
    out.push({ id: 'money', size, minus: true })
    short -= SIZE_POINTS[size]
  }
  return out
}

function cleanCheck(raw) {
  if (!raw || typeof raw !== 'object' || !SIM_STATS.includes(raw.stat)) return null
  return {
    stat: raw.stat,
    by: raw.by === 'player' ? 'player' : 'staff',
    dc: Object.hasOwn(EVENT_DCS, raw.dc) ? raw.dc : 'normal',
  }
}

const FOE_TIERS = ['minion', 'normal', 'elite', 'boss']
const FOE_POWERS = ['远弱', '稍弱', '相当', '稍强', '强', '远强']
/** 动手 (bouts.js): whom an option has the player fight: [{ name, count, tier, power? }], at most four in all; null for none. */
export function cleanFight(raw) {
  let left = 4
  const out = []
  for (const foe of Array.isArray(raw) ? raw : []) {
    const name = clip(foe?.name, 24)
    const count = Math.min(left, whole(foe?.count, 1, 4, 1))
    if (!name || !count) continue
    left -= count
    out.push({ name, count, tier: FOE_TIERS.includes(foe.tier) ? foe.tier : 'normal', ...(FOE_POWERS.includes(foe.power) ? { power: foe.power } : {}) })
  }
  return out.length ? out : null
}

function cleanOption(raw) {
  if (!raw || typeof raw !== 'object') return null
  const label = clip(raw.label, 40)
  if (!label) return null
  const fight = cleanFight(raw.fight)
  // A fight is the player's own; with the card's fights off, or left to the story, it is their 武艺 that is rolled.
  const check = fight ? { stat: 'arms', dc: 'normal', ...cleanCheck(raw.check), by: 'player' } : cleanCheck(raw.check)
  const risk = EVENT_RISKS.includes(raw.risk) ? raw.risk : check ? 'risky' : 'safe'
  const costMoney = SIZES.includes(raw.cost?.money) ? raw.cost.money : ''
  const costAp = whole(raw.cost?.ap, 0, 2, 0)
  const cost = { ...(costMoney ? { money: costMoney } : {}), ...(costAp ? { ap: costAp } : {}) }
  // What is paid for buys more: each size of money and each point of time spent lets it come to that much more, so an
  // option that costs never comes to less than one that is free (user 2026-12-17: 付出和回报不成正比).
  const paid = (SIZE_POINTS[costMoney] ?? 0) + costAp
  const budget = { ...RISK_BUDGET[risk], good: RISK_BUDGET[risk].good + paid }
  const takes = (Array.isArray(raw.take) ? raw.take : []).map(one => ({ item: clip(one?.item, 24), count: whole(one?.count, 1, 12, 1) })).filter(one => one.item).slice(0, 2)
  const win = withinGood(cleanEffects(raw.win), budget.good)
  // Only one with a roll can fail; one that is not safe must cost something when it does.
  const lose = check ? (risk === 'safe' ? cleanEffects(raw.lose) : withBad(cleanEffects(raw.lose), budget.bad)) : []
  // An option may ask for more than its event does: shown, but not to be chosen until it is there.
  const { bond, rep, flags, notFlags, staff } = cleanWhen(raw.when)
  const when = { ...(bond ? { bond } : {}), ...(rep ? { rep } : {}), ...(flags ? { flags } : {}), ...(notFlags ? { notFlags } : {}), ...(staff ? { staff } : {}) }
  return {
    label,
    risk,
    ...(Object.keys(when).length ? { when } : {}),
    ...(Object.keys(cost).length ? { cost } : {}),
    // Something out of the store it takes.
    ...(takes.length ? { take: takes } : {}),
    ...(check ? { check } : {}),
    ...(fight ? { fight } : {}),
    // 点到为止: fought as a 切磋, one against one, nothing of it kept.
    ...(fight && raw.spar === true ? { spar: true } : {}),
    win,
    ...(check ? { lose: withinGood(lose, budget.good) } : {}),
    ...(clip(raw.note, 60) ? { note: clip(raw.note, 60) } : {}),
    // 后文: what is written of it once it is settled, for the player and the model both.
    ...(clip(raw.told, 320) ? { told: clip(raw.told, 320) } : {}),
    ...(check && clip(raw.toldLose, 320) ? { toldLose: clip(raw.toldLose, 320) } : {}),
  }
}

/** { id: how often } as a card writes it, or null. */
export function cleanDid(raw) {
  const list = raw && typeof raw === 'object' && !Array.isArray(raw) ? Object.entries(raw).map(([id, n]) => [cleanId(id, ''), whole(n, 1, 99, 1)]).filter(([id]) => id).slice(0, 4) : []
  return list.length ? Object.fromEntries(list) : null
}
export const didAll = (sim, did = {}) => Object.entries(did).every(([id, n]) => didOf(sim, id) >= n)

function cleanWhen(raw) {
  if (!raw || typeof raw !== 'object') return {}
  const bond = raw.bond && typeof raw.bond === 'object' && !Array.isArray(raw.bond)
    ? Object.fromEntries(Object.entries(raw.bond).map(([who, at]) => [clip(who, 24), whole(at, 0, 100, 0)]).filter(([who]) => who).slice(0, 4))
    : {}
  // 声望 a side must be at: '>=友善', '<=敌视' or a number (at least).
  const rep = raw.rep && typeof raw.rep === 'object' && !Array.isArray(raw.rep)
    ? Object.fromEntries(Object.entries(raw.rep).map(([ref, want]) => [clip(ref, 24), typeof want === 'number' ? Math.max(-100, Math.min(100, Math.round(want))) : clip(want, 12)]).filter(([ref, want]) => ref && want !== '').slice(0, 4))
    : {}
  const when = {
    ...(words(raw.staff, 4).length ? { staff: words(raw.staff, 4) } : {}),
    ...(words(raw.notStaff, 4).length ? { notStaff: words(raw.notStaff, 4) } : {}),
    ...(Number(raw.day) >= 1 ? { day: whole(raw.day, 1, 999, 1) } : {}),
    ...(Number(raw.minDay) >= 1 ? { minDay: whole(raw.minDay, 1, 999, 1) } : {}),
    ...(Number(raw.maxDay) >= 1 ? { maxDay: whole(raw.maxDay, 1, 999, 999) } : {}),
    ...(SEASONS.includes(raw.season) ? { season: raw.season } : {}),
    ...(clip(raw.weather, 24) ? { weather: clip(raw.weather, 24) } : {}),
    ...(Number(raw.fame) >= 1 ? { fame: whole(raw.fame, 1, 10, 1) } : {}),
    ...(Number(raw.grade) >= 2 ? { grade: whole(raw.grade, 1, 5, 1) } : {}),
    ...(Object.keys(bond).length ? { bond } : {}),
    ...(Object.keys(rep).length ? { rep } : {}),
    ...(words(raw.flags, 4).length ? { flags: words(raw.flags, 4) } : {}),
    ...(words(raw.notFlags, 4).length ? { notFlags: words(raw.notFlags, 4) } : {}),
    // 暗账 (shadow.js): how often a load or a job has come off ('runs', 'jobs': in all), and how high 风声 is at least.
    ...(cleanDid(raw.did) ? { did: cleanDid(raw.did) } : {}),
    ...(Number(raw.heat) >= 1 ? { heat: whole(raw.heat, 1, 100, 1) } : {}),
    ...(raw.once === true ? { once: true } : {}),
    // Comes only as another's `next`, never by itself.
    ...(raw.chained === true ? { chained: true } : {}),
    // Forced, it comes once; one that says otherwise comes again until what it asks for is no longer so.
    ...(raw.forced === true ? { forced: true, once: raw.once !== false } : {}),
  }
  if (when.day) when.once = true
  // One that says how long is kept as it says, whatever the card's 数值表 makes the rest (tune.js events.cooldown).
  if (raw.cooldown !== undefined && raw.cooldown !== null && raw.cooldown !== '' && Number.isFinite(Number(raw.cooldown))) when.cooldown = whole(raw.cooldown, 0, 60, 5)
  return when
}

function cleanEvent(raw, index) {
  const title = clip(raw.title, 24)
  if (!title) return null
  const options = (Array.isArray(raw.options) ? raw.options : []).map(cleanOption).filter(Boolean).slice(0, MAX_OPTIONS)
  if (options.length < 2) return null
  const when = cleanWhen(raw.when)
  return {
    id: cleanId(raw.id, `event-${index + 1}`),
    title,
    kind: EVENT_KINDS.includes(raw.kind) ? raw.kind : 'daily',
    text: clip(raw.text, 300),
    ...(clip(raw.who, 24) ? { who: clip(raw.who, 24) } : {}),
    weight: whole(raw.weight, 1, 5, 2),
    ...(Object.keys(when).length ? { when } : {}),
    // `hush`: what its options come to is not said beforehand (a 悬案 is not to be told by its rewards).
    ...(raw.hush === true ? { hush: true } : {}),
    // `brings`: whoever it is about comes by for it on its day, guest or not.
    ...(raw.brings === true && clip(raw.who, 24) ? { brings: true } : {}),
    options,
    ignore: cleanEffects(raw.ignore),
  }
}

/**
 * A book's `events` as written: lines of text are 氛围事件 (`moods`), objects events with options (`events`), each
 * cleaned, the ones that cannot be played left out. Chains (`next`) that point at an event that is not there go.
 */
export function cleanSimEvents(raw, book = null) {
  const list = Array.isArray(raw) ? raw : []
  const moods = list.filter(item => typeof item === 'string').map(item => clip(item, 100)).filter(Boolean).slice(0, MAX_MOODS)
  const seen = new Set()
  const events = list
    .filter(item => item && typeof item === 'object' && !Array.isArray(item))
    .map(cleanEvent)
    .filter(event => event && !seen.has(event.id) && seen.add(event.id))
    .slice(0, tuned(book, 'caps.events'))
  const ids = new Set(events.map(event => event.id))
  const known = effect => effect.id !== 'next' || ids.has(effect.event)
  for (const event of events) {
    event.ignore = event.ignore.filter(known)
    for (const option of event.options) {
      option.win = option.win.filter(known)
      if (option.lose) option.lose = option.lose.filter(known)
    }
  }
  return { events, moods }
}

/** The four stats as a card writes them for a person (`stats`) or the keeper (`keeper`): 1 to 20 each, 10 if not given. */
export function cleanStats(raw) {
  if (!raw || typeof raw !== 'object') return null
  const stats = {}
  for (const id of SIM_STATS) if (Number.isFinite(Number(raw[id])) && raw[id] !== '' && raw[id] !== null) stats[id] = whole(raw[id], 1, 20, DEFAULT_STAT)
  return Object.keys(stats).length ? stats : null
}

// ─── Drawing ──────────────────────────────────────────────────────────────

/** What of a condition (an event's or an option's `when`) on people, sides and marks is not there: [{ id: 'bond' | 'rep' | 'flag' | 'staff', … }]. */
export function unmet(sim, book, when = {}) {
  const out = []
  for (const [ref, want] of Object.entries(when.rep ?? {})) {
    const faction = factionById(book, ref)
    if (!faction || !repFits(sim, book, ref, want)) out.push({ id: 'rep', name: faction?.name ?? ref, want })
  }
  for (const [who, at] of Object.entries(when.bond ?? {})) if ((bondOf(sim, who) ?? 0) < at) out.push({ id: 'bond', who, at })
  for (const who of when.staff ?? []) if (!inCrew(sim, book, who) || goneFrom(sim, who)) out.push({ id: 'staff', who })
  if (when.anySworn && !pleaders(sim, book).length) out.push({ id: 'sworn' })
  const flags = sim.flags ?? []
  for (const flag of when.flags ?? []) if (!flags.includes(flag)) out.push({ id: 'flag', name: flag })
  for (const flag of when.notFlags ?? []) if (flags.includes(flag)) out.push({ id: 'flag', name: flag, not: true })
  return out
}

/** Whether someone an event is about is there for it: one who comes by on their own account (house.js meetEvents) is. */
const hereFor = (sim, book, event) => !event.who || event.comes || event.brings || (event.when?.held && goneFrom(sim, event.who) === 'held') || presentAt(sim, book, event.who)

/** Whether what an event asks for is there today. */
export const fitsDay = (sim, book, event, day) => fits(sim, book, event, day)
function fits(sim, book, event, day) {
  const when = event.when ?? {}
  // One who comes by after a fight comes only for that.
  if (event.comes) return false
  // What a notice comes to (calendar.js) comes with its notice.
  if ((book.notices ?? []).some(notice => notice.event === event.id)) return false
  if (when.chained) return false
  if (when.heartFree && (sim.heart || sim.endless)) return false
  const log = sim.eventLog?.[event.id]
  if (log && (when.once || day - log.last < (when.cooldown ?? tuned(book, 'events.cooldown')))) return false
  // One about someone happens only with them at the venue: a partner, or a guest who came in that day.
  if (!hereFor(sim, book, event)) return false
  if (when.day && when.day !== day) return false
  if (when.minDay && day < when.minDay) return false
  if (when.maxDay && day > when.maxDay) return false
  if (when.season && sim.season !== when.season) return false
  if (when.weather && sim.weather?.id !== when.weather && sim.weather?.name !== when.weather) return false
  if (when.fame && (sim.fameLevel ?? 1) < when.fame) return false
  if (when.grade && gradeOf(sim) + 1 < when.grade) return false
  if (when.held && goneFrom(sim, when.held) !== 'held') return false
  if (when.did && !didAll(sim, when.did)) return false
  if (when.heat && heatOf(sim) < when.heat) return false
  if ((when.notStaff ?? []).some(who => inCrew(sim, book, who))) return false
  return !unmet(sim, book, when).length
}

/** How much more likely a 危机 is when things go badly (a 考核 missed, or money short of the next one), and how much less with someone on guard. */
function weightOf(sim, book, event, moneyBase) {
  if (event.kind !== 'crisis') return event.weight
  const pressed = (sim.goalWarnings ?? 0) > 0 || sim.funds < moneyBase * 0.25
  return event.weight * (pressed ? 3 : 1) * guardLeaves(postScore(sim, book, 'guard')) * (powerAt(sim, book, 'watch') ? 0.8 : 1) * (pathOn(sim, 'strict') ? 0.8 : 1) * Math.max(0.3, 1 + givesSum(sim, book, 'trouble'))
}

/**
 * The event of a day, or null: one written for that very day, else one a chain set for it (or before it, waiting for its
 * person), else one forced by what has come about, else on a day events come (every `eventEvery`), with the chance of the card's 数值表 (tune.js events.chance), one of those
 * that fit, by weight. The same chat, day and venue draw the same.
 * → { event, scheduled } (what is left of the chains), with `event` null for none.
 */
export function drawSimEvent(sim, book, { seedBase = 'sim', moneyBase = 260 } = {}) {
  // Confessions have their own entry, never the day's story slot.
  const events = (book?.events ?? []).filter(event => event.builtin !== 'heart')
  const day = sim.day
  const scheduled = [...(sim.scheduled ?? [])]
  if (!events.length) return { event: null, scheduled }
  // What is written for this very day comes on it: a chain can wait a day, the day cannot. Only a notice's own event
  // (calendar.js), which has its day too, goes before.
  const dated = events.find(event => event.when?.day && fits(sim, book, event, day))
  const noticed = scheduled.some(item => item.day === day && (book.notices ?? []).some(notice => notice.event === item.id))
  if (dated && !noticed) return { event: dated, scheduled }
  const dueAt = scheduled.findIndex(item => item.day <= day && events.some(event => event.id === item.id && hereFor(sim, book, event)))
  if (dueAt >= 0) {
    const [due] = scheduled.splice(dueAt, 1)
    return { event: events.find(event => event.id === due.id), scheduled }
  }
  const forced = events.find(event => (event.when?.day || event.when?.forced) && fits(sim, book, event, day))
  if (forced) return { event: forced, scheduled }
  const every = Math.max(1, Math.min(3, book.eventEvery ?? 1))
  if ((day - 1) % every !== 0) return { event: null, scheduled }
  const rand = randomFrom(seedOf('sim-event-draw', seedBase, String(day)))
  if (rand() >= tuned(book, 'events.chance')) return { event: null, scheduled }
  const pool = events.filter(event => !event.when?.day && !event.when?.forced && fits(sim, book, event, day))
  const plain = pool.reduce((sum, event) => sum + weightOf({ ...sim, slots: [] }, book, event, moneyBase), 0)
  // What a guard keeps from the door is trouble that does not come, not something else in its place: the roll is over
  // what the weights were without one.
  let roll = rand() * plain
  for (const event of pool) {
    roll -= weightOf(sim, book, event, moneyBase)
    if (roll < 0) return { event, scheduled }
  }
  return { event: null, scheduled }
}

// ─── Choosing and what comes of it ─────────────────────────────────────────

/** What an option takes out of the store, by the things' ids. */
export const takenBy = (book, option) => (option?.take ?? []).map(one => ({ item: thingOf(book, one.item)?.id ?? one.item, count: one.count }))
/** What an option costs, in the venue's money and 行动点. */
export function costOf(option, moneyBase) {
  const money = option?.cost?.money ? Math.round(moneyBase * EVENT_EFFECTS.money.values[option.cost.money]) : 0
  return { money, ap: option?.cost?.ap ?? 0 }
}

/** What the one who does it brings to a roll: the stat asked for, and what 走运 (gear.js) is worth on the die. */
const rollStat = (sim, book, check, who) => {
  const by = check.by === 'player' ? '' : who
  return statOf(sim, book, by, check.stat) + 2 * charmLevel(sim, book, by, 'luck')
}

/** The chance (percent) an option comes off, with whom it would be done by; 100 for one with no roll. */
export function chanceFor(sim, book, option, who = '') {
  if (!option?.check) return 100
  const once = chanceOf(dieOf(rollStat(sim, book, option.check, who)), EVENT_DCS[option.check.dc])
  return option.check.by === 'staff' && hasPower(sim, book, who, 'reroll') ? Math.round(100 - ((100 - once) * (100 - once)) / 100) : once
}

/** Who can be sent for an option that needs someone, the best at it first. */
export function sendable(sim, book, option) {
  if (option?.check?.by !== 'staff') return []
  return crewOf(sim, book)
    .filter(member => canWork(sim, book, member.name))
    .map(member => ({ name: member.name, stat: statOf(sim, book, member.name, option.check.stat) }))
    .sort((a, b) => b.stat - a.stat)
}

const pickedSlot = (sim, effect, rand) => {
  if (effect.slot) return sim.slots.find(slot => slot.id === effect.slot && slot.unlocked) ?? null
  const open = sim.slots.filter(slot => slot.unlocked)
  return open.length ? open[Math.floor(rand() * open.length)] : null
}

/**
 * Plays an event's effects on the board (in place). `who`: the one sent; `eventWho`: the one the event is about.
 * `addItem(stock, item, count)` and `catalog` come from the engine, so the stock is kept one way.
 * → what each came to, for the page and the model: [{ id, size, minus?, amount?, who?, name?, days?, slot? }].
 */
export function playEffects(sim, book, effects, { who = '', eventWho = '', from = '', moneyBase = 260, rand = Math.random, addItem, seedBase = 'sim' } = {}) {
  const out = []
  for (const effect of effects ?? []) {
    const def = EVENT_EFFECTS[effect.id]
    const sign = effect.minus ? -1 : 1
    if (effect.id === 'money') {
      const amount = sign * Math.round(moneyBase * def.values[effect.size])
      const before = sim.funds
      sim.funds = Math.max(0, sim.funds + amount)
      out.push({ id: 'money', size: effect.size, ...(effect.minus ? { minus: true } : {}), amount: sim.funds - before })
    } else if (effect.id === 'fame') {
      const amount = sign * def.values[effect.size]
      sim.fame = Math.max(0, (sim.fame ?? 0) + amount)
      sim.fameLevel = fameLevelOf(sim.fame, book)
      out.push({ id: 'fame', size: effect.size, ...(effect.minus ? { minus: true } : {}), amount })
    } else if (effect.id === 'bond') {
      const target = effect.who || eventWho || who
      if (!target || !(sim.cast?.[target] || presentAt(sim, book, target) || (book.factions ?? []).some(faction => faction.members.includes(target)))) continue
      // As far as the person's side lets it go (factions.js bondCapOf).
      const amount = moveBond(sim, book, target, sign * def.values[effect.size])
      out.push({ id: 'bond', size: effect.size, ...(effect.minus ? { minus: true } : {}), who: target, amount })
    } else if (effect.id === 'rep') {
      const faction = factionById(book, effect.faction)
      if (!faction) continue
      // Its allies move half as far with it, its rivals half as far the other way.
      const moved = changeRep(sim, book, faction.id, sign * def.values[effect.size])
      const own = moved.find(item => item.id === faction.id)
      out.push({
        id: 'rep', size: effect.size, ...(effect.minus ? { minus: true } : {}), faction: faction.id, name: faction.name, amount: own?.delta ?? 0,
        ...(moved.length > 1 ? { also: moved.filter(item => item.id !== faction.id).map(item => ({ name: factionById(book, item.id).name, amount: item.delta })) } : {}),
      })
    } else if (effect.id === 'item') {
      const count = effect.count ?? def.values[effect.size]
      const stuff = stuffOf(book, effect.name)
      const known = stuff ?? (book.catalog ?? []).find(item => item.name === effect.name || item.id === effect.name)
      addItem?.(sim.stock, stuff ? pileOf(stuff) : { itemId: known?.id ?? `story-${effect.name}`, name: known?.name ?? effect.name, star: 2, price: known?.price ?? 110, tags: known?.tags ?? ['奇物'] }, count) // i18n-ignore: a tag the stock keeps
      out.push({ id: 'item', size: effect.size, name: known?.name ?? effect.name, amount: count })
    } else if (effect.id === 'token') {
      // 招贤帖 (staff.js): nothing to a card no one can be drawn in.
      if (!book.recruits?.length) continue
      sim.tokens = (sim.tokens ?? 0) + def.values[effect.size]
      out.push({ id: 'token', size: effect.size, amount: def.values[effect.size] })
    } else if (effect.id === 'dust') {
      sim.dust = (sim.dust ?? 0) + def.values[effect.size]
      out.push({ id: 'dust', size: effect.size, amount: def.values[effect.size] })
    } else if (effect.id === 'core') {
      sim.core = (sim.core ?? 0) + 1
      out.push({ id: 'core', size: effect.size, amount: 1 })
    } else if (effect.id === 'exp') {
      const target = effect.who || who || eventWho
      if (!sim.staff?.[target]) continue
      const levels = gainExp(sim, book, target, def.values[effect.size])
      out.push({ id: 'exp', size: effect.size, who: target, amount: def.values[effect.size], ...(levels ? { level: sim.staff[target].level } : {}) })
    } else if (effect.id === 'gear') {
      const item = gearById(book, effect.gear)
      if (!item) continue
      if (gainGear(sim, book, item.id)) {
        const rose = item.slot === 'keep' ? settleKnots(sim, book).find(step => step.who === item.who) : null
        out.push({ id: 'gear', gear: item.id, name: item.name, ...(rose ? { rose: { kind: rose.kind, star: rose.star, rank: rose.rank } } : {}) })
      }
      else {
        // There is one of each: had already, it is worth a little money.
        const amount = Math.round(moneyBase * EVENT_EFFECTS.money.values.medium)
        sim.funds += amount
        out.push({ id: 'money', size: 'medium', amount })
      }
    } else if (effect.id === 'blueprint' || effect.id === 'recipe') {
      const print = effect.id === 'blueprint' ? printById(book, effect.blueprint) : null
      const item = print ? gearById(book, print.gear) : effect.id === 'recipe' ? (book.catalog ?? []).find(one => one.id === effect.recipe && one.lockedByRecipe) : null
      if (!item) continue
      const known = print ? !gainPrint(sim, book, print.id) : (sim.unlockedRecipes ?? []).some(name => name === item.id || name === item.name)
      if (known) {
        // What the house knows already is paid for instead.
        const amount = Math.round(moneyBase * EVENT_EFFECTS.money.values.medium)
        sim.funds += amount
        out.push({ id: 'money', size: 'medium', amount })
      } else {
        if (!print) sim.unlockedRecipes = [...(sim.unlockedRecipes ?? []), item.id]
        out.push({ id: effect.id, name: item.name })
      }
    } else if (effect.id === 'relic') {
      const relic = (book.relics ?? []).find(one => one.id === effect.relic || one.name === effect.relic)
      if (!relic) continue
      if ((sim.unlockedRelics ?? []).includes(relic.id)) {
        const amount = Math.round(moneyBase * EVENT_EFFECTS.money.values.medium)
        sim.funds += amount
        out.push({ id: 'money', size: 'medium', amount })
      } else {
        sim.unlockedRelics = [...(sim.unlockedRelics ?? []), relic.id]
        if (sim.equippedRelics.length < relicRoom(sim, book)) sim.equippedRelics.push(relic.id)
        out.push({ id: 'relic', name: relic.name })
      }
    } else if (effect.id === 'beast') {
      const def = gainBeast(sim, book, effect.beast)
      const known = beastDef(book, effect.beast)
      if (def) out.push({ id: 'beast', name: def.name })
      // No 栏 for it: it goes its own way.
      else if (known && beastBars(sim, book, known.id) === 'full') out.push({ id: 'beast', name: known.name, full: true })
    } else if (effect.id === 'join') {
      const target = effect.who || eventWho
      const record = takeOn(sim, book, target, 'join', { seedBase })
      if (record) out.push({ id: 'join', who: target, star: record.star })
      // Glad to, but there is no bed.
      else if (waitFor(sim, book, target, 'join')) out.push({ id: 'join', who: target, waits: true })
    } else if (effect.id === 'ending') {
      // Told at closing (endings.js judgeEnding), not before.
      if ((book.endings ?? []).some(ending => ending.id === effect.ending) && !sim.ending) sim.askedEnding = effect.ending
    } else if (effect.id === 'heart') {
      const ending = (book.endings ?? []).find(one => one.id === effect.ending)
      if (!ending || sim.heart) continue
      sim.heart = ending.id
      out.push({ id: 'heart', who: ending.who })
    } else if (effect.id === 'rest') {
      const target = effect.who || who || eventWho
      const st = target ? sim.cast?.[target] : null
      if (!st) continue
      const days = Math.max(1, def.values[effect.size] - charmLevel(sim, book, target, 'ward') - (powerAt(sim, book, 'safe') ? 2 : 0))
      st.energy = 0
      st.rest = Math.max(st.rest ?? 0, days)
      for (const slot of sim.slots) leavePlace(slot, target)
      out.push({ id: 'rest', size: effect.size, who: target, days })
    } else if (effect.id === 'heat') {
      if (!book.ventures) continue
      out.push({ id: 'heat', size: effect.size, ...(effect.minus ? { minus: true } : {}), amount: moveHeat(sim, sign * def.values[effect.size]) })
    } else if (effect.id === 'held') {
      const target = effect.who || who || eventWho
      if (book.ventures && holdOne(sim, book, target)) out.push({ id: 'held', who: target })
    } else if (effect.id === 'favour') {
      const side = pleaders(sim, book).sort((a, b) => repOf(sim, book, b.id) - repOf(sim, book, a.id))[0]
      if (side) out.push({ id: 'rep', size: 'large', minus: true, faction: side.id, name: side.name, amount: oweSide(sim, book, side.id) })
    } else if (effect.id === 'caught') {
      sim.shadow = { ...shadowOf(sim), caught: caughtOf(sim) + 1 }
      out.push({ id: 'caught', amount: caughtOf(sim) })
    } else if (effect.id === 'shut') {
      sim.shadow = { ...shadowOf(sim), shut: sim.day + SHUT_DAYS - 1 }
      for (const slot of sim.slots) if (slot.unlocked) slot.damaged = Math.max(slot.damaged ?? 0, SHUT_DAYS)
      out.push({ id: 'shut', days: SHUT_DAYS })
    } else if (effect.id === 'damage') {
      const slot = pickedSlot(sim, effect, rand)
      if (!slot) continue
      const days = Math.max(1, def.values[effect.size] - (pathOn(sim, 'patrol') ? 1 : 0))
      slot.damaged = Math.max(slot.damaged ?? 0, days)
      out.push({ id: 'damage', size: effect.size, slot: slot.id, days })
    } else if (effect.id === 'flag') {
      const flags = (sim.flags ?? []).filter(flag => flag !== effect.name)
      const fresh = !effect.minus && flags.length === (sim.flags ?? []).length
      sim.flags = effect.minus ? flags : [...flags, effect.name].slice(-MAX_FLAGS)
      const clue = fresh ? clueOf(book, effect.name) : null
      if (clue) out.push({ id: 'clue', name: clue.name, text: clue.text })
    } else if (effect.id === 'next') {
      sim.scheduled = [...(sim.scheduled ?? []), { id: effect.event, day: sim.day + effect.days, ...(from ? { from } : {}), ...(effect.hint ? { hint: effect.hint } : {}), ...(effect.quiet ? { quiet: true } : {}) }].slice(-MAX_SCHEDULED)
    }
  }
  return out
}

function logged(sim, event) {
  const was = sim.eventLog?.[event.id]
  sim.eventLog = { ...(sim.eventLog ?? {}), [event.id]: { count: (was?.count ?? 0) + 1, last: sim.day } }
}

/**
 * The player's choice on the day's event (in place on `sim`). Its cost is paid (the one sent loses a point of
 * energy). With `reveal` the roll is made and what comes of it played; without it (the page's preview) the choice is
 * only noted: what it came to is the server's to tell, after the turn is sent, so it cannot be tried and taken back.
 * → { ok, result? }; a result is { id, title, option, label, who?, check?, fought?, tier, ok, effects, day }.
 */
export function chooseSimEvent(sim, book, op, options = {}) {
  const pending = sim.pending
  if (!pending || pending.chosen) return { ok: false }
  const current = pendingEventOf(sim, book)
  const event = current?.builtin === 'heart'
    ? heartChoices(sim, book).find(one => one.id === op.eventId)
    : current?.id === op.eventId ? current : null
  if (!event) return { ok: false }
  const settled = settleOption(sim, book, event, op.option, { ...options, who: op.who })
  if (settled.ok) sim.pending = settled.result ? null : { ...pending, id: event.id, chosen: { option: op.option, ...(settled.who ? { who: settled.who } : {}) } }
  return settled
}

/**
 * One option of an event (or of a notice, bouts.js) played: its cost, its roll, what comes of it.
 * @param fought - 动手 (bouts.js): how the player's own fight over it went ({ over, foes, rounds }), in place of the roll.
 * → { ok, who, result? }
 */
export function settleOption(sim, book, event, index, { who: asked = '', fought = null, seedBase = 'sim', moneyBase = 260, reveal = true, addItem } = {}) {
  const option = event?.options?.[index]
  if (!option || unmet(sim, book, option.when).length) return { ok: false }
  const cost = costOf(option, moneyBase)
  const takes = takenBy(book, option)
  if (sim.funds < cost.money || sim.ap < cost.ap || !hasAll(sim, takes)) return { ok: false }
  const who = option.check?.by === 'staff' ? asked ?? '' : ''
  if (option.check?.by === 'staff' && !canWork(sim, book, who)) return { ok: false }
  sim.funds -= cost.money
  sim.ap -= cost.ap
  takeAll(sim, takes)
  if (who && !hasPower(sim, book, who, 'swift')) sim.cast[who].energy = Math.max(0, (sim.cast[who].energy ?? 3) - 1)
  if (!reveal) return { ok: true, who }
  let check = null
  let tier = fought && fought.over !== 'won' ? 'fail' : 'success'
  if (option.check && !fought) {
    const stat = rollStat(sim, book, option.check, who)
    const rolled = again => judge(1 + Math.floor(randomFrom(seedOf('sim-event', seedBase, String(sim.day), event.id, String(index), who, ...again))() * 20), dieOf(stat), EVENT_DCS[option.check.dc])
    let judged = rolled([])
    const again = judged.tier === 'fail' && who && hasPower(sim, book, who, 'reroll')
    if (again) judged = rolled(['again'])
    check = { stat: option.check.stat, by: option.check.by, value: stat, ...judged, ...(again ? { again: true } : {}) }
    tier = check.tier
  }
  const came = tier !== 'fail'
  const rand = randomFrom(seedOf('sim-event-effects', seedBase, String(sim.day), event.id))
  const effects = playEffects(sim, book, came ? option.win : option.lose ?? [], { who, eventWho: event.who ?? '', from: event.id, moneyBase, rand, addItem, seedBase })
  logged(sim, event)
  settled(sim, event)
  const result = {
    id: event.id, title: event.title, ...(event.builtin ? { builtin: event.builtin } : {}), ...(event.own ? { own: true } : {}), ...(event.worded ? { worded: true } : {}), ...(event.side ? { side: event.side } : {}), ...(event.from ? { from: event.from } : {}), option: index, label: option.label, ...(who ? { who } : {}), ...(event.who ? { about: event.who } : {}),
    ...(cost.money || cost.ap ? { cost } : {}), ...(check ? { check } : {}), ...(fought ? { fought } : {}), tier, ok: came, effects, day: sim.day, ...((came ? option.told : option.toldLose) ? { told: came ? option.told : option.toldLose } : {}),
  }
  sim.eventResult = result
  return { ok: true, who, result }
}

/** The day's event left unanswered at closing: what it comes to by itself (its `ignore`). → a result, or null. */
export function ignoreSimEvent(sim, book, { seedBase = 'sim', moneyBase = 260, addItem } = {}) {
  const pending = sim.pending
  if (!pending || pending.chosen) return null
  const event = (book.events ?? []).find(item => item.id === pending.id)
  sim.pending = null
  if (!event) return null
  const rand = randomFrom(seedOf('sim-event-effects', seedBase, String(sim.day), event.id))
  const effects = playEffects(sim, book, event.ignore, { eventWho: event.who ?? '', from: event.id, moneyBase, rand, addItem, seedBase })
  logged(sim, event)
  settled(sim, event)
  const result = { id: event.id, title: event.title, ...(event.builtin ? { builtin: event.builtin } : {}), ...(event.own ? { own: true } : {}), ...(event.worded ? { worded: true } : {}), ...(event.side ? { side: event.side } : {}), ignored: true, ...(event.who ? { about: event.who } : {}), tier: 'ignored', ok: false, effects, day: sim.day }
  sim.eventResult = result
  return result
}

// Old saves may still have a pending confession. New ones run alongside the day's event.
export function heartChoices(sim, book) {
  return pendingEventOf(sim, book)?.builtin === 'heart' && !sim.pending.chosen ? availableHearts(sim, book) : []
}

export function availableHearts(sim, book) {
  if (sim.heart || sim.ending || sim.endless) return []
  return (book.events ?? []).filter(event => event.builtin === 'heart' && fits(sim, book, event, sim.day))
}

/** The event waiting on the board, as the book has it, or null. */
export const pendingEventOf = (sim, book) => (sim?.pending ? (book?.events ?? []).find(event => event.id === sim.pending.id) ?? null : null)
