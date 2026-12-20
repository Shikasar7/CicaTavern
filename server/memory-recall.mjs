// Read-only ranking of the active book. Nothing here writes a snapshot, decides which
// branch is current, or calls a model. The same renderer prices and formats each line.
import { MEMORY_DEFAULTS } from './context.mjs'
import { storyLabel, storyVisible } from './memory-story.mjs'

export const KIND_LABELS = Object.freeze({ person: '人物', event: '事件', thing: '物品与地点', promise: '约定与伏笔' })
export const RECALL_MAX = 8
export const recallKey = entry => entry.correction ? entry.id + ':' + entry.correction : entry.id

const INTRO = '以下是更早剧情里和这一轮有关的记忆（那部分对话已经收起，模型看不到原文）。用来保持前后一致，不要复述，也不要提到这份记录。'
const lineOf = (entry, viewers) => '【' + KIND_LABELS[entry.kind] + '｜' + entry.title + '】' + storyLabel(entry.story, viewers) + entry.text

/** The <往事> body. With no explicit speakers only unrestricted entries can be sent. */
export function memoryText(entries, viewers = []) {
  const lines = entries.filter(entry => storyVisible(entry.story, viewers)).map(entry => lineOf(entry, viewers))
  return lines.length ? [INTRO, ...lines].join('\n') : ''
}

const COMMON = new Set(
  '的是 一个 我们 你们 他们 她们 自己 什么 没有 这个 那个 这样 那样 已经 还是 就是 不是 可以 知道 时候 现在 然后 因为 所以 但是 如果 一下 一样 一起 起来 出来 过来 回来 下来 这里 那里 怎么 为什么 不会 不要 一点 有点 觉得 看着 说道 轻轻 微微 似乎 仿佛 只是 还有 一边 声音 目光 眼睛 东西 事情'.split(/\s+/),
)

// The original [㐀-鿿] pairs. Two UTF-16 units fit in an integer, so scanning the book
// for pairs in the question does not allocate a substring at every character.
const pairOf = (a, b) => (a << 16) | b
function visitPairs(text, visit) {
  let previous = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    const current = code >= 0x3400 && code <= 0x9fff ? code : 0
    if (previous && current) visit(pairOf(previous, current))
    previous = current
  }
}

export function bigrams(text) {
  const pairs = new Set()
  visitPairs(String(text ?? ''), code => {
    const pair = String.fromCharCode(code >>> 16, code & 0xffff)
    if (!COMMON.has(pair)) pairs.add(pair)
  })
  return pairs
}

// Only keep the focus pairs, and forget each one as soon as it occurs in too many
// distinct visible entries. A whole page repeating one word still gets just one hit.
const MIN_PAIRS = 3
function scorePairs(pool, focus) {
  const rare = Math.max(1, Math.floor(pool.length / 5))
  const matches = new Map()
  for (const pair of focus) matches.set(pairOf(pair.charCodeAt(0), pair.charCodeAt(1)), null)
  for (const row of pool) {
    const visit = code => {
      const found = matches.get(code)
      if (found === undefined) return
      if (!found) matches.set(code, [row])
      else if (found[found.length - 1] !== row) {
        if (found.length >= rare) matches.delete(code)
        else found.push(row)
      }
    }
    for (const term of row.terms) visitPairs(term, visit)
    visitPairs(row.entry.text, visit)
    if (matches.size < MIN_PAIRS) return
  }
  for (const found of matches.values()) {
    if (found) for (const row of found) if (row.tier === 0) row.hits++
  }
}

