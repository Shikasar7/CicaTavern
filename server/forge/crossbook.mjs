// @ts-check
// 穿书 (创作角色卡 → 穿书): a card made from several novels, each read before into a worldbook (世界书 → 从小说抽取,
// or 从小说开始), the player crossing between their worlds.
//
// The books are kept beside the draft as they are ({ books: [{ name, bookId, digest, digests, entries }] }, the
// draft's .source.json). The guide talks from each book's 梗概 and 名录; the writer gets what the books have on the
// thing it writes. Saving, each book goes into the card at the detail the player picked:
// - its 梗概, sent every turn but only while the player is in that book (an `@@if` on the variable that says which);
// - its entries, found by name, as many and as long as the detail allows;
// - and one short list of all the books, always there.
import { estimateTokens } from '../context.mjs'
import { msg } from '../i18n.mjs'
import { httpError } from '../store.mjs'
import { MAX_CARRIED, MAX_CROSSBOOKS, TIERS, carriedCounts, cleanTier, crossbookTotals, bookWorldPath } from '../../web/shared/crossbook.js'
import { MAX_DIGEST, bookSource, rosterText } from './novel.mjs'
import { tierDigest, tierEntries, tierStats, trimTo } from './tiers.mjs'

export { MAX_CROSSBOOKS, TIERS, cleanTier, bookWorldPath }
export { TIER_RULES, needsShorter, readShorter, shorterRequest, tierDigest, tierEntries, tierStats, trimTo } from './tiers.mjs'

