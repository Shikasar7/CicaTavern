// @ts-check
import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { httpError, newId } from './store.mjs'
import { msg } from './i18n.mjs'
import { cleanEntry, MAX_ENTRIES, snapshotOf, mergeEntries, titleKey } from './memory.mjs'
import { canUndoMemory, keepRestrictions, memoryOf, memoryRecord, stampMemory, trimLog } from './memory-snapshot.mjs'

export { trimLog }

/** @import { Chat, MemoryActor, MemoryChange, MemoryEntry, MemoryNotes, MemoryRecord, MemorySnapshot, MemoryStamp, StoryNode } from '../types/chat.d.ts' */

// Compare the branch and evidence, not wall time or unrelated UI preferences.
/** @param {StoryNode[]} path */
export function storyRevision(path) {
  const content = createHash('sha256')
  for (const n of path) content.update(JSON.stringify([n.id, n.text, n.hidden, n.deleted, n.compaction?.summary, n.compaction?.at]))
  return content.digest('hex')
}

/** @param {StoryNode[]} path @param {string} [story] */
export function revision(path, story = storyRevision(path)) {
  return createHash('sha256').update(story).update(JSON.stringify(memoryOf(path))).digest('hex')
}

const conflict = () => Object.assign(httpError(409, msg`记忆或剧情已变动，请复制草稿后重新打开记忆簿核对`), { memoryConflict: true })
const full = () => httpError(409, msg`记忆簿已满，请先删除不需要的条目再保存`)

/** @template {{ id: string }} T @param {T[]} [rows] @returns {Map<string, T>} */
const byId = (rows = []) => new Map(rows.map(item => [item.id, item]))
const sameContent = (/** @type {MemoryEntry} */ a, /** @type {MemoryEntry} */ b) => a.title === b.title && a.kind === b.kind && a.text === b.text &&
  isDeepStrictEqual(a.keys ?? [], b.keys ?? []) && isDeepStrictEqual(a.story, b.story)

/**
 * Both callers construct a new snapshot. Only the owner of the chat lock installs it.
 * @param {MemorySnapshot | null | undefined} before
 * @param {any} ops - by the player or a plugin a list of one MemoryOp, not checked yet; by `merge` what makes the new
 *   entries of the old (condensed); by any other the notes a model wrote, a MemoryNotes each.
 * @param {object} how
 * @param {MemoryActor} how.actor
 * @param {number} [how.turns] - the turns read so far.
 * @param {string | null} [how.model]
 * @param {(entry: MemoryEntry) => { from?: number, to?: number }} [how.locate] - which turns an entry is of.
 * @param {MemoryRecord[]} [how.history] - for an undo.
 * @param {string} [how.plugin]
 * @returns {{ snapshot: MemorySnapshot | null | undefined, log: MemoryRecord | null }} `before` itself when nothing changed
 */
