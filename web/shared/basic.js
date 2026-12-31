// @ts-check
// The built-in preset (基础预设): its options, shared by the server (the
// prompt text, server/basic.mjs) and the page (the options panel), and the two
// blocks it asks the model for, which the page draws itself: a time box before
// the story and four choices after it.
//   <time_box>10月19日 周一 傍晚6:20｜旧城茶馆二楼｜小雨</time_box>
//   <choices>
//   A. 接过茶，问她刚才想说什么
//   …
//   </choices>

/** @import { AddedPlace, BasicOptions, BuiltinEdits, BuiltinOptions, Settings, VnOptions } from '../../types/settings.d.ts' */
/** @typedef {{ start: number, inner: number, close: number, end: number, tag: string, open: boolean }} ReasoningSpan */
/** @typedef {{ name: string, start: number, end: number, inner: number, close: number }} ReplyBlock */

// Reasoning in its own tag (web/app.js folds it, server/state.mjs leaves it out of the story text):
// <thinking>, <think>, <cot_reasoning>, <draft>, <CoT>, <思考>, <思考过程>, <思维链>, <推理>… Matched
// without case; a tag name only, for <(…)>…</\1>. Here rather than in vn.js, which imports this file.
export const FOLD_TAG = '[\\w~-]*(?:think|draft|reasoning)[\\w~-]*|cot(?:[_~-][\\w~-]*)?|[\\w~-]*[_~-]cot|思考(?:过程)?|思维链?|推理(?:过程)?|草稿' // i18n-ignore: a pattern
// 思考区间 (plans/58 第二节): what is a reply's thinking, in one place for the page, the server, the regex and the
// templates. Its tags are FOLD_TAG's, and those a reply kept of its own (a preset's custom reasoning format: literal
// names, letters, digits, _ and -, at most 40 each). One with no closing runs to the end; nested, the outer one counts.
const REASONING_TAG_NAME = /^[A-Za-z0-9_-]{1,40}$/
/** @param {string} name */
const escapeTagName = name => name.replace(/[-]/g, '\\-')
/**
 * The tag names a reply's thinking may have, as a pattern: FOLD_TAG's (unless `builtin` is false) and `tags`.
 * @param {readonly string[] | null} [tags]
 * @param {{ builtin?: boolean }} [options]
 */
export function reasoningNames(tags = [], { builtin = true } = {}) {
  const own = [...new Set((Array.isArray(tags) ? tags : []).filter(name => typeof name === 'string' && REASONING_TAG_NAME.test(name)))].map(escapeTagName)
  return [...(builtin ? [FOLD_TAG] : []), ...own].join('|') || '(?!)'
}
/**
 * A reasoning block as a RegExp: `closed` only, or with one still open at the end too (its own group 2). `tags` and
 * `builtin` as reasoningNames.
 * @param {readonly string[] | null} [tags]
 * @param {{ open?: boolean, flags?: string, builtin?: boolean, inner?: boolean }} [options] - `inner`: what is inside is a group too
 */
export function reasoningRegex(tags = [], { open = true, flags = 'gi', builtin = true, inner = false } = {}) {
  const names = reasoningNames(tags, { builtin })
  const body = inner ? '([\\s\\S]*?)' : '[\\s\\S]*?'
  const closed = `<(${names})>${body}</\\1>`
  return new RegExp(open ? `${closed}|<(${names})>(?![\\s\\S]*</\\${inner ? 3 : 2}>)${inner ? '([\\s\\S]*)' : '[\\s\\S]*'}$` : closed, flags)
}
// A reasoning block, and one still open at the end. Thinking often names the blocks it plans to write (「结尾
// <choices>…」): a mention there is no block.
export const REASONING = reasoningRegex()
/**
 * A reasoning block opened and not closed at `text`'s end: [, tag, inside]. `tail` what may follow the opening tag
 * (all the rest by default; '[^<]*' none of another tag).
 * @param {readonly string[] | null} [tags]
 * @param {{ tail?: string, builtin?: boolean }} [options]
 */
export const openReasoning = (tags = [], { tail = '[\\s\\S]*', builtin = true } = {}) => new RegExp(`<(${reasoningNames(tags, { builtin })})>(?![\\s\\S]*</\\1>)(${tail})$`, 'i')
/**
 * Thinking that has the reply in it: a relay that puts everything into the thinking field sends 「先想一想。</think>门开了」
 * there and no text. What comes after the last closing tag is the reply. → { thinking, body }, or null when nothing does.
 * @param {unknown} text
 */
export function splitThinking(text) {
  const source = String(text ?? '')
  const names = reasoningNames()
  const last = [...source.matchAll(new RegExp(`</(?:${names})>`, 'gi'))].pop()
  const body = last ? source.slice(last.index + last[0].length).trim() : ''
  if (!body) return null
  return { thinking: source.slice(0, /** @type {RegExpMatchArray} */ (last).index).replace(new RegExp(`^\\s*<(?:${names})>`, 'i'), '').trim(), body }
}
// A reply's own tags by their nesting (reasoningSpans); the built-in ones as they always were.
/** `text` without its reasoning blocks (`tags`: a reply's own, besides FOLD_TAG's). @param {unknown} text @param {readonly string[]} [tags] */
export const outsideReasoning = (text, tags = []) => (tags.length ? foldReasoning(text, tags, () => '', { open: true }) : String(text ?? '').replace(REASONING, ''))

