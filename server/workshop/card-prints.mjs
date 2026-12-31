// @ts-check
// A card's fingerprint (format.mjs cardPrint) kept while its file stays as it was read. 已安装 asks it of every card from
// the workshop each time it is opened, and 「和工坊里审核过的版本相同」 looks at every card here: reading and hashing
// them all anew took seconds on a phone with many cards, and every other button waited behind it.
import path from 'node:path'
import { readdir, stat } from 'node:fs/promises'
import { readJsonFile, writeJson } from '../store.mjs'
import { CARD_PRINT_FORM, cardPrint } from './format.mjs'

const stampOf = info => [info.ino, info.size, info.mtimeMs, info.ctimeMs].join(':')

/** @param file - where they are kept for the next start; one that does not read is made anew. */
export function createCardPrints({ store, file }) {
  let kept = null
  let changed = false
  const load = () => (kept ??= readJsonFile(file, {}).catch(() => ({})).then(value => new Map(value?.form === CARD_PRINT_FORM && value.cards && typeof value.cards === 'object' ? Object.entries(value.cards) : [])))
  const cardFile = id => path.join(store.dirs.cards, id, 'card.json')

  /** What is known of a card: { stamp, print, file (its own file's SHA-256), was (its print when imported), direct }. */
  const look = id => stat(cardFile(id)).catch(() => null)
  /** @param {string} id @param {import('node:fs').Stats | null | Promise<import('node:fs').Stats | null>} [seen] */
  async function factsOf(id, seen = look(id)) {
    const cards = await load()
    // The stamp before the reading: a card saved meanwhile has another one, and is read again the next time.
    const info = await seen
    const stamp = info ? stampOf(info) : null
    const known = cards.get(id)
    if (stamp && known?.stamp === stamp) return known
    if (known) {
      cards.delete(id)
      changed = true
    }
    // Not there: the store's own 404.
    const card = await store.getCard(id)
    const facts = { stamp, print: cardPrint(card), file: card.fileSha256 ?? null, was: card.filePrint ?? null, ...(card.direct ? { direct: true } : {}) }
    if (stamp) {
      cards.set(id, facts)
      changed = true
    }
    return facts
  }

  return {
    print: async id => (await factsOf(id)).print,
    /** Every card here that was imported from a file and not changed since: [{ id, file }]. One that does not read is left out. */
    async unchanged() {
      const ids = (await readdir(store.dirs.cards).catch(() => [])).filter(id => /^[\w-]{1,64}$/.test(id))
      const out = []
      // Looked at side by side, read one after another: a card can be megabytes.
      const seen = await Promise.all(ids.map(look))
      for (const [i, id] of ids.entries()) {
        const facts = await factsOf(id, seen[i]).catch(() => null)
        if (facts?.file && !facts.direct && facts.was === facts.print) out.push({ id, file: facts.file })
      }
      const cards = await load()
      const here = new Set(ids)
      for (const id of cards.keys()) if (!here.has(id)) {
        cards.delete(id)
        changed = true
      }
      return out
    },
    /** Written down for the next start, when there is something new. Not written: worked out again then. */
    async keep() {
      if (!changed) return
      changed = false
      await writeJson(file, { form: CARD_PRINT_FORM, cards: Object.fromEntries(await load()) }).catch(() => { changed = true })
    },
  }
}
