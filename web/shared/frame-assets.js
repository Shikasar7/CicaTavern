// A card's own interface showing the card's pictures by name: CicaTavern.assetUrl / assetIndex in a message's frame
// (web/compat.js). The frame is sandboxed (an opaque origin, no cookie), so each address carries the card's frame key,
// which the server takes for this card's pictures and nothing else (server/http.mjs allow). The frame gets the card's
// pictures as names and file names (assetIndexOf, from the server with frame-info); it finds one there itself
// (frameAssets), so a card's page can ask as it draws, without waiting.
import { FACE_WORDS, PACK_NAMES } from './stage.js'
import { nearFace } from './closet.js'
import { imageList } from './card-images.js'
import { cleanArtStyles, hasStyles, stylesOf } from './art-styles.js'

const splitAliases = value => (Array.isArray(value) ? value : String(value ?? '').split(/[,，、/|]+/)).map(name => String(name).trim()).filter(Boolean)

/**
 * What a chat's frames get of its card's pictures, small: { characters: [{ id, name, aliases, player?, sprite?,
 * expressions?: { smile: file }, outfits?: [{ id, name, file }] }], scenes: [{ id, name, aliases, file, at }],
 * cgs: [{ id, name, aliases, note?, pictures: [file] }], images: [{ name, file }], foes: [{ name, file }],
 * skills: [{ name, file }] }. Only what has a picture (a character is listed without one).
 * 卡的画风 (plans/37): with a card of a few styles, `artStyles` ({ var, styles }), and a character's pictures in the
 * other styles (`styles: { id: { sprite?, expressions?, outfits? } }`, an outfit's by its id), a CG group's too
 * (`styles: { id: [file] }`); the frame picks the style its message shows (frameAssets, where.style).
 * 换装间 (plans/85), only for someone who has any: a character's own 表情 and 动作 (`moods: [{ id, name, kind, near }]`,
 * `near` the one of the app's expressions nearest it or null; those with a picture in some clothes), their pictures in
 * the usual ones (`own: { mood id: file }`) and each outfit's faces (`dressed: { outfit id: { face: file } }`, a face
 * one of the app's or a mood's id); both in `styles` too.
 * @param parts - the card's 名册 (media.roster), its sprites.json and closet.json as read (scenes.sprites), its scenes and CG groups,
 *   its 界面图 ({ name: file }, server/card-images.mjs), its 游戏规则 as read (the pictures of its foes, 魔宠 and
 *   形态 among them, and of its skills), and its styles (server/art-styles.mjs).
 */
