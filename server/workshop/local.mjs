// 工坊: an item's file put where the app keeps that kind of thing, through the importers the app's own
// 导入 uses (http.mjs passes them in), and read back to tell whether the player has changed it since.
//   card      → the card list (an update replaces it in place: chats, pictures, voices stay)
//   worldbook → 世界书, attached to no card and not global
//   preset    → 预设
//   regex     → a 正则集 of its own, used by no card
//   style     → 文风
//   plugin    → 插件 (plugins.mjs): its scripts among the global scripts, switched off
//   extension → 扩展 (extensions.mjs): on for the device that asked, a snapshot of the player's words made first
// Removing one is the player's own 删除 from 已安装 or 撤销这次安装, never something a source asks for.
import path from 'node:path'
import { normalizeBook } from '../worldbook.mjs'
import { importOwnPreset, normalizePreset } from '../presets.mjs'
import { unwrapWorkspace } from '../cards.mjs'
import { scriptsInFile } from '../../web/shared/regex.js'
import { stylesInFile } from '../../web/shared/personas.js'
import { httpError } from '../store.mjs'
import { msg } from '../i18n.mjs'
import { contentPrint } from './format.mjs'
import { createCardPrints } from './card-prints.mjs'
import { createInUse } from './in-use.mjs'

// What the app adds to a kept thing beside its content.
const META = ['id', 'name', 'importedAt', 'updatedAt', 'createdAt', 'cardIds', 'helperSaved']
const omit = (value, keys) => Object.fromEntries(Object.entries(value ?? {}).filter(([key]) => !keys.includes(key)))

function parseJson(bytes) {
  try {
    return JSON.parse(Buffer.from(bytes).toString('utf8').replace(/^﻿/, ''))
  } catch {
    throw httpError(400, msg`工坊里的这个文件不是 JSON`)
  }
}

/**
 * @param importCard - http.mjs importCard({ filename, data (base64), replace? }) → the card's summary.
 * @param importBook - (json, name) → the book kept.
 * @param importPreset - (json, name) → the preset kept.
 * @param removeCard / removeBook / removePreset - what 删除 does in their own windows: into the bin (changes.mjs), or,
 *   with { bin: false }, gone at once (an install that did not finish).
 */
