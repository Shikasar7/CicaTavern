// 模拟经营状态机、回合操作应用、打烊乘区跳字结算与 30 日经济配平模拟器 (plans/40).
// 页面与服务端同构运行：前端用它做 0 Token 实时盘面预览与跳字演出，服务端用它落盘 node.sim 并生成 <本轮经营纪要>。
import { randomFrom, seedOf } from '../game/dice.js'
import { numberWrite } from '../game/bindings.js'
import { getPath, unwrap } from '../vars.js'
import { ARCHETYPE_WEATHERS, cleanSimBook, inCardWords, simOn, withDynamicCast } from './archetypes.js'
import { DATE_AHEAD, DATE_BOND, DATE_MISSED, addAgenda, askForDay, bidOf, canMeet, closeAgenda, dateWith, dayHas, dayMults, marketOf, noteTrade, noticesOf } from './calendar.js'
import { isPeak, noteTalk, talkWorth, HANDS, INTEL_AT, gradeSum, LEARNED, MAX_SLOT, PATHS, PATH_AT, POST_STAT, SIM_STATS, canWork, charmLevel, crewAt, crewOf, goneFrom, hasLeft, hasPower, inCrew, leavePlace, pathOn, personOf, postScore, powerAt, seatsOf, statOf, workTogether, KEEPER_ARTS, KEEPER_TOP, artsOpen, bareStat, keeperLearns, keeperLook, keeperOf } from './crew.js'
import { climbGrade, givesOf, masterWorth, maySign, noteMade, recipeOpen, relicRoom } from './renown.js'
import { SMALL_SHARE, atEnding, hasEndings, heartEvents, finalHeartChoices, judgeEnding, payWages, seasonGoalOf, wagesOf } from './endings.js'
import { fightable, mendWall, postBosses, postBounty, probe, sendHunter, settleBout } from './bouts.js'
import { forgeOf, levelNeeds, mendForge, nightAtForge, startForge, takeForged, temper, topOf } from './forge.js'
import { SPICE, pileOf, spicesAt, stuffOf, takeAll } from './stuff.js'
import { goesDown, heardFrom, learnTaste, mendTastes, overhear, serveVip, tasteOf, tastesOn } from './tastes.js'
import { holdFeast, layDish, mendFeasts } from './feasts.js'
import { albumHelp, layOffers, ledgerOn, mendLedger, pledgeNow, takePledge, tally } from './ledger.js'
import { beastDef, evolveBeast, feedBeast, mendBeasts, petBeast, postBeast } from './beasts.js'
import { areasOn, mendTrek, tameMet, trek } from './trek.js'
import { availableHearts, settleOption, chooseSimEvent, drawSimEvent, ignoreSimEvent, pendingEventOf, playEffects, takenBy, unmet } from './events.js'
import { bondCapOf, bondOf, changeRep, drawGuests, factionById, factionOf, factionTiersOf, memberNames, moveBond, neutralRank, repOf, startRep } from './factions.js'
import { CHARMS, SHIELD_DAYS, gainGear, gearById, gearPrice, gearResale, keepShelf, mayUse, noteUse, ownsGear, shelfOf, syncGear, wearGear } from './gear.js'
import { BOND_TIERS, allRelicsOf, bondTierOf, collectSimBonuses, effectValue, moneyInner, moneyShown, nextBondTier, qualityOf, seasonOfDay } from './effects.js'
import { closeShadow, dropPlan, hushUp, shutOn, mendShadow, openShadow, payRansom, planJob, pleadFor, scoutJob, seeOffLodger, shadowEvents, startRun, takeLodger, visitEvents } from './shadow.js'
import { AMENDS, canAmend, feudEvents, givesSum, makeAmends, tokensFrom } from './sides.js'
import { clueOf, linkFor } from './mystery.js'
import { raise, riseOf, settleKnots } from './rise.js'
import { addStockItem, countOf, takeMany, takeStockItem } from './stock.js'
import { batchOn, costFor, daysAt, handOf, harvestBatch, keepGoing, knows, makeable, mayUndo, mendBatch, staffed, startBatch, undoBatch } from './yield.js'
import { almsFit, almsRoom, callTomorrow, crowding, dearer, fillMenus, fullHouse, goingOff, handsMult, lotAtClosing, lotRoom, lotWorth, menuAt, mendPatrons, mixForDay, nightInStore, noteMoved, patronsOn, pieceWorth, servePatrons, sharesOf, tagWorth } from './patrons.js'
import { deedsOn, mendDeeds, redeem, slotShown } from './deeds.js'
import { birthdayBy, canReceive, giftById, givenToday, giftWorth, likedBy } from './dossier.js'
import { fameLevelOf, tuned, tunedAt } from './tune.js'
import { baggable, forSale, houseOne, meetEvents, partySync, stockOf, syncAway } from './house.js'
import { callBack, canLearn, letIn, canTrain, drawPeople, gainExp, joinEvents, learnChoices, letGo, levelCapOf, noteBought, placePoints, syncStaff, tokenPrice, tokenRewards, tokensLeft, trainCost, trainGain, GROWN_STAT } from './staff.js'

const clip = (value, max = 32) => (typeof value === 'string' ? value.trim().slice(0, max) : '')

/** 柜台暗词条表：鉴定前玩家只看到表象，鉴定后揭示真实价值乘数。 */
export const HIDDEN_TRAITS = [
  { id: 'authentic', label: '名家真迹', mult: 1.75, odds: 30 },
  { id: 'heirloom', label: '传世孤品', mult: 2.4, odds: 14 },
  { id: 'ordinary', label: '品相完好', mult: 1.15, odds: 34 },
  { id: 'flawed', label: '内藏暗伤', mult: 0.55, odds: 22 },
]

const VISITOR_TITLES = {
  estate: ['微服雅客', '江南茶商', '落魄乐师', '世家管事'],
  farm: ['邻镇货郎', '草药行家', '远行旅人', '商会采买'],
  pawn: ['斗篷星客', '退役船长', '遗迹猎人', '没落贵族'],
  bistro: ['夜归旅人', '老街熟客', '美食猎手', '调酒同行'],
}

/** 从角色卡变量对象读取数值（兼容顶层与 stat_data，以及 [值, 说明] 数组）。 */
export function readBoundNumber(vars, path) {
  if (!vars || !path) return null
  const raw = unwrap(getPath(vars, path) ?? getPath({ stat_data: vars }, path))
  // An empty string or a yes/no is no number, as numberAt (game/bindings.js) reads it, not 0.
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null
  const val = Number(raw)
  return Number.isFinite(val) ? val : null
}

/** How the opening the story began with has the first day (`book.starts`), or null. */
const startOf = (book, vars) => (vars ? book.starts ?? [] : []).find(item => String(unwrap(getPath(vars, item.var) ?? getPath({ stat_data: vars }, item.var)) ?? '').trim() === item.is) ?? null

/** The bound money as the venue counts it (moneyScale), or null with none bound or no number there. */
function moneyOfVars(book, vars) {
  const value = readBoundNumber(vars, book?.bindings?.money)
  return value === null ? null : moneyInner(book, value)
}

/** 自动在卡的 state 里匹配金钱、天数与各角色的好感度变量路径（供旧卡一键挂载自动连通）。 */
export function guessSimBindings(state, castNames = [], factionNames = []) {
  if (!state || typeof state !== 'object') return {}
  const paths = []
  const walk = (obj, prefix = '') => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return
    for (const [k, v] of Object.entries(obj)) {
      if (k === 'stat_data' && !prefix) {
        walk(v, '')
        continue
      }
      const next = prefix ? `${prefix}.${k}` : k
      const unwrapped = unwrap(v)
      if (typeof unwrapped === 'number') paths.push([next, k, unwrapped])
      else if (v && typeof v === 'object' && !Array.isArray(v) && prefix.split('.').length < 4) walk(v, next)
    }
  }
  walk(state)

  const moneyHit = paths.find(([, key]) => /^(银两|金币|金钱|资金|铜钱|灵石|信用点|存款|余额|money|gold|funds|credits)$/i.test(key))
    ?? paths.find(([, key]) => /(银两|金币|金钱|灵石|信用点|资金)/i.test(key))
  const dayHit = paths.find(([, key]) => /^(第几天|天数|日数|day)$/i.test(key))

  const bonds = {}
  for (const name of castNames) {
    if (!name) continue
    // 「情」 alone is a bond (人物.谢无咎.情), not a word in another one (表情).
    const hit = paths.find(([full, key]) => full.includes(name) && (/(好感|好感度|羁绊|信任|亲密|affection|bond|love|favor)/i.test(key) || key === '情'))
    if (hit) bonds[name] = hit[0]
  }
  if (!Object.keys(bonds).length && castNames.length === 1) {
    const solo = paths.find(([, key]) => /^(好感|好感度|羁绊|亲密度|affection|favor)$/i.test(key))
    if (solo) bonds[castNames[0]] = solo[0]
  }

  // 声望 with a side: a number named for it (势力.天剑山庄), or one under its name that says what it is (阵营.镖局.声望).
  const rep = {}
  for (const name of factionNames) {
    if (!name) continue
    const hit = paths.find(([, key]) => key === name)
      ?? paths.find(([full, key]) => full.split('.').includes(name) && /(声望|好感|关系|友好|reputation|standing|rep)/i.test(key))
    if (hit) rep[name] = hit[0]
  }

  return {
    ...(moneyHit ? { money: moneyHit[0] } : {}),
    ...(dayHit ? { day: dayHit[0] } : {}),
    ...(Object.keys(bonds).length ? { bonds } : {}),
    ...(Object.keys(rep).length ? { rep } : {}),
  }
}

/** Who can be a partner at the venue: the card's 角色名册 (not the player), else the people in its variables, else the card itself. */
export function simCastNames(card, state = null) {
  const names = []
  const seen = new Set()
  const push = raw => {
    const n = String(raw ?? '').trim().slice(0, 24)
    if (n && !seen.has(n)) {
      seen.add(n)
      names.push(n)
    }
  }
  for (const entry of card?.media?.roster ?? []) {
    if (entry && !entry.player && entry.name) push(entry.name)
  }
  if (!names.length && state && typeof state === 'object') {
    const roles = state.角色 ?? state.人物 ?? state.characters ?? null
    if (roles && typeof roles === 'object' && !Array.isArray(roles)) {
      for (const key of Object.keys(roles)) push(key)
    }
  }
  if (!names.length && card?.name && card.media?.self !== 'none') push(card.name)
  return names.slice(0, 8)
}

/**
 * The stored book with the card's people added as partners and its variables bound (money, day, bonds), so a card
 * that was never written for a venue has both as soon as the venue is turned on.
 * The page's board and the server's turn both read the stored book through this, with the same card and the same
 * variables (those of the reply the turn continues), so they agree on who can be posted and what is bound. Nothing
 * it adds is kept in sim.json.
 * @param gameBook - the card's 游戏规则 (game.json), if any: with the rules on and no money bound here, the venue
 *   keeps its money in the variable the rules call money, so both spend from the same purse.
 */
/** 税银 paid lets the house be busy for so many days after; one not paid, where the card has it mild, costs so much 口碑. */
const PERMIT_DAYS = 7
const RECORDS_FROM = 5
const RECORDS_GAP = 4
const MILD_FAME = 6
/** What a night at the venue gives back, as shares of the most there is. */
const NIGHT = { life: 0.35, energy: 0.6, healer: 0.2 }
export function resolveSimBook(rawBook, card = null, state = null, { gameBook = null } = {}) {
  const clean = cleanSimBook(rawBook)
  if (!simOn(clean)) return clean
  // Partners from the card's people only for a book that names none (a card the venue was turned on for), and never
  // one of its sides' people: those come in as guests.
  const members = new Set(memberNames(clean))
  const withCast = clean.cast?.length ? clean : withDynamicCast(clean, simCastNames(card, state).filter(name => !members.has(name)))
  // 入伙 (staff.js): those the card lets join ask to stay when the time comes.
  // 不打不相识 (house.js): one of the card's people beaten in a fight comes by after it.
  const asks = [...joinEvents(withCast), ...(gameBook && gameBook.level === 'full' ? meetEvents(withCast) : []), ...heartEvents(withCast), ...feudEvents(withCast), ...shadowEvents(withCast), ...visitEvents(withCast)].map(event => inCardWords(event, withCast.says))
  // The rules' own come first: a card's event by the same id would take their place.
  const named = new Set(asks.map(event => event.id))
  if (asks.length) withCast.events = [...withCast.events.filter(event => !named.has(event.id)), ...asks]
  // 动手 (bouts.js): whom the card's rules know how to fight, with the rules whole; without them a fight is a roll.
  if (gameBook && gameBook.level === 'full') {
    withCast.fighters = Object.keys(gameBook.foes ?? {})
    withCast.helpers = Object.keys(gameBook.companions ?? {})
    // 切磋 (bouts.js): how strong each is, by their own level as a fighter.
    withCast.helperLevels = Object.fromEntries(withCast.helpers.map(name => [name, Math.max(1, Math.round(Number(gameBook.companions[name].level) || 1))]))
    // 歇一夜: a card that keeps the player's life in a variable of its own gets it back here as the venue closes (the rules' own night is for those that do not).
    if (gameBook.bindings?.life) withCast.nights = { healers: withCast.helpers.filter(name => gameBook.companions[name].trait?.party && gameBook.companions[name].trait.effects.some(effect => effect.id === 'regen')) }
  }
  if (withCast.events.some(event => event.options.some(option => option.fight))) withCast.events = withCast.events.map(event => (event.options.some(option => option.fight) ? { ...event, options: event.options.map(option => fightable(option, withCast.fighters ?? [])) } : event))
  const bindings = { ...(withCast.bindings ?? {}) }
  const shared = gameBook && gameBook.level !== 'off' && typeof gameBook.bindings?.money === 'string' ? gameBook.bindings.money : ''
  if (!bindings.money && shared) bindings.money = shared
  if (state && typeof state === 'object') {
    const guessed = guessSimBindings(state, [...(withCast.cast ?? []).map(c => c.name), ...members, ...(withCast.recruits ?? []).map(person => person.name)], (withCast.factions ?? []).map(faction => faction.name))
    if (!bindings.money && guessed.money) bindings.money = guessed.money
    if (!bindings.day && guessed.day) bindings.day = guessed.day
    if (guessed.bonds) bindings.bonds = { ...guessed.bonds, ...(bindings.bonds ?? {}) }
    if (guessed.rep) {
      const byId = Object.fromEntries(Object.entries(guessed.rep).map(([name, path]) => [withCast.factions.find(faction => faction.name === name).id, path]))
      bindings.rep = { ...byId, ...(bindings.rep ?? {}) }
    }
  }
  return Object.keys(bindings).length ? { ...withCast, bindings } : withCast
}

export function weatherForDay(book, day, seedBase = 'sim') {
  const pool = ARCHETYPE_WEATHERS[book?.archetype] ?? ARCHETYPE_WEATHERS.estate
  const rand = randomFrom(seedOf('sim-weather', seedBase, String(day)))
  return pool[Math.floor(rand() * pool.length)] ?? pool[0]
}

function rollHiddenTrait(rand) {
  let roll = rand() * 100
  for (const trait of HIDDEN_TRAITS) {
    roll -= trait.odds
    if (roll <= 0) return trait
  }
  return HIDDEN_TRAITS[0]
}

/** 生成当日柜台登门奇客（确定性种子）。 */
export function buildDailyVisitors(book, day, seedBase = 'sim', freeAppraise = 0) {
  if (!book?.features?.counter) return []
  const rand = randomFrom(seedOf('sim-visitors', seedBase, String(day)))
  const rawPool = (book.catalog ?? []).filter(i => i.kind !== 'product' && !i.lockedByRecipe)
  const pool = rawPool.length ? rawPool : (book.catalog ?? []).slice(0, 3)
  if (!pool.length) return []
  const titles = VISITOR_TITLES[book.archetype] ?? VISITOR_TITLES.estate
  const count = 2
  const visitors = []
  for (let i = 0; i < count; i++) {
    const item = pool[Math.floor(rand() * pool.length)]
    const trait = rollHiddenTrait(rand)
    // 偶尔由卡内搭档/角色介绍或亲自登门
    const castPick = book.cast?.length && rand() < 0.35 ? book.cast[Math.floor(rand() * book.cast.length)].name : ''
    const askPrice = Math.max(10, Math.round(item.cost * (0.95 + rand() * 0.35)))
    visitors.push({
      id: `v-${day}-${i + 1}`,
      who: castPick || titles[Math.floor(rand() * titles.length)],
      isCast: Boolean(castPick),
      itemId: item.id,
      itemName: item.name,
      tags: item.tags ?? [],
      askPrice,
      baseValue: item.price,
      traitId: trait.id,
      traitLabel: trait.label,
      traitMult: trait.mult,
      appraised: i < freeAppraise,
      done: false,
    })
  }
  return visitors
}

/** 生成当日限时委托订单（确定性种子）。 */
export function buildDailyOrders(book, day, seedBase = 'sim', unlockedRecipes = []) {
  if (!book?.features?.orders) return []
  const rand = randomFrom(seedOf('sim-orders', seedBase, String(day)))
  const unlockedSet = new Set(unlockedRecipes)
  const pool = (book.catalog ?? []).filter(i => !i.lockedByRecipe || unlockedSet.has(i.id) || unlockedSet.has(i.name))
  if (!pool.length) return []
  const count = 2
  const orders = []
  // A house that makes by the batch is asked for one: many of what is cheap, a few of what is dear.
  const batch = batchOn(book) ? { cheap: [6, 10], normal: [4, 7], fine: [2, 4], rare: [1, 2] } : null
  for (let i = 0; i < count; i++) {
    const item = pool[Math.floor(rand() * pool.length)]
    const castMember = book.cast?.length && (i === 0 || rand() < 0.5) ? book.cast[Math.floor(rand() * book.cast.length)] : null
    const asked = batch ? batch[item.tier][0] + Math.floor(rand() * (batch[item.tier][1] - batch[item.tier][0] + 1)) : 1
    const reward = Math.round(item.price * asked * (batch ? 1.3 + rand() * 0.2 : 1.65 + rand() * 0.25))
    orders.push({
      id: `ord-${day}-${i + 1}`,
      patron: castMember ? castMember.name : '商会悬赏榜',
      isCast: Boolean(castMember),
      itemId: item.id,
      itemName: item.name,
      tag: item.tags?.[0] ?? '',
      ...(batch ? { count: asked } : {}),
      daysLeft: (batch ? 3 : 2) + Math.floor(rand() * 2),
      reward,
      fameReward: 3,
      bondReward: castMember ? 5 : 0,
      done: false,
    })
  }
  return orders
}

/** 当前周期考核目标（第几期、截止第几天、目标资金）。`paid`: what share of it is paid when it is met. */
export function currentGoalOf(book, day = 1) {
  if (!book?.goals || book.goals.enabled === false) return null
  if (hasEndings(book)) {
    const goal = seasonGoalOf(book, day)
    return { ...goal, daysLeft: Math.max(0, goal.dueDay - day + 1), label: book.goals.label || '阶段经营考核' }
  }
  const every = book.goals.everyDays || 7
  const stage = Math.floor((Math.max(1, day) - 1) / every) + 1
  const dueDay = stage * every
  const target = Math.round(book.goals.baseTarget * (book.goals.growth ** (stage - 1)))
  return {
    stage,
    dueDay,
    daysLeft: Math.max(0, dueDay - day + 1),
    target,
    label: book.goals.label || '阶段经营考核',
  }
}

/** 创建第 1 天开局盘面快照。 */
export function startSimState(book, vars = null, { seedBase = 'sim' } = {}) {
  const clean = cleanSimBook(book)
  const starterRelics = clean.relics.filter(r => r.starter).map(r => r.id)
  const equippedRelics = starterRelics.slice(0, relicRoom(null, clean))
  const castState = {}
  for (const c of clean.cast) {
    const boundVal = readBoundNumber(vars, clean.bindings?.bonds?.[c.name])
    castState[c.name] = {
      bond: boundVal !== null ? Math.max(0, Math.min(100, Math.round(boundVal))) : c.initialBond ?? 10,
      energy: 3,
      inspired: false,
    }
  }

  const slots = clean.slots.map(s => ({
    id: s.id,
    unlocked: s.unlocked !== false,
    level: s.level ?? 1,
    status: 'idle', // 'idle' | 'working' | 'ready'
    itemId: '',
    itemName: '',
    daysLeft: 0,
    totalDays: 0,
    staff: '',
    showcase: null, // service 槽上架的展品 { itemId, name, star, price, tags, count }
  }))

  const boundMoney = moneyOfVars(clean, vars)
  const boundDay = readBoundNumber(vars, clean.bindings?.day)
  const day = boundDay !== null && boundDay >= 1 ? Math.floor(boundDay) : 1
  const funds = boundMoney !== null && boundMoney >= 0 ? Math.round(boundMoney) : clean.startFunds

  const draft = {
    v: 1,
    day,
    season: seasonOfDay(day, book),
    weather: weatherForDay(clean, day, seedBase),
    funds,
    fame: 10,
    fameLevel: fameLevelOf(10, clean),
    ap: clean.baseAp,
    maxAp: clean.baseAp,
    appraisedToday: 0,
    slots,
    stock: [],
    unlockedRelics: [...starterRelics],
    equippedRelics,
    unlockedRecipes: [],
    cast: castState,
    visitors: [],
    orders: [],
    goalsPassed: 0,
    goalWarnings: 0,
    lastReport: null,
    // 事件抉择 (events.js): the day's event waiting for a choice, what came of the last one, how often each has come,
    // the marks events have left, and the events chains have set for later days.
    pending: null,
    eventResult: null,
    eventLog: {},
    flags: [],
    scheduled: [],
    // 日程 (calendar.js): days agreed on and the player's notes; what was bought at the day's market.
    agenda: [],
    // 伙计 (staff.js): everyone's record, the 招贤帖 in hand, how many draws since a four-star and in all, 心得 in hand.
    staff: {},
    tokens: clean.recruits?.length ? clean.recruit.start : 0,
    pity: 0,
    drawn: 0,
    insight: 0,
    trained: [],
    // 结局 (endings.js): days running without wages, 考核 missed running, what is still owed, whom the player has told.
    unpaid: 0,
    goalMissed: 0,
    ...(clean.debt ? { debt: clean.debt.total } : {}),
    ...(deedsOn(clean) ? { deeds: [] } : {}),
    ...(clean.beds ? { bedsHad: 0 } : {}),
  }
  // What the house has in the store as it opens.
  for (const one of clean.production?.start ?? []) {
    const item = clean.catalog.find(i => i.id === one.item || i.name === one.item)
    if (item) addStockItem(draft.stock, { itemId: item.id, name: item.name, star: 1, price: item.price, tags: item.tags }, one.count)
  }

  draft.rep = startRep(clean)
  draft.bonds = {}
  syncPeople(draft, clean, vars)
  syncStaff(draft, clean)
  syncGear(draft, clean)
  // Whoever the opening has sitting there is who came in; with none of that said, whoever is drawn.
  const began = startOf(clean, vars)
  if (began) {
    draft.flags = [...began.flags]
    if (began.fame) draft.fame += began.fame
    draft.fameLevel = fameLevelOf(draft.fame, book)
    if (began.dust) draft.dust = began.dust
    if (began.gear) gainGear(draft, clean, began.gear)
  }
  const there = (began?.guests ?? []).filter(name => factionOf(clean, name) && !inCrew(draft, clean, name))
  draft.guests = there.length ? there.map(name => ({ name, faction: factionOf(clean, name).id })) : drawGuests(draft, clean, { seedBase })

  const bonuses = collectSimBonuses(draft, clean)
  draft.maxAp = bonuses.maxAp
  draft.ap = bonuses.maxAp
  draft.visitors = buildDailyVisitors(clean, day, seedBase, bonuses.appraiseFree)
  draft.orders = buildDailyOrders(clean, day, seedBase, draft.unlockedRecipes)
  if (patronsOn(clean)) fillMenus(draft, clean, { only: true })
  layOffers(draft, clean, seedBase)
  return syncBondUnlocks(draft, clean).sim
}

