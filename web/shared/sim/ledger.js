// @ts-check
// 掌柜的账本 (creator-kit/tutorial/04a-模拟经营.md): every seven days a card that writes `pledges` lays three aims before the keeper, of
// which one may be taken on: what it asks is counted from then, and met it pays at once; not met, nothing is lost. Beside
// them the 名录: what the house has made, whom it has served, whom it has beaten, where it has been, each page with a small
// lasting good at a mark or two. `sim.tally` counts what is done for both. Pure, shared by the page and the server.
// Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { memberNames } from './factions.js'
import { GRADE_ASKS } from './renown.js'
import { wallOn } from './bouts.js'
import { areasNow, areasOn } from './trek.js'
import { tuned } from './tune.js'

// So many days a round, so many offered to pick from: the card's 数值表 (tune.js pledges.*).
export const roundDays = book => tuned(book, 'pledges.roundDays')
const MAX_PLEDGES = 40
const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
/** What is counted as it is done: sold pieces (of a `tag`, or all), guests served, pieces of three stars and up, notices, days out, pieces forged, meals given, money taken. */
export const TALLIES = ['sold', 'served', 'fine', 'hunts', 'treks', 'forged', 'fed', 'takings', 'bought']

/** A card's `pledges`: [{ id, name, note?, ask: { id, need, tag?, level?, rank? }, gives: [effects] }]. An `ask` is one of TALLIES, counted from the day it is taken on, or one the 品级 asks (renown.js). `effects(raw)` cleans what it gives. */
export function cleanPledges(raw, effects) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_PLEDGES).map((item, i) => {
    const ask = item?.ask ?? {}
    return {
      id: cleanId(item?.id, `pledge-${i + 1}`), name: clip(item?.name, 16), ...(clip(item?.note, 80) ? { note: clip(item.note, 80) } : {}),
      ask: {
        id: TALLIES.includes(ask.id) || Object.hasOwn(GRADE_ASKS, ask.id) ? ask.id : '', need: whole(ask.need, 1, 1000000, 1),
        ...(ask.id === 'sold' && clip(ask.tag, 10) ? { tag: clip(ask.tag, 10) } : {}), ...(ask.id === 'places' ? { level: whole(ask.level, 1, 5, 2) } : {}), ...(ask.id === 'boss' ? { rank: whole(ask.rank, 1, 5, 1) } : {}),
      },
      gives: effects(item?.gives),
    }
  }).filter(item => item.name && item.ask.id && item.gives.length && !seen.has(item.id) && seen.add(item.id))
}

export const ledgerOn = book => Boolean(book?.pledges?.length)
const roundOf = (day, book) => Math.floor((day - 1) / roundDays(book))
const keyOf = ask => (ask.tag ? `${ask.id}:${ask.tag}` : ask.id)
/** So much more of something done (in place). */
export function tally(sim, book, id, count = 1, tags = []) {
  if (!ledgerOn(book) || !(count > 0)) return
  const keys = [id, ...tags.map(tag => `${id}:${tag}`)]
  sim.tally = { ...(sim.tally ?? {}), ...Object.fromEntries(keys.map(key => [key, (sim.tally?.[key] ?? 0) + count])) }
}
const valueOf = (sim, book, ask) => (TALLIES.includes(ask.id) ? sim.tally?.[keyOf(ask)] ?? 0 : GRADE_ASKS[ask.id].have(sim, book, ask))
export const pledgeById = (book, id) => (book?.pledges ?? []).find(item => item.id === id) ?? null

/** Whether a pledge can be taken on now at all: something still to be done, and something the house can do. */
function fitting(sim, book, { ask }) {
  if (!TALLIES.includes(ask.id)) return (!GRADE_ASKS[ask.id].fits || GRADE_ASKS[ask.id].fits(book, ask)) && valueOf(sim, book, ask) < ask.need
  const kind = id => (sim.slots ?? []).some(slot => slot.unlocked && (book.slots ?? []).find(def => def.id === slot.id)?.kind === id)
  const sells = Boolean(book.patrons)
  return {
    sold: sells, served: sells, takings: sells, fine: Boolean(book.production), hunts: wallOn(book) || (Array.isArray(book.fighters) && Boolean(book.bounties?.length)),
    forged: kind('forge') && Boolean(book.blueprints?.length), fed: Boolean(sim.beasts?.length), treks: areasOn(book) && areasNow(sim, book).some(one => !one.why), bought: (sim.deeds ?? []).length < (book.deeds ?? []).length,
  }[ask.id] ?? true
}
/** The three of these seven days, drawn as they begin (in place). */
export function layOffers(sim, book, seedBase = 'sim') {
  if (!ledgerOn(book)) return
  const round = roundOf(sim.day, book)
  if (sim.offers?.round === round) return
  const rand = randomFrom(seedOf('sim-pledges', seedBase, String(round)))
  const lately = sim.offers?.ids ?? [], pool = book.pledges.filter(item => fitting(sim, book, item))
  const ids = []
  for (const list of [pool.filter(item => !lately.includes(item.id)), pool]) while (ids.length < tuned(book, 'pledges.offers') && list.some(item => !ids.includes(item.id))) {
    const left = list.filter(item => !ids.includes(item.id))
    // Not two that ask for the same thing.
    const other = left.filter(item => !ids.some(id => pledgeById(book, id).ask.id === item.ask.id))
    ids.push((other.length ? other : left)[Math.floor(rand() * (other.length || left.length))].id)
  }
  sim.offers = { round, ids }
}
/** What may be taken on now: the three, until one is; one the house has come to by itself meanwhile is no aim any more. */
export const offersNow = (sim, book) => (ledgerOn(book) && sim?.offers?.round === roundOf(sim.day, book) && sim.pledge?.round !== sim.offers.round ? sim.offers.ids.map(id => pledgeById(book, id)).filter(item => item && (TALLIES.includes(item.ask.id) || valueOf(sim, book, item.ask) < item.ask.need)) : [])
/** One taken on (in place). → it, or null */
export function takePledge(sim, book, id) {
  const item = offersNow(sim, book).find(one => one.id === id)
  if (!item) return null
  sim.pledge = { round: roundOf(sim.day, book), id, from: TALLIES.includes(item.ask.id) ? valueOf(sim, book, item.ask) : 0 }
  return item
}
/** The one taken on, as it stands: { item, have, need, left (days, today among them), done }, or null. */
export function pledgeNow(sim, book) {
  const item = ledgerOn(book) && sim?.pledge?.round === roundOf(sim.day, book) ? pledgeById(book, sim.pledge.id) : null
  return item ? { item, have: Math.max(0, Math.min(item.ask.need, valueOf(sim, book, item.ask) - sim.pledge.from)), need: item.ask.need, left: (roundOf(sim.day, book) + 1) * roundDays(book) - sim.day + 1, done: Boolean(sim.pledge.done) } : null
}

