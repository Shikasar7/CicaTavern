// 游戏规则的规则书和角色面板. The rule book belongs to the card (cards/<id>/game.json, server/game.mjs):
// how far the rules go and how the player starts. The sheet belongs to the story: each reply keeps a whole
// one in `node.game`, as it keeps `state`, so branches, rollbacks and saves need nothing of their own.
// Only the rules write it, and only when a reply is made; the model and a card's scripts cannot reach it.
import { bagChanged, bagItems, cleanBindings, numberAt, numberWrite, partyRows, questsAt } from './bindings.js'
import { DEFAULT_SKILLS, HOLD_KINDS, HOLD_KIND_IDS, QTE_TYPES, SKILLS, cleanAdds, cleanFoeAdds, cleanHolds, cleanSkillHold, cleanTune, skillKindOf } from './battle.js'
import { INSIGHT_NEEDS, MAX_PINNED, MIRROR, PLAIN_PIN, cleanGuard, cleanGuardTable, cleanInsight, cleanPin, cleanSkillAs, insightAdded, mirrorName } from './guard.js'
import { branded, brandsRead, brandsView, fallsView, plightAdded, plightEased, plightRead, plightView } from './plight.js'
import { ailsOn, chanceOf, clampDc, judge, modifierOf, rollD20, seedOf, worstAil } from './dice.js'
import { PLAYER_FORMS, PRACTICE_DC, WEAR_SLOTS, cleanGear, freeSlot, gearOf, practiceNeeds, slotFits } from './growth.js'
import { SKIP_POINTS, bigsOwed, bonusOf, canTake, checkBonus, cleanGrowth, cleanPerks, cleanTrait, fightBonus, grownMost, growsOn, perkFor, perkOf, perksOn, perksOwed, skillGrowth } from './growth.js'
import { BENCH_SHARE, betterTalent, born, bornAttributes, catchUp, grownBy, leastTalent, liftOf, nextTalent, raisedNeeds, raisesOn, rankOf, reshaped, talentOf, talentRaised, wildLevel } from './raise.js'
import { RAISED_MOST, cleanForms, cleanSpecies, fightOnly, formAt, formForFight, formOf, formReady, formsOf, nextStageAt, rankGives, skillsInForm, taughtSkills } from './growth.js'
import { bondOf, bondPointsOf, everyGives, levelPointsOf, perkEveryOf, rankRestores } from './growth.js'
import { STEPS_PER_RANK, levelOfRank, rankAt, rankPower } from './rank.js'
import { cleanResonances, collectResonances, learnResonance, readPartners, resonanceFor, resonanceOn } from './resonance.js'
import { getPath, unwrap } from '../vars.js'
import { FIGHT_FIELDS, MAX_HEROES, castIn, cleanHeroFields, heroBindings, heroMember, heroSheet, heroesOn, memberRecord, recordOf, rosterOf, selfRoot, storyKeys, swapWrites, switchedTo, withWrites } from './heroes.js'

export const LEVELS = ['off', 'light', 'full']
export const DIFFICULTIES = ['easy', 'normal', 'hard']
export const FIGHT_RATES = ['rare', 'normal', 'often']
/** How far apart a card's ranks stand: 境界 are walls, 段位 and 军衔 are steps. */
export const RANK_SPANS = ['wide', 'narrow']
const DC_SHIFT = { easy: -2, normal: 0, hard: 2 }
const TIER_WORDS = { crit: '大成功', success: '成功', close: '险胜', fail: '失败' }
const DEFAULT_DC = 12
// What a roll the player took on brings: a risk is worth more than the safe way round.
const CHECK_EXPERIENCE = { crit: 20, success: 10, close: 5, fail: 0 }

/** Four attributes that suit any story, and the words a model may write for them. */
export const ATTRIBUTES = [
  { id: 'body', name: '体魄', words: ['力量', '耐力', '体力', '臂力', '体质', '运动', '格斗', '肉搏', '攀爬', '游泳'] },
  { id: 'grace', name: '灵巧', words: ['敏捷', '闪避', '潜行', '轻功', '身法', '隐匿', '射击', '驾驶', '开锁', '妙手', '反应'] },
  { id: 'mind', name: '心智', words: ['智力', '感知', '意志', '学识', '洞察', '侦查', '聆听', '灵感', '图书馆', '神秘学', '心理学', '理智', '医学', '医疗', '急救', '科技', '工程', '黑客', '骇入', '计算机', '奥术', '法术', '神学', '信仰', '知识', '调查'] },
  { id: 'charm', name: '魅力', words: ['交涉', '说服', '欺骗', '威吓', '话术', '魅惑', '恐吓', '表演', '外交'] },
]

/**
 * 叫法: what a card calls things, where it is not what the rules call them (力量 for 体魄, HP for 生命, BOSS for 首领).
 * Only words: the numbers, the marks and what is kept do not change. The four attributes by their ids, then the rest.
 */
// 装备: the three places a thing is worn (`trinket` is the slot the rules call charm: that word is an attribute's here) and the four rarities.
// `money` and `money2`: the two kinds of money a card may keep in its variables (bindings), by its own names for them.
export const WORD_KEYS = ['body', 'grace', 'mind', 'charm', 'life', 'minion', 'normal', 'elite', 'boss', 'skill', 'bag', 'experience', 'party', 'perk', 'weapon', 'armour', 'trinket', 'common', 'fine', 'rare', 'epic', 'form', 'evolve', 'money', 'money2']
/** What the rules call them, for the model and where the card says nothing. */
export const DEFAULT_WORDS = { body: '体魄', grace: '灵巧', mind: '心智', charm: '魅力', life: '生命', minion: '杂兵', normal: '普通', elite: '精英', boss: '首领', skill: '技能', bag: '背包', experience: '经验', party: '队伍', perk: '天赋', weapon: '武器', armour: '防具', trinket: '饰品', common: '普通', fine: '精良', rare: '稀有', epic: '传说', form: '形态', evolve: '进化', money: '金钱', money2: '第二种钱' }
const MAX_WORD = 8

function cleanWords(value) {
  const out = {}
  if (!isRecord(value)) return out
  for (const key of WORD_KEYS) {
    const word = typeof value[key] === 'string' ? value[key].trim().slice(0, MAX_WORD) : ''
    if (word && word !== DEFAULT_WORDS[key]) out[key] = word
  }
  return out
}

/** A thing by the card's name for it, or the rules' own. */
export const wordFor = (book, key) => book?.words?.[key] || DEFAULT_WORDS[key]

/** The attributes the card has its own names for: { body: '力量', … }. */
export const attributeNames = book => Object.fromEntries(ATTRIBUTES.map(({ id }) => [id, book?.words?.[id]]).filter(([, word]) => word))

export const MIN_ATTRIBUTE = 6
const MAX_ATTRIBUTE = 20
export const AVERAGE = 10
/** What the player may share out over the average when a card's rules are set up. */
export const ATTRIBUTE_POINTS = 8
const MAX_LIFE = 100
const MAX_ENERGY = 30
// As often as a skill's use is counted: far past where it stops mattering.
const MAX_USES = 999
const MAX_THINGS = 200
const MAX_QUESTS = 100
const MAX_FOES = 200
const MAX_RANKS = 24
const MAX_CONDITIONS = 8
// 队伍: who the card has to stand with the player, who is with them now, and how many of those go into a fight.
const MAX_COMPANIONS = 40
const MAX_PARTY = 8
/** 寄养: how many more are kept apart from the party, on a card that raises. */
export const MAX_BOX = 40
/** How many stand with the player in a fight: four in all. */
export const MAX_FIELDED = 3
// A skill a companion brings when the card says nothing of what they can do.
const COMPANION_SKILL = '强击'
// 养成: the 资质 of those the card itself has for companions: out of the ordinary, as a story's partner is.
const PARTNER_TALENT = 'rare'
// How many of the story's days a condition lasts when nobody cures it: a model forgets, and nothing should stay for good.
const AIL_DAYS = { light: 1, medium: 3, heavy: 7 }
// And how many replies at most: a story that writes no dates never sees a day go by.
const AIL_TURNS = { light: 6, medium: 15, heavy: 30 }
/** What a thing that helps adds to a roll. */
export const AID_BONUS = 2
// What a lost fight leaves, and getting up from one.
const DEFEATED = { name: '重伤', stat: '', size: 'medium' }
const RALLIED = { name: '透支', stat: '', size: 'heavy' }
// 理智: it starts below the top and comes back slowly. What a shock costs and calm brings, in points of a hundred.
const MAX_SANITY = 100
const SANITY_START = 80
const SANITY_PER_MIND = 2
const SHOCKS = { light: 3, medium: 8, heavy: 15 }
const CALM = { small: 10, medium: 20, large: 40 }
const SANITY_REST = 1
// At nothing the player goes mad, and comes to with this much of it.
const AFTER_MADNESS = 0.2
const MADNESS = { name: '疯狂', stat: '', size: 'heavy' }
// Low, the mind is not to be trusted: not a condition, it lasts as long as the sanity stays there.
const STRAINS = [[0.25, { name: '濒临崩溃', stat: 'mind', size: 'medium' }], [0.5, { name: '动摇', stat: 'mind', size: 'light' }]]
const FOE_PICTURE = /^[\w-]{1,64}\.(png|jpg|webp)$/
// Skill definitions and their parallel tables share one limit, independent of inventory size.
export const MAX_SKILLS = 384
export const MAX_SKILL_PICTURES = MAX_SKILLS
const MAX_OPS = 100
// What a day's rest gives back, of the most there is.
const REST = 0.5
/** What a thing does: a kind, and for three of them how strongly. */
export const EFFECTS = ['heal', 'energy', 'calm', 'damage', 'cure', 'boost', 'tame', 'none']
export const STRENGTHS = ['small', 'medium', 'large']
const HEAL = { small: 0.25, medium: 0.5, large: 1 }
const ENERGY = { small: 0.33, medium: 0.66, large: 1 }
const STRENGTHLESS = new Set(['cure', 'boost', 'none'])
/**
 * 秘籍: a thing that teaches a skill when used, and goes ({ type: 'teach', skill, kind? }). Not one of EFFECTS, which is
 * what a model picks for a thing from its name: a manual says nothing of the skill it teaches, the card's author does.
 */
export const TEACH = 'teach'
/**
 * 资质道具 (养成): a thing that brings one of the party's 资质 up a step when used on it, and goes ({ type: 'talent' }).
 * Like a 秘籍 it is the card's author or the player who says so, never a guess from a name: it is meant to be rare.
 */
export const TALENT = 'talent'
/** The skill a thing would teach by its name, for a field to start from: 《踏雪步》残卷 → 踏雪步. */
export const teachGuess = name => String(name ?? '').replace(/[《》「」]/g, '').replace(/(秘籍|秘笈|残卷|残页|全本|上卷|下卷|卷轴|玉简)$/, '').trim().slice(0, 40)
// What a name says a thing does, the first that fits: 炸药 and 毒药 are no medicine, 子弹 is no blow by itself, 魔力药水 gives back 魔力.
const KEYWORDS = [
  [/子弹|弹匣|弹药|火药/, 'none'],
  [/炸|毒药|毒雾|手榴|燃烧瓶|[符雷]|弹$/, 'damage'],
  [/解毒|净化|圣水/, 'cure'],
  [/镇静|安神|定神|清心/, 'calm'],
  [/魔力|法力|灵力|内力|回气|回蓝|灵泉|灵液|灵石|能量|电池|精力/, 'energy'],
  [/[药丹膏]|急救|绷带|医疗|修复|止血|吗啡|治疗/, 'heal'],
]
// 收服道具, on a card that has 收服.
const TAME_THING = /收服|捕获|捕捉|捕兽|驯服|缚兽/
const FIELD_WORDS = { life: '生命', energy: '气力', sanity: '理智' }
// What is left to a player beaten in a fight: the story goes on from there.
const AFTER_DEFEAT = 0.3
const LEVEL_POINTS = 2
/** Experience from one level to the next. */
// 成长节奏: how much experience a level takes, beside what it usually does.
export const PACES = ['fast', 'normal', 'slow']
const PACE_NEEDS = { fast: 0.6, normal: 1, slow: 1.5 }

/** The experience a level takes to leave, at the pace the card keeps (`book`; the usual one without). */
export const levelNeeds = (level, book) => Math.round((raisesOn(book) ? raisedNeeds(level) : level * 100) * (PACE_NEEDS[book?.pace] ?? 1))
// What 【受伤】 and 【恢复】 are worth, of the most life there is.
const SIZES = { light: 0.1, medium: 0.25, heavy: 0.5, full: 1 }

const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const words = (value, max) => (Array.isArray(value) ? value.filter(word => typeof word === 'string' && word.trim()).map(word => word.trim().slice(0, 40)).slice(0, max) : [])

function cleanThings(value) {
  if (!Array.isArray(value)) return []
  return value
    .filter(thing => isRecord(thing) && typeof thing.name === 'string' && thing.name.trim())
    .map(thing => ({ name: thing.name.trim().slice(0, 40), count: Number.isInteger(thing.count) && thing.count > 0 ? thing.count : 1 }))
    .slice(0, MAX_THINGS)
}

/** A rule book as kept: whatever was stored or sent, what is not known goes and what is missing is the default. */
export function cleanRulebook(value) {
  const book = isRecord(value) ? value : {}
  const start = isRecord(book.start) ? book.start : {}
  // 形态 and the skills a 天赋 or a form teaches: a skill that comes with its kind is one the card knows from then on.
  const forms = cleanForms(book.forms, words(book.ranks, MAX_RANKS))
  const taught = { ...taughtByThings(cleanItems(book.items)), ...taughtSkills({ perks: cleanPerks(book.perks), forms }) }
  const skills = cleanSkills(book.skills)
  const source = { skills, companions: book.companions }
  const skillAdds = cleanSkillAdds(book.skillAdds, source)
  const skillTune = cleanSkillTunes(book.skillTune, source)
  const skillHolds = cleanSkillHolds(book.skillHolds, { ...taught, ...skills })
  const skillAs = cleanSkillAs(book.skillAs, MAX_SKILLS)
  const skillPictures = cleanSkillPictures(book.skillPictures)
  const attributes = {}
  for (const { id } of ATTRIBUTES) {
    const stored = Number(book.attributes?.[id])
    attributes[id] = Number.isFinite(stored) ? Math.min(MAX_ATTRIBUTE, Math.max(MIN_ATTRIBUTE, Math.round(stored))) : AVERAGE
  }
  return {
    level: LEVELS.includes(book.level) ? book.level : 'off',
    // 题材: what the rule window shows as picked; what it set is below.
    theme: typeof book.theme === 'string' ? book.theme.slice(0, 20) : '',
    // What this story calls energy; '' = 气力.
    energyName: typeof book.energyName === 'string' ? book.energyName.trim().slice(0, 6) : '',
    difficulty: DIFFICULTIES.includes(book.difficulty) ? book.difficulty : 'normal',
    // 战斗设置: how hard the foes are (a book from before this followed 难度), and how often the story brings them on.
    fightDifficulty: DIFFICULTIES.includes(book.fightDifficulty) ? book.fightDifficulty : DIFFICULTIES.includes(book.difficulty) ? book.difficulty : 'normal',
    fightRate: FIGHT_RATES.includes(book.fightRate) ? book.fightRate : 'normal',
    // 剧情暂停: true, false, or null for what suits the preset (pausesOn).
    pause: typeof book.pause === 'boolean' ? book.pause : null,
    attributes,
    start: { things: cleanThings(start.things), skills: words(start.skills, 40), ...(words(start.party, MAX_PARTY).length ? { party: words(start.party, MAX_PARTY) } : {}), ...(typeof start.rank === 'string' && start.rank.trim() ? { rank: start.rank.trim().slice(0, 40) } : {}) },
    // 等级阶梯: low to high; none and the model says how foes stand to the player.
    ranks: words(book.ranks, MAX_RANKS),
    rankSpan: RANK_SPANS.includes(book.rankSpan) ? book.rankSpan : 'wide',
    // 理智: a story of horror counts it.
    sanity: book.sanity === true,
    // 开局数值: 'persona' has a model read who the player is in each new chat (start.js); kept only when so.
    ...(book.startBy === 'persona' ? { startBy: 'persona' } : {}),
    bindings: cleanBindings(book.bindings),
    items: cleanItems(book.items),
    // 压制技 (plans/38) are skills of the kind `hold`.
    skills: { ...taught, ...skills, ...Object.fromEntries(Object.keys(cleanPins(book.pins)).map(name => [name, 'hold'])) },
    foes: cleanFoes(book.foes),
    // 技能特写: a skill's own picture, cut in full screen when it is used. Kept only when some skill has one.
    ...cleanResonances(book.resonances, forms, book.resonanceEnabled),
    ...(Object.keys(skillPictures).length ? { skillPictures } : {}),
    companions: cleanCompanions(book.companions),
    words: cleanWords(book.words),
    // 成长 (growth.js): how far it goes, and the 天赋 that are this card's own. Neither said is the rules as they were.
    ...(cleanGrowth(book.growth) ? { growth: cleanGrowth(book.growth) } : {}),
    // 技能的附加: kept only when a skill has some.
    ...(Object.keys(skillAdds).length ? { skillAdds } : {}),
    // 自定义数值: a skill's own numbers and 倍率, kept only when some skill has them (plans/26).
    ...(Object.keys(skillTune).length ? { skillTune } : {}),
    // 擒技 (plans/29): what kind of one each of the skills of the kind `hold` is; and adult content said to be off.
    ...(Object.keys(skillHolds).length ? { skillHolds } : {}),
    ...(book.adult === false ? { adult: false } : {}),
    // Plugins may read this game and not act on it (plans/81).
    ...(book.plugins === false ? { plugins: false } : {}),
    // 护体、劲路、压制技 (plans/38): said on or off (else on where the card has 擒技 or 护体), the card's own 护体, what
    // its skills strike as, and its 压制技. Each kept only when there is something.
    ...(typeof book.guard === 'boolean' ? { guard: book.guard } : {}),
    ...(Object.keys(cleanGuardTable(book.guards)).length ? { guards: cleanGuardTable(book.guards) } : {}),
    ...(Object.keys(skillAs).length ? { skillAs } : {}),
    ...(Object.keys(cleanPins(book.pins)).length ? { pins: cleanPins(book.pins) } : {}),
    // 群像 (plans/30): the fields a row of the other heroes keeps that the one played has outside their subtree.
    ...(Object.keys(cleanHeroFields(book.heroFields)).length ? { heroFields: cleanHeroFields(book.heroFields) } : {}),
    // 成长节奏: kept only when it is not the usual one, so a book from before this is as it was.
    ...(PACES.includes(book.pace) && book.pace !== 'normal' ? { pace: book.pace } : {}),
    ...(cleanPerks(book.perks).length ? { perks: cleanPerks(book.perks) } : {}),
    ...(Object.keys(forms).length ? { forms } : {}),
    // 玩法模块 (plans/14): who fights, what beats what, and whether a foe brought down can be taken along. Each kept only when on.
    ...(book.lead === 'command' ? { lead: 'command' } : {}),
    ...(book.tame === true ? { tame: true } : {}),
    ...(Object.keys(cleanTypes(book.types)).length ? { types: cleanTypes(book.types), ...(Object.keys(cleanSkillTypes(book.skillTypes, cleanTypes(book.types))).length ? { skillTypes: cleanSkillTypes(book.skillTypes, cleanTypes(book.types)) } : {}), ...(Object.hasOwn(cleanTypes(book.types), typeName(book.selfType)) ? { selfType: typeName(book.selfType) } : {}) } : {}),
  }
}

