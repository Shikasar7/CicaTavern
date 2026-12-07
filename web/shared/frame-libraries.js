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

/** The libraries `text` seems to use, by name. */
export const librariesUsed = text => Object.keys(LIBRARY_TESTS).filter(name => LIBRARY_TESTS[name].test(String(text ?? '')))

// IndexedDB, which a card's frame is refused (web/frame-idb.js has a stand-in). The stand-in is long, so a frame gets it
// only when its code may use the database: code that names it, and code that cannot be read before it runs, as a card
// whose program is kept on a CDN (`import 'https://…'`, <script src>), pulls a page in, or makes a frame inside its own.
export const USES_INDEXED_DB = /indexeddb|IDBKeyRange|dexie|localforage|idb-keyval/i
// What a page loads by address that keeps nothing there: the usual libraries, style sheets.
const PLAIN_LOAD = /jquery|lodash|underscore|\bvue\b|vue-router|tailwind|font-?awesome|bootstrap|gsap|animejs|anime\.min|chart\.?js|marked|katex|highlight|toastr|swiper|echarts|three\.|pixi|howler|\bzod\b|\byaml\b|mvu_zod|MagVarUpdate|fonts\.googleapis|\.css(?:[?#]|$)/i
const LOADED_CODE = /<script\b[^>]*?\bsrc\s*=\s*["']?([^"'\s>]+)|\bimport\s*\(\s*([^)]{0,300})\)|\bimport\s*(?:[\w$*{}\s,]+?\s*from\s*)?["'`]([^"'`]+)["'`]|\$\.getScript\s*\(\s*([^)]{0,300})\)/gi
const PULLS_IN = /\.load\(\s*["'`]https?:|\bsrcdoc\b|createElement\(\s*["'`]iframe/i

/** Whether a frame's code (its HTML, a script, a card's 卡片界面代码) may use IndexedDB. */
export function mayUseIndexedDb(text) {
  const body = String(text ?? '')
  if (USES_INDEXED_DB.test(body) || PULLS_IN.test(body)) return true
  for (const found of body.matchAll(LOADED_CODE)) {
    const where = found[1] ?? found[2] ?? found[3] ?? found[4] ?? ''
    if (!PLAIN_LOAD.test(where)) return true
  }
  return false
}
