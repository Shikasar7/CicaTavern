// 模拟经营的四套题材原型与规则书清洗 (plans/40).
// 四套原型共用同一套四大槽位 (grow / craft / service) + 镇店招牌槽 (relics) + 柜台/委托机制：
//   estate: 楼阁排班与养成（客栈酒肆 / 茶楼 / 事务所）
//   farm:   田园种植与工坊（农场 / 牧场 / 灵药园）
//   pawn:   奇珍当铺与整修（当铺 / 古玩行 / 万界黑市）
//   bistro: 餐酒调制与夜谈（小食堂 / 炼金工坊 / 赛博酒吧）
import { cleanBirthdays, cleanCalendar, cleanNotices } from './calendar.js'
import { cleanKeepers } from './crew.js'
import { cleanGear } from './gear.js'
import { cleanBlueprints, cleanTemper } from './forge.js'
import { cleanMaterials } from './stuff.js'
import { cleanBeasts } from './beasts.js'
import { cleanPledges } from './ledger.js'
import { cleanFeasts } from './feasts.js'
import { cleanTastes, cleanVips } from './tastes.js'
import { cleanAreas, cleanProvisions } from './trek.js'
import { cleanSpot } from './look.js'
import { cleanGrades } from './renown.js'
import { cleanDeeds, totalOf } from './deeds.js'
import { cleanPlace, cleanScenes } from './places.js'
import { cleanMenu, cleanPatrons, cleanSeats } from './patrons.js'
import { BATCH, PLOTS, cleanGrowth, cleanProduction } from './yield.js'
import { cleanDossiers, cleanGifts } from './dossier.js'
import { cleanBounties } from './bouts.js'
import { cleanMysteries } from './mystery.js'
import { SIM_EFFECT_IDS, SIM_SIZES, cleanSimEffects } from './effects.js'
import { cleanDebt, cleanEndings, cleanLength, cleanSeasons } from './endings.js'
import { SIM_STATS, cleanGains, cleanSimEvents, cleanStats } from './events.js'
import { cleanFactionTiers, cleanFactions } from './factions.js'
import { cleanVentures } from './shadow.js'
import { STANDS, cleanGive } from './sides.js'
import { cleanRecruitWords, cleanRecruits } from './staff.js'
import { PRICE_SPAN, cleanTune } from './tune.js'

export const SIM_ARCHETYPES = ['estate', 'farm', 'pawn', 'bistro']
export const SIM_THEMES = ['ink', 'meadow', 'neon', 'warm']
/** What a generated book may use (the wizard and the 辅助模型 are not told of the rest yet). */
export const BASIC_SLOT_KINDS = ['grow', 'craft', 'service']
/** 护院 (guard), 打探 (intel) and 练功 (train) make nothing and sell nothing: what they do is in crew.js. 存放 (store) is no post: dishes keep longer for it (patrons.js). 打造 (forge) makes 装备 (forge.js). 兽栏 (pen): room for 活物 (beasts.js). */
export const SLOT_KINDS = ['grow', 'craft', 'service', 'guard', 'intel', 'train', 'store', 'forge', 'pen']
const SLOT_ICONS = { grow: '🌱', craft: '🔨', service: '🏮', guard: '🛡️', intel: '👂', train: '🥋', store: '🧊', forge: '⚒️', pen: '🦌' }
/** The parts of a book a card may be without: one that is gone from an edited book is sent as null, so it goes from the kept one. */
export const OPTIONAL_PARTS = ['bondTiers', 'moneyScale', 'factions', 'factionTiers', 'recruits', 'recruit', 'endings', 'length', 'debt', 'keeper', 'keepers', 'calendar', 'notices', 'birthdays', 'gear', 'pairs', 'grades', 'ventures', 'beds', 'statWords', 'says', 'gifts', 'dossiers', 'starts', 'mysteries', 'bounties', 'bindings', 'production', 'patrons', 'deeds', 'scenes', 'upgrades', 'materials', 'blueprints', 'temper', 'beasts', 'areas', 'provisions', 'pledges', 'feasts', 'tastes', 'vips']
export const ITEM_TIERS = ['cheap', 'normal', 'fine', 'rare']

/** 四档物品的标准经济数值表：杜绝模型手写价格导致通胀或卡死。 */
export const TIER_ECONOMY = {
  cheap: { cost: 15, price: 36, restoreCost: 10 },
  normal: { cost: 35, price: 82, restoreCost: 22 },
  fine: { cost: 75, price: 175, restoreCost: 45 },
  rare: { cost: 150, price: 360, restoreCost: 85 },
}

/** The same for a house that makes by the batch (yield.js): what is made of a thing is worth three of it. `made`: the product's price. */
export const BATCH_ECONOMY = {
  cheap: { cost: 6, price: 15, restoreCost: 5, made: 45 },
  normal: { cost: 14, price: 30, restoreCost: 12, made: 90 },
  fine: { cost: 35, price: 75, restoreCost: 30, made: 225 },
  rare: { cost: 70, price: 150, restoreCost: 80, made: 450 },
}

export const MAX_RELIC_SLOTS = 4
const MAX_SLOTS = 14
const MAX_CATALOG = 28
const MAX_RELICS = 16
const MAX_CAST = 12

/** How a thing keeps (patrons.js): a dish goes off, most do not, some are the better for it. */
export const KEEPS = ['fresh', 'keeps', 'ages']

const clip = (value, max = 24) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
/** A place's `makes`: up to 12 ids, names or tags, each said once. */
const cleanMakes = raw => [...new Set((Array.isArray(raw) ? raw : []).map(one => clip(one, 24)).filter(Boolean))].slice(0, 12)
const cleanId = (value, fallback) => {
  const s = String(value ?? '').trim().replace(/[^a-zA-Z0-9_\u4e00-\u9fa5-]/g, '').slice(0, 24)
  return s || fallback
}
const cleanTags = (tags, max = 3) => [...new Set((Array.isArray(tags) ? tags : typeof tags === 'string' ? tags.split(/[,，、\s]+/) : []).map(t => clip(t, 10)).filter(Boolean))].slice(0, max)

export const DEFAULT_SIM_WORDS = {
  estate: { venue: '临川雅阁', money: '银两', fame: '名望', ap: '时辰', relic: '镇楼牌匾', openBtn: '开阁迎客' },
  farm: { venue: '晴野农庄', money: '金币', fame: '庄园声望', ap: '体力', relic: '庄园图腾', openBtn: '结束劳作·打烊' },
  pawn: { venue: '星环当铺', money: '信用点', fame: '行会信誉', ap: '行动点', relic: '镇店奇物', openBtn: '挂牌营业' },
  bistro: { venue: '暖灯酒馆', money: '金币', fame: '食客口碑', ap: '精力', relic: '店内陈设', openBtn: '点灯开张' },
}

