// 暗账 (docs/2026-12-15_模拟经营重设计 第 13 节): the trade a house does not write in its books. Three kinds: a load taken
// along the road by one of the house (`goods`), a place broken into by night (`jobs`), and a guest who leaves no name
// (`lodgers`). All of it raises one number, 风声 (heat, 0 to 100), and what comes of heat is the rules' own events: a
// search, a raid, an arrest. A card's `ventures` says what the things are and how bold each is; what that comes to in
// money, days and danger is here, so no card can write one that is too much. Nobody dies of any of it: at worst they
// are held, hurt, or have had enough and go. Everything is in `sim.shadow`, so it goes with the branch.
// Pure, shared by the page and the server: no DOM, no clock, no ??=, no \p{}.
import { chanceOf, randomFrom, seedOf } from '../game/dice.js'
import { canWork, charmLevel, crewOf, goneFrom, inCrew, leavePlace, postScore, powerAt, statOf, dieOf } from './crew.js'
import { bondTierOf, bondTiersOf, seasonIndexOf } from './effects.js'
import { bondOf, changeRep, factionById, moveBond, neutralRank, repOf, repTierOf } from './factions.js'
import { drawnFrom, gainGear, gearById } from './gear.js'
import { cleanFight } from './events.js'
import { walkOut } from './staff.js'
import { letOff } from './deeds.js'

/**
 * One share of shadow money: about a day's takings as they have lately been (`sim.shadow.pace`, kept at
 * each closing), never less than a quarter of the money that counts now, nor more than twice it.
 */
const SHARE = [0.25, 2, 0.9]
const PACE = 0.25
export const shareOf = (sim, moneyBase) => Math.max(10, Math.round(Math.max(moneyBase * SHARE[0], Math.min(moneyBase * SHARE[1], (sim?.shadow?.pace ?? 0) * SHARE[2]))))

/** 夹带, by how bold a load is: what it costs and brings (shares), how many days, how often it is stopped (in a hundred), what it adds to heat. */
export const LOADS = [
  { cost: 1, pay: 2.5, days: 3, risk: 15, heat: 8 },
  { cost: 0.5, pay: 1.8, days: 2, risk: 18, heat: 10 },
  { cost: 2, pay: 5.2, days: 4, risk: 22, heat: 14 },
  { cost: 1.5, pay: 5.8, days: 4, risk: 28, heat: 18 },
]
/** 动手, by what is there to take. `dc`: how hard; `pay` in shares; `heat`. store: a pile of one of the card's goods too; debt: a tenth off what is owed; arms: two pieces of 装备. */
export const HAULS = {
  store: { dc: 15, pay: 5, heat: 20 },
  debt: { dc: 17, pay: 4, heat: 22 },
  coin: { dc: 18, pay: 10, heat: 30 },
  arms: { dc: 20, pay: 4, heat: 40 },
}
const RESCUE = { dc: 14, heat: 15 }
export const MOST_RUNS = 2
export const MOST_CREW = 3
export const MOST_SCOUTS = 3
/** Jobs in one season, and how long before the same place can be tried again. */
export const JOBS_A_SEASON = 2
const JOB_AGAIN = 14
const SCOUT_GIVES = 8, SCOUT_HEAT = 2, HAND_GIVES = 4, HAND_HEAT = 4
/** The same load again and again sells for less, until it has been left alone this long. */
const GLUT_DAYS = 7
/** 压风声: what it costs (a share of the money that counts now), how far it goes, how long until the next. */
export const HUSH = { share: 0.12, heat: 12, days: 7 }
/** Held: what it costs to have them back (shares, and how much more each day), what asking a side to speak for them takes, how long before they find their own way. */
export const HELD = { share: 2, more: 0.2, rep: 20, days: 10 }
const LODGER = { share: 0.2, heat: 3, days: 4, level: 2 }
/** Where each thing heat brings begins; a search already talked of is off again once heat is FALL below that. */
export const HEAT_AT = { ask: 25, search: 50, raid: 70, seize: 90 }
const FALL = 12
export const COOLS_TO = 38

const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
/** What a side thinks of it: of a load, one of many, less than of a place broken into. */
const SIZES = { small: 5, medium: 12, large: 25 }
const LOAD_SIZES = { small: 2, medium: 5, large: 9 }
const MINDS = { small: 2, medium: 5, large: 8 }
const STATS = ['craft', 'host', 'arms', 'wits']

const cleanRep = raw => (Array.isArray(raw) ? raw : []).filter(item => item && clip(item.faction)).slice(0, 4).map(item => ({ faction: clip(item.faction), size: SIZES[item.size] ? item.size : 'small', ...(item.minus === true ? { minus: true } : {}) }))
const cleanWords = raw => (raw && typeof raw === 'object' && (clip(raw.title) || clip(raw.text, 160)) ? { ...(clip(raw.title) ? { title: clip(raw.title) } : {}), ...(clip(raw.text, 160) ? { text: clip(raw.text, 160) } : {}) } : null)

/**
 * A card's `ventures`: { name?, heat? (what it calls them), place? (the id of the place it opens with), law? (the side that
 * keeps the law), goods: [{ id, name, note?, grade 1–4, rep? }], jobs: [{ id, name, note?, take, stats, item?, rep?, intel? }],
 * lodgers: [{ id, name, note?, event }], minds: [{ who, on: 'runs' | 'jobs' | an id, size, minus?, helps? }],
 * search?, raid?, seize?: { title?, text? } }, or null with nothing to do in it.
 */
