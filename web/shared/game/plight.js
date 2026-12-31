// @ts-check
// 处境 and 印记 (plans/29): what a 缠斗 lost leaves on the player. A 处境 is a condition (异常) that comes in 层: it
// weighs on an attribute as any condition does, wears off in days, and makes the 擒技 of the foe that left it land
// more often; a 解药 or the story ends it, beating that foe takes a 层 off. A 印记 does not wear off: each fight lost to
// a foe with a 擒技 brands one more 层 of its kind, and only giving in of one's own will, again and again over a long
// time (自甘堕落: 放弃挣扎 in a 缠斗, or what the story marks 【印记|沉沦|名字】), comes to a bad end. Runs on old WebViews.
import { HOLD_KINDS, holdWords } from './battle.js'

export const MAX_STACKS = 3
// What each 层 of a 处境 is: how hard it weighs (dice.js), and for how many days.
const STACK_SIZES = ['light', 'medium', 'heavy']
const STACK_DAYS = [3, 10, 20]
// Replies a 处境 lasts at most, for a story whose days do not go by: so many to a day.
const TURNS_A_DAY = 6
export const MAX_BRANDS = 6
const MAX_BRAND_LAYERS = 99
/**
 * 坏结局: a 印记 this many 层 deep, given in to of one's own will in this many fights (or the story's marks) besides.
 * Losing alone never comes to it: falls are only what the player chose.
 */
export const DOOM = { layers: 5, falls: 3 }
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const word = (text, most = 12) => (typeof text === 'string' ? text.trim().slice(0, most) : '')

/** A 处境 at so many 层: { name, stat, size, days, turns, stacks, by, hold }. */
export function plightCondition({ name, stat = '', by = '', kind = '' }, stacks) {
  const at = Math.max(1, Math.min(MAX_STACKS, stacks)) - 1
  return { name, stat, size: STACK_SIZES[at], days: STACK_DAYS[at], turns: STACK_DAYS[at] * TURNS_A_DAY, stacks: at + 1, ...(by ? { by } : {}), ...(kind ? { hold: kind } : {}) }
}

/** The conditions with one 层 more of a 处境 (one of the same name, deeper, and lasting as long as its new 层 does). */
export function plightAdded(conditions, plight, most = 8) {
  const before = (conditions ?? []).find(item => item.name === plight.name)
  const stacks = (before?.stacks ?? (before ? 1 : 0)) + 1
  return [...(conditions ?? []).filter(item => item !== before), plightCondition({ ...plight, by: plight.by || before?.by, kind: plight.kind || before?.hold }, stacks)].slice(-most)
}

/** One 层 less of each 处境 a beaten foe had left; one at its last 层 goes. */
export function plightEased(conditions, beaten) {
  const names = new Set(beaten ?? [])
  return (conditions ?? []).flatMap(item => {
    if (!item.by || !names.has(item.by)) return [item]
    return item.stacks > 1 ? [{ ...plightCondition({ name: item.name, stat: item.stat, by: item.by, kind: item.hold }, item.stacks - 1), days: Math.min(item.days, STACK_DAYS[item.stacks - 2]) }] : []
  })
}

/** What a fight is told of the 处境 the player is in: a foe's name → its 层. */
export function plightByFoe(sheet) {
  const out = {}
  for (const item of sheet?.conditions ?? []) if (item.by) out[item.by] = (out[item.by] ?? 0) + (item.stacks ?? 1)
  return out
}

/** The 印记 as kept: [{ name, kind, layers, falls, by, doom? }]. */
export function cleanBrands(value) {
  return (Array.isArray(value) ? value : []).filter(isRecord).map(item => ({
    name: word(item.name),
    kind: Object.hasOwn(HOLD_KINDS, item.kind) ? item.kind : 'pin',
    layers: Math.max(0, Math.min(MAX_BRAND_LAYERS, Math.round(Number(item.layers) || 0))),
    falls: Math.max(0, Math.min(MAX_BRAND_LAYERS, Math.round(Number(item.falls) || 0))),
    by: (Array.isArray(item.by) ? item.by : []).map(name => word(name, 40)).filter(Boolean).slice(0, 8),
    ...(item.doom === true ? { doom: true } : {}),
  })).filter(item => item.name && (item.layers || item.falls)).slice(0, MAX_BRANDS)
}

/** Whether a 印记 has come to its bad end: deep enough, and given in to often enough. */
export const doomed = brand => brand.layers >= DOOM.layers && brand.falls >= DOOM.falls

/**
 * The 印记 after something that changes one: { name, kind, by?, layers? (more 层, or fewer), falls? (more given in to) }.
 * → { brands, doom (the one that just came to its bad end, or null) }
 */
