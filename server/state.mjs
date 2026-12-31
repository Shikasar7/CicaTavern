// @ts-check
// Game state updates written by the model at the end of a reply. Formats:
//   <state>{ "好感": 12, "位置": "茶馆" }</state>                 JSON merge patch (null deletes)
//   <UpdateVariable><JSONPatch>[{"op":"replace","path":"/好感","value":12}]</JSONPatch></UpdateVariable>
//                                                               MVU (zod) JSON Patch
//   <UpdateVariable> _.set('好感', 10, 12); </UpdateVariable>    MVU (classic) calls
//                                                               (_.set, _.add, and _.insert / _.assign, _.remove / _.unset / _.delete)
// The tag may also be spelled <update>; a block closed with another one's tag, or
// left open at the end of a cut-off reply, still counts (UPDATE_BLOCK). Model
// output is parsed as data by JSON/YAML parsers and a small literal parser — never evaluated.
import YAML from 'yaml'
// Old MVU values are [value, "description"]; reads and writes target the value slot.
import { isDescribed, splitPath, UPDATE_BLOCK, writablePath } from '../web/shared/vars.js'
import { CHOICES_BLOCK, SELF_CHECK_BLOCK, TIME_BOX_BLOCK, foldReasoning, reasoningRegex } from '../web/shared/basic.js'
import { FOLD_TAG } from '../web/shared/vn.js'

/** @import { StateTree, VariableWrite } from '../types/chat.d.ts' */
/** An operation of a JSON Patch as a model wrote it: only `path` is known to be text. @typedef {{ op?: unknown, path: string, from?: unknown, value?: any }} PatchOp */
/** How a command was read, so that it runs as it was written: the operation, or the call with its arguments. @typedef {{ op: PatchOp, call?: undefined } | { op?: undefined, call: string, keys: string[], args: any[], label: string }} Exact */
/**
 * A command as MVU makes it: `args` the source of each argument. A card script may have changed any of it.
 * `exact` is absent on one a script made, and on the calls MVU runs as a script's.
 * @typedef {{ type: string, args: any[], full_match?: string, reason?: string, exact?: Exact }} Command
 */
/** What update blocks make of the variables; `unread`: there was one, and nothing in it could be read. @typedef {{ state: StateTree, changes: string[], unread?: boolean, readOnlyKept?: string[] }} Updated */
/** One command of a reply, as it went (updateSteps). @typedef {{ command: Command, text: string, path: string } & ({ did: 'set' } | { did: 'idle', why: string } | { did: 'new', added: string, group: boolean })} UpdateStep */
/** Where a literal is being read. @typedef {{ src: string, pos: number }} Reader */

const HIDDEN_BLOCKS = [
  // Reasoning in its own tag (<thinking>, <思考>…): folded on the page, not story for summaries or pictures. First, so
  // an update or choices block the thinking only names (「结尾输出 <UpdateVariable>」) takes no story with it.
  reasoningRegex([], { open: false }),
  UPDATE_BLOCK,
  /<StatusPlaceHolderImpl\s*\/>/gi,
  /<CreationPage\s*\/>/gi,
  // The built-in preset's time box and choices (web/shared/basic.js): the page draws them itself.
  TIME_BOX_BLOCK,
  CHOICES_BLOCK,
  SELF_CHECK_BLOCK,
  // 裁判表's judgment: a card shows it as it likes, but it is no story.
  /<judge>[\s\S]*?(?:<\/judge>|$)/gi,
]

// What a reply cut off may end in. The update and choices blocks run to the end of the text when unclosed, so a half
// one would be read as a whole one.
const OPEN_BLOCK = new RegExp(`<(state|update(?:variable)?|time_box|choices|self_check|judge|${FOLD_TAG})>(?![\\s\\S]*</\\1>)[\\s\\S]*$`, 'i')

/** A reply that stopped partway, without what it was in the middle of: a block, a template, a tag or a speaker's mark. @param {unknown} text */
export function withoutOpenEnd(text) {
  return String(text ?? '')
    .replace(OPEN_BLOCK, '')
    .replace(/<%(?![\s\S]*%>)[\s\S]*$/, '')
    .replace(/(?:<[^<>\n]*|【[^】\n]*)$/, '')
    .trimEnd()
}

/**
 * Reply text as shown to the player when the card has no display regex: bookkeeping removed.
 * @param {unknown} text
 * @param {string[]} [reasoningTags] - the reply's own thinking tags (a preset's custom reasoning format, plans/58), besides FOLD_TAG's.
 */
