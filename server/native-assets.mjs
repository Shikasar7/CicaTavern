// @ts-check
import { createHash } from 'node:crypto'
import { cleanCgKeys, cleanCgWhen } from '../web/shared/vn.js'
import { cleanImageIndex } from '../web/shared/card-images.js'
import { cleanMotion } from './card-cgs.mjs'
import { cleanCardMedia } from './media.mjs'
import { validMouthBox } from '../web/shared/sprite-live.js'

/** @import { Card, CardMedia } from '../types/card.d.ts' */

// Only the PNG assigns meanings. A changing server manifest supplies bytes, never
// game rules, character metadata, markup or native filesystem paths.
const entries = obj => Object.entries(obj ?? {})
const list = x => Array.isArray(x) ? x : []
const text = (x, max = 80) => typeof x === 'string' ? x.trim().slice(0, max) : ''
const aliases = x => list(x).map(s => text(s)).filter(Boolean).slice(0, 12)
const table = (items, map) => Object.fromEntries(entries(items).map(([k,v]) => [k,map(v)]).filter(([,v]) => v))
const id = value => 'remote' + createHash('sha256').update(value).digest('hex').slice(0, 20)

/** @param {Card} card */
export function bindRoster(card) {
  const b = card.assetBindings
  if (!b || !Array.isArray(b.roster)) return
  /** @type {CardMedia} */
  const own = cleanCardMedia(card.media)
  const incoming = /** @type {CardMedia} */ (cleanCardMedia({ roster: b.roster })).roster.map(person => ({
    ...person, voice: '', lora: '', loraTrigger: '', loraStrength: 0.8,
  }))
  const added = incoming.filter(p => !own.roster.some(o => o.name === p.name || o.id === p.id))
  if (added.length) card.media = cleanCardMedia({ roster: [...own.roster, ...added] }, /** @type {any} */ (own))
}

export function nativeIndex(card, pack, migration) {
  const b = card.assetBindings
  if (!b || !pack) return null
  const files = new Map(pack.files.filter(f => ['png','jpg','webp','mp4'].includes(f.format) && f.name.endsWith('.'+f.format))
    .map(f => [f.name, f.sha256+'.'+f.format]))
  const file = group => name => typeof name === 'string' && /^[\w-]{1,64}\.(png|jpg|webp|mp4)$/.test(name) && files.get(group+'/'+name)
  // A renamed native file is replaceable only when its content was verified
  // for the same author slot. Unknown replacements always stay in front.
  const recognized = new Map()
  for (const [name, hashes] of entries(migration?.originals)) {
    const target = files.get(name)
    if (!target) continue
    const key = name.split('/')[0]+'/'+target
    if (!recognized.has(key)) recognized.set(key,new Set())
    for (const hash of hashes) recognized.get(key).add(hash)
  }
  function original(group, local, target) {
    const old = migration?.matches[group+'/'+local]?.digest
    return old && recognized.get(group+'/'+target)?.has(old)
  }
  const sprite = item => {
    const main = file('sprites')(item?.file)
    if (!main) return
    const live = table(Object.fromEntries(['depth','mask','blink','half'].map(k => [k,item.live?.[k]])),file('sprites'))
    // 口型图 goes with where the mouth is, or not at all.
    const mouth = validMouthBox(item.live?.mouthBox) && file('sprites')(item.live.mouth)
    if (mouth) Object.assign(live, { mouth, mouthBox: [...item.live.mouthBox] })
    return { file: main, source: 'upload', ...(Object.keys(live).length ? { live } : {}) }
  }
  const variant = item => {
    const base = sprite(item)
    const styles = table(item?.styles,sprite)
    return base && { ...base, ...(Object.keys(styles).length ? { styles } : {}) }
  }
  const people = list(card.media?.roster)
  const byPerson = (field, map) => table(Object.fromEntries(people.map(p => [p.id,b[field]?.[p.id]])), value => {
    const result = value && map(value)
    return result && Object.keys(result).length ? result : null
  })
  const pictures = values => list(values).slice(0,24).map(file('cgs')).filter(Boolean).map(file => ({ file }))
  const groups = list(b.cgs).slice(0,400).flatMap(g => {
    const name = text(g?.name,40), images = pictures(g?.pictures)
    if (!name || !images.length) return []
    return [{ id:id(name), name, aliases:aliases(g.aliases), note:text(g.note), motion:cleanMotion(g.motion),
      keys:cleanCgKeys(g.keys), when:cleanCgWhen(g.when), pictures:images, styles:table(g.styles,pictures) }]
  })
  const scenes = list(b.scenes).flatMap(s => {
    const src = file('scenes')(s?.file)
    return src && text(s.name) ? [{id:/^[\w-]{1,64}$/.test(s.id) ? s.id : id(src),name:text(s.name),aliases:aliases(s.aliases),file:src,source:'upload'}] : []
  })
  return {
    original, coverOriginal: migration?.originals?.['cover.jpg']?.includes(migration.matches['cover.jpg']?.digest)
      && migration.coverArt === card.coverArt,
    images:table(cleanImageIndex(b.images),file('images')), foes:table(b.foes,file('foes')), skills:table(b.skills,file('skills')),
    sprites:byPerson('sprites',variant), expressions:byPerson('expressions',v => table(v,variant)),
    outfits:byPerson('outfits',v => table(v,variant)), scenes, groups, cover:b.cover && files.get('cover.jpg')
  }
}

