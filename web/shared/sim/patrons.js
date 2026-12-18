// 按客人卖 (creator-kit/tutorial/04a-模拟经营.md): a card that writes `patrons` sells to guests, one after another. How many
// come hangs on 口碑, 品级 and what draws people; how many there is room for, on the places to sit and who sees to them;
// which kinds, on the day's 行情, known the day before. Each asks for something of their kind that is on a 菜单 and in
// the store, pays for it, or drinks a cup of tea and goes. What is not sold keeps as long as it keeps. Without
// `patrons` only the few things both ways of selling share are used. Pure, shared by the page and the server: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { beastHelp } from './beasts.js'
import { albumHelp } from './ledger.js'
import { feastCrowd } from './feasts.js'
import { dayMults } from './calendar.js'
import { HANDS, canWork, charmLevel, crewAt, gradeOf, handsAt, hostMult, powerAt, rapportAt, statOf } from './crew.js'
import { collectSimBonuses, qualityOf } from './effects.js'
import { CHARMS } from './gear.js'
import { forSale } from './house.js'
import { masterWorth } from './renown.js'
import { shutOn } from './shadow.js'
import { givesSum } from './sides.js'
import { addStockItem } from './stock.js'
import { cleanGrowth, grownBy } from './yield.js'

export const patronsOn = book => Boolean(book?.patrons)

// ─── What both ways of selling share ───────────────────────────────────────

/** 会招呼 (gear.js): what someone's 饰物 adds to the takings of their place. */
const greeting = (sim, book, who) => {
  const level = charmLevel(sim, book, who, 'greet')
  return level ? 1 + CHARMS.greet[level - 1] : 1
}
/** What everyone at a place brings to its takings: the first whole, the others less (crew.js HANDS). */
export const handsMult = (sim, book, slot) => Math.round((1 + handsAt(sim, book, slot, 'host').reduce((sum, name, i) => sum + ((sim.cast?.[name]?.energy ?? 0) > 0 ? HANDS[i] * (hostMult(statOf(sim, book, name, 'host')) * greeting(sim, book, name) - 1) : 0), 0)) * (1 + (rapportAt(sim, book, slot)?.gain ?? 0)) * Math.max(0.5, 1 + givesSum(sim, book, 'takings', slot.id)) * 1000) / 1000
/** How dear a place sells, by the way it has taken. */
export const dearer = slot => (slot.path === 'fine' ? 1.4 : 1)
/** The same where guests are served one by one: fewer come there, and each pays more. */
const FINE = 1.15
/** What a piece sells for by its tags: more with whoever knows them at work (信物 price). */
export function tagWorth(sim, book, { tags, itemId }) {
  const made = masterWorth(sim, itemId, book)
  const who = powerAt(sim, book, 'price')
  const item = who ? (book.gear ?? []).find(one => one.power === 'price' && one.who === who) : null
  return (item && (!item.tag || (tags ?? []).includes(item.tag)) ? 1.2 : 1) * made
}
/**
 * A house is only so full: past ×2 from its people and 招牌 together what else comes counts for a third, past ×3.2
 * for a tenth. The early game, with one or two who draw a crowd, is as it was.
 */
export function crowding() {
  let sofar = 1
  return mult => {
    const told = Math.round((1 + (mult - 1) * (mult <= 1 || sofar < 2 ? 1 : sofar < 3.2 ? 0.35 : 0.1)) * 100) / 100
    sofar *= told
    return told
  }
}

// ─── What a card writes ────────────────────────────────────────────────────

export const SEATS = { base: 6, perLevel: 4 }
export const MENU = { base: 3, perLevel: 0 }
const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const between = (value, least, most, fallback) => {
  const n = Number(value)
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}
const whole = (value, least, most, fallback) => Math.round(between(value, least, most, fallback))
const tagsOf = raw => [...new Set((Array.isArray(raw) ? raw : []).map(tag => clip(tag, 10)).filter(Boolean))].slice(0, 4)

/**
 * { base, tea, kinds: [{ id, name, wants: [tags], also?: { tag, chance }, share? }], mixes: [{ id, name, note?, share: { kind: n }, more?, weight? }],
 * perFame, perGrade, fresh: { days, stale }, aging: { every, gain, most }, big }, or null with no kind that wants anything.
 * `big`: how often a 大主顾 comes in on a day.
 */
