// What the code of an extension (.cicaext) does, looked for in its files (plans/90 第 4.1 节). The same for its author
// (the creator kit's check, the 发布 window) and the reviewer (scripts/workshop-review.mjs). It finds the places a person
// has to read; it never says that one is fine. What it takes for certain is one thing: code loaded from the web.
//
// Not scan.mjs: that one reads for the calls a card's or a plugin's frame has, and lets the usual libraries be loaded by
// their address, which is harmless in a frame. An extension runs in the app's own page, so a library has to be in the
// package like the rest of it.
//
// scanExtension({ manifest, files: [{ name, data }] }) → {
//   remote:    [{ file, line, text }]                    code loaded from the web, or fetched and run
//   dynamic:   [{ file, line, text, what }]              what: 'eval' | 'import' | 'script' | 'worker' | 'blob' | 'wasm'
//   uses:      { code: [{ file, line, text }] }          shared/extension-access.js codes, where each is used
//   hosts:     [{ host, file, line, link }]              every address written in it (link: only somewhere to go by a click)
//   built:     [{ file, line, text }]                    a request whose address is put together while it runs
//   guarded:   [{ file, line, text }]                    安全模式, 扩展 and 工坊 themselves
//   opaque:    [{ file, line, what, size }]              what: 'long-line' | 'string' | 'names'
//   libraries: [{ file, name, version, sha256 }]
//   carriers:  [{ file, what }]                          'svg' | 'html' | 'wasm' with code in it
//   lines, files                                         how much of it is the author's own code
// }
import { createHash } from 'node:crypto'
import { ACCESS } from '../../web/shared/extension-access.js'

const LONG_LINE = 1000
const LONG_STRING = 400
const LONG_EXPRESSION = 20_000
/** Of one kind of finding in one file, at most this many places. */
const MOST = 40

// ─── Reading JavaScript: comments out, strings known ────────────────

const REGEX_AFTER = /^(?:return|typeof|case|in|of|new|delete|void|throw|instanceof|yield|await|else|do)$/

/**
 * `src` read once → { code, text, strings }. Both are as long as `src`, line for line: `text` without its comments,
 * `code` without what is in its strings and regular expressions either. strings: [{ start, end, value, template }], a
 * template's pieces between its ${…} joined by \u0001.
 */
export function readScript(src) {
  const code = [...src.split('')]
  const text = [...code]
  const strings = []
  const blank = (list, from, to) => { for (let i = from; i < to; i++) if (list[i] !== '\n' && list[i] !== '\r') list[i] = ' ' }
  const cook = raw => raw.replace(/\\(?:u\{([\da-f]+)\}|u([\da-f]{4})|x([\da-f]{2})|(\r?\n)|([\s\S]))/gi, (all, a, b, c, line, one) => {
    if (line) return ''
    if (one) return { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' }[one] ?? one
    const point = parseInt(a ?? b ?? c, 16)
    return point <= 0x10ffff ? String.fromCodePoint(point) : ''
  })
  const n = src.length
  function template(start) {
    const kept = { start, end: n, value: '', template: true }
    strings.push(kept)
    let i = start + 1
    let from = i
    while (i < n) {
      if (src[i] === '\\') { i += 2; continue }
      if (src[i] === '`') break
      if (src[i] === '$' && src[i + 1] === '{') {
        kept.value += `${cook(src.slice(from, i))}\u0001`
        blank(code, from, i)
        i = scan(i + 2, true) + 1
        from = i
        continue
      }
      i++
    }
    kept.value += cook(src.slice(from, i))
    blank(code, from, Math.min(i, n))
    kept.end = Math.min(i + 1, n)
    return kept.end
  }
  /** From `i` to the end, or to the } that closes a ${. */
  function scan(i, inside = false) {
    let depth = 0
    // The last of the code before here that is no space, and the word it ends: whether a / starts a regular expression.
    let last = ''
    let word = ''
    while (i < n) {
      const c = src[i]
      if (c === '/' && src[i + 1] === '/') {
        let j = i
        while (j < n && src[j] !== '\n') j++
        blank(code, i, j)
        blank(text, i, j)
        i = j
        continue
      }
      if (c === '/' && src[i + 1] === '*') {
        const end = src.indexOf('*/', i + 2)
        const j = end < 0 ? n : end + 2
        blank(code, i, j)
        blank(text, i, j)
        i = j
        continue
      }
      if (c === '"' || c === "'") {
        let j = i + 1
        while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1
        strings.push({ start: i, end: Math.min(j + 1, n), value: cook(src.slice(i + 1, j)), template: false })
        blank(code, i + 1, Math.min(j, n))
        i = Math.min(j + 1, n)
        last = ')'
        continue
      }
      if (c === '`') {
        i = template(i)
        last = ')'
        continue
      }
      if (c === '/' && (/[\w$]/.test(last) ? REGEX_AFTER.test(word) : !/[)\]]/.test(last))) {
        let j = i + 1
        let set = false
        while (j < n && src[j] !== '\n' && (set || src[j] !== '/')) {
          if (src[j] === '\\') j++
          else if (src[j] === '[') set = true
          else if (src[j] === ']') set = false
          j++
        }
        blank(code, i + 1, Math.min(j, n))
        i = Math.min(j + 1, n)
        last = ')'
        continue
      }
      if (inside) {
        if (c === '{') depth++
        else if (c === '}' && depth-- === 0) return i
      }
      if (!/\s/.test(c)) {
        word = !/[\w$]/.test(c) ? '' : /[\w$]/.test(src[i - 1] ?? '') ? word + c : c
        last = c
      }
      i++
    }
    return n
  }
  scan(0)
  return { code: code.join(''), text: text.join(''), strings: strings.sort((a, b) => a.start - b.start) }
}

