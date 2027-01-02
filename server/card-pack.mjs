// @ts-check
import { packGameplay } from './gameplay-pack.mjs'
// 导出角色卡 → 带上图片和设置: a card with what the app keeps beside it, as one zip to move it to another device
// or hand to someone else, and that zip read back onto a card.
//   card.png | card.json   the card as SillyTavern reads it (the same file 导出角色卡 gives): unzipped, it imports there
//   cicatavern-pack.json   what else is in the zip (the manifest below)
//   roster/<entry id>.png  人设图           sprites/<file>   立绘 and 表情
//   scenes/<file>          场景图           cover.jpg        开场页的图
//   cgs/<file>             卡的 CG (card-cgs.mjs), in their groups
//   stickers/<file>        表情包 (stickers.mjs), each cast member's
//   foes/<file>            the rule book's 敌人图   look/<file>      定制外观的图 (look-pictures.mjs)
//   skills/<file>          the rule book's 技能图 (技能特写)
//   images/<file>          界面图 (card-images.mjs): the card's own pictures by name, for its interface
//   files/<file>           附带文件 (card-files.mjs): what its scripts read, by name (a model, a sound). An app before 4.1.0
//                          passes them over and brings in the rest
// 卡的画风 (plans/37): with 立绘, CG or 界面图 go the card's styles (`styles`, `styleVar`); a 立绘's, 表情's or outfit's
// record has the same picture in another style under `styles: { id: { file, live? } }`, a CG group `styles: { id: [files] }`.
// A record with no file of its own (a 画风包 mod) only adds its styles to the picture the card has.
// 换装间 (plans/85): with 立绘 go the 表情 and 动作 of the player's own and each outfit's faces (`closet`, as closet.json
// has them: web/shared/closet.js), their pictures under sprites/ with the rest. An app before 4.0.0 passes the key over:
// it brings in everything else of the pack, and an outfit shows its one picture as it always did there.
// 游戏规则设置 (the rule book) is a part too: ticked, it is in the card file as always and in the manifest, so an
// import over a card that has rules of its own takes the pack's; not ticked, the card file goes without it.
// Which of these go is the player's pick (PARTS). 正则集 attached to the card go as sets and are attached again;
// 画风, LoRA names and 朗读 voices go as settings. Music, chats, 抽图历史 and saves never go.
// Nothing in a zip is trusted: file names are matched against the shapes the app writes itself, pictures are
// checked by their first bytes and their size, and only what the manifest names is read.
import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import zlib from 'node:zlib'
import { promisify } from 'node:util'
import { imageKind } from './appearance.mjs'
import { cleanCardMedia } from './media.mjs'
import { cleanScripts, marked } from './regex.mjs'
import { withoutMarks } from '../web/shared/regex.js'
import { freeOutfitName, isRosterId, withFormerNames } from './roster.mjs'
import { rawCloset, readCloset, writeCloset } from './closet.mjs'
import { MOODS_MAX, MOOD_ID, cleanMoods, closetPictures, isFaceKey, moodNamed, newMoodId } from '../web/shared/closet.js'
import { MAX_SKILL_PICTURES } from '../web/shared/game/sheet.js'
import { MAX_CG_VIDEO_BYTES, cgKind, groupStyles, readCgs } from './card-cgs.mjs'
import { STYLE_ID, stylesOf } from '../web/shared/art-styles.js'
import { keptArtStyles, pictureFiles, spriteFiles as filesInUse } from './art-styles.mjs'
import { readStickers } from './stickers.mjs'
import { readCardImages } from './card-images.mjs'
import { IMAGE_FILE, MAX_IMAGE_BYTES, cleanImageIndex } from '../web/shared/card-images.js'
import { MAX_CARD_FILES, MAX_FILE_BYTES, MAX_FILES_BYTES, PACKED_FILE, cleanFileName } from '../web/shared/card-files.js'
import { cleanPack } from '../web/shared/stickers.js'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'
import { crcOf, zipParts } from './update/zip.mjs'
import { EXPRESSIONS } from '../web/shared/stage.js'
import { liveEntries } from '../web/shared/sprite-live.js'
import { zipData, zipEntries } from '../web/shared/zip.js'
import { isDiskFile, zipProblem, zipSource } from './workshop/zip-source.mjs'

/** @import { CardMedia, FileJson, RegexScript, RosterEntry } from '../types/card.d.ts' */
/** @typedef {ReturnType<typeof import('./store.mjs').createStore>} Store */
/** A file for the zip: its name there, where it is on disk. @typedef {{ name: string, file: string, size: number }} PackFile */
/** A 表情 or 动作 of the player's own, as closet.json has it. @typedef {FileJson & { id: string, name: string }} Mood */
/**
 * A part a card has something for: what is counted, its files, and what the manifest says of it, under names of the part's own.
 * @typedef {{ count: number, files: PackFile[], [said: string]: any }} FoundPart
 */
/**
 * A pack opened (read): its manifest is whatever the file says.
 * @typedef {object} OpenPack
 * @property {FileJson} manifest
 * @property {{ filename: string, buffer: Buffer }} card
 * @property {(name: string, max: number) => Promise<Buffer | null>} file
 * @property {() => Promise<void>} checkFiles
 * @property {() => Promise<void>} close
 */
/** An entry of the zip, by either reader. @typedef {{ name: string, size: number, compressed: number, encrypted?: boolean }} ZipEntry */

export const PACK_FORMAT = 'cicatavern-card-pack'
export const PACK_MANIFEST = 'cicatavern-pack.json'
/**
 * What can be ticked, in the order shown. 立绘和表情 belong to roster entries, so they take the roster along; 敌人图
 * and 技能图 belong to the rule book's foes and skills, so they take the rules.
 */
export const PARTS = ['roster', 'sprites', 'scenes', 'cgs', 'stickers', 'cover', 'look', 'images', 'files', 'rules', 'foes', 'skills', 'regex', 'settings']
export const MAX_PACK = 500 * 1024 * 1024
const MAX_ENTRIES = 4000
const MAX_MANIFEST = 8 * 1024 * 1024
const MAX_CARD_FILE = 150 * 1024 * 1024
const MAX_PICTURE = 12 * 1024 * 1024
const MAX_REF = 15 * 1024 * 1024
const MAX_SCENES = 200
const MAX_SETS = 20
const FILE = /^[\w-]{1,64}\.(png|jpg|webp)$/
// 动态 CG (plans/29): a CG group's short videos go in the pack beside its pictures.
const CG_FILE = /^[\w-]{1,64}\.(png|jpg|webp|mp4|webm)$/
const STICKER_FILE = /^[\w-]{1,64}\.(png|jpg|webp|gif)$/
const MAX_STICKER = 8 * 1024 * 1024
const ENTRY = /^[\w-]{1,40}$/
const SETTINGS = ['style', 'styleNegative', 'promptRules', 'loras', 'voice', 'narratorVoice', 'otherVoice', 'cardSelf']
const ENTRY_SETTINGS = ['lora', 'loraTrigger', 'loraStrength', 'voice']
const inflateRaw = promisify(zlib.inflateRaw)
const clip = (/** @type {unknown} */ value, /** @type {number} */ max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
/** @param {unknown} value @returns {FileJson} */
const record = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {})
const sizeOf = (/** @type {string} */ file) => stat(file).then(info => (info.isFile() ? info.size : 0), () => 0)
/**
 * 卡的画风: the styles a pack has pictures of beside the card's own (under a record's or group's `styles`): never the
 * card's own style. One that only names the record's own picture again is the card's own, said twice.
 * @param {FileJson} manifest
 * @param {Set<string>} parts
 */