export function cleanPatrons(raw) {
  if (!raw || typeof raw !== 'object') return null
  const seen = new Set()
  const kinds = (Array.isArray(raw.kinds) ? raw.kinds : []).slice(0, 8).map((item, i) => ({
    id: cleanId(item?.id, `kind-${i + 1}`), name: clip(item?.name, 8), wants: tagsOf(item?.wants),
    ...(clip(item?.also?.tag, 10) ? { also: { tag: clip(item.also.tag, 10), chance: between(item.also.chance, 0, 1, 0.5) } } : {}),
    share: between(item?.share, 0, 20, 2),
  })).filter(item => item.name && item.wants.length && !seen.has(item.id) && seen.add(item.id))
  if (!kinds.length) return null
  const ids = new Set(kinds.map(kind => kind.id))
  const known = new Set()
  const mixes = (Array.isArray(raw.mixes) ? raw.mixes : []).slice(0, 12).map((item, i) => ({
    id: cleanId(item?.id, `mix-${i + 1}`), name: clip(item?.name, 10), ...(clip(item?.note, 60) ? { note: clip(item.note, 60) } : {}),
    share: Object.fromEntries(Object.entries(item?.share && typeof item.share === 'object' ? item.share : {}).filter(([id]) => ids.has(id)).map(([id, n]) => [id, between(n, 0, 20, 1)])),
    more: between(item?.more, -0.5, 1, 0), weight: between(item?.weight, 0.1, 10, 1),
  })).filter(item => item.name && Object.values(item.share).some(n => n > 0) && !known.has(item.id) && known.add(item.id))
  return {
    base: whole(raw.base, 1, 60, 6), tea: whole(raw.tea, 0, 200, 5), perFame: between(raw.perFame, 0, 20, 3), perGrade: between(raw.perGrade, 0, 20, 4), kinds,
    mixes: mixes.length ? mixes : [{ id: 'plain', name: '寻常日子', share: Object.fromEntries(kinds.map(kind => [kind.id, kind.share || 1])), more: 0, weight: 1 }],
    fresh: { days: whole(raw.fresh?.days, 1, 30, 2), stale: between(raw.fresh?.stale, 0.1, 1, 0.5) },
    aging: { every: whole(raw.aging?.every, 1, 30, 7), gain: between(raw.aging?.gain, 0, 1, 0.1), most: between(raw.aging?.most, 0, 2, 0.3) },
    big: between(raw.big, 0, 1, 0.1),
    // 连庄: so many days running on which that share of the guests got what they came for, and from then on so many more come; a record beaten from the fifth day on, so many 招贤帖.
    ...(raw.streak && typeof raw.streak === 'object' ? { streak: { from: whole(raw.streak.from, 1, 14, 3), more: between(raw.streak.more, 0, 0.5, 0.1), share: between(raw.streak.share, 0.1, 1, 0.9) } } : {}),
    ...(whole(raw.record, 0, 5, 0) ? { record: whole(raw.record, 0, 5, 0) } : {}),
    // Each kind comes as the house has what it wants (sharesOf).
    ...(raw.follow === true ? { follow: true } : {}),
    // How far what makes things dearer, and what guests leave on top, add up at most: the house's own, where the card says.
    ...(raw.most && typeof raw.most === 'object' ? { most: { dear: between(raw.most.dear, 0, 2, 0.5), tips: between(raw.most.tips, 0, 1, 0.35) } } : {}),
    // 走货: what is over goes to the pedlar, so much of what it would fetch (the dearest kind `dear`), so many pieces a day.
    ...(raw.lots && typeof raw.lots === 'object' ? { lots: { share: between(raw.lots.share, 0.1, 0.9, 0.5), dear: between(raw.lots.dear, 0.1, 0.95, between(raw.lots.share, 0.1, 0.9, 0.5)), most: whole(raw.lots.most, 1, 99, 8), more: byDeed(raw.lots.more) } } : {}),
    // 舍饭: what is over is given away at the door, so many pieces a day, a point of name for every so many.
    ...(raw.alms && typeof raw.alms === 'object' ? { alms: { most: whole(raw.alms.most, 1, 99, 4), more: byDeed(raw.alms.more), each: whole(raw.alms.each, 1, 20, 4), tags: tagsOf(raw.alms.tags) } } : {}),
  }
}
/** { deed: so many more a day once it is bought back }. */
const byDeed = raw => Object.fromEntries(Object.entries(raw && typeof raw === 'object' ? raw : {}).slice(0, 8).map(([id, n]) => [cleanId(id, ''), whole(n, 0, 99, 0)]).filter(([id, n]) => id && n))
export const cleanSeats = raw => cleanGrowth(raw, SEATS, 60)
export const cleanMenu = raw => cleanGrowth(raw, MENU, 8)

// ─── Who comes ─────────────────────────────────────────────────────────────

/** What sort of day it is for guests, the same each time it is asked for: the day before knows it. */
export function mixForDay(book, day, seedBase = 'sim') {
  const mixes = book.patrons.mixes
  let roll = randomFrom(seedOf('sim-mix', seedBase, String(day)))() * mixes.reduce((sum, mix) => sum + mix.weight, 0)
  return mixes.find(mix => (roll -= mix.weight) < 0) ?? mixes[0]
}
const bought = (sim, id) => (sim?.deeds ?? []).includes(id)
/** The kinds of guest that come at all: one a 地契 brings only once it is bought back (deeds.js). */
export const kindsOpen = (sim, book) => book.patrons.kinds.filter(kind => !(book.deeds ?? []).some(deed => deed.opens.kinds?.includes(kind.id) && !bought(sim, deed.id)))
/** The least part of its usual share a kind still comes in with when the house has nothing of what it wants (`follow`). */
export const FOLLOW_LEAST = 0.05
/** With `follow`, how many come at most for each thing there is to put before them: those past it see there is nothing and go. */
export const FOLLOW_ROOM = 1
/** What there is today to put before a guest: what is on a 菜单 of what some kind asks for. */
export function readyToServe(sim, book) {
  const asked = new Set(kindsOpen(sim, book).flatMap(kind => [...kind.wants, ...(kind.also ? [kind.also.tag] : [])]))
  const on = new Set(counters(sim, book).flatMap(({ slot }) => slot.menu ?? []))
  return (sim.stock ?? []).reduce((sum, pile) => (on.has(pile.itemId) && forSale(pile) && pile.tags?.some(tag => asked.has(tag)) ? sum + pile.count : sum), 0)
}
/**
 * What part of a day's guests each kind is: [{ kind, part }], the most first. `follow` (a card's `patrons.follow`): a kind
 * the house has little of what it wants for (in the store, against so many of it as came the day before) comes less, and
 * the others take its place; `plain`: as the day itself has them, for whoever plans what to make.
 */
