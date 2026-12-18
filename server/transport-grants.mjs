// What the player said to a plugin changing the requests to the model and the replies (the ability `transport`,
// plans/53 第 2.1 节): 'allow' or 'deny' by the plugin's id. Kept in a file of its own in this server's data folder,
// which 多端同步 does not carry (server/sync/items.mjs lists what it does), unlike a plugin's other answers
// (scriptPermissions.byPlugin): another server asks again the first time; every page that uses this server shares it.
// Each answer is to the plugin as it was then (grantPrint: when it was put in, what it may do): one put in again, or
// able to do more, is asked again. Forgotten too when the plugin goes, when a version that can do more is put in, and
// when 多端同步 takes it away, brings it back or makes it able to do more (plugins.mjs).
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

/** What an answer was given to: the plugin as put in (its time), what it may do and where it may go. */
export function grantPrint(plugin) {
  const list = value => (Array.isArray(value) ? [...value].map(String).sort() : [])
  return createHash('sha256').update(JSON.stringify({ at: String(plugin?.installedAt ?? ''), uses: list(plugin?.uses), hosts: list(plugin?.hosts) })).digest('hex').slice(0, 24)
}

/** Every answer kept here: { [pluginId]: { decision, print } }. */
export async function transportGrants(store) {
  return clean(await readFile(fileOf(store), 'utf8').then(JSON.parse, () => ({})))
}

/** A plugin's answer, if it was given to the plugin as it is now: 'allow', 'deny', or null (to be asked). */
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

/** Its answer forgotten (uninstalled, a version that can do more put in, taken away or brought back by 多端同步). */
export const forgetTransport = (store, id) => decideTransport(store, String(id), null)