/**
 * 阵营 (factions.js): 声望 with each side and the bonds of the sides' people, from the card's variables where they are
 * kept there (in place on `sim`); a side the board has no 声望 with yet starts where the card says.
 */
function syncPeople(sim, book, vars) {
  sim.rep = { ...(sim.rep ?? {}) }
  for (const faction of book.factions ?? []) {
    const bound = readBoundNumber(vars, book.bindings?.rep?.[faction.id])
    if (bound !== null) sim.rep[faction.id] = Math.max(-100, Math.min(100, Math.round(bound)))
    else if (!Number.isFinite(sim.rep[faction.id])) sim.rep[faction.id] = faction.rep ?? 0
  }
  sim.bonds = { ...(sim.bonds ?? {}) }
  for (const name of new Set([...memberNames(book), ...(book.recruits ?? []).map(person => person.name), ...Object.keys(sim.left ?? {})])) {
    if (sim.cast?.[name]) continue
    const bound = readBoundNumber(vars, book.bindings?.bonds?.[name])
    if (bound !== null) sim.bonds[name] = Math.max(0, Math.min(100, Math.round(bound)))
  }
}

/** 在对话路径上找最近的一份 `node.sim` 快照。 */
export function simOnPath(path = []) {
  for (let i = path.length - 1; i >= 0; i--) {
    if (path[i]?.sim) return path[i].sim
  }
  return null
}

/** 检查角色好感度是否跨过 Lv.3（解锁独门配方）或 Lv.5（赠予传说镇店信物）。 */
export function syncBondUnlocks(sim, book) {
  const next = structuredClone(sim)
  const unlocked = []
  for (const member of (book?.cast ?? []).filter(one => !hasLeft(sim, one.name))) {
    const st = next.cast[member.name] ?? { bond: member.initialBond ?? 10, energy: 3, inspired: false }
    next.cast[member.name] = st
    const tier = bondTierOf(st.bond, book).tier
    if (tier >= 3 && member.tier3Recipe && !next.unlockedRecipes.includes(member.tier3Recipe)) {
      next.unlockedRecipes.push(member.tier3Recipe)
      unlocked.push({ kind: 'recipe', who: member.name, name: member.tier3Recipe })
    }
    if (tier >= 5 && member.tier5Relic?.id && !next.unlockedRelics.includes(member.tier5Relic.id)) {
      next.unlockedRelics.push(member.tier5Relic.id)
      if (next.equippedRelics.length < relicRoom(next, book)) next.equippedRelics.push(member.tier5Relic.id)
      unlocked.push({ kind: 'relic', who: member.name, name: member.tier5Relic.name })
    }
  }
  return { sim: next, unlocked }
}

/**
 * A kept snapshot with whatever is broken in it (a list that is null, a number that is not one) set back to how a
 * new venue starts, so a damaged save opens instead of throwing.
 */
function mendedSim(saved, book, vars, seedBase, migration) {
  let started = null
  const fresh = () => {
    if (!started) started = startSimState(book, vars, { seedBase })
    return started
  }
  const sim = structuredClone(saved)
  const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  for (const key of ['day', 'funds', 'fame', 'fameLevel', 'ap', 'maxAp']) {
    if (!Number.isFinite(sim[key])) sim[key] = fresh()[key]
  }
  sim.day = Math.max(1, Math.floor(sim.day))
  if (typeof sim.season !== 'string') sim.season = seasonOfDay(sim.day, book)
  if (!plain(sim.weather)) sim.weather = weatherForDay(book, sim.day, seedBase)
  for (const key of ['slots', 'stock', 'visitors', 'orders', 'guests']) {
    sim[key] = Array.isArray(sim[key]) ? sim[key].filter(plain) : fresh()[key]
  }
  for (const key of ['unlockedRelics', 'equippedRelics', 'unlockedRecipes']) {
    sim[key] = Array.isArray(sim[key]) ? sim[key].filter(item => typeof item === 'string') : fresh()[key]
  }
  const posted = new Set()
  for (const slot of sim.slots) {
    const there = [slot.staff, ...(Array.isArray(slot.aides) ? slot.aides : [])].filter(name => typeof name === 'string' && name && !posted.has(name) && posted.add(name)).slice(0, HANDS.length)
    slot.staff = there[0] ?? ''
    if (there.length > 1) slot.aides = there.slice(1)
    else delete slot.aides
    if (slot.path && !Object.values(PATHS).some(ways => ways.includes(slot.path))) delete slot.path
  }
  sim.stock = sim.stock.filter(item => Number.isFinite(item.count) && item.count > 0)
  for (const slot of sim.slots) mendBatch(slot, book)
  mendPatrons(sim, book)
  sim.cast = plain(sim.cast) ? Object.fromEntries(Object.entries(sim.cast).filter(([, st]) => plain(st) && Number.isFinite(st.bond))) : fresh().cast
  if (!plain(sim.lastReport)) sim.lastReport = null
  if (!plain(sim.pending) || typeof sim.pending.id !== 'string') sim.pending = null
  sim.guests = sim.guests.filter(guest => typeof guest.name === 'string')
  sim.rep = plain(sim.rep) ? Object.fromEntries(Object.entries(sim.rep).filter(([, value]) => Number.isFinite(value))) : {}
  sim.bonds = plain(sim.bonds) ? Object.fromEntries(Object.entries(sim.bonds).filter(([, value]) => Number.isFinite(value))) : {}
  if (!plain(sim.eventResult)) sim.eventResult = null
  if (!plain(sim.bounty)) delete sim.bounty
  if (!plain(sim.sparred) || !Array.isArray(sim.sparred.who)) delete sim.sparred
  if (sim.sparWon !== undefined) sim.sparWon = Array.isArray(sim.sparWon) ? [...new Set(sim.sparWon.filter(name => typeof name === 'string'))].slice(0, 200) : []
  const whole = value => Number.isInteger(value) && value >= 0
  sim.staff = plain(sim.staff)
    ? Object.fromEntries(Object.entries(sim.staff).filter(([, record]) => plain(record) && plain(record.stats) && ['star', 'rank', 'level', 'exp'].every(key => whole(record[key])) && ['craft', 'host', 'arms', 'wits'].every(key => Number.isFinite(record.stats[key]))))
    : {}
  for (const key of ['unpaid', 'goalMissed']) if (!whole(sim[key])) sim[key] = 0
  if (!book.debt) delete sim.debt
  else if (!whole(sim.debt) || sim.debt > book.debt.total) sim.debt = book.debt.total
  sim.fameLevel = fameLevelOf(sim.fame, book)
  const funds = sim.funds
  mendDeeds(sim, book)
  migration.refund = sim.funds - funds
  mendWall(sim, book)
  mendForge(sim, book)
  mendBeasts(sim, book)
  mendTrek(sim, book)
  mendFeasts(sim, book)
  mendTastes(sim, book)
  if (sim.records !== undefined) sim.records = plain(sim.records) ? Object.fromEntries(Object.entries(sim.records).filter(([, value]) => Number.isFinite(value) && value > 0)) : {}
  if (!plain(sim.ending) || typeof sim.ending.id !== 'string') delete sim.ending
  if (typeof sim.heart !== 'string' || !sim.heart) delete sim.heart
  // A board from before there were 招贤帖 starts with what a new one has.
  if (!whole(sim.tokens)) sim.tokens = book.recruits?.length ? book.recruit.start : 0
  for (const key of ['pity', 'drawn', 'insight']) if (!whole(sim[key])) sim[key] = 0
  sim.trained = Array.isArray(sim.trained) ? sim.trained.filter(name => typeof name === 'string') : []
  if (!plain(sim.bought) || !whole(sim.bought.week) || !whole(sim.bought.count)) delete sim.bought
  if (!plain(sim.repTop)) delete sim.repTop
  if (!Number.isFinite(sim.fameTop)) delete sim.fameTop
  sim.eventLog = plain(sim.eventLog) ? Object.fromEntries(Object.entries(sim.eventLog).filter(([, log]) => plain(log) && Number.isFinite(log.last))) : {}
  sim.flags = Array.isArray(sim.flags) ? sim.flags.filter(flag => typeof flag === 'string') : []
  sim.scheduled = Array.isArray(sim.scheduled) ? sim.scheduled.filter(item => plain(item) && typeof item.id === 'string' && Number.isFinite(item.day)) : []
  sim.agenda = Array.isArray(sim.agenda) ? sim.agenda.filter(item => plain(item) && typeof item.id === 'string' && Number.isFinite(item.day)) : []
  if (!plain(sim.traded)) delete sim.traded
  for (const key of ['dust', 'core']) if (sim[key] !== undefined && !whole(sim[key])) delete sim[key]
  if (sim.talked && !(plain(sim.talked) && plain(sim.talked.who))) delete sim.talked
  if (!plain(sim.given) || !Array.isArray(sim.given.who)) delete sim.given
  for (const key of ['pairs', 'mastery', 'amends']) {
    if (sim[key] !== undefined && (!plain(sim[key]) || Object.values(sim[key]).some(value => !Number.isFinite(value)))) delete sim[key]
  }
  if (typeof sim.signature !== 'string' || !maySign(sim, sim.signature, book)) delete sim.signature
  if (sim.grade !== undefined && !whole(sim.grade)) delete sim.grade
  if (sim.look !== undefined && !keeperLook(sim, book)) delete sim.look
  if (sim.keeper && !(plain(sim.keeper) && whole(sim.keeper.exp) && whole(sim.keeper.level) && whole(sim.keeper.points))) delete sim.keeper
  if (sim.keeper) {
    const stats = plain(sim.keeper.stats) ? sim.keeper.stats : {}
    sim.keeper = { ...sim.keeper, level: Math.max(1, Math.min(KEEPER_TOP, sim.keeper.level)), stats: Object.fromEntries(SIM_STATS.filter(id => whole(stats[id])).map(id => [id, stats[id]])), arts: KEEPER_ARTS.filter(art => Array.isArray(sim.keeper.arts) && sim.keeper.arts.includes(art)) }
  }
  sim.left = plain(sim.left) ? Object.fromEntries(Object.entries(sim.left).filter(([name, one]) => plain(one) && Number.isFinite(one.day) && (book.cast ?? []).some(member => member.name === name))) : {}
  if (!Object.keys(sim.left).length) delete sim.left
  sim.waiting = (Array.isArray(sim.waiting) ? sim.waiting : []).filter(one => plain(one) && typeof one.name === 'string')
  if (!sim.waiting.length) delete sim.waiting
  if (!book.beds) delete sim.bedsHad
  // A board from before there were beds: room for as many as it has.
  else if (!whole(sim.bedsHad)) sim.bedsHad = Object.keys(sim.staff).length
  if (sim.gear?.shelf && !(whole(sim.gear.shelf.round) && Array.isArray(sim.gear.shelf.ids))) delete sim.gear.shelf
  return sim
}

/**
 * 合成当前最新经营状态：将 `savedSim` 与最新的绑定变量 `vars` 对齐。
 * `game` (house.js gameView): the card's 游戏规则 as the venue sees them, null with them off, undefined when not known.
 */
export function simStateOf(book, savedSim, vars = null, { seedBase = 'sim', game, migration = {} } = {}) {
  if (!simOn(book)) return null
  migration.refund = 0
  const base = savedSim && typeof savedSim === 'object' ? mendedSim(savedSim, book, vars, seedBase, migration) : startSimState(book, vars, { seedBase })
  // 补齐后来在规则书里新增的设施槽或新登场角色
  const slotMap = new Map((base.slots ?? []).map(s => [s.id, s]))
  base.slots = (book.slots ?? []).map(def => slotMap.get(def.id) ?? {
    id: def.id, unlocked: def.unlocked !== false, level: def.level ?? 1,
    status: 'idle', itemId: '', itemName: '', daysLeft: 0, totalDays: 0, staff: '', showcase: null,
  })

  if (!base.cast) base.cast = {}
  for (const member of book.cast ?? []) {
    if (!base.cast[member.name] && !hasLeft(base, member.name)) base.cast[member.name] = { bond: member.initialBond ?? 10, energy: 3, inspired: false }
  }
  syncStaff(base, book)
  mendLedger(base, book, seedBase)
  settleKnots(base, book)
  syncGear(base, book)
  mendShadow(base, book)
  for (const name of Object.keys(base.staff)) {
    const boundBond = readBoundNumber(vars, book.bindings?.bonds?.[name])
    if (boundBond !== null) base.cast[name].bond = Math.max(0, Math.min(100, Math.round(boundBond)))
  }

  const boundMoney = moneyOfVars(book, vars)
  if (boundMoney !== null) base.funds = Math.max(0, Math.round(boundMoney)) + migration.refund
  syncPeople(base, book, vars)
  syncAway(base, book, game)
  if (patronsOn(book)) fillMenus(base, book, { only: true })

  const synced = syncBondUnlocks(base, book).sim
  const bonuses = collectSimBonuses(synced, book)
  synced.maxAp = bonuses.maxAp
  if (synced.ap > synced.maxAp) synced.ap = synced.maxAp
  return synced
}

function rollOutputStar(rand, qualityBonus = 0, slotLevel = 1) {
  const boost = qualityBonus + (slotLevel - 1) * 0.12
  const roll = rand()
  if (roll < 0.04 + boost * 0.22) return 4
  if (roll < 0.16 + boost * 0.45) return 3
  if (roll < 0.42 + boost * 0.65) return 2
  return 1
}

export { addStockItem, allRelicsOf, costFor, crowding, daysAt }

/** 清洗前端传来的操作队列。 */
/** The most operations one turn takes. */
export const MOST_OPS = 200
export function cleanSimOps(ops) {
  if (!Array.isArray(ops)) return []
  const VALID = new Set([
    'plant', 'craft', 'harvest', 'stock_service', 'sell_stock', 'assign',
    'appraise', 'haggle', 'fulfill_order', 'buy_relic', 'equip_relic', 'unequip_relic',
    'unlock_slot', 'upgrade_slot', 'path', 'signature', 'amends', 'art', 'look', 'ascend', 'link', 'gift', 'talk_cast', 'serve', 'chat', 'choose', 'confess', 'hunt', 'bout',
    'buy_token', 'draw', 'train', 'study', 'learn', 'dismiss', 'house', 'to_bag', 'from_bag', 'repay', 'agree', 'postpone', 'meet', 'note', 'unnote', 'trade', 'raise', 'wear', 'buy_gear', 'sell_gear', 'recall', 'run', 'scout', 'job', 'rescue', 'ransom', 'plead', 'hush', 'lodge', 'unlodge', 'unplan', 'continue', 'open_day',
    // 成批生产 (yield.js), 按客人卖 (patrons.js), 地契 (deeds.js)
    'order', 'harvest_all', 'tend', 'menu', 'menu_same', 'redeem', 'buy_recipe', 'fill_posts',
    // 头目 asked after (bouts.js), 铁匠炉 (forge.js)
    'probe', 'forge', 'temper',
    // 活物 (beasts.js)
    'feed', 'pet', 'evolve', 'post_beast',
    // 外出 (trek.js)
    'trek', 'tame',
    // 账本 (ledger.js)
    'pledge',
    // 席面 (feasts.js)
    'lay',
    // 识客 (tastes.js)
    'treat',
    // 舍饭, and whether what goes off is sent to the pedlar at closing (patrons.js)
    'alms', 'keep_over',
  ])
  const kept = ops.filter(op => op && typeof op === 'object' && VALID.has(op.op))
  // A closing immediately after the last accepted action gets its own slot.
  const limit = kept[MOST_OPS]?.op === 'open_day' ? MOST_OPS + 1 : MOST_OPS
  const closing = kept.length > limit ? kept.slice(limit - 1).filter(op => op.op === 'open_day').slice(0, 1) : []
  return [...kept.slice(0, limit - closing.length), ...closing]
    .map(op => ({
      op: op.op,
      ...(op.slotId ? { slotId: clip(op.slotId, 24) } : {}),
      ...(op.itemId ? { itemId: clip(op.itemId, 24) } : {}),
      ...(op.who ? { who: clip(op.who, op.op === 'house' ? 40 : 24) } : {}),
      ...(op.op === 'from_bag' ? { name: clip(op.name, 40) } : {}),
      ...(op.op === 'from_bag' || op.op === 'to_bag' ? { count: Math.max(1, Math.min(99, Math.round(Number(op.count)) || 1)) } : {}),
      ...(op.visitorId ? { visitorId: clip(op.visitorId, 24) } : {}),
      ...(op.orderId ? { orderId: clip(op.orderId, 24) } : {}),
      ...(op.relicId ? { relicId: clip(op.relicId, 24) } : {}),
      ...(op.eventId ? { eventId: clip(op.eventId, 48) } : {}),
      ...(op.op === 'open_day' && op.heartId ? { heartId: clip(op.heartId, 48) } : {}),
      ...(op.gear ? { gear: clip(op.gear, 24) } : {}),
      ...(op.op === 'gift' && op.gift ? { gift: clip(op.gift, 24) } : {}),
      // 暗账 (shadow.js): the load, the job, the guest without a name; who goes along; whom to ask.
      ...(['run', 'scout', 'job', 'lodge', 'look'].includes(op.op) ? { id: clip(op.id, 24) } : {}),
      ...(op.op === 'job' || op.op === 'rescue' ? { crew: (Array.isArray(op.crew) ? op.crew : []).map(name => clip(name, 24)).filter(Boolean).slice(0, 3) } : {}),
      ...(op.op === 'plead' ? { side: clip(op.side, 24) } : {}),
      ...(op.op === 'path' ? { path: clip(op.path, 12) } : {}),
      ...(op.op === 'link' ? { a: clip(op.a, 24), b: clip(op.b, 24) } : {}),
      ...(op.op === 'art' ? { art: clip(op.art, 12) } : {}),
      ...(op.op === 'assign' && op.off === true ? { off: true } : {}),
      ...(op.op === 'wear' ? { slot: op.slot === 'charm' ? 'charm' : 'tool' } : {}),
      ...(op.op === 'raise' ? { ...(SIM_STATS.includes(op.stat) ? { stat: op.stat } : {}), count: Math.max(1, Math.min(20, Math.round(Number(op.count)) || 1)) } : {}),
      ...(op.op === 'trade' ? { offer: clip(op.offer, 8) } : {}),
      ...(op.op === 'note' ? { text: clip(op.text, 40) } : {}),
      ...(op.op === 'unnote' ? { id: clip(op.id, 12) } : {}),
      ...(op.op === 'redeem' || op.op === 'probe' || op.op === 'pledge' || op.op === 'lay' || ((op.op === 'hunt' || op.op === 'bout') && op.id) ? { id: clip(op.id, 24) } : {}),
      ...(['feed', 'pet', 'evolve', 'post_beast'].includes(op.op) ? { beast: clip(op.beast, 24) } : {}),
      ...(op.op === 'trek' ? {
        area: clip(op.area, 24), crew: (Array.isArray(op.crew) ? op.crew : []).map(name => clip(name, 24)).filter(Boolean).slice(0, 3), food: Math.max(0, Math.min(12, Math.round(Number(op.food)) || 0)), salves: Math.max(0, Math.min(6, Math.round(Number(op.salves)) || 0)),
        picks: (Array.isArray(op.picks) ? op.picks : []).slice(0, 8).map(pick => (Number(pick) === 1 ? 1 : 0)), ...(op.stroll === true ? { stroll: true } : {}),
      } : {}),
      ...(op.op === 'lay' ? { dish: Math.max(0, Math.min(9, Math.round(Number(op.dish)) || 0)) } : {}),
      ...(op.op === 'forge' ? { blueprint: clip(op.blueprint, 24) } : {}),
      ...(op.op === 'menu' ? { items: [...new Set((Array.isArray(op.items) ? op.items : []).map(id => clip(id, 24)).filter(Boolean))].slice(0, 12) } : {}),
      ...(op.op === 'sell_stock' && typeof op.stale === 'boolean' ? { stale: op.stale } : {}),
      ...((op.op === 'sell_stock' || op.op === 'alms') && Number(op.count) > 1 ? { count: Math.min(Number.MAX_SAFE_INTEGER, Math.round(Number(op.count))) } : {}),
      ...(op.op === 'keep_over' && op.off === true ? { off: true } : {}),
      ...(['agree', 'postpone', 'note'].includes(op.op) ? { day: Math.max(1, Math.min(999, Math.round(Number(op.day)) || 1)) } : {}),
      ...(op.op === 'bout' ? { kind: ['hunt', 'spar'].includes(op.kind) ? op.kind : 'event', ...(Array.isArray(op.crew) && op.crew.length ? { crew: op.crew.map(name => clip(name, 24)).filter(Boolean).slice(0, 3) } : {}) } : {}),
      ...(op.op === 'choose' || op.op === 'learn' || (op.op === 'bout' && op.kind === 'event') ? { option: Math.max(0, Math.min(3, Math.round(Number(op.option)) || 0)) } : {}),
      ...(op.op === 'draw' ? { count: Number(op.count) === 10 ? 10 : 1 } : {}),
      ...(op.op === 'buy_token' || op.op === 'repay' ? { count: Math.max(1, Math.min(10, Math.round(Number(op.count)) || 1)) } : {}),
      ...(op.stance && ['low', 'fair', 'generous', 'pass'].includes(op.stance) ? { stance: op.stance } : {}),
      ...(op.star ? { star: Math.max(1, Math.min(4, Number(op.star) || 1)) } : {}),
    }))
}

