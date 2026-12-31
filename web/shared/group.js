// @ts-check
// 群聊显示 (plans/27): a reply cut into what is told and what is said. What is told stays the story's prose; each line
// someone says is drawn as a bubble with their face (web/app.js storyHtml). Read from the text only, with the visual
// novel's marks (【名字|表情】「台词」, web/shared/vn.js takeMarks) and, where a line has none, its guess at who says a
// quote standing alone on its line (splitLines). The text itself is never changed. Pure functions, so Node can test
// them; no \p{} or Intl.
import { markFace, splitLines, takeMarks } from './vn.js'
import { FACE_WORDS } from './stage.js'

/** One of the cast as web/shared/vn.js speakerNames lists them; `moods`: their own 表情 and 动作 (closet.js withMoods). @typedef {{ name: string, id?: string | null, keys: string[], marks?: string[], player?: boolean, moods?: { id: string, name: string }[] }} Speaker */
/** Who a line is by; no `id`: nobody of the cast. @typedef {{ name: string, id: string | null, player: boolean }} Who */
/** What is told. @typedef {{ kind: 'narration', text: string }} Narration */
/** A line said (chatBeats). @typedef {Who & { kind: 'say', face: string | null, text: string, quote: string, open: boolean, cont: boolean }} Said */
/** A sticker sent. @typedef {Who & { kind: 'sticker', mood: string, cont: boolean }} Sticker */
/** A quote found in a line (quoteAt). @typedef {{ words: string, quote: string, end: number, open: boolean }} Quote */