function stylesBeside(manifest, parts) {
  /** @type {Set<string>} */
  const out = new Set()
  const faces = [manifest.expressions, manifest.outfits].flatMap(all => Object.values(record(all)).flatMap(own => Object.values(record(own))))
  for (const picture of parts.has('sprites') ? [...Object.values(record(manifest.sprites)), ...faces, ...closetPictures(record(manifest.closet))] : []) {
    for (const [id, styled] of Object.entries(stylesOf(picture))) if (styled.file !== picture.file) out.add(id)
  }
  for (const group of parts.has('cgs') && Array.isArray(manifest.cgs) ? manifest.cgs : []) {
    for (const [id, list] of Object.entries(record(group?.styles))) if (Array.isArray(list) && list.length && JSON.stringify(list) !== JSON.stringify(group.pictures)) out.add(id)
  }
  return out
}

/** A set's scripts whatever their ids: two sets with the same scripts are the same set. */
// What the scripts do, not where they came from: the same set from an earlier version of the card is attached, not doubled.
const scriptsKey = (/** @type {RegexScript[]} */ scripts) => JSON.stringify(withoutMarks(cleanScripts(scripts)).map(({ id: _id, ...script }) => script))

/**
 * A pack's cast member put over the one the card has: its outfits first, then those only the card has (made in 换装间
 * since, or left out by a newer version), as people and scenes the pack does not have stay. One of the player's own that
 * only shares a name with one of the pack's stays as well, under the next free name: its id, and with it its pictures and
 * the chats that wear it, is its own. The 新对话默认穿 and 取景 the player picked stay too, unless the pack says one.
 * @param {RosterEntry} packed
 * @param {RosterEntry | undefined} before
 * @returns {RosterEntry}
 */
function overMember(packed, before) {
  const theirs = withFormerNames(packed.wardrobe ?? [], before?.wardrobe)
  const mine = (before?.wardrobe ?? []).filter(item => !theirs.some(one => one.id === item.id))
  const names = new Set([...theirs, ...mine].map(item => item.name))
  const wardrobe = [...theirs, ...mine.map(item => {
    if (!theirs.some(one => one.name === item.name)) return item
    const name = freeOutfitName(item.name, names)
    names.add(name)
    return { ...item, name }
  })]
  const wearStart = packed.wearStart ?? before?.wearStart
  const whole = packed.whole ?? before?.whole
  return { ...packed, ...(wardrobe.length ? { wardrobe } : {}), ...(wearStart ? { wearStart } : {}), ...(whole === undefined ? {} : { whole }) }
}

/**
 * A pack's moods for one person put into the card's: one of a name the card has is that one (its id stays, so the
 * pictures and the chats that name it still belong), another is added, under a new id when its own is taken.
 * @param {Mood[]} mine
 * @param {Mood[]} packed
 * @returns {{ moods: Mood[], idOf: (packedId: string) => string }} idOf: '' for one there was no room for.
 */
function mergeMoods(mine, packed) {
  const moods = [...mine]
  const ids = new Map()
  for (const mood of packed) {
    const same = moodNamed(moods, mood.name)
    if (same) {
      moods[moods.indexOf(same)] = { ...mood, id: same.id, tags: mood.tags || same.tags }
      ids.set(mood.id, same.id)
      continue
    }
    if (moods.length >= MOODS_MAX) {
      ids.set(mood.id, '')
      continue
    }
    const id = moods.some(item => item.id === mood.id) ? newMoodId() : mood.id
    moods.push({ ...mood, id })
    ids.set(mood.id, id)
  }
  // One the pack only has a picture for (a 画风包 for a mood the card has) goes by the card's own id.
  return { moods, idOf: id => ids.get(id) ?? (mine.some(item => item.id === id) ? id : '') }
}

/**
 * 附带文件 a pack says it has, looked at before anything of it is put in: a card without the model it draws is no card, so
 * a pack that lacks one is turned down with its name, and the card it would update stays as it is. → what is wrong, or ''.
 * @param {unknown} files - the manifest's.
 * @param {Map<string, { size: number, encrypted?: boolean }>} byName - the zip's entries.
 */
export function filesProblem(files, byName) {
  const list = record(files)
  const names = Object.keys(list)
  if (!names.length || names.some(name => typeof list[name] !== 'string')) return msg`这个卡包写着带附带文件，清单里却没有写清是哪些。别人给的包，请告诉作者；自己做的，在清单的 files 里写上「名字: 文件名」，或者从 parts 里去掉 files`
  if (names.length > MAX_CARD_FILES) return msg`附带文件太多：最多 ${MAX_CARD_FILES} 个`
  let total = 0
  for (const name of names) {
    const packed = list[name]
    if (!name || cleanFileName(name) !== name) return msg`附带文件的名字不能用：${name.slice(0, 80)}`
    const entry = PACKED_FILE.test(packed) ? byName.get(`files/${packed}`) : null
    if (!entry || entry.encrypted || !entry.size) return msg`包里没有附带文件「${name}」（files/${packed.slice(0, 80)}）`
    if (entry.size > MAX_FILE_BYTES) return msg`附带文件「${name}」太大：每个最多 ${MAX_FILE_BYTES / 1048576} MB`
    total += entry.size
  }
  return total > MAX_FILES_BYTES ? msg`附带文件合计太大：一张卡最多 ${MAX_FILES_BYTES / 1048576} MB` : ''
}

/** The parts asked for that exist as parts, sprites with their roster. @param {unknown} include */
export function cleanParts(include) {
  const wanted = new Set((Array.isArray(include) ? include : []).filter(part => PARTS.includes(part)))
  if (wanted.has('sprites') || wanted.has('stickers')) wanted.add('roster')
  if (wanted.has('foes') || wanted.has('skills')) wanted.add('rules')
  return PARTS.filter(part => wanted.has(part))
}

