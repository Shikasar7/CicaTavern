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

// IndexedDB, which a card's frame is refused (web/frame-idb.js has a stand-in). Every frame that runs code of its own
// gets it. Until 3.1.0 a frame got it only when its code named the database or plainly loaded a program by address, and
// most ways a card brings its program in were missed (fetch then run, a <script> made by code, $.get, a page written
// anew, an address with "vue" in it): 「access to the Indexed Database API is denied in this context」.
// A page that only shows something (no script, no handler, no frame in it) still goes without: the stand-in is 45 KB.
const RUNS_CODE = /<script\b|<iframe\b|\bon[a-z]+\s*=|javascript:/i

/** Whether a frame's page (its HTML) runs code of its own, and so may use IndexedDB. */
export const mayUseIndexedDb = html => RUNS_CODE.test(String(html ?? ''))