export function cleanVentures(raw, { slots = [], events = [], catalog = [] } = {}) {
  if (!raw || typeof raw !== 'object') return null
  const seen = new Set(['runs', 'jobs'])
  const once = item => !seen.has(item.id) && seen.add(item.id)
  const listed = (list, most) => (Array.isArray(list) ? list : []).filter(item => item && typeof item === 'object' && clip(item.name, 16)).slice(0, most)
  const goods = listed(raw.goods, 8).map((item, i) => ({
    id: cleanId(item.id, `load-${i + 1}`), name: clip(item.name, 16), ...(clip(item.note, 80) ? { note: clip(item.note, 80) } : {}),
    grade: whole(item.grade, 1, LOADS.length, 1), rep: cleanRep(item.rep),
  })).filter(once)
  const jobs = listed(raw.jobs, 8).map((item, i) => {
    const stats = [...new Set([item.stats].flat().filter(id => STATS.includes(id)))].slice(0, 2)
    const good = catalog.find(one => one.name === item.item || one.id === item.item)
    return {
      id: cleanId(item.id, `job-${i + 1}`), name: clip(item.name, 16), ...(clip(item.note, 80) ? { note: clip(item.note, 80) } : {}),
      take: HAULS[item.take] ? item.take : 'coin', stats: stats.length ? stats : ['arms', 'wits'],
      ...(good ? { item: good.name } : {}), rep: cleanRep(item.rep),
      intel: (Array.isArray(item.intel) ? item.intel : []).map(line => clip(line, 60)).filter(Boolean).slice(0, MOST_SCOUTS),
    }
  }).filter(once)
  const lodgers = listed(raw.lodgers, 8).filter(item => events.some(event => event.id === item.event)).map((item, i) => ({
    id: cleanId(item.id, `lodger-${i + 1}`), name: clip(item.name, 16), ...(clip(item.note, 80) ? { note: clip(item.note, 80) } : {}), event: item.event,
  })).filter(once)
  if (!goods.length && !jobs.length) return null
  const place = slots.find(slot => slot.id === raw.place || slot.name === raw.place)
  const minds = (Array.isArray(raw.minds) ? raw.minds : []).filter(item => item && clip(item.who) && seen.has(item.on)).slice(0, 60).map(item => ({
    who: clip(item.who), on: item.on, ...(MINDS[item.size] ? { size: item.size, ...(item.minus === true ? { minus: true } : {}) } : {}), ...(item.helps === true ? { helps: true } : {}),
  }))
  return {
    ...(clip(raw.name, 6) ? { name: clip(raw.name, 6) } : {}), ...(clip(raw.heat, 6) ? { heat: clip(raw.heat, 6) } : {}),
    ...(place ? { place: place.id } : {}), ...(clip(raw.law) ? { law: clip(raw.law) } : {}),
    goods, jobs, lodgers, minds,
    ...Object.fromEntries(['search', 'raid', 'seize'].map(key => [key, cleanWords(raw[key])]).filter(([, words]) => words)),
    // Who breaks in at night, for the player to meet them in person (bouts.js): some of the card's 敌人图鉴.
    ...(cleanFight(raw.raiders) ? { raiders: cleanFight(raw.raiders) } : {}),
  }
}

// ─── How things stand ─────────────────────────────────────────────────────

const START = { heat: 0, last: -99, runs: [], held: [], done: {}, glut: {}, scouted: {}, jobDay: {}, caught: 0, lodged: [] }
/** The board's shadow books as they are, whole even where a save has none yet. */
export const shadowOf = sim => ({ ...START, ...(sim?.shadow ?? {}) })
export const heatOf = sim => Math.max(0, Math.min(100, Math.round(Number(sim?.shadow?.heat)) || 0))
/** How many times something has come off: a load or a job by its id, or 'runs' and 'jobs' in all. */
export const didOf = (sim, id) => sim?.shadow?.done?.[id] ?? 0
export const caughtOf = sim => sim?.shadow?.caught ?? 0
/** Whether the house keeps such books at all yet: the card writes them and the place they open with is there. */
export const shadowOpen = (sim, book) => Boolean(book?.ventures) && (!book.ventures.place || Boolean((sim?.slots ?? []).find(slot => slot.id === book.ventures.place)?.unlocked))

