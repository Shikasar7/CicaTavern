// @ts-check
// 数值表 (plans/63): the numbers of the 经营 rules a card may set for itself (`sim.tune`), each with what it is
// unless the card says otherwise and how far it may go. A card writes only those it wants other than they are, as
// groups (`{ favour: { liked: 2 } }`) or as dotted names (`{ "favour.liked": 2 }`); what it leaves out stays as it is,
// so a card that writes none plays as before. Only numbers: nothing of a card's is run.
// Pure, shared by the page and the server: no DOM, no clock. Runs on old WebViews too: no ??=, no \p{}.

/**
 * name → [what it is, least, most]; a list's every number within least and most, and as long as what it is.
 * `note`: what it is for, in the words of the 工具包 (creator-kit/tutorial/04a-模拟经营.md is made from these).
 */
export const TUNE = {
  // 好感
  'favour.serve.cheap': [2, 0, 50, '上菜给客人好感：便宜货（tier cheap）'],
  'favour.serve.normal': [3, 0, 50, '上菜给客人好感：寻常货（tier normal）'],
  'favour.serve.fine': [4, 0, 50, '上菜给客人好感：好货（tier fine）'],
  'favour.serve.rare': [5, 0, 50, '上菜给客人好感：稀罕货（tier rare）'],
  'favour.byStar': [[1, 1, 2, 3], 0, 50, '一到四星的东西送人（库房里的货）给多少好感；上菜时三星起每高一档多给的也照这个算（比一星多出的部分）'],
  'favour.liked': [1.5, 0, 10, '合口味、送到心坎上时好感乘几'],
  'favour.birthday': [2, 1, 10, '生辰那天送礼好感乘几'],
  'favour.grace': [1.3, 0, 10, '在岗的人戴着「上菜、说话好感多三成」的装备时，上菜好感乘几'],
  'favour.chat': [4, 0, 50, '和来客闲聊给的好感'],
  'favour.graceChat': [5, 0, 50, '在岗的人戴着那件装备时，闲聊给的好感'],
  'favour.talk': [[3, 1, 1], 0, 50, '和伙计聊天：当天第一次、第二次、之后每次给的好感'],
  'favour.onDuty': [1, 0, 20, '伙计在岗一天涨的好感'],
  'favour.shunned': [3, 0, 50, '上了客人忌口的东西扣多少好感'],
  // 钱
  'price.byStar': [[1, 1.25, 1.55, 2], 0.1, 20, '一到四星的货卖价乘几'],
  'price.batchByStar': [[1, 1.3, 1.8, 3], 0.1, 20, '成批出货的卡：一到四星的货卖价乘几'],
  'price.recipes': [[300, 700, 1800, 3500], 0, 1000000, '学一到四档货的方子要多少钱'],
  'serve.pay.liked': [1.4, 0, 10, '上菜收钱：合口味时按货价乘几'],
  'serve.pay.plain': [1.1, 0, 10, '上菜收钱：平常时按货价乘几'],
  'serve.pay.shunned': [0.6, 0, 10, '上菜收钱：上了忌口的时按货价乘几'],
  // 工钱
  'wages.byStar': [[0.006, 0.01, 0.017, 0.028], 0, 1, '一到四星伙计一天的工钱，占「钱的大小」的多少'],
  'wages.perLevel': [0.02, 0, 1, '伙计每高一级工钱多几成'],
  'wages.patience': [3, 1, 60, '欠薪几天有人走'],
  'wages.unpaidBond': [2, 0, 50, '欠薪每天扣的好感'],
  // 招募
  'recruit.odds': [[55, 30, 12, 3], 0, 100, '抽一张时一到四星各占几成（按比例算，不必加起来正好 100）'],
  'recruit.pityFrom': [40, 0, 1000, '连着多少张没出四星以后，四星的机会开始逐张变大'],
  'recruit.pityStep': [6, 0, 100, '那以后每张四星的机会多几（百分点）'],
  'recruit.sureAt': [50, 1, 1000, '连着第几张必出四星'],
  'recruit.tenFloor': [3, 1, 4, '十连至少有一个几星的'],
  'recruit.startPoints': [[22, 28, 34, 40], 4, 400, '一到四星的人刚来时四项属性加起来多少'],
  'recruit.tokensAWeek': [10, 0, 1000, '每七天最多能买几张招募帖'],
  'recruit.tokenPrice': [0.08, 0, 10, '一张招募帖的价钱，占「钱的大小」的多少'],
  'recruit.dismissTokens': [[0, 0, 1, 2], 0, 100, '请走抽来的一到四星的人退回几张招募帖'],
  'recruit.dismissBond': [10, 0, 100, '请人走时扣的好感'],
  // 伙计的成长
  'staff.dutyExp': [10, 0, 1000, '伙计在岗一天得的经验'],
  'staff.trainExp': [30, 0, 1000, '上一课得的经验（场地每高一级多两成五）'],
  'staff.trainPrice': [0.04, 0, 10, '上一课的价钱，占「钱的大小」的多少'],
  'staff.insightExp': [60, 0, 10000, '用一份心得得的经验'],
  'staff.expBase': [20, 1, 10000, '伙计升一级要的经验：这个数，加上「每级多要」乘现在的等级'],
  'staff.expPerLevel': [10, 0, 10000, '伙计每高一级，升下一级多要的经验'],
  'staff.capBase': [8, 1, 200, '伙计的等级上限：这个数，加上每星、每阶多给的'],
  'staff.capPerStar': [2, 0, 50, '伙计每一星，等级上限多几'],
  'staff.capPerRank': [2, 0, 50, '伙计每突破一阶，等级上限多几'],
  'staff.pointsByStar': [[1, 1, 2, 2, 3], 0, 20, '一到五星的伙计每升一级给几点属性'],
  // 掌柜的成长
  'keeper.expBase': [10, 1, 10000, '掌柜升一级要的经验：这个数，加上「每级多要」乘现在的等级'],
  'keeper.expPerLevel': [4, 0, 10000, '掌柜每高一级，升下一级多要的经验'],
  'keeper.dailyExp': [3, 0, 1000, '掌柜每过一天得的经验'],
  'keeper.passExp': [[10, 20], 0, 10000, '小考核、大考核过了掌柜多得的经验'],
  // 口碑
  'fame.perLevel': [20, 1, 100000, '口碑每攒多少升一级'],
  'fame.topLevel': [10, 1, 100, '口碑最高几级'],
  'fame.boost': [0.08, 0, 5, '口碑每高一级，营收多几成'],
  'fame.boostMost': [0.5, 0, 50, '口碑加营收最多加几成'],
  // 活物（灵宠）
  'beasts.hungryDays': [2, 0, 60, '超过几天没喂就闹脾气、不帮忙'],
  'beasts.mealExp': [[22, 34, 48], 0, 1000, '喂平常的、合口味的、最爱吃的，各得多少经验（放坏了的减半）'],
  'beasts.mealClose': [[1, 2, 4], 0, 100, '喂平常的、合口味的、最爱吃的，各涨多少亲近（放坏了的减半）'],
  'beasts.petExp': [10, 0, 1000, '陪它玩一回得的经验'],
  'beasts.petClose': [3, 0, 100, '陪它玩一回涨的亲近'],
  'beasts.expBase': [20, 1, 10000, '活物升一级要的经验：这个数，加上「每级多要」乘现在的等级'],
  'beasts.expPerLevel': [8, 0, 10000, '活物每高一级，升下一级多要的经验'],
  // 节奏
  'season.days': [14, 3, 60, '一季几天（春夏秋冬轮着来；节日、席面、贵客、暗账按季算）'],
  'pledges.roundDays': [7, 1, 60, '盼头（pledges）每轮几天'],
  'pledges.offers': [3, 1, 6, '每轮给几个盼头挑'],
  'fight.crewMost': [3, 0, 3, '动手时最多从店里带几个人（加上掌柜，一场最多四个人）'],
  'events.chance': [0.6, 0, 1, '该来事件的那天，真来一件的机会'],
  'events.cooldown': [5, 0, 60, '一件事来过以后，至少隔几天才会再来（事件自己写了 cooldown 的照它自己的）'],
  // 打架（plans/65）：敌人多强按它是哪一档、哪个去处、第几季来定，不看掌柜现在多强
  'fight.rankLevels': [[3, 7, 10, 14, 18], 1, 200, '悬赏和去处一到五档（丁、丙、乙、甲、天）的敌人等级（写「相当」的那种）'],
  'fight.bossMore': [2, 0, 50, '头目比本档的敌人高几级'],
  'fight.seasonLevels': [[2, 5, 8, 11], 1, 200, '事件里、寻仇和夜袭的敌人，第一到第四季的等级（再往后照最后一季）'],
  'fight.powerSteps': [[-4, -2, 0, 2, 4, 7], -50, 50, '写了远弱、稍弱、相当、稍强、强、远强的敌人，各比本档差几级'],
  'fight.sparMore': [0, -20, 50, '切磋时对手比卡里给 TA 的等级高几级（只算切磋，带 TA 去打架时照卡里的）'],
  'fight.sparFirstWin': [5, 0, 50, '头一回切磋赢了某个人，额外多涨的好感'],
  'fight.follow': [0, 0, 1, '写 1：经营里的仗照以前的算法，敌人跟着掌柜的成长一起变强'],
  // 上限：卡里写多了，超出的读卡时丢掉；这里能放宽到表里的最大
  'caps.recruits': [60, 1, 200, '招募池最多几个人'],
  'caps.recruitsByStar': [[40, 40, 12, 6], 0, 200, '招募池里一到四星各最多几个'],
  'caps.beasts': [12, 1, 40, '最多几种活物'],
  'caps.events': [220, 1, 1000, '最多几件事件'],
}