export function assetIndexOf({ roster = [], sprites = {}, expressions = {}, outfits = {}, closet = null, scenes = [], groups = [], images = {}, game = null, art = null } = {}) {
  const styled = hasStyles(art)
  const characters = roster.filter(entry => entry?.id && entry.name).map(entry => {
    const out = { id: entry.id, name: entry.name, aliases: splitAliases(entry.aliases) }
    if (entry.player) out.player = true
    if (sprites[entry.id]?.file) out.sprite = sprites[entry.id].file
    const faces = Object.entries(expressions[entry.id] ?? {}).filter(([, face]) => face?.file)
    if (faces.length) out.expressions = Object.fromEntries(faces.map(([name, face]) => [name, face.file]))
    const worn = (entry.wardrobe ?? []).filter(item => outfits[entry.id]?.[item.id]?.file).map(item => ({ id: item.id, name: item.name ?? '', file: outfits[entry.id][item.id].file, ...(item.was?.length ? { was: item.was } : {}) }))
    if (worn.length) out.outfits = worn
    const filesOf = pictures => Object.fromEntries(Object.entries(pictures ?? {}).filter(([, picture]) => picture?.file).map(([key, picture]) => [key, picture.file]))
    const own = filesOf(closet?.own?.[entry.id])
    if (Object.keys(own).length) out.own = own
    const dressed = Object.fromEntries(Object.entries(closet?.dressed?.[entry.id] ?? {}).map(([id, pictures]) => [id, filesOf(pictures)]).filter(([, files]) => Object.keys(files).length))
    if (Object.keys(dressed).length) out.dressed = dressed
    const theirs = closet?.moods?.[entry.id] ?? []
    const moods = theirs.filter(mood => own[mood.id] || Object.values(dressed).some(files => files[mood.id])).map(mood => ({ id: mood.id, name: mood.name, kind: mood.kind, near: nearFace(mood.id, theirs) }))
    if (moods.length) out.moods = moods
    if (styled) {
      const other = {}
      const put = (style, key, value) => {
        other[style] = other[style] ?? {}
        if (key === 'sprite') other[style].sprite = value
        else other[style][key] = { ...other[style][key], ...value }
      }
      for (const [style, picture] of Object.entries(stylesOf(sprites[entry.id]))) put(style, 'sprite', picture.file)
      for (const [name, face] of faces) for (const [style, picture] of Object.entries(stylesOf(face))) put(style, 'expressions', { [name]: picture.file })
      for (const item of worn) for (const [style, picture] of Object.entries(stylesOf(outfits[entry.id][item.id]))) put(style, 'outfits', { [item.id]: picture.file })
      for (const id of Object.keys(own)) for (const [style, picture] of Object.entries(stylesOf(closet.own[entry.id][id]))) put(style, 'own', { [id]: picture.file })
      for (const [outfit, files] of Object.entries(dressed)) {
        for (const key of Object.keys(files)) for (const [style, picture] of Object.entries(stylesOf(closet.dressed[entry.id][outfit][key]))) put(style, 'dressed', { [outfit]: { ...other[style]?.dressed?.[outfit], [key]: picture.file } })
      }
      if (Object.keys(other).length) out.styles = other
    }
    return out
  })
  return {
    ...(styled ? { artStyles: cleanArtStyles(art) } : {}),
    characters,
    scenes: scenes.filter(scene => scene?.file).map(scene => ({ id: scene.id, name: scene.name ?? '', aliases: splitAliases(scene.aliases), file: scene.file, at: scene.updatedAt ?? scene.at ?? '' })),
    cgs: groups.filter(group => group?.pictures?.length).map(group => ({
      id: group.id, name: group.name ?? '', aliases: splitAliases(group.aliases), ...(group.note ? { note: group.note } : {}),
      pictures: group.pictures.map(picture => picture.file).filter(Boolean),
      ...(styled && group.styles && typeof group.styles === 'object' ? { styles: Object.fromEntries(Object.entries(group.styles).filter(([, list]) => Array.isArray(list) && list.length).map(([style, list]) => [style, list.map(picture => picture.file).filter(Boolean)])) } : {}),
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
 * @param where - { origin (the app's address), cardId, key (the card's frame key), avatar (the card's picture's address),
 *   style (卡的画风, plans/37: { base, people: { entry id: style id } } at the frame's message, shared/art-styles.js stylesOn) }
 * @param helpers - { normalize (shared/vn.js normalizePlace), match (matchScene), faces (FACE_NAMES) }
 */
export function frameAssets(index, where, helpers) {
  const data = index && typeof index === 'object' ? index : {}
  const characters = Array.isArray(data.characters) ? data.characters : []
  const scenes = Array.isArray(data.scenes) ? data.scenes : []
  const cgs = Array.isArray(data.cgs) ? data.cgs : []
  const pictures = list => (Array.isArray(list) ? list.filter(item => item && typeof item.name === 'string' && item.file) : [])
  const cached = pictures(data.cached)
  const images = pictures(data.images)
  const files = pictures(data.files)
  const foes = pictures(data.foes)
  const skills = pictures(data.skills)
  const { normalize, match, faces } = helpers
  // 卡的画风: which style each one is shown in; a picture with none of it is the card's own.
  const art = data.artStyles && Array.isArray(data.artStyles.styles) ? data.artStyles : { var: '', styles: [] }
  const shown = where.style && typeof where.style === 'object' ? where.style : {}
  const baseOf = () => (typeof shown.base === 'string' && shown.base) || (art.styles[0] && art.styles[0].id) || ''
  const styleOf = who => (who && shown.people && typeof shown.people[who.id] === 'string' && shown.people[who.id]) || baseOf()
  const inStyle = who => {
    const own = who && who.styles && who.styles[styleOf(who)]
    if (!own) return who
    return {
      ...who,
      sprite: own.sprite || who.sprite,
      expressions: { ...(who.expressions || {}), ...(own.expressions || {}) },
      outfits: (who.outfits || []).map(item => ((own.outfits || {})[item.id] ? { ...item, file: own.outfits[item.id] } : item)),
      ...(who.own ? { own: { ...who.own, ...(own.own || {}) } } : {}),
      ...(who.dressed ? { dressed: Object.fromEntries(Object.entries(who.dressed).map(([outfit, files]) => [outfit, { ...files, ...((own.dressed || {})[outfit] || {}) }])) } : {}),
    }
  }
  const groupIn = group => {
    const own = group && group.styles && group.styles[baseOf()]
    return Array.isArray(own) && own.length ? { ...group, pictures: own } : group
  }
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
    if (!want) return null
    const all = who.outfits || []
    // Renamed since the page was written: by what it was called.
    return all.find(item => normalize(item.id) === want || normalize(item.name) === want) || all.find(item => (item.was || []).some(old => normalize(old) === want)) || null
  }
  /** What an expression asked for may be shown by, the best first: someone's own of that very name (or id), the nearest to it, else what the word means. */
  const facesOf = (who, wanted) => {
    const want = String(wanted ?? '').replace(/\s+/g, '').toLowerCase()
    const mood = want ? (who.moods || []).find(item => item.id === want || String(item.name).replace(/\s+/g, '').toLowerCase() === want) : null
    return (mood ? [mood.id, mood.near] : [face(wanted)]).filter(id => id && id !== 'neutral')
  }
  function spriteUrl(who, expression, outfit) {
    // As the visual novel shows them (shared/closet.js pictureOf): in another outfit that outfit's picture of the face
    // asked for, else its 立绘; in the usual clothes the face when it has been drawn, else the 立绘.
    const faceIds = expression ? facesOf(who, expression) : []
    const worn = outfit ? outfitOf(who, outfit) : null
    if (worn) {
      const files = who.dressed?.[worn.id] || {}
      return url('sprites', files[faceIds.find(id => files[id])] || worn.file)
    }
    const files = { ...(who.expressions || {}), ...(who.own || {}) }
    return url('sprites', files[faceIds.find(id => files[id])] || who.sprite)
  }
  /**
   * One picture's address, '' when the card has none for it. One of: { sprite: a 名册 name, alias or id, expression?
   * (one of the app's, or a 表情 or 动作 of the player's own by its name), outfit? }, { scene: a place (matched as the visual novel matches places) }, { cg: a group's name, index? (from 0) },
   * { image: a 界面图's name, exactly (spaces at the ends aside) }, { file: a 附带文件's name, the same way }, { foe: a foe's, 魔宠's or 形态's name in the
   * 游戏规则 (its 图鉴 picture) }, { skill: a skill's name (its 技能特写) }, { avatar: true }. A string is taken as a
   * name: a character's 立绘, else a scene.
   */
  function assetUrl(ask) {
    const q = typeof ask === 'string' ? { name: ask } : ask && typeof ask === 'object' ? ask : {}
    if (q.asset != null) {
      const found = cached.find(item => item.name === String(q.asset).trim())
      return found ? url('cached-assets', found.file) : ''
    }
    if (q.file != null) {
      const found = files.find(item => item.name === String(q.file).trim())
      return found ? url('card-files', found.file) : ''
    }
    if (q.avatar) return where.avatar || ''
    if (q.sprite != null || q.character != null) {
      const who = character(q.sprite ?? q.character)
      return who ? spriteUrl(inStyle(who), q.expression, q.outfit) : ''
    }
    if (q.scene != null) {
      const scene = match(String(q.scene), scenes)
      return scene ? url('scenes', scene.file) : ''
    }
    if (q.cg != null) {
      const group = groupIn(named(cgs, q.cg) || match(String(q.cg), cgs))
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
      if (who) return spriteUrl(inStyle(who), q.expression, q.outfit)
      const scene = match(String(q.name), scenes)
      return scene ? url('scenes', scene.file) : ''
    }
    return ''
  }
  /**
   * Everything at once, as addresses: for a page that lists the cast (人物志), the places (舆图), the CG gallery, or
   * its own pictures (界面图: an item's icon in its 市集). Each picture in the style it shows in here (卡的画风: `style`
   * the whole card's, a character's own `style`; `styles` the card's, each with its 例图's addresses). A character with
   * 表情 or 动作 of the player's own also has `moods: [{ id, name, kind, url }]`; an outfit with faces drawn in it
   * `expressions: { smile: url }` and `moods`.
   */
  function assetIndex() {
    const moodsIn = (who, files) => {
      const moods = (who.moods || []).filter(mood => files[mood.id]).map(mood => ({ id: mood.id, name: mood.name, kind: mood.kind, url: url('sprites', files[mood.id]) }))
      return moods.length ? { moods } : {}
    }
    const facesIn = (who, files) => {
      const drawn = Object.entries(files).filter(([id]) => !(who.moods || []).some(mood => mood.id === id))
      return { ...(drawn.length ? { expressions: Object.fromEntries(drawn.map(([id, file]) => [id, url('sprites', file)])) } : {}), ...moodsIn(who, files) }
    }
    const imageUrl = name => {
      const found = images.find(item => item.name === String(name).trim())
      return found ? url('images', found.file) : ''
    }
    return {
      avatar: where.avatar || '',
      style: baseOf(),
      styles: art.styles.map(style => ({ id: style.id, name: style.name, note: style.note || '', samples: (style.samples || []).map(imageUrl).filter(Boolean) })),
      characters: characters.map(inStyle).map(who => ({
        id: who.id, name: who.name, aliases: [...(who.aliases || [])], player: Boolean(who.player),
        ...(art.styles.length ? { style: styleOf(who) } : {}),
        sprite: url('sprites', who.sprite),
        expressions: Object.fromEntries(Object.entries(who.expressions || {}).map(([name, file]) => [name, url('sprites', file)])),
        outfits: (who.outfits || []).map(item => ({ id: item.id, name: item.name, url: url('sprites', item.file), ...facesIn(who, who.dressed?.[item.id] || {}) })),
        ...moodsIn(who, who.own || {}),
      })),
      scenes: scenes.map(scene => ({ id: scene.id, name: scene.name, aliases: [...(scene.aliases || [])], url: url('scenes', scene.file) })),
      cgs: cgs.map(groupIn).map(group => ({ id: group.id, name: group.name, aliases: [...(group.aliases || [])], note: group.note || '', pictures: group.pictures.map(file => url('cgs', file)) })),
      ...(cached.length ? { cached: cached.map(item => ({ name: item.name, type: item.type, url: url('cached-assets', item.file) })) } : {}),
      images: images.map(item => ({ name: item.name, url: url('images', item.file) })),
      ...(files.length ? { files: files.map(item => ({ name: item.name, type: item.type, size: item.size, url: url('card-files', item.file) })) } : {}),
      foes: foes.map(item => ({ name: item.name, url: url('foes', item.file) })),
      skills: skills.map(item => ({ name: item.name, url: url('skills', item.file) })),
    }
  }
  return { assetUrl, assetIndex }
}
