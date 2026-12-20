// What a plugin with `system` may read of a story (plans/56 第二节), read only: the context the next turn starts from,
// the latest story archive, the 记忆簿 in force and what the last turn recalled. All of it of the chat's active path (a
// branch has its own). The page's frames ask through POST /api/plugins/:id/read; the server's sandbox has the same, read
// before its scripts run (card-scripts.mjs). Each answer a copy: nothing here changes a chat.
import { cleanCompaction, contextUsed, thresholdFor, windowOf } from './context.mjs'
import { KINDS, memoryOf } from './memory.mjs'

/**
 * How much of the model's context the chat uses, as the top bar counts it: { used, window, threshold, auto, source }.
 * `used` is the last counted reply's turn (thinking left out; the one being written has no count yet, in the server's
 * sandbox); 0 before the first reply, after one with no count, and right after a compaction (the next turn starts from
 * the archive).
 * @param ref - the chat's model ("provider/model")
 */
export function usageOf(path, { ref = '', settings = {}, learned = {} } = {}) {
  const tip = path.findLast(node => node.role === 'assistant' && (node.usage || node.compaction))
  const window = windowOf(ref, { settings, learned })
  const used = tip?.role === 'assistant' && !tip.compaction ? contextUsed(tip) : 0
  return { used, window: window.tokens, threshold: thresholdFor(window.tokens, settings.compaction), auto: cleanCompaction(settings.compaction).auto !== false, source: window.source }
}

/** The latest story archive on the path: { summary, turns, at, model, kept }, or null. */
export function archiveOf(path) {
  const node = path.findLast(one => one.compaction)
  if (!node) return null
  const { summary = '', turns = 0, at = null, model = null, kept = null } = node.compaction
  return { summary: String(summary), turns: Number(turns) || 0, at, model: model ?? null, kept: Number.isInteger(kept) ? kept : null }
}

/**
 * The 记忆簿 entries in force on the path, as kept: { id, kind, title, keys, text, from?, to?, pinned? } ([] with 长期记忆
 * off). `kind` one of memory.mjs KINDS; `since` a turn: the entries that reach it (`to`, else `from`).
 */
export function memoryListOf(path, { enabled = true, kind = null, since = null } = {}) {
  if (!enabled) return []
  const entries = memoryOf(path)?.entries ?? []
  return structuredClone(entries.filter(entry => (!KINDS.includes(kind) || entry.kind === kind) && (!Number.isInteger(since) || (entry.to ?? entry.from ?? 0) >= since)))
}

/** The titles of the entries the last turn brought back (its player's message keeps them), [] with none. */
export function recalledOf(path) {
  return [...(path.findLast(node => node.role === 'user')?.recalledTitles ?? [])].map(String)
}

/** One read, by what is asked (`what`: usage, archive, memory, recalled). Throws for any other. */
export function readOf(what, path, { ref, settings, learned, kind, since } = {}) {
  if (what === 'usage') return usageOf(path, { ref, settings, learned })
  if (what === 'archive') return archiveOf(path)
  if (what === 'memory') return memoryListOf(path, { enabled: settings?.memory?.enabled === true, kind, since })
  if (what === 'recalled') return settings?.memory?.enabled === true ? recalledOf(path) : []
  throw Object.assign(new Error('Unknown read'), { status: 400 })
}
