// @ts-check
// 工坊的 mod (plans/19 第八节 3): what someone made for a card of the workshop, put over it and taken off again.
//
// A mod is a zip (.cicamod): mod.json, files.json (every file's size and SHA-256, as a 文件包 has), and the pictures it
// brings in the layout of a card pack (card-pack.mjs). It may add to the card, replace what the card has, and turn
// things of it off:
//   entries   世界书条目      { add: [SillyTavern entries], replace: [{ uid, title, entry }], off: [{ uid, title }] }
//   regex     正则           { add: [SillyTavern regex scripts], off: [{ id, name }] }
//   scripts   酒馆助手脚本    { add: [scripts], off: [{ id, name }] }
//   openings  开场           { add: [text] }
//   fields    几段文字        { description | personality | scenario | systemPrompt | postHistory | depthPrompt | firstMes: { append | replace } }
//   statusBar 状态栏         the card creator's layout, the whole of it
//   pack      图片和规则      a card pack's manifest, of the parts MOD_PARTS (with `styles`: a 画风包, plans/37)
//
// The card a mod is on is always the card as the workshop installed it, with every mod that is on put over it in
// order (index.mjs stack): its text from the file installed, its pictures from a copy kept of them before the first
// mod with pictures came (createLayers). Nothing is taken off by hand: a change rebuilds the stack.
import { cp, mkdir, readdir, readFile, rm, stat } from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import { zipEntries } from '../../web/shared/zip.js'
import { isDiskFile, zipSource } from './zip-source.mjs'
import { httpError, readJsonFile, writeJson } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { unpackedFileRefs, unpackedFileWords } from '../file-refs.mjs'
import { ITEM_ID } from './format.mjs'
import { checkCicapack } from './publish.mjs'
import { cleanTune } from '../../web/shared/sim/tune.js'

export const MOD_FORMAT = 'cicatavern-mod'
export const MOD_MANIFEST = 'mod.json'
const MAX_MANIFEST = 8 * 1024 * 1024
// The parts of a card pack a mod may bring: pictures, and the rules of the game with theirs.
export const MOD_PARTS = Object.freeze(['roster', 'sprites', 'scenes', 'cgs', 'stickers', 'rules', 'foes', 'skills'])
// Where each part lives in a card's folder (cards/<id>/), so the layers know what to keep a copy of.
const PART_PATHS = {
  roster: ['roster'],
  // 卡的画风 (plans/37): a 画风包 mod brings its styles with its 立绘 or CG.
  // closet.json: the 表情 and 动作 of the player's own and each outfit's faces (plans/85), their pictures among the 立绘's.
  sprites: ['sprites', 'sprites.json', 'closet.json', 'art-styles.json'],
  scenes: ['scenes', 'scenes.json'],
  cgs: ['cgs', 'cgs.json', 'art-styles.json'],
  stickers: ['stickers', 'stickers.json'],
  rules: ['game.json', 'foes', 'skills'],
  foes: ['game.json', 'foes'],
  skills: ['game.json', 'skills'],
}
// A roster member's own settings (card-pack.mjs ENTRY_SETTINGS): the player's, never taken back with a layer.
const ENTRY_SETTINGS = ['lora', 'loraTrigger', 'loraStrength', 'voice']
// The card's texts a mod may add to or replace, and where SillyTavern keeps each.
export const MOD_FIELDS = Object.freeze({
  description: 'description',
  personality: 'personality',
  scenario: 'scenario',
  systemPrompt: 'system_prompt',
  postHistory: 'post_history_instructions',
  firstMes: 'first_mes',
  depthPrompt: null, // extensions.depth_prompt.prompt
})
// What a mod may bring, at most (cleanMod; the 创作者工具包's spec states them: workshop/fields.mjs).
export const MOD_LIMITS = Object.freeze({ list: 2000, regex: 200, scripts: 100, openings: 50, field: 200_000 })
const MAX_LIST = MOD_LIMITS.list

const str = (value, max = 200) => (typeof value === 'string' ? value.slice(0, max) : '')
const record = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})
/** @param {unknown} value @param {number} [max] @returns {any[]} */
const objects = (value, max = MAX_LIST) => (Array.isArray(value) ? value.filter(one => one && typeof one === 'object' && !Array.isArray(one)).slice(0, max) : [])
const clone = value => JSON.parse(JSON.stringify(value))

/** Who a mod names, by id or by name (one is enough). */
const target = one => ({ id: str(one?.id ?? one?.uid, 80), name: str(one?.name ?? one?.title, 200) })

/**
 * mod.json → the mod the app uses, or throws in words. What it cannot read is left out, never guessed: an entry to
 * replace needs its uid, a field its name.
 */
