// Message display: the card's display regex, variable macros, and HTML
// (status bars, beautified update blocks) in sandboxed iframes. Card code runs
// in an opaque origin: it cannot read this page, its storage, or call the local
// API. A frame that runs scripts has `allow-same-origin` only when its address
// is a `data:` one, whose origin is nobody's (frame-world.js).
import { applyScripts, fencedBlocks, fenceSource, HTML_LIKE, PLACEMENT } from './shared/regex.js'
import { swiftFor } from './shared/lookbehind.js'
import { replaceVariableMacros, UPDATE_BLOCK } from './shared/vars.js'
import { risuBlocks } from './shared/risu.js'
import { CHOICES_BLOCK, REASONING, SELF_CHECK_BLOCK, TIME_BOX_BLOCK } from './shared/basic.js'
import { frameCode, frameContext, frameHolds, frameKeys, frameLoaded, frameMade, frameShim, forgetFrameStream, libraryTags, replaceViewportHeight, retellHeld, setWorldBroke } from './compat.js'
import { mayUseIndexedDb } from './frame-idb.js'
import { reachHostHtml } from './shared/host-window.js'
import { frameWorld, loadingAddress, pageAnswer, PAUSE, START } from './frame-world.js'
import { worldNeed } from './shared/frame-world.js'
import { readTheme, themeSheet } from './frame-theme.js'

// Which engine runs the rules (shared/lookbehind.js); the page's tests have no browser.
swiftFor(globalThis.navigator?.userAgent)

const PLACEHOLDER = /<StatusPlaceHolderImpl\s*\/>/i
// Written here, not imported from shared/plot.js: this file loads with the page, and a new file is only served once the
// server has restarted.
const PLOT_MARK = /\s*[<＜【]\s*剧本进度[^<>＜＞【】\n]*?\/?\s*[>＞】](?:\s*[<＜]\s*\/\s*剧本进度\s*[>＞])?/g
// A mark being written, or what may begin one ('<', '<剧', …): held back a moment.
const OPEN_PLOT_MARK = /\s*[<＜【]\s*(?:剧(?:本(?:进(?:度[^>＞】]*)?)?)?)?$/
const HIDDEN = [
  // Closed with another update block's tag, or left open at the end, still hidden.
  UPDATE_BLOCK,
  /<StatusPlaceHolderImpl\s*\/>/gi,
  // The built-in preset's time box and choices: the page draws them (status.js), not as text.
  TIME_BOX_BLOCK,
  CHOICES_BLOCK,
  SELF_CHECK_BLOCK,
  // 剧本进度 (web/shared/plot.js takePlotMark): the server takes it out of what it keeps; this is for the text on its way.
  PLOT_MARK,
]
// Reasoning tags (<thinking>, <思考>…) are not among them: app.js folds those (思考中… while one is still open).
const OPEN_HIDDEN = /<(state|update(?:variable)?|time_box|choices)>(?![\s\S]*<\/\1>)[\s\S]*$/i
// A chunk with any of these is shown in a frame of its own, styles kept (regex.js's trial shows it the same way). The
// list lives in shared/regex.js, where the workshop's scan reads it too.
export { HTML_LIKE }

export function nameMacros(text, names) {
  return String(text ?? '')
    .replace(/\{\{\/\/[\s\S]*?\}\}/g, '')
    .replace(/\{\{char\}\}|<BOT>/gi, names.char)
    .replace(/\{\{user\}\}|<USER>/gi, names.user)
}

// What a card's page holds is not the story's bookkeeping: a fenced block or a script may well say <UpdateVariable>
// (a prompt it sends, a parser), and an update block's open-end match would take the rest of the message with it.
// So may the model's thinking (「结尾输出 <choices>…」): taken for a choices block, the mention would hide the story up to
// the real </choices>, and the thinking's closing tag with it (the story then folded away under 思考中…).
// REASONING first: its back references count its own groups from the start.
const GUARDED = new RegExp(`${REASONING.source}|${fenceSource()}|<script\\b[\\s\\S]*?<\\/script>`, 'gi')

/** A fenced block of nothing but the story's bookkeeping (a model that fenced its update block): no page's, so it goes. */
function onlyHidden(fence) {
  const body = fence.replace(/^`{3,}[^\n]*\n?/, '').replace(/`{3,}$/, '')
  if (!body.trim()) return false
  let rest = body
  for (const re of HIDDEN) rest = rest.replace(re, '')
  return !rest.trim()
}

/** `strip` run on `text` with its guarded pieces out of reach; a guarded piece inside a removed block goes with it. */
function guarded(text, strip) {
  const kept = []
  const out = strip(text.replace(GUARDED, match => (match.startsWith('```') && onlyHidden(match) ? '' : `\u0000${kept.push(match) - 1}\u0000`)))
  return kept.length ? out.replace(/\u0000(\d+)\u0000/g, (_, i) => kept[i]) : out
}

/** What is never shown as story: the update blocks, the status placeholder, time box, choices, 写前自查, 剧本进度 (HIDDEN). Also
 * for the SillyTavern build of a card's game, which reads the story the way the visual novel here does. */
export function stripHidden(text) {
  return guarded(text, out => {
    for (const re of HIDDEN) out = out.replace(re, '')
    return out.replace(/\n{3,}/g, '\n\n').trim()
  })
}

// 屏蔽词 (设置 → 屏蔽词) that change what is shown, with their matcher (web/shared/blockwords.js
// blockText), handed over by app.js: it loads that file on its own, so a server started before
// the file existed still serves the page.
let shownWords = { words: [], block: null }

export function useBlockWords(words, block) {
  shownWords = { words, block }
}

// 游戏规则's marks, in a chat that has them: { strip, cut } (web/game-play.js). Handed over by app.js as the 屏蔽词
// are: only a card with rules loads those files.
let shownMarks = null

export function useGameMarks(marks) {
  shownMarks = marks
}

/** Text as shown: the 屏蔽词 applied. `partial` for text still streaming. */
export function blockShown(text, partial = false) {
  const { words, block } = shownWords
  return block && words.length ? block(text, words, { target: 'display', partial }) : String(text ?? '')
}

/** Text streamed so far, with finished bookkeeping blocks removed and an unfinished one hidden. */
export const streamingText = text => blockShown(writtenText(text), true)

/** The same before the 屏蔽词. */
function writtenText(text) {
  const written = guarded(stripHidden(String(text ?? '')), out => out.replace(OPEN_HIDDEN, '').replace(OPEN_PLOT_MARK, '')).trimEnd()
  // What comes after a stop will not be kept: it does not show on the way either.
  return shownMarks ? shownMarks.strip(shownMarks.cut(written)) : written
}

// A tag by any name (<审查>, </content>); those that only format a line, or never close, are no block.
const NAMED_TAG = /<(\/?)([^\s<>/!?][^\s<>/]{0,39})(?:\s[^<>]*)?>/g
const NO_BLOCK = /^(?:br|hr|img|input|wbr|p|b|i|u|s|q|em|strong|span|font|small|big|sub|sup|mark|del|ins|code|ruby|rt|rp|center|a)$/i
const blockTags = text => [...text.matchAll(NAMED_TAG)].filter(match => !NO_BLOCK.test(match[2]))

/** The closing tags that would end `text`'s open blocks where it stops, the innermost first: on a line of their own for a block of several lines. */
function missingClosers(text) {
  const open = []
  for (const { 0: tag, 1: closing, 2: name, index } of blockTags(text)) {
    if (!closing) open.push({ name, at: index + tag.length })
    else if (open.some(one => one.name === name)) open.length = open.findLastIndex(one => one.name === name)
  }
  return open.reverse().map(({ name, at }) => `${text.includes('\n', at) ? '\n' : ''}</${name}>`)
}

/**
 * A reply still coming in, after the card's and the preset's display regex. Such a regex finds a block by its closing
 * tag: until that came, a self-check it hides (<审查>01: 通过…) stood there as the story, and the visual novel showed it
 * line by line. So a block still open is read as if it ended here; one whose regex only takes its tags off (<content>
 * round the whole reply) shows on as it comes.
 * @param text - what has come so far.
 * @param options - as displayOf's.
 */
export function liveDisplayOf(text, { state, ...options }) {
  // A tag only half there is not text yet.
  const written = writtenText(text).replace(/<[^\s<>]{0,40}$/, '').trimEnd()
  const closers = missingClosers(written)
  let shown = displayOf({ role: 'assistant', raw: written + closers.join(''), state }, { depth: 0, withStatus: false, ...options }).replace(/<%[\s\S]*?%>/g, '').trimEnd()
  // The closing tags put there, where no regex took them.
  for (const closer of closers.reverse()) if (shown.endsWith(closer.trim())) shown = shown.slice(0, -closer.trim().length).trimEnd()
  return shown
}

/**
 * Some presets mark only the end of what they hide: a self-check closing a tag it never opened, or a regex taking out
 * all before <content>. Nothing in the text says so until that tag comes, but the reply before had it too.
 * @param node - the reply before.
 * @param options - as displayOf's.
 * @returns {{ tag: string, length: number } | null} - the tag the story came after ('/审查', 'content') and how long what it hid was; null
 *   when nothing was hidden, or liveDisplayOf keeps it back anyway.
 */
export function hiddenHead(node, options) {
  const raw = String(node?.raw ?? node?.text ?? '')
  const shown = displayOf({ role: 'assistant', raw, state: node?.state }, { depth: 0, withStatus: false, ...options })
  const first = shown.split('\n').map(line => line.trim()).find(Boolean)
  const at = first ? raw.indexOf(first) : -1
  const mark = at > 0 ? blockTags(raw.slice(0, at)).at(-1) : null
  if (!mark || !liveDisplayOf(raw.slice(0, mark.index), { ...options, state: node.state })) return null
  return { tag: mark[1] + mark[2], length: mark.index }
}

/** Whether `text` is past such a head: its tag is there, whole; or it is well past where the reply before had it, and goes without. */
export const pastHead = (text, head) => !head || text.length >= head.length * 2 + 400 || blockTags(text).some(([, closing, name]) => closing + name === head.tag)

export function usesStatusPlaceholder(scripts) {
  return scripts.some(s => !s.disabled && /StatusPlaceHolderImpl/.test(s.findRegex))
}

// The SillyTavern copy of a card creator status bar (server/forge/status.mjs). This page
// draws that bar itself, from the layout the card carries.
export const OWN_STATUS_SCRIPT = 'cicatavern-status-bar'

export function withoutOwnStatus(scripts) {
  return scripts.filter(s => !s.id.startsWith(OWN_STATUS_SCRIPT))
}

/**
 * Display text of one message after the 屏蔽词 and the card's display regex.
 * @param node - { role, raw, text, state }.
 * @param depth - 0 for the latest message.
 * @param withStatus - append the MVU status placeholder (the latest reply only).
 * @param variables - { local, global }: the chat's and the app's variables, for {{getvar::…}} and the like.
 */
