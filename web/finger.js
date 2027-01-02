// @ts-check
// Is this screen worked with a finger? The page asks the browser (media queries: hover, pointer), and most answer
// truly. Some Android phones do not: a touch screen that says it has a mouse (by its screenshots a OnePlus Ace 2 Pro,
// 2027-01-01; some Samsungs), so what shows under the mouse only, the buttons of an older message, was nowhere to be seen, and Enter
// sent the message. There a phone's own name in its user agent goes before its answer: the queries of the page's
// stylesheets are turned to the touch side (as 界面大小 moves their widths, theme.js zoomQueries), and the scripts ask
// inputQuery instead of matchMedia. A device that answers truly is left as it was. A real mouse that moves on such a
// phone has the last word.
//
// Apart from that, on any screen that has both (a laptop one can touch): after a touch the page is marked
// (data-touched), and what waits for a mouse to come over it shows by itself (style.css), until the mouse moves.

const PHONE = /Android|iP(hone|ad|od)/
const TOUCH = '(hover: none) and (pointer: coarse)'
const ALWAYS = '(min-width: 0px)'
const NEVER = '(max-width: 0px)'

/** A media query as a touch screen answers it. What may be there besides (any-hover, any-pointer) is left as said. @param {string} query */
export const asTouch = query => query.replace(/\((hover|pointer):\s*(none|hover|coarse|fine)\)/g, (_, what, value) => (what === 'hover' ? value === 'none' : value === 'coarse') ? ALWAYS : NEVER)

/** A phone or a tablet by its name that does not say it is a touch screen. @param {string} userAgent @param {boolean} saysTouch */
export const misreports = (userAgent, saysTouch) => PHONE.test(userAgent) && !saysTouch

// Some of the modules that ask are read by the tests without a page.
const inPage = typeof document !== 'undefined' && typeof matchMedia === 'function'

/** A phone or a tablet, by its name. */
export const namedPhone = inPage && PHONE.test(navigator.userAgent)
let assumed = inPage && misreports(navigator.userAgent, matchMedia(TOUCH).matches)
/** @type {Set<() => void>} */
const heard = new Set()

/**
 * matchMedia for a query about hover or pointer: what it says, or what a touch screen would where the device is wrong.
 * @param {string} query
 */
export function inputQuery(query) {
  const said = matchMedia(query)
  const meant = matchMedia(asTouch(query))
  return {
    get matches() { return (assumed ? meant : said).matches },
    /** @param {'change'} _type @param {() => void} run */
    addEventListener(_type, run) {
      said.addEventListener?.('change', run)
      heard.add(run)
    },
  }
}

/** @type {Map<CSSMediaRule, string>} */
const plain = new Map()
/** @param {CSSRuleList | CSSRule[]} rules */
function turn(rules) {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule && !plain.has(rule)) {
      const was = rule.media.mediaText
      const now = asTouch(was)
      if (now !== was) {
        plain.set(rule, was)
        rule.media.mediaText = now
      }
    }
    const inner = /** @type {CSSGroupingRule} */ (rule).cssRules
    if (inner) turn(inner)
  }
}
function turnSheets() {
  for (const sheet of document.styleSheets) {
    try {
      turn(sheet.cssRules)
    } catch {
      // Another site's (a browser extension's font): the page may not read it.
    }
  }
}

if (assumed) {
  turnSheets()
  // One that comes later (a theme's, a window's own).
  document.addEventListener('load', event => {
    if (assumed && event.target instanceof Element && event.target.matches('link, style')) turnSheets()
  }, true)
}

/** @type {{ x: number, y: number } | null} */
let mouse = null
if (inPage) addEventListener('pointerdown', event => {
  if (event.pointerType !== 'touch') return
  mouse = null
  document.documentElement.setAttribute('data-touched', '')
}, { capture: true, passive: true })
if (inPage) addEventListener('pointermove', event => {
  if (event.pointerType !== 'mouse') return
  const from = mouse
  mouse = { x: event.clientX, y: event.clientY }
  // The first is where it is; moved from there it is a hand on a mouse.
  if (!from || (from.x === mouse.x && from.y === mouse.y)) return
  document.documentElement.removeAttribute('data-touched')
  if (!assumed) return
  assumed = false
  for (const [rule, was] of plain) rule.media.mediaText = was
  plain.clear()
  for (const run of heard) run()
}, { capture: true, passive: true })