/** Those that count days or things: whole numbers. */
const WHOLE = new Set([
  'wages.patience', 'price.recipes', 'recruit.pityFrom', 'recruit.sureAt', 'recruit.tenFloor', 'recruit.startPoints', 'recruit.tokensAWeek',
  'recruit.dismissTokens', 'staff.dutyExp', 'staff.trainExp', 'staff.insightExp', 'staff.expBase', 'staff.expPerLevel', 'staff.capBase',
  'staff.capPerStar', 'staff.capPerRank', 'staff.pointsByStar', 'keeper.expBase', 'keeper.expPerLevel', 'keeper.dailyExp', 'keeper.passExp',
  'fame.perLevel', 'fame.topLevel', 'beasts.hungryDays', 'beasts.mealExp', 'beasts.mealClose', 'beasts.petExp', 'beasts.petClose',
  'beasts.expBase', 'beasts.expPerLevel', 'season.days', 'pledges.roundDays', 'pledges.offers', 'fight.crewMost', 'events.cooldown',
  'caps.recruits', 'caps.recruitsByStar', 'caps.beasts', 'caps.events', 'fight.rankLevels', 'fight.bossMore', 'fight.seasonLevels',
  'fight.powerSteps', 'fight.follow', 'fight.sparMore', 'fight.sparFirstWin',
])

