// @ts-check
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
import { pluginNow } from '../web/shared/abilities.js'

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
export function addScripts(scripts, list, incoming, pluginNames = []) {
  const next = [...scripts]
  const on = list.map(item => item?.on === true)
  let added = 0
  let replaced = 0
  const renamed = []
  const names = []
  // A plugin's name, a name under it (「插件名/…」, as its scripts are named: plugins.mjs; one it adds later must not meet
  // one of the player's), or one of its scripts': never one of the player's own (the reviewer's low on b030a1e).
  const underPlugin = name => pluginNames.some(plugin => name === plugin || String(name).startsWith(`${plugin}/`))
  const plugins = name => underPlugin(name) || next.some(kept => kept.plugin && kept.name === name)
  // Names this import gave in place of a plugin's: a later script of the file named so does not take its place.
  const given = new Set()
  for (const incomingScript of incoming) {
    let script = incomingScript
    // Named as a plugin or one of its scripts is: put in under a free name of its own and said so (the reviewer's 7 on
    // 51e5c05), the rest of the file as it is. Imported again, it replaces the one it became (recorded: renamedFrom).
    if (plugins(script.name) || given.has(script.name)) {
      const base = String(script.name ?? '')
      const before = next.find(kept => !kept.plugin && kept.renamedFrom === base && !given.has(kept.name))
      let name = before?.name
      if (!name) {
        // Under a plugin's name the slash goes, else a number would still leave it there.
        const safe = underPlugin(base) && base.includes('/') ? base.split('/').join('-') : base
        const free = candidate => !plugins(candidate) && !given.has(candidate) && !next.some(kept => kept.name === candidate) && !incoming.some(one => one !== incomingScript && one.name === candidate)
        name = safe !== base && free(safe) ? safe : null
        for (let n = 2; !name; n++) if (free(`${safe} (${n})`)) name = `${safe} (${n})`
      }
      renamed.push({ from: base, to: name })
      given.add(name)
      script = { ...script, name, renamedFrom: base }
    }
    names.push(script.name)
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
  return { scripts: next, list: listOf(next, on), added, replaced, renamed, names }
}

/** What each of `scripts` is (helper-scripts.mjs), each switched as `on` says; a plugin's says whose it is (`plugin`). */
export function listOf(scripts, on) {
  return (cleanHelperList(helperSummary(scripts)) ?? []).map((item, i) => ({ ...item, on: on[i] === true, ...(scripts[i]?.plugin ? { plugin: String(scripts[i].plugin) } : {}) }))
}

/**
 * What each global script may do, by its name ({ byScript: { name: entry } }): asked and kept for each on its own, so
 * one allowed to call the model does not make every other (or one imported later) allowed too.
 */
export const globalPermissions = meta => (meta?.scriptPermissions?.byScript && typeof meta.scriptPermissions.byScript === 'object' ? meta.scriptPermissions.byScript : {})
export const globalPermissionOf = (meta, name) => cleanEntry(globalPermissions(meta)[String(name ?? '')])
/**
 * What each plugin may do, by its id ({ byPlugin: { id: entry } }), apart from the player's own scripts (the reviewer's 6
 * on 51e5c05: kept under its name, a script of that name shared them). Answers kept under a plugin's name before are left
 * where they are (whose they were cannot be told).
 */
export const pluginPermissions = meta => (meta?.scriptPermissions?.byPlugin && typeof meta.scriptPermissions.byPlugin === 'object' ? meta.scriptPermissions.byPlugin : {})
export const pluginPermissionOf = (meta, id) => cleanEntry(pluginPermissions(meta)[String(id ?? '')])
/** `plugins` (records) as they run now: each without what the player turned off (shared/abilities.js pluginNow). */
export const asTheyRun = (meta, plugins) => plugins.map(plugin => pluginNow(plugin, pluginPermissionOf(meta, plugin.id).off))
/** The permissions with the scripts' answers changed, the plugins' kept. */
export const withScriptAnswers = (meta, byScript) => ({ ...(meta?.scriptPermissions ?? {}), byScript })
/** The permissions with one plugin's answers changed (null: gone), the rest kept. */
export function withPluginAnswers(meta, id, entry) {
  const { [id]: _old, ...rest } = pluginPermissions(meta)
  return { ...(meta?.scriptPermissions ?? {}), byPlugin: entry ? { ...rest, [id]: entry } : rest }
}

/** The library as the page shows it: what each is, its switch, the permissions, the plugins as they run now, who writes the story archive (none: not said); no text. */
export function globalView(meta) {
  return { helperList: meta.helperList, helperReadAt: meta.helperReadAt, scriptPermissions: meta.scriptPermissions, plugins: asTheyRun(meta, Array.isArray(meta.plugins) ? meta.plugins : []), gonePlugins: gonePluginsOf(meta), ...(typeof meta.compactor === 'string' ? { compactor: meta.compactor } : {}) }
}

/** How many uninstalled plugins are remembered (gonePlugins). */
const GONE_KEPT = 50

/**
 * Plugins uninstalled lately, { id, name }: what their scripts kept under the plugin's name before it was kept under its
 * id (a page's script variables global/<name>/…, a chat's storage) goes, on any device and whichever way it was
 * uninstalled, unless a script of the player's has that name now. One installed again is left out.
 */
export function gonePluginsOf(meta) {
  const here = new Set((Array.isArray(meta?.plugins) ? meta.plugins : []).map(plugin => String(plugin.id)))
  return (Array.isArray(meta?.gonePlugins) ? meta.gonePlugins : []).filter(one => one && typeof one.name === 'string' && one.name && !here.has(String(one.id)))
}

/**
 * `meta` with `plugin` ({ id, name, keep }) remembered as uninstalled, the newest GONE_KEPT. `keep`: the names of the
 * player's own scripts under its name when it went (their storage is theirs); one added later is not among them.
 */
export const withGonePlugin = (meta, plugin) => ({ ...meta, gonePlugins: [...(Array.isArray(meta.gonePlugins) ? meta.gonePlugins : []).filter(one => String(one?.id) !== String(plugin.id)), { id: String(plugin.id), name: String(plugin.name), keep: Array.isArray(plugin.keep) ? plugin.keep.map(String) : [] }].slice(-GONE_KEPT) })