/**
 * Where `text`'s reasoning blocks are: [{ start, inner, close, end, tag, open }], the offsets of the block, of what is
 * inside, of the closing tag and after it; `open` for one with no closing (its `close` and `end` the text's end), only
 * with `options.open`. `tags`: a reply's own names besides FOLD_TAG's; `options.builtin` false: only those.
 * FOLD_TAG's close at their first closing tag (as reasoningRegex has them); a reply's own close by their nesting (the
 * same name opened inside counts one deeper), and one never closed runs to the end. Nested, the outer one counts.
 * One pass over the tags, not a look ahead from each opening.
 * @param {unknown} text
 * @param {readonly string[] | null} [tags]
 * @param {{ open?: boolean, builtin?: boolean }} [options]
 * @returns {ReasoningSpan[]}
 */
export function reasoningSpans(text, tags = [], { open = false, builtin = true } = {}) {
  const source = String(text ?? '')
  const own = new Set((Array.isArray(tags) ? tags : []).filter(name => typeof name === 'string' && REASONING_TAG_NAME.test(name)).map(name => name.toLowerCase()))
  const names = reasoningNames(tags, { builtin })
  if (names === '(?!)') return []
  // Every opening and closing tag of these names, in order.
  const marks = [...source.matchAll(new RegExp(`<(/?)(${names})>`, 'gi'))].map(match => ({ at: match.index, end: match.index + match[0].length, closing: match[1] === '/', tag: match[2], name: match[2].toLowerCase() }))
  // Where each opening is closed: a built-in one at the next closing of its name, a reply's own by its nesting.
  const closedBy = new Map()
  const next = new Map()
  for (let i = marks.length - 1; i >= 0; i--) {
    const mark = marks[i]
    if (mark.closing) next.set(mark.name, i)
    else if (!own.has(mark.name) && next.has(mark.name)) closedBy.set(i, next.get(mark.name))
  }
  const depth = new Map()
  marks.forEach((mark, i) => {
    if (!own.has(mark.name)) return
    const stack = depth.get(mark.name) ?? []
    depth.set(mark.name, stack)
    if (!mark.closing) stack.push(i)
    else if (stack.length) closedBy.set(stack.pop(), i)
  })
  const spans = []
  let from = 0
  for (let i = 0; i < marks.length; i++) {
    const mark = marks[i]
    if (mark.closing || mark.at < from) continue
    const closing = closedBy.has(i) ? marks[closedBy.get(i)] : null
    if (closing) {
      spans.push({ start: mark.at, inner: mark.end, close: closing.at, end: closing.end, tag: mark.tag, open: false })
      from = closing.end
    } else if (open) {
      spans.push({ start: mark.at, inner: mark.end, close: source.length, end: source.length, tag: mark.tag, open: true })
      break
    }
  }
  return spans
}

/** reasoningSpans and what it is made of, as code for a page that cannot import this file (shared/regex.js frameRegexSource). */
export const reasoningSource = () => `const FOLD_TAG = ${JSON.stringify(FOLD_TAG)}
const REASONING_TAG_NAME = ${REASONING_TAG_NAME}
const escapeTagName = ${escapeTagName}
${reasoningNames}
${reasoningSpans}`

/**
 * `text` with its reasoning blocks (reasoningSpans with these `tags` and options) taken out, or each put as `fold` gives.
 * @param {unknown} text
 * @param {readonly string[] | null} [tags]
 * @param {(inside: string, span: ReasoningSpan) => string} [fold]
 * @param {{ open?: boolean, builtin?: boolean }} [options]
 */
export function foldReasoning(text, tags = [], fold = () => '', options = {}) {
  const source = String(text ?? '')
  let out = ''
  let last = 0
  for (const span of reasoningSpans(source, tags, options)) {
    out += source.slice(last, span.start) + fold(source.slice(span.inner, span.close), span)
    last = span.end
  }
  return out + source.slice(last)
}

// Frames and plugin reads share the same recent-history window. Always include the latest three floors.
/** @param {readonly { raw?: string | null, text?: string | null }[]} floors */
export function firstFrameFloor(floors) {
  let used = 0
  for (let i = floors.length - 1; i >= 0; i--) {
    used += (floors[i].raw ?? floors[i].text ?? '').length
    if (used > 300_000 && i < floors.length - 3) return i + 1
  }
  return 0
}

