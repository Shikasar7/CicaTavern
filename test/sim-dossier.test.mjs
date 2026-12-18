// 档案 and 礼物 (web/shared/sim/dossier.js): what a card may write, what a present is worth, and giving one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { applySimOps, simStateOf } from '../web/shared/sim/engine.js'
import { canReceive, cleanDossiers, cleanGifts, dossierOf, giftWorth, givenToday, likesOf } from '../web/shared/sim/dossier.js'

const BOOK = cleanSimBook({
  level: 'on', archetype: 'estate', cast: [{ name: '苏绾', likes: ['酒'], initialBond: 20 }, { name: '白缨', likes: ['菜'], initialBond: 98 }], birthdays: { 苏绾: 3 },
  gifts: [{ id: 'candy', name: '糖葫芦', kind: '甜食', cost: 60, worth: 4, note: '最底下那颗最甜' }, { id: 'sword', name: '木剑', kind: '兵器', cost: 400, worth: 8 }],
  dossiers: [{ who: '苏绾', likes: ['甜食'], facts: [{ name: '生辰', text: '第三天' }], words: [{ by: '白缨', text: '她人好。' }], stories: [{ title: '后来', at: 55, text: '二' }, { title: '起先', at: 15, text: '一' }] }],
})
const board = (more = {}) => ({ ...simStateOf(BOOK, null, null, { seedBase: 'g' }), ...more })
const give = (sim, op) => applySimOps(sim, BOOK, [{ op: 'gift', ...op }], { seedBase: 'g' })

test('what a card writes: kept the same cleaned twice, pieces in the order they open, what is nameless left out', () => {
  assert.deepEqual(cleanSimBook(BOOK).dossiers, BOOK.dossiers)
  assert.deepEqual(cleanSimBook(BOOK).gifts, BOOK.gifts)
  assert.deepEqual(dossierOf(BOOK, '苏绾').stories.map(story => story.title), ['起先', '后来'])
  assert.equal(dossierOf(BOOK, '苏绾').wordsAt, 15)
  assert.deepEqual(cleanDossiers([{ stories: [] }, null, 'x']), [])
  assert.deepEqual(cleanGifts([{ name: '' }, { name: '茶', worth: 99, cost: -4 }]), [{ id: 'gift-2', name: '茶', kind: '', cost: 1, worth: 20 }].map(item => ({ ...item, id: 'gift-1' })))
  assert.deepEqual(likesOf(BOOK, '苏绾'), ['酒', '甜食'])
})

test('a present they like is worth half again, on their birthday twice that; the number shown is the one that moves', () => {
  const [candy, sword] = BOOK.gifts
  const sim = board()
  assert.deepEqual(giftWorth(sim, BOOK, '苏绾', candy), { base: 4, liked: true, birthday: false, gain: 6 })
  assert.equal(giftWorth(sim, BOOK, '苏绾', sword).gain, 8)
  assert.equal(giftWorth({ ...sim, day: 3 }, BOOK, '苏绾', candy).gain, 12)
  assert.equal(giftWorth(sim, BOOK, '白缨', sword).gain, 2, 'not past 100')
  const { sim: after } = give(sim, { who: '苏绾', gift: 'candy' })
  assert.equal(after.cast.苏绾.bond - sim.cast.苏绾.bond, 6)
  assert.equal(sim.funds - after.funds, 60)
})

test('one present a day each, only to who is there, and not on credit', () => {
  const first = give(board(), { who: '苏绾', gift: 'candy' })
  assert.ok(givenToday(first.sim, '苏绾'))
  assert.equal(give(first.sim, { who: '苏绾', gift: 'candy' }).dropped.length, 1)
  assert.equal(give({ ...first.sim, day: first.sim.day + 1 }, { who: '苏绾', gift: 'candy' }).dropped.length, 0)
  assert.equal(give(board(), { who: '过路人', gift: 'candy' }).dropped.length, 1)
  assert.equal(give(board({ funds: 10 }), { who: '苏绾', gift: 'candy' }).dropped.length, 1)
  assert.ok(canReceive(board({ guests: [{ name: '过路人' }] }), BOOK, '过路人'))
})
