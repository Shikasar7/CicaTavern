// 扩展 (plans/86 第 3 节): code that runs in the app's own page, installed from a local .cicaext file (a zip with
// manifest.json) or from the workshop (plans/90: workshop/local.mjs, installFrom). Nothing about it is held back: what it
// can do is said at install, and what it may break has a way back.
//
// In the data folder:
//   extensions.json                { list: [record], removed: [record] } (removed: put away until the next start)
//   extensions/<id>/<print>/…      the unpacked files, a folder a version; the one before stays for 退回
//   extension-data/<id>.json       what it keeps with ctx.storage
//   extension-snapshots/<id>/      before.zip / before.json: every word of the app before it was installed or updated
//                                  last (backup.mjs exportText); undo.zip / undo.json: the same before the last 退回
//                                  (`going` in it while that is under way: one cut off is finished at the next start);
//                                  from.zip / from.json: what an undo under way goes by
//   extensions-devices.json        { <device>: { on: { id: app major }, run, starts, left, seen } }: which device runs which, and
//                                  the note of a start under way (安全模式). Here and not in the browser: Android's page
//                                  loses what it kept when the port changes. In no backup, so a restored one is off.
//                                  `told`: the locked ones its page has said so of.
// A record: { id, name, about, release, main, style, app: { min, tested }, access, hosts, source, print, fileSha256, workshop,
//   locked, held, installedAt, updatedAt, previous }.
//   fileSha256   the .cicaext's own (print is over what is in it): what the workshop's 恶意 list goes by. '' for one
//                installed by 4.0.0, till it is updated or installed again
//   workshop     { item, source, version } it was installed from, or null for a file's. The workshop's 已安装 follows this
//                (workshop/index.mjs readInstalled): one list, whichever side takes it off
//   locked       { note, at } named malicious: it runs on no device and cannot be switched on. Kept in a backup, and worked
//                out again whenever its version is another (`malicious`), so nothing brings it back running
//   held         'adult' | 'abyss': from where the player has closed for now; its switches stay as they are
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { EXTENSION_FORMAT, EXTENSION_VERSION, ID, SEGMENT, majorOf, printOf, readManifest, readPackage, refused, versionOf, whole } from './extension-format.mjs'
import { httpError, lockFile, readJsonFile, renameOver, writeJson } from './store.mjs'
import { compareVersions } from './update/release.mjs'
import { msg } from './i18n.mjs'

const PRINT = /^[0-9a-f]{16}$/
const FILE_PRINT = /^[0-9a-f]{64}$/
const ITEM = /^[a-z0-9][a-z0-9-]{0,31}\.[a-z0-9][a-z0-9-]{0,47}$/
const DEVICE = /^[a-zA-Z0-9_-]{1,64}$/
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
// 「2 分钟内第三次启动」: a page that breaks after its first seconds, on the phone app, which has no address to add
// ?extensions=off to.
const STARTS_WITHIN = 2 * 60 * 1000
const STARTS_MOST = 3
// A page that loads itself again at once, over and over: nothing in it can be pressed, and the app's window on a computer
// has no address to add that to either.
const LEFT_WITHIN = 60 * 1000
const LEFT_MOST = 5
const MAX_DEVICES = 200

const TYPES = {
  js: 'text/javascript; charset=utf-8', mjs: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8',
  html: 'text/html; charset=utf-8', txt: 'text/plain; charset=utf-8', md: 'text/plain; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg',
  jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', ico: 'image/x-icon', woff: 'font/woff', woff2: 'font/woff2', ttf: 'font/ttf',
  otf: 'font/otf', mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', mp4: 'video/mp4', webm: 'video/webm', wasm: 'application/wasm',
}

const addressOf = (id, print, rel) => `/extensions/${id}/${print}/${rel.split('/').map(encodeURIComponent).join('/')}`

/** What the page needs to run a record: { id, name, release, main, style }, the last two as addresses. */
const loadOf = ({ id, name, release, print, main, style }) => ({ id, name, release, main: addressOf(id, print, main), style: style && addressOf(id, print, style) })

const text = (value, most) => (typeof value === 'string' ? value.slice(0, most) : '')
const cleanLink = value => (isRecord(value) && ITEM.test(String(value.item)) ? { item: value.item, source: text(value.source, 40), version: text(value.version, 40) } : null)
const cleanLock = value => (isRecord(value) ? { note: text(value.note, 300), at: text(value.at, 40) } : null)

