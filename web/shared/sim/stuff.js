// @ts-check
// 材料 (creator-kit/tutorial/04a-模拟经营.md): what a card's `materials` are: brought back from a 悬赏 or a day on the road, for
// the forge, for a beast of the house, for what a dish of the dearest sort wants beside its crop. They are kept in the store
// with the goods (stock.js), only no guest buys them, no 菜单 has them and they never go off. Pure: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { addStockItem, countOf, takeMany } from './stock.js'

const MAX_STUFF = 24
/** The tag the store keeps what is not for sale under (house.js forSale). */
const KEPT = '杂货' // i18n-ignore: a tag the stock keeps
const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}

/** A card's `materials`: [{ id, name, rank (1 to 5: how hard to come by), spice? (goes into a pot: two of it do for a batch what the keeper's own hand does), note? }]; also what its `catalog` has of `kind: 'material'`. `taken`: the goods' ids and names. */
export function cleanMaterials(raw, taken = []) {
  const seen = new Set(taken)
  return (Array.isArray(raw) ? raw : []).filter(item => item && typeof item === 'object' && clip(item.name)).slice(0, MAX_STUFF)
    .map((item, i) => ({ id: cleanId(item.id, `stuff-${i + 1}`), name: clip(item.name), rank: whole(item.rank, 1, 5, 1), ...(item.spice === true ? { spice: true } : {}), ...(clip(item.note, 60) ? { note: clip(item.note, 60) } : {}) }))
    .filter(item => !seen.has(item.id) && !seen.has(item.name) && seen.add(item.id) && seen.add(item.name))
}

/** A material by its id or its name, or null. */
export const stuffOf = (book, ref) => (book?.materials ?? []).find(item => item.id === ref || item.name === ref) ?? null
/** 加料: so many of one that is a `spice` see to a batch. */
export const SPICE = 2
export const spicesAt = (sim, book) => (book?.materials ?? []).filter(item => item.spice).map(item => ({ item, have: countOf(sim?.stock, pile => pile.itemId === item.id) })).filter(one => one.have >= SPICE)
export const isStuff = (book, itemId) => Boolean(stuffOf(book, itemId))
/** Anything that can be in the store, a material or one of the goods. */
export const thingOf = (book, ref) => stuffOf(book, ref) ?? (book?.catalog ?? []).find(item => item.id === ref || item.name === ref) ?? null
/** The pile a material is kept as. */
export const pileOf = item => ({ itemId: item.id, name: item.name, star: 1, price: 5, tags: [KEPT] })
/** So many of a thing into the store (in place): a material as it is, one of the goods as a plain one. → whether there is such a thing */
export function putAway(sim, book, ref, count = 1, star = 2) {
  const stuff = stuffOf(book, ref), item = stuff ?? thingOf(book, ref)
  if (!item) return false
  addStockItem(sim.stock, stuff ? pileOf(stuff) : { itemId: item.id, name: item.name, star, price: item.price, tags: item.tags }, count)
  return true
}

/** What something takes, as a card writes it: [{ item, count }], each a material or one of the goods. `known(ref)` → the thing or null. */
export function cleanNeeds(raw, known, most = 4) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).map(one => ({ item: known(clip(one?.item))?.id ?? '', count: whole(one?.count, 1, 20, 1) })).filter(one => one.item && !seen.has(one.item) && seen.add(one.item)).slice(0, most)
}
const fresh = id => pile => pile.itemId === id && !pile.stale
/** How a list of needs stands: [{ item, name, count, have }]. */
export const needsNow = (sim, book, needs) => (needs ?? []).map(one => ({ ...one, name: thingOf(book, one.item)?.name ?? one.item, have: countOf(sim?.stock, fresh(one.item)) }))
export const hasAll = (sim, needs) => (needs ?? []).every(one => countOf(sim?.stock, fresh(one.item)) >= one.count)
/** Takes it all out of the store (in place), or nothing of it. → whether it was there */
export function takeAll(sim, needs) {
  if (!hasAll(sim, needs)) return false
  for (const one of needs ?? []) takeMany(sim.stock, fresh(one.item), one.count)
  return true
}