// Keep priority levels separate: a long scan window full of aliases can never
// outvote an explicit mention in this input. Only count each term once.
function candidate(entry, input, scan) {
  const terms = new Set()
  for (const value of [entry.title, ...(Array.isArray(entry.keys) ? entry.keys : [])]) {
    if (typeof value !== 'string') continue
    const key = value.trim().toLowerCase()
    if (key.length >= 2 || (key && key === input)) terms.add(key)
  }
  for (const name of Array.isArray(entry.story?.people) ? entry.story.people : []) {
    if (typeof name !== 'string') continue
    const key = name.trim().toLowerCase()
    if (key.length >= 2 || (key && input.includes(key))) terms.add(key)
  }
  let direct = 0
  let recent = 0
  for (const key of terms) {
    if (input.includes(key)) direct++
    else if (scan.includes(key)) recent++
  }
  const state = entry.story?.state
  const active = state === 'open' ? 1 : state === 'past' || state === 'cancelled' || state === 'done' ? -1 : 0
  const tier = entry.pinned ? 3 : direct ? 2 : recent ? 1 : 0
  return { entry, terms, tier, direct, hits: direct ? 0 : recent, active, manual: entry.edited ? 1 : 0 }
}

// Timestamps written by the host are ISO UTC; avoid locale-dependent ordering.
const newest = (a, b) => a === b ? 0 : a > b ? -1 : 1
function compare(a, b) {
  return b.tier - a.tier || b.direct - a.direct || b.hits - a.hits || b.active - a.active || b.manual - a.manual ||
    (b.entry.to ?? b.entry.from ?? 0) - (a.entry.to ?? a.entry.from ?? 0) || newest(a.entry.at ?? '', b.entry.at ?? '')
}

// Within a tier give each kind one chance before filling the spare space in rank
// order. Do not hold half the budget empty once other kinds have had their chance.
function withinBudget(ordered, budget) {
  const picked = []
  let left = budget - INTRO.length
  const take = row => {
    if (row.size > left || picked.length >= RECALL_MAX) return false
    picked.push(row)
    left -= row.size
    return true
  }
  for (let tier = 3; tier >= 0 && picked.length < RECALL_MAX; tier--) {
    const covered = new Set()
    const more = []
    for (const row of ordered) {
      if (row.tier !== tier) continue
      if (tier !== 3 && covered.has(row.entry.kind)) more.push(row)
      else if (take(row)) covered.add(row.entry.kind)
    }
    for (const row of more) take(row)
  }
  return picked.sort(compare).map(row => row.entry)
}

/**
 * Input: the snapshot in force, the last compacted turn, keys already sent,
 * this user input, a wider scan window, and the focus for rare-pair fallback.
 * Output: up to eight original entries, in rank order, never cut to fit.
 * The UTF-16 budget is for memoryText (including its intro, labels and newlines).
 * Supply the same explicit viewers to both functions, or omit from both.
 */
export function recallEntries(snapshot, {
  compactedTurns, recalled = new Set(), inputText = '', scanText = '', focusText = inputText,
  budget = MEMORY_DEFAULTS.budget, viewers = [],
} = {}) {
  if (!snapshot?.entries?.length || !(compactedTurns > 0) || !(budget > INTRO.length)) return []
  const input = String(inputText ?? '').trim().toLowerCase()
  const scan = String(scanText ?? '').toLowerCase()
  let focus
  const byLine = new Map()
  for (const entry of snapshot.entries) {
    if ((entry.from ?? 0) > compactedTurns || !storyVisible(entry.story, viewers)) continue
    // An identical line under another id must not reappear after it was sent.
    if (recalled.has(recallKey(entry))) {
      byLine.set(lineOf(entry, viewers), null)
      continue
    }
    const row = candidate(entry, input, scan)
    if (!row.tier) {
      focus ??= bigrams(focusText)
      if (focus.size < MIN_PAIRS) continue
    }
    const line = lineOf(entry, viewers)
    const old = byLine.get(line)
    if (old === null || (old && compare(row, old) >= 0)) continue
    row.size = 1 + line.length
    byLine.set(line, row)
  }
  const pool = [...byLine.values()].filter(Boolean)
  if (pool.some(row => row.tier === 0)) scorePairs(pool, focus)
  const ordered = pool.filter(row => row.tier || row.hits >= MIN_PAIRS).sort(compare)
  return withinBudget(ordered, budget)
}
