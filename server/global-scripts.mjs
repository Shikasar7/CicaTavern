// 全局脚本: Tavern Helper scripts the player imports on their own (Tavern Helper's 全局脚本库: a script, or a folder
// of them, exported from Tavern Helper as JSON). They run in every chat as a preset's do (preset-scripts.mjs,
// card-scripts.mjs): on the server when they follow the variables, else on the page in a frame of their own; before
// the preset's and the card's (SillyTavern's order: global, preset, card), with storage and permissions of their own.
// Imported switched off, as Tavern Helper imports them: the player switches each on.
//
// Kept as a preset keeps its scripts (store.getGlobalScripts): a small list of what each is and its switch, read at
// every event, and their text beside it, read when it changes.
import { cleanHelperList, helperSummary } from './helper-scripts.mjs'
import { keptScripts } from './preset-scripts.mjs'
import { cleanEntry } from '../web/shared/frame-permissions.js'

// At most, all together: as a preset's (preset-scripts.mjs keptScripts cuts each file to its own room).
const MAX_SCRIPTS = 40
const MAX_CHARS = 8_000_000
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/**
 * The scripts a Tavern Helper script file holds: one script, a folder of them, or a list of either; each switched
 * off. [] for a file that is none of these (a card, a preset: their scripts come in with them).
 */
export function scriptsOfFile(json) {
  const trees = Array.isArray(json) ? json : [json]
  const flat = trees.filter(isRecord).flatMap(tree => (tree.type === 'folder' ? (Array.isArray(tree.scripts) ? tree.scripts : []) : [tree]))
  // A script of Tavern Helper's says so (`type: 'script'`); an older one has none, but its text and its buttons.
  const scripts = flat.filter(item => isRecord(item) && (item.type === 'script' || (item.type === undefined && 'content' in item && ('buttons' in item || 'button' in item || 'info' in item))))
  return keptScripts(scripts).map(script => ({ ...script, enabled: false }))
}

/**
 * `incoming` added to the library: one of the same name is replaced where it stands (a new version of it), switched
 * off like any script come in (its code not seen yet); the rest go at the end. → { scripts, list, added, replaced }; throws one with `limit` ('count' or
 * 'size') when it would be too much.
 */
export function addScripts(scripts, list, incoming) {
  const next = [...scripts]
  const on = list.map(item => item?.on === true)
  let added = 0
  let replaced = 0
  for (const script of incoming) {
    const at = next.findIndex(kept => kept.name === script.name)
    if (at >= 0) {
      next[at] = script
      // New code under an old name runs only once it is looked at and switched on again.
      on[at] = false
      replaced++
    } else {
      next.push(script)
      on.push(false)
      added++
    }
  }
  if (next.length > MAX_SCRIPTS) throw Object.assign(new Error('too many'), { limit: 'count', max: MAX_SCRIPTS })
  if (next.reduce((sum, script) => sum + script.content.length, 0) > MAX_CHARS) throw Object.assign(new Error('too big'), { limit: 'size' })
  return { scripts: next, list: listOf(next, on), added, replaced }
}

/** What each of `scripts` is (helper-scripts.mjs), each switched as `on` says. */
export function listOf(scripts, on) {
  return (cleanHelperList(helperSummary(scripts)) ?? []).map((item, i) => ({ ...item, on: on[i] === true }))
}

/**
 * What each global script may do, by its name ({ byScript: { name: entry } }): asked and kept for each on its own, so
 * one allowed to call the model does not make every other (or one imported later) allowed too.
 */
export const globalPermissions = meta => (meta?.scriptPermissions?.byScript && typeof meta.scriptPermissions.byScript === 'object' ? meta.scriptPermissions.byScript : {})
export const globalPermissionOf = (meta, name) => cleanEntry(globalPermissions(meta)[String(name ?? '')])

/** The library as the page shows it: what each is, its switch, the permissions; no text. */
export function globalView(meta) {
  return { helperList: meta.helperList, helperReadAt: meta.helperReadAt, scriptPermissions: meta.scriptPermissions }
}
