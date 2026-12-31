// 改动和回收站 (plans/86 第 3 节): what a plugin, a card's script or the app's own 删除 did to a preset, a card, a
// lorebook, a persona or to what picks them, kept so it can be taken back. A folder a time, data/changes/<id>/:
//
//   change.json   who, when, and each thing touched, with the hashes of its changed parts (sync/parts.mjs)
//   before.json   those parts as they were
//   files/        what was deleted, moved here as it lay in the data folder; and pictures that were replaced
//
// The record is on disk before anything is written, so the app killed in between has either changed nothing or can take
// it back. A deletion moves files, never erases them: they are here or in their place, whichever moment it stopped at
// (`recover` finishes it at the next start). Taking back is an ordinary write, itself recorded, so it can be taken back
// too. Not synced and not backed up: each device takes back what was done on it.
import { AsyncLocalStorage } from 'node:async_hooks'
import { copyFile, lstat, mkdir, open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import path from 'node:path'
import { cardRaw, cardSummary, keepCardSource, pictureMark, rawOfPicture, withoutCard, writeCardPng } from './cards.mjs'
import { httpError, lockFile, newId, renameOver, writeJson } from './store.mjs'
import { canonical, changeOf, partHash, takeBack } from './sync/parts.mjs'
import { bothTexts, nameOf, partName } from './change-words.mjs'
import { KINDS as LISTS } from '../web/shared/personas.js'
import { sizeOf } from './storage.mjs'
import { msg } from './i18n.mjs'

const DAY = 24 * 60 * 60 * 1000
const KEEP_DAYS = 30
const KEEP_EACH = 500
const KEEP_BYTES = 200 * 1024 * 1024
/** Written again by the same one within this long, and nothing else since: one record, not two. */
const JOIN_MS = 10 * 60 * 1000
const PRUNE_EVERY = 10 * 60 * 1000
const ID = /^[\w-]{1,64}$/
const BY_KINDS = new Set(['plugin', 'card', 'preset', 'global', 'player', 'undo'])
// Windows' answers for a file or folder something else has open; EXDEV: the bin on another disk (a linked folder).
const REFUSED = new Set(['EPERM', 'EACCES', 'EBUSY', 'EXDEV', 'ENOTEMPTY', 'EEXIST'])
// What lies beside a card and is kept whole when it is replaced: its pictures, and the rule books a card file brings.
const PICTURES = { 'avatar.png': 'avatarPath', 'cover.jpg': 'coverArtPath', 'game.json': 'besidePath', 'sim.json': 'besidePath' }

export const PLAYER = Object.freeze({ kind: 'player', id: '', name: '' })
/** The kind and id of a key ('preset:<id>', 'picks'). */
export function keyParts(key) {
  const [, type, id] = /^(preset|card|book|persona|style):([\w-]{1,64})$/.exec(String(key)) ?? []
  if (type) return { type, id }
  if (key === 'picks') return { type: 'picks', id: '' }
  throw refuse(400, 'invalid', msg`不认识的内容：${String(key).slice(0, 80)}`)
}

/** An error with the code a plugin reads (`apiCode`: http.mjs sends it as `code`). */
function refuse(status, code, message, more = {}) {
  return Object.assign(httpError(status, message), { apiCode: code, ...more })
}
const missing = type => refuse(404, 'not-found', { preset: '预设不存在', card: '角色卡不存在', book: '世界书不存在', persona: msg`没有这个角色`, style: msg`没有这个文风` }[type] ?? msg`没有这一项`)
const expired = () => refuse(404, 'gone', msg`这条改动记录已经清掉了，撤不回来了`)

export function cleanBy(by) {
  const text = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '')
  return BY_KINDS.has(by?.kind) ? { kind: by.kind, id: text(by.id, 200), name: text(by.name, 200) } : { ...PLAYER }
}
const sameBy = (a, b) => a.kind === b.kind && a.id === b.id

const exists = async file => Boolean(await lstat(file).catch(() => null))
const orNull = promise => promise.catch(error => {
  if (error.status !== 404) throw error
  return null
})

/** A picture's bytes, null for none; one that cannot be read now (held by another program) throws, never taken for none. */
const bytesOf = file => readFile(file).catch(error => {
  if (error.code !== 'ENOENT') throw error
  return null
})

async function flushed(file) {
  const handle = await open(file, 'r+')
  try { await handle.sync() } finally { await handle.close() }
}

