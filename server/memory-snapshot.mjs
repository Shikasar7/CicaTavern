// Pure memory bookkeeping shared by local edits and chat merges. No store, chat or
// prompt imports: sync can join two snapshots without loading the runtime.
import { createHash } from 'node:crypto'
import { mergeModelStory } from './memory-story.mjs'

// A limit on an active book, whether produced locally or by combining two copies.
export const MAX_ENTRIES = 1000

/** Latest book on this path. Logical versions outrank clocks; old books only have at. */
export function memoryOf(path) {
  for (let i = path.length - 1; i >= 0; i--) {
    const node = path[i]
    const own = node.memory
    const compacted = node.compaction?.memory
    const newer = (own?.ver ?? 0) - (compacted?.ver ?? 0) || (String(own?.at ?? '') > String(compacted?.at ?? '') ? 1 : -1)
    const snapshot = own && compacted ? (newer > 0 ? own : compacted) : own ?? compacted
    if (snapshot) return { ...snapshot, nodeId: node.id, onCompaction: snapshot === compacted }
  }
  return null
}

// 3.2.0 wrote manual edits into compaction.memory itself. A timestamp
// after the archive proves that even a delete or unpin must survive its
// removal. For new books use the logical version, never a device clock.
export function retainEditedBook(node) {
  const archive = node.compaction
  if (!archive) return false
  const current = memoryOf([node])
  if (!current) return false
  if (!current.onCompaction) return current.ver > (archive.memoryBase ?? 0)
  if (archive.memoryBase !== undefined || current.ver != null) return false
  const elapsed = Date.parse(current.at) - Date.parse(archive.at)
  const tiedOrUnknown = elapsed === 0 || !Number.isFinite(elapsed)
  const touched = tiedOrUnknown && current.entries?.some(entry => entry.edited || entry.pinned)
  if (!(elapsed > 0 || touched)) return false
  node.memory = { ...archive.memory, by: 'edit', ver: 1 }
  return true
}

// Old entries have no operation id. A deletion can only suppress the same old
// contents, not every unversioned entry with the same id or title.
const sorted = (_, value) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value
const memoryVersion = entry => entry.lastOp || 'old:' + createHash('sha256').update(JSON.stringify(entry, sorted)).digest('hex').slice(0, 24)

/** Concurrent versions may narrow, but cannot silently lift, each other's restrictions.
 * The losing text is recoverable; bringing it back must follow the same rule. */
export function keepRestrictions(entry, other) {
  const policy = other?.story
  if (!policy || (!policy.muted && !Object.hasOwn(policy, 'knownBy'))) return entry
  const story = { ...entry.story }
  if (policy.muted === true) story.muted = true
  if (Object.hasOwn(policy, 'knownBy')) story.knownBy = mergeModelStory(story, { knownBy: policy.knownBy }).knownBy
  return { ...entry, story }
}

/**
 * A small trail of exact predecessor ids survives trimming the undo log. This is
 * evidence for immediate edits, delete + allow, and retrying a merge after undo,
 * not a per-peer sync baseline. Unknown ancestry is treated as concurrent.
 */
export function stampMemory(value, parents, opId, at) {
  const sources = parents.filter(Boolean)
  const ids = new Set(sources.map(memoryVersion))
  for (const source of sources) {
    if (source.previous) ids.add(source.previous)
    for (const id of source.prior ?? []) ids.add(id)
  }
  const stamped = { ...value, rev: Math.max(0, ...sources.map(p => p.rev ?? 0)) + 1, at, lastOp: opId }
  delete stamped.previous
  delete stamped.prior
  const [previous, ...prior] = [...ids].slice(0, 4)
  if (previous) stamped.previous = previous
  if (prior.length) stamped.prior = prior
  return stamped
}

/** True only if the item explicitly superseded this version, never just by a newer clock. */
export function supersedes(item, other) {
  if (!item.previous && !item.prior?.length) return false
  const version = memoryVersion(other)
  return item.previous === version || !!item.prior?.includes(version)
}

const bytes = value => Buffer.byteLength(JSON.stringify(value))

/** The limit covers the complete undo record, not only its old body: 256 KiB, most of the log's own for a 合并条目 and for many entries deleted at once (undone as the last thing done). */
export function memoryRecord(opId, at, actor, changes, ver = 0) {
  if (!changes.length) return null
  const record = { opId, at, actor, ver, count: changes.length, changes }
  const many = actor === 'merge' || (actor === 'edit' && changes.length > 1)
  if (bytes(record) > (many ? 1000 : 256) * 1024) {
    delete record.changes
    record.ids = changes.map(change => change.id)
  }
  return record
}

/** Most recent contiguous suffix: 50 operations and 1 MiB including array punctuation. */
export function trimLog(records) {
  let start = records.length
  let left = 1024 * 1024 - 2
  while (start > 0 && records.length - start < 50) {
    left -= bytes(records[start - 1]) + (start === records.length ? 0 : 1)
    if (left < 0) break
    start--
  }
  return records.slice(start)
}

/** A title ban is not a deletion receipt: allowing the title must not undo the deletion. */
export function canUndoMemory(snapshot, record) {
  if (!snapshot || !record?.opId || !record.changes?.length) return false
  return record.changes.every(change => {
    const same = e => e.id === change.id
    const current = snapshot.entries.find(same) ?? snapshot.blocked?.find(same) ?? snapshot.removed?.find(same)
    if (current) return current.lastOp === (change.expected ?? record.opId)
    // Old deletion records without an id-only receipt are usable only immediately.
    return change.removed === true && snapshot.lastOp === record.opId
  })
}