/**
 * 计算明日预告钩子（最多 4 条最吸引玩家继续下一天的即将发生事项）。
 * `text` is the hook in Chinese (what a snapshot from before kept); the fields beside it are what it says, for the
 * page to say in its own language (sim-board.js hookText).
 */
export function buildNextDayHooks(sim, book, seedBase = 'sim') {
  const hooks = []
  for (const slot of sim.slots ?? []) {
    if (slot.status === 'ready') {
      hooks.push({ kind: 'ready', icon: '✨', item: slot.itemName, slot: slotNameOf(book, slot.id), text: `【${slot.itemName}】已在${slotNameOf(book, slot.id)}就绪，随时可收取` })
    } else if (slot.status === 'working' && slot.daysLeft === 1) {
      hooks.push({ kind: 'tomorrow', icon: '🌱', item: slot.itemName, slot: slotNameOf(book, slot.id), text: `明日成熟：${slotNameOf(book, slot.id)}的【${slot.itemName}】即将出炉` })
    }
  }
  if (patronsOn(book)) {
    const mix = mixForDay(book, sim.day, seedBase), [most] = sharesOf(sim, book, mix)
    hooks.unshift({ kind: 'mix', icon: '🏮', name: mix.name, most: most?.kind.name ?? '', more: mix.more, text: `明天【${mix.name}】：${most ? `${most.kind.name}最多` : ''}${mix.more > 0 ? '，来的人比平时多' : mix.more < 0 ? '，来的人比平时少' : ''}` })
  } else if (sim.weather?.tag && sim.weather.mult > 1) {
    hooks.push({ kind: 'weather', icon: '🏮', name: sim.weather.name, tag: sim.weather.tag, mult: sim.weather.mult, text: `今日行情【${sim.weather.name}】：[${sim.weather.tag}] 品类收益 ×${sim.weather.mult}` })
  }
  const goal = currentGoalOf(book, sim.day)
  if (goal && goal.daysLeft <= 3) {
    hooks.push({
      kind: 'goal',
      icon: '⏳',
      label: goal.label,
      daysLeft: goal.daysLeft,
      funds: sim.funds,
      target: goal.target,
      text: `距${goal.label}还剩 ${goal.daysLeft} 天（当前 ${moneyShown(book, sim.funds)} / 目标 ${moneyShown(book, goal.target)} ${book.words?.money || '金'}）`,
    })
  }
  for (const member of crewOf(sim, book)) {
    const score = sim.cast?.[member.name]?.bond ?? 0
    const next = nextBondTier(score, book)
    if (next && next.at - score <= 8) {
      hooks.push({ kind: 'bond', icon: '♥', who: member.name, gap: next.at - score, text: `${member.name}的好感即将突破新阶段（差 ${next.at - score} 点）` })
      break
    }
  }
  return hooks.slice(0, 4)
}

// What of a bonus's source the page needs to name it in its own language (effects.js collectSimBonuses).
const viaOf = src => (src.who && src.via ? { who: src.who, via: src.via, ...(src.trait ? { trait: src.trait } : {}) } : {})

function slotNameOf(book, slotId) {
  return book?.slots?.find(s => s.id === slotId)?.name ?? slotId
}

/** What an event's money is a share of on a day (events.js): the 考核 target then, or the first one's with none. */
export function eventMoneyBase(book, day) {
  // By the season in a game with a length: the same on the day of a big 考核 as on any other.
  if (hasEndings(book)) return Math.round(seasonGoalOf(book, day).target / (seasonGoalOf(book, day).big ? 1 / SMALL_SHARE : 1))
  return currentGoalOf(book, day)?.target ?? (book?.goals?.baseTarget || 260)
}

/** 好感 a dish is worth by how dear a thing it is (user 2026-12-18: 不同星级和价值的吃的，好感度增加一样): a bowl of noodles less than a fine wine. */
const DISH_TIERS = ['cheap', 'normal', 'fine', 'rare']

/** 口碑 as a level, and what a level adds to the takings: the card's 数值表 (tune.js fame.*), every 20 a level up to 10 and 8% each up to half again unless it says otherwise. */
export { fameLevelOf }
export const fameMultOf = (level, book = null) => Math.round((1 + Math.min(tuned(book, 'fame.boostMost'), (level - 1) * tuned(book, 'fame.boost'))) * 100) / 100

/** What a dish (`{ itemId, star }`) comes to: by its grade, and a 三星 one more, a 四星 two (as a present from the store); the card's 数值表 (tune.js) says how much. */
export const dishWarmth = (book, dish) => {
  const tier = (book?.catalog ?? []).find(item => item.id === dish?.itemId)?.tier
  return tuned(book, `favour.serve.${DISH_TIERS.includes(tier) ? tier : 'normal'}`) + Math.max(0, qualityOf(dish?.star ?? 1, book).gift - tunedAt(book, 'favour.byStar', 0))
}

/** 好感 a dish (`liked`: to their taste; `dish`: what is served) or a talk is worth with someone in for the day, before what they wear and where it is full. */
export function guestWarmth(sim, book, kind, liked = false, dish = null) {
  const grace = Boolean(powerAt(sim, book, 'grace')), warm = Math.max(0.5, 1 + givesSum(sim, book, 'warm') + 0.15 * albumHelp(sim, book, 'warm'))
  return Math.round((kind === 'serve' ? dishWarmth(book, dish) * (liked ? likedBy(book) : 1) * (grace ? tuned(book, 'favour.grace') : 1) : tuned(book, grace ? 'favour.graceChat' : 'favour.chat')) * warm)
}

/** The two ways of each kind of place, as the model is told them (the page says them itself). */
const PATH_NAMES = { busy: '热闹', fine: '雅座', quick: '快做', careful: '细作', wide: '多种', rich: '精养', strict: '严防', patrol: '巡夜', ears: '耳目', doors: '门路', drill: '同练', master: '名师' }
/** How many go over the counter in a day: by the hands there and the way the place has taken. */
const soldADay = slot => Math.max(1, 1 + crewAt(slot).length + (slot.path === 'busy' ? 2 : slot.path === 'fine' ? -1 : 0))
/**
 * 「约进」 of a place that sells by the guest out of what it made: what the day would bring once what is ready has been
 * taken in (全收) and the 菜单 put right (补菜单), both a tap away and free. In the morning everything is still where it
 * was made, and the bare guess would look as if trade had died. → the estimate; with those still to do, `first`
 * ('harvest_all' | 'menu_same'), the `board` it was reckoned on and `now`, what closing this minute would bring.
 */
export function estimateOnceReady(sim, book, { seedBase = 'sim' } = {}) {
  const now = estimateDailyRevenue(sim, book, { seedBase })
  if (!sim || !simOn(book) || !batchOn(book) || !patronsOn(book) || shutOn(sim) || atEnding(sim)) return now
  const { sim: board, done } = applySimOps(sim, book, [{ op: 'harvest_all' }, { op: 'menu_same' }], { seedBase })
  if (!done.length) return now
  const then = estimateDailyRevenue(board, book, { seedBase })
  return then.earned === now.earned ? now : { ...then, first: done.map(op => op.op), now: now.earned, board }
}

/** What the next level of a place costs: as the card says (`upgrades`), else the first two as ever, the last two with the season. */
export const upgradeCost = (book, slot, day) => {
  const level = slot?.level || 1
  if (book?.upgrades) return book.upgrades[Math.min(3, level - 1)]
  return level < 3 ? level * 160 : Math.max(level === 3 ? 640 : 1100, Math.round(eventMoneyBase(book, day) * (level === 3 ? 1.5 : 2.6)))
}
/** 赔礼 (sides.js): what the present costs. */
export const amendsCost = (book, day) => Math.max(20, Math.round(eventMoneyBase(book, day) * AMENDS.share))
/** How many a 练功 place can teach in a day, and what a lesson there is worth. */
export const pupilsAt = (slot, sim = null, book = null) => Math.max(1, Math.min(3, slot?.level || 1) + (slot?.path === 'drill' ? 1 : 0) + (book ? givesSum(sim, book, 'train') : 0))
export const lessonAt = (slot, book = null) => Math.round(trainGain(slot?.level, book) * (slot?.path === 'master' ? 1.5 : 1))
/** Whether a 饰物 that works every so many days does on this one. */
const charmDue = (sim, book, who, effect, day) => {
  const level = who ? charmLevel(sim, book, who, effect) : 0
  return Boolean(level) && day % CHARMS[effect][level - 1] === 0
}

/**
 * 实时预估今日若立刻点【开张营业】的预计营收与当前已点亮的乘区步骤（前端排班/上架/换招牌时 0 延迟反馈）。
 */
export function estimateDailyRevenue(sim, book, { seedBase = 'sim' } = {}) {
  if (!sim || !simOn(book)) return { earned: 0, steps: [] }
  if (shutOn(sim)) return { earned: 0, steps: [{ kind: 'base', label: book.words?.venue || '铺面', value: 0, running: 0 }], wages: wagesOf(sim, book, eventMoneyBase(book, sim.day)) }
  if (patronsOn(book)) {
    const board = { ...sim, slots: sim.slots.map(slot => ({ ...slot })) }
    fillMenus(board, book, { only: true })
    const { earned, steps, patrons, soldOut, lost } = servePatrons(board, book, { seedBase, guess: true })
    return { earned, steps, patrons, soldOut, lost, going: goingOff(sim, book), wages: wagesOf(sim, book, eventMoneyBase(book, sim.day)) }
  }
  const copy = structuredClone(sim)
  const bonuses = collectSimBonuses(copy, book)
  const steps = []
  const activeTags = new Set()
  let baseRevenue = 0
  let hasShowcaseSale = false

  for (const slot of copy.slots ?? []) {
    const def = book.slots.find(s => s.id === slot.id)
    if (!slot.unlocked || def?.kind !== 'service' || slot.damaged > 0) continue
    const levelMult = 1 + 0.25 * ((slot.level || 1) - 1)
    const staffBonus = handsMult(copy, book, slot)
    let slotBase = Math.round((def.baseIncome || 30) * levelMult * staffBonus)
    for (const name of crewAt(slot)) {
      const member = personOf(book, name)
      if (member?.specialty) activeTags.add(member.specialty)
    }
    if (slot.showcase && slot.showcase.count > 0) {
      const soldCount = Math.min(slot.showcase.count, soldADay(slot))
      const unitPrice = Math.round(slot.showcase.price * qualityOf(slot.showcase.star, book).mult * (slot.showcase.traitMult || 1) * tagWorth(copy, book, slot.showcase) * dearer(slot))
      slotBase += unitPrice * soldCount
      for (const t of slot.showcase.tags ?? []) activeTags.add(t)
      hasShowcaseSale = true
    }
    baseRevenue += slotBase
  }

  if (!hasShowcaseSale && copy.stock?.some(forSale)) {
    const autoPick = copy.stock.filter(forSale).sort((a, b) => b.price * qualityOf(b.star, book).mult - a.price * qualityOf(a.star, book).mult)[0]
    if (autoPick) {
      baseRevenue += Math.round(autoPick.price * qualityOf(autoPick.star, book).mult * (autoPick.traitMult || 1) * masterWorth(copy, autoPick.itemId, book))
      for (const t of autoPick.tags ?? []) activeTags.add(t)
    }
  }
  if (!activeTags.size && book.catalog?.[0]?.tags?.[0]) activeTags.add(book.catalog[0].tags[0])

  const crowd = crowding()
  let running = Math.max(10, baseRevenue)
  steps.push({ kind: 'base', label: book.words?.venue || '铺面', value: running, running })

  for (const src of bonuses.sources) {
    if (src.effect.id !== 'add_base') continue
    if (src.effect.tag && !activeTags.has(src.effect.tag)) continue
    const delta = effectValue(src.effect)
    running += delta
    steps.push({ kind: 'add', label: src.source, ...viaOf(src), delta, running })
  }
  for (const src of bonuses.sources) {
    if (src.effect.id !== 'mult_tag') continue
    if (src.effect.tag && !activeTags.has(src.effect.tag)) continue
    const mult = crowd(effectValue(src.effect))
    if (mult === 1) continue
    running = Math.round(running * mult)
    steps.push({ kind: 'mult', label: src.source, ...viaOf(src), mult, running })
  }
  if (copy.weather && copy.weather.mult && copy.weather.mult !== 1) {
    if (!copy.weather.tag || activeTags.has(copy.weather.tag)) {
      running = Math.round(running * copy.weather.mult)
      steps.push({ kind: 'weather', label: copy.weather.name, mult: copy.weather.mult, running })
    }
  }
  if (copy.fameLevel > 1) {
    const fameMult = fameMultOf(copy.fameLevel, book)
    running = Math.round(running * fameMult)
    steps.push({ kind: 'mult', label: `Lv.${copy.fameLevel}`, mult: fameMult, running })
  }
  for (const src of bonuses.sources) {
    if (src.effect.id !== 'mult_all') continue
    const mult = crowd(effectValue(src.effect))
    if (mult === 1) continue
    running = Math.round(running * mult)
    steps.push({ kind: 'mult', label: src.source, ...viaOf(src), mult, running })
  }
  for (const { label, mult } of dayMults(book, copy.day, activeTags, seedBase)) {
    running = Math.round(running * mult)
    steps.push({ kind: 'mult', label, mult, running })
  }
  return { earned: Math.max(0, running), steps, wages: wagesOf(copy, book, eventMoneyBase(book, copy.day)) }
}

/** The day's takings where each place has its own (in place: what is sold leaves the store): the places' 底薪 and what is on show, then every bonus that applies, one after another. → { steps, soldItems, earned } */
function counterTakings(sim, book, { seedBase, shut, bonuses }) {
  const steps = []
  const soldItems = []
  const activeTags = new Set()

  // 1. 计算所有已解锁 service 槽位的基础收入 + 上架商品售出
  let baseRevenue = 0
  for (const slot of sim.slots) {
    const def = book.slots.find(s => s.id === slot.id)
    if (shut || !slot.unlocked || def?.kind !== 'service' || slot.damaged > 0) continue
    const levelMult = 1 + 0.25 * ((slot.level || 1) - 1)
    const staffBonus = handsMult(sim, book, slot)
    let slotBase = Math.round((def.baseIncome || 30) * levelMult * staffBonus)
    for (const name of crewAt(slot)) {
      const member = personOf(book, name)
      if (member?.specialty) activeTags.add(member.specialty)
    }
    if (slot.showcase && slot.showcase.count > 0) {
      const soldCount = Math.min(slot.showcase.count, soldADay(slot))
      const unitPrice = Math.round(slot.showcase.price * qualityOf(slot.showcase.star, book).mult * (slot.showcase.traitMult || 1) * tagWorth(sim, book, slot.showcase) * dearer(slot))
      const sale = unitPrice * soldCount
      slotBase += sale
      for (const t of slot.showcase.tags ?? []) activeTags.add(t)
      soldItems.push({ name: slot.showcase.name, star: slot.showcase.star, count: soldCount, sale })
      slot.showcase.count -= soldCount
      if (slot.showcase.count <= 0) slot.showcase = null
    }
    baseRevenue += slotBase
  }

  // 若库房还有已打造好的高价值成品且展柜没来得及摆满，店员自动顺带零售最多 2 件
  if (!shut && !soldItems.length && sim.stock.some(forSale)) {
    const autoPick = sim.stock.filter(forSale).sort((a, b) => b.price * qualityOf(b.star, book).mult - a.price * qualityOf(a.star, book).mult)[0]
    const sold = takeStockItem(sim.stock, s => s.itemId === autoPick.itemId && s.star === autoPick.star, 1)
    if (sold) {
      const unit = Math.round(sold.price * qualityOf(sold.star, book).mult * (sold.traitMult || 1) * masterWorth(sim, sold.itemId, book))
      baseRevenue += unit
      for (const t of sold.tags ?? []) activeTags.add(t)
      soldItems.push({ name: sold.name, star: sold.star, count: 1, sale: unit })
    }
  }

  if (!activeTags.size && book.catalog?.[0]?.tags?.[0]) activeTags.add(book.catalog[0].tags[0])

  const crowd = crowding()
  let running = shut ? 0 : Math.max(10, baseRevenue)
  steps.push({ kind: 'base', label: `${book.words?.venue || '铺面'}基础营收`, value: running, running })

  // 2. 叠加所有命中的 add_base（招牌 / 好感常驻）
  for (const src of shut ? [] : bonuses.sources) {
    if (src.effect.id !== 'add_base') continue
    if (src.effect.tag && !activeTags.has(src.effect.tag)) continue
    const delta = effectValue(src.effect)
    running += delta
    steps.push({ kind: 'add', label: src.source, ...viaOf(src), tag: src.effect.tag || '', delta, running })
  }

  // 3. 叠加所有命中的 mult_tag（招牌 / 驻场角色专长与信赖乘区）
  for (const src of bonuses.sources) {
    if (src.effect.id !== 'mult_tag') continue
    if (src.effect.tag && !activeTags.has(src.effect.tag)) continue
    const mult = crowd(effectValue(src.effect))
    if (mult === 1) continue
    running = Math.round(running * mult)
    steps.push({ kind: 'mult', label: src.source, ...viaOf(src), tag: src.effect.tag || '', mult, running })
  }

  // 4. 今日节气/天气行情乘区
  if (sim.weather && sim.weather.mult && sim.weather.mult !== 1) {
    const weatherApplies = !sim.weather.tag || activeTags.has(sim.weather.tag)
    if (weatherApplies) {
      running = Math.round(running * sim.weather.mult)
      steps.push({ kind: 'weather', label: `行情·${sim.weather.name}`, name: sim.weather.name, tag: sim.weather.tag || '', mult: sim.weather.mult, running })
    }
  }

  // 5. 口碑等级与 mult_all 镇店全局乘区
  if (sim.fameLevel > 1) {
    const fameMult = fameMultOf(sim.fameLevel, book)
    running = Math.round(running * fameMult)
    steps.push({ kind: 'mult', label: `${book.words?.fame || '口碑'} Lv.${sim.fameLevel}`, mult: fameMult, running })
  }
  for (const src of bonuses.sources) {
    if (src.effect.id !== 'mult_all') continue
    const mult = crowd(effectValue(src.effect))
    if (mult === 1) continue
    running = Math.round(running * mult)
    steps.push({ kind: 'mult', label: src.source, ...viaOf(src), mult, running })
  }

  // A festival's or a lockdown's day (calendar.js).
  for (const { label, mult } of dayMults(book, sim.day, activeTags, seedBase)) {
    running = Math.round(running * mult)
    steps.push({ kind: 'mult', label, mult, running })
  }

  return { steps, soldItems, earned: Math.max(0, running) }
}

/** Does something with what the event chosen on is to take out of the store set aside (in place), so the day's guests do not eat it first. */
function heldBack(sim, book, ops, run) {
  const event = pendingEventOf(sim, book)
  const takes = ops.filter(op => op.op === 'choose' && op.eventId === event?.id).flatMap(op => takenBy(book, event.options[op.option]))
  const aside = takes.flatMap(one => takeMany(sim.stock, pile => pile.itemId === one.item && !pile.stale, one.count) ?? [])
  const out = run()
  for (const pile of aside) addStockItem(sim.stock, pile, pile.count)
  return out
}

/** The day's guests, with a 菜单 made for whatever place never had one (in place). */
function serveDay(sim, book, seedBase) {
  fillMenus(sim, book, { only: true })
  return servePatrons(sim, book, { seedBase })
}

/** The house's best so far (in place): `sim.records` { earned, patrons, piece }. → which of them today beat, none on the first day there is one */
function noteRecords(sim, today) {
  const was = sim.records ?? {}
  sim.records = Object.fromEntries(Object.entries(today).map(([id, value]) => [id, Math.max(was[id] ?? 0, value)]))
  return Object.keys(today).filter(id => was[id] > 0 && today[id] > was[id])
}

/**
 * 执行日终【开张营业】结算：生成逐级 `Base × Mult` 跳字步骤、推进跨天计时器、结算考核与刷新次日盘面。
 */