const cleanRecord = record => {
  if (!isRecord(record) || !PRINT.test(String(record.print ?? ''))) return null
  try {
    const manifest = readManifest({ ...record, format: EXTENSION_FORMAT, version: EXTENSION_VERSION })
    const previous = record.previous ? cleanRecord({ ...record.previous, previous: null }) : null
    return {
      ...manifest, print: record.print, fileSha256: FILE_PRINT.test(String(record.fileSha256 ?? '')) ? record.fileSha256 : '', workshop: cleanLink(record.workshop),
      locked: cleanLock(record.locked), held: ['adult', 'abyss'].includes(record.held) ? record.held : '', installedAt: String(record.installedAt ?? ''), updatedAt: String(record.updatedAt ?? record.installedAt ?? ''), previous,
    }
  } catch {
    return null
  }
}

/**
 * @param backup - () → createBackup() (made after this).
 * @param busy - whether a reply, or anything else the server writes for long, is under way.
 * @param returning - (keys) awaited before a snapshot's words are written: what it has that is in the bin comes out of it.
 * @param malicious - ({ fileSha256, workshop }) → { note } when the workshop has named that file or that version malicious,
 *   else null. By what it last read and what it remembers: never a connection.
 * @param changed - () told after something here was locked, held or let go: the open pages look again.
 * @param restored - (report) told after the app's data was put back, before the answer goes: what is kept in memory goes.
 */
