// @ts-check
// 铁匠炉 (creator-kit/tutorial/04a-模拟经营.md): a place of the `forge` kind makes 装备 (gear.js) out of 材料 (stuff.js) by a 图纸
// (`blueprints`) the house has come by, and makes what it has better still (强化, +1 to +3). One piece at a time, so many
// days over it. The place keeps its own work (`slot.work`), so nothing that is made by the batch ever minds it.
// Pure, shared by the page and the server: no DOM, no clock. Runs on old WebViews too: no ??=, no \p{}.
import { randomFrom, seedOf } from '../game/dice.js'
import { canWork, crewAt, statOf } from './crew.js'
import { gainGear, gearById, ownsGear } from './gear.js'
import { albumHelp } from './ledger.js'
import { cleanNeeds, hasAll, needsNow, takeAll } from './stuff.js'

/** How far a forge is built up, and how far a piece can be made better. */
export const FORGE_TOP = 3
export const TEMPER_TOP = 3
const MAX_PRINTS = 40
const clip = (value, max = 24) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const whole = (value, least, most, fallback) => {
  const n = Math.round(Number(value))
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) ? Math.max(least, Math.min(most, n)) : fallback
}

/** A card's `blueprints`: [{ id, gear, needs: [{ item, count }], cost, days, start? (known from the first day) }]; one for a thing the card has not is left out. */
export function cleanBlueprints(raw, gear, known) {
  const seen = new Set()
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_PRINTS).map((item, i) => ({
    id: cleanId(item?.id, `print-${i + 1}`), gear: clip(item?.gear), needs: cleanNeeds(item?.needs, known), cost: whole(item?.cost, 0, 100000, 100), days: whole(item?.days, 1, 14, 2),
    ...(item?.start === true ? { start: true } : {}),
  })).filter(one => gear.some(thing => thing.id === one.gear && thing.slot !== 'keep') && !seen.has(one.id) && seen.add(one.id))
}
/** What 强化 takes, step by step: three of { needs, cost } (the cost times the piece's 品), or null. */
export function cleanTemper(raw, known) {
  const list = (Array.isArray(raw) ? raw : []).slice(0, TEMPER_TOP).map(one => ({ needs: cleanNeeds(one?.needs, known), cost: whole(one?.cost, 0, 100000, 100) }))
  return list.length ? list : null
}

export const forgeOn = book => Boolean(book?.blueprints?.length) && (book.slots ?? []).some(slot => slot.kind === 'forge')
/** How far a place of a kind can be built up. */
export const topOf = def => (def?.kind === 'forge' ? FORGE_TOP : def?.kind === 'pen' ? 3 : 5)
export const forgeOf = (sim, book) => (sim?.slots ?? []).find(slot => slot.unlocked && (book?.slots ?? []).find(def => def.id === slot.id)?.kind === 'forge') ?? null
export const printById = (book, id) => (book?.blueprints ?? []).find(one => one.id === id) ?? null
export const knowsPrint = (sim, one) => Boolean(one) && (one.start || (sim?.blueprints ?? []).includes(one.id))
/** A 图纸 comes to the house (in place). → whether it is new there */
export function gainPrint(sim, book, id) {
  const one = printById(book, id)
  if (!one || knowsPrint(sim, one)) return false
  sim.blueprints = [...(sim.blueprints ?? []), id]
  return true
}

const tender = (sim, book, slot) => crewAt(slot).filter(name => canWork(sim, book, name)).sort((a, b) => statOf(sim, book, b, 'craft') - statOf(sim, book, a, 'craft'))[0] ?? ''
/** How likely a piece comes out a step better than it might: by who is at the fire and how good the fire is. */
export const fineChance = (sim, book, slot, who = tender(sim, book, slot)) => Math.max(0, Math.min(0.6, 0.05 + 0.1 * ((slot?.level || 1) - 1) + (who ? (statOf(sim, book, who, 'craft') - 10) * 0.02 : 0)))

