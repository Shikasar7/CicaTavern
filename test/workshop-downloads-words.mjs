// web/workshop-downloads.js read in Node: its page addresses (/i18n.js) given here.
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '/i18n.js') return { shortCircuit: true, url: 'data:text/javascript,export const t = (s, ...v) => s.reduce((out, part, i) => out + v[i - 1] + part)' }
    return next(specifier, context)
  },
})
export const { leftWords, taskLine, taskShare, taskShort } = await import(new URL('../web/workshop-downloads.js', import.meta.url).href)
