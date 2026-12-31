// @ts-check
// 开场页: what a card shows above its opening before the story starts, drawn by the app (web/cover.js): the card's
// name large, a line under it, a few lines of what the story is, and the openings to pick from. It is words only; the
// pictures on it are the app's own (the card's picture, 角色名册的立绘, 视觉小说的场景, or one picked for the cover in
// 修改角色卡, card.coverArt), and its colors are the status bar's three when the card has them.
//   cover: { tagline: '零点以后才开门的钟表店', lines: ['…', '…'], openings: [{ title: '第一夜', brief: '雨夜，巷口' }], effect: 'rain' }
//   `figure: false`: no one stands at its side (the picture behind it has them already).
//   choices: [{ label: '江离', path: '故人.性别', options: ['女', '男'], who: '江离' }]: 开局选择, picked on the page
//   before the story starts and written to that variable of the chat; the first option is the card's own. `who`: the
//   one of the cast it says the sex of (性别), whose pictures drawn both ways (「江离·男」) then follow it.
import { cleanEffect } from './status.js'

/** @import { CardCover, CoverChoice, StatusField, StatusSpec } from '../../types/card.d.ts' */

// A card on its way to SillyTavern has the cover as its first opening: this mark, which a display regex of the card
// turns into a page (server/forge/cover-frame.mjs). A card kept here never has it.
export const COVER_MARK = '<CoverPage/>'
export const COVER_SCRIPT = 'cicatavern-cover'
export const COVER_HIDE_SCRIPT = 'cicatavern-cover-hide'

const MAX_LINES = 4
const MAX_OPENINGS = 12
const MAX_CHOICES = 3
const MAX_OPTIONS = 4

/** @param {unknown} value @param {number} max */
const words = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

// 版式: how the page is laid out (web/cover.js, the sheet's `.cover-book` and `.cover-scroll`). None = the first one.
// gallery: each opening a tall picture (the card's 界面图 「开场·<its title>」), side by side under the name.
export const COVER_LAYOUTS = ['book', 'scroll', 'gallery']

/** 开局选择 as a card keeps them: each with a variable's path and two to four options. @param {unknown} raw @returns {CoverChoice[]} */
function cleanChoices(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_CHOICES).map(item => {
    const options = [...new Set((Array.isArray(item?.options) ? item.options : []).map(option => words(option, 8)).filter(Boolean))].slice(0, MAX_OPTIONS)
    const path = words(item?.path, 60).replace(/\s/g, '')
    const who = words(item?.who, 24)
    return { label: words(item?.label, 12), path, options, ...(who ? { who } : {}) }
  }).filter(item => item.label && /^[^.]+(?:\.[^.]+)*$/.test(item.path) && item.options.length >= 2)
}

/** A cover as a card keeps it, or null when the card has none. @param {any} raw - as a file or a model gave it. @returns {CardCover | null} */
export function cleanCover(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const lines = (Array.isArray(raw.lines) ? raw.lines : []).map(line => words(line, 80)).filter(Boolean).slice(0, MAX_LINES)
  const openings = (Array.isArray(raw.openings) ? raw.openings : []).slice(0, MAX_OPENINGS).map(item => ({ title: words(item?.title, 24), brief: words(item?.brief, 60) }))
  const effect = cleanEffect(raw.effect)
  const choices = cleanChoices(raw.choices)
  // `st: false`: the cover stays here; the card goes to SillyTavern with its own openings, as it would without one.
  return { tagline: words(raw.tagline, 60), lines, ...(openings.some(item => item.title || item.brief) ? { openings } : {}), ...(choices.length ? { choices } : {}), ...(effect ? { effect } : {}), ...(raw.figure === false ? { figure: false } : {}), ...(COVER_LAYOUTS.includes(raw.layout) ? { layout: raw.layout } : {}), ...(raw.st === false ? { st: false } : {}) }
}

/** A few sentences as lines of a cover: cut at the full stops, the first one the line under the name. @param {string | null | undefined} summary */
export function coverWords(summary) {
  const parts = String(summary ?? '').replace(/\s+/g, ' ').trim().match(/[^。！？!?.…]+[。！？!?.…]*/g) ?? []
  const lines = parts.map(part => part.trim()).filter(Boolean)
  const first = (lines.shift() ?? '').replace(/[。.]$/, '')
  return { tagline: first.slice(0, 60), lines: lines.slice(0, MAX_LINES).map(line => line.slice(0, 80)) }
}

/** @param {string | null | undefined} text */
const plainStart = text => String(text ?? '')
  .replace(/<[^<>]{0,200}>/g, ' ')
  .replace(/\{\{[^{}]{0,80}\}\}/g, '\u0000')
  .replace(/\s+/g, ' ')
  .trim()

/** What to call an opening that has no name: its first words. @param {string | null | undefined} text */
export function openingStart(text, max = 22) {
  const start = plainStart(text).replaceAll('\u0000', '…')
  const cut = /^[^。！？!?\n]{4,}?[。！？!?]/.exec(start)?.[0] ?? start
  return cut.length > max ? `${cut.slice(0, max)}…` : cut
}

/**
 * Which of a card's openings a chat started with (the chat keeps the text, with its macros filled in): the one whose
 * words before its first macro the chat's first message starts with. -1 when none can be told.
 * @param {string[] | null | undefined} greetings
 * @param {string | null | undefined} rootText
 */
export function pickedOpening(greetings, rootText) {
  const shown = plainStart(rootText)
  if (!shown) return -1
  let best = -1
  let most = 0
  for (const [index, greeting] of (greetings ?? []).entries()) {
    // The longest run of plain words near its start, free of macros: that much must be in the chat's first message.
    const run = plainStart(greeting).slice(0, 400).split('\u0000').sort((a, b) => b.length - a.length)[0]?.trim().slice(0, 60) ?? ''
    if (run.length >= 6 && run.length > most && shown.includes(run)) {
      best = index
      most = run.length
    }
  }
  return best
}

// A variable that says how someone feels right now: its word picks the face (web/shared/closet.js faceFor: a 表情 or 动作
// of their own by its name, else the nearest of the eight). One kept for the face itself (表情; 创作角色卡 gives the card
// one, off the bar) comes before a mood in the card's own words.
const FACE = /^(?:表情|神情|expression|face)$/i
const MOOD = /心情|情绪|表情|神情|神色|mood|emotion|feeling/i

/**
 * The field of a bar that holds a face or a mood, in the group named `owner` first: its path, or ''.
 * @param {StatusSpec | null | undefined} spec
 */
export function moodPath(spec, owner = '') {
  const key = (/** @type {StatusField} */ field) => /** @type {string} */ (String(field.path).split('.').at(-1))
  const own = (/** @type {StatusField[]} */ fields) => fields.find(field => owner && String(field.path).split('.')[0] === owner) ?? fields[0]
  const faces = (spec?.fields ?? []).filter(field => FACE.test(key(field)))
  const moods = (spec?.fields ?? []).filter(field => field.show !== 'hidden' && (MOOD.test(field.label ?? '') || MOOD.test(key(field))))
  return (own(faces) ?? own(moods))?.path ?? ''
}
