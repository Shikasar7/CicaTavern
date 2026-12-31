// @ts-check
// 识客 (creator-kit/tutorial/04a-模拟经营.md): a card that writes `tastes` has what each guest likes and cannot abide found out, not told:
// by sitting down with them, by what they are served, by good ears at an `intel` post. And `vips`: once a season somebody
// comes in without giving a name, with three things to be seen of them; served what such a one would want, they make it
// worth the house's while. `sim.known`: { name: ['likes', 'shuns'] }, `sim.vips`: { season: id }. Pure: no DOM, no clock.
// Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { postScore } from './crew.js'
import { factionOf } from './factions.js'
import { takeStockItem } from './stock.js'
import { isStuff } from './stuff.js'
import { seasonDays, seasonIndexOf } from './effects.js'

const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const lines = value => (typeof value === 'string' ? value.trim().slice(0, 320) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const tagsOf = raw => [...new Set((Array.isArray(raw) ? raw : []).map(tag => clip(tag, 10)).filter(Boolean))].slice(0, 3)

/** A card's `tastes`: { name: { likes: [tags], shuns: [tags] } }, or null with nobody in it. */
export function cleanTastes(raw) {
  const out = {}
  for (const [who, one] of Object.entries(raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}).slice(0, 80)) {
    const likes = tagsOf(one?.likes), shuns = tagsOf(one?.shuns).filter(tag => !likes.includes(tag))
    if (clip(who) && (likes.length || shuns.length)) out[clip(who)] = { likes, shuns }
  }
  return Object.keys(out).length ? out : null
}
/** A card's `vips`: [{ id, name (what they are called until they say), looks: [three lines], want: { item | tag, star? }, gives: [effects], bulk? (a tag: half of it bought up at half as much again), told, toldLose }]. */
export function cleanVips(raw, known, tags, effects) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).slice(0, 12).map((item, i) => {
    const good = known(clip(item?.want?.item)), tag = clip(item?.want?.tag, 10), star = Math.round(Number(item?.want?.star))
    return {
      id: cleanId(item?.id, `vip-${i + 1}`), name: clip(item?.name, 16), looks: (Array.isArray(item?.looks) ? item.looks : []).map(line => clip(line, 60)).filter(Boolean).slice(0, 3),
      want: good ? { item: good.id } : tags.includes(tag) ? { tag, ...(star >= 2 && star <= 4 ? { star } : {}) } : null,
      gives: effects(item?.gives), ...(tags.includes(clip(item?.bulk, 10)) ? { bulk: clip(item.bulk, 10) } : {}),
      told: lines(item?.told), toldLose: lines(item?.toldLose),
    }
  }).filter(item => item.name && item.looks.length && item.want && !seen.has(item.id) && seen.add(item.id))
}

export const tastesOn = book => Boolean(book?.tastes)
/** What someone likes and cannot abide: as the card says of them, or what their side likes. */
export const tasteOf = (book, who) => book?.tastes?.[who] ?? { likes: factionOf(book, who)?.likes ?? [], shuns: [] }
/** How much of it the house knows; all of it for a card that keeps nothing back. */
export const knowsTaste = (sim, book, who, part) => !tastesOn(book) || Boolean(sim?.known?.[who]?.includes(part))
/** What is there still to find out of someone: ['likes', 'shuns']. */
export const unknownOf = (sim, book, who) => (tastesOn(book) ? ['likes', 'shuns'].filter(part => tasteOf(book, who)[part].length && !knowsTaste(sim, book, who, part)) : [])
export function learnTaste(sim, book, who, part) {
  if (!part || !unknownOf(sim, book, who).includes(part)) return ''
  sim.known = { ...(sim.known ?? {}), [who]: [...(sim.known?.[who] ?? []), part] }
  return part
}
/** What a talk with a guest brings to light (in place): always something the first time, after that now and then. → 'likes' | 'shuns' | '' */
export function heardFrom(sim, book, who, seedBase = 'sim') {
  const left = unknownOf(sim, book, who)
  if (!left.length) return ''
  return !sim.known?.[who]?.length || randomFrom(seedOf('sim-taste', seedBase, String(sim.day), who))() < 0.6 ? learnTaste(sim, book, who, left[0]) : ''
}
/** Good ears behind the counter: one thing of each who comes in is known before they sit down (in place). → [names] */
const EARS = 14
export function overhear(sim, book) {
  if (!tastesOn(book) || postScore(sim, book, 'intel') < EARS) return []
  return (sim.guests ?? []).filter(guest => learnTaste(sim, book, guest.name, unknownOf(sim, book, guest.name)[0])).map(guest => guest.name)
}
/** How a dish goes down with someone: 'liked' | 'shunned' | ''. */
export const goesDown = (book, who, tags) => { const { likes, shuns } = tasteOf(book, who); return (tags ?? []).some(tag => shuns.includes(tag)) ? 'shunned' : (tags ?? []).some(tag => likes.includes(tag)) ? 'liked' : '' }

const seasonAt = (day, book) => seasonIndexOf(day, book)
/** Who comes in today without a name, if it is the day for it and they have not been seen to: the card's, or null. */
export function vipNow(sim, book, seedBase = 'sim') {
  const list = book?.vips ?? [], season = seasonAt(sim.day, book)
  if (!list.length || sim.vips?.[season]) return null
  const rand = randomFrom(seedOf('sim-vip', seedBase, String(season)))
  // The sixth to the eleventh day of the season (of a short one, by its last).
  if (season * seasonDays(book) + Math.min(seasonDays(book) - 1, 5 + Math.floor(rand() * 6)) !== sim.day) return null
  const before = Object.values(sim.vips ?? {}), left = list.filter(item => !before.includes(item.id))
  return left.length ? left[Math.floor(rand() * left.length)] : null
}
export const suits = (vip, pile) => (vip.want.item ? pile.itemId === vip.want.item : (pile.tags ?? []).includes(vip.want.tag) && pile.star >= (vip.want.star ?? 1))
/** Something set before them (in place): once. → { vip, pile, ok } or null */
export function serveVip(sim, book, op, seedBase = 'sim') {
  const vip = vipNow(sim, book, seedBase)
  const pile = vip && !isStuff(book, op.itemId) ? takeStockItem(sim.stock, one => one.itemId === op.itemId && (!op.star || one.star === op.star) && !one.stale, 1) : null
  if (!pile) return null
  sim.vips = { ...(sim.vips ?? {}), [seasonAt(sim.day, book)]: vip.id }
  return { vip, pile, ok: suits(vip, pile) }
}

export function mendTastes(sim, book) {
  const plain = value => value && typeof value === 'object' && !Array.isArray(value)
  if (!tastesOn(book)) delete sim.known
  else if (sim.known !== undefined) sim.known = plain(sim.known) ? Object.fromEntries(Object.entries(sim.known).filter(([, parts]) => Array.isArray(parts))) : {}
  if (!book?.vips?.length || !plain(sim.vipCame)) delete sim.vipCame
  if (!book?.vips?.length || (sim.vips !== undefined && !plain(sim.vips))) delete sim.vips
}
