// @ts-check
// 隐藏楼层: which rounds a range of floors touches, as /hide, /unhide, /hideold and the 隐藏楼层 panel (web/hide-floors.js)
// take them. A floor is a message's place in the chat as the page shows it (0 the opening, the player's line and the
// reply each one), SillyTavern's numbering. What is hidden is a round: the reply and the player's line before it
// (server/chats.mjs hideRound), so a floor on either side of a round touches the whole round. Rounds before the last
// compaction stay as they are (the model reads the archive for them) and are counted apart.
// No words here: the page says them (web/app.js, web/hide-floors.js); the server cleans the kept number with cleanHideKeep.

/** The most floors a range reaches at once (a typed `/hide 0-99999` does not walk a hundred thousand). */
export const MAX_FLOORS = 100000

/** `3`, `2-4`, `1 3 5`: the floor numbers written, each range at most MAX_FLOORS long. */
export function floorsOf(text) {
  const ids = []
  for (const [, from, to] of String(text).matchAll(/(\d+)(?:\s*-\s*(\d+))?/g)) {
    const end = Math.min(Number(to ?? from), Number(from) + MAX_FLOORS)
    for (let id = Number(from); id <= end; id++) ids.push(id)
  }
  return ids
}

/**
 * The rounds the floors `ids` are in, for hiding (`hidden` true) or showing them again: { replies (the replies' ids,
 * each once, in order), floors ([first, last] floor of the rounds that change, or null), already (rounds in reach that
 * are that way already), skipped (rounds before the last compaction) }. `path`: the chat as the page has it.
 */
export function roundsOf(path, ids, hidden) {
  const compactedAt = path.findLastIndex(node => node.compaction)
  const replies = []
  const seen = new Set()
  let first = Infinity
  let last = -1
  let already = 0
  let skipped = 0
  for (const id of ids) {
    const node = path[id]
    const at = node?.role === 'user' ? id + 1 : id
    const reply = path[at]
    if (reply?.role !== 'assistant' || reply.id === 'root' || reply.compaction || seen.has(reply.id)) continue
    seen.add(reply.id)
    if (Boolean(reply.hidden) === hidden) {
      already += 1
      continue
    }
    if (at < compactedAt) {
      skipped += 1
      continue
    }
    replies.push(reply.id)
    const start = path[at - 1]?.role === 'user' ? at - 1 : at
    first = Math.min(first, start)
    last = Math.max(last, at)
  }
  return { replies, floors: replies.length ? [first, last] : null, already, skipped }
}

/** The floors 只留最近 `keep` 层 hides: from the first after the opening to `keep` before the latest; null when none. */
export function keepRange(path, keep) {
  const last = path.length - 1
  const to = last - Math.max(0, Math.floor(Number(keep) || 0))
  return to >= 1 ? [1, to] : null
}

/** The floors from `from` to `to` (either order), inside the chat; null when nothing of it is there. */
export function spanRange(path, from, to) {
  const last = path.length - 1
  const [lo, hi] = [Math.min(from, to), Math.max(from, to)].map(n => Math.min(Math.max(0, Math.floor(Number(n) || 0)), last))
  return last >= 0 && hi >= lo ? [lo, hi] : null
}

/** Every floor in [from, to]. */
export const floorsIn = range => (range ? Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i) : [])

/** How many rounds there are (a reply after the opening is one, with the player's line before it). */
export const roundCount = path => path.filter((node, at) => at > 0 && node.role === 'assistant' && !node.compaction).length

/**
 * Runs of hidden rounds side by side, two rounds or more (a single round hidden on its own stays as it shows now):
 * [{ from, to, rounds, ids }], `from`/`to` floors, `ids` the messages in it. `path`: the chat as the page has it, a
 * player's line marked hidden with its reply (server/chats.mjs chatView).
 */
export function hiddenRuns(path, least = 2) {
  const runs = []
  let run = null
  path.forEach((node, at) => {
    if (node.hidden && at > 0) {
      if (!run) run = { from: at, to: at, rounds: 0, ids: [] }
      run.to = at
      run.ids.push(node.id)
      if (node.role === 'assistant') run.rounds += 1
      return
    }
    if (run) runs.push(run)
    run = null
  })
  if (run) runs.push(run)
  return runs.filter(one => one.rounds >= least)
}

/** The number of floors 只留最近 keeps, as kept with a chat and in the settings: a whole number from 0, else null. */
export function cleanHideKeep(value) {
  const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value
  return Number.isInteger(n) && n >= 0 && n <= MAX_FLOORS ? n : null
}

/** The number the panel opens on: this chat's last, else the last anywhere, else ten. */
export const keepToOffer = (chatKeep, lastKeep) => cleanHideKeep(chatKeep) ?? cleanHideKeep(lastKeep) ?? 10

/**
 * `path` without its hidden rounds (隐藏这一轮): each reply marked `hidden` and the player's
 * message before it. What the model reads; the chat keeps and shows them.
 */
export function withoutHidden(path) {
  if (!path.some(node => node.hidden || node.deleted)) return path
  return path.filter((node, index) => !node.hidden && !node.deleted && !(node.role === 'user' && path[index + 1]?.hidden))
}