export function sharesOf(sim, book, mix, { plain = false } = {}) {
  const kinds = kindsOpen(sim, book).map(kind => ({ kind, part: mix.share[kind.id] ?? kind.share })).filter(one => one.part > 0)
  const all = kinds.reduce((sum, one) => sum + one.part, 0) || 1
  const out = kinds.map(one => ({ ...one, part: one.part / all }))
  if (book.patrons?.follow && !plain) {
    const guests = Math.max(8, sim.lastReport?.patrons?.came ?? 0)
    const have = wants => (sim.stock ?? []).reduce((sum, pile) => (forSale(pile) && !pile.stale && pile.tags?.some(tag => wants.includes(tag)) ? sum + pile.count : sum), 0)
    for (const one of out) one.part *= FOLLOW_LEAST + (1 - FOLLOW_LEAST) * Math.min(1, have(one.kind.wants) / Math.max(1, one.part * guests))
    const now = out.reduce((sum, one) => sum + one.part, 0) || 1
    for (const one of out) one.part /= now
  }
  return out.sort((a, b) => b.part - a.part)
}

/** Places that sell, as they stand: [{ slot, def }]. */
const counters = (sim, book) => (sim.slots ?? []).map(slot => ({ slot, def: (book.slots ?? []).find(one => one.id === slot.id) })).filter(({ slot, def }) => def?.kind === 'service' && slot.unlocked && !(slot.damaged > 0))
const hosted = (sim, book, slot) => crewAt(slot).some(name => canWork(sim, book, name))
/** How many a place can see to in a day: its seats, half of them with nobody posted there. */
export function seatsAt(sim, book, slot, def) {
  const seats = grownBy(def?.seats ?? SEATS, slot.level) + (book.deeds ?? []).reduce((sum, deed) => (bought(sim, deed.id) ? sum + (deed.opens.seats?.[slot.id] ?? 0) : sum), 0)
  return Math.max(1, Math.round(seats * (hosted(sim, book, slot) ? handsMult(sim, book, slot) : 0.5) * (slot.path === 'busy' ? 1.3 : slot.path === 'fine' ? 0.8 : 1)))
}
/** How many things a place can have on its 菜单. */
export const menuAt = (slot, def) => grownBy(def?.menu ?? MENU, slot?.level)

/** What an `add_base` is worth here: so many more guests. */
export const DRAWS = { small: 1, medium: 2, large: 3 }
/** What the days after a 税银 paid bring (engine.js): so many more guests. */
export const PERMIT_MORE = 5
/** 连庄: whether the house has had enough such days running for word of it to get round. */
export const onStreak = (sim, book) => Boolean(book.patrons?.streak) && (sim.streak ?? 0) >= book.patrons.streak.from
/** Whether a day counts towards it: guests came, and enough of them ate; of all who would have come, those who saw nothing to eat and went among them. */
export const fullHouse = (book, { came, served, left = 0 }) => came > 0 && served >= (came + left) * book.patrons.streak.share
/** What is on a 菜单 today and in the store: the tags of it all. */
const tagsOn = (sim, book) => new Set(counters(sim, book).flatMap(({ slot }) => (slot.menu ?? []).flatMap(id => (sim.stock ?? []).find(pile => pile.itemId === id)?.tags ?? [])))

/**
 * How many come today: { demand (who would), capacity (whom there is room for), came, mix, why: [{ id, n, label? }] }; with
 * `follow`, `ready` (what there is to put before them) and `left` (those of whom room was who saw it was not enough and went).
 * `guess`: as it looks beforehand, without the day's own chance.
 */
