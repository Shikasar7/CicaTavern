// What stands behind a QTE that has no picture (web/game-qte.js): the CG group's name to add, unless adult content is off.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

const web = new URL('../web/', import.meta.url).href
register(`data:text/javascript,${encodeURIComponent(`export async function resolve(specifier, context, next) {
  return next(specifier.startsWith('/') && !specifier.startsWith('//') ? ${JSON.stringify(web)} + specifier.slice(1) : specifier, context)
}`)}`)

/** Nodes that only keep what they are made of and take every call the page makes on them. */
function fakeEl(tag, props = {}, children = []) {
  const node = { tag, props, children: [children].flat().filter(Boolean), classList: { add() {}, remove() {}, toggle() {} }, style: { setProperty() {} }, dataset: {} }
  return Object.assign(node, {
    append: (...more) => node.children.push(...more), replaceChildren: (...more) => { node.children = more }, remove() {}, focus() {},
    addEventListener() {}, removeEventListener() {}, setAttribute() {}, querySelector: () => null, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1, height: 1 }),
  })
}
const texts = node => [node.props?.text, ...(node.children ?? []).flatMap(texts)].filter(Boolean)

test('a QTE without a picture says which CG group to add, and says nothing of it with adult content off', async () => {
  globalThis.document = { documentElement: { dataset: { uiLang: 'zh' } }, addEventListener() {}, removeEventListener() {}, createElement: tag => fakeEl(tag) }
  globalThis.window ??= globalThis
  globalThis.addEventListener ??= () => {}
  globalThis.removeEventListener ??= () => {}
  globalThis.requestAnimationFrame = () => 0
  globalThis.cancelAnimationFrame = () => {}
  const { playQte } = await import('../web/game-qte.js')
  const shown = plain => {
    const into = fakeEl('dialog')
    playQte({ type: 'focus', depth: 1, side: 'held', name: '点穴', chance: 60, level: 0 }, { el: fakeEl, into, placeholder: '缠斗·裴昭·一层', plain })
    return texts(into).join(' ')
  }
  assert.match(shown(false), /缠斗·裴昭·一层.*占位/)
  const without = shown(true)
  assert.match(without, /点穴/)
  assert.doesNotMatch(without, /占位|缠斗·裴昭/)
})
