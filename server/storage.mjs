// 使用空间 (设置 → 更多): how much of the disk the data folder takes, and whose it is: each card (its own files, the
// pictures and music it keeps) with each of its chats (the chat file and its 配图), then what belongs to no card.
// Only sizes are read (stat), never the files, but for the chat list's summaries (store.chatHeads, cached).
import { lstat, readdir } from 'node:fs/promises'
import path from 'node:path'

// What a card's folder holds, by name: the rest of it is the card itself (card.json, the avatar, small lists).
const CARD_PARTS = {
  scenes: 'scenes', sprites: 'sprites', cgs: 'cgs', foes: 'foes', skills: 'skills', look: 'look', images: 'images',
  music: 'music', saves: 'saves', history: 'history', novel: 'novel',
}
// What the data folder holds besides cards, chats and their pictures, by name; the rest is 'other'.
const ROOT_PARTS = {
  presets: 'presets', 'preset-scripts': 'presets', worldbooks: 'books', logs: 'logs', forge: 'forge',
  'prompt-library': 'prompts', 'prompt-library.json': 'prompts', 'plot-drafts': 'forge', guides: 'forge',
  workspace: 'workspace', 'comfy-workflows': 'settings', 'backup-upload': 'backups', update: 'update', 'usage.jsonl': 'logs',
}

/** Bytes under `target` (a file, or a folder and all it holds). Links are not followed: what they point at is elsewhere. */
export async function sizeOf(target) {
  const info = await lstat(target).catch(() => null)
  if (!info) return 0
  if (!info.isDirectory()) return info.isSymbolicLink() ? 0 : info.size
  let names = []
  try {
    names = await readdir(target)
  } catch {
    return 0
  }
  // A few dozen at a time: one by one, a folder of tens of thousands of pictures took tens of seconds.
  let total = 0
  for (let i = 0; i < names.length; i += 64) {
    const sizes = await Promise.all(names.slice(i, i + 64).map(name => sizeOf(path.join(target, name))))
    total += sizes.reduce((sum, n) => sum + n, 0)
  }
  return total
}

/**
 * @param summarize - the chat list's summary (chats.mjs chatSummary): the same one, so its cache serves both.
 */
export function createStorage(store, { summarize }) {
  // One count at a time: asked again while it runs (a second press, a phone), the same answer.
  let running = null
  /**
   * → { root, total, cards: [{ id, name, bytes, own, parts: { part: bytes }, chats: [{ id, title, turns, bytes, file, media }] }],
   *   others: [{ part, bytes }] }; cards and chats biggest first. A chat of a card that is gone is under a card with
   *   `gone: true`; 直连对话 (a card the list does not show) too, as `direct: true`.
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
    const known = new Map((await store.listCards().catch(() => [])).map(card => [card.id, card]))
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
      for (const name of await readdir(dir).catch(() => [])) {
        const bytes = await sizeOf(path.join(dir, name))
        const part = CARD_PARTS[name.replace(/\.json$/, '')]
        if (part && name !== 'card.json') entry.parts[part] = (entry.parts[part] ?? 0) + bytes
        else entry.own += bytes
      }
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

  return { usage }
}