/** A kept board's books with whatever is broken in them left out. */
export function mendShadow(sim, book) {
  if (!book?.ventures || !sim.shadow || typeof sim.shadow !== 'object' || Array.isArray(sim.shadow)) {
    delete sim.shadow
    return
  }
  const was = sim.shadow
  const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  const counts = raw => Object.fromEntries(Object.entries(plain(raw) ? raw : {}).filter(([, n]) => Number.isFinite(n)))
  const ids = list => new Set(list.map(item => item.id))
  const loads = ids(book.ventures.goods), jobs = ids(book.ventures.jobs), lodgers = ids(book.ventures.lodgers)
  const past = day => Number.isFinite(day) && day <= sim.day
  const listed = (raw, fits) => (Array.isArray(raw) ? raw : []).filter(item => plain(item) && fits(item))
  const there = new Set()
  const runs = listed(was.runs, run => loads.has(run.id) && past(run.from) && ['day', 'pay', 'risk', 'heat'].every(key => Number.isFinite(run[key]) && run[key] >= 0) && inCrew(sim, book, run.who) && !there.has(run.who) && there.add(run.who))
  const held = listed(was.held, one => past(one.day) && inCrew(sim, book, one.who) && !there.has(one.who) && there.add(one.who))
  const tonight = plain(was.tonight) && Array.isArray(was.tonight.crew) && was.tonight.crew.every(name => typeof name === 'string') && (was.tonight.rescue ? held.some(one => one.who === was.tonight.rescue) : jobs.has(was.tonight.id)) ? was.tonight : null
  sim.shadow = {
    heat: heatOf(sim), last: Number.isFinite(was.last) ? was.last : -99, runs, held,
    done: counts(was.done), scouted: counts(was.scouted), jobDay: counts(was.jobDay), caught: whole(was.caught, 0, 9, 0), ...(Number.isFinite(was.pace) ? { pace: was.pace } : {}),
    glut: Object.fromEntries(Object.entries(plain(was.glut) ? was.glut : {}).filter(([, one]) => plain(one) && Number.isFinite(one.n) && Number.isFinite(one.day))),
    lodged: Array.isArray(was.lodged) ? was.lodged.filter(id => lodgers.has(id)) : [],
    ...(Number.isFinite(was.hushed) ? { hushed: was.hushed } : {}), ...(Number.isFinite(was.scoutDay) ? { scoutDay: was.scoutDay } : {}), ...(Number.isFinite(was.shut) ? { shut: was.shut } : {}),
    ...(plain(was.lodger) && lodgers.has(was.lodger.id) && past(was.lodger.day) ? { lodger: was.lodger } : {}), ...(tonight ? { tonight } : {}),
  }
}

const write = (sim, change) => { sim.shadow = { ...shadowOf(sim), ...change } }
/** Heat moved (in place), whatever is already open of it. */
export function moveHeat(sim, by) {
  const before = heatOf(sim)
  write(sim, { heat: Math.max(0, Math.min(100, before + Math.round(by))) })
  return heatOf(sim) - before
}

/** How the keepers of the law stand to the house: 1 friendly, -1 hostile, 0 neither (or the card names none). */
export function lawStands(sim, book) {
  const law = factionById(book, book?.ventures?.law)
  return law ? Math.sign(repTierOf(repOf(sim, book, law.id), book).rank - neutralRank(book)) : 0
}

/** What a day takes off heat as things are: [{ why: 'day' | 'quiet' | 'ears' | 'law' | 'lodger', by }]. */
export function coolingOf(sim, book) {
  const shadow = shadowOf(sim)
  const law = lawStands(sim, book)
  return [
    { why: 'day', by: 2 },
    ...(sim.day - shadow.last >= 3 && !shadow.lodger && !shadow.runs.length ? [{ why: 'quiet', by: 2 }] : []),
    ...(postScore(sim, book, 'intel') > 0 ? [{ why: 'ears', by: 1 }] : []),
    ...(law ? [{ why: 'law', by: law }] : []),
  ]
}

// ─── 夹带 ─────────────────────────────────────────────────────────────────

const loadById = (book, id) => book?.ventures?.goods.find(item => item.id === id) ?? null
const helps = (book, who, id, kind) => (book?.ventures?.minds ?? []).some(mind => mind.who === who && mind.helps && (mind.on === id || mind.on === kind))
const glutOf = (sim, id) => {
  const one = shadowOf(sim).glut[id]
  return one && sim.day - one.day < GLUT_DAYS ? one.n : 0
}

/** Everything about one load as it stands: { load, cost, pay, days, heat, risk, glut }. `who`: whoever would take it. */
export function runTerms(sim, book, id, who, moneyBase) {
  const load = loadById(book, id)
  if (!load) return null
  const { cost, pay, days, risk, heat } = LOADS[load.grade - 1]
  const share = shareOf(sim, moneyBase)
  const glut = glutOf(sim, id)
  const skill = who ? Math.max(statOf(sim, book, who, 'arms'), statOf(sim, book, who, 'wits')) : 10
  return {
    load, days, heat, glut,
    cost: Math.round(share * cost * (powerAt(sim, book, 'haul') ? 0.85 : 1)),
    pay: Math.round(share * pay * 0.9 ** Math.max(0, glut - 1)),
    risk: Math.max(5, Math.round(risk - Math.max(0, skill - 10) - (who ? 2 * charmLevel(sim, book, who, 'luck') : 0) - (who && helps(book, who, id, 'runs') ? 10 : 0) + (heatOf(sim) >= HEAT_AT.ask ? 5 : 0))),
  }
}

/** Sends someone off with a load (in place). → what it was on, or null. */
export function startRun(sim, book, id, who, moneyBase) {
  const terms = runTerms(sim, book, id, who, moneyBase)
  if (!terms || !shadowOpen(sim, book) || shadowOf(sim).runs.length >= MOST_RUNS || sim.ap < 1 || sim.funds < terms.cost || !canWork(sim, book, who) || shadowOf(sim).tonight?.crew.includes(who)) return null
  sim.ap -= 1
  sim.funds -= terms.cost
  for (const slot of sim.slots ?? []) leavePlace(slot, who)
  write(sim, { last: sim.day, runs: [...shadowOf(sim).runs, { id, who, from: sim.day, day: sim.day + terms.days, pay: terms.pay, risk: terms.risk, heat: terms.heat }] })
  return terms
}