const TAG_LIKE = /<(\/?)([A-Za-z_][\w~:.-]*)([^<>\n]*)>/g
/**
 * `text` with the tags its thinking only names written ＜like this＞, where the same tag is a real block outside the
 * thinking: what a card's page reads with its own `<opt_sel>([\s\S]*?)</opt_sel>` (getChatMessages) then finds the
 * real block, not the mention (「结尾输出<opt_sel>」) and the story after it. The thinking reads the same.
 * @param {unknown} text
 */
export function quietMentions(text) {
  const source = String(text ?? '')
  const spans = reasoningSpans(source)
  if (!spans.length) return source
  const outside = new Set()
  let last = 0
  for (const span of [...spans, { inner: source.length, close: source.length, end: source.length }]) {
    for (const match of source.slice(last, span.inner).matchAll(TAG_LIKE)) outside.add(match[2].toLowerCase())
    last = span.end
  }
  let out = ''
  last = 0
  for (const span of spans) {
    const inner = source.slice(span.inner, span.close).replace(TAG_LIKE, (whole, slash, name, rest) => (outside.has(name.toLowerCase()) ? `＜${slash}${name}${rest}＞` : whole)) // i18n-ignore: full-width brackets
    out += source.slice(last, span.inner) + inner
    last = span.close
  }
  return out + source.slice(last)
}

export const BASIC_ID = 'basic'

/** Each option's values; the first listed is not necessarily the default (see BASIC_DEFAULTS). */
export const BASIC_OPTIONS = Object.freeze({
  person: ['greeting', 'second', 'third', 'first'],
  style: ['natural', 'cinematic', 'delicate', 'light', 'classical', 'webnovel', 'literary', 'diary', 'realist', 'earthy', 'calm'],
  cliche: ['off', 'on'],
  pace: ['natural', 'slow', 'steady', 'fast'],
  impersonation: ['off', 'standard', 'strict'],
  knowledge: ['off', 'on'],
  repetition: ['off', 'on'],
  noQuiz: ['off', 'on'],
  selfCheck: ['off', 'on'],
  themes: ['standard', 'open'],
  jailbreak: ['off', 'soft', 'strong'],
  intimacy: ['restrained', 'natural', 'explicit'],
  choices: ['off', 'four'],
  timeBox: ['off', 'on'],
  statusBar: ['off', 'auto'],
})

/** @type {Readonly<BasicOptions>} */
export const BASIC_DEFAULTS = Object.freeze({
  person: 'greeting',
  style: 'natural',
  cliche: 'on',
  pace: 'natural',
  impersonation: 'standard',
  knowledge: 'on',
  repetition: 'on',
  // 结尾不抛选择题: characters say what they mean to do, not end on an either-or question for the player to pick.
  noQuiz: 'on',
  selfCheck: 'off',
  themes: 'standard',
  jailbreak: 'off',
  intimacy: 'natural',
  choices: 'four',
  timeBox: 'on',
  statusBar: 'auto',
  // 正文字数: the range a reply's story picks its length from, in characters; 0 is no bound on that side.
  lengthMin: 0,
  lengthMax: 0,
})

/** The most 正文字数 can ask for. */
export const MAX_LENGTH = 20000
/** @param {unknown} value */
const lengthCount = value => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n > 0 ? Math.min(n, MAX_LENGTH) : 0
}

// Values that went, and the closest one left. 白描 (up to 2.3.2) read the same as 淡然 and 电影感.
/** @type {Readonly<Record<string, Record<string, string>>>} */
const REPLACED = Object.freeze({ style: { plain: 'calm' } })

/**
 * Saved options with unknown keys dropped and unknown values back at their default.
 * @param {Record<string, any> | null | undefined} value
 * @param {Readonly<Record<string, string[]>>} [options]
 * @param {Readonly<Record<string, any>>} [defaults]
 * @returns {BasicOptions} with other `options` and `defaults`, what those say (cleanVn)
 */
export function cleanBasic(value, options = BASIC_OPTIONS, defaults = BASIC_DEFAULTS) {
  const out = /** @type {any} */ ({})
  for (const [key, values] of Object.entries(options)) {
    const saved = REPLACED[key]?.[value?.[key]] ?? value?.[key]
    out[key] = values.includes(saved) ? saved : defaults[key]
  }
  // 正文字数 is a number, not one of a list; a lower bound above the upper one is the upper one.
  if ('lengthMax' in defaults) {
    const max = lengthCount(value?.lengthMax)
    const min = lengthCount(value?.lengthMin)
    out.lengthMin = max && min > max ? max : min
    out.lengthMax = max
  }
  return out
}


// The visual novel preset (视觉小说预设): the built-in preset's options, saved apart
// (settings.vn), and its own on how the story is told: more dialogue, short narration,
// scenery left to the background picture, a beat per paragraph for the text box.
// 直连对话: talking to the model with no card. Its chats hang on this hidden card, so everything a chat has works for them.
export const DIRECT_CARD = 'direct'

export const VN_ID = 'vn'

export const VN_OPTIONS = Object.freeze({
  ...BASIC_OPTIONS,
  dialogue: ['more', 'most', 'balanced'],
  narration: ['brief', 'minimal', 'normal'],
  scenery: ['brief', 'normal'],
  paging: ['short', 'normal'],
  flavor: ['auto', 'galgame', 'adventure'],
})

