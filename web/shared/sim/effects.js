// 模拟经营的效果表、品质星级、五阶羁绊与节气行情 (plans/40).
// 规则只认结构与效果枚举，不认具体题材：名字自由写，效果从表里挑，数值由程序按三档预算定死。
// 页面与服务端共用本模块，不碰 DOM。
import { hasLeft, LEARNED, crewAt, crewOf, gradeSum, hasArt, isPeak } from './crew.js'
import { tuned, tunedAt } from './tune.js'

export const SIM_SIZES = ['small', 'medium', 'large']
export const SIZE_POINTS = { small: 1, medium: 2, large: 3 }

/** 经营效果表：招牌摆件 (relics)、角色五阶好感 Buff、设施升级共用这一张表。 */
export const SIM_EFFECTS = {
  add_base: { values: { small: 12, medium: 28, large: 55 }, needsTag: false },
  mult_tag: { values: { small: 1.2, medium: 1.35, large: 1.6 }, needsTag: true },
  mult_all: { values: { small: 1.1, medium: 1.2, large: 1.35 }, needsTag: false },
  grow_speed: { values: { small: 0.35, medium: 1, large: 2 }, needsTag: false },
  quality_up: { values: { small: 0.15, medium: 0.3, large: 0.5 }, needsTag: false },
  appraise_free: { values: { small: 1, medium: 2, large: 99 }, needsTag: false },
  haggle_edge: { values: { small: 0.12, medium: 0.22, large: 0.35 }, needsTag: false },
  ap_bonus: { values: { small: 1, medium: 1, large: 1 }, fixedPoints: 3, needsTag: false },
  mood_care: { values: { small: 0.5, medium: 1, large: 2 }, needsTag: false },
  // 保鲜 (patrons.js): so many days longer a dish keeps. Nothing to a card that does not sell by the guest.
  keep_fresh: { values: { small: 1, medium: 2, large: 3 }, needsTag: false },
}

export const SIM_EFFECT_IDS = Object.keys(SIM_EFFECTS)
/** What a generated book may use: what does something for any card. */
export const BASIC_EFFECT_IDS = SIM_EFFECT_IDS.filter(id => id !== 'keep_fresh')

/** 产出品与奇物的四档品质星级：决定售卖溢价与送礼好感收益。 */
export const QUALITIES = [
  // `gift`: 好感 a thing of that star is worth given (twice to one who likes it); one a day each, so 好感 comes over weeks.
  { star: 1, id: 'plain', mult: 1, gift: 1 },
  { star: 2, id: 'silver', mult: 1.25, gift: 1 },
  { star: 3, id: 'gold', mult: 1.55, gift: 2 },
  { star: 4, id: 'peerless', mult: 2.0, gift: 3 },
]

/** The same for a house that makes by the batch (yield.js): so many of a kind together are worth telling apart. */
export const BATCH_QUALITIES = [1, 1.3, 1.8, 3].map((mult, i) => ({ ...QUALITIES[i], mult }))

export const qualityOf = (star, book = null) => {
  const list = book?.production ? BATCH_QUALITIES : QUALITIES
  const q = list.find(one => one.star === star) ?? list[0]
  // 数值表 (tune.js): what a card sets for the price and the 好感 of a star.
  if (!book?.tune) return q
  return { ...q, mult: tunedAt(book, book.production ? 'price.batchByStar' : 'price.byStar', q.star - 1), gift: tunedAt(book, 'favour.byStar', q.star - 1) }
}

/** 角色好感度五阶里程碑阈值（0–100 标尺）。 */
export const BOND_TIERS = [
  { tier: 1, at: 0, key: 'met' },
  { tier: 2, at: 20, key: 'warm' },
  { tier: 3, at: 50, key: 'trust' },
  { tier: 4, at: 80, key: 'devoted' },
  { tier: 5, at: 100, key: 'soulmate' },
]

/**
 * 好感分档: a card that counts bonds its own way (`book.bondTiers`, 3 to 7 of { name, at }) has its own stages, laid
 * evenly over the five the rewards hang on (`tier`: its first is 1, its last 5), so every `tier >= n` reads the same
 * for any card; `rank` is which of the card's own it is, `name` what the card calls it. A card that has none: the
 * five above.
 */
export function bondTiersOf(book = null) {
  const own = Array.isArray(book?.bondTiers) && book.bondTiers.length >= 3 ? book.bondTiers : null
  if (!own) return BOND_TIERS
  const last = own.length - 1
  return own.map((step, i) => {
    const tier = 1 + Math.round((i * 4) / last)
    return { tier, at: step.at, key: BOND_TIERS[tier - 1].key, name: step.name, rank: i + 1 }
  })
}