/**
 * How a player starts and what they will meet, in the shape a model writes it (创作角色卡, 辅助模型配置):
 * { attributes, skills: [{ name, kind }], things: [{ name, count, type, size }], foes: [{ name, looks, moves }] }.
 * The attributes share the points the rule window gives.
 */
/** Attributes that share the points the rule window gives, as the player's do. */
function shared(value) {
  const attributes = {}
  let spare = ATTRIBUTE_POINTS
  for (const { id } of ATTRIBUTES) {
    const wanted = Math.round(Number(value?.[id]))
    attributes[id] = Number.isFinite(wanted) ? Math.max(MIN_ATTRIBUTE, Math.min(wanted, AVERAGE + spare)) : AVERAGE
    spare -= attributes[id] - AVERAGE
  }
  return attributes
}

export function cleanKit(raw) {
  const kit = isRecord(raw) ? raw : {}
  const attributes = shared(kit.attributes)
  const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
  const named = (value, max) => (Array.isArray(value) ? value : []).filter(item => isRecord(item) && text(item.name, 24)).slice(0, max)
  return {
    attributes,
    skills: named(kit.skills, 6).map(kitSkill),
    things: named(kit.things, 8).map(thing => ({
      name: text(thing.name, 24),
      count: Number.isInteger(thing.count) && thing.count > 0 ? Math.min(thing.count, 9) : 1,
      type: thing.type === 'gear' || EFFECTS.includes(thing.type) ? thing.type : '',
      size: STRENGTHS.includes(thing.size) ? thing.size : 'medium',
      // 装备: where it is worn, how rare, what it does.
      ...(cleanGear(thing, text(thing.name, 24)) ? { gear: cleanGear(thing, text(thing.name, 24)) } : {}),
    })),
    foes: named(kit.foes, 8).map(foe => ({ name: text(foe.name, 24), looks: text(foe.looks, 300), moves: words(foe.moves, 4), ...(cleanFoeAdds(foe.adds).length ? { adds: cleanFoeAdds(foe.adds) } : {}), ...(cleanHolds(foe.holds).length ? { holds: cleanHolds(foe.holds) } : {}), ...(typeName(foe.type) ? { type: typeName(foe.type) } : {}) })),
    // Who travels with the player: the card's own people, each with what they are good at.
    companions: named(kit.companions, 4).map(companion => ({
      name: text(companion.name, 24),
      keys: words(companion.keys, 6),
      attributes: shared(companion.attributes),
      skills: named(companion.skills, 4).map(kitSkill),
      start: companion.start !== false,
      ...(typeName(companion.type) ? { type: typeName(companion.type) } : {}),
    })),
    // What this world calls things and how its ladder runs (创作角色卡 asks; a revised plan comes back in these names).
    energyName: text(kit.energy ?? kit.energyName, 6),
    ranks: words(kit.ranks, MAX_RANKS),
    rankSpan: RANK_SPANS.includes(kit.rank_span ?? kit.rankSpan) ? kit.rank_span ?? kit.rankSpan : 'wide',
    sanity: kit.sanity === true,
    words: cleanWords(kit.words),
    // 天赋 of this world's own, each with effects from the rules' table (growth.js).
    perks: cleanPerks(kit.perks),
    // 形态: who changes into what, where this world has that.
    ...(Object.keys(cleanForms(kit.forms)).length ? { forms: cleanForms(kit.forms) } : {}),
    // 玩法模块: only what this world has.
    ...(Object.keys(cleanTypes(kit.types)).length ? { types: cleanTypes(kit.types), ...(Object.hasOwn(cleanTypes(kit.types), typeName(kit.selfType)) ? { selfType: typeName(kit.selfType) } : {}) } : {}),
    ...(kit.lead === 'command' ? { lead: 'command' } : {}),
    ...(kit.tame === true ? { tame: true } : {}),
  }
}

/** A kit as the rule book's own fields. */
/** A kit's skill as kept: its name, its kind when one was given, and what it does on top when that could be read. */
function kitSkill(skill) {
  const name = typeof skill.name === 'string' ? skill.name.trim().slice(0, 24) : ''
  const kind = Object.hasOwn(SKILLS, skill.kind) ? skill.kind : ''
  const adds = cleanAdds(skill.adds, kind || skillKindOf(name))
  // 擒技: what kind of one.
  return { name, kind, ...(adds.length ? { adds } : {}), ...(typeName(skill.type) ? { type: typeName(skill.type) } : {}), ...(kind === 'hold' ? { hold: cleanSkillHold(skill.hold) } : {}) }
}

/** The adds of a kit's skills, the player's and the companions', by the skill's name: the first to have a name keeps it. */
function kitAdds(kit) {
  const out = new Map()
  for (const skill of [...kit.skills, ...(kit.companions ?? []).flatMap(companion => companion.skills)]) if (skill.adds?.length && !out.has(skill.name)) out.set(skill.name, skill.adds)
  return [...out]
}

export function kitBook(kit) {
  const set = (items, value) => Object.fromEntries(items.map(item => [item.name, value(item)]))
  return {
    attributes: kit.attributes,
    start: { things: kit.things.map(({ name, count }) => ({ name, count })), skills: kit.skills.map(skill => skill.name), ...((kit.companions ?? []).some(companion => companion.start) ? { party: kit.companions.filter(companion => companion.start).map(companion => companion.name).slice(0, MAX_FIELDED) } : {}) },
    items: set(kit.things.filter(thing => thing.type), ({ type, size, gear }) => gear ?? { type, size }),
    skills: set(kit.skills.filter(skill => skill.kind), skill => skill.kind),
    ...(kitAdds(kit).length ? { skillAdds: Object.fromEntries(kitAdds(kit)) } : {}),
    foes: set(kit.foes, ({ looks, moves, adds, holds, type }) => ({ looks, moves, ...(adds?.length ? { adds } : {}), ...(holds?.length ? { holds } : {}), ...(type ? { type } : {}) })),
    ...(kit.skills.some(skill => skill.hold) ? { skillHolds: Object.fromEntries(kit.skills.filter(skill => skill.hold).map(skill => [skill.name, skill.hold])) } : {}),
    ...(kit.types ? { types: kit.types, skillTypes: Object.fromEntries([...kit.skills, ...(kit.companions ?? []).flatMap(companion => companion.skills)].filter(skill => skill.type).map(skill => [skill.name, skill.type])), ...(kit.selfType ? { selfType: kit.selfType } : {}) } : {}),
    ...(kit.lead ? { lead: kit.lead } : {}),
    ...(kit.tame ? { tame: true } : {}),
    ...(Object.keys(kit.words ?? {}).length ? { words: kit.words } : {}),
    // A kit that brings 天赋 is for a card that has them to choose; any other grows as a level makes it.
    growth: { level: kit.perks?.length ? 'rich' : 'standard' },
    ...(kit.perks?.length ? { perks: kit.perks } : {}),
    ...(kit.forms ? { forms: kit.forms } : {}),
    ...(kit.companions?.length ? { companions: set(kit.companions, ({ keys, attributes, skills, type }) => ({ keys, attributes, skills: Object.fromEntries(skills.map(skill => [skill.name, skill.kind])), ...(type ? { type } : {}) })) } : {}),
  }
}

/** A kit's world as the rule book's own fields: left out of kitBook, which also serves books that have these already. */
export const kitWorld = ({ energyName = '', ranks = [], rankSpan = 'wide', sanity = false }) => ({ energyName, ranks, rankSpan, sanity })

/** 敌人图鉴: what is known of a foe once it has been met. { name: { looks, moves, file, adds? } }; `adds` is what its blows leave behind when it comes as a 精英 or a 首领 (battle.js FOE_ADDS). */
/**
 * 技能特写: every skill the book names, with whose it is: { name, owner } where owner is a companion's name, or '' for
 * the player (their own, a 天赋's, or one of their forms').
 */
export function skillsNamed(book) {
  const out = new Map()
  for (const name of book?.start?.skills ?? []) out.set(name, '')
  for (const [owner, companion] of Object.entries(book?.companions ?? {})) for (const name of Object.keys(companion.skills ?? {})) if (!out.has(name)) out.set(name, owner)
  for (const [owner, chain] of Object.entries(book?.forms ?? {})) for (const form of chain) for (const name of Object.keys(form.skills ?? {})) if (!out.has(name)) out.set(name, owner === PLAYER_FORMS || !book?.companions?.[owner] ? '' : owner)
  for (const name of Object.keys(book?.skills ?? {})) if (!out.has(name)) out.set(name, '')
  return [...out].map(([name, owner]) => ({ name, owner }))
}

/** 技能特写: { skill name: its picture's file }, the files as the server writes them. */
export function cleanSkillPictures(value) {
  const out = {}
  if (!isRecord(value)) return out
  let kept = 0
  for (const [name, file] of Object.entries(value)) {
    const key = name.trim().slice(0, 40)
    if (!key || !FOE_PICTURE.test(file ?? '')) continue
    if (!Object.hasOwn(out, key)) kept++
    out[key] = file
    if (kept >= MAX_SKILL_PICTURES) break
  }
  return out
}

function cleanFoes(value) {
  const out = {}
  if (!isRecord(value)) return out
  const kept = Object.entries(value).filter(([, foe]) => isRecord(foe))
  // Over the limit, the first ones without a picture go (a picture was drawn or uploaded for that one), then the first.
  while (kept.length > MAX_FOES) {
    const plain = kept.findIndex(([, foe]) => !FOE_PICTURE.test(foe.file ?? ''))
    kept.splice(Math.max(0, plain), 1)
  }
  for (const [name, foe] of kept) {
    out[name.slice(0, 40)] = {
      looks: typeof foe.looks === 'string' ? foe.looks.trim().slice(0, 300) : '',
      moves: words(foe.moves, 4),
      ...(foe.tameBoss === true ? { tameBoss: true } : {}),
      ...(foe.syncParty === false ? { syncParty: false } : {}),
      ...(FOE_PICTURE.test(foe.file ?? '') ? { file: foe.file } : {}),
      ...(cleanFoeAdds(foe.adds).length ? { adds: cleanFoeAdds(foe.adds) } : {}),
      // 擒技 (plans/29): two at most here; a fight keeps what the foe's tier has room for.
      ...(cleanHolds(foe.holds).length ? { holds: cleanHolds(foe.holds) } : {}),
      // 护体 (plans/38): its kind (two 层 for a 首领), or none at all.
      ...(cleanGuard(foe.guard) !== null ? { guard: cleanGuard(foe.guard) } : {}),
      ...(typeName(foe.type) ? { type: typeName(foe.type) } : {}),
      // 养成: the rank its kind stands at in the wild, and its 种族值.
      ...(typeof foe.rank === 'string' && foe.rank.trim() ? { rank: foe.rank.trim().slice(0, 12) } : {}),
      // Where it is met, for the 图鉴.
      ...(typeof foe.where === 'string' && foe.where.trim() ? { where: foe.where.trim().slice(0, 24) } : {}),
      ...(cleanSpecies(foe.attributes) ? { attributes: cleanSpecies(foe.attributes) } : {}),
    }
  }
  return out
}

// A foe's name with a number on it (异化流浪犬A, 异化流浪犬2号, 异化流浪犬甲, 异化流浪犬（一）): one of that kind. Only a
// number: 狼王 and 异化流浪犬头领 are kinds of their own, with pictures of their own.
const FOE_NUMBER = /^(.+?)\s*(?:[A-Ha-h]|[0-9０-９]{1,2}号?|[一二三四五六七八九十]{1,2}号|[甲乙丙丁]|[（(]\s*(?:[A-Ha-h]|[0-9０-９]{1,2}|[一二三四五六七八九十]{1,2}|[甲乙丙丁])\s*[)）]|#\s*[0-9]{1,2})$/
const owns = (record, key) => Object.prototype.hasOwnProperty.call(record, key)

/** The bestiary's name for a foe the story names: its own, else the kind it is a numbered one of; null when neither is there. */
export function bestiaryName(foes, name) {
  if (!isRecord(foes) || typeof name !== 'string' || !name) return null
  if (owns(foes, name)) return name
  const kind = FOE_NUMBER.exec(name.trim())?.[1]
  return kind && owns(foes, kind) ? kind : null
}

/** A type's name, as kept: a few characters, or ''. */
const typeName = value => (typeof value === 'string' ? value.trim().slice(0, 8) : '')
const MAX_TYPES = 8

/** 类型克制: the card's types and what each beats, as kept: { type: [those it beats] }. Fewer than two is none. */
export function cleanTypes(value) {
  const out = {}
  if (!isRecord(value)) return out
  const names = Object.keys(value).map(typeName).filter(Boolean).slice(0, MAX_TYPES)
  for (const [name, beats] of Object.entries(value)) {
    const own = typeName(name)
    if (!names.includes(own)) continue
    out[own] = [...new Set((Array.isArray(beats) ? beats : []).map(typeName).filter(beaten => beaten !== own && names.includes(beaten)))]
  }
  return Object.keys(out).length > 1 ? out : {}
}

/** The types of skills by name, for those of a type the card has. */
function cleanSkillTypes(value, types) {
  const out = {}
  for (const [name, type] of Object.entries(isRecord(value) ? value : {}).slice(0, MAX_SKILLS)) if (name.trim() && Object.hasOwn(types, typeName(type))) out[name.trim().slice(0, 40)] = typeName(type)
  return out
}

/** The player's own type: that of a form they have come to for good, or the one the card gives them. */
const playerType = (book, sheet) => (sheet && formAt(sheet, book) > 0 ? formOf(sheet, book)?.type : undefined) ?? book.selfType
/** 类型克制 as a fight is handed it (battle.js battleSetup), or null on a card with none. `sheet`: the player, for their own type. */
export const typesFor = (book, sheet = null) => (growsOn(book) || book?.level === 'full' ? (Object.keys(book?.types ?? {}).length ? { beats: book.types, skills: book.skillTypes ?? {}, ...(playerType(book, sheet) ? { player: playerType(book, sheet) } : {}) } : null) : null)

/** 队伍名册: who the card has to stand with the player. { name: { keys, attributes, skills: { name: kind or '' }, level? } } */
function cleanCompanions(value) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [name, companion] of Object.entries(value).slice(0, MAX_COMPANIONS)) {
    if (!isRecord(companion) || !name.trim()) continue
    const attributes = {}
    for (const { id } of ATTRIBUTES) {
      const stored = Number(companion.attributes?.[id])
      attributes[id] = Number.isFinite(stored) ? Math.min(MAX_ATTRIBUTE, Math.max(MIN_ATTRIBUTE, Math.round(stored))) : AVERAGE
    }
    const skills = {}
    for (const [skill, kind] of Object.entries(isRecord(companion.skills) ? companion.skills : {}).slice(0, 6)) if (skill.trim()) skills[skill.trim().slice(0, 40)] = SKILLS[kind] ? kind : ''
    // 特性, and which of the skills is theirs alone (绝技): the first the pages name, and the one a cut-in is drawn for.
    const trait = cleanTrait(companion.trait)
    const special = typeof companion.special === 'string' && Object.hasOwn(skills, companion.special.trim()) ? companion.special.trim() : ''
    out[name.trim().slice(0, 40)] = { keys: words(companion.keys, 6), attributes, skills, ...(trait ? { trait } : {}), ...(special ? { special } : {}), ...(Number.isInteger(companion.level) && companion.level > 0 ? { level: Math.min(99, companion.level) } : {}), ...(typeName(companion.type) ? { type: typeName(companion.type) } : {}) }
  }
  return out
}

/** Who on the card a name is: by their name or another they go by. → { name, ...entry } or null */
export function companionOf(book, name) {
  const said = String(name ?? '').trim()
  if (!said) return null
  const list = Object.entries(book?.companions ?? {})
  const found = list.find(([own]) => own === said) ?? list.find(([, entry]) => (entry.keys ?? []).includes(said))
  return found ? { name: found[0], ...found[1] } : null
}

/**
 * The points one joining at a level brings: those a player who started the story would have had by then, two a
 * level above the one the story starts at. No more than their attributes have room for.
 */
export function joiningPoints(book, level, attributes, most = MAX_ATTRIBUTE) {
  const above = Math.max(0, level - levelOfRank(Array.isArray(book?.ranks) ? book.ranks : [], book?.start?.rank))
  const room = ATTRIBUTES.reduce((sum, { id }) => sum + most - attributes[id], 0)
  return Math.min(above * LEVEL_POINTS, room)
}

/**
 * One who has just joined: as the card has them; on a card that has 收服, one of its bestiary as they fought (their
 * moves for skills, their type their own); or, one it does not know, average with one plain skill.
 * @param caught - 养成: how it stood when it was caught: { level, nature, talent }.
 */
export function memberOf(book, name, level = 1, caught = null) {
  const known = companionOf(book, name)
  const beast = !known && book.tame ? book.foes?.[String(name).trim()] : null
  const moves = (beast?.moves ?? []).slice(0, 3)
  if (raisesOn(book) && (known || book.foes?.[String(name).trim()])) return raisedMember(book, known?.name ?? String(name).trim(), known?.level ?? level, caught)
  const joins = known?.level ?? level
  const attributes = known ? { ...known.attributes } : Object.fromEntries(ATTRIBUTES.map(({ id }) => [id, AVERAGE]))
  return {
    name: known?.name ?? String(name).trim().slice(0, 40),
    level: joins,
    experience: 0,
    points: joiningPoints(book, joins, attributes),
    attributes,
    life: MAX_LIFE,
    maxLife: MAX_LIFE,
    energy: MAX_ENERGY,
    maxEnergy: MAX_ENERGY,
    skills: known && Object.keys(known.skills).length ? Object.keys(known.skills) : moves.length ? moves : [COMPANION_SKILL],
    ...(beast ? { tamed: true, ...(beast.type ? { type: beast.type } : {}) } : {}),
    bench: false,
    hurt: false,
  }
}