export function applyMemoryOps(before, ops, { actor, turns = 0, model, locate, history = [], plugin = '' }) {
  const old = before?.entries ?? []
  const original = byId(old)
  let entries = [...old]
  const bans = byId(before?.blocked)
  const blocked = new Map(bans)
  // A receipt suppresses an older version of this ID on another device. It has
  // no title or body: unlike blocked, it never prevents recording a new fact.
  const removed = byId(before?.removed)
  /** @type {{ skipped?: number, shortened?: boolean }} */
  const stats = {}
  const opId = newId()
  const at = new Date().toISOString()
  const ver = (before?.ver ?? 0) + 1
  /** @template {Record<string, any>} T @param {T} value @param {MemoryStamp | null | undefined} previous */
  const stamp = (value, previous) => stampMemory(value, [previous], opId, at)
  // A plugin's (plugin-api.mjs writeEntry) is one change, as the player's is, but not the player's own words.
  if (actor !== 'edit' && actor !== 'plugin') {
    // 合并条目 comes as the whole book it made of this one (condensed).
    if (actor === 'merge') entries = ops(entries)
    else for (const notes of ops) entries = mergeEntries(entries, notes, { locate, blocked: before?.blocked ?? [], stats })
    entries = entries.map(e => {
      const prev = original.get(e.id)
      if (prev === e || (prev && prev.from === e.from && prev.to === e.to && sameContent(prev, e))) return prev
      return stamp({ ...e, source: actor }, prev)
    })
  } else {
    if (!Array.isArray(ops) || ops.length !== 1) throw httpError(400, msg`记忆条目格式无效`)
    const op = ops[0]
    const prev = original.get(op?.id)
    const replace = (/** @type {MemoryEntry} */ e) => { entries[entries.indexOf(/** @type {MemoryEntry} */ (prev))] = e }
    switch (op?.type) {
      case 'add':
      case 'edit': {
        if (op.type === 'edit' && !prev) throw conflict()
        const base = op.type === 'edit' ? prev : null
        const raw = op.entry
        // Older editors do not send story. Only an explicit replacement (null
        // to clear) may change who knows a fact or take it off mute.
        const story = raw?.story === undefined ? base?.story : raw.story
        if (story != null && (typeof story !== 'object' || Array.isArray(story))) throw httpError(400, msg`记忆条目格式无效`)
        const e = cleanEntry({ ...raw, story, id: base?.id, from: base?.from ?? (actor === 'plugin' ? raw.from : undefined), to: base?.to ?? (actor === 'plugin' ? raw.to : undefined), pinned: base?.pinned ?? (actor === 'edit' ? raw?.pinned : undefined), edited: actor === 'edit' })
        if (!e) throw httpError(400, msg`记忆条目格式无效`)
        // A legacy id is already owned by this entry. Re-keying it here would
        // turn a correction into a silent delete + addition during sync.
        if (base) e.id = base.id
        if (base && sameContent(e, base) && !!base.pinned === !!e.pinned) return { snapshot: before, log: null }
        if (raw.title !== e.title || raw.text !== e.text || (Array.isArray(raw.keys) && raw.keys.some(k =>
          String(k).trim().length > 100 || (String(k).trim() && titleKey(k) !== titleKey(e.title) && !/** @type {string[]} */ (e.keys).includes(String(k).trim()))))) stats.shortened = true
        const next = stamp({ ...e, source: actor, correction: opId }, base)
        if (base) replace(next)
        else entries.push(next)
        break
      }
      case 'pin':
        if (!prev) throw conflict()
        if (!!prev.pinned === !!op.pinned) return { snapshot: before, log: null }
        replace(stamp({ ...prev, pinned: !!op.pinned }, prev))
        break
      // One entry (`id`), or the ones the player ticked (`ids`): one change either way, undone in one go.
      case 'delete': {
        const ids = new Set(Array.isArray(op.ids) ? op.ids : [op.id])
        if (!ids.size || [...ids].some(id => !original.has(id))) throw conflict()
        entries = entries.filter(e => !ids.has(e.id))
        // Taken out by a plugin: only gone (removed, below), the title may be noted again.
        if (actor === 'edit') {
          for (const id of ids) {
            const gone = /** @type {MemoryEntry} */ (original.get(id))
            blocked.set(id, stamp({ id, title: gone.title }, gone))
          }
        }
        break
      }
      case 'allow':
        if (!blocked.has(op.id)) throw conflict()
        removed.set(op.id, stamp({ id: op.id }, blocked.get(op.id)))
        blocked.delete(op.id)
        break
      case 'undo': {
        const record = /** @type {MemoryRecord & { changes: MemoryChange[] }} */ (history.findLast(r => r.opId === op.opId))
        if (!canUndoMemory(before, record)) throw conflict()
        const restore = []
        for (const change of record.changes) {
          const { id } = change
          const current = original.get(id)
          const source = current ?? blocked.get(id) ?? removed.get(id) ?? change
          blocked.delete(id)
          removed.delete(id)
          if (change.before) {
            const restored = record.actor === 'sync' ? keepRestrictions({ ...change.before }, current) : { ...change.before }
            if (!current || !sameContent(current, restored)) restored.correction = opId
            const value = stamp(restored, source)
            if (current) entries[entries.indexOf(current)] = value
            else restore.push({ index: change.index ?? old.length, value })
          } else {
            if (current) entries.splice(entries.indexOf(current), 1)
            if (change.block) blocked.set(id, stamp({ id, title: change.block.title }, source))
            else removed.set(id, stamp({ id }, source))
          }
        }
        for (const item of restore.sort((a, b) => a.index - b.index)) entries.splice(item.index, 0, item.value)
        break
      }
      default: throw httpError(400, msg`记忆条目格式无效`)
    }
    if (entries.length > MAX_ENTRIES && entries.length > old.length) throw full()
  }

  const next = byId(entries)
  /** @type {MemoryChange[]} */
  const changes = []
  for (const [index, e] of old.entries()) {
    const after = next.get(e.id)
    if (after === e) continue
    if (!after && !blocked.has(e.id) && !removed.has(e.id)) removed.set(e.id, stamp({ id: e.id }, e))
    changes.push({ id: e.id, before: e, removed: !after, index, rev: after?.rev ?? (e.rev ?? 0) + 1 })
  }
  for (const e of entries) {
    if (!original.has(e.id)) changes.push({ id: e.id, ...(bans.has(e.id) ? { block: bans.get(e.id) } : {}) })
  }
  for (const [id, block] of bans) {
    if (!blocked.has(id) && !next.has(id)) changes.push({ id, block, removed: true })
  }
  for (const id of blocked.keys()) {
    if (!bans.has(id) && !original.has(id)) changes.push({ id, removed: true })
  }
  const snapshot = {
    ...snapshotOf(entries, { turns: Math.max(turns, before?.turns ?? 0), model, by: actor }),
    ver, lastOp: opId, blocked: [...blocked.values()], ...stats,
    ...(removed.size ? { removed: [...removed.values()] } : {}),
  }
  const log = memoryRecord(opId, at, actor, changes, ver)
  if (log && plugin) log.plugin = String(plugin).slice(0, 80)
  return { snapshot, log }
}