function settleOpenDay(sim, book, { seedBase = 'sim', reveal = true, served = null, heartId = '' } = {}) {
  const dayEnded = sim.day
  // Someone who came today has on what was kept for them.
  if (sim.gear) syncGear(sim, book)
  // The day's event left unanswered comes to what it comes to by itself, before the day is counted.
  const ignored = ignoreSimEvent(sim, book, { seedBase, moneyBase: eventMoneyBase(book, dayEnded), addItem: addStockItem })
  const rand = randomFrom(seedOf('sim-settle', seedBase, String(dayEnded)))
  const bonuses = collectSimBonuses(sim, book)
  // Shut by the law (shadow.js), not a thing is sold, whatever is put right or opened meanwhile.
  const shut = shutOn(sim)
  const byGuest = patronsOn(book)
  const { steps, soldItems, earned, ...counter } = byGuest ? served ?? serveDay(sim, book, seedBase) : counterTakings(sim, book, { seedBase, shut, bonuses })
  sim.funds += earned
  // What the house is known for, sold today, is talked about.
  const signed = sim.signature ? soldItems.find(i => i.name === book.catalog.find(one => one.id === sim.signature)?.name) : null
  // With guests served one by one, the first two are for those who found what they came for: one for half of them, both for most.
  const pleased = !byGuest ? 2 : counter.patrons.came ? Math.round((2 * counter.patrons.served) / counter.patrons.came) : 0
  sim.fame += pleased + (soldItems.some(i => i.star >= 3) ? (byGuest ? 1 : 2) : 0) + (signed ? 1 : 0)
  sim.fameLevel = fameLevelOf(sim.fame, book)

  // What would go off tonight goes to the pedlar first, where the house has it so (patrons.js); the rest is a day older, and some of it goes off.
  const lot = byGuest && !shut ? lotAtClosing(sim, book) : null
  const spoiled = byGuest ? nightInStore(sim, book) : []
  // 纪录: the best day there has been, which the 品级 asks after (renown.js).
  const records = byGuest ? noteRecords(sim, { earned, patrons: counter.patrons.came, piece: counter.ticks.reduce((most, tick) => (tick.big || tick.missed ? most : Math.max(most, tick.sale)), 0) }) : []

  if (byGuest) {
    if (book.patrons.streak) sim.streak = fullHouse(book, counter.patrons) ? (sim.streak ?? 0) + 1 : 0
    if (ledgerOn(book)) {
      for (const item of soldItems) tally(sim, book, 'sold', item.count, book.catalog.find(one => one.id === item.itemId)?.tags ?? [])
      tally(sim, book, 'served', counter.patrons.served)
      tally(sim, book, 'takings', earned)
    }
  }

  // 6. 推进跨天培育与加工计时器
  const matured = []
  const rainExtra = sim.weather?.rainBoost ? 1 : 0
  for (const slot of sim.slots) {
    if (slot.status !== 'working') continue
    delete slot.began
    const speedExtra = (batchOn(book) ? 0 : bonuses.growFlat) + (rand() < bonuses.growChance ? 1 : 0) + rainExtra + (crewAt(slot).some(name => charmDue(sim, book, name, 'quick', dayEnded)) ? 1 : 0)
    slot.daysLeft = Math.max(0, slot.daysLeft - (1 + speedExtra))
    if (slot.daysLeft === 0) {
      slot.status = 'ready'
      matured.push({ slotId: slot.id, slotName: slotNameOf(book, slot.id), itemName: slot.itemName })
    }
  }

  const forged = nightAtForge(sim, book, seedBase)
  if (forged) matured.push({ slotId: forgeOf(sim, book).id, slotName: slotNameOf(book, forgeOf(sim, book).id), itemName: forged.name })

  // 7. 驻场伙计精力结算与未排班伙计休息恢复 + 驻场默契好感 +1 + 在岗经验
  const assignedSet = new Set(sim.slots.flatMap(crewAt))
  const pairUps = workTogether(sim, book)
  const levelUps = []
  const onDuty = new Set()
  // 信物 (gear.js) that touch the whole house: a day no one tires, more learnt by all at work.
  // Whoever is worn out by the day still worked it: what they were good for at its end is asked before they go to rest.
  const atWork = { duty: powerAt(sim, book, 'duty'), calm: powerAt(sim, book, 'calm') }
  const spared = Boolean(powerAt(sim, book, 'spare')) && dayEnded % 3 === 0
  const lore = powerAt(sim, book, 'lore') ? 1.2 : 1
  const healer = powerAt(sim, book, 'heal')
  const eased = healer ? crewOf(sim, book).map(member => member.name).filter(name => sim.cast[name]?.rest > 1).sort((a, b) => sim.cast[b].rest - sim.cast[a].rest)[0] ?? '' : ''
  if (eased) sim.cast[eased].rest -= 1
  if (powerAt(sim, book, 'fame')) sim.fame += 1
  sim.fame = Math.max(0, sim.fame + givesSum(sim, book, 'fame'))
  if (powerAt(sim, book, 'forage') && dayEnded % 5 === 0 && book.catalog.length) {
    const found = book.catalog[Math.floor(rand() * book.catalog.length)]
    addStockItem(sim.stock, { itemId: found.id, name: found.name, star: 2, price: found.price, tags: found.tags }, 1)
  }
  for (const member of crewOf(sim, book)) {
    const st = sim.cast[member.name] ?? { bond: member.initialBond ?? 10, energy: 3, inspired: false }
    if (assignedSet.has(member.name) && canWork(sim, book, member.name)) {
      onDuty.add(member.name)
      if (gainExp(sim, book, member.name, Math.round(tuned(book, 'staff.dutyExp') * lore))) levelUps.push({ name: member.name, level: sim.staff[member.name].level })
    }
    if (st.rest > 0) {
      st.rest -= 1
      st.energy = st.rest ? 0 : 1
      if (!st.rest) delete st.rest
    } else if (assignedSet.has(member.name)) {
      // A house where every place wants someone every day tires them every other day, not all on the same one.
      const exempt = (batchOn(book) && (seedOf('sim-shift', member.name) + dayEnded) % 2 === 0) || spared || isPeak(sim, member.name) || (hasPower(sim, book, member.name, 'tireless') && dayEnded % 2 === 0) || charmDue(sim, book, member.name, 'ease', dayEnded) || bonuses.moodCare >= 1 || (bonuses.moodCare >= 0.5 && rand() < 0.5)
      if (!exempt) st.energy = Math.max(0, (st.energy ?? 3) - 1)
      const cap = bondCapOf(sim, book, member.name)
      if (st.bond < cap) st.bond = Math.min(cap, st.bond + tuned(book, 'favour.onDuty'))
      if (st.energy === 0) {
        // Rested, they go back to where they were.
        if (batchOn(book)) st.post = sim.slots.find(s => crewAt(s).includes(member.name))?.id
        for (const s of sim.slots) leavePlace(s, member.name)
      }
    } else {
      // Where every place wants someone every day, a day off does more for them.
      st.energy = Math.min(3, (st.energy ?? 3) + 1 + (bonuses.moodCare >= 2 || batchOn(book) ? 1 : 0))
    }
    st.inspired = false
    sim.cast[member.name] = st
  }

  // 自己人在店里做事，那家对店里至少客气些：每天 +1，到比中立高一档为止。
  for (const faction of book.factions ?? []) {
    if (!faction.members.some(name => onDuty.has(name))) continue
    if (faction.members.some(name => onDuty.has(name) && charmDue(sim, book, name, 'face', dayEnded))) changeRep(sim, book, faction.id, 1)
    const friendly = factionTiersOf(book)[neutralRank(book) + 1]
    if (friendly && repOf(sim, book, faction.id) < friendly.at) changeRep(sim, book, faction.id, 1)
  }

  // 工钱 (endings.js): for those who came to work, out of the day's takings.
  const wages = payWages(sim, book, eventMoneyBase(book, dayEnded), { calm: atWork.calm })

  // 8. 阶段考核检查（当今日刚好是考核截止日时）
  const goal = currentGoalOf(book, dayEnded)
  let goalResult = null
  if (goal && goal.dueDay === dayEnded) {
    if (sim.funds >= goal.target) {
      // 交纳考核税租（扣除目标金额的 45% 作为税银/租金，剩余归玩家继续滚动扩张，兼顾压力与留存正反馈！）
      const fee = Math.round(goal.target * (goal.paid ?? 0.45) * (atWork.duty ? 0.9 : 1) * Math.max(0.5, 1 + givesSum(sim, book, 'tax')))
      sim.funds = Math.max(0, sim.funds - fee)
      sim.goalsPassed = (sim.goalsPassed || 0) + 1
      sim.goalMissed = 0
      sim.fame += 6
      // A season's big one brings a 星辉 (rise.js), two from the second half of the year; once the story goes on past its
      // ending, a 星核 as well, so whoever was not brought all the way in time still can be.
      if (byGuest) sim.permit = dayEnded + PERMIT_DAYS
      const brings = goal.big ? { dust: dayEnded > book.length / 2 ? 2 : 1, ...(dayEnded > book.length ? { core: 1 } : {}) } : {}
      for (const [id, count] of Object.entries(brings)) sim[id] = (sim[id] ?? 0) + count
      goalResult = { passed: true, ...(goal.big ? { big: true, ...brings } : {}), stage: goal.stage, label: goal.label, target: goal.target, fee }
    } else {
      const mild = Boolean(book.goals.mild)
      sim.goalWarnings = (sim.goalWarnings || 0) + 1
      // A 税银 no more than a nuisance is never counted towards an ending: 口碑 goes down, and somebody comes about it.
      if (!mild) sim.goalMissed = (sim.goalMissed || 0) + 1
      else {
        sim.fame = Math.max(0, sim.fame - MILD_FAME)
        if (book.goals.event && (book.events ?? []).some(event => event.id === book.goals.event)) sim.scheduled = [{ id: book.goals.event, day: dayEnded + 1 }, ...(sim.scheduled ?? [])]
      }
      // 高好感角色（Lv.3 信赖以上）雪中送炭垫付差额的一半！
      const helper = crewOf(sim, book).find(c => !goneFrom(sim, c.name) && (sim.cast?.[c.name]?.bond ?? 0) >= 50)
      const rescue = helper ? Math.min(150, Math.round((goal.target - sim.funds) * 0.5)) : 0
      if (rescue > 0) sim.funds += rescue
      goalResult = { passed: false, ...(goal.big ? { big: true } : {}), stage: goal.stage, label: goal.label, target: goal.target, rescueBy: helper?.name ?? '', rescue, ...(mild ? { mild: true, fame: MILD_FAME } : {}) }
    }
  }

  // Everything that moves 口碑 in a day has: the level is what it now comes to.
  sim.fameLevel = fameLevelOf(sim.fame, book)

  // 招贤帖 (staff.js): for the 考核 passed, for 口碑 and for the sides' 声望.
  const tokens = tokenRewards(sim, book, { passed: Boolean(goalResult?.passed) })
  sim.trained = []
  const climbed = climbGrade(sim, book)
  const keeperUp = keeperLearns(sim, tuned(book, 'keeper.dailyExp') + (goalResult?.passed ? tunedAt(book, 'keeper.passExp', goalResult.big ? 1 : 0) : 0), book)
  for (const id of book.recruits?.length ? tokensFrom(sim, book, dayEnded) : []) {
    sim.tokens += 1
    tokens.push({ why: 'side', faction: factionById(book, id).name, count: 1 })
  }

  // 破纪录, from the fifth day on: word of it brings somebody.
  if (records.length && book.patrons.record && dayEnded >= RECORDS_FROM && book.recruits?.length && dayEnded - (sim.told ?? -99) >= RECORDS_GAP) {
    sim.told = dayEnded
    sim.tokens += book.patrons.record
    tokens.push({ why: 'record', count: book.patrons.record })
  }
  // 席面 (feasts.js): the table laid for today.
  const table = byGuest ? holdFeast(sim, book) : null
  const feast = table ? { id: table.feast.id, name: table.feast.name, came: table.came, names: table.names, effects: playEffects(sim, book, table.came === 'all' ? table.feast.gives : table.came === 'most' ? table.feast.some : [], { moneyBase: eventMoneyBase(book, dayEnded), addItem: addStockItem, seedBase }) } : null
  // 账本 (ledger.js): the aim of these seven days, met.
  const aim = pledgeNow(sim, book)
  const pledged = aim && !aim.done && aim.have >= aim.need ? { id: aim.item.id, name: aim.item.name, effects: playEffects(sim, book, aim.item.gives, { moneyBase: eventMoneyBase(book, dayEnded), addItem: addStockItem, seedBase }) } : null
  if (pledged) sim.pledge = { ...sim.pledge, done: true }

  // 暗账 (shadow.js): what was planned for tonight, and what the day took off 风声.
  const shadow = closeShadow(sim, book, { seedBase, moneyBase: eventMoneyBase(book, dayEnded), earned, addItem: addStockItem, reveal })

  // 结局 (endings.js): the last day's, an early one, or one an event called for.
  const askedEnding = sim.askedEnding ?? ''
  let ending = judgeEnding(sim, book, { asked: askedEnding })
  const finalists = ending && ending.kind !== 'bad' ? finalHeartChoices(sim, book) : []
  const picked = heartId && finalists.find(event => event.id === heartId)
  if (picked) {
    sim.heart = picked.heartEnding
    ending = judgeEnding(sim, book, { asked: askedEnding })
  }
  delete sim.askedEnding
  if (ending) sim.ending = ending

  // 日程 (calendar.js): whoever was left waiting on the day agreed on.
  const missed = closeAgenda(sim)
  const bids = Object.entries(sim.traded ?? {}).filter(([key]) => key.endsWith(`:${dayEnded}`)).flatMap(([, lots]) => Object.values(lots)).filter(lot => typeof lot?.won === 'boolean')
  // What was bought is only of use while its market lasts.
  if (!dayHas(book, dayEnded + 1, 'peddler', seedBase)) delete sim.traded
  for (const who of missed) moveBond(sim, book, who, -DATE_MISSED)

  // 9. 跨入新的一天，刷新天气行情、柜台奇客与委托
  sim.day = dayEnded + 1
  sim.season = seasonOfDay(sim.day, book)
  // 信物 mend: something broken put right for nothing, once in so many days.
  const broken = powerAt(sim, book, 'mend') && mayUse(sim, 'mend', dayEnded, SHIELD_DAYS) ? sim.slots.find(slot => slot.damaged > 1) : null
  if (broken) {
    broken.damaged = 1
    noteUse(sim, 'mend', dayEnded)
  }
  for (const slot of sim.slots) {
    delete slot.taught
    if (slot.damaged > 0) slot.damaged -= 1
    if (!slot.damaged) delete slot.damaged
  }
  sim.weather = weatherForDay(book, sim.day, seedBase)
  sim.appraisedToday = 0
  if (!ending) shadow.push(...openShadow(sim, book, { seedBase, reveal }))
  // A bed left empty today is slept in tonight.
  const movedIn = letIn(sim, book, seedBase)

  const unlockedCheck = syncBondUnlocks(sim, book)
  Object.assign(sim, unlockedCheck.sim)
  const nextBonuses = collectSimBonuses(sim, book)
  sim.maxAp = nextBonuses.maxAp
  sim.ap = nextBonuses.maxAp

  // 保留尚未过期的旧委托并补足今日新委托
  const keptOrders = (sim.orders ?? [])
    .filter(o => !o.done && o.daysLeft > 1)
    .map(o => ({ ...o, daysLeft: o.daysLeft - 1 }))
  const freshOrders = buildDailyOrders(book, sim.day, seedBase, sim.unlockedRecipes)
  sim.orders = [...keptOrders, ...freshOrders].slice(0, 3)
  // The gates shut (锁城): nobody new comes in, and those who were here stay on.
  const gates = Boolean(dayHas(book, sim.day, 'lockdown', seedBase))
  sim.visitors = gates ? [] : buildDailyVisitors(book, sim.day, seedBase, nextBonuses.appraiseFree)
  // What was seen through as they came in is the day's free looks used.
  sim.appraisedToday = sim.visitors.filter(visitor => visitor.appraised).length

  // Who of the sides comes in tomorrow; then tomorrow's event, which may be about one of them. A festival brings more.
  if (!gates) sim.guests = drawGuests(sim, book, { seedBase })
  if (!gates && dayHas(book, sim.day, 'festival', seedBase)) {
    for (const guest of drawGuests(sim, book, { seedBase: `${seedBase}*` })) if (!sim.guests.some(one => one.name === guest.name)) sim.guests.push(guest)
  }
  for (let n = gates ? 0 : gradeSum(sim, book, 'guest'); n > 0; n--) {
    const more = drawGuests(sim, book, { seedBase: `${seedBase}${'^'.repeat(n)}` }).find(guest => !sim.guests.some(one => one.name === guest.name))
    if (more) sim.guests.push(more)
  }
  // 信物 crowd: three days in ten one more comes in for whoever has it.
  if (!gates && powerAt(sim, book, 'crowd') && randomFrom(seedOf('sim-crowd', seedBase, String(sim.day)))() < 0.3) {
    const more = drawGuests(sim, book, { seedBase: `${seedBase}+` }).find(guest => !sim.guests.some(one => one.name === guest.name))
    if (more) sim.guests.push(more)
  }
  overhear(sim, book)
  // What a notice comes to is that day's event.
  for (const notice of noticesOf(book, seedBase)) if (notice.event && notice.day === sim.day && (book.events ?? []).some(event => event.id === notice.event)) sim.scheduled = [{ id: notice.event, day: sim.day, quiet: true }, ...(sim.scheduled ?? [])]
  // Whoever a chain is about is still here on the day it goes on.
  if (!gates) {
    for (const due of sim.scheduled ?? []) {
      const who = due.day <= sim.day ? (book.events ?? []).find(event => event.id === due.id)?.who ?? '' : ''
      const side = who && !inCrew(sim, book, who) && !sim.guests.some(guest => guest.name === who) ? factionOf(book, who) : null
      if (side) sim.guests.push({ name: who, faction: side.id })
    }
  }
  for (const event of (book.events ?? []).filter(one => one.brings && one.when?.day === sim.day && !unmet(sim, book, one.when).length)) {
    const side = inCrew(sim, book, event.who) || sim.guests.some(guest => guest.name === event.who) ? null : factionOf(book, event.who)
    if (side) sim.guests.push({ name: event.who, faction: side.id })
  }
  const asked = ending ? '' : askForDay(sim, book, seedBase)

  // The next day's event, if one comes: it waits on the board for the player's choice.
  // None after an ending: what comes next is the player's to say.
  const drawn = ending ? { event: null, scheduled: sim.scheduled ?? [] } : drawSimEvent(sim, book, { seedBase, moneyBase: eventMoneyBase(book, sim.day) })
  sim.scheduled = drawn.scheduled
  // 信物 shield: trouble turned away at the door, once in so many days.
  const guard = drawn.event?.kind === 'crisis' && !drawn.event.shadow && mayUse(sim, 'shield', sim.day, SHIELD_DAYS) ? powerAt(sim, book, 'shield') : ''
  const turned = guard ? { who: guard, title: drawn.event.title } : null
  if (turned) {
    noteUse(sim, 'shield', sim.day)
    drawn.event = null
  }
  sim.pending = drawn.event ? { id: drawn.event.id, day: sim.day } : null
  // 悬赏 (bouts.js): the notice on the wall.
  if (!ending) postBounty(sim, book, seedBase)

  if (!ending) layOffers(sim, book, seedBase)
  if (batchOn(book) || areasOn(book)) backToPosts(sim, book)
  // The new day begins with everyone at their work: what stopped for want of money or stuff is tried again.
  if (!ending) keepGoing(sim, book)
  // What the house makes of a day, for how far off the next thing is (next.js).
  if (byGuest) sim.recent = [...(sim.recent ?? []), earned - (wages?.paid ?? 0)].slice(-3)

  const hooks = buildNextDayHooks(sim, book, seedBase)
  sim.lastReport = {
    day: dayEnded,
    earned,
    steps,
    soldItems,
    matured,
    unlocked: unlockedCheck.unlocked,
    goalResult,
    hooks,
    ...(wages ? { wages } : {}),
    ...(ending ? { ending: ending.id } : {}),
    ...(levelUps.length ? { levelUps } : {}),
    ...(pairUps.length ? { pairUps } : {}),
    ...(climbed ? { grade: climbed, ...(typeof book.grades?.[0] === 'object' ? { gradeGives: givesOf(book, climbed) } : {}) } : {}),
    ...(keeperUp ? { keeperUp } : {}),
    ...(tokens.length ? { tokens } : {}),
    ...(ignored ? { event: ignored } : {}),
    ...(drawn.event ? { drawn: drawn.event.id } : {}),
    ...(missed.length ? { missed } : {}),
    ...(turned ? { turned } : {}),
    ...(shadow.length ? { shadow } : {}),
    ...(movedIn.length ? { movedIn } : {}),
    ...(bids.length ? { bids } : {}),
    ...(asked ? { asked } : {}),
    ...(byGuest ? { ...counter, spoiled, ...(lot ? { lot } : {}), ...(records.length ? { records } : {}), ...(book.patrons.streak && sim.streak ? { streak: sim.streak } : {}) } : {}),
    ...(pledged ? { pledged } : {}),
    ...(feast ? { feast } : {}),
  }
  return finalists
}

/**
 * The turn's operations with the event chosen on put after the rest of the day's, just before closing. The page is not
 * told what a choice comes to, so nothing it has shown (whom a 招贤帖 brought) may rest on it.
 */
function choicesLast(ops, sim, book, seedBase) {
  // What an auction comes to is as little known beforehand, and the day's guests are served before either (serveDay).
  const sealed = patronsOn(book) && Boolean(dayHas(book, sim.day, 'auction', seedBase))
  const at = ops.findIndex(op => op.op === 'open_day')
  const day = at < 0 ? ops : ops.slice(0, at)
  const last = op => op.op === 'choose' || op.op === 'hunt' || (sealed && op.op === 'trade')
  return [...day.filter(op => !last(op)), ...day.filter(last), ...(at < 0 ? [] : ops.slice(at))]
}