export function bondTierOf(score = 0, book = null) {
  const value = Math.max(0, Math.min(100, Number(score) || 0))
  const tiers = bondTiersOf(book)
  let current = tiers[0]
  for (const tier of tiers) {
    if (value >= tier.at) current = tier
  }
  return current
}

export function nextBondTier(score = 0, book = null) {
  const tiers = bondTiersOf(book)
  const current = bondTierOf(score, book)
  // Each call lays the tiers out anew: the one reached is found by where it starts.
  return tiers[tiers.findIndex(tier => tier.at === current.at) + 1] ?? null
}

/** 四季轮转：每季几天是卡的数值表 (tune.js season.days)，默认 14。 */
export const SEASONS = ['spring', 'summer', 'autumn', 'winter']
export const seasonDays = (book = null) => tuned(book, 'season.days')
/** Which of the card's seasons a day falls in, from the first: 0, 1, 2… (not wrapped round the year). */
export const seasonIndexOf = (day = 1, book = null) => Math.floor((Math.max(1, Math.floor(Number(day) || 1)) - 1) / seasonDays(book))

export function seasonOfDay(day = 1, book = null) {
  return SEASONS[seasonIndexOf(day, book) % SEASONS.length]
}

const clip = (value, max = 24) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/** 规则书里的全部招牌（含角色 Lv.5 镇店信物）。 */
export function allRelicsOf(book) {
  const list = [...(book?.relics ?? [])]
  for (const c of book?.cast ?? []) {
    if (c.tier5Relic && !list.some(r => r.id === c.tier5Relic.id)) list.push(c.tier5Relic)
  }
  return list
}

/**
 * 按预算清洗一组效果列表：丢弃未知 id、修正档位、超出预算上限的从后往前裁剪。
 */
export function cleanSimEffects(raw, budget = 3) {
  if (!Array.isArray(raw)) return []
  const out = []
  let spent = 0
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const def = SIM_EFFECTS[item.id]
    if (!def) continue
    const size = SIM_SIZES.includes(item.size) ? item.size : 'medium'
    const cost = def.fixedPoints ?? SIZE_POINTS[size]
    if (spent + cost > budget) continue
    const tag = clip(item.tag, 12)
    if (def.needsTag && !tag) continue
    spent += cost
    out.push({ id: item.id, size, ...(tag ? { tag } : {}) })
  }
  return out
}

/**
 * 钱的尺度: the venue counts in whole numbers of its own (the prices above), a card in its own money (two 两 for a
 * salve). `moneyScale` is how much of the card's money one of the venue's is: shown and written to the card's
 * variable multiplied by it, read back divided by it. 1 (the default) is the venue's numbers as they are.
 */
export const moneyScaleOf = book => (Number.isFinite(book?.moneyScale) && book.moneyScale > 0 ? book.moneyScale : 1)

// Enough places after the point that a number written and read back is the one it was.
const moneyDigits = scale => Math.max(0, Math.ceil(-Math.log10(scale) - 1e-9) + 1)

/** An amount of the venue's, in the card's money: what the player and the model are shown and the variable holds. */
export function moneyShown(book, amount) {
  const value = Number(amount) || 0
  const scale = moneyScaleOf(book)
  if (scale === 1) return Math.round(value)
  return Number((value * scale).toFixed(moneyDigits(scale)))
}

/** An amount of the card's money (a variable's value), in the venue's. */
export const moneyInner = (book, value) => Math.round((Number(value) || 0) / moneyScaleOf(book))

export function effectValue(effect) {
  const def = SIM_EFFECTS[effect?.id]
  if (!def) return 0
  return def.values[effect.size] ?? def.values.medium
}

/**
 * 汇总当前盘面生效的全部经营加成：
 * 1. 顶部已装备的镇店招牌 (equippedRelics)
 * 2. 所有角色已达好感阶位的常驻被动 (tier >= 2 的 passiveEffects)
 * 3. 今日排班驻场且精力 > 0 的角色的岗位加成 (assigned slot -> dutyEffects & specialty tag)
 * 4. 招来的伙计在岗时的特长 (crew.js personOf)，和任何人学会的后天特长 (sim.staff[name].learned)
 * `source` is the name as the model is told it; a partner's also carries `who` and `via` (which tier or post it comes
 * of), for the page to say in its own language.
 */
