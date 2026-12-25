// 读小说（视觉小说）: a novel read a chapter at a time in the visual novel mode. Importing it makes a card of its own
// (the book: its cast, 立绘, backgrounds and CG are that card's) and a chat to read it in, one round a chapter: the
// player's line is the chapter's title, the reply is the chapter. Nothing is sent to a model to import it.
//
// The words stay the author's. A model reads each chapter once and says only who speaks each quote and how they look,
// where the story moves to, who is new (their looks as tags for the pictures, their voice) and the one moment worth a
// picture; the code puts that into the text as the visual novel's own marks (【名字|表情】 before a quote, a 地点 line)
// and the cast into the card's 角色名册. Chapters are marked as they are opened, the next one ahead in the background,
// so a long book costs only what is read; a stretch of them can be marked ahead of time, a few at once.
//
// cards/<id>/novel/book.json is the book (its chapters as places in text.txt, what each chapter's marks came to),
// cards/<id>/novel/text.txt the text: both go with the card (backups, deleting it).
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { estimateTokens } from './context.mjs'
import { msg } from './i18n.mjs'
import { estimateCost } from './models.mjs'
import { complete, isProviderRef, providerError, refLabel, resolveRef } from './providers.mjs'
import { currentOrigin, runWithOrigin } from './origin.mjs'
import { cleanRoster, ROSTER_MAX, cleanTone } from './roster.mjs'
import { httpError, newId, readJsonFile, writeJson } from './store.mjs'
import { normalizeCard } from './cards.mjs'
import { startBookChat } from './chats.mjs'
import { displayText } from './state.mjs'
import { HEADING, retryable } from './forge/novel.mjs'
import { looseJson } from './forge/prompts.mjs'

export const MAX_BOOK = 10_000_000
const MIN_BOOK = 200
// A chapter, as read: one with no headings is cut at about CUT characters; one longer than LONGEST is cut in parts.
const CUT = 6000
const LONGEST = 30_000
export const MAX_CHAPTERS = 5000
// What one request reads of a chapter: a longer one is marked in pieces of about this many characters.
const PIECE = 12_000
const MARK_TOKENS = 6000
// The most chapters marked at once (提前整理), and how many by default; the ones opened go one at a time.
export const MAX_PARALLEL = 4
const PARALLEL = 2
// How many chapters past the one being read are marked in the background: 0 to MAX_AHEAD.
export const MAX_AHEAD = 3
const AHEAD = 1
// Tries for one chapter whose request failed for a passing reason (busy, cut off) before it is left as failed.
const TRIES = 3
const WAITS = [5, 15, 40]
// Voices offered to the model to pick from, and the cast names sent with each chapter.
const MAX_VOICES = 60
const MAX_KNOWN = 120
const MAX_PLACES = 60
const FACES = ['平静', '微笑', '开心', '害羞', '生气', '难过', '惊讶', '思考']
export const TAG = '小说'

// 1,234,567: toLocaleString reads no locale on the phone's Node (no ICU).
const grouped = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
const clip = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max)
const markSafe = (value, max) => clip(value, max).replace(/[【】|｜\n]/g, '')

// ─── The text ──────────────────────────────────────────────────────

/**
 * A novel as chapters: [{ title, from, to }] over the text. By its headings when it has at least two (what comes before
 * the first, when there is some, is a chapter of its own), else in pieces of about CUT characters at paragraph ends; a
 * chapter longer than LONGEST is cut in parts, numbered after its title.
 */
export function splitChapters(text) {
  const heads = [...text.matchAll(HEADING)].map(found => ({ at: found.index, title: found[0].trim().slice(0, 60) }))
  const parts = []
  if (heads.length >= 2) {
    const before = text.slice(0, heads[0].at)
    if (before.trim().length >= 80) parts.push({ from: 0, to: heads[0].at, title: '' })
    heads.forEach((head, i) => parts.push({ from: head.at, to: heads[i + 1]?.at ?? text.length, title: head.title }))
  } else parts.push({ from: 0, to: text.length, title: '' })
  const chapters = []
  for (const part of parts) {
    const size = part.to - part.from
    const max = part.title ? LONGEST : CUT
    if (size <= max * 1.2) {
      chapters.push(part)
      continue
    }
    const pieces = cutAt(text, part.from, part.to, part.title ? Math.ceil(size / Math.ceil(size / LONGEST)) : CUT)
    pieces.forEach((piece, i) => chapters.push({ ...piece, title: part.title ? `${part.title}（${i + 1}）` : '' }))
  }
  // Untitled ones are named by their place: 开篇 before the first heading, 第 N 节 in a text with none.
  let untitled = 0
  return chapters.filter(chapter => text.slice(chapter.from, chapter.to).trim()).map(chapter => ({
    ...chapter,
    title: chapter.title || (heads.length >= 2 ? msg`开篇` : msg`第 ${++untitled} 节`),
  }))
}

/** [from, to) cut into pieces of about `size`, each ending at a line's end where there is one. */
function cutAt(text, from, to, size) {
  const out = []
  let at = from
  while (to - at > size * 1.2) {
    const end = text.lastIndexOf('\n', at + size)
    const stop = end > at + size / 2 ? end + 1 : at + size
    out.push({ from: at, to: stop })
    at = stop
  }
  out.push({ from: at, to })
  return out
}

/** A chapter's paragraphs: its lines with something in them, the heading line left out (the round's own line says it). */
export function paragraphsOf(text, title = '') {
  const lines = String(text ?? '').split('\n').map(line => line.replace(/^[ \t　]+|[ \t　]+$/g, '')).filter(Boolean)
  if (lines.length && title && lines[0] === title.replace(/（\d+）$/, '')) lines.shift()
  return lines
}

const OPENERS = { '“': '”', '「': '」', '『': '』' }

