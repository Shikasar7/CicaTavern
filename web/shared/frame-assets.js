// A card's own interface showing the card's pictures by name: CicaTavern.assetUrl / assetIndex in a message's frame
// (web/compat.js). The frame is sandboxed (an opaque origin, no cookie), so each address carries the card's frame key,
// which the server takes for this card's pictures and nothing else (server/http.mjs allow). The frame gets the card's
// pictures as names and file names (assetIndexOf, from the server with frame-info); it finds one there itself
// (frameAssets), so a card's page can ask as it draws, without waiting.
import { FACE_WORDS, PACK_NAMES } from './stage.js'
import { imageList } from './card-images.js'

const splitAliases = value => (Array.isArray(value) ? value : String(value ?? '').split(/[,，、/|]+/)).map(name => String(name).trim()).filter(Boolean)

/**
 * What a chat's frames get of its card's pictures, small: { characters: [{ id, name, aliases, player?, sprite?,
 * expressions?: { smile: file }, outfits?: [{ id, name, file }] }], scenes: [{ id, name, aliases, file, at }],
 * cgs: [{ id, name, aliases, note?, pictures: [file] }], images: [{ name, file }], foes: [{ name, file }],
 * skills: [{ name, file }] }. Only what has a picture (a character is listed without one).
 * @param parts - the card's 名册 (media.roster), its sprites.json as read (scenes.sprites), its scenes and CG groups,
 *   its 界面图 ({ name: file }, server/card-images.mjs), and its 游戏规则 as read (the pictures of its foes, 魔宠 and
 *   形态 among them, and of its skills).
 */
export function assetIndexOf({ roster = [], sprites = {}, expressions = {}, outfits = {}, scenes = [], groups = [], images = {}, game = null } = {}) {
  const characters = roster.filter(entry => entry?.id && entry.name).map(entry => {
    const out = { id: entry.id, name: entry.name, aliases: splitAliases(entry.aliases) }
    if (entry.player) out.player = true
    if (sprites[entry.id]?.file) out.sprite = sprites[entry.id].file
    const faces = Object.entries(expressions[entry.id] ?? {}).filter(([, face]) => face?.file)
    if (faces.length) out.expressions = Object.fromEntries(faces.map(([name, face]) => [name, face.file]))
    const worn = (entry.wardrobe ?? []).filter(item => outfits[entry.id]?.[item.id]?.file).map(item => ({ id: item.id, name: item.name ?? '', file: outfits[entry.id][item.id].file }))
    if (worn.length) out.outfits = worn
    return out
  })
  return {
    characters,
    scenes: scenes.filter(scene => scene?.file).map(scene => ({ id: scene.id, name: scene.name ?? '', aliases: splitAliases(scene.aliases), file: scene.file, at: scene.updatedAt ?? scene.at ?? '' })),
    cgs: groups.filter(group => group?.pictures?.length).map(group => ({
      id: group.id, name: group.name ?? '', aliases: splitAliases(group.aliases), ...(group.note ? { note: group.note } : {}),
      pictures: group.pictures.map(picture => picture.file).filter(Boolean),
    })),
    images: imageList(images),
    foes: Object.entries(game?.foes ?? {}).filter(([, foe]) => foe?.file).map(([name, foe]) => ({ name, file: foe.file })),
    skills: Object.entries(game?.skillPictures ?? {}).filter(([, file]) => typeof file === 'string' && file).map(([name, file]) => ({ name, file })),
  }
}

/** Every word an expression goes by (微笑, smile, joy …) → its name, for a card that asks in its own words. */
export const FACE_NAMES = (() => {
  const out = {}
  for (const [id, label] of Object.entries(FACE_WORDS)) out[id] = out[label] = id
  for (const [id, names] of Object.entries(PACK_NAMES)) for (const name of names) if (!out[name]) out[name] = id
  return out
})()

/**
 * CicaTavern.assetUrl and assetIndex for one frame. Runs inside the frame: self-contained, serialised with toString().
 * @param index - assetIndexOf's, or null (an older server: every answer is empty).
 * @param where - { origin (the app's address), cardId, key (the card's frame key), avatar (the card's picture's address) }
 * @param helpers - { normalize (shared/vn.js normalizePlace), match (matchScene), faces (FACE_NAMES) }
 */