/**
 * 养成: one the card knows, as one of its kind: of its own 种族值 and level, with a 性格 and a 资质 (a companion of the
 * card's is who the card says). What its level brought is grown already.
 */
function raisedMember(book, name, level, caught = null, at = 0) {
  const own = Boolean(book.companions?.[name])
  const foe = book.foes?.[name] ?? {}
  const rolled = own ? { talent: PARTNER_TALENT } : { nature: caught?.nature, talent: caught?.talent, ...(caught?.nature ? {} : born(name, level)) }
  // 保底: one of a high rank is no plain one.
  const birth = { ...rolled, talent: betterTalent(rolled.talent, leastTalent(book, rankOf(book, name, at))) }
  const joins = Math.max(1, caught?.level ?? level)
  const first = bornAttributes(book, name, at, birth)
  const grown = own && book.growth?.companions === 'manual' ? { attributes: first, left: joiningPoints(book, joins, first, RAISED_MOST) } : grownBy(first, joiningPoints(book, joins, first, RAISED_MOST), book, name, at)
  const skills = own ? Object.keys(book.companions[name].skills ?? {}) : (foe.moves ?? []).slice(0, 4)
  const taught = (book.forms?.[name] ?? []).slice(0, at + 1).filter(form => !fightOnly(form)).flatMap(form => Object.keys(form.skills ?? {}))
  const form = at > 0 ? book.forms[name][at] : null
  return {
    name,
    level: joins,
    experience: 0,
    points: grown.left,
    attributes: grown.attributes,
    life: MAX_LIFE,
    maxLife: MAX_LIFE,
    energy: MAX_ENERGY,
    maxEnergy: MAX_ENERGY,
    skills: [...new Set([...(skills.length ? skills : [COMPANION_SKILL]), ...taught])],
    ...(own ? birth : { tamed: true, ...birth, ...(foe.type ? { type: foe.type } : {}) }),
    ...(form ? { form: form.name } : {}),
    raised: true,
    bench: false,
    hurt: false,
  }
}

/** 养成, for one who joined before the card raised its creatures, or before it said what they are made of: the difference, once. */
function raisedFrom(who, book) {
  if (who.raised || !raisesOn(book)) return who
  const own = Boolean(book.companions?.[who.name])
  if (!own && !book.foes?.[who.name]) return { ...who, raised: true }
  const at = formAt(who, book)
  const level = Math.max(who.level ?? 1, own ? 1 : wildLevel(book, who.name, at) ?? 1)
  const fresh = raisedMember(book, who.name, level, own ? null : { level, ...born(who.name, who.level ?? 1, who.experience ?? 0, who.bond ?? 0, who.life ?? 0) }, at)
  // What it was made of was plain, or the card's word for the first form; what was added to that by hand is kept.
  const was = own ? book.companions[who.name].attributes : null
  const now = bornAttributes(book, who.name, at, fresh)
  const attributes = Object.fromEntries(ATTRIBUTES.map(({ id }) => [id, Math.max(MIN_ATTRIBUTE, Math.min(RAISED_MOST, now[id] + (who.attributes?.[id] ?? AVERAGE) - (was ? was[id] : AVERAGE)))]))
  const skills = (who.skills ?? []).length === 1 && who.skills[0] === COMPANION_SKILL ? [] : who.skills ?? []
  return {
    ...who,
    level,
    attributes,
    points: (who.points ?? 0) + Math.max(0, level - (who.level ?? 1)) * levelPointsOf(book),
    skills: [...new Set([...skills, ...fresh.skills])],
    ...(own ? { talent: fresh.talent } : { tamed: true, nature: fresh.nature, talent: fresh.talent, ...(who.type ?? fresh.type ? { type: who.type ?? fresh.type } : {}) }),
    raised: true,
  }
}

/** Where one of the party is in it, by any name they go by, or -1. */
function memberAt(party, book, name) {
  const own = companionOf(book, name)?.name ?? String(name ?? '').trim()
  return party.findIndex(member => member.name === own)
}

/** Who goes into a fight with the player: those not standing by and not hurt, the first three. */
export const fieldedOf = sheet => (sheet.party ?? []).filter(member => !member.bench && !member.hurt).slice(0, MAX_FIELDED)

/** The kinds of what a companion can do, as the card sets them. */
export function companionKinds(book, name) {
  const skills = companionOf(book, name)?.skills ?? {}
  return Object.fromEntries(Object.entries(skills).filter(([, kind]) => kind))
}

/**
 * A change to the party: join, leave, hurt, back (from being hurt), bench, field, up (one place nearer the front).
 * → the sheet, or null when it changes nothing.
 */
export function partyChanged(sheet, book, act, name, more = {}) {
  const party = sheet.party ?? []
  const at = memberAt(party, book, name)
  const set = (index, change) => ({ ...sheet, party: party.map((member, i) => (i === index ? { ...member, ...change } : member)) })
  // 群像 (plans/30): another of the heroes meets up with the one played, as they are, and goes their own way again.
  // The one played is nobody to join.
  if (sheet.hero) {
    const said = String(name ?? '').trim()
    if (act === 'join' && said === sheet.hero) return null
    if (act === 'join' && Object.hasOwn(sheet.heroes ?? {}, said)) return heroJoined(sheet, said)
    if (at >= 0 && party[at].hero && act === 'leave') return { ...sheet, party: party.filter((_, i) => i !== at), heroes: { ...(sheet.heroes ?? {}), [party[at].name]: memberRecord(party[at]) } }
    if (at >= 0 && party[at].hero && act === 'store') return null
  }
  if (act === 'join') {
    if (at >= 0 || !String(name ?? '').trim()) return null
    if (!raisesOn(book)) {
      if (party.length >= MAX_PARTY) return null
      return { ...sheet, party: [...party, { ...memberOf(book, name, sheet.level ?? 1), bench: fieldedOf(sheet).length >= MAX_FIELDED }] }
    }
    return joinedRaised(sheet, book, name, more)
  }
  // 寄养: kept apart from the party, and back into it; one there can be let go of too.
  const boxed = (sheet.box ?? []).findIndex(member => member.name === (companionOf(book, name)?.name ?? String(name ?? '').trim()))
  // 换位: the two change places, whatever those are: in the fight, standing by, boarded out.
  if (act === 'swap') {
    const other = companionOf(book, more.with)?.name ?? String(more.with ?? '').trim()
    const there = party.findIndex(member => member.name === other)
    const thereBox = (sheet.box ?? []).findIndex(member => member.name === other)
    if ((at < 0 && boxed < 0) || (there < 0 && thereBox < 0) || at === there && boxed === thereBox) return null
    const one = at >= 0 ? party[at] : sheet.box[boxed]
    const two = there >= 0 ? party[there] : sheet.box[thereBox]
    // One who is hurt takes no place in the fight.
    if ((at >= 0 && !one.bench && !one.hurt && two.hurt) || (there >= 0 && !two.bench && !two.hurt && one.hurt)) return null
    const put = (list, i, who, like) => list.map((member, k) => (k === i ? (like ? { ...who, bench: like.bench } : who) : member))
    let nextParty = party
    let nextBox = sheet.box ?? []
    if (at >= 0) nextParty = put(nextParty, at, two, one)
    else nextBox = put(nextBox, boxed, two)
    if (there >= 0) nextParty = put(nextParty, there, one, two)
    else nextBox = put(nextBox, thereBox, one)
    return { ...sheet, party: nextParty, ...(nextBox.length ? { box: nextBox } : {}) }
  }
  if (act === 'fetch') {
    if (boxed < 0 || party.length >= MAX_PARTY) return null
    const back = { ...sheet.box[boxed], bench: fieldedOf(sheet).length >= MAX_FIELDED }
    return { ...sheet, party: [...party, back], box: sheet.box.filter((_, i) => i !== boxed) }
  }
  if (at < 0 && boxed >= 0 && act === 'leave') return { ...sheet, box: sheet.box.filter((_, i) => i !== boxed) }
  if (at < 0) return null
  const member = party[at]
  if (act === 'leave') return { ...sheet, party: party.filter((_, i) => i !== at) }
  if (act === 'store') {
    if (!raisesOn(book) || (sheet.box ?? []).length >= MAX_BOX) return null
    return { ...sheet, party: party.filter((_, i) => i !== at), box: [...(sheet.box ?? []), member] }
  }
  if (act === 'hurt') return member.hurt ? null : set(at, { hurt: true })
  if (act === 'back') return member.hurt ? set(at, { hurt: false }) : null
  if (act === 'bench') return member.bench ? null : set(at, { bench: true })
  if (act === 'field') return member.bench && fieldedOf(sheet).length < MAX_FIELDED ? set(at, { bench: false }) : null
  if (act === 'up') {
    if (at === 0) return null
    const moved = party.slice()
    moved.splice(at - 1, 2, party[at], party[at - 1])
    return { ...sheet, party: moved }
  }
  return null
}

/**
 * 汇合: one of the heroes joins the party with their own sheet, and those who were with them join it too (what has no
 * room stays theirs). → the sheet, or null with no room for them.
 */
function heroJoined(sheet, name) {
  const party = sheet.party ?? []
  if (party.length >= MAX_PARTY) return null
  const { [name]: record, ...heroes } = sheet.heroes
  const joined = [...party, { name, bench: fieldedOf(sheet).length >= MAX_FIELDED }]
  const left = []
  for (const one of record.party ?? []) {
    if (joined.some(member => member.name === one.name)) continue
    if (joined.length >= MAX_PARTY) left.push(one)
    else joined.push({ ...one, bench: one.bench === true || fieldedOf({ party: joined }).length >= MAX_FIELDED })
  }
  joined[party.length] = { ...heroMember(record, name, left), bench: joined[party.length].bench }
  const box = [...(sheet.box ?? []), ...(record.box ?? []).filter(one => !(sheet.box ?? []).some(member => member.name === one.name))].slice(0, MAX_BOX)
  return { ...sheet, party: joined, heroes, ...(box.length ? { box } : {}) }
}

/** One of the party with the skills they fight with said: one with none has those everybody has. */
const skilled = (who, own) => ((who.skills ?? []).length ? who : { ...who, skills: own ? DEFAULT_SKILLS : [COMPANION_SKILL] })

/**
 * 养成: one joins as the kind the name is (a later form's name is one of that kind, come to it already), at the level it
 * was caught at or the one its kind is met at; the player's where nothing says. With no room in the party it is kept apart.
 */
function joinedRaised(sheet, book, name, { caught = null, form = '', level = null, seed = '' } = {}) {
  const said = String(name).trim()
  const who = whoseRow(book, said) ?? said
  const party = sheet.party ?? []
  if ([...party, ...(sheet.box ?? [])].some(member => member.name === who)) return null
  const chain = book.forms?.[who] ?? []
  const at = Math.max(0, chain.findIndex(item => item.name === (form || said)))
  const known = book.companions?.[who] || book.foes?.[who]
  const joins = caught?.level ?? level ?? book.companions?.[who]?.level ?? wildLevel(book, who, at) ?? sheet.level ?? 1
  // One nobody caught is born of the turn it came in; of how the player stood then, where that is not known.
  const birth = caught ?? { level: joins, ...born(seed || [sheet.level, sheet.experience, sheet.life, (sheet.things ?? []).length].join('.'), who) }
  const member = known ? raisedMember(book, who, joins, birth, at) : { ...memberOf(book, who, sheet.level ?? 1), raised: true }
  if (party.length < MAX_PARTY) return { ...sheet, party: [...party, { ...member, bench: fieldedOf(sheet).length >= MAX_FIELDED }] }
  return (sheet.box ?? []).length < MAX_BOX ? { ...sheet, box: [...(sheet.box ?? []), member] } : null
}

/** One of the party in another form of their chain: its name kept, the skills of the form left gone and the new one's come. */
function inForm(who, book, to, own) {
  const first = formsOf(who, book)[0]
  const { form: _was, ...rest } = who
  const skills = skillsInForm(Object.keys(to.skills ?? {}).length || Object.keys(formOf(who, book)?.skills ?? {}).length ? skilled(who, own) : who, book, to)
  // 养成: what it is made of is the new form's, and it comes to it whole.
  const chain = formsOf(who, book)
  const shape = !own && raisesOn(book) && who.raised ? { attributes: reshaped(who.attributes, book, who.name, Math.max(0, chain.indexOf(formOf(who, book))), chain.indexOf(to)), life: who.maxLife, energy: who.maxEnergy } : {}
  const come = { ...rest, ...shape, ...(to === first ? {} : { form: to.name }), skills }
  // 保底: one brought up to a high rank is no less than one caught at it.
  return shape.attributes ? talentRaised(come, leastTalent(book, rankOf(book, who.name, chain.indexOf(to))), book, chain.indexOf(to)) : come
}

/** 临时进化: what one of the party becomes if they take their next form in a fight (battle.js battleSetup), or null. */
function shiftFor(who, book, kinds, own, to = formForFight(who, book)) {
  if (!to) return null
  const as = inForm(who, book, to, own)
  // A second form for a fight only, right after this one (变身 → 强化形态), is taken from it in the same fight.
  const chain = formsOf(who, book)
  const after = chain[chain.indexOf(to) + 1]
  const then = after && fightOnly(after) ? shiftFor(as, book, kinds, own, after) : null
  return { name: to.name, names: as.skills, bonus: fightBonus(bonusOf(as, book)), grown: skillGrowth(as, book, as.skills, kinds), ...(to.type ? { type: to.type } : {}), ...(to.drain ? { drain: true } : {}), ...(then ? { then } : {}) }
}

/** What stands with the player in a fight, in the shape battle.js takes. */
/** What the 特性 of those who fight beside someone are worth to them: effects (growth.js bonusOf). `name` '' for the player. */
export const auraFor = (sheet, book, name = '') => fieldedOf(sheet).filter(member => member.name !== name).flatMap(member => { const trait = book.companions?.[member.name]?.trait; return trait?.party ? trait.effects : [] })

/**
 * 带人去 (shared/sim/bouts.js): one of the card's companions who comes along for one fight and is in no party, at a level of
 * their own: as the card has them, the points of their level on what they are best at. null for one the card does not know.
 */
export function helperOf(book, name, more = 0) {
  const known = companionOf(book, name)
  if (!known) return null
  const level = Math.max(1, Math.min(99, (known.level ?? 1) + more))
  const attributes = { ...known.attributes }
  const best = ATTRIBUTES.map(({ id }) => id).sort((a, b) => attributes[b] - attributes[a]).slice(0, 2)
  for (let points = joiningPoints(book, level, attributes), at = 0; points > 0 && best.some(id => attributes[id] < MAX_ATTRIBUTE); at++) {
    const id = best[at % best.length]
    if (attributes[id] >= MAX_ATTRIBUTE) continue
    attributes[id]++
    points--
  }
  return { ...memberOf(book, known.name), level, attributes, points: 0 }
}

export function alliesFor(sheet, book) {
  return fieldedOf(sheet).map(member => {
    // 群像: one of the heroes fights with the kinds their own opening gave their skills, beside the card's.
    const kinds = member.hero ? { ...(member.self?.own?.kinds ?? {}) } : companionKinds(book, member.name)
    // 类型克制: that of the form they have come to, their own (one tamed keeps what it was), or what the card says of them.
    const type = (formAt(member, book) > 0 ? formOf(member, book)?.type : undefined) ?? member.type ?? companionOf(book, member.name)?.type
    const lift = raisesOn(book) ? liftOf(member.level ?? 1, sheet.level ?? 1, bondOf(member)) : null
    if (!growsOn(book)) return { ...member, kinds, ...(type ? { type } : {}) }
    const shift = shiftFor(member, book, { ...book.skills, ...kinds }, false)
    const form = formAt(member, book) > 0 ? formOf(member, book) : null
    return { ...member, kinds, ...(type ? { type } : {}), ...(form ? { shown: form.name } : {}), ...(lift ? { lift } : {}), ...(book.companions?.[member.name]?.trait?.cue ? { cue: { ...book.companions[member.name].trait.cue, name: book.companions[member.name].trait.name } } : {}), bonus: fightBonus(bonusOf(member, book, auraFor(sheet, book, member.name))), grown: skillGrowth(member, book, member.skills ?? [], { ...book.skills, ...kinds }, auraFor(sheet, book, member.name)), ...(shift ? { shift } : {}) }
  })
}

/** What growth gives the player in a fight, in the shape battle.js takes; nothing on a card that does not count it. */
export function playerGrowth(sheet, book) {
  if (!growsOn(book)) return {}
  const names = sheet.skills.length ? sheet.skills : DEFAULT_SKILLS
  const kinds = Object.fromEntries(names.map(name => [name, book.skills?.[name] ?? skillKindOf(name)]))
  const shift = shiftFor(sheet, book, book.skills ?? {}, true)
  return { grows: true, bonus: fightBonus(bonusOf(sheet, book, auraFor(sheet, book))), grown: skillGrowth(sheet, book, names, kinds, auraFor(sheet, book)), ...(shift ? { shift } : {}) }
}

/** The most life and energy of one who has not grown, kept the first time growth is counted: what a card's own numbers were. */
const baseOf = who => who.grew ?? { life: who.maxLife, energy: who.maxEnergy }

/**
 * One of the party with the most life and energy set to `most`: what was added is theirs at once, what is taken is only a ceiling.
 * For each of life and energy, `how` says: true, as above; 'most', only the most (what is left is the card's, in its
 * variable, and the most is never below it); false, neither (the card keeps the most as well).
 */
function fitted(who, most, { life = true, energy = true } = {}) {
  const out = { ...who }
  if (life === 'most') out.maxLife = Math.max(most.life, out.life)
  else if (life && most.life !== out.maxLife) {
    out.life = most.life > out.maxLife ? out.life + (most.life - out.maxLife) : Math.min(out.life, most.life)
    out.maxLife = most.life
  }
  if (energy === 'most') out.maxEnergy = Math.max(most.energy, out.energy ?? 0)
  else if (energy && most.energy !== out.maxEnergy) {
    out.energy = most.energy > out.maxEnergy ? (out.energy ?? out.maxEnergy) + (most.energy - out.maxEnergy) : Math.min(out.energy ?? most.energy, most.energy)
    out.maxEnergy = most.energy
  }
  return out
}

/** How fitted treats the player's life and energy on a card that keeps some of them itself: the most is the card's only where it keeps the most. */
const fitsFor = bound => {
  const how = (now, most) => (bound.includes(most) ? false : bound.includes(now) ? 'most' : true)
  return { life: how('life', 'maxLife'), energy: how('energy', 'maxEnergy') }
}

