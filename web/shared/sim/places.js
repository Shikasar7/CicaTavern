// @ts-check
// 场景 (creator-kit/tutorial/04a-模拟经营.md): a card that writes `scenes` has its venue on more than one picture, to go
// between on the board: each with the places that hang there (`slots[].scene`) and what is gone to from it that is no
// place (`doors`: the wall of notices, the shop, whoever is trading today, the road out). One that comes with a 地契 is
// there once that is bought; until then its places hang on the first picture. Only how the board looks: nothing here
// changes what a day comes to, and nothing of it is kept in a save. Pure, shared by the page and the server: no DOM.
// Runs on old WebViews too: no ??=, no \p{}.

import { cleanSpot, spotsOf } from './look.js'
import { deedCost, deedsBefore, ownsDeed, slotShown } from './deeds.js'

const MAX_SCENES = 5
/** What a door leads to. */
export const DOORS = ['wall', 'shop', 'market', 'road']
const clip = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')
const cleanId = (value, fallback) => String(value ?? '').trim().replace(/[^a-zA-Z0-9_一-龥-]/g, '').slice(0, 24) || fallback
const spotted = raw => ({ ...(cleanSpot(raw?.at) ? { at: cleanSpot(raw.at) } : {}), ...(cleanSpot(raw?.tall) ? { tall: cleanSpot(raw.tall) } : {}) })

/**
 * [{ id, name, deed?, line?, doors?: [{ what, name, at?, tall? }] }], the first open from the start. One alone is as good
 * as none. `line`: said as it opens.
 */
export function cleanScenes(raw, deeds = []) {
  const seen = new Set()
  const out = (Array.isArray(raw) ? raw : []).filter(one => clip(one?.name, 8)).slice(0, MAX_SCENES).map((one, i) => {
    const doors = (Array.isArray(one.doors) ? one.doors : []).filter(door => DOORS.includes(door?.what)).slice(0, DOORS.length)
      .map(door => ({ what: door.what, name: clip(door.name, 12), ...spotted(door) })).filter(door => door.name)
    return {
      id: cleanId(one.id, `scene-${i + 1}`), name: clip(one.name, 8),
      ...(i && deeds.some(deed => deed.id === one.deed) ? { deed: one.deed } : {}),
      ...(clip(one.line, 80) ? { line: clip(one.line, 80) } : {}),
      ...(doors.length ? { doors } : {}),
    }
  }).filter(one => !seen.has(one.id) && seen.add(one.id))
  return out.length > 1 ? out : []
}
/**
 * What a place has of it: { scene?, before?: { at, tall } }, `before` where it hangs on the first picture until its own is
 * open; of one that is always on the first, where while others are put up there.
 */
export function cleanPlace(slot, scenes) {
  if (!scenes.length) return {}
  const at = scenes.findIndex(one => one.id === slot.scene), before = spotted(slot.before)
  return { ...(at > 0 ? { scene: scenes[at].id } : {}), ...(Object.keys(before).length ? { before } : {}) }
}

export const scenesOn = book => (book?.scenes?.length ?? 0) > 1
const deedOf = (book, scene) => (scene.deed ? (book.deeds ?? []).find(one => one.id === scene.deed) : null) ?? null
const opened = (sim, book, scene) => !deedOf(book, scene) || ownsDeed(sim, scene.deed)
/** Every picture as the board has it: [{ scene, open, deed, cost, before: [names of what is bought first] }]. */
export const scenesNow = (sim, book) => (book?.scenes ?? []).map(scene => {
  const deed = opened(sim, book, scene) ? null : deedOf(book, scene)
  return { scene, open: !deed, deed, cost: deed ? deedCost(sim, deed) : 0, before: deed ? deedsBefore(sim, book, deed).map(one => one.name) : [] }
})
/** Whether the first picture still has places of others put up on it. */
export const crowded = (sim, book) => scenesOn(book) && book.slots.some(slot => slot.scene && sceneAt(sim, book, slot.id) !== slot.scene)
/** What a picture's art goes by: its name; '' (the whole venue's, 店景) for the first as long as it stands for more than itself. */
export const artOf = (sim, book, scene) => (scene.id === book.scenes[0].id && crowded(sim, book) ? '' : scene.name)
/** The picture a place hangs on now ('' where the card has but one). */
export function sceneAt(sim, book, slotId) {
  if (!scenesOn(book)) return ''
  const own = book.scenes.find(scene => scene.id === book.slots.find(slot => slot.id === slotId)?.scene)
  return own && opened(sim, book, own) ? own.id : book.scenes[0].id
}
/** The places to be seen on a picture now, by id. */
export const placesAt = (sim, book, sceneId) => book.slots.filter(slot => slotShown(sim, book, slot.id) && sceneAt(sim, book, slot.id) === sceneId).map(slot => slot.id)
/** Where each of them hangs on it: { slotId: [x, y] }. What stands there for good only: `settled`. */
export function spotsAt(sim, book, sceneId, tall = false, { settled = false } = {}) {
  if (!scenesOn(book)) return spotsOf(book, tall)
  const full = crowded(sim, book)
  const here = book.slots.filter(slot => sceneAt(sim, book, slot.id) === sceneId).map(slot => {
    if (slot.scene === sceneId) return slot
    if (!slot.scene) return full && slot.before ? { ...slot, ...slot.before } : slot
    return settled ? null : { id: slot.id, ...(slot.before ?? {}) }
  }).filter(Boolean)
  return spotsOf({ archetype: book.archetype, slots: here }, tall)
}
