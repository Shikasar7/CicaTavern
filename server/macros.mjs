// @ts-check
// 宏统一 (plans/58 第一节): one reading of SillyTavern's macros for a chat on the new rules (chat.macroPolicy, MACRO_POLICY):
// the time and date, the last messages, the card's fields, {{noop}}, {{original}}, wherever a text is made for the model
// (world book entries, constant ones, the 作者注释, a regex's replacement). Read only: what writes a variable is left as
// each place had it. A chat from before (no macroPolicy) goes on as it did, these left as written, until the player
// rebuilds it on the new rules (an automatic rebuild keeps its rules).
//
// The parser is the preset's (presets.mjs expandMacros); here is the context it reads by, given with a chat's names
// (withMacroContext) so that every place that fills in {{char}} and {{user}} (prompt.mjs replaceMacros) fills these in too.

/** The rules a new chat is on; a chat without `macroPolicy` is on 1, the rules before. */
export const MACRO_POLICY = 2
export const macroPolicyOf = chat => (Number.isInteger(chat?.macroPolicy) ? chat.macroPolicy : 1)

// Kept on a chat's names object, out of sight of what reads its two names.
export const MACRO_CONTEXT = Symbol('macroContext')

/**
 * A chat's names with what its macros read: `card`, `persona` ({ description }), `lastUser`, `lastChar` (the last
 * messages, as the turn has them), `original`. Without the new rules, the names as they are.
 */
export function withMacroContext(names, chat, context = {}) {
  if (macroPolicyOf(chat) < MACRO_POLICY) return names
  return Object.assign({ ...names }, { [MACRO_CONTEXT]: { ...context } })
}

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'] // the same as presets.mjs macroValue
const pad2 = n => String(n).padStart(2, '0')
// What changes each turn: what makes an entry be worked out again each turn (perTurn).
export const PER_TURN_MACRO = /\{\{\s*(?:time|date|weekday|isodate|isotime|lastmessage|lastusermessage|lastcharmessage)\s*\}\}/i
const FIELD_MACRO = /\{\{\s*(description|personality|scenario|persona|mesexamples)\s*\}\}/gi
const READ_ONLY = /\{\{\s*(time|date|weekday|isodate|isotime|lastmessage|lastusermessage|lastcharmessage|description|personality|scenario|persona|mesexamples|noop|original)\s*\}\}/gi

const fieldOf = (key, context) => {
  const card = context.card ?? {}
  return key === 'description' ? card.description
    : key === 'personality' ? card.personality
      : key === 'scenario' ? card.scenario
        : key === 'persona' ? context.persona?.description
          : key === 'mesexamples' ? card.mesExample : ''
}

/**
 * The new macros in `text`, read only. A card's field comes in with its own {{char}} and {{user}} filled (`fill`), and
 * no field inside it (a description naming {{description}} cannot go round), as presets.mjs cardField does.
 */
export function readOnlyMacros(text, context, fill = value => value, now = new Date()) {
  return String(text ?? '').replace(READ_ONLY, (whole, name) => {
    const key = name.toLowerCase()
    switch (key) {
      case 'time': return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
      case 'date': return `${now.getFullYear()}年${now.getMonth() + 1}月${now.getDate()}日`
      case 'weekday': return WEEKDAYS[now.getDay()]
      case 'isodate': return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`
      case 'isotime': return now.toTimeString().slice(0, 5)
      case 'lastusermessage': return String(context.lastUser ?? '')
      case 'lastcharmessage': return String(context.lastChar ?? '')
      case 'lastmessage': return String(context.lastUser ?? context.lastChar ?? '')
      case 'noop': return ''
      case 'original': return String(context.original ?? '')
      default: return context.inField ? whole : fill(readOnlyMacros(String(fieldOf(key, context) ?? ''), { ...context, inField: true }, fill, now))
    }
  })
}

/** Whether a text has a macro only the new rules know (what the page offers to rebuild a chat on them for). */
export function usesNewMacros(text) {
  READ_ONLY.lastIndex = 0
  const found = READ_ONLY.test(String(text ?? ''))
  READ_ONLY.lastIndex = 0
  return found
}

/**
 * Whether an entry is worked out each turn on the new rules: its text as written (before anything is filled in) has a
 * macro that changes each turn, or names a field of the card that has one.
 */
export function perTurn(content, card = null, persona = null) {
  const text = String(content ?? '')
  if (PER_TURN_MACRO.test(text)) return true
  for (const match of text.matchAll(FIELD_MACRO)) {
    if (PER_TURN_MACRO.test(String(fieldOf(match[1].toLowerCase(), { card, persona }) ?? ''))) return true
  }
  return false
}

// ─── 声明式的脚本宏 (plans/58 第 1.5 节) ───
// registerMacroLike({ name, text }) / ({ name, replace: '变量路径' }) from a script on the page: kept on the chat (by its
// owner and script), so the server puts them in with no page open; the ones of a script turned off or gone are not.
export const DECLARED_MAX = 50
const DECLARED_NAME = /^[^{}:\s][^{}:]{0,39}$/
const DECLARED_TEXT = 2000
const DECLARED_PATH = 200

/** A declared macro as kept, { name, text } or { name, path }; null for one not of that shape. */
export function declaredMacro(spec) {
  if (!spec || typeof spec !== 'object') return null
  const name = typeof spec.name === 'string' ? spec.name.trim() : ''
  if (!DECLARED_NAME.test(name)) return null
  if (typeof spec.text === 'string') return spec.text.length <= DECLARED_TEXT ? { name, text: spec.text } : null
  const path = typeof spec.replace === 'string' ? spec.replace.trim() : typeof spec.path === 'string' ? spec.path.trim() : ''
  return path && path.length <= DECLARED_PATH ? { name, path } : null
}

/** Whose a kept declared macro is: its owner (a card's id, preset:<id>, global:<name>, plugin:<id>) and its script. */
export const declaredKey = macro => `${macro.owner}\u0000${macro.script}`

/**
 * `text` with each declared macro's {{name}} (any case) put in: its text, or the variable at its path as {{getvar}}
 * reads it (`read(path)`).
 */
export function applyDeclared(text, macros, /** @type {(path: string) => unknown} */ read = () => '') {
  let out = String(text ?? '')
  for (const macro of macros ?? []) {
    if (!out.includes('{{')) break
    const name = macro.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    out = out.replace(new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`, 'gi'), () => (typeof macro.text === 'string' ? macro.text : String(read(macro.path) ?? '')))
  }
  return out
}
