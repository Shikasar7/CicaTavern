import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { httpError, newId } from './store.mjs'
import { msg } from './i18n.mjs'
import { cleanEntry, MAX_ENTRIES, snapshotOf, mergeEntries, titleKey } from './memory.mjs'
import { canUndoMemory, keepRestrictions, memoryOf, memoryRecord, stampMemory, trimLog } from './memory-snapshot.mjs'

export { trimLog }

// Compare the branch and evidence, not wall time or unrelated UI preferences.
export function storyRevision(path) {
  const content = createHash('sha256')
  for (const n of path) content.update(JSON.stringify([n.id, n.text, n.hidden, n.deleted, n.compaction?.summary, n.compaction?.at]))
  return content.digest('hex')
}

export function revision(path, story = storyRevision(path)) {
  return createHash('sha256').update(story).update(JSON.stringify(memoryOf(path))).digest('hex')
}

const conflict = () => Object.assign(httpError(409, msg`记忆或剧情已变动，请复制草稿后重新打开记忆簿核对`), { memoryConflict: true })
const full = () => httpError(409, msg`记忆簿已满，请先删除不需要的条目再保存`)

const byId = (rows = []) => new Map(rows.map(item => [item.id, item]))
const sameContent = (a, b) => a.title === b.title && a.kind === b.kind && a.text === b.text &&
  isDeepStrictEqual(a.keys ?? [], b.keys ?? []) && isDeepStrictEqual(a.story, b.story)

// Both callers construct a new snapshot. Only the owner of the chat lock installs it.
export function applyMemoryOps(before, ops, { actor, turns = 0, model, locate, history = [] }) {
  const old = before?.entries ?? []
  const original = byId(old)
  let entries = [...old]
  const bans = byId(before?.blocked)
  const blocked = new Map(bans)
  // A receipt suppresses an older version of this ID on another device. It has
  // no title or body: unlike blocked, it never prevents recording a new fact.
  const removed = byId(before?.removed)
  const stats = {}
  const opId = newId()
  const at = new Date().toISOString()
  const ver = (before?.ver ?? 0) + 1
  const stamp = (value, previous) => stampMemory(value, [previous], opId, at)
  if (actor !== 'edit') {
    for (const notes of ops) entries = mergeEntries(entries, notes, { locate, blocked: before?.blocked ?? [], stats })
    entries = entries.map(e => {
      const prev = original.get(e.id)
      if (prev === e || (prev && prev.from === e.from && prev.to === e.to && sameContent(prev, e))) return prev
      return stamp({ ...e, source: actor }, prev)
    })
  } else {
    if (!Array.isArray(ops) || ops.length !== 1) throw httpError(400, msg`记忆条目格式无效`)
    const op = ops[0]
    const prev = original.get(op?.id)
    const replace = e => { entries[entries.indexOf(prev)] = e }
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
        const e = cleanEntry({ ...raw, story, id: base?.id, from: base?.from, to: base?.to, pinned: base?.pinned ?? raw?.pinned, edited: true })
        if (!e) throw httpError(400, msg`记忆条目格式无效`)
        // A legacy id is already owned by this entry. Re-keying it here would
        // turn a correction into a silent delete + addition during sync.
        if (base) e.id = base.id
        if (base && sameContent(e, base) && !!base.pinned === !!e.pinned) return { snapshot: before, log: null }
        if (raw.title !== e.title || raw.text !== e.text || (Array.isArray(raw.keys) && raw.keys.some(k =>
          String(k).trim().length > 100 || (String(k).trim() && titleKey(k) !== titleKey(e.title) && !e.keys.includes(String(k).trim()))))) stats.shortened = true
        const next = stamp({ ...e, source: 'edit', correction: opId }, base)
        if (base) replace(next)
        else entries.push(next)
        break
      }
      case 'pin':
        if (!prev) throw conflict()
        if (!!prev.pinned === !!op.pinned) return { snapshot: before, log: null }
        replace(stamp({ ...prev, pinned: !!op.pinned }, prev))
        break
      case 'delete':
        if (!prev) throw conflict()
        entries.splice(entries.indexOf(prev), 1)
        blocked.set(prev.id, stamp({ id: prev.id, title: prev.title }, prev))
        break
      case 'allow':
        if (!blocked.has(op.id)) throw conflict()
        removed.set(op.id, stamp({ id: op.id }, blocked.get(op.id)))
        blocked.delete(op.id)
        break
      case 'undo': {
        const record = history.findLast(r => r.opId === op.opId)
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
  return { snapshot, log: memoryRecord(opId, at, actor, changes, ver) }
}

export function installLog(node, log) {
  if (log) node.memoryLog = trimLog([...(node.memoryLog ?? []), log])
}

export function historyOf(path) {
  const log = []
  for (let i = path.length - 1; i >= 0 && log.length < 50; i--) {
    if (path[i].memoryLog) log.unshift(...path[i].memoryLog.slice(log.length - 50))
  }
  return trimLog(log)
}

export function writeMemory(path, body) {
  const tip = path.at(-1)
  if (body?.nodeId !== tip?.id || body?.baseRevision !== revision(path)) throw conflict()
  const before = memoryOf(path)
  const { snapshot, log } = applyMemoryOps(before, body.ops, { actor: 'edit', history: historyOf(path) })
  if (snapshot === before) return
  tip.memory = snapshot
  installLog(tip, log)
}
