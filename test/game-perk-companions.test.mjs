// 天赋 for one of the party (用户反馈 2026-12-09)：只有玩家掷检定，同伴、魔宠拿到只加检定的天赋等于白拿。
// 同伴升级时自动选的、给同伴三选一的、手动给同伴拿的都不含只加检定的；玩家照旧都有；检定之外还有别的效果的照旧给同伴。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BUILTIN_PERKS, canTake, checksOnly, perkFor, perkOffer } from '../web/shared/game/growth.js'
import { cleanRulebook } from '../web/shared/game/sheet.js'

const PERKS = [
  { name: '属性洞悉', note: '心智检定', effects: [{ id: 'check', size: 'medium', on: 'mind' }] },
  { name: '威压震慑', note: '魅力检定和减伤', effects: [{ id: 'check', size: 'medium', on: 'charm' }, { id: 'guard', size: 'small' }] },
  { name: '血契共生', note: '生命', effects: [{ id: 'life', size: 'medium' }, { id: 'regen', size: 'small' }] },
]
const BOOK = cleanRulebook({ level: 'full', growth: { level: 'rich' }, perks: PERKS })
const pureCheck = new Set([...PERKS.filter(checksOnly).map(perk => perk.name), ...BUILTIN_PERKS.filter(checksOnly).map(perk => `#${perk.id}`)])

test('only a 天赋 that does nothing but help with 检定 counts as checks-only', () => {
  assert.equal(checksOnly(PERKS[0]), true)
  assert.equal(checksOnly(PERKS[1]), false, 'one with something else besides is of use to anyone')
  assert.equal(checksOnly({ effects: [{ id: 'check', size: 'small', on: 'mind' }], skill: { name: '看破', kind: 'strike' } }), false, 'one that teaches a skill is of use')
  assert.ok(pureCheck.has('属性洞悉') && [...pureCheck].some(key => key.startsWith('#')), 'the app has its own checks-only 天赋 too')
})

test('one of the party is never offered or given a checks-only 天赋; the player still is', () => {
  const seen = { player: new Set(), member: new Set() }
  for (let i = 0; i < 60; i++) {
    const who = { name: `同伴${i}`, level: 3, perks: [], attributes: { body: 10, grace: 10, mind: 18 + (i % 5), charm: 10 } }
    for (const perk of perkOffer(who, BOOK, `chat${i}`)) seen.player.add(perk.key)
    for (const perk of perkOffer(who, BOOK, `chat${i}`, false, { rolls: false })) {
      seen.member.add(perk.key)
      assert.ok(!pureCheck.has(perk.key), `offered to one of the party: ${perk.key}`)
    }
    const chosen = perkFor(who, BOOK)
    assert.ok(chosen && !pureCheck.has(chosen), `chosen for one of the party: ${chosen}`)
  }
  assert.ok([...seen.player].some(key => pureCheck.has(key)), 'the player is still offered them')
  assert.ok(seen.member.has('威压震慑'), 'one with something besides 检定 is still offered to the party')
  const member = { name: '妖狐', level: 3, perks: [] }
  assert.equal(canTake(member, BOOK, '属性洞悉', { rolls: false }), false)
  assert.equal(canTake(member, BOOK, '属性洞悉'), true, 'the player may')
  assert.equal(canTake(member, BOOK, '威压震慑', { rolls: false }), true)
})
