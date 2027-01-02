// 场景图库 (视觉小说模式): a card's backgrounds, one per place, drawn once and
// reused in every chat on the card. cards/<id>/scenes.json lists them; the
// pictures are cards/<id>/scenes/<sceneId>-<6 hex>.<ext>, renamed with each new
// picture so the page can keep them cached for good. They stay out of
// card.media and roster/, which the media settings clean up on save.
// 立绘 the same way: one half-body picture per cast member (the roster entry's
// id), cards/<id>/sprites.json and cards/<id>/sprites/<entryId>-<6 hex>.<ext>;
// the page cuts the plain background out. Its expressions (表情差分) sit beside
// it in sprites.json under expressions: { entryId: { smile: {…} } }, pictures
// sprites/<entryId>-<expression>-<6 hex>.<ext>; they may exist for someone
// shown from their reference picture, with no 立绘 of their own. The other clothes
// of a 衣柜 too, under outfits: { entryId: { outfitId: {…} } }. One picture is
// drawn at a time per card, scene, sprite, expression or outfit.
// 换装间 (plans/85): the 表情 and 动作 a player added (moods), their pictures and each outfit's faces are in
// cards/<id>/closet.json (closet.mjs), never in sprites.json, which an app before 4.0.0 writes again without what it
// does not know; the pictures are in the same sprites/ folder, <entryId>-<moodId>-… and <entryId>-<outfitId>-<face>-….
// 自选背景: one picture the player picked for the card (from 图库 or their own file), shown in every place or only
// where no background has been drawn yet. cards/<id>/backdrop.json says which ({ file, scope, position, source, at }); the
// picture is a copy beside the scenes' (scenes/own-<6 hex>.<ext>), so the one it was picked from may go.
import { randomBytes } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { normalizePlace, placeKeys } from '../web/shared/vn.js'
import { EXPRESSIONS, FACE_WORDS } from '../web/shared/stage.js'
import { MOODS_MAX, MOOD_ID, MOOD_TAGS_MAX, WARDROBE_MAX, cleanCloset, cleanMoodName, closetPictures, moodNamed, newMoodId } from '../web/shared/closet.js'
import { LIVE_KINDS, cleanLive, liveEntries, liveFiles, validMouthBox } from '../web/shared/sprite-live.js'
import { baseStyle, stylesOf } from '../web/shared/art-styles.js'
import { pictureFiles, readArtStyles, spriteFiles } from './art-styles.mjs'
import { imageKind } from './appearance.mjs'
import { booksForCard } from './chats.mjs'
import { closetFile, keptPicture, rawCloset, writeCloset } from './closet.mjs'
import { cleanOutfitName } from './roster.mjs'
import { USUAL, USUAL_NAME } from './wear.mjs'
import { entryText } from './worldbook.mjs'
import { httpError, newId, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

const MAX_BYTES = 12 * 1024 * 1024
const MAX_SCENES = 200
const FILE = /^[\w-]{1,64}\.(png|jpg|webp)$/
const ENTRY = /^[\w-]{1,40}$/
const TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }
const clip = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/** A name and its aliases as kept: trimmed, no repeats, no alias equal to the name. */
function cleanNames(name, aliases) {
  const clean = clip(name, 40)
  if (!clean) throw httpError(400, msg`场景要有名字`)
  const seen = new Set([normalizePlace(clean)])
  const list = []
  for (const alias of Array.isArray(aliases) ? aliases : []) {
    const value = clip(alias, 40)
    const key = normalizePlace(value)
    if (!value || seen.has(key) || list.length >= 12) continue
    seen.add(key)
    list.push(value)
  }
  return { name: clean, aliases: list }
}

/** The card's worldbook text about a place (the card creator writes <place name="…"> entries). */
export function placeLore(books, place) {
  const want = normalizePlace(place)
  if (want.length < 2) return ''
  let best = null
  let bestScore = 0
  for (const book of books) {
    for (const entry of book.entries ?? []) {
      if (entry.enabled === false) continue
      let score = 0
      for (const key of [...(entry.keys ?? []), entry.comment]) {
        const k = normalizePlace(key)
        if (k.length < 2) continue
        if (k === want) score = Math.max(score, 3)
        else if (k.includes(want) || want.includes(k)) score = Math.max(score, 1)
      }
      if (!score) continue
      if (/<place\s+name=/i.test(entry.content)) score += 2
      if (score > bestScore) {
        best = entry
        bestScore = score
      }
    }
  }
  if (!best) return ''
  return entryText(best).replace(/<\/?place[^>]*>/gi, '').trim().slice(0, 1200)
}

/**
 * @param media - createMedia(): drawScenery draws a background.
 * @param history - createDrawHistory() (抽图历史): a picture drawn or uploaded
 *   over another keeps that one there; without it, it is deleted.
 * @param overlay - a sprites view's reader → the same with the pictures of the card's asset pack in it (native-assets.mjs
 *   nativeViews): what every change answers, and what is drawn from or copied, as the page has them.
 * @param remoteFile - (cardId, file) → { file: its path } of a picture in that pack, or null.
 */
