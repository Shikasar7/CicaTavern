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
