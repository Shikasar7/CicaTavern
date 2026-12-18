// What a harvest says as it comes out of a place (web/sim-gather.js): where the line goes, so that on a full board
// no other place's name is under it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { register } from 'node:module'

const file = new URL('../web/sim-gather.js', import.meta.url)
register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, next) {
    const from = context.parentURL === ${JSON.stringify(file.href)}
    if (from && specifier === '/i18n.js') return { shortCircuit: true, url: 'data:text/javascript,export const t = (parts, ...values) => parts.reduce((all, part, i) => all + part + (i < values.length ? values[i] : ""), "")' }
    if (from && specifier === '/sim-house.js') return { shortCircuit: true, url: 'data:text/javascript,export const STAR_WORDS = () => ["", "", "", "三星", "极品"]' }
    return next(specifier, context)
  }
`)}`)
const { clearSpot, gatherWords } = await import(file.href)

const SIZE = [90, 40], STAGE = [390, 844]
const box = ([x, y], [w, h] = SIZE) => [x - w / 2, y - h / 2, x + w / 2, y + h / 2]
const apart = (a, b) => a[2] <= b[0] || b[2] <= a[0] || a[3] <= b[1] || b[3] <= a[1]

test('a line goes over its place’s head while that is free, and never over a name where there is any room', () => {
  const own = [150, 400, 230, 470]
  assert.deepEqual(clearSpot(SIZE, own, [], STAGE), [190, 376])
  const names = [[140, 350, 240, 395], [155, 446, 225, 470], [250, 380, 330, 400]]
  const at = box(clearSpot(SIZE, own, names, STAGE))
  for (const one of names) assert.ok(apart(at, one), `${at} / ${one}`)
})

test('it stays on the picture, at the edges too, and under what is at the top', () => {
  for (const own of [[0, 60, 60, 130], [340, 800, 390, 844], [0, 780, 50, 844]]) {
    const [left, top, right, bottom] = box(clearSpot(SIZE, own, [], STAGE, 84))
    assert.ok(left >= 0 && right <= STAGE[0] && top >= 84 && bottom <= STAGE[1], `${[left, top, right, bottom]}`)
  }
})

test('it is said short: what, how many, and the good ones', () => {
  assert.deepEqual(gatherWords({ name: '青菜', count: 28, stars: [10, 9, 7, 2] }), ['青菜 ×28', '极品 2 三星 7'])
  assert.deepEqual(gatherWords({ name: '面', count: 3, stars: [3, 0, 0, 0] }), ['面 ×3', ''])
  assert.deepEqual(gatherWords({ name: '机关匣', gear: 'box', count: 0, stars: [0, 0, 0, 0] }), ['机关匣', '打好了'])
})