export function displayOf(node, { scripts, names, depth, withStatus, variables = {} }) {
  // Before the regex: the words come out of what was written, not out of the HTML a card's regex builds.
  let text = blockShown(node.raw ?? node.text ?? '')
  if (shownMarks && node.role !== 'user') text = shownMarks.strip(text)
  // The status bar always goes after the story: models often write the placeholder first,
  // or before their variable-update block.
  if (withStatus || PLACEHOLDER.test(text)) text = `${text.replace(/<StatusPlaceHolderImpl\s*\/>/gi, '').trimEnd()}\n\n<StatusPlaceHolderImpl/>`
  // RisuAI's {{#if}} and comparisons (web/shared/risu.js) on what the variables have filled in.
  const macros = text => risuBlocks(nameMacros(replaceVariableMacros(text, node.state, variables), names))
  if (node.role === 'user' && !scripts.length) return macros(text)
  if (scripts.length) {
    const placement = node.role === 'user' ? PLACEMENT.USER_INPUT : PLACEMENT.AI_OUTPUT
    text = applyScripts(text, scripts, { placement, target: 'display', depth, macros })
  }
  return stripHidden(macros(text))
}

const BLOCK_TAG = /<(\/?)(html|head|body|style|script|div|table|section|details|svg|canvas|form|iframe)\b[^>]*?(\/?)>/gi

/** Net count of open block-level tags in a chunk (opening +1, closing -1). */
function openBlocks(chunk) {
  let depth = 0
  for (const [, closing, , selfClosing] of chunk.matchAll(BLOCK_TAG)) {
    if (selfClosing) continue
    depth += closing ? -1 : 1
  }
  return depth
}

/**
 * Split non-fenced text into prose and HTML by line, as SillyTavern's Markdown keeps them apart: a line that opens a
 * block tag starts a frame, which takes the lines after it (blank ones too) until its tags balance, so a <details>
 * spanning blank lines stays one frame; the lines around it stay prose, with their line breaks, bold and quotes.
 * (By paragraph, a regex putting its status bar right under the story with no blank line took the whole reply
 * into the frame.) Frames with only blank lines between them are one.
 */
function splitProse(text, out) {
  let story = []
  let html = null
  const flushStory = () => {
    const body = story.join('\n').replace(/^\n+|\n+$/g, '')
    if (body.trim()) out.push({ kind: 'story', body })
    story = []
  }
  const closeHtml = () => {
    const body = html.join('\n').replace(/\n+$/, '')
    const previous = out.at(-1)
    if (previous?.kind === 'html' && previous.fromProse) previous.body += `\n\n${body}`
    else out.push({ kind: 'html', body, fromProse: true })
    html = null
  }
  // A tag still open at the end of the lines so far (`<div` and its attributes on the next line) holds the frame too.
  const unfinished = lines => {
    const joined = lines.join('\n')
    return openBlocks(joined) > 0 || joined.lastIndexOf('<') > joined.lastIndexOf('>')
  }
  for (const line of text.split('\n')) {
    if (html !== null) {
      html.push(line)
      if (!unfinished(html)) closeHtml()
    } else if (HTML_LIKE.test(line)) {
      // Only blank lines since the last frame: this one joins it.
      if (story.some(kept => kept.trim())) flushStory()
      else story = []
      html = [line]
      if (!unfinished(html)) closeHtml()
    } else {
      story.push(line)
    }
  }
  if (html !== null) {
    const body = html.join('\n').replace(/\n+$/, '')
    out.push({ kind: 'html', body })
  }
  flushStory()
}

const escaped = text => text.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])

/**
 * The pictures a story or an opening shows by address (SillyTavern shows them): ![说明](https://…), <img src="https://…">,
 * and an address of a picture alone on its line. Out of `text` with `mark(src, alt)` in their place.
 */
export function takePictures(text, mark) {
  return String(text ?? '')
    .replace(/!\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)(?:\s+"[^"\n]*")?\)/g, (_, alt, src) => mark(src, alt))
    .replace(/<img\b[^>]*?\bsrc\s*=\s*["']?(https?:\/\/[^"'\s>]+)["']?[^>]*>/gi, (tag, src) => mark(src, /\balt\s*=\s*["']([^"']*)["']/i.exec(tag)?.[1] ?? ''))
    .replace(/^([ \t]*)(https?:\/\/[^\s<>"']+?\.(?:png|jpe?g|gif|webp|avif|bmp)(?:[?#][^\s<>"']*)?)[ \t]*$/gim, (_, indent, src) => indent + mark(src, ''))
}

/** A picture by its address, as a story shows it: no referrer sent along, loaded when scrolled to. */
export function pictureHtml(src, alt = '') {
  const safe = value => String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch])
  return `<img class="story-picture" src="${safe(src)}" alt="${safe(alt)}" loading="lazy" referrerpolicy="no-referrer">`
}

/**
 * A line of Markdown as HTML: code, links to the web, bold and italics; everything else is text. No pictures by
 * address here (直连对话, where the model may have read the web: a picture's address fetched by itself could carry
 * what was said out); a story's and an opening's are shown (web/app.js storyHtml).
 */
function inlineMarkdown(text) {
  const codes = []
  return escaped(text)
    .replace(/`([^`\n]+)`/g, (_, code) => `\uE030${codes.push(code) - 1}\uE030`)
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+?)\*/g, '$1<em>$2</em>')
    .replace(/\uE030(\d+)\uE030/g, (_, i) => `<code>${codes[i]}</code>`)
}

const LIST_LINE = /^(\s*)([-*+]|\d{1,4}[.)])\s+(.*)$/
const CODE_MARK = /^\s*```/
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/
const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => inlineMarkdown(cell.trim()))
const isTable = (lines, i) => lines[i].includes('|') && lines[i + 1]?.includes('-') && TABLE_RULE.test(lines[i + 1] ?? '')
const startsBlock = (lines, i) => CODE_MARK.test(lines[i]) || /^#{1,6}\s/.test(lines[i]) || /^\s*>/.test(lines[i]) || LIST_LINE.test(lines[i]) || RULE.test(lines[i]) || isTable(lines, i)

/** The list starting at line `start`, with the lists under it: { html, next }. Blank lines between items keep it one list. */
function listHtml(lines, start) {
  const [, indent, marker] = LIST_LINE.exec(lines[start])
  const ordered = /\d/.test(marker)
  const items = []
  let i = start
  while (i < lines.length) {
    const item = LIST_LINE.exec(lines[i])
    if (item && item[1].length < indent.length) break
    if (item && item[1].length === indent.length) {
      if (/\d/.test(item[2]) !== ordered) break
      items.push({ words: [item[3]], under: '' })
      i++
    } else if (item) {
      const nested = listHtml(lines, i)
      items.at(-1).under += nested.html
      i = nested.next
    } else if (/^\s+\S/.test(lines[i])) {
      items.at(-1).words.push(lines[i].trim())
      i++
    } else if (!lines[i].trim() && (/^\s+\S/.test(lines[i + 1] ?? '') || LIST_LINE.test(lines[i + 1] ?? ''))) i++
    else break
  }
  const tag = ordered ? 'ol' : 'ul'
  const first = ordered ? parseInt(marker, 10) : 1
  const body = items.map(item => `<li>${inlineMarkdown(item.words.join(' '))}${item.under}</li>`).join('')
  return { html: `<${tag}${first > 1 ? ` start="${first}"` : ''}>${body}</${tag}>`, next: i }
}

/**
 * A reply of 直连对话 as HTML: the Markdown an assistant writes, safe for the page: all that came from the model is
 * escaped first, and only web links become links. A code fence still open reads to the end, for a reply being written.
 */
export function markdownHtml(text) {
  const lines = String(text ?? '').replace(/\r\n?/g, '\n').replace(/\uE030/g, '').split('\n')
  const out = []
  for (let i = 0; i < lines.length;) {
    const line = lines[i]
    const heading = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (!line.trim()) i++
    else if (CODE_MARK.test(line)) {
      const start = ++i
      while (i < lines.length && !CODE_MARK.test(lines[i])) i++
      out.push(`<pre class="code"><code>${escaped(lines.slice(start, i).join('\n'))}</code></pre>`)
      i++
    } else if (heading) {
      const level = Math.min(heading[1].length + 2, 6)
      out.push(`<h${level}>${inlineMarkdown(heading[2])}</h${level}>`)
      i++
    } else if (RULE.test(line)) {
      out.push('<hr>')
      i++
    } else if (/^\s*>/.test(line)) {
      const start = i
      while (i < lines.length && /^\s*>/.test(lines[i])) i++
      out.push(`<blockquote>${markdownHtml(lines.slice(start, i).map(quoted => quoted.replace(/^\s*>\s?/, '')).join('\n'))}</blockquote>`)
    } else if (LIST_LINE.test(line)) {
      const list = listHtml(lines, i)
      out.push(list.html)
      i = list.next
    } else if (isTable(lines, i)) {
      const head = cells(line)
      i += 2
      const rows = []
      while (i < lines.length && lines[i].includes('|')) rows.push(cells(lines[i++]))
      out.push(`<div class="answer-table"><table><thead><tr>${head.map(cell => `<th>${cell}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)
    } else {
      const start = i++
      while (i < lines.length && lines[i].trim() && !startsBlock(lines, i)) i++
      out.push(`<p>${lines.slice(start, i).map(inlineMarkdown).join('<br>')}</p>`)
    }
  }
  return out.join('')
}

/** Split display text into story text, HTML (for frames) and plain code. */
export function segments(text) {
  const out = []
  const pushText = part => {
    if (part.trim()) splitProse(part, out)
  }
  let last = 0
  // Text not yet split: a code block inside a block still open (a card's <details> folding its update block) stays
  // inside it, as the folded block's code, the way SillyTavern's Markdown shows it.
  let pending = ''
  for (const { index, end, lang, body } of fencedBlocks(text)) {
    const before = text.slice(last, index)
    last = end
    const html = HTML_LIKE.test(body) || /^html?$/i.test(lang)
    if (!html && openBlocks(pending + before) > 0) {
      pending += `${before}<pre><code>${escaped(body.replace(/\n$/, ''))}</code></pre>`
      continue
    }
    pushText(pending + before)
    pending = ''
    out.push(html ? { kind: 'html', body } : { kind: 'code', body })
  }
  pushText(pending + text.slice(last))
  return mergeInvisible(out)
}

const invisible = body => !body.replace(/<(style|script)\b[\s\S]*?<\/\1>|<link\b[^>]*>/gi, '').trim()

/**
 * A chunk holding only <style>/<script> (regex replacements often put the
 * style after its markup, separated by a blank line) belongs to the adjacent
 * HTML chunk: on its own it would be an empty frame and style nothing.
 */
function mergeInvisible(parts) {
  const out = []
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    if (part.kind !== 'html' || !invisible(part.body)) {
      out.push(part)
      continue
    }
    const previous = out.at(-1)
    const next = parts[i + 1]
    if (previous?.kind === 'html') previous.body += `\n${part.body}`
    else if (next?.kind === 'html') next.body = `${part.body}\n${next.body}`
    // Otherwise it styles nothing visible: drop it.
  }
  return out
}

// ─── Sandboxed frames ───────────────────────────────────────────────────
const heights = new Map() // content → last measured height, so re-renders do not jump