export function frameAssets(index, where, helpers) {
  const data = index && typeof index === 'object' ? index : {}
  const characters = Array.isArray(data.characters) ? data.characters : []
  const scenes = Array.isArray(data.scenes) ? data.scenes : []
  const cgs = Array.isArray(data.cgs) ? data.cgs : []
  const pictures = list => (Array.isArray(list) ? list.filter(item => item && typeof item.name === 'string' && item.file) : [])
  const images = pictures(data.images)
  const foes = pictures(data.foes)
  const skills = pictures(data.skills)
  const { normalize, match, faces } = helpers
  const url = (kind, file) => (file && where.cardId ? `${where.origin}/api/${kind}/${encodeURIComponent(where.cardId)}/${encodeURIComponent(file)}${where.key ? `?fk=${where.key}` : ''}` : '')
  const keysOf = item => [item.id, item.name, ...(item.aliases || [])].map(normalize).filter(Boolean)
  const named = (list, name) => {
    const want = normalize(name)
    return want ? list.find(item => keysOf(item).includes(want)) || null : null
  }
  // The player's 名册 entry also goes by {{user}} and 玩家.
  const character = name => named(characters, name) || (/^(?:\{\{user\}\}|<user>|玩家|player|user)$/i.test(String(name ?? '').trim()) ? characters.find(item => item.player) || null : null)
  const face = word => {
    const w = String(word ?? '').trim().toLowerCase()
    return w ? faces[w] || null : null
  }
  const outfitOf = (who, wanted) => {
    const want = normalize(wanted)
    return want ? (who.outfits || []).find(item => normalize(item.id) === want || normalize(item.name) === want) || null : null
  }
  function spriteUrl(who, expression, outfit) {
    // As the visual novel shows them: in another outfit that outfit's 立绘 (it has no faces of its own), else the face
    // asked for when it has been drawn, else the 立绘.
    const worn = outfit ? outfitOf(who, outfit) : null
    if (worn) return url('sprites', worn.file)
    const id = expression ? face(expression) : null
    if (id && id !== 'neutral' && who.expressions?.[id]) return url('sprites', who.expressions[id])
    return url('sprites', who.sprite)
  }
  /**
   * One picture's address, '' when the card has none for it. One of: { sprite: a 名册 name, alias or id, expression?,
   * outfit? }, { scene: a place (matched as the visual novel matches places) }, { cg: a group's name, index? (from 0) },
   * { image: a 界面图's name, exactly (spaces at the ends aside) }, { foe: a foe's, 魔宠's or 形态's name in the
   * 游戏规则 (its 图鉴 picture) }, { skill: a skill's name (its 技能特写) }, { avatar: true }. A string is taken as a
   * name: a character's 立绘, else a scene.
   */
  function assetUrl(ask) {
    const q = typeof ask === 'string' ? { name: ask } : ask && typeof ask === 'object' ? ask : {}
    if (q.avatar) return where.avatar || ''
    if (q.sprite != null || q.character != null) {
      const who = character(q.sprite ?? q.character)
      return who ? spriteUrl(who, q.expression, q.outfit) : ''
    }
    if (q.scene != null) {
      const scene = match(String(q.scene), scenes)
      return scene ? url('scenes', scene.file) : ''
    }
    if (q.cg != null) {
      const group = named(cgs, q.cg) || match(String(q.cg), cgs)
      const at = Math.trunc(Number(q.index ?? 0))
      return group && at >= 0 && at < group.pictures.length ? url('cgs', group.pictures[at]) : ''
    }
    if (q.image != null) {
      const want = String(q.image).trim()
      const found = want ? images.find(item => item.name === want) : null
      return found ? url('images', found.file) : ''
    }
    if (q.foe != null || q.skill != null) {
      const want = String(q.foe ?? q.skill).trim()
      const found = want ? (q.foe != null ? foes : skills).find(item => item.name === want) : null
      return found ? url(q.foe != null ? 'foes' : 'skills', found.file) : ''
    }
    if (q.name != null) {
      const who = character(q.name)
      if (who) return spriteUrl(who, q.expression, q.outfit)
      const scene = match(String(q.name), scenes)
      return scene ? url('scenes', scene.file) : ''
    }
    return ''
  }
  /**
   * Everything at once, as addresses: for a page that lists the cast (人物志), the places (舆图), the CG gallery, or
   * its own pictures (界面图: an item's icon in its 市集).
   */
  function assetIndex() {
    return {
      avatar: where.avatar || '',
      characters: characters.map(who => ({
        id: who.id, name: who.name, aliases: [...(who.aliases || [])], player: Boolean(who.player),
        sprite: url('sprites', who.sprite),
        expressions: Object.fromEntries(Object.entries(who.expressions || {}).map(([name, file]) => [name, url('sprites', file)])),
        outfits: (who.outfits || []).map(item => ({ id: item.id, name: item.name, url: url('sprites', item.file) })),
      })),
      scenes: scenes.map(scene => ({ id: scene.id, name: scene.name, aliases: [...(scene.aliases || [])], url: url('scenes', scene.file) })),
      cgs: cgs.map(group => ({ id: group.id, name: group.name, aliases: [...(group.aliases || [])], note: group.note || '', pictures: group.pictures.map(file => url('cgs', file)) })),
      images: images.map(item => ({ name: item.name, url: url('images', item.file) })),
      foes: foes.map(item => ({ name: item.name, url: url('foes', item.file) })),
      skills: skills.map(item => ({ name: item.name, url: url('skills', item.file) })),
    }
  }
  return { assetUrl, assetIndex }
}