// ─── 名录 ──────────────────────────────────────────────────────────────────

/** The pages: what each counts, out of how many, and what comes of it at its marks (at least so many, or all there are). */
const PAGES = [
  { id: 'goods', marks: [{ at: 8, gives: { id: 'patrons', n: 1 } }, { at: 16, gives: { id: 'fresh', n: 1 } }], have: (sim, book) => book.catalog.filter(item => sim.mastery?.[item.id]).map(item => item.name), all: book => book.catalog.length },
  { id: 'best', marks: [{ at: 4, gives: { id: 'patrons', n: 1 } }, { at: 10, gives: { id: 'patrons', n: 2 } }], have: (sim, book) => book.catalog.filter(item => sim.best?.includes(item.id)).map(item => item.name), all: book => book.catalog.length },
  { id: 'guests', marks: [{ at: 5, gives: { id: 'warm', n: 1 } }, { at: 12, gives: { id: 'patrons', n: 2 } }], have: sim => Object.keys(sim.met ?? {}), all: book => memberNames(book).length },
  { id: 'bosses', marks: [{ at: 2, gives: { id: 'thrift', n: 1 } }, { at: 5, gives: { id: 'patrons', n: 2 } }], have: (sim, book) => (book.bounties ?? []).filter(item => item.boss && (item.area ? sim.trek?.won?.includes(item.area) : sim.bosses?.includes(item.rank))).map(item => item.title), all: book => (book.bounties ?? []).filter(item => item.boss).length },
  { id: 'wild', marks: [{ at: 2, gives: { id: 'carry', n: 1 } }, { at: 5, gives: { id: 'fresh', n: 1 } }], have: (sim, book) => [...(book.beasts ?? []).filter(item => sim.beasts?.some(one => one.id === item.id)), ...(book.areas ?? []).filter(item => sim.trek?.count?.[item.id])].map(item => item.name), all: book => (book.beasts?.length ?? 0) + (book.areas?.length ?? 0) },
]
/** Every page there is something to fill on: [{ id, names, all, marks: [{ at, gives, done }] }]. */
export const albumOf = (sim, book) => (ledgerOn(book) ? PAGES.map(page => ({ page, all: page.all(book) })).filter(({ all }) => all).map(({ page, all }) => {
  const names = page.have(sim, book)
  return { id: page.id, names, all, marks: page.marks.filter((mark, i) => mark.at <= all || !i).map(mark => ({ at: Math.min(mark.at, all), gives: mark.gives, done: names.length >= Math.min(mark.at, all) })) }
}) : [])
/** How much of one lasting good the 名录 has come to: 'patrons' | 'fresh' | 'warm' | 'thrift' | 'carry'. */
export const albumHelp = (sim, book, id) => (ledgerOn(book) ? albumOf(sim, book).flatMap(page => page.marks).reduce((sum, mark) => (mark.done && mark.gives.id === id ? sum + mark.gives.n : sum), 0) : 0)

/** A board's account book put right (in place). */
export function mendLedger(sim, book, seedBase = 'sim') {
  if (!ledgerOn(book)) {
    for (const key of ['tally', 'offers', 'pledge', 'met', 'best']) delete sim[key]
    return
  }
  const plain = value => value && typeof value === 'object' && !Array.isArray(value)
  for (const key of ['tally', 'met']) if (sim[key] !== undefined) sim[key] = plain(sim[key]) ? Object.fromEntries(Object.entries(sim[key]).filter(([, n]) => Number.isFinite(n))) : {}
  if (sim.best !== undefined && !Array.isArray(sim.best)) delete sim.best
  if (!plain(sim.offers) || !Array.isArray(sim.offers.ids)) delete sim.offers
  if (!plain(sim.pledge) || !Number.isFinite(sim.pledge.from)) delete sim.pledge
  layOffers(sim, book, seedBase)
}
