// @ts-check
// 使用空间 (设置 → 更多): how much of the disk the data folder takes, and whose it is: each card (its own files, the
// pictures and music it keeps) with each of its chats (the chat file and its 配图), then what belongs to no card.
// Only sizes are read (stat), never the files, but for the chat list's summaries (store.chatHeads, cached).
import { lstat, readdir } from 'node:fs/promises'
import path from 'node:path'
import { DIRECT_CARD } from '../web/shared/basic.js'
import { SHARED_MUSIC_FILE } from '../web/shared/game/sound.js'

// What a card's folder holds, by name: the rest of it is the card itself (card.json, the avatar, small lists).
const CARD_PARTS = {
  scenes: 'scenes', sprites: 'sprites', cgs: 'cgs', foes: 'foes', skills: 'skills', look: 'look', images: 'images', files: 'files',
  music: 'music', saves: 'saves', history: 'history', novel: 'novel',
}
// What the data folder holds besides cards, chats and their pictures, by name; the rest is 'other'.
const ROOT_PARTS = {
  presets: 'presets', 'preset-scripts': 'presets', worldbooks: 'books', logs: 'logs', forge: 'forge',
  'prompt-library': 'prompts', 'prompt-library.json': 'prompts', 'plot-drafts': 'forge', guides: 'forge',
  workspace: 'workspace', 'comfy-workflows': 'settings', 'backup-upload': 'backups', changes: 'bin', update: 'update', 'usage.jsonl': 'logs',
  extensions: 'extensions', 'extension-data': 'extensions', 'extensions.json': 'extensions', 'extensions-devices.json': 'extensions', 'extension-snapshots': 'extensions',
  addons: 'addons', 'addons.json': 'addons', 'addon-data': 'addons',
}

/** Bytes under `target` (a file, or a folder and all it holds). Links are not followed: what they point at is elsewhere. */
export async function sizeOf(target, strict = false) {
  const info = strict ? await lstat(target) : await lstat(target).catch(() => null)
  if (!info) return 0
  if (!info.isDirectory()) return info.isSymbolicLink() ? 0 : info.size
  let names = []
  try {
    names = await readdir(target)
  } catch (error) {
    if (strict) throw error
    return 0
  }
  // A few dozen at a time: one by one, a folder of tens of thousands of pictures took tens of seconds.
  let total = 0
  for (let i = 0; i < names.length; i += 64) {
    const sizes = await Promise.all(names.slice(i, i + 64).map(name => sizeOf(path.join(target, name), strict)))
    total += sizes.reduce((sum, n) => sum + n, 0)
  }
  return total
}

// Both views use exactly the same partition. The sidebar skips assets before stat'ing them.
async function measureCard(dir, parts) {
  let own = 0
  for (const name of await readdir(dir)) {
    const key = name.replace(/\.json$/, '')
    const part = Object.hasOwn(CARD_PARTS, key) && CARD_PARTS[key]
    if (part && !parts) continue
    const bytes = await sizeOf(path.join(dir, name), !parts)
    if (part) parts[part] = (parts[part] ?? 0) + bytes
    else own += bytes
  }
  return own
}

export async function cardOwnBytes(dir) {
  const info = await lstat(dir)
  if (!info.isDirectory()) return null
  return measureCard(dir)
}

/**
 * @param summarize - the chat list's summary (chats.mjs chatSummary): the same one, so its cache serves both.
 */