export function createExtensions(store, { backup, version = '0.0.0', platform = '', busy = () => false, returning = null, restored = async () => {}, malicious = async () => null, changed = () => {}, now = Date.now } = {}) {
  const root = store.dirs.root
  const listFile = path.join(root, 'extensions.json')
  const devicesFile = path.join(root, 'extensions-devices.json')
  const codeDir = path.join(root, 'extensions')
  const snapshots = path.join(root, 'extension-snapshots')
  const folderOf = (id, print) => path.join(codeDir, id, print)
  const dataFile = id => path.join(root, 'extension-data', `${id}.json`)
  const snapFile = (id, name) => path.join(snapshots, id, name)
  const appMajor = majorOf(version)
  // One change of what is installed, or going back, at a time.
  const changing = work => lockFile(`${listFile}:change`, work)
  // What a snapshot or a going back under way has got to, for the page that waits: { what, done, total }.
  let doing = null

  const readList = async () => {
    const saved = await readJsonFile(listFile, {})
    const clean = value => (Array.isArray(value) ? value : []).map(cleanRecord).filter(Boolean)
    return { list: clean(saved?.list), removed: clean(saved?.removed) }
  }
  const find = async id => {
    const kept = await readList()
    const record = kept.list.find(one => one.id === id)
    if (!record) throw refused('not-found', msg`没有这个扩展，可能已经删掉了`, 404)
    return { ...kept, record }
  }
  const readDevices = async () => {
    const saved = await readJsonFile(devicesFile, {})
    return isRecord(saved) ? saved : {}
  }
  const cleanDevice = value => ({
    on: isRecord(value?.on) ? value.on : {},
    run: isRecord(value?.run) && Array.isArray(value.run.ids) ? value.run : null,
    starts: Array.isArray(value?.starts) ? value.starts.filter(Number.isFinite) : [],
    left: Array.isArray(value?.left) ? value.left.filter(Number.isFinite) : [],
    told: Array.isArray(value?.told) ? value.told.filter(id => typeof id === 'string') : [],
    seen: Number(value?.seen) || 0,
  })
  // The phone app is one page whose address changes from start to start: one device, whatever it calls itself.
  const deviceOf = value => (platform === 'android' ? 'app' : DEVICE.test(String(value ?? '')) ? String(value) : '')
  /** `change(device, all)` on one device's record, saved. */
  const updateDevices = change => lockFile(`${devicesFile}:change`, async () => {
    const devices = Object.fromEntries(Object.entries(await readDevices()).map(([id, value]) => [id, cleanDevice(value)]))
    const answer = await change(devices)
    const kept = Object.entries(devices).filter(([, one]) => Object.keys(one.on).length || one.run || one.told.length).sort((a, b) => b[1].seen - a[1].seen).slice(0, MAX_DEVICES)
    await writeJson(devicesFile, Object.fromEntries(kept))
    return answer
  })
  const ofDevice = (devices, value) => {
    const id = deviceOf(value)
    // A browser that keeps nothing says no name: nothing is on there.
    if (!id) return cleanDevice(null)
    const one = devices[id] = cleanDevice(devices[id])
    one.seen = now()
    return one
  }

  /** Whether the author has tried it on this app's major version ('' : said nothing). */
  const testedHere = record => majorOf(record.app.tested || record.app.min) >= appMajor
  /** Whether on this version of it (4.0.1): only told, nothing is switched off for it. */
  const triedHere = record => {
    const [major, minor] = versionOf(record.app.tested || record.app.min).split('.').map(Number)
    return major > appMajor || (major === appMajor && (minor === undefined || minor >= Number(versionOf(version).split('.')[1] ?? 0)))
  }
  /** Switched on here: and either tried on this major version or switched on under it by the player all the same. */
  const switched = (record, on) => on[record.id] !== undefined && (testedHere(record) || on[record.id] >= appMajor)
  /** Runs here: switched on, and neither named malicious nor from where is closed for now. */
  const runs = (record, on) => !record.locked && !record.held && switched(record, on)
  /** The lock a version has: said of it now, or had already (`before`: the same version's record, whatever can be read now). */
  const lockOf = async (record, before = null) => {
    const said = await malicious({ fileSha256: record.fileSha256, workshop: record.workshop }).catch(() => null)
    if (said) return before?.locked ?? { note: text(said.note, 300), at: new Date(now()).toISOString() }
    return before?.locked && before.print === record.print ? before.locked : null
  }

  const metaOf = async (id, name) => {
    const meta = await readJsonFile(snapFile(id, `${name}.json`), null)
    if (!meta || !(await stat(snapFile(id, `${name}.zip`)).catch(() => null))) return null
    return { ...meta, was: cleanRecord(meta.was) }
  }
  const shown = async (record, device) => {
    const [before, undo] = await Promise.all([metaOf(record.id, 'before'), metaOf(record.id, 'undo')])
    const said = meta => meta && { at: meta.at, first: !meta.was, release: meta.was?.release ?? '', bytes: meta.bytes, skipped: meta.skipped ?? [] }
    const { id, name, about, release, app, access, hosts, source, workshop, locked, held, installedAt, updatedAt } = record
    return { id, name, about, release, app, access, hosts, source, workshop, locked, held, installedAt, updatedAt, on: held ? switched(record, device.on) : runs(record, device.on), runs: runs(record, device.on), told: device.told.includes(id), tested: triedHere(record), before: said(before), undo: said(undo), load: loadOf(record) }
  }

  async function view(device) {
    const { list, removed } = await readList()
    const mine = cleanDevice((await readDevices())[deviceOf(device)])
    // removed: deleted since the server started, there to be brought back (unremove).
    return { app: version, items: await Promise.all(list.map(record => shown(record, mine))), removed: removed.map(({ id, name, release }) => ({ id, name, release })), stopped: mine.run?.why ? stoppedOf(mine.run, list) : null, doing }
  }
  /** Why the last start went without extensions: { why, ids, latest } (latest: the one installed or updated last of those that ran). */
  const stoppedOf = (run, list) => {
    const ran = list.filter(record => run.ids.includes(record.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    return { why: run.why, ids: ran.map(record => record.id), latest: ran[0] ? { id: ran[0].id, name: ran[0].name } : null }
  }

  // ─── Files ──────────────────────────────────────────────────────────

  async function writeFolder(id, print, files) {
    const target = folderOf(id, print)
    if (await stat(target).catch(() => null)) return
    const temp = path.join(codeDir, `.new-${randomBytes(6).toString('hex')}`)
    try {
      for (const { name, data } of files) {
        const file = path.join(temp, ...name.split('/'))
        await mkdir(path.dirname(file), { recursive: true })
        await writeFile(file, data)
      }
      await mkdir(path.dirname(target), { recursive: true })
      await rename(temp, target)
    } catch (error) {
      await rm(temp, { recursive: true, force: true }).catch(() => {})
      throw error
    }
  }
  /** The files of an installed version, by their paths in it. */
  async function namesIn({ id, print }) {
    const files = []
    const walk = async prefix => {
      for (const entry of await readdir(path.join(folderOf(id, print), ...prefix), { withFileTypes: true }).catch(() => [])) {
        if (entry.isDirectory()) await walk([...prefix, entry.name])
        else files.push([...prefix, entry.name].join('/'))
      }
    }
    await walk([])
    return files
  }
  /** What no record names goes: older versions, an install cut off, one removed before this start. */
  async function sweep({ list, removed }) {
    const kept = [...list, ...removed]
    for (const name of await readdir(codeDir).catch(() => [])) {
      const own = kept.filter(record => record.id === name)
      if (!own.length) {
        await rm(path.join(codeDir, name), { recursive: true, force: true }).catch(() => {})
        continue
      }
      // The versions its snapshots go back to stay as well.
      const metas = await Promise.all(['before', 'undo'].map(one => metaOf(name, one)))
      const prints = new Set([...own.flatMap(record => [record.print, record.previous?.print]), ...metas.map(meta => meta?.was?.print)])
      for (const print of await readdir(path.join(codeDir, name)).catch(() => [])) {
        if (!prints.has(print)) await rm(path.join(codeDir, name, print), { recursive: true, force: true }).catch(() => {})
      }
    }
  }
  const forget = async id => {
    await rm(path.join(codeDir, id), { recursive: true, force: true })
    await rm(path.join(snapshots, id), { recursive: true, force: true })
    await rm(dataFile(id), { force: true })
    await updateDevices(devices => {
      for (const one of Object.values(devices)) delete one.on[id]
    })
  }

  // ─── Snapshots ──────────────────────────────────────────────────────

  /** `name`.zip and its .json made anew, the one there before gone only once the new one is whole. `was`: the version to go back to, null for none. */
  async function snapshot(id, name, { was, what }) {
    const zip = snapFile(id, `.${name}-${randomBytes(4).toString('hex')}.zip`)
    doing = { what, done: 0, total: 0 }
    try {
      const { bytes, skipped } = await backup().exportText(zip, { step: state => { doing = { what, ...state } } })
      const devices = await readDevices()
      const meta = {
        at: new Date(now()).toISOString(), was, bytes, skipped,
        storage: await readJsonFile(dataFile(id), {}),
        on: Object.fromEntries(Object.entries(devices).filter(([, one]) => one?.on?.[id] !== undefined).map(([device, one]) => [device, one.on[id]])),
      }
      return {
        /** Puts it in the old one's place. */
        async keep(more = {}) {
          await rm(snapFile(id, `${name}.json`), { force: true })
          await rm(snapFile(id, `${name}.zip`), { force: true })
          await renameOver(zip, snapFile(id, `${name}.zip`))
          await writeJson(snapFile(id, `${name}.json`), { ...meta, ...more })
        },
        drop: () => rm(zip, { force: true }).catch(() => {}),
      }
    } catch (error) {
      const why = error.code === 'ENOSPC' ? msg`磁盘空间不够` : String(error.message ?? error).slice(0, 200)
      throw refused('snapshot-failed', msg`没能存下现在的样子：${why}`, 507)
    } finally {
      doing = null
    }
  }

  const dropSnapshot = async (id, name) => {
    for (const file of [`${name}.json`, `${name}.zip`]) await rm(snapFile(id, file), { force: true })
  }
  /** Everything put back as the snapshot `name` has it, the extension with it. → the report. */
  async function putBack(id, name) {
    const { list, record } = await find(id)
    const meta = await metaOf(id, name)
    let report
    doing = { what: 'back', done: 0, total: 0 }
    const watch = setInterval(() => {
      const { done, total } = backup().status()
      if (total) doing = { what: 'back', done, total }
    }, 300)
    try {
      report = await backup().restoreText(snapFile(id, `${name}.zip`), { before: returning })
    } finally {
      clearInterval(watch)
      doing = null
    }
    // The version that was there, with what it kept. None (before it was first installed): it stays, off everywhere.
    const was = meta.was && (await stat(folderOf(id, meta.was.print)).catch(() => null)) ? meta.was : null
    let { locked } = record
    if (was) {
      // Its lock is not the snapshot's to say, nor whether what it came from is closed now.
      const next = { ...was, installedAt: record.installedAt, updatedAt: new Date(now()).toISOString(), previous: null, held: record.held }
      locked = next.locked = await lockOf(next, record)
      await writeJson(listFile, { ...(await readList()), list: list.map(one => (one.id === id ? next : one)) })
    }
    if (isRecord(meta.storage) && Object.keys(meta.storage).length) await writeJson(dataFile(id), meta.storage)
    else await rm(dataFile(id), { force: true })
    await updateDevices(devices => {
      for (const one of Object.values(devices)) {
        delete one.on[id]
        if (one.run?.ids.includes(id)) one.run = null
      }
      for (const [other, major] of Object.entries(isRecord(meta.on) && !locked ? meta.on : {})) (devices[other] = cleanDevice(devices[other])).on[id] = major
    })
    return report
  }
  /** The note that a going back is under way taken off `undo`, and what it went by if that was the undo itself. */
  async function arrived(id) {
    const kept = await readJsonFile(snapFile(id, 'undo.json'), null)
    if (kept?.going) await writeJson(snapFile(id, 'undo.json'), { ...kept, going: undefined })
    await dropSnapshot(id, 'from')
  }

  /** The first half of an undo's snapshot (back moves it aside, the zip before the json) where it was. */
  const zipBack = id => renameOver(snapFile(id, 'from.zip'), snapFile(id, 'undo.zip')).catch(() => {})

  // ─── What the routes ask ────────────────────────────────────────────

  const bytesOf = data => {
    if (typeof data !== 'string') throw httpError(400, msg`缺少文件`)
    return Buffer.from(data, 'base64')
  }
  /** `workshop`: where it is from, when it is from there. */
  const lookAt = async (bytes, workshop = null) => {
    const pack = await readPackage(bytes)
    const { min } = pack.manifest.app
    if (min && compareVersions(whole(min), whole(versionOf(version))) > 0) throw refused('needs-app', msg`「${pack.manifest.name}」要 CicaTavern ${min} 或更新的版本，这边是 ${version}`)
    const fileSha256 = createHash('sha256').update(bytes).digest('hex')
    const bad = await malicious({ fileSha256, workshop })
    if (bad) throw refused('malicious', msg`「${pack.manifest.name}」的这个文件被工坊标为恶意，不能安装。${text(bad.note, 300)}`, 403)
    return { ...pack, fileSha256 }
  }

  /**
   * Installed, or updated. `device`: switched on for that one; none (an update from the workshop): its switches stay as
   * they are. `snapshot` false: the player goes on without one (it failed). `workshop`: { item, source, version } it is
   * from; a file of the player's own over one from there is no longer the workshop's, unless it is the same file.
   */
  async function put({ bytes, device = null, snapshot: wanted = true, workshop = null }) {
    const { manifest, files, print, fileSha256 } = await lookAt(bytes, workshop)
    const { id } = manifest
    const kept = await readList()
    const here = kept.list.find(record => record.id === id) ?? null
    // Deleted a moment ago and installed again: it starts anew.
    if (kept.removed.some(record => record.id === id)) {
      await forget(id)
      kept.removed = kept.removed.filter(record => record.id !== id)
    }
    // The same version again changes nothing that a snapshot would be for: the older one, from before it, is worth more.
    const same = here?.print === print
    const made = !same && wanted !== false ? await snapshot(id, 'before', { was: here && { ...here, previous: null }, what: 'install' }) : null
    const time = new Date(now()).toISOString()
    const link = workshop ?? (here?.fileSha256 === fileSha256 ? here.workshop : null)
    const record = { ...manifest, print, fileSha256, workshop: link, locked: null, held: '', installedAt: here?.installedAt || time, updatedAt: same ? here.updatedAt : time, previous: same ? here.previous : here && { ...here, previous: null } }
    try {
      await writeFolder(id, print, files)
      if (made) await made.keep()
      else if (!same) for (const name of ['before.json', 'before.zip']) await rm(snapFile(id, name), { force: true }).catch(error => { if (error.code !== 'ENOTDIR') throw error })
      const next = { list: here ? kept.list.map(one => (one.id === id ? record : one)) : [...kept.list, record], removed: kept.removed }
      await writeJson(listFile, next)
      await sweep(next)
    } catch (error) {
      await made?.drop()
      throw error
    }
    await updateDevices(devices => {
      // Another version than the one said to be malicious: said again should this one be.
      for (const one of Object.values(devices)) one.told = one.told.filter(other => other !== id)
      if (device !== null) ofDevice(devices, device).on[id] = appMajor
    })
    return { record, updated: Boolean(here) }
  }

  return {
    view,
    installed: async () => (await readList()).list.length,

    /** What a file is, before it is installed. `here`: the version installed already. */
    async inspect({ data }) {
      const { manifest, files, print, bytes } = await lookAt(bytesOf(data))
      const here = (await readList()).list.find(record => record.id === manifest.id)
      return { ...manifest, tested: triedHere(manifest), files: files.length, bytes, here: here ? { name: here.name, release: here.release, same: here.print === print, workshop: here.workshop?.item ?? null } : null }
    },

    /** Installed from a file, or updated, and switched on for `device` only. */
    install: ({ data, device, snapshot: wanted = true }) => changing(async () => {
      const { record, updated } = await put({ bytes: bytesOf(data), device: device ?? '', snapshot: wanted })
      return { item: record.id, updated, ...(await view(device)) }
    }),

    /** A start of the page on `device`: what to load, or why nothing is, and the note that it is under way. */
    async start({ device }) {
      const { list } = await readList()
      return updateDevices(devices => {
        const mine = ofDevice(devices, device)
        const load = list.filter(record => runs(record, mine.on))
        // Off since the app's new major version: said once, then simply off.
        const outdated = list.filter(record => mine.on[record.id] !== undefined && !record.locked && !switched(record, mine.on)).map(({ id, name }) => ({ id, name }))
        for (const { id } of outdated) delete mine.on[id]
        // Named malicious, and this device's page has not said so yet.
        const locked = list.filter(record => record.locked && !mine.told.includes(record.id)).map(({ id, name, locked: { note } }) => ({ id, name, note }))
        if (!load.length) {
          mine.run = null
          return { load: [], stopped: null, outdated, locked }
        }
        // Not struck off since: the last start with these never got to a page that works. It stays noted till the player says.
        if (mine.run) mine.run.why ??= 'unfinished'
        else if (mine.left.filter(at => now() - at < LEFT_WITHIN).length >= LEFT_MOST) {
          mine.left = []
          mine.run = { at: now(), ids: load.map(record => record.id), why: 'reloads' }
        } else if (platform === 'android') {
          mine.starts = [...mine.starts.filter(at => now() - at < STARTS_WITHIN), now()].slice(-STARTS_MOST)
          if (mine.starts.length >= STARTS_MOST) mine.run = { at: now(), ids: load.map(record => record.id), why: 'restarts' }
        }
        if (mine.run) return { load: [], stopped: stoppedOf(mine.run, list), outdated, locked }
        mine.run = { at: now(), ids: load.map(record => record.id) }
        return {
          load: load.map(loadOf),
          at: mine.run.at, stopped: null, outdated, locked,
        }
      })
    },

    /**
     * `set`: { id: true | false } switched on or off on this device. `ran`: the start noted at that time got through (a
     * second window opened meanwhile may have taken it for one that did not), `left`: only by the page being left or
     * loaded again before its time was up. `again`: the player wants the ones a start was stopped over tried again.
     * `note`: these ids are about to be run in a page that is open already, noted as a start is → `at`, to strike it off by.
     * `told`: the page has said of these that they are locked.
     */
    async setDevice({ device, set, ran = 0, left = false, again = false, note = null, told = null }) {
      const { list } = await readList()
      const shut = list.find(record => record.locked && isRecord(set) && set[record.id] === true)
      if (shut) throw refused('malicious', msg`「${shut.name}」被工坊标为恶意，不能再打开`, 409)
      const at = await updateDevices(devices => {
        const mine = ofDevice(devices, device)
        for (const [id, on] of Object.entries(isRecord(set) ? set : {})) {
          if (on !== true) delete mine.on[id]
          else if (list.some(record => record.id === id)) mine.on[id] = appMajor
        }
        if (ran && mine.run?.at === ran) mine.left = left ? [...mine.left, now()].slice(-LEFT_MOST) : []
        if ((ran && mine.run?.at === ran) || again) mine.run = null
        if (again) mine.starts = mine.left = []
        if (Array.isArray(told)) mine.told = [...new Set([...mine.told, ...told.filter(id => list.some(record => record.id === id && record.locked))])]
        const ids = (Array.isArray(note) ? note : []).filter(id => list.some(record => record.id === id && runs(record, mine.on)))
        // One stopped over waits for the player, whatever else is tried meanwhile.
        if (!ids.length || mine.run?.why) return 0
        mine.run = { at: now(), ids: [...new Set([...(mine.run?.ids ?? []), ...ids])] }
        return mine.run.at
      })
      return { ...(await view(device)), ...(at ? { at } : {}) }
    },

    /** Out of the list on every device; its files wait for the next start, so it can come back. */
    remove: (id, { device } = {}) => changing(async () => {
      const { list, removed, record } = await find(id)
      await writeJson(listFile, { list: list.filter(one => one.id !== id), removed: [...removed, record] })
      return view(device)
    }),
    unremove: (id, { device } = {}) => changing(async () => {
      const { list, removed } = await readList()
      const record = removed.find(one => one.id === id)
      if (!record) throw refused('gone', msg`这个扩展已经彻底删掉了，用原来的文件再装一次`, 410)
      record.locked ??= await lockOf(record)
      await writeJson(listFile, { list: [...list, record], removed: removed.filter(one => one.id !== id) })
      return view(device)
    }),

    /**
     * Back to how everything was before it was installed or updated last (`undo`: to before the last going back). The
     * present is kept first, so this can be undone; `snapshot` false: the player goes on although that failed.
     */
    back: (id, { undo = false, snapshot: wanted = true, device } = {}) => changing(async () => {
      const { record } = await find(id)
      if (busy()) throw refused('busy', msg`正在写回复，等它写完再退回`, 409)
      const name = undo ? 'undo' : 'before'
      if (!(await metaOf(id, name))) throw refused('not-found', msg`没有可以退回的记录`, 404)
      const made = wanted !== false ? await snapshot(id, 'undo', { was: { ...record, previous: null }, what: 'keep' }) : null
      let from = name
      if (made) {
        // In its place before anything is written over, so an app closed half way has not lost it; the next start goes on
        // from the note (settle). An undo goes by the very snapshot whose place that is: moved aside first.
        if (undo) {
          from = 'from'
          await dropSnapshot(id, from)
          try {
            for (const type of ['zip', 'json']) await renameOver(snapFile(id, `undo.${type}`), snapFile(id, `from.${type}`))
          } catch (error) {
            // Held by another program: both where they were, nothing done.
            await zipBack(id)
            await made.drop()
            throw error
          }
        }
        await made.keep({ going: from })
      }
      let report
      try {
        report = await putBack(id, from)
        if (!made) await dropSnapshot(id, 'undo')
      } finally {
        // Stopped by an error half way: what was kept of the present is the way back to it.
        if (made) await arrived(id)
      }
      await restored(report)
      return { report: { failed: report.failed, skipped: report.skipped, keyless: report.keyless ?? [] }, ...(await view(device)) }
    }),

    async storage(id) {
      await find(id)
      const data = await readJsonFile(dataFile(id), {})
      return { data: isRecord(data) ? data : {} }
    },
    /** Key by key, so two pages open at once do not lose each other's. */
    async store(id, { set, unset }) {
      await find(id)
      const file = dataFile(id)
      return lockFile(`${file}:change`, async () => {
        const data = await readJsonFile(file, {})
        const next = { ...(isRecord(data) ? data : {}), ...(isRecord(set) ? set : {}) }
        for (const key of Array.isArray(unset) ? unset : []) delete next[key]
        await writeJson(file, next)
        return { data: next }
      })
    },

    /** One file of an installed version → { file, type }, or null. */
    async file(id, print, rel) {
      if (!ID.test(id) || !PRINT.test(print) || !rel.split('/').every(part => SEGMENT.test(part))) return null
      const record = (await readList()).list.find(one => one.id === id)
      if (!record || ![record.print, record.previous?.print].includes(print)) return null
      const body = await readFile(path.join(folderOf(id, print), ...rel.split('/'))).catch(() => null)
      return body && { body, type: TYPES[/\.([a-z0-9]+)$/i.exec(rel)?.[1]?.toLowerCase()] ?? 'application/octet-stream' }
    },

    /** At the server's start: what was deleted before it goes for good, and half-made files. */
    settle: () => changing(async () => {
      // A going back the app was closed in the middle of: part of the words are from then, part from now. Finished, once
      // (the note goes first: one that takes the app down with it does not do so at every start).
      let failed = null
      for (const id of await readdir(snapshots).catch(() => [])) {
        const undo = await readJsonFile(snapFile(id, 'undo.json'), null).catch(() => null)
        // Closed between an undo's snapshot being moved aside and the present taking its place: where it was.
        if (!undo && (await metaOf(id, 'from').catch(() => null))) for (const type of ['zip', 'json']) await renameOver(snapFile(id, `from.${type}`), snapFile(id, `undo.${type}`)).catch(() => {})
        // Or between its two files.
        if (undo && !undo.going && !(await metaOf(id, 'undo').catch(() => null))) await zipBack(id)
        if (!undo?.going) continue
        await writeJson(snapFile(id, 'undo.json'), { ...undo, going: undefined })
        try {
          if (await metaOf(id, undo.going)) await restored(await putBack(id, undo.going))
        } catch (error) {
          failed = error
        }
        await dropSnapshot(id, 'from')
      }
      const kept = await readList()
      for (const record of kept.removed) await forget(record.id)
      if (kept.removed.length) await writeJson(listFile, { list: kept.list, removed: [] })
      // A list with nothing in it may be one that could not be read: the folders are left for a hand to look at.
      if (kept.list.length) await sweep({ list: kept.list, removed: [] })
      for (const id of await readdir(snapshots).catch(() => [])) {
        for (const name of await readdir(path.join(snapshots, id)).catch(() => [])) if (/^\.(before|undo)-/.test(name)) await rm(path.join(snapshots, id, name), { force: true }).catch(() => {})
      }
      if (failed) throw failed
    }),

    // ─── 备份 (backup.mjs) ─────────────────────────────────────────────

    /** Each extension with its files, for the zip: [{ record, files: [rel under extensions/<id>/<print>/], data: whether it keeps any }]. */
    async forBackup() {
      const out = []
      for (const record of (await readList()).list) {
        const files = await namesIn(record)
        out.push({ record: { ...record, previous: null }, files, data: Boolean(await stat(dataFile(record.id)).catch(() => null)) })
      }
      return out
    },
    /** One from a backup: put in, off on every device. `replace`: over the one here. → 'added', 'replaced' or 'kept'. */
    adopt: ({ record: given, files, data }, { replace = false } = {}) => changing(async () => {
      const record = cleanRecord({ ...given, print: printOf(files) })
      const names = new Set(files.map(file => file.name))
      if (!record || !names.has(record.main) || files.some(({ name }) => !name.split('/').every(part => SEGMENT.test(part)))) throw new Error(msg`扩展的文件不完整`)
      const kept = await readList()
      const here = kept.list.find(one => one.id === record.id)
      if (here && !replace) return 'kept'
      // Locked in the backup, here, or by what the workshop says now: any of them holds.
      record.locked = record.locked ?? await lockOf(record, here ?? null)
      await writeFolder(record.id, record.print, files)
      if (isRecord(data)) await writeJson(dataFile(record.id), data)
      const next = { list: here ? kept.list.map(one => (one.id === record.id ? { ...record, previous: null } : one)) : [...kept.list, { ...record, previous: null }], removed: kept.removed.filter(one => one.id !== record.id) }
      await writeJson(listFile, next)
      await updateDevices(devices => {
        for (const one of Object.values(devices)) delete one.on[record.id]
      })
      await sweep(next)
      return here ? 'replaced' : 'added'
    }),

    // ─── 工坊 (workshop/local.mjs) ─────────────────────────────────────

    /** Every record, for the workshop's list. */
    records: async () => (await readList()).list,
    /** One's files as installed: [{ name, data }] (extension-works.mjs makes the file to publish of them). */
    async filesOf(id) {
      const { record } = await find(id)
      return Promise.all((await namesIn(record)).map(async name => ({ name, data: await readFile(path.join(folderOf(id, record.print), ...name.split('/'))) })))
    },
    /** One from the workshop: `bytes` its .cicaext (put has the rest). → its record */
    installFrom: options => changing(async () => (await put(options)).record),
    /** What a snapshot under way has got to: { what, done, total }, or null. */
    doing: () => doing,
    /**
     * Those the workshop names malicious now (`malicious`) locked, a file's too: off on every device, whatever the
     * switches there say. → the records locked by this.
     */
    lockMalicious: () => changing(async () => {
      const kept = await readList()
      const fresh = []
      for (const record of kept.list) {
        if (record.locked) continue
        record.locked = await lockOf(record)
        if (record.locked) fresh.push(record)
      }
      if (!fresh.length) return []
      await writeJson(listFile, kept)
      await updateDevices(devices => {
        for (const one of Object.values(devices)) for (const { id } of fresh) delete one.on[id]
      })
      changed()
      return fresh
    }),
    /** `why` ('adult', 'abyss' or null) by id: what is closed to the player now does not run; its switches stay. */
    hold: whys => changing(async () => {
      const kept = await readList()
      const other = kept.list.filter(record => (whys.get(record.id) ?? '') !== record.held)
      if (!other.length) return
      for (const record of other) record.held = whys.get(record.id) ?? ''
      await writeJson(listFile, kept)
      changed()
    }),
  }
}