const keyOf = name => String(name ?? '').replace(/\s+/g, '').toLowerCase()
const namesOf = entry => [entry.name, ...(entry.aliases ?? [])].map(keyOf).filter(Boolean)
const safeName = name => String(name ?? '').replace(/["<>《》]/g, ' ').trim()
/**
 * A book's name as the card uses it everywhere (the list, the guide, the variable): no quotes or book marks, no
 * 「作者：…」 a file name carried. 「《诡秘之主》作者：爱潜水的乌贼」 → 「诡秘之主」.
 */
export const cleanBookName = name => String(name ?? '').replace(/\s*(?:作者|著者|author|by)\s*[:：].*$/i, '').replace(/["'<>《》「」『』【】]/g, ' ').replace(/\s+/g, ' ').trim() // i18n-ignore: words in file names
// How a name is compared: what the model writes may keep the book marks or spaces the list does not.
const bare = name => String(name ?? '').replace(/["'《》「」『』\s]/g, '')

/** The first sentence of a 梗概, as the book's line in the list. */
const lineOf = book => {
  const flat = String(book.digest ?? '').replace(/^#+[^\n]*\n/gm, '').replace(/\s+/g, ' ').trim()
  const end = flat.search(/[。！？.!?]/)
  return (end > 0 && end < 120 ? flat.slice(0, end + 1) : trimTo(flat, 100)) || '（没有梗概）'
}

/** The list of the books, sent every turn: which there are, and how the card's worldbook tells them apart. */
export function bookList(books, english = false) {
  const lines = books.map(book => `- 《${safeName(book.name)}》：${lineOf(book)}`)
  return english
    ? `<books>\nThis is a book-crossing card: {{user}} can cross between the worlds of the books below. The variable for the current world says which book {{user}} is in now; only that book's synopsis is given, the others have just a line here. An entry named 《Book》 belongs to that book.\n${lines.join('\n')}\n</books>`
    : `<books>\n这张卡是穿书：{{user}} 能在下面几本书的世界之间穿越。变量「当前世界」记着 {{user}} 现在在哪本书里；只有那本书的梗概会给你，其余的只有这里的一句话。条目名前的《书名》说明它属于哪本书。\n${lines.join('\n')}\n</books>`
}

/**
 * Which of the books an opening is set in: the one whose name, people, places and things it names most (its name
 * counting for three). null when it names none of them, or two as much.
 */
export function openingBook(text, books) {
  const flat = String(text ?? '')
  const times = key => (key.length >= 2 ? flat.split(key).length - 1 : 0)
  const scores = (books ?? []).map(book => times(String(book.name ?? '')) * 3 + (book.entries ?? []).reduce((sum, entry) => sum + [...new Set([entry.name, ...(entry.aliases ?? [])].filter(Boolean).map(String))].reduce((n, key) => n + times(key), 0), 0))
  const top = Math.max(0, ...scores)
  return top > 0 && scores.filter(score => score === top).length === 1 ? books[scores.indexOf(top)].name : null
}


const getvarOf = (path, initial) => `getvar(${JSON.stringify(`stat_data.${path}`)}, { defaults: ${JSON.stringify(initial)} })`

/**
 * The books as entries of the card, after its own: the list, each book's 梗概 (while the player is in it), and its
 * entries at its detail that the card has not written itself, named after the book.
 * @param {{ books?: any[] } | null | undefined} source - { books: [{ name, digest, digests, entries, tier }] }
 * @param {{ name: string, owner?: string, keywords?: string[], order?: number }[]} written - the card's entries
 * @param {{ world?: { path: string, initial: unknown } | null, english?: boolean }} [options] - `world`: the variable that says which book
 */
export function crossbookEntries(source, written, { world, english = false } = {}) {
  const books = source?.books ?? []
  if (!books.length) return []
  const taken = new Set(written.flatMap(entry => [entry.owner, entry.name, ...(entry.keywords ?? [])]).map(keyOf).filter(Boolean))
  let order = Math.max(0, ...written.map(entry => Number(entry.order) || 0)) + 10
  /** @type {{ name: string, keywords: string[], content: string, strategy: string, position: string, order: number }[]} */
  const out = [{ name: english ? 'Books' : '书目', keywords: [], content: bookList(books, english), strategy: 'constant', position: 'before', order: order++ }]
  for (const book of books) {
    const digest = tierDigest(book, book.tier)
    if (!digest) continue
    // 《书名》 or 书名, with or without spaces: one book either way.
    const test = world ? `@@if String(${getvarOf(world.path, world.initial)}).replace(/["'《》「」『』\\s]/g, '') === ${JSON.stringify(bare(book.name))}\n` : ''
    out.push({ name: english ? `《${book.name}》Synopsis` : `《${book.name}》梗概`, keywords: [], content: `${test}<book name="${safeName(book.name)}">\n${digest}\n</book>`, strategy: 'constant', position: 'before', order: order++ })
  }
  // Each book's entries that go in; past what the card holds, an even share each (not the first book's all).
  const usable = books.map(book => tierEntries(book.entries, book.tier).filter(entry => entry.content?.trim() && !namesOf(entry).some(name => taken.has(name))))
  const room = carriedCounts(usable.map(list => list.length), MAX_CARRIED)
  books.forEach((book, i) => {
    for (const entry of usable[i].slice(0, room[i])) {
      const keys = [...new Set([entry.name, ...(entry.aliases ?? [])].filter(Boolean))]
      const long = keys.filter(key => key.length >= 2)
      // Which book it is from, in its text too: SillyTavern does not send an entry's name, and two books may each
      // have their 皇帝 or 京城.
      const from = english ? `[From 《${book.name}》]` : `【出自《${book.name}》】`
      out.push({ name: `《${book.name}》${entry.type}：${entry.name}`, keywords: (long.length ? long : keys).slice(0, 8), content: `${from}
${entry.content}`, strategy: long.length ? 'keyword' : 'off', position: 'after', order: order++ })
    }
  })
  return out
}

/** The books as one, for the writer: every entry whole, each saying which book it is from. */
export function mergedSource(source) {
  const books = source?.books ?? []
  // Taken by turns from each book: the writer's picks (the first dozen events, the weightiest settings) are then from
  // all of them, not the first book's alone.
  const lists = books.map(book => (book.entries ?? []).map(entry => ({ ...entry, book: book.name })))
  const entries = []
  for (let i = 0; lists.some(list => i < list.length); i++) for (const list of lists) if (i < list.length) entries.push(list[i])
  return { name: books.map(book => book.name).join('、'), digest: '', entries }
}

/** What the guide reads of one book: its whole 梗概 and its 名录, in `max` characters. */
export function crossbookMaterial(book, max) {
  const head = `这是小说《${book.name}》整理出来的资料，不是原文，是这张穿书卡的几本书之一。书里一共记了 ${book.entries.length} 个条目，这里只有梗概和名录；写到某个人物或地方时，它的完整条目会另外给。名字照名录写。`
  const told = String(book.digest ?? '').trim().slice(0, Math.max(0, Math.min(MAX_DIGEST, max - head.length - 2000)))
  const roster = rosterText(book.entries, Math.max(1000, max - head.length - told.length - 40))
  return [head, told ? `# 梗概\n${told}` : '', `# 名录\n${roster}`].filter(Boolean).join('\n\n')
}

/**
 * The books picked, as they are kept: [{ name, bookId, digest, entries }]. `read` gives the novel just read (for
 * 'novel'), `getBook` a stored worldbook.
 * @param picks - [{ bookId: id | 'novel', tier }]
 */
export async function loadBooks(picks, { getBook, read }) {
  const list = (Array.isArray(picks) ? picks : []).filter(pick => pick && typeof pick === 'object')
  if (list.length < 1) throw httpError(400, msg`至少选一本书`)
  if (list.length > MAX_CROSSBOOKS) throw httpError(400, msg`穿书最多选 ${MAX_CROSSBOOKS} 本`)
  const books = []
  for (const pick of list) {
    const id = String(pick.bookId ?? '')
    let book
    if (id === 'novel') book = { bookId: 'novel', ...(await read()) }
    else {
      const stored = await getBook(id).catch(() => null)
      if (!stored) throw httpError(404, msg`找不到这本世界书`)
      book = { bookId: stored.id, ...bookSource(stored) }
    }
    if (!book.entries?.length) throw httpError(400, msg`《${book.name}》里没有能用的条目`)
    if (books.some(other => other.bookId === book.bookId)) continue
    // Two books of one name would be one world to the variable; the mark that tells them apart stays within 40.
    const base = cleanBookName(book.name).slice(0, 40) || msg`未命名`
    let name = base
    for (let n = 2; books.some(other => bare(other.name) === bare(name)); n++) name = `${base.slice(0, 37)}·${n}`
    books.push({ name, bookId: book.bookId, digest: book.digest ?? '', ...(book.digests && typeof book.digests === 'object' ? { digests: book.digests } : {}), entries: book.entries, tier: cleanTier(pick.tier) })
  }
  return books
}

/** What the draft keeps of its books (the page shows it; the books themselves are in the file beside it). */
export function sourceSummary(books) {
  const rows = books.map(book => ({ name: book.name, bookId: book.bookId, count: book.entries.length, tier: cleanTier(book.tier), tiers: tierStats(book) }))
  return {
    from: 'crossbook',
    name: books.map(book => `《${book.name}》`).join(''),
    count: books.reduce((sum, book) => sum + book.entries.length, 0),
    books: rows,
    listTokens: estimateTokens(bookList(books)),
  }
}

/** The totals for a summary as it stands (crossbookTotals over its books). */
export const summaryTotals = summary => crossbookTotals(summary.books, summary.listTokens)