export function createStorage(store, { summarize, measure = cardOwnBytes, now = Date.now }) {
  // One count at a time: asked again while it runs (a second press, a phone), the same answer.
  let running = null
  /**
   * → { root, total, cards: [{ id, name, bytes, own, parts: { part: bytes }, chats: [{ id, title, turns, bytes, file, media }] }],
   *   others: [{ part, bytes }] }; cards and chats biggest first. A chat of a card that is gone is under a card with
   *   `gone: true` and the name its latest chat kept of it; 直连对话 (a card the list does not show) too, as `direct: true`.
   */
  function usage() {
    running ??= count().finally(() => {
      running = null
    })
    return running
  }

  async function count() {
    const { root } = store.dirs
    const heads = await store.chatHeads('', summarize).catch(() => [])
    const known = new Map((await store.listCardNames().catch(() => [])).map(card => [card.id, card]))
    const cards = new Map()
    const cardOf = id => {
      if (!cards.has(id)) {
        const card = known.get(id)
        cards.set(id, { id, name: card?.name ?? '', gone: !card, own: 0, parts: {}, chats: [], bytes: 0 })
      }
      return cards.get(id)
    }

    // Each card's folder: what it holds by part.
    let cardDirs = []
    try {
      cardDirs = await readdir(store.dirs.cards)
    } catch {}
    for (const id of cardDirs) {
      const dir = path.join(store.dirs.cards, id)
      const info = await lstat(dir).catch(() => null)
      if (!info?.isDirectory()) continue
      const entry = cardOf(id)
      if (entry.gone) {
        // 直连对话's own card, or a card the list could not read: its name from the file when there is one.
        const card = await store.getCard(id).catch(() => null)
        entry.gone = !card
        entry.direct = Boolean(card?.direct)
        entry.name = card?.name ?? ''
      }
      entry.own = await measureCard(dir, entry.parts).catch(() => 0)
    }

    // Each chat: its file and its folder of pictures and voice.
    const mediaRoot = path.join(root, 'media')
    const chatIds = new Set()
    for (const head of heads) {
      chatIds.add(head.id)
      const file = await sizeOf(path.join(store.dirs.chats, `${head.id}.json`))
      const media = await sizeOf(path.join(mediaRoot, head.id))
      cardOf(head.cardId ?? '').chats.push({ id: head.id, title: String(head.summary?.title ?? ''), turns: head.summary?.turns ?? 0, trial: head.trial, updatedAt: head.updatedAt, file, media, bytes: file + media })
    }

    // A deleted card's name, as its latest chat kept it: which card to bring in again for them.
    for (const entry of cards.values()) {
      if (!entry.gone || !entry.chats.length) continue
      const chat = await store.getChat(entry.chats[0].id).catch(() => null)
      entry.name = String(chat?.names?.char ?? '')
    }

    // What belongs to no card: by part, with 配图 of chats that are gone and the voice cache from media/.
    const others = {}
    const add = (part, bytes) => {
      if (bytes) others[part] = (others[part] ?? 0) + bytes
    }
    for (const name of await readdir(mediaRoot).catch(() => [])) {
      if (chatIds.has(name)) continue
      add(name === 'tts' ? 'voice' : name === 'codex-work' ? 'drawing' : 'orphanMedia', await sizeOf(path.join(mediaRoot, name)))
    }
    for (const name of await readdir(root).catch(() => [])) {
      if (['cards', 'chats', 'media'].includes(name)) continue
      // 所有卡通用的音乐 sits in ui/ with the small pictures: told apart, it may be most of it.
      if (name === 'ui') {
        for (const file of await readdir(path.join(root, name)).catch(() => [])) add(SHARED_MUSIC_FILE.test(file) ? 'music' : 'other', await sizeOf(path.join(root, name, file)))
        continue
      }
      add(ROOT_PARTS[name] ?? (/^update/.test(name) ? 'update' : /settings|providers|persona|regex|order|keys|key\.json|access|novelai|blockwords|scripts|comfy|context|stamp/.test(name) ? 'settings' : 'other'), await sizeOf(path.join(root, name)))
    }
    // A chat file whose chat could not be read is still on disk: under 'other'.
    for (const name of await readdir(store.dirs.chats).catch(() => [])) {
      if (!chatIds.has(name.replace(/\.json$/, ''))) add('other', await sizeOf(path.join(store.dirs.chats, name)))
    }

    const list = [...cards.values()].filter(card => card.own || card.chats.length || Object.keys(card.parts).length)
    for (const card of list) {
      card.chats.sort((a, b) => b.bytes - a.bytes)
      card.bytes = card.own + Object.values(card.parts).reduce((sum, n) => sum + n, 0) + card.chats.reduce((sum, chat) => sum + chat.bytes, 0)
    }
    list.sort((a, b) => b.bytes - a.bytes)
    const otherList = Object.entries(others).map(([part, bytes]) => ({ part, bytes })).sort((a, b) => b.bytes - a.bytes)
    const total = list.reduce((sum, card) => sum + card.bytes, 0) + otherList.reduce((sum, item) => sum + item.bytes, 0)
    return { root, total, cards: list, others: otherList }
  }

  // Values only, never paths or card data. Unknown sizes are retried on the next read.
  const cache = new Map()
  const maxAge = 30_000
  let generation = 0
  let reading = null
  store.onChange(change => {
    if (change.kind !== 'card') return
    generation++
    if (change.id) cache.delete(change.id)
    else cache.clear()
  })

  async function readSizes() {
    const dirs = await readdir(store.dirs.cards, { withFileTypes: true })
    const ids = dirs.filter(entry => entry.isDirectory() && entry.name !== DIRECT_CARD && /^[a-zA-Z0-9_-]{1,64}$/.test(entry.name)).map(entry => entry.name)
    const present = new Set(ids)
    for (const id of cache.keys()) if (!present.has(id)) cache.delete(id)
    const cards = []
    async function one(id) {
      const hit = cache.get(id)
      if (hit && now() < hit.until) return { id, own: hit.own }
      const start = generation
      const own = await measure(path.join(store.dirs.cards, id)).catch(() => null)
      if (start !== generation) return { id, own: null }
      if (own !== null) cache.set(id, { own, until: now() + maxAge })
      return { id, own }
    }
    for (let i = 0; i < ids.length; i += 8) cards.push(...await Promise.all(ids.slice(i, i + 8).map(one)))
    return { cards }
  }

  function cardSizes() {
    // A write during the pass invalidates its response as well as the affected cache
    // entry. Bound retries so a constantly changing library cannot starve the UI.
    reading ??= (async () => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const start = generation
        const result = await readSizes()
        if (start === generation) return result
      }
      return { cards: [], busy: true }
    })().finally(() => { reading = null })
    return reading
  }

  return { usage, cardSizes }
}