// The page's text colour (--ink) in a frame: given as the frame is made (its own <style data-at-ink>), and given again
// when the theme or a palette changes it (light ↔ dark, a custom palette), so a frame's text, which follows it, stays
// readable without the frame being made anew. A frame with scripts runs a listener for it (frameDocument's hello);
// one with them off is this page's origin and is changed from here.
const inkRule = color => `html,body{color:${color}}`
// And the app's theme (frame-theme.js): the --cica-* variables in a <style data-at-theme>, and CicaTavern.ui.theme()
// for a frame with scripts. Given and given again as the ink is.
let themeGiven = null
let themeNow = null
const pageTheme = () => (themeNow = themeNow || readTheme())
let inkGiven = ''
let inkCheck = 0
// The colour as last read, '' once anything that may change it changed: read for every frame made, straight after the
// transcript was drawn, it had the browser work out the style of a long chat's every message again (seconds on a phone).
let inkNow = ''
const pageInk = () => (inkNow = inkNow || getComputedStyle(document.documentElement).getPropertyValue('--ink').trim() || '#222')
function retellInk() {
  inkCheck = 0
  inkNow = ''
  themeNow = null
  const color = pageInk()
  const theme = pageTheme()
  if (color === inkGiven && theme === themeGiven) return
  inkGiven = color
  themeGiven = theme
  for (const frame of document.querySelectorAll('iframe.card-frame')) retellTheme(frame)
}
function retellTheme(frame) {
  const color = pageInk()
  const theme = pageTheme()
  if ('away' in frame.dataset) return
  if (frame.dataset.scriptsOff === undefined) {
    frame.contentWindow?.postMessage({ agentTavernInk: color, agentTavernTheme: theme }, '*')
    return
  }
  try {
    const page = frame.contentDocument
    const put = (mark, css) => {
      const tag = page?.querySelector(`style[${mark}]`)
      if (tag) tag.textContent = css
    }
    put('data-at-ink', inkRule(color))
    put('data-at-theme', themeSheet(theme))
  } catch { /* not there yet */ }
}
if (typeof document !== 'undefined' && typeof MutationObserver !== 'undefined') {
  const later = () => {
    inkNow = ''
    themeNow = null
    if (!inkCheck) inkCheck = requestAnimationFrame(retellInk)
  }
  new MutationObserver(later).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'data-look-tone', 'data-style', 'data-t', 'class', 'style', 'lang'] })
  // Palettes are <style>s of the page's own (theme.js styleTag).
  if (document.head) new MutationObserver(later).observe(document.head, { childList: true, subtree: true, characterData: true })
  matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', later)
}
let frameCounter = 0
// The tallest a card frame is made (a page that keeps growing, 100vh inside 100vh, stops here); taller content scrolls.
const FRAME_MAX = 4000
// A frame that loads the card's 卡片界面代码 says so in its HTML: @frame-ui (a comment, an attribute, a word in its script).
const FRAME_UI_MARK = /@frame-ui\b/i

function hash(text) {
  let h = 0
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0
  return `${text.length}:${h}`
}

// A chunk that is a whole document: <html> first, after a doctype and comments only. Whitespace as HTML counts it (space,
// tab, line feed, form feed, carriage return): JS's \s also takes U+00A0, U+3000, U+2028…, which HTML reads as text.
const HTML_SPACE = '[ \\t\\n\\f\\r]*'
const FULL_DOCUMENT = new RegExp(`^${HTML_SPACE}(?:<!--[\\s\\S]*?-->${HTML_SPACE})*(?:<!doctype[^>]*>${HTML_SPACE})?(?:<!--[\\s\\S]*?-->${HTML_SPACE})*<html(?:[ \\t\\n\\f\\r][^>]*)?>`, 'i')
// A doctype the browser reads as the document's first token: HTML whitespace before it only. Any other character first
// (U+00A0, U+000B, U+3000, U+2028…) is text: the doctype is then ignored and what follows goes into the body, so the
// policy is not kept ahead of it (plans/19-工坊代码审查 复核 第 7 条).
const LEADING_DOCTYPE = new RegExp(`^${HTML_SPACE}<!doctype[^>]*>`, 'i')

/**
 * The text of a frame's page, a line per block, for 复制 (app.js copyMenu): what is drawn and what is folded away
 * (a status bar's closed <details>), not its scripts, styles or what it hides. Runs inside the frame too (frameDocument
 * puts its source there), so it uses nothing from outside itself.
 */
export function readableText(root) {
  const BLOCK = /^(ADDRESS|ARTICLE|ASIDE|BLOCKQUOTE|DD|DETAILS|DIV|DL|DT|FIELDSET|FIGCAPTION|FIGURE|FOOTER|FORM|H[1-6]|HEADER|HR|LI|MAIN|NAV|OL|P|PRE|SECTION|SUMMARY|TABLE|TR|UL)$/
  const SKIP = /^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT|SVG|CANVAS|IFRAME|BUTTON|SELECT|TEXTAREA)$/i
  // Laid out (a frame, the page): blocks as drawn, and a flex or grid row's items side by side on one line. Parsed
  // only (a frame not loaded yet): blocks by their tags.
  const view = root.ownerDocument && root.ownerDocument.defaultView
  let out = ''
  const walk = (node, inRow) => {
    if (node.nodeType === 3) out += node.nodeValue
    if (node.nodeType !== 1 || SKIP.test(node.tagName) || node.hidden) return
    const style = view ? view.getComputedStyle(node) : null
    if (style && style.display === 'none') return
    if (node.tagName === 'BR') out += '\n'
    const block = !inRow && (style ? /^(block|flex|grid|list-item|table|table-row|table-caption|flow-root)$/.test(style.display) : BLOCK.test(node.tagName))
    const row = Boolean(style) && /flex|grid/.test(style.display) && !/column/.test(style.flexDirection)
    const start = out.length
    if (block) out += '\n'
    let seen = false
    let last = null
    for (const child of node.childNodes) {
      // A row that wraps: a new line where an item starts below the one before it.
      if (row && child.nodeType === 1) {
        const box = child.getBoundingClientRect()
        if (seen) out += last && box.height && box.top >= last.bottom - 1 ? '\n' : ' '
        seen = true
        if (box.height) last = box
      }
      walk(child, row)
    }
    if (/^T[DH]$/.test(node.tagName)) out += ' '
    // An empty block (a meter's bar) breaks no line.
    if (block) out = out.slice(start).trim() ? `${out}\n` : out.slice(0, start)
  }
  walk(root, false)
  return out.split('\n').map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n')
}

// The hosts a frame loads the app's libraries from (compat.js LIBRARIES, ZOD): a card from the workshop reaches these,
// this app and the hosts it declared, no others (framePolicy).
const LIBRARY_ORIGINS = ['https://testingcf.jsdelivr.net', 'https://cdn.jsdelivr.net', 'https://cdn.tailwindcss.com']

/**
 * The Content-Security-Policy of a card's frame (plans/19 第八节 2), or null for none (a card imported by hand, a
 * preset's or the player's own global scripts' frame: as before). A plugin's frame (`plugin`) is held as a card from
 * the workshop is, to the hosts its plugin declared.
 *   scriptsOff: the card's 脚本 is off. Its HTML shows as a page and none of its code runs; only this app's height
 *               report runs, by `nonce`. Nothing goes online but pictures and styles.
 *   hosts:      a card from the workshop: its code runs, and reaches this app, the libraries and the hosts the
 *               workshop listed for it. What else it tries is blocked by the browser (and told: frameDocument).
 */
export function framePolicy(context, nonce, origin = location.origin) {
  // A plugin's frame (plans/19 第八节 5) is held to the hosts it declared, as a card from the workshop is.
  if (!context || (context.owner && !context.plugin)) return null
  const hosts = (Array.isArray(context.hosts) ? context.hosts : []).filter(host => /^[a-z0-9.-]+$|^[[0-9a-f:]+]$/i.test(host)).flatMap(host => [`https://${host}`, `http://${host}`, `wss://${host}`])
  if (context.scriptsOff) {
    // Pictures, styles and fonts from anywhere for the player's own card; a card from the workshop (its hosts listed)
    // only from those: an address the card's regex writes the reply into would carry it out (第二次复核 R4).
    const web = Array.isArray(context.hosts) ? hosts.filter(host => !host.startsWith('wss:')).join(' ') : 'https:'
    // Of this app's own addresses only the files a card's pages show (its sprites, scenes, CGs, pictures): the frame is the
    // app's own origin now (htmlFrame), and a GET elsewhere here can fetch from the web or write (第五次复核 S2).
    const files = ['sprites', 'scenes', 'cgs', 'images'].map(kind => `${origin}/api/${kind}/`).join(' ')
    return `default-src 'none'; script-src 'none'; style-src 'unsafe-inline' ${web}; img-src ${files} data: blob: ${web}; font-src data: ${web}; media-src ${files} data: blob:; frame-src 'none'; connect-src 'none'; form-action 'none'`
  }
  if (!Array.isArray(context.hosts)) return null
  const libs = LIBRARY_ORIGINS.join(' ')
  const own = [origin, ...hosts].join(' ')
  return [
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' data: blob: ${origin} ${libs}`,
    `style-src 'unsafe-inline' ${origin} ${libs} https://fonts.googleapis.com`,
    `font-src data: ${origin} ${libs} https://fonts.gstatic.com`,
    `img-src data: blob: ${own}`,
    `media-src data: blob: ${own}`,
    `connect-src data: blob: ${own} ${libs}`,
    "frame-src data: blob: about:",
    'worker-src blob: data:',
    // A form sent only to this app and the listed hosts (the stand-in keeps a form from taking the frame away anyway).
    // The frame going to another address by itself (location, a link) is not a request this can hold: 第三次复核 N3,
    // a known limit, so the page says 联网请求, not every way out.
    `form-action ${own}`,
  ].join('; ')
}

// ─── 脚本关的框架: the card's page as nodes, never as text read twice (第五次复核 S1) ──────────────
// A page with its scripts off is parsed once, by the browser's parser in this page, cut down to the tags and attributes
// below, and the nodes left are moved into a frame that holds nothing but its policy (htmlFrame, fillInert). Written
// back as text and read again by the frame, markup can read one way the first time and another the second (a <style>
// inside MathML), so it never is. A tag not on the lists goes and keeps its content (a form, MathML, a tag of the card's
// own); frames, scripts, templates, meta, base and link (but a style sheet's address) go whole. A link only opens a
// window of its own.
const INERT_TAGS = new Set([
  'div', 'span', 'p', 'br', 'hr', 'b', 'i', 'u', 's', 'em', 'strong', 'small', 'big', 'sub', 'sup', 'mark', 'del', 'ins',
  'code', 'pre', 'kbd', 'samp', 'var', 'blockquote', 'q', 'cite', 'abbr', 'dfn', 'time', 'wbr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col',
  'details', 'summary', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'figure', 'figcaption', 'address',
  'center', 'font', 'ruby', 'rt', 'rp', 'style', 'img', 'picture', 'source', 'audio', 'video', 'track', 'a', 'label', 'input',
  'button', 'progress', 'meter', 'fieldset', 'legend', 'output', 'bdi', 'bdo', 'data',
  // What older status bars are written with (第六次复核 T4).
  'strike', 'tt', 'nobr', 'acronym', 'marquee', 'dialog', 'select', 'option', 'optgroup', 'textarea',
])
// Not on the lists: its tag goes and what it holds stays, cleaned the same way (第六次复核 T4: a status bar in a tag of its
// own lost all its words). These go whole: code, styles, what loads a page or a plugin, and what is not shown anyway.
const INERT_DROP = new Set(['script', 'style', 'template', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'param',
  'noembed', 'noframes', 'title', 'meta', 'link', 'base', 'head'])