/**
 * The sheet with what growth makes of it: the most life and energy of each of the party, from their level and 天赋,
 * and a 天赋 chosen for a companion who has one to choose (unless the card leaves that to the player). The same sheet
 * always comes to the same thing. A card that stopped counting growth gets its numbers back.
 * @param bound - the fields the card keeps itself: those are the card's to say. A card that keeps only how much life
 *   or energy is left still has the most raised here (gear, levels, 天赋, 形态); one that keeps the most keeps it.
 */
export function grownSheet(sheet, book, bound = sheet.bound ?? []) {
  const free = fitsFor(bound)
  if (!growsOn(book)) {
    if (!sheet.grew && !(sheet.party ?? []).some(member => member.grew)) return sheet
    const back = who => {
      if (!who.grew) return who
      const { grew, ...rest } = who
      return fitted(rest, grew, who === sheet ? free : undefined)
    }
    const plain = back(sheet)
    return { ...plain, ...(sheet.party ? { party: sheet.party.map(back) } : {}) }
  }
  sheet = fitGear(sheet, book)
  // `player`: the player, or one of the heroes in the party (群像): their 天赋 are theirs to choose, as the player's are.
  const one = (who, own, player = own) => {
    let grown = { ...(player ? who : raisedFrom(who, book)), grew: baseOf(who) }
    // 养成: what a level brings a creature it grows into by itself, as its kind does.
    if (!player && grown.raised && raisesOn(book) && book.growth?.companions !== 'manual' && grown.points > 0) {
      const { attributes, left } = grownBy(grown.attributes, grown.points, book, grown.name, formAt(grown, book))
      grown = { ...grown, attributes, points: left }
    }
    if (!player && book.growth?.companions !== 'manual') {
      for (let key = perkFor(grown, book); perksOwed(grown, book) > 0 && key; key = perkFor(grown, book)) grown = { ...grown, perks: [...(grown.perks ?? []), key] }
      // 大天赋: a companion who has crossed a rank has one too, chosen the same way.
      for (let key = perkFor(grown, book, true); bigsOwed(grown, book) > 0 && key; key = perkFor(grown, book, true)) grown = { ...grown, perks: [...(grown.perks ?? []), key] }
    }
    // What a 天赋 they have teaches, and the skills of the form they are in, are theirs.
    const taught = [...(perksOn(book) ? (grown.perks ?? []).map(key => perkOf(book, key)?.skill).filter(Boolean) : []), ...Object.keys(formOf(grown, book)?.skills ?? {})]
    const missing = taught.filter((name, i) => !skilled(grown, player).skills.includes(name) && taught.indexOf(name) === i)
    if (missing.length) grown = { ...grown, skills: [...skilled(grown, player).skills, ...missing] }
    return fitted(grown, grownMost(grown, book, grown.grew), own ? free : undefined)
  }
  const player = one(sheet, true)
  return { ...player, ...(sheet.party ? { party: sheet.party.map(member => one(member, false, member.hero === true)) } : {}) }
}

/** What kind a skill by a name is on this card: the player's, one of the companions', or what its name suggests. */
export function skillKindIn(book, name) {
  const theirs = Object.values(book?.companions ?? {}).map(companion => companion?.skills?.[name]).find(kind => SKILLS[kind])
  return SKILLS[book?.skills?.[name]] ? book.skills[name] : theirs ?? skillKindOf(name)
}

/** 技能的附加 as kept: { name: [{ id, size }] }, for whoever on the card has a skill by that name (battle.js cleanAdds). */
function cleanSkillAdds(value, book) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [name, adds] of Object.entries(value).slice(0, MAX_SKILLS)) {
    const kept = cleanAdds(adds, skillKindIn(book, name))
    if (name.trim() && kept.length) out[name.trim().slice(0, 40)] = kept
  }
  return out
}

/** A skill's own numbers as kept: { name: { power?, amount?, rounds?, count?, chance?, cost?, pay?, levels? } } (battle.js cleanTune). */
function cleanSkillTunes(value, book) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [name, tune] of Object.entries(value).slice(0, MAX_SKILLS)) {
    const kept = cleanTune(tune, skillKindIn(book, name))
    if (name.trim() && kept) out[name.trim().slice(0, 40)] = kept
  }
  return out
}

/** 压制技 (plans/38) as kept: { name: { kind, qte, effect, cg?, plain? } }. 以彼之道 is learned, not written. */
function cleanPins(value) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [name, pin] of Object.entries(value).slice(0, 20)) {
    const id = name.trim().slice(0, 40)
    if (!id || id === MIRROR) continue
    const kept = cleanPin(pin, { kinds: HOLD_KIND_IDS, qtes: QTE_TYPES })
    out[id] = { ...kept, qte: kept.qte ?? HOLD_KINDS[kept.kind].qte }
  }
  return out
}

/**
 * Whether a fight of this card has 护体、破防 and 压制 (plans/38): said so, or not said and the card writes 护体 or 压制技
 * (`pins`) of its own. A card from before them, with 擒技 (and `skillHolds`) only, fights as it always did: with the
 * 护体 every tier is given and no 劲路 on its skills, its bosses could hardly be beaten (the player's choice, 2026-12-10).
 */
export function guardOn(book) {
  if (typeof book?.guard === 'boolean') return book.guard
  return Boolean(Object.keys(book?.pins ?? {}).length || Object.keys(book?.guards ?? {}).length || Object.values(book?.foes ?? {}).some(foe => Array.isArray(foe.guard)))
}

/** A 擒技 of the bestiary by its name, or null. */
export function holdNamed(book, name) {
  for (const foe of Object.values(book?.foes ?? {})) {
    const hold = foe.holds?.find(item => item.name === name)
    if (hold) return hold
  }
  return null
}

/**
 * The 压制技 the player knows (plans/38): their skills of the kind `hold`, as the card says each is, and 以彼之道 for each
 * 擒技 they have come to know (领悟). One who knows none has the plain 擒拿手.
 */
export function pinsOf(sheet, book) {
  const kinds = book?.skills ?? {}
  const own = (sheet?.skills ?? []).filter(name => kinds[name] === 'hold').map(name => {
    const written = book.pins?.[name] ?? book.skillHolds?.[name]
    const pin = cleanPin(written, { kinds: HOLD_KIND_IDS, qtes: QTE_TYPES })
    return { name, ...pin, qte: pin.qte ?? HOLD_KINDS[pin.kind].qte }
  })
  const mirrors = Object.entries(cleanInsight(sheet?.insight)).filter(([, points]) => points >= INSIGHT_NEEDS).map(([hold]) => {
    const from = holdNamed(book, hold)
    const kind = from?.kind ?? 'pin'
    return { name: mirrorName(hold), kind, qte: from?.qte ?? HOLD_KINDS[kind].qte, effect: 'mirror', mirror: hold, ...(from?.cg ? { cg: from.cg } : {}) }
  })
  const all = [...own, ...mirrors]
  return all.length ? all : [{ name: PLAIN_PIN, kind: 'pin', qte: 'struggle', effect: 'weaken' }]
}

/** The two 压制技 the player carries into a fight: those they chose, then the first they know. */
export function pinnedOf(sheet, book) {
  const known = pinsOf(sheet, book)
  const chosen = (sheet?.pinned ?? []).map(name => known.find(pin => pin.name === name)).filter(Boolean)
  for (const pin of known) if (chosen.length < MAX_PINNED && !chosen.includes(pin)) chosen.push(pin)
  return chosen.slice(0, MAX_PINNED)
}

/** 擒技: name → { kind, qte, … } for the skills of the kind `hold`; one not said is a 压制. */
function cleanSkillHolds(value, skills) {
  const out = {}
  for (const [name, kind] of Object.entries(skills)) if (kind === 'hold') out[name] = cleanSkillHold(isRecord(value) ? value[name] : null)
  return out
}

function cleanSkills(value) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [name, kind] of Object.entries(value).slice(0, MAX_SKILLS)) if (SKILLS[kind]) out[name.slice(0, 40)] = kind
  return out
}

function cleanItems(value) {
  const out = {}
  if (!isRecord(value)) return out
  for (const [name, effect] of Object.entries(value).slice(0, MAX_THINGS)) {
    // 装备: a thing that is worn (growth.js).
    if (cleanGear(effect, name)) {
      out[name.slice(0, 40)] = cleanGear(effect, name)
      continue
    }
    if (isRecord(effect) && effect.type === TEACH) {
      const skill = typeof effect.skill === 'string' ? effect.skill.trim().slice(0, 40) : ''
      if (skill) out[name.slice(0, 40)] = { type: TEACH, skill, ...(SKILLS[effect.kind] ? { kind: effect.kind } : {}) }
      continue
    }
    if (isRecord(effect) && effect.type === TALENT) {
      out[name.slice(0, 40)] = { type: TALENT }
      continue
    }
    if (!isRecord(effect) || !EFFECTS.includes(effect.type)) continue
    out[name.slice(0, 40)] = { type: effect.type, ...(STRENGTHLESS.has(effect.type) ? {} : { size: STRENGTHS.includes(effect.size) ? effect.size : 'medium' }) }
  }
  return out
}

/** The skills this card's 秘籍 teach, with the kind of each that says one: { name: kind }. */
function taughtByThings(items) {
  const out = {}
  for (const item of Object.values(items)) if (item.type === TEACH && item.kind) out[item.skill] = item.kind
  return out
}

/** What a thing does: as set for this card, else as its name says, else null. */
export function effectOf(book, name) {
  const set = book.items?.[name]
  if (set) return set
  const type = book.tame && TAME_THING.test(name) ? 'tame' : KEYWORDS.find(([word]) => word.test(name))?.[1]
  return type ? { type, size: 'medium' } : null
}

/** 收服道具 the player has: { name, count, size }. */
export const luresOf = (sheet, book) => (sheet.things ?? []).map(thing => ({ name: thing.name, count: thing.count, effect: effectOf(book, thing.name) })).filter(thing => thing.count > 0 && thing.effect?.type === 'tame').map(({ name, count, effect }) => ({ name, count, size: effect.size ?? 'medium' }))

/** 资质道具 the player has: { name, count }. */
export const refinersOf = (sheet, book) => (raisesOn(book) ? (sheet.things ?? []).filter(thing => thing.count > 0 && effectOf(book, thing.name)?.type === TALENT).map(({ name, count }) => ({ name, count })) : [])
/** Those a 资质道具 would do something for, boarded out or not. */
export const refinable = (sheet, book) => (raisesOn(book) ? [...(sheet.party ?? []), ...(sheet.box ?? [])].filter(member => nextTalent(member.talent)) : [])

/** 资质道具 used on one of them. → { sheet, line } or null. */
function refined(sheet, book, op) {
  const who = refinable(sheet, book).find(member => member.name === op.who)
  if (!who || !held(sheet, op.name)) return null
  const now = talentRaised(who, nextTalent(who.talent), book, formAt(who, book))
  const put = list => list.map(member => (member === who ? now : member))
  return {
    sheet: { ...sheet, things: lose(sheet.things, { name: op.name, count: 1 }), ...(sheet.party ? { party: put(sheet.party) } : {}), ...(sheet.box ? { box: put(sheet.box) } : {}) },
    line: `玩家给${op.who}用了${op.name}，已扣除，${op.who}的资质从${talentOf(who.talent).name}提升到${talentOf(now.talent).name}`,
  }
}

/** Whether a thing does anything outside a fight. */
export const usableNow = effect => ['heal', 'energy', 'cure', 'calm', TEACH].includes(effect?.type)

/** Whether using it now would be wasted: what it restores is full, or there is nothing to cure. */
export function nothingToRestore(effect, sheet) {
  if (effect?.type === 'heal') return sheet.life >= sheet.maxLife
  if (effect?.type === 'cure') return !sheet.conditions?.length
  if (effect?.type === 'calm') return sheet.sanity === undefined || sheet.sanity >= sheet.maxSanity
  // 秘籍: one who has the skill already learns nothing from it.
  if (effect?.type === TEACH) return (sheet.skills ?? []).includes(effect.skill)
  return effect?.type === 'energy' && sheet.energy >= sheet.maxEnergy
}

export const rulesOn = book => Boolean(book) && book.level !== 'off'

/**
 * Whether a reply may stop on a mark. An imported preset has its own output format, and 「stop at the mark」
 * can fight it: at the light level it waits to be asked for. A fight has no other way in, so the full level needs it.
 */
export const pausesOn = (book, builtinPreset) => book.level === 'full' || (book.pause ?? builtinPreset)

/** The stops a reply can make at this level. */
export const gateKinds = book => (book.level === 'full' ? ['check', 'battle'] : ['check'])

/** What a mind starts with: a steady one more. */
const startSanity = attributes => Math.min(MAX_SANITY, SANITY_START + (attributes.mind - AVERAGE) * SANITY_PER_MIND)

/** What low sanity does to the mind, while it stays low. */
const strainOf = sheet => (sheet.sanity === undefined ? [] : STRAINS.filter(([share]) => sheet.sanity <= sheet.maxSanity * share).map(([, strain]) => strain).slice(0, 1))

/** The state of the mind in a word, for the model. */
export const sanityWord = sheet => strainOf(sheet)[0]?.name ?? '清醒'

/**
 * The story's first sheet, from what the rule book says the player starts with.
 * @param over - 按角色定开局 (start.js): { level, attributes, skills, own, opening } this chat's player starts with instead.
 */
export function startSheet(book, over = null) {
  const { start, ranks, sanity } = cleanRulebook(book)
  const attributes = over?.attributes ?? cleanRulebook(book).attributes
  const level = over?.level ?? levelOfRank(ranks, start.rank)
  return {
    life: MAX_LIFE,
    maxLife: MAX_LIFE,
    energy: MAX_ENERGY,
    maxEnergy: MAX_ENERGY,
    level,
    experience: 0,
    points: 0,
    attributes,
    things: start.things,
    ...startGear(book, start.things),
    skills: over?.skills ?? start.skills,
    quests: [],
    conditions: [],
    party: startParty(book, level),
    ...(sanity ? { sanity: startSanity(attributes), maxSanity: MAX_SANITY } : {}),
    ...(over?.own ? { own: over.own } : {}),
    ...(over?.startPick ? { startPick: over.startPick } : {}),
  }
}

/** What the player starts wearing: each piece of gear they start with, where there is room for it. */
function startGear(book, things) {
  if (!growsOn(book)) return {}
  const gear = {}
  for (const thing of things) {
    const item = gearOf(book, thing.name)
    for (let n = 0; item && n < thing.count; n++) {
      const slot = freeSlot(gear, item.slot)
      if (slot) gear[slot] = thing.name
    }
  }
  return Object.keys(gear).length ? { gear } : {}
}

/**
 * Gear that came into the player's bag goes on where there is room for it: the 家传遗物 picked in the opening, a sword
 * picked up. One the player took off stays off: only what there is more of than before goes on.
 */
export function wornOnArrival(before, after, book) {
  if (!growsOn(book)) return after
  const had = new Map(before.things.map(thing => [thing.name, thing.count]))
  // What left the bag this turn comes off first, so what came in takes its place (a ring swapped for another).
  const fitted = fitGear(after, book)
  const gear = { ...(fitted.gear ?? {}) }
  let changed = false
  for (const thing of after.things) {
    const item = gearOf(book, thing.name)
    const came = thing.count - (had.get(thing.name) ?? 0)
    for (let n = 0; item && n < came; n++) {
      const slot = freeSlot(gear, item.slot)
      const on = Object.values(gear).filter(name => name === thing.name).length
      if (!slot || thing.count - wornBy(fitted, thing.name, fitted) - on <= 0) break
      gear[slot] = thing.name
      changed = true
    }
  }
  return changed ? grownSheet({ ...fitted, gear }, book) : after
}

/**
 * The book as a chat's player plays it: the kinds and adds of the skills this chat's opening gave them (sheet.own, from
 * 按角色定开局) beside the card's. A skill the card sets itself is as the card says.
 */
export function withOwn(book, sheet) {
  const own = sheet?.own
  if (!own || (!Object.keys(own.kinds ?? {}).length && !Object.keys(own.adds ?? {}).length)) return book
  const adds = { ...(own.adds ?? {}), ...(book.skillAdds ?? {}) }
  return { ...book, skills: { ...(own.kinds ?? {}), ...book.skills }, ...(Object.keys(adds).length ? { skillAdds: adds } : {}) }
}

/** Who is with the player from the start: as many as fight beside them, the rest standing by. */
function startParty(book, level) {
  const clean = cleanRulebook(book)
  return (clean.start.party ?? []).reduce((sheet, name) => partyChanged(sheet, clean, 'join', name, { level: companionOf(clean, name)?.level ?? level }) ?? sheet, { level, party: [] }).party
}

/**
 * 开局的伙伴换了: one who starts with the player is not in the card's own table of the party, and one the card has as a
 * companion is there instead (picked in the opening, a story brought in from elsewhere, rules turned on late). They
 * take the other's place, in the form their row says. Nothing is done where it could be anything else: a row that
 * goes by a name nobody has, more than one who could be meant, one who has come to another form already.
 */
function tableParty(party, book, level, state) {
  const starters = book.start?.party ?? []
  const path = book.bindings?.party
  const rows = path ? partyRows(getPath(state ?? {}, path)) : null
  if (!rows?.length || !starters.length) return party
  const held = rows.map(row => ({ ...row, who: whoseRow(book, row.name) ?? (party.some(member => member.name === row.name) ? row.name : null) }))
  if (held.some(row => !row.who)) return party
  const gone = party.filter(member => starters.includes(member.name) && !held.some(row => row.who === member.name))
  const come = held.filter(row => book.companions?.[row.who] && !starters.includes(row.who) && !party.some(member => member.name === row.who))
  if (gone.length !== 1 || come.length !== 1 || formAt(gone[0], book) > 0) return party
  const [{ who, ...row }] = come
  const joined = { ...memberOf(book, who, gone[0].level ?? level), level: gone[0].level ?? level, experience: gone[0].experience ?? 0, bench: gone[0].bench === true, hurt: gone[0].hurt === true }
  return party.map(member => (member === gone[0] ? asRow(joined, book, row) : member))
}

/** Who a row of the party's table is: one of the card's companions or its bestiary, by their name or a form's. Null for nobody it knows. */
const whoseRow = (book, name) => companionOf(book, name)?.name ?? Object.entries(book.forms ?? {}).find(([owner, chain]) => owner !== PLAYER_FORMS && chain.some(form => form.name === name))?.[0] ?? (book.foes?.[name] ? name : null)

