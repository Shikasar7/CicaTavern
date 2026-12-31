// @ts-check
import YAML from 'yaml'
import { applyStateUpdates } from './state.mjs'

// The item that lets an array grow in MVU; an object says so with `$meta: { extensible: true }`.
export const EXTENSIBLE_MARK = '$__META_EXTENSIBLE__$'
const isPlainObject = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** `change` over `base`, objects merged all the way down as MVU's _.merge does (a later entry adds, never wipes). */
function mergeDeep(base, change) {
  const out = { ...base }
  for (const [key, value] of Object.entries(change)) out[key] = isPlainObject(value) && isPlainObject(out[key]) ? mergeDeep(out[key], value) : value
  return out
}

/** What in an array says it may grow in MVU: its marker, or a settings item. */
const isGrowMark = item => item === EXTENSIBLE_MARK || (isPlainObject(item) && item.$arrayMeta === true)

/**
 * The initial variables without MVU's marks for what may grow ($meta, $__META_EXTENSIBLE__$): they are for
 * SillyTavern. Nothing here limits what is added, so they stay in the entry's text and out of the variables.
 */
export function withoutGrowMarks(value) {
  if (Array.isArray(value)) return value.filter(item => !isGrowMark(item)).map(withoutGrowMarks)
  if (!isPlainObject(value)) return value
  return Object.fromEntries(Object.entries(value).filter(([key]) => key !== '$meta').map(([key, item]) => [key, withoutGrowMarks(item)]))
}

export function mergedInitvar(entries, render) {
  let state = {}
  for (const entry of entries) {
    try {
      const parsed = YAML.parse(render(entry))
      // Cards split them by character (one entry per 角色.小雨, 角色.小雪): each adds its own.
      if (isPlainObject(parsed)) state = mergeDeep(state, parsed)
    } catch {
      // A malformed initvar entry is ignored; the card still plays without state.
    }
  }
  return state
}

export const readInitvar = (entries, render) => withoutGrowMarks(mergedInitvar(entries, render))

/**
 * MVU per-greeting variables: an <initvar> YAML/JSON block in the chosen
 * opening replaces the card's [InitVar] values (as MVU does), then any update
 * block in the opening applies on top.
 */
export function greetingState(state, greeting) {
  return applyStateUpdates(openingInit(state, greeting), greeting.replace(/<initvar>[\s\S]*?<\/initvar>/gi, '')).state
}

/** The state an opening starts from: its <initvar> block (its MVU marks off), else the card's initial values. */
export function openingInit(state, greeting) {
  const init = /<initvar>([\s\S]*?)<\/initvar>/i.exec(greeting)
  if (init) {
    try {
      const parsed = YAML.parse(init[1])
      // Without MVU's marks for what may grow, as the card's own initial values are read (worldbook.mjs initialState).
      if (isPlainObject(parsed)) return withoutGrowMarks(parsed)
    } catch {
      // A malformed block keeps the card's initial values.
    }
  }
  return state
}