/** What a piece takes of this house: one less of each thing there is more than one of, once it has the knack (ledger.js 名录). */
const needsOf = (sim, book, print) => { const less = albumHelp(sim, book, 'thrift'); return less ? print.needs.map(one => ({ ...one, count: Math.max(1, one.count - less) })) : print.needs }
/** Every 图纸 the house knows as the forge has it now: [{ print, item, needs, own, stalled }]; `stalled`: 'busy' | 'stuff' | 'funds' | 'hands' | ''. */
export function printsNow(sim, book) {
  const slot = forgeOf(sim, book)
  return (book?.blueprints ?? []).filter(one => knowsPrint(sim, one)).map(print => {
    const own = ownsGear(sim, print.gear) || slot?.work?.gear === print.gear
    return {
      print, item: gearById(book, print.gear), needs: needsNow(sim, book, needsOf(sim, book, print)), own,
      stalled: own ? '' : !slot || slot.work || slot.damaged > 0 ? 'busy' : !hasAll(sim, needsOf(sim, book, print)) ? 'stuff' : sim.funds < print.cost ? 'funds' : !tender(sim, book, slot) && sim.ap < 1 ? 'hands' : '',
    }
  })
}
/** Puts a piece on the fire (in place). → { print, item, days, alone } or null */
export function startForge(sim, book, slotId, id) {
  const slot = forgeOf(sim, book)
  const found = slot && (!slotId || slot.id === slotId) ? printsNow(sim, book).find(one => one.print.id === id) : null
  if (!found || found.own || found.stalled) return null
  const { print, item } = found
  const alone = !tender(sim, book, slot)
  takeAll(sim, needsOf(sim, book, print))
  sim.funds -= print.cost
  if (alone) sim.ap -= 1
  slot.work = { gear: print.gear, left: print.days, days: print.days }
  return { print, item, days: print.days, alone }
}
/** A night goes by over the fire (in place). → the thing that is done, or null */
export function nightAtForge(sim, book, seedBase = 'sim') {
  const slot = forgeOf(sim, book)
  if (!slot?.work || !(slot.work.left > 0)) return null
  if (slot.damaged > 0) return null
  const left = slot.work.left - 1
  const fine = !left && randomFrom(seedOf('sim-forge', seedBase, String(sim.day), slot.work.gear))() < fineChance(sim, book, slot)
  slot.work = { ...slot.work, left, ...(fine ? { fine: true } : {}) }
  return left ? null : gearById(book, slot.work.gear)
}
/** Takes what is done off the fire (in place). One the house has come by meanwhile is worth what making it cost. → { item, fine, slotId, paid? } or null */
export function takeForged(sim, book, slotId = '') {
  const slot = forgeOf(sim, book)
  if (!slot?.work || slot.work.left > 0 || (slotId && slot.id !== slotId)) return null
  const { gear, fine } = slot.work
  delete slot.work
  if (!gainGear(sim, book, gear)) {
    const paid = (book.blueprints ?? []).find(one => one.gear === gear)?.cost ?? 0
    sim.funds += paid
    return { item: gearById(book, gear), fine: false, slotId: slot.id, paid }
  }
  if (fine) sim.gear = { ...sim.gear, plus: { ...(sim.gear.plus ?? {}), [gear]: 1 } }
  return { item: gearById(book, gear), fine: Boolean(fine), slotId: slot.id }
}

/** How much better than it was made a thing is: 0 to 3. */
export const plusOf = (sim, id) => sim?.gear?.plus?.[id] ?? 0
/** What the next 强化 of a thing takes: { item, to, needs, cost, stalled }, or null when there is none (no forge, not a 家伙, or as good as this forge makes it). */
export function temperNow(sim, book, id) {
  const slot = forgeOf(sim, book), item = gearById(book, id), was = plusOf(sim, id)
  const step = book?.temper?.[was]
  if (!slot || !step || item?.slot !== 'tool' || !ownsGear(sim, id)) return null
  const cost = step.cost * item.grade
  const stalled = was >= (slot.level || 1) ? 'level' : slot.damaged > 0 ? 'busy' : !hasAll(sim, step.needs) ? 'stuff' : sim.funds < cost ? 'funds' : ''
  return { item, to: was + 1, needs: needsNow(sim, book, step.needs), cost, stalled }
}
export function temper(sim, book, id) {
  const now = temperNow(sim, book, id)
  if (!now || now.stalled) return null
  takeAll(sim, now.needs)
  sim.funds -= now.cost
  sim.gear = { ...sim.gear, plus: { ...(sim.gear.plus ?? {}), [id]: now.to } }
  return now
}

/** What a level of a place takes beside money (`stuff` on the place: { item, from, count }): [{ item, count }]. */
export const levelNeeds = (def, level) => (def?.stuff && level >= def.stuff.from ? [{ item: def.stuff.item, count: def.stuff.count * (level - def.stuff.from + 1) }] : [])

/** The forge of a board put right (in place). */
export function mendForge(sim, book) {
  if (!forgeOn(book)) {
    delete sim.blueprints
    for (const slot of sim.slots ?? []) delete slot.work
    return
  }
  if (sim.blueprints !== undefined) sim.blueprints = (Array.isArray(sim.blueprints) ? sim.blueprints : []).filter(id => printById(book, id))
  for (const slot of sim.slots ?? []) {
    if (!slot.work) continue
    const { gear, left, days } = slot.work
    if (!gearById(book, gear) || !Number.isInteger(left) || left < 0 || !Number.isInteger(days)) delete slot.work
  }
}
/** A thing as it is now: with what 强化 has added to its numbers, and to its name. */
export function asMade(sim, item) {
  const plus = item ? plusOf(sim, item.id) : 0
  return plus ? { ...item, name: `${item.name} +${plus}`, plain: item.name, stats: { ...item.stats, [item.stat[0]]: (item.stats[item.stat[0]] ?? 0) + plus } } : item
}