// A quote's closing mark, by its opening one.
/** @type {Record<string, string>} */
const CLOSER = { '「': '」', '“': '”', '『': '』', '"': '"' } // i18n-ignore: the story's own quote marks
const OPENER = /[“「『"]/
// A row that is one quote and nothing else (formatting tags and ** around it allowed).
const QUOTE_ROW = /^\s*(?:<[^<>]+>\s*|\*\*)*([“「『"])([^\n]*)$/
// 名字：台词 (a script's way), the name one the cast knows.
const SCRIPT_ROW = /^\s*(?:\*\*)?([^\s：:【】「」“”『』"<>*]{1,12})(?:\*\*)?\s*[：:]\s*(\S[^\n]*)$/
// 【表情包|名字|情绪】 (web/shared/vn.js isStickerKind): who sends which.
const STICKER = /(?:\*\*)?【\s*(?:表情包|表情|sticker)\s*[|｜]\s*([^【】|｜\n]{1,24}?)\s*[|｜]\s*([^【】|｜\n]{1,24}?)\s*】(?:\*\*)?/gi // i18n-ignore: the marks' own words
// What is left of a sentence once its quote is taken out: 林雪笑着说： → 林雪笑着说. Only the colon (or comma) goes.
const LEAD_TAIL = /\s*[：:，,]\s*$/
// Nothing but punctuation, spaces and formatting: not worth a paragraph of its own.
const EMPTY_PIECE = /^[\s。，、；;,.!?！？…—\-*]*$/
const TAG = /<[^<>]*>/g

const plain = (/** @type {unknown} */ text) => String(text ?? '').replace(TAG, '').replace(/\*/g, '')
// What may stand beside a name and still be that one: nothing, or a way of calling them.
const CALLED = /^(?:|姐|姐姐|哥|哥哥|妹|妹妹|弟|弟弟|同学|老师|小姐|先生|大人|殿下|酱|君|桑|前辈|学姐|学长|学妹|学弟)$/ // i18n-ignore: ways of calling someone
// 好感度 60/100, 体力：80: a row of numbers, not a line said (a card's plain status rows).
const STAT_LIKE = (/** @type {string} */ text) => /\d/.test(text) && !/[。！？!?…~～]/.test(text)

/**
 * Who a name in a mark means: { name, id, player } of the cast (its name, an alias, or part of a longer name), or
 * the name as written, nobody's (a shopkeeper the cast has no entry for).
 * @param {unknown} name
 * @param {Speaker[]} names - speakerNames() of web/shared/vn.js.
 * @returns {Who}
 */
export function castOf(name, names) {
  const n = String(name ?? '').replace(/\*/g, '').trim()
  const exact = names.find(entry => entry.name === n || entry.keys.includes(n) || entry.marks?.includes(n))
  // A part of the name (雪儿 of 林雪儿), or the name with a way of calling them (林雪姐, 林雪同学); not someone
  // named after them (林夏的妈妈, 林雪母亲): the cast list tells the model to call those as the story does.
  const called = (/** @type {string} */ key) => n.includes(key) && CALLED.test(n.replace(key, ''))
  const near = exact ?? (n.length >= 2 ? names.find(entry => entry.keys.some(key => key.length >= 2 && (key.includes(n) || called(key)))) : null)
  if (!near) return { name: n, id: null, player: false }
  return { name: near.name, id: near.id ?? null, player: Boolean(near.player) }
}

/** The one a script row's name is: the cast's own names only (not 时间：傍晚). @param {unknown} name @param {Speaker[]} names @returns {Who | null} */
function scriptCast(name, names) {
  const n = String(name ?? '').trim()
  const entry = names.find(one => one.name === n || one.keys.includes(n) || one.marks?.includes(n))
  return entry ? { name: entry.name, id: entry.id ?? null, player: Boolean(entry.player) } : null
}

// A voice tag right after a quote (its emotion for reading aloud, web/shared/speech.js): it goes with the quote.
const VOICE_AFTER = /^\s*\[voice:[^\]\n]*\]/i

/**
 * A quote at `at` in `line`: { words, quote, end, open }. `words` without its quote marks; `quote` as written, marks
 * and a voice tag after it included (what the page reads aloud from); open when it is not closed yet.
 * @param {string} line @param {number} at
 * @returns {Quote}
 */
function quoteAt(line, at) {
  const close = CLOSER[line[at]]
  const shut = close ? line.indexOf(close, at + 1) : -1
  if (shut < 0) return { words: line.slice(at + 1), quote: line.slice(at), end: line.length, open: true }
  const end = shut + 1 + (VOICE_AFTER.exec(line.slice(shut + 1))?.[0].length ?? 0)
  return { words: line.slice(at + 1, shut), quote: line.slice(at, end), end, open: false }
}

/**
 * The word shown by a bubble's name for its expression ('' for none or calm).
 * @param {string | null | undefined} face
 * @param {{ id: string, name: string }[] | null} [moods] - the speaker's own 表情 and 动作 (closet.js): one of them goes by its name.
 */
export const faceWord = (face, moods = []) => (face && face !== 'neutral' ? /** @type {Record<string, string>} */ (FACE_WORDS)[face] ?? (moods ?? []).find(mood => mood.id === face)?.name ?? '' : '')

/**
 * A reply as the group chat shows it, in order:
 *   { kind: 'narration', text }                                 what is told, as written (marks taken out by the caller)
 *   { kind: 'say', name, id, player, face, text, quote, open, cont }
 *                                                               one line someone says: its words without their quote marks,
 *                                                               and as written (`quote`: marks and a voice tag after it in);
 *                                                               `open` while its quote is still being written, `cont` when the
 *                                                               one before was theirs too, with nothing told between;
 *                                                               `face`: one of EXPRESSIONS, the id of one of their own, or null
 * Null when nobody says anything in it the way it can tell (it is shown as it always was).
 * @param {unknown} text
 * @param {Speaker[]} [names] - speakerNames() of web/shared/vn.js, with `moods` for those who have their own (closet.js withMoods).
 * @param {object} [options]
 * @param {boolean} [options.partial] - the reply is still coming in: its last row may stop halfway.
 * @returns {(Narration | Said | Sticker)[] | null}
 */
export function chatBeats(text, names = [], { partial = false } = {}) {
  const rows = String(text ?? '').split('\n')
  /** @type {(Narration | Said | Sticker)[]} */
  const beats = []
  /** @type {string[]} */
  let told = []
  let said = 0
  const tell = () => {
    const body = told.join('\n')
    told = []
    if (body.trim()) beats.push({ kind: 'narration', text: body })
  }
  // `quote`: quoteAt's, or the words alone (a script's line with no quote marks).
  const say = (/** @type {Who} */ who, /** @type {string | null | undefined} */ face, /** @type {Quote | string} */ quote, open = false) => {
    // 林雪轻声说：, the quote on the next row: the colon goes with it.
    const lead = told.findLastIndex(row => row.trim())
    if (lead >= 0) told[lead] = told[lead].replace(LEAD_TAIL, '')
    tell()
    const last = beats.at(-1)
    const words = typeof quote === 'string' ? quote : quote.words
    beats.push({
      kind: 'say', name: who.name, id: who.id, player: who.player, face: face ?? null, text: words.trim(),
      quote: typeof quote === 'string' ? `「${quote.trim()}」` : quote.quote, open, cont: (last?.kind === 'say' || last?.kind === 'sticker') && last.name === who.name, // i18n-ignore: the story's own quote marks
    })
    said++
  }
  // The visual novel's guesses at who says the quotes no mark names, worked out once and only when one is needed.
  /** @type {any[] | null} */
  let guesses = null
  let guessed = 0
  const guess = (/** @type {string} */ words) => {
    if (!guesses) guesses = splitLines(/** @type {any} */ (text), /** @type {any} */ ({ names, partial })).filter(beat => beat.kind === 'dialogue')
    const key = plain(words).replace(/\s+/g, '').slice(0, 8)
    if (!key) return null
    for (let i = guessed; i < guesses.length; i++) {
      if (!plain(guesses[i].plain ?? guesses[i].text).replace(/\s+/g, '').includes(key)) continue
      guessed = i + 1
      return guesses[i].speaker ?? null
    }
    return null
  }
  /** @type {any} */
  let lone = null
  // Coming in, the last row with anything on it may stop halfway (a newline after it: the next is still to come).
  const lastFilled = rows.findLastIndex(row => row.trim())
  // A line said over several rows (a speech in paragraphs): the bubble its next rows go into, till its closing mark.
  /** @type {{ beat: Said, close: string } | null} */
  let carry = null
  const CARRY_ROWS = 6
  /** After a quote left open on row i: carry its next rows into it, when its closing mark comes soon (or is still to come). */
  const carryOn = (/** @type {Quote} */ quote, /** @type {number} */ i, /** @type {boolean} */ last) => {
    if (!quote.open || last) return
    const close = CLOSER[quote.quote[0]]
    if (!close) return
    const ahead = rows.slice(i + 1, i + 1 + CARRY_ROWS)
    const shut = ahead.findIndex(row => row.includes(close))
    if (shut < 0 && !(partial && i + CARRY_ROWS >= lastFilled)) return
    const beat = /** @type {Said} */ (beats.at(-1))
    beat.open = false
    carry = { beat, close }
  }
  /** A row inside a carried line: into its bubble; → what is left of the row after the closing mark, or null. */
  const carried = (/** @type {string} */ row, /** @type {number} */ i) => {
    const { beat, close } = /** @type {{ beat: Said, close: string }} */ (carry)
    const at = row.indexOf(close)
    if (at < 0) {
      beat.text += `
${row.trim()}`
      beat.quote += `
${row}`
      if (partial && i === lastFilled) beat.open = true
      return null
    }
    const end = at + 1 + (VOICE_AFTER.exec(row.slice(at + 1))?.[0].length ?? 0)
    beat.text = `${beat.text}
${row.slice(0, at).trim()}`.trim()
    beat.quote += `
${row.slice(0, end)}`
    carry = null
    return row.slice(end)
  }
  // 【表情包|名字|情绪】: a sticker sent, after whatever else is on its row.
  const send = (/** @type {string} */ name, /** @type {string} */ mood) => {
    const who = castOf(name, names)
    const lead = beats.at(-1)
    tell()
    const last = beats.at(-1)
    beats.push({ kind: 'sticker', name: who.name, id: who.id, player: who.player, mood: mood.trim(), cont: Boolean(last && last === lead && last.kind !== 'narration' && last.name === who.name) })
    said++
  }
  rows.forEach((whole, i) => {
    /** @type {string | null} */
    let row = whole
    if (carry) {
      row = carried(row, i)
      if (row === null || !row.trim()) return
    }
    /** @type {[string, string][]} */
    const sent = []
    readRow(row.replace(STICKER, (_, name, mood) => {
      sent.push([name, mood])
      return ''
    }), i, sent.length > 0)
    for (const [name, mood] of sent) send(name, mood)
  })
  /** @param {string} row @param {number} i @param {boolean} sending */
  function readRow(row, i, sending) {
    const last = partial && i === lastFilled
    if (!row.trim()) {
      // A row that held only a sticker leaves no gap of its own.
      if (!sending) told.push(row)
      return
    }
    const mark = takeMarks(row, /** @type {any} */ ({ partial: last }))
    // A speaker's mark alone on its row: the quote opening the next one is theirs (the last row: still to come).
    if (mark.lone && (last || OPENER.test(plain(rows[i + 1] ?? '').trim().slice(0, 1)))) {
      lone = mark.lone
      return
    }
    const line = mark.lone ? row : mark.text
    // A row that held only marks (an effect) leaves nothing.
    if (!plain(line).trim()) return
    /** @type {any[]} */
    const says = [...mark.says]
    if (lone && !says.length) {
      const at = line.search(OPENER)
      if (at >= 0) says.push({ ...lone, at })
    }
    lone = null
    if (says.length) {
      let from = 0
      for (const one of says.sort((a, b) => a.at - b.at)) {
        if (one.at < from || !OPENER.test(line[one.at] ?? '')) continue
        const before = line.slice(from, one.at).replace(LEAD_TAIL, '')
        if (!EMPTY_PIECE.test(plain(before))) told.push(before)
        const quote = quoteAt(line, one.at)
        const who = castOf(one.name, names)
        say(who, markFace(one, names.find(entry => entry.name === who.name)), quote, quote.open && last)
        carryOn(quote, i, last)
        from = quote.end
      }
      const after = line.slice(from)
      if (!EMPTY_PIECE.test(plain(after))) told.push(after.replace(/^\s*[，,]\s*/, ''))
      return
    }
    // 林雪：「……」 or 林雪：…… (a script's way), the name one the cast knows.
    const script = SCRIPT_ROW.exec(line)
    const scripted = script ? scriptCast(script[1], names) : null
    if (scripted) {
      const rest = /** @type {RegExpExecArray} */ (script)[2]
      const quote = OPENER.test(rest[0]) ? quoteAt(rest, 0) : null
      // 林雪：好感度 60/100 is the card's status, not something she says.
      if (!quote && STAT_LIKE(rest)) {
        told.push(line)
        return
      }
      // A quote with more told after it (林雪：「好。」她笑了。) keeps its tail as what is told.
      say(scripted, null, quote ?? rest, Boolean(quote?.open && last))
      if (quote) carryOn(quote, i, last)
      const after = quote ? rest.slice(quote.end) : ''
      if (!EMPTY_PIECE.test(plain(after))) told.push(after)
      return
    }
    // A quote standing alone on its row with no mark: the visual novel's guess, when it has one.
    const alone = QUOTE_ROW.exec(line)
    if (alone) {
      const at = line.indexOf(alone[1])
      const quote = quoteAt(line, at)
      const tail = line.slice(quote.end)
      if (EMPTY_PIECE.test(plain(tail)) || (quote.open && last)) {
        const who = guess(quote.words)
        if (who) {
          say(castOf(who, names), null, quote, quote.open && last)
          carryOn(quote, i, last)
          return
        }
      }
    }
    told.push(line)
  }
  tell()
  return said ? beats : null
}