/** Who stands where: { name: slot id }. */
const postsOf = sim => new Map((sim.slots ?? []).flatMap(slot => crewAt(slot).map(name => [name, slot.id])))

/**
 * What the turn came to for who stands where, told once when it is all done: a person sent about the house and back is
 * no news, and one taken off a post is (each order told by itself had the model write them running from door to door).
 */
function postNotes(sim, book, before) {
  const after = postsOf(sim)
  const notes = []
  for (const [name, slot] of after) {
    const from = before.get(name)
    if (from !== slot) notes.push(from ? `把【${name}】从${slotNameOf(book, from)}调到${slotNameOf(book, slot)}` : `安排【${name}】驻守${slotNameOf(book, slot)}`)
  }
  for (const [name, slot] of before) if (!after.has(name) && canWork(sim, book, name)) notes.push(`让【${name}】从${slotNameOf(book, slot)}歇了下来`)
  return notes
}

/** Orders that only say how things are to stand, so a later one can leave an earlier one without effect. */
const STANDING = new Set(['assign', 'wear', 'look', 'equip_relic', 'unequip_relic', 'note', 'unnote', 'job', 'unplan'])
const same = (a, b) => {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const keys = Object.keys(a).filter(key => a[key] !== undefined)
  return keys.length === Object.keys(b).filter(key => b[key] !== undefined).length && keys.every(key => same(a[key], b[key]))
}

/**
 * The queue without the orders that came to nothing: each one of STANDING (the first first) is left out when the board
 * ends just the same without it. One that mattered on the way (someone who sowed faster before moving on) stays.
 * @param options - as applySimOps takes them
 */
export function tidySimOps(base, book, ops, options = {}) {
  const run = list => applySimOps(base, book, list, options)
  let kept = ops
  let now = null
  // One taken out can leave another without effect: gone over again until nothing more comes out.
  for (let before = null; before !== kept;) {
    before = kept
    for (const op of before) {
      if (!STANDING.has(op.op)) continue
      now = now ?? run(kept)
      const without = kept.filter(one => one !== op)
      const then = run(without)
      if (then.dropped.length > now.dropped.length || !same(then.sim, now.sim) || !same(then.hires, now.hires) || !same(then.gameOps, now.gameOps)) continue
      kept = without
      now = then
    }
  }
  return kept
}

/** Puts someone at a place that has room (in place), the best at it leading. */
function standAt(sim, book, slot, kind, name) {
  const there = [...crewAt(slot), name].sort((a, b) => statOf(sim, book, b, POST_STAT[kind]) - statOf(sim, book, a, POST_STAT[kind]))
  slot.staff = there[0]
  if (there.length > 1) slot.aides = there.slice(1)
  else delete slot.aides
}
/** Whoever left a post worn out and is rested goes back to it, if nobody else has it (in place). */
function backToPosts(sim, book) {
  for (const [name, st] of Object.entries(sim.cast)) {
    if (!st.post) continue
    const slot = sim.slots.find(one => one.id === st.post), kind = book.slots.find(def => def.id === st.post)?.kind
    if (!slot || !POST_STAT[kind] || sim.slots.some(one => crewAt(one).includes(name))) delete st.post
    else if (canWork(sim, book, name) && st.energy > 1) {
      if (slot.unlocked && !(slot.damaged > 0) && crewAt(slot).length < seatsOf(slot, kind)) standAt(sim, book, slot, kind, name)
      delete st.post
    }
  }
}

/**
 * 补齐人手: every post that stands empty filled with whoever is best at it of those free and rested, one at each place before a
 * second anywhere, the places that sell first (in place). Nobody already at a post is moved. → how many were sent
 */
export function fillPosts(sim, book) {
  const kinds = ['service', 'craft', 'grow', 'forge', 'guard', 'intel']
  const places = sim.slots.map(slot => ({ slot, kind: book.slots.find(def => def.id === slot.id)?.kind })).filter(({ slot, kind }) => slot.unlocked && !(slot.damaged > 0) && kinds.includes(kind)).sort((a, b) => kinds.indexOf(a.kind) - kinds.indexOf(b.kind))
  const free = new Set(crewOf(sim, book).map(person => person.name).filter(name => canWork(sim, book, name) && (sim.cast[name]?.energy ?? 0) > 1 && !sim.slots.some(slot => crewAt(slot).includes(name))))
  let sent = 0
  for (let seat = 0; seat < HANDS.length && free.size; seat++) {
    for (const { slot, kind } of places) {
      if (!free.size || crewAt(slot).length !== seat || seat >= seatsOf(slot, kind)) continue
      const best = [...free].sort((a, b) => statOf(sim, book, b, POST_STAT[kind]) - statOf(sim, book, a, POST_STAT[kind]))[0]
      free.delete(best)
      standAt(sim, book, slot, kind, best)
      sent += 1
    }
  }
  return sent
}

export { LOT_SHARE } from './patrons.js'
/** What an operation of the house's counts as in the account book. */
const TALLIED = { redeem: 'bought', trek: 'treks', feed: 'fed' }
/** What the operations on a place come to where a card makes by the batch. */
const BATCH_OPS = new Set(['order', 'plant', 'craft', 'harvest', 'harvest_all', 'tend'])
const STARS = ['', '一星', '二星', '三星', '极品']

/** A piece off the fire, as the model is told it. */
const forgedNote = (book, one) => `炉子上的「${one.item.name}」打好了${one.fine ? '，火候正好，比图纸上的还要好一分' : one.paid !== undefined ? `，可店里已经有了一件，让给了过路的，收回 ${moneyShown(book, one.paid)} ${book.words?.money || '金'}` : ''}`
/** A batch taken in, as the model is told it. */
const harvestNote = one => `收了【${one.name}×${one.count}】${one.good ? '，赶上好收成，翻了一倍' : ''}${one.stars[2] || one.stars[3] ? `，其中${[3, 2].filter(i => one.stars[i]).map(i => `${STARS[i + 1]} ${one.stars[i]} 份`).join('、')}` : ''}${one.tended ? '（掌柜亲自照看过的）' : ''}`
const madeNote = one => (one.step ? [`【${one.name}】${['', '做得顺手了', '成了店里的拿手活', '做到了家，够格立成招牌'][one.step]}`] : [])

/** One of BATCH_OPS on the board (in place). → what the model is told of it, or null when it comes to nothing. */
function batchOp(sim, book, op, { seedBase, bonuses, harvests }) {
  const ready = slot => slot.status === 'ready'
  if (op.op === 'harvest' || op.op === 'harvest_all') {
    // Crops first: what they bring goes into the pot of whoever waits for it.
    const kindOf = slot => book.slots.find(def => def.id === slot.id)?.kind
    const slots = sim.slots.filter(slot => ready(slot) && (op.op === 'harvest_all' || slot.id === op.slotId)).sort((a, b) => Number(kindOf(a) !== 'grow') - Number(kindOf(b) !== 'grow'))
    const got = slots.map(slot => harvestBatch(sim, book, slot, { seedBase, bonuses })).filter(Boolean)
    const forged = takeForged(sim, book, op.slotId)
    if (!got.length && !forged) return null
    harvests.push(...got)
    if (ledgerOn(book)) {
      tally(sim, book, 'fine', got.reduce((sum, one) => sum + one.stars[2] + one.stars[3], 0))
      if (forged) tally(sim, book, 'forged')
      const best = got.filter(one => one.stars[3] && !sim.best?.includes(one.itemId)).map(one => one.itemId)
      if (best.length) sim.best = [...new Set([...(sim.best ?? []), ...best])]
    }
    if (forged) harvests.push({ slotId: forged.slotId, gear: forged.item.id, name: forged.item.name, grade: forged.item.grade, stars: [0, 0, 0, 0], count: 0, ...(forged.fine ? { fine: true } : {}), ...(forged.paid !== undefined ? { paid: forged.paid } : {}) })
    keepGoing(sim, book)
    return [...got.flatMap(one => [harvestNote(one), ...madeNote(one)]), ...(forged ? [forgedNote(book, forged)] : [])]
  }
  const slot = sim.slots.find(one => one.id === op.slotId && one.unlocked)
  const def = book.slots.find(one => one.id === op.slotId)
  if (!slot || !def) return null
  if (op.op === 'tend') {
    if (slot.status === 'idle' || slot.tended || slot.damaged > 0) return null
    // 加料 (stuff.js): what came home from the hills in place of the keeper's own hour.
    const spice = op.itemId && def.kind === 'craft' ? spicesAt(sim, book).find(one => one.item.id === op.itemId)?.item : null
    if (op.itemId ? !spice || !takeAll(sim, [{ item: spice.id, count: SPICE }]) : sim.ap < 1) return null
    if (spice) {
      slot.tended = true
      return [`往${def.name}那一锅【${slot.itemName}】里添了${spice.name}，这一批会比平时好`]
    }
    sim.ap -= 1
    slot.tended = true
    return [`掌柜亲自照看${def.name}的【${slot.itemName}】，这一批会比平时好`]
  }
  const item = makeable(sim, book, def).find(one => one.id === op.itemId)
  if (!item) return null
  if (op.op === 'order') {
    if (slot.order?.itemId === item.id && slot.status !== 'idle') return null
    // Put on only today, the batch is still to be changed for another; else it is the next that is.
    if (slot.itemId !== item.id && mayUndo(sim, slot) && staffed(sim, book, slot)) undoBatch(sim, slot)
    slot.order = { itemId: item.id }
    delete slot.stalled
    const began = slot.status === 'idle' ? startBatch(sim, book, slot) : null
    keepGoing(sim, book)
    return [`${def.name}定下做【${item.name}】${began ? `，这就开了一批（${began.count} ${def.kind === 'grow' ? '格' : '份'}）` : ''}`]
  }
  // 'plant', 'craft': the same, and the keeper does it in person where nobody is posted.
  if ((op.op === 'plant') !== (def.kind === 'grow') || slot.status !== 'idle') return null
  const { order: was, stalled } = slot
  const alone = !staffed(sim, book, slot)
  slot.order = { itemId: item.id }
  const began = startBatch(sim, book, slot, { byKeeper: true })
  if (!began) {
    if (was) slot.order = was
    else delete slot.order
    if (stalled) slot.stalled = stalled
    else delete slot.stalled
    return null
  }
  return [`${alone ? '掌柜亲手' : ''}在${def.name}${def.kind === 'grow' ? '种下' : '做上'}一批【${item.name}】（${began.count} ${def.kind === 'grow' ? '格' : '份'}，${began.days} 天后好）`]
}

/** What a 方子 costs to be taught, by the thing's 档: the dearer the thing the dearer. */
export const recipePrice = (item, book = null) => (DISH_TIERS.includes(item?.tier) ? tunedAt(book, 'price.recipes', DISH_TIERS.indexOf(item.tier)) : 400)
/** 方子 to be had for money now: what takes one, of a 第几档 the house's 品级 has come to, not known yet. */
export const recipesFor = (sim, book) => (batchOn(book) ? (book.catalog ?? []).filter(item => item.lockedByRecipe && !knows(sim, item)).map(item => ({ item, price: recipePrice(item, book), open: recipeOpen(sim, book, item) })) : [])

/** The 菜单 and the 地契 (in place). → what the model is told of it, or null when it comes to nothing. */
function houseOp(sim, book, op, seedBase) {
  const money = amount => `${moneyShown(book, amount)} ${book.words?.money || '金'}`
  if (op.op === 'buy_recipe') {
    const found = recipesFor(sim, book).find(one => one.item.id === op.itemId && one.open)
    if (!found || sim.funds < found.price) return null
    sim.funds -= found.price
    sim.unlockedRecipes.push(found.item.id)
    return [`花 ${money(found.price)}学来了【${found.item.name}】的方子`]
  }
  if (op.op === 'redeem') {
    const got = deedsOn(book) ? redeem(sim, book, op.id) : null
    if (!got) return null
    const { deed, paid } = got
    const name = id => book.slots.find(slot => slot.id === id)?.name ?? id
    const brings = [
      ...Object.entries(deed.opens.plots ?? {}).map(([id, n]) => `${name(id)}多了 ${n} 格`), ...Object.entries(deed.opens.seats ?? {}).map(([id, n]) => `${name(id)}多招呼 ${n} 位`),
      ...(deed.opens.slots ?? []).map(id => `多出一处可以置办的${name(id)}`), ...(deed.opens.kinds ?? []).map(id => `往后会有${book.patrons?.kinds.find(kind => kind.id === id)?.name ?? ''}来`),
      ...(deed.opens.aging ? ['酒能在窖里越放越香'] : []),
    ]
    if (!sim.debt) { sim.fame += 10; sim.fameLevel = fameLevelOf(sim.fame, book) }
    return [`花 ${money(paid)}从${book.debt.to ?? book.debt.name}手里赎回了「${deed.name}」的地契${brings.length ? `，${brings.join('，')}` : ''}${sim.debt ? `，还有 ${book.deeds.length - sim.deeds.length} 张没赎` : `，${book.debt.name}的地契全赎回来了`}。这一刻请写一小段：这块地方从今天起又是自己的了`]
  }
  if (op.op === 'forge') {
    const put = startForge(sim, book, op.slotId, op.blueprint)
    return put ? [`${put.alone ? '掌柜亲手生了火，' : ''}在${slotNameOf(book, forgeOf(sim, book).id)}开打「${put.item.name}」，要 ${put.days} 天`] : null
  }
  if (op.op === 'temper') {
    const made = temper(sim, book, op.gear)
    return made ? [`把「${made.item.name}」回炉又打了一遍，比先前好了一分（+${made.to}）`] : null
  }
  if (op.op === 'feed') {
    const fed = feedBeast(sim, book, op.beast, op.itemId)
    return fed ? [`喂了${fed.def.name}一份【${fed.name}】${fed.taste === 'loves' ? '，是它最爱的' : ''}${fed.ups ? `，它又长大了一点（${fed.level} 级）` : ''}`] : null
  }
  if (op.op === 'pet') {
    const done = petBeast(sim, book, op.beast)
    return done ? [`陪${done.def.name}玩了一会儿`] : null
  }
  if (op.op === 'post_beast') {
    const def = postBeast(sim, book, op.beast, op.slotId ?? '')
    return def ? [op.slotId ? `让${def.name}去${slotNameOf(book, op.slotId)}待着` : `让${def.name}歇着`] : null
  }
  if (op.op === 'evolve') {
    const grown = evolveBeast(sim, book, op.beast)
    return grown ? [`${grown.def.name}长大了，从「${grown.was.name}」长成了「${grown.form.name}」${grown.def.with ? `，${grown.def.with}就在边上看着` : ''}。${grown.form.note ? `${grown.form.note}。` : ''}这是它一辈子里要紧的一刻，请写一小段`] : null
  }
  if (op.op === 'trek') {
    const out = trek(sim, book, op, seedBase)
    if (!out) return null
    if (out.found) postBosses(sim, book)
    const { area, road, crew, got, tales, met } = out
    if (out.stroll) return [`和${crew[0]}去${area.name}走了走，什么正事也没办，就是走走（请写两个人的一段：路上看见什么、说了什么、没说什么）`]
    const mishaps = road.steps.filter(step => step.ok === false && step.foe).map(step => step.foe)
    return [[
      `带着${crew.join('、')}去了${area.name}，走了 ${road.steps.length} 处`,
      got.length ? `带回${got.map(one => `【${one.name}】×${one.count}`).join('、')}` : '空着手回来的',
      mishaps.length ? `路上撞见${[...new Set(mishaps)].join('、')}，吃了点亏` : '', met ? `遇上了一只${beastDef(book, met)?.name ?? ''}` : '',
      road.end === 'home' ? '干粮吃完了，走到一半折了回来' : out.found ? '摸清了那儿是谁说了算，回来把告示贴上了墙' : road.end === 'prize' ? '走到了最里头那处没人知道的好地方' : '',
      ...tales.map(tale => `听来一件旧事：${tale.replace(/。$/, '')}`),
    ].filter(Boolean).join('；')]
  }
  if (op.op === 'tame') {
    const done = tameMet(sim, book, op.itemId, seedBase)
    return done ? [done.ok ? `拿一份【${done.name}】把路上遇见的${done.def.name}哄回了店里，从今天起它就住下了` : `拿【${done.name}】去哄路上遇见的${done.def.name}，它吃完，抹抹嘴走了`] : null
  }
  if (op.op === 'pledge') {
    const item = takePledge(sim, book, op.id)
    return item ? [`给自己定了个这七天的盼头：${item.name}${item.note ? `（${item.note}）` : ''}`] : null
  }
  if (op.op === 'lay') {
    const put = layDish(sim, book, op)
    return put ? [`为「${put.feast.name}」备下了【${put.name}】×${put.count}${put.full ? '，一桌都齐了' : ''}`] : null
  }
  if (op.op === 'treat') {
    const at = serveVip(sim, book, op, seedBase)
    if (!at) return null
    const { vip, pile, ok } = at
    sim.vipCame = { day: sim.day, id: vip.id, ok, effects: [] }
    if (!ok) return [`给那位不报名号的客人（${vip.looks.join('；')}）上了【${pile.name}】，不对 TA 的心思。${vip.toldLose ? `后文照这个写，可以写细，不要改事实：${vip.toldLose}` : 'TA 吃完道了声谢，走了'}`]
    const base = eventMoneyBase(book, sim.day)
    const came = playEffects(sim, book, vip.gives, { moneyBase: base, addItem: addStockItem, seedBase })
    let bulk = 0, count = 0
    for (const one of vip.bulk ? sim.stock.filter(item => (item.tags ?? []).includes(vip.bulk) && !item.stale) : []) {
      const n = Math.floor(one.count / 2)
      bulk += Math.round(pieceWorth(sim, book, one) * 1.5) * n
      count += n
      one.count -= n
    }
    sim.stock = sim.stock.filter(item => item.count > 0)
    sim.funds += bulk
    sim.vipCame.effects = [...came, ...(bulk ? [{ id: 'money', size: 'large', amount: bulk }] : [])]
    return [`给那位不报名号的客人（${vip.looks.join('；')}）上了【${pile.name}】，正中 TA 的心思。${bulk ? `TA 一口气买走了 ${count} 份${vip.bulk}，给了 ${money(bulk)}。` : ''}${vip.told ? `后文照这个写，可以写细，不要改事实：${vip.told}` : ''}`]
  }
  if (op.op === 'probe') {
    const got = probe(sim, book, op.id, eventMoneyBase(book, sim.day))
    return got ? [`${got.paid ? `花 ${money(got.paid)}` : '暗格里守着的人一分钱没花，'}打听来了「${got.bounty.title}」的底细：${got.bounty.weak}`] : null
  }
  if (!patronsOn(book)) return null
  if (op.op === 'menu_same') return fillMenus(sim, book) ? ['照昨天的样子摆好了菜单，卖断的换上了别的'] : null
  const slot = sim.slots.find(one => one.id === op.slotId && one.unlocked)
  const def = book.slots.find(one => one.id === op.slotId)
  if (!slot || def?.kind !== 'service') return null
  const known = id => sim.stock.some(pile => pile.itemId === id) || (book.catalog.some(item => item.id === id) && knows(sim, book.catalog.find(item => item.id === id)))
  const was = slot.menu ?? []
  // 上架 from before there was a 菜单: that thing goes on it, in place of the last when it is full.
  const asked = op.op === 'stock_service' ? (was.includes(op.itemId) ? was : [...was.slice(0, menuAt(slot, def) - 1), op.itemId]) : op.items
  const next = asked.filter(known).slice(0, menuAt(slot, def))
  if (next.length !== Math.min(asked.length, menuAt(slot, def)) || (Array.isArray(slot.menu) && next.length === was.length && next.every((id, i) => id === was[i]))) return null
  slot.menu = next
  return next.length ? [`${def.name}今天摆：${next.map(id => sim.stock.find(pile => pile.itemId === id)?.name ?? book.catalog.find(item => item.id === id).name).join('、')}`] : []
}

/**
 * 在盘面上顺序应用一组玩家操作 `ops`（前端实时预览与服务端落盘共用）。
 * → `{ sim, done, dropped, notes, openedDay, unlocks, events, hires, harvests, gameOps, bag }`; `hires`: whom each 招贤帖 brought (staff.js drawPeople);
 * `harvests`: each batch taken in (yield.js harvestBatch).
 * `game` (house.js gameView or seenBy): what the venue knows of the card's 游戏规则. `gameOps`: what the turn's moves between
 * the store and the bag are to the sheet (sheet.js applyOps), for the caller to do; `bag`: the bag after them.
 * `battle` (game/encounter.js fightResult): the fight this turn settles, for the `bout` it was over (bouts.js).
 */
export function applySimOps(startSim, book, rawOps = [], options = {}) {
  // The visible preview keeps its rolls sealed. Only the invitation list comes from a separate
  // settlement with the server's seed, including any ending the chosen event itself triggers.
  const checkHearts = options.reveal === false && startSim && !startSim.heart && !startSim.endless
    && book?.endings?.some(ending => ending.kind === 'bond')
    && Array.isArray(rawOps) && rawOps.some(op => op?.op === 'open_day')
  const finalists = checkHearts
    ? runSimOps(startSim, book, rawOps, { ...options, own: false, reveal: true }, true).finalists
    : null
  const result = runSimOps(startSim, book, rawOps, options)
  if (finalists?.length) result.finalists = finalists
  return result
}