// SVG drawing: shapes, text, gradients, filters; no foreignObject (it holds HTML again), no script.
const INERT_SVG = new Set(['svg', 'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'textpath',
  'defs', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'pattern', 'symbol', 'use', 'title', 'desc', 'image',
  'marker', 'filter', 'fegaussianblur', 'feoffset', 'feblend', 'fecolormatrix', 'fecomposite', 'feflood', 'femerge', 'femergenode',
  'fedropshadow', 'feturbulence', 'fedisplacementmap', 'animate', 'animatetransform', 'animatemotion', 'mpath', 'set', 'style'])
// Attributes kept on every tag (data-*, aria-* too); and the ones a tag needs for what it is.
const INERT_ATTRIBUTES = new Set(['class', 'id', 'style', 'title', 'lang', 'dir', 'role', 'hidden', 'tabindex', 'width', 'height',
  'align', 'valign', 'colspan', 'rowspan', 'span', 'color', 'size', 'face', 'open', 'start', 'reversed', 'datetime', 'cite', 'value',
  'border', 'cellpadding', 'cellspacing', 'bgcolor', 'nowrap'])
const INERT_FOR = {
  // Its target and rel are set (cleanAttributes), never the page's.
  a: ['href'],
  img: ['src', 'srcset', 'sizes', 'alt', 'loading', 'decoding'],
  source: ['src', 'srcset', 'sizes', 'media', 'type'],
  audio: ['src', 'controls', 'loop', 'muted', 'preload'],
  video: ['src', 'controls', 'loop', 'muted', 'preload', 'poster', 'playsinline'],
  track: ['src', 'kind', 'srclang', 'label', 'default'],
  input: ['type', 'checked', 'name', 'placeholder', 'min', 'max', 'step', 'readonly', 'disabled'],
  label: ['for'],
  button: ['type', 'disabled'],
  progress: ['max'],
  meter: ['min', 'max', 'low', 'high', 'optimum'],
  output: ['for'],
  marquee: ['behavior', 'direction', 'scrollamount', 'scrolldelay', 'loop'],
  select: ['multiple', 'disabled'],
  option: ['selected', 'disabled', 'label'],
  optgroup: ['label', 'disabled'],
  textarea: ['rows', 'cols', 'wrap', 'placeholder', 'readonly', 'disabled'],
}
// Inputs that only show something or hold a CSS state (a tab, a toggle): none that sends or picks a file.
const INERT_INPUTS = new Set(['checkbox', 'radio', 'text', 'number', 'range', 'color', 'hidden', ''])

const lower = node => String(node.localName ?? '').toLowerCase()

// Whether an address is this app's own origin, as the browser reads it (127.1 is 127.0.0.1). Unreadable counts as ours.
/**
 * A link's address as the frame will follow it, or null when it may not stay: `#…` (a place in the page, followed from
 * here: fillInert), or a web address written out in full (http:// or https://) to anywhere but this app. Read as the
 * browser reads it in the frame (tabs and newlines dropped, against the page's address: `http:/api` is this app's
 * /api there, 第七次复核 U1), and written back resolved, so what the frame follows is what was checked.
 */