export function footfallOf(sim, book, seedBase = 'sim', { guess = false, bonuses = collectSimBonuses(sim, book) } = {}) {
  const mix = mixForDay(book, sim.day, seedBase)
  if (shutOn(sim)) return { demand: 0, capacity: 0, came: 0, mix, why: [] }
  const { base, perFame, perGrade } = book.patrons
  const tags = tagsOn(sim, book)
  const why = [{ id: 'base', n: base }]
  const add = (id, n, more = {}) => { if (n) why.push({ id, n, ...more }) }
  add('fame', perFame * ((sim.fameLevel ?? 1) - 1))
  add('grade', perGrade * gradeOf(sim))
  add('draw', bonuses.sources.filter(({ effect }) => effect.id === 'add_base' && (!effect.tag || tags.has(effect.tag))).reduce((sum, { effect }) => sum + (DRAWS[effect.size] ?? 2), 0))
  add('deeds', (book.deeds ?? []).reduce((sum, deed) => (bought(sim, deed.id) ? sum + (deed.opens.guests ?? 0) : sum), 0))
  add('beasts', beastHelp(sim, book, 'patrons'))
  add('album', albumHelp(sim, book, 'patrons'))
  add('permit', sim.permit >= sim.day ? PERMIT_MORE : 0)
  // Those who heard of what was given away at the door yesterday, once the name of the house could rise no higher.
  add('alms', sim.callers?.day === sim.day ? sim.callers.n : sim.callers?.today?.day === sim.day ? sim.callers.today.n : 0)
  let demand = why.reduce((sum, one) => sum + one.n, 0)
  demand *= 1 + mix.more
  if (onStreak(sim, book)) {
    demand *= 1 + book.patrons.streak.more
    why.push({ id: 'streak', n: 1 + book.patrons.streak.more })
  }
  // A festival's or a lockdown's day (calendar.js) fills the house, and tables are put out for it.
  let crowd = 1
  for (const { label, mult } of dayMults(book, sim.day, tags, seedBase)) {
    crowd *= mult
    why.push({ id: 'day', n: mult, label })
  }
  // A table laid for tonight fills the house too.
  const feast = feastCrowd(sim, book)
  if (feast > 1) {
    crowd *= feast
    why.push({ id: 'feast', n: feast })
  }
  if (!guess) demand *= 0.9 + 0.2 * randomFrom(seedOf('sim-footfall', seedBase, String(sim.day)))()
  demand = Math.max(1, Math.round(demand * crowd))
  const capacity = Math.round(counters(sim, book).reduce((sum, { slot, def }) => sum + seatsAt(sim, book, slot, def), 0) * crowd)
  if (!book.patrons.follow) return { demand, capacity, came: Math.min(demand, capacity), mix, why }
  // Word gets round of what there is: never more than so many for each thing.
  const ready = readyToServe(sim, book), room = Math.min(demand, capacity), came = Math.min(room, Math.ceil(ready * FOLLOW_ROOM))
  return { demand, capacity, came, ready, left: room - came, mix, why }
}

// ─── 菜单 ──────────────────────────────────────────────────────────────────

/** What can go on a 菜单: everything in the store the house would sell, the dearest first: [{ itemId, name, tags, price, count, stale }]. */
export function sellable(sim) {
  const found = new Map()
  for (const pile of (sim.stock ?? []).filter(forSale)) {
    const one = found.get(pile.itemId) ?? { itemId: pile.itemId, name: pile.name, tags: pile.tags ?? [], price: pile.price, count: 0, stale: 0 }
    one.count += pile.count
    if (pile.stale) one.stale += pile.count
    found.set(pile.itemId, one)
  }
  return [...found.values()].sort((a, b) => b.price - a.price || b.count - a.count)
}
const makes = sim => new Set((sim.slots ?? []).flatMap(slot => (slot.unlocked && slot.status !== 'idle' && slot.itemId ? [slot.itemId] : [])))
/**
 * The 菜单 of every place put right (in place): what there is none of, and nobody is making, gives way to the fullest pile of its kind, and
 * what is empty is filled with what is left, so that each kind of guest finds something first. `only`: a place whose
 * 菜单 was never set. → whether anything changed.
 */
export function fillMenus(sim, book, { only = false } = {}) {
  let changed = false
  const places = counters(sim, book)
  const made = makes(sim)
  const asked = new Set(kindsOpen(sim, book).flatMap(kind => [...kind.wants, ...(kind.also ? [kind.also.tag] : [])]))
  const have = new Map(sellable(sim).filter(one => one.tags.some(tag => asked.has(tag))).map(one => [one.itemId, one]))
  const held = new Set(places.flatMap(({ slot }) => (slot.menu ?? []).filter(id => have.has(id) || made.has(id))))
  const tagOf = id => have.get(id)?.tags[0] ?? (book.catalog ?? []).find(item => item.id === id)?.tags[0] ?? ''
  for (const { slot, def } of places) {
    if (only && Array.isArray(slot.menu)) continue
    const room = menuAt(slot, def)
    const was = Array.isArray(slot.menu) ? slot.menu : []
    const next = was.filter(id => have.has(id) || made.has(id)).slice(0, room)
    const free = () => [...have.values()].filter(one => !held.has(one.itemId))
    const put = one => { if (one && next.length < room) { next.push(one.itemId); held.add(one.itemId) } }
    for (const id of was.filter(one => !next.includes(one))) put(free().filter(one => one.tags[0] === tagOf(id)).sort((a, b) => b.count - a.count)[0])
    const servedTags = () => new Set(places.flatMap(place => (place.slot === slot ? next : place.slot.menu ?? [])).map(tagOf))
    while (next.length < room && free().length) put(free().find(one => !servedTags().has(one.tags[0])) ?? free()[0])
    if (!next.length && !Array.isArray(slot.menu)) continue
    if (next.length !== was.length || next.some((id, i) => id !== was[i])) changed = true
    slot.menu = next
  }
  return changed
}

// ─── One after another ─────────────────────────────────────────────────────

