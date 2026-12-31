// 多端同步 (plans/36): an item written into the data folder, and what it replaced kept to be put back.
// Every sync is a batch (sync/history/<id>/): before an item here is changed or deleted, the files it loses are copied
// into the batch; 撤销这次 puts them back (after copying what is there now into a new batch, so an undo can be undone
// too). What was deleted is the 同步回收站: the deleted entries of the batches, kept 30 days; and what gave way without the
// player being asked (GAVE_WAY).
// An item is made ready beside its place first; whether it is still as the sync saw it is asked again right before it
// is put there, with no other write to the file under way (store.mjs lockFile), so what the player saved meanwhile is
// never written over (the next run sees it). One item is written by one sync at a time.
import { constants, copyFile, mkdir, open, readdir, readFile, rm, rmdir, stat, utimes } from 'node:fs/promises'
import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { lockFile, renameOver, writeJson } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { withOwnSecrets } from '../providers.mjs'
import { HISTORY_MAX } from '../draw-history.mjs'
import { BACKDROP_FILE } from '../../web/shared/appearance.js'
import { keepAvatars } from '../../web/shared/personas.js'
import { weave } from '../plugins.mjs'
import { isPluginData } from '../plugin-data.mjs'
import { frameOf, isVirtual, KINDS, LOCAL_SETTINGS, oldPictures, parseKey, REGEX_SETS, safeRel } from './items.mjs'
import { joinWriters } from './parts.mjs'

const KEEP_DAYS = 7
const KEEP_DELETED_DAYS = 30
const KEEP_BATCHES = 20
const KEEP_BYTES = 1024 ** 3
const DAY = 24 * 60 * 60 * 1000
// An entry's note: changed on both devices, and the newer taken whole with no question (index.mjs quiet). The one it took
// the place of here is kept as long as a deletion; of one item the last three: a card may write at every turn.
export const GAVE_WAY = 'merge-lost'
const KEEP_GAVE_WAY = 3
const ALL = { kinds: new Set(KINDS) }
// Changed here since it was looked at: left as it is.
const STALE = Symbol('stale')
// Two names that differ only in their case are one file on Windows and on a Mac.
const ONE_CASE = process.platform === 'win32' || process.platform === 'darwin'

/** Whether `rel` is a file the item `key` may hold (what the other device sends is checked against this). */
export function relBelongs(key, rel) {
  const clean = safeRel(rel)
  if (!clean || clean !== rel) return false
  const { type, id } = parseKey(key)
  switch (type) {
    case 'card':
      // In any case: CARD.JSON is the card's document on Windows and on a Mac.
      return rel.startsWith(`cards/${id}/`) && rel.toLowerCase() !== `cards/${id}/card.json`.toLowerCase()
    case 'chat':
      return rel.startsWith(`media/${id}/`) || rel === `guides/${id}.json`
    case 'preset':
      return rel === `preset-scripts/${id}.json`
    case 'draft':
      return rel.startsWith(`forge/${id}.`) || rel.startsWith(`forge/${id}/`)
    case 'plib':
      return rel === `prompt-library/${id}`
    case 'look':
      return rel.startsWith(`looks/${id}/`)
    case 'ui':
      return rel === `ui/${id}`
    case 'settings':
      return rel.startsWith('ui/') && BACKDROP_FILE.test(rel.slice(3))
    default:
      return false
  }
}

export const newBatchId = () => `${new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '').replace('T', '-')}-${randomBytes(3).toString('hex')}`

/** What an item made of parts of files is when the other device has none of it. */
const EMPTY = { providers: { providers: [] }, [REGEX_SETS]: { sets: [] }, globals: { scripts: [], plugins: [], answers: {} } }
const emptyOf = key => EMPTY[key] ?? (isPluginData(key) ? { rows: {}, data: {} } : undefined)

/**
 * @param store - createStore()
 * @param items - createItems()
 * @param options.root - <data>/sync; isBusy(key): an item that must not be written now (a chat generating).
 * @param options.owned, options.globals - as createItems; globals.write(doc, owned) puts the global scripts in.
 * @param options.onSettings() - the settings were written (the pages read them again).
 * @param options.onOwner(owner) - a card or a preset was put here: what its frames keep is saved again, deleted here
 *   before or not (frame-storage.mjs again).
 * @param options.frameTurn(owner, work) - work between two saves of an owner's frames (frame-storage.mjs turn).
 * @param options.pluginData - as createItems.
 */
