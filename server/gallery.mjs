// 图库: every picture drawn or uploaded, across cards and chats, in one list to look through and export.
// The pictures stay where they are (a chat's 配图 and CG in media/<chat>, a card's 背景 and 立绘 with the card);
// this only reads them. Chats are read once each until they change: the list of a few hundred long chats
// would otherwise be read whole every time 图库 opens.
import { readFile, readdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'
import { crcOf, zipParts } from './update/zip.mjs'
import { dropImage } from './draw-history.mjs'
import { unpackChat } from './chat-form.mjs'
import { readArtStyles } from './art-styles.mjs'
import { baseStyle, hasStyles, stylesOf, styleName } from '../web/shared/art-styles.js'

/** The app's own expressions as an outfit's picture of one is named. */
const faceNames = () => ({ smile: msg`微笑`, happy: msg`开心`, shy: msg`害羞`, angry: msg`生气`, sad: msg`难过`, surprised: msg`惊讶`, thinking: msg`思考` })

// The card's CG may be a short video (动态 CG, card-cgs.mjs): listed, exported and deleted like a picture.
const FILE = /^[\w-]{1,80}\.(png|jpg|jpeg|webp|mp4|webm)$/
// At most this many in one export, and this many bytes (the pictures are held in memory until the zip is fetched).
const MAX_EXPORT = 2000
const MAX_EXPORT_BYTES = 600 * 1024 * 1024
const KINDS = ['reply', 'scene', 'sprite', 'cg', 'foe']

/** A name for a folder or a file in the zip: no path separators or characters Windows refuses. */
const safeName = (text, fallback) => String(text ?? '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 60) || fallback

// What of a card its pictures are named by: kept by the store, so opening 图库 does not read every card whole again.
const castOf = card => ({ id: card.id, name: card.name, media: { roster: (card.media?.roster ?? []).map(({ id, name, wardrobe }) => ({ id, name, wardrobe })) } })

/**
 * @param scenes - createScenes(): a card's 背景 (list) and 立绘 (sprites).
 * @param media - createMedia(): a chat's pictures (readImage).
 * @param cgs - createCardCgs(): a card's own CG (card-cgs.mjs), in groups.
 * @param rulebooks - createRulebooks() (game.mjs): the 敌人图鉴's pictures.
 */
export function createGallery(store, { scenes, media, cgs = null, rulebooks = null }) {
  store.keepOfCards(castOf)
  // chat file → { mtimeMs, size, chat: { id, cardId, title, updatedAt }, images: [{ file, prompt, at, backend }] }
  const chatCache = new Map()

  async function chatPictures() {
    let names = []
    try {
      names = await readdir(store.dirs.chats)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
    const out = []
    const present = new Set()
    for (const name of names) {
      if (!name.endsWith('.json')) continue
      const file = path.join(store.dirs.chats, name)
      present.add(file)
      const info = await stat(file).catch(() => null)
      if (!info) continue
      let kept = chatCache.get(file)
      if (!kept || kept.mtimeMs !== info.mtimeMs || kept.size !== info.size) {
        let chat
        try {
          chat = unpackChat(JSON.parse(await readFile(file, 'utf8')))
        } catch {
          continue // being written, or broken: the chat list says so, not this
        }
        const images = []
        for (const node of Object.values(chat.nodes ?? {})) {
          for (const image of node?.media?.images ?? []) {
            if (FILE.test(image?.file ?? '')) images.push({ file: image.file, prompt: String(image.prompt ?? ''), at: String(image.at ?? ''), backend: String(image.backend ?? '') })
          }
        }
        kept = { mtimeMs: info.mtimeMs, size: info.size, chat: { id: chat.id, cardId: chat.cardId, title: String(chat.title ?? ''), trial: Boolean(chat.trial) }, images }
        chatCache.set(file, kept)
      }
      if (kept.images.length && !kept.chat.trial) out.push(kept)
    }
    for (const file of chatCache.keys()) if (!present.has(file)) chatCache.delete(file)
    return out
  }

  /**
   * Every picture, newest first: { id, kind ('reply' 配图和 CG, 'scene' 背景, 'sprite' 立绘和表情, 'cg' 卡的 CG, 'foe' 敌人图鉴的立绘), cardId, cardName,
   * chatId, chatTitle, name, src, prompt, at }; a 立绘 or expression also says whose (entryId) and which face
   * ('neutral' for the 立绘 itself), for the 立绘 list. 换装间 (plans/85): a 表情 or 动作 of the player's own has its
   * mood's id for a face, its name in `faceName`; a face in an outfit also has `outfitId`, `outfit` and which one it is
   * in `dressed`. `id` is what export takes.
   */
  async function list() {
    const cards = (await store.listCardSummaries(castOf).catch(() => [])).flatMap(row => (row.summary ? [row.summary] : []))
    const cardName = new Map(cards.map(card => [card.id, card.name]))
    const items = []
    for (const { chat, images } of await chatPictures()) {
      for (const image of images) {
        items.push({ id: `reply:${chat.id}:${image.file}`, kind: 'reply', cardId: chat.cardId, cardName: cardName.get(chat.cardId) ?? '', chatId: chat.id, chatTitle: chat.title, name: '', src: `/api/media/${chat.id}/${image.file}`, prompt: image.prompt, at: image.at })
      }
    }
    // A card's two lists read together, a few cards at a time: one after another, a few hundred cards took seconds.
    const read = []
    for (let i = 0; i < cards.length; i += 16) {
      read.push(...(await Promise.all(cards.slice(i, i + 16).map(async card => [card, await scenes.list(card.id).catch(() => null), await scenes.sprites(card.id).catch(() => null), cgs ? await cgs.read(card.id).catch(() => []) : [], rulebooks ? await rulebooks.foePictures(card.id).catch(() => []) : [], await readArtStyles(store.dirs, card.id).catch(() => null)]))))
    }
    for (const [card, placeList, cast, groups, foes, art] of read) {
      // 卡的画风 (plans/37): of a card with a few, each 立绘 and CG says which style it is in (`style`, `styleName`),
      // those in another style listed beside the card's own (`hasStyles` on that one: deleted, it takes them with it).
      const styled = hasStyles(art)
      const styleOf = id => (styled ? { style: id, styleName: styleName(art, id) } : {})
      const own = styleOf(baseStyle(art))
      const sprite = (item, picture) => {
        items.push({ ...item, id: `sprite:${card.id}:${picture.file}`, src: `/api/sprites/${card.id}/${picture.file}`, prompt: String(picture.prompt ?? ''), at: String(picture.updatedAt ?? ''), ...own, ...(styled && Object.keys(stylesOf(picture)).length ? { hasStyles: true } : {}) })
        if (styled) for (const [id, other] of Object.entries(stylesOf(picture))) items.push({ ...item, id: `sprite:${card.id}:${other.file}`, src: `/api/sprites/${card.id}/${other.file}`, prompt: '', at: String(other.updatedAt ?? picture.updatedAt ?? ''), ...styleOf(id) })
      }
      for (const foe of foes) {
        items.push({ id: `foe:${card.id}:${foe.file}`, kind: 'foe', cardId: card.id, cardName: card.name, chatId: '', chatTitle: '', name: foe.name, who: foe.name, src: `/api/foes/${card.id}/${foe.file}`, prompt: foe.looks, at: foe.at })
      }
      for (const group of groups) {
        const sets = [[baseStyle(art), Array.isArray(group?.pictures) ? group.pictures : []], ...(styled ? Object.entries(group?.styles ?? {}).filter(([id, list]) => id !== baseStyle(art) && Array.isArray(list)) : [])]
        for (const [style, pictures] of sets) {
          pictures.forEach((picture, i) => {
            if (!FILE.test(picture?.file ?? '')) return
            items.push({ id: `cg:${card.id}:${picture.file}`, kind: 'cg', cardId: card.id, groupId: String(group.id ?? ''), cardName: card.name, chatId: '', chatTitle: '', name: pictures.length > 1 ? `${group.name} ${i + 1}` : String(group.name ?? ''), group: String(group.name ?? ''), src: `/api/cgs/${card.id}/${picture.file}`, prompt: String(group.note ?? ''), at: String(picture.at ?? group.at ?? ''), ...styleOf(style) })
          })
        }
      }
      for (const scene of placeList?.scenes ?? []) {
        if (!FILE.test(scene?.file ?? '')) continue
        items.push({ id: `scene:${card.id}:${scene.file}`, kind: 'scene', cardId: card.id, sceneId: String(scene.id ?? ''), cardName: card.name, chatId: '', chatTitle: '', name: String(scene.name ?? ''), src: `/api/scenes/${card.id}/${scene.file}`, prompt: String(scene.prompt ?? ''), at: String(scene.updatedAt ?? scene.at ?? '') })
      }
      // 自选背景 (scenes.mjs): the picture the player picked for the card, a background like the others.
      if (FILE.test(placeList?.own?.file ?? '')) {
        items.push({ id: `scene:${card.id}:${placeList.own.file}`, kind: 'scene', own: true, cardId: card.id, sceneId: '', cardName: card.name, chatId: '', chatTitle: '', name: msg`自选背景`, src: `/api/scenes/${card.id}/${placeList.own.file}`, prompt: '', at: placeList.own.at })
      }
      if (!cast) continue
      const names = new Map((card.media?.roster ?? []).map(entry => [entry.id, entry.name]))
      for (const [entryId, picture] of Object.entries(cast.sprites ?? {})) {
        sprite({ kind: 'sprite', cardId: card.id, cardName: card.name, chatId: '', chatTitle: '', name: names.get(entryId) ?? '', entryId, who: names.get(entryId) ?? '', face: 'neutral' }, picture)
      }
      // 衣柜's: one per outfit.
      for (const [entryId, own] of Object.entries(cast.outfits ?? {})) {
        const wardrobe = card.media?.roster?.find(entry => entry.id === entryId)?.wardrobe ?? []
        for (const [outfitId, picture] of Object.entries(own)) {
          const outfit = wardrobe.find(one => one.id === outfitId)?.name ?? ''
          sprite({ kind: 'sprite', cardId: card.id, cardName: card.name, chatId: '', chatTitle: '', name: `${names.get(entryId) ?? ''}·${outfit}`, entryId, who: names.get(entryId) ?? '', face: `outfit:${outfitId}`, outfitId, outfit }, picture)
        }
      }
      for (const [entryId, faces] of Object.entries(cast.expressions ?? {})) {
        for (const [face, picture] of Object.entries(faces)) {
          sprite({ kind: 'sprite', cardId: card.id, cardName: card.name, chatId: '', chatTitle: '', name: `${names.get(entryId) ?? ''}·${face}`, entryId, who: names.get(entryId) ?? '', face }, picture)
        }
      }
      // 换装间 (plans/85): the player's own 表情 and 动作, and each outfit's faces, by person, outfit and name.
      const { moods = {}, own: ownFaces = {}, dressed = {} } = cast.closet ?? {}
      const words = faceNames()
      const moodName = (entryId, face) => (moods[entryId] ?? []).find(mood => mood.id === face)?.name ?? ''
      for (const [entryId, faces] of Object.entries(ownFaces)) {
        const who = names.get(entryId) ?? ''
        for (const [face, picture] of Object.entries(faces)) {
          const faceName = moodName(entryId, face)
          sprite({ kind: 'sprite', cardId: card.id, cardName: card.name, chatId: '', chatTitle: '', name: `${who}·${faceName}`, entryId, who, face, faceName }, picture)
        }
      }
      for (const [entryId, worn] of Object.entries(dressed)) {
        const who = names.get(entryId) ?? ''
        const wardrobe = card.media?.roster?.find(entry => entry.id === entryId)?.wardrobe ?? []
        for (const [outfitId, faces] of Object.entries(worn)) {
          const outfit = wardrobe.find(one => one.id === outfitId)?.name ?? ''
          for (const [face, picture] of Object.entries(faces)) {
            const faceName = words[face] ?? moodName(entryId, face)
            sprite({ kind: 'sprite', cardId: card.id, cardName: card.name, chatId: '', chatTitle: '', name: `${who}·${outfit}·${faceName}`, entryId, who, face: `dressed:${outfitId}:${face}`, faceName, outfitId, outfit, dressed: face }, picture)
          }
        }
      }
    }
    items.sort((a, b) => b.at.localeCompare(a.at))
    return { items }
  }

  /** The bytes of one picture by its id, or null when it is gone. */
  async function read(id) {
    const [kind, owner, file] = String(id).split(':')
    if (!KINDS.includes(kind) || !/^[\w-]{1,64}$/.test(owner ?? '') || !FILE.test(file ?? '')) return null
    try {
      if (kind === 'reply') return await media.readImage(owner, file)
      if (kind === 'scene') return (await scenes.readPicture(owner, file))?.data ?? null
      if (kind === 'cg') return (await cgs?.readPicture(owner, file))?.data ?? null
      if (kind === 'foe') return (await rulebooks?.readFoePicture(owner, file))?.data ?? null
      return (await scenes.readSprite(owner, file))?.data ?? null
    } catch {
      return null
    }
  }

  /**
   * A zip of the pictures `ids` names, in folders by card and kind (配图 of a chat under its title), each file named
   * by its date or name. → { parts, size, count, missing }: the zip in pieces to write one after another.
   */
  async function exportZip(ids) {
    const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(String))]
    if (!wanted.length) throw httpError(400, msg`没有选图`)
    if (wanted.length > MAX_EXPORT) throw httpError(400, msg`一次最多导出 ${MAX_EXPORT} 张`)
    const known = new Map((await list()).items.map(item => [item.id, item]))
    const folders = { reply: msg`配图和CG`, scene: msg`背景`, sprite: msg`立绘`, cg: msg`卡的CG`, foe: msg`敌人图鉴` }
    const entries = []
    const used = new Set()
    let missing = 0
    let total = 0
    for (const id of wanted) {
      const item = known.get(id)
      const data = item ? await read(id) : null
      if (!data) {
        missing++
        continue
      }
      const ext = id.split('.').pop()
      const card = safeName(item.cardName, item.cardId)
      const folder = item.kind === 'reply' ? `${card}/${folders.reply}/${safeName(item.chatTitle, item.chatId)}` : `${card}/${folders[item.kind]}`
      const stamp = item.at ? item.at.slice(0, 19).replace(/[T:]/g, '-') : ''
      const base = safeName([item.name, stamp].filter(Boolean).join(' '), id.split(':')[2].replace(/\.\w+$/, ''))
      let name = `${folder}/${base}.${ext}`
      for (let n = 2; used.has(name); n++) name = `${folder}/${base} (${n}).${ext}`
      used.add(name)
      total += data.length
      if (total > MAX_EXPORT_BYTES) throw httpError(413, msg`选的图太多了（超过 600MB），分几次导出`)
      entries.push({ name, data, crc: crcOf(data), when: item.at ? new Date(item.at) : new Date() })
      // The checksum of a big picture takes a while where zlib has none (the phone): a reply being written goes on.
      await new Promise(resolve => setImmediate(resolve))
    }
    if (!entries.length) throw httpError(404, msg`选的图都已经不在了`)
    return { ...zipParts(entries), count: entries.length, missing }
  }

  /**
   * 删除所选: each picture through the way it is deleted where it lives (a reply's picture with its old ones, a
   * background, a 立绘 or one of its expressions, a CG, a foe's picture). `forget(chatId, file)`: what else knew a reply's picture.
   * → { removed, missing }
   */
  async function remove(ids, { forget = async () => {} } = {}) {
    const wanted = [...new Set((Array.isArray(ids) ? ids : []).map(String))]
    if (!wanted.length) throw httpError(400, msg`没有选图`)
    const known = new Map((await list()).items.map(item => [item.id, item]))
    let removed = 0
    let missing = 0
    const replies = new Map()
    for (const id of wanted) {
      const item = known.get(id)
      if (!item) {
        missing++
        continue
      }
      const file = id.split(':')[2]
      if (item.kind === 'reply') {
        replies.set(item.chatId, [...(replies.get(item.chatId) ?? []), file])
        continue
      }
      try {
        if (item.own) await scenes.clearOwn(item.cardId)
        else if (item.kind === 'scene') await scenes.remove(item.cardId, item.sceneId)
        else if (item.kind === 'cg') await cgs.removePicture(item.cardId, item.groupId, file)
        // The foe stays in the bestiary, its looks and moves with it: only the picture goes.
        else if (item.kind === 'foe') await rulebooks.setFoePicture(item.cardId, item.name, null)
        // One in another of the card's styles: just that one (the card's own takes its other styles with it).
        else if (item.dressed) await scenes.removeDressed(item.cardId, item.entryId, item.outfitId, item.dressed, item.style ?? '')
        else if (item.outfitId) await scenes.removeOutfit(item.cardId, item.entryId, item.outfitId, item.style ?? '')
        else if (item.face === 'neutral') await scenes.removeSprite(item.cardId, item.entryId, item.style ?? '')
        else await scenes.removeExpression(item.cardId, item.entryId, item.face, item.style ?? '')
        removed++
      } catch {
        missing++
      }
    }
    for (const [chatId, files] of replies) {
      await store.withChat(chatId, async () => {
        const chat = await store.getChat(chatId)
        for (const file of files) {
          const node = Object.values(chat.nodes ?? {}).find(item => item?.media?.images?.some(image => image.file === file))
          if (!node) {
            missing++
            continue
          }
          const result = dropImage(node.media.images, file)
          node.media.images = result.images
          for (const gone of result.dropped) {
            await media.removeImage(chatId, gone.file)
            await forget(chatId, gone.file)?.catch?.(() => {})
          }
          removed++
        }
        await store.saveChat(chat)
      }).catch(() => {
        missing += files.length
      })
    }
    return { removed, missing }
  }

  return { list, read, exportZip, remove }
}