/** How much dearer a pile is for having been kept: 陈酿, once the house has somewhere to keep it (a 地契's `aging`). */
export function agingOf(sim, book, pile) {
  const item = (book.catalog ?? []).find(one => one.id === pile.itemId)
  if (item?.keeps !== 'ages' || !(book.deeds ? book.deeds.some(deed => deed.opens.aging && bought(sim, deed.id)) : true)) return 0
  const { every, gain, most } = book.patrons.aging
  return Math.min(most, Math.floor((pile.age || 0) / every) * gain)
}
/** What one piece of a pile brings across the counter, before the place it is sold at and the tip. */
export const pieceWorth = (sim, book, pile, dear = 1) => pile.price * qualityOf(pile.star, book).mult * (pile.traitMult || 1) * tagWorth(sim, book, pile) * dear * (1 + agingOf(sim, book, pile)) * (pile.stale ? book.patrons.fresh.stale : 1)
/**
 * What makes a kind of thing dearer (`mult_tag`: a 招牌, whoever knows it at work) and what guests leave on top (`mult_all`, and
 * part of what someone good with them brings): each so much more by its size, added up and not multiplied, as far as there is
 * sense in it.
 */
export const DEARER = { small: 0.06, medium: 0.12, large: 0.2, most: 0.5 }
export const TIPS = { small: 0.03, medium: 0.06, large: 0.1, host: 0.1, most: 0.35 }
const addedUp = (sources, id, sizes, fits = () => true) => sources.filter(({ effect }) => effect.id === id && fits(effect)).reduce((sum, { effect }) => sum + sizes[effect.size], 0)
export const tagDearer = (bonuses, tags, most = DEARER.most) => 1 + Math.min(most, addedUp(bonuses.sources, 'mult_tag', DEARER, effect => (tags ?? []).includes(effect.tag)))
const BIG_FROM = 4

/**
 * The day's guests served (the stock is sold from in place). `guess`: as it looks beforehand, on a copy of the store.
 * → { earned, steps, soldItems, ticks, patrons: { came, served, missed, turned, byKind, mix }, soldOut, lost }
 * `ticks`, one for each thing that happens at the counter, in order: { kind, item, itemId, star, sale, tip, stale?, also?,
 * big?, count? } or { kind, missed: true }.
 */