/** One who joins by their row: in the form it goes by or says. */
function asRow(member, book, { name, words }) {
  const to = rowForm(formsOf(member, book), member.name, name, words)
  return to ? inForm(member, book, to, false) : member
}

/** The form a row says: the one it goes by (the first of a chain often has its owner's own name, which says nothing), one it names, or the one at the stage it says. */
const rowForm = (chain, owner, name, words) => chain.find(form => form.name === name && name !== owner) ?? chain.find(form => words.includes(form.name)) ?? chain.find(form => form.stage && words.includes(form.stage)) ?? chain.find(form => form.name === name)

/**
 * Those the reply has just put in the card's own table of the party (过户、契约), whether or not it wrote their marks:
 * they join. Only rows that were not there before, of those the card knows, so nobody let go of comes back and a name
 * the story made up is nobody's. `left`: whom this very turn sent away.
 */
export function joinedByTable(sheet, book, before, after, left = [], seed = '', bar = null) {
  const path = book.bindings?.party
  const was = path ? partyRows(getPath(before ?? {}, path)) : null
  const now = path ? partyRows(getPath(after ?? {}, path)) : null
  if (!was || !now) return sheet
  const there = new Set(was.map(row => whoseRow(book, row.name) ?? row.name))
  const gone = new Set(left.map(name => whoseRow(book, name) ?? name))
  return now.reduce((held, row) => {
    const who = whoseRow(book, row.name)
    // On a card with a venue the table brings in only whom the venue has (shared/sim/house.js partyBar).
    if (!who || there.has(who) || gone.has(who) || bar?.(who)) return held
    if (raisesOn(book)) {
      // In the form its row says: that is what it is, not what it has come to since.
      const to = rowForm(book.forms?.[who] ?? [], who, row.name, row.words)
      return partyChanged(held, book, 'join', who, { form: to?.name ?? '', seed }) ?? held
    }
    const joined = partyChanged(held, book, 'join', who)
    return joined ? { ...joined, party: joined.party.map((member, i) => (i === joined.party.length - 1 ? asRow(member, book, row) : member)) } : held
  }, sheet)
}

/**
 * Those the card's own table of the party has and the party does not, of those the card knows: what a reply left out of
 * its marks, for the player to put right. → names to join by, a later form's where the row says one.
 */
export function leftOut(sheet, book, state) {
  const path = book.bindings?.party
  const rows = path ? partyRows(getPath(state ?? {}, path)) : null
  if (!rows) return null
  const held = new Set([...(sheet.party ?? []), ...(sheet.box ?? [])].map(member => member.name))
  return rows.flatMap(row => {
    const who = whoseRow(book, row.name)
    if (!who || held.has(who)) return []
    held.add(who)
    const to = rowForm(book.forms?.[who] ?? [], who, row.name, row.words)
    return [to && raisesOn(book) && to !== book.forms[who][0] ? to.name : who]
  })
}

/** Whether the card knows somebody by a name: a companion of its, one of its bestiary, or a form of either. */
export const knowsOf = (book, name) => Boolean(whoseRow(book, String(name ?? '').trim()))

/**
 * The sheet as it stands: the story's, with what lives in the card's variables read from them. A variable that
 * no longer reads as it should leaves the last good value, and says so in `broken`.
 * → sheet + { bound, broken }, which `keptSheet` leaves out.
 */
export function sheetOf(book, game, state, { keep = [] } = {}) {
  const cast = castRead(game ?? startSheet(book), book, state)
  const sheet = { conditions: [], ...cast }
  if (resonanceOn(book)) sheet.partners = readPartners(book, state)
  // A story from before there were parties starts with the one the card has now.
  if (!Array.isArray(sheet.party)) sheet.party = startParty(book, sheet.level ?? 1)
  sheet.party = tableParty(sheet.party, book, sheet.level ?? 1, state)
  const bindings = book.bindings ?? {}
  // Turned on in a story under way, it starts now; turned off, it is gone.
  if (book.sanity) {
    sheet.sanity = sheet.sanity ?? startSanity(cleanRulebook(book).attributes)
    sheet.maxSanity = sheet.maxSanity ?? MAX_SANITY
  } else {
    delete sheet.sanity
    delete sheet.maxSanity
  }
  // `keep` is of the one played as `game` has them: one the variables switched to outside the rules reads them all.
  const broken = boundRead(sheet, book, state, bindings, cast.hero === game?.hero ? keep : [])
  // 群像: each of the other heroes, with what their own row of the card's variables says.
  if (sheet.hero) {
    const read = (name, record) => {
      const own = { conditions: [], ...record }
      boundRead(own, book, state, heroBindings(book, name))
      return own
    }
    if (sheet.heroes) sheet.heroes = Object.fromEntries(Object.entries(sheet.heroes).map(([name, record]) => [name, read(name, record)]))
    sheet.party = sheet.party.map(member => {
      if (!member.hero) return member
      const own = read(member.name, memberRecord(member))
      return { ...member, ...Object.fromEntries(FIGHT_FIELDS.filter(key => Object.hasOwn(own, key)).map(key => [key, own[key]])), self: { ...member.self, ...Object.fromEntries(Object.entries(own).filter(([key]) => !FIGHT_FIELDS.includes(key) && key !== 'party')) } }
    })
  }
  return grownSheet({ ...sheet, strain: strainOf(sheet), bound: Object.keys(bindings), broken, named: attributeNames(book) }, book)
}

/**
 * What lives in the card's variables, read into a sheet (changed in place), at the paths `bindings` gives: the player's
 * own, or one of the other heroes'. A variable that no longer reads as it should leaves the last good value. → the
 * fields that did not read.
 */
function boundRead(sheet, book, state, bindings, keep = []) {
  const broken = []
  for (const field of ['life', 'maxLife', 'energy', 'maxEnergy', 'level', 'money', 'money2', ...(book.sanity ? ['sanity'] : [])]) {
    if (!bindings[field]) continue
    const value = numberAt(state, bindings[field])
    if (value === null) broken.push(field)
    else sheet[field] = value
  }
  if (bindings.rank) {
    const words = unwrap(getPath(state ?? {}, bindings.rank))
    if (typeof words === 'string' && words.trim()) sheet.rank = words.trim().slice(0, 40)
    else broken.push('rank')
    // A rank kept in words still says how far along the player is.
    const power = rankPower(book.ranks ?? [], sheet.rank)
    if (power !== null && !bindings.level) sheet.level = power + 1
  }
  // With nothing to say what the most is: the most it has been.
  sheet.maxLife = Math.max(sheet.maxLife, sheet.life)
  sheet.maxEnergy = Math.max(sheet.maxEnergy, sheet.energy)
  if (book.sanity) sheet.maxSanity = Math.max(sheet.maxSanity, sheet.sanity)
  for (const [field, read] of [['things', bagItems], ['quests', questsAt]]) {
    if (!bindings[field]) continue
    const value = read(getPath(state ?? {}, bindings[field]))
    if (value === null) broken.push(field)
    else sheet[field] = value
  }
  // 处境 and 印记 (plans/29): a card's page may have changed them (a 解药 used there). `keep`: those the sheet has as
  // they are, whatever the variable says (settledSheet: a reply wore them off, or its marks changed them).
  for (const field of MARK_FIELDS) {
    if (!bindings[field] || keep.includes(field)) continue
    const value = unwrap(getPath(state ?? {}, bindings[field]))
    if (value && typeof value === 'object') Object.assign(sheet, MARK_READS[field](sheet, value))
  }
  return broken
}

/**
 * 群像 (plans/30): who the heroes are, by the card's variables. Who is played is who they say (one played elsewhere
 * than the sheet has it was switched to outside the rules: the sheet follows, nothing is moved again); each of the
 * others they name has a sheet, a new one the card's opening; one they no longer name is gone, unless in the party.
 * Nobody played is a story of one, and the sheet is as it was.
 */
function castRead(sheet, book, state) {
  if (!heroesOn(book)) return sheet
  const { now, others } = castIn(book, state)
  if (!now) return sheet
  let out = sheet
  if (!out.hero) out = { ...out, hero: now }
  else if (out.hero !== now) {
    const switched = switchedTo(out, book, now)
    // One the sheet does not know: a new one played, the one played before one of the others now; or the same one renamed.
    out = switched ?? (others?.includes(out.hero) ? { ...heroStart(book), ...Object.fromEntries(storyKeys(book).filter(key => Object.hasOwn(out, key)).map(key => [key, out[key]])), hero: now, heroes: { ...(out.heroes ?? {}), [out.hero]: recordOf(out, book) } } : { ...out, hero: now })
  }
  if (!others) return out
  const travelling = new Set((out.party ?? []).filter(member => member.hero).map(member => member.name))
  const heroes = {}
  for (const name of others.slice(0, MAX_HEROES)) if (!travelling.has(name)) heroes[name] = out.heroes?.[name] ?? heroStart(book)
  return { ...out, heroes }
}

/** One of the heroes as the card's opening has them: alone, and with nothing of the story's. */
function heroStart(book) {
  const { party: _party, quests: _quests, ...own } = startSheet(book)
  return { ...own, party: [] }
}

// 处境 and 印记 as a card's variables keep them: how each is read over a sheet, and how it is written.
const MARK_FIELDS = ['plight', 'brands', 'falls']
const MARK_READS = {
  plight: (sheet, value) => ({ conditions: plightRead(sheet.conditions, value) }),
  brands: (sheet, value) => ({ brands: brandsRead(sheet.brands, value) }),
  falls: (sheet, value) => ({ brands: brandsRead(sheet.brands, value, 'falls') }),
}
const MARK_VIEWS = { plight: plightView, brands: brandsView, falls: fallsView }

/** Whether a card's variable says of a 处境 or 印记 field what the sheet has: reading it over the sheet changes nothing. */
function markAgrees(book, sheet, state, field) {
  const value = unwrap(getPath(state ?? {}, book.bindings?.[field] ?? ''))
  if (!value || typeof value !== 'object') return true
  return JSON.stringify(MARK_VIEWS[field]({ ...sheet, ...MARK_READS[field](sheet, value) })) === JSON.stringify(MARK_VIEWS[field](sheet))
}

/**
 * The 处境 and 印记 fields bound to a card's variable that say what the turn began with (`sheet`, as the turn left it
 * before its reply): the reply's own update did not touch them, so what the reply settles of them (one worn off, a
 * 【印记|沉沦】) is to stand over the variable (settledSheet).
 */
export const untouchedMarks = (book, sheet, state) => MARK_FIELDS.filter(field => book.bindings?.[field] && markAgrees(book, sheet, state, field))

/** What the card's variables are told of the 处境 and 印记 a reply settled, where they say otherwise. */
export function marksWrites(book, state, sheet) {
  return MARK_FIELDS.filter(field => book.bindings?.[field] && !markAgrees(book, sheet, state, field)).map(field => ({ op: 'replace', path: book.bindings[field], value: MARK_VIEWS[field](sheet) }))
}

/** A sheet as a reply keeps it: a rank in words is the card's, read again each time. */
export function keptSheet({ bound, broken, rank, strain, named, partners, ...sheet }) {
  return sheet
}

/** The sheet the story has reached along a path: the newest reply that keeps one. */
export function sheetOnPath(path) {
  for (let i = path.length - 1; i >= 0; i--) if (path[i].game) return path[i].game
  return null
}

/** The sheet a turn leaves before its reply has said anything: where the story stood, with what the turn settled. `path` ends with the turn. */
export function turnSheet(book, path) {
  const told = path.slice(0, -1)
  const reply = [...told].reverse().find(node => node.role === 'assistant')
  return applyOps(sheetOf(book, sheetOnPath(told), reply?.state), book, path.at(-1)?.gameOps ?? []).sheet
}

/** An attribute's id from what a mark calls it, or null for a word that is none of them. */
export function attributeOf(word, named = {}) {
  const text = String(word ?? '').trim()
  // The card's own name first: its 速度 is 灵巧, whatever the word list says of it.
  const own = Object.entries(named ?? {}).find(([, name]) => name === text)?.[0]
  return own ?? ATTRIBUTES.find(item => item.name === text || item.words.includes(text))?.id ?? null
}

/** What holds the player back on a roll on this word: [{ name, by }]. A word that is no attribute feels only what is on everything. */
export const ailsFor = (sheet, word) => ailsOn([...(sheet.conditions ?? []), ...(sheet.strain ?? [])], attributeOf(word, sheet.named))

/** What the sheet adds to a roll on this word. A word that is no attribute adds nothing of its own. */
export function modifierFor(sheet, word) {
  const id = attributeOf(word, sheet.named)
  return (id ? modifierOf(sheet.attributes[id]) : 0) - ailsFor(sheet, word).reduce((sum, ail) => sum + ail.by, 0)
}

/** The player's rank in words, '' on a card with none. */
export const rankNow = (sheet, book) => sheet.rank ?? rankAt(book.ranks ?? [], sheet.level ?? 1)

export const dcFor = (dc, difficulty) => clampDc(dc + (DC_SHIFT[difficulty] ?? 0))

/** The thing in the bag a word means: the same name, else one that holds the other (钥匙, 铜钥匙). */
function inBag(sheet, word) {
  if (!word) return null
  return sheet.things.find(thing => thing.name === word) ?? sheet.things.find(thing => thing.name.includes(word) || word.includes(thing.name)) ?? null
}

/** What the bag does for a check: the thing that helps, if it is there; the thing it cannot do without, if it is not. → { aid, lacks } */
export function aidFor(sheet, check) {
  return { aid: inBag(sheet, check.item)?.name ?? '', lacks: check.needs && !inBag(sheet, check.needs) ? check.needs : '' }
}

/** A check as sent by the page: only what a roll needs. */
export function cleanCheck(value) {
  if (!isRecord(value)) return null
  const dc = Number(value.dc)
  const named = field => (typeof value[field] === 'string' && value[field].trim() ? { [field]: value[field].trim().slice(0, 40) } : {})
  return { stat: typeof value.stat === 'string' ? value.stat.trim().slice(0, 40) : '', dc: Number.isFinite(dc) ? clampDc(dc) : DEFAULT_DC, ...named('item'), ...named('needs') }
}

/**
 * A roll on the sheet. `spot` is what makes it this roll and no other (the chat, the reply it follows,
 * the action): the same spot always rolls the same, on the page and on the server.
 */
export function rollCheck(sheet, book, check, ...spot) {
  const dc = dcFor(check.dc, book.difficulty)
  const ails = ailsFor(sheet, check.stat)
  const { aid, lacks } = aidFor(sheet, check)
  const result = judge(rollD20(seedOf(...spot, check.stat, String(check.dc))), modifierFor(sheet, check.stat) + (aid ? AID_BONUS : 0) + checkBonus(sheet, book, attributeOf(check.stat, sheet.named)), dc)
  return { stat: check.stat, ...result, ...(lacks ? { tier: 'fail', lacks } : {}), ...(ails.length ? { ails } : {}), ...(aid ? { aid: { name: aid, by: AID_BONUS } } : {}) }
}

/** The chance a choice is shown with, in percent. */
export function chanceFor(sheet, book, check) {
  const { aid, lacks } = aidFor(sheet, check)
  return lacks ? 0 : chanceOf(modifierFor(sheet, check.stat) + (aid ? AID_BONUS : 0) + checkBonus(sheet, book, attributeOf(check.stat, sheet.named)), dcFor(check.dc, book.difficulty))
}

/** A roll in a line: what a settling turn says it was, for the model and for what comes after a compaction. */
export function checkLine(result) {
  return `掷骰：${result.stat ? `${result.stat} ` : ''}${result.total}，需要 ${result.dc}，${result.lacks ? `缺${result.lacks}，` : ''}${TIER_WORDS[result.tier]}`
}

/**
 * 历练: what a roll that came off leaves on the attribute it was made on, on a card that counts growth:
 * { practice: id, by } to go with the roll's experience, or null. A roll against less than `PRACTICE_DC` teaches nothing.
 */
export function checkPractice(sheet, book, check, result) {
  if (!growsOn(book) || result.lacks || result.dc < PRACTICE_DC) return null
  const by = result.tier === 'crit' ? 2 : result.tier === 'success' ? 1 : 0
  const id = attributeOf(check.stat, sheet.named)
  return by && ATTRIBUTES.some(item => item.id === id) && sheet.attributes[id] < MAX_ATTRIBUTE ? { practice: id, by } : null
}

/** 历练 added to an attribute, and the points of it that come of enough. */
function drilled(sheet, id, by) {
  let value = sheet.attributes[id]
  let held = (sheet.practice?.[id] ?? 0) + by
  while (value < MAX_ATTRIBUTE && held >= practiceNeeds(value)) {
    held -= practiceNeeds(value)
    value += 1
  }
  return { ...sheet, attributes: { ...sheet.attributes, [id]: value }, practice: { ...(sheet.practice ?? {}), [id]: value < MAX_ATTRIBUTE ? held : 0 } }
}

/** What the model is told of a level come by, on a card that counts growth: a rank crossed is a 突破. */
function grewLine(before, after, book) {
  if (!growsOn(book) || (after.level ?? 1) <= (before.level ?? 1)) return ''
  const ranks = Array.isArray(book.ranks) ? book.ranks : []
  const rank = ranks.length ? rankAt(ranks, after.level) : ''
  return rank && rank !== rankAt(ranks, before.level ?? 1) ? `玩家突破到了${rank}，伤势和疲惫一扫而空，叙述里要写出这一刻` : `玩家升到了 ${after.level} 级`
}

/** The experience a roll brings: only where the rules count levels. */
export const checkExperience = (book, result) => (book.level === 'full' ? CHECK_EXPERIENCE[result.tier] ?? 0 : 0)

function gain(things, { name, count }) {
  const held = things.find(thing => thing.name === name)
  if (held) return things.map(thing => (thing === held ? { ...thing, count: thing.count + count } : thing))
  return things.length < MAX_THINGS ? [...things, { name, count }] : things
}

function lose(things, { name, count }) {
  return things.flatMap(thing => {
    if (thing.name !== name) return [thing]
    return thing.count > count ? [{ ...thing, count: thing.count - count }] : []
  })
}

function quest(quests, { status, title, note }) {
  const held = quests.find(item => item.title === title)
  if (held) return quests.map(item => (item === held ? { ...item, status, note: note || item.note } : item))
  return quests.length < MAX_QUESTS ? [...quests, { title, note, status }] : quests
}

/** Where one who was swapped stands now, for the model. */
function swapWords(sheet, book, said) {
  const name = companionOf(book, said)?.name ?? said
  const member = (sheet.party ?? []).find(one => one.name === name)
  if (!member) return `${name}现在寄养着，不在身边`
  return fieldedOf(sheet).includes(member) ? `${name}现在出战` : `${name}现在待命，跟在身边`
}

