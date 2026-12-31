// @ts-check
// 日程 (docs/2026-12-15_模拟经营重设计 第 18 节): what is known to be coming, day by day. Some of it the card writes
// (`book.calendar`: festivals, auctions, a travelling merchant; `book.notices`: a lockdown, a levy, posted a few days
// before), some the rules know (考核, the debt, what is in the ground), some grows out of the game (`sim.agenda`: a day
// agreed on with someone, the player's own notes; `sim.scheduled`: what an event leads to). Pure, shared by the page and
// the server: no DOM, no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { goneFrom, hasLeft, inCrew, pathOn, personOf, postScore, powerAt } from './crew.js'
import { bondTierOf, qualityOf, seasonDays } from './effects.js'
import { hasEndings, seasonGoalOf } from './endings.js'
import { bondOf, memberNames } from './factions.js'
import { drawnFrom, gearById, gearPrice, gradeFor } from './gear.js'
import { tokenPrice } from './staff.js'

export const CALENDAR_KINDS = ['festival', 'auction', 'peddler', 'lockdown', 'notice']
const MAX_CALENDAR = 40
const MAX_NOTICES = 8
/** A day of a festival: what it asks for sells so much better, and one more guest comes in. */
export const FESTIVAL_MULT = 1.4
/** The gates shut: nobody new comes, and those who cannot leave pay for another night. */
export const LOCKDOWN_MULT = 1.2
/** How long before it begins a notice is posted; a day more with someone listening. */
const POSTED = 2
/** A day agreed on: how far off it may be, what it brings (twice on a festival), what not coming costs. */
export const DATE_AHEAD = 14
export const DATE_BOND = 6
export const DATE_MISSED = 5
const ASKED_CHANCE = 0.12
const MAX_AGENDA = 30

const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback

/** The days a card writes: { id, name, kind, day, to?, tag?, note?, tells? }, in order. `tag`: what its goods are known by;
 * `tells`: the id of the event the day is about, so the 黄历 does not list the two of them. */
export function cleanCalendar(raw) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).filter(item => item && typeof item === 'object' && clip(item.name, 16) && Number(item.day) >= 1).slice(0, MAX_CALENDAR).map((item, i) => {
    const day = whole(item.day, 1, 999, 1)
    const to = whole(item.to, day, day + 6, day)
    return {
      id: cleanId(item.id, `day-${i + 1}`),
      name: clip(item.name, 16),
      kind: CALENDAR_KINDS.includes(item.kind) ? item.kind : 'notice',
      day,
      ...(to > day ? { to } : {}),
      ...(clip(item.tag, 10) ? { tag: clip(item.tag, 10) } : {}),
      ...(clip(item.note, 60) ? { note: clip(item.note, 60) } : {}),
      ...(cleanId(item.tells, '') ? { tells: cleanId(item.tells, '') } : {}),
    }
  }).filter(item => !seen.has(item.id) && seen.add(item.id)).sort((a, b) => a.day - b.day)
}

/** What may be posted with no day of its own: { id, name, kind, days, note?, event? } (`event`: what it comes to on its first day). */
export function cleanNotices(raw) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).filter(item => item && typeof item === 'object' && clip(item.name, 16)).slice(0, MAX_NOTICES).map((item, i) => ({
    id: cleanId(item.id, `notice-${i + 1}`),
    name: clip(item.name, 16),
    kind: item.kind === 'lockdown' ? 'lockdown' : 'notice',
    days: whole(item.days, 1, 4, item.kind === 'lockdown' ? 2 : 1),
    ...(clip(item.note, 60) ? { note: clip(item.note, 60) } : {}),
    ...(cleanId(item.event, '') ? { event: cleanId(item.event, '') } : {}),
  })).filter(item => !seen.has(item.id) && seen.add(item.id))
}

/** 生辰: { name: day }, in a year of as many days as the game has. */
export function cleanBirthdays(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const list = Object.entries(raw).map(([who, day]) => [clip(who, 24), whole(day, 1, 112, 0)]).filter(([who, day]) => who && day).slice(0, 40)
  return list.length ? Object.fromEntries(list) : null
}