/**
 * @param {Store} store
 * @param {object} beside
 * @param {ReturnType<typeof import('./game.mjs').createRulebooks>} beside.rulebooks - createRulebooks(): the bestiary's pictures.
 * @param {ReturnType<typeof import('./sim.mjs').createSimbooks> | null} [beside.simbooks] - createSimbooks(): the card's 模拟经营, which goes with 游戏规则设置.
 * @param {ReturnType<typeof import('./regex.mjs').createRegex>} beside.regex - createRegex(): 正则集 made and attached.
 * @param {ReturnType<typeof import('./look-pictures.mjs').createLookPictures> | null} [beside.look] - createLookPictures(): the pictures a 定制外观 names.
 * @param {ReturnType<typeof import('./card-cgs.mjs').createCardCgs> | null} [beside.cgs] - createCardCgs(): the card's CG.
 * @param {ReturnType<typeof import('./card-images.mjs').createCardImages> | null} [beside.images] - createCardImages(): the card's 界面图.
 * @param {ReturnType<typeof import('./card-files.mjs').createCardFiles> | null} [beside.files] - createCardFiles(): the card's 附带文件.
 * @param {ReturnType<typeof import('./art-styles.mjs').createArtStyles> | null} [beside.artStyles] - createArtStyles(): 卡的画风.
 */