/** Where a paragraph's quotes open (outermost only: a 『』 inside a 「」 is the same quote). */
export function quoteStarts(line) {
  const starts = []
  const open = []
  let ascii = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '"') {
      if (ascii) ascii = false
      else if (!open.length) {
        ascii = true
        starts.push(i)
      }
    } else if (ascii) continue
    else if (OPENERS[c]) {
      if (!open.length) starts.push(i)
      open.push(OPENERS[c])
    } else if (open.length && c === open.at(-1)) open.pop()
  }
  return starts
}

// ─── Asking the model ──────────────────────────────────────────────

const MARK_SYSTEM = `你在把一部小说做成视觉小说：画面上有背景、说话人的立绘和名字，文字照原文一句一句显示。原文一个字都不改，你只回答演出需要知道的几件事。

<text> 是其中一章（或一章的一部分），每段前面有段号 [n]。<cast> 是前面已经认识的人物，<places> 是前面出现过的地点，<voices> 是可以选的配音音色。

回答一个 JSON 对象，对象外不写别的：
{
  "lines": [[段号, "说话人/表情", …], …],
  "places": [[段号, "地点", "时间"], …],
  "cast": [{"name": "…", "aliases": "…", "kind": "girl", "looks": "…", "outfit": "…", "about": "…", "voice": "…", "pick": "…"}],
  "cg": [段号, "这一幕画什么"]
}

lines：每个有引号对白的段写一项，段里有几处引号，就按先后写几个「说话人/表情」。
- 说话人用 <cast> 里的名字，或者这次 cast 里新写的名字。没名字的人用称呼当名字（店小二、老者、少年）。第一人称的「我」说话时写「我」在书里的名字，不知道就写「我」。
- 表情从这几个里选：平静、微笑、开心、害羞、生气、难过、惊讶、思考。看原文写的神态和语气，看不出就写平静。
- 引号里不是有人在说话（书名、引用的诗句、强调的词、心里想的）写 "-"。
- 没有引号对白的段不写。

places：故事在哪一段到了一个新地点就写一项，这一部分开头所在的地方也写（段号写 1 或它第一次出现的段）。地点用短名（「青石镇·老茶馆」「沈府后院」）；<places> 里有的地方照抄那个名字，同一个地方前后只用一个名字；时间照原文（清晨、傍晚、深夜、三日后的午后），看不出就写 ""。只是回忆或者转述别处的事，不算换地点。

cast：这一部分里第一次说话或者露面、<cast> 里还没有的人物，一人一项。路过一下、以后不会再出现的人不写。
- name：最常用的名字；aliases：别的叫法，用逗号隔开，没有写 ""。只写专指这个人的叫法，「公子」「姑娘」「师父」这类谁都能叫的不写。
- kind：girl、boy 或 other（动物、妖怪、看不出男女的）。
- looks：8 到 20 个英文 booru 标签，写不会变的长相：看上去的年龄、发色发型、瞳色、身材、明显的特征。原文没写的，按他的身份、年龄和性别给最普通的样子。
- outfit：5 到 15 个英文 booru 标签，平时穿什么。
- about：性格，一句中文。
- voice：声线，一句中文（男女、年龄感、音色、说话的样子），比如「少女，清亮，语速快，爱笑」。
- pick：从 <voices> 里挑一个最像的，写它的 id；没有 <voices> 或者都不合适就写 ""。同一章的几个人不要挑同一个；标着「已经给了某某」的是前面的人在用，先挑没人用的，都不合适才用它。

cg：这一部分里最值得画成一整张图的一幕（打斗、重逢、离别、第一次见面这类），写它所在的段号和一句画面（谁、在哪、在做什么、什么样的光）。都平平淡淡的就写 []。`