const quarterOf = book => (hasEndings(book) ? Math.max(1, Math.floor(book.length / 4)) : seasonDays(book))
/** The days of 考核: every so many, or by season in a game with a length. */
const goalOn = (book, day) => {
  if (book?.goals?.enabled === false) return null
  if (hasEndings(book)) {
    const goal = seasonGoalOf(book, day)
    return goal.dueDay === day ? goal : null
  }
  return day % book.goals.everyDays === 0 ? { big: false } : null
}

// A game's notices are the same each time they are asked for (the chat's own seed): kept, as a year is gone through often.
const PLACED = new WeakMap()

/** Where a game's notices fall: one or two a season, off the days that are taken. → [{ …notice, day, to?, posted }] */
export function noticesOf(book, seedBase = 'sim') {
  if (!book?.notices?.length) return []
  const kept = PLACED.get(book) ?? new Map()
  PLACED.set(book, kept)
  if (kept.has(seedBase)) return kept.get(seedBase)
  const quarter = quarterOf(book)
  const years = hasEndings(book) ? 4 : 8
  const taken = day => (book.calendar ?? []).some(item => day >= item.day - 1 && day <= (item.to ?? item.day)) || Boolean(goalOn(book, day)) || book.debt?.due === day || (book.events ?? []).some(event => event.when?.day === day)
  const out = []
  for (let season = 0; season < years; season++) {
    const rand = randomFrom(seedOf('sim-notices', seedBase, String(season)))
    const pool = [...book.notices]
    for (let n = rand() < 0.4 ? 2 : 1; n > 0 && pool.length; n--) {
      const [notice] = pool.splice(Math.floor(rand() * pool.length), 1)
      for (let tries = 0; tries < 24; tries++) {
        // The first days of all are left in peace.
        const day = season * quarter + 1 + Math.floor(rand() * quarter)
        const days = Array.from({ length: notice.days }, (_, i) => day + i)
        if (day < 5 || days.some(one => taken(one) || out.some(item => one >= item.day - 1 && one <= (item.to ?? item.day) + 1))) continue
        out.push({ ...notice, id: `${notice.id}@${day}`, day, ...(notice.days > 1 ? { to: day + notice.days - 1 } : {}), posted: day - POSTED })
        break
      }
    }
  }
  out.sort((a, b) => a.day - b.day)
  if (kept.size > 40) kept.clear()
  kept.set(seedBase, out)
  return out
}

const running = (item, day) => day >= item.day && day <= (item.to ?? item.day)
/** What the card's days and the notices make of a day: those that are on. */
export const onDay = (book, day, seedBase = 'sim') => [...(book?.calendar ?? []), ...noticesOf(book, seedBase)].filter(item => running(item, day))
export const dayHas = (book, day, kind, seedBase = 'sim') => onDay(book, day, seedBase).find(item => item.kind === kind) ?? null

/** What the day does to its takings: [{ label, mult }]. `tags`: what was on sale or at work. */
export function dayMults(book, day, tags, seedBase = 'sim') {
  return onDay(book, day, seedBase).flatMap(item => {
    if (item.kind === 'festival' && (!item.tag || tags.has(item.tag))) return [{ label: item.name, mult: FESTIVAL_MULT }]
    if (item.kind === 'lockdown') return [{ label: item.name, mult: LOCKDOWN_MULT }]
    return []
  })
}

// ─── 集市: the travelling merchant's and the auction's ─────────────────────

const pick = (rand, list) => list[Math.floor(rand() * list.length)]
const worth = (item, star, count, book) => Math.round(item.price * qualityOf(star, book).mult * count)

/**
 * What can be bought today: { entry, kind: 'peddler' | 'auction', offers: [{ id, what: 'item' | 'gear' | 'token' | 'insight' | 'recipe' | 'dust' | 'core', itemId?, name, star?, count, price }] },
 * or null on a day with neither. An auction's `price` is what the lot is held to be worth; `limit`, how far the others go.
 */
