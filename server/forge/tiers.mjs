// @ts-check
// How much of a book read from a novel goes somewhere: 精简 / 标准 / 详细. 穿书 picks one for each of its books
// (server/forge/crossbook.mjs); 从小说抽取世界书 for the worldbook it saves (novel.mjs novelSave); 从小说开始 for the
// book's entries it puts into the card (source.mjs carriedEntries). The names and the page's sums are in
// web/shared/crossbook.js.
import { estimateTokens } from '../context.mjs'
import { MOST_HITS, TIERS, cleanTier } from '../../web/shared/crossbook.js'

// 梗概: the whole book in a few thousand characters (novel.mjs writes it from the entries).
export const MAX_DIGEST = 8000

/**
 * What each detail keeps of a book: its 梗概 at most `digest` long, of each kind the `most` met (null: all of them),
 * each entry cut to `each` characters at a sentence's end (0: whole).
 */
export const TIER_RULES = {
  lean: { digest: 1500, each: 200, most: { 人物: 20, 势力: 5, 地点: 6, 设定: 6, 物品: 3, 事件: 0 } },
  standard: { digest: 4000, each: 500, most: { 人物: 60, 势力: 15, 地点: 25, 设定: 25, 物品: 15, 事件: 20 } },
  full: { digest: MAX_DIGEST, each: 0, most: null },
}

/** A text cut to `max` at the end of a sentence where there is one past half of it. */
export function trimTo(text, max) {
  const flat = String(text ?? '').trim()
  if (!max || flat.length <= max) return flat
  const head = flat.slice(0, max)
  const end = Math.max(...['。', '！', '？', '；', '\n', '. ', '! ', '? '].map(mark => head.lastIndexOf(mark)))
  return (end > max / 2 ? head.slice(0, end + 1) : `${head.slice(0, max - 1)}…`).trim()
}

/**
 * How much an entry counts for, to keep the ones that matter most: how many stretches noted it, for a book read
 * here; for a book from a worldbook (where that is not kept), how long it is, the one everything turns on having
 * the most written of it.
 */
function weigher(entries) {
  const counted = entries.some(entry => (Number(entry.parts) || 1) > 1)
  return entry => (counted ? (Number(entry.parts) || 1) * 100_000 + entry.content.length : entry.content.length)
}

/** A book's entries at a detail: the ones kept, in the book's own order, each cut to the detail's length. */
export function tierEntries(entries, tier) {
  const rule = TIER_RULES[cleanTier(tier)]
  const list = entries ?? []
  if (!rule.most) return list.map(entry => ({ ...entry }))
  const weight = weigher(list)
  const kept = new Set(Object.entries(rule.most).flatMap(([type, most]) => list.filter(entry => entry.type === type).sort((a, b) => weight(b) - weight(a)).slice(0, most)))
  return list.filter(entry => kept.has(entry)).map(entry => ({ ...entry, content: trimTo(entry.content, rule.each) }))
}

/** A book's 梗概 at a detail: the shortened one written for it, else the whole one cut down (at a paragraph). */
export function tierDigest(book, tier) {
  const rule = TIER_RULES[cleanTier(tier)]
  const whole = String(book.digest ?? '').trim()
  const written = book.digests?.[cleanTier(tier)]
  if (written) return written.slice(0, rule.digest)
  if (whole.length <= rule.digest) return whole
  const head = whole.slice(0, rule.digest)
  // At a blank line between parts where there is one past half of it (else a line's end), no heading left hanging.
  const part = head.lastIndexOf('\n\n')
  const end = part > rule.digest / 2 ? part : head.lastIndexOf('\n')
  return (end > rule.digest / 2 ? head.slice(0, end).replace(/\n#+[^\n]*\s*$/, '') : trimTo(head, rule.digest)).trim()
}

/** Whether a detail's 梗概 wants a model to write it shorter (the whole one is longer than it holds). */
export const needsShorter = (book, tier) => !book.digests?.[tier] && String(book.digest ?? '').trim().length > TIER_RULES[tier].digest

/** What each detail comes to for one book: { lean|standard|full: { digestChars, digestTokens, entries, entryChars, entryTokens, eachTokens } }. */
export function tierStats(book) {
  return Object.fromEntries(TIERS.map(tier => {
    const digest = tierDigest(book, tier)
    // Not written shorter yet: it will be about as long as the detail allows.
    const digestChars = needsShorter(book, tier) ? TIER_RULES[tier].digest : digest.length
    const digestTokens = needsShorter(book, tier) ? Math.round(estimateTokens(digest) * (digestChars / Math.max(1, digest.length))) : estimateTokens(digest)
    const entries = tierEntries(book.entries, tier)
    const tokensOf = entry => estimateTokens(entry.content) + 10
    const entryTokens = entries.reduce((sum, entry) => sum + tokensOf(entry), 0)
    // What a turn brings in: the names said most, whose entries are the longest. Their size, not all entries' (most
    // of them a line or two), is what one comes to.
    const weight = weigher(entries)
    const met = [...entries].sort((a, b) => weight(b) - weight(a)).slice(0, MOST_HITS)
    const eachTokens = met.length ? Math.round(met.reduce((sum, entry) => sum + tokensOf(entry), 0) / met.length) : 0
    return [tier, { digestChars, digestTokens, entries: entries.length, entryChars: entries.reduce((sum, entry) => sum + entry.content.length, 0), entryTokens, eachTokens }]
  }))
}

const safeName = name => String(name ?? '').replace(/["<>《》]/g, ' ').trim()

const SHORTER_SYSTEM = `你在把一部小说的梗概写短，给角色扮演用：它会在每一轮对话里发给模型，越短越省。
要求：
- 保留：这个世界的样子和规矩、主线分几段各发生了什么、最要紧的人物和他们的关系、主要势力。
- 去掉：次要人物、细枝末节、修辞。
- 名字照原文写，一字不改。只写原梗概里有的，不补。
- 用原梗概的语言写。直接输出写短的梗概，不写标题以外的说明。`

/** The request that writes a book's 梗概 shorter, to at most `max` characters. */
export function shorterRequest(book, max) {
  return { system: SHORTER_SYSTEM, messages: [{ role: 'user', content: `<digest book="${safeName(book.name)}">\n${book.digest}\n</digest>\n\n写短到 ${max} 字以内。` }], maxTokens: Math.max(4000, max * 3), softCap: true }
}

/** An answer as a shorter 梗概: the text, without a fence round it, no longer than allowed. */
export const readShorter = (text, max) => trimTo(String(text ?? '').replace(/^```\w*\n|\n```\s*$/g, '').trim(), max)