export function createScenes(store, { media, history = null, overlay = read => read, remoteFile = async () => null }) {
  const listFile = cardId => path.join(store.dirs.cards, cardId, 'scenes.json')
  const dir = cardId => path.join(store.dirs.cards, cardId, 'scenes')
  const spriteFile = cardId => path.join(store.dirs.cards, cardId, 'sprites.json')
  const spriteDir = cardId => path.join(store.dirs.cards, cardId, 'sprites')
  // One change at a time per card; one picture being drawn per card.
  const locks = new Map()
  const drawing = new Map()

  async function read(cardId) {
    await store.needCard(cardId)
    const value = await readJsonFile(listFile(cardId), null)
    return Array.isArray(value?.scenes) ? value.scenes : []
  }

  /** fn(scenes) → { scenes, result }: run alone for this card, the list saved after (whole, never half a file). */
  function change(cardId, fn) {
    const run = (locks.get(cardId) ?? Promise.resolve()).then(async () => {
      const { scenes, result } = await fn(await read(cardId))
      await writeJson(listFile(cardId), { scenes })
      return result
    })
    locks.set(cardId, run.catch(() => {}))
    return run
  }

  async function writeImage(cardId, sceneId, buffer, folder = dir(cardId)) {
    const kind = imageKind(buffer)
    if (!kind) throw httpError(400, msg`场景图要是 PNG、JPG 或 WebP`)
    if (buffer.length > MAX_BYTES) throw httpError(400, msg`场景图太大（最多 12MB）`)
    const file = `${sceneId}-${randomBytes(3).toString('hex')}.${kind}`
    await mkdir(folder, { recursive: true })
    await writeFile(path.join(folder, file), buffer)
    return file
  }

  const dropFile = async (cardId, file, folder = dir(cardId)) => {
    if (file && FILE.test(file)) await rm(path.join(folder, file), { force: true })
  }

  /** A 立绘, 表情 or outfit picture's bytes, the card's own or its asset pack's; null when it is not there. */
  async function pictureBytes(cardId, file) {
    if (!FILE.test(file ?? '')) return null
    const own = await readFile(path.join(spriteDir(cardId), file)).catch(() => null)
    if (own) return own
    const found = await remoteFile(cardId, file)
    return found ? readFile(found.file).catch(() => null) : null
  }

  /**
   * A picture taken down for a new one: kept in 抽图历史 with what it was drawn with, else deleted.
   * @param shared - another record shows the same file (a 立绘's: keepOldSprite): a copy is kept, the file stays.
   */
  async function keepOld(cardId, slot, before, { folder = dir(cardId), shared = false } = {}) {
    if (!before?.file || !FILE.test(before.file)) return
    const from = path.join(folder, before.file)
    const how = { at: before.updatedAt ?? before.at, backend: before.backend, source: before.source, prompt: before.prompt }
    if (shared) {
      const buffer = history ? await readFile(from).catch(() => null) : null
      if (buffer) await history.push(cardId, slot, { buffer, ...how })
      return
    }
    if (!history) return dropFile(cardId, before.file, folder)
    await history.push(cardId, slot, { from, ...how })
  }

  /** Draws one picture for the card, or answers 409 while another is being drawn. */
  async function alone(cardId, label, fn) {
    if (drawing.has(cardId)) throw httpError(409, msg`这张卡正在画「${drawing.get(cardId)}」，等它画完`)
    drawing.set(cardId, label)
    try {
      return await fn()
    } finally {
      drawing.delete(cardId)
    }
  }

  const view = async cardId => ({ scenes: await read(cardId), own: await readOwn(cardId), drawing: drawing.get(cardId) ?? null })

  // ─── 自选背景 ───────────────────────────────────────────────────────
  const ownFile = cardId => path.join(store.dirs.cards, cardId, 'backdrop.json')

  // Which part of it shows where the screen cuts it (a wide picture on an upright phone): its left or top, the middle, its right or bottom.
  const OWN_POSITIONS = ['start', 'center', 'end']
  /** The card's 自选背景: { file, scope: 'all' | 'missing', position: 'start' | 'center' | 'end', source: 'gallery' | 'upload', at }, or null. */
  async function readOwn(cardId) {
    const kept = await readJsonFile(ownFile(cardId), null)
    if (!kept || !FILE.test(kept.file ?? '')) return null
    return { file: kept.file, scope: kept.scope === 'missing' ? 'missing' : 'all', position: OWN_POSITIONS.includes(kept.position) ? kept.position : 'center', source: kept.source === 'gallery' ? 'gallery' : 'upload', at: String(kept.at ?? '') }
  }

  /** fn() run alone for this card, after the changes before it. */
  function queued(cardId, fn) {
    const run = (locks.get(cardId) ?? Promise.resolve()).then(fn)
    locks.set(cardId, run.catch(() => {}))
    return run
  }

  /**
   * 自选背景 set or changed: a picture (`buffer`, or `image`: a data URL from the page) and where it is used
   * (`scope`: 'all' every place, 'missing' only places with no background of their own). With no picture, the
   * one already picked stays and only the scope or the position (`position`: which part shows) changes; a new
   * picture starts from the middle again unless told.
   */
  function setOwn(cardId, { buffer = null, image = '', scope, position, source = 'upload' } = {}) {
    const picture = buffer ?? (image ? decode(image) : null)
    return queued(cardId, async () => {
      await store.needCard(cardId)
      const before = await readOwn(cardId)
      if (!picture && !before) throw httpError(400, msg`先选一张图当背景`)
      const file = picture ? await writeImage(cardId, 'own', picture) : before.file
      const own = {
        file,
        scope: scope === 'missing' || scope === 'all' ? scope : before?.scope ?? 'all',
        position: OWN_POSITIONS.includes(position) ? position : picture ? 'center' : before.position,
        source: picture ? (source === 'gallery' ? 'gallery' : 'upload') : before.source,
        at: picture ? new Date().toISOString() : before.at,
      }
      await writeJson(ownFile(cardId), own)
      if (picture && before && before.file !== file) await dropFile(cardId, before.file)
      return view(cardId)
    })
  }

  /** 取消自选: the picture goes; the places show their own backgrounds again. */
  function clearOwn(cardId) {
    return queued(cardId, async () => {
      await store.needCard(cardId)
      const before = await readOwn(cardId)
      await rm(ownFile(cardId), { force: true })
      if (before) await dropFile(cardId, before.file)
      return view(cardId)
    })
  }

  /**
   * A picture for a place, or a new one for a scene (sceneId). A place whose
   * name or alias is already a scene returns that scene without drawing.
   * @param options.prompt - draw from this prompt instead of asking the helper.
   * @param options.rewrite - a scene drawn again gets a new prompt (else it keeps its own).
   * @param options.aliases - other names of a new place (一键画地点: the one it was listed under, renamed before drawing):
   *   kept with it, so the list knows it has a picture, and its worldbook text found by them too.
   * @param options.passage - 画这一轮的场景: the helper reads this reply and names the place;
   *   always a new scene, the place given (if any) its alias, so it is the one used there from now on.
   */
  // options.shape: 'landscape' (the default) or 'portrait' (背景画成竖版, for a phone held upright).
  async function draw(cardId, { place = '', aliases = [], sceneId = '', prompt = '', rewrite = false, passage = '', choice = {}, shape = 'landscape' } = {}, signal) {
    const scenes = await read(cardId)
    const existing = sceneId ? scenes.find(s => s.id === sceneId) : null
    if (sceneId && !existing) throw httpError(404, msg`没有这个场景`)
    // A place with nothing to tell it by (???, ……) is none: a scene named so could never be found again.
    const given = normalizePlace(place) ? clip(place, 40) : ''
    const story = existing ? '' : clip(passage, 4000)
    const name = existing?.name ?? given
    if (!name && !story) throw httpError(400, msg`要画哪个地点？`)
    if (!existing) {
      const same = !story && scenes.find(s => placeKeys(s).includes(normalizePlace(name)))
      if (same) return { scene: same, scenes, drawn: false }
      if (scenes.length >= MAX_SCENES) throw httpError(400, msg`场景太多了（最多 ${MAX_SCENES} 个），先删掉一些`)
    }
    return alone(cardId, name || msg`这一轮的场景`, async () => {
      const card = await store.getCard(cardId)
      const books = name ? await booksForCard(store, card) : []
      const others = existing || story ? [] : (Array.isArray(aliases) ? aliases : []).filter(alias => typeof alias === 'string')
      const lore = name ? [name, ...others].reduce((found, one) => found || placeLore(books, one), '') : ''
      const picture = await media.drawScenery({ cardId, place: name, lore, passage: story, prompt: clip(prompt, 2000) || (existing && !rewrite ? existing.prompt : ''), choice, shape: shape === 'portrait' ? 'portrait' : 'landscape' }, signal)
      const id = existing?.id ?? newId()
      const file = await writeImage(cardId, id, picture.buffer)
      const now = new Date().toISOString()
      const result = await change(cardId, async list => {
        const before = list.find(s => s.id === id)
        let fresh = { id, ...cleanNames(name, others), at: now }
        if (!before && story) {
          // The helper's name for the place; a second picture of a place gets a number.
          const base = clip(picture.place, 40) || name || msg`这一轮的场景`
          const taken = new Set(list.flatMap(placeKeys))
          let named = base
          for (let n = 2; taken.has(normalizePlace(named)); n++) named = `${base}（${n}）`
          fresh = { id, ...cleanNames(named, given ? [given] : []), at: now }
        }
        const scene = { ...(before ?? fresh), file, prompt: picture.prompt, backend: picture.backend, source: 'drawn', updatedAt: now }
        if (before) await keepOld(cardId, `scene:${id}`, before)
        return { scenes: before ? list.map(s => (s.id === id ? scene : s)) : [...list, scene], result: scene }
      })
      return { scene: result, scenes: await read(cardId), drawn: true, ...(picture.note ? { note: picture.note } : {}) }
    })
  }

  /** A scene added by hand, with a picture from the page (a data URL) or none yet. */
  function add(cardId, { name, aliases, image } = {}) {
    const names = cleanNames(name, aliases)
    return change(cardId, async list => {
      if (list.length >= MAX_SCENES) throw httpError(400, msg`场景太多了（最多 ${MAX_SCENES} 个），先删掉一些`)
      const id = newId()
      const now = new Date().toISOString()
      const file = image ? await writeImage(cardId, id, decode(image)) : ''
      const scene = { id, ...names, file, prompt: '', backend: '', source: file ? 'upload' : '', at: now, updatedAt: now }
      return { scenes: [...list, scene], result: scene }
    }).then(async scene => ({ scene, ...(await view(cardId)) }))
  }

  function update(cardId, sceneId, { name, aliases } = {}) {
    return change(cardId, async list => {
      const before = list.find(s => s.id === sceneId)
      if (!before) throw httpError(404, msg`没有这个场景`)
      const scene = { ...before, ...cleanNames(name ?? before.name, aliases ?? before.aliases), updatedAt: new Date().toISOString() }
      return { scenes: list.map(s => (s.id === sceneId ? scene : s)), result: scene }
    }).then(async scene => ({ scene, ...(await view(cardId)) }))
  }

  function setImage(cardId, sceneId, image) {
    const buffer = decode(image)
    return change(cardId, async list => {
      const before = list.find(s => s.id === sceneId)
      if (!before) throw httpError(404, msg`没有这个场景`)
      const file = await writeImage(cardId, sceneId, buffer)
      await keepOld(cardId, `scene:${sceneId}`, before)
      const scene = { ...before, file, source: 'upload', updatedAt: new Date().toISOString() }
      return { scenes: list.map(s => (s.id === sceneId ? scene : s)), result: scene }
    }).then(async scene => ({ scene, ...(await view(cardId)) }))
  }

  function remove(cardId, sceneId) {
    return change(cardId, async list => {
      const before = list.find(s => s.id === sceneId)
      if (before) await dropFile(cardId, before.file)
      return { scenes: list.filter(s => s.id !== sceneId), result: null }
    }).then(async () => {
      // Its old pictures go with it.
      await history?.drop(cardId, slot => slot === `scene:${sceneId}`)
      return view(cardId)
    })
  }

  /** → { data, type }, or null. */
  async function readPicture(cardId, file) {
    if (!FILE.test(file)) return null
    try {
      return { data: await readFile(path.join(dir(cardId), file)), type: TYPES[file.split('.').pop()] }
    } catch {
      return null
    }
  }

  // ─── 立绘: one picture per cast member ───────────────────────────────

  /**
   * What sprites.json and closet.json have of members still on the roster: { sprites: { entryId: { file, backend,
   * source, updatedAt } }, expressions: { entryId: { smile: { … } } }, outfits, moods, own, dressed (web/shared/closet.js) },
   * and `cast`, that roster.
   */
  async function readPictures(cardId, { whole = false } = {}) {
    const [value, closet] = await Promise.all([readJsonFile(spriteFile(cardId), null), rawCloset(store.dirs, cardId)])
    // No 立绘 yet: nothing to ask of the card (图库 looks at every card's), but where the cast itself is wanted (`whole`).
    if (!value && !closet && !whole) {
      await store.needCard(cardId)
      return { sprites: {}, expressions: {}, outfits: {}, moods: {}, own: {}, dressed: {}, cast: [] }
    }
    const card = await store.getCard(cardId)
    const cast = card.media?.roster ?? []
    const ids = new Set(cast.map(entry => entry.id))
    const picture = value => FILE.test(value?.file ?? '')
    // 立绘微动's extra pictures (plans/31): only file names the app would write. 卡的画风 (plans/37): the same picture
    // in the card's other styles, each kept the same way.
    const kept = keptPicture
    const sprites = Object.fromEntries(Object.entries(value?.sprites ?? {}).filter(([id, sprite]) => ids.has(id) && picture(sprite)).map(([id, sprite]) => [id, kept(sprite)]))
    const expressions = {}
    for (const [id, faces] of Object.entries(value?.expressions ?? {})) {
      if (!ids.has(id) || !faces || typeof faces !== 'object') continue
      const own = Object.fromEntries(Object.entries(faces).filter(([name, face]) => EXPRESSIONS.includes(name) && name !== 'neutral' && picture(face)).map(([name, face]) => [name, kept(face)]))
      if (Object.keys(own).length) expressions[id] = own
    }
    // One per outfit of the 衣柜 (roster.mjs wardrobe), as long as it is in there.
    const outfits = {}
    for (const entry of cast) {
      const own = Object.fromEntries((entry.wardrobe ?? []).map(item => [item.id, value?.outfits?.[entry.id]?.[item.id]]).filter(([, drawn]) => picture(drawn)).map(([id, drawn]) => [id, kept(drawn)]))
      if (Object.keys(own).length) outfits[entry.id] = own
    }
    return { sprites, expressions, outfits, ...cleanCloset(closet, cast, kept), cast }
  }

  // The change under way per card (changeSprites): { all: the records, gone: the files let go of, closet: write
  // closet.json whether or not fn changed it }.
  const changing = new Map()

  /**
   * fn({ sprites, expressions, outfits, moods, own, dressed, cast }) changes them in place (not `cast`), alone for this
   * card; sprites.json is saved after, closet.json only when it changed, then the files let go of (dropPicture) deleted,
   * but for one another record of either file still shows: a pack may give two records one file. Nothing is deleted when
   * fn or a write fails, and closet.json is put back as it was when sprites.json could not follow it.
   * @param options.closetOnly - nothing of sprites.json changes (a mood, a picture of one, an outfit's face): it is not written.
   */
  function changeSprites(cardId, fn, { closetOnly = false } = {}) {
    const key = `${cardId}:sprites`
    const run = (locks.get(key) ?? Promise.resolve()).then(async () => {
      const before = await rawCloset(store.dirs, cardId)
      const all = await readPictures(cardId, { whole: true })
      const closetNow = () => ({ moods: all.moods, own: all.own, dressed: all.dressed })
      const was = JSON.stringify(closetNow())
      const gone = new Set()
      const state = { all, gone, closet: false }
      changing.set(cardId, state)
      try {
        const result = await fn(all)
        const closetChanged = state.closet || JSON.stringify(closetNow()) !== was
        if (closetChanged) await writeCloset(store.dirs, cardId, closetNow())
        if (!closetOnly) {
          try {
            await writeJson(spriteFile(cardId), { sprites: all.sprites, expressions: all.expressions, outfits: all.outfits })
          } catch (error) {
            if (closetChanged) await (before ? writeJson(closetFile(store.dirs, cardId), before) : rm(closetFile(store.dirs, cardId), { force: true })).catch(() => {})
            throw error
          }
        }
        const used = new Set(spriteFiles(all))
        for (const file of gone) if (!used.has(file)) await dropFile(cardId, file, spriteDir(cardId))
        return result
      } finally {
        changing.delete(cardId)
      }
    })
    locks.set(key, run.catch(() => {}))
    return run
  }

  /**
   * The pictures of outfits taken out of the 衣柜 (or whose wearer left the 名册) go with them, once the card's cast is
   * saved; so do those outfits' faces, and the moods of someone who left.
   */
  function dropGoneOutfits(cardId) {
    return changeSprites(cardId, async all => {
      const { outfits } = all
      const kept = await rawCloset(store.dirs, cardId)
      if (kept) {
        const shown = new Set(closetPictures(all).flatMap(pictureFiles))
        for (const picture of closetPictures(kept)) if (!shown.has(picture?.file)) dropPicture(cardId, picture)
        changing.get(cardId).closet = Object.keys(kept.moods ?? {}).some(id => !all.moods[id]) || closetPictures(kept).length !== closetPictures(all).length
      }
      const had = (await readJsonFile(spriteFile(cardId), null))?.outfits ?? {}
      for (const [entryId, own] of Object.entries(had)) {
        for (const [outfitId, picture] of Object.entries(own ?? {})) {
          if (!outfits[entryId]?.[outfitId] && FILE.test(picture?.file ?? '')) dropPicture(cardId, picture)
        }
      }
    })
  }

  /**
   * A 立绘, 表情 or outfit taken away (inside changeSprites): its file and its 立绘微动 extra pictures, and the same
   * picture in the card's other styles, deleted once the change is saved.
   */
  function dropPicture(cardId, picture) {
    for (const file of pictureFiles(picture)) changing.get(cardId).gone.add(file)
  }

  /** keepOld for a 立绘, 表情 or outfit (inside changeSprites); its other styles stay with the new one. */
  async function keepOldSprite(cardId, slot, before) {
    const { all, gone } = changing.get(cardId)
    // A 立绘's extra pictures were made for it: they go with it, never into 抽图历史.
    for (const file of liveFiles(before)) gone.add(file)
    const shared = spriteFiles(all).filter(file => file === before?.file).length > 1
    await keepOld(cardId, slot, before, { folder: spriteDir(cardId), shared })
  }

  // ─── 卡的画风 (plans/37): a picture in another of the card's styles ─────────

  /** The style a picture is put in: '' for the card's own (the record itself), else one of its other styles. */
  async function styleSlot(cardId, style) {
    if (!style) return ''
    const art = await readArtStyles(store.dirs, cardId)
    if (!art.styles.some(item => item.id === style)) throw httpError(400, msg`这张卡没有这种画风`)
    return style === baseStyle(art) ? '' : style
  }

  /**
   * A new picture (its file written already) into holder[slot]: in the card's own style the record is replaced (the
   * old one kept in 抽图历史 as `historySlot`) and its other styles stay; in another style only that one is, and the
   * card's own picture must be there (its file is dropped when it is not).
   */
  async function placePicture(cardId, holder, slot, historySlot, file, extra, style) {
    const before = holder[slot]
    const made = { file, updatedAt: new Date().toISOString(), ...extra }
    if (style) {
      if (!before) {
        await dropFile(cardId, file, spriteDir(cardId))
        throw httpError(400, msg`先要有默认画风的这张图，才能放别的画风的`)
      }
      const styles = { ...stylesOf(before) }
      if (styles[style]) dropPicture(cardId, styles[style])
      holder[slot] = { ...before, styles: { ...styles, [style]: made } }
      return
    }
    await keepOldSprite(cardId, historySlot, before)
    const styles = stylesOf(before)
    holder[slot] = { ...made, ...(Object.keys(styles).length ? { styles } : {}) }
  }

  /** holder[slot] in one of the card's other styles taken away (the card's own picture stays). */
  async function unplacePicture(cardId, holder, slot, style) {
    const before = holder?.[slot]
    const styles = { ...stylesOf(before) }
    if (!styles[style]) return
    dropPicture(cardId, styles[style])
    delete styles[style]
    const { styles: _styles, ...rest } = before
    holder[slot] = Object.keys(styles).length ? { ...rest, styles } : rest
  }

  /**
   * 立绘微动 (plans/31): set or clear a picture's extra pictures. kind 'sprite' (the 立绘), 'face' (key: the
   * expression, or a mood's id), 'outfit' (key: the outfit id) or 'dressed' (key: <outfit id>:<face>); each of depth / blink / half / mask a data URL to set, null to clear,
   * missing to keep. `file`, when given, is the picture they were made from: one replaced meanwhile (a new upload, the
   * 人设图 taken) gets none of them (409). → the sprites view.
   */
  async function setLive(cardId, entryId, { kind = 'sprite', key = '', file, style: asked = '', ...given } = {}) {
    await memberOf(cardId, entryId)
    const style = await styleSlot(cardId, typeof asked === 'string' ? asked : '')
    const [outfitId, dressedFace = ''] = kind === 'dressed' ? key.split(':') : ['']
    if (kind === 'face') await faceOf(cardId, entryId, key)
    else if (kind === 'outfit') await outfitOf(cardId, entryId, key)
    else if (kind === 'dressed') {
      await outfitOf(cardId, entryId, outfitId)
      await faceOf(cardId, entryId, dressedFace)
    } else if (kind !== 'sprite') throw httpError(400, msg`没有这种图`)
    const buffers = {}
    if (given.mouth && !validMouthBox(given.mouthBox)) throw httpError(400, msg`口型图的位置不正确`)
    for (const part of LIVE_KINDS) if (given[part]) buffers[part] = decode(given[part])
    await changeSprites(cardId, async all => {
      const holder = kind === 'sprite' ? all.sprites : kind === 'face' ? facesIn(all, key)[entryId] : kind === 'dressed' ? all.dressed[entryId]?.[outfitId] : all.outfits[entryId]
      const slot = kind === 'sprite' ? entryId : kind === 'dressed' ? dressedFace : key
      const picture = style ? stylesOf(holder?.[slot])[style] : holder?.[slot]
      if (!picture) throw httpError(404, msg`先要有这张立绘`)
      if (typeof file === 'string' && file && picture.file !== file) throw httpError(409, msg`做微动的时候这张图换掉了，做好的没存：再做一次`)
      const live = { ...cleanLive(picture.live) }
      for (const part of LIVE_KINDS) {
        if (given[part] === undefined) continue
        if (live[part]) changing.get(cardId).gone.add(live[part])
        delete live[part]
        if (part === 'mouth') {
          if (buffers.mouth) live.mouthBox = given.mouthBox
          else delete live.mouthBox
        }
        if (buffers[part]) live[part] = await writeImage(cardId, `lv-${part}`, buffers[part], spriteDir(cardId))
      }
      if (Object.keys(live).length) picture.live = live
      else delete picture.live
    }, { closetOnly: kind === 'dressed' || (kind === 'face' && MOOD_ID.test(key)) })
    return spriteView(cardId)
  }

  // With the card's styles (plans/37): the page shows a 画风 switch when it has more than one.
  const localView = async cardId => {
    const [art, { sprites, expressions, outfits, moods, own, dressed }] = await Promise.all([readArtStyles(store.dirs, cardId), readPictures(cardId)])
    return { sprites, expressions, outfits, closet: { moods, own, dressed }, drawing: drawing.get(cardId) ?? null, ...(art.styles.length ? { artStyles: art } : {}) }
  }
  // As the page has it: with the pictures of the card's asset pack, which are in none of its own files.
  const spriteView = overlay(localView)

  async function memberOf(cardId, entryId) {
    if (!ENTRY.test(String(entryId))) throw httpError(404, msg`名单里没有这个角色`)
    const entry = ((await store.getCard(cardId)).media?.roster ?? []).find(item => item.id === entryId)
    if (!entry) throw httpError(404, msg`名单里没有这个角色`)
    return entry
  }

  async function putSprite(cardId, entryId, buffer, extra, style = '') {
    const file = await writeImage(cardId, entryId, buffer, spriteDir(cardId))
    await changeSprites(cardId, async ({ sprites, cast }) => {
      await placeStill(cardId, file, cast.some(entry => entry.id === entryId), msg`名单里没有这个角色`)
      await placePicture(cardId, sprites, entryId, `sprite:${entryId}`, file, extra, style)
    })
    return spriteView(cardId)
  }

  /**
   * A half-body picture of a cast member on a plain background (media.drawSprite),
   * kept with the looks and outfit it was drawn from: the page says when the 名册 has changed them since.
   */
  async function drawSprite(cardId, entryId, signal, choice = {}) {
    const entry = await memberOf(cardId, entryId)
    return alone(cardId, msg`${entry.name}的立绘`, async () => {
      const picture = await media.drawSprite(cardId, entryId, signal, choice)
      const from = { looks: entry.looks ?? '', outfit: entry.outfit ?? '' }
      return { ...(await putSprite(cardId, entryId, picture.buffer, { backend: picture.backend, source: 'drawn', ...from })), ...(picture.note ? { note: picture.note } : {}) }
    })
  }

  /** A 立绘 from the page (a data URL, source 'upload'), or the 名册's 人设图 taken as it is (a buffer, source 'ref'): the page cuts out its plain background. */
  async function setSprite(cardId, entryId, image, source = 'upload', style = '') {
    await memberOf(cardId, entryId)
    return putSprite(cardId, entryId, Buffer.isBuffer(image) ? image : decode(image), { backend: '', source }, await styleSlot(cardId, style))
  }

  /** The 立绘 taken away: in the card's own style with its other styles, in another style just that one. */
  async function removeSprite(cardId, entryId, style = '') {
    const slot = await styleSlot(cardId, style)
    await changeSprites(cardId, async ({ sprites }) => {
      if (slot) return unplacePicture(cardId, sprites, entryId, slot)
      dropPicture(cardId, sprites[entryId])
      delete sprites[entryId]
    })
    return spriteView(cardId)
  }

  // ─── 表情差分: the same 立绘 with another face ──────────────────────────

  const moodIn = (all, entryId, id) => all.moods[entryId]?.find(item => item.id === id) ?? null
  /** Where someone's faces are kept by their key: the app's own in sprites.json, a mood's in closet.json. */
  const facesIn = (all, key) => (MOOD_ID.test(key) ? all.own : all.expressions)

  /** What a face key means for someone: null for one of the app's, their mood for a mood's id; anything else is refused. */
  async function faceOf(cardId, entryId, key) {
    if (EXPRESSIONS.includes(key) && key !== 'neutral') return null
    const mood = MOOD_ID.test(key) ? moodIn(await readPictures(cardId), entryId, key) : null
    if (!mood) throw httpError(404, msg`没有这种表情`)
    return mood
  }

  /** A picture's file is written before its place is (inside changeSprites): gone again when the place went while it was drawn. */
  async function placeStill(cardId, file, there, what) {
    if (there) return
    await dropFile(cardId, file, spriteDir(cardId))
    throw httpError(404, what)
  }

  async function putExpression(cardId, entryId, expression, buffer, extra, style = '') {
    const ofMood = MOOD_ID.test(expression)
    const file = await writeImage(cardId, `${entryId}-${expression}`, buffer, spriteDir(cardId))
    await changeSprites(cardId, async all => {
      await placeStill(cardId, file, all.cast.some(entry => entry.id === entryId), msg`名单里没有这个角色`)
      if (ofMood) await placeStill(cardId, file, moodIn(all, entryId, expression), msg`没有这种表情`)
      const expressions = facesIn(all, expression)
      const own = { ...expressions[entryId] }
      await placePicture(cardId, own, expression, `face:${entryId}:${expression}`, file, extra, style)
      expressions[entryId] = own
    }, { closetOnly: ofMood })
    return spriteView(cardId)
  }

  /**
   * A mood with the tags to draw it by: its own, else written from its name by the helper model (media.lookWords) and
   * kept, so the next picture is drawn the same way and the player can see and change them.
   */
  async function withMoodTags(cardId, entryId, mood, signal) {
    if (mood.tags) return mood
    const { tags } = await media.lookWords(cardId, { entry: entryId, kind: mood.kind, name: mood.name }, signal, { unset: msg`「${mood.name}」还没写画成什么样：自己写上，或者在「配图与声音」里选一个辅助模型，让它按名字写` })
    await changeSprites(cardId, async all => {
      const kept = moodIn(all, entryId, mood.id)
      if (kept && !kept.tags) kept.tags = tags
    }, { closetOnly: true })
    return { ...mood, tags }
  }

  /** The 立绘 (else the reference picture) with only the face changed (media.drawExpression); for a 动作, the pose too. */
  async function drawExpression(cardId, entryId, expression, signal, choice = {}) {
    const entry = await memberOf(cardId, entryId)
    const mood = await faceOf(cardId, entryId, expression)
    return alone(cardId, mood ? msg`${entry.name}的「${mood.name}」` : msg`${entry.name}的表情`, async () => {
      const buffer = await pictureBytes(cardId, (await spriteView(cardId)).sprites[entryId]?.file)
      // Nothing to draw it from: said before the helper is asked for its tags.
      if (mood && !buffer) await media.readRosterRef(cardId, entryId).catch(() => {
        throw httpError(400, msg`先给${entry.name}画或上传立绘，再画表情`)
      })
      const picture = await media.drawExpression(cardId, entryId, mood ? await withMoodTags(cardId, entryId, mood, signal) : expression, buffer, signal, choice)
      return { ...(await putExpression(cardId, entryId, expression, picture.buffer, { backend: picture.backend, source: 'drawn' })), ...(picture.note ? { note: picture.note } : {}) }
    })
  }

  async function setExpression(cardId, entryId, expression, image, style = '') {
    await memberOf(cardId, entryId)
    await faceOf(cardId, entryId, expression)
    return putExpression(cardId, entryId, expression, decode(image), { backend: '', source: 'upload' }, await styleSlot(cardId, style))
  }

  async function removeExpression(cardId, entryId, expression, style = '') {
    await faceOf(cardId, entryId, expression)
    const slot = await styleSlot(cardId, style)
    await changeSprites(cardId, async all => {
      const expressions = facesIn(all, expression)
      if (slot) return unplacePicture(cardId, expressions[entryId], expression, slot)
      dropPicture(cardId, expressions[entryId]?.[expression])
      if (expressions[entryId]) delete expressions[entryId][expression]
      if (expressions[entryId] && !Object.keys(expressions[entryId]).length) delete expressions[entryId]
    }, { closetOnly: MOOD_ID.test(expression) })
    return spriteView(cardId)
  }

  // ─── 自己加的表情和动作 (plans/85): what a face key may also be ───────────

  /** A mood's name, refused when there is none, or when the person has a word like it already (their own, or one of the app's eight). */
  function moodName(value, list, except = '') {
    const name = cleanMoodName(value)
    if (!name) throw httpError(400, msg`先起个名字`)
    if (Object.values(FACE_WORDS).includes(name)) throw httpError(400, msg`「${name}」是自带的表情，直接换它的图就行`)
    const taken = moodNamed(list, name)
    if (taken && taken.id !== except) throw httpError(400, msg`已经有「${name}」了`)
    return name
  }
  const moodTags = value => (typeof value === 'string' ? value.trim().slice(0, MOOD_TAGS_MAX) : '')

  /**
   * A 表情 or 动作 added to a cast member, with a picture from the page or none yet.
   * @param mood.to - the same given to these cast members too, each with an id of its own and no picture; those who
   *   have one of that name, or no room, are passed over.
   * → { moodId, …the sprites view }
   */
  async function addMood(cardId, entryId, { name, kind, tags, image, to } = {}) {
    await memberOf(cardId, entryId)
    const buffer = image ? decode(image) : null
    const file = buffer ? await writeImage(cardId, `${entryId}-new`, buffer, spriteDir(cardId)) : ''
    const id = newMoodId()
    try {
      await changeSprites(cardId, async ({ moods, own, cast }) => {
        const list = moods[entryId] ?? []
        const mood = { id, name: moodName(name, list), kind: kind === 'pose' ? 'pose' : 'face', tags: moodTags(tags) }
        if (list.length >= MOODS_MAX) throw httpError(400, msg`自己加的表情和动作最多 ${MOODS_MAX} 个，先删掉一些`)
        moods[entryId] = [...list, mood]
        if (file) own[entryId] = { ...own[entryId], [id]: { file, updatedAt: new Date().toISOString(), backend: '', source: 'upload' } }
        for (const other of new Set(Array.isArray(to) ? to : [])) {
          const theirs = moods[other] ?? []
          if (other === entryId || !cast.some(entry => entry.id === other) || theirs.length >= MOODS_MAX || moodNamed(theirs, mood.name)) continue
          moods[other] = [...theirs, { ...mood, id: newMoodId() }]
        }
      }, { closetOnly: true })
    } catch (error) {
      if (file) await dropFile(cardId, file, spriteDir(cardId))
      throw error
    }
    return { moodId: id, ...(await spriteView(cardId)) }
  }

  /** Its name, whether it is a 表情 or a 动作, or its tags changed; its pictures stay. */
  async function changeMood(cardId, entryId, moodId, { name, kind, tags } = {}) {
    await memberOf(cardId, entryId)
    await changeSprites(cardId, async all => {
      const mood = moodIn(all, entryId, moodId)
      if (!mood) throw httpError(404, msg`没有这种表情`)
      if (name !== undefined) mood.name = moodName(name, all.moods[entryId], moodId)
      if (kind !== undefined) mood.kind = kind === 'pose' ? 'pose' : 'face'
      if (tags !== undefined) mood.tags = moodTags(tags)
    }, { closetOnly: true })
    return spriteView(cardId)
  }

  /** A mood taken away with its pictures: in the usual clothes, in each outfit, in the card's other styles, and the old ones kept. */
  async function removeMood(cardId, entryId, moodId) {
    await memberOf(cardId, entryId)
    await changeSprites(cardId, async all => {
      if (!moodIn(all, entryId, moodId)) throw httpError(404, msg`没有这种表情`)
      all.moods[entryId] = all.moods[entryId].filter(mood => mood.id !== moodId)
      if (!all.moods[entryId].length) delete all.moods[entryId]
      for (const faces of [all.own[entryId], ...Object.values(all.dressed[entryId] ?? {})]) {
        if (!faces?.[moodId]) continue
        dropPicture(cardId, faces[moodId])
        delete faces[moodId]
      }
    }, { closetOnly: true })
    await history?.drop(cardId, slot => slot === `face:${entryId}:${moodId}` || (slot.startsWith(`dressed:${entryId}:`) && slot.endsWith(`:${moodId}`)))
    return spriteView(cardId)
  }

  // ─── 衣柜: the same 立绘 in other clothes ───────────────────────────────

  async function outfitOf(cardId, entryId, outfitId) {
    const entry = await memberOf(cardId, entryId)
    const outfit = (entry.wardrobe ?? []).find(item => item.id === outfitId)
    if (!outfit) throw httpError(404, msg`没有这套衣服`)
    return { entry, outfit }
  }

  async function putOutfit(cardId, entryId, outfitId, buffer, extra, style = '') {
    const file = await writeImage(cardId, `${entryId}-${outfitId}`, buffer, spriteDir(cardId))
    await changeSprites(cardId, async ({ outfits, cast }) => {
      await placeStill(cardId, file, cast.find(entry => entry.id === entryId)?.wardrobe?.some(item => item.id === outfitId), msg`没有这套衣服`)
      const own = { ...outfits[entryId] }
      await placePicture(cardId, own, outfitId, `outfit:${entryId}:${outfitId}`, file, extra, style)
      outfits[entryId] = own
    })
    return spriteView(cardId)
  }

  /** An outfit with the tags to draw it by, written from its name and kept when it has none (withMoodTags, for the 名册). */
  async function withOutfitTags(cardId, entryId, outfit, signal) {
    if (outfit.tags) return outfit
    const { tags } = await media.lookWords(cardId, { entry: entryId, kind: 'outfit', name: outfit.name }, signal, { unset: msg`「${outfit.name}」还没写衣服的样子：自己写上英文 tag，或者在「配图与声音」里选一个辅助模型，让它按名字写` })
    await changeWardrobe(cardId, entryId, list => list.map(item => (item.id === outfit.id && !item.tags ? { ...item, tags } : item)))
    return { ...outfit, tags }
  }

  /** The 立绘 (else the reference picture) with only the clothes changed (media.drawOutfit). */
  async function drawOutfit(cardId, entryId, outfitId, signal, choice = {}) {
    const { entry, outfit } = await outfitOf(cardId, entryId, outfitId)
    return alone(cardId, msg`${entry.name}的${outfit.name}`, async () => {
      const buffer = await pictureBytes(cardId, (await spriteView(cardId)).sprites[entryId]?.file)
      const picture = await media.drawOutfit(cardId, entryId, await withOutfitTags(cardId, entryId, outfit, signal), buffer, signal, choice)
      return { ...(await putOutfit(cardId, entryId, outfitId, picture.buffer, { backend: picture.backend, source: 'drawn' })), ...(picture.note ? { note: picture.note } : {}) }
    })
  }

  async function setOutfit(cardId, entryId, outfitId, image, style = '') {
    await outfitOf(cardId, entryId, outfitId)
    return putOutfit(cardId, entryId, outfitId, decode(image), { backend: '', source: 'upload' }, await styleSlot(cardId, style))
  }

  async function removeOutfit(cardId, entryId, outfitId, style = '') {
    const slot = await styleSlot(cardId, style)
    await changeSprites(cardId, async ({ outfits }) => {
      if (slot) return unplacePicture(cardId, outfits[entryId], outfitId, slot)
      dropPicture(cardId, outfits[entryId]?.[outfitId])
      if (outfits[entryId]) delete outfits[entryId][outfitId]
    })
    return spriteView(cardId)
  }

  // Each outfit's own faces (plans/85, closet.json `dressed`): the outfit's picture with another face, or in another pose.

  async function putDressed(cardId, entryId, outfitId, face, buffer, extra, style = '') {
    const file = await writeImage(cardId, `${entryId}-${outfitId}-${face}`, buffer, spriteDir(cardId))
    await changeSprites(cardId, async all => {
      const worn = all.cast.find(entry => entry.id === entryId)?.wardrobe?.some(item => item.id === outfitId)
      await placeStill(cardId, file, worn, msg`没有这套衣服`)
      if (MOOD_ID.test(face)) await placeStill(cardId, file, moodIn(all, entryId, face), msg`没有这种表情`)
      const faces = { ...all.dressed[entryId]?.[outfitId] }
      await placePicture(cardId, faces, face, `dressed:${entryId}:${outfitId}:${face}`, file, extra, style)
      all.dressed[entryId] = { ...all.dressed[entryId], [outfitId]: faces }
    }, { closetOnly: true })
    return spriteView(cardId)
  }

  /** An outfit's picture with only the face (for a 动作, the pose too) changed (media.drawExpression). */
  async function drawDressed(cardId, entryId, outfitId, face, signal, choice = {}) {
    const { entry, outfit } = await outfitOf(cardId, entryId, outfitId)
    const mood = await faceOf(cardId, entryId, face)
    return alone(cardId, mood ? msg`${entry.name}的${outfit.name}「${mood.name}」` : msg`${entry.name}的${outfit.name}的表情`, async () => {
      const buffer = await pictureBytes(cardId, (await spriteView(cardId)).outfits[entryId]?.[outfitId]?.file)
      if (!buffer) throw httpError(400, msg`先画「${outfit.name}」这一套的立绘，再画它的表情`)
      // An uploaded picture shows its clothes itself: with no tags of its own they are only made up (from the name) for
      // a way of drawing that does not get to see it.
      const seen = Boolean(outfit.tags) || (await media.sendsPicture(await media.settingsFor(choice)))
      const clothes = seen ? outfit : await withOutfitTags(cardId, entryId, outfit, signal)
      const look = mood ? await withMoodTags(cardId, entryId, mood, signal) : face
      const picture = await media.drawExpression(cardId, entryId, look, buffer, signal, choice, clothes)
      return { ...(await putDressed(cardId, entryId, outfitId, face, picture.buffer, { backend: picture.backend, source: 'drawn' })), ...(picture.note ? { note: picture.note } : {}) }
    })
  }

  async function setDressed(cardId, entryId, outfitId, face, image, style = '') {
    await outfitOf(cardId, entryId, outfitId)
    await faceOf(cardId, entryId, face)
    return putDressed(cardId, entryId, outfitId, face, decode(image), { backend: '', source: 'upload' }, await styleSlot(cardId, style))
  }

  async function removeDressed(cardId, entryId, outfitId, face, style = '') {
    await outfitOf(cardId, entryId, outfitId)
    await faceOf(cardId, entryId, face)
    const slot = await styleSlot(cardId, style)
    await changeSprites(cardId, async ({ dressed }) => {
      const faces = dressed[entryId]?.[outfitId]
      if (!faces?.[face]) return
      if (slot) return unplacePicture(cardId, faces, face, slot)
      dropPicture(cardId, faces[face])
      delete faces[face]
    }, { closetOnly: true })
    return spriteView(cardId)
  }

  // ─── 换装间: the 衣柜 itself, one outfit at a time (the 角色名册 form saves the whole cast) ─────────

  /** fn(the 名册) → the 名册, saved with the card, one change at a time. */
  function changeCast(cardId, fn) {
    const key = `${cardId}:cast`
    const run = (locks.get(key) ?? Promise.resolve()).then(async () => {
      const card = await store.getCard(cardId)
      return media.saveCardMedia(cardId, { ...card.media, roster: fn(card.media?.roster ?? []) })
    })
    locks.set(key, run.catch(() => {}))
    return run
  }

  /** fn(their outfits, them) → the outfits, or what else of their 名册 entry changes ({ … }). */
  function changeWardrobe(cardId, entryId, fn) {
    return changeCast(cardId, roster => {
      const entry = roster.find(item => item.id === entryId)
      if (!entry) throw httpError(404, msg`名单里没有这个角色`)
      const next = fn(entry.wardrobe ?? [], entry)
      return roster.map(item => (item === entry ? { ...item, ...(Array.isArray(next) ? { wardrobe: next } : next) } : item))
    })
  }

  /**
   * 取景 of some of the cast at once: how much of them is drawn from now on, and stands on the stage.
   * @param whole - true the whole figure, false from the thighs up, null as each picture is
   */
  async function setFraming(cardId, entryIds, whole) {
    const ids = new Set(Array.isArray(entryIds) ? entryIds : [])
    const { roster } = await changeCast(cardId, cast => cast.map(entry => (ids.has(entry.id) ? { ...entry, whole: typeof whole === 'boolean' ? whole : null } : entry)))
    return { roster }
  }

  /** The cast as GET /api/cards/:id/media gives it, and the sprites view: what a change of the 衣柜 answers. */
  const wardrobeView = async cardId => ({ roster: (await media.cardMediaView(cardId)).roster, ...(await spriteView(cardId)) })

  function outfitName(value, list, except = '') {
    const name = cleanOutfitName(value)
    if (!name) throw httpError(400, msg`先起个名字`)
    if (name === USUAL_NAME || list.some(item => item.name === name && item.id !== except)) throw httpError(400, msg`已经有「${name}」了`)
    return name
  }

  /**
   * A picture's record copied for another place, every file of it (its 微动, its other styles) under a name of its own:
   * an app before 4.0.0 deletes a file sprites.json lets go of without knowing closet.json names it too. Null when its
   * own file is not there.
   */
  async function copyPicture(cardId, stem, record) {
    const copied = async (from, name) => {
      const buffer = await pictureBytes(cardId, from)
      if (!buffer) return ''
      const file = `${name}-${randomBytes(3).toString('hex')}${path.extname(from)}`
      await mkdir(spriteDir(cardId), { recursive: true })
      return writeFile(path.join(spriteDir(cardId), file), buffer).then(() => file, () => '')
    }
    const one = async picture => {
      const file = await copied(picture.file, stem)
      if (!file) return null
      const live = {}
      for (const [part, from] of liveEntries(picture.live)) live[part] = await copied(from, `lv-${part}`)
      if (live.mouth) live.mouthBox = picture.live.mouthBox
      const kept = cleanLive(live)
      return { file, updatedAt: picture.updatedAt ?? '', backend: picture.backend ?? '', source: picture.source ?? '', ...(kept ? { live: kept } : {}) }
    }
    const out = record ? await one(record) : null
    if (!out) return null
    const styles = {}
    for (const [id, styled] of Object.entries(stylesOf(record))) {
      const made = await one(styled)
      if (made) styles[id] = made
    }
    return Object.keys(styles).length ? { ...out, styles } : out
  }

  /**
   * An outfit added to someone's 衣柜, with a picture from the page or none yet.
   * @param outfit.copyOf - another of theirs (or 'usual') to start from: its tags, when and picture where none are given.
   *   Not its faces: once the copy is changed and drawn again they would still show the clothes it was copied from.
   * → { outfitId, roster, …the sprites view }
   */
  async function addOutfit(cardId, entryId, { name, when = '', tags = '', image = '', copyOf = '' } = {}) {
    const entry = await memberOf(cardId, entryId)
    const buffer = image ? decode(image) : null
    const from = !copyOf ? null : copyOf === USUAL ? { tags: entry.outfit ?? '', when: '' } : (await outfitOf(cardId, entryId, copyOf)).outfit
    const outfitId = randomBytes(5).toString('hex')
    const add = list => {
      if (list.length >= WARDROBE_MAX) throw httpError(400, msg`${entry.name} 的衣柜满了（除平时外最多 ${WARDROBE_MAX} 套）`)
      return [...list, { id: outfitId, name: outfitName(name, list), tags: tags || from?.tags || '', when: when || from?.when || '' }]
    }
    // Refused before anything is written.
    add(entry.wardrobe ?? [])
    const all = from && !buffer ? await spriteView(cardId) : null
    const picture = buffer
      ? { file: await writeImage(cardId, `${entryId}-${outfitId}`, buffer, spriteDir(cardId)), updatedAt: new Date().toISOString(), backend: '', source: 'upload' }
      : all ? await copyPicture(cardId, `${entryId}-${outfitId}`, copyOf === USUAL ? all.sprites[entryId] : all.outfits[entryId]?.[copyOf]) : null
    try {
      await changeWardrobe(cardId, entryId, add)
    } catch (error) {
      for (const file of pictureFiles(picture)) await dropFile(cardId, file, spriteDir(cardId))
      throw error
    }
    if (picture) await changeSprites(cardId, async ({ outfits }) => {
      outfits[entryId] = { ...outfits[entryId], [outfitId]: picture }
    })
    return { outfitId, ...(await wardrobeView(cardId)) }
  }

  /** An outfit's name, when it is worn or its tags changed; of the usual one ('usual') only the tags, the 名册's `outfit`. */
  async function changeOutfit(cardId, entryId, outfitId, { name, when, tags } = {}) {
    if (outfitId !== USUAL) await outfitOf(cardId, entryId, outfitId)
    await changeWardrobe(cardId, entryId, (list, entry) => {
      if (outfitId === USUAL) return { outfit: typeof tags === 'string' ? tags : entry.outfit ?? '' }
      return list.map(item => (item.id !== outfitId ? item : {
        ...item,
        ...(name !== undefined ? { name: outfitName(name, list, outfitId) } : {}),
        ...(typeof when === 'string' ? { when } : {}),
        ...(typeof tags === 'string' ? { tags } : {}),
      }))
    })
    return wardrobeView(cardId)
  }

  /** An outfit taken out of the 衣柜, its pictures and its faces' with it. */
  async function deleteOutfit(cardId, entryId, outfitId) {
    await outfitOf(cardId, entryId, outfitId)
    await changeWardrobe(cardId, entryId, list => list.filter(item => item.id !== outfitId))
    await dropGoneOutfits(cardId)
    return wardrobeView(cardId)
  }

  /** Someone's moods and outfits put in another order (lists of ids); those not named keep theirs after the named ones. */
  async function orderCloset(cardId, entryId, { moods: moodIds, outfits: outfitIds } = {}) {
    await memberOf(cardId, entryId)
    const ordered = (list, ids) => {
      const at = item => (ids.includes(item.id) ? ids.indexOf(item.id) : ids.length)
      return [...list].sort((a, b) => at(a) - at(b))
    }
    if (Array.isArray(moodIds)) {
      await changeSprites(cardId, async ({ moods }) => {
        if (moods[entryId]) moods[entryId] = ordered(moods[entryId], moodIds)
      }, { closetOnly: true })
    }
    if (Array.isArray(outfitIds)) await changeWardrobe(cardId, entryId, list => ordered(list, outfitIds))
    return wardrobeView(cardId)
  }

  /** 新对话默认穿: the outfit new chats start someone in ('usual': the usual one, nothing kept). Chats there are stay as they are. */
  async function setStart(cardId, entryId, outfitId) {
    const usual = !outfitId || outfitId === USUAL
    if (!usual) await outfitOf(cardId, entryId, outfitId)
    await changeWardrobe(cardId, entryId, () => ({ wearStart: usual ? '' : outfitId }))
    return wardrobeView(cardId)
  }

  /**
   * 抽图历史: a kept picture (history.take: `entry` says what it was drawn with)
   * back in its place, the one there now kept instead. → the sprites view for a
   * 立绘 or expression, the scenes view for a scene.
   */
  async function restore(cardId, slot, buffer, entry = {}) {
    const [kind, id, expression, face] = String(slot).split(':')
    const extra = { backend: entry.backend ?? '', source: entry.source || 'drawn', ...(entry.at ? { updatedAt: entry.at } : {}) }
    if (kind === 'sprite') {
      await memberOf(cardId, id)
      return putSprite(cardId, id, buffer, extra)
    }
    if (kind === 'face') {
      await memberOf(cardId, id)
      await faceOf(cardId, id, expression)
      return putExpression(cardId, id, expression, buffer, extra)
    }
    if (kind === 'dressed') {
      await outfitOf(cardId, id, expression)
      await faceOf(cardId, id, face)
      return putDressed(cardId, id, expression, face, buffer, extra)
    }
    if (kind === 'outfit') {
      await outfitOf(cardId, id, expression)
      return putOutfit(cardId, id, expression, buffer, extra)
    }
    if (kind !== 'scene') throw httpError(400, msg`这张旧图不能在这里换回来`)
    return change(cardId, async list => {
      const before = list.find(s => s.id === id)
      if (!before) throw httpError(404, msg`没有这个场景`)
      const file = await writeImage(cardId, id, buffer)
      await keepOld(cardId, slot, before)
      // An uploaded one had no prompt of its own: the scene keeps its prompt for 重画.
      const scene = { ...before, file, updatedAt: new Date().toISOString(), ...extra, prompt: entry.prompt || before.prompt }
      return { scenes: list.map(s => (s.id === id ? scene : s)), result: scene }
    }).then(async scene => ({ scene, ...(await view(cardId)) }))
  }

  async function readSprite(cardId, file) {
    if (!FILE.test(file)) return null
    try {
      return { data: await readFile(path.join(spriteDir(cardId), file)), type: TYPES[file.split('.').pop()] }
    } catch {
      return null
    }
  }

  /** A newer version of a card takes the older one's scenes and sprites (http.mjs, as inheritCardMedia). */
  async function inherit(fromId, toId) {
    const copy = async (from, to, list, write) => {
      await mkdir(to, { recursive: true })
      for (const name of await readdir(from).catch(() => [])) {
        if (FILE.test(name)) await copyFile(path.join(from, name), path.join(to, name))
      }
      await write(list)
    }
    const scenes = await read(fromId).catch(() => [])
    if (scenes.length) await copy(dir(fromId), dir(toId), scenes, list => writeJson(listFile(toId), { scenes: list }))
    // 自选背景 goes along (its picture is in the scenes' folder; copied here when the card has no scenes).
    const own = await readOwn(fromId).catch(() => null)
    if (own) {
      await mkdir(dir(toId), { recursive: true })
      const copied = await copyFile(path.join(dir(fromId), own.file), path.join(dir(toId), own.file)).then(() => true, () => false)
      if (copied) await writeJson(ownFile(toId), own)
    }
    // Roster entries keep their ids in the new version (inheritCardMedia), so the sprites still belong.
    const sprites = (await readJsonFile(spriteFile(fromId), null).catch(() => null)) ?? {}
    // The moods and each outfit's faces belong as well (closet.json, its pictures in the sprites' folder).
    const closet = await rawCloset(store.dirs, fromId).catch(() => null)
    if (closet) await writeCloset(store.dirs, toId, closet)
    const drawn = Boolean(Object.keys(sprites.sprites ?? {}).length || Object.keys(sprites.expressions ?? {}).length || Object.keys(sprites.outfits ?? {}).length)
    if (drawn || closetPictures(closet).length) {
      await copy(spriteDir(fromId), spriteDir(toId), sprites, all => drawn && writeJson(spriteFile(toId), { sprites: all.sprites ?? {}, expressions: all.expressions ?? {}, outfits: all.outfits ?? {} }))
    }
  }

  return {
    list: view, draw, add, update, setImage, remove, readPicture, inherit, setOwn, clearOwn,
    sprites: localView, drawSprite, setSprite, removeSprite, readSprite, drawExpression, setExpression, removeExpression,
    drawOutfit, setOutfit, removeOutfit, dropGoneOutfits, setLive,
    drawDressed, setDressed, removeDressed, addMood, changeMood, removeMood,
    addOutfit, changeOutfit, deleteOutfit, orderCloset, setStart, setFraming,
    restore,
  }
}

/** A picture from the page: a data URL. */
function decode(image) {
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(image ?? ''))
  if (!match) throw httpError(400, msg`场景图要是 PNG、JPG 或 WebP`)
  return Buffer.from(match[1], 'base64')
}