/** What those of the house who have a mind about it think (in place). → [{ who, amount }] */
function mindIt(sim, book, id, kind) {
  return (book.ventures.minds ?? []).filter(mind => mind.size && (mind.on === id || mind.on === kind) && inCrew(sim, book, mind.who) && !shadowOf(sim).held.some(one => one.who === mind.who))
    .map(mind => ({ who: mind.who, amount: moveBond(sim, book, mind.who, MINDS[mind.size] * (mind.minus ? -1 : 1)) })).filter(one => one.amount)
}
/** How a side takes a load or a job, for the page: the points it moves. */
export const repPoints = (item, kind) => (kind === 'runs' ? LOAD_SIZES : SIZES)[item.size] * (item.minus ? -1 : 1)
/** The sides it pleases and angers (in place); with `only` 'bad', those it angers alone. → [{ name, amount }] */
function sidesOf(sim, book, rep, sizes = SIZES, only = '') {
  // One may be moved by several of them, its friends' and its rivals' too: said once, what it comes to.
  const moved = {}
  for (const item of rep) if (!only || item.minus) for (const one of changeRep(sim, book, item.faction, sizes[item.size] * (item.minus ? -1 : 1))) moved[one.id] = (moved[one.id] ?? 0) + one.delta
  return Object.entries(moved).filter(([, amount]) => amount).map(([id, amount]) => ({ name: factionById(book, id).name, amount }))
}
const tell = (key, list) => (list.length ? { [key]: list } : {})

/** Someone is held (in place). */
export function holdOne(sim, book, who) {
  if (!inCrew(sim, book, who) || goneFrom(sim, who)) return false
  for (const slot of sim.slots ?? []) leavePlace(slot, who)
  write(sim, { held: [...shadowOf(sim).held, { who, day: sim.day }] })
  return true
}

const restOne = (sim, book, who, days) => {
  const st = sim.cast?.[who]
  if (!st) return 0
  const left = Math.max(1, days - charmLevel(sim, book, who, 'ward') - (powerAt(sim, book, 'safe') ? 2 : 0))
  st.rest = Math.max(st.rest ?? 0, left)
  st.energy = 0
  for (const slot of sim.slots ?? []) leavePlace(slot, who)
  return left
}

/** Whoever comes home today, with the money or without (in place, after the day has turned). → what each came to. */
function arrivals(sim, book, seedBase) {
  const out = []
  for (const run of shadowOf(sim).runs.filter(one => one.day <= sim.day)) {
    write(sim, { runs: shadowOf(sim).runs.filter(one => one !== run) })
    const load = loadById(book, run.id)
    const rand = randomFrom(seedOf('sim-run', seedBase, String(run.from), run.id, run.who))
    const ok = rand() * 100 >= run.risk
    const said = { kind: 'run', id: run.id, name: load.name, who: run.who, ok }
    write(sim, { last: sim.day })
    if (ok) {
      const shadow = shadowOf(sim)
      sim.funds += run.pay
      write(sim, { glut: { ...shadow.glut, [run.id]: { n: glutOf(sim, run.id) + 1, day: sim.day } }, done: { ...shadow.done, [run.id]: didOf(sim, run.id) + 1, runs: didOf(sim, 'runs') + 1 } })
      out.push({ ...said, money: run.pay, heat: moveHeat(sim, run.heat), ...tell('rep', sidesOf(sim, book, load.rep, LOAD_SIZES)), ...tell('bonds', mindIt(sim, book, run.id, 'runs')) })
      continue
    }
    // Stopped on the road: whether they get away themselves is up to them.
    const skill = Math.max(statOf(sim, book, run.who, 'arms'), statOf(sim, book, run.who, 'wits'))
    const free = rand() * 100 < chanceOf(dieOf(skill), 12)
    if (!free) holdOne(sim, book, run.who)
    out.push({ ...said, held: !free, heat: moveHeat(sim, run.heat * 1.5), ...tell('rep', sidesOf(sim, book, load.rep, LOAD_SIZES, 'bad')) })
  }
  return out
}

// ─── 动手 ─────────────────────────────────────────────────────────────────

const jobById = (book, id) => book?.ventures?.jobs.find(item => item.id === id) ?? null
const seasonAt = (day, book) => seasonIndexOf(day, book)
/** How many places have been tried this season. */
export const jobsThisSeason = (sim, book = null) => Object.values(shadowOf(sim).jobDay).filter(day => seasonAt(day, book) === seasonAt(sim.day, book)).length + (shadowOf(sim).tonight && !shadowOf(sim).tonight.rescue ? 1 : 0)
/** Days until a place can be tried again; 0 when it can be. */
export const jobWait = (sim, id) => Math.max(0, (shadowOf(sim).jobDay[id] ?? -99) + JOB_AGAIN - sim.day)
/** Who can be taken along tonight. */
export const ableTonight = (sim, book) => crewOf(sim, book).map(member => member.name).filter(name => canWork(sim, book, name))