/** Where the bracket opened just before `from` closes. */
function closing(code, from) {
  let depth = 1
  for (let i = from; i < code.length; i++) {
    if ('([{'.includes(code[i])) depth++
    else if (')]}'.includes(code[i]) && --depth === 0) return i
  }
  return code.length
}
/** Where the expression that starts at `from` ends: a ; or a bracket that closes round it, or a line that nothing goes on from (`comma`: or a comma). */
function expressionEnd(code, from, comma = false) {
  let depth = 0
  const most = Math.min(code.length, from + LONG_EXPRESSION)
  for (let i = from; i < most; i++) {
    const c = code[i]
    if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) { if (depth-- === 0) return i }
    else if (depth === 0 && (c === ';' || (comma && c === ',') || (c === '\n' && !/^\s*[.?:+*/&|,)\]]/.test(code.slice(i + 1, i + 200)) && !/[=+*/&|,(?:.]\s*$/.test(code.slice(Math.max(from, i - 200), i))))) return i
  }
  return most
}

const REMOTE = /^\s*(?:(?:https?|wss?|ftp):)?\/\/[^/\s]/i
const isRemote = value => REMOTE.test(value)

// ─── What each interface of the app's is for ────────────────────────

// By path (after /api/) and method: the first that fits. The routes are server/http.mjs's and routes/'s.
const WRITE = /^(?:POST|PUT|PATCH|DELETE)$/
const API = [
  // Asks a model, a voice or a drawing: before the ones by their folder.
  [/(?:^|\/)(?:draw|draft|draft-chat|suggest|image|image-prompt|eyes|portrait|frame-generate|page-request|condense|tidy|compact|guide|assistant|retry|run|ask|interview|brick|extract|skin|fix-update|fill-update|rewrite-choices|say|write|plan|revise|rewrite|ideas|digest|moods|voice|summary)$/, WRITE, 'model'],
  [/^(?:tts|vn\/expressions|media\/(?:transcribe|draws-from-picture|voices\/preview))$/, WRITE, 'model'],
  [/^providers\/export/, /./, 'keys'],
  [/^providers(?:\/|$)/, WRITE, 'keys'],
  [/^providers(?:\/|$)/, /./, 'settings'],
  [/^chatgpt(?:\/|$)/, WRITE, 'keys'],
  [/^workshop\/key(?:\/|$)/, /./, 'keys'],
  [/^(?:backup|sync)(?:\/|$)/, /./, 'data'],
  [/^(?:settings|plugins|extensions|workshop|network|access|appearance|global-scripts|media\/settings|media\/workflow|blockwords|theme-link|themes|palettes|looks|auth|update)(?:\/|$)/, WRITE, 'settings'],
  [/^(?:chats|cards|worldbooks|presets|personas|persona|styles|regex|prompts|gallery|trash|changes|library-writes|novel|novel-vn|plot-drafts|card-bundles|frame-storage|forge|talk)(?:\/|$)/, WRITE, 'edit'],
  [/^(?:chats|cards|library-reads|personas|persona|gallery|novel|novel-vn|forge|trash|changes|plot-drafts)(?:\/|$)/, /./, 'chats'],
]
const TURN = /^chats\/[^/]+\/(?:turn|regenerate|continue)$/
// The app's server asked to fetch an address of the extension's choosing.
const RELAY = /^frame-fetch$/
const GUARDED_API = /^(?:extensions|workshop)(?:\/|$)/