export function createCardPacks(store, { rulebooks, simbooks = null, regex, look = null, cgs = null, images = null, files: cardFiles = null, artStyles = null }) {
  const gameplayBooks = packGameplay(rulebooks, simbooks, record)
  const cardDir = (/** @type {string} */ cardId) => path.dirname(store.avatarPath(cardId))
  const at = (/** @type {string} */ cardId, /** @type {string[]} */ ...parts) => path.join(cardDir(cardId), ...parts)

  /**
   * Everything of a card a pack can take: per part, what the manifest says of it and the files it brings
   * ([{ name (in the zip), file (on disk), size }]). A part the card has nothing for is left out.
   * @param {string} cardId
   */
  async function collect(cardId) {
    const card = await store.getCard(cardId)
    const media = /** @type {CardMedia} */ (cleanCardMedia(card.media))
    /** @type {Record<string, FoundPart>} */
    const found = {}
    const picture = async (/** @type {string} */ name, /** @type {string} */ file) => {
      const size = await sizeOf(file)
      return size ? { name, file, size } : null
    }

    if (media.roster.length) {
      const refs = /** @type {PackFile[]} */ ((await Promise.all(media.roster.map(entry => picture(`roster/${entry.id}.png`, at(cardId, 'roster', `${entry.id}.png`))))).filter(Boolean))
      found.roster = { count: media.roster.length, files: refs, roster: media.roster, refs: refs.map(ref => path.basename(ref.name, '.png')) }
    }

    const ids = new Set(media.roster.map(entry => entry.id))
    const kept = await readJsonFile(at(cardId, 'sprites.json'), null)
    /** A cast member's id → their pictures' records (scenes.mjs sprites.json), kept as they are. @type {Record<string, any>} */
    const sprites = {}
    /** @type {Record<string, any>} */
    const expressions = {}
    /** @type {Record<string, any>} */
    const outfits = {}
    /** @type {PackFile[]} */
    const spriteFiles = []
    let spriteCount = 0
    // A picture with the 立绘微动 extra pictures it has (plans/31), each a file beside it, and the same picture in the
    // card's other styles (plans/37).
    const takeOne = async (/** @type {any} */ value) => {
      if (!FILE.test(value?.file ?? '')) return null
      const file = await picture(`sprites/${value.file}`, at(cardId, 'sprites', value.file))
      if (!file) return null
      spriteFiles.push(file)
      spriteCount++
      const { live: _live, styles: _styles, ...rest } = value
      /** @type {Record<string, any>} */
      const live = {}
      for (const [kind, name] of liveEntries(value.live)) {
        const extra = await picture(`sprites/${name}`, at(cardId, 'sprites', name))
        if (!extra) continue
        spriteFiles.push(extra)
        live[kind] = name
        if (kind === 'mouth') live.mouthBox = value.live.mouthBox
      }
      return Object.keys(live).length ? { ...rest, live } : rest
    }
    const take = async (/** @type {any} */ value) => {
      const own = await takeOne(value)
      if (!own) return null
      /** @type {Record<string, any>} */
      const styles = {}
      for (const [id, styled] of Object.entries(stylesOf(value))) {
        const taken = await takeOne(styled)
        if (taken) styles[id] = taken
      }
      return Object.keys(styles).length ? { ...own, styles } : own
    }
    for (const [id, sprite] of Object.entries(record(kept?.sprites))) {
      const taken = ids.has(id) ? await take(sprite) : null
      if (taken) sprites[id] = taken
    }
    for (const [id, faces] of Object.entries(record(kept?.expressions))) {
      if (!ids.has(id)) continue
      /** @type {Record<string, any>} */
      const own = {}
      for (const [name, face] of Object.entries(record(faces))) {
        const taken = EXPRESSIONS.includes(name) && name !== 'neutral' ? await take(face) : null
        if (taken) own[name] = taken
      }
      if (Object.keys(own).length) expressions[id] = own
    }
    // 衣柜: a 立绘 per outfit still in it.
    for (const entry of media.roster) {
      /** @type {Record<string, any>} */
      const own = {}
      for (const item of entry.wardrobe ?? []) {
        const taken = await take(record(record(kept?.outfits)[entry.id])[item.id])
        if (taken) own[item.id] = taken
      }
      if (Object.keys(own).length) outfits[entry.id] = own
    }
    // 换装间: the moods, drawn or not, and the pictures of theirs and of each outfit's faces.
    const closet = await readCloset(store.dirs, cardId, media.roster)
    const takeFaces = async (/** @type {any} */ faces) => {
      /** @type {Record<string, any>} */
      const own = {}
      for (const [key, face] of Object.entries(faces ?? {})) {
        const taken = await take(face)
        if (taken) own[key] = taken
      }
      return Object.keys(own).length ? own : null
    }
    /** @type {Record<string, any>} */
    const own = {}
    /** @type {Record<string, any>} */
    const dressed = {}
    for (const { id } of media.roster) {
      const faces = await takeFaces(closet.own[id])
      if (faces) own[id] = faces
      for (const [outfitId, worn] of Object.entries(closet.dressed[id] ?? {})) {
        const kept = await takeFaces(worn)
        if (kept) dressed[id] = { ...dressed[id], [outfitId]: kept }
      }
    }
    const has = [closet.moods, dressed].some(table => Object.keys(table).length)
    if (spriteFiles.length || has) found.sprites = { count: spriteCount, files: spriteFiles, sprites, expressions, outfits, ...(has ? { closet: { moods: closet.moods, own, dressed } } : {}) }

    const listed = (await readJsonFile(at(cardId, 'scenes.json'), null))?.scenes
    /** @type {FileJson[]} */
    const scenes = []
    /** @type {PackFile[]} */
    const sceneFiles = []
    for (const scene of Array.isArray(listed) ? listed : []) {
      if (!ENTRY.test(scene?.id ?? '')) continue
      const file = FILE.test(scene.file ?? '') ? await picture(`scenes/${scene.file}`, at(cardId, 'scenes', scene.file)) : null
      if (file) sceneFiles.push(file)
      scenes.push({ ...scene, file: file ? scene.file : '' })
    }
    if (sceneFiles.length) found.scenes = { count: sceneFiles.length, files: sceneFiles, scenes }

    /** @type {FileJson[]} */
    const groups = []
    /** @type {PackFile[]} */
    const cgFiles = []
    for (const group of await readCgs(store.dirs, cardId)) {
      const filesOf = async (/** @type {any} */ list) => {
        /** @type {string[]} */
        const out = []
        for (const item of Array.isArray(list) ? list : []) {
          const file = CG_FILE.test(item?.file ?? '') ? await picture(`cgs/${item.file}`, at(cardId, 'cgs', item.file)) : null
          if (!file) continue
          cgFiles.push(file)
          out.push(item.file)
        }
        return out
      }
      const pictures = await filesOf(group?.pictures)
      // 卡的画风 (plans/37): the group in the card's other styles.
      /** @type {Record<string, string[]>} */
      const styles = {}
      for (const [id, list] of Object.entries(groupStyles(group))) {
        const files = await filesOf(list)
        if (files.length) styles[id] = files
      }
      if (pictures.length) groups.push({ name: group.name, aliases: group.aliases ?? [], note: group.note ?? '', ...(group.motion ? { motion: group.motion } : {}), ...(group.when ? { when: group.when } : {}), ...(group.keys?.length ? { keys: group.keys } : {}), pictures, ...(Object.keys(styles).length ? { styles } : {}) })
    }
    if (cgFiles.length) found.cgs = { count: cgFiles.length, files: cgFiles, groups }

    // 表情包: the packs of the cast's members, with the pictures they have.
    /** @type {PackFile[]} */
    const stickerFiles = []
    /** @type {Record<string, any>} */
    const packs = {}
    for (const [entryId, pack] of Object.entries(await readStickers(store.dirs, cardId).catch(() => ({})))) {
      if (!ids.has(entryId)) continue
      /** @type {FileJson[]} */
      const items = []
      for (const item of pack.items) {
        const file = item.file && STICKER_FILE.test(item.file) ? await picture(`stickers/${item.file}`, at(cardId, 'stickers', item.file)) : null
        if (file) stickerFiles.push(file)
        items.push(file ? item : { id: item.id, mood: item.mood })
      }
      packs[entryId] = { ...pack, items }
    }
    if (stickerFiles.length) found.stickers = { count: stickerFiles.length, files: stickerFiles, packs }

    const cover = card.coverArt ? await picture('cover.jpg', store.coverArtPath(cardId)) : null
    if (cover) found.cover = { count: 1, files: [cover] }

    /** @type {PackFile[]} */
    const lookFiles = []
    /** @type {Record<string, any>} */
    const pictures = {}
    for (const item of look ? await look.files(cardId).catch(() => []) : []) {
      const file = await picture(item.name, item.file)
      if (!file) continue
      lookFiles.push(file)
      pictures[item.token] = item.item
    }
    if (lookFiles.length) found.look = { count: lookFiles.length, files: lookFiles, pictures }

    // 界面图: { name: file } in the manifest, the files under images/.
    /** @type {Record<string, string>} */
    const named = {}
    /** @type {PackFile[]} */
    const imageFiles = []
    for (const [name, kept] of Object.entries(await readCardImages(store.dirs, cardId))) {
      const file = await picture(`images/${kept}`, at(cardId, 'images', kept))
      if (!file) continue
      imageFiles.push(file)
      named[name] = kept
    }
    if (imageFiles.length) found.images = { count: imageFiles.length, files: imageFiles, images: named }
    const brought = cardFiles ? await cardFiles.list(cardId) : []
    if (brought.length) {
      found.files = {
        count: brought.length,
        // Two names of one file: once in the zip.
        files: [...new Map(brought.map(one => [one.file, { name: `files/${one.file}`, file: at(cardId, 'files', one.file), size: one.size }])).values()],
        names: Object.fromEntries(brought.map(one => [one.name, one.file])),
      }
    }

    const { rules, sim } = await gameplayBooks.portable(cardId)
    if (rules || sim) found.rules = { count: 1, files: [], rules, sim }
    const book = rules ? await rulebooks.read(cardId).catch(() => null) : null
    /** @type {Record<string, string>} */
    const foes = {}
    /** @type {PackFile[]} */
    const foeFiles = []
    for (const [name, foe] of Object.entries(record(book?.foes))) {
      if (!FILE.test(foe?.file ?? '')) continue
      const file = await picture(`foes/${foe.file}`, at(cardId, 'foes', foe.file))
      if (!file) continue
      foeFiles.push(file)
      foes[name] = foe.file
    }
    if (foeFiles.length) found.foes = { count: foeFiles.length, files: foeFiles, foes }

    /** @type {Record<string, string>} */
    const skills = {}
    /** @type {PackFile[]} */
    const skillFiles = []
    for (const [name, kept] of Object.entries(record(book?.skillPictures))) {
      const file = FILE.test(kept ?? '') ? await picture(`skills/${kept}`, at(cardId, 'skills', kept)) : null
      if (!file) continue
      skillFiles.push(file)
      skills[name] = kept
    }
    if (skillFiles.length) found.skills = { count: skillFiles.length, files: skillFiles, skills }

    const sets = (await store.getRegexSets()).filter(set => set.cardIds.includes(cardId))
    // Never the workshop's mark (第七次复核 U6).
    if (sets.length) found.regex = { count: sets.length, files: [], sets: sets.map(set => ({ name: set.name, description: set.description, scripts: withoutMarks(set.scripts) })) }

    const settings = Object.fromEntries(SETTINGS.map(key => [key, media[key]]))
    const said = Boolean(settings.style || settings.styleNegative || settings.promptRules || settings.loras.length || settings.voice || settings.narratorVoice || settings.otherVoice)
    const cast = media.roster.filter(entry => entry.lora || entry.voice).length
    if (said || cast) found.settings = { count: (said ? 1 : 0) + cast, files: [], settings }

    // 卡的画风: the card's styles go with its pictures (never a part of their own to tick).
    const art = await keptArtStyles(store.dirs, cardId)
    return { card, found, art }
  }

  /** What 导出 can offer for this card: [{ key, count, bytes }] in PARTS' order, and the most a pack may weigh. @param {string} cardId */
  async function survey(cardId) {
    const { found } = await collect(cardId)
    return {
      parts: PARTS.filter(key => found[key]).map(key => ({ key, count: found[key].count, bytes: found[key].files.reduce((sum, file) => sum + file.size, 0) })),
      max: MAX_PACK,
    }
  }

  /**
   * The zip of a card with the parts picked.
   * @param {string} cardId
   * @param {unknown} include
   * @param {(withRules: boolean) => Promise<{ name: string, data: Buffer }>} cardFileOf - (withRules) → { name: 'card.png' | 'card.json', data }: the card as 导出角色卡 writes it,
   *   with its rule book in it or without.
   * → { parts, size (the zip, pieces to write one after another), included: the parts that went }
   */
  async function build(cardId, include, cardFileOf) {
    const { card, found, art } = await collect(cardId)
    const picked = cleanParts(include).filter(key => found[key])
    const has = (/** @type {string} */ key) => picked.includes(key)
    const cardFile = await cardFileOf(has('rules'))
    const files = picked.flatMap(key => found[key].files)
    const total = cardFile.data.length + files.reduce((sum, file) => sum + file.size, 0)
    if (total > MAX_PACK) throw httpError(413, msg`选的内容太大了（超过 500MB），去掉几项再导出`)
    // Without 画风和朗读设置, the cast goes without its LoRAs and voices.
    const cast = has('roster') ? found.roster.roster.map((/** @type {RosterEntry} */ entry) => (has('settings') ? entry : { ...entry, lora: '', loraTrigger: '', loraStrength: 0.8, voice: '' })) : null
    const manifest = {
      format: PACK_FORMAT,
      version: 1,
      exportedAt: new Date().toISOString(),
      name: card.name,
      card: cardFile.name,
      parts: picked,
      ...(cast ? { roster: cast, refs: found.roster.refs } : {}),
      ...(has('sprites') ? { sprites: found.sprites.sprites, expressions: found.sprites.expressions, ...(Object.keys(found.sprites.outfits).length ? { outfits: found.sprites.outfits } : {}), ...(found.sprites.closet ? { closet: found.sprites.closet } : {}) } : {}),
      ...(has('scenes') ? { scenes: found.scenes.scenes } : {}),
      ...(has('cgs') ? { cgs: found.cgs.groups } : {}),
      ...(has('stickers') ? { stickers: found.stickers.packs } : {}),
      ...(has('cover') ? { cover: true } : {}),
      ...(has('look') ? { look: found.look.pictures } : {}),
      ...(has('images') ? { images: found.images.images } : {}),
      ...(has('files') ? { files: found.files.names } : {}),
      ...(has('rules') ? gameplayBooks.fields(/** @type {FoundPart & { rules: any, sim: any }} */ (found.rules)) : {}),
      ...(has('foes') ? { foes: found.foes.foes } : {}),
      ...(has('skills') ? { skills: found.skills.skills } : {}),
      ...(has('regex') ? { regexSets: found.regex.sets } : {}),
      ...(has('settings') ? { settings: found.settings.settings } : {}),
      ...((has('sprites') || has('cgs') || has('images')) && art.styles.length ? { styleVar: art.var, styles: art.styles } : {}),
    }
    const when = new Date()
    /** @type {{ name: string, data: Buffer, when?: Date, crc?: number }[]} */
    const entries = [
      { name: cardFile.name, data: cardFile.data },
      { name: PACK_MANIFEST, data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
    ]
    for (const file of files) {
      // One that went missing since it was counted is left out; the importer skips what is not there.
      const data = await readFile(file.file).catch(() => null)
      if (data) entries.push({ name: file.name, data })
    }
    for (const entry of entries) {
      entry.when = when
      entry.crc = crcOf(entry.data)
      // The checksum of a big picture takes a while where zlib has none (the phone): other requests go on.
      await new Promise(resolve => setImmediate(resolve))
    }
    return { ...zipParts(entries), included: picked }
  }

  /**
   * A zip someone picked to import, or a 文件包 the workshop downloaded (a DiskFile: read entry by entry from disk,
   * never whole) → { manifest, card: { filename, buffer }, file(name, max) → Buffer | null, close() }. Throws when it
   * is no pack of this app's. close() lets go of the file when done (nothing to do for bytes).
   * @param {any} input - a Buffer, or a DiskFile.
   * @returns {Promise<OpenPack>}
   */
  async function read(input, { strict = false } = {}) {
    if (isDiskFile(input)) {
      let zip
      try {
        zip = await zipSource(input, { strict })
      } catch (error) {
        throw httpError(400, zipProblem(error, msg`这个 zip 读不出来`))
      }
      try {
        return await readFrom(zip.entries, (/** @type {any} */ entry, max) => zip.read(entry, max), () => zip.close())
      } catch (error) {
        await zip.close()
        throw error
      }
    }
    const buffer = input
    let entries
    try {
      // strict: a workshop 文件包 (its names must match its files.json; one this device cannot read is refused). The
      // player's own zip (the 导入 box) is read with such names garbled (a phone's Node has no GBK decoder: a pack
      // zipped on Chinese Windows, 用户 2026-12-07). Nothing it uses is lost so: every name a pack refers to is ASCII
      // (FILE, IMAGE_FILE, roster ids…), the same in GBK and UTF-8; only files nothing refers to read garbled.
      entries = zipEntries(buffer, { strict })
    } catch (error) {
      throw httpError(400, zipProblem(error, msg`这个 zip 读不出来`))
    }
    return readFrom(entries, async (/** @type {any} */ entry, max) => {
      const data = Buffer.from(await zipData(buffer, entry, bytes => inflateRaw(bytes, { maxOutputLength: max })))
      // The reader on disk already checks both.
      if (entry.name.startsWith('files/') && (data.length !== entry.size || crcOf(data) !== entry.crc)) throw new Error('checksum')
      return data
    }, async () => {})
  }

  /**
   * @param {ZipEntry[]} entries
   * @param {(entry: ZipEntry, max: number) => Promise<Buffer>} readEntry
   * @param {() => Promise<void>} close
   * @returns {Promise<OpenPack>}
   */
  async function readFrom(entries, readEntry, close) {
    if (entries.length > MAX_ENTRIES) throw httpError(400, msg`这个 zip 里的文件太多`)
    const byName = new Map(entries.map(entry => [entry.name, entry]))
    const file = async (/** @type {string} */ name, /** @type {number} */ max) => {
      const entry = byName.get(name)
      if (!entry || entry.encrypted || entry.size > max || entry.compressed > max) return null
      try {
        const data = await readEntry(entry, max)
        return data.length <= max ? data : null
      } catch {
        return null
      }
    }
    const text = await file(PACK_MANIFEST, MAX_MANIFEST)
    let manifest = null
    try {
      manifest = text ? JSON.parse(text.toString('utf8')) : null
    } catch {
      manifest = null
    }
    if (manifest?.format !== PACK_FORMAT) throw httpError(400, msg`这个 zip 不是 CicaTavern 导出的角色卡`)
    const filename = manifest.card === 'card.json' ? 'card.json' : 'card.png'
    const card = await file(filename, MAX_CARD_FILE)
    if (!card) throw httpError(400, msg`这个 zip 里没有角色卡`)
    const attached = cleanParts(manifest.parts).includes('files')
    const wrong = attached ? filesProblem(manifest.files, byName) : ''
    if (wrong) throw httpError(400, wrong)
    // Before saving the card, read each attachment once without holding the set in memory.
    const checkFiles = async () => {
      if (!attached) return
      const checked = new Set()
      for (const [name, packed] of Object.entries(manifest.files)) {
        if (checked.has(packed)) continue
        if (!(await file(`files/${packed}`, MAX_FILE_BYTES))) throw httpError(400, msg`附带文件「${name}」读不出来，包可能坏了`)
        checked.add(packed)
      }
    }
    return { manifest, card: { filename, buffer: card }, file, checkFiles, close }
  }

  /**
   * What a pack brought, put on a card just imported from its card file. What the card already has under the same
   * id or name (a version updated in place) gives way to the pack's; the rest of what it has stays.
   * → what arrived: { roster, sprites, scenes, cover, look, images, files, rules, foes, skills, regexSets, settings }
   * @param {string} cardId
   * @param {Pick<OpenPack, 'manifest' | 'file'>} pack
   * @param {object} [options]
   * @param {string} [options.workshopPrint] - the SHA-256 of the workshop file it came in (a 文件包 installed from the workshop): its 正则集
   *   are the workshop's, as the card's own regex is (第七次复核 U3, the player's choice). Empty: the player's own file.
   */
  async function restore(cardId, pack, { workshopPrint = '' } = {}) {
    const { manifest, file } = pack
    const parts = new Set(cleanParts(manifest.parts))
    const arrived = { roster: 0, sprites: 0, scenes: 0, cgs: 0, stickers: 0, cover: false, look: 0, images: 0, files: 0, rules: false, foes: 0, skills: 0, regexSets: 0, settings: false, styles: 0 }
    const image = async (/** @type {string} */ name, /** @type {number} */ max, kinds = ['png', 'jpg', 'webp']) => {
      const data = await file(name, max)
      return data && kinds.includes(imageKind(data)) ? data : null
    }
    const put = async (/** @type {string} */ folder, /** @type {string} */ name, /** @type {Buffer} */ data) => {
      await mkdir(at(cardId, folder), { recursive: true })
      await writeFile(at(cardId, folder, name), data)
    }

    let card = await store.getCard(cardId)
    const before = /** @type {CardMedia} */ (cleanCardMedia(card.media))
    const settings = parts.has('settings') ? Object.fromEntries(SETTINGS.filter(key => record(manifest.settings)[key] !== undefined).map(key => [key, manifest.settings[key]])) : {}
    let roster = before.roster
    if (parts.has('roster') && Array.isArray(manifest.roster)) {
      // Without the settings part, a pack's cast says nothing of LoRAs and voices, whatever its file holds.
      const packed = /** @type {RosterEntry[]} */ (cleanCardMedia({ roster: manifest.roster }).roster).map(entry => (parts.has('settings') ? entry : { ...entry, ...Object.fromEntries(ENTRY_SETTINGS.map(key => [key, before.roster.find(old => old.id === entry.id)?.[key] ?? (key === 'loraStrength' ? 0.8 : '')])) }))
      const taken = new Set(packed.flatMap(entry => [entry.id, entry.name]))
      roster = [...packed.map(entry => overMember(entry, before.roster.find(old => old.id === entry.id))), ...before.roster.filter(entry => !taken.has(entry.id) && !taken.has(entry.name))]
      arrived.roster = packed.length
    }
    if (arrived.roster || Object.keys(settings).length) {
      card.media = /** @type {CardMedia} */ (cleanCardMedia({ ...settings, roster }, /** @type {any} */ (before)))
      arrived.settings = Object.keys(settings).length > 0
      await store.saveCard(card)
    }
    const ids = new Set(/** @type {RosterEntry[]} */ (cleanCardMedia(card.media).roster).map(entry => entry.id))

    if (arrived.roster) {
      for (const id of Array.isArray(manifest.refs) ? manifest.refs : []) {
        if (!isRosterId(id) || !ids.has(id)) continue
        const data = await image(`roster/${id}.png`, MAX_REF)
        if (data) await put('roster', `${id}.png`, data)
      }
    }

    if (parts.has('sprites')) {
      const kept = record(await readJsonFile(at(cardId, 'sprites.json'), null))
      const sprites = { ...record(kept.sprites) }
      const expressions = { ...record(kept.expressions) }
      const outfits = { ...record(kept.outfits) }
      const closetWas = record(await rawCloset(store.dirs, cardId))
      const closet = { moods: { ...record(closetWas.moods) }, own: { ...record(closetWas.own) }, dressed: { ...record(closetWas.dressed) } }
      // How many records show each file (by its name in small letters: Windows and Mac tell no others apart). A pack
      // names its files as it likes: one of a name another record shows (a 画风包 with the card's own file names) is
      // saved under a new one, never over that record's picture.
      /** @type {Map<string, number>} */
      const uses = new Map()
      const hold = (/** @type {string[]} */ names, /** @type {number} */ by) => names.forEach(name => uses.set(name.toLowerCase(), (uses.get(name.toLowerCase()) ?? 0) + by))
      hold(filesInUse({ sprites, expressions, outfits, ...closet }), 1)
      const save = async (/** @type {string} */ name, /** @type {Buffer} */ data) => {
        const free = /** @type {number} */ (uses.get(name.toLowerCase())) > 0 ? name.replace(/^(.{1,50}).*(\.\w+)$/, (_, stem, ext) => `${stem}-${randomBytes(4).toString('hex')}${ext}`) : name
        await put('sprites', free, data)
        hold([free], 1)
        return free
      }
      // `old`: the files of what it takes the place of, let go of first (a picture that comes again keeps its name).
      const takeOne = async (/** @type {any} */ value, /** @type {string[]} */ old) => {
        if (!FILE.test(value?.file ?? '')) return null
        const data = await image(`sprites/${value.file}`, MAX_PICTURE)
        if (!data) return null
        hold(old, -1)
        const saved = await save(value.file, data)
        arrived.sprites++
        // 立绘微动 (plans/31): the extra pictures that came, checked like the picture.
        /** @type {Record<string, any>} */
        const live = {}
        for (const [kind, name] of liveEntries(value.live)) {
          const extra = await image(`sprites/${name}`, MAX_PICTURE)
          if (!extra) continue
          live[kind] = await save(name, extra)
          if (kind === 'mouth') live.mouthBox = value.live.mouthBox
        }
        return { file: saved, updatedAt: clip(value.updatedAt, 40), backend: clip(value.backend, 40), source: clip(value.source, 20), ...(value.looks ? { looks: clip(value.looks, 2000) } : {}), ...(value.outfit ? { outfit: clip(value.outfit, 2000) } : {}), ...(Object.keys(live).length ? { live } : {}) }
      }
      // 卡的画风 (plans/37): the picture with its other styles; one with no file of its own (a 画风包 mod) puts its
      // styles on the picture the card has (`before`), else nothing.
      const take = async (/** @type {any} */ value, /** @type {any} */ before) => {
        const own = await takeOne(value, pictureFiles(before))
        if (!own && !before?.file) return null
        /** @type {Record<string, any>} */
        const styles = {}
        for (const [id, styled] of Object.entries(record(value?.styles))) {
          if (!STYLE_ID.test(id)) continue
          const saved = await takeOne(styled, own ? [] : pictureFiles(stylesOf(before)[id]))
          if (saved) styles[id] = saved
        }
        if (own) return Object.keys(styles).length ? { ...own, styles } : own
        if (!Object.keys(styles).length) return null
        return { ...before, styles: { ...stylesOf(before), ...styles } }
      }
      for (const [id, sprite] of Object.entries(record(manifest.sprites))) {
        if (!ids.has(id)) continue
        const saved = await take(sprite, sprites[id])
        if (saved) sprites[id] = saved
      }
      for (const [id, faces] of Object.entries(record(manifest.expressions))) {
        if (!ids.has(id)) continue
        const own = { ...record(expressions[id]) }
        for (const [name, face] of Object.entries(record(faces))) {
          if (!EXPRESSIONS.includes(name) || name === 'neutral') continue
          const saved = await take(face, own[name])
          if (saved) own[name] = saved
        }
        if (Object.keys(own).length) expressions[id] = own
      }
      for (const entry of /** @type {RosterEntry[]} */ (cleanCardMedia(card.media).roster)) {
        const own = { ...record(outfits[entry.id]) }
        for (const item of entry.wardrobe ?? []) {
          const saved = await take(record(record(manifest.outfits)[entry.id])[item.id], own[item.id])
          if (saved) own[item.id] = saved
        }
        if (Object.keys(own).length) outfits[entry.id] = own
      }
      if (arrived.sprites) await writeJson(at(cardId, 'sprites.json'), { sprites, expressions, ...(Object.keys(outfits).length ? { outfits } : {}) })

      // 换装间 (plans/85): the pack's moods and faces put into the card's; a pack without any leaves it alone.
      const packed = record(manifest.closet)
      for (const entry of /** @type {RosterEntry[]} */ (cleanCardMedia(card.media).roster)) {
        const { moods, idOf } = mergeMoods(cleanMoods(closet.moods[entry.id]), cleanMoods(record(packed.moods)[entry.id]))
        const takeFaces = async (/** @type {any} */ faces, /** @type {any} */ before, /** @type {(name: string) => string} */ keyOf) => {
          const own = { ...record(before) }
          for (const [name, face] of Object.entries(record(faces))) {
            const key = keyOf(name)
            const saved = key ? await take(face, own[key]) : null
            if (saved) own[key] = saved
          }
          return Object.keys(own).length ? own : null
        }
        if (moods.length) closet.moods[entry.id] = moods
        const own = await takeFaces(record(packed.own)[entry.id], closet.own[entry.id], idOf)
        if (own) closet.own[entry.id] = own
        for (const { id } of entry.wardrobe ?? []) {
          const worn = await takeFaces(record(record(packed.dressed)[entry.id])[id], record(closet.dressed[entry.id])[id], key => (MOOD_ID.test(key) ? idOf(key) : isFaceKey(key) ? key : ''))
          if (worn) closet.dressed[entry.id] = { ...record(closet.dressed[entry.id]), [id]: worn }
        }
      }
      if (manifest.closet) await writeCloset(store.dirs, cardId, closet)
    }

    if (parts.has('scenes') && Array.isArray(manifest.scenes)) {
      const kept = (await readJsonFile(at(cardId, 'scenes.json'), null))?.scenes
      const scenes = Array.isArray(kept) ? [...kept] : []
      for (const scene of manifest.scenes) {
        if (!ENTRY.test(scene?.id ?? '') || !clip(scene.name, 80)) continue
        const data = FILE.test(scene.file ?? '') ? await image(`scenes/${scene.file}`, MAX_PICTURE) : null
        if (!data) continue
        const index = scenes.findIndex(old => old.id === scene.id)
        if (index < 0 && scenes.length >= MAX_SCENES) break
        await put('scenes', scene.file, data)
        const saved = { id: scene.id, name: clip(scene.name, 80), aliases: (Array.isArray(scene.aliases) ? scene.aliases : []).map((/** @type {unknown} */ alias) => clip(alias, 80)).filter(Boolean).slice(0, 12), file: scene.file, prompt: clip(scene.prompt, 4000), backend: clip(scene.backend, 40), source: clip(scene.source, 20), at: clip(scene.at, 40), updatedAt: clip(scene.updatedAt, 40) }
        if (index < 0) scenes.push(saved)
        else scenes[index] = saved
        arrived.scenes++
      }
      if (arrived.scenes) await writeJson(at(cardId, 'scenes.json'), { scenes })
    }

    // 卡的 CG: a group of a name the card has takes its place (card-cgs.mjs bring), one group at a time.
    if (parts.has('cgs') && cgs && Array.isArray(manifest.cgs)) {
      for (const group of manifest.cgs) {
        const read = async (/** @type {any} */ list) => {
          /** @type {Buffer[]} */
          const out = []
          for (const file of Array.isArray(list) ? list : []) {
            const data = CG_FILE.test(file ?? '') ? await pack.file(`cgs/${file}`, /\.(mp4|webm)$/.test(file) ? MAX_CG_VIDEO_BYTES : MAX_PICTURE) : null
            if (data && cgKind(data)) out.push(data)
          }
          return out
        }
        const pictures = await read(group?.pictures)
        // 卡的画风: the group in other styles (with no pictures of its own: added to the group the card has).
        /** @type {Record<string, Buffer[]>} */
        const styles = {}
        for (const [id, list] of Object.entries(record(group?.styles))) if (STYLE_ID.test(id)) styles[id] = await read(list)
        arrived.cgs += (await cgs.bring(cardId, [{ name: clip(group?.name, 40), aliases: Array.isArray(group?.aliases) ? group.aliases : [], note: clip(group?.note, 80), motion: typeof group?.motion === 'string' ? group.motion : undefined, when: group?.when ?? null, keys: Array.isArray(group?.keys) ? group.keys : [], pictures, styles }])).pictures
      }
    }

    // 卡的画风 (plans/37): the pack's styles put into the card's (the same id replaced, new ones last), with the pictures;
    // `beside` tells a 画风包's style from the card's own.
    if (artStyles && (parts.has('sprites') || parts.has('cgs') || parts.has('images')) && (Array.isArray(manifest.styles) || typeof manifest.styleVar === 'string')) {
      arrived.styles = (await artStyles.merge(cardId, { var: typeof manifest.styleVar === 'string' ? manifest.styleVar : '', styles: Array.isArray(manifest.styles) ? manifest.styles : [] }, stylesBeside(manifest, parts))).styles.length
    }

    // 表情包: a member's pack in the zip takes the place of the one they had, with the pictures that came.
    if (parts.has('stickers')) {
      const packs = await readStickers(store.dirs, cardId).catch(() => ({}))
      for (const [entryId, value] of Object.entries(record(manifest.stickers))) {
        if (!isRosterId(entryId) || !ids.has(entryId)) continue
        const pack = cleanPack(value)
        for (const item of pack.items) {
          // Being drawn where it was exported is nothing here: no queue of this app's has it.
          for (const key of ['state', 'error']) delete item[key]
          const data = item.file ? await file(`stickers/${item.file}`, MAX_STICKER) : null
          const kind = data ? imageKind(data) || (data.subarray(0, 4).toString('latin1') === 'GIF8' ? 'gif' : '') : ''
          if (kind && item.file.endsWith(`.${kind}`)) {
            await put('stickers', item.file, /** @type {Buffer} */ (data))
            arrived.stickers++
          } else for (const key of ['file', 'source', 'backend', 'at']) delete item[key]
        }
        // The pictures of the pack it takes the place of, that the new one does not use, go with it.
        const kept = new Set(pack.items.map(item => item.file).filter(Boolean))
        for (const item of packs[entryId]?.items ?? []) if (STICKER_FILE.test(item.file ?? '') && !kept.has(item.file)) await rm(at(cardId, 'stickers', item.file), { force: true })
        packs[entryId] = pack
      }
      await writeJson(at(cardId, 'stickers.json'), { packs })
    }

    if (parts.has('cover')) {
      const data = await image('cover.jpg', MAX_REF, ['jpg'])
      if (data) {
        await writeFile(store.coverArtPath(cardId), data)
        card = await store.getCard(cardId)
        card.coverArt = Date.now()
        await store.saveCard(card)
        arrived.cover = true
      }
    }

    if (parts.has('look') && look) {
      /** @type {{ token: string, data: Buffer, item: any }[]} */
      const entries = []
      for (const [token, item] of Object.entries(record(manifest.look))) {
        if (!FILE.test(item?.file ?? '')) continue
        const data = await image(`look/${item.file}`, MAX_PICTURE)
        if (data) entries.push({ token, data, item })
      }
      arrived.look = await look.unpack(cardId, entries)
    }

    // 界面图: the pack's set takes the place of the one the card has (a newer version's own, or one inherited).
    if (parts.has('images') && images && manifest.images && typeof manifest.images === 'object' && !Array.isArray(manifest.images)) {
      /** @type {{ name: string, read: () => Promise<Buffer | null> }[]} */
      const entries = []
      // Read one at a time as each is written (images.replace), not all held at once.
      for (const [name, picture] of Object.entries(cleanImageIndex(manifest.images))) {
        if (IMAGE_FILE.test(picture)) entries.push({ name, read: () => image(`images/${picture}`, MAX_IMAGE_BYTES) })
      }
      arrived.images = await images.replace(cardId, entries)
    }

    // 附带文件: the same, each there (checkFiles).
    if (parts.has('files') && cardFiles) {
      arrived.files = await cardFiles.replace(cardId, Object.entries(record(manifest.files)).map(([name, packed]) => ({
        name,
        ext: packed.slice(packed.lastIndexOf('.') + 1).toLowerCase(),
        read: async () => {
          const data = await file(`files/${packed}`, MAX_FILE_BYTES)
          if (!data) throw httpError(400, msg`附带文件「${name}」读不出来，包可能坏了`)
          return data
        },
      })))
    }

    if (parts.has('rules') && await gameplayBooks.apply(cardId, manifest)) arrived.rules = true

    if (parts.has('foes')) {
      // Only the foes the card's rule book knows: the book came with the card file.
      const known = record((await rulebooks.read(cardId).catch(() => null))?.foes)
      for (const [name, picture] of Object.entries(record(manifest.foes))) {
        if (!Object.hasOwn(known, name) || !FILE.test(picture ?? '')) continue
        const data = await image(`foes/${picture}`, MAX_PICTURE)
        if (!data) continue
        await rulebooks.setFoePicture(cardId, name, data)
        arrived.foes++
      }
    }

    if (parts.has('skills')) {
      for (const [name, picture] of Object.entries(record(manifest.skills)).slice(0, MAX_SKILL_PICTURES)) {
        if (!clip(name, 40) || !FILE.test(picture ?? '')) continue
        const data = await image(`skills/${picture}`, MAX_PICTURE)
        if (!data) continue
        await rulebooks.setSkillPicture(cardId, name, data)
        arrived.skills++
      }
    }

    if (parts.has('regex') && Array.isArray(manifest.regexSets)) {
      for (const packed of manifest.regexSets.slice(0, MAX_SETS)) {
        // What the file says about the workshop is dropped; the server marks (第七次复核 U2, U3).
        const scripts = marked(cleanScripts(withoutMarks(Array.isArray(packed?.scripts) ? packed.scripts : [])), /^[0-9a-f]{64}$/.test(workshopPrint) ? workshopPrint : '')
        if (!scripts.length) continue
        // The same set already here (imported with another card of the same author) is attached, not doubled.
        const same = (await store.getRegexSets()).find(set => set.name === clip(packed.name, 200) && scriptsKey(set.scripts) === scriptsKey(scripts))
        const set = same ?? (await regex.createSet({ name: clip(packed.name, 200), description: clip(packed.description, 2000), scripts }))
        if (!set.cardIds.includes(cardId)) await regex.setCards(set.id, [...set.cardIds, cardId])
        arrived.regexSets++
      }
    }
    return arrived
  }

  return { survey, build, read, restore }
}
