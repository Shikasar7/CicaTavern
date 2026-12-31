// @ts-check
// Which of the libraries Tavern Helper preloads a frame's code seems to use (web/compat.js LIBRARIES has their tags).
// Shared so the server can say it of a card's 卡片界面代码 (@frame-ui), which the page never sees before the frame
// loads it (server/http.mjs frameUiOf).

export const LIBRARY_TESTS = {
  jquery: /\$\(|\$\.|jQuery/,
  'jquery-ui': /\.(draggable|sortable|resizable|droppable|selectable)\(/,
  lodash: /\b_\.[a-zA-Z]+\(/,
  // `Vue` alone too: a script bundled with Tavern Helper's template takes it as a global (`module.exports = Vue`).
  vue: /\bVue\b/,
  'vue-router': /\bVueRouter\b/,
  zod: /\bz\.[a-zA-Z]+\(/,
  yaml: /\bYAML\b/,
  fontawesome: /class=["'][^"']*\bfa[srbl]?\s+fa-|\bfa-solid\b|\bfa-regular\b/,
  tailwind: /class=["'][^"']*\b(?:flex|grid|p[xy]?-\d|m[xy]?-\d|bg-[a-z]+-\d{2,3}|text-(?:xs|sm|lg|[2-9]?xl)|rounded(?:-[a-z]+)?|gap-\d|w-full|items-center)\b/,
}

// A page's code isn't present when the frame starts. Its URL may be assembled
// from a versioned root and a relative entry, or just be a variable. Use the
// same defaults for message HTML and separately stored @frame-ui code.
const PAGE_LIBS = new Set(['jquery', 'lodash', 'vue', 'vue-router', 'zod', 'yaml'])
const JQUERY_PAGE = /(?:\$|\bjQuery)\s*\([^()]{0,256}\)\s*\.load\s*\(\s*(?!function\b)[\w$"'\x60]/
const DIRECT_LOAD = /\.load\s*\(\s*["'\x60](https?:\/\/[^"'\x60\s]+)/gi
const MEDIA = /\.(?:png|jpe?g|webp|gif|mp3|ogg|wav|mp4)(?:[?#]|$)/i
const PAGE_FILE = /\.html?(?=[?#"'\x60])/i
const REQUEST = /\bfetch\s*\(|(?:\$|\bjQuery)\s*\.\s*(?:get|ajax)\s*\(/
const READ_TEXT = /\.text\s*\(\s*\)/
const INSERT_HTML = /\.(?:innerHTML\s*=(?!=)|insertAdjacentHTML\s*\(|html\s*\()|\bdocument\.write\s*\(/

export function pullsPage(code) {
  if (JQUERY_PAGE.test(code)) return true
  // An audio/image loader can also have .load(url). Don't treat a media URL as executable code.
  for (const [, url] of code.matchAll(DIRECT_LOAD)) if (!MEDIA.test(url)) return true
  if (!REQUEST.test(code)) return /\.load\s*\(\s*[^)\s]/.test(code) && PAGE_FILE.test(code)
  return PAGE_FILE.test(code) || (READ_TEXT.test(code) && INSERT_HTML.test(code))
}

export function librariesUsed(text) {
  const code = String(text ?? '')
  const remote = pullsPage(code)
  return Object.keys(LIBRARY_TESTS).filter(name => (remote && PAGE_LIBS.has(name)) || LIBRARY_TESTS[name].test(code))
}

// IndexedDB, which a card's frame is refused (web/frame-idb.js has a stand-in). Every frame that runs code of its own
// gets it. Until 3.1.0 a frame got it only when its code named the database or plainly loaded a program by address, and
// most ways a card brings its program in were missed (fetch then run, a <script> made by code, $.get, a page written
// anew, an address with "vue" in it): 「access to the Indexed Database API is denied in this context」.
// A page that only shows something (no script, no handler, no frame in it) still goes without: the stand-in is 45 KB.
const RUNS_CODE = /<script\b|<iframe\b|\bon[a-z]+\s*=|javascript:/i

/** Whether a frame's page (its HTML) runs code of its own, and so may use IndexedDB. */
export const mayUseIndexedDb = html => RUNS_CODE.test(String(html ?? ''))
