// @ts-check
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

/** Whether a reply has an MVU update block, however its tag is spelled (closed or not). */
export const hasUpdateBlock = text => /<update(?:variable)?>/i.test(String(text ?? ''))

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

/** A variable by its name as it stands (SillyTavern's names may hold a dot: 「好感.小雪」), else by its path. */
export function readNamed(root, name) {
  return root !== null && typeof root === 'object' && Object.hasOwn(root, name) ? root[name] : getPath(root, name)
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

// Group 4 SillyTavern's own {{getvar::…}} (the chat's variables), group 5 its {{getglobalvar::…}} (the app's).
const VAR_MACRO = /\{\{\s*(get|format)_(message|chat|global)_variable::([^}]*?)\s*\}\}|\{\{\s*getvar::([^}]*?)\s*\}\}|\{\{\s*getglobalvar::([^}]*?)\s*\}\}/gi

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
  return String(text ?? '').replace(VAR_MACRO, (_, kind, scope, path, getvarPath, globalName) => {
    // {{getglobalvar}} reads the app's variables only, as in SillyTavern.
    if (globalName !== undefined) return macroText(global ? readNamed(global, globalName) : undefined)
    const where = getvarPath !== undefined || scope?.toLowerCase() === 'chat' ? local : scope?.toLowerCase() === 'global' ? global : null
    const own = where ? readNamed(where, path ?? getvarPath) : undefined
    const value = own !== undefined ? own : getPath(vars, path ?? getvarPath)
    if (kind?.toLowerCase() === 'format') return formatValue(withoutMarks(value))
    return macroText(value)
  })
}

/** A variable as a macro writes it: nothing for none, a structure as JSON. */
function macroText(value) {
  const v = unwrap(value)
  return v === undefined || v === null ? '' : typeof v === 'object' ? JSON.stringify(withoutMarks(v)) : String(v)
}

// ─── SillyTavern's variable macros that write ─────────────────────────────
// {{setvar}}, {{addvar}}, {{incvar}}, {{decvar}}, {{hasvar}} / {{varexists}}, {{deletevar}} / {{flushvar}}, and the same
// with `global` for the app's variables, as SillyTavern's macros/definitions/variable-macros.js has them: the chat's
// variables (`local`) and the app's (`global`), written as a worldbook entry or a prompt renders.

