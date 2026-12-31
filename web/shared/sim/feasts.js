// @ts-check
// 四季的席面 (creator-kit/tutorial/04a-模拟经营.md): a card that writes `feasts` has a table to lay on a day of each season: what is to
// be on it is made known as the season begins, and put by piece by piece, where it keeps. On its day all of it there is a
// feast to remember, most of it a good evening, less of it nothing lost. `sim.feasts`: { [id]: { laid: [{ itemId, name, star, count }
// or null, one for each of its dishes], came? } }. Pure, shared by the page and the server: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { takeMany } from './stock.js'
import { isStuff } from './stuff.js'
import { seasonIndexOf } from './effects.js'

export const DISHES = 5
const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}

/**
 * A card's `feasts`: [{ id, name, day, note?, menu: [{ item | tag | any: true, count, star? }] (two to five), gives: [effects] (all of it
 * there), some?: [effects] (one short) }]. `known(ref)` → one of the goods; `effects(raw)` cleans what it gives.
 */
export function cleanFeasts(raw, known, tags, effects) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).slice(0, 12).map((item, i) => ({
    id: cleanId(item?.id, `feast-${i + 1}`), name: clip(item?.name, 12), day: whole(item?.day, 1, 999, 0), ...(clip(item?.note, 120) ? { note: clip(item.note, 120) } : {}),
    menu: (Array.isArray(item?.menu) ? item.menu : []).map(dish => {
      const good = known(clip(dish?.item)), tag = clip(dish?.tag, 10)
      const what = good ? { item: good.id } : tags.includes(tag) ? { tag } : dish?.any === true ? { any: true } : null
      return what && { ...what, count: whole(dish.count, 1, 30, 1), ...(whole(dish.star, 2, 4, 0) ? { star: whole(dish.star, 2, 4, 2) } : {}) }
    }).filter(Boolean).slice(0, DISHES),
    gives: effects(item?.gives), some: effects(item?.some),
  })).filter(item => item.name && item.day && item.menu.length > 1 && !seen.has(item.id) && seen.add(item.id)).sort((a, b) => a.day - b.day)
}

export const feastsOn = book => Boolean(book?.feasts?.length)
/** The one to lay for now: made known from the first day of its stretch of so many days, until its day is over. → { feast, left (days, today among them) }, or null */
export function feastNow(sim, book) {
  const feast = (book?.feasts ?? []).find(item => item.day >= sim.day && seasonIndexOf(item.day, book) <= seasonIndexOf(sim.day, book) && !sim.feasts?.[item.id]?.came)
  return feast ? { feast, left: feast.day - sim.day + 1 } : null
}
/** Its dishes as they stand: [{ dish, laid: {…}|null }]. */
export const laidOn = (sim, feast) => feast.menu.map((dish, i) => ({ dish, laid: sim.feasts?.[feast.id]?.laid?.[i] ?? null }))
/** Whether a pile will do for a dish. */
export const fitsDish = (book, dish, pile) => !pile.stale && !isStuff(book, pile.itemId) && pile.star >= (dish.star ?? 1) && (dish.any || (dish.item ? pile.itemId === dish.item : (pile.tags ?? []).includes(dish.tag)))
/** The things in the store there are enough of for a dish: [{ itemId, name, count, price }], the cheapest first. */
export function dishChoices(sim, book, dish) {
  const found = new Map()
  for (const pile of sim.stock ?? []) if (fitsDish(book, dish, pile)) {
    const one = found.get(pile.itemId) ?? { itemId: pile.itemId, name: pile.name, count: 0, price: pile.price }
    one.count += pile.count
    found.set(pile.itemId, one)
  }
  return [...found.values()].filter(one => one.count >= dish.count).sort((a, b) => a.price - b.price)
}
/** A dish put by for the one coming (in place): it is the table's from then on. → { feast, name, count, full } or null */
export function layDish(sim, book, op) {
  const now = feastNow(sim, book), dish = now?.feast.menu[op.dish]
  if (!dish || now.feast.id !== op.id || laidOn(sim, now.feast)[op.dish].laid) return null
  // The plainest that will do goes first; the store keeps the best.
  const piles = takeMany(sim.stock, pile => pile.itemId === op.itemId && fitsDish(book, dish, pile), dish.count)
  if (!piles) return null
  const laid = laidOn(sim, now.feast).map(one => one.laid)
  laid[op.dish] = { itemId: op.itemId, name: piles[0].name, count: dish.count, star: Math.round(piles.reduce((sum, pile) => sum + pile.star * pile.count, 0) / dish.count) }
  sim.feasts = { ...(sim.feasts ?? {}), [now.feast.id]: { laid } }
  return { feast: now.feast, name: piles[0].name, count: dish.count, full: laid.every(Boolean) }
}
/** Its day is over (in place): 'all' | 'most' | 'none'. → { feast, came, names } or null with none today */
export function holdFeast(sim, book) {
  const now = feastNow(sim, book)
  if (!now || now.feast.day !== sim.day) return null
  const laid = laidOn(sim, now.feast).map(one => one.laid), there = laid.filter(Boolean).length
  const came = there === laid.length ? 'all' : there >= laid.length - 1 ? 'most' : 'none'
  sim.feasts = { ...(sim.feasts ?? {}), [now.feast.id]: { laid, came } }
  return { feast: now.feast, came, names: laid.filter(Boolean).map(one => one.name) }
}
/** On the day of one that is all but laid or better more people come, by this much. */
export const feastCrowd = (sim, book) => {
  const now = feastsOn(book) ? feastNow(sim, book) : null
  return now?.left === 1 && laidOn(sim, now.feast).filter(one => one.laid).length >= now.feast.menu.length - 1 ? 1.3 : 1
}

export function mendFeasts(sim, book) {
  if (!feastsOn(book)) {
    delete sim.feasts
    return
  }
  if (sim.feasts === undefined) return
  const all = sim.feasts && typeof sim.feasts === 'object' ? sim.feasts : {}
  sim.feasts = Object.fromEntries(book.feasts.filter(feast => Array.isArray(all[feast.id]?.laid)).map(feast => {
    const { laid, came } = all[feast.id]
    return [feast.id, { laid: feast.menu.map((_, i) => (laid[i]?.itemId && Number.isFinite(laid[i].count) ? laid[i] : null)), ...(['all', 'most', 'none'].includes(came) ? { came } : {}) }]
  }))
}