const LOOK = /\b(?:onRender|settingsPage)\s*\(|\bui\s*(?:\?\.|\.)\s*style\s*\(|\bdocument\s*\.\s*(?:body|head|documentElement|querySelector(?:All)?|getElementById|getElementsBy\w+|adoptedStyleSheets|styleSheets)\b|\bMutationObserver\b|\bcustomElements\s*\.\s*define\b/g
const CHATS = /(?:\.|\bctx\s*\?\.)\s*(?:chat|card)\s*\(\s*\)/g
const SEND = /\bbeforeSend\s*\(/g
const REQUEST = /(?<![\w$.])(?:window\s*\.\s*|globalThis\s*\.\s*|self\s*\.\s*)?fetch\s*\(|\bnew\s+(?:WebSocket|EventSource|WebSocketStream|WebTransport)\s*\(|\.\s*sendBeacon\s*\(|\$\s*\.\s*(?:ajax|get|post|getJSON)\s*\(|\baxios(?:\s*\.\s*\w+)?\s*\(/g
const XHR = /\.\s*open\s*\(/g
// What the page, the workshop and the start without extensions are told apart by: nothing of an extension's business.
const GUARDED = /extensions-rescue|extensions-bar|extension-dialog|extensions-dialog|cicatavern\.extensions\.|boot-recovery|\bextensions-window\.js|\/extensions\.js|\/workshop[\w-]*\.js|\bws-(?:warning|malicious|installed)\b/

// ─── Libraries ──────────────────────────────────────────────────────

const VERSION = String.raw`v?\.?(\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?)`
const BANNER = new RegExp(String.raw`^[\s*!@]*(?:@license\s+|@preserve\s+)?([A-Za-z][\w.$/@ -]{0,40}?)(?:\s*[-–:,(]?\s*(?:version|ver\.?|release)?\s*)${VERSION}\b`, 'im')
/** A library brought along → { name, version }, or null for the author's own code. By its first comment, else by its file's name. */
function libraryOf(name, src, main) {
  const base = name.split('/').at(-1)
  const plain = base.replace(/\.(?:m|c)?js$/i, '')
  const longest = Math.max(0, ...src.slice(0, 200_000).split('\n').map(line => line.length))
  const minified = /[.-]min$/i.test(plain) || longest > 3000
  const inLibrary = /(?:^|\/)(?:libs?|vendors?|third[-_]?party|node_modules)\//i.test(name)
  const head = /^\s*(?:(?:["']use strict["'];?|;)\s*)*(\/\*[\s\S]{0,2000}?\*\/|(?:\/\/[^\n]*\n\s*){1,6})/.exec(src)?.[1] ?? ''
  const said = BANNER.exec(head.replace(/^\/\*+|\*+\/$|^\s*\/\//gm, ''))
  const named = /^(.+?)[-@.]v?(\d+\.\d+\.\d+(?:-[\w.]+)?)(?:[.-](?:min|umd|esm|module|global|prod|production|bundle|cjs|iife))*$/i.exec(plain)
  const license = /@license|@preserve|\bLicen[sc]ed? under\b|\bMIT Licen[sc]e\b|SPDX-License-Identifier/i.test(head)
  if (main ? !minified : !(minified || inLibrary || named || (said && (license || /^\/\*!/.test(head.trim()))))) return null
  return { name: (said?.[1] ?? named?.[1] ?? plain.replace(/[.-](?:min|umd|esm|module|global|prod|production|bundle|cjs|iife)/gi, '')).trim(), version: said?.[2] ?? named?.[2] ?? '', minified: minified || inLibrary }
}

// ─── The scan ───────────────────────────────────────────────────────

const shown = line => line.trim().replace(/\s+/g, ' ').slice(0, 160)

export function scanExtension({ manifest = {}, files }) {
  const out = { remote: [], dynamic: [], uses: Object.fromEntries(ACCESS.map(code => [code, []])), hosts: [], built: [], guarded: [], opaque: [], libraries: [], carriers: [], lines: 0, files: 0 }

  /** One file's places, each line of it once for each kind. */
  function placer(file, src) {
    const starts = [0]
    for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) starts.push(i + 1)
    const lineAt = at => {
      let low = 0
      let high = starts.length - 1
      while (low < high) {
        const mid = (low + high + 1) >> 1
        if (starts[mid] <= at) low = mid
        else high = mid - 1
      }
      return low + 1
    }
    const seen = new Set()
    const counted = new Map()
    return {
      lineAt,
      put(list, key, at, more = {}) {
        const line = lineAt(at)
        const once = `${key}\n${line}\n${JSON.stringify(more)}`
        if (seen.has(once) || (counted.get(key) ?? 0) >= MOST) return
        seen.add(once)
        counted.set(key, (counted.get(key) ?? 0) + 1)
        // A minified file is one line: what is round the place, not its beginning.
        const [from, to] = [starts[line - 1], starts[line] ?? src.length]
        list.push({ file, line, text: shown(to - from > 400 ? src.slice(Math.max(from, at - 40), Math.min(to, at + 120)) : src.slice(from, to)), ...more })
      },
    }
  }

  /** The addresses in a piece of text. `whole`: the text is an address or has it where one is used, not in a sentence. */
  function addresses(value, at, put, link = false) {
    for (const found of value.matchAll(/(?<![\w])(?:(https?|wss?):)?\/\/((?:[a-z0-9_-]+\.)+[a-z][a-z0-9-]*|localhost|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d{1,5})?(?![\w@])/gi)) {
      // With no scheme only where the whole text starts with it (a // in a sentence is none).
      if (!found[1] && value.slice(0, found.index).trim() && !/(?:src|href|url)\s*[=(]\s*["']?$/i.test(value.slice(0, found.index))) continue
      const host = `${found[2]}${found[3] ?? ''}`.toLowerCase()
      // The names XML gives its kinds of element: nothing is fetched from there.
      if (/^www\.w3\.org$/.test(host)) continue
      const before = value.slice(0, found.index)
      const used = !before.trim() || /(?:\bsrc|\bposter|\bsrcset|\bdata|\baction)\s*=\s*["']?\s*$|url\(\s*["']?\s*$|@import\s+["']?\s*$|<link\b[^>]*\bhref\s*=\s*["']?\s*$|,\s*$/i.test(before)
      put(host, at, link || !used)
    }
  }

  /** `library`: someone else's, as published: compared with that, so what it uses of the page is not listed. */
  function script(name, src, place, library = false) {
    const { code, text, strings } = readScript(src)
    const { put } = place
    const byStart = new Map(strings.map(one => [one.start, one]))
    const host = (value, at, link) => put(out.hosts, `host:${value}:${link}`, at, { host: value, link })
    // Names given a plain text once, to read an address through.
    const known = new Map()
    for (const found of code.matchAll(/\b(?:const|let|var)\s+([\w$]+)\s*=\s*(?=["'`])/g)) {
      const one = byStart.get(found.index + found[0].length)
      if (one && !known.has(found[1])) known.set(found[1], one.value)
    }
    /** What an argument or a value at `from` starts with: a text (its ${…} as \u0001), or null when it cannot be told. */
    const startOf = from => {
      let at = from
      while (/[\s(]/.test(code[at] ?? '')) at++
      const one = byStart.get(at)
      if (one) {
        const first = /^\u0001/.test(one.value) ? /^`\$\{\s*([\w$]+)\s*\}/.exec(text.slice(at)) : null
        return first && known.has(first[1]) ? known.get(first[1]) + one.value.slice(1) : one.value
      }
      // The package's own file, by its address.
      if (/^(?:new\s+URL\s*\(|import\s*\.\s*meta\b)/.test(code.slice(at))) {
        const inner = /^new\s+URL\s*\(/.exec(code.slice(at))
        return inner ? startOf(at + inner[0].length) : './'
      }
      const name = /^([\w$]+)\s*(?=[,)+;\n]|$)/.exec(code.slice(at, at + 200))
      return name && known.has(name[1]) ? known.get(name[1]) : null
    }
    /** Something that loads code: from the web, from the package, or not to be told. */
    const loads = (from, at, what) => {
      const value = startOf(from)
      if (value === null || /^\s*(?:data|blob):/i.test(value) || /^\u0001/.test(value)) put(out.dynamic, what, at, { what })
      else if (isRemote(value)) put(out.remote, 'remote', at)
    }

    // ── loaded by address
    for (const found of code.matchAll(/(?<![\w$.])(?:import|export)\b(?:[\w$*{}\s,]*?\bfrom)?\s*(?=["'])/g)) {
      const value = byStart.get(found.index + found[0].length)?.value ?? ''
      if (isRemote(value)) put(out.remote, 'remote', found.index)
      else if (/^\s*(?:data|blob):/i.test(value)) put(out.dynamic, 'import', found.index, { what: 'import' })
    }
    for (const found of code.matchAll(/(?<![\w$.])import\s*\(|\bimportScripts\s*\(|\$\s*\.\s*getScript\s*\(/g)) loads(found.index + found[0].length, found.index, 'import')
    for (const found of code.matchAll(/\bnew\s+(?:Shared)?Worker\s*\(|\bserviceWorker\s*\.\s*register\s*\(|\bWorklet\s*\.\s*addModule\s*\(|\baddModule\s*\(/g)) loads(found.index + found[0].length, found.index, 'worker')
    // A <script> made in code: its src, wherever that is set by the name it was given.
    const scripts = new Set()
    for (const found of code.matchAll(/(?:\b(?:const|let|var)\s+)?(?:([\w$]+)\s*=\s*)?(?:[\w$.]+\s*\(\s*)?(?:[\w$]+\s*\.\s*)*(?<![\w$])(?:createElement|el|h)\s*\(\s*(?=["'`])/g)) {
      const one = byStart.get(found.index + found[0].length)
      if (one?.value.trim().toLowerCase() !== 'script') continue
      if (found[1]) scripts.add(found[1])
      let loaded = false
      const end = expressionEnd(code, found.index)
      for (const src of code.slice(one.end, end).matchAll(/\bsrc\s*:\s*/g)) {
        loaded = true
        loads(one.end + src.index + src[0].length, one.end + src.index, 'script')
      }
      if (!loaded) put(out.dynamic, 'script', found.index, { what: 'script' })
    }
    for (const id of scripts) {
      const safe = id.replace(/\$/g, '\\$')
      for (const found of code.matchAll(new RegExp(String.raw`(?<![\w$.])${safe}\s*\.\s*src\s*=(?!=)\s*`, 'g'))) loads(found.index + found[0].length, found.index, 'script')
      for (const found of code.matchAll(new RegExp(String.raw`(?<![\w$.])${safe}\s*\.\s*setAttribute\s*\(\s*(?=["'])`, 'g'))) {
        const attribute = byStart.get(found.index + found[0].length)
        if (attribute?.value.toLowerCase() === 'src') loads(attribute.end + (/^\s*,/.exec(code.slice(attribute.end))?.[0].length ?? 0), found.index, 'script')
      }
    }

    // ── what came from the web, by the names it is given
    const fetched = new Set()
    const FROM_WEB = /(?<![\w$])fetch\s*\(|\bresponseText\b|\.\s*(?:getJSON|sendBeacon)\s*\(|\$\s*\.\s*(?:get|post|ajax)\s*\(/
    const has = (piece, names) => [...names].some(name => new RegExp(String.raw`(?<![\w$.])${name.replace(/\$/g, '\\$')}(?![\w$])`).test(piece))
    /** An address of the app's own or of the package: what comes from there is no code from the web. */
    const ownAddress = value => value !== null && !isRemote(value) && !/^\s*\u0001/.test(value)
    const fromWeb = piece => {
      const found = FROM_WEB.exec(code.slice(piece.from, piece.to))
      if (!found) return false
      return !(found[0].startsWith('fetch') && ownAddress(startOf(piece.from + found.index + found[0].length)))
    }
    const given = [...code.matchAll(/(?<![\w$.=!<>])(?:(?:const|let|var)\s+)?([\w$]+|\{[^{}=]{0,200}\}|\[[^[\]=]{0,200}\])\s*=(?![=>])\s*/g)]
    // (Not in a library: its names are one letter each, and mean another thing in every function.)
    for (let round = 0; round < (library ? 0 : 4); round++) {
      const before = fetched.size
      for (const one of given) {
        const from = one.index + one[0].length
        const piece = { from, to: expressionEnd(code, from, true) }
        if (fromWeb(piece) || (fetched.size && has(code.slice(piece.from, piece.to), fetched))) for (const name of one[1].match(/[\w$]+/g) ?? []) fetched.add(name)
      }
      if (fetched.size === before) break
    }
    // fetch(…).then(text => eval(text)): the names its functions give what comes.
    const chains = library ? [] : [...code.matchAll(/(?<![\w$])fetch\s*\(/g)].map(found => ({ from: found.index, to: expressionEnd(code, found.index) })).filter(fromWeb).map(piece => {
      const names = new Set(fetched)
      for (const found of code.slice(piece.from, piece.to).matchAll(/(?:\(\s*([\w$]+)[^()]*\)|([\w$]+))\s*=>|\bfunction\b[^(]*\(\s*([\w$]+)/g)) names.add(found[1] ?? found[2] ?? found[3])
      return { ...piece, names }
    })
    const runsFetched = (from, to, at) => {
      const piece = code.slice(from, to)
      const chain = chains.find(one => at >= one.from && at < one.to)
      return fromWeb({ from, to }) || has(piece, chain?.names ?? fetched) || (chain && /^\s*$/.test(piece))
    }

    // ── text run as code
    const RUNS = /(?<![\w$.])(?:(?:window|globalThis|self)\s*(?:\.|\?\.)\s*)?eval\s*(?:\?\.\s*)?\(|\(\s*0\s*,\s*eval\s*\)\s*\(|(?<![\w$.])(?:new\s+)?(?:(?:window|globalThis|self)\s*\.\s*)?(?:Async|Generator)?Function\s*\(|\.\s*constructor\s*\(\s*(?=["'`])|\bdocument\s*\.\s*write(?:ln)?\s*\(/g
    for (const found of code.matchAll(RUNS)) {
      const from = found.index + found[0].length
      const isWrite = /write/.test(found[0])
      if (runsFetched(from, closing(code, from), found.index)) put(out.remote, 'remote', found.index)
      else if (!isWrite) put(out.dynamic, 'eval', found.index, { what: 'eval' })
    }
    // .then(eval), and an eval kept under another name.
    for (const found of code.matchAll(/(?<![\w$.])eval\b(?!\s*(?:\?\.\s*)?\()/g)) {
      const inChain = chains.some(one => found.index >= one.from && found.index < one.to)
      put(inChain ? out.remote : out.dynamic, inChain ? 'remote' : 'eval', found.index, inChain ? {} : { what: 'eval' })
    }
    for (const found of code.matchAll(/(?<![\w$])set(?:Timeout|Interval)\s*\(\s*(?=["'`])/g)) put(out.dynamic, 'eval', found.index, { what: 'eval' })
    for (const found of code.matchAll(/\bnew\s+Blob\s*\(/g)) {
      const from = found.index + found[0].length
      const to = closing(code, from)
      if (!strings.some(one => one.start >= from && one.end <= to && /javascript|ecmascript|text\/html|image\/svg/i.test(one.value))) continue
      if (runsFetched(from, to, found.index)) put(out.remote, 'remote', found.index)
      else put(out.dynamic, 'blob', found.index, { what: 'blob' })
    }
    for (const found of code.matchAll(/\bWebAssembly\s*\.\s*(?:instantiate|compile)(?:Streaming)?\s*\(/g)) {
      const from = found.index + found[0].length
      const inner = /^\s*(?:await\s+)?fetch\s*\(/.exec(code.slice(from))
      const value = inner ? startOf(from + inner[0].length) : ''
      if ((inner && value !== null && isRemote(value)) || (!inner && runsFetched(from, closing(code, from), found.index))) put(out.remote, 'remote', found.index)
      else put(out.dynamic, 'wasm', found.index, { what: 'wasm' })
    }
    // <script src="https://…"> and import maps in a text put into the page.
    for (const one of strings) {
      if (/<script\b[^>]*\bsrc\s*=\s*["']?\s*(?:https?:)?\/\//i.test(one.value)) put(out.remote, 'remote', one.start)
      else if (/<script\b|\bimportmap\b|\bjavascript:/i.test(one.value)) put(out.dynamic, 'script', one.start, { what: 'script' })
    }

    // ── what it uses
    const uses = (use, at) => { if (!library) put(out.uses[use], use, at) }
    for (const found of code.matchAll(LOOK)) uses('look', found.index)
    for (const found of code.matchAll(CHATS)) uses('chats', found.index)
    for (const found of code.matchAll(/\bsendPipeline\b/g)) {
      uses('send', found.index)
      uses('chats', found.index)
    }
    for (const found of code.matchAll(/\bmodel\s*(?:\?\.|\.)\s*generate\s*\(/g)) uses('model', found.index)
    for (const found of code.matchAll(SEND)) uses('send', found.index)
    for (const one of strings) {
      const route = /^\s*(?:\u0001)?\/api\/([^?#\s]*)/.exec(one.value)?.[1]
      if (route !== undefined) {
        const path = route.replace(/\u0001/g, 'x').replace(/\/+$/, '')
        // The method said in the same call, after the address.
        const rest = expressionEnd(code, one.end)
        const method = strings.find(other => other.start >= one.end && other.end <= rest && /\bmethod\s*:\s*$/.test(code.slice(Math.max(one.end, other.start - 40), other.start)))?.value.toUpperCase()
          ?? (/\bmethod\s*[:,}]/.test(code.slice(one.end, rest)) ? 'POST' : 'GET')
        const use = WRITE.test(method) && TURN.test(path) ? 'send' : API.find(([where, how]) => where.test(path) && how.test(method))?.[2]
        if (use) uses(use, one.start)
        if (use === 'send') uses('model', one.start)
        if (RELAY.test(path)) {
          uses('net', one.start)
          put(out.built, 'built', one.start)
        }
        if (GUARDED_API.test(path)) put(out.guarded, 'guarded', one.start)
      } else if (GUARDED.test(one.value)) put(out.guarded, 'guarded', one.start)
      if (/#send\b/.test(one.value) && /^\s*\)[\s\S]{0,40}?\.\s*(?:click|dispatchEvent|requestSubmit|submit)\s*\(/.test(code.slice(one.end, one.end + 120))) uses('send', one.start)
      else if (one.value.trim() === 'send' && /getElementById\s*\(\s*$/.test(code.slice(Math.max(0, one.start - 30), one.start)) && /^\s*\)[\s\S]{0,40}?\.\s*(?:click|dispatchEvent)\s*\(/.test(code.slice(one.end, one.end + 120))) uses('send', one.start)
      const around = text.slice(Math.max(0, one.start - 60), one.start)
      const link = /\bhref\s*[:=]\s*$|\bwindow\s*\.\s*open\s*\(\s*$|(?<![\w$.])open\s*\(\s*$|['"]href['"]\s*,\s*$/.test(around)
      addresses(one.value, one.start, host, link)
    }
    for (const request of library ? [] : [REQUEST, XHR]) for (const found of code.matchAll(request)) {
      const from = found.index + found[0].length
      // xhr.open('GET', address): the method first. Any other .open( is no request.
      const first = request === XHR ? byStart.get(from + (/^\s*/.exec(code.slice(from))[0].length)) : null
      if (request === XHR && !/^(?:GET|POST|PUT|PATCH|DELETE|HEAD)$/i.test(first?.value ?? '')) continue
      const value = startOf(first ? first.end + (/^\s*,/.exec(code.slice(first.end))?.[0].length ?? 0) : from)
      // An address with a host in it up to its first / is told by its host; the rest is put together as it runs.
      if (value === null || /^\s*\u0001/.test(value) || (isRemote(value) && /^\s*(?:\w+:)?\/\/[^/?#]*\u0001/.test(value))) put(out.built, 'built', found.index)
    }

    // ── not to be read
    for (const one of strings) {
      const value = one.value
      if (value.length < LONG_STRING || /^\s*data:(?:image|audio|font|video)\//i.test(value)) continue
      const dense = value.replace(/\s/g, '')
      if (/^[A-Za-z0-9+/=_-]+$/.test(dense) || /^(?:0x)?[\da-f,x\s]+$/i.test(value) || (dense.match(/[^\x20-\x7e\u3000-\u9fff\uff00-\uffef]/g)?.length ?? 0) > dense.length / 3) put(out.opaque, 'string', one.start, { what: 'string', size: value.length })
    }
    const odd = code.match(/\b_0x[\da-f]{3,}\b/gi)?.length ?? 0
    const escapes = strings.reduce((sum, one) => sum + (text.slice(one.start, one.end).match(/\\x[\da-f]{2}|\\u00[2-7][\da-f]/gi)?.length ?? 0), 0)
    const codes = /String\s*\.\s*fromCharCode\s*\((?:\s*(?:0x[\da-f]+|\d+)\s*,){8,}/i.exec(code)
    if (odd >= 5 || escapes >= 40 || codes) put(out.opaque, 'names', codes?.index ?? Math.max(0, code.search(/\b_0x/i)), { what: 'names', size: odd || escapes })
  }

  for (const { name, data } of [...files].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    const kind = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''
    if (kind === 'wasm') {
      out.carriers.push({ file: name, what: 'wasm' })
      continue
    }
    if (!['js', 'mjs', 'cjs', 'css', 'html', 'htm', 'svg', 'xhtml', 'xml'].includes(kind)) continue
    const src = Buffer.from(data).toString('utf8').replace(/^\uFEFF/, '')
    const place = placer(name, src)
    const host = (value, at, link) => place.put(out.hosts, `host:${value}:${link}`, at, { host: value, link })
    if (/^[mc]?js$/.test(kind)) {
      const found = libraryOf(name, src, name === manifest.main)
      const { minified = false, ...library } = found ?? {}
      if (found) out.libraries.push({ file: name, ...library, sha256: createHash('sha256').update(data).digest('hex') })
      else {
        out.files++
        out.lines += src.split('\n').filter(line => line.trim()).length
        for (const line of src.matchAll(new RegExp(`^.{${LONG_LINE},}$`, 'gm'))) place.put(out.opaque, 'long-line', line.index, { what: 'long-line', size: line[0].length })
      }
      script(name, src, place, minified)
      continue
    }
    if (kind === 'css') {
      const plain = src.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' '))
      for (const found of plain.matchAll(/(?:url\(\s*["']?|@import\s+["'])\s*((?:https?:)?\/\/[^"')\s]+)/gi)) addresses(found[1], found.index, host)
      continue
    }
    // SVG and HTML: their scripts are read as scripts, in their place.
    const plain = src.replace(/<!--[\s\S]*?-->/g, comment => comment.replace(/[^\n]/g, ' '))
    if (/<script\b|\son[a-z]+\s*=|javascript:|<foreignObject\b/i.test(plain)) out.carriers.push({ file: name, what: kind === 'svg' ? 'svg' : 'html' })
    for (const found of plain.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)) {
      if (/\b(?:src|(?:xlink:)?href)\s*=\s*["']?\s*(?:https?:)?\/\//i.test(found[1])) place.put(out.remote, 'remote', found.index)
      if (!found[2].trim()) continue
      const at = found.index + found[0].indexOf('>') + 1
      // As long as the file, so its lines are the file's.
      script(name, plain.slice(0, at).replace(/[^\n]/g, ' ') + found[2], place)
    }
    addresses(plain.replace(/\bxmlns(?::\w+)?\s*=\s*(["']).*?\1/g, all => all.replace(/[^\n]/g, ' ')), 0, (value, _at, link) => host(value, Math.max(0, plain.toLowerCase().indexOf(value)), link))
  }
  if (manifest.style) out.uses.look.unshift({ file: manifest.style, line: 1, text: '' })
  return out
}
