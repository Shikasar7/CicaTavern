// @ts-check
// 群聊显示 on the page (plans/27): a reply's lines drawn as bubbles with each speaker's face, what is told between them
// as the story always was (web/app.js storyHtml draws the rest). Which line is whose: web/shared/group.js.
//
// A face is the speaker's head out of their 立绘 or 人设图 (as the visual novel's name box shows it, game-look.js headIn),
// else the card's picture for the card's own character, else the first character of the name on a colour of its own.
// Finding a head takes a moment the first time: a face still waiting shows the letter, and is painted in once it is known
// (paintFaces); a reply being written picks the known ones up at its next draw.
import { chatBeats, faceWord } from '/shared/group.js'
import { SHOWN_MAX } from '/shared/stickers.js'
import { headIn } from '/game-look.js'
import { t } from '/i18n.js'

// The private-use character that holds a bubble's place in the text until the paragraphs are made (storyHtml).
export const BUBBLE = '\uE024'
const BUBBLE_AT = /^\s*\uE024(\d+)\uE024/

// A picture's head, once known: src → { size, x, y } or null (none found: its top is shown).
const heads = new Map()

const hueOf = name => [...String(name)].reduce((hue, ch) => (hue * 31 + ch.codePointAt(0)) % 360, 7)

/**
 * The story's text with each line someone says taken out to a paragraph of its own, its place held: { text, bubbles }
 * (bubbles: the beats of web/shared/group.js, by their place), or null when nobody says anything the way it can tell.
 * @param cast - card-art.js cast(): { names, picture(id, name) }.
 */
export function withBubbles(text, cast, { partial = false } = {}) {
  const beats = chatBeats(text, cast.names, { partial })
  if (!beats) return null
  const bubbles = []
  let stickers = 0
  // A bubble keeps its line as written, quote marks and voice tag in: the page reads it aloud as a line in someone's
  // voice (media.js), its marks only hidden from sight (bubbleHtml). A sticker holds a place of its own, no words;
  // past SHOWN_MAX in one reply they are left out.
  // What is shown before each beat: a sticker left out does not make the next line look like its sender's.
  let shown = null
  const out = beats.map(beat => {
    if (beat.kind === 'narration') {
      shown = beat
      return beat.text
    }
    if (beat.kind === 'sticker' && ++stickers > SHOWN_MAX) return ''
    const placed = beat.cont && !(shown && shown.kind !== 'narration' && shown.name === beat.name) ? { ...beat, cont: false } : beat
    shown = placed
    return `\n\n${BUBBLE}${bubbles.push(placed) - 1}${BUBBLE}${placed.kind === 'say' ? placed.quote ?? placed.text : ''}\n\n`
  }).join('\n')
  return { text: out, bubbles }
}

/** Whether anyone says anything in `text` the way the group chat can tell (a bubble would be drawn). */
export const bubblesIn = (text, cast) => Boolean(chatBeats(text, cast.names))

/** A paragraph that holds a bubble's place: the bubble and the rest of the paragraph, or null. */
export function bubbleAt(paragraph, bubbles) {
  const held = bubbles ? BUBBLE_AT.exec(paragraph) : null
  return held && bubbles[held[1]] ? { beat: bubbles[held[1]], rest: paragraph.slice(held[0].length) } : null
}

/** A face's look: its picture and where in it, or its letter. */
function faceStyle(src, head) {
  const url = `background-image:url(&quot;${src.replace(/["\\]/g, '')}&quot;)`
  if (head === undefined) return `${url};background-size:cover;background-position:50% 16%`
  if (!head) return `${url};background-size:100% auto;background-position:50% 0`
  return `${url};background-size:${head.size}% auto;background-position:${head.x}% ${head.y}%`
}

function faceHtml(beat, cast, escapeHtml) {
  const letter = escapeHtml([...beat.name][0] ?? '?')
  const picture = cast.picture(beat.id, beat.name)
  const plain = `<span class="say-face" aria-hidden="true" style="--hue:${hueOf(beat.name)}"`
  if (!picture) return `${plain}>${letter}</span>`
  if (!picture.crop) return `<span class="say-face pic" aria-hidden="true" style="${faceStyle(picture.src)}"></span>`
  if (heads.has(picture.src)) return `<span class="say-face pic" aria-hidden="true" style="${faceStyle(picture.src, heads.get(picture.src))}"></span>`
  headIn(picture.src).then(head => heads.set(picture.src, head))
  return `${plain} data-src="${escapeHtml(picture.src)}">${letter}</span>`
}

/**
 * One bubble: the face, the name (and the expression its mark gave, drawn by CSS so copying leaves it out), the words.
 * The one before being the same speaker's, only the words. `body`: the words' HTML.
 */
