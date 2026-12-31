// @ts-check
import https from 'node:https'
import { pipeline } from 'node:stream'
import { createGunzip } from 'node:zlib'
import { receive, transferFiles, transferOptions, transferPlan } from '../web/shared/asset-transfer.js'
import { isUtf8 } from 'node:buffer'
import { localMedia, localPath } from './asset-migration.mjs'
import path from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { mkdir, stat, readFile, writeFile, rename, rm, readdir } from 'node:fs/promises'
import { formats, assetPack, limits } from './asset-manifest.mjs'
import { publicLookup, relayTarget } from './relay.mjs'
import { httpError, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

/** How far a check of the manifest is. @typedef {{ phase: string, received?: number }} CheckStep */
/** How far a download is. @typedef {{ phase: string, received: number, total: number, done: number, count: number }} DownloadStep */

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const filename = f => f.sha256 + '.' + f.format
const bad = () => httpError(422, msg`素材内容与清单不符，已停止下载。请联系作者检查文件。`)

/**
 * The checked public addresses of a media host. Behind a proxy's fake-IP DNS (Clash / Mihomo TUN) the name is looked up
 * again over HTTPS: the download still goes only to a public address, and the player is not asked about it.
 */
export const checkedTarget = (url, { target = relayTarget, lookup = publicLookup } = {}) => target(url).catch(async error => {
  if (!error?.unverified) throw error
  const addresses = await lookup(new URL(url).hostname).catch(() => { throw error })
  return { url: new URL(url), addresses, local: false }
})

async function download(file, session) {
  const timeout = AbortSignal.timeout(file.format ? 300000 : 30000)
  const signal = session?.signal ? AbortSignal.any([session.signal, timeout]) : timeout
  const origin = new URL(file.url).origin
  if (session?.targets && !session.targets.has(origin)) session.targets.set(origin, checkedTarget(file.url))
  const { addresses } = await (session?.targets?.get(origin) ?? checkedTarget(file.url))
  const url = new URL(file.url)
  // Direct TLS to a checked public address. No redirects, cookies, proxy or user headers.
  const response = await new Promise((resolve, reject) => {
    https.get(url, { signal, headers: !file.format ? { 'Accept-Encoding': 'gzip' } : session?.prefix?.length ? { Range: 'bytes=' + session.prefix.length + '-' } : {},
      agent: session?.agent ?? false, family: addresses[0].family, lookup: (_host, opts, done) => {
      const first = addresses[0]
      if (opts.all) done(null, [first])
      else done(null, first.address, first.family)
    } }, resolve).on('error', reject).setTimeout(20000, /** @this {import('node:http').ClientRequest} */ function () { this.destroy(new Error('timeout')) })
  })
  if (file.format) {
    try {
      const data = await receive(file, { status: response.statusCode, range: response.headers['content-range'], body: response }, { ...session, signal })
      return Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    } finally { response.destroy() }
  }
  if (response.statusCode !== 200) {
    response.destroy()
    throw httpError(502, msg`素材下载失败，请检查网络后重试。`)
  }
  // The manifest: hashes three times over, a quarter of the size when packed. The limit is on what it unpacks to.
  const body = response.headers['content-encoding'] === 'gzip' ? pipeline(response, createGunzip(), () => {}) : response
  const parts = []
  let length = 0
  session?.step?.({ phase: 'reading', received: 0 })
  for await (const part of body) {
    length += part.length
    if (length > file.size) throw bad()
    parts.push(part)
    session?.step?.({ phase: 'reading', received: length })
  }
  return Buffer.concat(parts)
}

function matches(bytes, file) {
  if (bytes.length !== file.size || hash(bytes) !== file.sha256) return false
  const head = bytes.toString('latin1', 0, 12)
  switch (file.format) {
    case 'mp4': return head.slice(4, 8) === 'ftyp'
    case 'png': return head.startsWith('\x89PNG\r\n\x1a\n')
    case 'jpg': return head.startsWith('\xff\xd8\xff')
    case 'webp': return head.startsWith('RIFF') && head.endsWith('WEBP')
    case 'wav': return head.startsWith('RIFF') && head.endsWith('WAVE')
    case 'ogg': return head.startsWith('OggS')
    case 'mp3': return head.startsWith('ID3') || (bytes[0] === 255 && (bytes[1] & 224) === 224)
    default: return false
  }
}

export function createAssetCache(root, get = download) {
  const active = new Map()
  // How far a check of the author's manifest is, per card: the page asks for it while it waits.
  const checks = new Map()
  function folder(id) {
    if (!/^[\w-]+$/.test(id)) throw bad()
    return path.join(root, 'asset-cache', id)
  }
  function manifest(card) {
    const pack = assetPack(card.assetPack).assetPack
    if (!pack) throw httpError(404, msg`这张卡没有素材包。`)
    return pack
  }
  async function cached(dir, file) {
    const dest = path.join(dir, filename(file))
    try {
      if ((await stat(dest)).size === file.size) {
        const bytes = await readFile(dest)
        if (matches(bytes, file)) return bytes
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    return null
  }
  async function fetchBytes(file, session) {
    try {
      return await get(file, session)
    } catch (error) {
      session?.signal?.throwIfAborted()
      if (error.status) throw error
      throw httpError(502, msg`素材下载失败，请检查网络后重试。`)
    }
  }
  // Reuse the last parsed manifest when a scene requests many images. Atomic
  // replacement changes the file identity, including after a cache reset.
  const snapshots = new Map()
  const migrations = new WeakMap()
  const indexes = new WeakMap()
  function lookup(pack) {
    if (!pack) return null
    if (!indexes.has(pack)) {
      const byFile = new Map(), native = new Map()
      const list = pack.files.map(f => {
        const file = filename(f)
        byFile.set(file, f)
        const group = f.name === 'cover.jpg' ? 'cover' : f.name.split('/')[0]
        native.set(group + '/' + file, f)
        return { name:f.name, file, type:formats.get(f.format) }
      })
      indexes.set(pack, { byFile, native, list })
    }
    return indexes.get(pack)
  }
  const snapshot = card => path.join(folder(card.id), 'installed.json')
  async function installed(card) {
    const source = manifest(card)
    if (!source.manifestUrl) return source
    let saved
    try {
      const file = snapshot(card)
      const meta = await stat(file, { bigint: true })
      const key = [file, meta.ino, meta.mtimeNs, meta.size].join(':')
      let hit = snapshots.get(file)
      if (hit?.key !== key) hit = { key, value: readFile(file, 'utf8').then(JSON.parse) }
      snapshots.delete(file)
      snapshots.set(file, hit)
      if (snapshots.size > 4) snapshots.delete(snapshots.keys().next().value)
      saved = await hit.value
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
    if (saved.url !== source.manifestUrl) return null
    if (saved.migration) migrations.set(saved.pack, saved.migration)
    return saved.pack
  }
  async function resolve(source, video, session) {
    if (!source.manifestUrl) return source
    const url = source.manifestUrl
    const bytes = await fetchBytes({ url, size: limits.manifest }, session)
    let data
    try {
      // Android's Node build has no ICU and cannot use fatal TextDecoder.
      if (bytes.length > limits.manifest || !isUtf8(bytes)) throw bad()
      data = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
    } catch {
      throw httpError(422, msg`服务器素材清单无效，请联系作者检查文件。`)
    }
    if (video && data?.videoFiles !== undefined) {
      if (!Array.isArray(data.videoFiles) || !Array.isArray(data.files) || data.videoFiles.some(f => f?.format !== 'mp4')) throw bad()
      data.files = data.files.concat(data.videoFiles)
    }
    const pack = assetPack(data, new URL(url).origin).assetPack
    try { return { ...pack, ...transferOptions(data, url) } }
    catch { throw bad() }
  }
  const revisionOf = (source, pack) => hash(JSON.stringify([source.manifestUrl, pack]))
  async function status(card, checkUrl, video = false) {
    if (!checkUrl) return look(card, checkUrl, video)
    const step = at => checks.set(card.id, at)
    step({ phase: 'connecting' })
    try { return await look(card, checkUrl, video, step) }
    finally { checks.delete(card.id) }
  }
  async function look(card, checkUrl, video, /** @type {(at: CheckStep) => void} */ step = () => {}) {
    const source = manifest(card)
    if (source.manifestUrl && !checkUrl) return { manifestUrl: source.manifestUrl }
    if (checkUrl && source.manifestUrl !== checkUrl) throw httpError(409, msg`素材清单已改变，请重新确认。`)
    const pack = await resolve(source, video, { step })
    step({ phase: 'local' })
    const revision = revisionOf(source, pack)
    const prior = source.manifestUrl ? await installed(card) : null
    const previous = migrations.get(prior)
    const migration = await localMedia(root, card, pack, previous)
    const reused = Object.keys(migration?.sources ?? {}).length
    const changed = !!source.manifestUrl && (revision !== revisionOf(source, prior) ||
      JSON.stringify(previous?.matches) !== JSON.stringify(migration?.matches))
    const missing = []
    const known = new Set()
    for (const f of pack.files) {
      if (known.has(filename(f))) continue
      known.add(filename(f))
      if (!migration?.sources[f.sha256] && !await cached(folder(card.id), f)) missing.push(f)
    }
    return { version: pack.version, revision, changed, reused, count: known.size, missing: missing.length,
      // What is really fetched: many small files travel as one (transfer.bundles).
      requests: transferPlan(missing, pack.transfer).length,
      hosts: [...new Set([...pack.files.map(f => new URL(f.url).host), ...(pack.transfer?.mirrors ?? []).map(m => new URL(m).host)])], bytes: missing.reduce((n, f) => n + f.size, 0) }
  }
  async function update(card, revision, video = false, /** @type {{ signal?: AbortSignal, onProgress?: (at: DownloadStep) => void }} */ { signal, onProgress = () => {} } = {}) {
    if (active.has(card.id)) throw httpError(409, msg`正在下载素材，请稍后再试。`)
    const progress = { done: 0, total: 0 }
    active.set(card.id, progress)
    const session = { signal, targets: new Map(), agent: new https.Agent({ keepAlive: true, maxSockets: 10 }) }
    try {
      const dir = folder(card.id)
      if (revision === 'clear') {
        snapshots.delete(snapshot(card))
        await rm(dir, { recursive: true, force: true })
        return { cleared: true }
      }
      const source = manifest(card)
      const pack = await resolve(source, video, session)
      if (revision !== revisionOf(source, pack)) throw httpError(409, msg`素材清单已改变，请重新确认。`)
      await mkdir(dir, { recursive: true })
      // Bound in-flight media on mobile. Wait for every worker before releasing the card lock.
      const unique = new Map(pack.files.map(file => [filename(file), file]))
      progress.total = unique.size
      const migration = await localMedia(root, card, pack, migrations.get(await installed(card)), signal)
      const missing = []
      for (const f of unique.values()) {
        signal?.throwIfAborted()
        if (migration?.sources[f.sha256] || await cached(dir, f)) progress.done++
        else missing.push(f)
      }
      let received = 0
      const total = missing.reduce((sum, f) => sum + f.size, 0)
      const report = () => onProgress({ phase: 'downloading', received, total, done: progress.done, count: progress.total })
      report()
      async function write(name, bytes) {
        const tmp = path.join(dir, randomUUID() + '.part')
        try {
          await writeFile(tmp, bytes, { flag: 'wx' })
          await rename(tmp, path.join(dir, name))
        } finally { await rm(tmp, { force: true }) }
      }
      try {
        await transferFiles(missing, pack.transfer, {
          signal, retry: get === download,
          progress(n) { received = n; report() },
          fetchFile: (f, opts) => get(f, { ...session, ...opts }),
          verify: (f, data) => f.format === 'bin' ? hash(data) === f.sha256 : matches(data, f),
          partial(f) {
            const name = filename(f) + '.partial'
            const dest = path.join(dir, name)
            return {
              get: async () => {
                try { if ((await stat(dest)).size < f.size) return await readFile(dest) }
                catch (err) { if (err.code !== 'ENOENT') throw err }
              },
              put: data => write(name, data),
              clear: () => rm(dest, { force: true }),
            }
          },
          async store(file, bytes) {
            await write(filename(file), bytes)
            progress.done++
            report()
          },
        })
      } catch (error) {
        signal?.throwIfAborted()
        if (error.status || error.code === 'ENOSPC') throw error
        if (error.code === 'ASSET_CHECKSUM') throw bad()
        throw httpError(502, msg`素材下载失败，请检查网络后重试。`)
      }
      onProgress({ phase: 'working', received, total, done: progress.done, count: progress.total })
      const keep = new Set(unique.keys())
      if (source.manifestUrl) {
        await writeJson(snapshot(card), { url: source.manifestUrl, pack, ...(migration ? { migration } : {}) })
        keep.add('installed.json')
      }
      for (const name of await readdir(dir)) if (!keep.has(name)) await rm(path.join(dir, name), { force: true })
      return { installed: true }
    } finally {
      session.agent.destroy()
      active.delete(card.id)
    }
  }
  async function index(card) {
    if (!card.assetPack) return []
    const pack = await installed(card)
    if (!pack) return []
    if (card.assetPack.manifestUrl) return lookup(pack).list
    const files = new Set(await readdir(folder(card.id)).catch(error => {
      if (error.code === 'ENOENT') return []
      throw error
    }))
    return pack.files.filter(f => files.has(filename(f))).map(f => ({ name: f.name, file: filename(f), type: formats.get(f.format) }))
  }
  async function read(card, name) {
    const pack = await installed(card)
    const f = lookup(pack)?.byFile.get(name)
    const local = f && await localPath(root,card.id,migrations.get(pack),f.sha256)
    const bytes = f && (local ? await readFile(local) : await cached(folder(card.id), f))
    if (local && !matches(bytes,f)) throw bad()
    if (!bytes) throw httpError(404, msg`没有找到这份素材，请重新下载。`)
    return { bytes, type: formats.get(f.format) }
  }
  async function nativeFile(card, group, name) {
    if (!card.assetBindings || !/^[a-f0-9]{64}\.(png|jpg|webp|mp4)$/.test(name)) return null
    const pack = await installed(card)
    const f = lookup(pack)?.native.get(group + '/' + name)
    if (!f) return null
    const file = await localPath(root,card.id,migrations.get(pack),f.sha256) ?? path.join(folder(card.id), name)
    if ((await stat(file).catch(() => null))?.size !== f.size) return null
    return { file, size: f.size, type: formats.get(f.format) }
  }
  /** The folder of a card going to the bin (changes.mjs), which goes with it; not while it is being filled. */
  function letGo(id) {
    if (active.has(id)) throw httpError(409, msg`正在下载素材，请稍后再试。`)
    snapshots.delete(path.join(folder(id), 'installed.json'))
    return folder(id)
  }
  return { letGo, status, update, index, read, installed, nativeFile, migration: pack => migrations.get(pack), progress: id => checks.get(id) ?? active.get(id) ?? {} }
}
