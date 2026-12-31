// @ts-check
// 悬案 (`book.mysteries`): something that happened before the story began, found out a piece at a time. A piece is a
// clue, had with a mark (`flag`) an event's option leaves; two clues that belong together can be put side by side by
// the player, and what they come to is a mark of its own, which later events may ask for. The model is told the whole
// truth and to keep it to itself (server/sim.mjs). Pure, shared by the page and the server.
const clip = (value, max = 24) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const MAX_MYSTERIES = 8
const MAX_CLUES = 16
const MAX_LINKS = 10

/**
 * [{ id, name, ask (the question), flag (the mark that opens it), truth (for the model only), end? { flag, text } (the
 *    mark that closes it, and what is written last), clues: [{ flag, name, text, hint? (where to look, while it is not
 *    had) }], links: [{ of: [flag, flag], flag, name, text }] }]
 */
export function cleanMysteries(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, MAX_MYSTERIES).map((item, i) => {
    const clues = (Array.isArray(item?.clues) ? item.clues : []).slice(0, MAX_CLUES)
      .map(clue => ({ flag: clip(clue?.flag), name: clip(clue?.name, 16), text: clip(clue?.text, 160), ...(clip(clue?.hint, 40) ? { hint: clip(clue.hint, 40) } : {}) }))
      .filter(clue => clue.flag && clue.name && clue.text)
    const links = (Array.isArray(item?.links) ? item.links : []).slice(0, MAX_LINKS)
      .map(link => ({ of: (Array.isArray(link?.of) ? link.of : []).map(flag => clip(flag)).slice(0, 2), flag: clip(link?.flag), name: clip(link?.name, 16), text: clip(link?.text, 200) }))
    // What a link comes to may be put beside something in its turn.
    const known = new Set([...clues, ...links].map(one => one.flag))
    return {
      id: clip(item?.id) || `mystery-${i + 1}`,
      name: clip(item?.name, 16),
      ask: clip(item?.ask, 60),
      flag: clip(item?.flag),
      truth: clip(item?.truth, 900),
      ...(clip(item?.end?.flag) ? { end: { flag: clip(item.end.flag), text: clip(item.end.text, 200) } } : {}),
      clues,
      links: links.filter(link => link.flag && link.name && link.text && link.of.length === 2 && link.of[0] !== link.of[1] && link.of.every(flag => known.has(flag))),
    }
  }).filter(item => item.name && item.flag && item.clues.length)
}

const has = (sim, flag) => (sim?.flags ?? []).includes(flag)
/** The one this story is about, or null. */
export const mysteryOf = (sim, book) => (book?.mysteries ?? []).find(item => has(sim, item.flag)) ?? null

/** How far it has come: { clues, links } each with `got`, `left` (links there to be made of what is had), `done`. */
export function mysteryState(sim, mystery) {
  const clues = mystery.clues.map(clue => ({ ...clue, got: has(sim, clue.flag) }))
  const links = mystery.links.map(link => ({ ...link, got: has(sim, link.flag), ready: link.of.every(flag => has(sim, flag)) }))
  return { clues, links, left: links.filter(link => link.ready && !link.got).length, done: Boolean(mystery.end && has(sim, mystery.end.flag)) }
}

/** The link two things had would make, not made yet; or null. */
export function linkFor(sim, book, a, b) {
  const mystery = mysteryOf(sim, book)
  return mystery?.links.find(link => link.of.includes(a) && link.of.includes(b) && a !== b && link.of.every(flag => has(sim, flag)) && !has(sim, link.flag)) ?? null
}

/** What a mark is in the story's mystery: its clue or link, or null. */
export const clueOf = (book, flag) => (book?.mysteries ?? []).flatMap(item => [...item.clues, ...item.links]).find(one => one.flag === flag) ?? null