/** The chance (in a hundred) a job comes off with those who go, and what it adds to heat: { chance, heat, stats }. */
export function jobTerms(sim, book, job, crew = []) {
  const { dc, heat } = job.rescue ? RESCUE : HAULS[job.take]
  const stats = job.rescue ? ['arms', 'wits'] : job.stats
  const best = stats.map(stat => Math.max(0, ...crew.map(who => statOf(sim, book, who, stat))))
  const value = Math.round(best.reduce((sum, n) => sum + n, 0) / best.length)
  const luck = Math.max(0, ...crew.map(who => charmLevel(sim, book, who, 'luck')))
  const more = Math.max(0, crew.length - 1)
  return {
    stats, value, heat: heat + HAND_HEAT * more,
    chance: crew.length ? Math.max(5, Math.min(95, Math.round(chanceOf(dieOf(value), dc) + SCOUT_GIVES * (job.rescue ? 0 : shadowOf(sim).scouted[job.id] ?? 0) + HAND_GIVES * more + 3 * luck + (crew.some(who => helps(book, who, job.id, 'jobs')) ? 5 : 0)))) : 0,
  }
}
/** What a job would bring in money now. */
export const jobPay = (sim, job, moneyBase) => Math.round(shareOf(sim, moneyBase) * HAULS[job.take].pay)

/** A look at a place before anything is done there (in place): once a day, MOST_SCOUTS times in all. */
export function scoutJob(sim, book, id) {
  const shadow = shadowOf(sim)
  const job = jobById(book, id)
  if (!job || !shadowOpen(sim, book) || sim.ap < 1 || shadow.scoutDay === sim.day || (shadow.scouted[id] ?? 0) >= MOST_SCOUTS || jobWait(sim, id)) return null
  sim.ap -= 1
  write(sim, { last: sim.day, scoutDay: sim.day, scouted: { ...shadow.scouted, [id]: (shadow.scouted[id] ?? 0) + 1 } })
  moveHeat(sim, SCOUT_HEAT)
  return job
}

/** Who goes tonight, and where (in place): a job, or (`held`) to fetch one of the house back. It comes to what it comes to at closing. */
export function planJob(sim, book, { job: id = '', held = '', crew = [] }) {
  const shadow = shadowOf(sim)
  // In one order whoever was named first: the same people come to the same thing.
  const going = [...new Set(crew)].sort()
  if (!shadowOpen(sim, book) || shadow.tonight || sim.ap < 1 || !going.length || going.length > MOST_CREW || going.some(who => !canWork(sim, book, who))) return null
  if (held ? !shadow.held.some(one => one.who === held) : !jobById(book, id) || jobWait(sim, id) || jobsThisSeason(sim, book) >= JOBS_A_SEASON) return null
  sim.ap -= 1
  write(sim, { last: sim.day, tonight: held ? { rescue: held, crew: going } : { id, crew: going } })
  return held ? { rescue: held } : jobById(book, id)
}

/** What tonight comes to (in place, as the day closes). → [what happened] */
function nightFalls(sim, book, { seedBase, moneyBase, addItem }) {
  const { tonight } = shadowOf(sim)
  if (!tonight) return []
  const { tonight: _, ...rest } = shadowOf(sim)
  sim.shadow = rest
  // Whoever was hurt or taken since the plan was made does not go; with nobody left it is off.
  const crew = tonight.crew.filter(who => inCrew(sim, book, who) && !goneFrom(sim, who) && !(sim.cast?.[who]?.rest > 0) && !sim.away?.[who])
  const job = tonight.rescue ? { rescue: tonight.rescue } : jobById(book, tonight.id)
  if (!crew.length || (tonight.rescue && !rest.held.some(one => one.who === tonight.rescue))) return [{ kind: 'off', name: job.name ?? '', ...(tonight.rescue ? { rescue: tonight.rescue } : {}) }]
  const terms = jobTerms(sim, book, job, crew)
  const rand = randomFrom(seedOf('sim-job', seedBase, String(sim.day), tonight.rescue ?? job.id, ...crew))
  const roll = rand() * 100
  const tier = roll < terms.chance ? 'win' : roll < terms.chance + (100 - terms.chance) * 0.45 ? 'half' : 'fail'
  for (const who of crew) if (sim.cast[who]) sim.cast[who].energy = Math.max(0, (sim.cast[who].energy ?? 3) - 1)
  const unlucky = crew[Math.floor(rand() * crew.length)]
  if (tonight.rescue) {
    const said = { kind: 'rescue', who: tonight.rescue, crew, tier, heat: moveHeat(sim, terms.heat) }
    if (tier !== 'fail') freeOne(sim, tonight.rescue)
    if (tier === 'win') return [{ ...said, bond: moveBond(sim, book, tonight.rescue, 8) }]
    return [{ ...said, hurt: { who: unlucky, days: restOne(sim, book, unlucky, tier === 'half' ? 2 : 3) } }]
  }
  const shadow = shadowOf(sim)
  write(sim, { jobDay: { ...shadow.jobDay, [job.id]: sim.day }, scouted: Object.fromEntries(Object.entries(shadow.scouted).filter(([id]) => id !== job.id)) })
  const said = { kind: 'job', id: job.id, name: job.name, crew, tier, chance: terms.chance }
  if (tier === 'fail') {
    holdOne(sim, book, unlucky)
    return [{ ...said, held: unlucky, heat: moveHeat(sim, terms.heat * 1.5), ...tell('rep', sidesOf(sim, book, job.rep, SIZES, 'bad')) }]
  }
  const all = tier === 'win'
  const money = Math.round(jobPay(sim, job, moneyBase) * (all ? 1 : 0.4))
  sim.funds += money
  write(sim, { done: { ...shadowOf(sim).done, [job.id]: didOf(sim, job.id) + 1, jobs: didOf(sim, 'jobs') + 1 } })
  const got = { money }
  if (job.take === 'store' && job.item) {
    const known = book.catalog.find(item => item.name === job.item)
    const count = all ? 6 : 2
    addItem(sim.stock, { itemId: known.id, name: known.name, star: 2, price: known.price, tags: known.tags }, count)
    got.item = { name: known.name, count }
  }
  if (job.take === 'debt' && sim.debt > 0 && book.debt) {
    got.debt = letOff(sim, book, book.debt.total * (all ? 0.1 : 0.04))
  }
  if (job.take === 'arms' && book.gear?.length) {
    const best = rand() < 0.1
    const ids = [...(best ? drawnFrom(sim, book, rand, 1, 4, 4) : []), ...drawnFrom(sim, book, rand, all ? 2 : 1, 3, 3)].slice(0, all ? 2 : 1)
    got.gear = ids.filter(one => gainGear(sim, book, one)).map(one => gearById(book, one).name)
  }
  return [{
    ...said, ...got, heat: moveHeat(sim, terms.heat), ...tell('rep', sidesOf(sim, book, job.rep)), ...tell('bonds', mindIt(sim, book, job.id, 'jobs')),
    ...(all ? {} : { hurt: { who: unlucky, days: restOne(sim, book, unlucky, 2) } }),
  }]
}