// What the 队伍 window may do, and what the model is told of it.
const PARTY_ACTS = ['join', 'leave', 'bench', 'field', 'up', 'back', 'store', 'fetch', 'swap']
const PARTY_WORDS = { join: '加入了队伍', leave: '离开了队伍', bench: '这次不上场，在队伍里待命', field: '回到出战的队伍里', up: '在队伍里往前站了一位', back: '伤好了，能上场了', store: '寄养了，不在身边', fetch: '接回了身边', hurt: '负伤，暂时不能上场' }

const SET_OPS = ['life', 'energy', 'sanity']
/**
 * The operations with a number set again and again (a held arrow: 71, 72, 73…) as its last one. A thing used in
 * between keeps the two apart: what it did depends on the first.
 */
export function foldOps(ops) {
  const out = []
  for (const op of ops) {
    if (SET_OPS.includes(op.op)) {
      const used = out.map(item => item.op === 'use').lastIndexOf(true)
      const before = out.map(item => item.op).lastIndexOf(op.op)
      if (before > used) out.splice(before, 1)
    }
    out.push(op)
  }
  return out
}

/** Turn operations as sent by the page: only what is known. */
export function cleanOps(value) {
  if (!Array.isArray(value)) return []
  const out = []
  for (const op of foldOps(value.filter(isRecord)).slice(0, MAX_OPS)) {
    const name = typeof op.name === 'string' ? op.name.trim().slice(0, 40) : ''
    const count = Number.isInteger(op.count) && op.count > 0 ? op.count : 1
    if (op.op === 'use' && name) out.push({ op: 'use', name, ...(typeof op.who === 'string' && op.who.trim() ? { who: op.who.trim().slice(0, 40) } : {}) })
    else if ((op.op === 'gain' || op.op === 'lose') && name) out.push({ op: op.op, name, count })
    else if (SET_OPS.includes(op.op) && Number.isFinite(Number(op.value))) out.push({ op: op.op, value: Math.round(Number(op.value)) })
    else if (op.op === 'quest' && name && ['new', 'done', 'failed'].includes(op.status)) out.push({ op: 'quest', name, status: op.status })
    else if (op.op === 'point' && ATTRIBUTES.some(item => item.id === op.id)) out.push({ op: 'point', id: op.id, ...(typeof op.who === 'string' && op.who.trim() ? { who: op.who.trim().slice(0, 40) } : {}) })
    else if (op.op === 'party' && name && PARTY_ACTS.includes(op.act)) out.push({ op: 'party', act: op.act, name, ...(op.act === 'swap' && typeof op.with === 'string' ? { with: op.with.trim().slice(0, 40) } : {}) })
    else if (op.op === 'mend' && name) out.push({ op: 'mend', name })
    // 压制技 carried (plans/38): two at most.
    else if (op.op === 'pins' && Array.isArray(op.names)) out.push({ op: 'pins', names: op.names.filter(item => typeof item === 'string' && item.trim()).map(item => item.trim().slice(0, 40)).slice(0, MAX_PINNED) })
    // 群像: who is played from this turn on.
    else if (op.op === 'hero' && name) out.push({ op: 'hero', name })
    else if (op.op === 'equip' && name) out.push({ op: 'equip', name, ...(WEAR_SLOTS.includes(op.slot) ? { slot: op.slot } : {}), ...(typeof op.who === 'string' && op.who.trim() ? { who: op.who.trim().slice(0, 40) } : {}) })
    else if (op.op === 'unequip' && WEAR_SLOTS.includes(op.slot)) out.push({ op: 'unequip', slot: op.slot, ...(typeof op.who === 'string' && op.who.trim() ? { who: op.who.trim().slice(0, 40) } : {}) })
    else if (op.op === 'resonance' && name && Array.isArray(op.answers)) out.push({ op: 'resonance', name, answers: op.answers.slice(0, 4) })
    else if (op.op === 'partner' && name) out.push({ op: 'partner', name })
    else if (op.op === 'form') out.push({ op: 'form', ...(typeof op.who === 'string' && op.who.trim() ? { who: op.who.trim().slice(0, 40) } : {}) })
    else if (op.op === 'perk' && (op.skip === true || (typeof op.key === 'string' && op.key.trim()))) out.push({ op: 'perk', ...(op.skip === true ? { skip: true, ...(op.big === true ? { big: true } : {}) } : { key: op.key.trim().slice(0, 41) }), ...(typeof op.who === 'string' && op.who.trim() ? { who: op.who.trim().slice(0, 40) } : {}) })
  }
  return out
}

/** A condition on top of those there are: the same one again is the worse of the two, its days counted from now. */
function ailed(conditions, { name, stat, size }) {
  const before = conditions.find(item => item.name === name)
  const worst = before && AIL_DAYS[before.size] > AIL_DAYS[size] ? before.size : size
  return [...conditions.filter(item => item !== before), { name, stat, size: worst, days: AIL_DAYS[worst], turns: AIL_TURNS[worst] }].slice(-MAX_CONDITIONS)
}

const held = (sheet, name) => sheet.things.find(thing => thing.name === name)?.count ?? 0
const clampTo = (value, most) => Math.max(0, Math.min(most, value))

/** Experience gained, and the levels and points that come of it. A level the card keeps itself is the card's to raise. */
function grow(sheet, experience, book) {
  let { level = 1 } = sheet
  let total = (sheet.experience ?? 0) + experience
  if (!sheet.bound?.includes('level') && !sheet.bound?.includes('rank')) {
    while (total >= levelNeeds(level, book)) {
      total -= levelNeeds(level, book)
      level += 1
    }
  }
  const gained = levelsGive(sheet.level ?? 1, level, book)
  return restored({ ...sheet, level, points: (sheet.points ?? 0) + gained.points, experience: total }, sheet.level ?? 1, book, gained.whole)
}

/**
 * 里程碑 → 奖励: the attribute points the levels from `was` to `level` bring on this card (a card may leave them to
 * 历练 alone, or give more), with those of every few levels, and whether one of those makes whole again.
 */
function levelsGive(was, level, book) {
  const every = perkEveryOf(book)
  const steps = growsOn(book) ? Math.floor(level / every) - Math.floor(was / every) : 0
  const gives = everyGives(book)
  return { points: (level - was) * levelPointsOf(book) + steps * gives.points, whole: steps > 0 && gives.restore }
}

/** Whole again, where the rules keep those numbers. */
const madeWhole = sheet => ({ ...sheet, ...(sheet.bound?.includes('life') ? {} : { life: sheet.maxLife }), ...(sheet.bound?.includes('energy') || sheet.maxEnergy === undefined ? {} : { energy: sheet.maxEnergy }) })

/** 突破: one who has crossed into a new rank, on a card that counts growth, is whole again, where the rules keep those numbers. */
function restored(sheet, was, book, whole = false) {
  const ranks = Array.isArray(book?.ranks) ? book.ranks : []
  if (!growsOn(book) || !ranks.length || sheet.level <= was || rankAt(ranks, sheet.level) === rankAt(ranks, was)) return whole && growsOn(book) ? madeWhole(sheet) : sheet
  // 大天赋: one to choose for each rank crossed, on a card that has 天赋.
  const step = level => Math.min(ranks.length - 1, Math.max(0, Math.floor((level - 1) / STEPS_PER_RANK)))
  const crossed = step(sheet.level) - step(was)
  const gives = rankGives(book)
  const bigs = gives.big ? { bigs: (sheet.bigs ?? 0) + crossed } : {}
  // 里程碑: a card may have a 突破 bring attribute points, and every skill a stage further.
  const points = gives.points && crossed > 0 ? { points: (sheet.points ?? 0) + gives.points * crossed } : {}
  const mastery = { ...(sheet.mastery ?? {}) }
  if (gives.skills) for (let i = 0; i < crossed; i++) for (const name of (sheet.skills ?? []).length ? sheet.skills : DEFAULT_SKILLS) mastery[name] = nextStageAt(mastery[name]) ?? mastery[name]
  const out = { ...sheet, ...bigs, ...points, ...(gives.skills && crossed > 0 ? { mastery } : {}) }
  return whole || rankRestores(book) ? madeWhole(out) : out
}

/** A blow to the mind: at nothing it breaks, and comes back with a madness that wears off like anything else. */
function shaken(sheet, lost) {
  const sanity = sheet.sanity - lost
  if (sanity > 0) return { ...sheet, sanity }
  return { ...sheet, sanity: Math.round(sheet.maxSanity * AFTER_MADNESS), conditions: ailed(sheet.conditions ?? [], MADNESS) }
}

/** A steady mind takes a little less of it, never nothing. */
const shock = (sheet, size) => Math.max(1, SHOCKS[size] - Math.max(0, modifierOf(sheet.attributes.mind)))

/** How often each skill has been used, with a fight's own count added: what 熟练 is read from. */
function practised(who, uses) {
  if (!uses || !Object.keys(uses).length) return who
  const mastery = { ...(who.mastery ?? {}) }
  for (const [name, count] of Object.entries(uses)) if (Number.isInteger(count) && count > 0) mastery[name.slice(0, 40)] = Math.min(MAX_USES, (mastery[name] ?? 0) + count)
  return { ...who, mastery }
}

// How many foes a story keeps the strength of: the oldest are let go.
const MAX_MET = 80

/** The foes a story has met, with those of one more fight: { name: { at, gap, level } }, how each stood when first met. */
function remembered(held = {}, met) {
  const out = { ...held }
  for (const [name, one] of Object.entries(met)) {
    if (!Number.isFinite(one?.at) || !Number.isInteger(one?.gap) || !Number.isInteger(one?.level)) continue
    delete out[name]
    // `worn`: what the party had on when they met, which the foe followed part of and goes on following.
    const worn = Number.isFinite(one.worn?.deal) && Number.isFinite(one.worn?.take) ? { worn: { deal: Math.max(0, Math.min(2, one.worn.deal)), take: Math.max(0, Math.min(2, one.worn.take)) } } : {}
    out[name.slice(0, 40)] = { at: one.at, gap: one.gap, level: one.level, ...worn }
  }
  return Object.fromEntries(Object.entries(out).slice(-MAX_MET))
}

/** 收服: a foe brought down joins the party as what it was (memberOf). Nothing when there is no room, or one by its name is there already. */
function tamed(sheet, book, name, caught = null) {
  return partyChanged(sheet, book, 'join', name, caught ? { caught } : {}) ?? sheet
}

/**
 * 切磋 (encounter.js sparResult): what stays of a bout between friends. Life and energy as they were before it, the
 * conditions as they were but what it cured, no 印记; what was used up is gone, what was practised counts, and the
 * day's first is worth experience (`sparDay` remembers the day, so the next that day is not).
 */
function afterSpar(sheet, op, book) {
  const things = Object.entries(op.used).reduce((left, [name, count]) => lose(left, { name, count }), sheet.things)
  const grows = growsOn(book)
  const earned = (who, experience) => (grows ? Math.round(experience * (1 + bonusOf(who, book).gain)) : experience)
  const conditions = (sheet.conditions ?? []).filter(item => !op.cured?.includes(item.name))
  const party = (sheet.party ?? []).map(member => {
    const fought = op.party?.find(item => item.name === member.name)
    if (!fought) return member
    const worth = raisesOn(book) && member.raised ? op.experience * catchUp(member.level ?? 1, sheet.level ?? 1) : op.experience
    return grow(practised(member, grows ? fought.uses : null), earned(member, fought.fell ? Math.floor(worth / 2) : Math.round(worth)), book)
  })
  const day = Number.isInteger(op.sparDay) && op.sparDay > 0 ? { sparDay: op.sparDay } : {}
  const settled = practised({ ...sheet, things, conditions, ...day, ...(sheet.party ? { party } : {}), ...(grows && op.met ? { met: remembered(sheet.met, op.met) } : {}) }, grows ? op.uses : null)
  return grow(settled, earned(sheet, op.experience), book)
}

/** A fight's outcome on the sheet: nothing changed until now, whatever it took. */
function afterFight(sheet, op, book = {}) {
  if (op.spar) return afterSpar(sheet, op, book)
  const things = Object.entries(op.used).reduce((left, [name, count]) => lose(left, { name, count }), sheet.things)
  // 成长: what was won is worth more to one who learns faster, and one who mends faster is the better for it at once.
  const grows = growsOn(book)
  const earned = (who, experience) => (grows ? Math.round(experience * (1 + bonusOf(who, book).gain)) : experience)
  const mended = (who, left) => (grows && op.over === 'won' ? Math.min(who.maxLife, left + Math.round(who.maxLife * bonusOf(who, book).mend)) : left)
  // 指挥: one who led from behind was not struck: a fight lost is their companions' to bear.
  const beaten = op.over === 'lost' && !op.commanded
  const life = beaten ? Math.max(1, Math.round(sheet.maxLife * AFTER_DEFEAT)) : op.commanded ? sheet.life : mended(sheet, op.life)
  const energy = sheet.bound?.includes('energy') ? op.energy : sheet.energy
  const left = (sheet.conditions ?? []).filter(item => !op.cured?.includes(item.name))
  // 沦陷 (plans/29): a 处境 in place of 重伤; a foe beaten that had left one takes a 层 off it.
  const fallen = op.fell ? plightAdded(left, op.fell, MAX_CONDITIONS) : plightEased(left, op.eased)
  const conditions = [...(beaten && !op.fell ? [DEFEATED] : []), ...(op.rallied ? [RALLIED] : [])].reduce(ailed, fallen)
  const party = (sheet.party ?? []).map(member => {
    const fought = op.party?.find(item => item.name === member.name)
    // 养成: those who stood by learn from it too, and what it is worth to each goes by how far along they are.
    const raises = raisesOn(book) && member.raised
    const worth = raises ? op.experience * catchUp(member.level ?? 1, sheet.level ?? 1) : op.experience
    if (!fought) return raises && op.over !== 'lost' && !member.hurt ? grow(member, earned(member, Math.round(worth * BENCH_SHARE)), book) : member
    const life = op.over === 'lost' ? Math.max(1, Math.round(member.maxLife * AFTER_DEFEAT)) : mended(member, Math.max(1, Math.min(member.maxLife, fought.life)))
    // Those who fell get half of what the fight was worth. 羁绊: a fight won beside the player is one more between them,
    // and a step of it may bring attribute points on a card that says so.
    const bond = grows && op.over === 'won' ? Math.min(MAX_USES, (member.bond ?? 0) + 1) : null
    const stepped = bond !== null && bondOf({ bond }) > bondOf(member) ? bondPointsOf(book) : 0
    return grow(practised({ ...member, life, ...(bond !== null ? { bond } : {}), ...(stepped ? { points: (member.points ?? 0) + stepped } : {}) }, grows ? fought.uses : null), earned(member, op.over === 'lost' ? 0 : fought.fell ? Math.floor(worth / 2) : Math.round(worth)), book)
  })
  // 印记: one more 层 for a fight lost to a foe that could hold the player; each fight given in to is one fall more.
  const marked = op.brand ? branded(sheet.brands, { ...op.brand, layers: 1, falls: op.gave ? 1 : 0 }).brands : sheet.brands
  // 领悟 (plans/38): what breaking free of a 擒技, and 降服 one who has it, taught.
  const insight = op.insight ? insightAdded(sheet.insight, op.insight).insight : null
  const settled = practised({ ...sheet, things, life, energy, conditions, ...(marked?.length ? { brands: marked } : {}), ...(insight ? { insight } : {}), ...(sheet.party ? { party } : {}), ...(grows && op.met ? { met: remembered(sheet.met, op.met) } : {}) }, grows ? op.uses : null)
  const after = op.tamed ? tamed(settled, book, op.tamed, op.caught) : settled
  return grow(op.shock && sheet.sanity !== undefined ? shaken(after, op.shock) : after, earned(sheet, op.experience), book)
}

/** A 天赋 taken, or passed over for points, by the player or one of the party. → { sheet, line } or null. */
function perkTaken(sheet, book, op) {
  const at = op.who ? (sheet.party ?? []).findIndex(member => member.name === op.who) : -1
  const who = op.who ? sheet.party?.[at] : sheet
  if (!who || (op.skip ? !(op.big ? bigsOwed(who, book) : perksOwed(who, book)) : !canTake(who, book, op.key, { rolls: !op.who }))) return null
  const skipped = op.big ? { bigSkips: (who.bigSkips ?? 0) + 1 } : { perkSkips: (who.perkSkips ?? 0) + 1 }
  const changed = op.skip ? { ...who, ...skipped, points: (who.points ?? 0) + SKIP_POINTS } : { ...who, perks: [...(who.perks ?? []), op.key] }
  const after = op.who ? { ...sheet, party: sheet.party.map((member, i) => (i === at ? changed : member)) } : changed
  return { sheet: after, line: op.skip ? '' : `${op.who ?? '玩家'}有了新的${wordFor(book, 'perk')}「${perkOf(book, op.key).name}」` }
}

/** 进化: the player or one of the party comes to the next form of their chain, with all it asks for met. → { sheet, line } or null. */
function evolved(sheet, book, op) {
  const at = op.who ? (sheet.party ?? []).findIndex(member => member.name === op.who) : -1
  const who = op.who ? sheet.party?.[at] : sheet
  const to = who ? formReady(who, book, sheet.things) : null
  if (!to) return null
  const changed = inForm(who, book, to, !op.who)
  const after = op.who ? { ...sheet, party: sheet.party.map((member, i) => (i === at ? changed : member)) } : changed
  return { sheet: after, line: `${op.who ?? '玩家'}${wordFor(book, 'evolve')}成了「${to.name}」${to.stage ? `（${to.stage}）` : ''}，接下来的叙述里按新的${wordFor(book, 'form')}写` }
}

/** 【进化】: the story puts one of the party into a form of their chain, whatever it asks for; the first is the way back. */
function formed(sheet, book, mark) {
  const party = sheet.party ?? []
  const named = mark.who ? companionOf(book, mark.who)?.name ?? mark.who : null
  // Said of nobody, it is whoever has a form by that name: the player first.
  const has = who => formsOf(who, book).some(form => form.name === mark.name)
  const at = named ? party.findIndex(member => member.name === named) : has(sheet) ? -1 : party.findIndex(has)
  const who = at >= 0 ? party[at] : named && !['玩家', '你', '{{user}}'].includes(named) ? null : sheet
  const to = who ? formsOf(who, book).find(form => form.name === mark.name) : null
  if (!to || formOf(who, book) === to) return sheet
  const changed = inForm(who, book, to, at < 0)
  return at >= 0 ? { ...sheet, party: party.map((member, i) => (i === at ? changed : member)) } : changed
}

