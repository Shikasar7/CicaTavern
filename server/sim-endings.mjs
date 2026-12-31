// @ts-check
// 模拟经营的结局图鉴 (docs/2026-12-15_模拟经营重设计 第 6.3 节): the endings a card's venue has come to, on this device.
// Kept beside the card (cards/<id>/sim-endings.json) like the plots' (plot-endings.mjs), so it goes over from one story
// to the next, into a backup and to another device, and is no part of a card exported to someone else.
import path from 'node:path'
import { readJsonFile, writeJson } from './store.mjs'

const ID = /^[\w-]{1,64}$/
const fileOf = (store, cardId) => path.join(store.dirs.cards, cardId, 'sim-endings.json')

/** { [ending id]: { at, name, kind } } for a card, the first time each was reached ({} when none was). */
export async function readSimEndings(store, cardId) {
  if (!ID.test(String(cardId))) return {}
  const value = await readJsonFile(fileOf(store, cardId), null).catch(() => null)
  return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
}

const queues = new Map()

/** Which of these the 图鉴 does not have yet, nothing written: asked before the chat is saved, noted after it. → ids */
export async function newSimEndings(store, cardId, endings) {
  const list = endings.filter(ending => ending?.id)
  if (!ID.test(String(cardId)) || !list.length) return []
  await queues.get(cardId)
  const seen = await readSimEndings(store, cardId)
  return list.filter(ending => !Object.hasOwn(seen, ending.id)).map(ending => ending.id)
}

/** Endings reached ({ id, name, kind }); the first time of each stays. → the ids that were new. */
export function noteSimEndings(store, cardId, endings) {
  const list = endings.filter(ending => ending?.id)
  if (!ID.test(String(cardId)) || !list.length) return Promise.resolve([])
  const run = (queues.get(cardId) ?? Promise.resolve()).then(async () => {
    const seen = await readSimEndings(store, cardId)
    const fresh = list.filter(ending => !Object.hasOwn(seen, ending.id))
    if (!fresh.length) return []
    for (const { id, name, kind } of fresh) seen[id] = { at: new Date().toISOString(), name, kind }
    await writeJson(fileOf(store, cardId), seen)
    return fresh.map(ending => ending.id)
  })
  queues.set(cardId, run.catch(() => {}))
  return run
}