// ─── 被扣的人 ─────────────────────────────────────────────────────────────

/** They are free: whoever was to fetch them tonight, or was on the way to see them, need not go. */
function freeOne(sim, who) {
  const { tonight, ...rest } = shadowOf(sim)
  const off = tonight?.rescue === who
  sim.shadow = { ...rest, held: rest.held.filter(one => one.who !== who), ...(tonight && !off ? { tonight } : {}) }
  if (off) sim.ap += 1
  if (sim.pending?.id === visitId(who)) sim.pending = null
}
/** Tonight's plan is dropped (in place), the time it took given back. */
export function dropPlan(sim) {
  const { tonight, ...rest } = shadowOf(sim)
  if (!tonight) return false
  sim.shadow = rest
  sim.ap = Math.min(sim.maxAp ?? sim.ap + 1, sim.ap + 1)
  return true
}
/** A favour asked is between the house and the one side: nobody else thinks better or worse of it, and nothing softens it. */
export function oweSide(sim, book, id) {
  const before = repOf(sim, book, id)
  sim.rep = { ...(sim.rep ?? {}), [id]: Math.max(-100, before - HELD.rep) }
  return sim.rep[id] - before
}
/** What it costs to buy one back today. */
export function ransomOf(sim, who, moneyBase) {
  const one = shadowOf(sim).held.find(item => item.who === who)
  return one ? Math.round(shareOf(sim, moneyBase) * HELD.share * (1 + HELD.more * Math.max(0, sim.day - one.day))) : 0
}
export function payRansom(sim, who, moneyBase) {
  const cost = ransomOf(sim, who, moneyBase)
  if (!cost || sim.funds < cost) return 0
  sim.funds -= cost
  freeOne(sim, who)
  return cost
}
/** The sides that would speak for one of the house: friendly ones the keepers of the law listen to, or cannot refuse. */
export function pleaders(sim, book) {
  const neutral = neutralRank(book)
  return (book?.factions ?? []).filter(side => repTierOf(repOf(sim, book, side.id), book).rank > neutral)
}
export function pleadFor(sim, book, who, side) {
  const found = pleaders(sim, book).find(one => one.id === side)
  if (!found || sim.ap < 1 || !shadowOf(sim).held.some(one => one.who === who)) return null
  sim.ap -= 1
  oweSide(sim, book, side)
  freeOne(sim, who)
  return found
}
/** Those nobody came for (in place): they find their own way back thinking less of the keeper, or do not come back at all. */
function forgotten(sim, book) {
  const out = []
  for (const one of shadowOf(sim).held.filter(item => sim.day - item.day >= HELD.days)) {
    freeOne(sim, one.who)
    const tiers = bondTiersOf(book)
    const bond = bondOf(sim, one.who) ?? 0
    const partner = (book.cast ?? []).some(member => member.name === one.who)
    if (!partner && bondTierOf(bond, book).tier < 3) {
      walkOut(sim, book, one.who)
      out.push({ kind: 'left', who: one.who })
      continue
    }
    moveBond(sim, book, one.who, Math.min(0, Math.max(0, (tiers[1]?.at ?? 20) - 1) - bond))
    out.push({ kind: 'back', who: one.who })
  }
  return out
}

// ─── 窝藏 ─────────────────────────────────────────────────────────────────

