// @ts-check
// Optional entry.story. It lives on the same snapshot as the text, never in a second
// book or in the text itself (old saves and ordinary paragraphs need no conversion).

/** @import { MemoryStory } from '../types/chat.d.ts' */

/** @type {Record<string, string>} */
const basis = { fact: '事实', rumor: '传闻', guess: '推测' }
/** @type {Record<string, string>} */
const state = { open: '待办', done: '已履行', cancelled: '取消', past: '过往' }
/** @type {Record<string, 'when' | 'people' | 'knownBy' | 'basis' | 'state'>} */
const fields = { 时间: 'when', 涉及: 'people', 知情: 'knownBy', 依据: 'basis', 状态: 'state' }

// Cc, Zl and Zp, spelled out for the phone runtime without ICU.
const lineBreak = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/
const separators = /[,，、]/
const atom = (/** @type {unknown} */ value, /** @type {number} */ max) => {
  if (typeof value !== 'string' || lineBreak.test(value) || /[〔〕<>]/.test(value)) return undefined
  const text = value.trim()
  return text && text.length <= max ? text : undefined
}

// Never truncate a name or silently drop a speaker from a group: '青禾的妹妹' is not '青禾'.
/** @param {unknown} values */
function names(values) {
  if (!Array.isArray(values) || !values.length || values.length > 12) return undefined
  /** @type {Set<string>} */
  const result = new Set()
  for (const raw of values) {
    const name = atom(raw, 32)
    if (!name || separators.test(name)) return undefined
    result.add(name)
  }
  return [...result]
}

/**
 * Stored / player-supplied story → a fresh object, or undefined for no annotations.
 * An absent knownBy means no restriction. Explicit but empty or broken → [] (nobody),
 * never public. To lift a restriction, the player replaces the story without that key.
 * @param {any} raw
 * @returns {MemoryStory | undefined}
 */
export function cleanStory(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  /** @type {MemoryStory} */
  const story = {}
  const when = atom(raw.when, 40)
  const people = names(raw.people)
  if (when) story.when = when
  if (people) story.people = people
  if (Object.hasOwn(raw, 'knownBy')) story.knownBy = names(raw.knownBy) ?? []
  if (typeof raw.basis === 'string' && Object.hasOwn(basis, raw.basis)) story.basis = /** @type {MemoryStory['basis']} */ (raw.basis)
  if (typeof raw.state === 'string' && Object.hasOwn(state, raw.state)) story.state = /** @type {MemoryStory['state']} */ (raw.state)
  if (raw.muted === true) story.muted = true
  return Object.keys(story).length ? story : undefined
}

/** Add to the existing entry format, not to the chat itself. */
export const STORY_HINT = '有明确依据时，标题下一行可加一行标注，例如：\n@剧情 时间=第三夜；涉及=青禾、沈砚；知情=沈砚；依据=传闻；状态=待办\n标注下一行仍写正文。只填有依据的项；涉及不等于知情，只有明确限定知情人时才写知情。依据用事实、传闻、推测；状态用待办、已履行、取消、过往。'

const keyFor = (/** @type {Record<string, string>} */ labels, /** @type {string} */ value) => Object.keys(labels).find(key => labels[key] === value)

/**
 * Try only the first line after a header, and only with body text following.
 * Return a story or undefined. If any field is unrecognised, keep the whole line as prose.
 * @param {unknown} line
 * @returns {MemoryStory | undefined}
 */
export function parseStoryLine(line) {
  if (typeof line !== 'string' || line.length > 1200 || lineBreak.test(line)) return undefined
  const match = /^@剧情\s+(.+)$/.exec(line.trim())
  if (!match) return undefined
  /** @type {MemoryStory} */
  const story = {}
  for (const part of match[1].replace(/。$/, '').trimEnd().replace(/[;；]$/, '').split(/[;；]/)) {
    const pair = part.split(/[=＝]/)
    if (pair.length !== 2) return undefined
    const [label, value] = pair.map(text => text.trim())
    if (!Object.hasOwn(fields, label) || !value || /[。！？!?]/.test(value)) return undefined
    const field = fields[label]
    if (Object.hasOwn(story, field)) return undefined
    if (field === 'basis') story.basis = /** @type {MemoryStory['basis']} */ (keyFor(basis, value))
    else if (field === 'state') story.state = /** @type {MemoryStory['state']} */ (keyFor(state, value))
    else if (field === 'when') story.when = atom(value, 40)
    else story[field] = names(value.split(separators))
    if (!story[field]) return undefined
  }
  return story
}

/**
 * A malformed annotation can still be explicit about restricting an entry.
 * Keep its text for review but attach { knownBy: [] } until the player checks it.
 * Only an annotation line with a separate 知情 field qualifies, not dialogue about one.
 * @param {unknown} line
 */
export function hasUnparsedAudience(line) {
  if (typeof line !== 'string') return false
  const first = line.trimStart().split(/[\r\n\u0085\u2028\u2029]/, 1)[0]
  return /^@剧情\s/.test(first) && /[\s;；,，、|]知情\s*[=＝]/.test(first) && !parseStoryLine(line)
}

/**
 * Previous story + a model's partial annotation → fresh story or undefined.
 * The model cannot set or clear muted, nor add readers to a restricted fact.
 * @param {unknown} previous @param {unknown} proposed
 */
export function mergeModelStory(previous, proposed) {
  const before = cleanStory(previous)
  const next = cleanStory(proposed)
  if (!next) return before
  delete next.muted
  if (before?.knownBy && next.knownBy) next.knownBy = before.knownBy.filter(name => /** @type {string[]} */ (next.knownBy).includes(name))
  const result = { ...before, ...next }
  return Object.keys(result).length ? result : undefined
}

/**
 * Pass story (not the whole entry) and the explicit names of ALL speakers; [] if unknown.
 * Filter before scoring or making any summary, including one with only titles or aliases.
 * @param {MemoryStory | null | undefined} story @param {string[]} [viewers]
 */
export function storyVisible(story, viewers = []) {
  if (story?.muted === true) return false
  if (!story || !Object.hasOwn(story, 'knownBy')) return true
  const allowed = names(story.knownBy)
  const group = names(viewers)
  return Boolean(allowed && group && group.every(name => allowed.includes(name)))
}

/**
 * Prefix for an already visible entry's prose; '' for absent or hidden annotations.
 * An empty label is NOT a visibility decision. Never include the lists of names.
 * @param {MemoryStory | null | undefined} story @param {string[]} [viewers]
 */
export function storyLabel(story, viewers = []) {
  if (!story || !storyVisible(story, viewers)) return ''
  const clean = cleanStory(story)
  if (!clean) return ''
  const status = clean.state === 'past' ? '过往，非现状' : state[/** @type {string} */ (clean.state)]
  const labels = [clean.when, basis[/** @type {string} */ (clean.basis)], status].filter(Boolean)
  return labels.length ? '〔' + labels.join(' · ') + '〕' : ''
}