/** 各原型的天气/行情池：决定每日行情词条与溢价标签。 */
export const ARCHETYPE_WEATHERS = {
  estate: [
    { id: 'clear', name: '晴风良夜', note: '街市热闹，各雅间客流稳中有升', tag: '雅集', mult: 1.2 },
    { id: 'rain', name: '春雨微寒', note: '夜雨留客，热茶与佳酿格外走俏', tag: '佳酿', mult: 1.35 },
    { id: 'feast', name: '花朝盛会', note: '文人豪客云集，名曲演出一掷千金', tag: '曲艺', mult: 1.4 },
    { id: 'quiet', name: '清冷朔风', note: '街面行人稀少，宜排练新曲或整顿内务', tag: '', mult: 0.9 },
  ],
  farm: [
    { id: 'sunny', name: '暖阳晴好', note: '日照充足，鲜果时蔬收购价上浮', tag: '蔬果', mult: 1.2 },
    { id: 'rain', name: '甘霖细雨', note: '雨水滋润，全庄园培育作物今日额外加速', tag: '酿造', mult: 1.25, rainBoost: true },
    { id: 'market', name: '镇集赶集日', note: '四方商贩进镇，工坊精制农产大受欢迎', tag: '工坊', mult: 1.4 },
    { id: 'breeze', name: '微风清爽', note: '宜人好天气，镇民纷纷登门发布求购委托', tag: '花卉', mult: 1.25 },
  ],
  pawn: [
    { id: 'dock', name: '星舰靠港日', note: '远航船队抵港，奇珍与古董交易旺盛', tag: '古董', mult: 1.35 },
    { id: 'blackout', name: '磁暴暗夜', note: '黑市客流涌动，科技芯片与遗物溢价明显', tag: '科技', mult: 1.4 },
    { id: 'patrol', name: '巡查严检日', note: '行会稽查过境，正统藏品稳健，宜整修库房', tag: '珠宝', mult: 1.2 },
    { id: 'auction', name: '藏家品鉴潮', note: '高星修复孤品备受追捧', tag: '孤品', mult: 1.45 },
  ],
  bistro: [
    { id: 'drizzle', name: '夜雨霓虹', note: '雨夜归人渴求热汤与特调烈酒', tag: '特调', mult: 1.35 },
    { id: 'payday', name: '街区休沐夜', note: '食客盈门，招牌主菜供不应求', tag: '料理', mult: 1.35 },
    { id: 'cold', name: '霜降寒潮', note: '甜点与热饮抚慰人心', tag: '甜品', mult: 1.3 },
    { id: 'calm', name: '静谧微风夜', note: '熟客散坐吧台，适合慢慢谈心试新菜', tag: '秘制', mult: 1.2 },
  ],
}