export function createApplier(store, items, { root: syncRoot, isBusy = () => false, owned = async () => ({}), globals = null, onSettings = () => {}, onOwner = () => {}, frameTurn = (_, work) => work(), pluginData = null } = {}) {
  const historyRoot = path.join(syncRoot, 'history')
  const at = items.at

  const batchDir = id => path.join(historyRoot, id)
  const keptFile = (batch, rel) => path.join(batchDir(batch.id), 'files', ...rel.split('/'))
  const keptDoc = (batch, name) => path.join(batchDir(batch.id), 'docs', name)
  // A batch is batch.json and, after it, items.log: a line for each entry as it is made or changed ([n, entry], null:
  // taken out). Written whole for every item, the record of a first sync of thousands was gigabytes. `logTo`: how much
  // of the log batch.json has in it already.
  const batchFile = id => path.join(batchDir(id), 'batch.json')
  const batchLog = id => path.join(batchDir(id), 'items.log')
  const saveBatch = batch => writeJson(batchFile(batch.id), batch)
  const numbers = new WeakMap() // a batch being made → the number of its next entry
  async function noteEntry(batch, entry) {
    if (!numbers.has(batch)) {
      numbers.set(batch, 0)
      await saveBatch({ ...batch, items: [], logTo: 0 })
    }
    if (entry.n === undefined) {
      entry.n = numbers.get(batch)
      numbers.set(batch, entry.n + 1)
    }
    const line = `\n${JSON.stringify([entry.n, batch.items.includes(entry) ? entry : null])}`
    await lockFile(batchLog(batch.id), async () => {
      const handle = await open(batchLog(batch.id), 'a')
      try {
        await handle.writeFile(line)
        await handle.datasync()
      } finally {
        await handle.close()
      }
    })
  }

  /** A new batch (written when its first item is). `peer`: { id, name }; `what`: 'sync' | 'undo' | 'restore'. */
  function begin({ id = newBatchId(), peer = null, what = 'sync', of = null } = {}) {
    return { id, at: new Date().toISOString(), peer, what, of, items: [], notes: [] }
  }

  const copied = new WeakMap() // an entry → what it copied itself
  /**
   * A file as it is now, into the batch. → its size, or null when there is none. One the batch has already (the item was
   * written twice in one sync) stays: that is the one from before the sync.
   */
  async function copyInto(batch, entry, rel) {
    const to = keptFile(batch, rel)
    await mkdir(path.dirname(to), { recursive: true })
    try {
      await copyFile(at(rel), to, constants.COPYFILE_EXCL)
      copied.set(entry, [...(copied.get(entry) ?? []), to])
    } catch (error) {
      if (error.code === 'ENOENT') return null
      if (error.code !== 'EEXIST') throw error
    }
    // On disk before the one it was copied from goes.
    const handle = await open(to, 'r+')
    try {
      await handle.datasync()
      return (await handle.stat()).size
    } finally {
      await handle.close()
    }
  }
  /** `rels` as they are now into the batch: kept in `entry.saved`; the ones not there yet, in `entry.added`. */
  async function keep(batch, entry, rels) {
    for (const rel of new Set(rels)) {
      const size = await copyInto(batch, entry, rel)
      if (size === null) entry.added.push(rel)
      else {
        entry.saved.push(rel)
        entry.bytes += size
      }
    }
  }
  /**
   * An item made of parts of files (the settings, the providers, the 正则集, the global scripts): its document, not the
   * files, so that putting it back leaves what is this device's own in them as it is by then.
   */
  async function keepDoc(batch, entry, key, kinds) {
    // The providers with their keys: one deleted by a sync comes back able to be used.
    const opts = key === 'providers' ? ALL : { kinds: new Set(kinds) }
    const doc = await items.readDoc(key, opts)
    const name = `${createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`
    if (!(await stat(keptDoc(batch, name)).catch(() => null))) {
      await writeJson(keptDoc(batch, name), { doc })
      copied.set(entry, [...(copied.get(entry) ?? []), keptDoc(batch, name)])
    }
    entry.doc = name
    // Apart from the kinds synced (entry.kinds), which its fingerprint goes by.
    entry.docKinds = [...opts.kinds]
    entry.bytes += Buffer.byteLength(JSON.stringify(doc ?? null))
  }
  /** What an entry that did not come to anything copied, out of its batch again. */
  async function dropCopied(entry) {
    for (const file of copied.get(entry) ?? []) await rm(file, { force: true })
  }
  /** An old entry's kept files out of its batch. */
  async function dropKept(batch, entry) {
    for (const rel of entry.saved ?? []) await rm(keptFile(batch, rel), { force: true })
    if (entry.doc) await rm(keptDoc(batch, entry.doc), { force: true })
  }

  /** The files an item has on disk, all of them (a card's 抽图历史 too: a deleted card goes whole). */
  async function allFiles(key, current) {
    const { type, id } = parseKey(key)
    const walk = async dir => {
      let entries
      try {
        entries = await readdir(at(dir), { withFileTypes: true })
      } catch (error) {
        if (error.code === 'ENOENT') return []
        throw error
      }
      const out = []
      for (const entry of entries) {
        const rel = `${dir}/${entry.name}`
        if (entry.isDirectory()) out.push(...(await walk(rel)))
        else if (entry.isFile()) out.push(rel)
      }
      return out
    }
    if (type === 'card') return walk(`cards/${id}`)
    if (type === 'chat') return [...new Set([`chats/${id}.json`, `guides/${id}.json`, ...(current?.real ?? []), ...(await walk(`media/${id}`))])]
    return current?.real ?? []
  }

  const tmpOf = file => `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  async function writeFileAt(rel, from) {
    const file = at(rel)
    await mkdir(path.dirname(file), { recursive: true })
    const tmp = tmpOf(file)
    try {
      await copyFile(from, tmp)
      await renameOver(tmp, file)
    } catch (error) {
      await rm(tmp, { force: true }).catch(() => {})
      throw error
    }
  }

  async function dropEmptyDirs(rel, stopAt) {
    let dir = path.dirname(at(rel))
    const stop = at(stopAt)
    while (dir.startsWith(stop) && dir !== stop) {
      try {
        await rmdir(dir)
      } catch {
        return
      }
      dir = path.dirname(dir)
    }
  }
  const dirsStop = type => (type === 'look' ? 'looks' : type === 'draft' ? 'forge' : '.')

  /**
   * A chat as it travels has no old pictures (抽图历史) when those stay: the ones this device keeps go back on its
   * messages. A picture drawn again on the other device stands where the old one stood: that one leads its old pictures
   * here, as it would had it been drawn here. One deleted there goes with its old ones, as deleting does.
   */
  function withLocalHistory(incoming, local) {
    if (!local?.nodes) return incoming
    const shown = new Set(Object.values(incoming.nodes ?? {}).flatMap(node => (node?.media?.images ?? []).map(image => image?.file)))
    const nodes = {}
    for (const [id, node] of Object.entries(incoming.nodes ?? {})) {
      const mine = local.nodes[id]?.media?.images ?? []
      nodes[id] = node
      if (!node?.media?.images?.length || !mine.length) continue
      const images = node.media.images.map(image => ({ ...image }))
      const here = new Set(mine.map(image => image.file))
      mine.forEach((was, i) => {
        const same = images.find(image => image.file === was.file)
        // Drawn again: in its place there is one this device never had, or one of its own old pictures.
        const into = same ?? images.find(image => was.history?.some(old => old.file === image.file)) ?? (images[i] && !here.has(images[i].file) ? images[i] : null)
        if (!into) return
        const { history = [], anchor: _place, ...picture } = was
        const old = [...(same ? [] : [picture]), ...history, ...(into.history ?? [])].filter((one, n, all) => !shown.has(one.file) && all.findIndex(other => other.file === one.file) === n).slice(0, HISTORY_MAX)
        if (old.length) into.history = old
      })
      nodes[id] = { ...node, media: { ...node.media, images } }
    }
    return { ...incoming, nodes }
  }

  /**
   * `still()`: whether the document is as the sync saw it, asked last; if not, nothing is written and STALE is thrown.
   * `when`: when it was changed, on whichever device; only what is decided by its time without a question needs it.
   */
  async function writeDoc(key, doc, opts, still = async () => true, when = 0) {
    const { type, id } = parseKey(key)
    const sure = async () => {
      if (!(await still())) throw STALE
    }
    const put = async (rel, value, verify = null) => {
      if (!(await writeJson(at(rel), value, { still, verify }))) throw STALE
    }
    if (key === REGEX_SETS) {
      // The workshop's sets stay this device's, where they stand in the list.
      const ids = await owned()
      const stays = set => Boolean(ids.regex?.has(set?.id))
      await store.updateRegexSets(async sets => {
        await sure()
        return weave(sets, stays, (Array.isArray(doc?.sets) ? doc.sets : []).filter(set => !stays(set)))
      })
      return
    }
    if (isPluginData(key)) {
      if (!(await pluginData.write(key, doc, { still, when }))) throw STALE
      return
    }
    switch (type) {
      case 'settings': {
        const patch = { ...doc }
        for (const name of LOCAL_SETTINGS) delete patch[name]
        await store.updateSettings(async current => {
          await sure()
          // This device's own addresses stay.
          if (patch.media && typeof patch.media === 'object') patch.media = { ...patch.media, ...Object.fromEntries(items.LOCAL_MEDIA.filter(name => current.media?.[name] !== undefined).map(name => [name, current.media[name]])) }
          // What is known of the workshop's code only grows: forgotten, it would no longer be held.
          if (patch.pluginWriters) patch.pluginWriters = joinWriters(current.pluginWriters, patch.pluginWriters)
          if (patch.workshopRegexSeen) patch.workshopRegexSeen = [...new Set([...(current.workshopRegexSeen ?? []), ...patch.workshopRegexSeen])].slice(-2000)
          // A card's new chats on a preset from this device's workshop: not sent (items.mjs portableSettings), so kept.
          if (patch.cardPresets && typeof patch.cardPresets === 'object') {
            const ids = await owned()
            const here = Object.entries(current.cardPresets ?? {}).filter(([, presetId]) => ids.preset?.has(presetId))
            patch.cardPresets = { ...Object.fromEntries(here), ...patch.cardPresets }
          }
          return patch
        }, await backdropFor(doc))
        onSettings()
        return
      }
      case 'providers': {
        const current = (await store.getProviders()).filter(p => !p.local)
        const keys = opts.kinds.has('keys')
        const incoming = (Array.isArray(doc?.providers) ? doc.providers : []).filter(p => p && typeof p.id === 'string')
        const merged = keys ? incoming : incoming.map(provider => withOwnSecrets(provider, current.find(p => p.id === provider.id)))
        // Providers on this machine's own address never travelled: they stay.
        const local = current.filter(p => !incoming.some(one => one.id === p.id) && (() => {
          try {
            return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(new URL(p.baseURL).hostname)
          } catch {
            return false
          }
        })())
        await sure()
        await store.saveProviders([...merged, ...local])
        return
      }
      case 'globals':
        await sure()
        await globals?.write(doc, await owned())
        return
      case 'chat':
        // In the chat's own lock (inTurn): nothing else saves it meanwhile. With this device's old pictures (applyNow).
        await sure()
        await store.saveChat({ ...doc, id }, { keepTime: true })
        return
      case 'card':
        await put(`cards/${id}/card.json`, { ...doc, id })
        store.notify({ kind: 'card', id })
        return
      case 'book':
        await put(`worldbooks/${id}.json`, { ...doc, id })
        return
      case 'preset':
        await put(`presets/${id}.json`, { ...doc, id })
        return
      case 'file':
        // A device still on 4.0.0 sends its personas without 我的头像: they keep the one they have here.
        await put(id, id === 'personas.json' && Array.isArray(doc?.items) ? { ...doc, items: keepAvatars(doc.items, (await store.getList('persona')).items) } : doc)
        return
      case 'frame': {
        // With its own time: with that of its arrival, an older one passed on would be the newer on the next device.
        const time = Math.min(when, Date.now()) / 1000
        await frameTurn(doc.owner, () => put(`frame-storage/${id}`, doc, time > 0 ? tmp => utimes(tmp, time, time) : null))
        return
      }
      default:
    }
  }
  /** The background picture the settings name, once its file is here (store.saveSettings takes the name apart); else the one worn stays. */
  async function backdropFor(doc) {
    const name = doc?.appearance?.backdrop
    if (name === '') return { backdrop: '' }
    if (!BACKDROP_FILE.test(String(name ?? ''))) return {}
    return (await stat(at(`ui/${name}`)).catch(() => null)) ? { backdrop: name } : {}
  }
  const tellOwner = key => {
    if (frameOf(key)) onOwner(parseKey(key).type === 'card' ? parseKey(key).id : key)
  }
  /** Whether a file an item no longer has may go: not the background picture still worn here. */
  const mayDrop = async (type, rel) => type !== 'settings' || `ui/${(await store.getSettings()).appearance?.backdrop}` !== rel

  /** Out of a chat's way while it is checked and written: what the player does to it meanwhile waits, and is done after. */
  const tails = new Map() // key → the last of its writes
  function inTurn(key, work) {
    // Two phones sending the same item at once: the second finds it changed, and not halfway through.
    const run = (tails.get(key) ?? Promise.resolve()).catch(() => {}).then(() => (key.startsWith('chat:') ? store.withChat(parseKey(key).id, work) : work()))
    tails.set(key, run)
    run.finally(() => {
      if (tails.get(key) === run) tails.delete(key)
    }).catch(() => {})
    return run
  }

  /**
   * Write one item: `incoming` { doc, files: { rel: hash } } or null to delete it. `source(hash, rel)` is where a file
   * with that hash is: { file, staged } (a staged one is used up). `expect`: the fingerprint this side had when the
   * sync was planned (null: none), else the item is left as it is ({ stale: true }). `when`: writeDoc. → { ok, fp } |
   * { stale } | { busy }
   */
  const applyItem = (batch, key, incoming, options) => inTurn(key, () => applyNow(batch, key, incoming, options))

  async function applyNow(batch, key, incoming, { source, opts, expect, label = '', note = '', when = 0 }) {
    if (isBusy(key)) return { busy: true }
    const current = await items.describe(key, opts)
    if ((current?.fp ?? null) !== expect) return { stale: true, fp: current?.fp ?? null }
    const { type, id } = parseKey(key)
    if (!incoming && !current) return { ok: true, fp: null }
    const virtual = isVirtual(key)
    if (incoming) {
      for (const rel of Object.keys(incoming.files ?? {})) if (!relBelongs(key, rel)) throw Object.assign(new Error(`bad file ${rel}`), { status: 400 })
      if (incoming.doc === null && ['card', 'chat', 'book', 'preset', 'file', 'frame', 'settings', 'providers', 'globals', 'pdata', 'plocal'].includes(type)) throw Object.assign(new Error('no document'), { status: 400 })
      const names = Object.keys(incoming.files ?? {})
      if (ONE_CASE && new Set(names.map(rel => rel.toLowerCase())).size !== names.length) throw Object.assign(new Error(msg`有两个文件的名字只差大小写，这台设备放不下两个`), { status: 409 })
    }
    const files = incoming?.files ?? {}
    const coming = Object.entries(files).filter(([rel, hash]) => current?.files[rel]?.hash !== hash)
    let going = incoming ? Object.keys(current?.files ?? {}).filter(rel => files[rel] === undefined) : []
    const hasDoc = incoming?.doc !== null && incoming?.doc !== undefined
    let doc = incoming?.doc
    if (type === 'chat' && incoming && current && !opts.kinds.has('history')) {
      const local = await items.readDoc(key, ALL)
      doc = withLocalHistory(doc, local)
      // A picture that became an old one stays; an old one nothing keeps any more goes.
      const rel = file => `media/${id}/${file}`
      const old = new Set(oldPictures(doc).map(rel))
      going = [...going.filter(one => !old.has(one)), ...oldPictures(local).map(rel).filter(one => !old.has(one) && files[one] === undefined)]
    }

    // Each new file beside its place: the slow part, with nothing changed yet.
    const uses = new Map()
    for (const [, hash] of coming) uses.set(hash, (uses.get(hash) ?? 0) + 1)
    const ready = []
    const spent = new Set()
    const entry = { key, kind: current?.kind ?? null, label: label || current?.label || '', existed: Boolean(current), deleted: !incoming, saved: [], added: [], bytes: 0, note, kinds: [...opts.kinds] }
    const giveUp = async () => {
      for (const one of ready) {
        // What was staged goes back there: the next run need not fetch it again.
        if (one.moved) await renameOver(one.tmp, one.from).catch(() => {})
        await rm(one.tmp, { force: true }).catch(() => {})
      }
      await dropCopied(entry).catch(() => {})
    }
    const swapped = []
    try {
      for (const [rel, hash] of coming) {
        const { file: from, staged } = await source(hash, rel)
        const file = at(rel)
        await mkdir(path.dirname(file), { recursive: true })
        const one = { rel, file, from, tmp: tmpOf(file), moved: staged && uses.get(hash) === 1 }
        ready.push(one)
        if (one.moved) await renameOver(from, one.tmp)
        else await copyFile(from, one.tmp)
        if (staged) spent.add(from)
      }

      // What goes or is written over, into the batch: only that. A chat's pictures stay where they are when a turn is added.
      if (!incoming && !virtual) {
        await keep(batch, entry, await allFiles(key, current))
        entry.added = []
      } else {
        await keep(batch, entry, [...coming.map(([rel]) => rel), ...going])
        if (virtual) await keepDoc(batch, entry, key, opts.kinds)
        else if (hasDoc && current?.docRel) await keep(batch, entry, [current.docRel])
      }

      // As it was when the sync looked at it? Asked now, with everything ready: copying took its time.
      if (isBusy(key)) {
        await giveUp()
        return { busy: true }
      }
      const now = await items.describe(key, opts)
      if ((now?.fp ?? null) !== expect) {
        await giveUp()
        return { stale: true, fp: now?.fp ?? null }
      }

      // Named in the batch before anything changes; from here on only moments pass.
      batch.items.push(entry)
      await noteEntry(batch, entry)
      for (const one of ready) await lockFile(one.file, async () => {
        // Not over a file saved since (the 存档 list, a picture just drawn).
        const was = current?.files[one.rel]?.hash ?? null
        const is = await items.fileInfo(one.rel)
        if (was === null ? is && entry.added.includes(one.rel) : is?.hash !== was) throw STALE
        swapped.push(one)
        await renameOver(one.tmp, one.file)
      })
      const still = async () => !isBusy(key) && (await items.docHashNow(key, opts)) === (current?.docHash ?? null)
      if (incoming ? hasDoc : virtual) await writeDoc(key, incoming ? doc : emptyOf(key), opts, still, when)
      else if (type === 'card') {
        await lockFile(at(current.docRel), async () => {
          if (!(await still())) throw STALE
          // The document first: what a power cut leaves then is no card, not a card without its pictures.
          await rm(at(current.docRel), { force: true })
          await rm(at(`cards/${id}`), { recursive: true, force: true })
        })
        store.notify({ kind: 'card', id, deleted: true })
      } else if (type !== 'chat' && !incoming) {
        for (const rel of current.real) {
          await lockFile(at(rel), async () => {
            const same = rel === current.docRel ? await still() : (await items.fileInfo(rel))?.hash === current.files[rel]?.hash
            if (!same) throw STALE
            await rm(at(rel), { force: true })
          })
          await dropEmptyDirs(rel, dirsStop(type))
        }
      }
    } catch (error) {
      try {
        await putBack(batch, entry, swapped)
        // A deletion that stopped halfway: what is gone already comes back.
        if (!incoming) for (const rel of entry.saved) if (!(await stat(at(rel)).catch(() => null))) await writeFileAt(rel, keptFile(batch, rel))
        if (batch.items.includes(entry)) {
          batch.items = batch.items.filter(one => one !== entry)
          await noteEntry(batch, entry)
        }
      } catch {
        // Not put back whole: the copies stay in the batch, for 撤销这次.
        throw error === STALE ? new Error(msg`这边刚改过，下次再同步`) : error
      }
      await giveUp()
      if (error !== STALE) throw error
      return isBusy(key) ? { busy: true } : { stale: true }
    }

    if (!incoming) {
      // Of the others parts are this device's own: they are emptied, not deleted.
      if (virtual) entry.deleted = isPluginData(key)
      else if (type === 'chat') {
        await store.deleteChat(id)
        await rm(at(`media/${id}`), { recursive: true, force: true })
        await rm(at(`guides/${id}.json`), { force: true })
      }
      entry.fp = null
      await noteEntry(batch, entry)
      return { ok: true, fp: null }
    }

    for (const rel of going) {
      if (!(await mayDrop(type, rel))) continue
      await lockFile(at(rel), async () => {
        const was = current?.files[rel]?.hash
        // Saved again since: the player's, for the next run.
        if (!was || (await items.fileInfo(rel).catch(() => null))?.hash === was) await rm(at(rel), { force: true })
      })
      await dropEmptyDirs(rel, '.')
    }
    if (!hasDoc && (type === 'draft' || type === 'look')) store.notify({ kind: 'card' })
    if (!current) tellOwner(key)
    // The staging folder keeps only what is still on its way.
    for (const file of spent) await rm(file, { force: true }).catch(() => {})
    const after = await items.describe(key, opts)
    if (!current && !virtual && after?.docRel) entry.added.push(after.docRel)
    entry.label = entry.label || after?.label || ''
    entry.kind = entry.kind ?? after?.kind ?? null
    // As the sync left it: 撤销 leaves out what was changed since.
    entry.fp = after?.fp ?? null
    await noteEntry(batch, entry)
    return { ok: true, fp: after?.fp ?? null }
  }

  /** The files already swapped in, out again: the item is as it was. */
  async function putBack(batch, entry, swapped) {
    for (const { rel } of swapped) {
      if (entry.saved.includes(rel)) await writeFileAt(rel, keptFile(batch, rel))
      else await rm(at(rel), { force: true })
    }
  }

  /** Files moved aside as damaged back from the other device ({ rel: hash }), where there is still none. → how many. */
  const bringBack = (key, files, source) => inTurn(key, async () => {
    let count = 0
    for (const [rel, hash] of Object.entries(files)) {
      if (!relBelongs(key, rel)) throw Object.assign(new Error(`bad file ${rel}`), { status: 400 })
      const { file: from, staged } = await source(hash, rel)
      const file = at(rel)
      await mkdir(path.dirname(file), { recursive: true })
      const tmp = tmpOf(file)
      try {
        await copyFile(from, tmp)
        await lockFile(file, async () => {
          if (await stat(file).catch(() => null)) return
          await renameOver(tmp, file)
          count++
        })
      } finally {
        await rm(tmp, { force: true }).catch(() => {})
      }
      if (staged) await rm(from, { force: true }).catch(() => {})
    }
    if (count && key.startsWith('card:')) store.notify({ kind: 'card', id: parseKey(key).id })
    return count
  })

  // ─── 同步记录, 撤销, 回收站 ───────────────────────────────────

  async function readBatch(id) {
    if (!/^[\w-]{1,80}$/.test(String(id))) return null
    let batch
    try {
      batch = { ...JSON.parse(await readFile(batchFile(id), 'utf8')), id }
    } catch {
      return null
    }
    const log = await readFile(batchLog(id)).catch(() => Buffer.alloc(0))
    const entries = new Map((Array.isArray(batch.items) ? batch.items : []).map((entry, i) => [entry.n ?? `was-${i}`, entry]))
    for (const line of log.subarray(batch.logTo ?? 0).toString('utf8').split('\n')) {
      if (!line) continue
      try {
        const [n, entry] = JSON.parse(line)
        if (entry) entries.set(n, entry)
        else entries.delete(n)
      } catch {
        // Cut off as it was written.
      }
    }
    return { ...batch, items: [...entries.values()], logTo: log.length }
  }

  /** The batches, newest first: { id, at, peer, what, of, items: [{ key, kind, label, existed, deleted }], undone }. */
  async function batches() {
    const ids = (await readdir(historyRoot).catch(() => [])).filter(name => /^[\w-]{1,80}$/.test(name))
    const out = []
    for (const id of ids) {
      const batch = await readBatch(id)
      if (batch?.items?.length) out.push(batch)
    }
    return out.sort((a, b) => String(b.at).localeCompare(String(a.at)))
  }

  /** Put one entry of a batch back as it was before; what is there now goes into `into` first. */
  const restoreEntry = (from, entry, into, options) => inTurn(entry.key, () => restoreNow(from, entry, into, options))

  /** → 'done' | 'busy' | 'changed' (`onlyAsLeft`: not as the sync left it any more: the player played on, or deleted it). */
  async function restoreNow(from, entry, into, { onlyAsLeft = false } = {}) {
    if (isBusy(entry.key)) return 'busy'
    // Its plugin uninstalled since, or its chat deleted: nowhere to put it.
    if (isPluginData(entry.key) && !(await pluginData?.canTake(entry.key))) return 'changed'
    const asSynced = { kinds: new Set(entry.kinds ?? KINDS) }
    if (onlyAsLeft && entry.fp !== undefined) {
      // One that cannot be read has no changes of the player's to lose.
      const is = await items.describe(entry.key, asSynced).then(item => item?.fp ?? null, () => undefined)
      if (is !== undefined && is !== entry.fp) return 'changed'
    }
    const { type, id } = parseKey(entry.key)
    // One that cannot be read now is put back all the same: that is what the kept copy is for.
    const now = await items.describe(entry.key, ALL).catch(() => null)
    const saved = { key: entry.key, kind: entry.kind, label: entry.label, existed: Boolean(now), deleted: !entry.existed && !entry.doc, saved: [], added: [], bytes: 0, note: 'undo', kinds: entry.kinds }
    // What the sync brought goes; an item it made goes whole, with what was added to it since.
    const out = !entry.existed && !entry.doc ? await allFiles(entry.key, now) : entry.added ?? []
    const back = entry.saved ?? []
    await keep(into, saved, [...back, ...out])
    // Only what is being put back was not there.
    saved.added = saved.added.filter(rel => back.includes(rel))
    if (entry.doc) await keepDoc(into, saved, entry.key, entry.docKinds)
    into.items.push(saved)
    await noteEntry(into, saved)
    for (const rel of back) await writeFileAt(rel, keptFile(from, rel))
    // Chosen now: with the time it was written (a copy keeps that on Windows) it would give way to the newer again.
    if (type === 'frame') for (const rel of back) await utimes(at(rel), new Date(), new Date()).catch(() => {})
    if (entry.doc) {
      const { doc } = JSON.parse(await readFile(keptDoc(from, entry.doc), 'utf8'))
      const value = doc ?? emptyOf(entry.key)
      if (value) await writeDoc(entry.key, value, { kinds: new Set(entry.docKinds) })
    }
    for (const rel of out) {
      if (back.includes(rel) || !(await mayDrop(type, rel))) continue
      await rm(at(rel), { force: true })
      await dropEmptyDirs(rel, '.')
    }
    if (type === 'card') store.notify({ kind: 'card', id, deleted: !entry.existed })
    if (type === 'chat') store.notify({ kind: 'chat', id, deleted: !entry.existed })
    if (type === 'draft' || type === 'look') store.notify({ kind: 'card' })
    if (entry.existed) tellOwner(entry.key)
    saved.fp = await items.describe(entry.key, asSynced).then(item => item?.fp ?? null, () => undefined)
    await noteEntry(into, saved)
    return 'done'
  }

  /**
   * 撤销这次: every entry of the batch back as it was, newest first, but what was changed or deleted here since: putting
   * an old version over that would lose it without a word. `keys`: just these, whatever they are by now (the 同步回收站),
   * and with a card or a preset what its frames kept, where there is none now.
   * → the batch the undo made, its notes saying what was left: [{ key, busy } | { key, changed }].
   */
  async function undo(id, { keys = null } = {}) {
    const batch = await readBatch(id)
    if (!batch) throw Object.assign(new Error('no such batch'), { status: 404 })
    const into = begin({ what: keys ? 'restore' : 'undo', of: id, peer: batch.peer })
    const restored = new Set(batch.restored ?? [])
    const wanted = new Set(keys ?? [])
    for (const frame of (keys ?? []).map(frameOf).filter(Boolean)) {
      if (batch.items.some(entry => entry.key === frame && isDeleted(entry)) && (await isGone(frame))) wanted.add(frame)
    }
    const entries = [...batch.items].reverse().filter(entry => (keys ? wanted.has(entry.key) : !restored.has(entry.key)))
    for (const entry of entries) {
      const how = await restoreEntry(batch, entry, into, { onlyAsLeft: !keys })
      if (how === 'done') restored.add(entry.key)
      else into.notes.push({ key: entry.key, [how]: true })
    }
    // A chat still generating is left for 撤销这次 to be pressed again.
    if (!keys && !into.notes.some(note => note.busy)) batch.undone = into.id
    batch.restored = [...restored]
    await saveBatch(batch)
    return into
  }

  const isDeleted = entry => entry.deleted && entry.existed
  const isGone = async key => !(await items.describe(key, ALL).catch(() => null))
  /** Which entries are the 同步回收站's; asked of every one, the newest batch first. */
  function binOf() {
    const gaveWay = new Map()
    return entry => {
      if (entry.note !== GAVE_WAY || !entry.existed) return isDeleted(entry)
      gaveWay.set(entry.key, (gaveWay.get(entry.key) ?? 0) + 1)
      return gaveWay.get(entry.key) <= KEEP_GAVE_WAY
    }
  }

  /**
   * The 同步回收站: what syncs deleted here and is still kept: [{ batch, at, peer, key, kind, label }]. Not what is here
   * again (the partner took its deletion back): put back from here, the old copy would lie over what it is now. And what
   * gave way to a newer one (`replaced: true`), which is here. What a card's or a preset's frames kept comes back with it
   * (undo): no row of its own. Nor has what a plugin kept while the plugin, or the chat, is not here. While they are, it has
   * one whatever the plugin has written since it was emptied: that is something else, not the old rows back.
   */
  async function trash() {
    const out = []
    const gone = new Map()
    const goneNow = async key => {
      if (!gone.has(key)) gone.set(key, await isGone(key))
      return gone.get(key)
    }
    const bin = binOf()
    for (const batch of await batches()) {
      const rows = []
      for (const entry of batch.items.filter(bin)) if ((!isPluginData(entry.key) || (await pluginData?.canTake(entry.key))) && !(batch.restored ?? []).includes(entry.key) && (!entry.deleted || isPluginData(entry.key) || (await goneNow(entry.key)))) rows.push(entry)
      const along = new Set(rows.filter(isDeleted).map(entry => frameOf(entry.key)))
      for (const entry of rows) if (!entry.deleted || !along.has(entry.key)) out.push({ batch: batch.id, at: batch.at, peer: batch.peer, key: entry.key, kind: entry.kind, label: entry.label, ...(entry.deleted ? {} : { replaced: true }) })
    }
    return out
  }

  /**
   * Old batches go: after 7 days, beyond the newest 20, and the oldest past 1 GB. What the 同步回收站 has of them (binOf)
   * stays its 30 days whatever the rest takes, and does not count against it.
   */
  async function prune(now = Date.now()) {
    // Batches nothing came of (an item given up, the app closed halfway).
    for (const name of await readdir(historyRoot).catch(() => [])) {
      if (!/^[\w-]{1,80}$/.test(name) || (await readBatch(name))?.items?.length) continue
      const info = await stat(batchDir(name)).catch(() => null)
      if (info && now - info.mtimeMs > DAY) await rm(batchDir(name), { recursive: true, force: true, maxRetries: 3 })
    }
    let kept = 0
    let bytes = 0
    const bin = binOf()
    for (const batch of await batches()) {
      const age = now - Date.parse(batch.at)
      const binned = new Set(batch.items.filter(bin))
      const rest = batch.items.filter(entry => !binned.has(entry))
      const size = rest.reduce((sum, entry) => sum + (entry.bytes ?? 0), 0)
      const dropRest = rest.length > 0 && (age > KEEP_DAYS * DAY || ++kept > KEEP_BATCHES || (bytes + size > KEEP_BYTES && bytes > 0))
      if (!dropRest) bytes += size
      const dropBin = age > KEEP_DELETED_DAYS * DAY
      if ((dropRest || !rest.length) && (dropBin || !binned.size)) {
        await rm(batchDir(batch.id), { recursive: true, force: true, maxRetries: 3 })
        continue
      }
      if (!dropRest || !rest.length) continue
      for (const entry of rest) await dropKept(batch, entry)
      batch.items = [...binned]
      await saveBatch(batch)
    }
  }

  return { begin, applyItem, bringBack, saveBatch, batches, readBatch, undo, trash, prune }
}
