// @ts-check
// 自己加的表情和动作, and each outfit's own faces (plans/85). A 立绘 has eight expressions of the app's (stage.js
// EXPRESSIONS); a player adds more of their own to a cast member: a 表情 (only the face changes) or a 动作 (the pose
// too). They are kept beside the 立绘, in cards/<id>/closet.json (server/closet.mjs), never in sprites.json: an app
// before 4.0.0 writes that file again without what it does not know.
//   { moods:   { entryId: [{ id, name, kind: 'face' | 'pose', tags }] },   in the player's order
//     own:     { entryId: { moodId: picture } },                           in the usual clothes
//     dressed: { entryId: { outfitId: { faceKey: picture } } } }           faceKey: one of the eight, or a mood's id
// A picture is a record as sprites.json has them ({ file, backend, source, updatedAt, live?, styles? }), its file in
// cards/<id>/sprites/. Pure: the page, the server and the tests share it.
import { EXPRESSIONS, MOOD_ID, faceOf } from './stage.js'

export { MOOD_ID }
/** The most a cast member may have of their own, and the most outfits besides the usual one (server/roster.mjs). */
export const MOODS_MAX = 24
export const WARDROBE_MAX = 30
export const MOOD_KINDS = ['face', 'pose']
export const MOOD_NAME_MAX = 20
export const MOOD_TAGS_MAX = 400

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const FILE = /^[\w-]{1,64}\.(png|jpg|webp)$/
const plain = text => String(text ?? '').replace(/\s+/g, '').toLowerCase()

/** Whether a picture can be kept under this word: one of the app's faces (not the 立绘 itself), or a mood's id. */
export const isFaceKey = key => typeof key === 'string' && ((EXPRESSIONS.includes(key) && key !== 'neutral') || MOOD_ID.test(key))