export function servePatrons(sim, book, { seedBase = 'sim', guess = false } = {}) {
  const board = guess ? { ...sim, stock: (sim.stock ?? []).map(pile => ({ ...pile })) } : sim
  const bonuses = collectSimBonuses(sim, book)
  const flow = footfallOf(board, book, seedBase, { guess, bonuses })
  const { came, mix } = flow
  const rand = randomFrom(seedOf('sim-serve', seedBase, String(sim.day)))
  const tipping = addedUp(bonuses.sources, 'mult_all', TIPS)
  const places = counters(board, book).map(({ slot }) => ({ menu: new Set(slot.menu ?? []), dear: slot.path === 'fine' ? FINE : 1, tip: Math.min(book.patrons.most?.tips ?? TIPS.most, tipping + (hosted(board, book, slot) ? Math.max(0, handsMult(board, book, slot) - 1) * TIPS.host : 0)) }))
  // What each thing on a 菜单 sells for: the dearest place that has it, and all that makes its kind sell dearer.
  const onSale = new Map()
  for (const place of places) for (const id of place.menu) if (!(onSale.get(id)?.dear >= place.dear)) onSale.set(id, place)
  const dearFor = new Map()
  const tagged = tags => {
    const key = (tags ?? []).join('|')
    if (!dearFor.has(key)) dearFor.set(key, tagDearer(bonuses, tags, book.patrons.most?.dear))
    return dearFor.get(key)
  }
  const priced = new Map()
  const priceOf = pile => {
    if (!priced.has(pile)) priced.set(pile, Math.max(1, Math.round(pieceWorth(sim, book, pile, onSale.get(pile.itemId).dear) * tagged(pile.tags))))
    return priced.get(pile)
  }
  const started = new Map(board.stock.filter(pile => onSale.has(pile.itemId)).map(pile => [pile.itemId, pile.name]))
  const ticks = []
  const sold = new Map()
  let goods = 0, tips = 0, served = 0, missed = 0
  // The dearest there is of what they want; of it, what has been kept longest, and what has gone off last of all.
  const order = (a, b) => b.price - a.price || Number(Boolean(a.stale)) - Number(Boolean(b.stale)) || (b.age || 0) - (a.age || 0) || b.star - a.star
  const pick = wants => board.stock.filter(pile => pile.count > 0 && onSale.has(pile.itemId) && pile.tags?.some(tag => wants.includes(tag))).sort(order)[0] ?? null
  const sell = (pile, kind, { count = 1, mult = 1, ...more } = {}) => {
    const sale = Math.round(priceOf(pile) * mult) * count
    const tip = Math.round(sale * onSale.get(pile.itemId).tip)
    pile.count -= count
    goods += sale
    tips += tip
    const key = `${pile.itemId}*${pile.star}`
    const line = sold.get(key) ?? { name: pile.name, itemId: pile.itemId, star: pile.star, count: 0, sale: 0 }
    line.count += count
    line.sale += sale
    sold.set(key, line)
    ticks.push({ kind: kind.id, item: pile.name, itemId: pile.itemId, star: pile.star, sale, tip, ...(pile.stale ? { stale: true } : {}), ...(count > 1 ? { count } : {}), ...more })
  }
  const shares = sharesOf(sim, book, mix)
  const byKind = Object.fromEntries(shares.map(({ kind }) => [kind.id, { came: 0, served: 0 }]))
  // Who went for want of what they came for: each kind as many as it is short of its plain share of all who would have come.
  if (flow.left) {
    const plain = sharesOf(sim, book, mix, { plain: true }), all = came + flow.left
    const short = plain.map(({ kind, part }) => [kind.id, Math.max(0, part * all - (shares.find(one => one.kind.id === kind.id)?.part ?? 0) * came)])
    const sum = short.reduce((total, [, n]) => total + n, 0) || 1
    let given = 0
    short.sort((a, b) => b[1] - a[1]).forEach(([id, n], i) => {
      const left = i === short.length - 1 ? flow.left - given : Math.min(flow.left - given, Math.round((n / sum) * flow.left))
      given += left
      if (left > 0) byKind[id] = { ...(byKind[id] ?? { came: 0, served: 0 }), left }
    })
  }
  // So many of each kind, about as the day says; in what order is the day's own.
  const line = []
  const bent = shares.map(one => ({ ...one, part: one.part * (guess ? 1 : 0.8 + 0.4 * rand()) }))
  const all = bent.reduce((sum, one) => sum + one.part, 0) || 1
  const due = bent.map(one => ({ kind: one.kind, at: (one.part / all) * came }))
  for (const one of due) for (let i = 0; i < Math.floor(one.at); i++) line.push(one.kind)
  for (const one of [...due].sort((a, b) => (b.at % 1) - (a.at % 1))) if (line.length < came) line.push(one.kind)
  for (let i = line.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1))
    ;[line[i], line[j]] = [line[j], line[i]]
  }
  // 大主顾: now and then one who takes a whole table's worth of the best there is, and pays well for it.
  const whale = !guess && came > 0 && sim.day >= BIG_FROM && rand() < book.patrons.big ? Math.floor(came * (0.3 + 0.5 * rand())) : -1
  line.forEach((kind, i) => {
    if (i === whale) {
      const best = board.stock.filter(pile => pile.count > 0 && !pile.stale && onSale.has(pile.itemId)).sort((a, b) => priceOf(b) - priceOf(a))[0]
      if (best) sell(best, kind, { count: Math.min(best.count, 3 + Math.floor(came / 12)), mult: 1.2, big: true })
    }
    byKind[kind.id].came += 1
    const found = pick(kind.wants)
    if (!found) {
      missed += 1
      ticks.push({ kind: kind.id, missed: true })
      return
    }
    served += 1
    byKind[kind.id].served += 1
    sell(found, kind)
    if (kind.also && rand() < kind.also.chance) {
      const more = pick([kind.also.tag])
      if (more) sell(more, kind, { also: true })
    }
  })
  board.stock = board.stock.filter(pile => pile.count > 0)
  const tea = came * book.patrons.tea
  const soldItems = [...sold.values()].sort((a, b) => b.sale - a.sale)
  const count = soldItems.reduce((sum, one) => sum + one.count, 0)
  const steps = [{ kind: 'goods', label: '卖货', value: goods, count, running: goods }]
  if (tips) steps.push({ kind: 'tips', label: '小费', delta: tips, running: goods + tips })
  if (tea) steps.push({ kind: 'tea', label: '茶水钱', delta: tea, count: came, running: goods + tips + tea })
  return {
    earned: goods + tips + tea, steps, soldItems, ticks,
    patrons: { came, served, missed, ...(flow.demand > came + (flow.left ?? 0) ? { turned: flow.demand - came - (flow.left ?? 0) } : {}), ...(flow.ready !== undefined ? { ready: flow.ready } : {}), ...(flow.left ? { left: flow.left } : {}), byKind, mix: mix.id },
    soldOut: [...started].filter(([id]) => !board.stock.some(pile => pile.itemId === id)).map(([itemId, name]) => ({ itemId, name })),
    lost: served ? missed * Math.round((goods + tips) / count) : 0,
  }
}

// ─── What is left ──────────────────────────────────────────────────────────

/** How many days a dish keeps in this house: the card's, and what a 冰窖 (a `store` place) or someone's way with it adds. */
export function freshDays(sim, book, bonuses = collectSimBonuses(sim, book)) {
  const cold = (sim.slots ?? []).reduce((most, slot) => ((book.slots ?? []).find(def => def.id === slot.id)?.kind === 'store' && slot.unlocked && !(slot.damaged > 0) ? Math.max(most, slot.level || 1) : most), 0)
  // 饰物 that keep things cold (gear.js): the best of those worn by someone at their work.
  const worn = (sim.slots ?? []).flatMap(crewAt).reduce((most, name) => (canWork(sim, book, name) ? Math.max(most, charmLevel(sim, book, name, 'fresh')) : most), 0)
  return book.patrons.fresh.days + cold + (worn ? CHARMS.fresh[worn - 1] : 0) + beastHelp(sim, book, 'fresh') + albumHelp(sim, book, 'fresh') + (bonuses.freshDays ?? 0)
}
/** How a thing keeps: as the card says, or a dish goes off and the rest does not. */
export const keepsOf = (book, itemId) => (book.catalog ?? []).find(item => item.id === itemId)?.keeps ?? 'keeps'