export function displayText(text, reasoningTags = []) {
  let out = String(text ?? '')
  // A reply's own tags by their nesting, and one never closed to the end (shared/basic.js reasoningSpans, as the page folds them).
  if (reasoningTags?.length) out = foldReasoning(out, reasoningTags, () => '', { open: true, builtin: false })
  for (const re of HIDDEN_BLOCKS) out = out.replace(re, '')
  return out.replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * What the update blocks in `text` make of `state`.
 * @param {StateTree | null | undefined} state
 * @param {string} text
 * @returns {Updated} { state, changes }, and `unread: true` when the reply has an update block and nothing in it could be read.
 */
export function applyStateUpdates(state, text) {
  const read = readUpdates(state, text)
  const changes = runCommands(read.state, read.commands)
  return { state: read.state, changes: [...new Set([...read.changes, ...changes])], ...(read.unread ? { unread: true } : {}) }
}

// MVU's names for what a JSON Patch operation does (its commands, as card scripts see them at COMMAND_PARSED).
/** @type {Record<string, string>} */
const COMMAND_OF = { replace: 'set', delta: 'add', add: 'insert', insert: 'insert', remove: 'delete', move: 'move', copy: 'copy' }
// The calls an update block may write, as MVU's classic syntax has them.
const CALLS = /_\.(set|add|insert|assign|remove|unset|delete)\s*\(([\s\S]*?)\)\s*;/g
// MVU's names for the calls a reply writes other than _.set and _.add.
/** @type {Record<string, string>} */
const CALL_OF = { insert: 'insert', assign: 'insert', remove: 'delete', unset: 'delete', delete: 'delete' }

/**
 * A reply's update blocks read the way MVU reads them, without running them yet: card scripts may change the
 * commands in between (card-scripts.mjs, MVU's COMMAND_PARSED), then applyCommands runs them.
 * @param {StateTree | null | undefined} state
 * @param {string} text
 * @returns {{ state: StateTree, commands: Command[], changes: string[], unread: boolean }} `state` a copy of `state` with the reply's <state> patches merged in
 *   (they are no MVU commands), `changes` what those patches set; each command is { type, args, full_match, reason }
 *   as MVU makes it (args are the source of each argument), with `exact` (not enumerable): the operation as read,
 *   run as it was when a script left the command alone.
 */
export function readUpdates(state, text) {
  let next = structuredClone(state ?? {})
  /** @type {string[]} */
  const changes = []
  /** @type {Command[]} */
  const commands = []
  let wrote = false
  let read = false
  const command = (/** @type {string} */ type, /** @type {any[]} */ args, /** @type {string} */ fullMatch, /** @type {Exact} */ exact) => Object.defineProperty({ type, args, full_match: fullMatch, reason: '' }, 'exact', { value: exact })
  const blocks = [...String(text ?? '').matchAll(UPDATE_BLOCK)]
  const isState = (/** @type {RegExpMatchArray} */ match) => match[1].toLowerCase() === 'state'
  // <state> patches first, then MVU's updates.
  for (const match of blocks.filter(isState)) {
    const patch = parseLoose(match[2])
    if (patch && typeof patch === 'object' && !Array.isArray(patch)) {
      next = mergePatch(next, patch)
      changes.push(...Object.keys(patch).filter(key => writablePath([key])))
    }
  }
  for (const match of blocks.filter(match => !isState(match))) {
    const body = match[2]
    if (body.trim()) wrote = true
    for (const ops of jsonPatches(body)) {
      read = true
      for (const op of ops) {
        if (!op || typeof op !== 'object' || typeof op.path !== 'string') continue
        const args = op.op === 'move' || op.op === 'copy' ? [String(op.from ?? ''), op.path] : op.op === 'remove' ? [op.path] : [op.path, JSON.stringify(op.value ?? null)]
        commands.push(command(COMMAND_OF[/** @type {string} */ (op.op)] ?? String(op.op), args, JSON.stringify(op), { op }))
      }
    }
    for (const call of body.matchAll(CALLS)) {
      let args
      try {
        args = parseArgs(call[2])
      } catch {
        continue
      }
      read = true
      const [pathArg] = args
      if (typeof pathArg !== 'string') continue
      const keys = statKeys(pathArg)
      if (!keys.length) continue
      const sources = args.map(arg => JSON.stringify(arg ?? null))
      // MVU's other calls (a list gains or loses an item, a key is added or taken out) run as a card script's would.
      const other = CALL_OF[call[1]]
      commands.push(other ? { type: other, args: sources, full_match: call[0], reason: '' } : command(call[1], sources, call[0], { call: call[1], keys, args, label: pathArg }))
    }
  }
  return { state: next, commands, changes, unread: wrote && !read }
}

/**
 * `commands` (readUpdates, maybe changed by card scripts) run on a copy of `state`.
 * @param {StateTree | null | undefined} state
 * @param {Command[]} commands
 * @returns {{ state: StateTree, changes: string[] }} `changes` the paths they set.
 */
export function applyCommands(state, commands) {
  const next = structuredClone(state ?? {})
  return { state: next, changes: [...new Set(runCommands(next, commands))] }
}

/**
 * 这轮变量没更新上 (turn-vars.mjs): a reply's update read as the turn reads it, then run one command at a time from
 * `state`, to tell which of them did nothing and which wrote a variable the state did not have.
 * @param {StateTree | null | undefined} state
 * @param {string} text
 * @returns {{ lost: string[], steps: UpdateStep[] }} `lost` the text of each piece that could not be read ('' for an operation of a broken
 *   patch, which cannot be cut out of it); `steps` one per command, in order: { command, text, path, did, why, added,
 *   group }. `did` is 'set', 'idle' (it changed nothing; `why` says what stopped it: 'missing', 'notNumber', 'noFrom',
 *   'nothing') or 'new' (`added` the first key of its path the state did not have; `group` whether that key went into
 *   a list, or a set of like objects such as one per character, where new keys come and go).
 */
export function updateSteps(state, text) {
  /** @type {string[]} */
  const lost = []
  for (const match of [...String(text ?? '').matchAll(UPDATE_BLOCK)]) {
    if (match[1].toLowerCase() === 'state') continue
    const body = match[2]
    for (const source of patchSources(body)) {
      if (Array.isArray(parseLoose(source))) continue
      const written = source.match(OP_START)?.length ?? 0
      for (let left = written - salvagePatch(source).length; left > 0; left--) lost.push('')
    }
    for (const call of body.matchAll(CALLS)) {
      try {
        parseArgs(call[2])
      } catch {
        lost.push(call[0])
      }
    }
  }
  const read = readUpdates(state, text)
  const next = read.state
  const steps = read.commands.map(/** @returns {UpdateStep} */ command => {
    const keys = commandKeys(command)
    const kind = /** @type {string} */ (command.exact?.op?.op ?? command.exact?.call ?? command.type)
    const base = { command, text: String(command.full_match ?? ''), path: keys.join('.') }
    if (!keys.length) return { ...base, did: 'idle', why: 'nothing' }
    const known = keys.findIndex((_, at) => readRaw(next, keys.slice(0, at + 1)) === undefined)
    const was = readValue(next, keys)
    const holder = known > 0 ? readRaw(next, keys.slice(0, known)) : known === 0 ? next : null
    const changed = runCommands(next, [command]).length > 0
    if (!changed) {
      const why = /^(remove|delete|unset)$/.test(kind) ? 'missing' : /^(delta|add)$/.test(kind) && was !== undefined ? 'notNumber' : /^(move|copy)$/.test(kind) ? 'noFrom' : 'nothing'
      return { ...base, did: 'idle', why }
    }
    // An item put at the end of a list, or a key taken out, writes no new name.
    if (known < 0 || keys[known] === '-' || /^(remove|delete|unset)$/.test(kind)) return { ...base, did: 'set' }
    return { ...base, did: 'new', added: keys.slice(0, known + 1).join('.'), group: isGroup(holder) }
  })
  return { lost, steps }
}

/** The keys a command (readUpdates) writes to: a move's or copy's the place it puts the value. @param {Command} command @returns {string[]} */
function commandKeys(command) {
  if (command?.exact?.op) return statKeys(command.exact.op.path)
  if (command?.exact?.call) return command.exact.keys
  if (!Array.isArray(command?.args)) return []
  const at = argValue(command.type === 'move' || command.type === 'copy' ? command.args[1] : command.args[0])
  return typeof at === 'string' ? statKeys(at) : []
}

/** A list, or an object of two or more objects (one per character, item, place…): new keys there are new entries. @param {any} holder */
function isGroup(holder) {
  if (Array.isArray(holder)) return true
  if (!holder || typeof holder !== 'object') return false
  const values = Object.values(holder)
  return values.length >= 2 && values.every(value => value && typeof value === 'object' && !Array.isArray(value) && !isDescribed(value))
}

/** Runs `commands` on `next` itself. → the paths they set. @param {StateTree} next @param {Command[] | null | undefined} commands */
function runCommands(next, commands) {
  /** @type {string[]} */
  const changes = []
  for (const command of commands ?? []) {
    const exact = command?.exact
    if (exact?.op) {
      const changed = applyPatchOp(next, exact.op)
      if (changed) changes.push(changed)
    } else if (exact?.call) {
      // As _.set and _.add have always been played: their path counts as set even when the value could not be added.
      const { keys, args } = exact
      if (exact.call === 'set') {
        setPath(next, keys, args.length >= 3 ? args[2] : args[1])
      } else {
        const current = Number(readValue(next, keys) ?? 0)
        const delta = Number(args[1])
        if (Number.isFinite(current) && Number.isFinite(delta)) setPath(next, keys, current + delta)
      }
      changes.push(exact.label)
    } else {
      const changed = runScriptCommand(next, command)
      if (changed) changes.push(changed)
    }
  }
  return changes
}

/** One argument of a command a card script wrote or changed: JSON, a JS literal, else the text as it is. @param {any} source @returns {any} */
function argValue(source) {
  if (typeof source !== 'string') return source
  const text = source.trim()
  try {
    return JSON.parse(text)
  } catch {
    try {
      const [value] = parseArgs(text)
      return value === undefined ? text : value
    } catch {
      return text
    }
  }
}

/**
 * A command in MVU's own shape, as a card script made or changed it: set, add, insert (assign), delete (remove),
 * move and copy, with MVU's arguments (_.set takes the new value last, insert and delete may name a key).
 * → the path it set, or null.
 * @param {StateTree} next @param {Command} command
 * @returns {string | null}
 */
function runScriptCommand(next, command) {
  if (!command || typeof command !== 'object' || !Array.isArray(command.args)) return null
  const values = command.args.map(argValue)
  const keysOf = (/** @type {any} */ value) => (typeof value === 'string' ? statKeys(value) : [])
  const keys = keysOf(values[0])
  if (!keys.length) return null
  const label = keys.join('.')
  switch (command.type) {
    case 'set':
      return values.length >= 2 && setPath(next, keys, values.length >= 3 ? values[2] : values[1]) ? label : null
    case 'add': {
      const target = readRaw(next, keys)
      if (Array.isArray(target)) return insertPath(next, [...keys, '-'], values[1]) ? label : null
      const current = Number(readValue(next, keys) ?? 0)
      const delta = Number(values[1])
      return Number.isFinite(current) && Number.isFinite(delta) && setPath(next, keys, current + delta) ? label : null
    }
    case 'insert':
    case 'assign': {
      if (values.length >= 3) return insertPath(next, [...keys, String(values[1])], values[2]) ? label : null
      const target = readRaw(next, keys)
      if (Array.isArray(target)) return insertPath(next, [...keys, '-'], values[1]) ? label : null
      if (isPlainObject(target) && isPlainObject(values[1])) {
        for (const [key, value] of Object.entries(values[1])) if (writablePath([key])) target[key] = value
        return label
      }
      return insertPath(next, keys, values[1]) ? label : null
    }
    case 'delete':
    case 'remove': {
      if (values.length < 2) return removePath(next, keys) ? label : null
      const target = readRaw(next, keys)
      // A list loses the item named (or at the index given); anything else the key.
      if (Array.isArray(target)) {
        const found = typeof values[1] === 'number' ? values[1] : target.findIndex((/** @type {any} */ item) => JSON.stringify(item) === JSON.stringify(values[1]))
        return found >= 0 && found < target.length && removePath(next, [...keys, String(found)]) ? label : null
      }
      return removePath(next, [...keys, String(values[1])]) ? label : null
    }
    case 'move':
    case 'copy':
      return applyPatchOp(next, { op: command.type, from: values[0], path: values[1] })
    default:
      return null
  }
}

const isPlainObject = (/** @type {any} */ value) => value !== null && typeof value === 'object' && !Array.isArray(value)

/**
 * Variable writes from templates (template.mjs diffWrites: replace/remove on
 * JSON-pointer paths) played back on a copy of `state`. Values land as written:
 * no `stat_data` prefix to drop and no old-MVU value slot, since the paths come
 * from the state itself.
 * @param {StateTree | null | undefined} state
 * @param {VariableWrite[] | null | undefined} writes
 * @param {((write: VariableWrite, next: StateTree, keys: string[]) => any) | null} [resolveReplacement] - what to put there instead of a replacement's own value.
 * @returns {StateTree}
 */
export function applyWrites(state, writes, resolveReplacement = null) {
  if (!Array.isArray(writes) || !writes.length) return state ?? {}
  let next = structuredClone(state ?? {})
  for (const write of writes) {
    if (!write || typeof write.path !== 'string') continue
    const keys = splitPath(write.path)
    if (!writablePath(keys)) continue
    if (!keys.length) {
      if (write.op === 'replace' && write.value && typeof write.value === 'object' && !Array.isArray(write.value)) next = structuredClone(write.value)
      continue
    }
    const last = /** @type {string} */ (keys.at(-1))
    if (write.op === 'remove') {
      const parent = readRaw(next, keys.slice(0, -1))
      if (parent !== null && typeof parent === 'object') delete parent[last]
    } else if (write.op === 'replace') {
      const value = resolveReplacement ? resolveReplacement(write, next, keys) : write.value
      parentOf(next, keys)[last] = structuredClone(value)
    }
  }
  return next
}

/**
 * What turned `before` into `after`, as writes applyWrites plays back (a top-level key replaced or removed): how a
 * change made outside the update blocks (a card script at a turn's start) is kept with the turn and played back.
 * @param {StateTree | null | undefined} before @param {StateTree | null | undefined} after
 */
export function stateWrites(before, after) {
  const pointer = (/** @type {string} */ key) => `/${String(key).replace(/~/g, '~0').replace(/\//g, '~1')}`
  const was = before ?? {}
  const now = after ?? {}
  /** @type {VariableWrite[]} */
  const writes = []
  for (const [key, value] of Object.entries(now)) if (JSON.stringify(value) !== JSON.stringify(was[key])) writes.push({ op: 'replace', path: pointer(key), value: structuredClone(value) })
  for (const key of Object.keys(was)) if (!Object.hasOwn(now, key)) writes.push({ op: 'remove', path: pointer(key) })
  return writes
}

/** The variables template writes touch, as dotted paths (for a turn's stateChanges). @param {VariableWrite[] | null | undefined} writes */
export function writeLabels(writes) {
  return (Array.isArray(writes) ? writes : []).map(write => splitPath(write?.path ?? '').join('.')).filter(Boolean)
}

/** JSON first; YAML accepts the trailing commas and single quotes models sometimes write. @param {unknown} text @returns {any} */
function parseLoose(text) {
  const source = String(text ?? '').trim()
  try {
    return JSON.parse(source)
  } catch {
    try {
      return YAML.parse(source)
    } catch {
      return null
    }
  }
}

/**
 * A `"` inside a string that nothing valid could follow is part of the text, as is a line break:
 * what models leave unescaped in the story text they put in a value.
 * @param {string} source
 */
function mendStrings(source) {
  let out = ''
  let inString = false
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (!inString) {
      inString = ch === '"'
      out += ch
    } else if (ch === '\\') {
      out += ch + (source[++i] ?? '')
    } else if (ch === '\n' || ch === '\r' || ch === '\t') {
      out += ch === '\n' ? '\\n' : ch === '\t' ? '\\t' : ''
    } else if (ch === '"') {
      const after = /\S/.exec(source.slice(i + 1, i + 80))?.[0] ?? ''
      if (!after || ',}]:'.includes(after)) {
        inString = false
        out += ch
      } else out += '\\"'
    } else out += ch
  }
  return out
}