/** 四套内置开箱即用原型模板。 */
export function archetypeTemplate(archetype = 'estate') {
  const kind = SIM_ARCHETYPES.includes(archetype) ? archetype : 'estate'
  if (kind === 'farm') {
    return {
      level: 'on',
      archetype: 'farm',
      theme: 'meadow',
      words: { ...DEFAULT_SIM_WORDS.farm },
      baseAp: 3,
      startFunds: 120,
      features: { counter: false, orders: true },
      goals: { everyDays: 7, baseTarget: 260, growth: 1.35, label: '庄园商会供货考核' },
      slots: [
        { id: 'field-1', name: '向阳菜畦·甲', kind: 'grow', unlocked: true, level: 1, icon: '🌱' },
        { id: 'field-2', name: '向阳菜畦·乙', kind: 'grow', unlocked: true, level: 1, icon: '🌿' },
        { id: 'keg-1', name: '橡木酿造坊', kind: 'craft', unlocked: true, level: 1, icon: '🍷' },
        { id: 'stall-1', name: '庄园直售摊', kind: 'service', unlocked: true, level: 1, icon: '🧺', baseIncome: 28 },
        { id: 'greenhouse', name: '玻璃暖棚', kind: 'grow', unlocked: false, unlockCost: 220, level: 1, icon: '🏡' },
        { id: 'cellar', name: '陈年地窖', kind: 'service', unlocked: false, unlockCost: 320, level: 1, icon: '🏺', baseIncome: 52 },
      ],
      catalog: [
        { id: 'turnip', name: '霜甜芜菁', kind: 'crop', tier: 'cheap', days: 1, tags: ['蔬果'], note: '一天就熟的脆甜根茎' },
        { id: 'berry', name: '晨霜蓝莓', kind: 'crop', tier: 'normal', days: 2, tags: ['蔬果', '甜品'], note: '饱满多汁，镇民最爱' },
        { id: 'herb', name: '月光紫苏', kind: 'crop', tier: 'fine', days: 3, tags: ['花卉', '秘制'], note: '夜里泛着淡淡银光的香草' },
        { id: 'melon', name: '金纹蜜瓜', kind: 'crop', tier: 'rare', days: 4, tags: ['蔬果', '孤品'], note: '盛夏珍品，甜香扑鼻' },
        { id: 'pickle', name: '爽口酱菜罐', kind: 'product', tier: 'normal', days: 1, from: 'turnip', tags: ['工坊', '蔬果'], note: '家常下饭好物' },
        { id: 'berry-wine', name: '蓝莓果酒', kind: 'product', tier: 'fine', days: 2, from: 'berry', tags: ['酿造', '工坊'], note: '琥珀色微醺果酿，身价倍增' },
        { id: 'moon-dew', name: '紫苏香露', kind: 'product', tier: 'rare', days: 2, from: 'herb', tags: ['酿造', '花卉'], note: '一滴安神，千金难求', lockedByRecipe: true },
      ],
      relics: [
        { id: 'scarecrow', name: '笑脸稻草人', note: '蔬果类产物基础售价 +12', starter: true, effects: [{ id: 'add_base', size: 'small', tag: '蔬果' }] },
        { id: 'oak-sign', name: '百年橡木招牌', note: '工坊与酿造品营业倍率 ×1.35', starter: false, cost: 160, effects: [{ id: 'mult_tag', size: 'medium', tag: '工坊' }] },
        { id: 'dew-bell', name: '晨露风铃', note: '全庄园产出高星品质概率 +30%', starter: false, cost: 220, effects: [{ id: 'quality_up', size: 'medium' }] },
        { id: 'harvest-horn', name: '丰饶号角', note: '全店每日总营收 ×1.2', starter: false, cost: 320, effects: [{ id: 'mult_all', size: 'medium' }] },
      ],
      cast: [],
      events: [
        '邻镇行商路过庄园，想高价寻觅一批新鲜果酿',
        '清晨菜畦里闯入一只偷吃浆果的小动物，引来同伴围观',
        '镇长登门邀请庄园参加本季的农产评比会',
      ],
    }
  }

  if (kind === 'pawn') {
    return {
      level: 'on',
      archetype: 'pawn',
      theme: 'neon',
      words: { ...DEFAULT_SIM_WORDS.pawn },
      baseAp: 3,
      startFunds: 180,
      features: { counter: true, orders: true },
      goals: { everyDays: 7, baseTarget: 320, growth: 1.38, label: '星港铺面租金与牌照费' },
      slots: [
        { id: 'counter-main', name: '典当鉴宝柜台', kind: 'service', unlocked: true, level: 1, icon: '⚖️', baseIncome: 34 },
        { id: 'restore-1', name: '精密整修工位', kind: 'craft', unlocked: true, level: 1, icon: '🔧' },
        { id: 'scout-1', name: '外派淘货飞艇', kind: 'grow', unlocked: true, level: 1, icon: '🚀' },
        { id: 'showcase-1', name: '恒温珍宝展柜', kind: 'service', unlocked: true, level: 1, icon: '💎', baseIncome: 30 },
        { id: 'restore-2', name: '古物重铸暗室', kind: 'craft', unlocked: false, unlockCost: 260, level: 1, icon: '⚗️' },
        { id: 'vip-vault', name: '私密拍卖内厅', kind: 'service', unlocked: false, unlockCost: 380, level: 1, icon: '🏛️', baseIncome: 65 },
      ],
      catalog: [
        { id: 'watch', name: '停摆的黄铜怀表', kind: 'pawn', tier: 'cheap', days: 1, tags: ['古董'], note: '表盖磨损，不知内芯如何' },
        { id: 'chip', name: '旧世代导航芯片', kind: 'pawn', tier: 'normal', days: 2, tags: ['科技'], note: '废船拆下的军规模块' },
        { id: 'jade', name: '蒙尘血沁玉佩', kind: 'pawn', tier: 'fine', days: 2, tags: ['古董', '珠宝'], note: '雕工古拙，似是名门旧物' },
        { id: 'core', name: '微光星核碎片', kind: 'pawn', tier: 'rare', days: 3, tags: ['科技', '孤品'], note: '深空遗迹流出的罕见能源体' },
        { id: 'watch-fixed', name: '精校古董怀表', kind: 'product', tier: 'normal', days: 1, from: 'watch', tags: ['古董', '孤品'], note: '重新滴答作响，身价翻番' },
        { id: 'chip-fixed', name: '破译跃迁模组', kind: 'product', tier: 'fine', days: 1, from: 'chip', tags: ['科技'], note: '洗去暗锁后的抢手货' },
        { id: 'jade-fixed', name: '前朝皇室礼玉', kind: 'product', tier: 'rare', days: 2, from: 'jade', tags: ['古董', '珠宝', '孤品'], note: '拭去浮尘后宝光湛然' },
      ],
      relics: [
        { id: 'loupe', name: '单眼鉴定镜', note: '每日免费自动看穿 1 件当品暗词条', starter: true, effects: [{ id: 'appraise_free', size: 'small' }] },
        { id: 'abacus', name: '乌金算盘', note: '议价利润空间 +22%，压价不掉信誉', starter: false, cost: 170, effects: [{ id: 'haggle_edge', size: 'medium' }] },
        { id: 'velvet-stand', name: '丝绒展托', note: '古董与孤品展售倍率 ×1.35', starter: false, cost: 210, effects: [{ id: 'mult_tag', size: 'medium', tag: '古董' }] },
        { id: 'star-seal', name: '自由港免税印', note: '全店每日总营收 ×1.2', starter: false, cost: 340, effects: [{ id: 'mult_all', size: 'medium' }] },
      ],
      cast: [],
      events: [
        '一位披着旧军大衣的落魄船长压低帽檐走近柜台，急需一笔救命钱',
        '黑市掮客悄悄递来消息，称今晚有大买主在搜罗古董真品',
        '整修工位清理旧物夹层时，意外抖落出半张字迹斑驳的字条',
      ],
    }
  }

  if (kind === 'bistro') {
    return {
      level: 'on',
      archetype: 'bistro',
      theme: 'warm',
      words: { ...DEFAULT_SIM_WORDS.bistro },
      baseAp: 3,
      startFunds: 130,
      features: { counter: false, orders: true },
      goals: { everyDays: 7, baseTarget: 270, growth: 1.35, label: '街区店租与食材账期' },
      slots: [
        { id: 'pantry-1', name: '鲜材采买箱', kind: 'grow', unlocked: true, level: 1, icon: '🥩' },
        { id: 'kitchen-1', name: '暖火料理台', kind: 'craft', unlocked: true, level: 1, icon: '🍳' },
        { id: 'bar-1', name: '微醺调酒台', kind: 'craft', unlocked: true, level: 1, icon: '🍸' },
        { id: 'hall-1', name: '暖灯吧台座', kind: 'service', unlocked: true, level: 1, icon: '🏮', baseIncome: 32 },
        { id: 'booth-1', name: '深夜静谧包厢', kind: 'service', unlocked: false, unlockCost: 240, level: 1, icon: '🛋️', baseIncome: 55 },
      ],
      catalog: [
        { id: 'broth-base', name: '慢熬骨汤底', kind: 'crop', tier: 'cheap', days: 1, tags: ['料理'], note: '文火细煨的鲜美底汤' },
        { id: 'plum-raw', name: '高山青梅果', kind: 'crop', tier: 'normal', days: 2, tags: ['特调', '甜品'], note: '酸爽生津的时令鲜果' },
        { id: 'truffle', name: '夜林黑松露', kind: 'crop', tier: 'fine', days: 3, tags: ['料理', '秘制'], note: '雨后才寻得到的浓香食材' },
        { id: 'ramen', name: '深夜叉烧暖面', kind: 'product', tier: 'normal', days: 1, from: 'broth-base', tags: ['料理'], note: '一碗下肚驱散整夜寒气' },
        { id: 'plum-fizz', name: '琥珀青梅特调', kind: 'product', tier: 'fine', days: 1, from: 'plum-raw', tags: ['特调'], note: '清冽甘甜，最易打开话匣' },
        { id: 'truffle-feast', name: '松露炙烤主菜', kind: 'product', tier: 'rare', days: 2, from: 'truffle', tags: ['料理', '秘制'], note: '香气盈满整条小巷的镇店名菜' },
      ],
      relics: [
        { id: 'lantern', name: '暖橘纸灯笼', note: '料理类菜品基础售价 +12', starter: true, effects: [{ id: 'add_base', size: 'small', tag: '料理' }] },
        { id: 'jukebox', name: '复古留声机', note: '特调饮品营业倍率 ×1.35', starter: false, cost: 165, effects: [{ id: 'mult_tag', size: 'medium', tag: '特调' }] },
        { id: 'secret-pot', name: '传世老卤盅', note: '料理出锅高星品质率 +30%', starter: false, cost: 220, effects: [{ id: 'quality_up', size: 'medium' }] },
        { id: 'gold-menu', name: '烫金主厨菜单', note: '全店每日总营收 ×1.2', starter: false, cost: 310, effects: [{ id: 'mult_all', size: 'medium' }] },
      ],
      cast: [],
      events: [
        '打烊前推门进来一位浑身湿透的熟客，点名想喝一杯暖身特调',
        '美食专栏记者悄悄坐在角落吧台，正细细品尝今日主菜',
        '隔壁铺子的老板送来一篮刚摘的鲜果，顺便聊起街区近来的传闻',
      ],
    }
  }

  // 默认 estate：楼阁排班与养成
  return {
    level: 'on',
    archetype: 'estate',
    theme: 'ink',
    words: { ...DEFAULT_SIM_WORDS.estate },
    baseAp: 3,
    startFunds: 150,
    features: { counter: true, orders: true },
    goals: { everyDays: 7, baseTarget: 280, growth: 1.35, label: '旬末楼阁税银与开销考核' },
    slots: [
      { id: 'hall-front', name: '迎宾前厅', kind: 'service', unlocked: true, level: 1, icon: '🏮', baseIncome: 34 },
      { id: 'pavilion-1', name: '听雨雅阁', kind: 'service', unlocked: true, level: 1, icon: '🍵', baseIncome: 38 },
      { id: 'rehearse-1', name: '霓裳排练房', kind: 'grow', unlocked: true, level: 1, icon: '🪭' },
      { id: 'cellar-1', name: '桂花酒窖', kind: 'craft', unlocked: true, level: 1, icon: '🍶' },
      { id: 'stage-main', name: '凌波牡丹台', kind: 'service', unlocked: false, unlockCost: 260, level: 1, icon: '🎭', baseIncome: 68 },
      { id: 'garden-tea', name: '后苑灵茶圃', kind: 'grow', unlocked: false, unlockCost: 200, level: 1, icon: '🌿' },
    ],
    catalog: [
      { id: 'tea-leaf', name: '雨前云雾茶青', kind: 'crop', tier: 'cheap', days: 1, tags: ['雅集'], note: '清香回甘的江南鲜叶' },
      { id: 'song-draft', name: '新编小令曲谱', kind: 'crop', tier: 'normal', days: 2, tags: ['曲艺'], note: '排练纯熟即可登台献演' },
      { id: 'osmanthus', name: '金桂陈酿原浆', kind: 'crop', tier: 'fine', days: 3, tags: ['佳酿'], note: '秋桂落缸，满室生香' },
      { id: 'tea-feast', name: '松风品茗席', kind: 'product', tier: 'normal', days: 1, from: 'tea-leaf', tags: ['雅集'], note: '文人雅士最爱的清谈茶席' },
      { id: 'grand-opera', name: '霓裳羽衣曲', kind: 'product', tier: 'fine', days: 1, from: 'song-draft', tags: ['曲艺', '雅集'], note: '一曲动京城，雅座千金难求' },
      { id: 'imperial-wine', name: '醉月桂花酿', kind: 'product', tier: 'rare', days: 2, from: 'osmanthus', tags: ['佳酿', '孤品'], note: '开坛十里香的镇楼名酒' },
    ],
    relics: [
      { id: 'wood-plaque', name: '鎏金迎客匾', note: '雅集与茶席基础收益 +12', starter: true, effects: [{ id: 'add_base', size: 'small', tag: '雅集' }] },
      { id: 'jade-pipa', name: '湘妃竹琵琶', note: '曲艺类演出结算倍率 ×1.35', starter: false, cost: 180, effects: [{ id: 'mult_tag', size: 'medium', tag: '曲艺' }] },
      { id: 'incense-burner', name: '博山安神炉', note: '驻场搭档每日精力消耗减免', starter: false, cost: 160, effects: [{ id: 'mood_care', size: 'medium' }] },
      { id: 'royal-screen', name: '百鸟朝凤屏', note: '全楼每日总营收 ×1.2', starter: false, cost: 320, effects: [{ id: 'mult_all', size: 'medium' }] },
    ],
    cast: [],
    events: [
      '微服出行的贵客点名要包下听雨雅阁，似在暗中物色知音之人',
      '对街酒楼重金挖角乐师，楼内众人都在看掌柜如何定夺',
      '夜雨初歇，一位故人携着蒙尘古卷登门拜访',
    ],
  }
}

