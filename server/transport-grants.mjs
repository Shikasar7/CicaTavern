// @ts-check
// What the player said to a plugin changing the requests to the model and the replies (the ability `transport`,
// plans/53 第 2.1 节): 'allow' or 'deny' by the plugin's id. Kept in a file of its own in this server's data folder,
// which 多端同步 does not carry (server/sync/items.mjs lists what it does), unlike a plugin's other answers
// (scriptPermissions.byPlugin): another server asks again the first time; every page that uses this server shares it.
// Each answer is to the plugin as it was put in (grantPrint): an update keeps it, one uninstalled and put in again is
// asked again. Forgotten when the plugin goes, and when 多端同步 takes it away or brings it back (plugins.mjs).
import path from 'node:path'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { writeJson } from './store.mjs'

const FILE = 'transport-grants.json'
const DECISIONS = new Set(['allow', 'deny'])
const fileOf = store => path.join(store.dirs.root, FILE)

// One change at a time, per data folder.
const queues = new WeakMap()
function inTurn(store, job) {
  const run = (queues.get(store) ?? Promise.resolve()).catch(() => {}).then(job)
  queues.set(store, run.catch(() => {}))
  return run
}

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const clean = value => Object.fromEntries(Object.entries(isRecord(value) ? value : {}).filter(([id, answer]) => /^[\w-]{1,100}$/.test(id) && isRecord(answer) && DECISIONS.has(answer.decision) && typeof answer.print === 'string'))

const printOf = value => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 24)
/** What an answer was given to: the plugin as put in (its time, which an update keeps). */
export const grantPrint = plugin => printOf({ at: String(plugin?.installedAt ?? '') })
/** The print of the apps before this one: what it could do and where it could go counted too, so an update that brought more was asked again. */
export function olderPrint(plugin) {
  const list = value => (Array.isArray(value) ? [...value].map(String).sort() : [])
  return printOf({ at: String(plugin?.installedAt ?? ''), uses: list(plugin?.uses), hosts: list(plugin?.hosts) })
}

/**
 * The answers in `file` (this one's, or plugin-voice.mjs's) that an app before this one gave a print to, given the new
 * one: an older print cannot be read back, only compared with the plugin as it is, so this is done once a run, before
 * any plugin is changed (plugins.mjs) or an answer is read. `idOf(key)`: the plugin an answer's key is about.
 */
const carried = new WeakMap() // store → { [file]: done }
export function carryPrints(store, file, idOf = key => key) {
  const done = carried.get(store) ?? {}
  carried.set(store, done)
  done[file] = done[file] ?? (async () => {
    const at = path.join(store.dirs.root, file)
    const all = await readFile(at, 'utf8').then(JSON.parse, () => null)
    if (!isRecord(all) || !Object.keys(all).length) return
    const plugins = (await store.getGlobalScripts()).plugins
    const byId = new Map((Array.isArray(plugins) ? plugins : []).map(plugin => [String(plugin?.id), plugin]))
    let changed = false
    for (const [key, answer] of Object.entries(all)) {
      const plugin = byId.get(idOf(key))
      if (!plugin || !isRecord(answer) || answer.print !== olderPrint(plugin)) continue
      answer.print = grantPrint(plugin)
      changed = true
    }
    if (changed) await writeJson(at, all)
  })().catch(error => console.warn(`[CicaTavern] ${file}: ${error.message}`))
  return done[file]
}

/** Every answer kept here: { [pluginId]: { decision, print } }. */
export async function transportGrants(store) {
  await carryPrints(store, FILE)
  return clean(await readFile(fileOf(store), 'utf8').then(JSON.parse, () => ({})))
}

/** A plugin's answer, if it was given to the plugin as put in now: 'allow', 'deny', or null (to be asked). */
export const grantOf = (grants, plugin) => (grants[plugin?.id]?.print === grantPrint(plugin) ? grants[plugin.id].decision : null)

/** Every plugin's answer as it stands now: { [pluginId]: 'allow' | 'deny' } (those to be asked left out). */
export const grantsNow = (grants, plugins) => Object.fromEntries(plugins.map(plugin => [plugin.id, grantOf(grants, plugin)]).filter(([, decision]) => decision))

/** A plugin's answer: 'allow', 'deny', or null (null forgets it: asked again). `plugin`: its record, or its id to forget. → every answer kept. */
export function decideTransport(store, plugin, decision) {
  const id = String(typeof plugin === 'string' ? plugin : plugin?.id)
  return inTurn(store, async () => {
    const all = await transportGrants(store)
    if (DECISIONS.has(decision) && typeof plugin !== 'string') all[id] = { decision, print: grantPrint(plugin) }
    else delete all[id]
    await writeJson(fileOf(store), all)
    return all
  })
}

/** Its answer forgotten (uninstalled, taken away or brought back by 多端同步). */
export const forgetTransport = (store, id) => decideTransport(store, String(id), null)