/** Who asks this week for a bed and no questions, or null: the place must be at level 2, with nobody in it yet. */
export function lodgerOffer(sim, book, seedBase = 'sim') {
  const shadow = shadowOf(sim)
  const slot = (sim?.slots ?? []).find(one => one.id === book?.ventures?.place)
  if (!shadowOpen(sim, book) || !book.ventures.lodgers.length || shadow.lodger || (slot && (slot.level || 1) < LODGER.level)) return null
  const left = book.ventures.lodgers.filter(one => !shadow.lodged.includes(one.id) && !sim.eventLog?.[one.event])
  const week = Math.floor((sim.day - 1) / 7)
  return left.length ? left[Math.floor(randomFrom(seedOf('sim-lodger', seedBase, String(week)))() * left.length)] : null
}
export const lodgerPay = (sim, moneyBase) => Math.round(shareOf(sim, moneyBase) * LODGER.share)
export const LODGER_HEAT = LODGER.heat
export function takeLodger(sim, book, id, seedBase) {
  const offer = lodgerOffer(sim, book, seedBase)
  if (!offer || offer.id !== id) return null
  write(sim, { last: sim.day, lodged: [...shadowOf(sim).lodged, id], lodger: { id, day: sim.day } })
  sim.scheduled = [...(sim.scheduled ?? []), { id: offer.event, day: sim.day + LODGER.days, quiet: true }]
  return offer
}
export function seeOffLodger(sim, book) {
  const { lodger, ...rest } = shadowOf(sim)
  const found = lodger ? book.ventures.lodgers.find(one => one.id === lodger.id) : null
  if (!found) return null
  sim.shadow = rest
  sim.scheduled = (sim.scheduled ?? []).filter(item => item.id !== found.event || item.day !== lodger.day + LODGER.days)
  return found
}
export const lodgerNow = (sim, book) => book?.ventures?.lodgers.find(one => one.id === shadowOf(sim).lodger?.id) ?? null

// ─── 风声 ─────────────────────────────────────────────────────────────────

export const hushCost = moneyBase => Math.max(10, Math.round(moneyBase * HUSH.share))
export const mayHush = sim => heatOf(sim) > 0 && sim.day - (shadowOf(sim).hushed ?? -99) >= HUSH.days
export function hushUp(sim, book, moneyBase) {
  const cost = hushCost(moneyBase)
  if (!shadowOpen(sim, book) || !mayHush(sim) || sim.ap < 1 || sim.funds < cost) return null
  sim.ap -= 1
  sim.funds -= cost
  write(sim, { hushed: sim.day })
  return { cost, heat: moveHeat(sim, -HUSH.heat) }
}

export const SHADOW_EVENTS = { search: 'shadow-search', raid: 'shadow-raid', seize: 'shadow-seize' }
const ORDER = ['search', 'raid', 'seize']
/** How soon each comes once heat is there: from so many days, up to so many more. */
const COMES = { search: [2, 3], raid: [1, 2], seize: [2, 1] }
/** What of them is on its way: { what, day }, or null. */
export function comingFor(sim) {
  for (const what of [...ORDER].reverse()) {
    const due = (sim?.scheduled ?? []).find(item => item.id === SHADOW_EVENTS[what])
    if (due) return { what, day: due.day }
  }
  return null
}
/** What heat brings on, or lets go again (in place; `sim.day` is the new day). */
function stir(sim, book, seedBase) {
  const heat = heatOf(sim)
  const coming = comingFor(sim)
  const now = [...ORDER].reverse().find(what => heat >= HEAT_AT[what]) ?? ''
  const drop = () => { sim.scheduled = (sim.scheduled ?? []).filter(item => !Object.values(SHADOW_EVENTS).includes(item.id)) }
  if (coming && heat < HEAT_AT[coming.what] - FALL) {
    drop()
    return [{ kind: 'calm' }]
  }
  if (!now || (coming && ORDER.indexOf(coming.what) >= ORDER.indexOf(now))) return []
  drop()
  const [from, more] = COMES[now]
  const day = sim.day + from - 1 + Math.floor(randomFrom(seedOf('sim-stir', seedBase, String(sim.day)))() * more)
  sim.scheduled = [{ id: SHADOW_EVENTS[now], day }, ...(sim.scheduled ?? [])]
  return [{ kind: 'due', what: now, day }]
}

/** Every door is shut today (after an arrest): nothing is sold. */
export const shutOn = (sim, day = sim?.day) => (sim?.shadow?.shut ?? 0) >= day

/** One of them has come and gone: heat falls back to where nobody is at the door, for a while. */
export function settled(sim, event) {
  if (event?.shadow && heatOf(sim) > COOLS_TO) write(sim, { heat: COOLS_TO })
}

/**
 * The day closes on the shadow books (in place, before the day turns): what was planned for tonight, what the guest
 * without a name leaves on the counter. Without `reveal` (the page's preview, what is overheard of tomorrow) nothing
 * that is still to be found out is: tonight's work and those due home stay as they are. → [what happened]
 */
export function closeShadow(sim, book, { seedBase = 'sim', moneyBase = 260, earned = 0, addItem, reveal = true } = {}) {
  if (!book?.ventures) return []
  const out = reveal ? nightFalls(sim, book, { seedBase, moneyBase, addItem }) : []
  const lodger = lodgerNow(sim, book)
  if (lodger) {
    if (sim.eventLog?.[lodger.event]?.last >= shadowOf(sim).lodger.day) {
      const { lodger: _, ...rest } = shadowOf(sim)
      sim.shadow = rest
    } else {
      const money = lodgerPay(sim, moneyBase)
      sim.funds += money
      out.push({ kind: 'lodger', name: lodger.name, money, heat: moveHeat(sim, LODGER.heat) })
    }
  }
  // The next day's prices go by this one's takings: today's were what the player was shown.
  const { pace } = shadowOf(sim)
  write(sim, { pace: Math.round(Number.isFinite(pace) ? pace * (1 - PACE) + earned * PACE : earned) })
  if (heatOf(sim) > 0) moveHeat(sim, -Math.max(0, coolingOf(sim, book).reduce((sum, one) => sum + one.by, 0)))
  return out
}
/** The new day: who is back from the road, who was waited for too long, what heat has stirred up. → [what happened] */
export function openShadow(sim, book, { seedBase = 'sim', reveal = true } = {}) {
  if (!book?.ventures) return []
  return [...(reveal ? arrivals(sim, book, seedBase) : []), ...forgotten(sim, book), ...stir(sim, book, seedBase)]
}