function runSimOps(startSim, book, rawOps, { seedBase = 'sim', reveal = true, game = null, own = false, battle = null }, collectFinalists = false) {
  if (!simOn(book) || !startSim) return { sim: startSim, done: [], dropped: [], notes: [], openedDay: false, unlocks: [], events: [], hires: [], harvests: [], gameOps: [], bag: {} }
  // `own`: the board is the caller's to change (trial.js plays thousands of turns); else a copy is.
  const sim = own ? startSim : structuredClone(startSim)
  const ops = choicesLast(cleanSimOps(rawOps), sim, book, seedBase)
  // The page shows the guests being served before the turn is written: whatever only the server knows comes after them.
  const closes = ops.some(op => op.op === 'open_day')
  let served = null
  const done = []
  const dropped = []
  const notes = []
  const allUnlocks = []
  // 事件抉择: what came of the events chosen on, or left unanswered at closing, this turn.
  const events = []
  const hires = []
  // 收获: what each batch taken in came to, for the page to show.
  const harvests = []
  const gameOps = []
  // 队伍对齐 (house.js partySync): who was of the house as the turn began.
  const houseWas = crewOf(sim, book).map(person => person.name)
  const bag = { ...(game?.things ?? {}) }
  const posts = postsOf(sim)
  let openedDay = false
  let finalists = []
  /** A bed has come free: whoever waited for one is in it. */
  const moveIn = () => {
    for (const name of letIn(sim, book, seedBase)) {
      hires.push({ name, star: sim.staff[name].star, kind: 'new' })
      notes.push(`空出了床位，【${name}】搬了进来`)
    }
    if (game) syncAway(sim, book, game)
  }

  for (const op of ops) {
    // At an ending the board is still until the player says to go on.
    if (op.op === 'continue' || atEnding(sim)) {
      if (op.op !== 'continue' || !atEnding(sim)) {
        dropped.push(op)
        continue
      }
      sim.endless = true
      // The day after the last begins now: whoever was due home is, what heat stirred up is on its way.
      const came = openShadow(sim, book, { seedBase, reveal })
      if (came.length) sim.lastReport = { ...(sim.lastReport ?? {}), shadow: [...(sim.lastReport?.shadow ?? []), ...came] }
      for (const run of came.filter(one => one.kind === 'run')) notes.push(run.ok ? `【${run.who}】押着${run.name}回来了，带回 ${moneyShown(book, run.money)} ${book.words?.money || '金'}` : `【${run.who}】押的${run.name}在路上被截了${run.held ? '，人被扣下' : '，人脱身回来了'}`)
      done.push(op)
      notes.push('决定接着把店开下去')
      continue
    }
    const bonuses = collectSimBonuses(sim, book)
    if (closes && !served && patronsOn(book) && (op.op === 'choose' || op.op === 'hunt' || (op.op === 'trade' && op.stance && dayHas(book, sim.day, 'auction', seedBase)))) served = heldBack(sim, book, ops, () => serveDay(sim, book, seedBase))

    // ── 铁匠炉 (forge.js) where nothing is made by the batch: what is done is taken out all the same.
    if (!batchOn(book) && (op.op === 'harvest' || op.op === 'harvest_all')) {
      const forged = takeForged(sim, book, op.slotId)
      if (forged) {
        done.push(op)
        notes.push(forgedNote(book, forged))
        continue
      }
    }

    // ── 成批生产 (yield.js) ──
    if (batchOn(book) && BATCH_OPS.has(op.op)) {
      const said = batchOp(sim, book, op, { seedBase, bonuses, harvests })
      if (!said) dropped.push(op)
      else {
        done.push(op)
        notes.push(...said)
      }
      continue
    }

    // ── 按客人卖 (patrons.js), 地契 (deeds.js) ──
    if (op.op === 'fill_posts') {
      const sent = fillPosts(sim, book)
      if (!sent) dropped.push(op)
      else {
        keepGoing(sim, book)
        done.push(op)
      }
      continue
    }

    if (['menu', 'menu_same', 'redeem', 'buy_recipe', 'order', 'harvest_all', 'tend', 'forge', 'temper', 'probe', 'feed', 'pet', 'evolve', 'post_beast', 'trek', 'tame', 'pledge', 'lay', 'treat'].includes(op.op) || (op.op === 'stock_service' && patronsOn(book))) {
      const said = houseOp(sim, book, op, seedBase)
      if (!said) {
        dropped.push(op)
        continue
      }
      done.push(op)
      notes.push(...said)
      if (TALLIED[op.op]) tally(sim, book, TALLIED[op.op])
      if (op.op === 'redeem') moveIn()
      continue
    }

    if (op.op === 'harvest') {
      const slot = sim.slots.find(s => s.id === op.slotId)
      const item = book.catalog.find(i => i.id === slot?.itemId || i.name === slot?.itemName)
      if (!slot || slot.status !== 'ready' || !item) {
        dropped.push(op)
        continue
      }
      const count = (item.kind === 'crop' ? 2 : 1) + ((slot.level || 1) >= 5 ? 1 : 0) + (slot.path === 'wide' ? 1 : 0)
      // 手艺: someone at the post makes a better one likelier.
      const hand = handOf(sim, book, slot)
      // By the thing and the day alone: what else was done first does not roll it again.
      const star = rollOutputStar(randomFrom(seedOf('sim-harvest', seedBase, String(sim.day), slot.id, item.id)), bonuses.qualityBonus + hand, slot.level)
      addStockItem(sim.stock, { itemId: item.id, name: item.name, star, price: item.price, tags: item.tags }, count)
      Object.assign(slot, { status: 'idle', itemId: '', itemName: '', daysLeft: 0, totalDays: 0 })
      done.push(op)
      notes.push(`收获了${star > 1 ? ` ${'★'.repeat(star)} ` : ''}【${item.name}×${count}】`)
      const step = noteMade(sim, item.id, count)
      if (step) notes.push(`【${item.name}】${['', '做得顺手了', '成了店里的拿手活', '做到了家，够格立成招牌'][step]}`)
      continue
    }

    if (op.op === 'plant') {
      const slot = sim.slots.find(s => s.id === op.slotId)
      const def = book.slots.find(s => s.id === op.slotId)
      const item = book.catalog.find(i => i.id === op.itemId && i.kind !== 'product')
      if (!slot || !slot.unlocked || slot.damaged > 0 || def?.kind !== 'grow' || slot.status !== 'idle' || !item || sim.ap < 1 || sim.funds < costFor(sim, book, item)) {
        dropped.push(op)
        continue
      }
      sim.ap -= 1
      sim.funds -= costFor(sim, book, item)
      const days = daysAt(slot, item, bonuses.growFlat)
      Object.assign(slot, { status: 'working', itemId: item.id, itemName: item.name, daysLeft: days, totalDays: days })
      done.push(op)
      notes.push(`在${def.name}投入了【${item.name}】（预计 ${days} 天完成）`)
      continue
    }

    if (op.op === 'craft') {
      const slot = sim.slots.find(s => s.id === op.slotId)
      const def = book.slots.find(s => s.id === op.slotId)
      const product = book.catalog.find(i => i.id === op.itemId && i.kind === 'product')
      const locked = product?.lockedByRecipe && !sim.unlockedRecipes.includes(product.id) && !sim.unlockedRecipes.includes(product.name)
      if (!slot || !slot.unlocked || slot.damaged > 0 || def?.kind !== 'craft' || slot.status !== 'idle' || !product || locked || sim.ap < 1) {
        dropped.push(op)
        continue
      }
      // Nothing is touched before all of it is there: an operation that comes to nothing leaves the store as it was.
      if (sim.funds < costFor(sim, book, product) || (product.from && !takeStockItem(sim.stock, st => st.itemId === product.from || st.name === product.from, 1))) {
        dropped.push(op)
        continue
      }
      sim.ap -= 1
      sim.funds -= costFor(sim, book, product)
      const days = daysAt(slot, product, bonuses.growFlat)
      Object.assign(slot, { status: 'working', itemId: product.id, itemName: product.name, daysLeft: days, totalDays: days })
      done.push(op)
      notes.push(`在${def.name}开始制作/整修【${product.name}】（需 ${days} 天）`)
      continue
    }

    if (op.op === 'stock_service') {
      const slot = sim.slots.find(s => s.id === op.slotId)
      const def = book.slots.find(s => s.id === op.slotId)
      if (!slot || !slot.unlocked || slot.damaged > 0 || def?.kind !== 'service') {
        dropped.push(op)
        continue
      }
      const picked = takeStockItem(sim.stock, s => s.itemId === op.itemId && (!op.star || s.star === op.star), 1)
      if (!picked) {
        dropped.push(op)
        continue
      }
      if (slot.showcase) {
        if (slot.showcase.itemId === picked.itemId && slot.showcase.star === picked.star) {
          slot.showcase.count += 1
        } else {
          addStockItem(sim.stock, slot.showcase, slot.showcase.count)
          slot.showcase = { ...picked, count: 1 }
        }
      } else {
        slot.showcase = { ...picked, count: 1 }
      }
      done.push(op)
      notes.push(`在${def.name}上架了【${picked.name}】`)
      continue
    }

    if (op.op === 'sell_stock' && patronsOn(book)) {
      // What the house cannot sell over the counter goes to the pedlar by the lot, for a good deal less.
      // He takes only so many a day where the card says so (patrons.js): of more than that, as many as he still will.
      const fits = s => s.itemId === op.itemId && (!op.star || s.star === op.star) && (op.stale === undefined || Boolean(s.stale) === op.stale)
      const count = Math.min(op.count ?? 1, lotRoom(sim, book), book.patrons.lots ? countOf(sim.stock, fits) : Infinity)
      const piles = stuffOf(book, op.itemId) || count < 1 ? null : takeMany(sim.stock, fits, count)
      if (!piles) {
        dropped.push(op)
        continue
      }
      const cash = lotWorth(sim, book, piles)
      sim.funds += cash
      if (book.patrons.lots) noteMoved(sim, book, 'lot', count)
      done.push(op)
      notes.push(`把【${piles[0].name}×${count}】便宜批给了过路的货郎，换得 ${moneyShown(book, cash)} ${book.words?.money || '金'}`)
      continue
    }

    if (op.op === 'alms') {
      // 舍饭: what is over given away at the door, for the name of the house and no money.
      const fits = s => s.itemId === op.itemId && (!op.star || s.star === op.star) && almsFit(book, s)
      const count = patronsOn(book) ? Math.min(op.count ?? 1, almsRoom(sim, book), countOf(sim.stock, fits)) : 0
      const piles = count < 1 ? null : takeMany(sim.stock, fits, count)
      if (!piles) {
        dropped.push(op)
        continue
      }
      // With the name of the house as high as it goes, word of it brings as many guests tomorrow instead.
      const fame = noteMoved(sim, book, 'alms', count), top = (sim.fameLevel ?? 1) >= tuned(book, 'fame.topLevel')
      if (top) callTomorrow(sim, fame)
      else sim.fame += fame
      sim.fameLevel = fameLevelOf(sim.fame, book)
      done.push(op)
      notes.push(`在门口舍了【${piles[0].name}×${count}】给过路的人${!fame ? '' : top ? `，话传开了，明天会多来 ${fame} 位客人` : `，${book.words?.fame || '口碑'}涨了一点`}`)
      continue
    }

    if (op.op === 'keep_over') {
      if (!book.patrons?.lots || (sim.keepOver === true) === (op.off !== true)) {
        dropped.push(op)
        continue
      }
      if (op.off) delete sim.keepOver
      else sim.keepOver = true
      done.push(op)
      continue
    }

    if (op.op === 'sell_stock') {
      const picked = takeStockItem(sim.stock, s => s.itemId === op.itemId && (!op.star || s.star === op.star), 1)
      if (!picked) {
        dropped.push(op)
        continue
      }
      const cash = Math.max(5, Math.round(picked.price * qualityOf(picked.star, book).mult * (picked.traitMult || 1) * masterWorth(sim, picked.itemId, book) * 0.85))
      sim.funds += cash
      done.push(op)
      notes.push(`当场零售了【${picked.name}】，换得周转金 ${moneyShown(book, cash)} ${book.words?.money || '金'}`)
      continue
    }

    if (op.op === 'assign') {
      const slot = sim.slots.find(s => s.id === op.slotId)
      if (!slot || !slot.unlocked) {
        dropped.push(op)
        continue
      }
      if (!op.who) {
        slot.staff = ''
        delete slot.aides
        done.push(op)
        continue
      }
      if (op.off) {
        if (!crewAt(slot).includes(op.who)) dropped.push(op)
        else {
          leavePlace(slot, op.who)
          done.push(op)
        }
        continue
      }
      const kind = book.slots.find(s => s.id === op.slotId)?.kind
      if (!POST_STAT[kind] || !canWork(sim, book, op.who)) {
        dropped.push(op)
        continue
      }
      for (const s of sim.slots) leavePlace(s, op.who)
      // Where there is room they join those there; where there is none they take the last one's turn. The best at it leads.
      const there = [...crewAt(slot).slice(0, seatsOf(slot, kind) - 1), op.who].sort((a, b) => statOf(sim, book, b, POST_STAT[kind]) - statOf(sim, book, a, POST_STAT[kind]))
      slot.staff = there[0]
      if (there.length > 1) slot.aides = there.slice(1)
      else delete slot.aides
      keepGoing(sim, book)
      done.push(op)
      continue
    }

    if (op.op === 'appraise') {
      const visitor = (sim.visitors ?? []).find(v => v.id === op.visitorId && !v.done && !v.appraised)
      if (!visitor) {
        dropped.push(op)
        continue
      }
      const freeLeft = Math.max(0, bonuses.appraiseFree - (sim.appraisedToday || 0))
      if (freeLeft <= 0 && sim.ap < 1) {
        dropped.push(op)
        continue
      }
      if (freeLeft <= 0) sim.ap -= 1
      sim.appraisedToday = (sim.appraisedToday || 0) + 1
      visitor.appraised = true
      done.push(op)
      notes.push(`鉴定了${visitor.who}带来的【${visitor.itemName}】：${visitor.traitLabel}`)
      continue
    }

    if (op.op === 'haggle') {
      const visitor = (sim.visitors ?? []).find(v => v.id === op.visitorId && !v.done)
      if (!visitor) {
        dropped.push(op)
        continue
      }
      const stance = op.stance || 'fair'
      if (stance === 'pass') {
        visitor.done = true
        done.push(op)
        continue
      }
      const factor = stance === 'low' ? Math.max(0.5, 0.72 - bonuses.haggleEdge * 0.25) : stance === 'generous' ? 1.25 : 1
      const pay = Math.max(5, Math.round(visitor.askPrice * factor))
      if (sim.funds < pay) {
        dropped.push(op)
        continue
      }
      sim.funds -= pay
      visitor.done = true
      visitor.appraised = true
      addStockItem(sim.stock, {
        itemId: visitor.itemId,
        name: visitor.itemName,
        star: visitor.traitId === 'heirloom' ? 3 : visitor.traitId === 'authentic' ? 2 : 1,
        price: Math.round(visitor.baseValue * (1 + bonuses.haggleEdge * 0.4)),
        tags: visitor.tags,
        traitMult: visitor.traitMult,
        traitLabel: visitor.traitLabel,
      }, 1)
      if (stance === 'low' && bonuses.haggleEdge <= 0) sim.fame = Math.max(0, sim.fame - 2)
      else if (stance === 'fair') sim.fame += 1
      else if (stance === 'generous') {
        sim.fame += 4
        if (visitor.isCast && sim.cast[visitor.who]) {
          moveBond(sim, book, visitor.who, 4)
        }
      }
      sim.fameLevel = fameLevelOf(sim.fame, book)
      const stanceWord = stance === 'low' ? '压价收下' : stance === 'generous' ? '慷慨高价收下' : '公道收下'
      done.push(op)
      notes.push(`以 ${moneyShown(book, pay)} ${book.words?.money || '金'}${stanceWord}了${visitor.who}的【${visitor.itemName}】（${visitor.traitLabel}）`)
      continue
    }

    if (op.op === 'fulfill_order') {
      const order = (sim.orders ?? []).find(o => o.id === op.orderId && !o.done)
      if (!order) {
        dropped.push(op)
        continue
      }
      // A lot is handed over whole, none of it gone off, and is worth what its pieces are on the whole.
      const asked = order.count ?? 1
      const wanted = s => (s.itemId === order.itemId || s.name === order.itemName) && !s.stale
      const lot = batchOn(book) ? takeMany(sim.stock, wanted, asked) : [takeStockItem(sim.stock, wanted, 1)]
      if (!lot?.[0]) {
        dropped.push(op)
        continue
      }
      const delivered = lot[0]
      const starBonus = asked === 1 ? qualityOf(delivered.star, book).mult : lot.reduce((sum, pile) => sum + qualityOf(pile.star, book).mult * pile.count, 0) / asked
      const payout = Math.round(order.reward * starBonus * Math.max(0.5, 1 + givesSum(sim, book, 'reward')))
      sim.funds += payout
      sim.fame += order.fameReward || 3
      sim.fameLevel = fameLevelOf(sim.fame, book)
      order.done = true
      if (order.isCast && sim.cast[order.patron]) {
        moveBond(sim, book, order.patron, order.bondReward || 5)
      }
      const check = syncBondUnlocks(sim, book)
      Object.assign(sim, check.sim)
      allUnlocks.push(...check.unlocked)
      done.push(op)
      notes.push(`向${order.patron}交付委托【${delivered.name}${asked > 1 ? `×${asked}` : ''}】，获赏金 ${moneyShown(book, payout)} ${book.words?.money || '金'}`)
      continue
    }

    if (op.op === 'buy_relic') {
      const relic = book.relics.find(r => r.id === op.relicId && !r.gift)
      if (!relic || sim.unlockedRelics.includes(relic.id) || sim.funds < (relic.cost || 180)) {
        dropped.push(op)
        continue
      }
      sim.funds -= relic.cost || 180
      sim.unlockedRelics.push(relic.id)
      if (sim.equippedRelics.length < relicRoom(sim, book)) sim.equippedRelics.push(relic.id)
      done.push(op)
      notes.push(`添置了${book.words?.relic || '镇店招牌'}【${relic.name}】`)
      continue
    }

    if (op.op === 'equip_relic') {
      if (!sim.unlockedRelics.includes(op.relicId) || sim.equippedRelics.includes(op.relicId) || sim.equippedRelics.length >= relicRoom(sim, book)) {
        dropped.push(op)
        continue
      }
      sim.equippedRelics.push(op.relicId)
      done.push(op)
      continue
    }

    if (op.op === 'unequip_relic') {
      const idx = sim.equippedRelics.indexOf(op.relicId)
      if (idx < 0) {
        dropped.push(op)
        continue
      }
      sim.equippedRelics.splice(idx, 1)
      done.push(op)
      continue
    }

    if (op.op === 'unlock_slot') {
      const slot = sim.slots.find(s => s.id === op.slotId && !s.unlocked)
      const def = book.slots.find(s => s.id === op.slotId)
      const cost = def?.unlockCost || 220
      if (!slot || !def || sim.funds < cost || !slotShown(sim, book, slot.id)) {
        dropped.push(op)
        continue
      }
      sim.funds -= cost
      slot.unlocked = true
      if (patronsOn(book)) fillMenus(sim, book, { only: true })
      done.push(op)
      notes.push(`扩建解锁了新区域【${def.name}】`)
      moveIn()
      continue
    }

    if (op.op === 'upgrade_slot') {
      const def = book.slots.find(s => s.id === op.slotId)
      const slot = sim.slots.find(s => s.id === op.slotId && s.unlocked && (s.level || 1) < Math.min(MAX_SLOT, topOf(def)))
      const cost = upgradeCost(book, slot, sim.day)
      if (!slot || !def || sim.funds < cost || !takeAll(sim, levelNeeds(def, slot.level || 1))) {
        dropped.push(op)
        continue
      }
      sim.funds -= cost
      slot.level = (slot.level || 1) + 1
      done.push(op)
      notes.push(`将【${def.name}】升级至 Lv.${slot.level}`)
      moveIn()
      continue
    }

    if (op.op === 'path') {
      const slot = sim.slots.find(s => s.id === op.slotId && s.unlocked && (s.level || 1) >= PATH_AT && !s.path)
      const def = book.slots.find(s => s.id === op.slotId)
      if (!slot || !PATHS[def?.kind]?.includes(op.path)) {
        dropped.push(op)
        continue
      }
      slot.path = op.path
      done.push(op)
      notes.push(`给【${def.name}】定了往后的路子：${PATH_NAMES[op.path]}`)
      moveIn()
      continue
    }

    if (op.op === 'amends') {
      const pay = amendsCost(book, sim.day)
      if (!canAmend(sim, book, op.who) || sim.ap < 1 || sim.funds < pay) {
        dropped.push(op)
        continue
      }
      sim.ap -= 1
      sim.funds -= pay
      makeAmends(sim, book, op.who)
      done.push(op)
      notes.push(`备了一份礼送去${factionById(book, op.who).name}赔不是，花了 ${moneyShown(book, pay)} ${book.words?.money || '金'}，对方的脸色好看了些`)
      continue
    }

    if (op.op === 'signature') {
      const item = book.catalog.find(i => i.id === op.itemId)
      if (!item || sim.signature === item.id || !maySign(sim, item.id, book)) {
        dropped.push(op)
        continue
      }
      sim.signature = item.id
      done.push(op)
      notes.push(`把【${item.name}】立成了店里的招牌`)
      continue
    }

    // 礼物 (dossier.js): a present bought as it is given, to one of the house or someone in today; one a day each.
    if (op.op === 'gift' && op.gift) {
      const present = giftById(book, op.gift)
      if (!present || !canReceive(sim, book, op.who) || givenToday(sim, op.who) || sim.funds < present.cost) {
        dropped.push(op)
        continue
      }
      const { liked, birthday, gain } = giftWorth(sim, book, op.who, present)
      sim.funds -= present.cost
      sim.given = { day: sim.day, who: [...(sim.given?.day === sim.day ? sim.given.who : []), op.who] }
      moveBond(sim, book, op.who, present.worth * (liked ? likedBy(book) : 1) * (birthday ? birthdayBy(book) : 1))
      if (liked && sim.cast?.[op.who]) sim.cast[op.who].inspired = true
      const check = syncBondUnlocks(sim, book)
      Object.assign(sim, check.sim)
      allUnlocks.push(...check.unlocked)
      done.push(op)
      notes.push(`送了${op.who}一件【${present.name}】${present.note ? `（${present.note}）` : ''}${liked ? '，正是 TA 喜欢的' : ''}${birthday ? '，今天是 TA 的生辰' : ''}，好感 +${gain}`)
      continue
    }

    if (op.op === 'gift') {
      const member = inCrew(sim, book, op.who) && !goneFrom(sim, op.who) ? personOf(book, op.who) : null
      // One a day each, from the store as bought (user 2026-12-17: 送东西没有数量限制，第一天好感就刷满了).
      if (!member || givenToday(sim, op.who)) {
        dropped.push(op)
        continue
      }
      const giftItem = stuffOf(book, op.itemId) ? null : takeStockItem(sim.stock, s => s.itemId === op.itemId && (!op.star || s.star === op.star) && !s.stale, 1)
      if (!giftItem) {
        dropped.push(op)
        continue
      }
      const st = sim.cast[member.name] ?? { bond: member.initialBond ?? 10, energy: 3, inspired: false }
      const beforeTier = bondTierOf(st.bond, book).rank ?? bondTierOf(st.bond, book).tier
      sim.cast[member.name] = st
      const { base, liked, birthday } = giftWorth(sim, book, member.name, giftItem)
      const gain = moveBond(sim, book, member.name, base * (liked ? likedBy(book) : 1) * (birthday ? birthdayBy(book) : 1))
      sim.given = { day: sim.day, who: [...(sim.given?.day === sim.day ? sim.given.who : []), member.name] }
      st.energy = 3
      if (liked) st.inspired = true
      sim.cast[member.name] = st
      const afterTier = bondTierOf(st.bond, book).rank ?? bondTierOf(st.bond, book).tier
      const check = syncBondUnlocks(sim, book)
      Object.assign(sim, check.sim)
      allUnlocks.push(...check.unlocked)
      done.push(op)
      notes.push(
        `将【${giftItem.star > 1 ? `${'★'.repeat(giftItem.star)}·` : ''}${giftItem.name}】赠予【${member.name}】`
          + `${liked ? '（正中喜好！）' : ''}${birthday ? '（今天是 TA 的生辰）' : ''}，好感 +${gain}（当前 ${st.bond}${afterTier > beforeTier ? `，突破至 Lv.${afterTier}！` : ''}）`,
      )
      continue
    }

    if (op.op === 'serve') {
      const guest = (sim.guests ?? []).find(item => item.name === op.who && !item.served)
      const picked = guest && !stuffOf(book, op.itemId) ? takeStockItem(sim.stock, s => s.itemId === op.itemId && (!op.star || s.star === op.star) && !s.stale, 1) : null
      if (!guest || !picked) {
        dropped.push(op)
        continue
      }
      const faction = factionById(book, guest.faction)
      // Nobody sends back what the house is known for.
      const taken = tastesOn(book) ? goesDown(book, guest.name, picked.tags) : ''
      const shunned = picked.itemId !== sim.signature && taken === 'shunned'
      if (taken) learnTaste(sim, book, guest.name, taken === 'liked' ? 'likes' : 'shuns')
      const liked = picked.itemId === sim.signature || (tastesOn(book) ? taken === 'liked' : (picked.tags ?? []).some(tag => (faction?.likes ?? []).includes(tag)))
      const pay = Math.round(picked.price * qualityOf(picked.star, book).mult * (picked.traitMult || 1) * masterWorth(sim, picked.itemId, book) * tuned(book, liked ? 'serve.pay.liked' : shunned ? 'serve.pay.shunned' : 'serve.pay.plain'))
      sim.funds += pay
      guest.served = true
      if (ledgerOn(book)) sim.met = { ...(sim.met ?? {}), [op.who]: (sim.met?.[op.who] ?? 0) + 1 }
      moveBond(sim, book, guest.name, shunned ? -tuned(book, 'favour.shunned') : guestWarmth(sim, book, 'serve', liked, picked))
      if (!shunned) changeRep(sim, book, guest.faction, liked ? 3 : 2)
      done.push(op)
      notes.push(`给${guest.name}上了【${picked.name}】${liked ? '（正合口味）' : shunned ? `（偏偏是 TA 忌口的，动了一筷子就放下了，说不上来是生气还是别的）` : ''}，收了 ${moneyShown(book, pay)} ${book.words?.money || '金'}`)
      continue
    }

    if (op.op === 'chat') {
      const guest = (sim.guests ?? []).find(item => item.name === op.who && !item.chatted)
      if (!guest || sim.ap < 1) {
        dropped.push(op)
        continue
      }
      sim.ap -= 1
      guest.chatted = true
      moveBond(sim, book, guest.name, guestWarmth(sim, book, 'chat'))
      const heard = heardFrom(sim, book, guest.name, seedBase)
      done.push(op)
      notes.push(`陪${guest.name}坐下说了会儿话${heard ? `，听出来 TA ${heard === 'likes' ? `爱吃${tasteOf(book, guest.name).likes.join('、')}` : `忌口${tasteOf(book, guest.name).shuns.join('、')}`}这一类的` : ''}`)
      continue
    }

    if (op.op === 'talk_cast') {
      const member = inCrew(sim, book, op.who) && !goneFrom(sim, op.who) ? personOf(book, op.who) : null
      if (!member || sim.ap < 1) {
        dropped.push(op)
        continue
      }
      sim.ap -= 1
      const st = sim.cast[member.name] ?? { bond: member.initialBond ?? 10, energy: 3, inspired: false }
      sim.cast[member.name] = st
      const was = st.bond
      moveBond(sim, book, member.name, talkWorth(sim, member.name, book))
      noteTalk(sim, member.name)
      st.energy = Math.min(3, (st.energy ?? 3) + 2)
      sim.cast[member.name] = st
      const check = syncBondUnlocks(sim, book)
      Object.assign(sim, check.sim)
      allUnlocks.push(...check.unlocked)
      done.push(op)
      notes.push(`抽空与【${member.name}】独处谈心，对方恢复了精力，好感 +${Math.round((st.bond - was) * 10) / 10}（当前 ${st.bond}）`)
      continue
    }

    if (op.op === 'raise' && !op.who) {
      // The keeper's own: one stat at a time, as far as anyone can come.
      const keeper = keeperOf(sim)
      const count = op.stat ? Math.min(op.count, keeper.points, GROWN_STAT - bareStat(sim, book, '', op.stat)) : 0
      if (count < 1) {
        dropped.push(op)
        continue
      }
      sim.keeper = { ...keeper, points: keeper.points - count, stats: { ...keeper.stats, [op.stat]: (keeper.stats[op.stat] ?? 0) + count } }
      done.push(op)
      notes.push(`掌柜自己的${book.statWords?.[op.stat] ?? { craft: '手艺', host: '待客', arms: '武艺', wits: '机灵' }[op.stat]}长进了 ${count} 点`)
      continue
    }

    if (op.op === 'art') {
      if (!KEEPER_ARTS.includes(op.art) || keeperOf(sim).arts.includes(op.art) || artsOpen(sim) < 1) {
        dropped.push(op)
        continue
      }
      sim.keeper = { ...keeperOf(sim), arts: [...keeperOf(sim).arts, op.art] }
      done.push(op)
      notes.push(`掌柜练出了一样本事：${{ talk: '会说话', early: '起得早', eye: '好眼力', thrift: '会过日子' }[op.art]}`)
      continue
    }

    if (op.op === 'link') {
      // Two clues put side by side (mystery.js): what they come to is known from here on.
      const link = linkFor(sim, book, op.a, op.b)
      if (!link) {
        dropped.push(op)
        continue
      }
      sim.flags = [...(sim.flags ?? []), link.flag]
      done.push(op)
      notes.push(`掌柜把「${clueOf(book, op.a).name}」和「${clueOf(book, op.b).name}」放在一块儿，想通了一层：${link.text}`)
      continue
    }

    if (op.op === 'ascend') {
      const step = riseOf(sim, book, op.who)
      if (!step?.able) {
        dropped.push(op)
        continue
      }
      if (step.to === 'peak') sim.core -= step.cost
      else sim.dust -= step.cost
      const rose = raise(sim, book, op.who)
      done.push(op)
      notes.push(rose.kind === 'peak' ? `【${op.who}】升到了五星，是这店里、也是这一带数一数二的人物了。掌柜和TA一路走到今天，这一刻请好好写` : rose.kind === 'star' ? `【${op.who}】又上了一层，如今是${['', '一', '二', '三', '四'][rose.star]}星的人物了` : `【${op.who}】又突破了一段，本事比从前更扎实`)
      continue
    }

    if (op.op === 'look') {
      const look = book.keepers?.find(item => item.id === op.id)
      if (!look) dropped.push(op)
      else {
        // Said once in the summary when it is settled or changed; after that the rules say it (server/sim.mjs).
        if (sim.look !== look.id) notes.push(`掌柜的样子定下了：${look.say || look.name}`)
        sim.look = look.id
        done.push(op)
      }
      continue
    }

    if (op.op === 'raise') {
      const placed = inCrew(sim, book, op.who) ? placePoints(sim, book, op.who, op.stat ?? '', op.count) : []
      if (!placed.length) dropped.push(op)
      else {
        done.push(op)
        notes.push(`【${op.who}】练出了新本事：${placed.map(([id, n]) => `${book.statWords?.[id] ?? { craft: '手艺', host: '待客', arms: '武艺', wits: '机灵' }[id]} +${n}`).join('、')}`)
      }
      continue
    }

    if (op.op === 'wear') {
      const item = gearById(book, op.gear)
      const who = op.who ?? ''
      if (!wearGear(sim, book, who, op.slot, op.gear ?? '')) dropped.push(op)
      else {
        done.push(op)
        // Who carries what is told when it is put on; taking a thing off is nothing to tell.
        if (item) notes.push(`${who ? `让【${who}】` : '掌柜自己'}${item.slot === 'tool' ? '带上了' : '戴上了'}「${item.name}」`)
      }
      continue
    }

    if (op.op === 'buy_gear') {
      const shelf = shelfOf(sim, book, eventMoneyBase(book, sim.day), seedBase)
      const found = shelf.find(one => one.item.id === op.gear && !one.sold)
      if (!found || sim.funds < found.price) {
        dropped.push(op)
        continue
      }
      keepShelf(sim, shelf.map(one => one.item.id))
      sim.funds -= found.price
      gainGear(sim, book, op.gear)
      done.push(op)
      notes.push(`花 ${moneyShown(book, found.price)} ${book.words?.money || '金'}买了「${found.item.name}」`)
      continue
    }

    if (op.op === 'sell_gear') {
      const item = gearById(book, op.gear)
      if (!item || item.slot === 'keep' || !ownsGear(sim, op.gear)) {
        dropped.push(op)
        continue
      }
      const cash = gearResale(item, eventMoneyBase(book, sim.day))
      keepShelf(sim, shelfOf(sim, book, eventMoneyBase(book, sim.day), seedBase).map(one => one.item.id))
      sim.gear = { ...sim.gear, own: sim.gear.own.filter(id => id !== op.gear) }
      syncGear(sim, book)
      sim.funds += cash
      done.push(op)
      notes.push(`把「${item.name}」卖了 ${moneyShown(book, cash)} ${book.words?.money || '金'}`)
      continue
    }

    if (op.op === 'agree' || op.op === 'postpone') {
      const held = dateWith(sim, op.who)
      const right = op.day > sim.day && op.day <= sim.day + DATE_AHEAD && (!hasEndings(book) || sim.endless || op.day <= book.length)
      // Moved without offence a day ahead or more; one they asked for is taken up, on their day or another.
      const open = op.op === 'agree' ? canMeet(sim, book, op.who) && (!held || held.by === 'them') : held && held.day > sim.day
      if (!right || !open) {
        dropped.push(op)
        continue
      }
      if (held) Object.assign(held, { day: op.day, by: 'you' })
      else if (!addAgenda(sim, { kind: 'date', who: op.who, day: op.day, by: 'you' })) {
        dropped.push(op)
        continue
      }
      done.push(op)
      notes.push(op.op === 'agree' ? `和【${op.who}】约好第 ${op.day} 天见` : `把和【${op.who}】的约改到第 ${op.day} 天，提前说过了`)
      continue
    }

    if (op.op === 'meet') {
      const held = dateWith(sim, op.who)
      if (!held || held.day !== sim.day || sim.ap < 1 || goneFrom(sim, op.who)) {
        dropped.push(op)
        continue
      }
      sim.ap -= 1
      held.done = true
      const feast = dayHas(book, sim.day, 'festival', seedBase)
      const gain = DATE_BOND * (feast ? 2 : 1)
      moveBond(sim, book, op.who, gain)
      const check = syncBondUnlocks(sim, book)
      Object.assign(sim, check.sim)
      allUnlocks.push(...check.unlocked)
      done.push(op)
      notes.push(`今天按约和【${op.who}】见面${feast ? `，正赶上${feast.name}` : ''}，好感 +${gain}（这是今天的重头戏，请写出两人见面的情形）`)
      continue
    }

    if (op.op === 'note' || op.op === 'unnote') {
      // The player's own: the story is not told of it.
      const kept = op.op === 'note' ? Boolean(op.text) && op.day >= sim.day && addAgenda(sim, { kind: 'note', text: op.text, day: op.day }) : (sim.agenda ?? []).some(item => item.kind === 'note' && item.id === op.id)
      if (!kept) {
        dropped.push(op)
        continue
      }
      if (op.op === 'unnote') sim.agenda = sim.agenda.filter(item => item.id !== op.id)
      done.push(op)
      continue
    }

    if (op.op === 'trade') {
      const market = marketOf(sim, book, eventMoneyBase(book, sim.day), seedBase)
      const offer = market?.offers.find(item => item.id === op.offer && item.done === undefined)
      const price = !offer ? 0 : market.kind === 'auction' ? bidOf(offer, op.stance) : offer.price
      // The piece the player saw: with another in its place (something bought before taken back) it is off.
      if (!offer || op.stance === 'pass' || sim.funds < price || (op.gear && offer.gear !== op.gear)) {
        dropped.push(op)
        continue
      }
      const what = offer.what === 'token' ? `${offer.count} 张${book.recruit?.token ?? '招贤帖'}` : offer.what === 'insight' ? `${offer.count} 份心得` : offer.what === 'dust' ? `${offer.count} 份${book.words?.dust || '星辉'}` : offer.what === 'core' ? `${offer.count} 颗${book.words?.core || '星核'}` : offer.what === 'gear' ? `「${offer.name}」` : offer.what === 'recipe' ? `【${offer.name}】的方子` : `【${offer.name}】×${offer.count}`
      const bidding = market.kind === 'auction'
      const kept = offer.gear ? { gear: offer.gear } : {}
      done.push(op)
      if (bidding && !reveal) {
        // Sealed until the turn is sent: the money is put down, how it goes is the server's to tell.
        sim.funds -= price
        noteTrade(sim, market.entry, offer.id, { bid: price, ...kept })
        notes.push(`在${market.entry.name}上出价 ${moneyShown(book, price)} 争${what}`)
        continue
      }
      const won = !bidding || price >= offer.limit
      noteTrade(sim, market.entry, offer.id, bidding ? { won, paid: won ? price : 0, bid: price, what: offer.what, name: offer.name, count: offer.count, ...kept } : offer.gear ? { bought: true, ...kept } : true)
      if (!won) {
        notes.push(`在${market.entry.name}上出价 ${moneyShown(book, price)} ${book.words?.money || '金'}争${what}，被别人用更高的价拍走了`)
        continue
      }
      sim.funds -= price
      if (offer.what === 'gear') gainGear(sim, book, offer.gear)
      else if (offer.what === 'token') sim.tokens = (sim.tokens ?? 0) + offer.count
      else if (offer.what === 'insight') sim.insight = (sim.insight ?? 0) + offer.count
      else if (offer.what === 'dust') sim.dust = (sim.dust ?? 0) + offer.count
      else if (offer.what === 'core') sim.core = (sim.core ?? 0) + offer.count
      else if (offer.what === 'recipe') sim.unlockedRecipes = [...new Set([...(sim.unlockedRecipes ?? []), offer.itemId])]
      else {
        const item = book.catalog.find(one => one.id === offer.itemId)
        addStockItem(sim.stock, { itemId: offer.itemId, name: offer.name, star: offer.star, price: item.price, tags: item.tags }, offer.count)
      }
      notes.push(`${bidding ? `在${market.entry.name}上拍下` : `从${market.entry.name}手里买下`}${what}，花了 ${moneyShown(book, price)} ${book.words?.money || '金'}`)
      continue
    }

    if (op.op === 'buy_token') {
      const cost = tokenPrice(eventMoneyBase(book, sim.day), book) * op.count
      if (!book.recruits?.length || op.count > tokensLeft(sim, book) || sim.funds < cost) {
        dropped.push(op)
        continue
      }
      sim.funds -= cost
      noteBought(sim, op.count, book)
      sim.tokens += op.count
      done.push(op)
      notes.push(`花 ${moneyShown(book, cost)} ${book.words?.money || '金'}买了 ${op.count} 张${book.recruit.token}`)
      continue
    }

    if (op.op === 'draw') {
      const got = book.recruits?.length ? drawPeople(sim, book, op.count, { seedBase }) : null
      if (!got) {
        dropped.push(op)
        continue
      }
      hires.push(...got)
      done.push(op)
      notes.push(`发出 ${op.count} 张${book.recruit.token}招人`)
      continue
    }

    if (op.op === 'repay') {
      // So many tenths of the whole, or what is left of it. In 地契 it is paid by the piece (redeem).
      const pay = book.debt && !deedsOn(book) ? Math.min(sim.debt ?? 0, Math.ceil((book.debt.total * op.count) / 10)) : 0
      if (!pay || sim.funds < pay) {
        dropped.push(op)
        continue
      }
      sim.funds -= pay
      sim.debt -= pay
      if (!sim.debt) { sim.fame += 10; sim.fameLevel = fameLevelOf(sim.fame, book) }
      done.push(op)
      notes.push(`还了${book.debt.to ?? book.debt.name} ${moneyShown(book, pay)} ${book.words?.money || '金'}${sim.debt ? `，还欠 ${moneyShown(book, sim.debt)} ${book.words?.money || '金'}` : `，${book.debt.name}的账全清了`}`)
      continue
    }

    if (op.op === 'house') {
      const record = houseOne(sim, book, op.who, game, { seedBase })
      if (!record) {
        dropped.push(op)
        continue
      }
      syncAway(sim, book, game)
      hires.push({ name: op.who, star: record.star, kind: 'tame' })
      done.push(op)
      notes.push(`让同行的【${op.who}】也在店里做事`)
      continue
    }

    if (op.op === 'to_bag') {
      const picked = game ? takeStockItem(sim.stock, s => s.itemId === op.itemId && (!op.star || s.star === op.star) && baggable(book, op.itemId, s), op.count) : null
      if (!picked) {
        dropped.push(op)
        continue
      }
      bag[picked.name] = (bag[picked.name] ?? 0) + op.count
      gameOps.push({ op: 'gain', name: picked.name, count: op.count, via: 'sim' })
      done.push(op)
      notes.push(`从库房拿了【${picked.name}×${op.count}】带在身上`)
      continue
    }

    if (op.op === 'from_bag') {
      if (!game || !(bag[op.name] >= op.count)) {
        dropped.push(op)
        continue
      }
      bag[op.name] -= op.count
      if (!bag[op.name]) delete bag[op.name]
      const item = stockOf(book, op.name)
      addStockItem(sim.stock, item, op.count)
      gameOps.push({ op: 'lose', name: op.name, count: op.count, via: 'sim' })
      done.push(op)
      notes.push(`把随身的【${op.name}×${op.count}】放进了库房`)
      continue
    }

    if (op.op === 'train') {
      const slot = sim.slots.find(s => s.id === op.slotId && s.unlocked && !(s.damaged > 0))
      const def = book.slots.find(s => s.id === op.slotId)
      const cost = trainCost(eventMoneyBase(book, sim.day), book)
      // A slot of level 2 teaches two a day, one of level 3 three.
      const room = def?.kind === 'train' && slot ? pupilsAt(slot, sim, book) - (slot.taught ?? 0) : 0
      if (room < 1 || sim.ap < 1 || sim.funds < cost || !canTrain(sim, book, op.who)) {
        dropped.push(op)
        continue
      }
      sim.ap -= 1
      sim.funds -= cost
      slot.taught = (slot.taught ?? 0) + 1
      sim.trained = [...sim.trained, op.who]
      const levels = gainExp(sim, book, op.who, lessonAt(slot, book))
      done.push(op)
      notes.push(`让【${op.who}】在${def.name}练了一场${levels ? `，升到 ${sim.staff[op.who].level} 级` : ''}`)
      continue
    }

    if (op.op === 'study') {
      const record = sim.staff?.[op.who]
      if (!record || goneFrom(sim, op.who) || !(sim.insight > 0) || record.level >= levelCapOf(record, book)) {
        dropped.push(op)
        continue
      }
      sim.insight -= 1
      const levels = gainExp(sim, book, op.who, tuned(book, 'staff.insightExp'))
      done.push(op)
      notes.push(`把一份心得给了【${op.who}】${levels ? `，升到 ${record.level} 级` : ''}`)
      continue
    }

    if (op.op === 'learn') {
      const record = sim.staff?.[op.who]
      const id = canLearn(record) ? learnChoices(op.who)[op.option] : ''
      if (!id) {
        dropped.push(op)
        continue
      }
      record.learned = id
      done.push(op)
      notes.push(`【${op.who}】练出了新本事「${LEARNED[id].name}」`)
      continue
    }

    if (op.op === 'dismiss') {
      if (letGo(sim, book, op.who) < 0) {
        dropped.push(op)
        continue
      }
      syncGear(sim, book)
      done.push(op)
      notes.push(`掌柜让【${op.who}】离开了店里（TA 今天就收拾东西走，请写一小段道别，不必写成仇人）`)
      moveIn()
      continue
    }

    if (op.op === 'recall') {
      if (sim.ap < 1 || !callBack(sim, book, op.who)) {
        dropped.push(op)
        continue
      }
      sim.ap -= 1
      syncGear(sim, book)
      if (game) syncAway(sim, book, game)
      done.push(op)
      notes.push(`把【${op.who}】请了回来，从今天起又在店里做事`)
      continue
    }

    // 暗账 (shadow.js). What a job comes to is known only as the day closes.
    if (['run', 'scout', 'job', 'rescue', 'ransom', 'plead', 'hush', 'lodge', 'unlodge', 'unplan'].includes(op.op)) {
      const base = eventMoneyBase(book, sim.day)
      const money = amount => `${moneyShown(book, amount)} ${book.words?.money || '金'}`
      const said = !book.ventures ? '' : {
        run: () => {
          const terms = startRun(sim, book, op.id, op.who, base)
          return terms && `花 ${money(terms.cost)}备了一批${terms.load.name}，让【${op.who}】押着上路，${terms.days} 天后回来`
        },
        scout: () => {
          const job = scoutJob(sim, book, op.id)
          return job && `派人去「${job.name}」外头转了一圈，摸了摸底细${job.intel[sim.shadow.scouted[job.id] - 1] ? `：${job.intel[sim.shadow.scouted[job.id] - 1]}` : ''}`
        },
        job: () => {
          const job = planJob(sim, book, { job: op.id, crew: op.crew })
          return job && `定下今夜去「${job.name}」动手，去的人：${op.crew.join('、')}`
        },
        rescue: () => planJob(sim, book, { held: op.who, crew: op.crew }) && `定下今夜去把【${op.who}】接出来，去的人：${op.crew.join('、')}`,
        ransom: () => {
          const cost = payRansom(sim, op.who, base)
          return cost && `花 ${money(cost)}把【${op.who}】赎了回来`
        },
        plead: () => {
          const side = pleadFor(sim, book, op.who, op.side)
          return side && `欠下${side.name}一个人情，请他们出面把【${op.who}】要了回来`
        },
        hush: () => {
          const done = hushUp(sim, book, base)
          return done && `花 ${money(done.cost)}四处打点，外头的闲话少了些`
        },
        lodge: () => {
          const lodger = takeLodger(sim, book, op.id, seedBase)
          return lodger && `让${lodger.name}在店里住下，不问名字${lodger.note ? `（${lodger.note}）` : ''}`
        },
        unlodge: () => {
          const lodger = seeOffLodger(sim, book)
          return lodger && `请${lodger.name}另找住处`
        },
        unplan: () => dropPlan(sim) && '今夜的事不去了',
      }[op.op]()
      if (!said) {
        dropped.push(op)
        continue
      }
      done.push(op)
      notes.push(said)
      continue
    }

    if (op.op === 'confess') {
      const person = availableHearts(sim, book).find(event => event.id === op.eventId)
      if (!person || pendingEventOf(sim, book)?.builtin === 'heart') {
        dropped.push(op)
        continue
      }
      // A confession has no roll. Queueing one previews the commitment, without
      // consuming or replacing a different event that still awaits a decision.
      if (reveal) events.push(settleOption(sim, book, person, 0, { seedBase, addItem: addStockItem }).result)
      else sim.heart = person.heartEnding
      done.push(op)
      continue
    }
    if (op.op === 'choose' || op.op === 'hunt' || op.op === 'bout') {
      const options = { seedBase, moneyBase: eventMoneyBase(book, sim.day), reveal, addItem: addStockItem }
      const chosen = op.op === 'choose' ? chooseSimEvent(sim, book, op, options) : op.op === 'hunt' ? sendHunter(sim, book, op, options) : settleBout(sim, book, op, battle, options)
      if (!chosen.ok) {
        dropped.push(op)
        continue
      }
      // A saved game can still have a confession in the old event slot. Don't ask
      // again at closing when its affirmative answer is already in this preview.
      if (!reveal && op.op === 'choose' && op.option === 0) {
        const queued = pendingEventOf(sim, book)
        if (queued?.builtin === 'heart') sim.heart = queued.heartEnding
      }
      if (chosen.result) {
        events.push(chosen.result)
        if (chosen.result.builtin === 'hunt' && chosen.result.ok) tally(sim, book, 'hunts')
        keeperLearns(sim, chosen.result.ok ? 5 : 3, book)
        const check = syncBondUnlocks(sim, book)
        Object.assign(sim, check.sim)
        allUnlocks.push(...check.unlocked)
      }
      done.push(op)
      continue
    }

    if (op.op === 'open_day') {
      openedDay = true
      notes.push(...postNotes(sim, book, posts))
      finalists = settleOpenDay(sim, book, { seedBase, reveal, served, heartId: op.heartId })
      if (sim.lastReport?.event) events.push(sim.lastReport.event)
      if (events.length) sim.lastReport.events = events
      // 歇一夜: what the night gives back, more with someone in the house who knows how to look after it.
      if (book.nights) {
        const by = book.nights.healers.find(name => inCrew(sim, book, name) && !goneFrom(sim, name)) ?? ''
        sim.lastReport.night = { life: NIGHT.life + (by ? NIGHT.healer : 0), energy: NIGHT.energy, ...(by ? { by } : {}) }
        gameOps.push({ op: 'rest', life: sim.lastReport.night.life, energy: sim.lastReport.night.energy, via: 'sim' })
      }
      if (sim.lastReport?.unlocked?.length) allUnlocks.push(...sim.lastReport.unlocked)
      done.push(op)
      // open_day 是一轮的收尾动作
      break
    }
  }

  if (!openedDay) notes.push(...postNotes(sim, book, posts))
  const latestBonuses = collectSimBonuses(sim, book)
  sim.maxAp = latestBonuses.maxAp
  // Only a turn that did something: a board merely looked at moves nobody.
  if (done.length) gameOps.push(...partySync(sim, book, houseWas))
  return { sim, done, dropped, notes, openedDay, ...(collectFinalists ? { finalists } : {}), unlocks: allUnlocks, events, hires, harvests, gameOps, bag }
}

