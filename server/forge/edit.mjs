// 修改角色卡 by talking it through: the user says what to change about a card
// already saved, the model answers with each changed piece written out in full
// (tagged blocks like the polish stage's rewrites, write.mjs), the page shows
// them as before and after, and the ones the user keeps go into the stored
// card. The session runs like a draft (index.mjs): in the background, polled.
import YAML from 'yaml'
import { helperBlock } from '../helper-scripts.mjs'
import { editBook } from '../worldbook.mjs'
import { newId } from '../store.mjs'
import { cleanScripts } from '../regex.mjs'
import { CARD_FIELDS, cleanAccess, cleanTags, editCard, greetingList } from '../../web/shared/card-edit.js'
import { REGEX_ABOUT, REGEX_CRAFT, REGEX_FORMAT, REGEX_FORMAT_RULES, applyRegexChanges, readRegexEdit, scriptBlock, shownScripts } from './regex-edit.mjs'
import { LONG_TOKENS, WRITING_RULES } from './prompts.mjs'
import { attr, bodyFor, historyLines, readBlocks, splitKeys } from './blocks.mjs'
import { CHAT_STATE_RULES, REFERENCE_RULES, referenceBlock } from './references.mjs'
import { STATUS_FORMAT, readStatus, statusPart, variableLines } from './status.mjs'
import { cleanPath } from '../../web/shared/status.js'
import { getPath, splitPath, writablePath } from '../../web/shared/vars.js'