export function linkAddress(value) {
  const plain = String(value ?? '').replace(/[\t\n\r]/g, '').trim()
  if (plain.startsWith('#')) return plain
  if (!/^https?:\/\//i.test(plain)) return null
  try {
    const url = new URL(plain, typeof location.href === 'string' ? location.href : `${location.origin}/`)
    return /^https?:$/.test(url.protocol) && url.origin !== location.origin && !loopback(url.hostname) ? url.href : null
  } catch {
    return null
  }
}

/**
 * Whether a host (as URL gives it: IPv4 dotted, IPv6 in brackets and shortened) is this machine under another name:
 * localhost and its subdomains, 127.x.x.x, 0.0.0.0, ::1, ::, and IPv4 written as IPv6 (第八次复核 V3).
 */
function loopback(hostname) {
  const host = String(hostname).toLowerCase().replace(/\.$/, '')
  return host === 'localhost' || host.endsWith('.localhost') || /^127\.\d+\.\d+\.\d+$/.test(host) || host === '0.0.0.0' ||
    host === '[::1]' || host === '[::]' || /^\[::ffff:(7f[0-9a-f]{2}:[0-9a-f]{1,4}|0:0)\]$/.test(host)
}

/** What of `el` stays, in place: its attributes cut to the lists. */
function cleanAttributes(el, svg) {
  const tag = lower(el)
  for (const { name, value } of [...el.attributes]) {
    const key = name.toLowerCase()
    let keep
    if (key.startsWith('on')) keep = false
    else if (svg) keep = !['href', 'xlink:href'].includes(key) || /^#|^data:image\//i.test(value.trim()) || tag === 'image'
    else keep = INERT_ATTRIBUTES.has(key) || key.startsWith('data-') || key.startsWith('aria-') || (INERT_FOR[tag] ?? []).includes(key)
    // An address only to the web or a picture in data (the policy says where it may go); never javascript: or the like.
    if (keep && /^(href|src|xlink:href|poster)$/.test(key) && !/^(https?:|data:image\/|#|\/[^/])/i.test(value.trim())) keep = false
    // A link: to the web or a place in the page only. One to this app's own address would be a GET from its own origin,
    // and one that loads in the frame takes it to a page with no policy (第六次复核 T1, T3).
    // This app's own, in any spelling, is the same request: the frame is this origin, so it would pass the server's check
    // (S2). A link to it, or one not written out in full, goes.
    if (keep && key === 'href' && !svg) {
      const address = linkAddress(value)
      if (address === null) keep = false
      else if (address !== value) el.setAttribute(name, address)
    }
    if (!keep) el.removeAttribute(name)
  }
  if (tag === 'input' && !INERT_INPUTS.has(String(el.getAttribute('type') ?? '').toLowerCase())) el.setAttribute('type', 'text')
  if (tag === 'button') el.setAttribute('type', 'button')
  // Every link opens in a window of its own, never in the frame (第六次复核 T1; a link that stayed showed the other page in it: S5).
  // A `#…` one too: it is followed from outside (fillInert), and this holds should that not run.
  if (tag === 'a' && !svg) {
    el.setAttribute('target', '_blank')
    el.setAttribute('rel', 'noopener noreferrer')
  }
}

/** `el` replaced by its children, one at a time (a hundred thousand of them as arguments overflow the stack: 第七次复核 U5). */
function unwrap(el) {
  const parent = el.parentNode
  for (const node of [...el.childNodes]) parent.insertBefore(node, el)
  el.remove()
}

/** `root`'s children cut to the lists, in place. A <noscript>'s content is what a page with no scripts shows: kept. */
function cleanTree(root, svg = false) {
  for (const child of [...root.childNodes]) {
    if (child.nodeType === 3) continue
    if (child.nodeType !== 1) {
      child.remove()
      continue
    }
    const tag = lower(child)
    const inSvg = svg || tag === 'svg'
    if (tag === 'noscript') {
      cleanTree(child, svg)
      unwrap(child)
      continue
    }
    const allowed = child.namespaceURI === 'http://www.w3.org/2000/svg' ? inSvg && INERT_SVG.has(tag) : !svg && child.namespaceURI === 'http://www.w3.org/1999/xhtml' && INERT_TAGS.has(tag)
    if (!allowed) {
      // Gone whole, or its tag only: what it held is cleaned as it would be in its place, then put there (nodes, never text).
      if (INERT_DROP.has(tag)) child.remove()
      else {
        cleanTree(child, svg)
        unwrap(child)
      }
      continue
    }
    cleanAttributes(child, inSvg)
    if (tag !== 'style') cleanTree(child, inSvg)
  }
}

/** For the tests: `root`'s children cleaned in place as a page with its scripts off is (inertParts). */
export const inertClean = root => cleanTree(root)

/**
 * The card's page with its scripts off → { head, body, html, bodyAttrs }: nodes (of a document parsed here) to move into
 * the frame. A style sheet linked by address is made again as a new <link> with that address only (the frame's policy
 * says whether it loads). Null with no parser.
 */
export function inertParts(source) {
  if (typeof DOMParser === 'undefined') return null
  const doc = new DOMParser().parseFromString(String(source ?? ''), 'text/html')
  const sheets = [...doc.querySelectorAll('link')]
    .filter(link => String(link.getAttribute('rel') ?? '').trim().toLowerCase() === 'stylesheet' && /^https?:\/\//i.test(String(link.getAttribute('href') ?? '').trim()))
    .map(link => link.getAttribute('href').trim())
  // The body by the element, never by a property a name could stand in for; a <frameset> page has none: nothing shown.
  const body = doc.querySelector('body')
  const head = doc.querySelector('head')
  const styles = head ? [...head.querySelectorAll('style')] : []
  if (body) cleanTree(body)
  for (const style of styles) cleanAttributes(style, false)
  const attrs = el => (el ? [...el.attributes].filter(({ name }) => INERT_ATTRIBUTES.has(name.toLowerCase()) && !name.toLowerCase().startsWith('on')).map(({ name, value }) => [name, value]) : [])
  return { sheets, styles, body: body ? [...body.childNodes] : [], htmlAttrs: attrs(doc.documentElement), bodyAttrs: attrs(body) }
}

// A frame with its scripts off → the card's page it shows, kept to fill it again at each load (htmlFrame).
const inertSources = new WeakMap()
// A frame loaded as one world with its pages → { key, page, code, context, given }: what its loading page is given (`page`,
// `code`, `context`: frame-world.js become) when it asks with that `key`.
const framePages = new WeakMap()
/** The page a frame was made with, as text. */
export const framePage = frame => framePages.get(frame)?.page ?? frame.srcdoc

// A document's own URL and query, by its prototype (an element named URL in the page cannot stand in); plain where there
// is no DOM (the tests).
const docUrl = doc => (typeof Document === 'undefined' ? doc.URL : getter(Document.prototype, 'URL').call(doc))
const docQuery = (doc, selector) => (typeof Document === 'undefined' ? doc.querySelector(selector) : Document.prototype.querySelector.call(doc, selector))
const elQuery = (el, selector) => (typeof Element === 'undefined' ? el.querySelector(selector) : Element.prototype.querySelector.call(el, selector))

/**
 * Whether `doc` is the frame's own page: its srcdoc, with its policy. A page a link took it to (this app's own: same
 * origin, no policy) is not, and is never filled (第六次复核 T1).
 */
export function ownInertPage(doc) {
  try {
    // A place in it (about:srcdoc#x, a link followed from here: fillInert) is the same page.
    if (!doc || !/^about:srcdoc(#|$)/.test(docUrl(doc))) return false
    const head = docQuery(doc, 'head')
    return Boolean(head && elQuery(head, 'meta[http-equiv="Content-Security-Policy" i]'))
  } catch {
    return false
  }
}

// Times in a row a frame with its scripts off was found on a page not its own and sent back (fillInert).
const inertResets = new WeakMap()

/**
 * The frame with its scripts off, filled from here: its own page is only its policy; the card's nodes go in as nodes.
 * True when it is its own page.
 */
function fillInert(frame) {
  let doc
  try {
    doc = frame.contentDocument
  } catch {
    doc = null
  }
  if (!ownInertPage(doc)) {
    // Gone elsewhere (another site's page reads as null): back to its own page. Not past a few times in a row, so a
    // browser that names its srcdoc otherwise shows nothing rather than going round.
    if (doc && docUrl(doc) === 'about:blank') return false
    const times = (inertResets.get(frame) ?? 0) + 1
    inertResets.set(frame, times)
    if (times <= 3) frame.setAttribute('srcdoc', frame.getAttribute('srcdoc') ?? '')
    return false
  }
  inertResets.delete(frame)
  const body = docQuery(doc, 'body')
  const head = docQuery(doc, 'head')
  if (!body || !head || body.hasAttribute('data-filled')) return true
  body.setAttribute('data-filled', '')
  // What its policy stops is told as before (render.js onBlocked: the error log), heard from here.
  doc.addEventListener('securitypolicyviolation', event => onBlocked?.({ card: frame.dataset.card, blocked: String(event.blockedURI || '').slice(0, 300), directive: event.effectiveDirective }))
  const parts = inertParts(inertSources.get(frame) ?? '')
  if (!parts) return true
  for (const [name, value] of parts.htmlAttrs) doc.documentElement.setAttribute(name, value)
  for (const [name, value] of parts.bodyAttrs) body.setAttribute(name, value)
  for (const href of parts.sheets) head.append(Object.assign(doc.createElement('link'), { rel: 'stylesheet', href }))
  for (const style of parts.styles) head.append(doc.importNode(style, true))
  for (const node of parts.body) body.append(doc.importNode(node, true))
  // A link to a place in the page: in a page made from srcdoc, `#x` is read against this app's address, so the frame would
  // load this app's page (or, as its links open in a window of their own, a new one would). Followed from here instead
  // (第七次复核 U4): the frame's own address gets the place (about:srcdoc#x: the same page, nothing loads, and :target
  // tabs work, 第八次复核 V4), and this page scrolls to it.
  const toPlace = event => {
    const link = Element.prototype.closest.call(event.target?.nodeType === 1 ? event.target : event.target?.parentElement ?? body, 'a[href^="#"]')
    if (!link) return
    event.preventDefault()
    const hash = link.getAttribute('href')
    let id = ''
    try {
      id = decodeURIComponent(hash.slice(1))
    } catch {
      id = hash.slice(1)
    }
    try {
      frame.contentWindow.location.hash = hash
    } catch {}
    const place = id ? doc.getElementById(id) ?? doc.getElementsByName(id)[0] : body
    place?.scrollIntoView?.({ block: 'start' })
  }
  doc.addEventListener('click', toPlace, true)
  doc.addEventListener('auxclick', toPlace, true)
  return true
}

// A scripts' window (web/card-scripts.js) keeps its size whatever is in it: what a script puts on its page and is taller scrolls.
const SCRIPT_SCROLL = '<style>html{overflow:hidden auto}body{overflow:visible}</style>'

const frameUiOf = (body, context) => (context?.frameUi && !context.scriptFrame && !context.owner && FRAME_UI_MARK.test(body) ? context.frameUi : null)
/** Which of the stand-in's code a page takes (compat.js frameCode). */
const codeOptions = (body, context) => ({ indexedDb: Boolean(context.scriptFrame || frameUiOf(body, context)) || mayUseIndexedDb(body), mirror: Boolean(context.mirrorAnchors?.length), regex: Boolean(context.regexes), audio: Boolean(context.audio) })

/**
 * `context`: what the Tavern Helper stand-in needs (see compat.js); without it the frame gets plain HTML. `key`: the
 * frame's own (htmlFrame), said in what its page posts, so the page can tell its frame's page from one it went on to.
 * `beside`: takes the stand-in's code and context, for a page they are given beside (frame-world.js).
 */
function frameDocument(body, id, context, key = '', beside = null) {
  const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36)
  const policy = framePolicy(context, nonce)
  const scriptsOff = Boolean(policy && context.scriptsOff)
  // Off: no stand-in, no libraries, none of the card's own code (the policy would stop them anyway), and no tag that
  // sends the frame elsewhere by itself.
  if (scriptsOff) {
    context = null
    // Nothing of the card's in the page itself: htmlFrame moves its nodes in once it has loaded (fillInert).
    body = ''
  }
  const color = pageInk()
  const theme = pageTheme()
  if (context) context = { ...context, theme, ...(context.world ? { secure: Boolean(window.isSecureContext && crypto.subtle) } : {}) }
  // Tavern Helper's frame name: TH-message--<floor>--<n>.
  // 卡片界面代码 (@frame-ui in the card's world book): loaded by address into a message frame of that card whose HTML
  // names it, after the libraries it uses and before the frame's own scripts. The browser keeps one copy for them all.
  const ui = frameUiOf(body, context)
  // A card's scripts' window (web/card-scripts.js): their code, all of it, says which libraries and stand-ins it needs;
  // it is in the page as data, not as itself.
  const code = context?.scriptCode ?? body
  if (context) context = { ...context, frameUi: ui ? { src: ui.src } : null, scriptCode: undefined }
  const uiTag = ui ? `<script crossorigin="anonymous" src="${ui.src.replace(/"/g, '&quot;')}"><\/script>` : ''
  const libraries = context ? libraryTags(code, Boolean(context.scriptFrame), ui?.libs ?? []) + uiTag : ''
  const told = context && { ...context, frame: id, key, frameName: `TH-message--${context.messageId}--${id.replace(/\D/g, '')}` }
  if (told && beside) Object.assign(beside, { code: frameCode({ ...codeOptions(body, context), world: true }), context: frameContext(told) })
  const compat = told ? (beside ? START : frameShim(told, codeOptions(body, context))) + libraries : ''
  // And its ways to SillyTavern's window that cannot be stood in for by name (window.top: shared/host-window.js).
  if (context) body = reachHostHtml(replaceViewportHeight(body))
  // Measure the content, not the document: the document is never shorter than the frame, so a
  // block that collapses (a folded thinking panel, a re-render at a cached height) left a gap.
  // The frame says how tall it is; past FRAME_MAX (the most the page gives it) it scrolls inside itself
  // instead of cutting the rest off (a long reply wrapped whole by a card's display regex).
  // A page that writes itself anew (document.close, as in `hello` below) has another body: measured from then on, or the
  // frame kept the height of the old one, gone: 20px, the new page cut off.
  const report = scriptsOff ? '' : `<script${scriptsOff ? ` nonce="${nonce}"` : ''}>(()=>{const d=document;let ro=null;const text=e=>{if(e.data&&e.data.agentTavernText===${JSON.stringify(id)})parent.postMessage({agentTavernFrame:${JSON.stringify(id)},agentTavernKey:${JSON.stringify(key)},text:(${readableText})(d.body)},'*')};const start=()=>{const b=d.body;if(!b)return;const height=()=>{let h=b.scrollHeight;for(const el of b.children){const r=el.getBoundingClientRect();if(r.height||r.width)h=Math.max(h,r.bottom+scrollY+(parseFloat(getComputedStyle(el).marginBottom)||0))}return Math.ceil(h)};const post=()=>{const h=height();document.documentElement.style.overflowY=h>${FRAME_MAX}?'auto':'';parent.postMessage({agentTavernFrame:${JSON.stringify(id)},agentTavernKey:${JSON.stringify(key)},height:h},'*')};addEventListener('load',post);ro&&ro.disconnect();ro=new ResizeObserver(post);ro.observe(b);for(const el of b.children)ro.observe(el);setTimeout(post,60);setTimeout(post,600);addEventListener('message',text)};start();const c=d.close;d.close=function(){const r=c.apply(this,arguments);start();addEventListener('load',start);return r}})()<\/script>`
  // First in the head, so it holds before anything the card's HTML brings. What it blocks is told to the page (a card
  // from the workshop reaching an address it did not declare: the error log says so).
  // Scripts off, the frame is this app's origin: the browser is asked not to look up its links' hosts ahead either (第六次复核).
  const guard = policy
    ? `<meta http-equiv="Content-Security-Policy" content="${policy}">` + (scriptsOff ? '<meta http-equiv="x-dns-prefetch-control" content="off">' : `<script>document.addEventListener('securitypolicyviolation',e=>parent.postMessage({agentTavernFrame:${JSON.stringify(id)},agentTavernKey:${JSON.stringify(key)},blocked:String(e.blockedURI||'').slice(0,300),directive:e.effectiveDirective},'*'))</script>`)
    : ''
  // Hello, before anything of the card's: this page, with its key, at each load. A load the frame says nothing at is a
  // page it was sent on to (htmlFrame). And goodbye as it goes (pagehide, before the next page is there): told nothing
  // more until a page of its own says hello again. The parent is taken before the card's code runs, and the goodbye is
  // heard first (capture).
  // A page that writes itself anew (document.open/write/close: an ST card that fetches its page and writes it in, as old
  // status bars do) is still its own page: the frame loads again with no new hello, so close says hello for it (and the
  // goodbye, which open erased, is listened for again). A page it goes on to has none of this: still emptied.
  const hello = scriptsOff ? '' : `<script${scriptsOff ? ` nonce="${nonce}"` : ''}>(()=>{const p=parent,d=document,c=d.close,say=m=>p.postMessage(Object.assign({agentTavernFrame:${JSON.stringify(id)},agentTavernKey:${JSON.stringify(key)}},m),'*'),bye=()=>say({bye:1});say({hello:1});addEventListener('pagehide',bye,true);d.close=function(){const r=c.apply(this,arguments);say({hello:1});addEventListener('pagehide',bye,true);return r};addEventListener('message',e=>{const k=e.source===p&&e.data&&e.data.agentTavernInk;if(typeof k==='string'&&/^[#\\w(),.%\\s/-]{1,80}$/.test(k)){const s=d.querySelector('style[data-at-ink]');if(s)s.textContent='html,body{color:'+k+'}'}})})()<\/script>`
  // Its addresses are read against this app's, as a page made from srcdoc has them; a card's page that says its own base keeps it.
  const base = context?.world && !/<base\b[^>]*\shref/i.test(body) ? `<base href="${location.origin}/" target="_blank">` : '<base target="_blank">'
  // A page that is written in waits a moment before its own scripts run (frame-world.js PAUSE): at a library's file, or
  // at one made for it. One with no code of its own need not.
  const pause = context?.world && !/<script[^>]*\ssrc=/.test(libraries) && mayUseIndexedDb(body) ? PAUSE : ''
  const head = `${guard}${pause}${hello}<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${base}<style>html,body{margin:0;padding:0;background:transparent;font:14px/1.6 system-ui,"Microsoft YaHei",sans-serif;overflow:hidden}</style>${context?.fullPage ? '<style>html{height:100%;overflow:auto}body{min-height:100%;overflow:visible}</style>' : context?.scriptFrame ? SCRIPT_SCROLL : ''}<style data-at-ink>${inkRule(color)}</style><style data-at-theme>${themeSheet(theme)}</style>${compat}`
  // A full document only when it opens with <html> (after a doctype or comments): one written inside a script's
  // string (a card's export that opens a window) is not where the stand-in goes.
  const opening = FULL_DOCUMENT.exec(body)
  if (!opening) return `<!doctype html><html><head>${head}</head><body>${body}${report}</body></html>`
  // A full document: our head goes before all of the card's markup, so the policy and the stand-in come before anything
  // it brings, whatever its own tags say. Placing them by reading its tags (after its <html …>) let a tag the browser
  // reads otherwise (`<html x=">">`, `<!-->`) put its scripts before the policy (plans/19-工坊代码审查 第一节 7). The
  // browser makes the <html> and <head> ours start, and takes the card's <html>'s attributes onto it. Only a doctype at
  // the very start stays first (the page's mode): the browser ends one at the first >, as this does.
  // A page from srcdoc is in standards mode whatever its doctype, or with none; one that is written in is so by ours.
  const doctype = LEADING_DOCTYPE.exec(body)?.[0] ?? ''
  const whole = `${context?.world ? '<!doctype html>' : doctype}${head}${body.slice(doctype.length)}`
  return /<\/body>/i.test(whole) ? whole.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${report}</body>`) : `${whole}${report}`
}

// The frames drawn, by id, for their height reports (a long chat's frames each report a few times as they load).
const framesById = new Map()

/**
 * A script's window taken away for good (web/card-scripts.js). A message's frame may be taken out and put back; this one
 * is not: what would keep it, its page and its script (megabytes, for some) lets go now, not when 400 frames are drawn.
 */
export function releaseScriptFrame(frame) {
  const id = frame.dataset.frame
  if (framesById.get(id) === frame) framesById.delete(id)
  forgetFrameStream(frame)
  framePages.delete(frame)
  frameKeys.delete(frame)
  frame.remove()
}

export function htmlFrame(body, context = null) {
  // A frame nobody owns (no card, no owner: a message not in the chat yet, anything made without saying whose) runs with
  // its scripts off and reaches no address (第十一次复核 Z1): what it could do would be nobody's, held to nothing.
  if (!context || !(context.owner || context.cardId)) context = { ...(context ?? {}), scriptsOff: true, hosts: [] }
  // A page regex from the workshop built or changed (not among the pages its reply shows without that regex: app.js
  // trustedFrames) runs with its scripts off and reaches no address but its card's listed ones (the player's choice,
  // 2026-12-05). However that regex put it together, nothing in it runs.
  // Only a message's page is compared: a card's script frame, a preset's or a plugin's is not what regex shows (第四次复核 P3).
  if (context?.trustedFrames !== undefined) {
    const { trustedFrames, ...rest } = context
    const message = !rest.scriptFrame && !rest.owner && !rest.plugin
    context = !trustedFrames || !message || trustedFrames.has(body) ? rest : { ...rest, scriptsOff: true, hosts: Array.isArray(rest.hosts) ? rest.hosts : [] }
  }
  // What Tavern Helper answers at once, for a frame whose code may ask (compat.js frameHolds): made with it, told its changes.
  const held = context.scriptsOff ? {} : frameHolds(context.scriptCode ?? body, context)
  context = { ...context, ...held }
  const id = `f${++frameCounter}`
  const frame = document.createElement('iframe')
  for (const name of Object.keys(held)) frame.dataset[name] = ''
  if (framesById.size > 400) for (const [key, kept] of framesById) if (!kept.isConnected) framesById.delete(key)
  framesById.set(id, frame)
  frame.className = 'card-frame'
  frame.dataset.frame = id
  // Off or not is part of what the frame is: a later drawing with the same text but trusted makes a new frame (第五次复核).
  const offNow = Boolean(context?.scriptsOff && framePolicy(context, 'x'))
  frame.dataset.key = offNow ? `${hash(body)}:off` : hash(body)
  // Whose frame it is: the page keeps its localStorage under that card (compat.js storedFrameStorage), and asks
  // what it may do of that card; a preset's script is the preset's (`owner`, preset:<id>; web/card-scripts.js).
  if (context?.owner || context?.cardId) frame.dataset.card = context.owner || context.cardId
  // Whose storage its localStorage is when that is not its owner key: a plugin's frames keep theirs under plugin:<id>,
  // given from the plugin's record when the frame is made (web/plugins.js, card-scripts.js), never from a name.
  if (frame.dataset.card && typeof context.storageOwner === 'string' && context.storageOwner) frame.dataset.storage = context.storageOwner
  // And whose floor: a card may change its own message or the latest (compat.js setMessage, app.js editMessage).
  if (context?.nodeId) frame.dataset.node = context.nodeId
  // allow-forms: a card's form (a code to type in, a search box) submits, and its own submit handler hears it; without it
  // the browser drops the submit unheard. Where a form would take the frame away, compat.js keeps it (shimMain).
  // Scripts off: no allow-scripts at all (第四次复核 P1, P2). The browser then runs nothing in it and none of its automatic
  // features (a refresh, a prerender); it is read and measured from here instead (allow-same-origin: with no script in
  // it, that lets this page in, not it out). Links open in a window of their own as before.
  const off = Boolean(context?.scriptsOff && framePolicy(context, 'x'))
  frame.setAttribute('sandbox', off ? 'allow-same-origin allow-popups allow-popups-to-escape-sandbox' : SCRIPTED)
  frame.setAttribute('referrerpolicy', 'no-referrer')
  frame.setAttribute('loading', 'lazy')
  frame.style.height = `${heights.get(frame.dataset.key) ?? 80}px`
  // Its key: in its own page only, said in what that page posts (compat.js frameKeys). A page the frame is sent on to (a
  // <meta refresh>, a link that loads in it) has the same window but not the key: the bridge does not answer it.
  const key = randomKey()
  frameKeys.set(frame, key)
  frameMade(frame)
  // Scripts off: nothing in it listens, so it is told nothing and asks for nothing (compat.js frameListens).
  if (off) frame.dataset.scriptsOff = ''
  if (off) {
    keepTheme(frame, 'load')
    frame.srcdoc = frameDocument(body, id, context, key)
    inertSources.set(frame, body)
    frame.addEventListener('load', () => {
      if (fillInert(frame)) measureInert(frame)
    })
    return frame
  }
  // One whose page makes pages it is to be one world with is loaded so, where this browser does it (tried at the first such
  // frame, which waits for that); every other as ever, at once.
  const need = needOf(body, context)
  frameWays.set(frame, { need, world: false })
  if (need !== 'reaches') loadFrame(frame, body, id, context)
  else if (frameWorld.why === 'untried') frameWorld.settled().then(() => loadFrame(frame, body, id, context))
  else loadFrame(frame, body, id, context)
  return frame
}

const SCRIPTED = 'allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox'

/** A theme switched while the frame was loading came before anything in it listened. `loaded`: the event of its page's load. */
function keepTheme(frame, loaded) {
  const madeWith = { color: pageInk(), theme: pageTheme() }
  frame.addEventListener(loaded, () => {
    if (madeWith.color !== pageInk() || madeWith.theme !== pageTheme()) retellTheme(frame)
  }, { once: true })
}

// How each frame that runs scripts is loaded, for 错误日志: { need (worldNeed's `why`), world, broke }.
const frameWays = new WeakMap()
export const waysOfFrames = () => [...document.querySelectorAll('iframe.card-frame')].map(frame => frameWays.get(frame)).filter(Boolean)
const needs = new Map() // code → what it needs, for the pages drawn over and over
/** What a frame's code needs (shared/frame-world.js worldNeed): its page's, its scripts', and its 卡片界面代码's as the server says. */
function needOf(body, context) {
  const code = String(context.scriptCode ?? body)
  // A scripts' window is made once, its code can be megabytes: looked at, not kept.
  if (context.scriptCode == null && !needs.has(code)) {
    if (needs.size > 100) needs.clear()
    needs.set(code, worldNeed(code).why)
  }
  const own = needs.get(code) ?? worldNeed(code).why
  const ui = frameUiOf(body, context)?.need
  return own === 'secure' || ui === 'secure' ? 'secure' : own === 'none' || (own === 'apart' && ui === 'reaches') ? ui ?? own : own
}

// Loads and hellos per frame (htmlFrame).
const frameLoads = new WeakMap()

// A frame loaded as one world with its pages is given these long to ask for its page, and then to be it.
const ASKS_MS = 3000
const COMES_UP_MS = 6000

/** The page put into its frame: as one world with those it makes, or as ever. */
function loadFrame(frame, body, id, context) {
  const world = frameWays.get(frame).need === 'reaches' && frameWorld.on
  frameWays.get(frame).world = world
  // `pageload`: the load of its own page, not of the page it is loaded by (framePages; `given`, since it last asked).
  frame.addEventListener('load', () => {
    const own = framePages.get(frame)
    if (own && !own.given) {
      // The first time only: later it may be a page the frame was sent on to, which asks for nothing (below).
      if (!own.up) setTimeout(() => own.asked || loadApart(frame), ASKS_MS)
      return
    }
    if (own) own.given = false
    frame.dispatchEvent(new Event('pageload'))
  })
  keepTheme(frame, 'pageload')
  // And what it was made with to answer at once (compat.js frameHolds).
  if (context.regexes || context.audio) frame.addEventListener('pageload', () => retellHeld(frame, context), { once: true })
  if (world) {
    // It keeps the origin of its address, as that is nobody's: the loading page's, never srcdoc.
    frame.setAttribute('sandbox', `${SCRIPTED} allow-same-origin`)
    const own = { key: randomKey(), apart: () => putApart() }
    own.page = frameDocument(body, id, { ...context, world: true }, frameKeys.get(frame), own)
    framePages.set(frame, own)
    frame.src = loadingAddress(id, own.key)
  } else frame.srcdoc = frameDocument(body, id, context, frameKeys.get(frame))
  // As ever after all, once: a page that did not come up is not left blank, nor tried again and again.
  function putApart() {
    framePages.delete(frame)
    frameWays.set(frame, { need: 'reaches', world: false, broke: true })
    frameKeys.set(frame, randomKey())
    frameLoads.set(frame, { loads: 0, hellos: 0 })
    for (const mark of ['loaded', 'leaving']) delete frame.dataset[mark]
    // First: with it, a page from srcdoc would have this app's origin.
    frame.setAttribute('sandbox', SCRIPTED)
    frame.removeAttribute('src')
    frame.srcdoc = frameDocument(body, id, context, frameKeys.get(frame))
  }
  // Each load of its own page says hello first (frameDocument); one that does not is a page it was sent on to: no longer
  // told anything, and emptied (plans/19-工坊代码审查 第一节 8). Checked a while after the load, as the hello may come
  // after it: on a slow machine a page that rewrote itself (document.write) says it well past 300 ms, and was emptied.
  // A page sent elsewhere has no key meanwhile, so the bridge answers it nothing while it waits. The loading page's own
  // load counts too: its asking is its hello (listenForFrameHeights).
  frameLoads.set(frame, { loads: 0, hellos: 0 })
  frame.addEventListener('load', () => {
    const count = frameLoads.get(frame)
    if (!count || 'away' in frame.dataset) return
    count.loads++
    setTimeout(() => {
      if (count.loads <= count.hellos || 'away' in frame.dataset || count !== frameLoads.get(frame)) return
      // Not come up yet: that is not gone elsewhere (loadApart sees to it).
      if (framePages.has(frame) && !framePages.get(frame).up) return
      frame.dataset.away = ''
      delete frame.dataset.loaded
      frameKeys.delete(frame)
      framePages.delete(frame)
      // First: with it, the page below would have this app's origin.
      frame.setAttribute('sandbox', SCRIPTED)
      frame.srcdoc = '<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src \'none\'">'
    }, 2000)
  })
}

/** A frame that did not come up as one world with its pages, or whose page stayed out of reach: as ever, and so from now on. */
function loadApart(frame) {
  const own = framePages.get(frame)
  if (!own || !frame.isConnected) return
  frameWorld.broke()
  own.apart()
}
setWorldBroke(loadApart)

// Getters from the prototypes, as a page's own element named body or children cannot stand in for them (第五次复核 S4).
const getter = (proto, name) => Object.getOwnPropertyDescriptor(proto, name)?.get
const childrenOf = el => getter(Element.prototype, 'children')?.call(el) ?? []
const boxOf = el => Element.prototype.getBoundingClientRect.call(el)
const scrollHeightOf = el => getter(Element.prototype, 'scrollHeight')?.call(el) ?? 0

/** A frame with its scripts off, measured from this page as its own report would (its scripts never run). */
function measureInert(frame) {
  let doc
  try {
    doc = frame.contentDocument
  } catch {
    return
  }
  const b = doc?.querySelector('body')
  if (!b) return
  const view = doc.defaultView
  const post = () => {
    try {
      let h = scrollHeightOf(b)
      for (const el of childrenOf(b)) {
        const r = boxOf(el)
        if (r.height || r.width) h = Math.max(h, r.bottom + (view?.scrollY ?? 0) + (parseFloat(view?.getComputedStyle(el).marginBottom) || 0))
      }
      h = Math.min(Math.max(Math.ceil(h), 20), FRAME_MAX)
      doc.documentElement.style.overflowY = scrollHeightOf(b) > FRAME_MAX ? 'auto' : ''
      frame.style.height = `${h}px`
      heights.set(frame.dataset.key, h)
    } catch {}
  }
  post()
  const ro = new ResizeObserver(post)
  ro.observe(b)
  for (const el of childrenOf(b)) ro.observe(el)
}


function randomKey() {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
}

// A frame not near the screen yet: a box of its height, made a frame when it comes near (fillFrameSlots). A long chat
// drew hundreds of frames at each redraw, and a frame costs the page far more to put in or take out than a box.
const slotParts = new WeakMap() // slot → { body, context }

/** A frame's place: `context` is asked for when the frame is made, so it reads the chat as it is then. */
export function frameSlot(body, context = () => null) {
  const slot = document.createElement('div')
  slot.className = 'frame-slot'
  slot.dataset.key = hash(body)
  slot.style.height = `${heights.get(slot.dataset.key) ?? 80}px`
  slotParts.set(slot, { body, context })
  return slot
}

/** The frames in `root` still waiting as slots, made now. */
export function fillFrameSlots(root) {
  for (const slot of root.querySelectorAll('.frame-slot')) {
    const part = slotParts.get(slot)
    if (!part) continue
    // One that cannot be made is left out, never the rest of the reply with it (第五次复核 S3).
    try {
      slot.replaceWith(htmlFrame(part.body, part.context()))
    } catch (error) {
      console.warn('[CicaTavern] a card frame left out:', error)
      slot.remove()
    }
  }
}

/** What a slot will show, as text (复制 on a reply whose frame was not made yet). */
export function slotText(slot) {
  const part = slotParts.get(slot)
  return part ? readableText(new DOMParser().parseFromString(part.body, 'text/html').body) : ''
}

const textAsked = new Map() // frame id → resolve, while 复制 waits for its text

/**
 * A frame's text as it shows (its scripts may have drawn it from the variables), asked of the frame itself; read from
 * its HTML when it does not answer in time (not loaded yet: the frames load lazily).
 */
// ─── 信任工坊的正则 (第五次复核 Q2, the player's choice 2026-12-05) ─────────────────────
// A regex set or preset from the workshop the player trusts is drawn as one of their own: what it builds runs. Kept on
// this device, for the file installed (its SHA-256, the server's installed.json): an update that brings another file is
// asked about again. Keys: set:<id>, preset:<id>.
const TRUST_KEY = 'agentTavernTrustedRegex'
// What the server says trust goes by (/api/workshop/trust-marks, the reviewer's 第 4 条, 2026-12-06, and the reviews
// after): `blocked`, file prints taken down as malicious (kept trust counts for nothing, whatever this device's
// localStorage says); `unread`, from a source whose list is not read now; `adultOff`, from the 成人源 while 成人内容 is off
// and `abyssOff`, from 深渊区 while it is not open (all held); `gone`, from a third-party source the player removed
// (asked about first); `reviewed`, the official ones;
// `broken`, the server's record of malicious files does not read (everything from the workshop held until it is rebuilt).
// Not read yet, or not read at all: nothing is trusted (fails closed) and everything asks.
let trustMarks = null
const setOf = list => new Set(Array.isArray(list) ? list : [])
// Real workshop plugins only. A missing writer or a chat-only exception
// remains browser-local, as do regex sets and presets.
const deviceKey = key => /^plugin:[a-zA-Z0-9_-]{1,64}$/.test(key) && !['plugin:unknown', 'plugin:unknown-globals'].includes(key)
function browserChoices() {
  try {
    const kept = JSON.parse(localStorage.getItem(TRUST_KEY) ?? '{}')
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {}
  } catch {
    return {}
  }
}

let device = null
function acceptDeviceRecord(record) {
  if (!Number.isSafeInteger(record?.revision) || record.revision < 1 || !record.choices ||
      typeof record.choices !== 'object' || Array.isArray(record.choices)) throw new Error('INVALID_TRUST_RECORD')
  // An earlier refresh may arrive after the user has taken a decision back.
  if (record.revision >= device.revision) {
    device.ready = true
    device.choices = record.choices
    device.revision = record.revision
  }
}

// Wait for the atomic save before applying a grant. Do not retry a user's
// decision automatically: a later explicit revocation must win.
function changeDeviceChoice(key, print) {
  // A takedown redraws synchronously. Don't let a pending save (or an
  // overlapping refresh) make the revoked plugin run in the meantime.
  if (print === null) device.revoking.set(key, save)
  async function save() {
    try {
      acceptDeviceRecord(await device.write({ key, print }))
      return true
    } catch {
      device.failed()
      return false
    } finally {
      if (device.revoking.get(key) === save) device.revoking.delete(key)
    }
  }
  device.queue = device.queue.then(save, save)
  return device.queue
}

export const regexTrust = {
  useDevice(write, failed) {
    if (!device) device = { write, failed, revision: 0, choices: {}, revoking: new Map(), queue: Promise.resolve() }
  },
  async restoreDevice(record, current = () => true) {
    if (!device) return true
    try {
      if (record?.revision === 0 && !device.revision) {
        const migrate = Object.fromEntries(Object.entries(browserChoices()).filter(([key, print]) =>
          deviceKey(key) && typeof print === 'string' && /^[a-f0-9]{64}$/.test(print)))
        record = await device.write({ migrate })
        if (!current()) return false
      }
      acceptDeviceRecord(record)
      return true
    } catch {
      if (current()) device.ready = false
      return false
    }
  },
  deviceRevision: () => device ? (device.ready ? device.revision : 0) : null,
  /** The marks the server gave (null: not read, or could not be). */
  setMarks(marks) {
    trustMarks = marks && Array.isArray(marks.blocked) && Array.isArray(marks.reviewed)
      ? { blocked: setOf(marks.blocked), reviewed: setOf(marks.reviewed), unread: setOf(marks.unread), adultOff: setOf(marks.adultOff), abyssOff: setOf(marks.abyssOff), gone: setOf(marks.gone), broken: marks.broken === true }
      : null
  },
  marksKnown: () => trustMarks !== null,
  /**
   * Why a file is held now, or null when it is not: 'unknown' (the marks not read), 'broken', 'blocked', 'unread',
   * 'adult', 'abyss'. 'gone' is not held: it is asked about.
   */
  why(print, key) {
    if (!trustMarks) return 'unknown'
    if (trustMarks.broken) return 'broken'
    if (trustMarks.blocked.has(print)) return 'blocked'
    if (trustMarks.unread.has(print)) return 'unread'
    if (trustMarks.adultOff.has(print)) return 'adult'
    if (trustMarks.abyssOff.has(print)) return 'abyss'
    if (device && !device.ready && deviceKey(key)) return 'device'
    return null
  },
  /** Whether a file was taken down as malicious (or the marks are not known). */
  blocked: print => !trustMarks || trustMarks.blocked.has(print),
  /** Whether a file is held for now (why() says why). */
  held(print, key) {
    return this.why(print, key) !== null
  },
  /** Whether a file came from a third-party source the player removed: asked about before it is trusted. */
  gone: print => Boolean(trustMarks && trustMarks.gone.has(print)),
  /** Whether a file is an official one, reviewed (not when the marks are not known): anything else asks before trusting. */
  reviewed: print => Boolean(trustMarks && !trustMarks.broken && typeof print === 'string' && trustMarks.reviewed.has(print)),
  all() {
    const kept = browserChoices()
    if (!device) return kept
    for (const key of Object.keys(kept)) if (deviceKey(key)) delete kept[key]
    const result = { ...kept, ...device.choices }
    for (const key of device.revoking.keys()) delete result[key]
    return result
  },
  trusted(key, print) {
    if (typeof print !== 'string' || !print || this.held(print, key)) return false
    if (device && deviceKey(key)) return !device.revoking.has(key) && device.choices[key] === print
    return browserChoices()[key] === print
  },
  trust(key, print) {
    if (typeof print !== 'string' || !print) return
    if (device && deviceKey(key)) {
      if (this.held(print, key)) return
      return changeDeviceChoice(key, print)
    }
    localStorage.setItem(TRUST_KEY, JSON.stringify({ ...browserChoices(), [key]: print }))
  },
  revoke(key) {
    if (device && deviceKey(key)) return changeDeviceChoice(key, null)
    const all = browserChoices()
    delete all[key]
    localStorage.setItem(TRUST_KEY, JSON.stringify(all))
  },
}

export function frameText(frame, wait = 800) {
  const id = frame.dataset.frame
  // Scripts off: nothing in it answers; it is read from here (htmlFrame lets this page in).
  if ('scriptsOff' in frame.dataset) {
    try {
      const body = frame.contentDocument?.querySelector('body')
      return Promise.resolve(body ? readableText(body) : '')
    } catch {
      return Promise.resolve('')
    }
  }
  return new Promise(resolve => {
    const timer = setTimeout(() => answer(readableText(new DOMParser().parseFromString(framePage(frame), 'text/html').body)), wait)
    const answer = text => {
      clearTimeout(timer)
      textAsked.delete(id)
      resolve(text)
    }
    textAsked.set(id, answer)
    frame.contentWindow?.postMessage({ agentTavernText: id }, '*')
  })
}

/** Resize frames from their height reports (and hand over the text 复制 asked for); ignore messages that did not come from one of our frames. */
/** @param blocked - ({ card, blocked, directive }) when a frame's policy stopped something (framePolicy). */
let onBlocked = null
export function listenForFrameHeights(blocked = null) {
  onBlocked = blocked
  window.addEventListener('message', event => {
    // A frame's loading page asks for its page (frame-world.js): the first time, and each time the frame loads anew.
    if (typeof event.data?.agentTavernPage === 'string') {
      const frame = framesById.get(event.data.agentTavernPage)
      const own = frame && framePages.get(frame)
      if (!own || event.source !== frame.contentWindow || event.data.agentTavernKey !== own.key) return
      frameLoads.get(frame).hellos++
      own.given = true
      own.asked = true
      if (!own.up) setTimeout(() => own.up || loadApart(frame), COMES_UP_MS)
      return event.source.postMessage(pageAnswer({ page: own.page, code: own.code, context: own.context }), '*')
    }
    const id = event.data?.agentTavernFrame
    if (typeof id !== 'string') return
    const frame = framesById.get(id)
    if (!frame?.isConnected || 'away' in frame.dataset || event.data.agentTavernKey !== frameKeys.get(frame)) return
    // Going (its page said goodbye): nothing more is told it until a page of its own says hello again. Taken by the key
    // alone: the browser gives a goodbye no source once the page that sent it is gone, and a goodbye only quiets.
    if (event.data.bye) {
      frame.dataset.leaving = ''
      return
    }
    // The rest from the frame's own page: its window, and the key only that page was given.
    if (event.source !== frame.contentWindow) return
    if (event.data.hello) {
      delete frame.dataset.leaving
      const count = frameLoads.get(frame)
      if (count) count.hellos++
      if (framePages.has(frame)) framePages.get(frame).up = true
      return
    }
    // Loaded: the frames told of changes (compat.js broadcast*) are the ones that can hear.
    if (!('loaded' in frame.dataset)) {
      frame.dataset.loaded = ''
      frameLoaded(frame)
    }
    if (typeof event.data.text === 'string') return textAsked.get(id)?.(event.data.text)
    if (typeof event.data.blocked === 'string') return onBlocked?.({ card: frame.dataset.card, blocked: event.data.blocked, directive: String(event.data.directive ?? '') })
    const height = Math.min(Math.max(Number(event.data.height) || 0, 20), FRAME_MAX)
    frame.style.height = `${height}px`
    heights.set(frame.dataset.key, height)
  })
}

// ─── 性能记录 ───────────────────────────────────────────────────────────
// 设置 → 更多 → 性能记录 (web/perf-panel.js shows it): how long what the page does takes, for a player to send us when a long chat feels
// slow. An action (切换角色卡, 打开对话, 一次回复) gathers the spans timed while it is open: the drawing and its parts
// (正则, Markdown, 状态栏, 视觉小说…), the requests and what the server says they cost it (server/perf.mjs), long
// tasks, and for a reply the frames while it streamed. Off (the default), start() and begin() give back a function
// that does nothing, and nothing else runs: no observer, no frame loop, no header on requests.
const NOOP = () => {}
const MAX_ACTIONS = 60
const perfState = { on: false, actions: [], open: [], observer: null, listeners: new Set() }

const roundMs = ms => Math.round(ms * 10) / 10

function addSpan(action, name, ms, detail) {
  const same = action.spans.find(item => item.name === name)
  if (same) {
    same.ms += ms
    same.count += 1
    same.max = Math.max(same.max, ms)
    if (detail) Object.assign(same, detail)
  } else {
    action.spans.push({ name, ms, count: 1, max: ms, ...detail })
  }
}

const perfChanged = () => {
  for (const listener of perfState.listeners) listener()
}

/** The action spans go to: the latest one still open. */
const openAction = () => perfState.open.at(-1) ?? null

function watchLongTasks(on) {
  if (!on) {
    perfState.observer?.disconnect()
    perfState.observer = null
    return
  }
  try {
    perfState.observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        // A long task belongs to the actions open while it ran.
        for (const action of perfState.open) addSpan(action, 'longtask', entry.duration)
      }
    })
    perfState.observer.observe({ type: 'longtask' })
  } catch {
    // An old WebView without long tasks: the table goes without them.
    perfState.observer = null
  }
}

export const perf = {
  get on() {
    return perfState.on
  },
  /** Recording or not; turning it on starts an empty table. */
  setOn(on) {
    perfState.on = Boolean(on)
    perfState.open = []
    if (perfState.on) perfState.actions = []
    watchLongTasks(perfState.on)
    perfChanged()
  },
  clear() {
    perfState.actions = perfState.actions.filter(action => !action.done)
    perfChanged()
  },
  actions: () => perfState.actions,
  onChange(listener) {
    perfState.listeners.add(listener)
    return () => perfState.listeners.delete(listener)
  },

  /**
   * Starts an action (`kind`: switch, open, reply…; `label`: which card or chat). The function it gives ends it,
   * once the page has drawn what it did (the next frame). Inside another action of `within`, it is part of that one.
   */
  begin(kind, label = '', { within = [] } = {}) {
    if (!perfState.on) return NOOP
    if (within.includes(openAction()?.kind)) return NOOP
    const action = { kind, label, at: new Date().toISOString(), startedAt: performance.now(), total: 0, spans: [], server: [], done: false }
    perfState.actions.unshift(action)
    if (perfState.actions.length > MAX_ACTIONS) perfState.actions.length = MAX_ACTIONS
    perfState.open.push(action)
    let ended = false
    return (extra = {}) => {
      if (ended) return
      ended = true
      const finish = () => {
        action.total = performance.now() - action.startedAt
        Object.assign(action, extra, { done: true })
        perfState.open = perfState.open.filter(item => item !== action)
        perfChanged()
      }
      // After the browser has laid it out and painted: the time the player waited to see it.
      requestAnimationFrame(() => setTimeout(finish, 0))
    }
  },

  /** Times `name` in the open action; the function it gives ends it (`extra`: counts to show beside it). */
  start(name, detail) {
    if (!perfState.on) return NOOP
    const action = openAction()
    if (!action) return NOOP
    const startedAt = performance.now()
    return extra => addSpan(action, name, performance.now() - startedAt, detail || extra ? { ...detail, ...extra } : null)
  },

  /** A stretch of the open action from its start to now (e.g. 等到第一个字), once. */
  mark(name) {
    if (!perfState.on) return
    const action = openAction()
    if (action && !action.spans.some(item => item.name === name)) addSpan(action, name, performance.now() - action.startedAt)
  },

  /** What the server says a request cost it (its x-perf-trace, or a reply's `perf`), added to the open action. */
  server(path, report) {
    if (!perfState.on || !report) return
    const action = openAction()
    if (action) action.server.push({ path: String(path).replace(/[?#].*$/, ''), total: report.total, spans: report.spans ?? [] })
  },

  /** The gaps between frames until the function it gives is called (a reply streaming): how smooth it was. */
  watchFrames() {
    if (!perfState.on) return NOOP
    const action = openAction()
    if (!action) return NOOP
    const gaps = []
    let last = performance.now()
    let running = true
    const tick = now => {
      gaps.push(now - last)
      last = now
      if (running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    return () => {
      running = false
      const sorted = gaps.slice(1).sort((a, b) => a - b)
      if (!sorted.length) return
      action.frames = {
        count: sorted.length,
        p50: roundMs(sorted[Math.floor(sorted.length / 2)]),
        p95: roundMs(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))]),
        max: roundMs(sorted.at(-1)),
        over50: sorted.filter(gap => gap > 50).length,
        over100: sorted.filter(gap => gap > 100).length,
      }
    }
  },
}

/** The headers a request carries while recording: the server times it then. */
export const perfHeaders = () => (perfState.on ? { 'x-perf': '1' } : null)

/** The table as JSON, for 导出 (the page's size and what it runs on, to read it by). */
export function perfReport(about = {}) {
  return {
    recordedAt: new Date().toISOString(),
    userAgent: navigator.userAgent,
    screen: `${screen.width}x${screen.height}@${devicePixelRatio}`,
    cores: navigator.hardwareConcurrency ?? null,
    ...about,
    actions: perfState.actions.filter(action => action.done).map(action => ({
      ...action,
      startedAt: undefined,
      done: undefined,
      total: roundMs(action.total),
      spans: action.spans.map(item => ({ ...item, ms: roundMs(item.ms), max: roundMs(item.max) })),
    })),
  }
}

// ─── 导出文本 ──────────────────────────────────────────────────────────────
// A whole conversation as a .txt or .md file (the ⇩ on its row in the chat list). The page sorts each message into
// parts the way 复制 does (app.js replyParts: story, status, choices) and hands them here; this only picks and lays them
// out, so it runs in the tests as well.

/**
 * What a message keeps: with `storyOnly` (仅正文) its story parts, else all of them. A message with no story part at
 * all (a card that draws its whole reply in its own page) keeps what it has, as 复制 then offers only 全部.
 * @param parts - [{ kind: 'story' | 'status' | 'choices', text }]
 */
export function messageText(parts, storyOnly) {
  const story = parts.filter(part => part.kind === 'story')
  const kept = storyOnly && story.length ? story : parts
  return kept.map(part => String(part.text ?? '').trim()).filter(Boolean).join('\n\n')
}

const TEXT_MARKS = { name: name => `【${name}】`, note: text => `（${text}）` } // i18n-ignore: app.js passes the page's own

/**
 * The text of a chat's branch, from the opening to the latest reply, each message under its speaker's name.
 * Hidden rounds (隐藏这一轮: the player's message and the reply both carry `hidden`) are left out; deleted messages are
 * not in the path. A message with nothing left to show is skipped.
 * @param path - the branch on screen (the chat view's `path`).
 * @param options.format - 'txt' or 'md' (a title, **名字** lines, --- between turns).
 * @param options.nameOf - node → the speaker's name.
 * @param options.partsOf - node → its parts (see messageText).
 * @param options.notesOf - node → { before, after }: a line said about it (a compaction point), or nothing.
 * @param options.marks - in a .txt, { name, note }: how a speaker's name and a note are written (the page's language).
 */
export function chatText(path, { format = 'txt', storyOnly = true, title = '', date = '', nameOf, partsOf, notesOf = () => null, marks = TEXT_MARKS }) {
  const md = format === 'md'
  const blocks = []
  const note = text => blocks.push(md ? text.split('\n').map(line => `> ${line}`).join('\n') : marks.note(text))
  for (const node of path) {
    if (node.hidden) continue
    const { before, after } = notesOf(node) ?? {}
    if (before) note(before)
    const text = messageText(partsOf(node) ?? [], storyOnly)
    // Markdown joins lines that only a line break parts (a reply written a line at a time, a status list): kept apart
    // with a hard break (two spaces at the end of the line).
    if (text) blocks.push(md ? `**${nameOf(node)}**\n\n${text.replace(/([^\n])\n(?=[^\n])/g, '$1  \n')}` : `${marks.name(nameOf(node))}\n${text}`)
    if (after) note(after)
  }
  const head = md ? [title && `# ${title}`, date].filter(Boolean).join('\n\n') : [title, date].filter(Boolean).join('\n')
  const body = blocks.join(md ? '\n\n---\n\n' : '\n\n')
  return `${[head, body].filter(Boolean).join(md ? '\n\n---\n\n' : '\n\n\n')}\n`
}
