// What cards' and plugins' frames keep in their localStorage (web/compat.js makeStorage), kept here in the data folder:
// one file per owner (a card's id, `preset:<id>`, `global:<plugin name>`), each written whole to a file of its own and
// renamed over (store.mjs writeJson), one change after another. The reviewer's 第 5 条 on 1328aa4, the design session's
// choice 2026-12-06: in the browser's localStorage all of them shared its quota (about 5 MB, the app's own keys
// included), so one card filling it was seen by every other frame. Here the only limit is each owner's own
// (FRAME_OWNER_CHARS, as the page checks it at the moment of the write), and nothing one owner does is told to another.
// Keys are any string (__proto__, constructor too: the reviewer's 第 11 条 on 9473618): kept in Maps, written as JSON.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

// As web/compat.js FRAME_OWNER_CHARS (a test checks they are the same): one owner's keys and values, as JSON.
export const FRAME_OWNER_CHARS = 500_000
const OWNER_CHARS = 200

/** One owner's keys and values (a Map), measured as the page measures it: the JSON of them as an object. */
export const storageChars = map => JSON.stringify(Object.fromEntries(map)).length
const fileName = owner => `${createHash('sha256').update(owner).digest('hex').slice(0, 40)}.json`
export const usableOwner = owner => typeof owner === 'string' && owner.length > 0 && owner.length <= OWNER_CHARS
/** A stored or sent map (an object from JSON) → a Map of its string values; anything else, an empty one. */
const mapOf = value => new Map(value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).filter(([, one]) => typeof one === 'string') : [])

/**
 * @param read - how a file is read (tests: one that fails as a virus scanner holding it does).
 */
export function createFrameStorage(dir, { read = readFile } = {}) {
  const fileOf = owner => path.join(dir, fileName(owner))
  // Owners whose card, preset or plugin was deleted: a save still on its way does not make their file again (L4).
  const gone = new Set()
  const turns = new Map()
  const inTurn = (owner, job) => {
    const run = (turns.get(owner) ?? Promise.resolve()).catch(() => {}).then(job)
    const settled = run.catch(() => {})
    turns.set(owner, settled)
    settled.then(() => turns.get(owner) === settled && turns.delete(owner))
    return run
  }
  /**
   * An owner's map as kept: none there (ENOENT) is an empty one; anything else (held by a virus scanner, a file that does
   * not parse) is tried again and then an error (503), never taken as empty: a save would write over all it kept (the
   * reviewer's H1 on 153d2cf).
   */
  async function readOwn(owner) {
    for (let tries = 0; ; tries++) {
      let text
      try {
        text = await read(fileOf(owner), 'utf8')
      } catch (error) {
        if (error.code === 'ENOENT') return new Map()
        if (tries >= 4) throw Object.assign(new Error(msg`界面存的内容现在读不了（${error.code ?? error.message}），稍后再试`), { status: 503 })
        await pause(50 * (tries + 1))
        continue
      }
      try {
        const json = JSON.parse(text)
        return json?.owner === owner ? mapOf(json.data) : new Map()
      } catch {
        throw Object.assign(new Error(msg`界面存的内容文件坏了，没有改动它`), { status: 503 })
      }
    }
  }
  async function save(owner, data) {
    await mkdir(dir, { recursive: true })
    await writeJson(fileOf(owner), { owner, data: Object.fromEntries(data) })
  }
  const answer = data => ({ data: Object.fromEntries(data), room: Math.max(0, FRAME_OWNER_CHARS - storageChars(data)) })

  return {
    /** One owner's map as kept → { data, room } (the page reads it when a frame of that owner is made). */
    one: async owner => (usableOwner(owner) ? answer(await inTurn(owner, () => readOwn(owner))) : { data: {}, room: 0 }),
    /**
     * Changes to one owner's map, in order: [{ key, value }], value null to take it out → { room }. Past its own limit:
     * nothing of this call kept, `refused`, and the map as kept (the page, out of step, takes it as its copy).
     */
    change(owner, changes) {
      if (!usableOwner(owner)) return Promise.resolve({ room: 0, refused: true, data: {} })
      // Its owner deleted meanwhile: dropped, nothing written.
      if (gone.has(owner)) return Promise.resolve({ room: 0, gone: true })
      return inTurn(owner, async () => {
        if (gone.has(owner)) return { room: 0, gone: true }
        const before = await readOwn(owner)
        const data = new Map(before)
        for (const { key, value } of Array.isArray(changes) ? changes : []) {
          if (value === null || value === undefined) data.delete(String(key))
          else data.set(String(key), String(value))
        }
        if (storageChars(data) > FRAME_OWNER_CHARS) return { ...answer(before), refused: true }
        await save(owner, data)
        return { room: FRAME_OWNER_CHARS - storageChars(data) }
      })
    },
    /**
     * What a browser kept before (its localStorage, the page's first start since): { [owner]: map }. Each key added where
     * the owner has none of that name here, while its limit allows. → { taken: owners whose keys all came over (or were
     * here already), left: { [owner]: { key: value } } the keys that did not fit (the page keeps them where they were and
     * says so).
     */
    async takeOver(owners) {
      const taken = []
      const left = {}
      for (const [owner, sent] of Object.entries(owners && typeof owners === 'object' ? owners : {})) {
        if (!usableOwner(owner)) continue
        await inTurn(owner, async () => {
          const data = await readOwn(owner)
          const out = new Map()
          for (const [key, value] of mapOf(sent)) {
            if (data.has(key)) continue
            data.set(key, value)
            if (storageChars(data) > FRAME_OWNER_CHARS) {
              data.delete(key)
              out.set(key, value)
            }
          }
          await save(owner, data)
          if (out.size) left[owner] = Object.fromEntries(out)
          else taken.push(owner)
        })
      }
      return { taken, left }
    },
    /** Its owner gone (a card, preset or plugin deleted): its file goes too. */
    forget: owner => {
      if (!usableOwner(owner)) return Promise.resolve()
      gone.add(owner)
      return inTurn(owner, () => rm(fileOf(owner), { force: true }))
    },
    /** An owner key in use again (a global script imported under a name one deleted had): its saves are kept again. */
    again: owner => {
      gone.delete(owner)
    },
  }
}