export function cleanMod(json) {
  if (!json || typeof json !== 'object' || json.format !== MOD_FORMAT) throw httpError(400, msg`这个文件不是 CicaTavern 的 mod`)
  if (json.version !== 1) throw httpError(400, msg`这个 mod 的格式比这个应用新，先更新应用`)
  if (!ITEM_ID.test(str(json.for, 81))) throw httpError(400, msg`这个 mod 没写给哪张卡用`)
  const entries = record(json.entries)
  const regex = record(json.regex)
  const scripts = record(json.scripts)
  const fields = {}
  for (const [name, change] of Object.entries(record(json.fields))) {
    if (!Object.hasOwn(MOD_FIELDS, name)) continue
    const value = record(change)
    if (typeof value.replace === 'string') fields[name] = { replace: value.replace.slice(0, MOD_LIMITS.field) }
    else if (typeof value.append === 'string' && value.append.trim()) fields[name] = { append: value.append.slice(0, MOD_LIMITS.field) }
  }
  // 经营数值表 (web/shared/sim/tune.js): numbers only, laid over the card's own; what the rules do not know is left out.
  const simTune = cleanTune(record(record(json.sim).tune)).given
  const pack = record(json.pack)
  const parts = (Array.isArray(pack.parts) ? pack.parts : []).filter(part => MOD_PARTS.includes(part))
  return {
    for: json.for,
    // Optional, for a mod tried from its file (第三期 1): its own workshop id (the same mod installed from the workshop
    // later takes its place) and the card versions it is written for (said, not enforced, when tried).
    id: ITEM_ID.test(str(json.id, 81)) ? json.id : null,
    forVersion: str(json.forVersion, 40).trim(),
    entries: {
      add: objects(entries.add),
      replace: objects(entries.replace).filter(one => str(String(one.uid ?? ''), 80) && one.entry && typeof one.entry === 'object').map(one => ({ uid: String(one.uid).slice(0, 80), title: str(one.title), entry: one.entry })),
      off: objects(entries.off).filter(one => str(String(one.uid ?? ''), 80)).map(one => ({ uid: String(one.uid).slice(0, 80), title: str(one.title) })),
    },
    regex: { add: objects(regex.add, MOD_LIMITS.regex), off: objects(regex.off, MOD_LIMITS.regex).map(target).filter(one => one.id || one.name) },
    scripts: { add: objects(scripts.add, MOD_LIMITS.scripts), off: objects(scripts.off, MOD_LIMITS.scripts).map(target).filter(one => one.id || one.name) },
    openings: { add: (Array.isArray(record(json.openings).add) ? json.openings.add : []).filter(text => typeof text === 'string' && text.trim()).slice(0, MOD_LIMITS.openings) },
    fields,
    statusBar: json.statusBar && typeof json.statusBar === 'object' ? json.statusBar : null,
    ...(Object.keys(simTune).length ? { simTune } : {}),
    pack: parts.length ? { ...pack, parts } : null,
  }
}

/** What a mod changes, counted and named, for 详情 and the 审核 page. */
export function modSummary(mod) {
  // An entry named only by its uid: as #uid (the 审核 page and 详情 show which one).
  const title = one => one.title || one.name || `#${one.id || one.uid}`
  return {
    add: mod.entries.add.length,
    replace: mod.entries.replace.map(title).slice(0, 50),
    off: mod.entries.off.map(title).slice(0, 50),
    regex: mod.regex.add.length,
    regexOff: mod.regex.off.length,
    scripts: mod.scripts.add.length,
    scriptsOff: mod.scripts.off.length,
    openings: mod.openings.add.length,
    fields: Object.keys(mod.fields),
    statusBar: Boolean(mod.statusBar),
    simTune: Object.keys(mod.simTune ?? {}),
    parts: mod.pack?.parts ?? [],
  }
}

/**
 * A mod as a card would carry its code, for scanCard (scan.mjs): its scripts, HTML openings and regex, and the world
 * book entries it adds or puts in (a @frame-ui one is 卡片界面代码, run as the card's).
 */
export function modAsCard(mod) {
  return {
    data: {
      first_mes: mod.fields.firstMes?.replace ?? mod.fields.firstMes?.append ?? '',
      alternate_greetings: mod.openings.add,
      character_book: { entries: [...mod.entries.add, ...mod.entries.replace.map(one => one.entry)] },
      extensions: {
        regex_scripts: mod.regex.add,
        tavern_helper: { scripts: mod.scripts.add },
      },
    },
  }
}

// ─── reading a .cicamod ───────────────────────────────────────────────────

