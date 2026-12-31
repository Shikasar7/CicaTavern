// @ts-check
// Manual context compaction. The model that wrote the story (its cache still
// warm) summarises it from a throwaway fork of the session; the next turn then
// starts a new session on the same frozen prefix, carrying that summary plus the
// last few turns verbatim. Nothing in the tree is deleted: turns before the
// compaction still fork from the old session.
import { replaceMacros } from './prompt.mjs'
import { assembleTask } from './task-asks.mjs'
import { pictureNote } from './chat-pictures.mjs'
import { withoutHidden } from '../web/shared/hide-floors.js'

export { withoutHidden }

/** @import { ChatNames, CompactionRecord, StoryNode } from '../types/chat.d.ts' */
/** A message of the story as far as its words go: a floor, or a turn from before an import, which has no more. @typedef {StoryNode | { id?: string, role: 'user' | 'assistant', text: string }} Told */

/** `format` of an exported story archive (see chats.mjs exportStory). */
export const STORY_FORMAT = 'agent-tavern-story'

/** Turns copied verbatim after the summary, so the voice carries over. */
export const RECENT_TURNS = 2
/** Fewer turns than this since the last compaction: not worth a summary call. */
export const MIN_TURNS = 2

// The archive's request in its parts (task-asks.mjs puts them together): what it is (fixed), what to write (a preset may
// replace it, plans/57), the output format (never replaced: the archive is read by its tags).
const ARCHIVE_HEAD = `【暂停扮演：剧情存档】
这一条不是剧情，是系统请求，请不要续写故事。
故事要换到新的上下文里继续，之前的对话记录会被这份存档代替。`
const ARCHIVE_WHAT = `请为接着写的作者写一份剧情存档，包括：

1. 人物：出场过的重要人物——身份，性格和说话方式的要点，与{{user}}的关系及其变化，当前处境。
2. 经过：按时间顺序列出关键事件。保留具体细节：地点、物品、数字、约定，以及值得记住的台词原话。
3. 未完的线：伏笔、悬念、承诺、还没解决的冲突。
4. 当前场景：时间、地点、在场人物、正在发生什么、气氛。
5. 文风：叙述的人称、节奏和惯用手法，以及{{char}}一方说话的腔调，方便保持一致。

不要写变量、数值和状态栏（另有记录），不要评论，不要续写。用简体中文。篇幅和剧情量相称：只有几轮时几百字就够，长篇剧情一般不超过 4000 字。`
const ARCHIVE_FORMAT = '只输出存档本身，放在 <剧情存档> 和 </剧情存档> 之间。'

/**
 * @param {ChatNames} names
 * @param {string} [extra] - more to write after the archive (长期记忆's entries, memory.mjs memoryRequest), or ''.
 * @param {string} [note] - the player's 附加提示词 for it (context.mjs toolNote), before the format, or ''.
 * @param {any} [ask] - the preset's asks for it (task-asks.mjs presetAsk), or null.
 */
export function summaryInstruction(names, extra = '', note = '', ask = null) {
  const text = replaceMacros(`${ARCHIVE_HEAD}${assembleTask({ what: ARCHIVE_WHAT, ask, note, format: ARCHIVE_FORMAT })}`, names)
  return extra ? `${text.replace(/只输出存档本身，(放在 <剧情存档> 和 <\/剧情存档> 之间。)$/, '先写存档，$1')}\n\n${extra}` : text
}

const DIRECT_HEAD = `【这一条是系统请求，不要回答之前的问题】
这段对话要换到新的上下文里继续，之前的记录会被这份摘要代替。`
const DIRECT_WHAT = `请写一份摘要，包括：

1. 用户想做什么、问过什么。
2. 已经得出的结论和答案，保留具体的名称、数字和代码要点。
3. 用户附过的文件讲了什么；用工具读过、改过哪些文件（写出路径），各是什么情况。
4. 还没解决的问题。

篇幅和对话量相称，不要评论。`
const DIRECT_FORMAT = '只输出摘要本身，放在 <剧情存档> 和 </剧情存档> 之间。'

/** The same for 直连对话: a conversation to carry on, not a story. The tags are the ones the archive is read by. @param {string} [note] @param {any} [ask] */
export function directSummaryInstruction(note = '', ask = null) {
  // As it was before asks: the player's note on lines of its own, the format straight after the words.
  const body = !ask && !note ? `${DIRECT_WHAT}${DIRECT_FORMAT}` : assembleTask({ what: DIRECT_WHAT, ask, note, format: DIRECT_FORMAT })
  return `${DIRECT_HEAD}${body}`
}

// The parts summaryInstruction asks for, as headings: an archive written without its tags still has them.
const heading = (/** @type {string} */ words) => new RegExp(`^\\s*(?:[#>*\\-]+\\s*|\\d+\\s*[.、．)]\\s*|【)?\\**(?:${words})\\**\\s*(?:】|[:：]|$)`, 'im')
const ARCHIVE_PARTS = [
  heading('人物|角色|出场人物|Characters?'),
  heading('经过|关键事件|剧情经过|事件|Events?'),
  heading('未完的线|伏笔|悬念|Open threads?|Loose ends'),
  heading('当前场景|当前状况|Current scene'),
  heading('文风|Style'),
]

/**
 * Whether a reply is an archive at all: in its tags, or naming at least three of its parts.
 * A model that carried on with the story instead writes neither (a strict preset can make it).
 * @param {unknown} reply
 */
export function looksLikeArchive(reply) {
  const text = String(reply ?? '')
  if (text.includes('<剧情存档>')) return true
  return ARCHIVE_PARTS.filter(part => part.test(text)).length >= 3
}