function cleanSingleEffect(raw, fallback) {
  if (!raw || typeof raw !== 'object' || !SIM_EFFECT_IDS.includes(raw.id)) return fallback
  const cleaned = cleanSimEffects([raw], 3)
  return cleaned[0] ?? fallback
}

/** 为一位角色生成或清洗五阶好感经营配置。 */
export function cleanCastMember(raw, index = 0, defaultTags = ['雅集', '佳酿', '曲艺']) {
  if (!raw || typeof raw !== 'object') return null
  const name = clip(raw.name, 24)
  if (!name) return null
  const specialty = clip(raw.specialty, 10) || defaultTags[index % defaultTags.length] || '雅集'
  const likes = cleanTags(raw.likes?.length ? raw.likes : [specialty], 3)
  return {
    name,
    role: clip(raw.role, 16) || '店内搭档',
    specialty,
    likes,
    initialBond: Math.max(0, Math.min(100, Math.round(Number(raw.initialBond) || 10))),
    tier2Effect: cleanSingleEffect(raw.tier2Effect, { id: 'add_base', size: 'small', tag: specialty }),
    tier3Effect: cleanSingleEffect(raw.tier3Effect, { id: 'mult_tag', size: 'medium', tag: specialty }),
    tier3Recipe: clip(raw.tier3Recipe, 24),
    tier4Effect: cleanSingleEffect(raw.tier4Effect, { id: 'quality_up', size: 'medium' }),
    tier5Relic: raw.tier5Relic && typeof raw.tier5Relic === 'object' && clip(raw.tier5Relic.name, 20)
      ? {
          id: cleanId(raw.tier5Relic.id, `bond-relic-${index + 1}`),
          name: clip(raw.tier5Relic.name, 20),
          note: clip(raw.tier5Relic.note, 60) || `${name}赠予的镇店信物`,
          effects: cleanSimEffects(raw.tier5Relic.effects, 4).length
            ? cleanSimEffects(raw.tier5Relic.effects, 4)
            : [{ id: 'mult_all', size: 'medium' }, { id: 'add_base', size: 'medium', tag: specialty }],
        }
      : {
          id: `bond-relic-${cleanId(name, index + 1)}`,
          name: `${name}的镇店信物`,
          note: `与${name}生死相托的见证，全店营收 ×1.2 且${specialty}收益大增`,
          effects: [{ id: 'mult_all', size: 'medium' }, { id: 'add_base', size: 'medium', tag: specialty }],
        },
    events: (Array.isArray(raw.events) ? raw.events : []).map(e => clip(e, 90)).filter(Boolean).slice(0, 3),
    // 手艺 / 待客 / 武艺 / 机灵 (events.js): what a check sent this one's way rolls on; 10 each where not written.
    ...(cleanStats(raw.stats) ? { stats: cleanStats(raw.stats) } : {}),
    ...(Number(raw.star) >= 1 ? { star: Math.max(1, Math.min(4, Math.round(Number(raw.star)))) } : {}),
  }
}

