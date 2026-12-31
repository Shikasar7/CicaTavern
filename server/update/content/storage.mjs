// @ts-check
import path from 'node:path'
import { mkdir, readFile, readdir, rm, open, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { renameOver, writeJson } from '../../store.mjs'
import { digest, hash, identifier, readFeed, unpack } from './format.mjs'

const nonce = () => randomBytes(16).toString('hex')
const busy = () => new Error('另一份应用正在使用小修复目录')

// Each process announces itself before checking peers. Two simultaneous entrants can both
// decline, but never both win. A dead process only leaves its own unique filename behind.
const mobileClaims = new Set()
export async function claim(dir, mobile = false) {
  await mkdir(dir, { recursive: true })
  // The native app has a single embedded Node per process, with a private sandbox.
  // A phone can recycle PIDs and restrict process.kill even for a stale marker.
  if (mobile) {
    if (mobileClaims.has(dir)) throw busy()
    mobileClaims.add(dir)
    return async () => { mobileClaims.delete(dir) }
  }
  const mine = 'running-' + process.pid + '-' + nonce()
  const marker = path.join(dir, mine)
  await writeFile(marker, '', { flag: 'wx' })
  const release = () => rm(marker, { force: true })
  try {
    for (const name of await readdir(dir)) {
      const found = /^running-(\d+)-[0-9a-f]{32}$/.exec(name)
      if (!found || name === mine) continue
      try {
        process.kill(Number(found[1]), 0)
      } catch (error) {
        if (error.code !== 'ESRCH') throw busy()
        await rm(path.join(dir, name), { force: true })
        continue
      }
      throw busy()
    }
    return release
  } catch (error) {
    await release()
    throw error
  }
}

export function contentStorage(config) {
  const { root, baseId, channel, publicKey } = config
  if (!identifier(baseId) || !identifier(channel) || !publicKey || !path.isAbsolute(root)) throw new Error('缺少小修复构建标识')
  const dir = path.join(root, hash(JSON.stringify([baseId, channel])))
  // Only these two device preferences follow a host upgrade. Payloads, receipts,
  // pending actions and high-water marks must stay scoped to their own build.
  const preferences = path.join(root, 'preferences.json')
  const stateFile = path.join(dir, 'state.json')
  const mirror = path.join(dir, 'backup.json')
  const proof = receipt => readFeed(Buffer.from(receipt, 'base64'), config)
  function describe(entry) {
    if (!entry) return null
    const { index } = proof(entry.receipt)
    const ref = [index.target, index.fallback].find(r => r && r.sha256 === entry.sha256)
    if (!ref) throw new Error('缺少有效的小修复记录')
    return ref
  }
  async function read(file) {
    const raw = await readFile(file, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error
      return null
    })
    if (raw === null) return null
    const { state, checksum } = JSON.parse(raw)
    if (hash(JSON.stringify(state)) !== checksum || state.schema !== 1) throw new Error('小修复状态已损坏')
    if (state.latest) proof(state.latest)
    for (const entry of [state.current, state.previous, state.pending, state.trial]) describe(entry)
    return state
  }
  return {
    dir, proof, describe,
    async preferences() {
      const raw = await readFile(preferences, 'utf8').catch(error => {
        if (error.code !== 'ENOENT') throw error
        return null
      })
      if (raw === null) return null
      const settings = JSON.parse(raw)
      if (typeof settings.auto !== 'boolean' || typeof settings.wifiOnly !== 'boolean') throw new Error('小修复偏好损坏')
      return { auto: settings.auto, wifiOnly: settings.wifiOnly }
    },
    setPreferences({ auto, wifiOnly }) {
      return writeJson(preferences, { auto, wifiOnly })
    },
    async restore() {
      let damaged = false
      const current = await read(stateFile).catch(() => { damaged = true })
      if (current) return current
      const backup = await read(mirror)
      if (backup) return { ...backup, auto: false, pending: null, error: '已恢复备份，自动接收已暂停' }
      if (damaged) throw new Error('小修复状态损坏，使用原版')
      return {
        schema: 1, installation: nonce(), current: null, previous: null, pending: null, trial: null,
        paused: [], history: [], latest: null, nextCheck: 0, failures: 0, error: '', auto: true, wifiOnly: Boolean(config.mobile),
      }
    },
    async save(state) {
      const record = { state, checksum: hash(JSON.stringify(state)) }
      await writeJson(stateFile, record)
      // Once the primary is committed a failed mirror write must not undo a withdrawal.
      await writeJson(mirror, record).catch(() => { state.error = '暂时无法备份小修复状态' })
    },
    async stage(ref, bytes) {
      const name = path.join(dir, ref.sha256 + '.zip')
      const tmp = name + '.' + nonce() + '.tmp'
      try {
        const file = await open(tmp, 'wx')
        try {
          await file.writeFile(bytes)
          await file.sync()
        } finally {
          await file.close()
        }
        await renameOver(tmp, name)
      } finally {
        await rm(tmp, { force: true }).catch(() => {})
      }
    },
    async load(entry) {
      const ref = describe(entry)
      return unpack(await readFile(path.join(dir, ref.sha256 + '.zip')), ref, config.platform)
    },
    async collect(state) {
      const keep = new Set([state.current, state.previous, state.pending, state.trial].map(item => item?.sha256))
      for (const name of await readdir(dir)) {
        const sha = name.slice(0, 64)
        if (digest(sha) && ((name === sha + '.zip' && !keep.has(sha)) || /^[a-f0-9]{64}\.zip\.[a-f0-9]{32}\.tmp$/.test(name))) {
          await rm(path.join(dir, name), { force: true })
        }
      }
    },
  }
}