/** How many of a thing are worn by the party, but for one of them. */
const wornBy = (sheet, name, but) => [sheet, ...(sheet.party ?? []).filter(one => !one.hero)].filter(one => one !== but).reduce((sum, one) => sum + Object.values(one.gear ?? {}).filter(worn => worn === name).length, 0)

/** 装备 put on or taken off, by the player or one of the party. → { sheet, line } or null. */
function geared(sheet, book, op) {
  if (!growsOn(book)) return null
  const at = op.who ? (sheet.party ?? []).findIndex(member => member.name === op.who) : -1
  const who = op.who ? sheet.party?.[at] : sheet
  if (!who) return null
  const gear = { ...(who.gear ?? {}) }
  if (op.op === 'unequip') {
    if (!gear[op.slot]) return null
    delete gear[op.slot]
  } else {
    const item = gearOf(book, op.name)
    if (!item) return null
    // There has to be one to spare: what another of the party has on is theirs. One of the heroes (群像) wears from their own bag.
    const spare = who.hero ? (who.self?.things ?? []).find(thing => thing.name === op.name)?.count ?? 0 : held(sheet, op.name) - wornBy(sheet, op.name, who)
    // Where: the place asked for; else the one for its kind, or the second charm place while the first has another on.
    const slot = op.slot && slotFits(op.slot, item.slot) ? op.slot : gear[item.slot] && gear[item.slot] !== op.name ? freeSlot(gear, item.slot) ?? item.slot : item.slot
    const elsewhere = Object.entries(gear).filter(([at, name]) => at !== slot && name === op.name).length
    if (gear[slot] === op.name || spare - elsewhere <= 0) return null
    gear[slot] = op.name
  }
  const { gear: _was, ...bare } = who
  const changed = Object.keys(gear).length ? { ...bare, gear } : bare
  const after = op.who ? { ...sheet, party: sheet.party.map((member, i) => (i === at ? changed : member)) } : changed
  return { sheet: after, line: op.op === 'equip' ? `${op.who ?? '玩家'}装备了「${op.name}」` : '' }
}

/** Gear nobody has any more comes off: a thing lost, given away, or no longer gear on this card. The player's first, then the others'. */
function fitGear(sheet, book) {
  const left = new Map(sheet.things.map(thing => [thing.name, thing.count]))
  // 群像: one of the heroes in the party wears what is in their own bag.
  const fit = (who, bag = who.hero ? new Map((who.self?.things ?? []).map(thing => [thing.name, thing.count])) : left) => {
    if (!who.gear) return who
    const gear = {}
    for (const [slot, name] of Object.entries(who.gear)) {
      if (!slotFits(slot, gearOf(book, name)?.slot) || !(bag.get(name) > 0)) continue
      bag.set(name, bag.get(name) - 1)
      gear[slot] = name
    }
    if (Object.keys(gear).length === Object.keys(who.gear).length) return who
    const { gear: _was, ...bare } = who
    return Object.keys(gear).length ? { ...bare, gear } : bare
  }
  const player = fit(sheet)
  const party = sheet.party?.map(member => fit(member))
  return player === sheet && (!party || party.every((member, i) => member === sheet.party[i])) ? sheet : { ...player, ...(party ? { party } : {}) }
}

/** One operation on the sheet: { sheet, line } (what the model is told), or null when it cannot be done now. */
function applyOp(sheet, book, op) {
  if (op.op === 'battle') {
    const after = afterFight(sheet, op, book)
    return { sheet: after, line: [grewLine(sheet, after, book), doomLine(sheet, after), insightLine(sheet, after)].filter(Boolean).join('；') }
  }
  if (op.op === 'grow') {
    const grown = grow(sheet, growsOn(book) ? Math.round(op.experience * (1 + bonusOf(sheet, book).gain)) : op.experience, book)
    const learns = growsOn(book) && ATTRIBUTES.some(item => item.id === op.practice) && grown.attributes[op.practice] < MAX_ATTRIBUTE
    return { sheet: learns ? drilled(grown, op.practice, op.by === 2 ? 2 : 1) : grown, line: grewLine(sheet, grown, book) }
  }
  // 歇一夜 (shared/sim/engine.js): the venue closes for the night, on a card that keeps life or 气力 itself and so has no night of the rules' own.
  if (op.op === 'rest') {
    const up = (field, most, share) => (sheet.bound?.includes(field) && Number.isFinite(sheet[field]) ? Math.min(Math.max(sheet[most], sheet[field]), sheet[field] + Math.round(sheet[most] * share)) : sheet[field])
    const after = { ...sheet, life: up('life', 'maxLife', op.life), energy: up('energy', 'maxEnergy', op.energy) }
    return after.life === sheet.life && after.energy === sheet.energy ? null : { sheet: after, line: '' }
  }
  if (op.op === 'perk') return perkTaken(sheet, book, op)
  if (op.op === 'resonance' || op.op === 'partner') return learnResonance(sheet, book, op)
  if (op.op === 'form') return evolved(sheet, book, op)
  if (op.op === 'point' && op.who) {
    const item = ATTRIBUTES.find(attribute => attribute.id === op.id)
    const at = (sheet.party ?? []).findIndex(member => member.name === op.who)
    const member = sheet.party?.[at]
    if (!member?.points || member.attributes[op.id] >= (member.raised && raisesOn(book) ? RAISED_MOST : MAX_ATTRIBUTE)) return null
    const party = sheet.party.map((one, i) => (i === at ? { ...one, points: one.points - 1, attributes: { ...one.attributes, [op.id]: one.attributes[op.id] + 1 } } : one))
    return { sheet: { ...sheet, party }, line: `玩家给${member.name}的${item.name}加了 1 点` }
  }
  if (op.op === 'party') {
    const after = partyChanged(sheet, book, op.act, op.name, op.with ? { with: op.with } : {})
    // Who comes and who goes, each said: told only that two changed places, a model takes them the other way round.
    if (after && op.act === 'swap') return { sheet: after, line: [op.name, op.with].map(name => swapWords(after, book, name)).join('，') }
    return after ? { sheet: after, line: heroPartyLine(sheet, after, op) ?? `${companionOf(book, op.name)?.name ?? op.name}${PARTY_WORDS[op.act]}` } : null
  }
  if (op.op === 'hero') {
    const after = switchedTo(sheet, book, op.name)
    return after ? { sheet: after, line: switchLine(sheet, after) } : null
  }
  if (op.op === 'point') {
    const item = ATTRIBUTES.find(attribute => attribute.id === op.id)
    if (!sheet.points || sheet.attributes[op.id] >= MAX_ATTRIBUTE) return null
    return { sheet: { ...sheet, points: sheet.points - 1, attributes: { ...sheet.attributes, [op.id]: sheet.attributes[op.id] + 1 } }, line: `玩家把 1 点加到${item.name}` }
  }
  if (op.op === 'equip' || op.op === 'unequip') return geared(sheet, book, op)
  if (op.op === 'use') {
    const effect = effectOf(book, op.name)
    if (effect?.type === TALENT) return refined(sheet, book, op)
    if (!held(sheet, op.name) || !usableNow(effect)) return null
    const after = { ...sheet, things: lose(sheet.things, { name: op.name, count: 1 }) }
    if (effect.type === TEACH) {
      if (nothingToRestore(effect, sheet)) return null
      // One who had none of their own fought with the rules' two: those stay theirs beside the new one.
      return { sheet: { ...after, skills: [...skilled(sheet, true).skills, effect.skill] }, line: `玩家研习了${op.name}，已扣除，学会了${wordFor(book, 'skill')}「${effect.skill}」` }
    }
    if (effect.type === 'calm') {
      if (nothingToRestore(effect, sheet)) return null
      const sanity = Math.min(sheet.maxSanity, sheet.sanity + CALM[effect.size ?? 'medium'])
      return { sheet: { ...after, sanity }, line: `玩家使用了${op.name}，已扣除，理智 +${sanity - sheet.sanity}` }
    }
    if (effect.type === 'cure') {
      if (!sheet.conditions?.length) return null
      const cured = worstAil(sheet.conditions)
      return { sheet: { ...after, conditions: sheet.conditions.filter(item => item !== cured) }, line: `玩家使用了${op.name}，已扣除，${cured.name}好了` }
    }
    if (effect.type === 'heal') {
      const life = Math.min(sheet.maxLife, sheet.life + Math.round(sheet.maxLife * HEAL[effect.size]))
      return { sheet: { ...after, life }, line: `玩家使用了${op.name}，已扣除，生命 +${life - sheet.life}` }
    }
    const energy = Math.min(sheet.maxEnergy, sheet.energy + Math.round(sheet.maxEnergy * ENERGY[effect.size]))
    return { sheet: { ...after, energy }, line: `玩家使用了${op.name}，已扣除，气力 +${energy - sheet.energy}` }
  }
  if (op.op === 'gain') return { sheet: { ...sheet, things: gain(sheet.things, op) }, line: `背包里多了${op.name}×${op.count}` }
  if (op.op === 'lose') return held(sheet, op.name) ? { sheet: { ...sheet, things: lose(sheet.things, op) }, line: `背包里少了${op.name}×${Math.min(op.count, held(sheet, op.name))}` } : null
  if (op.op === 'quest') return { sheet: { ...sheet, quests: quest(sheet.quests, { status: op.status, title: op.name, note: '' }) }, line: `任务「${op.name}」：${{ new: '进行中', done: '已完成', failed: '已失败' }[op.status]}` }
  if (op.op === 'pins') return { sheet: { ...sheet, pinned: op.names }, line: op.names.length ? `玩家把压制技换成了${op.names.map(item => `「${item}」`).join('、')}` : '' }
  if (op.op === 'mend') return sheet.conditions?.some(item => item.name === op.name) ? { sheet: { ...sheet, conditions: sheet.conditions.filter(item => item.name !== op.name) }, line: `${op.name}好了` } : null
  if (op.op === 'sanity' && sheet.sanity === undefined) return null
  const most = { life: sheet.maxLife, energy: sheet.maxEnergy, sanity: sheet.maxSanity }[op.op]
  return { sheet: { ...sheet, [op.op]: clampTo(op.value, most) }, line: `${FIELD_WORDS[op.op]}改为 ${clampTo(op.value, most)}` }
}

/** 群像: what the model is told of a switch: whose story it writes from now on, and where the one before stays. */
function switchLine(before, after) {
  const stays = (after.party ?? []).some(member => member.hero && member.name === before.hero) ? `${before.hero}还在队伍里同行` : `${before.hero}留在原处，之后切回来接着写`
  return `视角切换到了${after.hero}：从这一轮起写${after.hero}这条线，玩家扮演${after.hero}；${stays}`
}

/** 群像: what the model is told of one of the heroes meeting up with the one played, or going their own way. Null for anyone else. */
function heroPartyLine(before, after, op) {
  const was = (before.party ?? []).find(member => member.hero && member.name === op.name)
  if (op.act === 'leave' && was) return `${op.name}离开了队伍，走自己那条线去了（之后玩家可以切过去扮演${op.name}）`
  if (op.act === 'join' && Object.hasOwn(before.heroes ?? {}, op.name)) return `${op.name}和玩家汇合，加入了队伍（带着自己的等级、本事和行囊）`
  return null
}

/**
 * 坏结局 a reply came to by the story (a 【印记|沉沦】 written in it), for the model in the turn after, as a fight's is
 * told in its own turn: '' for none. `path` ends with the reply; one a fight of its turn came to was told already.
 */
export function doomReached(book, path) {
  const reply = path.at(-1)
  if (reply?.role !== 'assistant' || !reply.game || path.at(-2)?.role !== 'user') return ''
  const before = turnSheet(book, path.slice(0, -1))
  const after = sheetOf(book, reply.game, reply.state)
  // 群像: a reply that turned to another of the heroes is weighed against how that one began the turn.
  const was = before.hero && after.hero && after.hero !== before.hero ? switchedTo(before, book, after.hero) ?? before : before
  return doomLine(was, after)
}

/** 印记: one that has just come to its bad end, for the model (the card's story takes it from there). */
/** 领悟 (plans/38): how far each 擒技 came, and one come to be known now, for the model. */
function insightLine(before, after) {
  const now = after.insight ?? {}
  return Object.entries(now).filter(([name, points]) => points !== (before.insight?.[name] ?? 0)).map(([name, points]) => (points >= INSIGHT_NEEDS && (before.insight?.[name] ?? 0) < INSIGHT_NEEDS ? `玩家悟透了「${name}」，学会了以彼之道：之后能用这一招反制别人` : `玩家对「${name}」的领悟 ${points}/${INSIGHT_NEEDS}`)).join('；')
}

function doomLine(before, after) {
  const fresh = (after.brands ?? []).find(item => item.doom && !(before.brands ?? []).some(was => was.name === item.name && was.doom))
  return fresh ? `玩家的「${fresh.name}」已经深到${fresh.layers}层，而且一再自甘沉沦：坏结局「${fresh.name}」的条件满足了，照卡里这条线的写法往坏结局走` : ''
}

// What of the 队伍 window brings someone into the party, or into the fight.
const PARTY_ENTERS = ['join', 'field', 'fetch', 'swap']
/** Why a reason of the venue's keeps someone already in the party out of a fight too (shared/sim/house.js barsField says the same). */
const BARS_FIELD = ['left', 'run', 'held']

/**
 * 入队 on a card with a venue (shared/sim/house.js partyBar): whom a change to the party would bring into it, or into
 * the fight, that the venue does not let: { name, why }, or null. One of the heroes (群像) is nobody's staff.
 * @param bar - name → '' | 'stranger' | 'beast' | 'left' | 'run' | 'held'
 */
function partyBarred(before, after, op, bar) {
  if (!PARTY_ENTERS.includes(op.act) || (op.act === 'join' && Object.hasOwn(before.heroes ?? {}, String(op.name ?? '').trim()))) return null
  const held = new Set([...(before.party ?? []), ...(before.box ?? [])].map(member => member.name))
  const fought = new Set(fieldedOf(before).map(member => member.name))
  for (const member of after.party ?? []) {
    if (member.hero) continue
    const why = held.has(member.name) && fought.has(member.name) ? '' : bar(member.name)
    if (!why) continue
    if (!held.has(member.name)) return { name: member.name, why }
    if (BARS_FIELD.includes(why) && fieldedOf(after).includes(member)) return { name: member.name, why }
  }
  return null
}

/**
 * 【同伴|加入】 the venue would not have: whom a reply said joined that is not in the party, with why (partyBar), for the
 * next turn to tell the model. Only names the sheet does not have: one who is in it joined.
 */
export function joinsTurnedAway(sheet, book, marks, bar) {
  if (!bar) return []
  const held = new Set([...(sheet.party ?? []), ...(sheet.box ?? [])].map(member => member.name))
  const out = []
  for (const mark of marks) {
    if (mark.kind !== 'party' || mark.act !== 'join') continue
    const name = companionOf(book, mark.name)?.name ?? String(mark.name ?? '').trim()
    if (!name || held.has(name) || name === sheet.hero || Object.hasOwn(sheet.heroes ?? {}, name) || out.some(one => one.name === name)) continue
    const why = bar(name)
    if (why) out.push({ name, why })
  }
  return out
}

/**
 * The turn's operations on the sheet, in order; one that cannot be done is left out.
 * @param bar - on a card with a venue, why someone may not join the party or the fight (shared/sim/house.js partyBar): name → reason or ''.
 * → { sheet, ops (those done), lines (for the model), spent (things used up), dropped, barred (those of `dropped` the venue would not have: { op, name, why }) }
 */
export function applyOps(sheet, book, ops, { bar = null } = {}) {
  const done = { sheet, ops: [], lines: [], spent: [], dropped: [], barred: [] }
  for (const op of ops) {
    const result = applyOp(done.sheet, book, op)
    // 入队 on a card with a venue: only whom the venue lets (`bar`).
    const why = result && bar && op.op === 'party' ? partyBarred(done.sheet, result.sheet, op, bar) : null
    if (why) done.barred.push({ op, ...why })
    if (!result || why) {
      done.dropped.push(op)
      continue
    }
    done.sheet = result.sheet
    done.ops.push(op)
    if (result.line) done.lines.push(result.line)
    if (op.op === 'use' || op.op === 'lose') done.spent.push(op.name)
    if (op.op === 'battle') for (const [name, count] of Object.entries(op.used)) done.spent.push(...Array(count).fill(name))
  }
  // A level or a 天赋 gained just now is felt at once; gear won just now goes on where there is room.
  if (done.ops.length) done.sheet = collectResonances(wornOnArrival(sheet, grownSheet(done.sheet, book), book), book)
  return done
}

// What a row of the party's table says of one who is in the fight, and of one who is not.
const FIELDED_WORD = '出战'
const BENCHED_WORD = '待命'
// The words a row may hold it in: the last is a model's own, for one boarded out.
const BOXED_WORD = '寄养'
const PLACE_WORDS = [FIELDED_WORD, BENCHED_WORD, BOXED_WORD]
// A row's word for one hurt, which only the story and the fights change (never written over by a move).
const HURT_WORD = '负伤'
// How deep in a card's variables one of the party's own row is looked for (魔宠.火芽兽, 主角.队伍.火芽兽).
const ROW_DEPTH = 3
const ROW_NAMES = ['name', '名称', '名字', '姓名']
const isRow = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const pointer = keys => `/${keys.map(key => String(key).replace(/~/g, '~0').replace(/\//g, '~1')).join('/')}`

/** The rows of a card's variables that go by one of these names, as { name, keys, row }: a table's, or a list's with a name in each. */
function rowsNamed(state, names) {
  const out = []
  const look = (value, keys) => {
    const list = Array.isArray(value)
    for (const [key, item] of list ? value.map((one, i) => [i, one]) : Object.entries(value)) {
      if (item === null || typeof item !== 'object' || String(key).startsWith('$')) continue
      const name = list ? ROW_NAMES.map(field => item[field]).find(one => typeof one === 'string')?.trim() : key
      if (isRow(item) && names.includes(name)) out.push({ name, keys: [...keys, key], row: item })
      else if (keys.length + 1 < ROW_DEPTH) look(item, [...keys, key])
    }
  }
  if (isRow(state)) look(state, [])
  return out
}

/**
 * 形态 come to for good, in the card's own variables: where one of the party has a row by their name there, what it
 * holds of their chain (its 阶位 or its form's name) follows. Told of by its words alone, so a card needs no binding
 * for it, and nothing that is not a word of that very chain is touched. The row may go by a form's name where the
 * story renamed it; one by their own name comes first.
 */