/** @type {Readonly<VnOptions>} */
export const VN_DEFAULTS = Object.freeze({
  ...BASIC_DEFAULTS,
  dialogue: 'more',
  narration: 'brief',
  scenery: 'brief',
  paging: 'short',
  flavor: 'auto',
})

/** @param {Record<string, any> | null | undefined} value */
export const cleanVn = value => /** @type {VnOptions} */ (/** @type {unknown} */ (cleanBasic(value, VN_OPTIONS, VN_DEFAULTS)))

/** The built-in presets: the basic one and the visual novel one. @param {unknown} id */
export const isBuiltinPreset = id => id === BASIC_ID || id === VN_ID

/**
 * The built-in preset an id is, or is a 快照 of ('basic' / 'vn'), '' for any other preset. A 快照 of a built-in
 * preset is a preset of the player's own, with its own options and edits (server/basic.mjs builtinCopy); its id
 * says which one it copies (`basic-…`, `vn-…`), so a chat tells from its presetId alone that it is told that way.
 * @param {unknown} id
 * @returns {'basic' | 'vn' | ''}
 */
export const builtinBase = id => /** @type {'basic' | 'vn' | ''} */ (isBuiltinPreset(id) ? id : /^(basic|vn)-[A-Za-z0-9_]{1,56}$/.exec(typeof id === 'string' ? id : '')?.[1] ?? '')

/** A 快照 of a built-in preset, not the preset itself. @param {unknown} id */
export const isBuiltinCopy = id => !isBuiltinPreset(id) && Boolean(builtinBase(id))

/**
 * A built-in preset's options (or its 快照's) cleaned: `base` is 'vn' or 'basic'.
 * @param {string} base
 * @param {Record<string, any> | null | undefined} value
 * @returns {BuiltinOptions}
 */
export const cleanBuiltinOptions = (base, value) => (base === VN_ID ? cleanVn(value) : cleanBasic(value))

/** Where a built-in preset's options are saved in the settings. @param {unknown} id */
export const builtinKey = id => (id === VN_ID ? 'vn' : 'basic')

/**
 * A built-in preset's options as saved.
 * @param {Partial<Pick<Settings, 'basic' | 'vn'>> | null | undefined} settings
 * @param {unknown} id
 * @returns {BuiltinOptions}
 */
export const builtinOptions = (settings, id) => (id === VN_ID ? cleanVn(settings?.vn) : cleanBasic(settings?.basic))

/** Where a built-in preset's own edits are saved in the settings (cleanBuiltinEdits). @param {unknown} id */
export const editsKey = id => (id === VN_ID ? 'vnEdits' : 'basicEdits')

// Where a player's own entry in a built-in preset goes: 'top' after the narrator's rules, 'rules' in the
// every-turn section after the options' paragraphs, 'turn' with each turn's message (as a preset's
// after-history entries go).
/** @type {AddedPlace[]} */
export const ADDED_PLACES = ['top', 'rules', 'turn']
export const MAX_ADDED = 60
const MAX_TEXT = 40000
/** @type {(value: unknown) => value is Record<string, any>} */
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
/** @param {unknown} value */
const text = value => (typeof value === 'string' ? value.slice(0, MAX_TEXT) : '')

/**
 * A built-in preset's edits as kept (settings.basicEdits / vnEdits): `texts` its own paragraphs rewritten, by
 * the key of the paragraph with the option it was written for (server/basic.mjs basicParts); `off` those
 * switched off; `added` the player's own entries; `regexScripts` the player's own regex, after the preset's two.
 * @param {unknown} value
 * @returns {BuiltinEdits}
 */
export function cleanBuiltinEdits(value) {
  const saved = isRecord(value) ? value : {}
  /** @type {Record<string, string>} */
  const texts = {}
  if (isRecord(saved.texts)) for (const [key, body] of Object.entries(saved.texts)) if (/^[\w:,-]{1,80}$/.test(key) && typeof body === 'string') texts[key] = text(body)
  const off = Array.isArray(saved.off) ? [...new Set(saved.off.filter(key => typeof key === 'string' && /^[\w:,-]{1,80}$/.test(key)))].slice(0, 200) : []
  const seen = new Set()
  const added = (Array.isArray(saved.added) ? saved.added : [])
    .filter(entry => isRecord(entry) && typeof entry.id === 'string' && /^[\w-]{1,60}$/.test(entry.id) && !seen.has(entry.id) && seen.add(entry.id))
    .slice(0, MAX_ADDED)
    .map(entry => ({
      id: entry.id,
      name: text(entry.name).trim().slice(0, 80) || '新条目', // i18n-ignore: a saved name, only when one went missing
      content: text(entry.content),
      enabled: entry.enabled !== false,
      place: ADDED_PLACES.includes(entry.place) ? entry.place : 'rules',
    }))
  const regexScripts = /** @type {BuiltinEdits['regexScripts']} */ (Array.isArray(saved.regexScripts) ? saved.regexScripts.filter(isRecord) : [])
  return { texts, off, added, regexScripts }
}