export function collectSimBonuses(sim, book) {
  const sources = []
  // A partner's tier-5 keepsake (tier5Relic) hangs beside the house's own relics and works as they do.
  const relicMap = new Map(allRelicsOf(book).map(r => [r.id, r]))
  for (const relicId of sim?.equippedRelics ?? []) {
    const relic = relicMap.get(relicId)
    if (!relic) continue
    for (const effect of relic.effects ?? []) {
      sources.push({ source: relic.name, kind: 'relic', effect })
    }
  }

  const assignedSlots = new Map()
  for (const slot of sim?.slots ?? []) {
    for (const name of crewAt(slot)) assignedSlots.set(name, slot.id)
  }

  for (const member of (book?.cast ?? []).filter(one => !hasLeft(sim, one.name))) {
    const state = sim?.cast?.[member.name] ?? { bond: member.initialBond ?? 10, energy: 3 }
    const tier = bondTierOf(state.bond, book).tier
    // Lv.2 与 Lv.4 解锁常驻支持效果
    if (tier >= 2 && member.tier2Effect) {
      sources.push({ source: `${member.name}·熟稔`, kind: 'bond', via: 'warm', who: member.name, effect: member.tier2Effect })
    }
    if (tier >= 4 && member.tier4Effect) {
      sources.push({ source: `${member.name}·倾心`, kind: 'bond', via: 'devoted', who: member.name, effect: member.tier4Effect })
    }
    // 驻场效果：角色被排班到某个槽位且精力 > 0
    const slotId = assignedSlots.get(member.name)
    if (slotId && (state.energy ?? 3) > 0) {
      if (member.specialty) {
        const size = tier >= 3 ? 'medium' : 'small'
        sources.push({ source: `${member.name}驻场`, kind: 'staff', via: 'staff', who: member.name, slotId, effect: { id: 'mult_tag', size, tag: member.specialty } })
      }
      if (tier >= 3 && member.tier3Effect) {
        sources.push({ source: `${member.name}·信赖`, kind: 'staff', via: 'trust', who: member.name, slotId, effect: member.tier3Effect })
      }
      if (state.inspired) {
        sources.push({ source: `${member.name}·心花怒放`, kind: 'inspired', via: 'inspired', who: member.name, slotId, effect: { id: 'quality_up', size: 'medium' } })
      }
    }
  }

  // 特长: what someone who came to work (not one of the card's partners) is good for, and what anyone has learnt since;
  // both only on a day they are at a post and not worn out.
  const partners = new Set((book?.cast ?? []).map(member => member.name))
  for (const person of crewOf(sim, book)) {
    const slotId = assignedSlots.get(person.name)
    if (!slotId || (sim?.cast?.[person.name]?.energy ?? 3) <= 0) continue
    if (!partners.has(person.name) && person.trait) {
      sources.push({ source: `${person.name}·${person.trait.name}`, kind: 'staff', via: 'trait', who: person.name, trait: person.trait.name, slotId, effect: person.trait.effect })
    }
    const learned = LEARNED[sim?.staff?.[person.name]?.learned]
    // 五星 (rise.js): the whole house does better with one of them at work.
    if (isPeak(sim, person.name)) sources.push({ source: `${person.name}·镇店`, kind: 'staff', via: 'peak', who: person.name, slotId, effect: { id: 'mult_all', size: 'medium' } })
    if (learned) sources.push({ source: `${person.name}·${learned.name}`, kind: 'staff', via: 'learned', who: person.name, trait: sim.staff[person.name].learned, slotId, effect: learned.effect })
  }

  // 品级 (renown.js): at the top everything the house sells goes a little dearer.
  if (gradeSum(sim, book, 'takings')) sources.push({ source: '金字招牌', kind: 'grade', via: 'grade', who: '店', effect: { id: 'mult_all', size: 'small' } })

  // 汇总全局标量指标，方便快速读取
  let apBonus = 0
  let appraiseFree = 0
  let haggleEdge = 0
  let qualityBonus = 0
  let moodCare = 0
  let growFlat = 0
  let growChance = 0
  let freshDays = 0

  for (const { effect } of sources) {
    const val = effectValue(effect)
    if (effect.id === 'ap_bonus') apBonus += val
    else if (effect.id === 'appraise_free') appraiseFree += val
    else if (effect.id === 'haggle_edge') haggleEdge += val
    else if (effect.id === 'quality_up') qualityBonus += val
    else if (effect.id === 'keep_fresh') freshDays += val
    else if (effect.id === 'mood_care') moodCare = Math.max(moodCare, val)
    else if (effect.id === 'grow_speed') {
      if (val < 1) growChance = Math.min(0.8, growChance + val)
      else growFlat = Math.max(growFlat, val)
    }
  }

  return {
    sources,
    maxAp: Math.min(6, (book?.baseAp ?? 3) + apBonus + gradeSum(sim, book, 'ap') + (hasArt(sim, 'early') ? 1 : 0)),
    appraiseFree: Math.min(99, appraiseFree + (hasArt(sim, 'eye') ? 1 : 0)),
    haggleEdge: Math.min(0.6, haggleEdge),
    qualityBonus: Math.min(0.75, qualityBonus),
    moodCare,
    growFlat,
    growChance,
    ...(freshDays ? { freshDays } : {}),
  }
}