/** A night goes by for what is in the store (in place): it ages, and what has been kept too long goes off. → [{ name, count }] gone off tonight */
export function nightInStore(sim, book) {
  const days = freshDays(sim, book)
  const { every, gain, most } = book.patrons.aging
  // Past where it gains no more a day older is the same: the piles come together again.
  const oldest = gain > 0 ? every * Math.ceil(most / gain - 1e-9) : 0
  const spoiled = new Map()
  const piles = sim.stock
  sim.stock = []
  for (const pile of piles) {
    const keeps = keepsOf(book, pile.itemId)
    const next = { ...pile }
    if (keeps === 'fresh' && !pile.stale) {
      next.age = (pile.age || 0) + 1
      if (next.age >= days) {
        next.stale = true
        delete next.age
        spoiled.set(pile.name, (spoiled.get(pile.name) ?? 0) + pile.count)
      }
    } else if (keeps === 'ages') next.age = Math.min(oldest, (pile.age || 0) + 1)
    addStockItem(sim.stock, next, pile.count)
  }
  return [...spoiled].map(([name, count]) => ({ name, count }))
}
/** What goes off tonight if it is not sold today: how many pieces. */
export const goingOff = (sim, book) => (sim.stock ?? []).reduce((sum, pile) => (keepsOf(book, pile.itemId) === 'fresh' && !pile.stale && (pile.age || 0) + 1 >= freshDays(sim, book) ? sum + pile.count : sum), 0)

// ─── What is over ──────────────────────────────────────────────────────────

/** What a lot sold off to the pedlar fetches of what it would across the counter, where a card says nothing of it. */
export const LOT_SHARE = 0.4
/** What went out of the store today otherwise than to a guest: { day, lot, alms }. */
const movedToday = sim => (sim?.moved?.day === sim?.day ? sim.moved : { day: sim?.day, lot: 0, alms: 0 })
const mostOf = (sim, one) => one.most + Object.entries(one.more).reduce((sum, [id, n]) => (bought(sim, id) ? sum + n : sum), 0)
/** 走货: how many pieces the pedlar still takes today: any number where the card sets none. */
export const lotRoom = (sim, book) => (book.patrons?.lots ? Math.max(0, mostOf(sim, book.patrons.lots) - movedToday(sim).lot) : Infinity)
/** How many he takes in a day. */
export const lotMost = (sim, book) => (book.patrons?.lots ? mostOf(sim, book.patrons.lots) : Infinity)
/** What he gives for piles, all of them. */
export function lotWorth(sim, book, piles) {
  const lots = book.patrons?.lots
  const share = pile => (!lots ? LOT_SHARE : (book.catalog ?? []).find(item => item.id === pile.itemId)?.tier === 'rare' ? lots.dear : lots.share)
  return Math.max(1, Math.round(piles.reduce((sum, pile) => sum + pieceWorth(sim, book, pile) * pile.count * share(pile), 0)))
}
/** 舍饭: how many pieces can still be given away today, 0 where the card has none of it. */
export const almsRoom = (sim, book) => (book.patrons?.alms ? Math.max(0, mostOf(sim, book.patrons.alms) - movedToday(sim).alms) : 0)
export const almsMost = (sim, book) => (book.patrons?.alms ? mostOf(sim, book.patrons.alms) : 0)
/** Whether a pile is something to give away: goods of the house not gone off, of the kinds the card names (any, if none). */
export const almsFit = (book, pile) => Boolean(book.patrons?.alms) && forSale(pile) && !pile.stale && !(book.materials ?? []).some(item => item.id === pile.itemId) && (!book.patrons.alms.tags.length || (pile.tags ?? []).some(tag => book.patrons.alms.tags.includes(tag)))
/** So many pieces gone out today one way or the other (in place). → points of name that brought, for what was given away */
export function noteMoved(sim, book, way, count) {
  const was = movedToday(sim)
  sim.moved = { ...was, [way]: was[way] + count }
  const each = book.patrons?.alms?.each
  return way === 'alms' && each ? Math.floor(sim.moved.alms / each) - Math.floor(was.alms / each) : 0
}
/**
 * So many more guests tomorrow for what was given away today (in place): past the highest 口碑 (tune.js fame.topLevel)
 * what is given away brings guests the day after instead.
 */
export function callTomorrow(sim, n) {
  if (n <= 0) return
  if (sim.callers?.day === sim.day + 1) sim.callers.n += n
  else {
    const today = sim.callers?.day === sim.day ? { day: sim.day, n: sim.callers.n } : null
    sim.callers = { day: sim.day + 1, n, ...(today ? { today } : {}) }
  }
}
/** Whether what goes off tonight is sent to the pedlar at closing by itself: so, unless the keeper said not. */
export const autoLot = (sim, book) => Boolean(book.patrons?.lots) && sim?.keepOver !== true
/**
 * What goes off tonight sent to the pedlar, as far as he still takes any (in place). → { count, cash, items: [{ name, count }] }, or null.
 */
