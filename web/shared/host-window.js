// @ts-check
// A card's code that looks for SillyTavern's window. In SillyTavern a card's frame and the page around it are one
// origin, so code finds the page by any of its names: parent, top, parent.parent. Here the frame is sandboxed and the
// page is out of its reach; web/compat.js has a stand-in for it. `window.parent` can be given another value, and is.
// `window.top` cannot: the browser lets nobody define it again (LegacyUnforgeable), and reading anything of the real one
// throws. So where card code comes into a frame (web/render.js, web/compat.js, server/http.mjs for 卡片界面代码) the
// window it starts from is passed through a function: `window.top` is `__cicaHost(window).top`, `top.TavernHelper` is
// `__cicaHost(top).TavernHelper`. The function looks at what it is given when the code runs: this window or the real top
// gives the stand-in, anything else (`const self = this; self.top`, a box's `top`) is given back as it is.
// Not reached: code the browser loads by address from the web (a module's own imports), and `top` read by a name made up
// as it runs (`window[name]`, `const { top } = window`).

/** What the names are passed through, as the frames define it (compat.js shimMain and nestedMain). */
export const HOST_CALL = '__cicaHost'

/**
 * A script's code with its ways to the top window passed through __cicaHost. Lines keep their numbers. Serialised into
 * the frames with toString(): it uses nothing from outside itself, and no lookbehind (Safari before 16.4 cannot read one).
 */
export function reachHost(code) {
  const text = String(code ?? '')
  if (!text.includes('top')) return text
  // `new window.top.Event()`: in brackets, or `new` would take the function for what it makes. Only there: a line that
  // starts with a bracket goes on from the one before it where the code has no semicolons.
  const passed = (before, made, name) => `${before}${made || ''}${made ? `(__cicaHost(${name}))` : `__cicaHost(${name})`}`
  return text
    // window.top, self?.top, globalThis['top'] (and in a string of code: \'top\')
    .replace(/(^|[^\w$.#-])(new\s+)?(window|self|globalThis)(?=\s*(?:(?:\?\.|\.)\s*top(?![\w$-])|(?:\?\.\s*)?\[\s*\\?(["'`])top\\?\4\s*\]))/g, (_, before, made, name) => passed(before, made, name))
    // top alone, where something SillyTavern's page has is read from it
    .replace(/(^|[^\w$.#'"`/-])(new\s+)?top(?=\s*(?:\?\.|\.)\s*(?:SillyTavern|TavernHelper|Mvu|EjsTemplate|toastr|jQuery|\$|document|window|self|parent|top|location|localStorage|sessionStorage|postMessage|dispatchEvent|addEventListener|frames)(?![\w$-]))/g, (_, before, made) => passed(before, made, 'top'))
}

/**
 * The same for a page's HTML: in its scripts, and in what its tags do (onclick="…", href="javascript:…"). Serialised too:
 * there it is given `reach`, the frame's own reachHost.
 */
export function reachHostHtml(html, reach = reachHost) {
  const text = String(html ?? '')
  if (!text.includes('top')) return text
  const program = tag => {
    const type = /\stype\s*=\s*["']?([^"'\s>]*)/i.exec(tag)
    return !type || !type[1] || /^(?:module|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/i.test(type[1])
  }
  return text
    .replace(/(<script\b[^>]*>)([\s\S]*?)(?=<\/script|$)/gi, (all, tag, code) => (program(tag) ? tag + reach(code) : all))
    .replace(/(\son[a-z]+\s*=\s*)("[^"]*"|'[^']*')/gi, (_, name, value) => name + value[0] + reach(value.slice(1, -1)) + value[0])
    .replace(/(\s(?:href|src|action)\s*=\s*["']\s*javascript:)([^"']*)/gi, (_, name, code) => name + reach(code))
}
