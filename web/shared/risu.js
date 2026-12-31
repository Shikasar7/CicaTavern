// @ts-check
// What cards made in RisuAI carry that this app can run: their regex (extensions.risuai.customScripts, read as
// SillyTavern scripts when a card is read: server/cards.mjs) and the conditions of its CBS macros ({{#if}},
// {{#when}}, {{equal::…}} and the like), worked out after the usual macros wherever those are (server/prompt.mjs
// replaceMacros, server/presets.mjs expandMacros, web/render.js displayOf). Shared by the server and the page.
// Their trigger scripts and Lua are not run.

// ─── Regex ──────────────────────────────────────────────────────────────

/** @import { RegexScript } from '../../types/card.d.ts' */

// RisuAI's kinds of script, as SillyTavern's placements and destinations. 'edittrans' (on translated text) has none.
/** @type {Record<string, { placement: number[], promptOnly?: boolean, markdownOnly?: boolean }>} */
const KINDS = {
  editinput: { placement: [1] },
  editoutput: { placement: [2] },
  editprocess: { placement: [1, 2], promptOnly: true },
  editdisplay: { placement: [1, 2], markdownOnly: true },
}

/**
 * A RisuAI card's regex as SillyTavern scripts (before normalizeScripts): `in` the pattern, `out` the replacement
 * ($& as {{match}}), its flags without RisuAI's own (<order 2>, <cbs>…). One whose replacement is a RisuAI command
 * (`@@emo`, `@@inject`…) or whose kind has no placement here is left out; so is one `known` already has (the same
 * pattern and replacement: a card exported from here and read again).
 * @param {unknown} list - extensions.risuai.customScripts.
 * @param {RegexScript[]} [known] - the card's SillyTavern scripts.
 */
export function risuScripts(list, known = []) {
  if (!Array.isArray(list)) return []
  const seen = new Set(known.map(script => `${script?.findRegex}\u0000${script?.replaceString ?? ''}`))
  /** @type {Omit<RegexScript, 'minDepth' | 'maxDepth'>[]} */
  const out = []
  list.forEach((script, i) => {
    const kind = KINDS[String(script?.type ?? '')]
    const pattern = typeof script?.in === 'string' ? script.in : ''
    const replacement = typeof script?.out === 'string' ? script.out : ''
    if (!kind || !pattern || replacement.trimStart().startsWith('@@')) return
    const flags = script.ableFlag && typeof script.flag === 'string' ? [...new Set(script.flag.replace(/<[^>]*>/g, '').replace(/[^dgimsuy]/g, ''))].join('') : 'g'
    const findRegex = `/${pattern}/${flags}`
    const replaceString = replacement.replace(/\$&/g, '{{match}}')
    const key = `${findRegex}\u0000${replaceString}`
    if (seen.has(key)) return
    seen.add(key)
    out.push({
      id: `risu-${i + 1}`,
      scriptName: String(script.comment ?? '').trim() || `RisuAI ${i + 1}`,
      findRegex,
      replaceString,
      trimStrings: [],
      placement: kind.placement,
      disabled: false,
      markdownOnly: kind.markdownOnly === true,
      promptOnly: kind.promptOnly === true,
      substituteRegex: 0,
    })
  })
  return out
}

// ─── Conditions ─────────────────────────────────────────────────────────

/** RisuAI's truth: '1' or 'true'. @param {string | undefined} value */
const truthy = value => /^\s*(?:1|true)\s*$/i.test(String(value ?? ''))
/** @param {string | undefined} value */
const number = value => Number(String(value ?? '').trim())
/** @param {boolean} yes */
const flag = yes => (yes ? '1' : '0')