/** What the rules do when heat is high, as events on the board. Added to the book as it is read (engine.js resolveSimBook), never kept. */
export function shadowEvents(book) {
  const ventures = book?.ventures
  if (!ventures) return []
  const law = factionById(book, ventures.law)
  const money = (size, minus = true) => ({ id: 'money', size, ...(minus ? { minus: true } : {}) })
  const fame = (size, minus = false) => ({ id: 'fame', size, ...(minus ? { minus: true } : {}) })
  const angers = (size, minus = true) => (law ? [{ id: 'rep', size, faction: law.id, ...(minus ? { minus: true } : {}) }] : [])
  const made = (what, title, text, options, ignore) => ({
    id: SHADOW_EVENTS[what], builtin: `shadow-${what}`, shadow: what, kind: 'crisis', weight: 1,
    title: ventures[what]?.title ?? title, text: ventures[what]?.text ?? text, ...(ventures[what] ? { own: true } : {}),
    when: { chained: true }, options, ignore,
  })
  return [
    made('search', '官差来搜店', '一队官差进了门，领头的把文书往柜台上一拍：「有人说，你们店里不干净。」', [
      { label: '让他们搜，该罚的认罚', risk: 'safe', cost: { money: 'large' }, win: [] },
      { label: '派人拖住他们，把东西挪走', risk: 'risky', check: { stat: 'wits', by: 'staff', dc: 'normal' }, win: [], lose: [money('huge'), fame('small', true)] },
      { label: '出来挡着，说什么也不让进后院', risk: 'gamble', check: { stat: 'host', by: 'player', dc: 'hard' }, win: [fame('medium')], lose: [money('huge'), ...angers('small')] },
    ], [money('huge'), { id: 'damage', size: 'small' }]),
    made('raid', '半夜有人撞门', '三更天，后门被人从外头撞开。火把底下站着七八个蒙面的人，眼睛都往账房那边看。', [
      { label: '带人守住', risk: 'gamble', check: { stat: 'arms', by: 'staff', dc: 'normal' }, win: [fame('medium')], lose: [{ id: 'damage', size: 'medium' }, { id: 'rest', size: 'small' }] },
      { label: '把钱箱推出去，买个平安', risk: 'safe', cost: { money: 'large' }, win: [] },
      { label: '吹了灯，领大家躲进地窖', risk: 'risky', check: { stat: 'wits', by: 'player', dc: 'normal' }, win: [], lose: [{ id: 'damage', size: 'small' }, money('large')] },
      ...(ventures.raiders ? [{ label: '我来，把他们堵在院子里', risk: 'gamble', check: { stat: 'arms', by: 'player', dc: 'hard' }, fight: ventures.raiders, win: [fame('large'), { id: 'heat', size: 'small', minus: true }], lose: [{ id: 'damage', size: 'medium' }, money('medium')] }] : []),
    ], [{ id: 'damage', size: 'medium' }, money('huge')]),
    made('seize', '官府来拿人', '前后门都被堵死了。领头的展开一张盖了印的纸，从第一个字念起，念的是你的名字。', [
      { label: '交罚银，一文不少', risk: 'safe', cost: { money: 'huge' }, win: [] },
      { label: '派个会说话的去衙门周旋', risk: 'gamble', check: { stat: 'wits', by: 'staff', dc: 'hard' }, win: [], lose: [{ id: 'held' }, money('large')] },
      { label: '请和店里要好的一家出面', risk: 'safe', when: { anySworn: true }, win: [{ id: 'favour' }] },
      { label: '闯出去', risk: 'gamble', check: { stat: 'arms', by: 'staff', dc: 'hard' }, win: [fame('large'), ...angers('medium')], lose: [{ id: 'caught' }, { id: 'shut' }, ...angers('medium')] },
    ], [{ id: 'caught' }, { id: 'shut' }, money('huge')]),
  ]
}

/** 探监: for whoever could be held and is dear to the keeper, a visit; once while they are there. Never kept in the book. */
export const visitId = who => `visit-${seedOf('sim-visit', who).toString(36)}`
export function visitEvents(book) {
  if (!book?.ventures) return []
  const dear = bondTiersOf(book)[3]?.at ?? 70
  const people = [...new Set([...(book.cast ?? []).map(one => one.name), ...(book.recruits ?? []).filter(one => !one.foe && one.star >= 3).map(one => one.name)])]
  return people.map(who => ({
    id: visitId(who), builtin: 'visit', kind: 'story', who, weight: 1,
    title: `去牢里看${who}`,
    text: `牢头收了你的酒，把灯往里照了照。${who}靠墙坐着，听见脚步声，先理了理头发。`,
    when: { held: who, bond: { [who]: dear }, forced: true, cooldown: HELD.days },
    options: [
      { label: '隔着栅栏坐下，说说店里的事', risk: 'safe', win: [{ id: 'bond', size: 'medium', who }] },
      { label: '塞点银子，求他们别为难人', risk: 'safe', cost: { money: 'small' }, win: [{ id: 'bond', size: 'large', who }] },
    ],
    ignore: [{ id: 'bond', size: 'small', minus: true, who }],
  }))
}