/**
 * The archive a compaction keeps when no model could read the story (只保留最近两轮): the one
 * before it, if any, and a note of the turns it leaves out. The last turns go on verbatim as usual.
 * @param {StoryNode[]} path @param {number} turns
 */
export function keptArchive(path, turns) {
  const before = /** @type {{ compaction: CompactionRecord } | undefined} */ (path.slice(0, -1).findLast(node => node.compaction))?.compaction.summary
  return before
    ? `${before.trim()}\n\n（此后又过了 ${turns} 轮，这部分没有写进存档：模型读不下全文，只保留了最近 ${RECENT_TURNS} 轮原文。）`
    : `（故事前面的 ${turns} 轮没有写成存档：模型读不下全文，只保留了最近 ${RECENT_TURNS} 轮原文。）`
}

/** The archive between the tags; tolerates a missing closing tag or none at all. @param {unknown} reply */
export function extractSummary(reply) {
  let text = String(reply ?? '')
  const open = text.indexOf('<剧情存档>')
  if (open >= 0) {
    text = text.slice(open + '<剧情存档>'.length)
    const close = text.indexOf('</剧情存档>')
    if (close >= 0) text = text.slice(0, close)
  }
  return text
    .replace(/<记忆条目>[\s\S]*$/, '')
    .replace(/<UpdateVariable>[\s\S]*?<\/UpdateVariable>/gi, '')
    .replace(/<StatusPlaceHolderImpl\s*\/>/gi, '')
    .trim()
}

/**
 * `path` with the turns an imported story archive brought along put back in
 * front of the root (the root of an imported chat is the archive's last reply).
 * @param {StoryNode[]} path
 * @returns {Told[]}
 */
export function storyPath(path) {
  const recent = path[0]?.compaction?.recent
  if (!Array.isArray(recent) || !recent.length) return path
  return [{ id: 'opening', role: 'assistant', text: '' }, ...recent.map(({ role, text }) => ({ role, text })), ...path]
}

/** User turns the story on `path` has had, counting those before an import. @param {StoryNode[]} path */
export function storyTurns(path) {
  const before = path[0]?.compaction?.imported ? Number(path[0].compaction.turns) || 0 : 0
  return before + path.filter(node => node.role === 'user').length
}

/** User turns on `path` after its last compaction point. @param {StoryNode[]} path */
export function turnsSinceCompaction(path) {
  let start = 0
  path.forEach((node, index) => {
    if (node.compaction) start = index + 1
  })
  return path.slice(start).filter(node => node.role === 'user').length
}

/** The messages of the last `turns` exchanges ending at `path`'s tip. @param {StoryNode[]} path @param {number} [turns] */
export function recentNodes(path, turns = RECENT_TURNS) {
  // The path alternates opening, user, assistant, …; skip the opening (the summary covers it), and hidden rounds.
  const tail = withoutHidden(path.slice(1)).slice(-turns * 2)
  if (tail[0]?.role === 'assistant') tail.shift()
  return tail
}

/**
 * The last `turns` exchanges ending at `path`'s tip, as prompt text.
 * @param {StoryNode[]} path
 * @param {ChatNames} names
 * @param {(message: { role: 'user' | 'assistant', text: string, depth: number, node: StoryNode }) => string} [transform] - the card's prompt-side regex.
 * @param {number} [turns]
 */
export function recentExchanges(path, names, transform = ({ text }) => text, turns = RECENT_TURNS) {
  const tail = recentNodes(path, turns)
  return tail
    .map((node, index) => {
      const said = String(transform({ role: node.role, text: node.text, depth: tail.length - 1 - index, node }) ?? '').trim()
      const text = [pictureNote(node), said].filter(Boolean).join('\n')
      return text ? `【${node.role === 'user' ? names.user : names.char}】\n${text}` : ''
    })
    .filter(Boolean)
    .join('\n\n')
}

/** The block the first turn after a compaction opens with. @param {string} summary @param {string} recent @param {{ direct?: boolean }} [options] */
export function recapBlock(summary, recent, { direct = false } = {}) {
  const parts = [
    '<前情提要>',
    direct ? '这段对话已经进行了一段时间，之前的记录已收起。下面是摘要和最近几轮的原文，接着回答用户，不要复述。' : '故事已经进行了一段时间，之前的对话记录已收起。下面是剧情存档和最近几轮的原文，请从最近一轮之后自然接续，不要复述。',
    `<剧情存档>\n${String(summary).trim()}\n</剧情存档>`,
  ]
  if (recent) parts.push(`<最近原文>\n${recent}\n</最近原文>`)
  parts.push('</前情提要>')
  return parts.join('\n')
}

/**
 * A message that opens with recapBlock, its archive changed from `before` to `after`; null when it holds none.
 * @param {string} prompt @param {string} before @param {string} after
 * @param {{ loose?: boolean }} [options] - `loose`: also when the archive in it is not `before` word for word (a card's own macros went over the message):
 *   what stands between the tags then.
 */
export function swapArchive(prompt, before, after, { loose = false } = {}) {
  const block = prompt.indexOf('<前情提要>')
  const open = block < 0 ? -1 : prompt.indexOf('<剧情存档>\n', block)
  if (open < 0) return null
  const start = open + '<剧情存档>\n'.length
  const old = String(before).trim()
  let end = prompt.startsWith(`${old}\n</剧情存档>`, start) ? start + old.length : -1
  if (end < 0 && loose) {
    const close = /\n<\/剧情存档>\n(?:<最近原文>|<\/前情提要>)/.exec(prompt.slice(start))
    if (close) end = start + close.index
  }
  return end < 0 ? null : prompt.slice(0, start) + String(after).trim() + prompt.slice(end)
}