/** A mood's name as the marks can carry it (【名字|坏笑】): no brackets, bars or list signs, as long as an outfit's at most. */
export const cleanMoodName = value => (typeof value === 'string' ? value.replace(/[【】[\]|｜；;、，,:：（）()<>"'\n]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MOOD_NAME_MAX).trim() : '')

/** A new mood's id: letters only, which a picture's address, file name and 抽图历史 place all take. */
export function newMoodId(random = Math.random) {
  let id = 'x'
  while (id.length < 10) id += String.fromCharCode(97 + Math.floor(random() * 26))
  return id
}

/** One person's moods, cleaned: a name and an id each has to itself, MOODS_MAX of them. */
export function cleanMoods(input) {
  const out = []
  for (const raw of Array.isArray(input) ? input : []) {
    if (out.length >= MOODS_MAX) break
    const name = cleanMoodName(raw?.name)
    if (!name || !MOOD_ID.test(raw.id ?? '') || out.some(item => item.id === raw.id || plain(item.name) === plain(name))) continue
    out.push({ id: raw.id, name, kind: raw.kind === 'pose' ? 'pose' : 'face', tags: typeof raw.tags === 'string' ? raw.tags.trim().slice(0, MOOD_TAGS_MAX) : '' })
  }
  return out
}

/**
 * closet.json as it may be used, of the people and outfits still in the cast: { moods, own, dressed }.
 * @param keep - a picture's record → the record as kept (server/closet.mjs: its live and styles cleaned), or null.
 */
export function cleanCloset(value, roster, keep = record => record) {
  const out = { moods: {}, own: {}, dressed: {} }
  const picture = record => (isObject(record) && FILE.test(record.file ?? '') ? keep(record) : null)
  const table = (from, wanted) => Object.fromEntries(Object.entries(isObject(from) ? from : {}).filter(([key]) => wanted(key)).map(([key, record]) => [key, picture(record)]).filter(([, record]) => record))
  for (const entry of roster ?? []) {
    if (!entry?.id) continue
    const moods = cleanMoods(value?.moods?.[entry.id])
    const known = new Set(moods.map(mood => mood.id))
    if (moods.length) out.moods[entry.id] = moods
    const own = table(value?.own?.[entry.id], key => known.has(key))
    if (Object.keys(own).length) out.own[entry.id] = own
    const dressed = {}
    for (const outfit of entry.wardrobe ?? []) {
      const faces = table(value?.dressed?.[entry.id]?.[outfit.id], key => known.has(key) || (isFaceKey(key) && !MOOD_ID.test(key)))
      if (Object.keys(faces).length) dressed[outfit.id] = faces
    }
    if (Object.keys(dressed).length) out.dressed[entry.id] = dressed
  }
  return out
}

/** Every picture record closet.json names (to count, copy or delete their files). */
export const closetPictures = closet => [...Object.values(closet?.own ?? {}), ...Object.values(closet?.dressed ?? {}).flatMap(byOutfit => Object.values(byOutfit ?? {}))].flatMap(faces => Object.values(faces ?? {}))

/** The mood a word names exactly (its name, spaces and case aside), or null. */
export const moodNamed = (moods, word) => (plain(word) ? (moods ?? []).find(mood => plain(mood.name) === plain(word)) ?? null : null)

/**
 * What a mark's word means for someone: a mood of their own by its exact name, else one of the eight (stage.js faceOf),
 * else null. Of two words in one mark (坏笑、抱臂: a face and a pose go together) the first that is a mood of theirs.
 */
export function faceFor(word, moods) {
  const whole = moodNamed(moods, word)
  if (whole || !moods?.length) return whole?.id ?? faceOf(word)
  for (const part of String(word ?? '').replace(/\*/g, '').split(/[、，,/·+＋\s]+/)) {
    const mood = moodNamed(moods, part)
    if (mood) return mood.id
  }
  return faceOf(word)
}

/** One of the eight nearest a face key: itself, or what a mood's name points to (坏笑 → smile); null for none. */
export function nearFace(key, moods) {
  if (EXPRESSIONS.includes(key)) return key
  const mood = (moods ?? []).find(item => item.id === key)
  return mood ? faceOf(mood.name) : null
}

/** speakerNames()'s people given the moods of their own (`moods`), by cast id, for splitLines and chatBeats. In place. */
export function withMoods(names, closet) {
  for (const entry of names ?? []) {
    const moods = entry?.id ? closet?.moods?.[entry.id] : null
    if (moods?.length) entry.moods = moods
    else delete entry.moods
  }
  return names
}

/**
 * Which picture shows someone: in other clothes, that outfit's own picture of the face, of the nearest of the eight,
 * else the outfit's; in the usual ones (or in clothes nobody has drawn) the face's, the nearest of the eight's, else
 * the 立绘.
 * @param has - one person's pictures: { sprite, faces, own, moods, outfits, dressed: { outfitId: { faceKey: picture } } }.
 * @param look - { outfit: the outfit's id or '' for the usual, face: a face key }.
 * @returns {{ kind: 'sprite'|'face'|'pose'|'outfit'|'dressed', key: string, outfit: string, record: object, base: object|null } | null}
 *   `base`: the picture whose 立绘微动 depth and mask this one may borrow (sprite-live.js liveOf): the same body with
 *   another face. A pose has another outline, so none.
 */
export function pictureOf(has, { outfit = '', face = 'neutral' } = {}) {
  const { sprite = null, faces = {}, own = {}, moods = [], outfits = {}, dressed = {} } = has ?? {}
  const isPose = key => moods.find(mood => mood.id === key)?.kind === 'pose'
  const keys = [...new Set([face, nearFace(face, moods)])].filter(key => key && key !== 'neutral')
  const worn = outfit ? outfits[outfit] ?? null : null
  if (outfit) {
    for (const key of keys) {
      const record = dressed[outfit]?.[key]
      if (record) return { kind: 'dressed', key, outfit, record, base: isPose(key) ? null : worn }
    }
    if (worn) return { kind: 'outfit', key: '', outfit, record: worn, base: null }
  }
  for (const key of keys) {
    const record = MOOD_ID.test(key) ? own[key] : faces[key]
    if (record) return { kind: isPose(key) ? 'pose' : 'face', key, outfit: '', record, base: isPose(key) ? null : sprite }
  }
  return sprite ? { kind: 'sprite', key: '', outfit: '', record: sprite, base: null } : null
}

/** One person's pictures out of a sprites view (GET /api/cards/:id/sprites), for pictureOf. */
export const picturesOf = (view, entryId) => ({
  sprite: view?.sprites?.[entryId] ?? null,
  faces: view?.expressions?.[entryId] ?? {},
  outfits: view?.outfits?.[entryId] ?? {},
  moods: view?.closet?.moods?.[entryId] ?? [],
  own: view?.closet?.own?.[entryId] ?? {},
  dressed: view?.closet?.dressed?.[entryId] ?? {},
})

/**
 * The moods the story's model may be told of this turn, by cast id: those with a picture in what they wear now, so a
 * mark never asks for one that is not there.
 * @param worn - Map(entry id → { id: the outfit's, '' or 'usual' for none of the wardrobe }), server/wear.mjs wearOn.
 * @param outfits - sprites.json's outfits: an outfit nobody has drawn shows the usual clothes' pictures.
 */
export function sendableMoods(closet, roster, worn = new Map(), outfits = {}) {
  const out = {}
  for (const entry of roster ?? []) {
    if (!entry?.id) continue
    const on = worn.get?.(entry.id)?.id ?? ''
    const dressed = closet?.dressed?.[entry.id]?.[on] ?? {}
    const usual = !on || on === 'usual' || !outfits?.[entry.id]?.[on]
    const moods = (closet?.moods?.[entry.id] ?? []).filter(mood => dressed[mood.id] || (usual && closet.own?.[entry.id]?.[mood.id])).map(mood => mood.name)
    if (moods.length) out[entry.id] = moods
  }
  return out
}