// A time box the model closed with another tag, or not at all, ends with its line;
// choices the model did not close yet (still streaming, or cut off) run to the end.
const TIME_BOX_SOURCE = '<time_box>(?:([\\s\\S]*?)<\\/time_box>|([^\\n]*?)(?:<\\/[\\w-]+>|$))'
const TIME_BOX = new RegExp(TIME_BOX_SOURCE, 'im')
const CHOICES = /<choices>([\s\S]*?)(?:<\/choices>|$)/i
/** Both blocks, for hiding them from the story text. */
export const TIME_BOX_BLOCK = new RegExp(TIME_BOX_SOURCE, 'gim')
export const CHOICES_BLOCK = /<choices>[\s\S]*?(?:<\/choices>|$)/gi
/** 写前自查: never story, whichever way the option stands now. One left open ends with its paragraph. */
export const SELF_CHECK_BLOCK = /<self_check>(?:[\s\S]*?<\/self_check>|(?![\s\S]*<\/self_check>)[\s\S]*?(?:\n\s*\n|$))\s*/gi
/** The most choices a reply shows: A–I, so the visual novel's number keys reach each one. */
export const MAX_CHOICES = 9
/** A choice's letter: A, B, C… @param {number} i */
export const choiceLetter = i => String.fromCharCode(65 + i)

/** The time box's parts (time, place, weather…), or null when the reply has none. @param {unknown} text */
export function timeBoxOf(text) {
  const match = TIME_BOX.exec(outsideReasoning(text))
  if (!match) return null
  const parts = (match[1] ?? match[2]).split(/[｜|]/).map(part => part.trim()).filter(Boolean)
  return parts.length ? parts : null
}

/**
 * The reply's choices (at most MAX_CHOICES), or [] when it has none. A block the model
 * did not close yet (still streaming) counts too.
 * @param {unknown} text
 * @returns {string[]}
 */
export function choicesOf(text) {
  const match = CHOICES.exec(outsideReasoning(text))
  if (!match) return []
  return blockItems(match[1], line => line.trim()).slice(0, MAX_CHOICES)
}

/** Remove both blocks (the page draws them on its own). @param {unknown} text */
export function withoutBasicBlocks(text) {
  return String(text ?? '')
    .replace(new RegExp(`${TIME_BOX_SOURCE}\\s*`, 'gim'), '')
    .replace(/<choices>[\s\S]*?(?:<\/choices>|$)\s*/gi, '')
}

// Choices a reply ends with in a card's or preset's own format, so they become
// the same buttons as the built-in preset's <choices>:
//   <w2g> / <options> / <选项> blocks (A：… B：…);
//   labelled lines: 「🩶堕落选项🩶：……」 (two or more, at the end);
//   a heading such as 「请选择你的下一步行动：」 followed by two or more items;
//   three or more A–I lines at the very end.
// Only the end of a reply is read: a list in the middle of the story stays story.

const BLOCK = /<(w2g|options|选项)>([\s\S]*?)<\/\1>/i
const LETTER = /^\s*(?:[-*•]\s*)?([A-Ia-i]|[1-9]|[①-⑨])\s*[.、:：)）．]\s*/
// No \p{…} here: the phone's Node (no ICU) cannot compile it, and the server loads this file.
// Letters are Latin and CJK; emoji the pictograph and symbol blocks.
const WORD = 'A-Za-z\\u3400-\\u4DBF\\u4E00-\\u9FFF\\uF900-\\uFAFF'
const EMOJI = '\\u{1F000}-\\u{1FAFF}\\u2190-\\u21FF\\u2300-\\u23FF\\u2460-\\u24FF\\u25A0-\\u27BF\\u2900-\\u297F\\u2B00-\\u2BFF\\u3030\\u303D\\u3297\\u3299\\u00A9\\u00AE\\u203C\\u2049\\u2122\\u2139'
// 「🩶堕落选项🩶：……」「**探索选项**：……」. The symbol runs are plain classes (they take ** too):
// `(?:[^…]|\*\*)*` could split every ** two ways, and a line opening on a long run of them
// (**·**·**·…) took seconds to minutes to turn down.
const LABELLED = new RegExp(`^\\s*[^${WORD}0-9\\s]*\\s*([${WORD}]{1,8}?)选项\\s*[^${WORD}0-9\\s：:]*\\s*[：:]\\s*(\\S.*)$`, 'u') // i18n-ignore: a pattern
const HEADING = new RegExp(`^\\s*(?:[#>*\\-—\\s]|[${EMOJI}\\uFE0F\\u200D])*[^。！？!?\\n]{0,16}(选择|选项|行动|下一步|接下来)[^。！？!?\\n]{0,16}[：:]\\s*(?:\\*\\*)?\\s*$`, 'u') // i18n-ignore: a pattern
const BULLET = new RegExp(`^\\s*(?:[-*•·]|[${EMOJI}][${EMOJI}\\uFE0F\\u200D]*)\\s*`, 'u')
const DIVIDER = /^\s*(?:[-—─━=*_~]\s*){3,}$/
const MAX = MAX_CHOICES
const TAIL = 24

