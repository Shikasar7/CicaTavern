// @ts-check
// The ways into 使用指南 (web/manual.js) from everywhere else: 怎么解决 after an error the guide knows, and the ? beside a
// window's title. web/app.js says once how the guide opens; the windows only import these.
import { t } from '/i18n.js'

/** @typedef {{ chapter: string } | { section: string }} ManualPlace */

/** @type {(place: ManualPlace) => void} */
let open = () => {}
/** @type {(message: string) => Promise<{ id: string, title: string } | null>} */
let ask = async () => null

/**
 * @param {object} deps
 * @param {(place: ManualPlace) => void} deps.open - ({ chapter } | { section }) opens the guide there.
 * @param {(path: string, options?: { method?: string, body?: unknown }) => Promise<any>} deps.api - the page's request helper.
 */
export function connectManual(deps) {
  open = deps.open
  ask = message => deps.api('/api/manual/error', { method: 'POST', body: { message } })
}

function link(className, attributes, text, place, before = () => {}) {
  const button = Object.assign(document.createElement('button'), { type: 'button', className, textContent: text })
  for (const [name, value] of Object.entries(attributes)) button.setAttribute(name, value)
  button.addEventListener('click', event => {
    // Not the heading's or the message's own click.
    event.stopPropagation()
    before()
    open(place)
  })
  return button
}

/**
 * 怎么解决, to the error's own page; null when the guide has none for this message (or the server is not there to say).
 * @param {unknown} message
 * @param {{ className?: string, before?: () => void }} [more]
 */
export async function fixLink(message, { className = 'manual-link', before } = {}) {
  const found = message ? await ask(String(message)).catch(() => null) : null
  return found?.id ? link(className, { title: found.title }, t`怎么解决`, { section: found.id }, before) : null
}

/** An error's text in a window, 怎么解决 following it once it is known to have an answer. */
export function withFix(node, message) {
  fixLink(message).then(button => button && node.append(' ', button))
  return node
}

/** The ? beside a window's title: the chapter about it. */
export const guideMark = chapter => link('manual-mark', { 'aria-label': t`使用指南`, title: t`使用指南：这里怎么用` }, '?', { chapter })
