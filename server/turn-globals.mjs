// @ts-check
// Intent exists only while a prompt is being built. Diff writes remain authoritative:
// never infer addition from two numbers, or replay a script to discover what it did.
import { getPath, splitPath, writablePath } from '../web/shared/vars.js'
import { applyWrites } from './state.mjs'

/** @import { StateTree, VariableWrite } from '../types/chat.d.ts' */
/** How a number came by its value: `existed` before the turn, or not, then `newParentDepth` says how deep the first parent it made is. @typedef {{ source: string, amounts: number[], existed: boolean, newParentDepth?: number }} Arithmetic */
/** A write that may be a counter's: added to what is there, not put in its place. @typedef {VariableWrite & { arithmetic?: Arithmetic }} GlobalWrite */

const pointer = keys => keys.map(key => '/' + key.replaceAll('~', '~0').replaceAll('/', '~1')).join('')
function numeric(value) {
  if (value === '' || value == null) return 0
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim()) return Number(value)
  return NaN
}

/** Worldbooks use paths; the preset renderer uses one literal property even for a name containing dots. */
export function macroJournal(source) {
  const byPath = new Map()
  let nestedArithmetic = false
  function record(name, change) {
    const keys = source === 'preset' ? [name] : splitPath(name)
    if (!keys.length || !writablePath(keys)) return
    const path = pointer(keys)
    if (!byPath.has(path)) byPath.set(path, [])
    byPath.get(path).push(change)
    if (change && keys.length > 1) nestedArithmetic = true
  }
  function annotate(before, writes) {
    function counter(write) {
      const steps = byPath.get(write.path)
      if (!steps || write.op !== 'replace' || !Number.isFinite(write.value)) return null
      let value = getPath(before, write.path)
      for (const step of steps) {
        // A set, delete, append or intervening script keeps the original replacement semantics.
        if (!step || step.before !== value) return null
        value = numeric(value) + step.amount
      }
      if (value !== write.value) return null
      return { ...write, arithmetic: { source, amounts: steps.map(step => step.amount), existed: steps[0].before !== undefined } }
    }

    // diffWrites emits a single replacement at the first missing parent. Split
    // it only if *every* leaf is backed by explicit arithmetic for that path.
    // Otherwise keep the original object write, including arrays and scripts.
    function newCounters(write) {
      const depth = splitPath(write.path).length
      const leaves = []
      function visit(path, value) {
        if (Number.isFinite(value)) {
          const leaf = counter({ op: 'replace', path, value })
          if (!leaf || leaf.arithmetic.existed) return false
          leaf.arithmetic.newParentDepth = depth
          leaves.push(leaf)
          return true
        }
        if (!value || typeof value !== 'object' || Array.isArray(value) || byPath.has(path)) return false
        const entries = Object.entries(value)
        return entries.length > 0 && entries.every(([key, child]) => visit(path + pointer([key]), child))
      }
      return visit(write.path, write.value) ? leaves : null
    }

    return writes.flatMap(write => {
      if (nestedArithmetic && write.op === 'replace' && write.value && typeof write.value === 'object' && getPath(before, write.path) === undefined) {
        return newCounters(write) ?? write
      }
      return counter(write) ?? write
    })
  }
  return { record, annotate }
}

/** The caller runs this while holding the settings lock. A counter that can no longer be added to (its value or a
 * parent changed kind, or was deleted meanwhile) is left as it is and its path goes in `conflicts`; the turn's other
 * writes are made as they always were, each whole or not at all. The saved chat is unaffected.
 * @param {StateTree | null | undefined} current
 * @param {GlobalWrite[] | null | undefined} writes
 * @param {string[]} [conflicts]
 */
export function applyTurnGlobals(current, writes, conflicts = []) {
  let next = current ?? {}
  for (const write of Array.isArray(writes) ? writes : []) {
    try {
      next = applyOne(next, write)
    } catch (error) {
      if (error?.code !== 'GLOBAL_CONFLICT') throw error
      conflicts.push(write.path)
    }
  }
  // Never the caller's own object, changed or not (applyWrites clones only when there is something to write).
  return next === current ? structuredClone(next) : next
}

/** @param {StateTree} current @param {GlobalWrite} write */
function applyOne(current, write) {
  return applyWrites(current, [write], (/** @type {GlobalWrite} */ write, next, keys) => {
    if (!write.arithmetic) return write.value
    const conflict = () => { throw Object.assign(new Error('global variable conflict'), { code: 'GLOBAL_CONFLICT' }) }
    let value = next
    for (const [depth, key] of keys.entries()) {
      // Only missing ancestors at or below the original creation point may
      // be built by applyWrites. Never resurrect a deleted existing parent.
      if (value === undefined && depth >= (write.arithmetic.newParentDepth ?? Infinity)) break
      if (!value || typeof value !== 'object' || Array.isArray(value)) conflict()
      value = Object.hasOwn(value, key) ? value[key] : undefined
    }
    if (value === undefined && write.arithmetic.existed) conflict()
    let result = numeric(value)
    for (const delta of write.arithmetic.amounts) result += delta
    if (!Number.isFinite(result)) conflict()
    return result
  })
}
