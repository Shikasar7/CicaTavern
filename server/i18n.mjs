// @ts-check
// The interface language on the server (设置 → 界面语言; web/shared/i18n.js).
// Each request runs with the language its page shows: settings.uiLanguage, or
// for 跟随系统 the browser's Accept-Language. Messages the page shows are written
// msg`…` in Chinese and come out in that language (English from server/i18n/en.mjs,
// 繁體中文 from server/i18n/zh-hant.mjs); index.html is sent translated.
// Text for the model stays Chinese and is not tagged.
import { AsyncLocalStorage } from 'node:async_hooks'
import { acceptedLanguages, createTag, fill, htmlLang, pickLanguage, translateHtml } from '../web/shared/i18n.js'
import serverEnglish, { whole as wholeEnglish } from './i18n/en.mjs'
import webEnglish from '../web/i18n/en.js'
import serverHant, { whole as wholeHant } from './i18n/zh-hant.mjs'
import webHant from '../web/i18n/zh-hant.js'

const context = new AsyncLocalStorage()
// Work outside a request (a timer, a job that outlived its request) speaks the
// language of the page that asked last.
let recent = 'zh'

/** A Chinese text of the page or the server in the other languages, where that is a text and no function of its parts. */
export const translationsOf = text => [serverEnglish, webEnglish, serverHant, webHant].map(words => words[text]).filter(said => typeof said === 'string')

/** The language a request's page shows. */
export const requestLanguage = (setting, req) => pickLanguage(setting, acceptedLanguages(req?.headers?.['accept-language']))

/** Runs fn (and everything it starts) in a language. */
export function withLanguage(lang, fn) {
  recent = lang
  return context.run(lang, fn)
}

export const currentLanguage = () => context.getStore() ?? recent

const tags = { zh: createTag(null), en: createTag(serverEnglish), 'zh-Hant': createTag(serverHant) }

/** A message the page shows, in the current request's language: msg`角色卡不存在`. */
export const msg = (strings, ...args) => (tags[currentLanguage()] ?? tags.zh)(strings, ...args)

// The page's words, for a file in web/shared/ the server reads too (its t`…`, kept in web/i18n/): web/shared/abilities.js.
const pageTags = { zh: tags.zh, en: createTag(webEnglish), 'zh-Hant': createTag(webHant) }
/** A page's t`…` from a shared file, in the current request's language: abilityWords(pageMsg). */
export const pageMsg = (strings, ...args) => (pageTags[currentLanguage()] ?? pageTags.zh)(strings, ...args)

/**
 * msg for a file that keeps its own English table beside its messages: English from
 * that table, 繁體中文 from the shared one (scripts/i18n-zh-hant.mjs takes these files' texts too).
 */
export function ownMsg(english) {
  const own = { ...tags, en: createTag(english) }
  return (strings, ...args) => (own[currentLanguage()] ?? own.zh)(strings, ...args)
}

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// Whole messages with {n} parts, as patterns that take a finished message apart.
const patternsOf = whole => Object.keys(whole)
  .filter(key => /\{\d+\}/.test(key))
  .map(key => {
    const order = [...key.matchAll(/\{(\d+)\}/g)].map(m => Number(m[1]))
    const source = key.split(/\{\d+\}/).map(escapeRegExp).join('([\\s\\S]*?)')
    return { key, order, re: new RegExp(`^${source}$`), fixed: key.replace(/\{\d+\}/g, '').length }
  })
  // The most specific first: 新版本的 {0} 不完整 before {0} 不完整.
  .sort((a, b) => b.fixed - a.fixed)
const WHOLE = { en: { table: wholeEnglish, patterns: patternsOf(wholeEnglish) }, 'zh-Hant': { table: wholeHant, patterns: patternsOf(wholeHant) } }

/**
 * A finished message in the current language. For the modules bin/launch.mjs
 * loads on its own (store.mjs, proxy.mjs, update/install.mjs, update/zip.mjs),
 * which cannot import this file: their messages are matched whole on the way
 * out (sendJson, stream errors). Anything else passes through.
 */
export function localize(text) {
  const whole = WHOLE[currentLanguage()]
  if (!whole || typeof text !== 'string') return text
  const { table, patterns } = whole
  if (Object.hasOwn(table, text)) return fill(table[text], [])
  for (const { key, order, re } of patterns) {
    const match = re.exec(text)
    if (!match) continue
    const parts = []
    order.forEach((n, i) => { parts[n] = localize(match[i + 1]) })
    return fill(table[key], parts)
  }
  return text
}

/** index.html in a language. */
export const pageIn = (html, lang) => translateHtml(html, { en: webEnglish, 'zh-Hant': webHant }[lang] ?? null, lang)

/** <html lang> for a page the server writes itself. */
export const pageLang = () => htmlLang(currentLanguage())