/**
 * 打探 (crew.js INTEL_AT): what someone listening at an `intel` post has heard of tomorrow, were the day closed as the
 * board is now: who comes in, what will happen, and what there will be to choose. null with no one at such a post.
 * What an event chosen on today comes to is not known yet, so it may turn out otherwise.
 */
export function forecastOf(sim, book, { seedBase = 'sim' } = {}) {
  const score = simOn(book) && sim ? postScore(sim, book, 'intel') : 0
  if (score < INTEL_AT.guests) return null
  const today = structuredClone(sim)
  if (today.pending?.chosen) {
    today.eventLog = { ...(today.eventLog ?? {}), [today.pending.id]: { count: (today.eventLog?.[today.pending.id]?.count ?? 0) + 1, last: today.day } }
    today.pending = null
  }
  // What tonight's work comes to, and who comes home, nobody has heard yet.
  const next = runSimOps(today, book, [{ op: 'open_day' }], { seedBase, reveal: false }).sim
  const event = pendingEventOf(next, book)
  return {
    score,
    guests: next.guests.map(guest => ({ name: guest.name, faction: guest.faction })),
    ...(score >= INTEL_AT.title ? { event: event ? { title: event.title, ...(event.builtin ? { builtin: event.builtin } : {}), who: event.who ?? '', ...(score >= INTEL_AT.options ? { options: event.options.map(option => option.label) } : {}) } : null } : {}),
  }
}