/**
 * A .cicamod's bytes, or the downloaded file on disk (read entry by entry, never whole: zip-source.mjs) → { mod,
 * file(name, max) → Buffer | null, close() }. Every file is checked against files.json first (as a 文件包 is), then
 * mod.json read. close() lets go of the file when what it brought has been put on the card.
 * @param {any} input
 * @param {{ max?: number }} [options] - `max`: the most it may weigh where it comes from (format.mjs maxFileOf).
 */
export async function readModFile(input, { max } = {}) {
  const data = isDiskFile(input) ? input : Buffer.from(input)
  await checkCicapack(data, max)
  const zip = await zipSource(data)
  const byName = new Map(zip.entries.map(entry => [entry.name, entry]))
  const file = async (name, most) => {
    const entry = byName.get(name)
    if (!entry || entry.encrypted || entry.size > most) return null
    try {
      return await zip.read(entry, most)
    } catch {
      return null
    }
  }
  try {
    const text = await file(MOD_MANIFEST, MAX_MANIFEST)
    let json = null
    try {
      json = text ? JSON.parse(text.toString('utf8').replace(/^﻿/, '')) : null
    } catch {
      json = null
    }
    // Zipped by hand from the kit's folder, never packed: what it adds is still "@file …" (file-refs.mjs).
    const refs = unpackedFileRefs(json)
    if (refs.length) throw new Error(unpackedFileWords(refs, '.cicamod'))
    return { mod: cleanMod(json), file, close: () => zip.close() }
  } catch (error) {
    await zip.close()
    throw error
  }
}

/** mod.json of a .cicamod, read synchronously (the tool that makes a source): the mod, or throws. Checks nothing else. */
export function modOfZip(zip) {
  const entry = zipEntries(zip, { strict: true }).find(one => one.name === MOD_MANIFEST)
  if (!entry || entry.encrypted || entry.size > MAX_MANIFEST) throw httpError(400, msg`这个文件不是 CicaTavern 的 mod`)
  const start = entry.offset + 30 + zip.readUInt16LE(entry.offset + 26) + zip.readUInt16LE(entry.offset + 28)
  const stored = zip.subarray(start, start + entry.compressed)
  const data = entry.method === 0 ? stored : inflateRawSync(stored, { maxOutputLength: MAX_MANIFEST })
  return cleanMod(JSON.parse(Buffer.from(data).toString('utf8').replace(/^﻿/, '')))
}

// ─── putting a mod's text over a card ─────────────────────────────────────

/** A card's Tavern Helper scripts, where the card keeps them (schema.mjs helperScriptsOf reads them the same way). */
function helperList(extensions) {
  const helper = extensions.tavern_helper
  if (Array.isArray(helper)) {
    let pair = helper.find(one => Array.isArray(one) && one[0] === 'scripts')
    if (!pair) helper.push((pair = ['scripts', []]))
    if (!Array.isArray(pair[1])) pair[1] = []
    return pair[1]
  }
  if (helper && typeof helper === 'object' && Array.isArray(helper.scripts) && helper.scripts.length) return helper.scripts
  if (Array.isArray(extensions.TavernHelper_scripts) && extensions.TavernHelper_scripts.length) return extensions.TavernHelper_scripts
  extensions.tavern_helper = { ...record(helper), scripts: Array.isArray(helper?.scripts) ? helper.scripts : [] }
  return extensions.tavern_helper.scripts
}

const named = (one, want) => (want.id && String(one.id ?? '') === want.id) || (want.name && String(one.name ?? one.scriptName ?? '') === want.name)

/**
 * A card's SillyTavern JSON with one mod put over it → { raw, notes }. The raw given is not changed. `notes` says what
 * the mod named and the card has not ({ code: 'missing', kind, title }): skipped, never guessed at.
 * @param modId - the mod's item id: the entries and scripts it adds say so, for the card editor to show.
 */