/** @param {string} text */
const tidy = text => text.replace(/\*\*/g, '').replace(/\s+/g, ' ').trim()

// Only unwrap rows *inside an already recognized list*. In particular a card's HTML <select> is not a menu
// of actions. Match the whole group, not arbitrary substrings: prose before/after a tag must not disappear.
// Item boundaries are stronger than line breaks (several per line, or a long answer split across lines).
/** @param {string} body @returns {string[] | null} null: not wrapped */
function wrappedItems(body) {
  if (!body.includes('<')) return null
  const tags = /<(\/?)(option|choice|li)(?:\s[^<>]*)?>/gi
  let from = 0
  let pending = ''
  const items = []
  for (const tag of body.matchAll(tags)) {
    const name = tag[2].toLowerCase()
    const part = body.slice(from, tag.index)
    if (!tag[1]) {
      const prefix = part.replace(/<br\s*\/?>/gi, '').replace(LETTER, '').trim()
      if (pending || (prefix && !/^[-*•]$/.test(prefix))) return null
      pending = name
    } else {
      if (pending !== name) return null
      items.push(itemText(part))
      pending = ''
    }
    from = tag.index + tag[0].length
  }
  if (!from) return null
  const tail = body.slice(from)
  if (pending) {
    // Streaming: don't collapse several ordinary numbered lines into a single unfinished item.
    if (tail.trim().includes('\n')) return null
    items.push(itemText(tail))
  } else if (tail.replace(/<br\s*\/?>/gi, '').trim()) return null
  return items.filter(Boolean)
}

// Remove presentation around a wrapped action, not emoji, comparisons, game marks or unknown card syntax.
/** @param {string} text */
function itemText(text) {
  return tidy(text.replace(/<br\s*\/?>/gi, ' ').replace(/<\/?(?:font|span|strong|em|b|i|u)(?:\s[^<>]*)?>/gi, '')).replace(LETTER, '').trim()
}

// A mixed list can have both plain and wrapped rows.
/** @param {string} text @param {(line: string) => string} [format] */
function itemLine(text, format = tidy) {
  const wrapped = wrappedItems(text)
  return wrapped && wrapped.length <= 1 ? wrapped[0] ?? '' : format(text)
}

// A preset's or card's own blocks: a tag of its own at the start of a line, to its closing tag (or the end, while
// it is still being written). <content>…</content>, <opt_sel>…</opt_sel>, <side_tip>…</side_tip>. HTML is no such
// block: a <div> or <font> is the way something looks, not a part of the reply.
const HTML_TAGS = new Set('a abbr article aside audio b big blockquote body br button canvas center code col colgroup dd del details div dl dt em figcaption figure font footer form h1 h2 h3 h4 h5 h6 head header hr html i iframe img input ins kbd label li mark nav ol option p path pre q rp rt ruby s samp script section select small source span strike strong style sub summary sup svg table tbody td textarea tfoot th thead tr tt u ul var video'.split(' ')) // i18n-ignore: tag names
const BLOCK_OPEN = /^[ \t]*<([A-Za-z_㐀-鿿][\w~:.㐀-鿿-]*)(\s[^<>\n]*)?>/gm
// Where the story is, when the reply wraps it: what is outside the wrapper and the reply's other blocks is still story.
const STORY_TAG = /^(?:content|maintext|main_text|gametxt|game_text|story|narrative|正文|剧情|故事)$/i // i18n-ignore: tag names
// A block of choices, by its name: <opt_sel>, <selection>, <action_options>, <行动选项>, <分支>…
const OPTIONS_TAG = /sel|opt|choice|choose|action|branch|menu|选|行动|分支/i // i18n-ignore: tag names
const HAS_WORD = new RegExp(`[${WORD}0-9]`)
const CJK = /[㐀-鿿豈-﫿]/
/** @param {string} text */
const blankOut = text => text.replace(/[^\n]/g, ' ')

/**
 * The reply's own blocks, outside its thinking: [{ name, start, end, inner, close }], inner and close the offsets of what is inside.
 * @param {unknown} text
 */
export function replyBlocks(text) {
  const source = String(text ?? '').replace(REASONING, blankOut)
  /** @type {ReplyBlock[]} */
  const blocks = []
  let last = 0
  for (const open of source.matchAll(BLOCK_OPEN)) {
    const name = open[1]
    if (open.index < last || HTML_TAGS.has(name.toLowerCase()) || /\/\s*$/.test(open[2] ?? '')) continue
    const inner = open.index + open[0].length
    const closing = new RegExp(`</${name.replace(/[.~-]/g, '\\$&')}\\s*>`, 'i').exec(source.slice(inner))
    const close = closing ? inner + closing.index : source.length
    const end = closing ? close + closing[0].length : source.length
    blocks.push({ name, start: open.index, end, inner, close })
    last = end
  }
  return blocks
}