/** `buffer` into `file` through a temp file and a rename: a write cut off leaves the old picture whole. */
async function writeWhole(file, buffer) {
  await mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await writeFile(tmp, buffer)
    await flushed(tmp)
    await renameOver(tmp, file)
  } catch (error) {
    await rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

async function copyTree(from, to) {
  if ((await lstat(from)).isDirectory()) {
    await mkdir(to, { recursive: true })
    for (const name of await readdir(from)) await copyTree(path.join(from, name), path.join(to, name))
    return
  }
  await copyFile(from, to)
  // On disk before the original goes: this copy is the only one then.
  await flushed(to)
}

/**
 * A file or folder moved. One held open by another program (Windows): copied, then the original removed, `first` (the
 * file that makes the folder what it is) before the rest. A copy that cannot be finished, or a `first` that cannot be
 * removed, leaves everything where it was and throws. → false when there is nothing at `from`.
 */
async function moveTo(from, to, first = '') {
  if (!(await exists(from))) return false
  await mkdir(path.dirname(to), { recursive: true })
  try {
    await renameOver(from, to)
    return true
  } catch (error) {
    if (!REFUSED.has(error.code)) throw error
  }
  const part = `${to}.part`
  await rm(part, { recursive: true, force: true, maxRetries: 3 })
  try {
    await copyTree(from, part)
    await renameOver(part, to)
  } catch (error) {
    await rm(part, { recursive: true, force: true }).catch(() => {})
    throw error
  }
  try {
    await rm(path.join(from, first), { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
  } catch (error) {
    if (first || !(await lstat(from).catch(() => null))?.isDirectory()) {
      await rm(to, { recursive: true, force: true }).catch(() => {})
      throw refuse(409, 'busy', msg`有文件正被别的程序占用，没有动它。关掉占用的程序再试一次（${error.code ?? error.message}）`)
    }
  }
  // What is still held goes at the next start (recover).
  if (first) await rm(from, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }).catch(() => {})
  return true
}

/**
 * @param store - createStore()
 * @param options.dir - where the records are kept
 * @param options.before - async (key) → before a thing is deleted: throws to refuse it. What it returns ({ workshop: true })
 *   is kept with it for the bin to show.
 * @param options.beside - (key) → { files: [path], owner, storage }: what else goes with it: files and folders of the
 *   data folder, and the owner whose frames keep something (frame-storage.mjs) with the path of its file.
 * @param options.frames - frame-storage.mjs putAway / bringBack.
 * @param options.after - (key, { deleted, raw, at }) → after one was written, deleted or came back; `raw`: a card's own
 *   file, where that changed (null: it has none any more); `at`: the record's time, another with each write.
 * @param options.now - the clock.
 * @param options.step - tests: awaited between the steps of a write, by name.
 */
export function createChanges(store, { dir = path.join(store.dirs.root, 'changes'), before = async () => {}, beside = () => ({}), frames = null, after = async () => {}, now = Date.now, step = async () => {} } = {}) {
  const dataRoot = store.dirs.root
  const at = rel => path.join(dataRoot, ...rel.split('/'))
  const relOf = file => path.relative(dataRoot, file).split(path.sep).join('/')
  const dirOf = id => path.join(dir, id)
  const recordFile = id => path.join(dirOf(id), 'change.json')
  const beforeFile = id => path.join(dirOf(id), 'before.json')
  const pictureAt = (name, id) => store[PICTURES[name]](id, name)
  const binned = (id, rel) => path.join(dirOf(id), 'files', ...rel.split('/'))
  const replaced = (id, key, name) => path.join(dirOf(id), 'files', 'replaced', key.replace(':', '-'), name)
  // An empty file beside the folder of a record not finished: what a start looks at, without reading every record.
  const doingFile = id => path.join(dir, `.doing-${id}`)

  // ─── The kinds: how each is read, written and named ──────────────────

  const listKind = kind => ({
    parts: 'item-change',
    async read(id) {
      return (await store.getList(kind)).items.find(item => item.id === id) ?? null
    },
    /** `order`: the ids as they stood, for one coming back to its place. */
    write: (id, item, { order = [] } = {}) => store.updateList(kind, list => {
      const items = [...list.items]
      const i = items.findIndex(one => one.id === id)
      if (i >= 0) items[i] = { ...item, id }
      else {
        const earlier = order.slice(0, Math.max(0, order.indexOf(id))).reverse().map(one => items.findIndex(other => other.id === one)).find(n => n >= 0)
        items.splice(earlier !== undefined ? earlier + 1 : order.includes(id) ? 0 : items.length, 0, { ...item, id })
      }
      return { ...list, items }
    }),
    // As the list keeps it: what a script leaves out is there, what does not belong is not.
    clean: LISTS[kind].clean,
    drop: id => store.updateList(kind, list => ({ ...list, items: list.items.filter(item => item.id !== id) })),
    label: item => (kind === 'persona' && item.title ? `${item.name}（${item.title}）` : item.name),
  })

  const kinds = {
    preset: {
      parts: 'preset-change',
      main: id => path.join(store.dirs.presets, `${id}.json`),
      files: id => [path.join(store.dirs.presets, `${id}.json`), path.join(dataRoot, 'preset-scripts', `${id}.json`)],
      async read(id) {
        const preset = await orNull(store.getPreset(id))
        return preset && { preset, scripts: await store.getPresetScripts(id) }
      },
      async write(id, doc, { was = null } = {}) {
        if (canonical(was?.scripts ?? null) !== canonical(doc.scripts)) await store.savePresetScripts(id, doc.scripts)
        await store.savePreset({ ...doc.preset, id })
      },
      label: doc => doc.preset.name,
    },
    book: {
      parts: 'item-change',
      main: id => path.join(store.dirs.books, `${id}.json`),
      files: id => [path.join(store.dirs.books, `${id}.json`)],
      read: id => orNull(store.getBook(id)),
      write: (id, book) => store.saveBook({ ...book, id }),
      label: book => book.name,
    },
    card: {
      parts: 'card-change',
      main: id => path.join(store.dirs.cards, id, 'card.json'),
      files: id => [path.join(store.dirs.cards, id)],
      // `raw`, the SillyTavern JSON in its picture: only for a change that touches it (the picture is read for it).
      async read(id, { raw = false } = {}) {
        const card = await orNull(store.getCard(id))
        return card && { card, ...(raw ? { raw: await cardRaw(store, card) } : {}) }
      },
      write: writeCard,
      label: doc => doc.card.name,
    },
    persona: listKind('persona'),
    style: listKind('style'),
    picks: {
      parts: 'picks',
      async read() {
        const [settings, personas, styles, sets] = await Promise.all([store.getSettings(), store.getPersonas(), store.getStyles(), store.getRegexSets()])
        return {
          globalBookIds: settings.globalBookIds, presetId: settings.presetId, cardPresets: settings.cardPresets,
          personaDefault: personas.defaultId, personaCards: personas.cards, styleDefault: styles.defaultId, styleCards: styles.cards,
          regexCards: sets.flatMap(set => (set.cardIds ?? []).map(cardId => `${set.id}/${cardId}`)),
        }
      },
      async write(_, picks) {
        const was = await kinds.picks.read()
        const differs = names => names.some(name => canonical(was[name]) !== canonical(picks[name]))
        if (differs(['globalBookIds', 'presetId', 'cardPresets'])) await store.saveSettings({ globalBookIds: picks.globalBookIds, presetId: picks.presetId, cardPresets: picks.cardPresets })
        for (const kind of ['persona', 'style']) {
          if (differs([`${kind}Default`, `${kind}Cards`])) await store.updateList(kind, list => ({ ...list, defaultId: picks[`${kind}Default`], cards: picks[`${kind}Cards`] }))
        }
        if (differs(['regexCards'])) {
          const cardsOf = id => picks.regexCards.filter(one => one.startsWith(`${id}/`)).map(one => one.slice(id.length + 1))
          await store.updateRegexSets(sets => sets.map(set => ({ ...set, cardIds: cardsOf(set.id) })))
        }
      },
      label: () => '',
    },
  }

  /**
   * A card saved: `raw` into its picture (or beside it), `pictures` ({ name: Buffer | null }) in their places. `was`: what
   * it had till now; where that had a `raw` and this has none, it goes from there.
   */
  async function writeCard(id, doc, { pictures = {}, was = null } = {}) {
    const card = { ...doc.card, id }
    const avatar = store.avatarPath(id)
    // A new card has no folder yet for what lies beside it.
    await mkdir(path.dirname(avatar), { recursive: true })
    const had = await bytesOf(avatar)
    let picture = 'avatar.png' in pictures ? pictures['avatar.png'] : had
    if (doc.raw) {
      try {
        if (picture) {
          picture = writeCardPng(picture, doc.raw)
          await keepCardSource(store, id, null, { picture: true })
        }
      } catch {
        // Not a PNG (a picture set by hand): it carries no card, so the JSON stands beside it.
        await keepCardSource(store, id, doc.raw)
      }
      if (!picture) await keepCardSource(store, id, doc.raw)
    } else if (doc.raw === null && was?.raw) {
      picture = withoutCard(picture)
      await rm(store.sourcePath(id), { force: true })
    }
    if (picture && !(had && picture.equals(had))) await writeWhole(avatar, picture)
    for (const [name, buffer] of Object.entries(pictures)) {
      if (name === 'avatar.png') continue
      if (buffer) await writeWhole(pictureAt(name, id), buffer)
      else await rm(pictureAt(name, id), { force: true })
    }
    await store.saveCard(card)
    if (!picture && had) await rm(avatar, { force: true })
  }

  /** What a thing's file is now: another write since makes it another. */
  async function signOf(key, options) {
    const { type, id } = keyParts(key)
    const kind = kinds[type]
    if (!kind.main) return partHash(await kind.read(id))
    const files = [...(type === 'card' ? [kind.main(id), ...(options.raw ? [store.avatarPath(id), store.sourcePath(id)] : [])] : kind.files(id))]
    const stamps = await Promise.all(files.map(file => stat(file, { bigint: true }).then(info => `${info.ino}:${info.size}:${info.mtimeNs}`, () => '-')))
    return stamps.join('|')
  }

  // ─── The records ─────────────────────────────────────────────────────

  // Every record's change.json, by id, read once; `before.json` only when one is taken back.
  let records = null
  let last = 0
  const newestFirst = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)
  async function all() {
    if (records) return records
    const found = new Map()
    for (const id of (await readdir(dir).catch(() => [])).filter(name => ID.test(name))) {
      const record = await readFile(recordFile(id), 'utf8').then(JSON.parse).catch(() => null)
      if (!Array.isArray(record?.items) || typeof record.at !== 'string') continue
      found.set(id, { ...record, id, by: cleanBy(record.by) })
      last = Math.max(last, Date.parse(record.at) || 0)
    }
    records = found
    return records
  }
  // Later than every record before it: taking back everything goes by this order.
  function nextTime() {
    last = Math.max(now(), last + 1)
    return new Date(last).toISOString()
  }
  async function save(record) {
    await writeJson(recordFile(record.id), record, { compact: true })
    records.set(record.id, record)
  }
  async function erase(id) {
    // Out of the way in one go first: a folder half removed is never read as a record.
    const gone = path.join(dir, `.gone-${id}`)
    const from = await renameOver(dirOf(id), gone).then(() => gone, () => dirOf(id))
    await rm(from, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 })
    await rm(doingFile(id), { force: true }).catch(() => {})
    records?.delete(id)
  }
  const inBin = record => !record.undone && record.items.some(item => item.op === 'delete')

  /** A record as lists show it: who, when, what; no contents. */
  const headOf = record => ({
    id: record.id, at: record.at, by: record.by, what: record.what, undone: record.undone?.at ?? null, bytes: record.bytes ?? 0,
    chats: record.chats ?? [],
    items: record.items.map(({ key, op, label, follows }) => ({ key, op, label, ...(follows ? { follows } : {}) })),
  })

  // ─── Doing something ─────────────────────────────────────────────────

  const running = new AsyncLocalStorage()

  /**
   * Things changed as one record: `work(op)` says what, nothing is written until it is through, and what it throws
   * leaves everything as it was. Called inside another run it joins it (that one's answer has the id). → { value,
   * changeId (null: nothing came out different), change (as list() shows it) }.
   *   op.read(key, { raw }) → the document as it stands in this run, or null
   *   op.edit(key, doc => next, { raw, pictures }) → the next document. `doc` is a copy to change and return, or false
   *     for no change. It may be called again, on a newer document, when the player saved one meanwhile.
   *   op.create(key, doc, { pictures })
   *   op.remove(key): it goes to the bin, off the cards that mount it and out of what picks it.
   * The documents: a preset { preset, scripts }, a card { card, raw? }, a book, a persona or a style as it is kept,
   * and picks (kinds.picks). `pictures`: { a name of PICTURES: Buffer | null }, a card's.
   * @param by - { kind: 'plugin' | 'card' | 'preset' | 'global' | 'player' | 'undo', id, name }
   * @param chatId - the chat it was done in: its fixed prefix follows when the change is taken back.
   */
  async function run({ by, what = '', chatId = '' }, work) {
    const outer = running.getStore()
    if (outer && !outer.closed) return { value: await work(outer), changeId: null, change: null }
    const result = await store.withChanges(() => runNow({ by: cleanBy(by), what, chats: chatId ? [chatId] : [] }, work))
    if (now() - pruned > PRUNE_EVERY) prune().catch(() => {})
    return result
  }

  async function runNow(meta, work) {
    await all()
    const id = newId()
    const plan = new Map()
    const op = planner(id, plan)
    const value = await running.run(op, () => work(op)).finally(() => { op.closed = true })
    const record = await commit(id, { ...meta, undoes: op.undoes, narrow: op.narrow }, plan)
    return { value, changeId: record?.id ?? null, change: record && headOf(record) }
  }

  const cleaned = (type, doc) => (kinds[type].clean ? kinds[type].clean(doc) : doc)
  async function changeNext(entry, fn) {
    const draft = structuredClone(entry.next)
    const next = await fn(draft)
    if (next !== false) entry.next = cleaned(entry.type, next ?? draft)
  }
  /** The thing read anew, and what was planned for it done on that. */
  async function again(entry) {
    entry.next = entry.was = await kinds[entry.type].read(entry.id, entry)
    if (!entry.was) throw missing(entry.type)
    for (const fn of entry.edits) await changeNext(entry, fn)
  }

  function planner(id, plan) {
    async function entryOf(key, { raw = false } = {}) {
      const { type, id: own } = keyParts(key)
      let entry = plan.get(key)
      if (!entry) {
        const sign = await signOf(key, { raw })
        const was = await kinds[type].read(own, { raw })
        entry = { key, type, id: own, raw, sign, was, next: was, made: false, edits: [], pictures: {}, from: null }
        plan.set(key, entry)
      } else if (raw && !entry.raw) {
        entry.raw = true
        entry.sign = await signOf(key, { raw })
        if (entry.was && entry.next) await again(entry)
        else if (entry.next) {
          // `hadRaw`: what a card on its way out of the bin has in its file, which `was` cannot say.
          entry.hadRaw = entry.from ? await binnedRaw(entry.from) : null
          entry.next = { ...entry.next, raw: entry.hadRaw }
        }
      }
      return entry
    }
    const op = {
      id,
      undoes: [],
      // Of the records in `undoes` only what they deleted (reverse).
      narrow: false,
      async read(key, options) {
        return structuredClone((await entryOf(key, options)).next)
      },
      /** A card's picture as it stands in this run, null for none. */
      async picture(key, name) {
        const { pictures = {}, from = null } = plan.get(key) ?? {}
        const file = pictureAt(name, from?.own ?? keyParts(key).id)
        return name in pictures ? pictures[name] : bytesOf(from ? binned(from.record.id, relOf(file)) : file)
      },
      /** `follows`: only what a deletion entails (a mount, a pick), not asked for itself. */
      async edit(key, fn, { raw = false, pictures = {}, follows = false } = {}) {
        // A new picture takes over the card's own file, which the old one carried.
        const entry = await entryOf(key, { raw: raw || 'avatar.png' in pictures })
        if (!entry.next) throw missing(entry.type)
        if (!follows) entry.meant = true
        await changeNext(entry, fn)
        entry.edits.push(fn)
        Object.assign(entry.pictures, pictures)
        return structuredClone(entry.next)
      },
      async create(key, doc, { pictures = {} } = {}) {
        const entry = await entryOf(key, { raw: Boolean(doc?.raw) })
        if (entry.next || entry.type === 'picks') throw refuse(409, 'taken', msg`已经有同一个编号的了`)
        const next = cleaned(entry.type, { ...structuredClone(doc), ...(['persona', 'style'].includes(entry.type) ? { id: entry.id } : {}) })
        if (entry.type === 'preset') next.scripts ??= []
        const own = entry.type === 'preset' ? next.preset : entry.type === 'card' ? next.card : next
        own.id = entry.id
        if (entry.type === 'card') own.hasAvatar = Boolean(pictures['avatar.png'])
        Object.assign(entry, { next, made: true, edits: [], pictures: { ...pictures } })
        return structuredClone(next)
      },
      async remove(key) {
        const entry = await entryOf(key)
        if (!entry.next || entry.type === 'picks') throw missing(entry.type)
        if (entry.was) entry.notes = await before(key)
        if (['persona', 'style'].includes(entry.type)) {
          entry.order = (await store.getList(entry.type)).items.map(item => item.id)
          if (entry.order.every(one => one === entry.id || (plan.has(`${entry.type}:${one}`) && !plan.get(`${entry.type}:${one}`).next))) throw refuse(400, 'last', msg`这是最后一个，不能删`)
        }
        Object.assign(entry, { next: null, made: false, edits: [], pictures: {}, from: null })
        const letGo = lettingGo(entry.type, entry.id, entry.order)
        const picks = (await entryOf('picks')).next
        if (canonical(await letGo(structuredClone(picks))) !== canonical(picks)) await op.edit('picks', letGo, { follows: true })
        if (entry.type !== 'book') return { cards: [] }
        const cards = []
        for (const { id: cardId, summary } of await store.listCardSummaries(cardSummary)) {
          if (!summary?.worldbookIds?.includes(entry.id) || plan.get(`card:${cardId}`)?.next === null) continue
          await op.edit(`card:${cardId}`, doc => {
            doc.card.worldbookIds = (doc.card.worldbookIds ?? []).filter(one => one !== entry.id)
          }, { follows: true })
          cards.push(summary.name)
        }
        return { cards }
      },
      /** What a record's deletion put in the bin, back in its place (undo). → the id it has now. */
      async bring(record, n) {
        const item = record.items[n]
        const { type, id: own } = keyParts(item.key)
        const doc = type === 'persona' || type === 'style' ? (await beforeOf(record))[item.key]?.doc
          : await readBinned(record, item, type, own)
        if (!doc) throw expired()
        // Its id is another's by now (the same card synced back, say): beside it, as one of its own.
        const taken = Boolean((await entryOf(item.key)).next)
        const target = taken ? newId() : own
        const entry = await entryOf(`${type}:${target}`)
        Object.assign(entry, { made: true, edits: [], from: { record, n, own }, next: { ...doc, ...(doc.id ? { id: target } : {}) }, order: item.order })
        entry.brought = entry.next
        return { key: `${type}:${target}`, copy: taken }
      },
    }
    return op
  }

  const without = (record, drop) => Object.fromEntries(Object.entries(record).filter(([key, value]) => !drop(key, value)))
  /** Picks without a deleted thing. */
  const lettingGo = (type, id, order = []) => picks => ({
    ...picks,
    ...(type === 'card' ? {
      cardPresets: without(picks.cardPresets, key => key === id), personaCards: without(picks.personaCards, key => key === id),
      styleCards: without(picks.styleCards, key => key === id), regexCards: picks.regexCards.filter(one => !one.endsWith(`/${id}`)),
    } : {}),
    ...(type === 'book' ? { globalBookIds: picks.globalBookIds.filter(one => one !== id) } : {}),
    ...(type === 'preset' ? { presetId: picks.presetId === id ? '' : picks.presetId, cardPresets: without(picks.cardPresets, (_, value) => value === id) } : {}),
    // The default gone, the next one is it.
    ...(type === 'persona' || type === 'style' ? {
      [`${type}Cards`]: without(picks[`${type}Cards`], (_, value) => value === id),
      ...(picks[`${type}Default`] === id ? { [`${type}Default`]: order.find(one => one !== id) ?? '' } : {}),
    } : {}),
  })

  /** Every lock of the plan's things, in one order, then `fn`. */
  const withItems = (keys, fn) => [...keys].sort().reduceRight((inner, key) => () => store.withItem(key, inner), fn)()

  /** The plan as a record, then as writes. → the record, or null when nothing comes out different. */
  function commit(id, meta, plan) {
    // Read only, or edits that changed nothing: not looked at again.
    const entries = [...plan.values()].filter(entry => entry.was !== entry.next || entry.edits.length || entry.made)
    if (!entries.length) return null
    return withItems(entries.map(entry => entry.key), async () => {
      for (const entry of entries) {
        if (await signOf(entry.key, entry) === entry.sign) continue
        // Saved by the player since it was read: the change is made on what is there now.
        if (entry.next && !entry.made) {
          await again(entry)
          continue
        }
        entry.was = await kinds[entry.type].read(entry.id, entry)
        if (entry.made && entry.was) throw refuse(409, 'taken', msg`已经有同一个编号的了`)
      }
      return write(id, meta, entries)
    })
  }

  /** What each entry of a plan is, as an item of the record; those that come to nothing left out. */
  async function describe(id, entries, values) {
    const items = []
    for (const entry of entries) {
      const { key, type, was, raw } = entry
      const kind = kinds[type]
      if ('avatar.png' in entry.pictures && was) entry.next = { ...entry.next, card: { ...entry.next.card, hasAvatar: Boolean(entry.pictures['avatar.png']) } }
      const { next } = entry
      if (!was && !next) continue
      const item = { key, op: was ? (next ? 'edit' : 'delete') : 'create', label: String(kind.label(next ?? was) ?? '').slice(0, 200), ...(raw ? { raw: true } : {}) }
      if (item.op === 'delete') {
        Object.assign(item, entry.notes)
        if (kind.main) {
          const { files = [], owner = '', storage = '' } = beside(key) ?? {}
          item.moved = []
          for (const file of [...kind.files(entry.id), ...files]) if (await exists(file)) item.moved.push(relOf(file))
          item.bytes = (await Promise.all(item.moved.map(rel => sizeOf(at(rel))))).reduce((sum, n) => sum + n, 0)
          // Listed whether it is there or not: a frame may be saving to it now.
          if (owner) {
            item.owner = owner
            item.storage = relOf(storage)
            item.bytes += await sizeOf(storage)
          }
          if (type === 'card' && was.card.hasAvatar) item.picture = true
        } else {
          values[key] = { doc: was }
          item.order = entry.order
        }
      } else if (item.op === 'create') {
        item.fp = partHash(next)
        // Out of the bin: of which record, and what it was there (finish).
        if (entry.from) item.from = [entry.from.record.id, entry.from.record.items[entry.from.n].key]
      }
      else {
        const pictures = await picturesOf(entry)
        const change = changeOf(was, next, kind.parts)
        if (!change && !Object.keys(pictures).length) continue
        const { before: old = {}, ...rest } = change ?? { parts: {}, orders: {}, whole: [] }
        values[key] = old
        Object.assign(item, rest, { fp: partHash(next), fpWas: partHash(was), ...(entry.meant ? {} : { follows: true }), ...(Object.keys(pictures).length ? { pictures } : {}) })
      }
      entry.item = item
      items.push(item)
    }
    return items
  }

  /** The pictures an edit replaces: { name: [mark before, mark after] }; the card's text in a PNG is not the picture. */
  async function picturesOf(entry) {
    const out = {}
    for (const [name, buffer] of Object.entries(entry.pictures)) {
      if (!PICTURES[name]) throw refuse(400, 'invalid', msg`不认识的图片：${name}`)
      const old = await bytesOf(pictureAt(name, entry.id))
      const marks = [pictureMark(old), pictureMark(buffer)]
      if (marks[0] === marks[1]) delete entry.pictures[name]
      else out[name] = marks
    }
    return out
  }

  /**
   * The last record of the same one's, when this is it going on: the same things edited again, each still as that
   * record left it. Then the two are one, from before the first to after this. → { record, items, values } or null.
   */
  async function goesOn(meta, entries, items) {
    if (!items.every(item => item.op === 'edit') || meta.by.kind === 'undo') return null
    const mine = [...records.values()].filter(record => !record.undone && sameBy(record.by, meta.by)).sort(newestFirst)
    const record = mine.find(one => one.items.some(item => items.some(({ key }) => key === item.key)))
    if (!record || record.doing || now() - Date.parse(record.at) > JOIN_MS || record.items.length !== items.length) return null
    const kept = await beforeOf(record).catch(() => null)
    if (!kept) return null
    const out = []
    const values = {}
    for (const item of items) {
      const old = record.items.find(one => one.key === item.key)
      if (!old) return null
      const entry = entries.find(one => one.key === item.key)
      if (old.op === 'create') {
        // Made with its `raw` and edited without, or the other way round: each compared as it was read. Taken back it goes
        // whole, so a picture changed since is in it too.
        const beside = old.raw && !item.raw ? { raw: await cardRaw(store, entry.was.card) } : {}
        if (partHash(old.raw ? { ...entry.was, ...beside } : item.raw ? { card: entry.was.card } : entry.was) !== old.fp) return null
        out.push({ ...old, label: item.label, ...(item.raw ? { raw: true } : {}), fp: partHash({ ...entry.next, ...beside }) })
        continue
      }
      if (old.op !== 'edit' || old.pictures || item.pictures || Boolean(old.raw) !== Boolean(item.raw)) return null
      // As it left it, or, its last write cut off by the app closing, as the one before that did.
      const left = old.fp === item.fpWas ? old : old.prior?.fp === item.fpWas ? { ...old, ...old.prior } : null
      if (!left) return null
      const parts = kinds[entry.type].parts
      const first = takeBack(entry.was, { ...left, before: kept[item.key] ?? {} }, parts).doc
      const { before: was = {}, ...rest } = changeOf(first, entry.next, parts) ?? { parts: {}, orders: {}, whole: [] }
      const prior = { parts: left.parts, orders: left.orders, whole: left.whole, fp: left.fp }
      out.push({ key: item.key, op: 'edit', label: item.label, ...(item.raw ? { raw: true } : {}), ...rest, fp: item.fp, fpWas: old.fpWas, prior })
      values[item.key] = { ...kept[item.key], ...was }
    }
    return { record, items: out, values }
  }

  async function write(id, meta, entries) {
    const values = {}
    const items = await describe(id, entries, values)
    if (!items.length) return null
    const joined = await goesOn(meta, entries, items)
    const doing = !joined && (items.length > 1 || items[0].op !== 'edit')
    const record = joined
      ? { ...joined.record, at: nextTime(), items: joined.items, chats: [...new Set([...joined.record.chats ?? [], ...meta.chats])].slice(-10) }
      : { v: 1, id, at: nextTime(), by: meta.by, what: String(meta.what ?? '').slice(0, 80), chats: meta.chats, ...(meta.undoes?.length ? { undoes: meta.undoes } : {}), ...(meta.narrow ? { narrow: true } : {}), items, ...(doing ? { doing: true } : {}) }
    const old = joined?.record ?? null
    await mkdir(dirOf(record.id), { recursive: true })
    const done = []
    const marked = new Map()
    try {
      if (doing) await writeFile(doingFile(record.id), '')
      // The pictures and the old parts first: change.json is what makes it a record.
      let bytes = 0
      for (const { key, id: own, item } of entries) {
        for (const name of Object.keys(item?.pictures ?? {})) {
          const buffer = await bytesOf(pictureAt(name, own))
          if (!buffer) continue
          bytes += buffer.length
          await writeWhole(replaced(record.id, key, name), buffer)
        }
      }
      const kept = joined?.values ?? values
      if (Object.keys(kept).length) await writeJson(beforeFile(record.id), kept, { compact: true })
      record.bytes = bytes + items.reduce((sum, item) => sum + (item.bytes ?? 0), 0) + JSON.stringify(kept).length + JSON.stringify(record.items).length
      await save(record)
      await step('recorded')
      // What goes, first; then what comes; then what points at either.
      const rank = ({ item, type }) => (item.op === 'delete' ? 0 : item.op === 'create' ? 1 : type === 'picks' ? 3 : 2)
      for (const entry of entries.filter(one => one.item).sort((a, b) => rank(a) - rank(b))) {
        done.push(entry)
        await perform(record, entry)
        await step(`${entry.item.op} ${entry.key}`)
      }
      // The settings and lists keep a pick as they clean it (one of a card that is gone is dropped): recorded as kept.
      const picks = !joined && entries.find(entry => entry.type === 'picks' && entry.item)
      const stored = picks && await kinds.picks.read()
      if (picks && partHash(stored) !== picks.item.fp) {
        const { before: was = {}, ...rest } = changeOf(picks.was, stored, 'picks') ?? { parts: {}, orders: {}, whole: [] }
        Object.assign(picks.item, rest, { fp: partHash(stored) })
        await writeJson(beforeFile(record.id), { ...values, picks: { ...values.picks, ...was } }, { compact: true })
        await save(record)
      }
      // Before this counts as finished: a thing back in its place is never still in the bin too.
      if (meta.undoes?.length) await mark(meta.undoes, { at: record.at, by: record.id }, { marked, narrow: meta.narrow })
      await step('marked')
      if (doing) {
        delete record.doing
        await save(record)
        await rm(doingFile(record.id), { force: true }).catch(() => {})
      }
    } catch (error) {
      for (const one of marked.values()) await save(one).catch(() => {})
      await putBack(record, done, old, entries.find(entry => entry.type === 'picks' && entry.item))
      throw error
    }
    for (const entry of done) await tell(entry, record.at)
    return record
  }

  /** Other parts of the app told. Nothing they throw undoes a change already made. */
  async function tell({ key, type, id, item, was, next, hadRaw = null }, at) {
    const deleted = item.op === 'delete'
    const raw = type === 'card' && next && canonical(next.raw ?? null) !== canonical(was?.raw ?? hadRaw) ? next.raw ?? null : undefined
    if (type === 'card' && deleted) await rm(store.avatarThumbPath(id), { force: true }).catch(() => {})
    try {
      await after(key, { deleted, raw, at })
    } catch {}
    if (type === 'card' && item.op !== 'edit') store.notify({ kind: 'card', id, ...(deleted ? { deleted: true } : {}) })
  }

  async function perform(record, entry) {
    const { key, type, id, item, next, was } = entry
    const kind = kinds[type]
    if (item.op === 'delete') return kind.main ? putInBin(record, item, type, id) : kind.drop(id)
    if (entry.from && kind.main) {
      await takeFromBin(entry)
      if (canonical(next) === canonical(entry.brought) && id === entry.from.own) return
    }
    await kind.write(id, next, { order: entry.order, pictures: entry.pictures, was: was ?? (entry.hadRaw ? { raw: entry.hadRaw } : null) })
    entry.written = key
  }

  /**
   * A write that failed part-way: what was done of it undone, and its record gone, or as it was (`old`). `picks`: its
   * change of those, put back last whether it was reached or not: a list lets go of the picks of what is not in it.
   */
  async function putBack(record, done, old, picks) {
    let clean = true
    for (const entry of [...done.filter(one => one !== picks).reverse(), ...(picks && done.length ? [picks] : [])]) {
      const { type, id, item, was } = entry
      const kind = kinds[type]
      try {
        if (item.op === 'edit') {
          if (!item.pictures && partHash(await kind.read(id, entry)) === item.fpWas) continue
          const pictures = {}
          for (const name of Object.keys(item.pictures ?? {})) pictures[name] = await bytesOf(replaced(record.id, entry.key, name))
          await kind.write(id, was, { pictures, was: entry.next })
        } else if (item.op === 'delete') {
          if (kind.main) await bringFiles(record, item, type, id, id)
          else await kind.write(id, was, { order: item.order })
        } else if (entry.from && kind.main) await returnToBin(entry)
        else if (!kind.main) await kind.drop(id)
        else for (const file of kind.files(id)) await rm(file, { recursive: true, force: true })
      } catch {
        clean = false
      }
    }
    // Something could not be put back: the record stays, so the player can take it back once whatever was in the way is gone.
    if (old) await save(old).catch(() => {})
    else if (clean) await erase(record.id).catch(() => {})
  }

  // ─── The bin's files ─────────────────────────────────────────────────

  const firstOf = type => (type === 'card' ? 'card.json' : '')
  /** The files of a deleted thing into its record, the thing itself first; what went with it after, as far as it goes. */
  async function putInBin(record, item, type, id) {
    const kind = kinds[type]
    const own = new Set(kind.files(id).map(relOf))
    const main = kind.main(id)
    const move = rel => moveTo(at(rel), binned(record.id, rel), own.has(rel) ? firstOf(type) : '')
    const [first, ...rest] = item.moved.filter(rel => own.has(rel))
    // No write to it meanwhile (多端同步): a card written then would come back without its pictures.
    if (first) await lockFile(main, () => move(first))
    await step('moved')
    for (const rel of rest) await move(rel)
    // Left where it is when it cannot be moved: it is found there when the thing comes back.
    for (const rel of item.moved.filter(one => !own.has(one))) await move(rel).catch(() => {})
    if (item.owner) await frames.putAway(item.owner, () => move(item.storage)).catch(() => {})
  }

  async function readBinned(record, item, type, own) {
    const json = async rel => JSON.parse(await readFile(binned(record.id, rel), 'utf8'))
    try {
      const main = await json(relOf(kinds[type].main(own)))
      if (type === 'card') return { card: main }
      if (type !== 'preset') return main
      const scripts = await json(`preset-scripts/${own}.json`).catch(error => {
        if (error.code !== 'ENOENT') throw error
        return null
      })
      return { preset: main, scripts: Array.isArray(scripts?.scripts) ? scripts.scripts : [] }
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }

  /** A card's own file (cards.mjs cardRaw) while it is in the bin. */
  async function binnedRaw({ record, own }) {
    const [source, avatar] = await Promise.all([store.sourcePath(own), store.avatarPath(own)].map(file => bytesOf(binned(record.id, relOf(file)))))
    return rawOfPicture(avatar) ?? (source ? JSON.parse(source) : null)
  }

  /** The files of `item` out of `record`, to where they were, or (`target`) under another id; the thing itself last. */
  async function bringFiles(record, item, type, own, target) {
    const kind = kinds[type]
    const mains = kind.files(own).map(relOf)
    if (target === own) {
      for (const rel of item.moved.filter(one => !mains.includes(one))) await overwrite(binned(record.id, rel), at(rel))
      // One there already: 多端同步 brought it while the thing was in the bin, written to since on the other device.
      if (item.owner) await frames.bringBack(item.owner, async () => (await exists(at(item.storage))) || overwrite(binned(record.id, item.storage), at(item.storage)))
    }
    const to = kind.files(target)
    for (let i = mains.length - 1; i >= 0; i--) {
      const from = binned(record.id, mains[i])
      if (i > 0 || type !== 'card') await overwrite(from, to[i])
      else await intoFolder(from, to[i], 'card.json')
    }
  }
  async function overwrite(from, to) {
    if (!(await exists(from))) return
    if ((await lstat(from)).isDirectory()) return intoFolder(from, to)
    await moveTo(from, to)
  }
  /** A folder moved to where one may stand already (what could not be deleted of it then): file by file, `last` last. */
  async function intoFolder(from, to, last = '') {
    if (!(await exists(from))) return
    if (!(await exists(to))) return moveTo(from, to)
    const names = (await readdir(from)).sort((a, b) => (a === last) - (b === last))
    for (const name of names) await overwrite(path.join(from, name), path.join(to, name))
    await rm(from, { recursive: true, force: true }).catch(() => {})
  }
  const takeFromBin = ({ from, type, id }) => bringFiles(from.record, from.record.items[from.n], type, from.own, id)
  async function returnToBin({ from, type, id }) {
    const item = from.record.items[from.n]
    const mains = kinds[type].files(from.own).map(relOf)
    for (const [i, file] of kinds[type].files(id).entries()) await moveTo(file, binned(from.record.id, mains[i]), i === 0 ? firstOf(type) : '')
    if (id !== from.own) return
    for (const rel of item.moved.filter(one => !mains.includes(one))) await moveTo(at(rel), binned(from.record.id, rel)).catch(() => {})
    if (item.owner) await frames.putAway(item.owner, () => moveTo(at(item.storage), binned(from.record.id, item.storage))).catch(() => {})
  }

  // ─── Taking back ─────────────────────────────────────────────────────

  const beforeOf = async record => JSON.parse(await readFile(beforeFile(record.id), 'utf8').catch(error => {
    if (error.code === 'ENOENT') return '{}'
    throw error
  }))

  /** Whether a part of a card or of the picks (its key, and its value before) mounts or picks `thing` ({ type, id }), or is a card's own pick. */
  function picksIt(key, value, { type, id }) {
    const [field, name = '', last = ''] = JSON.parse(key).map(segment => segment.slice(2))
    if (field === 'card') return type === 'book' && name === 'worldbookIds' && (last === id || (Array.isArray(value) && value.includes(id)))
    if (type === 'card') return (['cardPresets', 'personaCards', 'styleCards'].includes(field) && name === id) || (field === 'regexCards' && name.endsWith(`/${id}`))
    if (type === 'book') return field === 'globalBookIds' && name === id
    return (type === 'preset' ? ['presetId', 'cardPresets'] : [`${type}Default`, `${type}Cards`]).includes(field) && value === id
  }
  /** An edit (an item of a record, `before` its old values) as two: what mounts or picks one of `things`, and the rest; null for none. */
  function apart(item, before = {}, things) {
    const { pictures, raw: _raw, ...edit } = item
    if (!/^(card:|picks$)/.test(item.key)) return { tied: null, rest: item }
    const about = Object.keys(item.parts).filter(key => things.some(thing => picksIt(key, before[key], thing)))
    if (!about.length) return { tied: null, rest: item }
    const holderOf = key => JSON.stringify([...JSON.parse(key).slice(0, -1), '#'])
    const of = keys => ({ parts: Object.fromEntries(keys.map(key => [key, item.parts[key]])) })
    const others = Object.keys(item.parts).filter(key => !about.includes(key))
    const [holders, otherHolders] = [about, others].map(keys => new Set(keys.map(holderOf)))
    const orders = keep => ({ orders: Object.fromEntries(Object.entries(item.orders).filter(([key]) => keep(key))) })
    const rest = { ...item, ...of(others), ...orders(key => !holders.has(key) || otherHolders.has(key)) }
    return { tied: { ...edit, ...of(about), ...orders(key => holders.has(key)) }, rest: others.length || pictures || Object.keys(rest.orders).length ? rest : null }
  }
  const deletedIn = record => record.items.filter(item => item.op === 'delete').map(item => keyParts(item.key))
  /**
   * A record once `things` of what it deleted are back from the bin (`time`), and nothing else of it: null when there was
   * nothing else. `back` keeps what came back and the edits that went with it, for catchUp.
   */
  async function restOf(record, things, time) {
    const values = await beforeOf(record)
    const items = []
    const back = []
    for (const item of record.items) {
      if (item.op === 'delete') (things.some(({ type, id }) => item.key === `${type}:${id}`) ? back : items).push(item)
      else if (item.op === 'edit') {
        const { tied, rest } = apart(item, values[item.key], things)
        if (tied) back.push(tied)
        if (rest) items.push(rest)
      } else items.push(item)
    }
    if (!items.length) return null
    return { ...record, items, bytes: (record.bytes ?? 0) - back.reduce((sum, item) => sum + (item.bytes ?? 0), 0), back: [...(record.back ?? []), { at: time, items: back }] }
  }
  /** When things a record deleted came back from the bin, and which: [{ at, items }]. */
  const returnsOf = record => [...(record.back ?? []), ...(record.undone ? [{ at: record.undone.at, items: record.items }] : [])]

  /**
   * What `record` did, undone in the plan `op`: newest item first. `pick` as takeBack's. `narrow`: only what it deleted
   * comes back, with what mounted and picked that; the rest of the record stays done (restOf). → { conflicts, left,
   * restored }: parts changed again since (both texts), those left as they are now, things back from the bin.
   */
  async function reverse(op, record, pick, narrow = false) {
    const conflicts = []
    const left = []
    const restored = []
    const backs = []
    // All it changed is deleted now: it can be taken back once that is out of the bin, so it is not said to be undone.
    if (record.items.every(item => item.op === 'edit')) {
      const docs = await Promise.all(record.items.map(item => op.read(item.key, { raw: item.raw === true })))
      if (docs.every(doc => !doc)) throw refuse(409, 'gone', msg`「${record.items[0].label}」已经删掉了。它在回收站里的话，先还原，再撤销这次改动`)
    }
    const values = record.items.some(item => item.op === 'edit') ? await beforeOf(record) : {}
    // With something coming back: what picked it follows only where nothing else was picked since, and is not asked about.
    const bin = record.items.some(item => item.op === 'delete')
    let copied = false
    const things = deletedIn(record)
    const undoing = narrow ? record.items.map(item => (item.op !== 'edit' ? item : apart(item, values[item.key], things).tied)) : record.items
    // What is made anew goes last, a card before the lorebook on it: taking one away changes what mounts it and picks it.
    const rank = ({ op: did, key }) => (did === 'delete' ? 0 : did === 'edit' ? 1 : key.startsWith('card:') ? 2 : 3)
    for (const [n, item] of [...undoing.entries()].filter(([, one]) => one && !(narrow && one.op === 'create')).sort((a, b) => rank(a[1]) - rank(b[1]) || b[0] - a[0])) {
      const { type } = keyParts(item.key)
      const leave = (part, why, more = {}) => left.push({ key: item.key, label: item.label, part, why, ...more })
      if (item.op === 'delete') {
        const back = await op.bring(record, n)
        copied = copied || back.copy
        if (['card', 'persona', 'style'].includes(type) && !back.copy) backs.push(back.key)
        restored.push({ key: back.key, label: item.label, ...(back.copy ? { copy: true } : {}) })
        continue
      }
      // The id now names another: what pointed at the old one points at that already, or was changed since.
      const follows = narrow || (bin && item.follows === true)
      if (follows && copied) continue
      const doc = await op.read(item.key, { raw: item.raw === true })
      if (item.op === 'create') {
        if (!doc) continue
        // A card made without its `raw`, read with it by a later edit in this plan: compared as it was made.
        if (partHash(type === 'card' && !item.raw ? { card: doc.card } : doc) !== item.fp && pick !== 'before') {
          if (pick === 'ask') conflicts.push({ key: item.key, label: item.label, whole: true, part: '', now: null, before: null })
          else leave('', 'changed')
        } else await op.remove(item.key)
        continue
      }
      if (!doc) {
        if (!follows) leave('', 'gone')
        continue
      }
      const seen = { conflicts: [], lost: [] }
      const undone = now => {
        // Its last write was cut off: what stands is what the one before it left.
        const change = { ...item, ...(item.prior && partHash(now) === item.prior.fp ? item.prior : {}), before: values[item.key] ?? {} }
        const result = takeBack(now, change, kinds[type].parts, { pick: pick === 'before' ? 'before' : 'mine' })
        Object.assign(seen, { conflicts: result.conflicts, lost: result.lost })
        // On a document saved since this was looked at: not decided for the player.
        if (pick === 'ask' && !follows && result.conflicts.length) throw changedSince(clashes(item, type, result.conflicts, now))
        return result.doc
      }
      const probe = await Promise.resolve().then(() => undone(structuredClone(doc))).catch(error => {
        if (!error.conflicts) throw error
        conflicts.push(...error.conflicts)
      })
      const { pictures, clash } = await pictureBack(op, record, item, pick)
      if (clash.length && pick === 'ask' && !follows) conflicts.push(...clash)
      if (probe) await op.edit(item.key, undone, { raw: item.raw === true, pictures, follows: narrow || item.follows === true })
      if (follows) continue
      if (pick === 'mine') {
        for (const { key, now, before: was } of seen.conflicts) leave(partName(type, key, now ?? was), 'changed')
        for (const one of clash) leave(one.part, 'changed')
      }
      for (const key of seen.lost) leave(partName(type, key, values[item.key]?.[key]), 'gone')
    }
    for (const key of backs) await catchUp(op, record, key)
    return { conflicts, left, restored }
  }

  /**
   * A card back from the bin: what mounted or picked for it came back while it was in there, and had no card to go to, goes
   * to it now. A persona or style back: the cards that came back while it was in there, and had picked it, have it again
   * (their lists keep no pick of what is not in them).
   */
  async function catchUp(op, record, key) {
    const own = keyParts(key)
    for (const other of [...records.values()].filter(one => one.at < record.at).sort(newestFirst)) {
      for (const { items } of returnsOf(other).filter(one => one.at > record.at)) {
        const things = []
        for (const item of items) if (item.op === 'delete' && (own.type === 'card' || item.key.startsWith('card:')) && await op.read(item.key)) things.push(keyParts(item.key))
        if (!things.length) continue
        const values = await beforeOf(other)
        for (const item of items.filter(one => one.op === 'edit' && (one.key === key || one.key === 'picks'))) {
          let { tied } = apart(item, values[item.key], things)
          if (tied && item.key === 'picks') tied = apart(tied, values.picks, [own]).tied
          if (tied) await op.edit(item.key, now => takeBack(now, { ...tied, before: values[item.key] }, kinds[keyParts(item.key).type].parts).doc, { follows: true })
        }
      }
    }
  }

  /** Parts changed twice, for the player to read: `doc` says what the ids of an order are called. */
  function clashes(item, type, list, doc) {
    const names = new Map()
    const note = value => {
      if (Array.isArray(value)) for (const one of value) if (one && typeof one === 'object') for (const id of [one.id, one.uid]) if (id !== undefined) names.set(String(id), nameOf(one))
      if (value && typeof value === 'object') for (const one of Object.values(value)) note(one)
    }
    if (list.some(({ key }) => key.endsWith('"#"]'))) note(doc)
    const lines = value => (Array.isArray(value) && value.every(one => typeof one === 'string') ? value.map(id => names.get(id) || id).join('\n') : value)
    return list.map(({ key, now, before: was }) => ({ key: item.key, label: item.label, part: partName(type, key, now ?? was), ...bothTexts(lines(now), lines(was)) }))
  }
  const changedSince = conflicts => refuse(409, 'changed', msg`有 ${conflicts.length} 处后来又改过，要先选留哪一边`, { conflicts })

  async function pictureBack(op, record, item, pick) {
    const pictures = {}
    const clash = []
    for (const [name, [was, left]] of Object.entries(item.pictures ?? {})) {
      const is = pictureMark(await op.picture(item.key, name))
      if (is === was) continue
      if (is !== left) {
        clash.push({ key: item.key, label: item.label, part: partName('card', name), whole: true, now: null, before: null })
        if (pick !== 'before') continue
      }
      pictures[name] = was === null ? null : await readFile(replaced(record.id, item.key, name))
    }
    return { pictures, clash }
  }

  /**
   * Records said to be undone. What one of them had undone itself is done again, but a deletion: its files went into
   * the new record. `marked` is told each record as it was. `narrow`: with what else it did still done (reverse), a record
   * goes on as that, and what it undid stays undone.
   */
  async function mark(ids, undone, { marked = new Map(), narrow = false } = {}) {
    const change = async (record, next) => {
      if (!marked.has(record.id)) marked.set(record.id, record)
      await save({ ...record, undone: next })
    }
    for (const id of ids) {
      const record = records.get(id)
      if (!record) continue
      const rest = narrow ? await restOf(record, deletedIn(record), undone.at) : null
      if (rest) {
        if (!marked.has(id)) marked.set(id, record)
        await save(rest)
        continue
      }
      await change(record, undone)
      for (const one of record.undoes ?? []) {
        const first = records.get(one)
        if (first?.undone?.by === id && !first.items.some(item => item.op === 'delete')) await change(first, null)
      }
    }
  }

  async function reversing(by, list, pick, { what = 'undo', narrow = false } = {}) {
    const out = { conflicts: [], left: [], restored: [] }
    const undoes = []
    const failed = []
    const result = await runNow({ by: { kind: 'undo', id: by.id, name: by.name }, what, chats: [...new Set(list.flatMap(record => record.chats ?? []))].slice(-10) }, async op => {
      for (const record of list) {
        try {
          const one = await reverse(op, record, pick, narrow)
          for (const name of Object.keys(out)) out[name].push(...one[name])
          undoes.push(record.id)
        } catch (error) {
          // One of many that cannot be taken back (its files gone) does not stop the rest.
          if (list.length === 1) throw error
          failed.push(...record.items.filter(item => item.label).map(item => ({ key: item.key, label: item.label, part: '', why: 'failed' })))
        }
      }
      if (out.conflicts.length) throw changedSince(out.conflicts)
      Object.assign(op, { undoes, narrow })
    })
    // Nothing had to change for it: it is undone all the same.
    if (!result.changeId) await mark(undoes, { at: new Date(now()).toISOString(), by: null }, { narrow })
    return { changeId: result.changeId, change: result.change, undone: undoes.length, restored: out.restored, left: [...out.left, ...failed] }
  }

  const known = async id => (await all()).get(String(id)) ?? (() => { throw expired() })()

  /**
   * One record taken back. `conflicts`: what a part changed again since gets: 'ask' (nothing is written: 409, `changed`,
   * the error's `conflicts` [{ key, label, part, now, before }]), 'mine' (it stays, the rest is taken back), 'before'
   * (everything as it was). → { changeId, restored: [{ key, label, copy? }], left: [{ key, label, part, why }] }
   */
  function undo(id, { conflicts = 'ask' } = {}) {
    if (!['ask', 'mine', 'before'].includes(conflicts)) return Promise.reject(refuse(400, 'invalid', msg`conflicts 只能是 'ask'、'mine' 或 'before'`))
    return store.withChanges(async () => {
      const record = await known(id)
      if (record.undone) throw refuse(409, 'gone', msg`这一条已经撤销过了`)
      return reversing(record.by, [record], conflicts)
    })
  }

  /** Everything one source did, newest first; what the player changed since stays, and is in `left`. */
  function undoAll(by) {
    return store.withChanges(async () => {
      const who = cleanBy(by)
      const mine = [...(await all()).values()].filter(record => !record.undone && sameBy(record.by, who)).sort(newestFirst)
      if (!mine.length) return { changeId: null, change: null, undone: 0, restored: [], left: [] }
      return reversing(mine[0].by, mine, 'mine')
    })
  }

  /** The records, newest first: `by` ({ kind, id? }) one source's. */
  async function list({ by = null, limit = 100 } = {}) {
    const wanted = by && cleanBy(by)
    return [...(await all()).values()]
      .filter(record => !wanted || (record.by.kind === wanted.kind && (!wanted.id || record.by.id === wanted.id)))
      .sort(newestFirst).slice(0, Math.max(1, Math.min(2000, Number(limit) || 100))).map(headOf)
  }

  /** One record as list() has it, or null. */
  async function get(id) {
    const record = (await all()).get(String(id))
    return record ? headOf(record) : null
  }

  /** Kept with a record: what of its chats went over to something else with it ({ [chatId]: … }, http.mjs followChange), to go back too. */
  function note(id, followed) {
    return store.withChanges(async () => {
      const record = (await all()).get(String(id))
      if (!record) return
      const kept = { ...record.followed }
      for (const [chatId, { books, ...next }] of Object.entries(followed)) {
        // A record going on (goesOn): from before the first to after this. Gone elsewhere in between: from there.
        const was = kept[chatId] ?? {}
        const goesOn = (key, before) => key in was && canonical(was[key][1]) === canonical(before)
        const pairs = Object.fromEntries(Object.entries(next).map(([key, [before, now]]) => [key, [goesOn(key, before) ? was[key][0] : before, now]]))
        kept[chatId] = { ...was, ...pairs, ...(was.books || books ? { books: [...was.books ?? [], ...books ?? []] } : {}) }
      }
      await save({ ...record, followed: kept })
    })
  }
  /** The record in which `by` made this thing, or null. */
  async function madeBy(by, key) {
    const mine = [...(await all()).values()].filter(record => !record.undone && sameBy(record.by, cleanBy(by)) && record.items.some(item => item.key === key && item.op === 'create'))
    return mine.sort(newestFirst)[0]?.id ?? null
  }
  const noted = async id => (await all()).get(String(id))?.followed ?? {}

  /** The bin, newest first: [{ id, at, until, by, bytes, items: [{ key, label, picture?, workshop? }] }]. */
  async function trash() {
    return [...(await all()).values()].filter(inBin).sort(newestFirst).map(record => ({
      id: record.id, at: record.at, until: new Date(Date.parse(record.at) + KEEP_DAYS * DAY).toISOString(), by: record.by, bytes: record.bytes ?? 0,
      items: record.items.filter(item => item.op === 'delete').map(({ key, label, picture, workshop }) => ({ key, label, ...(picture ? { picture: true } : {}), ...(workshop ? { workshop: true } : {}) })),
    }))
  }
  /** Back from the bin, under its own id, with the cards that mounted it and what picked it. What else its record did stays (重做 is undo). */
  function restore(id) {
    return store.withChanges(async () => {
      const record = await known(id)
      if (!inBin(record)) throw expired()
      return reversing(record.by, [record], 'mine', { narrow: true })
    })
  }
  /**
   * Those of `keys` that are in the bin and not here, back in their places: a text snapshot (backup.mjs restoreText) is
   * about to write their words, and has no pictures. One that cannot be moved now stays in the bin.
   */
  function bringBack(keys) {
    return store.withChanges(async () => {
      const wanted = new Set(keys)
      for (const record of [...(await all()).values()].filter(inBin).sort(newestFirst)) {
        const gone = record.items.filter(item => item.op === 'delete').map(item => item.key)
        if (!gone.some(key => wanted.has(key))) continue
        // One of its id is here already: back, it would be a second one.
        const here = await Promise.all(gone.map(key => kinds[keyParts(key).type].read(keyParts(key).id)))
        if (!here.some(Boolean)) await reversing(record.by, [record], 'mine', { what: 'back', narrow: true }).catch(() => {})
      }
    })
  }
  /** A deleted card's picture, for the bin's list. */
  async function pictureFile(id) {
    const record = await known(id)
    const item = record.items.find(one => one.picture)
    if (!inBin(record) || !item) throw expired()
    return binned(record.id, relOf(store.avatarPath(keyParts(item.key).id)))
  }
  /** Out of the bin for good. */
  function purge(id) {
    return store.withChanges(async () => {
      const record = await known(id)
      if (!inBin(record)) throw expired()
      await erase(record.id)
      return { ok: true }
    })
  }

  // ─── Keeping ─────────────────────────────────────────────────────────

  let pruned = 0
  /** 30 days; of the changes (the bin apart) the newest 500 of each source, 200 MB in all. */
  function prune() {
    pruned = now()
    return store.withChanges(async () => {
      const each = new Map()
      let bytes = 0
      for (const record of [...(await all()).values()].sort(newestFirst)) {
        if (record.doing) continue
        const old = now() - Date.parse(record.at) > KEEP_DAYS * DAY
        if (inBin(record)) {
          if (old) await erase(record.id).catch(() => {})
          continue
        }
        // What was brought back from the bin is no longer in here.
        const size = (record.bytes ?? 0) - (record.undone ? record.items.reduce((sum, item) => sum + (item.bytes ?? 0), 0) : 0)
        const who = `${record.by.kind}:${record.by.id}`
        each.set(who, (each.get(who) ?? 0) + 1)
        bytes += size
        // One change alone past the size (a big picture) is still kept while it is the newest.
        if (old || each.get(who) > KEEP_EACH || (bytes > KEEP_BYTES && bytes > size)) await erase(record.id).catch(() => {})
      }
      // Begun and never a record: nothing had been moved into it yet.
      for (const id of (await readdir(dir).catch(() => [])).filter(name => ID.test(name) && !records.has(name))) {
        const info = await stat(dirOf(id)).catch(() => null)
        if (info && now() - info.mtimeMs > DAY && !(await exists(recordFile(id)))) await rm(dirOf(id), { recursive: true, force: true }).catch(() => {})
      }
    })
  }

  /** At the start, before anything is asked: what the app was in the middle of when it closed, finished or let go. */
  async function recover() {
    const names = await readdir(dir).catch(() => [])
    for (const name of names) if (name.startsWith('.gone-')) await rm(path.join(dir, name), { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
    const doing = names.filter(name => name.startsWith('.doing-')).map(name => name.slice('.doing-'.length))
    if (!doing.length) return
    await store.withChanges(async () => {
      await all()
      for (const id of doing) {
        const record = ID.test(id) ? records.get(id) : null
        // The marker, and no record: nothing was done yet.
        if (!record) {
          await rm(doingFile(id), { force: true }).catch(() => {})
          if (ID.test(id) && !(await exists(recordFile(id)))) await rm(dirOf(id), { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
          continue
        }
        if (record.doing) await finish(record)
        else await rm(doingFile(id), { force: true }).catch(() => {})
      }
    })
  }

  async function finish(record) {
    const items = []
    for (const item of record.items) {
      const { type, id } = keyParts(item.key)
      const kind = kinds[type]
      const live = await kind.read(id, item)
      if (item.op === 'delete') {
        const main = kind.main && relOf(kind.main(id))
        // Its file is here: it was being deleted, and is; the rest of it follows. Else it was never touched, and stays.
        if (kind.main ? !(await exists(binned(record.id, main))) || live : live) continue
        if (kind.main) {
          // What is left of it there was copied here already.
          for (const file of kind.files(id)) if (await exists(binned(record.id, relOf(file)))) await rm(file, { recursive: true, force: true, maxRetries: 3 }).catch(() => {})
          await putInBin(record, item, type, id)
        }
        await store.withItem('picks', async () => {
          const picks = await kinds.picks.read()
          await kinds.picks.write('', lettingGo(type, id, item.order)(picks))
        })
        if (type === 'book') await store.changeCards(cardSummary, card => (card.worldbookIds ?? []).includes(id), card => {
          if (!(card.worldbookIds ?? []).includes(id)) return false
          card.worldbookIds = card.worldbookIds.filter(one => one !== id)
        })
      } else if (item.op === 'create' ? !live : live && partHash(live) === item.fpWas) continue
      // Come back beside one of its id, and not yet named as its own.
      else if (item.op === 'create' && kind.main && (live.card ?? live.preset ?? live).id !== id) await kind.write(id, live)
      items.push(item)
    }
    const deleted = record.items.filter(item => item.op === 'delete' && items.includes(item))
    // The mounts and picks of a deletion that did happen are gone with it, whether this found them written or not.
    const kept = deleted.length ? record.items.filter(item => item.op === 'edit' || items.includes(item)) : items
    // Something back from the bin, but not yet marked so: what picked it follows, and it is out of the bin. What had not
    // come back yet stays in there, with the rest of its record.
    for (const id of record.undoes ?? []) {
      const first = records.get(id)
      if (!first || first.undone) continue
      const deletions = deletedIn(first)
      const things = deletions.filter(({ type, id: own }) => items.some(({ from }) => from?.[0] === id && from[1] === `${type}:${own}`))
      if (!things.length) continue
      const narrow = record.narrow || things.length < deletions.length
      const values = await beforeOf(first)
      for (const whole of first.items.filter(one => one.op === 'edit')) {
        const item = narrow ? apart(whole, values[whole.key], things).tied : whole
        if (!item) continue
        const { type, id: own } = keyParts(item.key)
        await store.withItem(item.key, async () => {
          const was = await kinds[type].read(own, item)
          if (!was) return
          // The pictures it replaced, where they are still the ones it left.
          const pictures = {}
          for (const [name, [old, left]] of Object.entries(item.pictures ?? {})) {
            if (pictureMark(await bytesOf(pictureAt(name, own))) === left) pictures[name] = old === null ? null : await readFile(replaced(id, item.key, name))
          }
          await kinds[type].write(own, takeBack(was, { ...item, before: values[item.key] ?? {} }, kinds[type].parts).doc, { pictures, was })
        })
        if (!kept.some(one => one.key === item.key)) kept.push(...record.items.filter(one => one.key === item.key))
      }
      await save((narrow && await restOf(first, things, record.at)) || { ...first, undone: { at: record.at, by: record.id } })
    }
    if (!kept.length) return erase(record.id)
    const { doing: _doing, ...rest } = record
    await save({ ...rest, items: kept })
    await rm(doingFile(record.id), { force: true }).catch(() => {})
  }

  return { run, list, get, note, noted, madeBy, undo, undoAll, trash, restore, bringBack, pictureFile, purge, prune, recover }
}