export function applyMod(raw, mod, modId = '') {
  const out = clone(raw)
  const data = out.data && typeof out.data === 'object' ? out.data : out
  data.extensions = record(data.extensions)
  const extensions = data.extensions
  const notes = []
  const missing = (kind, title) => notes.push({ code: 'missing', kind, title })

  // 世界书条目
  const { entries } = mod
  if (entries.add.length || entries.replace.length || entries.off.length) {
    data.character_book = record(data.character_book)
    if (!Array.isArray(data.character_book.entries)) data.character_book.entries = []
    const list = data.character_book.entries
    const uidOf = (entry, index) => String(entry?.uid ?? entry?.id ?? index)
    const find = want => list.findIndex((entry, index) => uidOf(entry, index) === want.uid && (!want.title || String(entry?.comment ?? entry?.name ?? '').trim() === want.title.trim()))
    for (const one of entries.replace) {
      const at = find(one)
      if (at < 0) {
        missing('entry', one.title || one.uid)
        continue
      }
      const before = list[at]
      list[at] = { ...clone(one.entry), id: before.id ?? at, ...(before.uid !== undefined ? { uid: before.uid } : {}) }
    }
    for (const one of entries.off) {
      const at = find(one)
      if (at < 0) {
        missing('entry', one.title || one.uid)
        continue
      }
      list[at] = { ...list[at], enabled: false, disable: true }
    }
    let next = list.reduce((most, entry) => Math.max(most, Number.isFinite(Number(entry?.id)) ? Number(entry.id) : -1), list.length - 1) + 1
    for (const entry of entries.add) {
      const { uid: _uid, ...rest } = clone(entry)
      list.push({ ...rest, id: next++, extensions: { ...record(rest.extensions), cicatavern_mod: modId } })
    }
  }

  // 正则
  if (mod.regex.add.length || mod.regex.off.length) {
    if (!Array.isArray(extensions.regex_scripts)) extensions.regex_scripts = []
    for (const want of mod.regex.off) {
      const found = extensions.regex_scripts.filter(script => script && named(script, want))
      if (!found.length) missing('regex', want.name || want.id)
      for (const script of found) script.disabled = true
    }
    for (const script of mod.regex.add) extensions.regex_scripts.push(clone(script))
  }

  // 酒馆助手脚本
  if (mod.scripts.add.length || mod.scripts.off.length) {
    const list = helperList(extensions)
    for (const want of mod.scripts.off) {
      const found = list.filter(script => script && (named(script, want) || (script.value && named(script.value, want))))
      if (!found.length) missing('script', want.name || want.id)
      for (const script of found) {
        if (script.value && typeof script.value === 'object') script.value.enabled = false
        else script.enabled = false
      }
    }
    for (const script of mod.scripts.add) list.push({ ...clone(script), cicatavern_mod: modId })
  }

  // 开场和几段文字
  if (mod.openings.add.length) data.alternate_greetings = [...(Array.isArray(data.alternate_greetings) ? data.alternate_greetings : []), ...mod.openings.add]
  for (const [name, change] of Object.entries(mod.fields)) {
    const key = MOD_FIELDS[name]
    const before = key ? str(data[key], 1_000_000) : str(record(extensions.depth_prompt).prompt, 1_000_000)
    const after = change.replace ?? (before.trim() ? `${before}\n\n${change.append}` : change.append)
    if (key) data[key] = after
    else extensions.depth_prompt = { depth: 4, role: 'system', ...record(extensions.depth_prompt), prompt: after }
  }

  // 状态栏
  if (mod.statusBar) extensions.cicatavern = { ...record(extensions.cicatavern), status_bar: clone(mod.statusBar) }

  // 经营数值表: over the card's own numbers (a mod after it over both), on a card that has the 经营 to change.
  if (mod.simTune) {
    const own = record(extensions.cicatavern)
    const sim = own.sim && typeof own.sim === 'object' ? own.sim : null
    if (!sim) missing('sim', msg`经营数值表`)
    else extensions.cicatavern = { ...own, sim: { ...sim, tune: { ...cleanTune(sim.tune).given, ...clone(mod.simTune) } } }
  }
  return { raw: out, notes }
}

// ─── the pictures: a copy of the card's own, and mods put over it ──────────

async function filesUnder(root, rel) {
  const at = path.join(root, rel)
  const info = await stat(at).catch(() => null)
  if (!info) return []
  if (info.isFile()) return [rel]
  const out = []
  for (const entry of await readdir(at, { withFileTypes: true }).catch(() => [])) out.push(...(await filesUnder(root, `${rel}/${entry.name}`)))
  return out
}

async function hashOf(file) {
  return createHash('sha256').update(await readFile(file)).digest('hex')
}

/**
 * The pictures of the cards that have mods on them. The first mod with pictures keeps a copy of what the card has of
 * the parts it brings (and each mod with parts not copied yet adds those); every change goes back to that copy and
 * puts each mod over it again. `after` remembers the files as the mods left them: a card whose pictures were changed
 * since (by the player) is asked about before they are put back.
 *
 * @param restorePack - (cardId, pack) → card-pack.mjs restore: a pack's parts put on a card.
 */
