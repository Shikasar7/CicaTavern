// @ts-check
// 工坊 M2 (plans/19 第八节 2): what a card's code can do, read from the code itself. The source tool writes it into
// an item's `scripts`; the app reads the file again when it installs and takes the union of both, so a source
// cannot leave an ability out. A reading of the code, not a proof: it errs towards listing an ability.
//
// Code that runs: Tavern Helper scripts (server and page), HTML in the openings, and HTML a regex puts in.
import { createHash } from 'node:crypto'
import { helperScriptsOf } from '../schema.mjs'
import { CARD_FORMAT, importOwnCard, normalizeCard, unwrapWorkspace } from '../cards.mjs'
import { stylesInFile } from '../../web/shared/personas.js'
import { PRESET_FORMAT } from '../presets.mjs'
import { pullsPage } from '../../web/shared/frame-libraries.js'
import { HTML_LIKE } from '../../web/shared/regex.js'
import { registersBackground, registersCommands, registersRecall, registersTransport, scriptKind } from '../helper-scripts.mjs'
import { SLASH_INPUT, SLASH_NEEDS, SLASH_SENDS } from '../../web/shared/th-api.js'
import { ABILITIES, abilityFor } from '../../web/shared/abilities.js'
import { cleanBoard } from '../../web/shared/sim/archetypes.js'

// The abilities, what each is and in the order the page lists them: web/shared/abilities.js (plans/55).
// Plugins can bring a panel, settings or an overlay; navigation is separate from showing an overlay. `transport`
// (plans/53): a plugin's request hooks, changing what goes to the model and what comes back. Only a plugin's.
export { ABILITIES, ASKED, REASONED } from '../../web/shared/abilities.js'