export function marketOf(sim, book, moneyBase, seedBase = 'sim') {
  const entry = onDay(book, sim.day, seedBase).find(item => item.kind === 'peddler' || item.kind === 'auction')
  if (!entry) return null
  const rand = randomFrom(seedOf('sim-market', seedBase, entry.id, String(entry.day)))
  const fine = (book.catalog ?? []).filter(item => item.tier !== 'cheap')
  const goods = fine.length ? fine : book.catalog ?? []
  const offers = []
  const done = sim.traded?.[`${entry.id}:${entry.day}`] ?? {}
  // One piece of 装备 (gear.js) not at the venue yet: good from the merchant, the best at an auction.
  const piece = (id, least, most) => gearById(book, drawnFrom(sim, book, randomFrom(seedOf('sim-market-gear', seedBase, entry.id, String(entry.day))), 1, least, most, done[id]?.gear)[0])
  if (entry.kind === 'peddler') {
    for (let i = 0; i < 3 && goods.length; i++) {
      const item = pick(rand, goods), star = rand() < 0.3 ? 4 : 3
      if (!offers.some(offer => offer.itemId === item.id)) offers.push({ id: `p${i}`, what: 'item', itemId: item.id, name: item.name, star, count: 2, price: Math.round(worth(item, star, 2, book) * 0.8) })
    }
    const ware = piece('pg', 2, Math.max(2, gradeFor(sim, book)))
    if (ware) offers.push({ id: 'pg', what: 'gear', gear: ware.id, name: ware.name, count: 1, price: Math.round(gearPrice(ware, moneyBase) * 0.8) })
    if (book.recruits?.length) offers.push({ id: 'pt', what: 'token', name: '', count: 3, price: Math.round(tokenPrice(moneyBase, book) * 3 * 0.75) }, { id: 'pi', what: 'insight', name: '', count: 1, price: Math.round(moneyBase * 0.12) })
  } else {
    const lot = (id, rest, price) => offers.push({ id, ...rest, price, limit: Math.round(price * (0.7 + rand() * 0.9)) })
    const best = pick(rand, goods)
    if (best) lot('a0', { what: 'item', itemId: best.id, name: best.name, star: 4, count: 3 }, worth(best, 4, 3, book))
    const prize = piece('a4', 3, 4)
    if (prize) lot('a4', { what: 'gear', gear: prize.id, name: prize.name, count: 1 }, gearPrice(prize, moneyBase))
    const recipe = (book.catalog ?? []).find(item => item.lockedByRecipe && !(sim.unlockedRecipes ?? []).includes(item.id) && !(sim.unlockedRecipes ?? []).includes(item.name))
    if (recipe) lot('a1', { what: 'recipe', itemId: recipe.id, name: recipe.name, count: 1 }, Math.round(moneyBase * 0.5))
    if (book.recruits?.length) {
      lot('a2', { what: 'token', name: '', count: 5 }, Math.round(tokenPrice(moneyBase, book) * 5))
      lot('a3', { what: 'insight', name: '', count: 3 }, Math.round(moneyBase * 0.35))
    }
    // 星辉 (rise.js): one at each auction and dear, two from the second half of the year; then a 星核 as well, which
    // takes the savings of weeks.
    const late = entry.day > (book.length || 56) / 2
    lot('a5', { what: 'dust', name: '', count: late ? 2 : 1 }, Math.round(moneyBase * (late ? 1.4 : 0.8)))
    if (late) lot('a6', { what: 'core', name: '', count: 1 }, Math.round(moneyBase * 1.2))
  }
  // 门路: someone at the listening post knows whom to ask.
  if (entry.kind === 'peddler' && pathOn(sim, 'doors')) for (const offer of offers) offer.price = Math.round(offer.price * 0.9)
  return { entry, kind: entry.kind, offers: offers.map(offer => ({ ...offer, ...(done[offer.id] !== undefined ? { done: done[offer.id] } : {}) })) }
}