export function createLayers({ store, dir, restorePack }) {
  const baseOf = cardId => path.join(dir, 'base', cardId)
  const stateFile = cardId => path.join(baseOf(cardId), 'state.json')
  const cardDir = cardId => path.join(store.dirs.cards, cardId)
  const readState = cardId => readJsonFile(stateFile(cardId), null)

  async function tree(cardId, paths) {
    const out = {}
    for (const rel of paths) for (const file of await filesUnder(cardDir(cardId), rel)) out[file] = await hashOf(path.join(cardDir(cardId), file))
    return out
  }

  // The cast as the mods left it, less each member's own settings (the player's to change).
  const castOf = card => JSON.stringify((Array.isArray(record(card.media).roster) ? card.media.roster : []).map(entry => Object.fromEntries(Object.entries(entry).filter(([key]) => !ENTRY_SETTINGS.includes(key)))))

  // A state kept by an app from before closet.json does not list it with the sprites it belongs to: gone with them all the
  // same, or it would name pictures that are no more. (There is no copy of one: there was none when the mods went on.)
  const pathsIn = state => (state.paths.includes('sprites.json') && !state.paths.includes('closet.json') ? [...state.paths, 'closet.json'] : state.paths)

  const pathsOf = parts => [...new Set(parts.flatMap(part => PART_PATHS[part] ?? []))]

  return {
    /** The card has a copy of its own pictures kept (a mod with pictures is or was on it). */
    async has(cardId) {
      return Boolean(await readState(cardId))
    },

    /** Its pictures changed since the mods were put on (by the player, or anything else). */
    async changed(cardId) {
      const state = await readState(cardId)
      if (!state?.after) return false
      if (state.media && state.afterRoster !== undefined && castOf(await store.getCard(cardId)) !== state.afterRoster) return true
      const now = await tree(cardId, pathsIn(state))
      const keys = new Set([...Object.keys(now), ...Object.keys(state.after)])
      return [...keys].some(key => now[key] !== state.after[key])
    },

    /** Back to the card's own pictures (nothing if no copy is kept). The roster keeps each member's own settings. */
    async restore(cardId) {
      const state = await readState(cardId)
      if (!state) return
      for (const rel of pathsIn(state)) {
        await rm(path.join(cardDir(cardId), rel), { recursive: true, force: true })
        const kept = path.join(baseOf(cardId), 'files', rel)
        if (await stat(kept).catch(() => null)) await cp(kept, path.join(cardDir(cardId), rel), { recursive: true })
      }
      if (state.media) {
        const card = await store.getCard(cardId)
        const now = record(card.media)
        const own = new Map((Array.isArray(now.roster) ? now.roster : []).map(entry => [entry.id, entry]))
        const roster = (Array.isArray(state.media.roster) ? state.media.roster : []).map(entry => ({ ...entry, ...Object.fromEntries(ENTRY_SETTINGS.filter(key => own.get(entry.id)?.[key] !== undefined).map(key => [key, own.get(entry.id)[key]])) }))
        card.media = { ...now, roster }
        await store.saveCard(card)
      }
    },

    /** The mods' pictures put over the card's own, in order: a copy kept first of every part one of them brings. */
    async apply(cardId, mods) {
      const parts = [...new Set(mods.flatMap(one => one.mod.pack?.parts ?? []))]
      let state = await readState(cardId)
      if (!parts.length) {
        if (state) await rm(baseOf(cardId), { recursive: true, force: true })
        return []
      }
      state ??= { paths: [], media: null, after: null }
      const wanted = pathsOf(parts).filter(rel => !state.paths.includes(rel))
      for (const rel of wanted) {
        const from = path.join(cardDir(cardId), rel)
        if (await stat(from).catch(() => null)) await cp(from, path.join(baseOf(cardId), 'files', rel), { recursive: true })
      }
      state.paths = [...state.paths, ...wanted]
      if (!state.media && parts.includes('roster')) state.media = { roster: record((await store.getCard(cardId)).media).roster ?? [] }
      await mkdir(baseOf(cardId), { recursive: true })
      await writeJson(stateFile(cardId), state)
      const arrived = []
      for (const one of mods) {
        if (!one.mod.pack) continue
        arrived.push({ id: one.id, arrived: await restorePack(cardId, { manifest: { ...one.mod.pack, format: 'cicatavern-card-pack' }, file: one.file }, { workshopPrint: one.record?.fileSha256 ?? '' }) })
      }
      state.after = await tree(cardId, state.paths)
      if (state.media) state.afterRoster = castOf(await store.getCard(cardId))
      await writeJson(stateFile(cardId), state)
      return arrived
    },

    /** The copy is let go: the card's pictures are its own as they are now. */
    async forget(cardId) {
      await rm(baseOf(cardId), { recursive: true, force: true })
    },
  }
}
