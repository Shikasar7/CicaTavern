// @ts-check
// 背景音乐 (音乐与音效): the player's own tracks. A card's: cards/<id>/music.json, the files in cards/<id>/music/. Those for
// every card (所有卡通用): shared-music.json, a list as 我的配色's is (server/palettes.mjs), the files in ui/ as music-<the
// start of the file's SHA-256>, so a backup and 多端同步 carry them as they do the others there. Nothing of it ships with
// the app and nothing of it leaves with the card: what a player uploads is theirs to have the rights to.
import { createHash, randomBytes } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { SHARED_MUSIC, SHARED_MUSIC_FILE } from '../web/shared/game/sound.js'
import { httpError, readJsonFile, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

const MAX_TRACKS = 30
const MAX_SHARED = 60
const FILE = /^[\w-]{1,64}\.(mp3|ogg|wav|m4a|flac|aac)$/
const DATA = /^data:audio\/([\w.+-]+);base64,([A-Za-z0-9+/=]+)$/
const EXT = { mpeg: 'mp3', mp3: 'mp3', ogg: 'ogg', wav: 'wav', 'x-wav': 'wav', mp4: 'm4a', 'x-m4a': 'm4a', m4a: 'm4a', flac: 'flac', 'x-flac': 'flac', aac: 'aac' }
const TYPES = { mp3: 'audio/mpeg', ogg: 'audio/ogg', wav: 'audio/wav', m4a: 'audio/mp4', flac: 'audio/flac', aac: 'audio/aac' }
const clip = (value, max) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '')

