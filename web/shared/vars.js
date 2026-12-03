// Variable lookup and variable macros, shared by the server (prompts) and the
// web UI (display). Variables are `{ stat_data: <chat state> }`, matching the
// paths MVU cards use (`stat_data.角色.好感度`).

/**
 * A variable update in a reply: <state> (JSON merge patch) or MVU's
 * <UpdateVariable> (also spelled <update>); group 1 the tag, group 2 the body.
 * A block ends at its closing tag, at another update block's closing tag (some
 * models mix them up: <state>…</UpdateVariable>), or, cut off, at the reply's end.
 */
export const UPDATE_BLOCK = /<(state|update(?:variable)?)>([\s\S]*?)(?:<\/(?:state|update(?:variable)?)>|(?=<(?:state|update(?:variable)?)>)|$)/gi

/** Split `a.b[0].c` or `/a/b/0/c` into keys. */
export function splitPath(path) {
  const text = String(path ?? '').trim()
  if (text.startsWith('/')) return text.slice(1).split('/').map(k => k.replace(/~1/g, '/').replace(/~0/g, '~'))
  return text.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean)
}

// Keys that lead to an object's prototype instead of a variable: a path with one is never written.
const PROTOTYPE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

/** Whether path keys stay among the variables themselves (none reaches a prototype). */
export const writablePath = keys => keys.every(key => !PROTOTYPE_KEYS.has(key))

/**
 * What was made from `base` (a copy of it with some keys changed, added or taken away), made again from `latest`
 * instead: what it changed is changed there, every other key is as `latest` has it, to any depth of plain objects.
 * Two edits each made from the same settings both stay, whichever is saved first. Anything else (a list, a number)
 * is the new one as made. A field that was not there (`base` undefined) was an empty one: two edits each adding to it
 * both stay.
 */
export function rebased(base, built, latest) {
  const plain = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
  if ((base === undefined || base === null) && plain(built)) base = {}
  if (!plain(base) || !plain(built) || !plain(latest)) return built
  const out = { ...latest }
  for (const [key, value] of Object.entries(built)) {
    if (PROTOTYPE_KEYS.has(key) || (Object.hasOwn(base, key) && JSON.stringify(base[key]) === JSON.stringify(value))) continue
    out[key] = Object.hasOwn(base, key) && Object.hasOwn(latest, key) ? rebased(base[key], value, latest[key]) : value
  }
  for (const key of Object.keys(base)) if (!Object.hasOwn(built, key)) delete out[key]
  return out
}

/**
 * A card UI's change to a variable bucket applied to what is saved now: the top-level keys in `set` take their
 * values, those in `unset` go, every other key stays as saved (a turn's template or another frame may have
 * written it since the UI opened). → a new object.
 */
export function patchVars(current, patch) {
  const out = { ...(current && typeof current === 'object' && !Array.isArray(current) ? current : {}) }
  const set = patch?.set && typeof patch.set === 'object' && !Array.isArray(patch.set) ? patch.set : {}
  for (const [key, value] of Object.entries(set)) if (!PROTOTYPE_KEYS.has(key)) out[key] = value
  for (const key of Array.isArray(patch?.unset) ? patch.unset : []) if (typeof key === 'string' && !PROTOTYPE_KEYS.has(key)) delete out[key]
  return out
}

export function getPath(root, path) {
  let cursor = root
  for (const key of splitPath(path)) {
    if (cursor === null || typeof cursor !== 'object') return undefined
    cursor = cursor[key]
  }
  return cursor
}

/**
 * Old MVU stores `[value, "description"]`; readers want the value. Only
 * numeric/boolean values are unwrapped: `["伞", "钥匙"]` is indistinguishable
 * from a described string, and current MVU cards store plain values anyway.
 */
export function isDescribed(value) {
  return Array.isArray(value) && value.length === 2 && typeof value[1] === 'string' && (typeof value[0] === 'number' || typeof value[0] === 'boolean')
}

export function unwrap(value) {
  return isDescribed(value) ? value[0] : value
}

export function variablesOf(state) {
  return { stat_data: state ?? {} }
}