export function bubbleHtml(beat, body, cast, escapeHtml) {
  if (beat.kind === 'sticker') return stickerHtml(beat, cast, escapeHtml)
  const word = faceWord(beat.face, cast.names.find(entry => entry.name === beat.name)?.moods)
  const name = beat.cont ? '' : `<span class="say-name"${word ? ` data-face="${escapeHtml(word)}"` : ''}>${escapeHtml(beat.name)}</span>`
  const kind = `say${beat.cont ? ' cont' : ''}${beat.player ? ' me' : ''}${beat.open ? ' open' : ''}`
  // The line's quote marks stay in its text (read aloud and copied as a line) but not in sight.
  let words = body
    .replace(/^(\s*<span class="q"[^>]*>)(“|「|『|&quot;)/, '$1<span class="qm">$2</span>')
    .replace(/(”|」|』|&quot;)(<\/span>\s*)$/, '<span class="qm">$1</span>$2')
    // One still being written has no closing mark, nor a span yet.
    .replace(/^(\s*)(“|「|『)/, '$1<span class="qm">$2</span>')
  // A line said over several rows: its closing mark ends the last row, outside the first row's span.
  if (!/class="qm">(”|」|』|&quot;)<\/span>/.test(words)) words = words.replace(/(”|」|』)((?:<\/[a-z]+>|<br\s*\/?>|\s)*)$/, '<span class="qm">$1</span>$2')
  return `<div class="${kind}" data-name="${escapeHtml(beat.name)}"${beat.id ? ` data-entry="${escapeHtml(beat.id)}"` : ''}>${faceHtml(beat, cast, escapeHtml)}<div class="say-main">${name}<div class="say-bubble">${words}</div></div></div>`
}

/**
 * A sticker sent: its picture on a tile of its own (no bubble); with none for that mood, its name in a dashed label
 * that opens the person's 表情包 (web/stickers.js) at it.
 */
function stickerHtml(beat, cast, escapeHtml) {
  const found = beat.id && cast.sticker ? cast.sticker(beat.id, beat.mood) : { src: '', mood: beat.mood }
  const name = beat.cont ? '' : `<span class="say-name">${escapeHtml(beat.name)}</span>`
  const said = t`${beat.name}发了表情：${found.mood}`
  const picture = found.src
    ? `<span class="say-sticker" role="img" aria-label="${escapeHtml(said)}"><img src="${escapeHtml(found.src)}" alt="" loading="lazy" decoding="async"></span>`
    : `<button type="button" class="say-sticker missing" data-entry="${escapeHtml(beat.id ?? '')}" data-mood="${escapeHtml(found.mood)}" title="${escapeHtml(t`还没有这张表情：点一下去给${beat.name}加上`)}">${escapeHtml(`[${beat.name}·${found.mood}]`)}</button>`
  return `<div class="say sticker${beat.cont ? ' cont' : ''}${beat.player ? ' me' : ''}" data-name="${escapeHtml(beat.name)}"${beat.id ? ` data-entry="${escapeHtml(beat.id)}"` : ''} data-said="${escapeHtml(said)}">${faceHtml(beat, cast, escapeHtml)}<div class="say-main">${name}${picture}</div></div>`
}

/** The faces under `root` still waiting for their head, painted in as each is found. */
export function paintFaces(root) {
  for (const face of root.querySelectorAll('.say-face[data-src]')) {
    const src = face.dataset.src
    face.removeAttribute('data-src')
    headIn(src).then(head => {
      heads.set(src, head)
      face.classList.add('pic')
      face.textContent = ''
      face.setAttribute('style', faceStyle(src, head).replace(/&quot;/g, '"'))
    })
  }
}

/**
 * For 复制 and 导出文本: each bubble read as 名字：台词 while `read` reads the text, then as it was. The name above a
 * bubble is left out (it is said once for each line instead).
 */
export function readingBubbles(element, read) {
  const said = [...element.querySelectorAll('.say[data-name] .say-bubble')].map(bubble => {
    const who = document.createElement('span')
    who.textContent = t`${bubble.closest('.say').dataset.name}：`
    bubble.prepend(who)
    return who
  })
  // A sticker: [林雪发了表情：害羞], in place of its picture or label.
  for (const sticker of element.querySelectorAll('.say.sticker[data-said] .say-main')) {
    const line = document.createElement('span')
    line.className = 'say-said'
    line.textContent = `[${sticker.closest('.say').dataset.said}]`
    sticker.append(line)
    said.push(line)
  }
  if (!said.length) return read()
  element.classList.add('reading-bubbles')
  try {
    return read()
  } finally {
    element.classList.remove('reading-bubbles')
    for (const who of said) who.remove()
  }
}