/** What a card writes for a good's own price and cost, against what its tier would make it. */
export const PRICE_SPAN = [0.2, 5]

const finite = value => typeof value === 'number' && Number.isFinite(value)
const fit = (value, least, most) => Math.max(least, Math.min(most, value))

/** One number or list as the table lets it be, or undefined where it cannot be read. */
function fitted(value, [plain, least, most], whole = false) {
  const one = n => (whole ? Math.round(fit(n, least, most)) : fit(n, least, most))
  if (Array.isArray(plain)) {
    if (!Array.isArray(value)) return undefined
    // A list shorter than it is keeps the rest as it is; a longer one is cut.
    return plain.map((was, i) => (finite(value[i]) ? one(value[i]) : was))
  }
  return finite(value) ? one(value) : undefined
}

/** `{ favour: { liked: 2 } }` and `{ "favour.liked": 2 }` alike: [[dotted name, value]]. */
function flatten(raw, prefix = '') {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return []
  return Object.entries(raw).flatMap(([key, value]) => {
    const name = prefix ? `${prefix}.${key}` : key
    return value && typeof value === 'object' && !Array.isArray(value) && !TUNE[name] ? flatten(value, name) : [[name, value]]
  })
}

/**
 * A card's `tune` as the rules read it: { set: { name: value } (only those it changes), given: { name: value } (all it
 * writes that can be read, a mod's to lay over a card's), unknown: [names], clipped: [names] }. Unknown names and what
 * cannot be read are left out; what goes beyond the table's span is brought within it.
 */
export function cleanTune(raw) {
  const set = {}, given = {}, unknown = [], clipped = []
  for (const [name, value] of flatten(raw)) {
    const spec = TUNE[name]
    if (!spec) { unknown.push(name); continue }
    const kept = fitted(value, spec, WHOLE.has(name))
    if (kept === undefined) { unknown.push(name); continue }
    if (JSON.stringify(kept) !== JSON.stringify(value)) clipped.push(name)
    given[name] = kept
    if (JSON.stringify(kept) !== JSON.stringify(spec[0])) set[name] = kept
  }
  return { set, given, unknown, clipped }
}

/** A number of the rules as this card has it (`book.tune`, from cleanSimBook), else as the table has it. */
export function tuned(book, name) {
  const own = book?.tune
  return own && Object.prototype.hasOwnProperty.call(own, name) ? own[name] : TUNE[name][0]
}

/** One of a list (by star, by time), the last one past its end. */
export const tunedAt = (book, name, index) => {
  const list = tuned(book, name)
  return list[Math.max(0, Math.min(list.length - 1, index))]
}

export const fameLevelOf = (fame, book = null) => Math.min(tuned(book, 'fame.topLevel'), 1 + Math.floor(fame / tuned(book, 'fame.perLevel')))
