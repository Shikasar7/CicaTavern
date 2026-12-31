// @ts-check
// A plugin reading aloud (CicaTavern.voice, plans/56 第五节): in a voice the player set, at most VOICE_LIMITS.perMinute
// times a minute and VOICE_LIMITS.chars characters a time per plugin, counted here. A voice from a cloud service costs
// the player: the first time a plugin uses one, the page asks; the answer, by plugin and service, is kept in a file of
// this server's data folder, as transport-grants.mjs keeps its own (多端同步 does not carry it: another server asks
// again). A browser voice and a local bridge are not asked about.
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { writeJson } from './store.mjs'
import { carryPrints, grantPrint } from './transport-grants.mjs'

export const VOICE_LIMITS = Object.freeze({ perMinute: 10, chars: 500 })
// Where no money goes: the browser's own voices, a bridge on this computer or the local network.
export const FREE_SERVICES = Object.freeze(['browser', 'bridge'])

const FILE = 'voice-grants.json'
const DECISIONS = new Set(['allow', 'deny'])
const fileOf = store => path.join(store.dirs.root, FILE)
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const keyOf = (id, service) => `${id}:${service}`
const clean = value => Object.fromEntries(Object.entries(isRecord(value) ? value : {}).filter(([key, answer]) => /^[\w-]{1,100}:\w{1,20}$/.test(key) && isRecord(answer) && DECISIONS.has(answer.decision) && typeof answer.print === 'string'))

const queues = new WeakMap()
function inTurn(store, job) {
  const run = (queues.get(store) ?? Promise.resolve()).catch(() => {}).then(job)
  queues.set(store, run.catch(() => {}))
  return run
}

/** The answers an app before this one gave a print to, given the new one (transport-grants.mjs carryPrints). */
export const carryVoice = store => carryPrints(store, FILE, key => key.split(':')[0])

/** Every answer kept: { ['<pluginId>:<service>']: { decision, print } }. */
export async function voiceGrants(store) {
  await carryVoice(store)
  return clean(await readFile(fileOf(store), 'utf8').then(JSON.parse, () => ({})))
}

/** A plugin's answer for a service, given to it as put in now: 'allow', 'deny', or null (to be asked; a free one: 'allow'). */
export function voiceGrantOf(grants, plugin, service) {
  if (FREE_SERVICES.includes(service)) return 'allow'
  const kept = grants[keyOf(plugin?.id, service)]
  return kept?.print === grantPrint(plugin) ? kept.decision : null
}

/** A plugin's answer for a service: 'allow', 'deny', or null to forget it. → every answer kept. */
export function decideVoice(store, plugin, service, decision) {
  return inTurn(store, async () => {
    const all = await voiceGrants(store)
    const key = keyOf(plugin.id, service)
    if (DECISIONS.has(decision)) all[key] = { decision, print: grantPrint(plugin) }
    else delete all[key]
    await writeJson(fileOf(store), all)
    return all
  })
}

/** Every answer of a plugin forgotten (it was uninstalled). */
export function forgetVoice(store, id) {
  return inTurn(store, async () => {
    const all = await voiceGrants(store)
    for (const key of Object.keys(all)) if (key.startsWith(`${id}:`)) delete all[key]
    await writeJson(fileOf(store), all)
  })
}

/**
 * Each plugin's readings of the last minute, counted. `take(id, now)` → whether one more may go now (and counts it).
 * @param perMinute - at most this many a minute
 */
export function createVoiceCounter({ perMinute = VOICE_LIMITS.perMinute } = {}) {
  const times = new Map()
  return {
    take(id, now = Date.now()) {
      const recent = (times.get(id) ?? []).filter(at => now - at < 60_000)
      if (recent.length >= perMinute) {
        times.set(id, recent)
        return false
      }
      recent.push(now)
      times.set(id, recent)
      return true
    },
  }
}
