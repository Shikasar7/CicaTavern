// @ts-check
// Build changes over JSON values, never over domain commands. The file and wire
// choose different bases, but need identical key order and array semantics.

/**
 * What turns one JSON value into another (applied by web/shared/chat-delta.js applyChange); 0: nothing does.
 * @typedef {['=', any] | ['o', string[], { [key: string]: Change }] | ['e', { [index: string]: Change }] | ['a', [number, number, any[]]]} Change
 */
/**
 * A field of one floor, for the next one to be told from: `size` its bytes whole (undefined: not measured), `depth` how
 * many changes back a whole one is, `encoded` its reference with the change and `saved` the bytes that spares (absent: it
 * is kept whole), `failures` and `pause` of the field so far. The callers add where it stood, `index` or `id`.
 * @typedef {{ value: any, size?: number, depth: number, encoded?: any, saved?: number, failures?: number, pause?: number, index?: number, id?: string }} Prior
 */

/** @param {any} a @param {any} b @returns {Change | 0} */
export function changeOf(a, b) {
  if (a === b) return 0
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return ['=', b]
  const list = Array.isArray(a)
  if (list !== Array.isArray(b)) return ['=', b]
  if (list) {
    if (a.length === b.length) {
      /** @type {Record<string, Change> | undefined} */
      let edits
      for (let i = 0; i < a.length; i++) {
        if (a[i] === b[i]) continue
        const c = changeOf(a[i] ?? null, b[i] ?? null)
        if (c) (edits ??= {})[i] = c
      }
      return edits ? ['e', edits] : 0
    }
    const len = Math.min(a.length, b.length)
    let i = 0, tail = 0
    while (i < len && !changeOf(a[i] ?? null, b[i] ?? null)) i++
    while (i + tail < len && !changeOf(a[a.length - tail - 1] ?? null, b[b.length - tail - 1] ?? null)) tail++
    return ['a', [i, a.length - i - tail, b.slice(i, b.length - tail)]]
  }
  if (typeof a.toJSON === 'function' || typeof b.toJSON === 'function') return ['=', b]

  // Compare values while the keys line up. Most snapshots finish here.
  // Keep the work on the common prefix even when a later key has moved.
  const left = Object.keys(a)
  const right = Object.keys(b)
  let i = 0, /** @type {Record<string, Change> | undefined} */ sets
  while (i < right.length && i < left.length && left[i] === right[i]) {
    const key = right[i]
    const x = a[key], y = b[key]
    if (x !== y) {
      if (x === undefined || y === undefined) break
      const c = changeOf(x, y)
      if (c) (sets ??= Object.create(null))[key] = c
    }
    i++
  }
  if (i === left.length && i === right.length) return sets ? ['o', [], sets] : 0

  // JSON omits undefined object properties. Of the remaining suffix,
  // retain the longest prefix possible and reinsert moved keys at the end.
  const after = right.slice(i).filter(key => b[key] !== undefined)
  /** @type {string[]} */
  const gone = []
  let kept = 0
  for (; i < left.length; i++) {
    const key = left[i]
    if (a[key] === undefined) continue
    if (key === after[kept]) kept++
    else gone.push(key)
  }
  for (let j = 0; j < after.length; j++) {
    const key = after[j]
    const c = j < kept ? changeOf(a[key], b[key]) : ['=', b[key]]
    if (c) (sets ??= Object.create(null))[key] = c
  }
  return sets || gone.length ? ['o', gone, sets ?? Object.create(null)] : 0
}

/** @param {any} value */
export const bytes = value => Buffer.byteLength(JSON.stringify(value))

// All overhead has already been debited. Omitted strings can only add
// savings, so stop as soon as the exact byte count crosses the threshold.
// The two callers reuse their existing indices rather than keeping a list
// of thousands of strings just to know whether compression pays for itself.
/** @template T @param {number} balance @param {T[]} entries @param {(entry: T) => string | undefined} omittedText */
export function savesSpace(balance, entries, omittedText) {
  if (balance > 0) return true
  for (const entry of entries) {
    const text = omittedText(entry)
    if (text === undefined) continue
    balance += bytes(text)
    if (balance > 0) return true
  }
  return false
}

// Only a replacement in an existing slot leaves all JSON punctuation and key
// bytes intact. For other changes (including a move or a splice), measure anew.
// null means "unknown", never an estimated byte count used by the writer.
/** @param {any} before @param {Change | 0} delta @returns {number | null} */
function replacementBytes(before, delta) {
  if (!delta) return 0
  if (delta[0] === '=') return bytes(delta[1]) - bytes(before)
  const edits = delta[0] === 'e' ? delta[1] : delta[0] === 'o' && !delta[1].length ? delta[2] : null
  if (!edits) return null
  let adjustment = 0
  for (const k of Object.keys(edits)) {
    if (!Object.hasOwn(before, k) || before[k] === undefined) return null
    const n = replacementBytes(before[k], edits[k])
    if (n === null) return null
    adjustment += n
  }
  return adjustment
}

// One policy per field. On disk the caller forks this small value with each
// branch. A run of unrelated large snapshots must not slow every subsequent turn.
/** @param {Prior} prior @param {any} value @param {(change: Change | 0) => any} wrap @returns {Prior} */
export function candidate(prior, value, wrap) {
  const { failures = 0, pause = 0 } = prior
  // Sharing the previous result on the player's line is not evidence
  // that the *next answer* will compress. Carry the pause across it.
  if (prior.value === value) {
    const size = prior.size
    if (prior.depth >= 31) return { value, size, failures, pause, depth: 0 }
    const encoded = wrap(0)
    // During a pause we never measured the previous whole value. Charge
    // the reference but claim no saving for omitting an unknown size.
    return { value, size, failures, pause, depth: prior.depth + 1, encoded, saved: (size ?? 0) - bytes(encoded) }
  }
  if (pause) return { value, depth: 0, failures, pause: pause - 1 }
  if (prior.depth >= 31) return { value, size: bytes(value), depth: 0 }
  let size = /** @type {number} */ (prior.size) >= 400 ? undefined : bytes(value)
  if (size !== undefined && size < 400) return { value, size, depth: 0 }
  const delta = changeOf(prior.value, value)
  if (size === undefined) {
    const adjustment = !delta || delta[0] !== '=' ? replacementBytes(prior.value, delta) : null
    size = adjustment === null ? bytes(value) : /** @type {number} */ (prior.size) + adjustment
  }
  const full = { value, size, depth: 0 }
  if (size < 400) return full
  if (delta === 0 || delta[0] !== '=') {
    const encoded = wrap(delta)
    const cost = bytes(encoded)
    if (cost * 2 <= size) return { value, size, depth: prior.depth + 1, encoded, saved: size - cost }
  }
  return { ...full, failures: failures + 1, pause: failures < 2 ? 0 : Math.min(64, 8 * 2 ** (failures - 2)) }
}