/** The request for one piece of a chapter. @param paragraphs - all of the chapter's; `from`, `to` the piece's. */
export function markRequest({ bookName, title, paragraphs, from = 0, to = paragraphs.length, cast = [], places = [], voices = [] }) {
  const known = cast.slice(0, MAX_KNOWN).map(entry => (entry.aliases ? `${entry.name}（${entry.aliases}）` : entry.name)).join('\n')
  // Who has each voice already (people met in earlier chapters): a new one is given another where one fits.
  const holders = new Map()
  for (const entry of cast) if (entry.voice) holders.set(entry.voice, [...(holders.get(entry.voice) ?? []), entry.name])
  const offered = voices.slice(0, MAX_VOICES).map(voice => `${voice.ref}：${voice.label}${holders.has(voice.ref) ? `（已经给了${holders.get(voice.ref).join('、')}）` : ''}`).join('\n') // i18n-ignore: sent to the model
  const body = paragraphs.slice(from, to).map((line, i) => `[${from + i + 1}] ${line}`).join('\n')
  const name = clip(`${bookName} · ${title}`, 80).replace(/"/g, "'")
  const content = [
    known ? `<cast>\n${known}\n</cast>` : '<cast>（还没有）</cast>',
    places.length ? `<places>\n${places.slice(-MAX_PLACES).join('\n')}\n</places>` : '',
    offered ? `<voices>\n${offered}\n</voices>` : '',
    `<text title="${name}">\n${body}\n</text>`,
    '照上面说的格式回答这一部分。', // i18n-ignore: sent to the model
  ].filter(Boolean).join('\n\n')
  return { system: MARK_SYSTEM, messages: [{ role: 'user', content }], maxTokens: MARK_TOKENS }
}

const KINDS = ['girl', 'boy', 'other']

/**
 * The model's answer as marks: { lines: { [n]: [{ who, face } | null] }, places: [{ n, place, time }], cast, cg }; null
 * when it is no answer of that shape. Paragraph numbers outside [from + 1, to] are dropped.
 */
export function readMarks(text, { from = 0, to = Infinity, voices = [] } = {}) {
  const answer = looseJson(text)
  if (!answer || typeof answer !== 'object' || Array.isArray(answer)) return null
  const inside = value => {
    const n = Math.round(Number(value))
    return Number.isFinite(n) && n > from && n <= to ? n : 0
  }
  const lines = {}
  for (const row of Array.isArray(answer.lines) ? answer.lines : []) {
    if (!Array.isArray(row)) continue
    const n = inside(row[0])
    if (!n) continue
    lines[n] = row.slice(1, 13).map(said => {
      const [who, face] = String(said ?? '').split(/[/／]/)
      const name = markSafe(who, 24)
      if (!name || name === '-') return null
      const shown = FACES.find(word => word === clip(face, 4)) ?? ''
      return { who: name, face: shown }
    })
  }
  const places = []
  for (const row of Array.isArray(answer.places) ? answer.places : []) {
    if (!Array.isArray(row)) continue
    const n = inside(row[0])
    const place = markSafe(row[1], 30)
    if (n && place && !places.some(item => item.n === n)) places.push({ n, place, time: markSafe(row[2], 20) })
  }
  places.sort((a, b) => a.n - b.n)
  const refs = new Set(voices.map(voice => voice.ref))
  const cast = []
  for (const raw of Array.isArray(answer.cast) ? answer.cast : []) {
    const name = markSafe(raw?.name, 24)
    if (!name || name === '-' || cast.some(entry => entry.name === name)) continue
    const pick = clip(raw.pick, 250)
    cast.push({
      name,
      aliases: clip(raw.aliases, 120).replace(/[【】|｜]/g, ''),
      kind: KINDS.includes(raw.kind) ? raw.kind : 'other',
      looks: clip(raw.looks, 600),
      outfit: clip(raw.outfit, 400),
      about: clip(raw.about, 120),
      voice: clip(raw.voice, 80),
      pick: refs.has(pick) ? pick : '',
    })
  }
  const cgAt = Array.isArray(answer.cg) ? inside(answer.cg[0]) : 0
  const cg = cgAt && clip(answer.cg[1], 200) ? { n: cgAt, what: clip(answer.cg[1], 200) } : null
  return { lines, places, cast, cg }
}

/** The places a book's chapters before `n` went to, as their marks named them: the latest last, each once. */
export function placesBefore(marks, n) {
  const seen = []
  for (let i = 0; i < n; i++) {
    for (const where of marks?.[i]?.ok ? marks[i].marks.places : []) {
      const at = seen.indexOf(where.place)
      if (at >= 0) seen.splice(at, 1)
      seen.push(where.place)
    }
  }
  return seen
}

/** The pieces of a chapter's paragraphs one request each reads: [from, to) at about PIECE characters. */
export function piecesOf(paragraphs) {
  const out = []
  let start = 0
  let size = 0
  paragraphs.forEach((line, i) => {
    if (size && size + line.length > PIECE) {
      out.push([start, i])
      start = i
      size = 0
    }
    size += line.length + 1
  })
  if (start < paragraphs.length) out.push([start, paragraphs.length])
  return out
}

/** Several pieces' marks as one (a chapter marked in pieces); the first piece's CG unless a later one has the only one. */
export function joinMarks(list) {
  const out = { lines: {}, places: [], cast: [], cg: null }
  for (const marks of list) {
    Object.assign(out.lines, marks.lines)
    out.places.push(...marks.places)
    for (const entry of marks.cast) if (!out.cast.some(other => other.name === entry.name)) out.cast.push(entry)
    out.cg ??= marks.cg
  }
  return out
}

/**
 * The chapter as the visual novel reads it: the author's paragraphs, a quote with its speaker's mark before it
 * (【名字|表情】「…」), a 地点 line where the story moves. Without marks: the paragraphs as they are.
 */
export function markedText(paragraphs, marks = null) {
  const out = []
  const places = new Map((marks?.places ?? []).map(item => [item.n, item]))
  paragraphs.forEach((line, i) => {
    const n = i + 1
    const where = places.get(n)
    // 时间：…｜地点：… as a reply's own header line (web/shared/vn.js headerPlace): the sign and the background.
    if (where) out.push(where.time ? `时间：${where.time}｜地点：${where.place}` : `地点：${where.place}`) // i18n-ignore: the visual novel's own header line
    const said = marks?.lines?.[n]
    if (!said?.length) return void out.push(line)
    const starts = quoteStarts(line)
    let text = line
    // From the last quote back, so the places before it stay where they are.
    for (let q = Math.min(starts.length, said.length) - 1; q >= 0; q--) {
      const who = said[q]
      if (!who) continue
      text = `${text.slice(0, starts[q])}【${who.who}|${who.face}】${text.slice(starts[q])}`
    }
    out.push(text)
  })
  return out.join('\n\n')
}

/** Around paragraph `n`, as the moment to draw: a few before it and after it. */
export function momentOf(paragraphs, n, before = 4, after = 2) {
  return paragraphs.slice(Math.max(0, n - 1 - before), Math.min(paragraphs.length, n + after)).join('\n')
}

/**
 * What marking comes to: tokens in and out for `chapters` (each { tokens }). The output is the marks alone, a small
 * share of what is read; a model that thinks first writes more (outputMost).
 */
export function markEstimate(chapters) {
  const system = estimateTokens(MARK_SYSTEM) + 400
  const input = chapters.reduce((sum, chapter) => sum + Math.round(chapter.tokens * 1.15) + system, 0)
  const output = chapters.reduce((sum, chapter) => sum + Math.max(500, Math.round(chapter.tokens * 0.16)), 0)
  return { chapters: chapters.length, input, output, outputMost: output * 3 }
}

/** The new people of a chapter put into the 角色名册: as many as it has room for, the ones it has already left as they are. */
export function withCast(roster, found) {
  const out = [...roster]
  const added = []
  const has = name => out.some(entry => entry.name === name || String(entry.aliases ?? '').split(/[,，、]/).map(alias => alias.trim()).includes(name))
  for (const person of found) {
    if (out.length >= ROSTER_MAX) break
    if (!person.looks || has(person.name)) continue
    out.push({ name: person.name, aliases: person.aliases, kind: person.kind, looks: person.looks, outfit: person.outfit, voice: person.pick, tone: cleanTone(person.voice) })
    added.push(person.name)
  }
  return { roster: cleanRoster(out), added }
}

// ─── The books ─────────────────────────────────────────────────────

/** @param deps - { media (server/media.mjs), ledger, proxyNow } */
export function createNovelVn(store, { media, ledger = null, proxyNow = () => null }) {
  const dirOf = cardId => path.join(store.dirs.cards, cardId, 'novel')
  const bookFile = cardId => path.join(dirOf(cardId), 'book.json')
  const textFile = cardId => path.join(dirOf(cardId), 'text.txt')
  const texts = new Map()
  // Changes to a book wait for the one before.
  const queues = new Map()
  const serial = (cardId, work) => {
    const next = (queues.get(cardId) ?? Promise.resolve()).catch(() => {}).then(work)
    queues.set(cardId, next)
    return next
  }
  // Marking under way, by card: { queue: [chapter], running: Set, controller, width, retry }.
  const jobs = new Map()
  // 打开第 i 章, one at a time for a book: two at once (自动 and a press of 下一章) each put the chapter in.
  const opening = new Map()
  const oneOpen = (cardId, work) => {
    const next = (opening.get(cardId) ?? Promise.resolve()).catch(() => {}).then(work)
    opening.set(cardId, next)
    return next
  }
  // The card's 角色名册 written by one chapter at a time: two at once each wrote over the other's new people.
  const rosterQueue = new Map()
  const oneRoster = (cardId, work) => {
    const next = (rosterQueue.get(cardId) ?? Promise.resolve()).catch(() => {}).then(work)
    rosterQueue.set(cardId, next)
    return next
  }
  /** A wait that 停下 cuts short. */
  const pause = (ms, signal) => new Promise(resolve => {
    const timer = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(timer)
      resolve()
    }, { once: true })
  })

  async function loadBook(cardId) {
    const book = await readJsonFile(bookFile(cardId)).catch(() => null)
    if (!book) throw httpError(404, msg`这本小说不在了`)
    return book
  }
  const saveBook = (cardId, book) => writeJson(bookFile(cardId), book)
  const change = (cardId, fn) => serial(cardId, async () => {
    const book = await loadBook(cardId)
    await fn(book)
    await saveBook(cardId, book)
    return book
  })
  async function textOf(cardId) {
    if (!texts.has(cardId)) {
      if (texts.size > 4) texts.clear()
      texts.set(cardId, await readFile(textFile(cardId), 'utf8'))
    }
    return texts.get(cardId)
  }
  const chapterText = async (cardId, book, i) => (await textOf(cardId)).slice(book.chapters[i].from, book.chapters[i].to)

  /** The text as sent: line ends as \n, no BOM, trimmed; refused when too short or too long. */
  function cleanText(text) {
    const whole = String(text ?? '').replace(/\r\n?/g, '\n').replace(/^﻿/, '').trim()
    if (whole.length < MIN_BOOK) throw httpError(400, msg`这个文件太短了，不像一部小说`)
    if (whole.length > MAX_BOOK) throw httpError(400, msg`这个文件有 ${grouped(whole.length)} 字，最多读 ${grouped(MAX_BOOK)} 字。先拆成几个文件`)
    return whole
  }

  /** The chapters a book was handed as (an epub's own) put in one text, or the text cut at its headings. */
  function chaptersOf({ text, chapters }) {
    if (Array.isArray(chapters) && chapters.length) {
      let whole = ''
      const out = []
      for (const chapter of chapters.slice(0, MAX_CHAPTERS)) {
        const body = String(chapter?.text ?? '').replace(/\r\n?/g, '\n').trim()
        if (!body) continue
        const title = clip(chapter.title, 60) || msg`第 ${out.length + 1} 节`
        const from = whole.length
        whole += `${body}\n\n`
        out.push({ from, to: whole.length, title })
      }
      const clean = cleanText(whole)
      // A chapter longer than LONGEST is cut in parts as a text's would be.
      const cut = out.flatMap(chapter => {
        const size = chapter.to - chapter.from
        if (size <= LONGEST * 1.2) return [chapter]
        return cutAt(clean, chapter.from, Math.min(chapter.to, clean.length), Math.ceil(size / Math.ceil(size / LONGEST))).map((piece, i) => ({ ...piece, title: `${chapter.title}（${i + 1}）` }))
      })
      return { whole: clean, chapters: cut.filter(chapter => chapter.from < clean.length).map(chapter => ({ ...chapter, to: Math.min(chapter.to, clean.length) })) }
    }
    const whole = cleanText(text)
    const found = splitChapters(whole)
    if (found.length > MAX_CHAPTERS) throw httpError(400, msg`这个文件切出来有 ${found.length} 章，最多 ${MAX_CHAPTERS} 章。先拆成几个文件`)
    return { whole, chapters: found }
  }

  /** The model chapters are marked with: the book's own pick, else the 辅助模型, else the default model (a provider's). */
  async function modelRef(book) {
    const settings = await store.getSettings()
    const helper = (await media.settings()).helperModel
    return [book?.model, helper, settings.model].find(ref => ref && isProviderRef(ref)) ?? ''
  }

  async function estimateView(ref, chapters) {
    const counted = markEstimate(chapters)
    const modelId = ref ? ref.slice(ref.indexOf('/') + 1) : ''
    return {
      ...counted,
      model: ref ? (refLabel(ref, await store.getProviders()) ?? ref) : '',
      cost: modelId ? estimateCost(modelId, { input: counted.input, output: counted.output }) : null,
      costMost: modelId ? estimateCost(modelId, { input: counted.input, output: counted.outputMost }) : null,
    }
  }

  /** 选了文件: how it cuts and what marking it all would come to; nothing kept. */
  async function inspect(body = {}) {
    const { whole, chapters } = chaptersOf(body)
    const sized = chapters.map(chapter => ({ title: chapter.title, chars: chapter.to - chapter.from, tokens: estimateTokens(whole.slice(chapter.from, chapter.to)) }))
    const ref = await modelRef({ model: typeof body.model === 'string' ? body.model : '' })
    return {
      chars: whole.length,
      chapters: sized.map(({ title, chars }) => ({ title, chars })),
      // The whole book, and the first ten chapters (what a first sitting takes).
      estimate: await estimateView(ref, sized),
      first: await estimateView(ref, sized.slice(0, 10)),
    }
  }

  /** The book's own card: no prompts of its own (nothing is written in it), its tag and a note of what it is. */
  function bookCard(name, chapters) {
    const card = normalizeCard({ name, creator_notes: msg`从小说导入，共 ${chapters} 章。在视觉小说模式里按章节读：目录在右下角。` })
    card.tags = [TAG]
    card.novel = true
    return card
  }

  /** 导入小说: the card, the book beside it and the chat to read in, its first chapter open (and marked, unless marking is off). */
  async function create(body = {}) {
    const { whole, chapters } = chaptersOf(body)
    const name = clip(String(body.name ?? '').replace(/\.(txt|md|text|epub)$/i, ''), 60) || msg`小说`
    const card = bookCard(name, chapters.length)
    const style = clip(body.style, 300)
    if (style) card.media = media.cardMediaOf({ media: { style } })
    await store.saveCard(card)
    await mkdir(dirOf(card.id), { recursive: true })
    await writeFile(textFile(card.id), whole, 'utf8')
    const book = {
      version: 1,
      name,
      chars: whole.length,
      chapters: chapters.map(({ from, to, title }) => ({ from, to, title })),
      model: typeof body.model === 'string' ? body.model.trim().slice(0, 200) : '',
      // 整理: 'auto' marks each chapter as it is opened (and AHEAD more); 'off' reads the text as it is.
      marking: body.marking === 'off' ? 'off' : 'auto',
      ahead: AHEAD,
      parallel: PARALLEL,
      cg: body.cg !== false,
      at: 0,
      nodes: {},
      marks: {},
      people: {},
      createdAt: new Date().toISOString(),
    }
    await saveBook(card.id, book)
    const chat = await newChat(card.id, book)
    // The import window said what tidying comes to: the player has asked for these.
    await open(card.id, 0, { asked: true })
    return { cardId: card.id, chatId: chat.id }
  }

  /** A chat to read the book in: its opening says what the book is, the chapters come in as they are opened. */
  async function newChat(cardId, book) {
    const opening = msg`《${book.name}》\n\n共 ${book.chapters.length} 章，${grouped(book.chars)} 字。`
    const chat = await startBookChat(store, cardId, { title: msg`《${book.name}》`, opening, book: { cardId } })
    await change(cardId, fresh => {
      fresh.chatId = chat.id
      fresh.nodes = {}
    })
    return chat
  }

  /** The chat the book is read in, made again when it was deleted. */
  async function chatOf(cardId, book) {
    const chat = book.chatId ? await store.getChat(book.chatId).catch(() => null) : null
    return chat ?? newChat(cardId, book)
  }

  /** The chapter's text as the chat keeps it: marked when its marks are in. */
  async function shownChapter(cardId, book, i) {
    const chapter = book.chapters[i]
    const paragraphs = paragraphsOf(await chapterText(cardId, book, i), chapter.title)
    const marks = book.marks[i]?.ok ? book.marks[i].marks : null
    return markedText(paragraphs, marks)
  }

  /**
   * 打开第 i 章: the chapters up to it put into the chat in order (each a round: its title, its text), the book's place
   * set to it, and it and the ones after it marked (as many as 提前 says).
   */
  function open(cardId, i, { asked = false } = {}) {
    return oneOpen(cardId, () => openNow(cardId, i, asked))
  }

  async function openNow(cardId, i, asked) {
    let book = await loadBook(cardId)
    const at = Math.max(0, Math.min(book.chapters.length - 1, Math.round(Number(i)) || 0))
    const chat = await chatOf(cardId, book)
    book = await loadBook(cardId)
    const missing = []
    for (let n = 0; n <= at; n++) if (!book.nodes[n] || !chat.nodes[book.nodes[n]]) missing.push(n)
    if (missing.length) {
      const shown = {}
      for (const n of missing) shown[n] = await shownChapter(cardId, book, n)
      const unmarked = missing.filter(n => !book.marks[n]?.ok)
      const placed = await store.withChat(chat.id, async () => {
        const fresh = await store.getChat(chat.id)
        const nodes = {}
        // The round goes after the latest chapter already in: chapters come in in the book's order.
        let tip = fresh.nodes.root
        for (const [n, id] of Object.entries(book.nodes).sort((a, b) => a[0] - b[0])) if (Number(n) < at && fresh.nodes[id]) tip = fresh.nodes[id]
        const now = new Date().toISOString()
        for (const n of missing) {
          const title = book.chapters[n].title
          const user = { id: newId(), parent: tip.id, role: 'user', text: title, prompt: title, injected: [], injectedTitles: [], templateErrors: [], sel: null, createdAt: now, imported: true }
          const reply = { id: newId(), parent: user.id, role: 'assistant', text: shown[n], display: displayText(shown[n]), state: tip.state ?? {}, stateChanges: [], sdk: null, model: null, sel: null, createdAt: now, imported: true, chapter: n }
          fresh.nodes[user.id] = user
          fresh.nodes[reply.id] = reply
          tip.sel = user.id
          user.sel = reply.id
          tip = reply
          nodes[n] = reply.id
        }
        fresh.book = { ...fresh.book, cardId, at: nodes[at] ?? book.nodes[at] }
        // On the path: a chapter put in ahead for its pictures (placeAhead) sits off it until it is opened.
        let walk = fresh.nodes[nodes[at] ?? book.nodes[at]]
        while (walk?.parent) {
          delete walk.ahead
          fresh.nodes[walk.parent].sel = walk.id
          walk = fresh.nodes[walk.parent]
        }
        fresh.updatedAt = now
        await store.saveChat(fresh)
        return nodes
      })
      book = await change(cardId, fresh => {
        Object.assign(fresh.nodes, placed)
        fresh.at = at
      })
      // A chapter whose marks came in while it was being put in (its text read before them): its marked text now.
      for (const n of unmarked) if (book.marks[n]?.ok) await refreshShown(cardId, book, n)
    } else {
      await store.withChat(chat.id, async () => {
        const fresh = await store.getChat(chat.id)
        // On the path the chapters were put in (a reply's 版本 switched elsewhere would hide the later ones).
        const node = fresh.nodes[book.nodes[at]]
        let walk = node
        while (walk?.parent) {
          delete walk.ahead
          fresh.nodes[walk.parent].sel = walk.id
          walk = fresh.nodes[walk.parent]
        }
        fresh.book = { ...fresh.book, cardId, at: node.id }
        fresh.updatedAt = new Date().toISOString()
        await store.saveChat(fresh)
      })
      book = await change(cardId, fresh => void (fresh.at = at))
    }
    if (book.marking !== 'off') {
      const ahead = Array.from({ length: 1 + (book.ahead ?? AHEAD) }, (_, k) => at + k).filter(n => n < book.chapters.length && !book.marks[n]?.ok)
      // The chapter opened is the player's asking; the ones after it the app's own doing as the reading goes on (origin.mjs).
      enqueue(cardId, ahead, { first: true, unasked: n => !asked && n > at })
    }
    return view(cardId)
  }

  /**
   * 提前画: chapter i in the chat (with those before it not in yet) for its CG to be drawn on, without moving the reading
   * there: a branch off the latest chapter in, off the chat's path until it is opened (openNow puts it on).
   * @returns { nodeId, drawn } — drawn: it has a picture already.
   */
  function placeAhead(cardId, i) {
    return oneOpen(cardId, async () => {
      let book = await loadBook(cardId)
      const at = Math.round(Number(i))
      if (!book.chapters[at]) throw httpError(404, msg`没有这一章`)
      const chat = await chatOf(cardId, book)
      book = await loadBook(cardId)
      const there = book.nodes[at] && chat.nodes[book.nodes[at]]
      if (there) return { nodeId: there.id, drawn: Boolean(there.media?.images?.length) }
      const missing = []
      for (let n = 0; n <= at; n++) if (!book.nodes[n] || !chat.nodes[book.nodes[n]]) missing.push(n)
      const shown = {}
      for (const n of missing) shown[n] = await shownChapter(cardId, book, n)
      const placed = await store.withChat(chat.id, async () => {
        const fresh = await store.getChat(chat.id)
        const nodes = {}
        let tip = fresh.nodes.root
        for (const [n, id] of Object.entries(book.nodes).sort((a, b) => a[0] - b[0])) if (Number(n) < missing[0] && fresh.nodes[id]) tip = fresh.nodes[id]
        const now = new Date().toISOString()
        missing.forEach((n, k) => {
          const title = book.chapters[n].title
          // `ahead`: off the path (chats.mjs nextOf) until it is opened.
          const user = { id: newId(), parent: tip.id, role: 'user', text: title, prompt: title, injected: [], injectedTitles: [], templateErrors: [], sel: null, createdAt: now, imported: true, ...(k === 0 ? { ahead: true } : {}) }
          const reply = { id: newId(), parent: user.id, role: 'assistant', text: shown[n], display: displayText(shown[n]), state: tip.state ?? {}, stateChanges: [], sdk: null, model: null, sel: null, createdAt: now, imported: true, chapter: n }
          fresh.nodes[user.id] = user
          fresh.nodes[reply.id] = reply
          // The chapter in before them keeps its place on the path; the ones put in here follow each other.
          if (k > 0) tip.sel = user.id
          user.sel = reply.id
          tip = reply
          nodes[n] = reply.id
        })
        fresh.updatedAt = now
        await store.saveChat(fresh)
        return nodes
      })
      book = await change(cardId, fresh => void Object.assign(fresh.nodes, placed))
      return { nodeId: book.nodes[at], drawn: false }
    })
  }

  // ─── Marking ───────────────────────────────────────────────────────

  /** Chapters to mark, in this order; `first`: ahead of the ones already waiting (the one being opened); `unasked`: n → nobody asked for that one. */
  function enqueue(cardId, chapters, { first = false, width = 1, again = false, unasked = () => false } = {}) {
    let job = jobs.get(cardId)
    if (!job) {
      job = { queue: [], running: new Set(), controller: new AbortController(), width: 1, retry: null, again: new Set(), origins: new Map() }
      jobs.set(cardId, job)
    }
    // 重新整理: marked anew though they have marks; theirs stay until the new ones are in.
    if (again) for (const n of chapters) job.again.add(n)
    const fresh = chapters.filter(n => !job.queue.includes(n) && !job.running.has(n))
    // Each chapter goes out as who asked for it, not as the one before it in the queue; the player's own asking stands.
    for (const n of chapters) {
      const origin = unasked(n) ? { ...currentOrigin(), kind: 'background' } : currentOrigin()
      if (fresh.includes(n) || origin.kind === 'user') job.origins.set(n, origin)
    }
    job.queue = first ? [...fresh, ...job.queue] : [...job.queue, ...fresh]
    job.width = Math.max(job.width, width)
    pump(cardId)
  }

  function pump(cardId) {
    const job = jobs.get(cardId)
    if (!job) return
    while (job.running.size < job.width && job.queue.length && !job.controller.signal.aborted) {
      const n = job.queue.shift()
      job.running.add(n)
      runWithOrigin(job.origins.get(n), () => markChapter(cardId, n, job)).finally(() => {
        job.running.delete(n)
        // A job stopped (停下) while this was asked: a newer one may have its place, and it is that one's to run.
        if (jobs.get(cardId) !== job) return
        if (!job.queue.length && !job.running.size) jobs.delete(cardId)
        else pump(cardId)
      })
    }
    if (!job.queue.length && !job.running.size) jobs.delete(cardId)
  }

  async function voicesNow() {
    try {
      const { sources } = await media.voices()
      return sources.filter(source => source.configured && Array.isArray(source.voices)).flatMap(source => source.voices.filter(voice => voice && typeof voice === 'object').map(voice => ({ ref: voice.ref, label: clip(`${source.label} · ${voice.label}`, 60) }))).filter(voice => voice.ref).slice(0, MAX_VOICES)
    } catch {
      return []
    }
  }

  /** One request, with what it came to counted under the book. */
  async function ask(cardId, book, request, signal) {
    const ref = await modelRef(book)
    if (!ref) throw httpError(400, msg`还没有能整理章节的模型：在「设置 → 模型」或「配图与朗读」的辅助模型里选一个供应商的模型`)
    const { provider, modelId } = resolveRef(ref, await store.getProviders())
    let result
    try {
      result = await complete(provider, modelId, { ...request, signal }, { proxy: proxyNow() })
    } catch (error) {
      if (signal.aborted || error.status) throw error
      throw Object.assign(httpError(502, providerError(provider, error)), { providerStatus: error.providerStatus ?? 0 })
    }
    if (ledger && result.usage) await ledger.recordTurn({ id: `novel-${cardId}`, title: msg`读小说：${book.name}`, cardId }, { model: ref, usage: result.usage, createdAt: new Date().toISOString() }).catch(() => {})
    return result
  }

  /** Chapter n marked: its pieces asked, the marks put into its text in the chat, its new people into the 角色名册. */
  async function markChapter(cardId, n, job) {
    const signal = job.controller.signal
    let book = await loadBook(cardId)
    if (book.marks[n]?.ok && !job.again?.has(n)) return
    const chapter = book.chapters[n]
    const paragraphs = paragraphsOf(await chapterText(cardId, book, n), chapter.title)
    const voices = await voicesNow()
    let marks = null
    let failure = null
    for (let attempt = 0; attempt < TRIES && !marks && !signal.aborted; attempt++) {
      try {
        const found = []
        for (const [from, to] of piecesOf(paragraphs)) {
          const card = await store.getCard(cardId)
          const roster = media.cardMediaOf(card).roster
          const people = (await loadBook(cardId)).people ?? {}
          const cast = [...roster.map(entry => ({ name: entry.name, aliases: entry.aliases, voice: entry.voice })), ...Object.keys(people).filter(name => !roster.some(entry => entry.name === name)).map(name => ({ name, voice: people[name].voice }))]
          // The places so far (this chapter's earlier pieces too): the same place keeps its name, and so its background.
          const places = [...placesBefore((await loadBook(cardId)).marks, n), ...found.flatMap(piece => piece.places.map(where => where.place))]
          const request = markRequest({ bookName: book.name, title: chapter.title, paragraphs, from, to, cast, places, voices })
          let piece = null
          // An answer of another shape is asked for once more.
          for (let again = 0; again < 2 && !piece; again++) piece = readMarks((await ask(cardId, book, request, signal)).text, { from, to, voices })
          if (!piece) throw httpError(502, msg`模型没有按格式回答`)
          found.push(piece)
          // The new people of this piece are known to the next.
          if (piece.cast.length) await takeCast(cardId, piece.cast)
        }
        marks = joinMarks(found)
      } catch (error) {
        failure = error
        // A wrong key, a model that is not there: asking again changes nothing.
        const lasting = [400, 401, 403, 404].includes(error.providerStatus)
        if (signal.aborted || lasting || (error.status && error.status < 500 && error.status !== 429) || !retryable(error) && error.status !== 502) break
        job.retry = { chapter: n, message: error.message, until: Date.now() + WAITS[attempt] * 1000 }
        await pause(WAITS[attempt] * 1000, signal)
        job.retry = null
      }
    }
    job.again?.delete(n)
    if (signal.aborted) return
    book = await change(cardId, fresh => {
      // 重新整理 that did not come through: the marks it had stay (the chat shows them), the failure said beside them.
      if (!marks && fresh.marks[n]?.ok) {
        fresh.marks[n].againError = failure?.message ?? msg`没整理成`
        return
      }
      fresh.marks[n] = marks ? { ok: true, at: new Date().toISOString(), marks: { lines: marks.lines, places: marks.places, cg: marks.cg }, cast: marks.cast.map(person => person.name) } : { ok: false, error: failure?.message ?? msg`没整理成` }
    })
    if (!marks) return
    await refreshShown(cardId, book, n)
  }

  /** Chapter n's text in the chat as its marks have it, when the chapter is in the chat. */
  async function refreshShown(cardId, book, n) {
    const nodeId = book.nodes[n]
    if (!book.chatId || !nodeId) return
    const text = await shownChapter(cardId, book, n)
    await store.withChat(book.chatId, async () => {
      const chat = await store.getChat(book.chatId).catch(() => null)
      const node = chat?.nodes[nodeId]
      if (!node) return
      node.text = text
      node.display = displayText(text)
      chat.updatedAt = new Date().toISOString()
      await store.saveChat(chat)
    })
  }

  /** New people into the book's list (性格, 声线) and, with room and a look, the card's 角色名册. */
  async function takeCast(cardId, found) {
    await change(cardId, book => {
      book.people ??= {}
      for (const person of found) if (!book.people[person.name]) book.people[person.name] = { about: person.about, voice: person.voice, kind: person.kind }
    })
    const added = await oneRoster(cardId, async () => {
      const card = await store.getCard(cardId)
      const current = media.cardMediaOf(card)
      const { roster, added: fresh } = withCast(current.roster, found)
      if (fresh.length) await media.saveCardMedia(cardId, { ...current, roster })
      return fresh
    })
    if (!added.length) return
    await change(cardId, book => void (book.castAt = Date.now()))
  }

  // ─── What the page sees ────────────────────────────────────────────

  // Each chapter's tokens, counted once: the text never changes, and the 目录 asks for the view every few seconds
  // while chapters are tidied (a long book took most of a tenth of a second to count each time).
  const counted = new Map()
  async function chapterTokens(cardId, book) {
    const kept = counted.get(cardId)
    if (kept && kept.length === book.chapters.length) return kept
    const text = await textOf(cardId)
    const tokens = book.chapters.map(chapter => estimateTokens(text.slice(chapter.from, chapter.to)))
    if (counted.size > 4) counted.clear()
    counted.set(cardId, tokens)
    return tokens
  }

  async function view(cardId) {
    const book = await loadBook(cardId)
    const job = jobs.get(cardId)
    const read = new Set(Object.keys(book.nodes).map(Number))
    const stateOf = i => (job?.running.has(i) ? 'busy' : job?.queue.includes(i) ? 'queued' : book.marks[i]?.ok ? 'done' : book.marks[i] ? 'failed' : 'none')
    const left = book.chapters.map((chapter, i) => i).filter(i => !book.marks[i]?.ok)
    const tokens = left.length ? await chapterTokens(cardId, book) : []
    const ref = await modelRef(book)
    return {
      book: {
        cardId,
        chatId: book.chatId ?? '',
        name: book.name,
        chars: book.chars,
        at: book.at ?? 0,
        model: book.model ?? '',
        marking: book.marking ?? 'auto',
        ahead: book.ahead ?? AHEAD,
        parallel: book.parallel ?? PARALLEL,
        cg: book.cg !== false,
        castAt: book.castAt ?? 0,
        chapters: book.chapters.map((chapter, i) => ({
          title: chapter.title,
          chars: chapter.to - chapter.from,
          state: stateOf(i),
          read: read.has(i),
          ...(book.marks[i] && !book.marks[i].ok ? { error: book.marks[i].error } : book.marks[i]?.againError ? { error: book.marks[i].againError } : {}),
          ...(book.marks[i]?.ok && book.marks[i].marks.cg ? { cg: true } : {}),
        })),
        people: Object.entries(book.people ?? {}).map(([name, person]) => ({ name, ...person })),
        job: job ? { running: [...job.running], queued: job.queue.length, retry: job.retry } : null,
        // What marking the chapters not marked yet would come to.
        estimate: await estimateView(ref, left.map(i => ({ tokens: tokens[i] }))),
      },
    }
  }

  return {
    inspect,
    create,
    view,
    open,
    /** 设置: the model, 整理 (auto/off), how many ahead and at once, CG. */
    async update(cardId, body = {}) {
      await change(cardId, book => {
        if (typeof body.model === 'string') book.model = body.model.trim().slice(0, 200)
        if (body.marking === 'auto' || body.marking === 'off') book.marking = body.marking
        if (body.ahead !== undefined) book.ahead = Math.max(0, Math.min(MAX_AHEAD, Math.round(Number(body.ahead)) || 0))
        if (body.parallel !== undefined) book.parallel = Math.max(1, Math.min(MAX_PARALLEL, Math.round(Number(body.parallel)) || PARALLEL))
        if (typeof body.cg === 'boolean') book.cg = body.cg
      })
      return view(cardId)
    },
    /** 提前整理第 a–b 章 (1 on), a few at once; 重新整理 one (its old marks go when the new ones are in). */
    async mark(cardId, { from, to, again = false } = {}) {
      const book = await loadBook(cardId)
      const first = Math.max(0, Math.round(Number(from) || 1) - 1)
      const last = Math.min(book.chapters.length - 1, Math.round(Number(to) || from || 1) - 1)
      if (last < first) throw httpError(400, msg`章节范围不对`)
      const todo = []
      for (let n = first; n <= last; n++) if (again || !book.marks[n]?.ok) todo.push(n)
      enqueue(cardId, todo, { width: book.parallel ?? PARALLEL, again })
      return view(cardId)
    },
    /** 这一章的 CG: the moment its marks picked, as the visual novel draws it ({ moment, anchor }), or nothing. */
    async cg(cardId, n) {
      const book = await loadBook(cardId)
      const at = Math.round(Number(n))
      const cg = book.marks[at]?.ok ? book.marks[at].marks.cg : null
      if (!cg || book.cg === false) return { cg: null }
      const paragraphs = paragraphsOf(await chapterText(cardId, book, at), book.chapters[at].title)
      const line = paragraphs[cg.n - 1] ?? ''
      return { cg: { what: cg.what, moment: `${cg.what}

${momentOf(paragraphs, cg.n)}`, anchor: line.slice(0, 40) } }
    },
    /**
     * What chapter n needs drawn, as its marks have it (提前画, and 自动画 ahead of the reading): its places and who speaks
     * in it, each where it first comes (paragraph n of `lines`), and whether it has a moment for a CG.
     */
    async needs(cardId, n) {
      const book = await loadBook(cardId)
      const at = Math.round(Number(n))
      if (!book.chapters[at]) throw httpError(404, msg`没有这一章`)
      const marks = book.marks[at]?.ok ? book.marks[at].marks : null
      if (!marks) return { chapter: at, marked: false }
      const lines = paragraphsOf(await chapterText(cardId, book, at), book.chapters[at].title).length
      const speakers = []
      for (const [line, said] of Object.entries(marks.lines ?? {}).sort((a, b) => a[0] - b[0])) {
        for (const who of said ?? []) if (who?.who && !speakers.some(item => item.name === who.who)) speakers.push({ name: who.who, n: Number(line) })
      }
      const places = []
      for (const where of marks.places ?? []) if (!places.some(item => item.place === where.place)) places.push({ place: where.place, n: where.n })
      return { chapter: at, marked: true, title: book.chapters[at].title, lines, places, speakers, cg: Boolean(marks.cg) && book.cg !== false }
    },
    place: (cardId, n) => placeAhead(cardId, n),
    /** 停下: what is being asked is let go; chapters marked stay. */
    async stop(cardId) {
      const job = jobs.get(cardId)
      if (job) {
        job.controller.abort()
        job.queue = []
        jobs.delete(cardId)
      }
      return view(cardId)
    },
    busy: () => [...jobs.values()].some(job => job.running.size > 0),
    /** The card it belongs to went: its marking stops (its folder went with the card). */
    forget(cardId) {
      jobs.get(cardId)?.controller.abort()
      jobs.delete(cardId)
      texts.delete(cardId)
      counted.delete(cardId)
    },
    // For the tests.
    jobs,
  }
}

/** Whether a chat is one a book is read in (no turns are written in it). */
export const isBookChat = chat => Boolean(chat?.book?.cardId)
