// @ts-check
// What cards' and plugins' frames keep in their localStorage (web/compat.js makeStorage), kept here in the data folder:
// one file per owner (a card's id, `preset:<id>`, `global:<plugin name>`), each written whole to a file of its own and
// renamed over (store.mjs writeJson), one change after another. The reviewer's 第 5 条 on 1328aa4, the design session's
// choice 2026-12-06: in the browser's localStorage all of them shared its quota (about 5 MB, the app's own keys
// included), so one card filling it was seen by every other frame. Here the only limit is each owner's own
// (FRAME_OWNER_CHARS, as the page checks it at the moment of the write), and nothing one owner does is told to another.
// Keys are any string (__proto__, constructor too: the reviewer's 第 11 条 on 9473618): kept in Maps, written as JSON.
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, utimes } from 'node:fs/promises'
import path from 'node:path'
import { writeJson } from './store.mjs'
import { checkedStorage, operate, touched, usage } from './plugin-storage.mjs'
import { msg } from './i18n.mjs'

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

// As web/compat.js FRAME_OWNER_CHARS (a test checks they are the same): one owner's keys and values, as JSON.
export const FRAME_OWNER_CHARS = 500_000
const OWNER_CHARS = 200

/** One owner's keys and values (a Map), measured as the page measures it: the JSON of them as an object. */
export const storageChars = map => JSON.stringify(Object.fromEntries(map)).length
export const frameStorageName = owner => `${createHash('sha256').update(owner).digest('hex').slice(0, 40)}.json`
export const usableOwner = owner => typeof owner === 'string' && owner.length > 0 && owner.length <= OWNER_CHARS
/** A stored or sent map (an object from JSON) → a Map of its string values; anything else, an empty one. */
const mapOf = value => new Map(value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value).filter(([, one]) => typeof one === 'string') : [])

/**
 * @param read - how a file is read (tests: one that fails as a virus scanner holding it does).
 */
