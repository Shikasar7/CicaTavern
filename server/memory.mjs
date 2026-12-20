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

export const KINDS = ['person', 'event', 'thing', 'promise']
/** The four kinds as the model writes and the page shows them. */
const KIND_WORDS = [
  [/^(人物|角色|人)$/, 'person'],
  [/^(事件|经历|经过|事)$/, 'event'],
  [/^(物品与地点|物品和地点|物品|地点|场所|道具|物|地)$/, 'thing'],
  [/^(约定与伏笔|约定和伏笔|约定|伏笔|承诺|悬念|线索)$/, 'promise'],
]
const REMOVE_WORD = /^(删除|删去|移除|作废)$/

// A book of this many entries at most (a few hundred is tens of KB on each snapshot).
export { MAX_ENTRIES }
const TITLE_MAX = 40
const TEXT_MAX = 600
const KEYS_MAX = 12
// One tidy reads this many turns at most: the first on a long story its latest ones; one behind (tidies that failed,
// 边玩边整理 off for a while) the oldest it has not read, and the next ones go on from there until it is caught up.
export const TIDY_FIRST_MAX = 30

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)

export const titleKey = title => String(title ?? '').replace(/\s+/g, '').toLowerCase()
const splitKeys = text =>
  String(text ?? '')
    .split(/[,，、;；/]/)
    .map(key => key.replace(/[「」『』"“”]/g, '').trim())
    .filter(key => key && key.length <= 30)

/** An entry as the book keeps it, or null when it has no title or text. */
export function cleanEntry(raw, { keepId = true, archive = false } = {}) {
  if (!isObject(raw)) return null
  const cut = (text, max) => archive ? text : text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '')
  const title = cut(String(raw.title ?? '').trim(), TITLE_MAX)
  const text = cut(String(raw.text ?? '').trim(), TEXT_MAX)
  if (!title || !text) return null
  const keys = [...new Set((Array.isArray(raw.keys) ? raw.keys.map(String) : splitKeys(raw.keys)).map(key => cut(key.trim(), 100)).filter(key => key && titleKey(key) !== titleKey(title)))].slice(0, KEYS_MAX)
  const entry = { id: keepId && typeof raw.id === 'string' && /^[\w-]{1,64}$/.test(raw.id) ? raw.id : newId(), kind: KINDS.includes(raw.kind) ? raw.kind : 'event', title, keys, text }
  const story = cleanStory(raw.story)
  if (story) entry.story = story
  const turn = value => (Number.isInteger(value) && value >= 0 ? value : undefined)
  if (turn(raw.from) !== undefined) entry.from = raw.from
  if (turn(raw.to) !== undefined) entry.to = Math.max(raw.to, entry.from ?? 0)
  if (raw.pinned === true) entry.pinned = true
  // Written or changed by the player: the model's later notes leave it as it is.
  if (raw.edited === true) entry.edited = true
  return entry
}

// One entry's first line: [类别] 标题 | 关键词, tolerant of the brackets, list marks and bold a model adds.
const HEADER = /^(?:[-*>•]\s*)?\**\s*[[【［]\s*([^\]】］]{1,8}?)\s*[\]】］]\s*\**\s*(.*)$/

/**
 * The entries a reply wrote in its <记忆条目> block (the last one), one per [类别] line with its
 * text on the lines below: { entries: [{ kind, title, keys, text }], removed: [title] }, or null
 * when the reply has no such block. Lines it cannot read are skipped.
 */
export function parseEntries(reply) {
  let text = String(reply ?? '')
  const open = text.lastIndexOf('<记忆条目>')
  if (open < 0) return null
  text = text.slice(open + '<记忆条目>'.length)
  const close = text.indexOf('</记忆条目>')
  if (close >= 0) text = text.slice(0, close)
  const entries = []
  const removed = []
  let current = null
  const finish = () => {
    if (current?.title && current.lines.length) {
      const { kind, title, keys, lines } = current
      const parsed = parseStoryLine(lines[0])
      const story = parsed ?? (hasUnparsedAudience(lines[0]) ? { knownBy: [] } : undefined)
      if (parsed) lines.shift()
      if (lines.length) entries.push({ kind, title, keys, text: lines.join('\n'), ...(story ? { story } : {}) })
    }
    current = null
  }
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line || /^[.…。、\s]+$/.test(line)) continue
    const header = HEADER.exec(line)
    // A bracket that is not one of the kinds ([第12轮], 【注】) is part of the text.
    const word = header?.[1].replace(/\s+/g, '')
    const kind = header && KIND_WORDS.find(([pattern]) => pattern.test(word))?.[1]
    if (kind || (header && REMOVE_WORD.test(word))) {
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
 */
export function mergeEntries(entries, notes, { locate = () => ({}), blocked = [], stats = {} } = {}) {
  if (!notes) return entries
  const gone = new Set((notes.removed ?? []).map(titleKey))
  const protectedEntry = entry => !storyVisible(entry.story) || entry.edited || entry.pinned || entry.source === 'plugin'
  const unique = key => entries.filter(e => titleKey(e.title) === key).length === 1
  const book = entries.filter(entry => protectedEntry(entry) || !gone.has(titleKey(entry.title)) || !unique(titleKey(entry.title)))
  for (const note of notes.entries ?? []) {
    const fresh = cleanEntry({ ...note, from: undefined, to: undefined }, { keepId: false })
    if (!fresh) continue
    const key = titleKey(fresh.title)
    const matches = book.filter(e => titleKey(e.title) === key)
    if (blocked.some(e => titleKey(e.title) === key) || matches.length > 1 ||
        matches.some(e => e.edited || e.source === 'plugin' || e.kind !== fresh.kind)) continue
    const at = book.indexOf(matches[0])
    if (at < 0 && book.length >= MAX_ENTRIES) {
      stats.skipped = (stats.skipped ?? 0) + 1
      continue
    }
    const merged = at >= 0 ? { ...book[at], kind: fresh.kind, keys: fresh.keys, text: fresh.text } : fresh
    const story = mergeModelStory(book[at]?.story, fresh.story)
    if (story) merged.story = story
    else delete merged.story
    const found = locate(merged)
    if (found.from !== undefined) Object.assign(merged, { from: found.from, to: found.to })
    // Include the revision metadata that the host will stamp, not just plain text.
    const stamped = stampMemory({ ...merged, source: 'compaction' }, [book[at]], fresh.id, new Date().toISOString())
    if (Buffer.byteLength(JSON.stringify(stamped)) > 4096 || fresh.text !== String(note.text ?? '').trim()) {
      stats.shortened = true
      continue
    }
    if (at >= 0 && JSON.stringify(merged) === JSON.stringify(book[at])) continue
    if (at >= 0) book[at] = merged
    else book.push(merged)
  }
  return book
}

/**
 * The turns on `path` as numbers and texts: [{ turn, id, text }], `id` the player's message.
 * Numbered as storyTurns counts them (an imported story's turns before its root first); hidden
 * rounds keep their number but are left out.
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

/** The keys an entry is found by: its title and its keys, two characters or more. */
const keysOf = entry => [entry.title, ...(entry.keys ?? [])].map(key => key.toLowerCase()).filter(key => key.length >= 2)

/**
 * Where an entry comes from: the first and last of `turns` (turnTexts) that name it, within
 * `range` ({ from, to }) when given; none named, the range itself.
 */
export function locateEntry(entry, turns, range = null) {
  const keys = keysOf(entry)
  const inRange = range ? turns.filter(item => item.turn >= range.from && item.turn <= range.to) : turns
  const hits = inRange.filter(item => {
    const text = `${item.user}\n${item.reply}`.toLowerCase()
    return keys.some(key => text.includes(key))
  })
  if (hits.length) return { from: hits[0].turn, to: hits.at(-1).turn }
  return range ? { from: range.from, to: range.to } : {}
}

/**
 * `locate` for mergeEntries: a new entry is placed where it is named among the turns this write
 * read (`range`), else on all of them; one already in the book keeps its first turn and now
 * reaches to the last.
 */
export function placeEntries(turns, range) {
  return entry => {
    const found = locateEntry(entry, turns, range)
    if (entry.from === undefined) return found
    return { from: Math.min(entry.from, found.from ?? entry.from), to: Math.max(entry.to ?? entry.from, found.to ?? entry.from) }
  }
}

export { memoryOf } from './memory-snapshot.mjs'

/** A snapshot as nodes keep it. */
export function snapshotOf(entries, { turns, model = null, by }) {
  return { entries, turns, at: new Date().toISOString(), model, by }
}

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

/** The existing book for the model: titles, with the people's entries in full (they are rewritten as they change). */
function existingNote(entries) {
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

// Where the entries go, said in the format when a preset's asks take the place of the words that said it (plans/57).
const PLACED = '把结果放在 <记忆条目> 和 </记忆条目> 之间，只输出这一段。'
/** The format a request ends with (never replaced): where they go when the words before do not say it, the line format, the book now. */
const formatOf = (entries, ask) => `${ask?.replace ? `${PLACED}\n\n` : ''}${FORMAT}\n\n${existingNote(entries)}`

/**
 * What the compaction's request adds after asking for the archive (recap.mjs summaryInstruction).
 * @param ask - the preset's 记忆要求 (task-asks.mjs presetAsk), or null: added after the words, or in their place.
 */
export function memoryRequest(names, entries, ask = null) {
  return replaceMacros(
    `另外，在 </剧情存档> 之后，再写一段 <记忆条目>，放在 <记忆条目> 和 </记忆条目> 之间：${assembleTask({ what: '把这段剧情里以后可能用得上的具体事实记成一条条。压缩之后这些细节会从上下文里消失，以后提到时靠它们找回来。人物条目按最新情况重写。', ask, format: `${FORMAT}\n\n${existingNote(entries)}`, joiner: '\n\n' })}`,
    names,
  )
}

/**
 * The request for an archive's entries alone, when the archive came without them: the same
 * history, then this.
 */
export function memoryOnlyInstruction(names, entries, ask = null) {
  return replaceMacros(
    `【暂停扮演：整理记忆】
这一条不是剧情，是系统请求，请不要续写故事。
${assembleTask({ what: '请把上面这段剧情里以后可能用得上的具体事实记成一条条记忆，放在 <记忆条目> 和 </记忆条目> 之间，只输出这一段。', ask, format: formatOf(entries, ask), joiner: '\n\n' })}`,
    names,
  )
}

/** 边玩边整理 by the chat's model: its history, then this, about the last `turns` turns. */
/** @param lastInput - the last of them, when they stop before the latest turn (catching up). */
export function tidyInContext(names, entries, turns, firstInput, lastInput = null, ask = null) {
  const which = lastInput === null
    ? `最近 ${turns} 轮（从{{user}}说「${String(firstInput).slice(0, 40)}」那一轮开始）`
    : `从{{user}}说「${String(firstInput).slice(0, 40)}」那一轮开始、到{{user}}说「${String(lastInput).slice(0, 40)}」那一轮为止的 ${turns} 轮（之后的剧情这次不用管）`
  return replaceMacros(
    `【暂停扮演：整理记忆】
这一条不是剧情，是系统请求，请不要续写故事。
${assembleTask({ what: `请只整理${which}里以后可能用得上的具体事实，记成一条条记忆，放在 <记忆条目> 和 </记忆条目> 之间，只输出这一段。人物条目按${lastInput === null ? '最新' : '这几轮里的'}情况重写。`, ask: ask ? { ...ask, text: ask.replace ? `只整理${which}。\n${ask.text}` : ask.text } : null, format: formatOf(entries, ask), joiner: '\n\n' })}`,
    names,
  )
}

/** 边玩边整理 by the helper model, which reads only these turns: { system, user }. */
/** @param latest - they are the latest turns (else the oldest not yet read, catching up). */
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

${assembleTask({ what: '把这几轮里以后可能用得上的具体事实记成一条条记忆，放在 <记忆条目> 和 </记忆条目> 之间，只输出这一段。人物条目按最新情况重写。', ask, format: `${ask?.replace ? `${PLACED}\n\n` : ''}${FORMAT}`, joiner: '\n\n' })}`,
      names,
    ),
  }
}

/** The book as a SillyTavern world file: each entry by its title and keys, the pinned ones always on. */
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