export function createMusic(store) {
  const listFile = cardId => path.join(store.dirs.cards, cardId, 'music.json')
  const dir = cardId => path.join(store.dirs.cards, cardId, 'music')
  const sharedList = path.join(store.dirs.root, SHARED_MUSIC)
  const sharedDir = path.join(store.dirs.root, 'ui')
  const locks = new Map()

  async function readShared() {
    const value = await readJsonFile(sharedList, null)
    return Array.isArray(value) ? value.filter(track => SHARED_MUSIC_FILE.test(String(track?.file))) : []
  }

  /** An uploaded data: URL → { ext, bytes }. */
  function opened(data) {
    const match = DATA.exec(String(data ?? ''))
    const ext = match ? EXT[match[1].toLowerCase()] : null
    if (!match || !ext) throw httpError(400, msg`这个音频格式用不了，换成 mp3、ogg、wav、m4a 或 flac 试试`)
    return { ext, bytes: Buffer.from(match[2], 'base64') }
  }

  async function read(cardId) {
    await store.getCard(cardId)
    const value = await readJsonFile(listFile(cardId), null)
    return Array.isArray(value?.tracks) ? value.tracks : []
  }

  /** One change at a time to one list. */
  function inTurn(key, work) {
    const run = (locks.get(key) ?? Promise.resolve()).then(work)
    locks.set(key, run.catch(() => {}))
    return run
  }

  /** fn(tracks) → { tracks, result }: alone for this card, the list written after. */
  const change = (cardId, fn) => inTurn(cardId, async () => {
    const { tracks, result } = await fn(await read(cardId))
    await writeJson(listFile(cardId), { tracks })
    return result
  })

  const changeShared = fn => inTurn('', async () => {
    const { tracks, result } = await fn(await readShared())
    await writeJson(sharedList, tracks)
    return result
  })

  /** A card's own, and those for every card. */
  const list = async cardId => ({ tracks: await read(cardId), shared: await readShared() })
  const listShared = async () => ({ shared: await readShared() })

  /** { name, use, data: a data: URL }. `use`: 'story', 'battle', or a place's name. */
  function add(cardId, { name, use, data }) {
    const { ext, bytes } = opened(data)
    return change(cardId, async tracks => {
      if (tracks.length >= MAX_TRACKS) throw httpError(400, msg`这张卡的音乐太多了，删掉一些再传`)
      const id = randomBytes(8).toString('hex')
      const file = `${id}.${ext}`
      await mkdir(dir(cardId), { recursive: true })
      await writeFile(path.join(dir(cardId), file), bytes)
      const track = { id, name: clip(name, 80) || file, use: clip(use, 40) || 'story', file }
      return { tracks: [...tracks, track], result: track }
    })
  }

  function update(cardId, trackId, { name, use }) {
    return change(cardId, async tracks => {
      const track = tracks.find(item => item.id === trackId)
      if (!track) throw httpError(404, msg`没有这首音乐`)
      const next = { ...track, name: clip(name, 80) || track.name, use: clip(use, 40) || track.use }
      return { tracks: tracks.map(item => (item === track ? next : item)), result: next }
    })
  }

  function remove(cardId, trackId) {
    return change(cardId, async tracks => {
      const track = tracks.find(item => item.id === trackId)
      if (track && FILE.test(track.file)) await rm(path.join(dir(cardId), track.file), { force: true })
      return { tracks: tracks.filter(item => item !== track), result: { ok: true } }
    })
  }

  // A place is a card's: one for every card is for the story or the fights.
  const sharedUse = (use, otherwise) => (['story', 'battle'].includes(use) ? use : otherwise)

  /** { name, use: 'story' | 'battle', data }, for every card. */
  function addShared({ name, use, data }) {
    const { ext, bytes } = opened(data)
    return changeShared(async tracks => {
      const file = `music-${createHash('sha256').update(bytes).digest('hex').slice(0, 16)}.${ext}`
      // Named by what it is: the same song again is the one that is there.
      const known = tracks.find(track => track.file === file)
      if (!known && tracks.length >= MAX_SHARED) throw httpError(400, msg`通用的音乐太多了，删掉一些再传`)
      await mkdir(sharedDir, { recursive: true })
      await writeFile(path.join(sharedDir, file), bytes)
      if (known) return { tracks, result: known }
      const track = { id: randomBytes(8).toString('hex'), name: clip(name, 80) || file, use: sharedUse(use, 'story'), file }
      return { tracks: [...tracks, track], result: track }
    })
  }

  function updateShared(trackId, { name, use }) {
    return changeShared(async tracks => {
      const track = tracks.find(item => item.id === trackId)
      if (!track) throw httpError(404, msg`没有这首音乐`)
      const next = { ...track, name: clip(name, 80) || track.name, use: sharedUse(use, track.use) }
      return { tracks: tracks.map(item => (item === track ? next : item)), result: next }
    })
  }

  function removeShared(trackId) {
    return changeShared(async tracks => {
      const track = tracks.find(item => item.id === trackId)
      const rest = tracks.filter(item => item !== track)
      // Two devices may each have listed the same song: the file stays while one still names it.
      if (track && !rest.some(item => item.file === track.file)) await rm(path.join(sharedDir, track.file), { force: true })
      return { tracks: rest, result: { ok: true } }
    })
  }

  async function readTrack(cardId, file) {
    if (cardId === 'shared') {
      if (!SHARED_MUSIC_FILE.test(file)) return null
      const data = await readFile(path.join(sharedDir, file)).catch(() => null)
      return data && { data, type: TYPES[file.split('.').pop()] }
    }
    if (!FILE.test(file)) return null
    try {
      return { data: await readFile(path.join(dir(cardId), file)), type: TYPES[file.split('.').pop()] }
    } catch {
      return null
    }
  }

  /** A newer version of a card takes the older one's tracks, as it does its scenes (http.mjs). */
  async function inherit(fromId, toId) {
    const tracks = (await read(fromId)).filter(track => FILE.test(track.file))
    if (!tracks.length) return
    await mkdir(dir(toId), { recursive: true })
    for (const track of tracks) await copyFile(path.join(dir(fromId), track.file), path.join(dir(toId), track.file))
    await change(toId, async () => ({ tracks, result: null }))
  }

  return { list, listShared, add, addShared, update, updateShared, remove, removeShared, readTrack, inherit }
}