export function createFrameStorage(dir, { read = readFile, write = writeJson } = {}) {
  const fileOf = owner => path.join(dir, frameStorageName(owner))
  // Separate namespace: neither ordinary owner reads nor older clients rewriting localStorage
  // can load or erase batch data. Backups include both files.
  const batchFile = owner => path.join(dir, 'batch-' + frameStorageName(owner))
  // A damaged batch file kept aside by `clear` (below): batch-<sha40>.json.damaged-<time>, beside it. Not a name the
  // backup or the sync takes (both want one that ends in .json); gone with its plugin (forget).
  const asideOf = owner => `${path.basename(batchFile(owner))}.damaged-`
  /**
   * A file's text; none there (ENOENT) is undefined. Held for a moment (EBUSY, EPERM: a virus scanner on Windows) it is
   * read again, four more times, before the error is thrown.
   */
  async function readText(file) {
    for (let tries = 0; ; tries++) {
      try {
        return await read(file, 'utf8')
      } catch (error) {
        if (error.code === 'ENOENT') return undefined
        if (tries >= 4) throw error
        await pause(50 * (tries + 1))
      }
    }
  }
  /**
   * A plugin's batches as kept (undefined: none yet). Damaged only when the file still cannot be read after the tries
   * of readText, or what it holds is not batches: then an error (503, `damaged`), the file left as it is.
   */
  async function readBatch(owner) {
    if (!owner.startsWith('plugin:')) return undefined
    try {
      const text = await readText(batchFile(owner))
      if (text === undefined) return undefined
      const saved = JSON.parse(text)
      if (saved.owner !== owner || !saved.batch) throw new Error()
      return checkedStorage(saved.batch)
    } catch {
      throw Object.assign(new Error(msg`插件的分批数据文件坏了，没有改动它。可以在插件的「数据与容量」里清空分批数据（坏文件会改名留在原处）`), { status: 503, storageCode: 'damaged', damaged: true })
    }
  }
  /** Batches with `at` for every chat they have rows of: one of an app before 4.0.1, as old as its file. */
  async function withTimes(owner, batch) {
    const at = Object.fromEntries(Object.entries(batch.at ?? {}).filter(([, times]) => Array.isArray(times) && times.length === 2 && times.every(Number.isFinite)))
    const missing = new Set(batch.rows.map(([chat]) => chat).concat(batch.expanded ? ['*'] : []).filter(chat => !at[chat]))
    if (missing.size) {
      const { mtimeMs } = await stat(batchFile(owner))
      for (const chat of missing) at[chat] = [0, Math.round(mtimeMs)]
    }
    return { ...batch, at }
  }
  // For the ordinary store (change, takeOver): batches that cannot be read are left out of the sum, so a damaged batch
  // file does not stop a plugin's localStorage. Nothing gets past the limit by it: its own limit stays, and batch writes
  // are refused while the file is damaged (plugin).
  const batchIfReadable = owner => readBatch(owner).catch(() => undefined)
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
    let text
    try {
      text = await readText(fileOf(owner))
    } catch (error) {
      throw Object.assign(new Error(msg`界面存的内容现在读不了（${error.code ?? error.message}），稍后再试`), { status: 503 })
    }
    if (text === undefined) return new Map()
    try {
      const json = JSON.parse(text)
      return json?.owner === owner ? mapOf(json.data) : new Map()
    } catch {
      throw Object.assign(new Error(msg`界面存的内容文件坏了，没有改动它`), { status: 503 })
    }
  }
  async function save(owner, data) {
    await mkdir(dir, { recursive: true })
    await write(fileOf(owner), { owner, data: Object.fromEntries(data) })
  }
  const answer = data => ({ data: Object.fromEntries(data), room: Math.max(0, FRAME_OWNER_CHARS - storageChars(data)) })

  return {
    // Read only the one chat, within one owner queue turn. No full export, duplicate usage measurement
    // or re-encoding other chats just to invoke the hook. A damaged store still stops the turn's hooks.
    async hookSnapshot(id, chat) {
      const owner = 'plugin:' + id
      return inTurn(owner, async () => {
        if (gone.has(owner)) throw Object.assign(new Error('Plugin removed'), { status: 410 })
        const batch = await readBatch(owner)
        const items = new Map()
        for (const [cid, key, value] of batch?.rows ?? []) if (cid === chat) items.set(key, value)
        return { local: Object.fromEntries(await readOwn(owner)), chat: items }
      })
    },
    // Same owner queue and atomic rename as legacy writes. A failed batch never changes either store.
    async plugin(id, chat, request, /** @type {{ admin?: boolean, verify?: () => unknown }} */ { admin = false, verify } = {}) {
      const owner = `plugin:${id}`
      if (!/^[\w-]{1,100}$/.test(id)) throw Object.assign(new Error('Invalid plugin'), { status: 400, storageCode: 'invalid' })
      return inTurn(owner, async () => {
        if (gone.has(owner)) throw Object.assign(new Error('Plugin removed'), { status: 410, storageCode: 'unavailable' })
        // Damaged: everything is refused but the player's own 清空分批数据, which is the way out of it.
        const clearing = admin && request?.op === 'clear'
        const batch = await readBatch(owner).catch(error => {
          if (!clearing) throw error
          return null
        })
        if (request?.op === 'forgetChat' && admin && !batch) return
        const data = await readOwn(owner)
        await verify?.()
        if (batch === null) {
          // Kept aside, not deleted: what can still be made out of it is the player's to look at. No batches from here
          // on, and no grant (what it was cannot be read): as a plugin that never kept any.
          await rename(batchFile(owner), path.join(dir, `${asideOf(owner)}${Date.now()}`))
          return usage(checkedStorage(), storageChars(data))
        }
        const { next, result } = operate(batch ? await withTimes(owner, batch) : checkedStorage(), storageChars(data), chat, request, admin)
        if (next) await write(batchFile(owner), { owner, data: {}, batch: next })
        if (admin && request.op === 'export') return { ...result, localStorage: Object.fromEntries(data) }
        return result
      })
    },
    /**
     * 多端同步 (plugin-data.mjs): where a plugin's two files are, and what they hold as of now: `batches` null when it has
     * none. Not in the owner's queue, so they can be asked for in a turn of it (`check` below).
     */
    filesOf: owner => ({ local: fileOf(owner), batch: batchFile(owner) }),
    batches: async owner => {
      const batch = await readBatch(owner)
      return batch ? withTimes(owner, batch) : null
    },
    local: readOwn,
    /**
     * One chat's rows ('*': those for all chats) as they came from another device, { key: value }, in place of the ones
     * here, changed at `when` (0: now). Over the plugin's limit too: it can then read and delete, and nothing is lost.
     * `check`: asked last, with no save of the plugin's under way; false writes nothing. → whether it was written.
     */
    takeRows: (owner, chat, { rows, expanded }, { when = 0, check }) => inTurn(owner, async () => {
      if (gone.has(owner) || !(await check())) return false
      const kept = await readBatch(owner)
      const batch = kept ? await withTimes(owner, kept) : checkedStorage()
      const now = Date.now()
      const next = checkedStorage({
        expanded: expanded ?? batch.expanded, revision: randomUUID(),
        rows: [...batch.rows.filter(([id]) => id !== chat), ...Object.entries(rows).map(([key, value]) => [chat, key, value])],
        at: touched(batch.at, [chat], now, when > 0 ? Math.min(when, now) : now),
      })
      await mkdir(dir, { recursive: true })
      await write(batchFile(owner), { owner, data: {}, batch: next })
      return true
    }),
    /** The same of its localStorage, whole. The file has the time of the change, as `at` above. */
    takeLocal: (owner, data, { when = 0, check }) => inTurn(owner, async () => {
      if (gone.has(owner) || !(await check())) return false
      const time = Math.min(when, Date.now()) / 1000
      await mkdir(dir, { recursive: true })
      await write(fileOf(owner), { owner, data: Object.fromEntries(mapOf(data)) }, { verify: time > 0 ? tmp => utimes(tmp, time, time) : null })
      return true
    }),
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
        const [before, batch] = await Promise.all([readOwn(owner), batchIfReadable(owner)])
        const data = new Map(before)
        for (const { key, value } of Array.isArray(changes) ? changes : []) {
          if (value === null || value === undefined) data.delete(String(key))
          else data.set(String(key), String(value))
        }
        const chars = storageChars(data)
        if (chars > FRAME_OWNER_CHARS || (batch && usage(batch, chars).readOnly && chars > storageChars(before))) return { ...answer(before), refused: true }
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
          if (gone.has(owner)) return
          const [data, batch] = await Promise.all([readOwn(owner), batchIfReadable(owner)])
          const ceiling = batch ? Math.min(FRAME_OWNER_CHARS, usage(batch, 0).remaining) : FRAME_OWNER_CHARS
          const out = new Map()
          for (const [key, value] of mapOf(sent)) {
            if (data.has(key)) continue
            data.set(key, value)
            if (storageChars(data) > ceiling) {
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
      return inTurn(owner, async () => {
        await Promise.all([rm(fileOf(owner), { force: true }), ...(owner.startsWith('plugin:') ? [rm(batchFile(owner), { force: true })] : [])])
        // And the damaged batch files kept aside for it (plugin, clear).
        if (owner.startsWith('plugin:')) {
          for (const name of await readdir(dir).catch(() => [])) if (name.startsWith(asideOf(owner))) await rm(path.join(dir, name), { force: true })
        }
      })
    },
    /**
     * Its owner put in the bin (changes.mjs): `move` takes its file away in the owner's own turn; what is still on its
     * way to it is dropped, as after `forget`.
     */
    putAway: (owner, move) => {
      if (!usableOwner(owner)) return Promise.resolve()
      gone.add(owner)
      return inTurn(owner, move)
    },
    /** And back from it: `move` puts the file where it was. */
    bringBack: (owner, move) => {
      if (!usableOwner(owner)) return Promise.resolve()
      return inTurn(owner, move).finally(() => gone.delete(owner))
    },
    /** `work` between two saves of an owner's: one read before it would be written over what it puts there (多端同步). */
    turn: inTurn,
    /** An owner key in use again (a global script imported under a name one deleted had): its saves are kept again. */
    again: owner => {
      gone.delete(owner)
    },
  }
}
