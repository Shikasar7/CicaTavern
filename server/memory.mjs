// @ts-check
// 长期记忆（Beta）: a 记忆簿 of entries (people, events, things and places, promises and
// foreshadowing) written down when the story is compacted and, optionally, every few turns
// (边玩边整理), so that details a compaction summarised away come back when they are talked
// about again. Each snapshot is the whole book, kept on the node it was written at (a compaction
// point's `compaction.memory`, a reply's `memory`): the one in force is the latest on the path,
// so branches, rollbacks and regenerations take it along. Recall rides in the turn's own message
// (<往事>, prompt.mjs), never in the frozen prefix, and only brings back what the model no longer
// has: entries from turns before the latest compaction.
import { replaceMacros } from './prompt.mjs'
import { assembleTask } from './task-asks.mjs'
import { newId } from './store.mjs'
import { withoutHidden } from './recap.mjs'
import { cleanStory, hasUnparsedAudience, mergeModelStory, parseStoryLine, storyLabel, storyVisible, STORY_HINT } from './memory-story.mjs'
import { MAX_ENTRIES, stampMemory } from './memory-snapshot.mjs'
import { KIND_LABELS } from './memory-recall.mjs'
export { KIND_LABELS, RECALL_MAX, bigrams, recallKey, recallEntries, memoryText } from './memory-recall.mjs'

// settings.memory is cleaned where the settings are (context.mjs cleanMemory, which the launcher's store loads).
export { cleanMemory, MEMORY_DEFAULTS } from './context.mjs'

/** @import { ChatNames, MemoryEntry, MemoryKind, MemoryNotes, MemorySnapshot, MemoryStory, StoryNode } from '../types/chat.d.ts' */
/** A preset's asks for the task (assembleTask has no type for them yet, hence its `any`s). @typedef {NonNullable<ReturnType<typeof import('./task-asks.mjs').presetAsk>>} PresetAsk */
/** A turn with its texts. @typedef {{ turn: number, id: string, user: string, reply: string }} TurnText */
/** The first and last turn of something; neither when it is not known. @typedef {{ from?: number, to?: number }} TurnSpan */
/** A lot of a book to be merged, and how many are to be left of it. @typedef {{ entries: MemoryEntry[], keep: number }} CondenseLot */