export function branded(brands, { name, kind = 'pin', by = '', layers = 0, falls = 0 }) {
  const list = cleanBrands(brands)
  const before = list.find(item => item.name === name)
  const now = { name, kind: before?.kind ?? kind, layers: Math.max(0, (before?.layers ?? 0) + layers), falls: Math.max(0, (before?.falls ?? 0) + falls), by: [...new Set([...(before?.by ?? []), ...(by ? [by] : [])])].slice(0, 8), ...(before?.doom ? { doom: true } : {}) }
  const doom = !now.doom && doomed(now)
  if (doom) now.doom = true
  const kept = now.layers || now.falls ? [...list.filter(item => item !== before), now] : list.filter(item => item !== before)
  return { brands: kept.slice(-MAX_BRANDS), doom: doom ? now : null }
}

/** What a fight is told of the 印记: a kind of 擒技 → its 层. */
export function brandsByKind(sheet) {
  const out = {}
  for (const item of sheet?.brands ?? []) out[item.kind] = (out[item.kind] ?? 0) + item.layers
  return out
}

/** The words of what a 擒技 leaves, from the bestiary's own or the kind's: { after, brand, stat }. */
export function leftBy(hold, plain = false) {
  const words = holdWords(hold.kind, plain)
  return { after: hold.after || words.after, brand: hold.brand || words.brand, stat: HOLD_KINDS[hold.kind]?.stat ?? '' }
}

/** For a card's variables and its pages: { 处境 name: 层 }, { 印记 name: 层 }. */
export const plightView = sheet => Object.fromEntries((sheet?.conditions ?? []).filter(item => item.stacks || item.by).map(item => [item.name, item.stacks ?? 1]))
export const brandsView = sheet => Object.fromEntries((sheet?.brands ?? []).map(item => [item.name, item.layers]))
export const fallsView = sheet => Object.fromEntries((sheet?.brands ?? []).map(item => [item.name, item.falls]))

/**
 * The sheet's 处境 as a card's variable says ({ name: 层 }): a 层 it changed is the card's (a 解药 used on its page),
 * one it took away is gone, one it added comes in. Conditions that are no 处境 are left as they are.
 */
export function plightRead(conditions, value) {
  if (!isRecord(value)) return conditions
  const said = Object.fromEntries(Object.entries(value).map(([name, stacks]) => [word(name), Math.round(Number(stacks))]).filter(([name, stacks]) => name && Number.isFinite(stacks)))
  const kept = (conditions ?? []).flatMap(item => {
    if (!(item.stacks || item.by)) return [item]
    const stacks = said[item.name]
    if (!stacks || stacks <= 0) return []
    return stacks === (item.stacks ?? 1) ? [item] : [{ ...plightCondition({ name: item.name, stat: item.stat, by: item.by, kind: item.hold }, stacks), days: item.days }]
  })
  const added = Object.entries(said).filter(([name, stacks]) => stacks > 0 && !kept.some(item => item.name === name)).map(([name, stacks]) => plightCondition({ name }, stacks))
  return [...kept, ...added]
}

/** The 印记 as a card's variable says ({ name: 层 }): only the 层 of those there are is the card's to change. */
export function brandsRead(brands, value, field = 'layers') {
  if (!isRecord(value)) return brands
  return cleanBrands((brands ?? []).map(item => (Object.hasOwn(value, item.name) && Number.isFinite(Number(value[item.name])) ? { ...item, [field]: Math.max(0, Math.round(Number(value[item.name]))) } : item)))
}

/** What a model that lays out a card's rules (读卡配置, 创作角色卡) is asked for about 擒技: only where the world has them. */
export function holdsAsk() {
  return `只在这个世界确实有这种打法时写擒技（没有就不写）：foes 里会擒拿、魅惑、缠缚、吸人功力、点穴的敌人可以带 "holds"：[{"name": "擒技名", "kind": "charm", "stages": ["第一层的样子", "第二层", "第三层"]}]。擒技打中不扣血，把玩家拖进三层缠斗，每层一次限时操作，三层都失败就输了这一仗。kind 从 charm（魅惑、迷魂）、bind（缠缚、捆绑）、pin（压制、擒拿）、drain（吸功、采补）、seal（点穴、封脉）里选；stages 每层一句，一层比一层被制得更深，按这张卡的尺度写。每个敌人 0 到 2 个，只给确实有这种本事的写，杂鱼不写。玩家自己也有这类本事时，skills 里可以有一个 {"name": "技能名", "kind": "hold", "hold": {"kind": "pin"}}，用来擒住、降服敌人。`
}