/** @param {StoryNode} node @param {MemoryRecord | null} log */
export function installLog(node, log) {
  if (log) node.memoryLog = trimLog([...(node.memoryLog ?? []), log])
}

/**
 * What a 合并条目 made of `base` (→ `done`), carried over to the book as it is now: the story may have gone on and the
 * player edited while the model read. An entry changed or gone meanwhile is left as it is now.
 * @param {MemoryEntry[]} base @param {MemoryEntry[]} done
 * @returns {(entries: MemoryEntry[]) => MemoryEntry[]}
 */
export function condensed(base, done) {
  const before = byId(base)
  const after = byId(done)
  return entries => {
    const now = byId(entries)
    const same = (/** @type {string} */ id) => now.has(id) && isDeepStrictEqual(now.get(id), before.get(id))
    if (entries.length === base.length && base.every(e => same(e.id))) return done
    const book = entries.flatMap(e => (!same(e.id) ? [e] : after.has(e.id) ? [/** @type {MemoryEntry} */ (after.get(e.id))] : []))
    const titles = new Set(book.map(e => titleKey(e.title)))
    return [...book, ...done.filter(e => !before.has(e.id) && !titles.has(titleKey(e.title)))]
  }
}

// A snapshot is the whole book, so a long story tidied every few turns would keep a hundred of them. The latest ones
// stay, and of the older ones by 边玩边整理 one every so many turns. Going back between two of them, the book is the one
// before and the next tidy reads the turns after it again. Never dropped: what the player changed, a compaction's, a
// 合并条目's, and one another branch still goes by.
const SNAPSHOTS_WHOLE = 5
const SNAPSHOT_TURNS = 50
/** @param {Chat} chat @param {StoryNode[]} path @returns {number} how many went */
export function thinSnapshots(chat, path) {
  const children = new Map()
  for (const node of Object.values(chat.nodes)) if (node.parent) children.set(node.parent, (children.get(node.parent) ?? 0) + 1)
  let whole = 0
  /** @type {number | null} */
  let next = null
  let shared = false
  let dropped = 0
  for (let i = path.length - 1; i >= 0; i--) {
    const node = path[i]
    if ((children.get(node.id) ?? 0) > 1) shared = true
    const book = node.memory ?? node.compaction?.memory
    if (!book) continue
    const plain = node.memory?.by === 'tidy' && !node.compaction?.memory && !node.memoryLog?.some(record => record.actor !== 'tidy')
    if (plain && !shared && whole >= SNAPSHOTS_WHOLE && next !== null && next - (book.turns ?? 0) < SNAPSHOT_TURNS) {
      delete node.memory
      dropped++
      continue
    }
    whole++
    next = book.turns ?? 0
    shared = false
  }
  return dropped
}

/** @param {StoryNode[]} path */
export function historyOf(path) {
  /** @type {MemoryRecord[]} */
  const log = []
  for (let i = path.length - 1; i >= 0 && log.length < 50; i--) {
    if (path[i].memoryLog) log.unshift(.../** @type {MemoryRecord[]} */ (path[i].memoryLog).slice(log.length - 50))
  }
  return trimLog(log)
}

/** @param {StoryNode[]} path @param {any} body what the page sent */
export function writeMemory(path, body) {
  const tip = /** @type {StoryNode} */ (path.at(-1))
  if (body?.nodeId !== tip?.id || body?.baseRevision !== revision(path)) throw conflict()
  const before = memoryOf(path)
  const { snapshot, log } = applyMemoryOps(before, body.ops, { actor: 'edit', history: historyOf(path) })
  if (snapshot === before) return
  tip.memory = /** @type {MemorySnapshot} */ (snapshot)
  installLog(tip, log)
}