/** @type {MemoryKind[]} */
export const KINDS = ['person', 'event', 'thing', 'promise']
/** The four kinds as the model writes and the page shows them. @type {[RegExp, MemoryKind][]} */
const KIND_WORDS = [
  [/^(人物|角色|人)$/, 'person'],
  [/^(事件|经历|经过|事)$/, 'event'],
  [/^(物品与地点|物品和地点|物品|地点|场所|道具|物|地)$/, 'thing'],
  [/^(约定与伏笔|约定和伏笔|约定|伏笔|承诺|悬念|线索)$/, 'promise'],
]
const REMOVE_WORD = /^(删除|删去|移除|作废)$/
// A line under an entry's title: it takes the place of the numbered entries the request showed (bookFor, condenseRequest).
const MERGE_LINE = /^[-*•]?\s*[@＠]\s*合并\s*[:：]?\s*((?:[#＃]?\s*\d+[\s,，、;；和]*)+)$/

// A book of this many entries at most (a thousand is about a MB on each snapshot: memory-write.mjs thinSnapshots).
export { MAX_ENTRIES }
const TITLE_MAX = 40
const TEXT_MAX = 600
const KEYS_MAX = 12
// One tidy reads this many turns at most: the first on a long story its latest ones; one behind (tidies that failed,
// 边玩边整理 off for a while) the oldest it has not read, and the next ones go on from there until it is caught up.
export const TIDY_FIRST_MAX = 30

/** @type {(value: unknown) => value is Record<string, any>} */
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

/** @param {unknown} title */
export const titleKey = title => String(title ?? '').replace(/\s+/g, '').toLowerCase()
/** @param {unknown} text */
const splitKeys = text =>
  String(text ?? '')
    .split(/[,，、;；/]/)
    .map(key => key.replace(/[「」『』"“”]/g, '').trim())
    .filter(key => key && key.length <= 30)

/**
 * An entry as the book keeps it, or null when it has no title or text.
 * @param {unknown} raw
 * @param {{ keepId?: boolean, archive?: boolean }} [options] - `archive`: from a story archive, its words not cut
 * @returns {MemoryEntry | null}
 */
export function cleanEntry(raw, { keepId = true, archive = false } = {}) {
  if (!isObject(raw)) return null
  const cut = (/** @type {string} */ text, /** @type {number} */ max) => archive ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')
  const title = cut(String(raw.title ?? '').trim(), TITLE_MAX)
  const text = cut(String(raw.text ?? '').trim(), TEXT_MAX)
  if (!title || !text) return null
  const keys = [...new Set((Array.isArray(raw.keys) ? raw.keys.map(String) : splitKeys(raw.keys)).map(key => cut(key.trim(), 100)).filter(key => key && titleKey(key) !== titleKey(title)))].slice(0, KEYS_MAX)
  /** @type {MemoryEntry} */
  const entry = { id: keepId && typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : newId(), kind: KINDS.includes(raw.kind) ? raw.kind : 'event', title, keys, text }
  const story = cleanStory(raw.story)
  if (story) entry.story = story
  const turn = (/** @type {any} */ value) => (Number.isInteger(value) && value >= 0 ? value : undefined)
  if (turn(raw.from) !== undefined) entry.from = raw.from
  if (turn(raw.to) !== undefined) entry.to = Math.max(raw.to, entry.from ?? 0)
  if (raw.pinned === true) entry.pinned = true
  // Written or changed by the player: the model's later notes leave it as it is.
  if (raw.edited === true) entry.edited = true
  return entry
}

// One entry's first line: [类别] 标题 | 关键词, tolerant of the brackets, list marks and bold a model adds.
const HEADER = /^(?:[-*>•]\s*)?\**\s*(?:#\d+\s*)?[[【［]\s*([^\]】］]{1,8}?)\s*[\]】］]\s*\**\s*(.*)$/

/** The notes a plugin gave with an archive, as parseEntries has them: [entry…] or { entries, removed }, of each entry only what a model writes. @param {any} given */
export function cleanNotes(given) {
  const list = (/** @type {unknown} */ value) => (Array.isArray(value) ? value : [])
  const entries = list(Array.isArray(given) ? given : given?.entries).filter(isObject).slice(0, MAX_ENTRIES)
  return { entries: entries.map(({ kind, title, text, keys }) => ({ kind, title, text, keys })), removed: list(given?.removed).map(String) }
}

/**
 * The entries a reply wrote in its <记忆条目> block (the last one), one per [类别] line with its
 * text on the lines below: { entries: [{ kind, title, keys, text }], removed: [title] }, or null
 * when the reply has no such block. Lines it cannot read are skipped.
 * @param {unknown} reply
 * @returns {Required<Pick<MemoryNotes, 'entries' | 'removed'>> | null}
 */
export function parseEntries(reply) {
  let text = String(reply ?? '')
  const open = text.lastIndexOf('<记忆条目>')
  if (open < 0) return null
  text = text.slice(open + '<记忆条目>'.length)
  const close = text.indexOf('</记忆条目>')
  if (close >= 0) text = text.slice(0, close)
  /** @type {NonNullable<MemoryNotes['entries']>} */
  const entries = []
  /** @type {string[]} */
  const removed = []
  /** The entry being read. @type {{ kind: MemoryKind, title: string, keys: string[], lines: string[] } | null} */
  let current = null
  const finish = () => {
    if (current?.title && current.lines.length) {
      const { kind, title, keys } = current
      /** @type {number[]} */
      const merges = []
      const lines = current.lines.filter(line => {
        const found = MERGE_LINE.exec(line)
        if (found) merges.push(.../** @type {string[]} */ (found[1].match(/\d+/g)).map(Number))
        return !found
      })
      const parsed = lines.length ? parseStoryLine(lines[0]) : null
      const story = parsed ?? (lines.length && hasUnparsedAudience(lines[0]) ? { knownBy: [] } : undefined)
      if (parsed) lines.shift()
      if (lines.length) entries.push({ kind, title, keys, text: lines.join('\n'), ...(story ? { story: /** @type {MemoryStory} */ (story) } : {}), ...(merges.length ? { merges } : {}) })
    }
    current = null
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^[.…。、\s]+$/.test(line)) continue
    const header = HEADER.exec(line)
    // A bracket that is not one of the kinds ([第12轮], 【注】) is part of the text.
    const word = header?.[1].replace(/\s+/g, '')
    const kind = header && KIND_WORDS.find(([pattern]) => pattern.test(/** @type {string} */ (word)))?.[1]
    if (kind || (header && REMOVE_WORD.test(/** @type {string} */ (word)))) {
      finish()
      const [title = '', keys = ''] = header[2].replace(/\*+$/, '').split(/\s*[|｜]\s*/)
      const cleanTitle = title.replace(/^\**|\**$/g, '').trim()
      if (kind) current = { kind, title: cleanTitle.slice(0, TITLE_MAX).replace(/[\uD800-\uDBFF]$/, ''), keys: splitKeys(keys), lines: [] }
      else if (cleanTitle) removed.push(cleanTitle)
      continue
    }
    if (current) current.lines.push(line.replace(/^[-*•]\s+/, ''))
  }
  finish()
  return { entries, removed }
}

/**
 * The book after a model's notes: an entry under a title already there takes its place (same id,
 * pinned kept), a new title is added, a removed one goes. Entries the player wrote or changed
 * (`edited`) stay as they are. `locate` gives each changed entry its source turns.
 *
 * An entry with `merges` takes the place of the ones it numbers in `notes.refs` (the ids the request showed in full):
 * they go only once it is in, so a merge that cannot be written loses nothing.
 * @param {MemoryEntry[]} entries
 * @param {MemoryNotes | null | undefined} notes
 * @param {object} [options]
 * @param {(entry: MemoryEntry) => TurnSpan} [options.locate]
 * @param {readonly { title: string }[]} [options.blocked] - titles the player does not want noted again
 * @param {{ skipped?: number, shortened?: boolean }} [options.stats] - told of what was not written: no room for it, or too long
 * @returns {MemoryEntry[]}
 */
export function mergeEntries(entries, notes, { locate = () => ({}), blocked = [], stats = {} } = {}) {
  if (!notes) return entries
  const gone = new Set((notes.removed ?? []).map(titleKey))
  const protectedEntry = (/** @type {MemoryEntry} */ entry) => !storyVisible(entry.story) || entry.edited || entry.pinned || entry.source === 'plugin'
  const unique = (/** @type {string} */ key) => entries.filter(e => titleKey(e.title) === key).length === 1
  const book = entries.filter(entry => protectedEntry(entry) || !gone.has(titleKey(entry.title)) || !unique(titleKey(entry.title)))
  const refs = notes.refs ?? []
  const shown = new Set(refs)
  // Merges first: the room they make is there for the new ones.
  for (const note of [...(notes.entries ?? [])].sort((a, b) => Number(Boolean(b.merges)) - Number(Boolean(a.merges)))) {
    const fresh = cleanEntry({ ...note, from: undefined, to: undefined }, { keepId: false })
    if (!fresh) continue
    const key = titleKey(fresh.title)
    const matches = book.filter(e => titleKey(e.title) === key)
    if (blocked.some(e => titleKey(e.title) === key) || matches.length > 1 ||
        matches.some(e => e.edited || e.source === 'plugin' || e.kind !== fresh.kind)) continue
    const at = book.indexOf(matches[0])
    const sources = new Set((note.merges ?? []).map(number => refs[number - 1]).filter(Boolean))
    const merging = book.filter(e => sources.has(e.id) && !protectedEntry(e))
    // Nothing left of what it was made from (a number made up, an entry changed meanwhile), or its title is another
    // entry's whose text the model has not seen: not written, and nothing goes.
    if (note.merges && (merging.length < 1 || (at >= 0 && (!shown.has(book[at].id) || book[at].pinned)))) continue
    if (at < 0 && !merging.length && book.length >= MAX_ENTRIES) {
      stats.skipped = (stats.skipped ?? 0) + 1
      continue
    }
    const merged = at >= 0 ? { ...book[at], kind: fresh.kind, keys: fresh.keys, text: fresh.text } : fresh
    const story = mergeModelStory(book[at]?.story, fresh.story)
    if (story) merged.story = story
    else delete merged.story
    const spans = merging.length ? [...merging, ...(at >= 0 ? [book[at]] : [])].filter(e => e.from !== undefined) : []
    const found = !merging.length ? locate(merged)
      : spans.length ? { from: Math.min(...spans.map(e => /** @type {number} */ (e.from))), to: Math.max(...spans.map(e => /** @type {number} */ (e.to ?? e.from))) } : {}
    if (found.from !== undefined) Object.assign(merged, { from: found.from, to: found.to })
    // Include the revision metadata that the host will stamp, not just plain text.
    const stamped = stampMemory({ ...merged, source: 'compaction' }, [book[at]], fresh.id, new Date().toISOString())
    if (Buffer.byteLength(JSON.stringify(stamped)) > 4096 || fresh.text !== String(note.text ?? '').trim()) {
      stats.shortened = true
      continue
    }
    if (at >= 0 && !merging.length && JSON.stringify(merged) === JSON.stringify(book[at])) continue
    const target = at >= 0 ? book[at].id : null
    // A merged one stands where the first of its sources stood.
    const place = at >= 0 ? at : merging.length ? book.indexOf(merging[0]) : book.length
    book.splice(place, at >= 0 ? 1 : 0, merged)
    for (const source of merging) if (source.id !== target) book.splice(book.indexOf(source), 1)
  }
  return book
}

/**
 * The turns on `path` as numbers and texts: [{ turn, id, text }], `id` the player's message.
 * Numbered as storyTurns counts them (an imported story's turns before its root first); hidden
 * rounds keep their number but are left out.
 * @param {StoryNode[]} path
 * @returns {TurnText[]}
 */
export function turnTexts(path) {
  let turn = path[0]?.compaction?.imported ? Number(path[0].compaction.turns) || 0 : 0
  const turns = []
  path.forEach((node, index) => {
    if (node.role !== 'user') return
    turn++
    const reply = path[index + 1]
    if (node.hidden || reply?.hidden) return
    // 删除: one side of a turn can go; the turn keeps its number.
    const user = node.deleted ? '' : node.text ?? ''
    const answer = reply?.deleted ? '' : reply?.text ?? ''
    if (user || answer) turns.push({ turn, id: node.id, user, reply: answer })
  })
  return turns
}

/** The keys an entry is found by: its title and its keys, two characters or more. @param {MemoryEntry} entry */
const keysOf = entry => [entry.title, ...(entry.keys ?? [])].map(key => key.toLowerCase()).filter(key => key.length >= 2)

/**
 * Where an entry comes from: the first and last of `turns` (turnTexts) that name it, within
 * `range` ({ from, to }) when given; none named, the range itself.
 * @param {MemoryEntry} entry
 * @param {TurnText[]} turns
 * @param {{ from: number, to: number } | null} [range]
 * @returns {TurnSpan}
 */
export function locateEntry(entry, turns, range = null) {
  const keys = keysOf(entry)
  const inRange = range ? turns.filter(item => item.turn >= range.from && item.turn <= range.to) : turns
  const hits = inRange.filter(item => {
    const text = `${item.user}\n${item.reply}`.toLowerCase()
    return keys.some(key => text.includes(key))
  })
  if (hits.length) return { from: hits[0].turn, to: /** @type {TurnText} */ (hits.at(-1)).turn }
  return range ? { from: range.from, to: range.to } : {}
}

/**
 * `locate` for mergeEntries: a new entry is placed where it is named among the turns this write
 * read (`range`), else on all of them; one already in the book keeps its first turn and now
 * reaches to the last.
 * @param {TurnText[]} turns
 * @param {{ from: number, to: number }} range
 * @returns {(entry: MemoryEntry) => TurnSpan}
 */
export function placeEntries(turns, range) {
  return entry => {
    const found = locateEntry(entry, turns, range)
    if (entry.from === undefined) return found
    return { from: Math.min(entry.from, found.from ?? entry.from), to: Math.max(entry.to ?? entry.from, found.to ?? entry.from) }
  }
}

export { memoryOf } from './memory-snapshot.mjs'

/** A snapshot as nodes keep it. @param {MemoryEntry[]} entries @param {{ turns: number, model?: string | null, by: MemorySnapshot['by'] }} how */
export function snapshotOf(entries, { turns, model = null, by }) {
  return { entries, turns, at: new Date().toISOString(), model, by }
}

/** The keys (recallKey) of what was recalled since the latest compaction. @param {StoryNode[]} path @returns {Set<string>} */
export function recalledSince(path) {
  const ids = new Set()
  const start = path.findLastIndex(node => node.compaction) + 1
  for (const node of withoutHidden(path.slice(start))) for (const id of node.recalled ?? []) ids.add(id)
  return ids
}

const FORMAT = `格式：每条第一行是「[类别] 标题 | 关键词」，下面一行起是正文。例如：
[人物] 林雪 | 林雪, 雪儿, 班长
学生会长，表面冷淡；在天台承认讨厌被叫"会长"。答应过文化祭后陪{{user}}去看海。
[约定] 看海之约 | 看海, 海边, 文化祭
文化祭结束后的周末，{{user}}和林雪约好一起去看海，还没有去。

- 类别只用这四种：人物、事件、物品与地点、约定与伏笔。
- 标题简短，一件事一个标题。关键词写这件事以后在对话里会怎么被提到：人名、别名、称呼、地名、物品名，用逗号隔开。
- 正文写具体的事实：发生了什么、说过的原话、约定、物品的来历和去向、地点的样子，一两句到一小段，不超过 150 字。
- 不要记变量和数值（好感度、金钱、物品数量这些另有记录），不要记文风，不要评论。
${STORY_HINT}`

/** The existing book for the model: titles, with the people's entries in full (they are rewritten as they change). @param {MemoryEntry[] | { text: string }} entries */
function existingNote(entries) {
  // Made for this tidy already (bookFor).
  if (!Array.isArray(entries)) return entries.text
  entries = entries.filter(entry => storyVisible(entry.story))
  if (!entries.length) return '记忆簿现在是空的。'
  const people = entries.filter(entry => entry.kind === 'person')
  const others = entries.filter(entry => entry.kind !== 'person')
  return [
    '记忆簿里已经有这些条目（同一件事沿用原标题，写出来就整条替换；没有变化的不用再写；已经不成立的写一行「[删除] 标题」）：',
    ...people.map(entry => `[人物] ${entry.title} | ${(entry.keys ?? []).join(', ')}\n${storyLabel(entry.story)}${entry.text}`),
    others.length ? `其他条目的标题：${others.map(entry => `${storyLabel(entry.story)}[${KIND_LABELS[entry.kind]}] ${entry.title}`).join('；')}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

// Entries a tidy may merge away: what the model may read, and neither the player's own nor a plugin's.
/** @param {MemoryEntry} entry */
const mergeable = entry => storyVisible(entry.story) && !entry.edited && !entry.pinned && entry.source !== 'plugin'
/** @param {MemoryEntry} entry @param {number} number */
const numbered = (entry, number) => `#${number} [${KIND_LABELS[entry.kind]}] ${entry.title} | ${(entry.keys ?? []).join(', ')}\n${storyLabel(entry.story)}${entry.text}`

// From this many entries on, a tidy also looks at this many of the old ones, a different lot each time.
const REVIEW_FROM = 40
const REVIEW_EACH = 20
// More people than this: only those these turns name are given in full (the rest by title), the request stays short.
const PEOPLE_FULL = 40

/**
 * The book for one 边玩边整理 of `turns`: as existingNote gives it, and from REVIEW_FROM entries on, a few old ones in
 * full and by number, to be merged where they are over or say the same. → { text, refs } (refs: the ids by number).
 * @param {MemoryEntry[]} entries
 * @param {TurnText[]} turns
 * @param {number} [seed] - another one, another lot of the old
 */
export function bookFor(entries, turns, seed = 0) {
  const visible = entries.filter(entry => storyVisible(entry.story))
  if (visible.length < REVIEW_FROM) return { text: existingNote(entries), refs: [] }
  const story = turns.map(item => `${item.user}\n${item.reply}`).join('\n').toLowerCase()
  const named = (/** @type {MemoryEntry} */ entry) => keysOf(entry).some(key => story.includes(key))
  const people = visible.filter(entry => entry.kind === 'person')
  const full = people.length > PEOPLE_FULL ? people.filter(named).slice(0, PEOPLE_FULL) : people
  const old = visible.filter(entry => entry.kind !== 'person' && mergeable(entry)).sort((a, b) => (a.from ?? 0) - (b.from ?? 0))
  const lots = Math.ceil(old.length / REVIEW_EACH)
  const lot = lots ? seed % lots : 0
  const review = old.slice(lot * REVIEW_EACH, (lot + 1) * REVIEW_EACH)
  const shown = [...full, ...review]
  const inFull = new Set(shown)
  const others = visible.filter(entry => !inFull.has(entry))
  const text = [
    '记忆簿里已经有这些条目（同一件事沿用原标题，写出来就整条替换；没有变化的不用再写；已经不成立的写一行「[删除] 标题」）：',
    ...full.map((entry, index) => numbered(entry, index + 1)),
    others.length ? `其他条目的标题：${others.map(entry => `${storyLabel(entry.story)}[${KIND_LABELS[entry.kind]}] ${entry.title}`).join('；')}` : '',
    review.length ? `下面是一些较早的条目，顺便看看有没有该合并的：说的是同一件事的、一件事分成好几条的、已经了结或被后来的事取代的，合并成一条。各自独立、以后还可能单独提到的不要动，没有该合并的就不管。\n${MERGE_HOW}` : '',
    ...review.map((entry, index) => numbered(entry, full.length + index + 1)),
  ]
  return { text: text.filter(Boolean).join('\n'), refs: shown.map(entry => entry.id) }
}

const MERGE_HOW = `合并的写法：写一条新条目，标题下一行写「@合并 #编号 #编号」，列出被它代替的条目，再下一行起写正文。例如：
[事件] 渡口风波 | 渡口, 船夫, 失窃
@合并 #3 #5
船夫的船被偷，三天后在下游找到，偷船的是他侄子。
被代替的条目会自动去掉，不用再写「[删除]」。正文要留住还有用的事实：结果、原话、约定、物品现在在谁手里。`

/** 合并条目: this many entries at most are read in one call, and none of them is cut from its kind and its time. */
export const CONDENSE_EACH = 50

/**
 * How a book of `entries` comes to `target`: the ones that can be merged in lots of CONDENSE_EACH (by kind, then in
 * story order), each with how many are to be left of it. → { lots: [{ entries, keep }], kept, least }: `kept` the ones
 * no merge may touch, `least` the smallest number that can be asked for.
 * @param {MemoryEntry[]} entries
 * @param {number} target
 * @returns {{ lots: CondenseLot[], kept: number, least: number }}
 */
export function condensePlan(entries, target) {
  const free = entries.filter(mergeable)
  const kept = entries.length - free.length
  const least = kept + Math.min(free.length, KINDS.filter(kind => free.some(entry => entry.kind === kind)).length)
  /** @type {CondenseLot[]} */
  const lots = []
  for (const kind of KINDS) {
    const own = free.filter(entry => entry.kind === kind).sort((a, b) => (a.from ?? 0) - (b.from ?? 0))
    const count = Math.ceil(own.length / CONDENSE_EACH)
    for (let i = 0; i < count; i++) lots.push(/** @type {CondenseLot} */ ({ entries: own.slice(Math.round((i * own.length) / count), Math.round(((i + 1) * own.length) / count)) }))
  }
  const share = free.length ? Math.max(0, target - kept) / free.length : 1
  for (const lot of lots) lot.keep = Math.min(lot.entries.length, Math.max(1, Math.floor(lot.entries.length * share)))
  // Rounded down each: what is left over goes to the lots that lose the most.
  let spare = target - kept - lots.reduce((sum, lot) => sum + lot.keep, 0)
  for (const lot of [...lots].sort((a, b) => (b.entries.length - b.keep) - (a.entries.length - a.keep))) {
    if (spare <= 0) break
    if (lot.keep < lot.entries.length) { lot.keep++; spare-- }
  }
  return { lots: lots.filter(lot => lot.keep < lot.entries.length), kept, least }
}

/**
 * The merges a reply wrote for a lot, up to how few it is to come to: a model that merges on and on is not followed.
 * @template {{ merges?: number[] }} Note
 * @param {Note[]} notes
 * @param {CondenseLot} lot
 */
export function mergesWithin(notes, lot) {
  let left = lot.entries.length
  const gone = new Set()
  return notes.filter(note => {
    const sources = [...new Set(note.merges ?? [])].filter(number => number >= 1 && number <= lot.entries.length && !gone.has(number))
    if (sources.length < 2 || left <= lot.keep || left - sources.length + 1 < Math.floor(lot.keep * 0.8)) return false
    left -= sources.length - 1
    for (const number of sources) gone.add(number)
    return true
  })
}

/** 合并条目, one lot of it: { system, user }. The numbers are the lot's own, from 1. @param {ChatNames} names @param {MemoryEntry[]} entries @param {number} keep */
export function condenseRequest(names, entries, keep) {
  return {
    system: replaceMacros('你在帮一部长篇互动小说精简「记忆簿」：把相关的旧条目合并起来，条目变少，事实尽量不丢。只整理，不续写，不评论，不添加条目里没有的事。', names),
    user: replaceMacros(
      `下面是记忆簿里的 ${entries.length} 条，合并之后大约留 ${keep} 条。

${entries.map((entry, index) => numbered(entry, index + 1)).join('\n')}

怎么合并：
- 先并说同一件事的、前后相连的、已经了结或被后来的事取代的；还不够，再把同一段剧情、同一个地方的小事并成一条。
- 不同的主要人物不要并成一条；很少出现的路人可以并成「某地的几个人」这样一条。
- 还没了结的约定和伏笔、角色现在的状态和关系，尽量原样留着。
- 标题要能看出合并后说的是什么；关键词收全各条里的人名、别名、地名和物品名，最多 12 个。
- 正文不超过 400 字。
- 只写合并出来的新条目。没有列进「@合并」的条目会原样保留，不用再写一遍。

${MERGE_HOW}

类别只用这四种：人物、事件、物品与地点、约定与伏笔。
${STORY_HINT}

${PLACED}`,
      names,
    ),
  }
}

// Where the entries go, said in the format when a preset's asks take the place of the words that said it (plans/57).
const PLACED = '把结果放在 <记忆条目> 和 </记忆条目> 之间，只输出这一段。'
/** The format a request ends with (never replaced): where they go when the words before do not say it, the line format, the book now. @param {MemoryEntry[] | { text: string }} entries @param {PresetAsk | null} ask */
const formatOf = (entries, ask) => `${ask?.replace ? `${PLACED}\n\n` : ''}${FORMAT}\n\n${existingNote(entries)}`

/**
 * What the compaction's request adds after asking for the archive (recap.mjs summaryInstruction).
 * @param {ChatNames} names
 * @param {MemoryEntry[] | { text: string }} entries
 * @param {PresetAsk | null} [ask] - the preset's 记忆要求 (task-asks.mjs presetAsk), or null: added after the words, or in their place.
 */
export function memoryRequest(names, entries, ask = null) {
  return replaceMacros(
    `另外，在 </剧情存档> 之后，再写一段 <记忆条目>，放在 <记忆条目> 和 </记忆条目> 之间：${assembleTask({ what: '把这段剧情里以后可能用得上的具体事实记成一条条。压缩之后这些细节会从上下文里消失，以后提到时靠它们找回来。人物条目按最新情况重写。', ask: /** @type {any} */ (ask), format: `${FORMAT}\n\n${existingNote(entries)}`, joiner: '\n\n' })}`,
    names,
  )
}

/**
 * The request for an archive's entries alone, when the archive came without them: the same
 * history, then this.
 * @param {ChatNames} names
 * @param {MemoryEntry[] | { text: string }} entries
 * @param {PresetAsk | null} [ask]
 */
export function memoryOnlyInstruction(names, entries, ask = null) {
  return replaceMacros(
    `【暂停扮演：整理记忆】
这一条不是剧情，是系统请求，请不要续写故事。
${assembleTask({ what: '请把上面这段剧情里以后可能用得上的具体事实记成一条条记忆，放在 <记忆条目> 和 </记忆条目> 之间，只输出这一段。', ask: /** @type {any} */ (ask), format: formatOf(entries, ask), joiner: '\n\n' })}`,
    names,
  )
}

/**
 * 边玩边整理 by the chat's model: its history, then this, about the last `turns` turns.
 * @param {ChatNames} names
 * @param {MemoryEntry[] | { text: string }} entries
 * @param {number} turns
 * @param {string} firstInput - what the player said in the first of them.
 * @param {string | null} [lastInput] - the last of them, when they stop before the latest turn (catching up).
 * @param {PresetAsk | null} [ask]
 */
export function tidyInContext(names, entries, turns, firstInput, lastInput = null, ask = null) {
  const which = lastInput === null
    ? `最近 ${turns} 轮（从{{user}}说「${String(firstInput).slice(0, 40)}」那一轮开始）`
    : `从{{user}}说「${String(firstInput).slice(0, 40)}」那一轮开始、到{{user}}说「${String(lastInput).slice(0, 40)}」那一轮为止的 ${turns} 轮（之后的剧情这次不用管）`
  return replaceMacros(
    `【暂停扮演：整理记忆】
这一条不是剧情，是系统请求，请不要续写故事。
${assembleTask({ what: `请只整理${which}里以后可能用得上的具体事实，记成一条条记忆，放在 <记忆条目> 和 </记忆条目> 之间，只输出这一段。人物条目按${lastInput === null ? '最新' : '这几轮里的'}情况重写。`, ask: /** @type {any} */ (ask ? { ...ask, text: ask.replace ? `只整理${which}。\n${ask.text}` : ask.text } : null), format: formatOf(entries, ask), joiner: '\n\n' })}`,
    names,
  )
}

/**
 * 边玩边整理 by the helper model, which reads only these turns: { system, user }.
 * @param {ChatNames} names
 * @param {MemoryEntry[] | { text: string }} entries
 * @param {TurnText[]} turns
 * @param {boolean} [latest] - they are the latest turns (else the oldest not yet read, catching up).
 * @param {PresetAsk | null} [ask]
 */
export function tidyRequest(names, entries, turns, latest = true, ask = null) {
  const story = turns.map(item => `〔第 ${item.turn} 轮〕\n【{{user}}】${item.user.trim()}\n【{{char}}】${item.reply.trim()}`).join('\n\n')
  return {
    system: replaceMacros('你在帮一部长篇互动小说整理「记忆簿」：从剧情原文里把以后可能用得上的具体事实记成一条条，供以后的章节查阅。只整理，不续写，不评论。', names),
    user: replaceMacros(
      `${existingNote(entries)}

下面是${latest ? `最近 ${turns.length} 轮` : `第 ${turns[0]?.turn}–${turns.at(-1)?.turn} 轮`}的原文（{{user}}是玩家，{{char}}一方是角色和叙述）：

<原文>
${story}
</原文>

${assembleTask({ what: '把这几轮里以后可能用得上的具体事实记成一条条记忆，放在 <记忆条目> 和 </记忆条目> 之间，只输出这一段。人物条目按最新情况重写。', ask: /** @type {any} */ (ask), format: `${ask?.replace ? `${PLACED}\n\n` : ''}${FORMAT}`, joiner: '\n\n' })}`,
      names,
    ),
  }
}

/** The book as a SillyTavern world file: each entry by its title and keys, the pinned ones always on. @param {MemoryEntry[]} entries @param {string} name */
export function memoryWorldFile(entries, name) {
  return {
    name,
    entries: Object.fromEntries(
      entries.map((entry, index) => [
        index,
        {
          uid: index,
          key: [entry.title, ...(entry.keys ?? [])],
          keysecondary: [],
          comment: `${KIND_LABELS[entry.kind]}｜${entry.title}`,
          content: storyLabel(entry.story) + entry.text,
          constant: storyVisible(entry.story) && entry.pinned === true,
          selective: true,
          disable: !storyVisible(entry.story),
          order: 100,
          position: 0,
        },
      ]),
    ),
  }
}