export function formWrites(book, state, before, after) {
  const writes = []
  for (const member of after?.party ?? []) {
    const chain = formsOf(member, book)
    const was = (before?.party ?? []).find(one => one.name === member.name)
    if (!chain.length || formAt(member, book) === (was ? formAt(was, book) : 0)) continue
    const to = formOf(member, book)
    const stages = chain.map(form => form.stage).filter(Boolean)
    const names = chain.map(form => form.name)
    const found = rowsNamed(state, [member.name, ...names])
    const own = found.filter(one => one.name === member.name)
    for (const { keys, row } of own.length ? own : found) {
      for (const [key, value] of Object.entries(row)) {
        if (typeof value !== 'string' || ROW_NAMES.includes(key)) continue
        const said = value.trim()
        const now = stages.includes(said) ? to.stage : names.includes(said) ? to.name : null
        if (now && now !== said) writes.push({ op: 'replace', path: pointer([...keys, key]), value: now })
      }
    }
  }
  // 出战、待命: one who was moved, in or out of the fight or boarded out, in a row that says one of the two words.
  const where = (sheet, name) => { const party = sheet?.party ?? []; return party.some(one => one.name === name) ? (fieldedOf(sheet).some(one => one.name === name) ? FIELDED_WORD : BENCHED_WORD) : (sheet?.box ?? []).some(one => one.name === name) ? BENCHED_WORD : '' }
  for (const member of [...(after?.party ?? []), ...(after?.box ?? [])]) {
    if (!raisesOn(book) || member.hurt) continue
    const was = where(before, member.name)
    const now = where(after, member.name)
    if (!was || was === now) continue
    const names = formsOf(member, book).map(form => form.name)
    const found = rowsNamed(state, [member.name, ...names])
    const own = found.filter(one => one.name === member.name)
    for (const { keys, row } of own.length ? own : found) {
      for (const [key, value] of Object.entries(row)) if (PLACE_WORDS.includes(value) && value !== now && !ROW_NAMES.includes(key)) writes.push({ op: 'replace', path: pointer([...keys, key]), value: now })
    }
  }
  return [...writes, ...tableWrites(book, state, before, after)]
}

/**
 * The card's own table of the party (bindings.party, rows by name) kept as the party is, every turn, so the card's
 * status bar shows what the 契约晶板 does: a beast's 阶位 the model changed on its own goes back to the stage it is at;
 * a beast of the party with no row gets one, in the shape the other rows have; one let go this very turn loses its
 * row. Only beasts (a chain of forms, or the bestiary): people who fight beside the player are no rows of it. A row
 * the model added for a beast the card knows has already joined (joinedByTable); a name nobody knows is left alone.
 */
function tableWrites(book, state, before, after) {
  const path = book.bindings?.party
  const table = path ? getPath(state ?? {}, path) : null
  if (!table || typeof table !== 'object' || Array.isArray(table)) return []
  const rows = Object.entries(table).filter(([key, row]) => !key.startsWith('$') && isRow(row))
  if (!rows.length) return []
  const base = String(path).split('.').filter(Boolean)
  // Some battle companions have a separate story record, outside the bound creature table.
  const isBeast = member => book.foes?.[member.name]?.syncParty !== false && (formsOf(member, book).length > 0 || Boolean(book.foes?.[member.name]))
  const held = sheet => [...(sheet?.party ?? []), ...(sheet?.box ?? [])].filter(isBeast)
  const now = held(after)
  const whose = name => whoseRow(book, name) ?? name
  const stages = new Set(Object.values(book.forms ?? {}).flat().map(form => form.stage).filter(Boolean))
  const typeNames = new Set(Object.keys(book.types ?? {}))
  const writes = []
  for (const member of now) {
    const chain = formsOf(member, book)
    const stage = formOf(member, book)?.stage ?? ''
    const own = rows.filter(([name]) => whose(name) === member.name)
    for (const [name, row] of own) {
      for (const [key, value] of Object.entries(row)) {
        if (stage && typeof value === 'string' && chain.some(form => form.stage === value.trim()) && value.trim() !== stage) writes.push({ op: 'replace', path: pointer([...base, name, key]), value: stage })
      }
    }
    if (own.length) continue
    // A new row in the others' shape: the stage, where it is, its type; what only the story can say left empty.
    const row = {}
    for (const key of Object.keys(rows[0][1])) {
      const values = rows.map(([, one]) => (typeof one[key] === 'string' ? one[key].trim() : ''))
      if (values.some(value => stages.has(value))) row[key] = stage
      else if (values.some(value => PLACE_WORDS.includes(value) || value === HURT_WORD)) row[key] = member.hurt ? HURT_WORD : (after.box ?? []).some(one => one.name === member.name) ? BOXED_WORD : fieldedOf(after).some(one => one.name === member.name) ? FIELDED_WORD : BENCHED_WORD
      else if (values.some(value => typeNames.has(value))) row[key] = formOf(member, book)?.type ?? member.type ?? companionOf(book, member.name)?.type ?? book.foes?.[member.name]?.type ?? ''
      else row[key] = ''
    }
    writes.push({ op: 'replace', path: pointer([...base, member.name]), value: row })
  }
  const gone = held(before).filter(member => !now.some(one => one.name === member.name)).map(member => member.name)
  for (const [name] of rows) if (gone.includes(whose(name))) writes.push({ op: 'remove', path: pointer([...base, name]) })
  return writes
}


/**
 * What the operations change in the card's own variables. A number as what it comes to, so whatever the
 * model does to it this turn it ends up there; a bag in its own shape.
 */
export function opWrites(book, state, before, after, ops) {
  if (!heroesOn(book) || !before?.hero || !after?.hero) return ownWrites(book, state, before, after, ops)
  // 群像 (plans/30): a switch moves the variables first; then what each of the heroes came to goes where theirs are
  // after it, by the operations done while they were the one played (a bag kept by the story takes all of them).
  const swap = after.hero === before.hero ? [] : swapWrites(book, state, after.hero)
  const moved = swap.length ? withWrites(state, swap) : state
  const sharedBag = storyKeys(book).includes('things')
  const theirs = new Map()
  let now = before.hero
  for (const op of ops) {
    if (op.op === 'hero') now = op.name
    else for (const name of new Set([now, ...(sharedBag && ['use', 'gain', 'lose', 'battle'].includes(op.op) ? [after.hero] : [])])) theirs.set(name, [...(theirs.get(name) ?? []), op])
  }
  const writes = [...swap]
  for (const name of new Set([...rosterOf(before), ...rosterOf(after)])) {
    const was = heroSheet(before, book, name)
    const is = heroSheet(after, book, name)
    if (!was || !is) continue
    writes.push(...ownWrites({ ...book, bindings: name === after.hero ? book.bindings : heroBindings(book, name) }, moved, was, is, theirs.get(name) ?? []))
  }
  return writes
}

/** opWrites for one: the player's, or one of the other heroes' at their own paths. */
function ownWrites(book, state, before, after, ops) {
  const bindings = book.bindings ?? {}
  const writes = []
  for (const op of ops) if (op.op === 'partner') {
    const path = resonanceFor(book, op.name)?.path
    if (!path) continue
    writes.push({ op: 'add', path: pointer([...path.split('.'), '同行']), value: '是' })
  }
  // A fight settles them even where they end as they began (hurt, then healed back with a pill): the model's own
  // change to them in that turn would stand otherwise.
  const fought = ops.some(op => op.op === 'battle')
  for (const field of ['life', 'energy', 'sanity']) {
    if (bindings[field] && (fought || before[field] !== after[field])) writes.push(numberWrite(state, bindings[field], after[field]))
  }
  if (bindings.things) {
    let bag = getPath(state ?? {}, bindings.things)
    let touched = false
    for (const op of ops) {
      if (op.op === 'battle') {
        for (const [name, count] of Object.entries(op.used)) {
          bag = bagChanged(bag, name, -count)
          touched = true
        }
      }
      if (op.op !== 'use' && op.op !== 'gain' && op.op !== 'lose') continue
      bag = bagChanged(bag, op.name, op.op === 'gain' ? op.count : -(op.count ?? 1))
      touched = true
    }
    if (touched) writes.push({ op: 'replace', path: bindings.things, value: bag })
  }
  // 处境 and 印记: written whole whenever they changed, so the card's status bar and pictures follow.
  for (const [field, view] of [['plight', plightView], ['brands', brandsView], ['falls', fallsView]]) {
    if (bindings[field] && JSON.stringify(view(before)) !== JSON.stringify(view(after))) writes.push({ op: 'replace', path: bindings[field], value: view(after) })
  }
  return writes
}

/** Up the ladder as the story says, a rank at a time at most. Down it the story cannot go. */
function promoted(sheet, power, book) {
  const level = power === null ? sheet.level : Math.min(power + 1, sheet.level + STEPS_PER_RANK)
  return level > sheet.level ? restored({ ...sheet, level, experience: 0, points: (sheet.points ?? 0) + levelPointsOf(book) }, sheet.level, book) : sheet
}

function applyMark(sheet, mark, ranks, book, seed = '') {
  if (mark.kind === 'party') return partyChanged(sheet, book, mark.act, mark.name, { seed }) ?? sheet
  // 群像: the story turns to another of the heroes.
  if (mark.kind === 'view') return switchedTo(sheet, book, mark.name) ?? sheet
  if (mark.kind === 'form') return formed(sheet, book, mark)
  if (mark.kind === 'learn' && mark.who) {
    const at = (sheet.party ?? []).findIndex(member => member.name === (companionOf(book, mark.who)?.name ?? mark.who))
    if (at < 0 || sheet.party[at].skills.includes(mark.name)) return sheet
    return { ...sheet, party: sheet.party.map((member, i) => (i === at ? { ...member, skills: [...member.skills, mark.name] } : member)) }
  }
  if (mark.kind === 'gain') return { ...sheet, things: gain(sheet.things, mark) }
  if (mark.kind === 'lose') return { ...sheet, things: lose(sheet.things, mark) }
  if (mark.kind === 'quest') return { ...sheet, quests: quest(sheet.quests, mark) }
  if (mark.kind === 'learn') return sheet.skills.includes(mark.name) ? sheet : { ...sheet, skills: [...sheet.skills, mark.name] }
  if (mark.kind === 'promote') return promoted(sheet, rankPower(ranks, mark.name), book)
  if (mark.kind === 'sanity') return mark.back ? { ...sheet, sanity: Math.min(sheet.maxSanity, sheet.sanity + SHOCKS[mark.size]) } : shaken(sheet, shock(sheet, mark.size))
  if (mark.kind === 'ail') return { ...sheet, conditions: ailed(sheet.conditions ?? [], { ...mark, stat: attributeOf(mark.stat, attributeNames(book)) ?? '' }) }
  if (mark.kind === 'mend') return { ...sheet, conditions: (sheet.conditions ?? []).filter(item => item.name !== mark.name) }
  // 印记 (plans/29): only one the player has. 沉沦: they gave in of their own will; 淡去: the story took a 层 off.
  if (mark.kind === 'brand') {
    const had = (sheet.brands ?? []).find(item => item.name === mark.name)
    return had ? { ...sheet, brands: branded(sheet.brands, { name: had.name, ...(mark.act === 'fall' ? { falls: 1 } : { layers: -1 }) }).brands } : sheet
  }
  if (mark.kind === 'hurt' || mark.kind === 'heal') return lifeMarked(sheet, mark, book)
  // 领悟 (plans/38): the story taught the player a 擒技 (someone showed it, a 秘籍 read), so many points of it. Of one the
  // bestiary has, in a card with 护体; any other is the card's own words.
  if (mark.kind === 'insight') return !guardOn(book) || !holdNamed(book, mark.name) ? sheet : { ...sheet, insight: insightAdded(sheet.insight, { [mark.name]: mark.points }).insight }
  return sheet
}

/**
 * 【受伤】 【恢复】: the player's life, or (`who`) one of the party's by name, the party's ('party'), or everyone's
 * ('all'). `partyOnly`: the card keeps the player's life itself. A name that is none of them changes nothing.
 */
function lifeMarked(sheet, mark, book) {
  const share = SIZES[mark.size] ?? SIZES.light
  // Only a fight can bring anyone down: the story leaves them standing. 气力 may run out.
  const changed = (value, most, floor) => (mark.kind === 'hurt' ? Math.max(floor, value - Math.round(most * share)) : Math.min(most, value + Math.round(most * share)))
  const fields = markFields(mark)
  const touched = (one, keep = []) => Object.fromEntries(fields.filter(field => !keep.includes(field) && Number.isFinite(one[field])).map(field => [field, field === 'life' ? changed(one.life, one.maxLife, 1) : changed(one.energy, one.maxEnergy ?? one.energy, 0)]))
  const who = mark.who ?? ''
  const own = companionOf(book, who)?.name
  const theirs = member => who === 'all' || who === 'party' || [member.name, member.form].includes(who) || (own !== undefined && member.name === own)
  const player = !mark.partyOnly && (!who || who === 'all' || who === sheet.hero)
  const party = who && who !== sheet.hero && sheet.party?.some(theirs) ? sheet.party.map(member => (theirs(member) ? { ...member, ...touched(member) } : member)) : null
  return { ...sheet, ...(player ? touched(sheet, mark.keep) : {}), ...(party ? { party } : {}) }
}

/** What a 【受伤】 or 【恢复】 changes: life, 气力 when it says so, and both when someone is made whole (满). */
const markFields = mark => (mark.what === 'energy' ? ['energy'] : mark.kind === 'heal' && mark.size === 'full' ? ['life', 'energy'] : ['life'])

// What a mark touches: a field the card keeps itself takes no marks, or the story would count it twice.
const MARK_FIELD = { gain: 'things', lose: 'things', quest: 'quests', hurt: 'life', heal: 'life', sanity: 'sanity' }

/** A reply gone by, and a day if it opened one: what is left of each condition. */
const wornOff = (conditions, newDay) => (conditions ?? []).map(item => ({ ...item, days: item.days - (newDay ? 1 : 0), turns: (item.turns ?? AIL_TURNS[item.size]) - 1 })).filter(item => item.days > 0 && item.turns > 0)

/**
 * The sheet after a reply: its marks, and a night's rest when it opened a new day.
 * @param options.bound - the fields the card keeps itself.
 * @param options.spent - things this turn already took out: a 【失去】 of one says the same again.
 * @param options.fought - this turn settled a fight: life is as it left it, a 【受伤】 would count the same blows twice.
 * @param options.ranks - the card's ladder: a 【晋升】 with none, or on a card that keeps the level itself, says nothing.
 * @param options.book - the rule book, for who on the card one who joins is.
 * @param options.seed - 养成: what one who joins in this reply is born of.
 */
export function settleReply(sheet, marks, { bound = [], spent = [], newDay = false, fought = false, ranks = [], book = {}, seed = '', bar = null } = {}) {
  const left = [...spent]
  // A card that keeps the player's life (or 气力) itself still has the party's counted here.
  const taken = marks.map(mark => {
    if (MARK_FIELD[mark.kind] !== 'life') return mark
    const keep = markFields(mark).filter(field => bound.includes(field))
    if (!keep.length) return mark
    if (keep.length < markFields(mark).length) return { ...mark, keep }
    return mark.who ? { ...mark, partyOnly: true } : { ...mark, dropped: true }
  }).filter(mark => {
    if (mark.dropped) return false
    if (MARK_FIELD[mark.kind] !== 'life' && bound.includes(MARK_FIELD[mark.kind]) && !mark.partyOnly) return false
    if (fought && MARK_FIELD[mark.kind] === 'life') return false
    if (mark.kind === 'promote' && (bound.includes('level') || bound.includes('rank'))) return false
    if (mark.kind === 'sanity' && sheet.sanity === undefined) return false
    const at = mark.kind === 'lose' ? left.indexOf(mark.name) : -1
    if (at >= 0) left.splice(at, 1)
    return at < 0
  })
  // What this reply brought on is counted from this day.
  // A rank the story gave is felt at once, as a level won is.
  const settled = grownSheet(taken.reduce((held, mark) => {
    const after = applyMark(held, mark, ranks, book, seed)
    // 入队 on a card with a venue: the story brings in only whom the venue has, as the 游戏菜单 does (applyOps `bar`).
    return bar && mark.kind === 'party' && partyBarred(held, after, { act: mark.act, name: mark.name }, bar) ? held : after
  }, { ...sheet, conditions: wornOff(sheet.conditions, newDay) }), book, bound)
  if (!newDay) return settled
  // A night's rest is the party's as well, and a hurt companion is fit again by morning.
  const party = (settled.party ?? []).map(member => ({ ...member, hurt: false, life: Math.min(member.maxLife, member.life + Math.round(member.maxLife * REST)), energy: Math.min(member.maxEnergy, member.energy + Math.round(member.maxEnergy * REST)) }))
  return {
    ...settled,
    ...(settled.party ? { party } : {}),
    life: bound.includes('life') ? settled.life : Math.min(settled.maxLife, settled.life + Math.round(settled.maxLife * REST)),
    energy: bound.includes('energy') ? settled.energy : Math.min(settled.maxEnergy, settled.energy + Math.round(settled.maxEnergy * REST)),
    ...(settled.sanity === undefined || bound.includes('sanity') ? {} : { sanity: Math.min(settled.maxSanity, settled.sanity + SANITY_REST) }),
  }
}

/** The kinds this card's creatures are of, for the 图鉴: each kind once, not its later forms, and no people. */
export function dexOf(book) {
  const later = new Set(Object.values(book.forms ?? {}).flatMap(chain => chain.slice(1).map(form => form.name)))
  const names = [...Object.keys(book.companions ?? {}), ...Object.keys(book.foes ?? {}).filter(name => book.foes[name].rank || book.foes[name].attributes || book.forms?.[name])]
  return [...new Set(names)].filter(name => !later.has(name))
}

/** What the story has come across of them: { seen, caught } as sets of kinds, read from the turns gone by. */
export function dexKnown(book, path, sheet) {
  const caught = new Set()
  const seen = new Set()
  const owner = name => Object.entries(book.forms ?? {}).find(([, chain]) => chain.some(form => form.name === name))?.[0] ?? bestiaryName(book.foes, name) ?? name
  const mine = held => { for (const member of [...(held?.party ?? []), ...(held?.box ?? [])]) caught.add(member.name) }
  for (const node of path ?? []) {
    mine(node.game)
    for (const foe of node.gate?.foes ?? []) seen.add(owner(foe.name))
    for (const name of String(node.battle?.foes ?? '').split('、')) if (name.trim()) seen.add(owner(name.replace(/ ×\d+$/, '').trim())) // i18n-ignore: how a fight's foes are kept
  }
  mine(sheet)
  return { caught, seen: new Set([...seen, ...caught]) }
}