/**
 * The blocks of a reply that are not its story: with a wrapper (<content>, <正文>…) every other block; without one,
 * those after the last of the story outside them (choices, tips, notes); with nothing outside them, all but the longest.
 * @param {unknown} text
 * @param {ReplyBlock[]} [blocks]
 */
export function asideBlocks(text, blocks = replyBlocks(text)) {
  if (!blocks.length) return []
  if (blocks.some(block => STORY_TAG.test(block.name))) return blocks.filter(block => !STORY_TAG.test(block.name))
  const source = String(text ?? '').replace(REASONING, blankOut)
  let storyEnd = -1
  let from = 0
  for (const block of [...blocks, { start: source.length, end: source.length }]) {
    if (HAS_WORD.test(source.slice(from, block.start).replace(/<[^<>]*>/g, ''))) storyEnd = block.start
    from = block.end
  }
  if (storyEnd >= 0) return blocks.filter(block => block.start >= storyEnd)
  const story = blocks.reduce((best, block) => (block.end - block.start > best.end - best.start ? block : best))
  return blocks.filter(block => block !== story)
}

/**
 * An option line as its words: what a kaomoji or label before its <font> dressed it in, and the tags, left out.
 * 'o(*￣▽￣*)o<font color="#1E90FF">先报一句</font>' → '先报一句'.
 * @param {unknown} line
 */
export function optionWords(line) {
  let text = String(line ?? '')
  const font = /<font\b/i.exec(text)
  if (font && font.index <= 24 && !CJK.test(text.slice(0, font.index))) text = text.slice(font.index)
  return tidy(text.replace(/<[^<>]*>/g, '').replace(LETTER, ''))
}

/** A block of choices at the end of the reply, one to a line: { items, start, end }, or null. @param {unknown} text */
function optionBlock(text) {
  const blocks = replyBlocks(text)
  const source = String(text ?? '')
  for (const block of asideBlocks(source, blocks)) {
    if (!OPTIONS_TAG.test(block.name)) continue
    const items = presetItems(source.slice(block.inner, block.close))
    if (items.length >= 2 && items.length <= MAX * 2) return { items, start: block.start, end: block.end }
  }
  return null
}

/** One block's items: A–I lines when it has them, else every line. @param {string} body @param {(line: string) => string} [format] */
function blockItems(body, format = tidy) {
  const wrapped = wrappedItems(body)
  if (wrapped) return wrapped
  const lines = body.split('\n').map(line => line.trim()).filter(Boolean)
  const marked = lines.filter(line => LETTER.test(line))
  return (marked.length ? marked : lines).map(line => itemLine(line.replace(LETTER, ''), format)).filter(Boolean)
}

/** @param {string} body @param {boolean} [named] - the preset said what its choices are in: a <br> ends one too */
function presetItems(body, named = false) {
  const plain = (/** @type {string} */ line) => tidy(optionWords(line).replace(BULLET, ''))
  const items = wrappedItems(body) ?? body.split(named ? /\n|<br\s*\/?>/i : '\n').map(line => itemLine(line, plain))
  return items.filter(item => named ? HAS_WORD.test(item) : Boolean(item))
}

/** @param {string} name */
const escapeName = name => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * 选项的标签名或类名 a preset names (presets.mjs cleanChoiceNames): the last <name>…</name> in the reply, one choice to a
 * line, or else the elements whose class has the name, one choice each. Wherever they are, outside the thinking: the
 * player said these are the choices. → { items, cut: [start, end][] } or null.
 * @param {string} source
 * @param {readonly string[]} names
 * @returns {{ items: string[], cut: [start: number, end: number][] } | null}
 */
function namedChoices(source, names) {
  // Not in the thinking, nor in the code or styles of a page a display regex drew (its script looks for the tag too).
  const open = source.replace(REASONING, blankOut).replace(/<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, blankOut)
  for (const name of names) {
    const tag = escapeName(name)
    const blocks = [...open.matchAll(new RegExp(`<${tag}(?:\\s[^<>]*)?>([\\s\\S]*?)(?:</${tag}\\s*>|$)`, 'gi'))]
    const block = blocks.at(-1)
    if (block) {
      const body = source.slice(block.index, block.index + block[0].length).replace(/^<[^<>]*>/, '').replace(new RegExp(`</${tag}\\s*>$`, 'i'), '')
      const items = presetItems(body, true)
      if (items.length) return { items, cut: [[block.index, block.index + block[0].length]] }
    }
  }
  for (const name of names) {
    // <div class="choice">…</div>: to the closing tag that matches it, others of its kind inside it counted
    // (<div class="choice"><div class="num">A</div><div class="text">走左边</div></div> is one choice).
    const opening = new RegExp(`<([A-Za-z][\\w-]*)\\b[^<>]*\\bclass\\s*=\\s*(["'])(?:[^"']*\\s)?${escapeName(name)}(?:\\s[^"']*)?\\2[^<>]*>`, 'gi')
    /** @type {[start: number, end: number][]} */
    const found = []
    for (const match of open.matchAll(opening)) {
      if (found.length && match.index < /** @type {[number, number]} */ (found.at(-1))[1]) continue // inside the one before
      const end = elementEnd(open, match[1], match.index + match[0].length)
      if (end < 0) break
      found.push([match.index, end])
    }
    const items = found.map(([start, end]) => tidy(optionWords(source.slice(start, end).replace(/<[^<>]*>/g, ' ')).replace(BULLET, '').replace(/^[A-Ia-i1-9]\s+(?=\S)/, ''))).filter(item => HAS_WORD.test(item))
    if (items.length && items.length === found.length) return { items, cut: found }
  }
  return null
}

