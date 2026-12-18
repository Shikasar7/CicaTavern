// A thing from the store given to one of the house counts as their one present of the day, as a bought one does
// (user 2026-12-17: 送东西没有数量限制，第一天好感就刷满了).
import test from 'node:test'
import assert from 'node:assert/strict'
import { applySimOps, startSimState } from '../web/shared/sim/engine.js'

const RAW = {
  level: 'on', archetype: 'estate', startFunds: 800, moneyScale: 0.02, words: { venue: '客栈', money: '两' }, length: 28,
  production: { perPlot: 2, start: [{ item: 'greens', count: 6 }] },
  slots: [{ id: 'hall', name: '大堂', kind: 'service' }, { id: 'garden', name: '菜畦', kind: 'grow' }],
  catalog: [{ id: 'greens', name: '青菜', kind: 'crop', tier: 'cheap', days: 1, tags: ['菜'] }],
  cast: [{ name: '甲', initialBond: 10, likes: ['菜'] }, { name: '乙', initialBond: 10 }],
}

test('a present from the store: one a day each, and worth a few 好感, not a tier', () => {
  const sim = startSimState(RAW)
  const pile = sim.stock.find(one => one.itemId === 'greens')
  const give = who => ({ op: 'gift', who, itemId: 'greens', star: pile.star })
  const { sim: after, done, dropped } = applySimOps(sim, RAW, [give('甲'), give('甲'), give('甲'), give('乙')])
  assert.equal(done.length, 2, 'one for 甲, one for 乙')
  assert.equal(dropped.length, 2)
  const gain = after.cast['甲'].bond - 10
  assert.ok(gain > 0 && gain <= 6, `liked, one star: ${gain}`)
})
