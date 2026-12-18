// 魔宠 bound to a table of the card's variables (bindings.party): every turn the table follows the 契约晶板, so the
// card's status bar shows what the game has. A player's report (2026-12-11): the model wrote 成长期 into the table on
// its own while the pet was still 幼生期, and a row it was told to delete stayed in the 晶板.
import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanRulebook, formWrites, sheetOf } from '../web/shared/game/sheet.js'

const VINE = [{ name: '赤刺藤', stage: '幼生期' }, { name: '缚魔血棘', stage: '成长期', at: { level: 5 } }]
const PANTHER = [{ name: '影纹山猫', stage: '幼生期' }, { name: '裂影山猫', stage: '成长期', at: { level: 5 } }]
const book = (more = {}) => cleanRulebook({
  level: 'full',
  growth: { level: 'rich' },
  ranks: ['幼生期', '成长期'],
  types: { 毒棘: { beats: [] }, 暗影: { beats: [] }, 重甲: { beats: [] } },
  forms: { 赤刺藤: VINE, 影纹山猫: PANTHER },
  companions: {
    赤刺藤: { attributes: {}, skills: { 缠绕: 'strike' }, type: '毒棘' },
    影纹山猫: { attributes: {}, skills: { 影袭: 'strike' }, type: '暗影' },
    维拉: { attributes: {}, skills: { 突刺: 'strike' }, type: '重甲' },
  },
  foes: { 迷雾毒棘兽: { type: '毒棘' } },
  start: { party: ['赤刺藤'] },
  bindings: { party: '魔宠' },
  ...more,
})
const party = (rules, members) => {
  const sheet = sheetOf(rules, null, {})
  return { ...sheet, party: members.map(([name, more = {}]) => ({ ...sheet.party[0], name, ...more })) }
}

test('a 阶位 the model changed on its own goes back to the stage the pet is at', () => {
  const rules = book()
  const now = party(rules, [['赤刺藤']])
  const state = { 魔宠: { 赤刺藤: { 阶位: '成长期', 属性: '毒棘', 状态: '出战', 来历: '父亲留下的' } } }
  assert.deepEqual(formWrites(rules, state, now, now), [{ op: 'replace', path: '/魔宠/赤刺藤/阶位', value: '幼生期' }])
  assert.deepEqual(formWrites(rules, { 魔宠: { 赤刺藤: { 阶位: '幼生期' } } }, now, now), [], 'it says so already')
  assert.deepEqual(formWrites(rules, { 魔宠: { 赤刺藤: { 阶位: '青铜' } } }, now, now), [], 'a word that is not of its chain is the card\'s own')
})

test('one of the party with no row gets one in the shape of the others; people beside the player get none', () => {
  const rules = book()
  const now = party(rules, [['赤刺藤'], ['影纹山猫', { form: '裂影山猫', bench: true }], ['维拉']])
  const state = { 魔宠: { $meta: {}, 赤刺藤: { 阶位: '幼生期', 属性: '毒棘', 状态: '出战', 来历: '父亲留下的' } } }
  assert.deepEqual(formWrites(rules, state, now, now), [{ op: 'replace', path: '/魔宠/影纹山猫', value: { 阶位: '成长期', 属性: '暗影', 状态: '待命', 来历: '' } }])
  assert.deepEqual(formWrites(rules, { 魔宠: {} }, now, now), [], 'no rows to take the shape from')
  assert.deepEqual(formWrites(rules, { 魔宠: { 裂影山猫: { 阶位: '成长期' }, 赤刺藤: { 阶位: '幼生期' } } }, now, now), [], 'a row by a form\'s name is theirs')
})

test('one let go this turn loses its row; a row of a name nobody knows is left alone', () => {
  const rules = book()
  const before = party(rules, [['赤刺藤'], ['影纹山猫']])
  const after = party(rules, [['赤刺藤']])
  const state = { 魔宠: { 赤刺藤: { 阶位: '幼生期' }, 影纹山猫: { 阶位: '幼生期' }, 小石头: { 阶位: '幼生期' } } }
  assert.deepEqual(formWrites(rules, state, before, after), [{ op: 'remove', path: '/魔宠/影纹山猫' }])
})

test('a card without its party bound to a table: what the card says stands, as before', () => {
  const rules = book({ bindings: {} })
  const now = party(rules, [['赤刺藤']])
  assert.deepEqual(formWrites(rules, { 魔宠: { 赤刺藤: { 阶位: '成长期' } } }, now, now), [])
})