/**
 * What the board came to, as writes to the card's bound variables (money, day, each partner's bond) that
 * server/state.mjs applyWrites plays back (op: 'replace').
 * A variable kept as `[值, "说明"]` has its number written (`path.0`), so each write's value is a number, or a string where
 * the variable keeps its number as one ("120"). Only what reads as a number in `state` now is written, and with `before`
 * (the board as the turn began) only what the turn changed.
 */
export function simStateWrites(book, state, sim, before = null) {
  if (!simOn(book) || !sim || !book.bindings) return []
  const writes = []
  const writeNum = (path, num, was, shown = num) => {
    if (!path || !Number.isFinite(num) || (before && was === num)) return
    // A number kept as a string ("120") is read as one, so it is written too, and as a string again: left alone, what
    // the venue spent would come back the next turn from the variable.
    const now = unwrap(getPath(state ?? {}, path))
    if (typeof now === 'number') writes.push(numberWrite(state, path, shown))
    else if (typeof now === 'string' && now.trim() !== '' && Number.isFinite(Number(now))) writes.push(numberWrite(state, path, String(shown)))
  }
  // Money is written in the card's own (moneyScale); the turn changed it when the venue's count changed.
  if (book.bindings.money) writeNum(book.bindings.money, sim.funds, before?.funds, moneyShown(book, sim.funds))
  if (book.bindings.day) writeNum(book.bindings.day, sim.day, before?.day)
  for (const [who, path] of Object.entries(book.bindings.bonds ?? {})) {
    const now = bondOf(sim, who)
    if (now !== null) writeNum(path, now, before ? bondOf(before, who) : undefined)
  }
  for (const [id, path] of Object.entries(book.bindings.rep ?? {})) writeNum(path, repOf(sim, book, id), before ? repOf(before, book, id) : undefined)
  return writes
}

// 模型在故事正文末尾可选写的经营回传标记：【经营|口碑|+2】、【奇物|残破星图|古董,孤品】、【招牌|御赐金匾】、【约定|白缨|第12天】
const SIM_MARK_RE = /【(经营|奇物|招牌|约定)[|｜]([^】]{1,80})】/g

const MARK_GIFTS = 2

export function withoutSimMarks(text = '') {
  return String(text ?? '').replace(SIM_MARK_RE, '').replace(/\n{3,}/g, '\n\n')
}

/** 回复落盘后解析模型写下的可选经营标记。 */
export function settleSimReply(sim, book, replyText = '') {
  if (!sim || !simOn(book)) return sim
  const next = structuredClone(sim)
  // At most this many things (奇物 and 招牌 together) come of one reply; the rest are passed over.
  let gifts = 0
  for (const match of String(replyText ?? '').matchAll(SIM_MARK_RE)) {
    const kind = match[1]
    const parts = match[2].split(/[|｜]/).map(s => s.trim()).filter(Boolean)
    if (kind === '经营' && parts[0] === '口碑') {
      // Only a number counts: 【经营|口碑|0】 changes nothing, and so does one with no number.
      const said = Number(parts[1])
      const delta = parts[1] && Number.isFinite(said) ? Math.max(-8, Math.min(12, Math.round(said))) : 0
      next.fame = Math.max(0, next.fame + delta)
      next.fameLevel = fameLevelOf(next.fame, book)
    } else if (kind === '奇物' && parts[0]) {
      if (++gifts > MARK_GIFTS) continue
      const name = clip(parts[0], 24)
      const tags = parts[1] ? parts[1].split(/[,，、\s]+/).map(t => clip(t, 10)).filter(Boolean).slice(0, 3) : ['奇物']
      const stuff = stuffOf(book, name)
      const known = book.catalog.find(i => i.name === name || i.id === name)
      addStockItem(next.stock, stuff ? pileOf(stuff) : {
        itemId: known?.id ?? `story-${name}`,
        name,
        star: 3,
        price: known?.price ?? 140,
        tags: known?.tags ?? tags,
      }, 1)
    } else if (kind === '招牌' && parts[0]) {
      if (++gifts > MARK_GIFTS) continue
      const relic = allRelicsOf(book).find(r => r.name === parts[0] || r.id === parts[0])
      if (relic && !next.unlockedRelics.includes(relic.id)) {
        next.unlockedRelics.push(relic.id)
        if (next.equippedRelics.length < relicRoom(next, book)) next.equippedRelics.push(relic.id)
      }
    } else if (kind === '约定' && parts[0] && !atEnding(next)) {
      // A day the story agreed on: 第12天, or 3天后. One at a time with each, and only with those who know the keeper.
      const who = clip(parts[0], 24)
      const said = /(第)?\s*(\d{1,3})/.exec(parts[1] ?? '')
      const day = said ? Number(said[2]) + (said[1] || !/后/.test(parts[1]) ? 0 : next.day) : 0
      const held = dateWith(next, who)
      if (!canMeet(next, book, who) || day <= next.day || day > next.day + DATE_AHEAD || (hasEndings(book) && !next.endless && day > book.length)) continue
      if (held) {
        if (held.by === 'them') Object.assign(held, { day, by: 'story' })
      } else addAgenda(next, { kind: 'date', who, day, by: 'story' })
    }
  }
  return next
}

/**
 * 30 日经济曲线模拟器（10 毫秒内验证任意经营规则书不会第 1 天卡死，并可用于自动校准开局资金与周期考核线）。
 */
export function simulateEconomy(rawBook, { days = 30, calibrate = false } = {}) {
  const book = cleanSimBook(rawBook)
  book.level = 'on'

  // 第一天防卡死检查：开局资金至少能启动 2 个最基础的生产/采购动作
  const cheapestInput = Math.min(
    ...(book.catalog.filter(i => i.kind !== 'product').map(i => i.cost)),
    35,
  )
  if (calibrate && book.startFunds < cheapestInput * 2 + 20) {
    book.startFunds = cheapestInput * 2 + 40
  }

  const runOnce = (targetBook, until = days) => {
    let sim = startSimState(targetBook, null, { seedBase: 'econ-sim' })
    const snapshots = []
    for (let d = 1; d <= until; d++) {
      const ops = []
      // 1. 收获全部就绪槽位
      for (const s of sim.slots) {
        if (s.status === 'ready') ops.push({ op: 'harvest', slotId: s.id })
      }
      let preview = applySimOps(sim, targetBook, ops, { seedBase: 'econ-sim' }).sim

      // 2. 交付能完成的限时委托
      const step2 = []
      for (const ord of preview.orders ?? []) {
        if (!ord.done && preview.stock.some(s => (s.itemId === ord.itemId || s.name === ord.itemName) && s.count > 0)) {
          step2.push({ op: 'fulfill_order', orderId: ord.id })
        }
      }
      if (step2.length) {
        ops.push(...step2)
        preview = applySimOps(sim, targetBook, ops, { seedBase: 'econ-sim' }).sim
      }

      // 3. 柜台收购已鉴定的划算当品
      for (const v of preview.visitors ?? []) {
        if (!v.done && (!v.appraised || v.traitMult >= 1.1) && preview.funds >= v.askPrice + 30) {
          ops.push({ op: 'haggle', visitorId: v.id, stance: 'fair' })
          preview = applySimOps(sim, targetBook, ops, { seedBase: 'econ-sim' }).sim
          break
        }
      }

      // A game with a length is played as someone who means to win it would: ten taken on when there are 招贤帖 for
      // it, new rooms, and the debt paid down with what the next 考核 does not need.
      const spare = () => {
        const next = currentGoalOf(targetBook, preview.day)
        return preview.funds - (next ? Math.round(next.target * (next.daysLeft <= 3 ? 1.05 : 0.6)) : 0)
      }
      const play = op => {
        const after = applySimOps(sim, targetBook, [...ops, op], { seedBase: 'econ-sim' })
        if (after.dropped.length) return
        ops.push(op)
        preview = after.sim
      }
      if (hasEndings(targetBook)) {
        if (targetBook.recruits?.length && preview.tokens >= 10 && Object.keys(preview.staff).length < 14) play({ op: 'draw', count: 10 })
        for (const def of targetBook.slots) if (preview.slots.find(s => s.id === def.id && !s.unlocked) && spare() > (def.unlockCost || 220) * 1.5) play({ op: 'unlock_slot', slotId: def.id })
        while (preview.debt > 0 && spare() > targetBook.debt.total / 10 + 150) {
          const before = preview.debt
          play({ op: 'repay', count: 1 })
          if (preview.debt === before) break
        }
      }

      // 4. 在空闲 craft 槽投料加工，在空闲 grow 槽播种（考核截止当天留足考核备用金）
      const goalNow = currentGoalOf(targetBook, preview.day)
      const reserve = goalNow && goalNow.daysLeft <= 1 ? Math.round(goalNow.target * 0.75) : 0
      for (const s of preview.slots) {
        const def = targetBook.slots.find(x => x.id === s.id)
        if (!s.unlocked || s.status !== 'idle' || preview.ap < 1) continue
        if (def?.kind === 'craft') {
          const prod = targetBook.catalog.find(i => i.kind === 'product' && !i.lockedByRecipe && (!i.from || preview.stock.some(st => st.itemId === i.from || st.name === i.from)) && preview.funds - i.cost >= reserve)
          if (prod) {
            ops.push({ op: 'craft', slotId: s.id, itemId: prod.id })
            preview = applySimOps(sim, targetBook, ops, { seedBase: 'econ-sim' }).sim
          }
        } else if (def?.kind === 'grow') {
          const crops = targetBook.catalog.filter(i => i.kind !== 'product' && preview.funds - i.cost >= reserve).sort((a, b) => b.price - a.price)
          if (crops[0]) {
            ops.push({ op: 'plant', slotId: s.id, itemId: crops[0].id })
            preview = applySimOps(sim, targetBook, ops, { seedBase: 'econ-sim' }).sim
          }
        }
      }

      // 5. 排班精力充沛的角色到 service 槽，并把剩余成品摆上展柜
      const serviceSlots = preview.slots.filter(s => s.unlocked && targetBook.slots.find(x => x.id === s.id)?.kind === 'service')
      if (hasEndings(targetBook)) {
        // Each post to the best there is for it, those that bring money in first.
        for (const kind of ['service', 'craft', 'grow']) {
          for (const s of preview.slots.filter(one => one.unlocked && targetBook.slots.find(x => x.id === one.id)?.kind === kind)) {
            const best = crewOf(preview, targetBook)
              .filter(person => (preview.cast[person.name]?.energy ?? 0) > 1 && !preview.slots.some(one => crewAt(one).includes(person.name)))
              .sort((a, b) => statOf(preview, targetBook, b.name, POST_STAT[kind]) - statOf(preview, targetBook, a.name, POST_STAT[kind]))[0]
            if (best && !preview.slots.find(one => one.id === s.id).staff) play({ op: 'assign', slotId: s.id, who: best.name })
          }
        }
      } else for (const member of targetBook.cast ?? []) {
        if ((preview.cast?.[member.name]?.energy ?? 0) > 1) {
          const freeSlot = serviceSlots.find(s => !s.staff)
          if (freeSlot) {
            ops.push({ op: 'assign', slotId: freeSlot.id, who: member.name })
            preview = applySimOps(sim, targetBook, ops, { seedBase: 'econ-sim' }).sim
          }
        }
      }
      for (const s of serviceSlots) {
        if (!s.showcase && preview.stock[0]) {
          ops.push({ op: 'stock_service', slotId: s.id, itemId: preview.stock[0].itemId, star: preview.stock[0].star })
          preview = applySimOps(sim, targetBook, ops, { seedBase: 'econ-sim' }).sim
        }
      }

      // 6. 资金充裕且不影响当期考核时添置招牌摆件
      const relicReserve = goalNow ? goalNow.target : 180
      const affordableRelic = targetBook.relics.find(r => !preview.unlockedRelics.includes(r.id) && preview.funds - (r.cost || 180) >= relicReserve)
      if (affordableRelic) ops.push({ op: 'buy_relic', relicId: affordableRelic.id })

      ops.push({ op: 'open_day' })
      sim = applySimOps(sim, targetBook, ops, { seedBase: 'econ-sim' }).sim
      snapshots.push({ day: d, funds: sim.funds, earned: sim.lastReport?.earned ?? 0, passed: sim.goalsPassed, warnings: sim.goalWarnings, wages: sim.lastReport?.wages?.wages ?? 0, staff: Object.keys(sim.staff).length, ...(targetBook.debt ? { debt: sim.debt } : {}) })
      if (atEnding(sim)) break
    }
    return { final: sim, snapshots }
  }

  // 校准时先关闭考核跑一轮纯经营积累曲线，取首周期末真实净资金的 68% 作为首期考核线，兼容重垫资的种田与轻垫资的楼阁
  let result = runOnce(calibrate ? { ...book, goals: { ...book.goals, enabled: false } } : book)
  if (calibrate && book.goals?.enabled !== false) {
    const every = book.goals.everyDays || 7
    const netAtDue = result.snapshots[Math.min(result.snapshots.length - 1, every - 1)]?.funds ?? book.startFunds
    book.goals.baseTarget = Math.max(120, Math.round((netAtDue * 0.68) / 10) * 10)
    book.goals.growth = Math.min(book.goals.growth || 1.32, 1.32)
    // A game with a length: what each season asks is a share of what is made in it, played with nothing asked. Only for
    // a card that does not say itself.
    if (hasEndings(book) && !book.goals.seasons) {
      book.goals.seasons = [80, 80, 80, 80]
      const quarter = Math.round(book.length / 4)
      const free = runOnce({ ...book, debt: undefined, endings: book.endings.map(ending => ({ ...ending, early: false })) }, book.length).snapshots
      let had = book.startFunds
      for (let season = 0; season < 4; season++) {
        const now = free[Math.min(free.length, quarter * (season + 1)) - 1]?.funds ?? had
        book.goals.seasons[season] = Math.max(season ? book.goals.seasons[season - 1] : 200, Math.round(((now - had) * 0.27) / 10) * 10)
        had = now
      }
    }
    result = runOnce(book)
  }

  return {
    book,
    day7Funds: result.snapshots[6]?.funds ?? result.final.funds,
    day14Funds: result.snapshots[13]?.funds ?? result.final.funds,
    day30Funds: result.snapshots[29]?.funds ?? result.final.funds,
    totalEarned: result.snapshots.reduce((sum, s) => sum + s.earned, 0),
    goalsPassed: result.final.goalsPassed,
    goalWarnings: result.final.goalWarnings,
    snapshots: result.snapshots,
    final: result.final,
  }
}
