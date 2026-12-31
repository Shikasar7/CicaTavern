// What a plugin with `system` may read of a story (plans/56 第二节), read only: the context the next turn starts from,
// the latest story archive, the 记忆簿 in force and what the last turn recalled. All of it of the chat's active path (a
// branch has its own). The page's frames ask through POST /api/plugins/:id/read; the server's sandbox has the same, read
// before its scripts run (card-scripts.mjs). Each answer a copy: nothing here changes a chat.
import { createHash } from 'node:crypto'
import { firstFrameFloor, foldReasoning } from '../web/shared/basic.js'
import { msg } from './i18n.mjs'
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

/** The latest story archive on the path: { summary, turns, at, model, kept, by } (`by`: the plugin that wrote it, by name), or null. */
export function archiveOf(path) {
  const node = path.findLast(one => one.compaction)
  if (!node) return null
  const { summary = '', turns = 0, at = null, model = null, kept = null, by = null } = node.compaction
  return { summary: String(summary), turns: Number(turns) || 0, at, model: model ?? null, kept: Number.isInteger(kept) ? kept : null, by: by?.name ?? null }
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

/**
 * The prefix as the plugin's frame sees it, not the database or turn count. Only adjacent complete pairs
 * may be quoted. Check adjacency before dropping deleted floors: a single missing reply must never pair
 * its user with a different reply. Each marker includes the prefix so an edit invalidates all later notes.
 * Reusing the same earlier marker on another branch is intentional; a regenerated answer gets a new id
 * even if its words are identical. Never expose ids, hidden texts, prompts or model traces.
 */
export function lineageOf(nodes, settings) {
  const path = []
  const floors = []
  const nativeTurns = []
  let turn = nodes[0]?.compaction?.imported ? Number(nodes[0].compaction.turns) || 0 : 0
  const visible = nodes.filter(node => !node.deleted)
  const start = firstFrameFloor(visible)
  let first = 1
  let floor = -1
  let prefix = 'story-v1'
  for (const [i, node] of nodes.entries()) {
    if (node.role === 'user') turn++
    if (!node.deleted) floor++
    const shown = !node.deleted && !node.hidden
    prefix = createHash('sha256').update(JSON.stringify([prefix, node.id, node.role, !!node.deleted, !!node.hidden, shown ? [node.text, node.display, node.reasoningTags] : null])).digest('base64url').slice(0, 22)
    const user = nodes[i - 1]
    if (!shown || node.role !== 'assistant' || user?.role !== 'user' || user.hidden || user.deleted) continue
    if (floor - 1 < start) first++
    path.push(prefix)
    nativeTurns.push(turn)
    floors.push([floor - 1, floor])
  }
  return { native: settings?.memory?.enabled === true, path, floors, first, nativeTurns }
}

/** Page only (system + messages): use fresh text, not the frame's possibly stale copy after a swipe. */
export function readTurns(nodes, { from, to, anchor }) {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < from || to - from >= 10 || typeof anchor !== 'string') {
    throw Object.assign(new Error(msg`请选择连续的 1 至 10 轮，并附上末轮标记`), { status: 400 })
  }
  const { path, floors, first } = lineageOf(nodes)
  if (from < first || anchor !== path[to - 1]) {
    throw Object.assign(new Error(msg`剧情已变化或超出最近消息范围，请刷新后再选`), { status: 409 })
  }
  const visible = nodes.filter(node => !node.deleted)
  return floors.slice(from - 1, to).map(([u, a], i) => ({ n: from + i, user: visible[u].text ?? '', assistant: foldReasoning(visible[a].display ?? visible[a].text, visible[a].reasoningTags, () => '', { open: true }) }))
}

/** One read, by what is asked (usage, archive, memory, recalled, lineage). Throws for any other. */
export function readOf(what, path, { ref, settings, learned, kind, since } = {}) {
  if (what === 'usage') return usageOf(path, { ref, settings, learned })
  if (what === 'archive') return archiveOf(path)
  if (what === 'lineage') return lineageOf(path, settings)
  if (what === 'memory') return memoryListOf(path, { enabled: settings?.memory?.enabled === true, kind, since })
  if (what === 'recalled') return settings?.memory?.enabled === true ? recalledOf(path) : []
  throw Object.assign(new Error('Unknown read'), { status: 400 })
}