/** The three ways to bid on a lot, as shares of what it is held to be worth. */
export const BIDS = { low: 0.9, fair: 1.25, generous: 1.7 }
export const bidOf = (offer, stance) => Math.round(offer.price * (BIDS[stance] ?? BIDS.fair))

/** Notes a trade in the day's market, in place: bought (true), or an auction's lot won or not ({ won, paid }). */
export function noteTrade(sim, entry, id, value) {
  const key = `${entry.id}:${entry.day}`
  sim.traded = { ...(sim.traded ?? {}), [key]: { ...(sim.traded?.[key] ?? {}), [id]: value } }
}

// ─── 约定 ─────────────────────────────────────────────────────────────────

/** Everyone a day can be agreed on with: who the keeper knows past a nod (the second stage of a bond). */
export const canMeet = (sim, book, who) => (inCrew(sim, book, who) || hasLeft(sim, who) || memberNames(book).includes(who)) && !goneFrom(sim, who) && bondTierOf(bondOf(sim, who) ?? 0, book).tier >= 2
export const dateWith = (sim, who) => (sim?.agenda ?? []).find(item => item.kind === 'date' && item.who === who && !item.done) ?? null
export const datesOn = (sim, day) => (sim?.agenda ?? []).filter(item => item.kind === 'date' && item.day === day)

/** Puts something in the agenda, in place. → whether there was room. */
export function addAgenda(sim, item) {
  const list = (sim.agenda ?? []).filter(one => one.day >= sim.day)
  if (list.length >= MAX_AGENDA) return false
  const n = (sim.agendaSeq ?? 0) + 1
  sim.agendaSeq = n
  sim.agenda = [...list, { id: `n${n}`, ...item }]
  return true
}

/** The day closes: who was left waiting, and the past taken out. → names */
export function closeAgenda(sim) {
  const missed = datesOn(sim, sim.day).filter(item => !item.done && item.by !== 'them' && !goneFrom(sim, item.who)).map(item => item.who)
  sim.agenda = (sim.agenda ?? []).filter(item => item.day > sim.day)
  return missed
}

/** Someone close asks for a day of their own accord (after a closing: `sim.day` is the new day). → the name, or '' */
export function askForDay(sim, book, seedBase = 'sim') {
  if (!book.calendar?.length) return ''
  const rand = randomFrom(seedOf('sim-asked', seedBase, String(sim.day)))
  if (rand() >= ASKED_CHANCE) return ''
  const people = [...new Set([...Object.keys(sim.cast ?? {}), ...Object.keys(sim.bonds ?? {})])].filter(who => canMeet(sim, book, who) && bondTierOf(bondOf(sim, who) ?? 0, book).tier >= 3 && !dateWith(sim, who) && !sim.away?.[who])
  const who = pick(rand, people)
  const day = sim.day + 1 + Math.floor(rand() * 4)
  if (!who || (hasEndings(book) && !sim.endless && day > book.length)) return ''
  return addAgenda(sim, { kind: 'date', who, day, by: 'them' }) ? who : ''
}

// ─── The whole of it, for the page and the model ──────────────────────────

/** The days a calendar shows: the whole of a game with a length, else this season and the next. → [first, last] */
export function spanOf(sim, book) {
  if (hasEndings(book) && !sim.endless) return [1, book.length]
  const quarter = quarterOf(book), season = Math.floor((sim.day - 1) / quarter)
  return [season * quarter + 1, (season + 2) * quarter]
}

/**
 * Everything known of a game's days, in order: { day, to?, kind, … }.
 * kinds: goal { big }, debt, last, festival | auction | peddler | lockdown | notice { name, note?, tag? }, event { title, id },
 * follow { title, hint, quiet } (what an event leads to), date { who, by, done, id }, note { text, id }, birthday { who },
 * ready { item, slot }, back { who }, run { who, name } (home with a load, shadow.js), order { item }. A follow with `shadow` is what heat has stirred up.
 * The card's public days show from the first day of their season; a notice once it is posted.
 */