// The card's fields as the model knows them: SillyTavern's names.
export const FIELD_TAGS = Object.freeze({
  name: 'name',
  description: 'description',
  personality: 'personality',
  scenario: 'scenario',
  mesExample: 'mes_example',
  systemPrompt: 'system_prompt',
  postHistoryInstructions: 'post_history_instructions',
  depthPrompt: 'depth_prompt',
  creatorNotes: 'creator_notes',
  creator: 'creator',
  tags: 'tags',
})
// Also the names a model writes when it does not keep to the list: the page's labels, hyphens or spaces.
const FIELD_ALIASES = {
  name: ['名字', '名称', '角色名'],
  description: ['描述', '角色描述', '人物描述', '设定'],
  personality: ['性格', '性格摘要'],
  scenario: ['场景'],
  mesExample: ['对话示例', '示例对话', 'example_dialogue'],
  systemPrompt: ['系统提示词'],
  postHistoryInstructions: ['历史后指令', '后置指令', 'jailbreak'],
  depthPrompt: ['角色备注', '深度提示词', 'character_note'],
  creatorNotes: ['创作者备注', '作者备注'],
  creator: ['作者', '创作者'],
  tags: ['标签'],
}
const fieldName = name => String(name ?? '').trim().toLowerCase().replace(/[-\s]+/g, '_')
const FIELD_OF = Object.fromEntries(
  Object.entries(FIELD_TAGS).flatMap(([key, tag]) => [[tag, key], [key.toLowerCase(), key], ...(FIELD_ALIASES[key] ?? []).map(alias => [fieldName(alias), key])]),
)
// A field block that is really an opening: SillyTavern's name for the first one.
const FIRST_MES = new Set(['first_mes', 'firstmes', 'greeting', '开场白', '第一条消息'])
// How an initial-variables entry is told apart once it is in the book (worldbook.mjs).
const INITVAR_NAME = /initvar|初始变量|\[init/i

/** A body whose tags the model wrote escaped (&lt;UpdateVariable&gt;) as the tags, unless the piece had escapes itself. */
function unescaped(body, before = '') {
  if (!/&lt;|&gt;/.test(body) || /[<>]/.test(body) || /&lt;|&gt;/.test(before)) return body
  return body.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
}

// Entry text sent in full, at most; past it, entries go by name and can't be changed this time.
export const ENTRY_BUDGET = 60000
const VARIABLE_WORDS = /变量|数值|状态|好感|属性|initvar|mvu/i
const UPDATE_RULE = /UpdateVariable|_\.set\s*\(/
export const modeOf = entry => (entry.initvar ? 'initvar' : entry.constant ? 'constant' : 'keyword')

/** A card without a worldbook of its own gets an empty one, named as the importer names it. */
export function ensureBook(card) {
  card.book ??= { id: newId(), name: `${card.name} 内嵌世界书`, entries: [], importedAt: new Date().toISOString() }
  return card.book
}

/**
 * The uids of the entries sent in full: the one asked about, those `picked`
 * (a worldbook's first look, book-edit.mjs) and those the request names first,
 * then by order, as far as `budget` characters go.
 * @param {any[]} entries
 * @param {string} words
 * @param {string} [target]
 * @param {{ picked?: string[], budget?: number }} [more]
 */
export function shownEntries(entries, words, target = '', { picked = [], budget = ENTRY_BUDGET } = {}) {
  const first = target.startsWith('entry:') ? target.slice(6) : null
  const named = e => [e.comment, ...e.keys].some(name => name && name.length >= 2 && words.includes(name))
  // Asked about variables, the entries that hold them come along however long the book is.
  const variables = VARIABLE_WORDS.test(words)
  const holdsVariables = e => variables && (e.initvar || UPDATE_RULE.test(e.content))
  const rank = e => (e.uid === first ? 3 : picked.includes(e.uid) ? 2 : named(e) || holdsVariables(e) ? 1 : 0)
  const ranked = [...entries].sort((a, b) => rank(b) - rank(a) || a.order - b.order)
  const shown = new Set()
  let used = 0
  for (const entry of ranked) {
    if (shown.size && used + entry.content.length > budget) continue
    used += entry.content.length
    shown.add(entry.uid)
  }
  return shown
}

function cardBlock(card) {
  const filled = []
  const empty = []
  for (const { key } of CARD_FIELDS) {
    const value = String(card[key] ?? '')
    if (value.trim()) filled.push(`<field name="${FIELD_TAGS[key]}">\n${value}\n</field>`)
    else empty.push(FIELD_TAGS[key])
  }
  if (card.tags?.length) filled.push(`<field name="tags">${card.tags.join(', ')}</field>`)
  else empty.push('tags')
  const greetings = greetingList(card).map((text, i) => `<greeting index="${i + 1}">\n${text}\n</greeting>`)
  return [...filled, empty.length ? `空着的字段：${empty.join('、')}` : '', ...greetings].filter(Boolean).join('\n\n')
}

/** Entries as the model reads them: in full when `shown`, else by name only. */
export function bookBlock(entries, shown, empty = '（这张卡还没有世界书条目）') {
  if (!entries.length) return empty
  return entries
    .map(e => {
      const head = `<entry uid="${attr(e.uid)}" name="${attr(e.comment)}" mode="${modeOf(e)}" keys="${attr(e.keys.join(', '))}"${e.enabled || e.initvar ? '' : ' enabled="false"'}>`
      return shown.has(e.uid) ? `${head}\n${e.content}\n</entry>` : `${head}（正文 ${e.content.length} 字，这次没有附上，不能改）</entry>`
    })
    .join('\n\n')
}

// A request kept to the status bar's layout: the id its change has (status.mjs statusChange).
export const STATUS_TARGET = 'statusBar'
// Variables listed for a layout to pick paths from, at most.
const MAX_VARIABLES = 80

/** Where a change is, as its block opens: field:description → <field name="description">. */
function targetTag(target) {
  const [kind, id] = [target.slice(0, target.indexOf(':')), target.slice(target.indexOf(':') + 1)]
  if (kind === 'field') return `<field name="${FIELD_TAGS[id] ?? id}">`
  if (kind === 'greeting') return `<greeting index="${Number(id) + 1}">`
  if (kind === 'entry') return `<entry uid="${id}">`
  if (target === STATUS_TARGET) return '<status_bar>'
  return ''
}

// The parts a talk may only read, and those it is not shown, as the request names them.
const PART_NAMES = { card: '角色设定、开场白和状态栏', book: '世界书', regex: '正则', scripts: '脚本' }
// A request about the regex: its scripts are sent in full as far as the whole budget goes, else a smaller share.
const REGEX_WORDS = /正则|regex|替换|美化|显示|隐藏|藏起|折叠|样式|HTML|<\w/i
const REGEX_BUDGET = 24000

/** How the status bar's look is changed, by what the talk may change. */
function barRule(access) {
  const own = access.regex === 'edit' ? '卡用自己的正则画状态栏时，要改样子就改那条正则；用脚本画的不能改，在 <reply> 里说明。' : '卡用自己的正则或脚本画状态栏时不能改，在 <reply> 里说明。'
  return `- 状态栏的样子（显示哪些变量、名字、显示方式、分页、主题、配色）只写 <status_bar>，不写 HTML、CSS 或正则。路径用 <variables> 里的，或这次新加的变量的。${own}`
}

/** What the user let the talk see and change this time, said plainly (nothing when it is everything). */
function accessRules(access) {
  const parts = state => Object.keys(PART_NAMES).filter(part => access[part] === state && !(part === 'scripts' && state === 'read')).map(part => PART_NAMES[part])
  const readOnly = parts('read')
  const hidden = parts('off')
  return [
    readOnly.length ? `- 用户设定这次只让你看、不让你改：${readOnly.join('、')}。不要为它们写改动；要改才能做到的，在 <reply> 里告诉用户该怎么改。` : '',
    hidden.length ? `- 用户这次没有给你看：${hidden.join('、')}。不要猜它们的内容，也不要为它们写改动；要看了才能判断的，在 <reply> 里说明。` : '',
  ].filter(Boolean)
}

const editSystem = (reply, access) => {
  const card = access.card === 'edit'
  const book = access.book === 'edit'
  const regex = access.regex === 'edit'
  const regexRules = access.regex === 'off' ? [] : [
    `- <regexes> 里是这张卡自带的正则脚本，和世界书、开场白一起决定回复怎么写、怎么显示：改设定之前先读懂它们在做什么（匹配什么、换成什么），改动要和它们对得上。${REGEX_ABOUT.replace(/\n/g, ' ')}`,
    ...(regex ? ['- 改正则照回复里真实的写法写表达式（标签名、括号、换行、全角半角），不凭空猜格式；只动需要动的那几条。替换内容这次没有附上的，不能改它的替换。', REGEX_CRAFT] : []),
  ]
  const format = [
    card ? '<field name="description">改好之后的完整正文</field>\n<greeting index="2">改好之后的完整开场白</greeting>' : '',
    book ? '<entry uid="3">改好之后的完整条目正文</entry>\n<new_entry name="条目名" keys="关键词一, 关键词二" mode="keyword">新条目的正文</new_entry>\n<remove_entry uid="5"></remove_entry>' : '',
    card ? STATUS_FORMAT() : '',
    regex ? REGEX_FORMAT : '',
  ].filter(Boolean).join('\n')
  const formatRules = [
    card ? `- field 的 name 用这些：${Object.values(FIELD_TAGS).join('、')}。tags 写成逗号分开的一行。\n- greeting 的 index 和卡里一致；写一个比现有开场白多一的序号，就是新加一条。` : '',
    book ? '- entry 改已有条目：标签里写 uid；要改条目名或关键词，再加 name="…" 或 keys="…"。' : '',
    regex ? REGEX_FORMAT_RULES : '',
    '- 每一块都写改好之后的完整内容，不是片段，不写省略号，不写「其余不变」。没改的不要输出。',
  ].filter(Boolean).join('\n')
  return `你是角色卡编辑。用户在 SillyTavern 一类的角色扮演应用里有一张写好的角色卡，想按自己的意思改它。你读懂整张卡，照这次的要求改，只动需要动的地方。

做法：
- 先想清楚要的效果落在哪里：说话方式和性格多半在 description、personality、mes_example 和相关的世界书条目里；新的人物、地点、设定写成新的世界书条目；开场的样子在开场白里。
- 照原卡的写法改：原文是 YAML、列表还是段落，就还用那种格式；原文用 {{char}}、{{user}} 或 <user> 称呼，就照用；沿用原文的语言。不借机把整段改成另一种风格。
- 改一处，前后要对得上：人设改了，对话示例、开场白和条目里明显冲突的句子一起改。用户没提到、也不冲突的内容一字不动。
- 新条目是写给模型看的设定：简洁、具体，只写模型不知道的东西。关键词用故事里真会出现的叫法（名字、外号），至少两个字。人物、地点、物品用 keyword（提到时才发送）；只有每轮都要遵守的规则才用 constant。
- mode 为 initvar 的条目是初始变量（一直在起作用）；enabled="false" 的条目没在用。这两种用户没要求就不要动。
- 要加变量（好感度一类的数值、状态栏、改成 MVU 卡）时，这个应用会自己记录变量、显示状态栏、需要时把当前变量发给模型，只要写两样：
  1. 初始变量：<new_entry name="[initvar]初始变量" mode="initvar">，正文用 YAML 写出每个变量和初始值；卡里已经有 initvar 条目就改那一条。
  2. 更新规则：一条 mode="constant" 的条目，写每个变量的含义、范围、什么时候怎么变，并要求每次回复末尾写一个 <UpdateVariable> 块，没有变化就不写。卡里已经有写变量更新格式的条目（里面有 <UpdateVariable>、<JSONPatch> 或 _.set）时，沿用它原来的写法，把新变量加进去，不要换成别的写法；JSONPatch 和 _.set、_.add 这个应用都认。卡里还没有时，用 _.set('变量路径', 旧值, 新值);//原因 一行一个（数字增减也可以写 _.add('变量路径', 增量);）。
  不用另写状态栏界面、正则或脚本，也不用 {{getvar}}、{{get_message_variable}} 这类宏。卡还没有状态栏布局时，新变量会自动显示在状态栏里；卡已经有自己的状态栏布局（<status_bar> 里）时，新变量要显示就写一个 <status_bar>，原来的项和新的项都写上。
${barRule(access)}${[...regexRules, ...accessRules(access)].map(rule => `\n${rule}`).join('')}
- 要求含糊时，按最可能的意思改，在 <reply> 里说你是怎么理解的。不需要改或者做不到的，在 <reply> 里说明，不输出改动。
${WRITING_RULES.filter(rule => !rule.includes('<user>')).map(rule => `- ${rule}`).join('\n')}

回答先写一段 <reply>，再写每一处改动；标签外不写别的：
<reply>
对用户说的话，用${reply}，两到四句：改了哪里、为什么这样改。
</reply>
${format}

${formatRules}`
}

/**
 * The request for one edit. `turns`: the session's earlier ones, for what was
 * asked before; `target`: a piece the change is kept to (field:description,
 * greeting:0, entry:3). Returns { request, shown }, shown being the uids of the
 * entries sent in full: only those can be changed by the answer.
 * `helpers`: the card's scripts (helperBlock), told about when the request is about them.
 * `picked`: the entries a first look at a long book asked to read (book-edit.mjs pickRequest), sent in full first.
 * `context.access`: what the user lets the talk read and change (cleanAccess); the card's own regex scripts go
 * along unless it is off, those sent in full in `shown` as regex:<id>.
 */
export function editRequest(card, { text, target = '', turns = [], reply = '简体中文', references = [], helpers = null, state = {}, picked = [], context = null } = {}) {
  const access = cleanAccess(context?.access)
  const entries = card.book?.entries ?? []
  const shown = access.book === 'off' ? new Set() : shownEntries(entries, `${text}\n${target}`, target, { picked })
  const scripts = access.regex === 'off' ? [] : card.regexScripts ?? []
  const shownRegex = shownScripts(scripts, text, '', REGEX_WORDS.test(text) ? ENTRY_BUDGET : REGEX_BUDGET)
  const history = historyLines(turns)
  const material = referenceBlock(references)
  const rules = !material ? '' : REFERENCE_RULES + (chatOf(references) && !target ? CHAT_STATE_RULES : '')
  const content = [
    material,
    `<card>\n${cardBlock(card)}\n</card>`,
    access.book === 'off' ? '' : `<worldbook>\n${bookBlock(entries, shown)}\n</worldbook>`,
    access.regex === 'off' ? '' : `<regexes>\n${scripts.length ? scriptBlock(scripts, shownRegex) : '（这张卡还没有自带的正则）'}\n</regexes>`,
    statusBlock(card, state),
    access.scripts === 'off' ? '' : helperBlock(helpers, text),
    history.length ? `之前的几次修改（上面的卡已经是处理之后的样子）：\n${history.join('\n')}` : '',
    `这次的要求：\n${text}`,
    target ? `只改 ${targetTag(target)} 这一处，别的不动。` : '',
  ].filter(Boolean).join('\n\n')
  return { request: { system: editSystem(reply, access) + rules, messages: [{ role: 'user', content }], maxTokens: LONG_TOKENS, softCap: true }, shown: [...shown, ...[...shownRegex].map(id => `regex:${id}`)] }
}

/** The card's status bar layout and the variables it can show (`state`: as they start). */
function statusBlock(card, state) {
  const lines = variableLines(state).slice(0, MAX_VARIABLES)
  return [statusPart(card), lines.length ? `<variables>\n开局时的变量：\n${lines.join('\n')}\n</variables>` : ''].filter(Boolean).join('\n\n')
}

/** The chat a proposal's <chat_state> goes to: the one read last. */
const chatOf = references => references?.findLast(item => item.kind === 'chat') ?? null

/** A <chat_state> value: JSON as asked, YAML as a model may write it anyway; undefined when it is neither. */
function stateValue(body) {
  const text = String(body ?? '').trim().replace(/^```\w*\n?|\n?```$/g, '')
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    try {
      return YAML.parse(text) ?? undefined
    } catch {
      return undefined
    }
  }
}

// ─── Reading the answer ───────────────────────────────────────────────────

const TAGS = ['field', 'greeting', 'entry', 'new_entry', 'remove_entry', 'chat_state']
/** Every block a card's answer may hold: its own, its regex's and the layout. */
export const EDIT_TAGS = [...TAGS, 'regex', 'new_regex', 'remove_regex', 'status_bar']

/**
 * An answer → { reply, changes }. A change is
 *   { id, kind: 'field', key, before, after }            (tags as "a, b")
 *   { id, kind: 'greeting', index, before, after }        (index past the last one: a new opening)
 *   { id, kind: 'entry', uid, title, constant, before, after, name?, keys? }
 *   { id, kind: 'newEntry', name, keys, constant, initvar?, after }
 *   { id, kind: 'removeEntry', uid, title, constant, before }
 *   { id, kind: 'chatState', chatId, chat, path, value, before, after }  (a variable for the chat that was read)
 *   { id: 'statusBar', kind: 'statusBar', spec, before, after, scripts? } (the layout; before and after as lines, status.mjs)
 *   the card's own regex scripts as regex-edit.mjs reads them (kinds regex, newRegex, removeRegex; ids regex:<id>,
 *   regex-new:<n>, regex-remove:<id>), when the talk is shown them and the request was kept to nothing
 * Pieces the same as before, entries not sent in full (`shown`), and with a
 * `target` anything else, are left out; so is a part the user let the talk
 * only read (`context.access`). `dropped` (only when there are any) says which
 * blocks could not be taken and why: [{ reason, name }], reason 'unshown' (an
 * entry not sent in full), 'unknown' (a field this card has no such name for)
 * or 'locked' (a part it may only read).
 */
export function readEdit(text, card, { shown = null, target = '', references = [], context = null } = {}) {
  const read = readCardEdit(text, card, { shown, target, references })
  const access = cleanAccess(context?.access)
  const scripts = card.regexScripts ?? []
  if (access.regex !== 'off' && !target) {
    const regexShown = shown ? shown.filter(id => id.startsWith('regex:')).map(id => id.slice(6)) : null
    for (const change of readRegexEdit(text, { scripts }, { shown: regexShown }).changes) {
      // new:0 and remove:<id> are what a new entry and a removed one are called here.
      read.changes.push(change.kind === 'regex' ? change : { ...change, id: `regex-${change.id}` })
    }
  }
  const partOf = change => (change.kind === 'entry' || change.kind === 'newEntry' || change.kind === 'removeEntry' ? 'book' : REGEX_KINDS.has(change.kind) ? 'regex' : change.kind === 'chatState' ? null : 'card')
  const locked = read.changes.filter(change => partOf(change) && access[partOf(change)] !== 'edit')
  if (!locked.length) return read
  read.changes = read.changes.filter(change => !locked.includes(change))
  read.dropped = [...(read.dropped ?? []), ...locked.map(change => ({ reason: 'locked', name: lockedName(change) }))]
  return read
}

const REGEX_KINDS = new Set(['regex', 'newRegex', 'removeRegex'])

/** What a change the talk could not make is called, in the note asking it again. */
function lockedName(change) {
  if (REGEX_KINDS.has(change.kind)) return `正则 ${change.title || change.name || change.find}`
  if (change.kind === 'field') return FIELD_TAGS[change.key] ?? change.key
  if (change.kind === 'greeting') return `开场白 ${change.index + 1}`
  if (change.kind === 'statusBar') return '状态栏'
  return change.title || change.name || change.uid
}

function readCardEdit(text, card, { shown, target, references }) {
  const { reply, blocks } = readBlocks(text, TAGS)
  const greetings = greetingList(card)
  const entries = card.book?.entries ?? []
  const changes = new Map()
  const dropped = []
  let fresh = 0
  // A new entry, from <new_entry> or an <entry> naming none of the card's: mode="initvar" makes it the
  // initial variables (named so the book tells it apart), never a keyword entry with no keywords.
  const newEntry = (attrs, body) => {
    body = unescaped(body)
    const mode = String(attrs.mode ?? '')
    const initvar = /initvar|初始变量/i.test(mode)
    let name = String(attrs.name ?? '').trim().slice(0, 200) || body.replace(/\s+/g, ' ').slice(0, 24)
    if (initvar && !INITVAR_NAME.test(name)) name = `[initvar]${name}`.slice(0, 200)
    const id = `new:${fresh++}`
    changes.set(id, { id, kind: 'newEntry', name, keys: initvar ? [] : splitKeys(attrs.keys), constant: !initvar && /constant|常驻/i.test(mode), ...(initvar ? { initvar: true } : {}), after: body })
  }
  const chat = chatOf(references)
  for (const block of blocks) {
    const { tag, attrs } = block
    let { body } = block
    if (tag === 'chat_state') {
      const path = cleanPath(attrs.path)
      const value = stateValue(body)
      if (!chat || !path || !writablePath(splitPath(path)) || value === undefined) {
        dropped.push({ reason: 'unknown', name: String(attrs.path ?? '') })
        continue
      }
      const before = getPath(chat.state ?? {}, path)
      if (JSON.stringify(before) === JSON.stringify(value)) continue
      changes.set(`state:${path}`, { id: `state:${path}`, kind: 'chatState', chatId: chat.chatId, chat: chat.name, path, value, before: before === undefined ? '' : JSON.stringify(before, null, 2), after: JSON.stringify(value, null, 2) })
      continue
    }
    if (tag === 'field' && FIRST_MES.has(fieldName(attrs.name))) {
      const before = greetings[0] ?? ''
      body = unescaped(bodyFor(block, before), before)
      if (body && body !== before.trim()) changes.set('greeting:0', { id: 'greeting:0', kind: 'greeting', index: 0, before, after: body })
      continue
    }
    if (tag === 'field') {
      const key = FIELD_OF[fieldName(attrs.name)]
      if (!key) {
        if (block.body) dropped.push({ reason: 'unknown', name: String(attrs.name ?? '') })
        continue
      }
      if (key === 'tags') {
        const before = (card.tags ?? []).join(', ')
        const after = cleanTags(body).join(', ')
        if (after !== before) changes.set('field:tags', { id: 'field:tags', kind: 'field', key, before, after })
        continue
      }
      const before = String(card[key] ?? '')
      body = unescaped(bodyFor(block, before), before)
      if ((key === 'name' && !body) || body === before.trim()) continue
      changes.set(`field:${key}`, { id: `field:${key}`, kind: 'field', key, before, after: body })
    } else if (tag === 'greeting') {
      const index = Number.parseInt(attrs.index, 10) - 1
      const before = greetings[index] ?? ''
      body = unescaped(bodyFor(block, before), before)
      if (!(index >= 0) || index > greetings.length + 4 || !body || body === before.trim()) continue
      changes.set(`greeting:${index}`, { id: `greeting:${index}`, kind: 'greeting', index, before, after: body })
    } else if (tag === 'entry' || tag === 'remove_entry') {
      const entry = entries.find(e => e.uid === String(attrs.uid ?? '').trim())
      // An entry the card does not have, written out in full: what the model meant was a new one.
      if (!entry) {
        if (tag === 'entry' && body) newEntry(attrs, body)
        continue
      }
      if (shown && !shown.includes(entry.uid)) {
        dropped.push({ reason: 'unshown', name: entry.comment || entry.uid })
        continue
      }
      if (tag === 'remove_entry') {
        changes.set(`remove:${entry.uid}`, { id: `remove:${entry.uid}`, kind: 'removeEntry', uid: entry.uid, title: entry.comment, constant: entry.constant, before: entry.content })
        continue
      }
      body = unescaped(bodyFor(block, entry.content), entry.content)
      const change = { id: `entry:${entry.uid}`, kind: 'entry', uid: entry.uid, title: entry.comment, constant: entry.constant, before: entry.content, after: body && body !== entry.content.trim() ? body : entry.content }
      const name = String(attrs.name ?? '').trim().slice(0, 200)
      if (name && name !== entry.comment) change.name = name
      const keys = attrs.keys === undefined ? null : splitKeys(attrs.keys)
      if (keys && JSON.stringify(keys) !== JSON.stringify(entry.keys)) change.keys = keys
      if (change.after !== entry.content || change.name || change.keys) changes.set(change.id, change)
    } else if (tag === 'new_entry') {
      if (body) newEntry(attrs, body)
    }
  }
  // The layout, read as 检查这张卡 reads it: a look or pages it says nothing of stay as they are.
  for (const change of readStatus(text, card)) if (change.before !== change.after) changes.set(change.id, change)
  const list = [...changes.values()]
  return { reply, changes: target ? list.filter(change => change.id === target) : list, ...(dropped.length ? { dropped } : {}) }
}

// ─── Applying ─────────────────────────────────────────────────────────────

/**
 * The chosen changes (by id) of a proposal into the stored card, in place. An
 * entry deleted since is skipped. Returns how many went in and whether a
 * chat's prefix would now come out different (web/shared/card-edit.js, worldbook.mjs).
 */
export function applyChanges(card, changes, ids) {
  const chosen = changes.filter(change => ids.includes(change.id))
  let prefix = false
  let applied = 0
  const patch = {}
  for (const change of chosen.filter(c => c.kind === 'field')) {
    patch[change.key] = change.key === 'tags' ? cleanTags(change.after) : change.after
    applied++
  }
  const openings = chosen.filter(c => c.kind === 'greeting').sort((a, b) => a.index - b.index)
  if (openings.length) {
    const greetings = greetingList(card)
    for (const change of openings) {
      if (change.index < greetings.length) greetings[change.index] = change.after
      else greetings.push(change.after)
      applied++
    }
    patch.greetings = greetings
  }
  if (Object.keys(patch).length) prefix = editCard(card, patch).prefix
  // The card's own regex scripts, as 正则 → 对话修改 keeps them (one deleted since is skipped there too).
  if (chosen.some(c => c.kind === 'regex' || c.kind === 'newRegex' || c.kind === 'removeRegex')) {
    const scripts = { scripts: card.regexScripts ?? [] }
    const done = applyRegexChanges(scripts, changes.filter(c => c.kind === 'regex' || c.kind === 'newRegex' || c.kind === 'removeRegex'), ids)
    card.regexScripts = cleanScripts(scripts.scripts)
    applied += done.applied
    prefix ||= done.prefix
  }
  const added = chosen.filter(c => c.kind === 'newEntry')
  const book = added.length ? ensureBook(card) : card.book
  if (!book) return { applied, prefix }
  const exists = uid => book.entries.some(e => e.uid === uid)
  // Only what the proposal changes: an edit made to the entry since stays.
  const edits = chosen.filter(c => c.kind === 'entry' && exists(c.uid)).map(c => ({ uid: c.uid, ...(c.after !== c.before ? { content: c.after } : {}), ...(c.name ? { comment: c.name } : {}), ...(c.keys ? { keys: c.keys } : {}) }))
  const removed = chosen.filter(c => c.kind === 'removeEntry' && exists(c.uid)).map(c => c.uid)
  if (edits.length) prefix = editBook(book, { entries: edits }).prefix || prefix
  // New initial variables reach a chat without any when it is applied there (chats.mjs rebuildPrompt fills them in).
  for (const change of added) prefix = editBook(book, { add: { comment: change.name, keys: change.keys, content: change.after, constant: change.constant } }).prefix || change.initvar === true || prefix
  if (removed.length) prefix = editBook(book, { remove: removed }).prefix || prefix
  return { applied: applied + edits.length + added.length + removed.length, prefix }
}