// Read-only composition: no cached paths in user files, editor writes or exports.
export function nativeViews(store, cache) {
  // Keep only media metadata. Coalesce concurrent lookups from the same scene.
  const recent = new Map()
  store.onChange(({kind,id}) => {
    if (kind === 'card') id ? recent.delete(id) : recent.clear()
  })
  function metadata(id) {
    let entry = recent.get(id)
    if (!entry) {
      entry = store.getCard(id).then(({assetBindings,assetPack,media,coverArt}) =>
        ({id,assetBindings,assetPack,coverArt,media:{roster:media?.roster?.map(({id}) => ({id}))}}))
      entry.catch(() => { if (recent.get(id) === entry) recent.delete(id) })
    }
    recent.delete(id)
    recent.set(id,entry)
    if (recent.size > 8) recent.delete(recent.keys().next().value)
    return entry
  }
  async function index(cardId) {
    const card = await metadata(cardId)
    if (!card.assetBindings) return null
    const pack = await cache.installed(card)
    if (card.pack !== pack) {
      card.view = nativeIndex(card,pack,cache.migration(pack))
      card.pack = pack
    }
    return card.view
  }
  function overlay(read, merge) {
    return async cardId => {
      const [local, remote] = await Promise.all([read(cardId),index(cardId)])
      return remote ? merge(local,remote) : local
    }
  }
  function mergeFiles(local, remote, choose) {
    const result = { ...remote }
    for (const [key, value] of entries(local)) result[key] = choose(value, remote?.[key], key)
    return result
  }
  function pictures(local, remote, group) {
    return mergeFiles(local, remote[group], (old, next) =>
      next && remote.original(group,old,next) ? next : old)
  }
  function drawn(local, remote) {
    function pick(old, next) {
      if (!next || !remote.original('sprites',old.file,next.file)) return old
      const result = { ...old, ...next }
      if (old.live) {
        result.live = mergeFiles(old.live,next.live,(file, replacement, part) =>
          part !== 'mouthBox' && replacement && remote.original('sprites',file,replacement) ? replacement : file)
        // The box is of the 口型图 that was taken, the player's or the card's.
        const box = result.live.mouth === next.live?.mouth ? next.live?.mouthBox : old.live.mouthBox
        if (box) result.live.mouthBox = box
      }
      if (old.styles) result.styles = mergeFiles(old.styles,next.styles,pick)
      return result
    }
    const result = { ...local, sprites:mergeFiles(local.sprites,remote.sprites,pick) }
    for (const k of ['expressions','outfits']) {
      result[k] = mergeFiles(local[k],remote[k],(items,updates) => mergeFiles(items,updates,pick))
    }
    return result
  }
  function game(local, remote) {
    const foes = Object.fromEntries(entries(local.foes).map(([name,foe]) => {
      const file = Object.hasOwn(remote.foes,name) && remote.foes[name]
      return [name, file && (!foe.file || remote.original('foes',foe.file,file)) ? { ...foe,file } : foe]
    }))
    return { ...local,foes,skillPictures:pictures(local.skillPictures,remote,'skills') }
  }
  function join(local, remote, group) {
    const result = [...local[group]]
    for (const item of remote[group]) {
      const at = result.findIndex(old => old.id === item.id || old.name === item.name)
      if (at < 0) { result.push(item); continue }
      const old = result[at]
      if (group === 'scenes') {
        if (remote.original('scenes',old.file,item.file)) result[at] = { ...old,file:item.file }
      } else {
        // Preserve CG group ids used by existing saves and any extra player pictures.
        const pictures = old.pictures.map(p => {
          const next = item.pictures.find(x => remote.original('cgs',p.file,x.file))
          return next ? { ...p,file:next.file } : p
        })
        result[at] = { ...old, pictures }
      }
    }
    return { ...local,[group]:result }
  }
  return {
    index, metadata, game:read => overlay(read,game), sprites:read => overlay(read,drawn),
    images:read => overlay(read,(local,r) => pictures(local,r,'images')),
    scenes:read => overlay(read,(local,r) => join(local,r,'scenes')),
    cgs:read => overlay(read,(local,r) => join(local,r,'groups'))
  }
}