/** A good's own price or cost (a whole number), within PRICE_SPAN of `plain`, else `plain`. */
const ownPrice = (value, plain) => {
  const n = Number(value)
  return value !== null && value !== undefined && value !== '' && Number.isFinite(n) && n > 0 ? Math.round(Math.max(plain * PRICE_SPAN[0], Math.min(plain * PRICE_SPAN[1], n))) : plain
}

/**
 * 清洗并补全整本经营规则书 (`simBook`)。
 * 当用户只传 `{ level: 'on', archetype: 'pawn' }` 时，自动补齐该原型的完整可玩模板！
 */
/** The most a card's own board may be long, as a plugin's page. */
export const BOARD_MOST = 2000000
/** A card's `board`: { replace: { title, html } }, its own page in the place of the app's board (web/sim-swap.js); the page alone may be written. Too long, or no page: null. */
export function cleanBoard(raw) {
  const given = raw?.replace
  const html = typeof given === 'string' ? given : given?.html
  if (typeof html !== 'string' || !html.trim() || html.length > BOARD_MOST) return null
  return { replace: { title: clip(given.title, 30), html } }
}

export function cleanSimBook(raw) {
  if (!raw || typeof raw !== 'object') return { level: 'off', archetype: 'estate' }
  const level = raw.level === 'on' ? 'on' : 'off'
  const archetype = SIM_ARCHETYPES.includes(raw.archetype) ? raw.archetype : 'estate'
  const base = archetypeTemplate(archetype)
  // 数值表 (tune.js) first: how many of a kind the card may have is one of its numbers.
  const tune = cleanTune(raw.tune).set
  const caps = { tune }
  const theme = SIM_THEMES.includes(raw.theme) ? raw.theme : base.theme

  const rawWords = raw.words && typeof raw.words === 'object' ? raw.words : {}
  const words = Object.fromEntries(
    Object.entries(base.words).map(([k, fallback]) => [k, clip(rawWords[k], 12) || fallback]),
  )
  // What the card calls 星辉 and 星核 (rise.js) and its 活物 (the 灵宠 tab); without a word of its own the page says it.
  for (const key of ['dust', 'core', 'beasts']) if (clip(rawWords[key], 12)) words[key] = clip(rawWords[key], 12)

  // 成批生产 (yield.js), 按客人卖 (patrons.js), 地契 (deeds.js): each only for a card that writes it.
  const production = cleanProduction(raw.production)
  const patrons = cleanPatrons(raw.patrons)
  const deeds = Array.isArray(raw.endings) && raw.endings.length ? cleanDeeds(raw.deeds) : []
  // 场景 (places.js): the venue on more than one picture.
  const scenes = cleanScenes(raw.scenes, deeds)

  // 设施槽清洗；若未提供则沿用原型默认槽位
  const rawSlots = Array.isArray(raw.slots) && raw.slots.length ? raw.slots : base.slots
  const seenSlots = new Set()
  const slots = rawSlots
    .filter(s => s && typeof s === 'object' && clip(s.name, 20))
    .map((s, idx) => {
      const id = cleanId(s.id, `slot-${idx + 1}`)
      const kind = SLOT_KINDS.includes(s.kind) ? s.kind : 'service'
      const unlocked = idx === 0 ? true : s.unlocked !== false
      return {
        id,
        name: clip(s.name, 20),
        kind,
        unlocked,
        ...(!unlocked ? { unlockCost: Math.max(80, Math.min(production ? 50000 : 2000, Math.round(Number(s.unlockCost) || 220))) } : {}),
        level: Math.max(1, Math.min(3, Math.round(Number(s.level) || 1))),
        icon: clip(s.icon, 4) || SLOT_ICONS[kind],
        // Where its sign hangs on the card's 店景 (look.js).
        ...(cleanSpot(s.at) ? { at: cleanSpot(s.at) } : {}),
        ...(cleanSpot(s.tall) ? { tall: cleanSpot(s.tall) } : {}),
        ...cleanPlace(s, scenes),
        ...(kind === 'service' ? { baseIncome: Math.max(15, Math.min(180, Math.round(Number(s.baseIncome) || 32))) } : {}),
        // How many plots, how big a pot; how many sit there, how long its 菜单.
        ...(production && kind === 'grow' ? { plots: cleanGrowth(s.plots, PLOTS) } : {}),
        ...(production && kind === 'craft' ? { batch: cleanGrowth(s.batch, BATCH) } : {}),
        // What it takes on its 单子: ids, names or tags of things (yield.js fitsPlace); none said, anything of its kind.
        ...(production && (kind === 'grow' || kind === 'craft') && cleanMakes(s.makes).length ? { makes: cleanMakes(s.makes) } : {}),
        ...(patrons && kind === 'service' ? { seats: cleanSeats(s.seats), menu: cleanMenu(s.menu) } : {}),
        ...(deeds.some(deed => deed.id === s.deed) && !unlocked ? { deed: s.deed } : {}),
      }
    })
    .filter(s => !seenSlots.has(s.id) && seenSlots.add(s.id))
    .slice(0, MAX_SLOTS)

  // A place said to come with a 地契 on either side is said so on both; one open from the start comes with none.
  for (const deed of deeds) {
    const own = slots.filter(slot => !slot.unlocked && (slot.deed === deed.id || (!slot.deed && deed.opens.slots?.includes(slot.id))))
    for (const slot of own) slot.deed = deed.id
    if (own.length) deed.opens.slots = own.map(slot => slot.id)
    else delete deed.opens.slots
  }

  // 确保至少有 1 个营业槽与 1 个生产/加工槽，避免死局
  if (!slots.some(s => s.unlocked && s.kind === 'service')) {
    slots.unshift({ ...base.slots.find(s => s.kind === 'service') })
  }

  // 目录商品与配方清洗
  const rawCatalog = Array.isArray(raw.catalog) && raw.catalog.length ? raw.catalog : base.catalog
  const seenItems = new Set()
  const catalog = rawCatalog
    .filter(item => item && typeof item === 'object' && item.kind !== 'material' && clip(item.name, 24))
    .map((item, idx) => {
      const id = cleanId(item.id, `item-${idx + 1}`)
      const tier = ITEM_TIERS.includes(item.tier) ? item.tier : 'normal'
      const econ = (production ? BATCH_ECONOMY : TIER_ECONOMY)[tier]
      const kind = ['crop', 'product', 'pawn'].includes(item.kind) ? item.kind : item.from ? 'product' : 'crop'
      const from = kind === 'product' ? clip(item.from, 24) : ''
      return {
        id,
        name: clip(item.name, 24),
        kind,
        tier,
        days: Math.max(1, Math.min(5, Math.round(Number(item.days) || 1))),
        // 数值表 (tune.js): a good's own price and cost, within PRICE_SPAN of what its tier makes it.
        cost: ownPrice(item.cost, kind === 'product' ? econ.restoreCost : econ.cost),
        price: ownPrice(item.price, kind === 'product' ? econ.made ?? Math.round(econ.price * 1.35) : econ.price),
        ...(from ? { from } : {}),
        tags: cleanTags(item.tags, 3).length ? cleanTags(item.tags, 3) : [words.venue.slice(0, 2) || '特色'],
        // So many crops of one sowing; how it keeps; the 品级 its 方子 comes with (renown.js rankOpen).
        ...(production && kind !== 'product' && Number(item.regrow) > 1 ? { regrow: Math.min(6, Math.round(Number(item.regrow))) } : {}),
        ...(patrons ? { keeps: KEEPS.includes(item.keeps) ? item.keeps : cleanTags(item.tags, 3).includes('菜') ? 'fresh' : 'keeps' } : {}),
        ...(Number(item.rank) > 1 ? { rank: Math.min(9, Math.round(Number(item.rank))) } : {}),
        note: clip(item.note, 60),
        ...(item.lockedByRecipe ? { lockedByRecipe: true } : {}),
        // 背包互通 (house.js): one that may go into the player's bag (伤药、干粮).
        ...(item.bag === true ? { bag: true } : {}),
      }
    })
    .filter(item => !seenItems.has(item.id) && seenItems.add(item.id))
    .slice(0, MAX_CATALOG)

  // 防止配方指向不存在的原料导致死锁：若 from 既不在 id 也不在 name 中，降级为可直接投入的原料品
  const validRefs = new Set(catalog.flatMap(i => [i.id, i.name]))
  for (const item of catalog) {
    if (item.from && !validRefs.has(item.from)) {
      delete item.from
      item.kind = 'crop'
      item.cost = (production ? BATCH_ECONOMY : TIER_ECONOMY)[item.tier].cost
    }
  }

  const allTags = [...new Set(catalog.flatMap(i => i.tags))]
  // 材料 (stuff.js): kept in the store with the goods, but none of them.
  const materials = cleanMaterials([...(Array.isArray(raw.materials) ? raw.materials : []), ...rawCatalog.filter(item => item?.kind === 'material')], catalog.flatMap(i => [i.id, i.name]))
  const thing = ref => materials.find(i => i.id === ref || i.name === ref) ?? catalog.find(i => i.id === ref || i.name === ref) ?? null
  // What taking a place further asks for beside money.
  for (const slot of slots) {
    const own = rawSlots.find(s => cleanId(s?.id, '') === slot.id)?.stuff
    const item = own && typeof own === 'object' ? thing(clip(own.item, 24)) : null
    if (item) slot.stuff = { item: item.id, from: Math.max(1, Math.min(5, Math.round(Number(own.from)) || 1)), count: Math.max(1, Math.min(9, Math.round(Number(own.count)) || 1)) }
  }

  // 镇店招牌清洗
  const rawRelics = Array.isArray(raw.relics) && raw.relics.length ? raw.relics : base.relics
  const seenRelics = new Set()
  const relics = rawRelics
    .filter(r => r && typeof r === 'object' && clip(r.name, 20))
    .map((r, idx) => {
      const id = cleanId(r.id, `relic-${idx + 1}`)
      const effects = cleanSimEffects(r.effects, 3)
      return {
        id,
        name: clip(r.name, 20),
        note: clip(r.note, 64),
        starter: idx === 0 ? r.starter !== false : r.starter === true,
        cost: Math.max(80, Math.min(production ? 50000 : 1500, Math.round(Number(r.cost) || 180))),
        effects: effects.length ? effects : [{ id: 'add_base', size: 'small', tag: allTags[0] || '' }],
        // Had only from what happens, never for money.
        ...(r.gift === true && r.starter !== true && idx ? { gift: true } : {}),
      }
    })
    .filter(r => !seenRelics.has(r.id) && seenRelics.add(r.id))
    .slice(0, MAX_RELICS)

  // 角色阵容与五阶好感 Buff
  const seenCast = new Set()
  const cast = (Array.isArray(raw.cast) ? raw.cast : [])
    .map((c, idx) => cleanCastMember(c, idx, allTags))
    .filter(c => c && !seenCast.has(c.name) && seenCast.add(c.name))
    .slice(0, MAX_CAST)

  // 阶段考核目标
  const rawGoals = raw.goals && typeof raw.goals === 'object' ? raw.goals : base.goals
  const goals = rawGoals === null || raw.goals?.enabled === false
    ? { enabled: false, everyDays: 7, baseTarget: 260, growth: 1.35, label: base.goals.label }
    : {
        enabled: true,
        everyDays: Math.max(3, Math.min(30, Math.round(Number(rawGoals.everyDays) || base.goals.everyDays))),
        baseTarget: Math.max(80, Math.min(10000, Math.round(Number(rawGoals.baseTarget) || base.goals.baseTarget))),
        growth: Math.max(1.1, Math.min(2.2, Number(rawGoals.growth) || base.goals.growth)),
        label: clip(rawGoals.label, 24) || base.goals.label,
      }

  // 结局 (endings.js): a card that writes any has a game of so many days, its 考核 by season, and may have a debt.
  const endings = cleanEndings(raw.endings)
  // With 地契 the debt is what they cost, under the name and by the day the card gives it.
  const debt = endings.length ? cleanDebt(deeds.length ? { ...raw.debt, total: Math.max(100, totalOf(deeds)) } : raw.debt) : null
  const seasons = endings.length ? cleanSeasons(rawGoals?.seasons) : null
  if (seasons) goals.seasons = seasons
  // 税银 that is no more than a nuisance when it cannot be paid; `event`: who comes to the door about it the day after.
  if (endings.length && goals.enabled && rawGoals?.mild === true) Object.assign(goals, { mild: true, ...(clip(rawGoals.event, 24) ? { event: cleanId(rawGoals.event, '') } : {}) })

  // 变量绑定：money、day 与按角色名索引的 bonds
  const rawBindings = raw.bindings && typeof raw.bindings === 'object' ? raw.bindings : {}
  const rawBonds = rawBindings.bonds && typeof rawBindings.bonds === 'object' ? rawBindings.bonds : {}
  const bonds = Object.fromEntries(
    Object.entries(rawBonds)
      .map(([who, path]) => [clip(who, 24), clip(path, 80)])
      .filter(([who, path]) => who && path),
  )
  // 阵营 (factions.js): the card's sides, and where 声望 with each is kept in its variables.
  const factions = cleanFactions(raw.factions)
  for (const faction of factions) {
    for (const stand of STANDS) {
      const give = cleanGive(faction[stand], slots)
      if (give) faction[stand] = give
      else delete faction[stand]
    }
  }
  const factionTiers = cleanFactionTiers(raw.factionTiers)
  const rawRep = rawBindings.rep && typeof rawBindings.rep === 'object' ? rawBindings.rep : {}
  const rep = Object.fromEntries(
    Object.entries(rawRep)
      .map(([ref, path]) => [factions.find(faction => faction.id === ref || faction.name === ref)?.id, clip(path, 80)])
      .filter(([id, path]) => id && path),
  )
  const bindings = {
    ...(clip(rawBindings.money, 80) ? { money: clip(rawBindings.money, 80) } : {}),
    ...(clip(rawBindings.day, 80) ? { day: clip(rawBindings.day, 80) } : {}),
    ...(Object.keys(bonds).length ? { bonds } : {}),
    ...(Object.keys(rep).length ? { rep } : {}),
  }

  const features = {
    counter: typeof raw.features?.counter === 'boolean' ? raw.features.counter : base.features.counter,
    orders: typeof raw.features?.orders === 'boolean' ? raw.features.orders : base.features.orders,
  }

  // 事件 (events.js): objects are events with choices, lines of text 氛围事件; a book cleaned before keeps the second as
  // `moods`. A book that writes neither has its archetype's 氛围事件.
  const given = [...(Array.isArray(raw.events) ? raw.events : []), ...(Array.isArray(raw.moods) ? raw.moods : [])]
  const { events, moods: ownMoods } = cleanSimEvents(given, caps)
  const moods = ownMoods.length || events.length ? ownMoods : cleanSimEvents(base.events).moods
  const keeper = cleanStats(raw.keeper)
  const keepers = cleanKeepers(raw.keepers)
  // 日程 (calendar.js): the days the card writes, what may be posted, when people were born.
  const calendar = cleanCalendar(raw.calendar)
  const notices = cleanNotices(raw.notices)
  const birthdays = cleanBirthdays(raw.birthdays)
  const gear = cleanGear(raw.gear)
  // 铁匠炉 (forge.js): what it can make, and what making better takes.
  const blueprints = cleanBlueprints(raw.blueprints, gear, thing)
  // 活物 (beasts.js).
  const beasts = cleanBeasts(raw.beasts, thing, caps)
  // 外出 (trek.js): where the keeper can go out to, and what is eaten on the way.
  const provisions = cleanProvisions(raw.provisions, thing)
  const areas = provisions ? cleanAreas(raw.areas, thing, beasts) : []
  // 掌柜的账本 (ledger.js).
  const pledges = cleanPledges(raw.pledges, cleanGains)
  // 四季的席面 (feasts.js): laid out of what guests are sold.
  const feasts = patrons ? cleanFeasts(raw.feasts, ref => catalog.find(i => i.id === ref || i.name === ref) ?? null, allTags, cleanGains) : []
  // 识客 (tastes.js).
  const tastes = cleanTastes(raw.tastes)
  const vips = cleanVips(raw.vips, ref => catalog.find(i => i.id === ref || i.name === ref) ?? null, allTags, cleanGains)
  const temper = blueprints.length ? cleanTemper(raw.temper, thing) : null
  // 默契 (crew.js): who gets on from the start, or does not; 品级 (renown.js): what the card calls its five steps.
  const pairs = (Array.isArray(raw.pairs) ? raw.pairs : []).slice(0, 40).map(pair => ({
    who: (Array.isArray(pair?.who) ? pair.who : []).slice(0, 2).map(name => clip(name, 24)).filter(Boolean),
    level: Math.max(-1, Math.min(2, Math.round(Number(pair?.level)) || 0)),
    ...(clip(pair?.note, 80) ? { note: clip(pair.note, 80) } : {}),
  })).filter(pair => pair.who.length === 2 && pair.who[0] !== pair.who[1])
  const grades = cleanGrades(raw.grades)
  // 暗账 (shadow.js); 床位 (staff.js): the place whose level says how many can live here.
  const ventures = cleanVentures(raw.ventures, { slots, events, catalog })
  const beds = slots.find(slot => slot.id === raw.beds || slot.name === raw.beds)?.id ?? ''
  // 招募 (staff.js): whom the venue may take on.
  const recruits = cleanRecruits(raw.recruits, caps)
  const statWords = Object.fromEntries(SIM_STATS.map(id => [id, clip(raw.statWords?.[id], 6)]).filter(([, word]) => word))
  const says = cleanSays(raw.says)
  const gifts = cleanGifts(raw.gifts)
  const dossiers = cleanDossiers(raw.dossiers)
  const starts = cleanStarts(raw.starts)
  const mysteries = cleanMysteries(raw.mysteries)
  const bounties = cleanBounties(raw.bounties)
  const eventEvery = Math.max(1, Math.min(3, Math.round(Number(raw.eventEvery) || 1)))

  return {
    level,
    archetype,
    theme,
    words,
    // Plugins may read this venue and not act on it (plans/81).
    ...(raw.plugins === false ? { plugins: false } : {}),
    ...(cleanBoard(raw.board) ? { board: cleanBoard(raw.board) } : {}),
    baseAp: Math.max(2, Math.min(5, Math.round(Number(raw.baseAp) || base.baseAp))),
    startFunds: Math.max(50, Math.min(5000, Math.round(Number(raw.startFunds) || base.startFunds))),
    ...(cleanBondTiers(raw.bondTiers) ? { bondTiers: cleanBondTiers(raw.bondTiers) } : {}),
    // 数值表 (tune.js): only the numbers the card sets otherwise.
    ...(Object.keys(tune).length ? { tune } : {}),
    // 钱的尺度 (effects.js moneyShown): only kept when it is not the venue's own.
    ...(Number(raw.moneyScale) > 0 && Number(raw.moneyScale) !== 1 ? { moneyScale: Math.max(0.01, Math.min(20, Number(raw.moneyScale))) } : {}),
    features,
    goals,
    slots,
    catalog,
    relics,
    cast,
    events,
    moods,
    ...(factions.length ? { factions } : {}),
    ...(factionTiers ? { factionTiers } : {}),
    ...(recruits.length ? { recruits, recruit: cleanRecruitWords(raw.recruit) } : {}),
    ...(endings.length ? { endings, length: cleanLength(raw.length) } : {}),
    ...(debt ? { debt } : {}),
    ...(eventEvery !== 1 ? { eventEvery } : {}),
    ...(keeper ? { keeper } : {}),
    ...(keepers.length ? { keepers } : {}),
    ...(calendar.length ? { calendar } : {}),
    ...(notices.length ? { notices } : {}),
    ...(birthdays ? { birthdays } : {}),
    ...(gear.length ? { gear } : {}),
    ...(materials.length ? { materials } : {}),
    ...(blueprints.length ? { blueprints } : {}),
    ...(temper ? { temper } : {}),
    ...(beasts.length ? { beasts } : {}),
    ...(areas.length ? { areas, provisions } : {}),
    ...(pledges.length ? { pledges } : {}),
    ...(feasts.length ? { feasts } : {}),
    ...(tastes ? { tastes } : {}),
    ...(vips.length ? { vips } : {}),
    ...(pairs.length ? { pairs } : {}),
    ...(grades ? { grades } : {}),
    ...(ventures ? { ventures } : {}),
    ...(beds ? { beds } : {}),
    ...(Object.keys(statWords).length ? { statWords } : {}),
    ...(says ? { says } : {}),
    ...(gifts.length ? { gifts } : {}),
    ...(dossiers.length ? { dossiers } : {}),
    ...(starts.length ? { starts } : {}),
    ...(mysteries.length ? { mysteries } : {}),
    ...(bounties.length ? { bounties } : {}),
    ...(Object.keys(bindings).length ? { bindings } : {}),
    ...(production ? { production } : {}),
    ...(patrons ? { patrons } : {}),
    ...(debt && deeds.length ? { deeds } : {}),
    ...(scenes.length ? { scenes } : {}),
    ...(cleanUpgrades(raw.upgrades) ? { upgrades: cleanUpgrades(raw.upgrades) } : {}),
  }
}