// ─── Slash commands (STscript) ───
// Read only where they run (the reviewer's 第 3、4 条 on 5233e11): the text handed to triggerSlash, triggerSlashWithResult,
// STscript or executeSlashCommands (its string pieces put together, '/set' + 'var …' as '/setvar …'), and a string that
// starts with a command and its arguments or a pipe ('/setvar key=a 1', kept in a variable first). In that text a command
// starts it, follows a |, opens a closure ({: /gen … :}) or a line. A path or a URL ('/audio/x.mp3', $.post('/send')) is
// not one. Not read: a command put together while it runs ('/' + name), or a runner kept under another name.
const RUNNER = /\b(?:triggerSlash|triggerSlashWithResult|STscript|executeSlashCommands(?:WithOptions)?)\s*\(/g
// The strings in a piece of code: '…' and "…" on one line, `…` across lines, a backslash taking the character after it
// (literalsOf reads them so, in one pass; this is what it reads, and what the test compares it with).
export const LITERAL = /'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g
const MAX_CALL = 20_000
/** The text of a call's arguments from just after its `(` to its `)`, quotes and nested brackets read through. */
function callText(code, from) {
  let depth = 1
  let quote = ''
  let i = from
  for (; i < code.length && i - from < MAX_CALL; i++) {
    const ch = code[i]
    if (quote) {
      if (ch === '\\') i++
      else if (ch === quote) quote = ''
      continue
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch
    else if (ch === '(' || ch === '[' || ch === '{') depth++
    else if ((ch === ')' || ch === ']' || ch === '}') && --depth === 0) break
  }
  return code.slice(from, i)
}
// A backslash ends a string read as LITERAL does when what follows it ends a line (or the text): `.` takes none of these.
const LINE_END = new Set(['\n', '\r', ' ', ' '])
/**
 * The strings in `text`, as LITERAL finds them, read in one pass (the reviewer's M-b on b730d1a: a long line after an
 * unclosed quote, or a line of escaped quotes, was read again from each quote). A quote that finds no end before the
 * line does (or the text, for `), and every later one of its kind before that point, is no string: from any of them the
 * same characters are read the same way to the same place.
 */
export function literalsOf(text) {
  const found = []
  const failedBefore = { "'": -1, '"': -1, '`': -1 }
  for (let at = 0; at < text.length; at++) {
    const quote = text[at]
    if ((quote !== "'" && quote !== '"' && quote !== '`') || at < failedBefore[quote]) continue
    let end = -1
    let i = at + 1
    while (i < text.length) {
      const ch = text[i]
      if (ch === '\\') {
        if (i + 1 >= text.length || LINE_END.has(text[i + 1])) break
        i += 2
        continue
      }
      if (ch === quote) {
        end = i
        break
      }
      if (ch === '\n' && quote !== '`') break
      i++
    }
    if (end < 0) {
      failedBefore[quote] = i
      continue
    }
    found.push(text.slice(at + 1, end))
    at = end
  }
  return found
}
/** The STscript a piece of code runs, as texts. */
function scriptTexts(code) {
  const texts = []
  for (const found of code.matchAll(RUNNER)) texts.push(literalsOf(callText(code, found.index + found[0].length)).join(''))
  for (const text of literalsOf(code)) if (/^\s*\/[a-z][\w-]*(?:[ \t]+\S|\s*\|)/i.test(text)) texts.push(text)
  return texts
}
const slash = names => new RegExp(`(?:^|\\||\\{:|\\\\n)[ \\t]*\\/(?:${names.join('|')})(?![\\w-])`, 'im')
// The commands each ability's checks name (shared/th-api.js SLASH_NEEDS, SLASH_SENDS, SLASH_INPUT): what is checked
// when a plugin runs them is what is found here.
// /sendas adds the character's reply (createMessages), it starts no turn: 改消息, not 自己发送 (2026-12-06).
const named = ability => Object.keys(SLASH_NEEDS).filter(name => SLASH_NEEDS[name] === ability)
const SLASHES = {
  vars: ['(?:set|get|add|inc|dec|flush)(?:global)?var'],
  messages: ['message', 'messages', ...named('messages')],
  book: ['createentry', ...named('book')],
  inject: ['inject'],
  audio: ['audio\\w*'],
  buttons: ['qr\\w*'],
  send: ['send', 'sys', 'swipe', ...SLASH_SENDS],
  model: named('model'),
}
const SLASH_SIGNS = Object.fromEntries(Object.entries(SLASHES).map(([ability, names]) => [ability, slash(names)]))
// Writing in the input box (/setinput, a /send waiting for /trigger, a value put in SillyTavern's #send_textarea, which a
// frame's jQuery reaches as ours: compat.js hostElement) takes 改消息 or 自己发送 (shared/th-api.js frameNeed): code found
// to need neither is found to need 改消息, the milder. Any selector naming it counts, as the frame finds it (compat.js
// hostElement: 'form #send_textarea' too); a style or a selector of it alone is not a write.
const INPUT_SLASH = slash(SLASH_INPUT)
// What reaches the element from the selector: a dot or `?.`, then its first one taken any way ([0], .get(0), .first(),
// .eq(0)), or none (the reviewer's 第 9 条 on 1328aa4: ?.click(), .get(0).click(), .first().click() were missed).
// Spaces are taken in one place only (after the `)`, and after each step), each step starting with no space: two
// patterns that could both take a run of spaces made a long run of them slow (the reviewer's 第 2 条 on 9473618).
const DOT = String.raw`\??\.\s*`
// (In `get(0)` the 0 may be left out: the spaces around it are one run then, not two: the reviewer's M1 on 153d2cf.)
const PICK = String.raw`\s*(?:(?:\?\.)?\[\s*0\s*\]\s*|${DOT}(?:get\s*\((?:\s*0)?\s*\)|first\s*\(\s*\)|eq\s*\(\s*0\s*\))\s*)*`
const BY_ID = id => String.raw`getElementById\(\s*(['"${'`'}])${id}\1\s*\)${PICK}`
// A selector in quotes naming the element, then what reaches it and what is done to it (`after`, read from the closing
// quote on). Each quoted string is found by one pass (from each quote to the next quote or line end: no character is
// looked at twice), so a long string repeating the selector is not slow (the reviewer's M-b on b730d1a: one pattern that
// took the same characters on both sides of `#id` was quadratic).
function quotedThen(code, id, after) {
  const named = new RegExp(String.raw`#${id}\b`)
  const then = new RegExp(String.raw`\s*\)${PICK}(?:${after})`, 'y')
  const edge = /['"`\n]/g
  let open = null
  for (const found of code.matchAll(edge)) {
    const at = found.index
    if (open !== null && code[at] === code[open] && named.test(code.slice(open + 1, at))) {
      then.lastIndex = at + 1
      if (then.test(code)) return true
    }
    open = found[0] === '\n' ? null : at
  }
  return false
}
const INPUT_DOES = String.raw`${DOT}(?:val|text|html|attr|prop)\s*\(\s*[^)\s]|${DOT}value\s*=(?!=)`
const INPUT_BY_ID = new RegExp(String.raw`${BY_ID('send_textarea')}${DOT}value\s*=(?!=)`)
// `ui.input.set` by any name of CicaTavern (`const { ui } = CicaTavern`).
const INPUT_API = /\bui\s*(?:\?\.|\.)\s*input\s*(?:\?\.|\.)\s*set\b/
const writesInputBox = code => INPUT_API.test(code) || quotedThen(code, 'send_textarea', INPUT_DOES) || INPUT_BY_ID.test(code)
// SillyTavern's send button clicked, the same way (a style of it is not).
const SEND_BY_ID = new RegExp(String.raw`${BY_ID('send_but')}${DOT}(?:click|dispatchEvent)\s*\(`)
const clicksSend = code => quotedThen(code, 'send_but', String.raw`${DOT}(?:click|trigger|dispatchEvent)\s*\(`) || SEND_BY_ID.test(code)
// A call by a name in brackets (TavernHelper['generate'](…)) read as the same call by its name.
const BRACKET_NAME = /\[\s*(['"`])([A-Za-z_$][\w$]*)\1\s*\]/g

// One of CicaTavern's groups by its name, taken out of it too (`const { presets, books = null } = window.CicaTavern`), or one of Tavern Helper's functions.
const TAKEN = String.raw`(?:[^{}]|\{[^{}]{0,200}\}){0,300}`
const librarySign = (group, helper) => new RegExp(String.raw`\bCicaTavern\s*(?:\?\.|\.)\s*${group}\b|\{${TAKEN}\b${group}\b${TAKEN}\}\s*=\s*(?:\(\s*)?(?:(?:window|globalThis|self|top|parent)\s*(?:\?\.|\.)\s*)*CicaTavern\b|${helper.source}`)
// SillyTavern's own way to its presets (web/compat.js presetManager); its manager of reasoning formats is the card's.
const ST_PRESETS = /\bgetPresetManager\s*(?:\?\.\s*)?\((?!\s*(['"`])reasoning\1)/

// Functions by name. Every one whose request is checked when it runs (shared/th-api.js frameNeed, sandboxNeed) is here
// under that ability (test/plugin-needs-scan.test.mjs runs them all and compares).
const SIGNS = {
  vars: /\b(getVariables|replaceVariables|insertOrAssignVariables|insertVariables|updateVariablesWith|deleteVariable|getAllVariables|Mvu\s*\.|chatMetadata|(?:set|get|add|inc|dec|flush)(?:global)?var)\b/,
  messages: /\bCicaTavern\s*(?:\?\.|\.)\s*chat\s*(?:\?\.|\.)\s*(?:addVersion|showVersion)\b|\bCicaTavern\s*(?:\?\.|\.)\s*memory\s*(?:\?\.|\.)\s*turns\b|\b(getChatMessages|setChatMessages?|deleteChatMessages|createChatMessages|rotateChatMessages|refreshOneMessage|formatAsDisplayedMessage|getLastMessageId)\b/,
  book: /\b((?:get|set|create|replace|update|delete)Lorebook\w*|(?:get|create|createOrReplace|replace|update|delete)Worldbook\w*|getCharWorldbookNames|rebind(?:Char|Chat)Worldbooks?|setChatLorebook|getOrCreateChat(?:Lorebook|Worldbook)|replaceTavernRegexes|updateTavernRegexesWith|getTavernRegexes|formatAsTavernRegexedString|loadWorldInfo|saveWorldInfo)\b/,
  preset: new RegExp(String.raw`\b(?:loadPreset|createPreset|createOrReplacePreset|replacePreset|updatePresetWith|setPreset|deletePreset|renamePreset)\b|${ST_PRESETS.source}`),
  // SillyTavern's events around the request (server/page-request.mjs), by their constants or their names.
  request: /\b(?:CHAT_COMPLETION_(?:PROMPT|SETTINGS)_READY|GENERATE_AFTER_DATA|chat_completion_(?:prompt|settings)_ready|generate_after_data)\b/,
  inject: /\bCicaTavern\s*(?:\?\.|\.)\s*chat\s*(?:\?\.|\.)\s*injections\b|\b(injectPrompts|uninjectPrompts|setExtensionPrompt|(?:un)?registerMacroLike)\b/,
  audio: /\bnew\s+Audio\b|<audio\b|\bAudioContext\b|\bCicaTavern\s*(?:\?\.|\.)\s*voice\s*(?:\?\.|\.)\s*(?:speak|stop)\b|\b(playAudio|pauseAudio|replaceAudioList|appendAudioList|setAudioSettings|getAudioList|getAudioSettings|getCurrentAudio|audioPlay|audioImport|audioSelect|audioEnable)\b/,
  buttons: /\b(replaceScriptButtons|appendInexistentScriptButtons|getScriptButtons|getButtonEvent|eventOnButton|updateScriptButtonsWith)\b/,
  // A 切磋 that is the story's sends a turn; 试招 does not.
  send: /\bCicaTavern\s*(?:\?\.|\.)\s*spar\b(?!\s*(?:\?\.)?\([^)]*\bpractice\s*:\s*true)|\bSillyTavern\s*\.\s*(sendMessage|generate)\b|\b(sendMessage|createChatMessages)\s*\([^)]*refresh/,
  prepare: /\bCicaTavern\s*(?:\?\.|\.)\s*sendPipeline\b/,
  model: /\bCicaTavern\s*(?:\?\.|\.)\s*model\b|\b(generate|generateRaw|generateText|SillyTavern\.generateQuietPrompt)\s*\(/,
  net: /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew\s+WebSocket\b|\bnew\s+EventSource\b|\$\s*\.\s*(ajax|get|post|getJSON)\s*\(|\baxios\b|\bsendBeacon\b/,
  // Code fetched and run; code loaded by address is loadsRemoteCode's (the usual libraries there do not count).
  remote: /\$\([^)]*\)\s*\.\s*load\s*\(\s*['"`]https?:|\beval\s*\(\s*(await\s+)?\(?\s*(await\s+)?fetch\b|\bnew\s+Function\s*\(\s*(await\s+)?\(?\s*(await\s+)?fetch\b/,
  // A plugin's panel and settings page are declared by the pages it brings (plugins.mjs scanPlugin); code that asks
  // for them counts too.
  panel: /\bCicaTavern\s*\.\s*panel\b/,
  settings: /\bCicaTavern\s*\.\s*settingsPage\b/,
  page: /\bCicaTavern\s*(?:\?\.|\.)\s*page\b/,
  plugins: /\bCicaTavern\s*(?:\?\.|\.)\s*plugins\b/,
  game: /\bCicaTavern\s*(?:\?\.|\.)\s*(?:simAct|switchHero|openSlab|spar)\b/,
  // What the app keeps of a story (plans/56): CicaTavern.context, .memory, .vn, and hearing the app read aloud.
  system: /\bCicaTavern\s*(?:\?\.|\.)\s*(?:context|memory|vn)\b|\bCicaTavern\s*(?:\?\.|\.)\s*chat\s*(?:\?\.|\.)\s*info\b|\bCicaTavern\s*(?:\?\.|\.)\s*voice\s*(?:\?\.|\.)\s*onSpeak\b/,
  history: /\bgetChatHistory(?:Brief|Detail)\b|\bCicaTavern\s*(?:\?\.|\.)\s*chat\s*(?:\?\.|\.)\s*messages\b/,
  memoryWrite: /\bCicaTavern\s*(?:\?\.|\.)\s*memory\s*(?:\?\.|\.)\s*(?:add|update|remove)\b/,
  // Writing the story archive (web/plugin-compaction.js): no function of Tavern Helper's does.
  compact: librarySign('compaction', /(?!)/),
  // The player's library (server/library-writes.mjs): CicaTavern's four groups (librarySign); of Tavern Helper's functions the writes, and
  // reading a persona or a card other than the chat's own; and SillyTavern's own ways to the same.
  presets: librarySign('presets', new RegExp(String.raw`\b(?:loadPreset|createPreset|createOrReplacePreset|replacePreset|updatePresetWith|setPreset|deletePreset|renamePreset|importRawPreset)\b|${ST_PRESETS.source}`)),
  personas: librarySign('personas', /\b(?:createPersona|createOrReplacePersona|replacePersona|updatePersonaWith|deletePersona)\b|\bgetPersona\s*\(\s*(?!\)|(['"`])(?:current|user)?\1)/),
  characters: librarySign('characters', /\b(?:createCharacter|createOrReplaceCharacter|replaceCharacter|updateCharacterWith|deleteCharacter|importRawCharacter|importRawChat)\b|\bgetCharacter\s*\(\s*(?!\)|(['"`])(?:current)?\1)|\bwriteExtensionField(?:Bulk)?\b/),
  books: librarySign('books', /\b(?:deleteWorldbook|deleteLorebook|rebindGlobalWorldbooks|rebindCharWorldbooks|setCurrentCharLorebooks|setLorebookSettings|importRawWorldbook|loadWorldInfo|saveWorldInfo)\b/),
}

// What a plugin reaches across cards and chats (web/plugin-library.js). Its overlay's presence declares overlay itself
// (scanPlugin); preferences and theme are included without navigation, app UI or edit access.
const OVERLAY_SIGNS = {
  navigationRead: /\bCicaTavern\s*(?:\?\.|\.)\s*navigation\s*(?:\?\.|\.)\s*(?:cards|chats|recent|current|avatar|onChange)\b/,
  navigationSwitch: /\bCicaTavern\s*(?:\?\.|\.)\s*navigation\s*(?:\?\.|\.)\s*(?:openChat|openCard)\b/,
  appUi: /\bCicaTavern\s*(?:\?\.|\.)\s*ui\s*(?:\?\.|\.)\s*(?:toast|dialog|open)\b/,
  libraryEdit: /\bCicaTavern\s*(?:\?\.|\.)\s*library\s*(?:\?\.|\.)\s*(?:updateCard|renameChat)\b/,
}

// A plugin's other pages and its scripts have the same since 4.0.0, but for the toast and the dialog, which need nothing
// there.
const REACH_SIGNS = { ...OVERLAY_SIGNS, appUi: /\bCicaTavern\s*(?:\?\.|\.)\s*ui\s*(?:\?\.|\.)\s*open\b/ }
// What an overlay has since 4.0.0 as the other pages have it.
const OVERLAY_NEWER = /\bCicaTavern\s*(?:\?\.|\.)\s*(?:plugins?|sheet|onSheet|sim|onSim|simAct|switchHero|openSlab|spar|events|panel|settingsPage|page|scriptWindow|context|memory|vn|voice|model|chat)\b/
// New in 4.0.0 under an ability older apps know (the rest are found by theirs): the app they need.
const NEWER_API = { model: /\bCicaTavern\s*(?:\?\.|\.)\s*model\b/, messages: /\bCicaTavern\s*(?:\?\.|\.)\s*chat\b/ }
// New ways to use the existing model ability. Indirect calls still need an explicit requires.app.
export function modelFeatures(pieces) {
  const features = new Set()
  for (const piece of pieces) {
    const code = String(piece.code).replace(BRACKET_NAME, '.$2')
    for (const found of code.matchAll(/\bCicaTavern\s*(?:\?\.|\.)\s*model\s*(?:\?\.|\.)\s*(budget\b|quota\b|generate\s*(?:\?\.)?\s*\()/g)) {
      if (!found[1].startsWith('generate')) features.add('model.' + found[1])
      else if (!features.has('model.generate.queue') && /(?:^|[,{])\s*['"]?queue['"]?\s*[:,}]/.test(callText(code, found.index + found[0].length))) features.add('model.generate.queue')
    }
  }
  return [...features]
}
export const usesCommands = pieces => pieces.some(piece => /\bCicaTavern\b/.test(piece.code) && registersCommands(String(piece.code).replace(/\b(?:addCommand\w*|registerSlashCommand)\b/g, '')))
const inOverlay = piece => piece.where === 'page' && piece.name === 'overlay'
/** The abilities a plugin's code uses in a way apps before 4.0.0 do not have: one of these outside its overlay, or its overlay asking what only the others could. */
export function reachesFurther(pieces) {
  const codes = Object.keys(REACH_SIGNS).filter(code => pieces.some(piece => !inOverlay(piece) && REACH_SIGNS[code].test(String(piece.code).replace(BRACKET_NAME, '.$2'))))
  for (const [code, sign] of Object.entries(NEWER_API)) if (pieces.some(piece => sign.test(String(piece.code).replace(BRACKET_NAME, '.$2')))) codes.push(code)
  return pieces.some(piece => inOverlay(piece) && OVERLAY_NEWER.test(String(piece.code).replace(BRACKET_NAME, '.$2'))) ? ['overlay', ...codes] : codes
}

// Code loaded by address (<script src>, import, $.getScript). The usual libraries and style sheets are not a card's own
// code (the list web/shared/frame-libraries.js keeps for IndexedDB, without MVU's: that is code a card runs).
const LOADED_CODE = /<script\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)|\bimport\s*\(\s*["'`]([^"'`]+)["'`]|\bimport\s*(?:[\w$*{}\s,]+?\s*from\s*)?["'`]([^"'`]+)["'`]|\$\.getScript\s*\(\s*["'`]([^"'`]+)/gi
// The MVU framework's published scripts (the variable system and its schema helper) are the app's own business: it
// has MVU built in (server/mvu.mjs, schema.mjs), so a card that names them runs no code of its own by that.
const PLAIN_LOAD = /jquery|lodash|underscore|\bvue\b|vue-router|tailwind|font-?awesome|bootstrap|gsap|animejs|anime\.min|chart\.?js|marked|katex|highlight|toastr|swiper|echarts|three\.|pixi|howler|\bzod\b|\byaml\b|MagicalAstrogy\/MagVarUpdate\/|StageDog\/tavern_resource\/dist\/util\/mvu_zod|\.css(?:[?#]|$)/i

/** Whether code loads code of a card's own from the web (official sources take none: plans/19 第七节 2). */
export function loadsRemoteCode(code) {
  if (SIGNS.remote.test(code) || pullsPage(String(code))) return true
  for (const found of String(code).matchAll(LOADED_CODE)) {
    const where = found[1] ?? found[2] ?? found[3] ?? found[4] ?? ''
    if (/^(https?:)?\/\//i.test(where) && !PLAIN_LOAD.test(where)) return true
  }
  return false
}

// Hosts the app itself loads libraries from for Tavern Helper interfaces (web/shared/frame-libraries.js): their
// addresses in code are the libraries, not a card going online.
const LIBRARY_HOSTS = new Set(['cdn.jsdelivr.net', 'fastly.jsdelivr.net', 'testingcf.jsdelivr.net', 'unpkg.com', 'cdnjs.cloudflare.com', 'cdn.tailwindcss.com', 'code.jquery.com', 'fonts.googleapis.com', 'fonts.gstatic.com',
  // XML namespaces (xmlns="http://www.w3.org/2000/svg"): names, never fetched.
  'www.w3.org'])

// The scan reads a file the way the app reads it to run it: the same readers as import (Tavern Helper scripts in all
// their shapes, schema.mjs), the same list of what the page puts in a frame (HTML_LIKE, shared with render.js), the same
// test for 卡片界面代码 as the server that serves it (isFrameUiEntry). What it cannot read is not "no code": the callers
// refuse a file whose card they cannot read.
//
// HTML_LIKE, and a few more tags, a fenced ```html block (render.js frames one by its language too), and what runs code
// in any HTML (an on…= handler, a javascript: address): errs towards counting.
// A fenced block in ```html or ```htm (render.js frames by the language), and a tag a regex puts together from what it
// captured or a macro gives (`<$1>`, `</{{…}}>`): its name is only known when it runs.
const HTML = new RegExp(`${HTML_LIKE.source}|<\\s*(script|style|iframe|html|head|body|div|table|section|details|button|svg|canvas|form|input|link|object|embed|!doctype)\\b|\`{3,}\\s*html?\\b|<\\s*\\/?\\s*[$\\{\\\\]|<[^>]*\\bon[a-z]{3,}\\s*=|javascript:`, 'i')

/** Whether text would be shown as a page of its own in a frame, where code runs. */
export const showsHtml = text => typeof text === 'string' && HTML.test(text)

// What a regex set or a preset may put in and still be no code (the player's choice, 2026-12-05: 美化 regex installs): a
// few tags and attributes for layout and colour, styles with no address in them, nothing that runs or fetches, nothing
// put together when it runs. Anything else, and it is code.
const STYLE_TAGS = new Set(['div', 'span', 'p', 'br', 'hr', 'b', 'i', 'u', 's', 'em', 'strong', 'small', 'big', 'sub', 'sup', 'mark', 'del', 'ins', 'code', 'pre', 'blockquote', 'q', 'cite', 'abbr',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'caption', 'colgroup', 'col',
  'details', 'summary', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'figure', 'figcaption', 'center', 'font', 'ruby', 'rt', 'rp', 'style'])
const STYLE_ATTRIBUTES = new Set(['class', 'style', 'id', 'title', 'open', 'align', 'valign', 'colspan', 'rowspan', 'color', 'size', 'face', 'width', 'height', 'lang', 'dir', 'role', 'aria-label', 'aria-hidden'])

// What a replacement fills in when it runs: a captured group ($1, $<name>, $&, $\` $'), the whole match ({{match}}), a
// macro ({{…}}).
const FILLED = /\$(?:\d|<[^>]*>|&|\x60|')|\{\{[^{}]*\}\}/
// One filled in right before a letter, / ! ? or > can finish a tag another regex began, or that the text it took
// had begun (a < it captured): the tag's name is then only known when it runs (第二次复核 R2).
const FILLED_BEFORE_TAG = /(?:\$(?:\d+|<[^>]*>|&|\x60|')|\{\{[^{}]*\}\})[A-Za-z\/!?>]/

/** Whether a replacement may put a tag together when it runs, with what it captured or what another regex left. */
export const assemblesTags = text => FILLED_BEFORE_TAG.test(String(text ?? ''))

/**
 * Whether HTML a regex puts in is styles only (STYLE_TAGS): shown, but nothing in it runs or reaches an address. Read
 * tag by tag, its attributes by their quotes, as the browser reads them (a > inside a quoted value does not end the
 * tag); a tag left open, a < that starts no tag of the list, a > outside a tag, anything filled in inside a tag or a
 * style sheet, or before what could end a tag: not styles only (第二次复核 R1, R2).
 */
export function stylesOnly(text) {
  const html = String(text ?? '')
  // Read for what it names once the browser has decoded it (entities in attributes, escapes in styles): no address and
  // nothing that reaches one, nothing that runs. Since 第三次复核 this is what the player and the reviewer are shown,
  // not what keeps code out: the page runs whatever regex from the workshop built with its scripts off (app.js
  // trustedFrames, render.js htmlFrame).
  const decoded = html.replace(/&#x([0-9a-f]+);?|&#(\d+);?/gi, (_, hex, dec) => String.fromCodePoint(Math.min(0x10ffff, parseInt(hex ?? dec, hex ? 16 : 10)) || 32))
    .replace(/\\([0-9a-f]{1,6})[ \t\n\f\r]?/gi, (_, hex) => String.fromCodePoint(Math.min(0x10ffff, parseInt(hex, 16)) || 32))
  if (/url\s*\(|@import|image-set|expression\s*\(|javascript:|vbscript:|data:|:\/\/|<!/i.test(decoded)) return false
  // Whitespace as HTML reads it (space, tab, line feed, form feed, carriage return): JS's \s takes more (U+00A0…),
  // which the browser reads as part of a name (第三次复核 N1).
  const space = ch => ch === ' ' || ch === '\t' || ch === '\n' || ch === '\f' || ch === '\r'
  let at = 0
  while (at < html.length) {
    const lt = html.indexOf('<', at)
    if (lt < 0) break
    const tag = /^<(\/?)([A-Za-z][A-Za-z0-9]*)/.exec(html.slice(lt))
    if (!tag || !STYLE_TAGS.has(tag[2].toLowerCase())) return false
    // Its attributes: names, = and a value quoted or not, up to the > that ends it.
    let i = lt + tag[0].length
    for (;;) {
      while (space(html[i])) i++
      if (i >= html.length) return false // left open
      if (html[i] === '>') break
      if (html[i] === '/' && html[i + 1] === '>') {
        i++
        break
      }
      const name = /^[^ \t\n\f\r"'<>\/=]+/.exec(html.slice(i))?.[0]
      if (!name || tag[1] || !STYLE_ATTRIBUTES.has(name.toLowerCase())) return false
      i += name.length
      while (space(html[i])) i++
      if (html[i] !== '=') continue
      i++
      while (space(html[i])) i++
      const quote = html[i] === '"' || html[i] === "'" ? html[i] : ''
      let close = i
      if (quote) close = html.indexOf(quote, i + 1)
      else while (close < html.length && !space(html[close]) && html[close] !== '>') close++
      if (quote && close < 0) return false
      // What a regex fills in may stand in a value now (a width:$1%): the page shows it with its scripts off.
      if (/[<>]/.test(quote ? html.slice(i + 1, close) : html.slice(i, close))) return false
      i = quote ? close + 1 : close
    }
    at = i + 1
    if (tag[2].toLowerCase() === 'style' && !tag[1]) {
      // A style sheet's own text runs to its </style> (a > in a selector is fine).
      const endAt = html.toLowerCase().indexOf('</style', at)
      if (endAt < 0 || html.slice(at, endAt).includes('<')) return false
      at = endAt
    }
  }
  return true
}

/**
 * A world book entry that is a card's 卡片界面代码 (server/http.mjs frameUiOf loads these into the card's frames): the
 * entry's title says @frame-ui. Its text runs as the card's code. The title as the import makes it (worldbook.mjs
 * normalizeEntry: `comment`, or `name` when there is none), so a file and the book kept from it say the same.
 */
export function isFrameUiEntry(entry) {
  const title = entry?.comment || entry?.name
  return typeof title === 'string' && /^@frame-ui\b/i.test(title.trim()) && typeof entry.content === 'string' && Boolean(entry.content.trim())
}

/** A world book's entries, as a card carries them (a list) or a world file does ({ uid: entry }). */
export const entriesOf = book => (Array.isArray(book?.entries) ? book.entries : book?.entries && typeof book.entries === 'object' ? Object.values(book.entries) : []).filter(entry => entry && typeof entry === 'object')

const PROMPT_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", colon: ':', tab: '\t', newline: '\n', equals: '=', sol: '/', nbsp: '\u00a0' }
const PROMPT_ESCAPE = /&(?:#(x[\da-f]+|\d+)|(newline|colon|equals|quot|apos|nbsp|amp|tab|sol|lt|gt));?|[\u3000\uff01-\uff5e]/gi
const PROMPT_SIGN = /<script\b|\bj[\t\r\n]*a[\t\r\n]*v[\t\r\n]*a[\t\r\n]*s[\t\r\n]*c[\t\r\n]*r[\t\r\n]*i[\t\r\n]*p[\t\r\n]*t[\t\r\n]*:|\bv[\t\r\n]*b[\t\r\n]*s[\t\r\n]*c[\t\r\n]*r[\t\r\n]*i[\t\r\n]*p[\t\r\n]*t[\t\r\n]*:|<([a-z][\w:-]*)(?=[\t\n\f\r />]|$)|(?:^|[\s<"'`/])on([a-z]+)\s*=/gi
const PROMPT_ATTR = /[\t\n\f\r /]*([^\t\n\f\r /<>"'=]+)(?:[\t\n\f\r ]*(=)[\t\n\f\r ]*)?/y
const PROMPT_VALUE = /"[^"]*(?:"|$)|'[^']*(?:'|$)|[^\t\n\f\r <>]*/y
const PROMPT_DATA_URL = /[\u0000-\u0020]*d[\t\r\n]*a[\t\r\n]*t[\t\r\n]*a[\t\r\n]*:/iy
const BARE_PROMPT_EVENTS = /^(?:abort|animation(?:cancel|end|iteration|start)|auxclick|beforeinput|blur|change|click|contextmenu|copy|cut|dblclick|drag(?:end|enter|leave|over|start)?|drop|error|focus(?:in|out)?|input|key(?:down|press|up)|load|message|mouse(?:down|enter|leave|move|out|over|up)|paste|pointer(?:cancel|down|enter|leave|move|out|over|up)|reset|resize|scroll|select|submit|toggle|touch(?:cancel|end|move|start)|transition(?:cancel|end|run|start)|unload|wheel)$/i

// Characters that show as nothing (zero-width, the soft hyphen, the byte-order mark): left out before reading (第十次复核 Y5).
const PROMPT_INVISIBLE = /[\u00ad\u180e\u200b-\u200f\u2060-\u2064\ufeff]/g

function decodePromptText(text) {
  // One layer of %XX too (%3Cscript), as an address would be read.
  const plain = text.replace(PROMPT_INVISIBLE, '').replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(Number.parseInt(hex, 16)))
  return plain.replace(PROMPT_ESCAPE, (whole, numeric, named) => {
    if (named) return PROMPT_ENTITIES[named.toLowerCase()]
    let code = whole.charCodeAt(0)
    if (numeric) {
      code = /^x/i.test(numeric) ? Number.parseInt(numeric.slice(1), 16) : Number.parseInt(numeric, 10)
      if (!code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return '\ufffd'
    }
    if (code === 0x3000) return ' '
    if (code >= 0xff01 && code <= 0xff5e) code -= 0xfee0
    return String.fromCodePoint(code)
  }).replace(PROMPT_INVISIBLE, '')
}

// What a preset sends the model besides its prompts (第十次复核 Y5): SillyTavern's names, and this app's (presets.mjs formats).
const PRESET_TEXT = { wi_format: 'wi', scenario_format: 'scenario', personality_format: 'personality', new_example_chat_prompt: 'exampleChat', new_chat_prompt: null, new_group_chat_prompt: null, continue_nudge_prompt: null, impersonation_prompt: null, group_nudge_prompt: null, assistant_prefill: null }

function hasPromptCode(text) {
  const decoded = decodePromptText(text)
  let parsedUntil = 0
  for (const { 0: marker, 1: tag, 2: event, index } of decoded.matchAll(PROMPT_SIGN)) {
    if (!tag && !event) return true
    if (index < parsedUntil) continue
    if (event) {
      if (BARE_PROMPT_EVENTS.test(event)) return true
      continue
    }
    const tagName = tag.toLowerCase()
    const urlAttr = tagName === 'object' ? 'data' : tagName === 'iframe' || tagName === 'embed' ? 'src' : ''
    parsedUntil = index + marker.length
    while (true) {
      PROMPT_ATTR.lastIndex = parsedUntil
      const attr = PROMPT_ATTR.exec(decoded)
      if (!attr) break
      parsedUntil = PROMPT_ATTR.lastIndex
      const name = attr[1].toLowerCase()
      if (tagName === 'iframe' && name === 'srcdoc') return true
      if (!attr[2]) continue
      if (/^on[a-z]+$/.test(name)) return true
      if (name === urlAttr) {
        const quote = decoded[parsedUntil]
        PROMPT_DATA_URL.lastIndex = parsedUntil + (quote === '"' || quote === "'" ? 1 : 0)
        if (PROMPT_DATA_URL.test(decoded)) return true
      }
      PROMPT_VALUE.lastIndex = parsedUntil
      PROMPT_VALUE.exec(decoded)
      parsedUntil = PROMPT_VALUE.lastIndex
    }
  }
  return false
}

const CARD_TEXT = {
  description: 'description', personality: 'personality', scenario: 'scenario', first_mes: 'firstMes',
  mes_example: 'mesExample', system_prompt: 'systemPrompt', post_history_instructions: 'postHistoryInstructions', creator_notes: 'creatorNotes',
}

export function scanPromptCode(type, raw) {
  const json = unwrapWorkspace(raw)
  const where = []
  let count = 0
  const inspect = (label, text) => {
    if (typeof text !== 'string' || !hasPromptCode(text)) return
    count++
    if (where.length < 20) where.push(label)
  }
  const inspectBook = (book, label) => entriesOf(book).forEach((entry, index) => inspect(`${label} #${index + 1}`, entry.content))
  const inspectGreetings = (list, label) => {
    if (Array.isArray(list)) list.forEach((text, index) => inspect(`${label} #${index + 1}`, text))
  }

  if (type === 'preset') {
    const preset = json?.format === PRESET_FORMAT ? json.preset : json
    if (Array.isArray(preset?.prompts)) preset.prompts.forEach((prompt, index) => inspect(`prompts #${index + 1}`, prompt?.content))
    for (const [field, own] of Object.entries(PRESET_TEXT)) inspect(field, preset?.[field] ?? (own ? preset?.formats?.[own] : undefined))
  } else if (type === 'worldbook') {
    inspectBook(json, 'entries')
  } else if (type === 'style') {
    // Each style the file holds, read the way 导入 reads it (SillyTavern's { sysprompt: … }, a list, { name, text }:
    // 第十次复核 Y5).
    stylesInFile(typeof json === 'string' ? json : JSON.stringify(json ?? null), 'style.json').forEach((style, index, all) => inspect(all.length > 1 ? `styles #${index + 1}` : 'content', style.text))
  } else if (type === 'card') {
    const own = json?.format === CARD_FORMAT
    const data = own ? json.card : json?.data ?? json
    for (const [field, ownField] of Object.entries(CARD_TEXT)) {
      inspect(field, data?.[own ? ownField : field] || (field === 'creator_notes' && !own ? data?.creatorcomment : ''))
    }
    inspect('depth_prompt', own ? data?.depthPrompt : data?.extensions?.depth_prompt?.prompt)
    inspectGreetings(own ? data?.alternateGreetings : data?.alternate_greetings, 'alternate_greetings')
    inspectGreetings(own ? data?.groupOnlyGreetings ?? data?.group_only_greetings : data?.group_only_greetings, 'group_only_greetings')
    inspectBook(own ? data?.book : data?.character_book, 'character_book.entries')
  }
  return count ? { count, where } : null
}

/** The 卡片界面代码 in a world book → pieces. */
export const codeOfBook = book => entriesOf(book).filter(isFrameUiEntry).map(entry => ({ where: 'frame-ui', name: String(entry.comment || entry.name).trim(), code: entry.content }))

/** The HTML regex scripts put in → pieces; switched off or not (the player switches one on with a click). */
export const codeOfRegex = list => (Array.isArray(list) ? list : [])
  // HTML the page frames, and any markup or tag a regex could put together with another (第二次复核 R2) that is not styles only.
  .filter(script => {
    if (!script || typeof script !== 'object') return false
    const text = String(script.replaceString ?? '')
    return showsHtml(text) || ((/[<>]/.test(text) || assemblesTags(text)) && !stylesOnly(text))
  })
  .map(script => ({ where: 'regex', name: String(script.scriptName ?? script.name ?? ''), code: String(script.replaceString) }))

/**
 * A card's code, each piece with where it is: [{ where: 'script' | 'opening' | 'regex' | 'frame-ui', name, code }].
 * Every Tavern Helper script, on or off (the player turns one on with a click); only HTML among openings and regex (a
 * plain text opening runs nothing); the 卡片界面代码 in its world book.
 */
export function codeOfCard(raw) {
  const data = raw?.data && typeof raw.data === 'object' ? raw.data : raw ?? {}
  const extensions = data.extensions && typeof data.extensions === 'object' ? data.extensions : {}
  // The card as 导入 keeps it (http.mjs readCardUpload: this app's own export, else normalizeCard, which also takes in
  // regex in other editors' shapes): read beside the file's own fields, the union counted. What the import cannot
  // read, it does not keep either.
  let kept = null
  try {
    kept = importOwnCard(raw)?.card ?? normalizeCard(raw)
  } catch {}
  const pieces = []
  for (const script of helperScriptsOf(extensions)) pieces.push({ where: 'script', name: String(script.name ?? ''), code: String(script.content ?? '') })
  const openings = [data.first_mes, ...(Array.isArray(data.alternate_greetings) ? data.alternate_greetings : []), kept?.firstMes, ...(Array.isArray(kept?.alternateGreetings) ? kept.alternateGreetings : [])]
  const seen = new Set()
  openings.filter(text => typeof text === 'string').forEach((text, i) => {
    if (!seen.has(text) && showsHtml(text)) pieces.push({ where: 'opening', name: String(i), code: text })
    seen.add(text)
  })
  pieces.push(...uniqueBy(codeOfRegex([...(Array.isArray(extensions.regex_scripts) ? extensions.regex_scripts : []), ...(Array.isArray(kept?.regexScripts) ? kept.regexScripts : [])])))
  pieces.push(...uniqueBy([...codeOfBook(data.character_book), ...codeOfBook(kept?.book)]))
  // Its own board for the 模拟经营 (web/sim-swap.js).
  const board = cleanBoard(extensions.cicatavern?.sim?.board)?.replace
  if (board) pieces.push({ where: 'board', name: board.title, code: board.html })
  return pieces
}

/** Pieces with the same code once (a file's own field and the import's copy of it). */
const uniqueBy = pieces => pieces.filter((piece, i) => pieces.findIndex(other => other.code === piece.code) === i)

/** The hosts a piece of code names in its web addresses (libraries left out), lowercased. */
export function hostsIn(code) {
  const hosts = new Set()
  for (const m of String(code).matchAll(/\b(?:https?|wss?):\/\/([a-z0-9.-]+\.[a-z]{2,}|\[[0-9a-f:]+\]|\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?/gi)) {
    const host = m[1].toLowerCase()
    if (!LIBRARY_HOSTS.has(host)) hosts.add(host)
  }
  return [...hosts].sort()
}

/**
 * What a card's code can do → { count, server, page, uses, hosts, remote, sha256 } (the shape of an item's `scripts`
 * without `why` and `read`), or null for a card that runs no code. `sha256` is over the code in order: the same
 * code, the same print.
 */
export function scanCard(raw) {
  return scanPieces(codeOfCard(raw), { card: true })
}

/** What pieces of code ([{ where, name, code }]) can do, as scanCard says of a card's; null for none. */
/** @param plugin - a plugin's pieces: only a plugin's code may have `transport`, `recall` and `background` (a card's or preset's same call is not one). */
export function scanPieces(pieces, { card = false, plugin = false } = {}) {
  if (!pieces.length) return null
  const all = pieces.map(piece => piece.code).join('\n')
  // Calls by a name in brackets read by the name; the STscript the code runs read for its commands.
  const plain = all.replace(BRACKET_NAME, '.$2')
  const overlay = plugin && pieces.find(piece => piece.where === 'page' && piece.name === 'overlay')
  const overlayCode = overlay ? overlay.code.replace(BRACKET_NAME, '.$2') : ''
  const reached = plugin ? reachesFurther(pieces) : []
  const slashTexts = scriptTexts(plain)
  const signed = code => code === 'remote' ? pieces.some(piece => loadsRemoteCode(piece.code))
    : OVERLAY_SIGNS[code] ? OVERLAY_SIGNS[code].test(overlayCode) || (plugin && reached.includes(code))
    : code === 'transport' ? pieces.some(piece => piece.where === 'script' && registersTransport(piece.code))
    : code === 'recall' ? pieces.some(piece => piece.where === 'script' && registersRecall(piece.code))
    : code === 'background' ? pieces.some(piece => piece.where === 'script' && registersBackground(piece.code))
    : Boolean(SIGNS[code]?.test(plain)) || Boolean(SLASH_SIGNS[code] && slashTexts.some(text => SLASH_SIGNS[code].test(text))) || (code === 'send' && clicksSend(plain))
  const writesInput = (writesInputBox(plain) || slashTexts.some(text => INPUT_SLASH.test(text))) && !signed('send')
  // An ability only a card's (or a plugin's) code has is not one of other code's, however it reads.
  const kind = card ? 'card' : plugin ? 'plugin' : 'preset'
  const uses = ABILITIES.filter(code => abilityFor(code, kind) && (signed(code) || (code === 'messages' && writesInput)))
  // Every host named counts as one it may connect to: the frame is let reach those (CSP), no others.
  const hosts = hostsIn(all)
  const scripts = pieces.filter(piece => piece.where === 'script')
  // Where each runs, as the app decides it (helper-scripts.mjs kindOf: kind 'hooks' runs on the server: it follows MVU's
  // events and leaves the page alone, and is no MVU, no schema and no loader). Listening to an event is not that: a
  // scoreboard listening to messages runs on the page (the plugin guide's finding); a registerMvuSchema or a short loader
  // does not run there either (the reviewer's 第 7 条, 2026-12-06).
  // A plugin's request hooks (kind 'transport'), what picks its memories (kind 'recall') and its background tasks (kind
  // 'background') run on the server too; a card's or preset's run nowhere.
  const server = scripts.filter(piece => scriptKind(piece.name, piece.code) === 'hooks' || (plugin && ['transport', 'recall', 'background'].includes(scriptKind(piece.name, piece.code)))).length
  return {
    count: pieces.length,
    server,
    page: pieces.length - server,
    uses,
    hosts,
    remote: uses.includes('remote'),
    sha256: createHash('sha256').update(pieces.map(piece => `${piece.where}:${piece.name}\n${piece.code}`).join('\n\u0000\n')).digest('hex'),
  }
}

/**
 * The listed `scripts` of an item and what the app found itself → the union: every ability and host either names.
 * The print is the app's own when it scanned the file.
 */
export function unionScripts(listed, found) {
  if (!listed && !found) return null
  const a = listed ?? {}
  const b = found ?? {}
  return {
    count: Math.max(a.count ?? 0, b.count ?? 0),
    server: b.server ?? a.server ?? 0,
    page: b.page ?? a.page ?? 0,
    uses: ABILITIES.filter(code => a.uses?.includes(code) || b.uses?.includes(code)),
    hosts: [...new Set([...(a.hosts ?? []), ...(b.hosts ?? [])])].sort(),
    remote: Boolean(a.remote || b.remote),
    sha256: b.sha256 || a.sha256 || '',
    why: a.why ?? {},
    read: a.read === true,
  }
}

export { LIBRARY_HOSTS }