export function agendaOf(sim, book, { seedBase = 'sim' } = {}) {
  if (!sim || !book) return []
  const quarter = quarterOf(book)
  const [first, last] = spanOf(sim, book)
  const open = day => Math.floor((day - 1) / quarter) <= Math.floor((sim.day - 1) / quarter)
  const ears = Boolean(powerAt(sim, book, 'ears')), listens = ears || postScore(sim, book, 'intel') > 0
  const out = []
  for (let day = first; day <= last; day++) {
    const goal = goalOn(book, day)
    if (goal && !(sim.endless && hasEndings(book))) out.push({ day, kind: 'goal', big: Boolean(goal.big) })
  }
  if (hasEndings(book) && !sim.endless) {
    if (book.debt && sim.debt > 0) out.push({ day: book.debt.due, kind: 'debt', name: book.debt.name })
    out.push({ day: book.length, kind: 'last' })
  }
  for (const item of book.calendar ?? []) if (open(item.day)) out.push({ ...item })
  for (const item of noticesOf(book, seedBase)) if (sim.day >= item.posted - (ears ? 3 : listens ? 1 : 0)) out.push({ ...item })
  for (const event of book.events ?? []) {
    const day = event.when?.day
    if (!day || !open(day) || (book.calendar ?? []).some(item => item.day === day && (item.tells === event.id || event.title.includes(item.name)))) continue
    out.push({ day, kind: 'event', id: event.id, title: event.title })
  }
  for (const item of sim.scheduled ?? []) {
    const from = (book.events ?? []).find(event => event.id === item.from)
    if (item.quiet && !listens) continue
    const shadow = (book.events ?? []).find(event => event.id === item.id)?.shadow
    out.push({ day: Math.max(item.day, sim.day), kind: 'follow', title: from?.title ?? '', hint: item.quiet ? '' : item.hint ?? '', quiet: Boolean(item.quiet), ...(shadow ? { shadow } : {}) })
  }
  for (const feast of book.feasts ?? []) if (open(feast.day)) out.push({ day: feast.day, kind: 'feast', id: feast.id, name: feast.name, ...(feast.note ? { note: feast.note } : {}) })
  for (const item of sim.agenda ?? []) out.push({ ...item })
  for (const [who, day] of Object.entries(book.birthdays ?? {})) if (day >= sim.day && bondTierOf(bondOf(sim, who) ?? 0, book).tier >= 2) out.push({ day, kind: 'birthday', who })
  for (const slot of sim.slots ?? []) if (slot.status === 'working' && slot.daysLeft > 0) out.push({ day: sim.day + slot.daysLeft, kind: 'ready', item: slot.itemName, slot: slot.id })
  for (const [who, st] of Object.entries(sim.cast ?? {})) if (st?.rest > 0 && inCrew(sim, book, who)) out.push({ day: sim.day + st.rest, kind: 'back', who })
  for (const run of sim.shadow?.runs ?? []) out.push({ day: run.day, kind: 'run', who: run.who, id: run.id, name: book.ventures?.goods.find(item => item.id === run.id)?.name ?? '' })
  for (const order of sim.orders ?? []) if (!order.done) out.push({ day: sim.day + order.daysLeft - 1, kind: 'order', item: order.itemName })
  const rank = { goal: 0, debt: 0, last: 0, festival: 1, feast: 1, auction: 1, peddler: 1, lockdown: 1, notice: 1, event: 1, date: 2, birthday: 2, follow: 3, note: 4 }
  return out.filter(item => item.day >= first && item.day <= last).sort((a, b) => a.day - b.day || (rank[a.kind] ?? 5) - (rank[b.kind] ?? 5))
}

/** Whom the card calls by a name, for a day the story agrees on: a partner, a recruit, or one of a side. */
export const knownPerson = (book, who) => [...(book?.cast ?? []), ...(book?.recruits ?? [])].some(person => person.name === who) || memberNames(book).includes(who) ? personOf(book, who) : null