export function createLocal({ store, regex, picks, palettes = null, themes = null, looks = null, genrePacks = null, plugins = null, extensions = null, importCard, importPack, packCardJson, restorePack = null, importBook, importPreset, removeCard, removeBook, removePreset }) {
  const cardPrints = createCardPrints({ store, file: path.join(store.dirs.root, 'workshop', 'card-prints.json') })
  const ways = {
    card: {
      async put(bytes, { name, fileName, replace, sha256 = '' }) {
        // A 文件包: the card with what it brought (pictures, music, rule book), as 导入角色卡 puts a pack on a card.
        if (/.cicapack$/i.test(fileName)) {
          const saved = await importPack(bytes, replace, sha256)
          return { localId: saved.id, label: saved.name ?? name }
        }
        const saved = await importCard({ filename: fileName, data: Buffer.from(bytes).toString('base64'), ...(replace ? { replace } : {}) })
        return { localId: saved.id, label: saved.name ?? name }
      },
      async print(id) {
        return cardPrints.print(id)
      },
      remove: (id, options) => removeCard(id, options),
    },
    worldbook: {
      async put(bytes, { name, replace }) {
        const json = parseJson(bytes)
        if (!replace) {
          const book = await importBook(json, name)
          return { localId: book.id, label: book.name }
        }
        const old = await store.getBook(replace)
        const book = normalizeBook(unwrapWorkspace(json), old.name, { standalone: true })
        book.id = old.id
        await store.saveBook(book)
        return { localId: book.id, label: book.name }
      },
      async print(id) {
        return contentPrint(omit(await store.getBook(id), META))
      },
      remove: (id, options) => removeBook(id, options),
    },
    preset: {
      async put(bytes, { name, replace }) {
        const json = parseJson(bytes)
        if (!replace) {
          const preset = await importPreset(json, name)
          return { localId: preset.id, label: preset.name }
        }
        const old = await store.getPreset(replace)
        const preset = importOwnPreset(json) ?? normalizePreset(json, old.name)
        Object.assign(preset, { id: old.id, name: old.name })
        await store.savePreset(preset)
        return { localId: preset.id, label: preset.name }
      },
      async print(id) {
        return contentPrint(omit(await store.getPreset(id), META))
      },
      remove: (id, options) => removePreset(id, options),
    },
    regex: {
      async put(bytes, { name, replace }) {
        const scripts = scriptsInFile(parseJson(bytes))
        if (!scripts.length) throw httpError(400, msg`文件里没有可用的正则（要有「查找」的表达式）`)
        if (replace) {
          const set = await regex.updateSet(replace, { scripts })
          return { localId: set.id, label: set.name }
        }
        // A 正则集 of its own, used by no card until the player ticks some.
        const { set } = await regex.importScripts(scripts, 'new', name)
        return { localId: set.id, label: set.name }
      },
      async print(id) {
        const set = (await store.getRegexSets()).find(one => one.id === id)
        if (!set) throw httpError(404, msg`正则集不存在`)
        return contentPrint(set.scripts.map(script => omit(script, ['id'])))
      },
      remove: id => regex.deleteSet(id),
    },
    // 我的配色 (palettes.mjs): a new version comes in as a new palette, the old one goes (the player's worn colours stay).
    palette: {
      async put(bytes, { name, replace }) {
        const saved = await palettes.importJson(parseJson(bytes), name)
        if (replace) await palettes.remove(replace).catch(() => {})
        return { localId: saved.id, label: saved.name }
      },
      async print(id) {
        const one = await palettes.get(id)
        return contentPrint({ light: one.light, dark: one.dark, backdrop: Boolean(one.backdrop) })
      },
      remove: id => palettes.remove(id),
    },
    // 我的主题 (themes.mjs): a new version in its place, so whoever wears it goes along.
    theme: {
      async put(bytes, { name, replace }) {
        const json = parseJson(bytes)
        const here = replace && (await themes.list()).some(one => one.id === replace)
        const saved = here ? await themes.replace(replace, json, name) : await themes.importJson(json, name)
        return { localId: saved.id, label: saved.name }
      },
      // As it would be written out, its pictures with it, less its name (the player may call it something else).
      async print(id) {
        const { name: _name, ...rest } = await themes.fileOf(id)
        return contentPrint(rest)
      },
      remove: id => themes.remove(id),
    },
    // 外观库 (looks.mjs): the same, a new version a new look, the old one gone (a card that wears it keeps its copy).
    look: {
      async put(bytes, { name, replace }) {
        const saved = await looks.importJson(parseJson(bytes), name)
        if (replace) await looks.remove(replace).catch(() => {})
        return { localId: saved.id, label: saved.name }
      },
      print: id => looks.print(id),
      remove: id => looks.remove(id),
    },
    // 我的题材包 (genre-packs.mjs): listed in the rules window's 题材包, changing no card till one is applied there.
    genre: {
      async put(bytes, { name, replace }) {
        const saved = await genrePacks.importJson(parseJson(bytes), name)
        if (replace) await genrePacks.remove(replace).catch(() => {})
        return { localId: saved.id, label: saved.name }
      },
      async print(id) {
        const one = await genrePacks.get(id)
        return contentPrint({ about: one.about, pack: one.pack })
      },
      remove: id => genrePacks.remove(id),
    },
    // 插件 (plugins.mjs): a new version in its place, its switch and answers kept; what it may do is set after
    // (pluginScripts), from the source's list and the app's own reading.
    plugin: {
      async put(bytes, { name, replace }) {
        const saved = await plugins.put(parseJson(bytes), { name, replace, from: 'workshop', unreviewed: true })
        return { localId: saved.id, label: saved.name }
      },
      print: id => plugins.print(id),
      remove: id => plugins.remove(id),
    },
    // 扩展 (extensions.mjs): `device`: the one it is switched on for (none for an update: its switches stay); `snapshot`
    // false: without the snapshot that failed; `workshop`: { item, source, version }, kept on its record.
    extension: {
      async put(bytes, { device = null, snapshot = true, workshop }) {
        const saved = await extensions.installFrom({ bytes: Buffer.from(bytes), device, snapshot, workshop })
        return { localId: saved.id, label: saved.name }
      },
      async print(id) {
        const record = (await extensions.records()).find(one => one.id === id)
        if (!record) throw httpError(404, msg`没有这个扩展，可能已经删掉了`)
        return record.print
      },
      remove: id => extensions.remove(id),
    },
    style: {
      async put(bytes, { name, fileName, replace }) {
        const text = Buffer.from(bytes).toString('utf8')
        const found = stylesInFile(text, fileName)
        if (!found.length) throw httpError(400, msg`文件里没有文风`)
        const style = { name: found[0].name || name, text: found[0].text }
        if (replace) {
          const { item } = await picks.update('style', replace, { text: style.text })
          return { localId: item.id, label: item.name }
        }
        const { added, list } = await picks.importFile('style', { text: JSON.stringify(style), filename: fileName })
        if (added[0]) return { localId: added[0].id, label: added[0].name }
        // The same text and name is in the list already: that one is the player's, recorded but never removed by us.
        const same = list.items.find(item => item.name === style.name && item.text === style.text)
        return { localId: same.id, label: same.name, adopted: true }
      },
      async print(id) {
        const item = (await store.getList('style')).items.find(one => one.id === id)
        if (!item) throw httpError(404, msg`没有这个文风`)
        return contentPrint({ text: item.text })
      },
      remove: (id, options) => picks.remove('style', id, options),
    },
  }

  return {
    /** Puts the file → { localId, label, adopted? }. `replace`: the local id it updates in place. */
    put: (type, bytes, options) => ways[type].put(bytes, options),
    /** The fingerprint of the local copy as it is now, or null when it is gone. */
    async print(type, id) {
      try {
        return await ways[type].print(id)
      } catch (error) {
        if (error.status === 404) return null
        throw error
      }
    },
    /** The cards here that are as their file was, and the prints worked out, kept (card-prints.mjs). */
    unchangedCards: () => cardPrints.unchanged(),
    keepPrints: () => cardPrints.keep(),
    remove: (type, id, options) => ways[type].remove(id, options),
    /** What uses each of these things now (in-use.mjs). */
    inUse: createInUse({ store, plugins }),
    /** The card inside a 文件包, as SillyTavern JSON (to read its code before it is installed). */
    packCardJson: bytes => packCardJson(bytes),
    /** A card pack's parts (a mod's pictures) put on a card already here: card-pack.mjs restore. */
    restorePack: (cardId, pack, options) => restorePack(cardId, pack, options),
    /**
     * After a card from the workshop is put in: what its code may do (the frames' allowed hosts) and its scripts switch
     * (off for a source that is not the official one; an update keeps the player's). What the player answered it stays
     * said: what a new version brings has no answer yet, and is asked when it is first used.
     */
    async cardScripts(id, { scripts, official, update = false }) {
      const card = await store.getCard(id)
      const hadCode = Boolean(card.workshopScripts) && card.workshopScripts.code !== false
      // A card from a source not the official one is held to the addresses its listing names whatever the scan found
      // (none: it reaches none), and its scripts start off: a scan that misses code must not leave it unguarded (the
      // player's choice, 2026-12-05). An official card follows the scan: a person read its code.
      card.workshopScripts = scripts ? { uses: scripts.uses, hosts: scripts.hosts, sha256: scripts.sha256 }
        : official ? null : { uses: [], hosts: [], sha256: '', code: false }
      // Its install finished: no longer held as unfinished (http.mjs importCard).
      delete card.workshopPending
      // An update keeps the player's switch, unless it is a third-party one that brings code where there was none (that
      // switch was never about code).
      if (!update) card.scriptsOff = !official
      else if (!official && scripts && !hadCode) card.scriptsOff = true
      await store.saveCard(card)
    },
    /**
     * After a plugin from the workshop is put in: what it may do (the union of the source's list and the app's reading),
     * whether it was reviewed (an official source's 脚本已读), and what is new in it since `before`, the version it took
     * the place of ({ uses, hosts }; null for one put in as new).
     */
    pluginScripts(id, { scripts, reviewed, before = null }) {
      return plugins.setAbilities(id, { uses: scripts?.uses ?? [], hosts: scripts?.hosts ?? [], unreviewed: !reviewed, before })
    },
    /** A malicious 下架 of a plugin: off and held off (plugins.mjs lock). */
    lockPlugin: (id, reason) => plugins.lock(id, reason),
    /** The extensions here ([] where there are none at all), each with what it was installed from. */
    extensions: async () => (extensions ? extensions.records() : []),
    /** What an extension's snapshot under way has got to: { what, done, total }, or null. */
    snapshotting: () => extensions?.doing() ?? null,
    /** Those named malicious now, from a file or from here: locked on every device (extensions.mjs lockMalicious). */
    lockExtensions: async () => (extensions ? extensions.lockMalicious() : []),
    holdExtensions: async whys => extensions?.hold(whys),
    // Held while 成人内容 or 深渊区 is closed (index.mjs syncHolds), or not.
    holdPlugin: (id, reason) => plugins.hold(id, reason),
    /** A malicious 下架: the card's scripts off and held off until the player turns them on knowingly. */
    async lockScripts(id, reason) {
      const card = await store.getCard(id)
      card.scriptsOff = true
      card.scriptsLock = reason
      await store.saveCard(card)
    },
  }
}
