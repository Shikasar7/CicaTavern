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
// 自选背景: one picture the player picked for the card (from 图库 or their own file), shown in every place or only
// where no background has been drawn yet. cards/<id>/backdrop.json says which ({ file, scope, position, source, at }); the
// picture is a copy beside the scenes' (scenes/own-<6 hex>.<ext>), so the one it was picked from may go.
import { randomBytes } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { normalizePlace, placeKeys } from '../web/shared/vn.js'
import { EXPRESSIONS } from '../web/shared/stage.js'
import { LIVE_KINDS, cleanLive, liveFiles } from '../web/shared/sprite-live.js'
import { baseStyle, stylesOf } from '../web/shared/art-styles.js'
import { pictureFiles, readArtStyles, spriteFiles } from './art-styles.mjs'
import { imageKind } from './appearance.mjs'
import { booksForCard } from './chats.mjs'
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
 */
export function createScenes(store, { media, history = null }) {
  const listFile = cardId => path.join(store.dirs.cards, cardId, 'scenes.json')
  const dir = cardId => path.join(store.dirs.cards, cardId, 'scenes')
  const spriteFile = cardId => path.join(store.dirs.cards, cardId, 'sprites.json')
  const spriteDir = cardId => path.join(store.dirs.cards, cardId, 'sprites')
  // One change at a time per card; one picture being drawn per card.
  const locks = new Map()
  const drawing = new Map()

  async function read(cardId) {
    await store.getCard(cardId)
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
      await store.getCard(cardId)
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
      await store.getCard(cardId)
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
   * sprites.json for members still on the roster: { sprites: { entryId: { file,
   * backend, source, updatedAt } }, expressions: { entryId: { smile: { … } } } }.
   */
  async function readSpriteFile(cardId) {
    const card = await store.getCard(cardId)
    const ids = new Set((card.media?.roster ?? []).map(entry => entry.id))
    const picture = value => FILE.test(value?.file ?? '')
    // 立绘微动's extra pictures (plans/31): only file names the app would write. 卡的画风 (plans/37): the same picture
    // in the card's other styles, each kept the same way.
    const one = record => {
      const { live: _live, styles: _styles, ...rest } = record
      const live = cleanLive(record.live)
      return live ? { ...rest, live } : rest
    }
    const kept = record => {
      const styles = Object.fromEntries(Object.entries(stylesOf(record)).filter(([, value]) => picture(value)).map(([id, value]) => [id, one(value)]))
      return { ...one(record), ...(Object.keys(styles).length ? { styles } : {}) }
    }
    const value = await readJsonFile(spriteFile(cardId), null)
    const sprites = Object.fromEntries(Object.entries(value?.sprites ?? {}).filter(([id, sprite]) => ids.has(id) && picture(sprite)).map(([id, sprite]) => [id, kept(sprite)]))
    const expressions = {}
    for (const [id, faces] of Object.entries(value?.expressions ?? {})) {
      if (!ids.has(id) || !faces || typeof faces !== 'object') continue
      const own = Object.fromEntries(Object.entries(faces).filter(([name, face]) => EXPRESSIONS.includes(name) && name !== 'neutral' && picture(face)).map(([name, face]) => [name, kept(face)]))
      if (Object.keys(own).length) expressions[id] = own
    }
    // One per outfit of the 衣柜 (roster.mjs wardrobe), as long as it is in there.
    const outfits = {}
    for (const entry of card.media?.roster ?? []) {
      const own = Object.fromEntries((entry.wardrobe ?? []).map(item => [item.id, value?.outfits?.[entry.id]?.[item.id]]).filter(([, drawn]) => picture(drawn)).map(([id, drawn]) => [id, kept(drawn)]))
      if (Object.keys(own).length) outfits[entry.id] = own
    }
    return { sprites, expressions, outfits }
  }

  const readSprites = async cardId => (await readSpriteFile(cardId)).sprites

  // The change under way per card (changeSprites): { all: the records, gone: the files let go of }.
  const changing = new Map()

  /**
   * fn({ sprites, expressions, outfits }) changes them in place, alone for this card; the file is saved after, then the
   * files let go of (dropPicture) deleted, but for one another record still shows: a pack may give two records one
   * file. Nothing is deleted when fn fails.
   */
  function changeSprites(cardId, fn) {
    const key = `${cardId}:sprites`
    const run = (locks.get(key) ?? Promise.resolve()).then(async () => {
      const all = await readSpriteFile(cardId)
      const gone = new Set()
      changing.set(cardId, { all, gone })
      try {
        const result = await fn(all)
        await writeJson(spriteFile(cardId), all)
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

  /** The pictures of outfits taken out of the 衣柜 (or whose wearer left the 名册) go with them, once the card's cast is saved. */
  function dropGoneOutfits(cardId) {
    return changeSprites(cardId, async ({ outfits }) => {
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
   * expression) or 'outfit' (key: the outfit id); each of depth / blink / half / mask a data URL to set, null to clear,
   * missing to keep. `file`, when given, is the picture they were made from: one replaced meanwhile (a new upload, the
   * 人设图 taken) gets none of them (409). → the sprites view.
   */
  async function setLive(cardId, entryId, { kind = 'sprite', key = '', file, style: asked = '', ...given } = {}) {
    await memberOf(cardId, entryId)
    const style = await styleSlot(cardId, typeof asked === 'string' ? asked : '')
    if (kind === 'face') expressionName(key)
    else if (kind === 'outfit') await outfitOf(cardId, entryId, key)
    else if (kind !== 'sprite') throw httpError(400, msg`没有这种图`)
    const buffers = {}
    for (const part of LIVE_KINDS) if (given[part]) buffers[part] = decode(given[part])
    await changeSprites(cardId, async all => {
      const holder = kind === 'sprite' ? all.sprites : kind === 'face' ? all.expressions[entryId] : all.outfits[entryId]
      const slot = kind === 'sprite' ? entryId : key
      const picture = style ? stylesOf(holder?.[slot])[style] : holder?.[slot]
      if (!picture) throw httpError(404, msg`先要有这张立绘`)
      if (typeof file === 'string' && file && picture.file !== file) throw httpError(409, msg`做微动的时候这张图换掉了，做好的没存：再做一次`)
      const live = { ...cleanLive(picture.live) }
      for (const part of LIVE_KINDS) {
        if (given[part] === undefined) continue
        if (live[part]) changing.get(cardId).gone.add(live[part])
        delete live[part]
        if (buffers[part]) live[part] = await writeImage(cardId, `lv-${part}`, buffers[part], spriteDir(cardId))
      }
      if (Object.keys(live).length) picture.live = live
      else delete picture.live
    })
    return spriteView(cardId)
  }

  // With the card's styles (plans/37): the page shows a 画风 switch when it has more than one.
  const spriteView = async cardId => {
    const art = await readArtStyles(store.dirs, cardId)
    return { ...(await readSpriteFile(cardId)), drawing: drawing.get(cardId) ?? null, ...(art.styles.length ? { artStyles: art } : {}) }
  }

  async function memberOf(cardId, entryId) {
    if (!ENTRY.test(String(entryId))) throw httpError(404, msg`名单里没有这个角色`)
    const entry = ((await store.getCard(cardId)).media?.roster ?? []).find(item => item.id === entryId)
    if (!entry) throw httpError(404, msg`名单里没有这个角色`)
    return entry
  }

  async function putSprite(cardId, entryId, buffer, extra, style = '') {
    const file = await writeImage(cardId, entryId, buffer, spriteDir(cardId))
    await changeSprites(cardId, ({ sprites }) => placePicture(cardId, sprites, entryId, `sprite:${entryId}`, file, extra, style))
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

  function expressionName(expression) {
    if (!EXPRESSIONS.includes(expression) || expression === 'neutral') throw httpError(404, msg`没有这种表情`)
    return expression
  }

  async function putExpression(cardId, entryId, expression, buffer, extra, style = '') {
    const file = await writeImage(cardId, `${entryId}-${expression}`, buffer, spriteDir(cardId))
    await changeSprites(cardId, async ({ expressions }) => {
      const own = { ...expressions[entryId] }
      await placePicture(cardId, own, expression, `face:${entryId}:${expression}`, file, extra, style)
      expressions[entryId] = own
    })
    return spriteView(cardId)
  }

  /** The 立绘 (else the reference picture) with only the face changed (media.drawExpression). */
  async function drawExpression(cardId, entryId, expression, signal, choice = {}) {
    const entry = await memberOf(cardId, entryId)
    expressionName(expression)
    return alone(cardId, msg`${entry.name}的表情`, async () => {
      const base = (await readSprites(cardId))[entryId]
      const buffer = base ? await readFile(path.join(spriteDir(cardId), base.file)).catch(() => null) : null
      const picture = await media.drawExpression(cardId, entryId, expression, buffer, signal, choice)
      return { ...(await putExpression(cardId, entryId, expression, picture.buffer, { backend: picture.backend, source: 'drawn' })), ...(picture.note ? { note: picture.note } : {}) }
    })
  }

  async function setExpression(cardId, entryId, expression, image, style = '') {
    await memberOf(cardId, entryId)
    return putExpression(cardId, entryId, expressionName(expression), decode(image), { backend: '', source: 'upload' }, await styleSlot(cardId, style))
  }

  async function removeExpression(cardId, entryId, expression, style = '') {
    expressionName(expression)
    const slot = await styleSlot(cardId, style)
    await changeSprites(cardId, async ({ expressions }) => {
      if (slot) return unplacePicture(cardId, expressions[entryId], expression, slot)
      dropPicture(cardId, expressions[entryId]?.[expression])
      if (expressions[entryId]) delete expressions[entryId][expression]
      if (expressions[entryId] && !Object.keys(expressions[entryId]).length) delete expressions[entryId]
    })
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
    await changeSprites(cardId, async ({ outfits }) => {
      const own = { ...outfits[entryId] }
      await placePicture(cardId, own, outfitId, `outfit:${entryId}:${outfitId}`, file, extra, style)
      outfits[entryId] = own
    })
    return spriteView(cardId)
  }

  /** The 立绘 (else the reference picture) with only the clothes changed (media.drawOutfit). */
  async function drawOutfit(cardId, entryId, outfitId, signal, choice = {}) {
    const { entry, outfit } = await outfitOf(cardId, entryId, outfitId)
    if (!outfit.tags) throw httpError(400, msg`先给「${outfit.name}」写上衣服的英文 tag`)
    return alone(cardId, msg`${entry.name}的${outfit.name}`, async () => {
      const base = (await readSprites(cardId))[entryId]
      const buffer = base ? await readFile(path.join(spriteDir(cardId), base.file)).catch(() => null) : null
      const picture = await media.drawOutfit(cardId, entryId, outfit, buffer, signal, choice)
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

  /**
   * 抽图历史: a kept picture (history.take: `entry` says what it was drawn with)
   * back in its place, the one there now kept instead. → the sprites view for a
   * 立绘 or expression, the scenes view for a scene.
   */
  async function restore(cardId, slot, buffer, entry = {}) {
    const [kind, id, expression] = String(slot).split(':')
    const extra = { backend: entry.backend ?? '', source: entry.source || 'drawn', ...(entry.at ? { updatedAt: entry.at } : {}) }
    if (kind === 'sprite') {
      await memberOf(cardId, id)
      return putSprite(cardId, id, buffer, extra)
    }
    if (kind === 'face') {
      await memberOf(cardId, id)
      return putExpression(cardId, id, expressionName(expression), buffer, extra)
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
    if (Object.keys(sprites.sprites ?? {}).length || Object.keys(sprites.expressions ?? {}).length || Object.keys(sprites.outfits ?? {}).length) {
      await copy(spriteDir(fromId), spriteDir(toId), sprites, all => writeJson(spriteFile(toId), { sprites: all.sprites ?? {}, expressions: all.expressions ?? {}, outfits: all.outfits ?? {} }))
    }
  }

  return {
    list: view, draw, add, update, setImage, remove, readPicture, inherit, setOwn, clearOwn,
    sprites: spriteView, drawSprite, setSprite, removeSprite, readSprite, drawExpression, setExpression, removeExpression,
    drawOutfit, setOutfit, removeOutfit, dropGoneOutfits, setLive,
    restore,
  }
}

/** A picture from the page: a data URL. */
function decode(image) {
  const match = /^data:image\/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(image ?? ''))
  if (!match) throw httpError(400, msg`场景图要是 PNG、JPG 或 WebP`)
  return Buffer.from(match[1], 'base64')
}