const WRITE_MACRO = /\{\{\s*(?:set|add|inc|dec|has|delete|flush)(?:global)?var::|\{\{\s*(?:var|globalvar)exists::/i
const MACRO_BODY = /^\s*([A-Za-z]+)::([\s\S]*)$/
// The braces spelled so: this file goes into the status bar a card takes to SillyTavern, where two of them in a row
// would be read as a macro (server/forge/status-frame.mjs).
const OPEN = '{'.repeat(2)
const CLOSE = '}'.repeat(2)

/** Whether a text holds a SillyTavern variable macro that writes or asks ({{setvar::…}}, {{incglobalvar::…}}…). */
export function hasWriteMacros(text) {
  return WRITE_MACRO.test(String(text ?? ''))
}

/** Whether a text depends on variables: a read ({{getvar}}, {{getglobalvar}}, the Tavern Helper forms) or a write. */
export function hasAnyVariableMacros(text) {
  return hasVariableMacros(text) || hasWriteMacros(text)
}

const numeric = value => typeof value === 'number' || (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value)))

/**
 * SillyTavern's variable macros in a text that writes variables, the innermost first (so `{{setvar::a::{{getvar::b}}}}`
 * sets what b holds), each run once, in the order they are written: a {{getvar}} after a {{setvar}} reads what it set,
 * one before it what was there. A text that writes none is left as it is (replaceVariableMacros reads it).
 * @param vars - { read(scope, name), write(scope, name, value) }: scope 'local' (the chat's) or 'global' (the app's);
 *   a value of undefined deletes the variable.
 */
export function writeVariableMacros(text, vars) {
  const source = String(text ?? '')
  return hasWriteMacros(source) ? expandVariables(source, vars) : source
}

/** Left to right; a macro's arguments are expanded before it runs. Any other macro is left as written, its insides expanded. */
function expandVariables(text, vars) {
  let out = ''
  let at = 0
  while (at < text.length) {
    const open = text.indexOf(OPEN, at)
    if (open < 0) return out + text.slice(at)
    out += text.slice(at, open)
    let depth = 0
    let close = -1
    for (let i = open; i < text.length - 1; i++) {
      const pair = text.slice(i, i + 2)
      if (pair !== OPEN && pair !== CLOSE) continue
      depth += pair === OPEN ? 1 : -1
      i++
      if (depth === 0) {
        close = i + 1
        break
      }
    }
    // Unclosed: the rest stays as written.
    if (close < 0) return out + text.slice(open)
    const body = expandVariables(text.slice(open + 2, close - 2), vars)
    const parts = MACRO_BODY.exec(body)
    const result = parts ? variableMacro(parts[1], parts[2], vars) : undefined
    out += result !== undefined ? result : `${OPEN}${body}${CLOSE}`
    at = close
  }
  return out
}

/**
 * One SillyTavern variable macro, by name ('setvar', 'incglobalvar'…) and what follows its `::`: its output, or
 * undefined when the name is not one of them.
 */
export function variableMacro(name, rest, vars) {
  const kind = String(name ?? '').toLowerCase()
  if (!/^(?:(?:set|add|inc|dec|get|has|delete|flush)(?:global)?var|(?:var|globalvar)exists)$/.test(kind)) return undefined
  return runMacro(kind, String(rest ?? ''), vars)
}

function runMacro(kind, rest, vars) {
  const scope = kind.includes('global') ? 'global' : 'local'
  const at = rest.indexOf('::')
  const name = (at < 0 ? rest : rest.slice(0, at)).trim()
  const value = at < 0 ? '' : rest.slice(at + 2)
  if (!name) return ''
  const op = kind.replace('global', '')
  if (op === 'getvar') return macroText(vars.read(scope, name))
  if (op === 'hasvar' || op === 'varexists') return vars.read(scope, name) === undefined ? 'false' : 'true'
  if (op === 'setvar') {
    vars.write(scope, name, value)
    return ''
  }
  if (op === 'deletevar' || op === 'flushvar') {
    vars.write(scope, name, undefined)
    return ''
  }
  // addvar, incvar, decvar: a list gets the value pushed, numbers add up, anything else is joined on.
  const amount = op === 'incvar' ? 1 : op === 'decvar' ? -1 : value
  const current = vars.read(scope, name)
  let next
  if (Array.isArray(current)) next = [...current, amount]
  else if (typeof current === 'string' && current.trim().startsWith('[')) {
    try {
      const list = JSON.parse(current)
      next = Array.isArray(list) ? JSON.stringify([...list, amount]) : undefined
    } catch {
      next = undefined
    }
  }
  if (next === undefined) {
    const base = current === undefined || current === null || current === '' ? 0 : current
    next = numeric(base) && numeric(amount) ? Number(base) + Number(amount) : `${current ?? ''}${amount}`
  }
  // The value is still visible to subsequent macros in this prompt. Only actual
  // arithmetic carries intent; concatenation and appending a list are not deltas.
  const change = scope === 'global' && Number.isFinite(next) && Number.isFinite(Number(amount))
    ? { before: current, amount: Number(amount) } : undefined
  vars.write(scope, name, next, change)
  return op === 'addvar' ? '' : macroText(next)
}

/**
 * writeVariableMacros on plain objects ({ local, global }), changed in place. As replaceVariableMacros reads them, a
 * name the chat's variables do not have is looked up in the chat state (`{{getvar::stat_data.好感}}`).
 */
export function objectVariables(stores, state = null) {
  return {
    read: (scope, name) => {
      let value = readNamed(stores[scope] ?? {}, name)
      if (value === undefined && scope === 'local' && state) value = getPath(variablesOf(state), name)
      return value === undefined ? undefined : unwrap(value)
    },
    write: (scope, name, value) => {
      if (!stores[scope]) stores[scope] = {}
      const keys = Object.hasOwn(stores[scope], name) ? [name] : splitPath(name)
      if (!keys.length || !writablePath(keys)) return
      let cursor = stores[scope]
      for (const key of keys.slice(0, -1)) {
        if (cursor[key] === null || typeof cursor[key] !== 'object') cursor[key] = {}
        cursor = cursor[key]
      }
      const last = keys[keys.length - 1]
      if (value === undefined) delete cursor[last]
      else cursor[last] = value
    },
  }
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
