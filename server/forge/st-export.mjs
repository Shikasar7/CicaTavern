// @ts-check
// What SillyTavern needs that older cards were made without. Only on the way out: the card kept here stays as it is, and
// a card made elsewhere keeps its lists as its author left them.
import YAML from 'yaml'
import { LIST_GROWS, lookVars, withoutLookRule } from '../../web/shared/status.js'
import { COVER_SCRIPT } from '../../web/shared/cover.js'
import { isInitvar } from '../worldbook.mjs'
import { BAR_LOAD, MVU_HELPER_ID, OWN_STATUS_SCRIPT, STATUS_DEPTH } from './status.mjs'
import { withCover } from './cover-frame.mjs'

// The bar's loader as it was: it reads what Tavern Helper puts in a frame, and shows only its title in anyone else's.
const OLD_LOAD = `async function load(){
  try{if(typeof waitGlobalInitialized==='function')await waitGlobalInitialized('Mvu')}catch(e){}
  try{const data=Mvu.getMvuData({type:'message',message_id:getCurrentMessageId()});draw((data&&data.stat_data)||{})}catch(e){draw({})}
}`
// A skinned bar's drawing as it was: into the body itself, which in Tavern Helper holds the page's styles too.
const OLD_DRAW = 'function draw(stat){const bar=B.statusBar(el,SPEC,stat,{collapsible:false,remembers:false});document.body.replaceChildren(...(bar?[bar]:[]))}'
const DRAW = 'const ROOT=document.createElement("div");document.body.append(ROOT);\nfunction draw(stat){const bar=B.statusBar(el,SPEC,stat,{collapsible:false,remembers:false});ROOT.replaceChildren(...(bar?[bar]:[]))}'
const CODE_BLOCK = /^```html\n([\s\S]*)\n```$/
const PAGE = /html>|<head>|<body/
export const INIT_BLOCK = /<initvar>\n([\s\S]*?)\n<\/initvar>/

/** The bar with the page around it that Tavern Helper asks for. Patched, not written again: a hand-edited bar stays edited. */
function currentBar(html) {
  const block = CODE_BLOCK.exec(html)
  if (!block) return html
  const body = block[1].replace(OLD_LOAD, () => BAR_LOAD).replace(OLD_DRAW, () => DRAW)
  return ['```html', ...(PAGE.test(body) ? [body] : ['<!DOCTYPE html>', '<html><body>', body, '</body></html>']), '```'].join('\n')
}

function growing(value) {
  if (Array.isArray(value)) return value.includes(LIST_GROWS) ? value : [...value, LIST_GROWS]
  if (!value || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, key === '$meta' ? item : growing(item)]))
}

function growingText(text) {
  try {
    const state = YAML.parse(text)
    if (!state || typeof state !== 'object') return text
    const next = growing(state)
    return JSON.stringify(next) === JSON.stringify(state) ? text : YAML.stringify(next, { lineWidth: 0 }).trim()
  } catch {
    return text
  }
}

const growingOpening = text => String(text ?? '').replace(INIT_BLOCK, (_, state) => `<initvar>\n${growingText(state)}\n</initvar>`)

/**
 * Whether 创作角色卡 made it: its MVU helper, or the name it signs with when the card has no picture to read that from.
 * @param {import('../../types/card.d.ts').Card} card
 * @param {unknown} [helpers] - the scripts in the card's file, when they were read.
 */
export function madeHere(card, helpers = null) {
  return (Array.isArray(helpers) && helpers.some(script => script?.id === MVU_HELPER_ID)) || String(card.creator ?? '').endsWith('CicaTavern')
}

/**
 * 定制外观的图 in SillyTavern: the pictures a look names (card.lookPictures, { token: data URL }, look-pictures.mjs
 * embedded) set as variables in the bar's and the 开场页's own styles, where wear() sets them in this app. A look's
 * picture left out (over the cap) is a variable never set: its fallback shows.
 */
export function withLookPictures(card) {
  const vars = lookVars(card.lookPictures)
  if (!vars.length || !Array.isArray(card.regexScripts)) return card
  const rule = `<style>.skinned{${vars.map(([token, value]) => `${token}:${value}`).join(';')}}</style>`
  // One rule only: a card that went out once and came back may hold the last one still.
  const dressed = text => (typeof text === 'string' && text.includes('<style>') ? withoutLookRule(text).replace('<style>', () => `${rule}<style>`) : text)
  return { ...card, regexScripts: card.regexScripts.map(script => (script.id === OWN_STATUS_SCRIPT || script.id === COVER_SCRIPT ? { ...script, replaceString: dressed(script.replaceString) } : script)) }
}

/**
 * A card as SillyTavern should get it.
 * @param {import('../../types/card.d.ts').Card} card
 * @param {import('../../types/card.d.ts').FileJson | null} [raw] - the JSON the card came from (rawOfPicture), or null.
 */
export function forSillyTavern(card, raw = null) {
  return withLookPictures(stCard(card, raw))
}

function stCard(card, raw) {
  const scripts = Array.isArray(card.regexScripts)
    // A whole-page bar saved before it was kept to the latest replies goes out kept to them.
    ? { regexScripts: card.regexScripts.map(script => (script.id === OWN_STATUS_SCRIPT ? { ...script, replaceString: currentBar(script.replaceString), ...(script.maxDepth == null && script.replaceString.includes('B.statusBar(') ? { maxDepth: STATUS_DEPTH } : {}) } : script)) }
    : {}
  // 开场页: the cover goes out as the first of the card's openings (cover-frame.mjs), whoever made the card.
  if (!madeHere(card, (raw?.data ?? raw)?.extensions?.tavern_helper?.scripts)) return withCover({ ...card, ...scripts })
  return withCover({
    ...card,
    ...scripts,
    firstMes: growingOpening(card.firstMes),
    alternateGreetings: (card.alternateGreetings ?? []).map(growingOpening),
    ...(card.book ? { book: { ...card.book, entries: card.book.entries.map(entry => (isInitvar(entry) ? { ...entry, content: growingText(entry.content) } : entry)) } } : {}),
  })
}