/** What a place costs to take to its second, third, fourth and fifth level, as a card writes it: four, none below the one before; else null. */
function cleanUpgrades(raw) {
  const list = (Array.isArray(raw) ? raw.slice(0, 4) : []).map(value => Math.max(10, Math.min(100000, Math.round(Number(value)) || 0)))
  return list.length === 4 && list.every((value, i) => !i || value >= list[i - 1]) ? list : null
}

/**
 * 开场 (`starts`): how the venue stands on its first day by the opening the story began with, told by one of the story's
 * variables: [{ var: '主角.出身', is: '…', guests?: [names], flags?: [marks], fame?, dust?, gear? }]. Who the opening has at
 * the tables is who the board has; the marks are what events of that opening ask for; the rest is what it brings along.
 */
function cleanStarts(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 20).map(item => ({
    var: clip(item?.var, 80),
    is: clip(item?.is, 80),
    guests: [...new Set((Array.isArray(item?.guests) ? item.guests : []).map(name => clip(name, 24)).filter(Boolean))].slice(0, 3),
    flags: [...new Set((Array.isArray(item?.flags) ? item.flags : []).map(name => clip(name, 24)).filter(Boolean))].slice(0, 4),
    ...(Number(item?.fame) > 0 ? { fame: Math.min(60, Math.round(Number(item.fame))) } : {}),
    ...(Number(item?.dust) > 0 ? { dust: Math.min(3, Math.round(Number(item.dust))) } : {}),
    ...(clip(item?.gear, 24) ? { gear: clip(item.gear, 24) } : {}),
  })).filter(item => item.var && item.is && (item.guests.length || item.flags.length || item.fame || item.dust || item.gear))
}