/** Human-readable text of a variable: scalars as-is, structures as indented YAML-like lines. */
export function formatValue(value, indent = '') {
  const v = unwrap(value)
  if (v === undefined || v === null) return ''
  if (typeof v !== 'object') return String(v)
  if (Array.isArray(v)) {
    if (v.every(x => x === null || typeof x !== 'object')) return v.map(x => String(x)).join('、') // i18n-ignore: state values, also sent to the model
    return v.map(x => `${indent}- ${formatValue(x, `${indent}  `).trimStart()}`).join('\n')
  }
  return Object.entries(v)
    .map(([k, x]) => {
      const inner = unwrap(x)
      return inner !== null && typeof inner === 'object' && !(Array.isArray(inner) && inner.every(y => typeof y !== 'object'))
        ? `${indent}${k}:\n${formatValue(inner, `${indent}  `)}`
        : `${indent}${k}: ${formatValue(inner)}`
    })
    .join('\n')
}

const VAR_MACRO = /\{\{\s*(get|format)_(message|chat|global)_variable::([^}]*?)\s*\}\}|\{\{\s*getvar::([^}]*?)\s*\}\}/gi

export function hasVariableMacros(text) {
  VAR_MACRO.lastIndex = 0
  return VAR_MACRO.test(String(text ?? ''))
}

/** A value without MVU's marks on what may grow (`$meta`, `$__META_EXTENSIBLE__$`), which are no part of the story. */
export function withoutMarks(value) {
  if (Array.isArray(value)) return value.filter(item => !(typeof item === 'string' && item.startsWith('$__META'))).map(withoutMarks)
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$meta').map(([key, item]) => [key, withoutMarks(item)]))
}

/**
 * Resolve {{get_message_variable::p}}, {{format_message_variable::p}}, {{getvar::p}}
 * and the chat and global forms. As in SillyTavern, getvar and the chat forms read
 * the chat's own variables (`local`) and the global forms the app's (`global`);
 * a path not found there is read from the state ({stat_data}), as before.
 */
export function replaceVariableMacros(text, state, { local = null, global = null } = {}) {
  const vars = variablesOf(state)
  return String(text ?? '').replace(VAR_MACRO, (_, kind, scope, path, getvarPath) => {
    const where = getvarPath !== undefined || scope?.toLowerCase() === 'chat' ? local : scope?.toLowerCase() === 'global' ? global : null
    const own = where ? getPath(where, path ?? getvarPath) : undefined
    const value = own !== undefined ? own : getPath(vars, path ?? getvarPath)
    if (kind?.toLowerCase() === 'format') return formatValue(withoutMarks(value))
    const v = unwrap(value)
    return v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(withoutMarks(v)) : String(v)
  })
}

// ─── A chat view's states, each sent once ──────────────────────────────────
// Every message of a chat view carries the variables as they stood there (server/chats.mjs chatView): a player's
// message the same as the reply before it. A card that keeps a big state (a map, a cast: 200 KB a floor) made a
// 60-round chat a 27 MB answer, half of it states sent twice. The page asks for them shared (header
// `x-shared-states: 1`); an older page, not asking, gets them whole.

export const SHARED_STATES_HEADER = 'x-shared-states'

/** A chat view, or an answer with one under `chat`, with each message's state that is the one before's (the same object) left out. */
export function shareStates(value) {
  if (Array.isArray(value?.path)) return shareView(value)
  if (Array.isArray(value?.chat?.path)) return { ...value, chat: shareView(value.chat) }
  return value
}

function shareView(view) {
  const path = view.path.map((node, i) => (i > 0 && node.state && typeof node.state === 'object' && node.state === view.path[i - 1].state ? { ...node, state: undefined, sameState: true } : node))
  const latest = view.state && typeof view.state === 'object' ? view.path.findLastIndex(node => node.state === view.state) : -1
  return latest < 0 ? { ...view, path } : { ...view, path, state: undefined, stateAt: latest }
}

/** What shareStates left out put back, in place: the same state object where the server had one. */
export function unshareStates(value) {
  const view = Array.isArray(value?.path) ? value : Array.isArray(value?.chat?.path) ? value.chat : null
  if (!view) return value
  view.path.forEach((node, i) => {
    if (!node.sameState) return
    node.state = i > 0 ? view.path[i - 1].state : {}
    delete node.sameState
  })
  if (Number.isInteger(view.stateAt)) {
    view.state = view.path[view.stateAt]?.state ?? {}
    delete view.stateAt
  }
  return value
}