/**
 * Where the element of `tag` whose inside starts at `from` ends (past its closing tag), or -1 when it is not closed.
 * @param {string} text
 * @param {string} tag
 * @param {number} from
 */
function elementEnd(text, tag, from) {
  const tags = new RegExp(`<(/?)${escapeName(tag)}\\b[^<>]*>`, 'gi')
  tags.lastIndex = from
  let depth = 1
  for (let match = tags.exec(text); match; match = tags.exec(text)) {
    if (match[1]) depth--
    else if (!/\/\s*>$/.test(match[0])) depth++
    if (!depth) return match.index + match[0].length
  }
  return -1
}

/**
 * Only the choices the preset's 选项的标签名或类名 find (namedChoices), at most MAX_CHOICES; [] when they find none.
 * @param {unknown} text
 * @param {readonly string[]} [names]
 */
export function choicesByName(text, names = []) {
  return names.length ? (namedChoices(String(text ?? ''), names)?.items ?? []).slice(0, MAX) : []
}

/**
 * The reply's choices in another format, and its text without them. `names`: the chat's preset's own 选项的标签名或类名,
 * read before the rest.
 * @param {unknown} text
 * @param {readonly string[]} [names]
 * @returns {{ choices: string[], text: string }} choices empty when there are none (text unchanged).
 */
export function otherChoices(text, names = []) {
  const source = String(text ?? '')
  const named = names.length ? namedChoices(source, names) : null
  if (named) {
    let rest = source
    for (const [start, end] of [...named.cut].reverse()) rest = rest.slice(0, start) + rest.slice(end)
    return { choices: named.items.slice(0, MAX), text: rest.trimEnd() }
  }
  const block = BLOCK.exec(source)
  if (block) {
    const items = blockItems(block[2])
    if (items.length >= 2) return { choices: items.slice(0, MAX), text: (source.slice(0, block.index) + source.slice(block.index + block[0].length)).trimEnd() }
  }
  // A preset's own block of them after the story (<opt_sel>, <行动选项>…), one to a line.
  const own = optionBlock(source)
  if (own) return { choices: own.items.slice(0, MAX), text: (source.slice(0, own.start) + source.slice(own.end)).trimEnd() }
  const lines = source.split('\n')
  // Walk up from the end over blank lines and dividers, gathering a run of items.
  const items = []
  let kind = ''
  let start = lines.length
  for (let i = lines.length - 1; i >= Math.max(0, lines.length - TAIL); i--) {
    const line = lines[i]
    if (!line.trim() || (DIVIDER.test(line) && !items.length)) {
      if (!items.length) start = i
      continue
    }
    const labelled = LABELLED.exec(line)
    if (labelled && (!kind || kind === 'label')) {
      kind = 'label'
      items.unshift(`${labelled[1]}：${itemLine(labelled[2])}`) // i18n-ignore: the story's own words
      start = i
      continue
    }
    if (items.length && HEADING.test(line)) {
      start = i
      kind = kind || 'heading'
      break
    }
    if ((!kind || kind === 'bullet') && BULLET.test(line) && !LETTER.test(line)) {
      kind = 'bullet'
      items.unshift(itemLine(line.replace(BULLET, '')))
      start = i
      continue
    }
    if ((!kind || kind === 'letter') && LETTER.test(line) && /^[A-Ia-i]/.test(line.trim().replace(/^[-*•]\s*/, ''))) {
      kind = 'letter'
      items.unshift(itemLine(line.replace(LETTER, '')))
      start = i
      continue
    }
    break
  }
  // Bullets are only choices under a heading saying so; labelled and A–I lines stand on their own.
  const headed = start < lines.length && HEADING.test(lines[start])
  const ok = items.length >= 2 && (kind === 'label' || (kind === 'letter' && items.length >= 3) || headed)
  if (!ok) return { choices: [], text: source }
  const rest = lines.slice(0, start)
  while (rest.length && (!/** @type {string} */ (rest.at(-1)).trim() || DIVIDER.test(/** @type {string} */ (rest.at(-1))))) rest.pop()
  return { choices: items.filter(Boolean).slice(0, MAX), text: rest.join('\n') }
}
