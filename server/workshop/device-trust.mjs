// @ts-check
// Only for the embedded phone server: one app sandbox, one WebView, possibly a
// different loopback port after a restart. Never grant a LAN browser another
// browser's decisions. Not settings: no sync, portable backups or frame storage.
import path from 'node:path'
import { constants, copyFile, readFile } from 'node:fs/promises'
import { httpError, lockFile, writeJson } from '../store.mjs'

const keyOf = key => typeof key === 'string' && /^plugin:[a-zA-Z0-9_-]{1,64}$/.test(key) && !['plugin:unknown', 'plugin:unknown-globals'].includes(key)
const fingerprint = print => typeof print === 'string' && /^[a-f0-9]{64}$/.test(print)
const valid = choices => choices && typeof choices === 'object' && !Array.isArray(choices) &&
  Object.entries(choices).every(([key, print]) => keyOf(key) && fingerprint(print))

export function deviceTrust(store, workshop) {
  const file = path.join(store.dirs.root, 'workshop', 'device-plugin-trust.json')
  // Serialize the whole read/modify/write, not just the atomic rename.
  const locked = work => lockFile(file + ':decisions', work)
  async function read() {
    let text
    try { text = await readFile(file, 'utf8') } catch (error) {
      if (error.code === 'ENOENT') return { revision: 0, choices: {} }
      throw error
    }
    let data
    try { data = JSON.parse(text) } catch { /* Only malformed bytes, not a failed read. */ }
    if (Number.isSafeInteger(data?.revision) && data.revision > 0 && valid(data.choices)) return data

    // Keep the original until an empty, already-migrated record is durable.
    // Never treat corruption or transient IO failure as a fresh install.
    const empty = { revision: Date.now(), choices: {} }
    await copyFile(file, file + '.bad-' + empty.revision, constants.COPYFILE_EXCL)
    await writeJson(file, empty)
    return { ...empty, reset: true }
  }

  const change = body => locked(async () => {
    const { revision, choices } = await read()
    if (body?.migrate !== undefined) {
      // A stale WebView (another port) must never restore a revoked choice.
      if (revision) return { revision, choices }
      if (!valid(body.migrate)) throw httpError(400, 'INVALID_TRUST_CHOICE')
      const { plugin } = await workshop.localIds()
      for (const [key, print] of Object.entries(body.migrate)) {
        if (plugin?.get(key.slice(7)) === print) choices[key] = print
      }
    } else {
      const { key, print } = body ?? {}
      if (!keyOf(key) || !(print === null || fingerprint(print))) throw httpError(400, 'INVALID_TRUST_CHOICE')
      if (print === null) delete choices[key]
      else {
        const { plugin } = await workshop.localIds()
        const current = plugin?.get(key.slice(7)) ?? (await store.getSettings()).pluginWriters?.[key]?.print
        if (current !== print) throw httpError(409, 'PLUGIN_CHANGED')
        choices[key] = print
      }
    }
    const next = { revision: revision + 1, choices }
    await writeJson(file, next)
    return next
  })
  return { read: () => locked(read), change }
}
