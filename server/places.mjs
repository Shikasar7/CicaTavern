// @ts-check
// 一键画地点 (视觉小说 → 场景): the places a card's story happens in, to give each a background. Those the card's
// worldbook writes as <place name="…"> entries are read as they are (no model); the helper model adds the rest from
// the card, its lore and a chat's recent turns. Places that already have a picture are left out; the page shows the
// list to tick and rename before anything is drawn.
import { matchScene, normalizePlace } from '../web/shared/vn.js'
import { entryText } from './worldbook.mjs'

// At most this many offered at once (each one is a picture to pay for).
export const MAX_PLACES = 20
const SOURCES = ['book', 'card', 'chat']
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)

/** The places the worldbooks name in <place name="…"> entries: { name, note, source: 'book' }. */
export function placesInBooks(books) {
  const out = []
  for (const book of books ?? []) {
    for (const entry of book?.entries ?? []) {
      if (!entry || entry.enabled === false || typeof entry.content !== 'string') continue
      for (const found of entry.content.matchAll(/<place\s+name\s*=\s*["“']([^"”'<>]{1,40})["”']\s*>([\s\S]*?)(?:<\/place>|$)/gi)) {
        const name = clip(found[1], 40)
        if (name) out.push({ name, note: clip(entryText({ ...entry, content: found[2] }).replace(/<[^>]+>/g, ''), 60), source: 'book' })
      }
    }
  }
  return out
}

/**
 * What the helper is asked: the places of this story worth a background each, as JSON.
 * @param material - the card and its lore (roster.mjs draftMaterial); turns - a chat's recent turns (chatMaterial), or ''.
 * @param known - place names already listed (pictured, or from the worldbook): not to repeat.
 */
export function placeDraftRequest(material, turns = '', known = []) {
  const task = [
    'TASK: list the places where this story\'s scenes happen, each to get one background picture (no people in it) for a visual novel.',
    '- Concrete spots a scene can be set in: a room, a building, a street, a courtyard, a forest clearing, a shop. Not whole countries or regions unless the story only ever says that; not abstract things.',
    '- Name each as the story does, in the story\'s language (Chinese for a Chinese story), short (2-12 characters). One entry per place: two names for the same spot are one entry.',
    '- "note": what it looks like, in a few Chinese words (at most 30 characters), from the material; a plausible look that fits the setting when it does not say.',
    '- "source": "chat" when the place is in the recent turns, else "book" when it comes from a lore entry, else "card".',
    known.length ? `- Leave out these, already listed: ${known.slice(0, 60).join('、')}` : '',
    `- The most important first (where the story is now, where it keeps going back to). At most ${MAX_PLACES - Math.min(known.length, 10)}.`,
    'Reply with a JSON array only, no other text: [{"name": "…", "note": "…", "source": "card" | "book" | "chat"}]',
  ].filter(Boolean).join('\n')
  const parts = [material, turns ? `<recent_turns>\n${turns}\n</recent_turns>` : ''].filter(Boolean).join('\n\n')
  return {
    system: 'You list the settings of a story for a background painter. You reply with JSON only.',
    messages: [{ role: 'user', content: `${parts}\n\n${task}` }],
    maxTokens: 8192, boundedOutput: true,
  }
}

/** The helper's answer → [{ name, note, source }] (an answer that is not the list: []). */
export function parsePlaceDraft(answer) {
  const value = String(answer ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '')
  const start = value.indexOf('[')
  const end = value.lastIndexOf(']')
  if (start < 0 || end <= start) return []
  let list
  try {
    list = JSON.parse(value.slice(start, end + 1))
  } catch {
    return []
  }
  if (!Array.isArray(list)) return []
  return list
    .map(item => (typeof item === 'string' ? { name: item } : item))
    .filter(item => item && typeof item === 'object')
    .map(item => ({ name: clip(item.name, 40), note: clip(item.note, 60), source: SOURCES.includes(item.source) ? item.source : 'card' }))
    .filter(item => item.name)
}

/**
 * The lists put together: the first of each place kept (the worldbook's before the helper's), those a scene with a
 * picture already answers to left out and counted. → { places (at most MAX_PLACES), had }
 */
export function mergePlaces(lists, scenes = []) {
  const pictured = (scenes ?? []).filter(scene => scene?.file)
  const seen = new Set()
  const places = []
  let had = 0
  for (const item of lists.flat()) {
    const key = normalizePlace(item.name)
    if (!key || seen.has(key)) continue
    seen.add(key)
    if (matchScene(item.name, pictured)) {
      had++
      continue
    }
    if (places.length < MAX_PLACES) places.push(item)
  }
  return { places, had }
}
