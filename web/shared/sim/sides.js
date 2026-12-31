// @ts-check
// 阵营的好处和为难 (docs/2026-12-15_模拟经营重设计 第 14 节). A side a card writes may give the venue one thing while it
// is friendly and another while it is sworn, and make trouble while it is hostile: one of the few below, each the same
// size everywhere. One at the bottom comes for a reckoning (`feud`, an event of the rules'), and a hostile one can be
// made up to (op `amends`). Nothing is stored: what is on follows from 声望. Pure, shared by the page and the server.
import { changeRep, factionById, factionTiersOf, neutralRank, repOf, repTierOf } from './factions.js'

/** What a side can do for the venue, or to it: [friendly, sworn, hostile]. The slot kinds it may name one of, if any. */
export const GIVES = {
  takings: { amounts: [0.15, 0.25, -0.1], kinds: ['service'] },
  quality: { amounts: [0.1, 0.2, -0.1], kinds: ['craft', 'grow'] },
  costs: { amounts: [-0.15, -0.25, 0.2] },
  tax: { amounts: [-0.1, -0.2, 0.15] },
  reward: { amounts: [0.15, 0.3, -0.25] },
  train: { amounts: [1, 1, -1] },
  trouble: { amounts: [-0.2, -0.35, 0.3] },
  fame: { amounts: [1, 2, -1] },
  warm: { amounts: [0.3, 0.5, -0.3] },
  token: { amounts: [14, 7, 0] },
}
export const STANDS = ['friend', 'sworn', 'hostile']

/** 'takings:hall' or 'costs', or '' for what is none of them; a place's id goes only where one means something. */
export function cleanGive(raw, slots = []) {
  const [id, at = ''] = String(raw ?? '').trim().split(':').map(part => part.trim())
  if (!GIVES[id]) return ''
  const place = at ? slots.find(slot => (slot.id === at || slot.name === at) && GIVES[id].kinds?.includes(slot.kind)) : null
  return place ? `${id}:${place.id}` : id
}
/** What a side's line says: { id, slotId, stand, amount }, or null. */
export function giveOf(faction, stand) {
  const [id, slotId = ''] = String(faction?.[stand] ?? '').split(':')
  return GIVES[id] ? { id, slotId, stand, amount: GIVES[id].amounts[STANDS.indexOf(stand)] } : null
}
/** The rank a sworn side is at: two over where nothing is said, or the highest there is. */
export const swornRank = book => Math.min(factionTiersOf(book).length - 1, neutralRank(book) + 2)
/** How a side stands to the venue: 'sworn', 'friend', '' or 'hostile'. */
export function standOf(sim, book, id) {
  const rank = repTierOf(repOf(sim, book, id), book).rank
  const off = rank - neutralRank(book)
  return off > 0 && rank >= swornRank(book) ? 'sworn' : off === 1 ? 'friend' : off < 0 ? 'hostile' : ''
}
/** Everything the sides do now: a sworn one still does what a friendly one does. → [{ faction, id, slotId, stand, amount }] */
export function givesNow(sim, book) {
  return (book?.factions ?? []).flatMap(faction => {
    if (!STANDS.some(stand => faction[stand])) return []
    const stand = standOf(sim, book, faction.id)
    return (stand === 'sworn' ? ['friend', 'sworn'] : stand ? [stand] : []).map(one => giveOf(faction, one)).filter(Boolean).map(give => ({ faction: faction.id, ...give }))
  })
}
/** What they come to for one thing, at a place or everywhere. */
export const givesSum = (sim, book, id, slotId = '') => givesNow(sim, book)
  .filter(give => give.id === id && (!give.slotId || give.slotId === slotId))
  .reduce((sum, give) => sum + give.amount, 0)
/** 招贤帖 the sides send on a day: one every so many days from each that does. → [faction ids] */
export const tokensFrom = (sim, book, day) => givesNow(sim, book).filter(give => give.id === 'token' && give.amount && day % give.amount === 0).map(give => give.faction)

/** 赔礼: what it takes, how far it goes, and how long until the next for the same side. */
export const AMENDS = { rep: 8, days: 7, share: 0.15 }
/** Whether a side can be made up to today: hostile, not at the very bottom (that is settled face to face). */
export function canAmend(sim, book, id, day = sim?.day ?? 1) {
  const faction = factionById(book, id)
  if (!faction) return false
  const rank = repTierOf(repOf(sim, book, faction.id), book).rank
  return rank > 0 && rank < neutralRank(book) && day - (sim?.amends?.[faction.id] ?? -99) >= AMENDS.days
}
/** Makes up to a side (in place); its rivals and allies have heard nothing of it. */
export function makeAmends(sim, book, id) {
  const faction = factionById(book, id)
  sim.amends = { ...(sim.amends ?? {}), [faction.id]: sim.day }
  return changeRep(sim, { ...book, factions: book.factions.map(side => (side.id === faction.id ? { ...side, allies: [], rivals: [] } : side)) }, faction.id, AMENDS.rep)
}

export const feudId = id => `feud-${id}`
/** 寻仇: for each side whose card line says how (`feud`), the event of its people at the door, while it is at the bottom. */
export function feudEvents(book) {
  const lowest = factionTiersOf(book)[0]?.name
  if (!lowest || neutralRank(book) < 1) return []
  return (book?.factions ?? []).filter(faction => faction.feud).map(faction => ({
    id: feudId(faction.id),
    builtin: 'feud',
    side: faction.name,
    title: `${faction.name}的人找上门来`,
    kind: 'crisis',
    text: faction.feud,
    weight: 5,
    when: { rep: { [faction.id]: `<=${lowest}` }, cooldown: 8 },
    options: [
      { label: '动手，把人请出去', risk: 'gamble', check: { stat: 'arms', by: 'staff', dc: 'hard' }, win: [{ id: 'fame', size: 'medium' }], lose: [{ id: 'damage', size: 'small' }, { id: 'rest', size: 'small' }] },
      { label: '备一份厚礼，当面赔罪', risk: 'safe', cost: { money: 'medium' }, win: [{ id: 'rep', size: 'medium', faction: faction.id }] },
      { label: '请出来坐下说和', risk: 'risky', check: { stat: 'host', by: 'player', dc: 'hard' }, win: [{ id: 'rep', size: 'large', faction: faction.id }], lose: [{ id: 'fame', size: 'small', minus: true }] },
      ...(faction.foe ? [{ label: '我来，到门外去打', risk: 'gamble', check: { stat: 'arms', by: 'player', dc: 'hard' }, fight: [{ name: faction.foe, count: 2, tier: 'normal', power: '稍强' }], win: [{ id: 'fame', size: 'large' }, { id: 'rep', size: 'small', faction: faction.id }], lose: [{ id: 'damage', size: 'small' }, { id: 'fame', size: 'small', minus: true }] }] : []),
    ],
    ignore: [{ id: 'damage', size: 'small' }, { id: 'fame', size: 'small', minus: true }],
  }))
}