const CLOSER = { '{': '}', '[': ']' }

/**
 * Brackets in `text` from `from`, outside its strings.
 * @param {string} text
 * @param {number} [from]
 * @returns {{ end: number, kept: string, wanted: string[], inString: boolean }} `end` just past the one closing the first (-1 when none does);
 *   `kept` the text without closers that close nothing; `wanted` the closers it still needs, innermost last.
 */
function balance(text, from = 0) {
  /** @type {string[]} */
  const wanted = []
  let kept = ''
  let end = -1
  let inString = false
  for (let i = from; i < text.length; i++) {
    const ch = text[i]
    if (inString) {
      if (ch === '\\') kept += ch + (text[++i] ?? '')
      else {
        inString = ch !== '"'
        kept += ch
      }
      continue
    }
    if (ch === '"') inString = true
    else if (ch === '{' || ch === '[') wanted.push(CLOSER[ch])
    else if (ch === '}' || ch === ']') {
      if (wanted.at(-1) !== ch) continue
      wanted.pop()
      if (!wanted.length && end < 0) end = i + 1
    }
    kept += ch
  }
  return { end, kept, wanted, inString }
}

/** @param {any} value @returns {value is PatchOp} */
const isOp = value => value !== null && typeof value === 'object' && typeof value.op === 'string' && typeof value.path === 'string'
const OP_START = /\{\s*"(?:op|path)"\s*:/g

/** @param {string} text @param {number} from */
function nextOp(text, from) {
  OP_START.lastIndex = from
  return OP_START.exec(text)?.index ?? -1
}

/**
 * The operations that can be read in a patch that does not parse as a whole, each on its own: a stray or
 * missing bracket in one (measured: about one patch in twelve) costs that one at most, not the turn's whole
 * update. An operation cut off by the end of a reply is left out, not guessed at.
 * @param {string} source
 * @returns {any[]}
 */
function salvagePatch(source) {
  const text = mendStrings(source)
  const mended = parseLoose(text)
  if (Array.isArray(mended)) return mended
  const finished = text.trimEnd().endsWith(']')
  /** @type {PatchOp[]} */
  const ops = []
  for (let start = nextOp(text, 0); start >= 0;) {
    const { end } = balance(text, start)
    const whole = end > 0 ? parseLoose(text.slice(start, end)) : null
    if (isOp(whole)) {
      ops.push(whole)
      start = nextOp(text, end)
      continue
    }
    const after = nextOp(text, start + 1)
    if (after >= 0 || finished) {
      const piece = balance(text.slice(start, after < 0 ? text.length : after))
      const repaired = piece.inString ? null : parseLoose(piece.kept.replace(/[\s,]+$/, '') + piece.wanted.reverse().join(''))
      if (isOp(repaired)) ops.push(repaired)
    }
    start = after
  }
  return ops
}

/** The text of each JSON Patch array inside an update block: <JSONPatch> tags (a cut-off reply may not close them), else a bare top-level array. @param {string} body */
function patchSources(body) {
  const tagged = [...body.matchAll(/<JSONPatch>([\s\S]*?)(?:<\/JSONPatch>|$)/gi)].map(m => m[1])
  return tagged.length ? tagged : (/^\s*\[[\s\S]*\]\s*$/m.test(body) ? [body.slice(body.indexOf('['), body.lastIndexOf(']') + 1)] : [])
}

/** Every JSON Patch array inside an update block: <JSONPatch> tags (a cut-off reply may not close them), else a bare top-level array. @param {string} body @returns {any[][]} */
function jsonPatches(body) {
  return patchSources(body).flatMap(source => {
    const whole = parseLoose(source)
    if (Array.isArray(whole)) return [whole]
    const ops = salvagePatch(source)
    return ops.length ? [ops] : []
  })
}

/**
 * Apply one RFC 6902 operation (plus MVU's `delta` and `insert`) to `root`.
 * Paths are JSON Pointers relative to the state; a leading `/stat_data` is accepted.
 * @param {StateTree} root
 * @param {PatchOp} op
 * @returns {string | null} the path that changed, or null.
 */
function applyPatchOp(root, op) {
  if (!op || typeof op !== 'object' || typeof op.path !== 'string') return null
  const keys = statKeys(op.path)
  const label = keys.join('.')
  switch (op.op) {
    case 'replace':
      return setPath(root, keys, op.value) ? label : null
    case 'add':
    case 'insert':
      return insertPath(root, keys, op.value) ? label : null
    case 'remove':
      return removePath(root, keys) ? label : null
    case 'delta': {
      const current = Number(readValue(root, keys) ?? 0)
      const delta = Number(op.value)
      return Number.isFinite(current) && Number.isFinite(delta) && setPath(root, keys, current + delta) ? label : null
    }
    case 'move':
    case 'copy': {
      if (typeof op.from !== 'string') return null
      const from = statKeys(op.from)
      if (!from.length) return null
      const value = structuredClone(readRaw(root, from))
      if (value === undefined) return null
      if (op.op === 'move') removePath(root, from)
      return insertPath(root, keys, value) ? label : null
    }
    default:
      return null
  }
}

/**
 * Path keys relative to the state; a leading `stat_data` (as cards often write) is dropped. None for a
 * path that reaches a prototype (`__proto__`…): model output and card scripts must not change the server's objects.
 * @param {string} path
 */
function statKeys(path) {
  const keys = splitPath(path)
  if (keys[0] === 'stat_data') keys.shift()
  return writablePath(keys) ? keys : []
}

/** @param {any} target @param {Record<string, any>} patch */
function mergePatch(target, patch) {
  /** @type {Record<string, any>} */
  const out = target && typeof target === 'object' && !Array.isArray(target) ? { ...target } : {}
  for (const [key, value] of Object.entries(patch)) {
    if (!writablePath([key])) continue
    if (value === null) delete out[key]
    else if (typeof value === 'object' && !Array.isArray(value)) out[key] = mergePatch(out[key], value)
    else out[key] = value
  }
  return out
}


// The state's own values only, never what objects inherit (toString…).
/** @param {any} object @param {string[]} keys @returns {any} */
function readRaw(object, keys) {
  let cursor = object
  for (const key of keys) {
    if (cursor === null || typeof cursor !== 'object' || !Object.hasOwn(cursor, key)) return undefined
    cursor = cursor[key]
  }
  return cursor
}

/** @param {any} object @param {string[]} keys @returns {any} */
function readValue(object, keys) {
  const value = readRaw(object, keys)
  return isDescribed(value) ? value[0] : value
}

/** Parent container of the last key, creating plain objects on the way. @param {any} object @param {string[]} keys @returns {any} */
function parentOf(object, keys) {
  let cursor = object
  for (const key of keys.slice(0, -1)) {
    if (cursor[key] === null || typeof cursor[key] !== 'object') cursor[key] = {}
    cursor = cursor[key]
  }
  return cursor
}

/**
 * 只读变量: a reply's update with what the card marks read-only (paths) put back as it was before the reply.
 * One the state did not have yet may still be written once (a chat from before the card had it).
 * @param {StateTree | null | undefined} before
 * @param {Updated} updated - { state, changes, … } as applyStateUpdates gives it. → the same, with `readOnlyKept`: the paths put back.
 * @param {string[] | null | undefined} paths
 * @returns {Updated}
 */
export function keepReadOnly(before, updated, paths) {
  if (!Array.isArray(paths) || !paths.length || !updated?.state) return updated
  const read = (/** @type {any} */ root, /** @type {string[]} */ keys) => keys.reduce((/** @type {any} */ at, key) => (at === null || typeof at !== 'object' ? undefined : at[key]), root)
  /** @type {string[]} */
  const kept = []
  let state = updated.state
  for (const path of paths) {
    const keys = splitPath(path)
    if (!keys.length || !writablePath(keys)) continue
    const was = read(before, keys)
    if (was === undefined || JSON.stringify(was) === JSON.stringify(read(state, keys))) continue
    if (!kept.length) state = structuredClone(state)
    // The value as it was kept, its description with it: nothing of the reply's stays.
    let at = state
    for (const key of keys.slice(0, -1)) {
      if (at[key] === null || typeof at[key] !== 'object') at[key] = {}
      at = at[key]
    }
    at[/** @type {string} */ (keys.at(-1))] = structuredClone(was)
    kept.push(path)
  }
  if (!kept.length) return updated
  const named = new Set(kept.flatMap(path => [path, splitPath(path).join('.'), `/${splitPath(path).join('/')}`]))
  return { ...updated, state, changes: (updated.changes ?? []).filter(change => !named.has(change)), readOnlyKept: kept }
}

/** `value` at a dotted path of `state`, the objects on the way made as needed; a path that is not a variable's is left. @param {StateTree} state @param {string} path @param {any} value */
export function setStatePath(state, path, value) {
  const keys = splitPath(path)
  if (writablePath(keys)) setPath(state, keys, value)
}

/** The paths in `written` that `kept` no longer has (variable rules drop what they do not name), the shortest of each. @param {any} written @param {any} kept @param {string[]} [keys] @returns {string[]} */
export function lostPaths(written, kept, keys = []) {
  /** @type {string[]} */
  const lost = []
  for (const [key, value] of Object.entries(written ?? {})) {
    if (key.startsWith('$')) continue
    const path = [...keys, key]
    if (!Object.hasOwn(kept ?? {}, key)) lost.push(path.join('.'))
    else if (value && typeof value === 'object' && !Array.isArray(value) && kept[key] && typeof kept[key] === 'object') lost.push(...lostPaths(value, kept[key], path))
  }
  return lost
}

/** @param {any} object @param {string[]} keys @param {any} value */
function setPath(object, keys, value) {
  const last = keys.at(-1)
  if (last === undefined) return false
  const parent = parentOf(object, keys)
  if (isDescribed(parent[last]) && !Array.isArray(value)) parent[last][0] = value
  else parent[last] = value
  return true
}

/** @param {any} object @param {string[]} keys @param {any} value */
function insertPath(object, keys, value) {
  const last = keys.at(-1)
  if (last === undefined) return false
  // `-` appends to a list. Where none is yet (a chat older than the variable, or one value written in its place), start
  // one with what was there: as an object, each later add would overwrite its one key "-" and the earlier item be lost.
  if (last === '-' && keys.length > 1) {
    const holder = parentOf(object, keys.slice(0, -1))
    const was = holder[/** @type {string} */ (keys.at(-2))]
    const earlier = was && typeof was === 'object' && !Array.isArray(was) && Object.keys(was).join() === '-' ? [was['-']] : null
    if (was === undefined || was === null) holder[/** @type {string} */ (keys.at(-2))] = []
    else if (earlier) holder[/** @type {string} */ (keys.at(-2))] = earlier
    else if (typeof was !== 'object') holder[/** @type {string} */ (keys.at(-2))] = [was]
  }
  const parent = parentOf(object, keys)
  if (Array.isArray(parent)) {
    const index = last === '-' ? parent.length : Number(last)
    if (!Number.isInteger(index) || index < 0 || index > parent.length) return false
    parent.splice(index, 0, value)
    return true
  }
  parent[last] = value
  return true
}

/** @param {any} object @param {string[]} keys */
function removePath(object, keys) {
  const last = keys.at(-1)
  if (last === undefined) return false
  const parent = readRaw(object, keys.slice(0, -1))
  if (parent === null || typeof parent !== 'object' || !Object.hasOwn(parent, last)) return false
  if (Array.isArray(parent)) parent.splice(Number(last), 1)
  else delete parent[last]
  return true
}

/** Parse a comma-separated list of JS literals (strings, numbers, bools, null, arrays, objects). @param {string} source */
export function parseArgs(source) {
  const p = { src: withoutComments(source), pos: 0 }
  /** @type {any[]} */
  const values = []
  skip(p)
  while (p.pos < p.src.length) {
    values.push(parseValue(p))
    skip(p)
    if (p.src[p.pos] !== ',') break
    p.pos++
    skip(p)
  }
  // Something after the last value that is not one (`_.set('a', 20 x)`): the call is not read, and 这轮变量没更新上
  // says so, rather than the value before it being taken as all there was.
  if (p.pos < p.src.length) throw new Error(`unexpected text at ${p.pos}`)
  return values
}

/** `//` comments to the end of their line taken out, those inside a string ('https://…') left in it. @param {string} source */
function withoutComments(source) {
  let out = ''
  let quote = ''
  for (let i = 0; i < source.length; i++) {
    const ch = source[i]
    if (quote) {
      out += ch
      if (ch === '\\' && i + 1 < source.length) out += source[++i]
      else if (ch === quote) quote = ''
    } else if (ch === '/' && source[i + 1] === '/') {
      while (i < source.length && source[i] !== '\n') i++
      if (i < source.length) out += '\n'
    } else {
      if (ch === '"' || ch === "'" || ch === '`') quote = ch
      out += ch
    }
  }
  return out
}

/** @param {Reader} p */
function skip(p) {
  while (/\s/.test(p.src[p.pos] ?? '')) p.pos++
}

/** @param {Reader} p @returns {any} */
function parseValue(p) {
  skip(p)
  const ch = p.src[p.pos]
  if (ch === '"' || ch === "'" || ch === '`') return parseString(p, ch)
  if (ch === '[') return parseList(p, ']', () => parseValue(p), /** @type {any[]} */ ([]), (acc, v) => acc.push(v))
  if (ch === '{') {
    return parseList(p, '}', /** @returns {[string, any]} */ () => {
      const q = p.src[p.pos]
      const key = q === '"' || q === "'" ? parseString(p, q) : parseIdent(p)
      skip(p)
      if (p.src[p.pos++] !== ':') throw new Error('expected :')
      return [key, parseValue(p)]
    }, /** @type {Record<string, any>} */ ({}), (acc, [k, v]) => { acc[k] = v })
  }
  const word = /^(true|false|null|undefined)\b/i.exec(p.src.slice(p.pos))
  if (word) {
    p.pos += word[0].length
    const w = word[0].toLowerCase()
    return w === 'true' ? true : w === 'false' ? false : null
  }
  // A number, or sums of numbers as models write them (`20 + 3`, `(10 - 2) * 1.5`).
  if (/[-+(\d.]/.test(ch ?? '')) return parseSum(p)
  throw new Error(`unexpected token at ${p.pos}`)
}

/** @param {Reader} p @returns {number} */
function parseSum(p) {
  let value = parseProduct(p)
  for (skip(p); p.src[p.pos] === '+' || p.src[p.pos] === '-'; skip(p)) {
    const op = p.src[p.pos++]
    const right = parseProduct(p)
    value = op === '+' ? value + right : value - right
  }
  return value
}

/** @param {Reader} p @returns {number} */
function parseProduct(p) {
  let value = parseFactor(p)
  for (skip(p); p.src[p.pos] === '*' || p.src[p.pos] === '/' || p.src[p.pos] === '%'; skip(p)) {
    const op = p.src[p.pos++]
    const right = parseFactor(p)
    value = op === '*' ? value * right : op === '/' ? value / right : value % right
  }
  if (!Number.isFinite(value)) throw new Error('not a number')
  return value
}

/** @param {Reader} p @returns {number} */
function parseFactor(p) {
  skip(p)
  const ch = p.src[p.pos]
  if (ch === '-' || ch === '+') {
    p.pos++
    const value = parseFactor(p)
    return ch === '-' ? -value : value
  }
  if (ch === '(') {
    p.pos++
    const value = parseSum(p)
    skip(p)
    if (p.src[p.pos++] !== ')') throw new Error('expected )')
    return value
  }
  const number = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(p.src.slice(p.pos))
  if (!number) throw new Error(`unexpected token at ${p.pos}`)
  p.pos += number[0].length
  return Number(number[0])
}

/**
 * A list or an object, put together in `acc`.
 * @template A, V
 * @param {Reader} p @param {string} close @param {() => V} item @param {A} acc @param {(acc: A, value: V) => unknown} add
 */
function parseList(p, close, item, acc, add) {
  p.pos++
  skip(p)
  while (p.src[p.pos] !== close) {
    if (p.pos >= p.src.length) throw new Error('unterminated literal')
    add(acc, item())
    skip(p)
    if (p.src[p.pos] === ',') p.pos++
    skip(p)
  }
  p.pos++
  return acc
}

// Unquoted keys: letters of any script, digits, _ and $. Without ICU (the Android
// app's Node) \p{…} is a syntax error, so it is built at run time, and there any
// non-ASCII character outside the space and punctuation blocks counts as a letter.
export const IDENT_WITHOUT_ICU =
  /^[A-Za-z_$À-ÖØ-öø-῿⁰-⿿぀-︯ﹰ-﻿Ａ-Ｚａ-ｚｦ-￯\u{10000}-\u{10FFFF}][0-9A-Za-z_$À-ÖØ-öø-῿⁰-⿿぀-︯ﹰ-﻿０-９Ａ-Ｚａ-ｚｦ-￯\u{10000}-\u{10FFFF}]*/u
const IDENT = (() => {
  try {
    return new RegExp('^[\\p{L}_$][\\p{L}\\p{N}_$]*', 'u')
  } catch {
    return IDENT_WITHOUT_ICU
  }
})()

/** @param {Reader} p */
function parseIdent(p) {
  const m = IDENT.exec(p.src.slice(p.pos))
  if (!m) throw new Error('expected key')
  p.pos += m[0].length
  return m[0]
}

/** @param {Reader} p @param {string} quote */
function parseString(p, quote) {
  p.pos++
  let out = ''
  while (p.pos < p.src.length && p.src[p.pos] !== quote) {
    if (p.src[p.pos] === '\\') {
      const next = p.src[++p.pos]
      out += next === 'n' ? '\n' : next === 't' ? '\t' : next
    } else out += p.src[p.pos]
    p.pos++
  }
  if (p.src[p.pos] !== quote) throw new Error('unterminated string')
  p.pos++
  return out
}