/** @type {Record<string, (args: string[]) => string>} */
const COMPARE = {
  equal: ([a, b]) => flag(String(a) === String(b)),
  not_equal: ([a, b]) => flag(String(a) !== String(b)),
  greater: ([a, b]) => flag(number(a) > number(b)),
  less: ([a, b]) => flag(number(a) < number(b)),
  greater_equal: ([a, b]) => flag(number(a) >= number(b)),
  less_equal: ([a, b]) => flag(number(a) <= number(b)),
  and: ([a, b]) => flag(truthy(a) && truthy(b)),
  or: ([a, b]) => flag(truthy(a) || truthy(b)),
  not: ([a]) => flag(!truthy(a)),
  all: args => flag(args.length > 0 && args.every(truthy)),
  any: args => flag(args.some(truthy)),
}
// Innermost first: a comparison with no macro left inside it.
const COMPARISON = /\{\{\s*(equal|not_equal|greater_equal|less_equal|greater|less|and|or|not|all|any)::([^{}]*)\}\}/gi

// A block with no other block inside it: {{#if c}}…{{/if}} (or {{/}}), #if_pure (its text kept as written), #unless,
// #when (its condition also with operators: a::is::b, not::a, keep::a…), each with an optional {{:else}}.
const BLOCK = /\{\{\s*#(if_pure|if|unless|when)(?:::|\s+)?([^{}]*?)\s*\}\}((?:(?!\{\{\s*#(?:if|unless|when))[\s\S])*?)\{\{\s*\/(?:if_pure|if|unless|when)?\s*\}\}/i
const ELSE = /\{\{\s*:?else\s*\}\}/i
const STEPS = 500

/** #when's condition: [holds, keep its text as written]. @param {string} condition @returns {[boolean, boolean]} */
function when(condition) {
  let parts = condition.split('::')
  let keep = false
  if (parts[0].trim().toLowerCase() === 'keep') {
    keep = true
    parts = parts.slice(1)
  }
  const word = (parts[1] ?? '').trim().toLowerCase()
  if (parts[0].trim().toLowerCase() === 'not') return [!truthy(parts.slice(1).join('::')), keep]
  if (parts.length === 3) {
    const [a, , b] = parts
    if (word === 'is') return [a.trim() === b.trim(), keep]
    if (word === 'isnot') return [a.trim() !== b.trim(), keep]
    if (word === '>') return [number(a) > number(b), keep]
    if (word === '<') return [number(a) < number(b), keep]
    if (word === '>=') return [number(a) >= number(b), keep]
    if (word === '<=') return [number(a) <= number(b), keep]
    if (word === 'and') return [truthy(a) && truthy(b), keep]
    if (word === 'or') return [truthy(a) || truthy(b), keep]
  }
  return [truthy(parts.join('::')), keep]
}

/**
 * `text` with RisuAI's comparisons replaced by 1 or 0 and its condition blocks by the part that holds. A block's text
 * is trimmed unless it is #if_pure or #when::keep. A condition still holding a macro (one not worked out here) is
 * left as written, as is a block never closed.
 * @param {string | null | undefined} text
 */
export function risuBlocks(text) {
  let out = String(text ?? '')
  if (!out.includes('{{')) return out
  for (let step = 0; step < STEPS; step++) {
    const next = out.replace(COMPARISON, (_, name, body) => COMPARE[name.toLowerCase()](body.split('::')))
    if (next === out) break
    out = next
  }
  if (!/\{\{\s*#(?:if|unless|when)/i.test(out)) return out
  for (let step = 0; step < STEPS; step++) {
    const match = BLOCK.exec(out)
    if (!match) break
    const [whole, kind, condition, body] = match
    const lower = kind.toLowerCase()
    const [holds, keepWhen] = lower === 'when' ? when(condition) : [lower === 'unless' ? !truthy(condition) : truthy(condition), false]
    const parts = body.split(ELSE)
    const chosen = holds ? parts[0] : parts.slice(1).join('')
    const kept = lower === 'if_pure' || keepWhen ? chosen : chosen.trim()
    out = out.slice(0, match.index) + kept + out.slice(match.index + whole.length)
  }
  return out
}