/** The events the rules write whose words a card may put in its own voice (engine.js resolveSimBook). */
export const SAID = ['join', 'meet', 'heart', 'visit', 'feud']

/** A card's own words for them: { <builtin>: { text?, options? } }, {who} standing for the one it is about. null: none. */
function cleanSays(raw) {
  const out = {}
  for (const key of SAID) {
    const text = clip(raw?.[key]?.text, 160)
    const options = (Array.isArray(raw?.[key]?.options) ? raw[key].options : []).slice(0, 4).map(label => clip(label, 40))
    if (text || options.some(Boolean)) out[key] = { ...(text ? { text } : {}), ...(options.some(Boolean) ? { options } : {}) }
  }
  return Object.keys(out).length ? out : null
}

/** Such an event in the card's words, or as the rules have it. A side's own 寻仇 text stays. */
export function inCardWords(event, says) {
  const own = says?.[event.builtin]
  if (!own) return event
  const filled = text => text.replaceAll('{who}', event.who || event.side || '')
  return {
    ...event, worded: true,
    ...(own.text && event.builtin !== 'feud' ? { text: filled(own.text) } : {}),
    options: event.options.map((option, i) => (own.options?.[i] ? { ...option, label: filled(own.options[i]) } : option)),
  }
}

/**
 * 好感分档 a card writes of its own (effects.js bondTiersOf): 3 to 7 of { name, at }, the first from 0, each higher than
 * the one before; anything else is none (the five the venue has). A name is at most 8 characters.
 */