export function lotAtClosing(sim, book) {
  if (!autoLot(sim, book)) return null
  const days = freshDays(sim, book)
  const due = pile => keepsOf(book, pile.itemId) === 'fresh' && !pile.stale && forSale(pile) && (pile.age || 0) + 1 >= days
  let room = lotRoom(sim, book), count = 0, cash = 0
  const items = new Map()
  // The cheapest first: what the pedlar leaves is worth most gone off.
  for (const pile of sim.stock.filter(due).sort((a, b) => pieceWorth(sim, book, a) - pieceWorth(sim, book, b))) {
    const n = Math.min(room, pile.count)
    if (n <= 0) break
    cash += lotWorth(sim, book, [{ ...pile, count: n }])
    pile.count -= n
    room -= n
    count += n
    items.set(pile.name, (items.get(pile.name) ?? 0) + n)
  }
  if (!count) return null
  sim.stock = sim.stock.filter(pile => pile.count > 0)
  noteMoved(sim, book, 'lot', count)
  sim.funds += cash
  return { count, cash, items: [...items].map(([name, n]) => ({ name, count: n })) }
}
/**
 * What there is more of than guests will take: the thing most over, of what does not get dearer for keeping:
 * { itemId, name, count, off (of it going off tonight) }, or null. A dish is over past what a day and a bit asks for, what
 * keeps past two days' worth.
 */
export function spareOf(sim, book, seedBase = 'sim') {
  if (!sim?.stock?.length) return null
  const guests = footfallOf(sim, book, seedBase, { guess: true }).demand
  const asked = {}
  for (const { kind, part } of sharesOf(sim, book, mixForDay(book, sim.day, seedBase), { plain: true })) {
    for (const tag of kind.wants) asked[tag] = (asked[tag] ?? 0) + (part * guests) / kind.wants.length
    if (kind.also) asked[kind.also.tag] = (asked[kind.also.tag] ?? 0) + part * guests * kind.also.chance
  }
  const days = freshDays(sim, book)
  const things = new Map()
  for (const pile of sim.stock) {
    const keeps = keepsOf(book, pile.itemId)
    if (!forSale(pile) || pile.stale || keeps === 'ages' || (book.materials ?? []).some(item => item.id === pile.itemId)) continue
    const tag = (pile.tags ?? []).find(one => asked[one] !== undefined) ?? pile.tags?.[0] ?? ''
    const one = things.get(pile.itemId) ?? { itemId: pile.itemId, name: pile.name, tag, keeps, price: pile.price, count: 0, off: 0 }
    one.count += pile.count
    if (keeps === 'fresh' && (pile.age || 0) + 1 >= days) one.off += pile.count
    things.set(pile.itemId, one)
  }
  // Guests take the dearest of a kind first: what is over is the cheapest of it.
  const over = []
  for (const tag of new Set([...things.values()].map(one => one.tag))) {
    const list = [...things.values()].filter(one => one.tag === tag).sort((a, b) => a.price - b.price)
    const have = list.reduce((sum, one) => sum + one.count, 0)
    let spare = Math.floor(have - (asked[tag] ?? 0) * (list.some(one => one.keeps === 'fresh') ? 1.3 : 2))
    for (const one of list) {
      const n = Math.min(one.count, Math.max(0, spare))
      spare -= n
      if (n >= 3) over.push({ itemId: one.itemId, name: one.name, count: n, off: Math.min(n, one.off) })
    }
  }
  return over.sort((a, b) => b.off - a.off || b.count - a.count)[0] ?? null
}

/** Dates on a board from before there were any, or a damaged one (in place): the 菜单, what is kept, what was on show. */
export function mendPatrons(sim, book) {
  if (!patronsOn(book)) {
    for (const slot of sim.slots) delete slot.menu
    for (const key of ['permit', 'recent', 'moved', 'keepOver', 'callers']) delete sim[key]
    return
  }
  for (const slot of sim.slots) {
    if (slot.showcase?.count > 0 && slot.showcase.itemId) addStockItem(sim.stock, slot.showcase, slot.showcase.count)
    slot.showcase = null
    if (slot.menu !== undefined) {
      if (Array.isArray(slot.menu)) slot.menu = [...new Set(slot.menu.filter(id => typeof id === 'string' && id))].slice(0, 12)
      else delete slot.menu
    }
  }
  for (const pile of sim.stock) {
    if (!(Number.isInteger(pile.age) && pile.age > 0)) delete pile.age
    if (pile.stale !== true) delete pile.stale
  }
  if (!Number.isFinite(sim.permit)) delete sim.permit
  if (sim.moved !== undefined && !(sim.moved && Number.isFinite(sim.moved.day) && Number.isFinite(sim.moved.lot) && Number.isFinite(sim.moved.alms))) delete sim.moved
  if (sim.keepOver !== true) delete sim.keepOver
  if (sim.callers !== undefined && !(sim.callers && Number.isFinite(sim.callers.day) && Number.isFinite(sim.callers.n))) delete sim.callers
  sim.recent = (Array.isArray(sim.recent) ? sim.recent : []).filter(Number.isFinite).slice(-3)
}