function cleanBondTiers(raw) {
  if (!Array.isArray(raw)) return null
  const tiers = []
  for (const step of raw.slice(0, 7)) {
    const name = clip(step?.name, 8)
    const at = Math.round(Number(step?.at))
    if (!name || !Number.isFinite(at)) return null
    tiers.push({ name, at: tiers.length ? at : 0 })
  }
  if (tiers.length < 3 || tiers.some((step, i) => i && (step.at <= tiers[i - 1].at || step.at > 100))) return null
  return tiers
}

export const simOn = book => Boolean(book && book.level === 'on')

/**
 * 旧卡一键挂载时，若规则书里还没有填 `cast`，自动将卡名册或状态变量中的角色映射为可排班、可送礼的五阶好感搭档。
 */
export function withDynamicCast(book, names = []) {
  if (!book || book.level !== 'on') return book
  const existing = new Set((book.cast ?? []).map(c => c.name))
  const allTags = [...new Set((book.catalog ?? []).flatMap(i => i.tags))]
  const added = names
    .map(n => clip(n, 24))
    .filter(n => n && !existing.has(n) && existing.add(n))
    .slice(0, MAX_CAST - (book.cast?.length ?? 0))
    .map((name, idx) => cleanCastMember({ name }, (book.cast?.length ?? 0) + idx, allTags))
    .filter(Boolean)
  return added.length ? { ...book, cast: [...(book.cast ?? []), ...added] } : book
}
