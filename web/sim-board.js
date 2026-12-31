// 2D 模拟经营盘面、设置对话框与打烊乘区跳字结算面板 (plans/40).
// 只在卡开启了模拟经营、对话历史带有 node.sim 或玩家打开「模拟经营…」设置时按需加载。
import { t, zh } from '/i18n.js'
import { LAYOUT_ICONS, createSimLayout } from '/sim-layout.js'
import { PHONE, SHEET, WIDE, createStage } from '/sim-stage.js'
import { crisp, crispOf } from '/crisp.js'
import { syncThemeColor } from '/theme.js'
import { nextUp, offerTitle, openAlmanac } from '/sim-almanac.js'
import { gearText, gradeWord, charmNote, openPersonPage } from '/sim-person.js'
import { clueOf, linkFor, mysteryOf, mysteryState } from '/shared/sim/mystery.js'
import { cluesPage } from '/sim-clues.js'
import { createWait } from '/sim-wait.js'
import { createServe } from '/sim-serve.js'
import { createGather } from '/sim-gather.js'
import { createBoardSwap } from '/sim-swap.js'
import { forgePanel, needRow } from '/sim-forge.js'
import { openTrek, trekButton } from '/sim-trek.js'
import { trekDoor } from '/shared/sim/trek.js'
import { tasteLine, tierNames, vipCard } from '/sim-tastes.js'
import { feastsOn } from '/shared/sim/feasts.js'
import { batchOn, knows, makeable } from '/shared/sim/yield.js'
import { goesDown, knowsTaste, tastesOn, unknownOf, vipNow } from '/shared/sim/tastes.js'
import { aimsWaiting, dishesWaiting, feastCard, ledgerPage } from '/sim-ledger.js'
import { doorSign, sceneTabs, sceneWords } from '/sim-places.js'
import { artOf, sceneAt, scenesNow, scenesOn, spotsAt } from '/shared/sim/places.js'
import { beastCards, beastsAt, beastsHere, beastsWaiting, beastWord } from '/sim-beasts.js'
import { beastDef } from '/shared/sim/beasts.js'
import { asMade, levelNeeds, topOf } from '/shared/sim/forge.js'
import { hasAll, isStuff, needsNow } from '/shared/sim/stuff.js'
import { RANKS, askText, billLines, deedVeils, deedsList, gradeGiveText, gradeLines, houseOn, houseOpLabel, houseState, levelGiveText, menuPanel, nextPlate, onceWords, orderPanel, plotsRow, quickRow, stepWord, stopped, storeRows } from '/sim-house.js'
import { letterResult, sealedOf } from '/shared/sim/serve.js'
import { deedsOn, slotShown } from '/shared/sim/deeds.js'
import { levelGives, nextSteps } from '/shared/sim/next.js'
import { DEARER, DRAWS, TIPS, footfallOf, kindsOpen, mixForDay, sharesOf } from '/shared/sim/patrons.js'
import { openSimTour, tourSeen, tourSteps } from '/sim-tour.js'
import { eyeSvg, heatName, shadowName, shadowPage, shadowReport } from '/sim-shadow.js'
import { HEAT_AT, heatOf, shadowOf, shadowOpen } from '/shared/sim/shadow.js'
import { marketOf } from '/shared/sim/calendar.js'
import { bearerOf, gearById, gearResale, shelfLeft, shelfOf } from '/shared/sim/gear.js'
import { faceNames, sceneOf } from '/shared/sim/look.js'
import { OPTIONAL_PARTS, SIM_ARCHETYPES, SIM_THEMES, cleanSimBook, simOn, withDynamicCast } from '/shared/sim/archetypes.js'
import { bondTierOf, bondTiersOf, collectSimBonuses, effectValue, moneyShown, nextBondTier, qualityOf, seasonOfDay } from '/shared/sim/effects.js'
import { LEARNED, MAX_SLOT, MOST_STAT, bondLift, talkWorth, PATHS, PATH_AT, POST_STAT, SIM_STATS, canWork, outToday, crewAt, crewOf, goneFrom, guardLeaves, postScore, seatsOf, statOf, MAX_GRADE, RAPPORT_AT, artsOpen, KEEPER_TOP, keeperLook, keeperNeeds, keeperOf, daysTogether, gradeOf, rapportAt, rapportOf } from '/shared/sim/crew.js'
import { AMENDS, canAmend, givesSum, giveOf, standOf } from '/shared/sim/sides.js'
import { gradeName, masterSteps, masterWorth, masterWorths, masteryOf, maySign, nextGrade, relicRoom } from '/shared/sim/renown.js'
import { allRelicsOf, amendsCost, guestWarmth, applySimOps, costFor, daysAt, MOST_OPS, tidySimOps, currentGoalOf, estimateDailyRevenue, estimateOnceReady, eventMoneyBase, forecastOf, lessonAt, pupilsAt, resolveSimBook, simOnPath, simStateOf, upgradeCost } from '/shared/sim/engine.js'
import { SPAR, crewMost, foeLevelOf, bountyNow, probeCost, wallNow, wallOn, boutGate, boutSpot, escorts, sparBars } from '/shared/sim/bouts.js'
import { tuned } from '/shared/sim/tune.js'
import { EVENT_EFFECTS, chanceFor, costOf, availableHearts, heartChoices, pendingEventOf, sendable, takenBy, unmet } from '/shared/sim/events.js'
import { PLAIN_ENDING, atEnding, endingById, hasEndings } from '/shared/sim/endings.js'
import { baggable, forSale, gameView, housable, innOf, partyBar } from '/shared/sim/house.js'
import { giftById, givenToday } from '/shared/sim/dossier.js'
import { bondCapOf, bondOf, bondStep, factionById, fullBonds, factionOf, neutralRank, repOf, repTierOf } from '/shared/sim/factions.js'
import { BEDS, MAX_RANK, bedsLeft, bedsOf, canLearn, dismissBond, dismissTokens, likelierAfter, sureAt, tokensAWeek, canTrain, drawOdds, expToNext, learnChoices, levelCapOf, tierNeeded, tokenPrice, tokensLeft, trainCost } from '/shared/sim/staff.js'

const ICON_CLOSE = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round"/></svg>'

const ARCHETYPE_LABELS = () => ({
  estate: t`楼阁排班与养成（客栈 / 茶楼 / 事务所）`,
  farm: t`田园种植与工坊（农场 / 牧场 / 灵药园）`,
  pawn: t`奇珍当铺与整修（当铺 / 古玩行 / 黑市）`,
  bistro: t`餐酒调制与夜谈（酒馆 / 小食堂 / 炼金坊）`,
})

const ARCHETYPE_SHORT = () => ({
  estate: t`楼阁雅馆`,
  farm: t`田园工坊`,
  pawn: t`奇珍当铺`,
  bistro: t`深夜餐酒`,
})

const THEME_LABELS = () => ({
  ink: t`绀纸金泥`,
  meadow: t`暖木晴野`,
  neon: t`霓虹暗港`,
  warm: t`琥珀暖灯`,
})

/** The two ways of a kind of place: what each is called, and what it does. */
const PATH_WORDS = (book = null) => ({
  busy: [t`热闹`, houseOn(book) ? t`多坐三成客人` : t`一天多卖两件`], fine: [t`雅座`, houseOn(book) ? t`少坐两成，每份贵一成半` : t`少卖一件，每件贵四成`],
  quick: [t`快做`, t`早一天做好`], careful: [t`细作`, t`更容易出高星`],
  wide: [t`多种`, houseOn(book) ? t`多两格` : t`每回多收一份`], rich: [t`精养`, t`更容易出高星`],
  strict: [t`严防`, t`找上门的麻烦再少两成`], patrol: [t`巡夜`, t`店里坏了东西，早一天修好`],
  ears: [t`耳目`, t`听消息的本事当多 4 点算`], doors: [t`门路`, t`铺子和云游商人的价钱便宜一成`],
  drill: [t`同练`, t`一天多教一个人`], master: [t`名师`, t`练一场的经验多一半`],
})

const SEASON_LABELS = () => ({
  spring: t`春`,
  summer: t`夏`,
  autumn: t`秋`,
  winter: t`冬`,
})

const HOUR_WORDS = () => [t`子时`, t`丑时`, t`寅时`, t`卯时`, t`辰时`, t`巳时`, t`午时`, t`未时`, t`申时`, t`酉时`, t`戌时`, t`亥时`]

/** A dial of the twelve 时辰 with its one hand (子 at the top, 午 at the foot); what is left of the day is lit along its rim. */
function clockFace({ at, until }) {
  const point = (hour, r) => [30 + r * Math.sin((hour * Math.PI) / 6), 30 - r * Math.cos((hour * Math.PI) / 6)].map(n => n.toFixed(2)).join(' ')
  const ticks = Array.from({ length: 12 }, (_, i) => (i % 3 ? `<path d="M${point(i, 20.5)}L${point(i, 23)}"/>` : '')).join('')
  const marks = [['子', 30, 15.6], ['卯', 47.2, 33], ['午', 30, 50.4], ['酉', 12.8, 33]].map(([word, x, y]) => `<text x="${x}" y="${y}">${word}</text>`).join('') // i18n-ignore: the dial's own characters
  const left = until - at > 0.01 ? `<path class="sim-clock-left" d="M${point(at, 27)}A27 27 0 0 1 ${point(until, 27)}"/>` : ''
  return `<svg viewBox="0 0 60 60"><circle class="sim-clock-rim" cx="30" cy="30" r="27"/><circle class="sim-clock-face" cx="30" cy="30" r="24.500"/>${left}<g class="sim-clock-ticks">${ticks}</g><g class="sim-clock-marks">${marks}</g><g class="sim-clock-hand"><path d="M30 35.500 27.700 29 30 13.500 32.300 29Z"/></g><circle class="sim-clock-pin" cx="30" cy="30" r="2.200"/></svg>`
}

const BOND_LABELS = () => ({
  1: t`初识`,
  2: t`熟稔`,
  3: t`信赖`,
  4: t`倾心`,
  5: t`知己`,
})

const SLOT_KIND_LABELS = () => ({
  grow: t`培育`,
  craft: t`工坊`,
  service: t`营业`,
  guard: t`护院`,
  intel: t`打探`,
  train: t`练功`,
  store: t`存放`,
  forge: t`打造`,
  pen: t`养活物`,
})

// ─── 伙计 (shared/sim/crew.js, staff.js) ───────────────────────────────────
const starWord = (book, star) => book?.recruit?.stars?.[star - 1] ?? [t`寻常`, t`得力`, t`出众`, t`绝顶`, t`名动四方`][star - 1] ?? ''
const tokenWord = book => (book?.recruit?.token && book.recruit.token !== zh`招贤帖` ? book.recruit.token : t`招贤帖`)
const LEARNED_LABELS = () => ({ quick: t`手脚麻利`, keen: t`精益求精`, warm: t`招呼周全`, steady: t`会照顾人`, shrewd: t`能说会道`, lucky: t`旺店` })
// What has been drawn is drawn: these cannot be taken back (nor what paid for them).
const KEPT_OPS = new Set(['draw', 'buy_token', 'trek', 'tame', 'treat', 'probe'])
/** Whether an order has told the player something for good: taken back, it would have been had for nothing. */
const staysDone = (op, book) => KEPT_OPS.has(op.op) || (tastesOn(book) && (op.op === 'chat' || op.op === 'serve'))

// 搜店、夜袭、拿人 (shadow.js): the rules' own words for them, where the card has none.
const SHADOW_TITLES = () => ({ 'shadow-search': t`官差来搜店`, 'shadow-raid': t`半夜有人撞门`, 'shadow-seize': t`官府来拿人` })
const SHADOW_TEXTS = () => ({
  'shadow-search': t`一队官差进了门，领头的把文书往柜台上一拍：「有人说，你们店里不干净。」`,
  'shadow-raid': t`三更天，后门被人从外头撞开。火把底下站着七八个蒙面的人，眼睛都往账房那边看。`,
  'shadow-seize': t`前后门都被堵死了。领头的展开一张盖了印的纸，从第一个字念起，念的是你的名字。`,
})

/** An event the rules wrote (入伙, staff.js joinEvents) in the page's language; a card's own as it wrote it. */
function boardEvent(sim, book) {
  const current = pendingEventOf(sim, book)
  if (current?.builtin !== 'heart' || sim.pending.chosen) return current
  const hearts = heartChoices(sim, book)
  if (hearts.length <= 1) return hearts[0] ?? null
  return { id: current.id, title: t`向谁表明心意`, hearts, options: [] }
}
const eventTitle = event => {
  const who = event?.who || event?.about
  return event?.builtin === 'join' ? t`${who}想留下来` : event?.builtin === 'meet' ? t`${who}上门来了` : event?.builtin === 'heart' ? t`和${who}的话` : event?.builtin === 'feud' && event.side ? t`${event.side}的人找上门来` : event?.builtin === 'visit' ? t`去牢里看${who}` : event?.builtin === 'spar' ? t`和${who}切磋` : event?.builtin && !event.own && SHADOW_TITLES()[event.builtin] ? SHADOW_TITLES()[event.builtin] : event?.title ?? ''
}
const eventText = event => (event?.worded ? event.text ?? '' : event?.builtin === 'join'
  ? t`${event.who}打量着店里，话里话外，是想留下来帮忙。`
  : event?.builtin === 'meet' ? t`刚动过手的${event.who}自己推门进来，站在柜台前，不走，也不说来做什么。` : event?.builtin === 'heart' ? t`打烊以后，${event.who}没有走。灯底下只剩你们两个，有些话再不说，就一直不说了。` : event?.builtin === 'visit' ? t`牢头收了你的酒，把灯往里照了照。${event.who}靠墙坐着，听见脚步声，先理了理头发。` : event?.builtin && !event.own && SHADOW_TEXTS()[event.builtin] ? SHADOW_TEXTS()[event.builtin] : event?.text ?? '')
const optionLabel = (event, i, label) => (event?.worded ? label : { join: [t`请人留下`, t`先不急`], meet: [t`请坐，上酒`, t`过去的事就过去了`, t`问愿不愿意留下做事`], heart: [t`说出来`, t`放在心里`], feud: [t`动手，把人请出去`, t`备一份厚礼，当面赔罪`, t`请出来坐下说和`, t`我来，到门外去打`], hunt: [t`派人去`, t`亲自去`], spar: [t`点到为止`], visit: [t`隔着栅栏坐下，说说店里的事`, t`塞点银子，求他们别为难人`], 'shadow-search': [t`让他们搜，该罚的认罚`, t`派人拖住他们，把东西挪走`, t`出来挡着，说什么也不让进后院`], 'shadow-raid': [t`带人守住`, t`把钱箱推出去，买个平安`, t`吹了灯，领大家躲进地窖`, t`我来，把他们堵在院子里`], 'shadow-seize': [t`交罚银，一文不少`, t`派个会说话的去衙门周旋`, t`请和店里要好的一家出面`, t`闯出去`] }[event?.builtin]?.[i] ?? label)

// ─── 结局 (shared/sim/endings.js) ─────────────────────────────────────────
const ENDING_LABELS = () => ({ venue: t`店的结局`, hidden: t`隐藏结局`, bad: t`坏结局`, bond: t`两个人的结局` })
const endingName = ending => (ending?.id === PLAIN_ENDING.id ? t`日子照旧` : ending?.name ?? '')
const endingText = ending => (ending?.id === PLAIN_ENDING.id ? t`没有大富大贵，也没有散场。店还开着，灯还亮着，明天照旧有人推门进来。` : ending?.text ?? '')

// What the board looks like now (its palette in style.css): by the season and the time of day, or the theme's own two.
const lookOf = (theme, season, time) => `${theme === 'neon' || theme === 'warm' ? theme : season}-${time}`
/** A dialog of the venue's in the board's colours: its classes and its palette. */
const lookedAt = book => {
  const theme = SIM_THEMES.includes(book?.theme) ? book.theme : 'ink'
  return { theme: `sim-look sim-theme-${theme}`, look: document.getElementById('sim-board-wrap')?.dataset.look || lookOf(theme, 'spring', 'day') }
}

/** 结局图鉴: every ending the card has; those reached with the day they first were, the rest by their hint alone. */
/** A card's picture of an event (its 界面图 「事件·<标题>」), or ''. */
const eventPicture = (pictureFor, event) => pictureFor(`事件·${event.title}`) || pictureFor(`event·${event.title}`) || '' // i18n-ignore: names of a card's pictures

export function openEndingsModal({ el, book, seen, momentCg = () => null, playCg = async () => {}, pictureFor = () => '' }) {
  const { theme, look } = lookedAt(book)
  const all = [...(book.endings ?? []), PLAIN_ENDING]
  const reached = all.filter(ending => seen[ending.id])
  // Everyone with a picture of their own, and whoever has come that far without one.
  const people = [...new Set([...(book.cast ?? []).map(member => member.name), ...(book.factions ?? []).flatMap(faction => faction.members), ...(book.recruits ?? []).map(person => person.name)])]
    .filter(name => momentCg('bond', name) || seen[`bond:${name}`])
  const close = people.filter(name => seen[`bond:${name}`])
  // What has happened in any game of this card. One picture may stand for the two days of one matter: shown once.
  const events = (book.events ?? []).filter(event => !event.builtin)
  const met = events.filter(event => seen[`event:${event.id}`])
  const dialog = el('dialog', { class: `dialog sim-report-dialog sim-endings-dialog ${theme}`, 'data-look': look, 'aria-label': t`结局图鉴` })
  /** A picture of the moment to play, or (not come to yet) nothing but that there is one. */
  const thumb = (cg, title, shown) => {
    if (!cg) return null
    if (!shown) return el('span', { class: 'sim-moment shut', 'aria-hidden': 'true' })
    const { video } = cg
    const still = cg.still || (video ? '' : cg.urls[0])
    return el('button', { type: 'button', class: 'sim-moment', 'aria-label': t`再看一遍：${title}`, onclick: () => playCg(cg, { title, line: cg.note, pan: true }) }, [still ? el('img', { src: still, alt: '', loading: 'lazy' }) : el('video', { src: `${video}#t=0.1`, muted: true, preload: 'metadata', playsinline: true })])
  }
  const list = el('div', { class: 'sim-endings-list' })
  const pages = {
    endings: () => all.map(ending => {
      const at = seen[ending.id]?.at
      return el('div', { class: `sim-visitor-card sim-ending-row kind-${ending.kind}${at ? ' reached' : ''}` }, [
        thumb(momentCg('ending', endingName(ending)), endingName(ending), at),
        el('div', { class: 'sim-ending-words' }, [
          el('div', { class: 'sim-visitor-head' }, [
            el('strong', { text: at ? endingName(ending) : t`？？？` }),
            el('span', { class: 'small muted', text: at ? `${ENDING_LABELS()[ending.kind]} · ${new Date(at).toLocaleDateString()}` : ENDING_LABELS()[ending.kind] }),
          ]),
          at ? el('div', { class: 'small', text: endingText(ending) }) : ending.hint ? el('div', { class: 'small muted', text: ending.hint }) : null,
        ].filter(Boolean)),
      ].filter(Boolean))
    }),
    people: () => [el('div', { class: 'sim-people' }, people.map(name => {
      const at = seen[`bond:${name}`]?.at
      const cg = momentCg('bond', name)
      return el('figure', { class: at ? 'reached' : '' }, [thumb(cg, name, at) ?? el('span', { class: 'sim-moment plain', text: name.slice(0, 1) }), el('figcaption', {}, [el('b', { text: name }), el('small', { text: at ? cg?.note || new Date(at).toLocaleDateString() : t`好感到头那天看得到` })])])
    }))],
  }
  pages.events = () => [
    el('div', { class: 'sim-people sim-happened' }, met.map(event => {
      const src = eventPicture(pictureFor, event)
      return el('figure', { class: 'reached' }, [
        src ? el('button', { type: 'button', class: 'sim-moment', 'aria-label': t`看大图：${eventTitle(event)}`, onclick: () => playCg({ urls: [src] }, { title: eventTitle(event), line: event.who ?? '', pan: true }) }, [el('img', { src, alt: '', loading: 'lazy' })]) : el('span', { class: 'sim-moment plain', 'aria-hidden': 'true', text: [...event.title][0] }),
        el('figcaption', {}, [el('b', { text: eventTitle(event) })]),
      ])
    })),
    el('p', { class: 'small muted', text: met.length < events.length ? t`还有 ${events.length - met.length} 件没遇到过。` : t`都遇到过了。` }),
  ]
  const tabs = people.length || events.length ? el('div', { class: 'sim-album-tabs', role: 'tablist' }, [['endings', t`结局 ${reached.length}/${all.length}`], ['people', t`人 ${close.length}/${people.length}`], ['events', t`事 ${met.length}/${events.length}`]].filter(([id]) => (id !== 'people' || people.length) && (id !== 'events' || events.length)).map(([id, label]) => el('button', { type: 'button', role: 'tab', 'data-page': id, text: label, onclick: () => open(id) }))) : null
  const open = id => {
    for (const tab of tabs?.children ?? []) tab.setAttribute('aria-selected', String(tab.dataset.page === id))
    list.replaceChildren(...pages[id]())
    list.scrollTop = 0
  }
  dialog.append(...[
    el('div', { class: 'sim-dialog-head' }, [
      el('h3', { text: tabs ? t`图鉴` : t`结局图鉴（${reached.length}/${all.length}）` }),
      el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE, onclick: () => dialog.close() }),
    ]),
    tabs,
    list,
  ].filter(Boolean))
  open('endings')
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}

/** What an option still asks for before it can be chosen (events.js unmet). */
function needText(need, book) {
  if (need.id === 'bond') {
    const tier = bondTierOf(need.at, book)
    return t`要${need.who}的好感到「${tier.name || BOND_LABELS()[tier.tier]}」（${need.at}）`
  }
  if (need.id === 'staff') return t`要${need.who}在店里做事`
  if (need.id === 'sworn') return t`要有一家和店里交好`
  if (need.id === 'rep') {
    const down = typeof need.want === 'string' && need.want.startsWith('<=')
    const tier = typeof need.want === 'number' ? tierNames(book)[repTierOf(need.want, book).rank] : String(need.want).replace(/^[<>]=\s*/, '')
    return down ? t`要${need.name}的态度在「${tier}」以下` : t`要和${need.name}处到「${tier}」`
  }
  if (need.id === 'flag' && !need.not && clueOf(book, need.name)) return t`还差一层没想明白，去线索册里对一对`
  return t`时机还没到`
}
/** An option that asks for a clue not had yet does not say what it is. */
const unseen = (needs, book) => needs.some(need => need.id === 'flag' && !need.not && clueOf(book, need.name))

// What the rules (shared/sim/engine.js) say in Chinese, for the model and in what a reply keeps, said here in the
// page's language from the fields kept beside it. A snapshot from before those fields shows the words it kept.
const TRAIT_LABELS = () => ({
  authentic: t`名家真迹`,
  heirloom: t`传世孤品`,
  ordinary: t`品相完好`,
  flawed: t`内藏暗伤`,
})

// A caller at the counter who is no one from the card: one of the rules' own titles for the kind of venue.
const VISITOR_TITLES = () => new Map([
  [zh`微服雅客`, t`微服雅客`], [zh`江南茶商`, t`江南茶商`], [zh`落魄乐师`, t`落魄乐师`], [zh`世家管事`, t`世家管事`],
  [zh`邻镇货郎`, t`邻镇货郎`], [zh`草药行家`, t`草药行家`], [zh`远行旅人`, t`远行旅人`], [zh`商会采买`, t`商会采买`],
  [zh`斗篷星客`, t`斗篷星客`], [zh`退役船长`, t`退役船长`], [zh`遗迹猎人`, t`遗迹猎人`], [zh`没落贵族`, t`没落贵族`],
  [zh`夜归旅人`, t`夜归旅人`], [zh`老街熟客`, t`老街熟客`], [zh`美食猎手`, t`美食猎手`], [zh`调酒同行`, t`调酒同行`],
])

const visitorName = visitor => (visitor.isCast ? visitor.who : VISITOR_TITLES().get(visitor.who) ?? visitor.who)
const traitName = visitor => TRAIT_LABELS()[visitor.traitId] ?? visitor.traitLabel
const patronName = order => (order.isCast ? order.patron : t`商会悬赏榜`)

/** A step of the day's sum by its source: a partner's tier or post, the day's market, or the name it was kept under. */
function stepLabel(step) {
  if (step.who && step.via) {
    if (step.via === 'warm') return t`${step.who}·熟稔`
    if (step.via === 'devoted') return t`${step.who}·倾心`
    if (step.via === 'staff') return t`${step.who}驻场`
    if (step.via === 'trust') return t`${step.who}·信赖`
    if (step.via === 'inspired') return t`${step.who}·心花怒放`
    if (step.via === 'trait') return `${step.who}·${step.trait}`
    if (step.via === 'grade') return t`金字招牌`
    if (step.via === 'peak') return t`${step.who}·镇店`
    if (step.via === 'learned') return `${step.who}·${LEARNED_LABELS()[step.trait] ?? ''}`
  }
  if (step.kind === 'weather' && step.name) return t`行情·${step.name}`
  return step.label
}

/** 品级 (renown.js): the five names, a card's own or these; and what each step gives. */
const GRADE_LABELS = () => [t`路边小店`, t`有名有姓`, t`一方老号`, t`过路必停`, t`天下第一`]
const standing = (book, grade) => (book?.grades?.[grade] ? gradeName(book, grade) : GRADE_LABELS()[grade] || '')
const GRADE_GAINS = book => ['', t`多挂一块招牌`, t`每天多 1 ${book.words?.ap || t`行动点`}`, t`每天多来一位客人`, t`进账再多一成`]
const gradeNeed = item => ({
  fame: () => t`口碑 ${item.need} 级`, places: () => t`${item.need} 处场地到 ${item.level} 级`,
  friends: () => t`${item.need} 家对店里友善`, sworn: () => t`有一家和店里是至交`,
})[item.id]()
const MASTER_WORDS = () => ['', t`顺手`, t`拿手`, t`到家`]
/** 默契 (crew.js): what two who work at one place are to each other, or ''. */
const rapportWord = level => (level < 0 ? t`合不来` : ['', t`有默契`, t`老搭档`][level] ?? '')

/** 阵营的好处和为难 (sides.js), as one short line. */
function giveText(give, book) {
  if (!give) return ''
  const money = `${give.amount > 0 ? '+' : '−'}${Math.abs(Math.round(give.amount * 100))}%`
  const place = give.slotId ? book.slots.find(slot => slot.id === give.slotId)?.name ?? '' : ''
  return {
    takings: () => (place ? t`${place}进账 ${money}` : t`各处进账 ${money}`), quality: () => (place ? t`${place}出好成色的机会 ${money}` : t`出好成色的机会 ${money}`),
    costs: () => t`原料和工费 ${money}`, tax: () => t`考核要交的钱 ${money}`, reward: () => t`委托赏金 ${money}`,
    train: () => (give.amount > 0 ? t`练功一天多教 ${give.amount} 人` : t`练功一天少教 ${-give.amount} 人`), trouble: () => t`找上门的麻烦 ${money}`,
    fame: () => t`口碑每天 ${give.amount > 0 ? `+${give.amount}` : `−${-give.amount}`}`, warm: () => t`来客好感涨得${give.amount > 0 ? t`更快` : t`更慢`}（${money}）`,
    token: () => (give.amount ? t`每 ${give.amount} 天送 1 张${tokenWord(book)}` : ''),
  }[give.id]()
}

/** One of 明日预告's lines. */
function hookText(hook, book) {
  const money = book?.words?.money || t`金币`
  if (hook.kind === 'mix' && hook.name) return [t`明天【${hook.name}】：${hook.most}最多`, hook.more > 0 ? t`来的人比平时多` : hook.more < 0 ? t`来的人比平时少` : ''].filter(Boolean).join(t`，`)
  if (hook.kind === 'ready' && hook.item) return t`【${hook.item}】已在${hook.slot}就绪，随时可收取`
  if (hook.kind === 'tomorrow' && hook.item) return t`明日成熟：${hook.slot}的【${hook.item}】即将出炉`
  if (hook.kind === 'weather' && hook.name) return t`今日行情【${hook.name}】：[${hook.tag}] 品类收益 ×${hook.mult}`
  if (hook.kind === 'goal' && hook.label) return t`距${hook.label}还剩 ${hook.daysLeft} 天（当前 ${moneyShown(book, hook.funds)} / 目标 ${moneyShown(book, hook.target)} ${money}）`
  if (hook.kind === 'bond' && hook.who) return t`${hook.who}的好感即将突破新阶段（差 ${hook.gap} 点）`
  return hook.text
}

function effectText(effect, book = null) {
  if (!effect) return ''
  const val = effectValue(effect)
  const tag = effect.tag ? `[${effect.tag}] ` : ''
  if (houseOn(book)) {
    // Sold by the guest, the same effects are people at the door, a dearer dish, a fuller tip (patrons.js).
    const size = { small: 0, medium: 1, large: 2 }[effect.size] ?? 1
    if (effect.id === 'add_base') return effect.tag ? t`菜单上有${effect.tag}，多来 ${DRAWS[effect.size] ?? 2} 位客人` : t`多来 ${DRAWS[effect.size] ?? 2} 位客人`
    if (effect.id === 'mult_tag') return t`${effect.tag}类卖贵 ${Math.round(DEARER[effect.size] * 100)}%`
    if (effect.id === 'mult_all') return t`小费多 ${Math.round(TIPS[effect.size] * 100)}%`
    if (effect.id === 'grow_speed' && size === 0) return t`有三成半的机会早一天好`
  }
  if (effect.id === 'keep_fresh') return t`菜多放 ${val} 天`
  if (effect.id === 'add_base') return t`${tag}基础收益 +${val}`
  if (effect.id === 'mult_tag') return t`${tag}结算倍率 ×${val}`
  if (effect.id === 'mult_all') return t`全店总营收 ×${val}`
  if (effect.id === 'grow_speed') return val < 1 ? t`培育加速几率 +35%` : t`培育耗时 -${val} 天`
  if (effect.id === 'quality_up') return t`高星品质率 +${Math.round(val * 100)}%`
  if (effect.id === 'appraise_free') return val > 10 ? t`柜台暗词条全部自动看穿` : t`每日免费鉴定 ${val} 次`
  if (effect.id === 'haggle_edge') return t`议价利润 +${Math.round(val * 100)}%（压价免损口碑）`
  if (effect.id === 'ap_bonus') return t`每日行动上限 +${val}`
  if (effect.id === 'mood_care') return val >= 1 ? t`驻场免耗精力` : t`驻场精力消耗减半`
  return ''
}

// ─── 事件抉择 (shared/sim/events.js) ──────────────────────────────────────
const RISK_LABELS = () => ({ safe: t`稳妥`, risky: t`有风险`, gamble: t`豪赌` })
const STAT_LABELS = () => ({ craft: t`手艺`, host: t`待客`, arms: t`武艺`, wits: t`机灵` })
const ROLL_LABELS = () => ({ crit: t`大成功`, success: t`成功`, close: t`险胜`, fail: t`失败`, ignored: t`没理会` })
const statLabel = (book, id) => book?.statWords?.[id] || STAT_LABELS()[id] || id
const arrows = (size, down) => (down ? '↓' : '↑').repeat({ small: 1, medium: 2, large: 3, huge: 4 }[size] ?? 1)

/** Roughly what an effect of an option would do, before it is chosen: which way and how much, no numbers. */
function effectHint(effect, book, event) {
  const down = Boolean(effect.minus)
  if (effect.id === 'money') return `${down ? t`破财` : t`进账`}${arrows(effect.size, down)}`
  if (effect.id === 'fame') return `${book?.words?.fame || t`口碑`}${arrows(effect.size, down)}`
  if (effect.id === 'bond') return t`${effect.who || event?.who || t`对方`}好感 ${down ? '−' : '+'}${EVENT_EFFECTS.bond.values[effect.size] ?? 0}`
  if (effect.id === 'rep') return t`${factionById(book, effect.faction)?.name || effect.faction}声望${arrows(effect.size, down)}`
  if (effect.id === 'item') return effect.count > 1 ? t`得【${effect.name}】×${effect.count}` : t`得【${effect.name}】`
  if (effect.id === 'blueprint') return t`得图纸「${gearById(book, book?.blueprints?.find(one => one.id === effect.blueprint)?.gear)?.name ?? ''}」`
  if (effect.id === 'relic') return t`得招牌「${book?.relics?.find(one => one.id === effect.relic || one.name === effect.relic)?.name ?? ''}」`
  if (effect.id === 'beast') return t`${beastDef(book, effect.beast)?.name ?? ''}留下来`
  if (effect.id === 'recipe') return t`得方子【${book?.catalog?.find(one => one.id === effect.recipe)?.name ?? ''}】`
  if (effect.id === 'gear') return t`得「${gearById(book, effect.gear)?.name ?? ''}」`
  if (effect.id === 'token') return book?.recruits?.length ? `${tokenWord(book)}${arrows(effect.size)}` : ''
  if (effect.id === 'core') return `${book?.words?.core || t`星核`} +1`
  if (effect.id === 'dust') return `${book?.words?.dust || t`星辉`} +${EVENT_EFFECTS.dust.values[effect.size] ?? 1}`
  if (effect.id === 'exp') return t`有人长本事${arrows(effect.size)}`
  if (effect.id === 'join') return t`${effect.who || event?.who || t`对方`}留下来做事`
  if (effect.id === 'ending') return t`这一局可能就此收场`
  if (effect.id === 'heart') return t`和${event?.who || t`对方`}的结局`
  if (effect.id === 'heat') return book?.ventures ? `${heatName(book)}${arrows(effect.size, down)}` : ''
  if (effect.id === 'held') return t`去的人被扣下`
  if (effect.id === 'favour') return t`欠他们一个人情（声望 −20）`
  if (effect.id === 'caught') return t`掌柜被带走`
  if (effect.id === 'shut') return t`全店歇业两天`
  if (effect.id === 'rest') return t`有人要歇几天`
  if (effect.id === 'damage') return t`店里设施受损`
  return ''
}

/** What an effect came to (events.js playEffects), with its numbers. */
function effectDone(effect, book) {
  if (effect.id === 'clue') return t`查到线索「${effect.name}」`
  const money = book?.words?.money || t`金币`
  const signed = n => `${n > 0 ? '+' : ''}${n}`
  if (effect.id === 'money') return effect.amount >= 0 ? t`进账 ${moneyShown(book, effect.amount)} ${money}` : t`破财 ${moneyShown(book, -effect.amount)} ${money}`
  if (effect.id === 'fame') return `${book?.words?.fame || t`口碑`} ${signed(effect.amount)}`
  if (effect.id === 'bond') return t`${effect.who}好感 ${signed(effect.amount)}`
  if (effect.id === 'rep') return [t`${effect.name}声望 ${signed(effect.amount)}`, ...(effect.also ?? []).map(side => t`${side.name}声望 ${signed(side.amount)}`)].join(t`、`)
  if (effect.id === 'item') return t`得到【${effect.name}】×${effect.amount}`
  if (effect.id === 'blueprint') return t`得到图纸「${effect.name}」`
  if (effect.id === 'relic') return t`得了招牌「${effect.name}」`
  if (effect.id === 'beast') return effect.full ? t`${effect.name}想留下，可兽栏满了` : t`${effect.name}留下来了`
  if (effect.id === 'recipe') return t`学会了【${effect.name}】的方子`
  if (effect.id === 'gear') return effect.rose ? t`得到「${effect.name}」，心结解开，${effect.rose.kind === 'star' ? t`升到 ${'★'.repeat(effect.rose.star)}` : t`突破第 ${effect.rose.rank} 段`}` : t`得到「${effect.name}」`
  if (effect.id === 'core') return t`得了一颗${book?.words?.core || t`星核`}！`
  if (effect.id === 'dust') return t`得了 ${effect.amount} 份${book?.words?.dust || t`星辉`}`
  if (effect.id === 'token') return t`得了 ${effect.amount} 张${tokenWord(book)}`
  if (effect.id === 'exp') return effect.level ? t`${effect.who}长了见识，升到 ${effect.level} 级` : t`${effect.who}长了见识`
  if (effect.id === 'join') return effect.waits ? t`${effect.who}愿意来，等店里空出床位` : t`${effect.who}留下来做事了`
  if (effect.id === 'heat') return effect.amount ? `${heatName(book)} ${signed(effect.amount)}` : ''
  if (effect.id === 'held') return t`${effect.who}被扣下了`
  if (effect.id === 'caught') return effect.amount > 1 ? t`掌柜又一次被带走` : t`掌柜被关了两天，放了回来`
  if (effect.id === 'shut') return t`全店歇业 ${effect.days} 天`
  if (effect.id === 'heart') return t`和${effect.who}说开了`
  if (effect.id === 'rest') return t`${effect.who}要歇 ${effect.days} 天`
  if (effect.id === 'damage') return t`${book?.slots?.find(slot => slot.id === effect.slot)?.name || effect.slot}坏了 ${effect.days} 天`
  return ''
}

/** What came of an event, in a line: what was chosen, the roll, the effects. */
export function eventResultText(result, book) {
  if (!result) return ''
  const effects = (result.effects ?? []).map(effect => effectDone(effect, book)).filter(Boolean).join(t`、`) || t`没有什么变化`
  const title = eventTitle(result)
  if (result.ignored) return t`「${title}」没有理会：${effects}`
  const roll = result.check ? t`（${statLabel(book, result.check.stat)}检定 ${result.check.total} 对 ${result.check.dc}，${ROLL_LABELS()[result.check.tier]}）` : result.fought ? t`（亲自动手，${FOUGHT_LABELS()[result.fought.over] ?? ''}）` : ''
  return t`「${title}」选了「${optionLabel(result, result.option, result.label)}」${roll}：${effects}`
}

const linkOf = (book, op) => (book?.mysteries ?? []).flatMap(item => item.links).find(link => link.of.includes(op.a) && link.of.includes(op.b))?.name ?? ''

/** How the player's own fight over something went (shared/sim/bouts.js). */
const FOUGHT_LABELS = () => ({ won: t`打赢了`, lost: t`打输了`, fled: t`脱身走了` })
const foesText = fight => {
  const many = new Map()
  for (const foe of fight) many.set(foe.name, (many.get(foe.name) ?? 0) + foe.count)
  return [...many].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name)).join(t`、`)
}
/** How strong the foes of a fight are (plans/65 foeLevelOf): 「约 7 级」 by the strongest of them, '' on a card that keeps the old way. */
const foesLevel = (sim, book, fight, at = {}) => (tuned(book, 'fight.follow') || !fight?.length ? '' : t`（约 ${Math.max(...fight.map(foe => foeLevelOf(sim, book, foe, at)))} 级）`)

/** What came of an event, as a slip: its picture, what was chosen and by whom, the roll, how it went on, what it brought. */
export function outcomeSlip({ el, result, book, picture = '', faceOf = null }) {
  const tier = result.ignored ? 'ignored' : result.tier
  const seal = { crit: t`大成`, success: t`成`, close: t`险成`, fail: t`败`, ignored: t`搁下` }[tier] ?? t`成`
  const check = result.check
  const signed = n => `${n < 0 ? '−' : '+'}${Math.abs(n)}`
  const brought = (result.effects ?? []).map(effect => ({ text: effectDone(effect, book), clue: effect.id === 'clue', bad: effect.amount < 0 || ['rest', 'damage', 'held'].includes(effect.id) })).filter(one => one.text)
  return el('section', { class: `sim-outcome ${result.ok ? 'ok' : tier}` }, [
    el('header', { class: picture ? 'drawn' : '' }, [
      picture ? el('img', { src: picture, alt: '' }) : null,
      el('h4', { text: eventTitle(result) }),
      el('i', { class: 'sim-seal', text: seal }),
    ].filter(Boolean)),
    result.ignored ? el('p', { class: 'sim-outcome-choice', text: t`没有理会，由它去了。` }) : el('p', { class: 'sim-outcome-choice' }, [
      result.who && faceOf ? faceOf(result.who, 'sim-outcome-face') : null,
      el('span', { text: optionLabel(result, result.option, result.label) }),
    ].filter(Boolean)),
    check ? el('div', { class: 'sim-outcome-roll' }, [
      el('span', {}, [el('small', { text: t`${statLabel(book, check.stat)}检定` }), el('b', { text: String(check.value) })]),
      el('span', {}, [el('small', { text: t`掷出` }), el('b', { text: `${check.roll}${check.modifier ? signed(check.modifier) : ''}` })]),
      el('span', { class: 'sum' }, [el('small', { text: t`合计` }), el('b', { text: String(check.total) })]),
      el('span', {}, [el('small', { text: t`要到` }), el('b', { text: String(check.dc) })]),
      el('em', { text: ROLL_LABELS()[check.tier] }),
    ]) : null,
    result.fought ? el('div', { class: 'sim-outcome-roll fought' }, [
      el('span', {}, [el('small', { text: result.fought.crew?.length ? t`同去：${result.fought.crew.join(t`、`)}` : t`亲自动手` }), el('b', { text: result.fought.foes })]),
      result.fought.rounds ? el('span', {}, [el('small', { text: t`回合` }), el('b', { text: String(result.fought.rounds) })]) : null,
      el('em', { text: FOUGHT_LABELS()[result.fought.over] ?? '' }),
    ].filter(Boolean)) : null,
    result.told ? el('div', { class: 'sim-outcome-told' }, result.told.split(/\n+/).map(text => el('p', { text }))) : null,
    el('ul', { class: 'sim-outcome-got' }, brought.length ? brought.map(one => el('li', { class: one.clue ? 'clue' : one.bad ? 'bad' : '', text: one.text })) : [el('li', { class: 'none', text: t`没有什么变化` })]),
  ].filter(Boolean))
}

/** An operation on its chip; one a plugin queued (CicaTavern.simAct) says whose. */
const opChipLabel = (op, book) => (op.by ? `${opLabel(op, book)} · ${op.by}` : opLabel(op, book))

function opLabel(op, book) {
  const slotName = id => book?.slots?.find(s => s.id === id)?.name || id
  const itemName = id => book?.catalog?.find(i => i.id === id)?.name || id
  const own = houseOpLabel(op, book)
  if (own) return own
  if (op.op === 'harvest') return t`收获 ${slotName(op.slotId)}`
  if (op.op === 'plant') return t`投入 ${itemName(op.itemId)}`
  if (op.op === 'craft') return t`制作 ${itemName(op.itemId)}`
  if (op.op === 'stock_service') return t`上架 ${itemName(op.itemId)}`
  if (op.op === 'sell_stock') return op.count ? t`批掉 ${itemName(op.itemId)} ×${op.count}` : t`直售 ${itemName(op.itemId)}`
  if (op.op === 'path') return t`${slotName(op.slotId)}：${PATH_WORDS()[op.path]?.[0] ?? ''}`
  if (op.op === 'assign' && op.off) return t`${op.who} 下了 ${slotName(op.slotId)} 的岗`
  if (op.op === 'assign') return op.who ? t`派驻 ${op.who} → ${slotName(op.slotId)}` : t`撤下 ${slotName(op.slotId)} 驻场`
  if (op.op === 'appraise') return t`鉴定柜台奇物`
  if (op.op === 'haggle') return op.stance === 'pass' ? t`婉拒来客` : t`柜台成交`
  if (op.op === 'fulfill_order') return t`交付委托领赏`
  if (op.op === 'buy_relic') return t`添置招牌`
  if (op.op === 'equip_relic') return t`挂上招牌`
  if (op.op === 'unequip_relic') return t`取下招牌`
  if (op.op === 'unlock_slot') return t`扩建 ${slotName(op.slotId)}`
  if (op.op === 'amends') return t`去${factionById(book, op.who)?.name ?? ''}赔礼`
  if (op.op === 'signature') return t`立招牌：${book.catalog.find(item => item.id === op.itemId)?.name ?? ''}`
  if (op.op === 'upgrade_slot') return t`升级 ${slotName(op.slotId)}`
  if (op.op === 'gift') return op.gift ? t`送 ${op.who} ${giftById(book, op.gift)?.name ?? ''}` : t`赠礼给 ${op.who}`
  if (op.op === 'talk_cast') return t`与 ${op.who} 谈心`
  if (op.op === 'ascend') return t`给 ${op.who} 升星`
  if (op.op === 'link') return t`想通了「${linkOf(book, op)}」`
  if (op.op === 'serve') return t`给 ${op.who} 上 ${itemName(op.itemId)}`
  if (op.op === 'chat') return t`陪 ${op.who} 说话`
  if (op.op === 'confess') return t`向${book.events.find(event => event.id === op.eventId)?.who}表白`
  if (op.op === 'choose') {
    const event = book?.events?.find(item => item.id === op.eventId)
    if (event?.builtin === 'heart') return t`和${event.who}的话` + ' · ' + optionLabel(event, op.option, event.options[op.option]?.label)
    return t`拿主意：${optionLabel(event, op.option, event?.options?.[op.option]?.label) || ''}`
  }
  if (op.op === 'hunt') return t`派 ${op.who} 去揭告示`
  if (op.op === 'buy_token') return t`买 ${op.count} 张${tokenWord(book)}`
  if (op.op === 'draw') return t`招人 ×${op.count}`
  if (op.op === 'train') return t`${op.who} 练功`
  if (op.op === 'study') return t`给 ${op.who} 心得`
  if (op.op === 'learn') return t`${op.who} 学本事`
  if (op.op === 'dismiss') return t`让 ${op.who} 离开`
  if (op.op === 'recall') return t`请 ${op.who} 回来`
  if (op.op === 'run') return t`${op.who} 押${book?.ventures?.goods.find(item => item.id === op.id)?.name ?? ''}`
  if (op.op === 'scout') return t`探路：${book?.ventures?.jobs.find(item => item.id === op.id)?.name ?? ''}`
  if (op.op === 'job') return t`今夜：${book?.ventures?.jobs.find(item => item.id === op.id)?.name ?? ''}`
  if (op.op === 'rescue') return t`今夜去接 ${op.who}`
  if (op.op === 'ransom') return t`赎回 ${op.who}`
  if (op.op === 'plead') return t`托${factionById(book, op.side)?.name ?? ''}要回 ${op.who}`
  if (op.op === 'hush') return t`压一压${heatName(book)}`
  if (op.op === 'lodge') return t`留${book?.ventures?.lodgers.find(item => item.id === op.id)?.name ?? ''}住下`
  if (op.op === 'unlodge') return t`请借住的人走`
  if (op.op === 'unplan') return t`今夜不去了`
  if (op.op === 'house') return t`${op.who} 也在店里做事`
  if (op.op === 'repay') return t`还债 ${op.count ?? 1} 成`
  if (op.op === 'continue') return t`接着开店`
  if (op.op === 'art') return t`掌柜练本事`
  if (op.op === 'look') return t`掌柜：${book.keepers?.find(item => item.id === op.id)?.name ?? ''}`
  if (op.op === 'raise' && !op.who) return t`掌柜 ${statLabel(book, op.stat)} +${op.count ?? 1}`
  if (op.op === 'raise') return op.stat ? t`${op.who} ${statLabel(book, op.stat)} +${op.count ?? 1}` : t`替 ${op.who} 分本事`
  if (op.op === 'wear') return op.gear ? t`${op.who || t`掌柜`} 带上 ${gearById(book, op.gear)?.name ?? ''}` : t`${op.who || t`掌柜`} 取下一件`
  if (op.op === 'buy_gear') return t`买 ${gearById(book, op.gear)?.name ?? ''}`
  if (op.op === 'sell_gear') return t`卖 ${gearById(book, op.gear)?.name ?? ''}`
  if (op.op === 'agree') return t`约 ${op.who} 第 ${op.day} 天见`
  if (op.op === 'postpone') return t`和 ${op.who} 改到第 ${op.day} 天`
  if (op.op === 'open_day') return book.words?.openBtn || t`开张营业`
  if (op.op === 'meet') return t`赴 ${op.who} 的约`
  if (op.op === 'note') return t`记：${op.text}`
  if (op.op === 'unnote') return t`划掉一条记的事`
  if (op.op === 'trade') return op.stance ? t`竞价` : t`跟云游商人买东西`
  if (op.op === 'to_bag') return t`带上 ${itemName(op.itemId)} ×${op.count ?? 1}`
  if (op.op === 'from_bag') return t`入库 ${op.name} ×${op.count ?? 1}`
  return op.op
}

/** 从当前对话与规则书合成预览盘面（包含本轮已点选的待提交 simOps）。 */
/** @param game - the card's 游戏规则 at the story's end: { sheet, fielded }, null with them off, left out while not known (house.js gameView). */
export function previewSimFor(chat, rawBook, ops = [], { card = null, gameBook = null, game } = {}) {
  const reply = chat?.path?.findLast(node => node.role === 'assistant')
  // Read as the server reads it for the turn these operations go with: the same card, and the variables of the reply
  // the turn would continue.
  const book = resolveSimBook(rawBook, card, reply?.state ?? null, { gameBook })
  if (!simOn(book)) return { book, base: null, preview: null, applied: null }
  const view = game ? gameView(game.sheet, gameBook, game.fielded) : game
  const base = simStateOf(book, simOnPath(chat?.path ?? []), reply?.state ?? null, { seedBase: chat?.id ?? 'sim', game: view })
  // An event chosen on is only noted here (its cost paid): what it comes to is the server's to roll and tell.
  const applied = applySimOps(base, book, ops, { seedBase: chat?.id ?? 'sim', reveal: false, game: view ?? null })
  return { book, base, preview: applied.sim, applied, view: view ?? null }
}

/**
 * One read-only preview for the visible board. The host clears it on every data refresh,
 * including edits in place. Between refreshes, a tab switch or a person's page can ask for
 * the same preview many times. Check both queues by value (another window can replace
 * an operation without changing the tip or length). Never retain the generating flag.
 */
export function createBoardPreview() {
  let last = null
  return {
    clear() { last = null },
    read({ chat, rawBook, card, gameBook, play, ops, gameOps }, sources) {
      const path = chat.path
      const reply = path.findLast(node => node.role === 'assistant')
      const inputs = [
        chat, chat.id, chat.cardId, chat.updatedAt, path, path.at(-1), reply, reply?.state,
        simOnPath(path), path.findLast(node => node.game)?.game, rawBook, card, gameBook, play,
      ]
      const queued = JSON.stringify([ops, gameOps])
      if (last && last.queued === queued && inputs.every((value, i) => value === last.inputs[i])) return last.result
      const result = previewSimFor(chat, rawBook, ops, sources())
      last = { inputs, queued, result }
      return result
    },
  }
}

// What a page of a card's or a plugin's does only on the player's own press (CicaTavern.simAct, plans/81): what cannot be
// taken back, and what ends the day or a game.
const PLAYER_ONLY = new Set(['confess', 'draw', 'buy_token', 'open_day', 'continue', 'dismiss', 'job', 'rescue'])

/**
 * Whether an operation takes the player's own press. A plugin's: whatever has told or cost something for good as well; a
 * card's own page has queued those by itself since 3.2.0.
 */
export const takesPress = (op, book, plugin) => PLAYER_ONLY.has(op.op) || (plugin && staysDone(op, book))
/** An operation in words, for a question about it. */
export const wordsOfOp = (op, book) => opLabel(op, book)

/** Whether an operation asked for by a page can be done on the board as it is, after those queued. */
export function mayAct(chat, rawBook, queued, op, sources) {
  if (!op || typeof op !== 'object') return false
  const before = previewSimFor(chat, rawBook, queued, sources)
  if (!before.applied) return false
  const after = previewSimFor(chat, rawBook, [...queued, op], sources)
  return after.applied.done.length === before.applied.done.length + 1 && after.applied.dropped.length === before.applied.dropped.length
}

/** 收服进店: what a fight needs to know of the venue, as the story stands (house.js innOf), or null. */
export function innFor(chat, rawBook, sources) {
  const { book, base } = previewSimFor(chat, rawBook, [], sources)
  return base ? innOf(base, book, { seedBase: chat.id }) : null
}

/**
 * 入队: why the venue would not have someone join the party or the fight, as the story stands (house.js partyBar):
 * name → reason or ''; null with no venue. The server asks the same of the same board (server/sim.mjs simPartyBar).
 */
export function partyBarFor(chat, rawBook, sources) {
  const { book, base } = previewSimFor(chat, rawBook, [], sources)
  return base ? name => partyBar(base, book, name) : null
}

/** 供卡片界面与插件只读访问的 `CicaTavern.sim()` 视图快照。 */
export function frameSimView(preview, book, seedBase = 'sim') {
  if (!preview || !simOn(book)) return null
  const est = estimateOnceReady(preview, book, { seedBase })
  return {
    v: 1,
    archetype: book.archetype,
    words: { ...book.words },
    day: preview.day,
    season: preview.season,
    weather: preview.weather ? { ...preview.weather } : null,
    ...(houseOn(book) ? { market: { today: mixForDay(book, preview.day, seedBase).name, tomorrow: mixForDay(book, preview.day + 1, seedBase).name }, patrons: { expected: est.patrons?.came ?? 0, missed: est.patrons?.missed ?? 0 } } : {}),
    ...(deedsOn(book) ? { deeds: book.deeds.map(deed => ({ id: deed.id, name: deed.name, own: (preview.deeds ?? []).includes(deed.id) })) } : {}),
    funds: moneyShown(book, preview.funds),
    fame: preview.fame,
    fameLevel: preview.fameLevel,
    ap: preview.ap,
    maxAp: preview.maxAp,
    estimatedRevenue: moneyShown(book, est.earned),
    // 结局: how long a game is (0 for a card with none), the ending reached, what is still owed.
    length: hasEndings(book) ? book.length : 0,
    ending: preview.ending ? { id: preview.ending.id, name: preview.ending.name, kind: preview.ending.kind, day: preview.ending.day, with: preview.ending.bond?.who ?? '', goesOn: Boolean(preview.endless) } : null,
    ...(book.debt ? { debt: { name: book.debt.name, left: moneyShown(book, preview.debt ?? 0), due: book.debt.due } } : {}),
    wages: moneyShown(book, est.wages ?? 0),
    // 事件抉择: the event waiting for a choice (its options, not what they come to), and what came of the last one.
    pending: (() => {
      const event = boardEvent(preview, book)
      return event
        ? { id: event.id, title: eventTitle(event), text: eventText(event), who: event.who ?? '', chosen: Boolean(preview.pending.chosen), options: event.options.map((option, i) => ({ label: optionLabel(event, i, option.label), risk: option.risk, ...(option.check ? { stat: option.check.stat, by: option.check.by } : {}) })) }
        : null
    })(),
    guests: (preview.guests ?? []).map(guest => ({ name: guest.name, faction: factionById(book, guest.faction)?.name ?? '', bond: bondOf(preview, guest.name) ?? 0, served: Boolean(guest.served), chatted: Boolean(guest.chatted) })),
    factions: (book.factions ?? []).map(faction => ({ id: faction.id, name: faction.name, rep: repOf(preview, book, faction.id), tier: repTierOf(repOf(preview, book, faction.id), book).name })),
    // 表白: whom it can be said to now ({ op: 'confess', eventId: id }).
    hearts: preview.ending ? [] : availableHearts(preview, book).map(event => ({ id: event.id, who: event.who })),
    lastEvent: preview.eventResult ? { title: eventTitle(preview.eventResult), label: optionLabel(preview.eventResult, preview.eventResult.option, preview.eventResult.label) ?? '', tier: preview.eventResult.tier, ok: preview.eventResult.ok, ignored: Boolean(preview.eventResult.ignored), day: preview.eventResult.day } : null,
    // What can be made here, once for all places; each place names its own (`makes`), and the operation that does it (`makeBy`).
    catalog: (book.catalog ?? []).filter(item => knows(preview, item)).map(item => ({ itemId: item.id, name: item.name, kind: item.kind === 'product' ? 'product' : 'crop', cost: moneyShown(book, costFor(preview, book, item)), price: moneyShown(book, item.price), days: item.days ?? 0, from: item.from ?? '' })),
    slots: preview.slots.map(s => {
      const def = book.slots.find(x => x.id === s.id)
      const makes = s.unlocked && (def?.kind === 'grow' || def?.kind === 'craft')
      return { id: s.id, name: def?.name || s.id, kind: def?.kind || 'service', unlocked: s.unlocked, level: s.level, status: s.status, itemName: s.itemName, daysLeft: s.daysLeft, staff: s.staff, ...(makes ? { makes: makeable(preview, book, def).map(item => item.id), makeBy: batchOn(book) ? 'order' : def.kind === 'grow' ? 'plant' : 'craft', order: s.order?.itemId ?? '' } : {}), ...(Array.isArray(s.menu) ? { menu: [...s.menu] } : {}) }
    }),
    stock: preview.stock.map(st => ({ itemId: st.itemId, name: st.name, star: st.star, count: st.count, price: moneyShown(book, st.price), tags: [...(st.tags ?? [])] })),
    // 伙计: everyone who works at the venue (`cast` is the card's own partners among them), and the 招贤帖 in hand.
    staff: crewOf(preview, book).map(person => {
      const record = preview.staff?.[person.name]
      const st = preview.cast?.[person.name]
      return {
        name: person.name, role: person.role ?? '', faction: factionOf(book, person.name)?.name ?? '',
        star: record?.star ?? 2, rank: record?.rank ?? 0, level: record?.level ?? 1,
        stats: Object.fromEntries(SIM_STATS.map(id => [id, statOf(preview, book, person.name, id)])),
        energy: st?.energy ?? 3, rest: st?.rest ?? 0, away: preview.away?.[person.name] ?? (goneFrom(preview, person.name) || ''), post: preview.slots.find(slot => crewAt(slot).includes(person.name))?.id ?? '',
      }
    }),
    tokens: preview.tokens ?? 0,
    beds: { used: Object.keys(preview.staff ?? {}).length, all: bedsOf(preview, book) },
    // 暗账: how loud the talk is, who is on the road, who is held. null on a card without it, or before its place is open.
    shadow: shadowOpen(preview, book) ? { heat: heatOf(preview), runs: shadowOf(preview).runs.map(run => ({ who: run.who, name: book.ventures.goods.find(item => item.id === run.id)?.name ?? '', day: run.day })), held: shadowOf(preview).held.map(one => one.who) } : null,
    cast: (book.cast ?? []).map(c => ({
      name: c.name,
      specialty: c.specialty,
      bond: preview.cast?.[c.name]?.bond ?? c.initialBond ?? 10,
      tier: bondTierOf(preview.cast?.[c.name]?.bond ?? c.initialBond ?? 10, book).tier,
      energy: preview.cast?.[c.name]?.energy ?? 3,
    })),
  }
}

/** 楼层回复下方的打烊账单小徽章，点击可重放逐级跳字结算单。 */
export function renderSimFloorBadge(el, node, book, onOpenReport) {
  const report = node?.sim?.lastReport
  if (!report || !node) return null
  const money = book?.words?.money || t`金币`
  const row = el('div', { class: 'sim-floor-bar' })
  const btn = el('button', {
    type: 'button',
    class: 'sim-floor-chip',
    onclick: () => onOpenReport(report, book),
  }, [
    el('span', { class: 'sim-floor-icon', text: '🏮' }),
    el('span', { text: t`第 ${report.day} 日打烊账单 · 净入 +${moneyShown(book, report.earned)} ${money}` }),
    report.hooks?.length ? el('span', { class: 'sim-floor-hook', text: ` · ${report.hooks[0].icon} ${hookText(report.hooks[0], book)}` }) : null,
  ].filter(Boolean))
  row.append(btn)
  return row
}

const bidText = (lot, book) => (lot.won ? t`拍下了${offerTitle(lot, book)}，花了 ${moneyShown(book, lot.paid)} ${book?.words?.money || t`金币`}` : t`没拍到${offerTitle(lot, book)}，钱没花出去`)
/** What else a closing brought, and what is said of tomorrow, as the report shows them. `sealed`: without what the player is to open by hand. → { extras, hooksBox } */
function reportParts({ el, report, book, sealed = false }) {
  const money = book?.words?.money || t`金币`
  const extras = el('div', { class: 'sim-report-extras' })
  if (report.soldItems?.length) {
    const list = report.ticks ? [...report.soldItems].slice(0, 12) : report.soldItems
    extras.append(el('p', {
      class: 'sim-report-line',
      text: t`今日售出：${list.map(i => `${'★'.repeat(i.star)}${i.name} ×${i.count} (+${moneyShown(book, i.sale)})`).join(t`、`)}`,
    }))
  }
  if (report.matured?.length) {
    extras.append(el('p', {
      class: 'sim-report-line good',
      text: t`新近出炉：${report.matured.map(m => t`${m.slotName}「${m.itemName}」已可收取`).join(' · ')}`,
    }))
  }
  for (const u of report.unlocked ?? []) {
    extras.append(el('p', {
      class: 'sim-report-line highlight',
      text: u.kind === 'relic' ? t`羁绊信物：获得 ${u.who} 赠予的【${u.name}】！` : t`独门秘方：${u.who} 倾授了【${u.name}】！`,
    }))
  }
  if (report.wages) {
    extras.append(el('p', {
      class: `sim-report-line${report.wages.paid < report.wages.wages ? ' warn' : ''}`,
      text: report.wages.paid < report.wages.wages
        ? t`工钱没发齐：该发 ${moneyShown(book, report.wages.wages)}，只发了 ${moneyShown(book, report.wages.paid)} ${money}`
        : t`工钱 −${moneyShown(book, report.wages.paid)} ${money}`,
    }))
    if (report.wages.left) extras.append(el('p', { class: 'sim-report-line warn', text: t`${report.wages.left}几天没领到工钱，走了` }))
  }
  if (report.night) extras.append(el('p', { class: 'sim-report-line good', text: report.night.by ? t`歇了一夜，${report.night.by}熬了药：生命回 ${Math.round(report.night.life * 100)}%` : t`歇了一夜：生命回 ${Math.round(report.night.life * 100)}%` }))
  for (const line of sealed ? [] : shadowReport(report, book)) extras.append(el('p', { class: `sim-report-line ${line.good ? 'good' : 'warn'}`, text: line.text }))
  if (report.movedIn?.length) extras.append(el('p', { class: 'sim-report-line good', text: t`空出了床位：${report.movedIn.join(t`、`)}搬了进来` }))
  if (report.ending) {
    extras.append(el('p', { class: 'sim-report-line highlight', text: t`这一局到了结局：${endingName(endingById(book, report.ending))}` }))
  }
  if (report.grade) extras.append(el('p', { class: 'sim-report-line highlight', text: t`店升了一品，如今人人管它叫「${standing(book, report.grade)}」：${report.gradeGives ? gradeGiveText(report.gradeGives, book) : GRADE_GAINS(book)[report.grade]}` }))
  if (report.keeperUp) extras.append(el('p', { class: 'sim-report-line good', text: t`掌柜升到 ${report.keeperUp} 级，多了 1 点本事` }))
  for (const pair of report.pairUps ?? []) {
    const names = pair.who.join(t`、`)
    extras.append(el('p', { class: 'sim-report-line good', text: pair.mended ? t`${names}磨合过来了` : pair.level > 1 ? t`${names}成了老搭档` : t`${names}有了默契` }))
  }
  if (report.turned) extras.append(el('p', { class: 'sim-report-line good', text: t`${report.turned.who}把一件麻烦挡在了门外：${report.turned.title}` }))
  for (const lot of sealed ? [] : report.bids ?? []) extras.append(el('p', { class: `sim-report-line${lot.won ? ' good' : ''}`, text: bidText(lot, book) }))
  if (report.missed?.length) extras.append(el('p', { class: 'sim-report-line warn', text: t`没去赴约：${report.missed.join(t`、`)}，好感掉了些` }))
  if (report.asked) extras.append(el('p', { class: 'sim-report-line good', text: t`${report.asked}想约你见一面，日子写在黄历上了` }))
  if (report.levelUps?.length) {
    extras.append(el('p', { class: 'sim-report-line good', text: t`长了本事：${report.levelUps.map(up => t`${up.name}升到 ${up.level} 级`).join(t`、`)}` }))
  }
  if (report.feast) extras.append(el('p', { class: 'sim-report-line highlight', text: [report.feast.came === 'all' ? t`「${report.feast.name}」大成！` : report.feast.came === 'most' ? t`「${report.feast.name}」办成了` : t`「${report.feast.name}」没办起来，来年再说`, report.feast.effects.map(effect => effectDone(effect, book)).filter(Boolean).join(t`、`)].filter(Boolean).join(' ') }))
  if (report.pledged) extras.append(el('p', { class: 'sim-report-line highlight', text: t`「${report.pledged.name}」成了：${report.pledged.effects.map(effect => effectDone(effect, book)).filter(Boolean).join(t`、`)}` }))
  for (const item of report.tokens ?? []) {
    const word = tokenWord(book)
    extras.append(el('p', {
      class: 'sim-report-line highlight',
      text: item.why === 'goal' ? t`考核过关：得 ${item.count} 张${word}` : item.why === 'side' ? t`${item.faction}捎来 ${item.count} 张${word}` : item.why === 'rep' ? t`${item.faction}对店里更近了一步：送来 ${item.count} 张${word}` : item.why === 'record' ? t`破了纪录，传开了：得 ${item.count} 张${word}` : t`名声传开了：得 ${item.count} 张${word}`,
    }))
  }
  if (report.goalResult) {
    const g = report.goalResult
    extras.append(el('p', {
      class: `sim-report-line ${g.passed ? 'good' : 'warn'}`,
      text: g.passed
        ? `${t`阶段考核通过：顺利交纳「${g.label}」${moneyShown(book, g.fee)} ${money}，口碑提升！`}${g.dust ? t` 还得了 ${g.dust} 份${book.words?.dust || t`星辉`}。` : ''}${g.core ? t` 另有一颗${book.words?.core || t`星核`}。` : ''}`
        : g.mild
          ? t`「${g.label}」没交上：口碑掉了 ${g.fame}，明天会有人上门催问`
          : g.rescueBy
            ? t`考核告急：「${g.label}」差额由 ${g.rescueBy} 出资 ${moneyShown(book, g.rescue)} ${money} 替你解围！`
            : t`考核未达标：「${g.label}」资金吃紧，需尽快周转！`,
    }))
  }

  const hooksBox = el('div', { class: 'sim-report-hooks' })
  if (report.hooks?.length) {
    hooksBox.append(el('div', { class: 'sim-hooks-title', text: t`明日预告` }))
    for (const h of report.hooks) {
      hooksBox.append(el('div', { class: 'sim-hook-row' }, [
        el('span', { class: 'sim-hook-icon', text: h.icon }),
        el('span', { text: hookText(h, book) }),
      ]))
    }
  }
  return { extras, hooksBox }
}

function reportByGuest({ el, sound, report, book, onPrepareNext, onClose, outcome }) {
  let again = false
  const serve = createServe({
    el, icon: ICON_CLOSE, sound, job: () => null, onStop: () => {}, onStory: () => onPrepareNext?.(), onClose: () => { if (!again) onClose?.() },
    extras: of => {
      const { extras, hooksBox } = reportParts({ el, report: of, book })
      return [outcome, extras, hooksBox, el('button', { type: 'button', class: 'sim-later', text: t`重看上客`, onclick: () => { again = true; show(false); again = false } })].filter(Boolean)
    },
  })
  const show = skip => serve.open({ report, book, ...lookedAt(book), skip })
  show(true)
}

/** 弹出打烊乘区跳字演出与明日预告对话框（逐级高亮动画）。 */
export function openSimReportModal({ el, sound, report, book, onPrepareNext, onClose = null, outcome = null }) {
  if (!report) return
  if (!outcome && Array.isArray(report.events) && report.events.length) {
    outcome = el('div', {}, report.events.map(result => outcomeSlip({ el, result, book })))
  }
  // Sold by the guest: the same card the day was shown on, and the guests again for whoever wants them (sim-serve.js).
  if (report.ticks) return reportByGuest({ el, sound, report, book, onPrepareNext, onClose, outcome })
  const money = book?.words?.money || t`金币`
  const { theme, look } = lookedAt(book)
  const dialog = el('dialog', { class: `dialog sim-report-dialog ${theme}`, 'data-look': look, 'aria-label': t`打烊结算单` })

  const totalNum = el('div', { class: 'sim-report-total-num', text: '0' })
  const stepsBox = el('div', { class: 'sim-report-steps' })
  const stepEls = (report.steps ?? []).map(step => {
    const badge = step.kind === 'base'
      ? `${moneyShown(book, step.value)}`
      : step.kind === 'add'
        ? `+${moneyShown(book, step.delta)}`
        : `×${step.mult}`
    const item = el('div', { class: `sim-step-chip sim-step-${step.kind}` }, [
      el('span', { class: 'sim-step-label', text: step.kind === 'base' ? t`${book?.words?.venue || t`铺面`}基础营收` : stepLabel(step) }),
      el('span', { class: 'sim-step-val', text: badge }),
    ])
    stepsBox.append(item)
    return { item, step }
  })

  const { extras, hooksBox } = reportParts({ el, report, book })

  let timer = null
  const finishAnim = () => {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
    for (const { item } of stepEls) item.classList.add('lit')
    totalNum.textContent = `+${moneyShown(book, report.earned)} ${money}`
    totalNum.classList.add('pop')
  }

  dialog.append(
    el('div', { class: 'sim-dialog-head' }, [
      el('h3', { text: t`第 ${report.day} 日 · 打烊结算单` }),
      el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE, onclick: () => dialog.close() }),
    ]),
    el('div', { class: 'sim-report-hero', onclick: finishAnim, title: t`点击跳过动画` }, [
      el('div', { class: 'sim-report-sub', text: t`今日营业净收入` }),
      totalNum,
    ]),
    // Nothing where the day had no event: append() writes a null out as the word.
    ...(outcome ? [outcome] : []),
    stepsBox,
    extras,
    hooksBox,
    el('div', { class: 'row sim-report-foot' }, [
      el('button', { type: 'button', class: 'btn ghost', text: t`稍后再看`, onclick: () => dialog.close() }),
      el('button', {
        type: 'button',
        class: 'btn primary',
        text: t`筹备新一天`,
        onclick: () => {
          dialog.close()
          onPrepareNext?.()
        },
      }),
    ]),
  )

  dialog.addEventListener('close', () => {
    if (timer) clearInterval(timer)
    dialog.remove()
    onClose?.()
  })
  document.body.append(dialog)
  dialog.showModal()

  let idx = 0
  if (!stepEls.length) {
    finishAnim()
    return
  }
  const tick = () => {
    if (idx >= stepEls.length) {
      finishAnim()
      sound?.play?.('win')
      return
    }
    const { item, step } = stepEls[idx++]
    item.classList.add('lit')
    totalNum.textContent = `+${moneyShown(book, step.running)} ${money}`
    totalNum.classList.remove('pop')
    void totalNum.offsetWidth
    totalNum.classList.add('pop')
    sound?.play?.(step.kind === 'mult' || step.kind === 'weather' ? 'qtePerfect' : 'qteGood')
  }
  tick()
  timer = setInterval(tick, 240)
}

/** 招募揭晓: whom the 招贤帖 brought, turned over one after another. */
export function openDrawModal({ el, sound, hires, book, preview, faceFor }) {
  if (!hires.length) return
  const { theme, look } = lookedAt(book)
  const dialog = el('dialog', { class: `dialog sim-report-dialog sim-draw-dialog ${theme}`, 'data-look': look, 'aria-label': t`招募结果` })
  const cards = hires.map((hire, i) => {
    const person = (book.recruits ?? []).find(item => item.name === hire.name) ?? { name: hire.name }
    const face = faceFor?.(hire.name) || ''
    const side = factionOf(book, hire.name)?.name
    const came = hire.kind === 'new' ? t`新来的` : hire.kind === 'wait' ? t`没有空床，先等着` : hire.kind === 'rank' ? t`突破到 ${hire.rank} 段` : t`化作一份心得`
    return el('div', { class: `sim-draw-card star-${hire.star}`, style: `--sim-draw-at:${i * 90}ms` }, [
      el('div', { class: 'sim-draw-stars', text: '★'.repeat(hire.star) }),
      face ? el('img', { class: 'sim-cast-face', src: face, alt: hire.name }) : el('div', { class: 'sim-cast-face fallback', text: hire.name.slice(0, 1) }),
      el('strong', { text: hire.name }),
      el('div', { class: 'small muted', text: [side, person.role].filter(Boolean).join(' · ') }),
      el('div', { class: `small${hire.kind === 'new' ? ' sim-draw-new' : ' muted'}`, text: came }),
    ])
  })
  const best = Math.max(...hires.map(hire => hire.star))
  const brought = hires.length === 1 ? (book.recruits ?? []).find(item => item.name === hires[0].name)?.note : ''
  dialog.append(
    el('div', { class: 'sim-dialog-head' }, [
      el('h3', { text: best >= 4 ? t`来了位了不得的` : t`帖子有回音了` }),
      el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE, onclick: () => dialog.close() }),
    ]),
    el('div', { class: `sim-draw-grid${hires.length === 1 ? ' one' : ''}` }, cards),
    ...(brought ? [el('p', { class: 'sim-event-text', text: brought })] : []),
    el('p', { class: 'small muted', text: [
      t`${tokenWord(book)}还剩 ${preview.tokens ?? 0} 张。`,
      hires.some(hire => hire.kind === 'new') ? t`新来的人今天就能派活；怎么来的，发送这一轮后由模型来写。` : '',
    ].filter(Boolean).join(' ') }),
    el('div', { class: 'row sim-report-foot' }, [el('button', { type: 'button', class: 'btn primary', text: t`好`, onclick: () => dialog.close() })]),
  )
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
  sound?.play?.(best >= 3 ? 'win' : 'item')
}

/** 打开某张角色卡的「模拟经营设置」窗口（支持辅助模型一键读卡量身定制 + 房间/商品/搭档可视化编辑）。 */
/**
 * @param castCard, state - the card as the board reads it and the story's variables: whom the board adds on its own
 *   (resolveSimBook) is shown here too, and is saved only once the player changes something of theirs.
 */
export async function openSimSettings(card, { el, api, toast, chatId = '', castCard = null, state = null, onChange }) {
  let workingBook
  try {
    workingBook = await api(`/api/cards/${card.id}/sim`)
  } catch {
    const retry = () => openSimSettings(card, { el, api, toast, chatId, castCard, state, onChange })
    toast(t`经营设置读取失败，尚未加载这张卡的配置`, 8000, { action: { text: t`重试`, run: retry } })
    return
  }
  const shownCast = () => resolveSimBook({ ...workingBook, level: 'on' }, castCard ?? card, state).cast ?? []
  /** The kept entry for one of them: made from what is shown the first time it is changed. */
  const ownCast = member => {
    workingBook.cast = workingBook.cast ?? []
    let found = workingBook.cast.find(c => c.name === member.name)
    if (!found) workingBook.cast.push(found = structuredClone(member))
    return found
  }

  const dialog = el('dialog', { class: 'dialog sim-settings-dialog', 'aria-label': t`模拟经营设置` })
  const venueInput = el('input', { type: 'text', value: workingBook.words?.venue || '', maxlength: 12, placeholder: t`如：临川雅阁 / 晨霜农庄 / 七号当铺` })
  const moneyInput = el('input', { type: 'text', value: workingBook.words?.money || '', maxlength: 8, placeholder: t`如：银两 / 金币 / 信用点` })
  const apInput = el('input', { type: 'text', value: workingBook.words?.ap || '', maxlength: 8, placeholder: t`如：时辰 / 体力 / 行动点` })
  const goalLabelInput = el('input', { type: 'text', value: workingBook.goals?.label || '', maxlength: 24, placeholder: t`定期考核或交租名目` })
  const archSelect = el('select', {}, SIM_ARCHETYPES.map(k => el('option', { value: k, text: ARCHETYPE_LABELS()[k], selected: k === (workingBook.archetype || 'estate') })))
  const themeSelect = el('select', {}, SIM_THEMES.map(k => el('option', { value: k, text: THEME_LABELS()[k], selected: k === (workingBook.theme || 'ink') })))
  const onSwitch = el('input', { type: 'checkbox', class: 'switch', checked: workingBook.level === 'on' })
  const goalSwitch = el('input', { type: 'checkbox', class: 'switch', checked: workingBook.goals?.enabled !== false })

  const detailsBox = el('div', { class: 'sim-editor-details' })

  function syncInputsFromBook() {
    archSelect.value = workingBook.archetype || 'estate'
    themeSelect.value = workingBook.theme || 'ink'
    venueInput.value = workingBook.words?.venue || ''
    moneyInput.value = workingBook.words?.money || ''
    apInput.value = workingBook.words?.ap || ''
    goalLabelInput.value = workingBook.goals?.label || ''
    goalSwitch.checked = workingBook.goals?.enabled !== false
    renderEditorDetails()
  }

  function renderEditorDetails() {
    const slotRows = (workingBook.slots ?? []).map((s, idx) => {
      const nameIn = el('input', {
        type: 'text',
        value: s.name,
        maxlength: 20,
        oninput: () => { workingBook.slots[idx].name = nameIn.value },
      })
      return el('div', { class: 'sim-edit-chip-row' }, [
        el('span', { class: 'sim-edit-tag', text: `${s.icon} ${SLOT_KIND_LABELS()[s.kind] || ''}` }),
        nameIn,
      ])
    })

    const itemRows = (workingBook.catalog ?? []).map((item, idx) => {
      const nameIn = el('input', {
        type: 'text',
        value: item.name,
        maxlength: 24,
        oninput: () => { workingBook.catalog[idx].name = nameIn.value },
      })
      return el('div', { class: 'sim-edit-chip-row' }, [
        el('span', { class: 'sim-edit-tag', text: item.kind === 'product' ? t`成品` : t`原料` }),
        nameIn,
        el('span', { class: 'small muted', text: (item.tags ?? []).join('/') }),
      ])
    })

    const castRows = shownCast().map(c => {
      const specIn = el('input', {
        type: 'text',
        value: c.specialty,
        maxlength: 10,
        oninput: () => { ownCast(c).specialty = specIn.value },
      })
      return el('div', { class: 'sim-edit-chip-row' }, [
        el('strong', { text: c.name }),
        el('span', { class: 'small muted', text: t`专长标签：` }),
        specIn,
      ])
    })

    detailsBox.replaceChildren(
      el('details', { class: 'sim-details-fold' }, [
        el('summary', { text: t`房间、商品配方与搭档明细（${workingBook.slots?.length ?? 0} 处场地 · ${workingBook.catalog?.length ?? 0} 种商品）` }),
        el('div', { class: 'sim-details-inner' }, [
          el('div', { class: 'sim-mini-label', text: t`铺面房间与地块（可直接改名）：` }),
          ...slotRows,
          el('div', { class: 'sim-mini-label', text: t`特色作物 / 奇物 / 加工配方：` }),
          ...itemRows,
          castRows.length ? el('div', { class: 'sim-mini-label', text: t`搭档角色与擅长标签：` }) : null,
          ...castRows,
        ].filter(Boolean)),
      ]),
    )
  }

  archSelect.addEventListener('change', () => {
    const keptCast = workingBook.cast ?? []
    workingBook = withDynamicCast(cleanSimBook({ level: onSwitch.checked ? 'on' : 'off', archetype: archSelect.value, cast: keptCast }), [])
    syncInputsFromBook()
  })

  const aiBtn = el('button', {
    type: 'button',
    class: 'btn small',
    text: t`✨ 让辅助模型按这张卡自动定制内容`,
    onclick: async () => {
      aiBtn.disabled = true
      const prevText = aiBtn.textContent
      aiBtn.textContent = t`正在读卡定制专属房间、配方与角色加成…`
      try {
        const suggested = await api(`/api/cards/${card.id}/sim/suggest`, { method: 'POST', body: { chatId } })
        workingBook = suggested
        onSwitch.checked = true
        syncInputsFromBook()
        const fold = detailsBox.querySelector('details')
        if (fold) fold.open = true
        toast(t`已按角色卡设定生成专属经营方案，点「保存并应用」即可生效`)
      } catch (err) {
        toast(err.message || t`自动定制未完成，请检查顶栏或辅助模型设置`)
      } finally {
        aiBtn.disabled = false
        aiBtn.textContent = prevText
      }
    },
  })

  // 经营编辑器 (sim-edit.js): everything the venue has, page by page; a page may be written by the helper model.
  const editBtn = el('button', {
    type: 'button',
    class: 'btn small',
    text: t`编辑全部内容…`,
    onclick: async () => {
      const { openSimEditor } = await import('/sim-edit.js')
      openSimEditor({
        el, toast, book: { ...workingBook, cast: shownCast() }, title: card.name,
        writePart: ({ batch, note, book }) => api(`/api/cards/${card.id}/sim/suggest`, { method: 'POST', body: { chatId, batch, note, book } }),
        onSave: async next => {
          workingBook = { ...next, level: onSwitch.checked ? 'on' : 'off' }
          syncInputsFromBook()
          toast(t`改好了，点「保存并应用」生效`)
        },
      })
    },
  })

  const save = async () => {
    const nextLevel = onSwitch.checked ? 'on' : 'off'
    const body = {
      // What is not in it was taken out: said so, or the kept book would put it back.
      ...Object.fromEntries(OPTIONAL_PARTS.map(key => [key, null])),
      ...workingBook,
      level: nextLevel,
      archetype: archSelect.value,
      theme: themeSelect.value,
      words: {
        ...(workingBook.words ?? {}),
        ...(venueInput.value.trim() ? { venue: venueInput.value.trim() } : {}),
        ...(moneyInput.value.trim() ? { money: moneyInput.value.trim() } : {}),
        ...(apInput.value.trim() ? { ap: apInput.value.trim() } : {}),
      },
      goals: {
        ...(workingBook.goals ?? {}),
        enabled: goalSwitch.checked,
        ...(goalLabelInput.value.trim() ? { label: goalLabelInput.value.trim() } : {}),
      },
      calibrate: nextLevel === 'on',
    }
    const saved = await api(`/api/cards/${card.id}/sim`, { method: 'PUT', body })
    toast(saved.level === 'on' ? t`已开启模拟经营（已自动校准 30 日收支曲线并关联卡内角色）` : t`已关闭这张卡的模拟经营`)
    dialog.close()
    await onChange?.(saved)
  }

  renderEditorDetails()

  dialog.append(
    el('div', { class: 'sim-dialog-head' }, [
      el('h2', { text: t`模拟经营 · ${card.name}` }),
      el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE, onclick: () => dialog.close() }),
    ]),
    el('p', { class: 'hint', text: t`开启后，输入框上方会出现 2D 铺面/庄园操作台：排班、生产、待客与送礼都在盘面上直接点选，好感提升会解锁加成与配方，点「开张」后由 AI 写出当天的对话与事件。` }),
    el('div', { class: 'sim-ai-bar' }, [aiBtn, editBtn]),
    el('label', { class: 'sim-setting-row' }, [
      el('span', { text: t`启用 2D 模拟经营` }),
      onSwitch,
    ]),
    el('label', { class: 'sim-setting-field' }, [
      el('span', { text: t`玩法原型` }),
      archSelect,
    ]),
    el('label', { class: 'sim-setting-field' }, [
      el('span', { text: t`盘面视觉皮肤` }),
      themeSelect,
    ]),
    el('div', { class: 'sim-setting-grid' }, [
      el('label', { class: 'sim-setting-field' }, [el('span', { text: t`场地名` }), venueInput]),
      el('label', { class: 'sim-setting-field' }, [el('span', { text: t`货币叫法` }), moneyInput]),
      el('label', { class: 'sim-setting-field' }, [el('span', { text: t`行动点叫法` }), apInput]),
    ]),
    el('label', { class: 'sim-setting-row' }, [
      el('span', { text: t`开启定期经营考核目标（关闭则为无压力悠闲经营）` }),
      goalSwitch,
    ]),
    el('label', { class: 'sim-setting-field' }, [
      el('span', { text: t`定期考核名目` }),
      goalLabelInput,
    ]),
    detailsBox,
    el('div', { class: 'row sim-report-foot' }, [
      el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => dialog.close() }),
      el('button', { type: 'button', class: 'btn primary', text: t`保存并应用`, onclick: save }),
    ]),
  )

  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}

/**
 * 创建挂载在聊天输入框上方（以及可供视觉小说呼出）的 2D 经营盘面控制器。
 */
const SLIM_KEY = 'cicatavern.simStrip'
// 下一步 folded to its one tab, as last left on this device (user 2026-12-17: 提示会遮挡牌面画面影响操作而且也没法折叠).
const PLATE_KEY = 'cicatavern.simPlate'
// 委托页上折起来的长卡片（席面、悬赏）, by their own ids, as last left on this device (user 2026-12-18: 过长的信息和委托可以折叠吧，太占地方了).
const CARDS_KEY = 'cicatavern.simFoldedCards'
function recallFoldedCards() {
  try {
    return new Set(JSON.parse(localStorage.getItem(CARDS_KEY) ?? '[]'))
  } catch {
    return new Set()
  }
}
function keepFoldedCards(folded) {
  try {
    if (folded.size) localStorage.setItem(CARDS_KEY, JSON.stringify([...folded].slice(-80)))
    else localStorage.removeItem(CARDS_KEY)
  } catch {
    // Kept for this page only.
  }
}
function recallPlateFolded() {
  try {
    return localStorage.getItem(PLATE_KEY) === 'folded'
  } catch {
    return false
  }
}
function recallSlim() {
  try {
    return localStorage.getItem(SLIM_KEY) === 'slim'
  } catch {
    return false
  }
}

export function dishBond(sim, book, who, item, liked) {
  if ((!sim.signature || item.itemId !== sim.signature) && unknownOf(sim, book, who).length) return t`好感变化未知`
  return t`好感 +${bondStep(sim, book, who, guestWarmth(sim, book, 'serve', liked, item))}`
}

/** @param boards - → the boards a card or a plugin offers in the place of this one (sim-swap.js). */
export function createSimBoard({ el, page = null, boards = () => [], home = () => null, boutFor = () => null, fighterOf = () => null, toast, job = () => null, onStop = () => {}, rollScene = async () => {}, sound, getContext, setOps, onOpenDay, onOpenSettings, faceFor: castFace, pictureFor = () => '', endingsSeen = async () => ({}), portraitFor = async () => null, livesOn = () => false, momentCg = () => null, playCg = async () => {} }) {
  let expanded = false
  let openSide = '' // 来客: the side whose page is open
  let albumOpen = ''
  let activeTab = 'counter' // 'counter' | 'cast' | 'stock' | 'relics'
  // 线索 (sim-clues.js): the clues picked up now, and what the last try came to.
  let cluePick = []
  let clueSaid = ''
  let selectedSlotId = ''
  let lastAutoReportKey = ''
  let reportChat = ''
  // With a full house only one person's card is open at a time.
  let openPerson = ''
  const foldedCards = recallFoldedCards()
  /** The keeper, where the 伙计 page says whose sheet is open. */
  const KEEPER = '\n'
  // 暗账: whom the player has picked for each load and each night's work (sim-shadow.js).
  const picked = {}
  let sceneNow = ''
  // 场景: which of the venue's pictures is looked at, and which were open as the board was last drawn (one new is gone to).
  const places = { chat: '', at: '', open: [], opening: null }
  let drawnTab = ''
  // 账册: the player's own choice while the board is as wide as it was (null: none; open where there is room for both).
  let ledgerChosen = null
  let ledgerOpen = false
  let billOpen = false
  let queueOpen = false
  // 地契: the list of them over the picture; those bought as the board was last drawn, and what the 下一步 plate said then.
  let deedsOpen = false
  let storeOpen = ''
  let plateWas = { chat: '', day: 0, deeds: [], steps: {} }
  // The line put away (renderStrip): down to one thin row, kept on this device; and whether what is arranged is spelled out under it.
  let slim = recallSlim()
  let arranged = false
  // What covers the picture: the waiting event once asked for, an ending until it is put away ("ending:day").
  let heartPick = ''
  let finalList = null
  const heartWarning = () => el('div', { class: 'sim-heart-warning', text: t`每局游戏只能向一人表白` })
  let eventOpen = ''
  let endingShut = ''
  let resultShut = ''
  // The last event whose end was told at once, and in which chat.
  let shownResult = ''
  let resultChat = ''
  // Where the clock's hand stood when it was last drawn (degrees, turns added up).
  const handAt = { chat: '', day: 0, turn: 0 }
  // Whom the player picked to send for each option of the waiting event ("event:option" → name).
  const eventWho = {}

  const root = el('section', { id: 'sim-board-wrap', class: 'sim-board-wrap', hidden: true })
  // Over the whole screen it runs up to the browser's or the phone app's own bar, which takes its colour (theme.js). Asked
  // only as that changes: the colour reads the page's style.
  let barLook = ''
  new MutationObserver(() => {
    const look = !root.hidden && root.classList.contains('full') ? root.dataset.look : ''
    if (look === barLook) return
    barLook = look
    syncThemeColor()
  }).observe(root, { attributeFilter: ['class', 'hidden', 'data-look'] })
  const stage = createStage(el, () => {
    ledgerChosen = null
    if (expanded && root.isConnected) refresh()
  }, () => closePops())
  const wait = createWait({ el, job, onFold: () => shutBoard(), onStop })
  // 收获: what is taken in, flying to the store's tab.
  let running = null
  const gather = createGather({
    el, stage: stage.node, goodOf: name => goodOf(name), sound: { play: (...args) => sound?.()?.play?.(...args) },
    from: id => stage.node.querySelector(`.sim-sign[data-slot="${id}"]`) ?? sceneTabOf(id), to: () => stage.node.querySelector('.sim-tab[data-tab="stock"]'),
    count: n => {
      running = n
      const badge = stage.node.querySelector('.sim-tab[data-tab="stock"] i')
      if (badge && n !== null) badge.textContent = String(n)
    },
  })
  /** How many pieces there are to sell, 材料 and odds left out. */
const countGoods = stock => stock.reduce((sum, item) => (forSale(item) ? sum + item.count : sum), 0)
/** The tab of the picture a place hangs on, where that is not the one looked at. */
  const sceneTabOf = id => {
    const ctx = getContext()
    return ctx?.preview ? stage.node.querySelector(`.sim-scene[data-scene="${sceneAt(ctx.preview, ctx.book, id)}"]`) : null
  }
  // 上客: the day across the counter while its story is written. `sent`: the turn is on its way.
  let served = null
  const serve = createServe({
    el, icon: ICON_CLOSE, sound: { play: (...args) => sound?.()?.play?.(...args) }, job, onStop,
    extras: of => {
      const { extras, hooksBox } = reportParts({ el, report: of, book: getContext()?.book ?? served.book, sealed: true })
      return [served?.slip?.() ?? null, extras, hooksBox].filter(Boolean)
    },
    onStory: () => { if (layout.beside() || !expanded) return; shutBoard() },
    onClose: () => { const then = served?.after; if (served) served.after = null; then?.(); refresh() },
  })
  const layout = createSimLayout({ el, page: page ?? document.createElement('div'), root, home, onChange: () => { if (root.isConnected || layout.beside()) refresh() } })
  const swap = createBoardSwap({
    el, toast, offered: boards,
    place: () => { const chat = getContext()?.chat; return { card: chat?.cardId ?? '', chat: chat?.id ?? '' } },
    onChange: () => refresh(),
  })
  let swapped = false
  // Beside the story the board stands open by itself, and shutting it is the story taking the page.
  let wasBeside = false
  const openBoard = () => {
    expanded = true
    if (layout.focus() === 'chat') layout.setFocus('')
    else refresh()
  }
  const shutBoard = () => {
    // Out of the whole window first: beside the story that is enough to read it.
    if (layout.whole()) {
      expanded = layout.beside()
      return layout.setFocus('')
    }
    if (layout.beside()) return layout.setFocus('chat')
    expanded = false
    refresh()
  }
  // On a phone the open board is the whole screen, upright or on its side.
  const phone = globalThis.matchMedia?.(PHONE) ?? { matches: false }
  const redraw = () => { if (root.isConnected && !root.hidden) refresh() }
  phone.addEventListener?.('change', redraw)
  globalThis.matchMedia?.('(max-aspect-ratio: 4/5)').addEventListener?.('change', () => {
    if (expanded && phone.matches) redraw()
  })
  // A click on the picture itself, or Esc, puts away what stands over it.
  stage.node.addEventListener('click', e => {
    const apart = !e.target.closest('button, .sim-pop, .sim-ledger, .sim-over, .sim-notes')
    if ((selectedSlotId || billOpen || queueOpen || deedsOpen) && apart) return closePops()
    // On a phone the ledger lies over the picture: a tap beside it puts it away.
    if (ledgerOpen && apart && root.classList.contains('full') && stage.node.clientWidth < SHEET) {
      ledgerChosen = false
      refresh()
    }
  })
  root.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || document.querySelector('dialog[open]')) return
    if (selectedSlotId || billOpen || queueOpen || deedsOpen || eventOpen) {
      e.stopPropagation()
      eventOpen = ''
      closePops()
    } else if (expanded && ledgerOpen && root.classList.contains('full')) {
      e.stopPropagation()
      ledgerChosen = false
      refresh()
    }
  })
  function closePops() {
    selectedSlotId = ''
    billOpen = queueOpen = deedsOpen = false
    refresh()
  }

  /** Someone's picture: the card's own for the board (头像·<名字>), else the cast's. */
  const faceFor = name => faceNames(name).map(pictureFor).find(Boolean) || castFace?.(name) || ''
  /** Whose pictures are the keeper's: the look picked (crew.js keepers), '' while there is none. Never the cast's by the word 掌柜. */
  const keeperWho = () => {
    const ctx = getContext()
    return (ctx && keeperLook(ctx.preview, ctx.book)?.who) || ''
  }
  const keeperFace = cls => (keeperWho() ? faceOf(keeperWho(), cls) : el('span', { class: `${cls} fallback`, 'aria-hidden': 'true', text: '掌' })) // i18n-ignore: the sign of 掌柜
  // The large ones move a little, where the card has such a picture (头像·<名字>·动) and the player lets pictures move.
  const MOVING = new Set(['sim-gate-face', 'sim-guest-face', 'sim-word-face'])
  const faceOf = (name, cls) => {
    const moving = MOVING.has(cls) && livesOn() && faceNames(name).map(one => pictureFor(`${one}·动`)).find(Boolean) // i18n-ignore: a name of a card's pictures
    if (moving) return el('img', { class: cls, src: moving, alt: '' })
    const src = faceFor(name)
    return src ? crisp(el('img', { class: cls, src: crispOf(src), alt: '' }), src) : el('span', { class: `${cls} fallback`, 'aria-hidden': 'true', text: /^[老阿小]./.test(name) ? name[1] : name.slice(0, 1) }) // i18n-ignore: 老周 is 周
  }
  /** A good's picture (the card's 界面图 of its name), or the first of its name on a tile. */
  const goodOf = name => {
    const src = pictureFor(name)
    return src ? crisp(el('img', { class: 'sim-good', src: crispOf(src), alt: '' }), src) : el('span', { class: 'sim-good fallback', 'aria-hidden': 'true', text: String(name).slice(0, 1) })
  }

  function playSfx(name = 'tap') {
    sound?.()?.play?.(name)
  }

  /** 好感 come to a new stage by what was just done: said at once, with what it adds to what they can do. */
  function sayCloser(ctx, after) {
    for (const who of new Set([...Object.keys(after.cast ?? {}), ...Object.keys(after.bonds ?? {})])) {
      const was = bondTierOf(bondOf(ctx.preview, who) ?? 0, ctx.book), now = bondTierOf(bondOf(after, who) ?? 0, ctx.book)
      if (now.at <= was.at) continue
      const gains = SIM_STATS.map(id => [id, bondLift(after, ctx.book, who, id) - bondLift(ctx.preview, ctx.book, who, id)]).filter(([, n]) => n > 0).map(([id, n]) => `${statLabel(ctx.book, id)} +${n}`).join(' ')
      toast(`${t`${who}和你到了「${now.name || BOND_LABELS()[now.tier]}」`}${gains ? ` · ${gains}` : ''}`)
      playSfx('qteGood')
    }
  }

  /** → whether it was queued. */
  function pushOp(op, sfx = 'tap') {
    const ctx = getContext()
    if (!ctx) return false
    // What is done while a turn is written would belong to no day.
    if (ctx.generating) return Boolean(toast(t`这一轮还在写，写完再安排`))
    const tried = ops => applySimOps(ctx.base, ctx.book, ops, { seedBase: ctx.chat.id, reveal: false, game: ctx.view })
    let nextOps = [...ctx.ops, op]
    if (nextOps.length > MOST_OPS) return Boolean(toast(t`这一轮安排得太多了，先打烊或者发出去`))
    let check = tried(nextOps)
    // A 单子 or a 菜单 changed twice is one change: the first is left out where nothing done since hung on it.
    if (op.op === 'order' || op.op === 'menu') {
      const without = [...ctx.ops.filter(one => one.op !== op.op || one.slotId !== op.slotId), op]
      const then = without.length < nextOps.length ? tried(without) : null
      if (then && then.dropped.length <= check.dropped.length && !ctx.ops.slice(ctx.ops.findIndex(one => one.op === op.op && one.slotId === op.slotId)).some(one => one.op === 'harvest_all' || one.op === 'harvest')) [nextOps, check] = [without, then]
    }
    if (check.dropped.length > ctx.applied.dropped.length) {
      toast(t`当前资金、存货或行动点不足，无法执行该操作`)
      playSfx('qteFail')
      return false
    }
    playSfx(sfx)
    const had = countGoods(ctx.preview.stock)
    setOps(tidy(ctx, nextOps))
    sayCloser(ctx, check.sim)
    const taken = check.harvests.slice(ctx.applied.harvests.length)
    if (taken.length && houseOn(ctx.book) && expanded && !swapped) gather.play(taken, { before: had, after: had + taken.reduce((sum, one) => sum + one.count, 0) })
    if (op.op === 'draw') openDrawModal({ el, sound: sound?.(), hires: check.hires.slice(ctx.applied.hires.length), book: ctx.book, preview: check.sim, faceFor })
    return true
  }

  /** Takes an operation back, unless a draw or what paid for one would not stand without it. */
  function withdraw(ops, index) {
    const ctx = getContext()
    if (!ctx) return
    const left = ops.filter((_, i) => i !== index)
    const check = applySimOps(ctx.base, ctx.book, left, { seedBase: ctx.chat.id, reveal: false, game: ctx.view })
    if (check.dropped.some(op => staysDone(op, ctx.book))) {
      toast(check.dropped.some(op => staysDone(op, ctx.book) && !['draw', 'buy_token'].includes(op.op)) ? t`已经有了结果的事，不能撤` : t`人已经招来了，付过的账不能撤`)
      playSfx('qteFail')
      return
    }
    playSfx('tap')
    setOps(tidy(ctx, left))
  }

  /** Someone sent to the kitchen and back is where they were: neither order stays in the queue, nor goes to the model. */
  const tidy = (ctx, ops) => tidySimOps(ctx.base, ctx.book, ops, { seedBase: ctx.chat.id, reveal: false, game: ctx.view })

  /** What someone is good for besides, and the two they may choose from when they can learn another. */
  function talents(person, record, book, push, able) {
    const trait = !book.cast?.some(member => member.name === person.name) && person.trait ? t`${person.trait.name}：${effectText(person.trait.effect, book)}` : ''
    const learned = record?.learned ? t`${LEARNED_LABELS()[record.learned]}：${effectText(LEARNED[record.learned].effect, book)}` : ''
    return [
      trait || learned ? el('div', { class: 'sim-cast-buffs small' }, [trait, learned].filter(Boolean).map(text => el('span', { class: 'sim-buff-tag on', text }))) : null,
      able ? el('div', { class: 'sim-chip-wrap' }, [
        el('span', { class: 'small', text: t`能学一样新本事，二选一：` }),
        ...learnChoices(person.name).map((id, option) => el('button', {
          type: 'button',
          class: 'sim-mini-btn primary',
          text: t`${LEARNED_LABELS()[id]}（${effectText(LEARNED[id].effect, book)}）`,
          onclick: () => push({ op: 'learn', who: person.name, option }),
        })),
      ]) : null,
    ].filter(Boolean)
  }

  /** What one of the house is like: star, level, the four stats, what they are good for. */
  function growthRows(person, record, preview, book) {
    if (!record) return []
    const cap = levelCapOf(record, book)
    const full = record.level >= cap
    return [
      el('div', { class: 'sim-stats' }, SIM_STATS.map(id => el('div', { class: 'sim-stat' }, [el('span', { text: statLabel(book, id) }), el('i', { style: `--w:${Math.min(100, statOf(preview, book, person.name, id) / MOST_STAT * 100)}%` }), el('b', { text: String(statOf(preview, book, person.name, id)) })]))),
      record.points ? el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`还有 ${record.points} 点本事没加`, onclick: () => showPerson(person.name) }) : null,
      el('div', { class: 'sim-exp-row small muted' }, [
        el('span', { text: t`${record.level} 级 / 上限 ${cap}` }),
        el('span', { class: 'sim-bond-bar sim-exp-bar' }, [el('i', { style: `width:${full ? 100 : Math.round((record.exp / expToNext(record.level, book)) * 100)}%` })]),
        el('span', { text: full ? (record.rank < MAX_RANK ? t`突破后再长` : t`已到顶`) : `${record.exp}/${expToNext(record.level, book)}` }),
      ]),
      ...talents(person, record, book, pushOp, canLearn(record)),
    ].filter(Boolean)
  }

  /** A post in the choice of them: who is there, and whether one more finds room or takes someone's turn. */
  function placeText(slot, def, name, score) {
    const there = crewAt(slot).filter(one => one !== name)
    if (!there.length || crewAt(slot).includes(name)) return t`${def.name}（${score}）`
    return there.length < seatsOf(slot, def.kind) ? t`${def.name}（${score}，和${there.join(t`、`)}一起）` : t`${def.name}（${score}，换下${there[there.length - 1]}）`
  }

  /** Where someone works: a choice of every post that is open, with what they come to there. */
  function postPicker(person, preview, book, push = op => { pushOp(op, 'tap'); refresh() }) {
    const posts = preview.slots.filter(slot => slot.unlocked && POST_STAT[book.slots.find(def => def.id === slot.id)?.kind])
    const at = preview.slots.find(slot => crewAt(slot).includes(person.name))
    const select = el('select', {
      class: 'sim-event-select',
      disabled: !at && !canWork(preview, book, person.name),
      onchange: e => {
        const id = e.target.value
        push(id ? { op: 'assign', slotId: id, who: person.name } : { op: 'assign', slotId: at.id, who: person.name, off: true })
      },
    }, [
      el('option', { value: '', text: t`歇着` }),
      ...posts.map(slot => {
        const def = book.slots.find(item => item.id === slot.id)
        const stat = POST_STAT[def.kind]
        const score = `${statLabel(book, stat)} ${statOf(preview, book, person.name, stat)}`
        return el('option', { value: slot.id, text: placeText(slot, def, person.name, score) })
      }),
    ])
    select.value = at?.id ?? ''
    return el('label', { class: 'sim-event-send small' }, [t`派去：`, select])
  }

  function renderRecruitTab(body, preview, book) {
    const money = book.words?.money || t`金币`
    const word = tokenWord(book)
    const odds = drawOdds(preview, book)
    const price = tokenPrice(eventMoneyBase(book, preview.day), book)
    const left = tokensLeft(preview, book)
    const full = !bedsLeft(preview, book)
    body.append(
      el('div', { class: 'sim-visitor-card' }, [
        el('div', { class: 'sim-visitor-head' }, [
          pictureFor(word) ? el('img', { class: 'sim-token', src: pictureFor(word), alt: '' }) : null,
          el('strong', { text: t`${word}：${preview.tokens ?? 0} 张` }),
          el('span', { class: 'small muted', text: t`心得 ${preview.insight ?? 0} 份` }),
          el('span', { class: 'small muted', text: `${book.words?.dust || t`星辉`} ${preview.dust ?? 0}` }),
          preview.core ? el('span', { class: 'small muted', text: `${book.words?.core || t`星核`} ${preview.core}` }) : null,
        ].filter(Boolean)),
        el('div', { class: 'sim-chip-wrap' }, [1, 10].map(count => el('button', {
          type: 'button',
          class: 'sim-mini-btn primary',
          disabled: (preview.tokens ?? 0) < count || !odds.open.length,
          // With no one of three stars or more willing to come there is none to promise.
          text: count === 1 ? t`招一位（1 张）` : odds.open.some(person => person.star >= 3) ? t`招十位（10 张，至少一位三星）` : t`招十位（10 张）`,
          onclick: () => pushOp({ op: 'draw', count }, 'tap'),
        }))),
        el('div', { class: 'sim-chip-wrap' }, [
          ...[1, 5, 10].filter(count => count === 1 || count <= left).map(count => el('button', {
            type: 'button',
            class: 'sim-mini-btn',
            disabled: count > left || preview.funds < price * count,
            text: t`买 ${count} 张（${moneyShown(book, price * count)} ${money}）`,
            onclick: () => pushOp({ op: 'buy_token', count }, 'item'),
          })),
          el('span', { class: 'small muted', text: t`这七天还能买 ${left}/${tokensAWeek(book)} 张` }),
        ]),
        el('div', { class: 'sim-odds', 'aria-hidden': 'true' }, odds.rates.map((rate, i) => el('i', { class: `star-${i + 1}`, style: `flex:${rate}` }))),
        el('div', { class: 'small', text: t`下一张：${odds.rates.map((rate, i) => `${'★'.repeat(i + 1)} ${rate}%`).join(' · ')}` }),
        el('div', { class: 'small muted', text: t`已 ${preview.pity ?? 0} 张没出四星。${likelierAfter(book)} 张后概率逐张提高，第 ${sureAt(book)} 张必出（需有可招的四星）。` }),
        el('div', { class: 'small muted', text: t`来的人当场揭晓，抽过不能撤。再来一次的会突破一段，满 ${MAX_RANK} 段后化作心得。` }),
        full ? el('div', { class: 'small muted', text: book.beds ? t`床位满了（${bedsOf(preview, book)} 人）。新来的先等着，升级${book.slots.find(slot => slot.id === book.beds)?.name ?? ''}或有人离开就能入住。` : t`店里住满了 ${bedsOf(preview, book)} 人，新来的会化作心得。` }) : null,
      ].filter(Boolean)),
      el('div', { class: 'sim-mini-label', text: t`眼下肯来的 (${odds.open.length})` }),
    )
    const row = (person, reason = '') => el('div', { class: `sim-pool-row small star-${person.star}${reason ? ' shut' : ''}`, title: person.note ?? '' }, [
      el('span', { class: 'sim-draw-stars', title: starWord(book, person.star), text: '★'.repeat(person.star) }),
      el('strong', { text: person.name }),
      el('span', { class: 'muted', text: [factionOf(book, person.name)?.name, person.role, t`长于${statLabel(book, person.lean)}`].filter(Boolean).join(' · ') }),
      preview.staff?.[person.name] ? el('span', { class: 'sim-buff-tag on', text: t`已在店里 · ${preview.staff[person.name].rank}/${MAX_RANK} 段` }) : null,
      person.season && person.season === preview.season ? el('span', { class: 'sim-buff-tag on', text: t`当季常来` }) : null,
      reason ? el('span', { class: 'sim-buff-tag next', text: reason }) : null,
    ].filter(Boolean))
    const best = list => [...list].sort((a, b) => b.star - a.star)
    body.append(...best(odds.open).map(person => row(person)))
    if (odds.shut.length) {
      body.append(
        el('div', { class: 'sim-mini-label', text: t`还不肯来的 (${odds.shut.length})` }),
        ...best(odds.shut).map(person => row(person, t`要和${factionOf(book, person.name)?.name}处到「${tierNeeded(book, person)?.name}」`)),
      )
    }
  }

  /** 结局: the ending the venue came to, and whether to go on from it. */
  function renderEnding(preview, book, open) {
    const { ending } = preview
    // Shut, the board is out of the way of the story: the ending in a line, as an event waiting is.
    if (!open) {
      return el('div', { class: 'sim-event-bar' }, [
        el('span', { text: t`结局：${endingName(ending)}` }),
        el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`去看看`, onclick: () => { endingShut = ''; playSfx('tap'); openBoard() } }),
      ])
    }
    const pair = ending.bond ? endingById(book, ending.bond.id) : null
    const { facts } = ending
    const money = book.words?.money || t`金币`
    const numbers = [
      t`开了 ${ending.day} 天`, `${moneyShown(book, facts.funds)} ${money}`, `${book.words?.fame || t`口碑`} Lv.${facts.fame}`, t`${facts.crew} 人做事`,
      facts.people?.length ? t`最亲近：${facts.people.map(one => one.name).join(t`、`)}` : '',
    ].filter(Boolean).join(' · ')
    return el('div', { class: `sim-event-card sim-ending-card kind-${ending.kind}` }, [
      el('div', { class: 'small muted', text: `${ENDING_LABELS()[ending.kind] ?? ''}${ending.first ? t` · 第一次见到` : ''}` }),
      el('div', { class: 'sim-ending-name', text: endingName(ending) }),
      el('p', { class: 'sim-event-text', text: endingText(endingById(book, ending.id)) }),
      ...(pair ? [el('div', { class: 'sim-ending-pair', text: t`和${pair.who}：${pair.name}` }), el('p', { class: 'sim-event-text', text: pair.text })] : []),
      el('div', { class: 'small muted', text: numbers }),
      el('div', { class: 'sim-chip-wrap' }, [
        el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`接着开店`, onclick: () => pushOp({ op: 'continue' }, 'qteGood') }),
        el('button', { type: 'button', class: 'sim-mini-btn', text: t`结局图鉴`, onclick: showEndings }),
        el('button', { type: 'button', class: 'sim-mini-btn', text: t`先看看店里`, onclick: () => { endingShut = `${ending.id}:${ending.day}`; playSfx('tap'); refresh() } }),
      ]),
      el('div', { class: 'small muted', text: t`接着开店以后不再有结局，考核停在最后一季的数。想换一条路，可以在前面某条回复上回滚，从那天重新来。` }),
    ])
  }

  async function showEndings() {
    const ctx = getContext()
    if (!ctx) return
    openEndingsModal({ el, book: ctx.book, seen: await endingsSeen().catch(() => ({})), momentCg, playCg, pictureFor })
  }

  const houseTools = { el, push: pushOp, toast, current: () => getContext()?.preview, goodOf: name => goodOf(name), pictureFor: name => pictureFor(name), looked: () => lookedAt(getContext()?.book) }
  const ahead = new Map()
  function fetchAhead(src) {
    if (!src || ahead.has(src)) return
    const image = new Image()
    image.src = src
    ahead.set(src, image)
    if (ahead.size > 8) ahead.delete(ahead.keys().next().value)
  }
  /** Goes to another of the venue's pictures. */
  function goScene(id) {
    places.at = id
    selectedSlotId = ''
    billOpen = queueOpen = deedsOpen = false
    playSfx('tap')
    refresh()
  }
  /** Which picture the board shows now: the one gone to, that of the place whose window is open, one just opened. → { id, name, opening } */
  function lookAt(preview, book, chat) {
    if (!scenesOn(book)) return { id: '', name: '', opening: null }
    const open = scenesNow(preview, book).filter(one => one.open).map(one => one.scene)
    const came = places.chat === chat.id ? open.find(scene => !places.open.includes(scene.id)) : null
    if (places.chat !== chat.id || !open.some(scene => scene.id === places.at)) places.at = open[0].id
    if (came) {
      places.at = came.id
      deedsOpen = false
      selectedSlotId = ''
    } else if (selectedSlotId) places.at = sceneAt(preview, book, selectedSlotId) || places.at
    Object.assign(places, { chat: chat.id, open: open.map(scene => scene.id) })
    const at = open.find(scene => scene.id === places.at)
    return { id: at.id, name: artOf(preview, book, at), opening: came ?? null }
  }
  /** The signs on a picture that are no place: the wall, the shop, who trades today, the road out. */
  function doorSigns(preview, book, chat, scene, tall) {
    const doors = book.scenes.find(one => one.id === scene)?.doors ?? []
    const base = eventMoneyBase(book, preview.day)
    const page = (tab, what) => () => {
      goPage(tab)
      stage.node.querySelector(what)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }
    const how = {
      wall: () => {
        const up = wallNow(preview, book).length
        return { state: up ? t`贴着 ${up} 张悬赏` : t`今天没有悬赏`, open: page('counter', '.sim-wanted') }
      },
      shop: () => (book.gear?.length ? { state: t`${shelfLeft(preview.day)} 天后换一批`, open: page('stock', '.sim-shelf') } : null),
      market: () => {
        const on = day => marketOf({ ...preview, day }, book, base, chat.id)
        const today = on(preview.day), next = today ? 0 : [1, 2, 3, 4, 5, 6, 7].find(n => on(preview.day + n))
        return { state: today ? t`今天：${today.entry.name}` : next ? t`${next} 天后有人来` : t`这几天没人来`, lit: Boolean(today), open: showAlmanac }
      },
      road: () => {
        const why = trekDoor(preview, book)
        return why === 'none' ? null : { state: why === 'done' ? t`今天出过门了` : why === 'ap' ? t`${book.words?.ap || t`行动点`}不够` : t`能出门走走`, open: () => (['done', 'ap'].includes(why) ? toast(why === 'done' ? t`今天出过门了，明天再去` : t`${book.words?.ap || t`行动点`}不够，明天再去`) : goOut(preview, book, chat)) }
      },
    }
    return doors.flatMap((door, i) => {
      const one = how[door.what]()
      return one ? [doorSign(houseTools, door, door[tall ? 'tall' : 'at'] ?? door.at ?? [20 + i * 20, 60], one)] : []
    })
  }
  const goOut = (preview, book, chat) => { playSfx('tap'); openTrek({ ...houseTools, faceOf, statLabel, sound }, preview, book, chat.id, { ...lookedAt(book), icon: ICON_CLOSE }) }
  /** A page of the ledger, opened. */
  function goPage(tab) {
    activeTab = tab
    ledgerChosen = true
    selectedSlotId = ''
    billOpen = queueOpen = deedsOpen = false
    playSfx('tap')
    refresh()
  }
  function openDeeds() {
    selectedSlotId = eventOpen = ''
    billOpen = queueOpen = false
    deedsOpen = true
    playSfx('tap')
    refresh()
  }
  /** What a line of the 下一步 plate opens. */
  function openStep(what, id = '') {
    if (what === 'deed' || what === 'debt') return openDeeds()
    selectedSlotId = ''
    billOpen = queueOpen = deedsOpen = false
    playSfx('tap')
    const def = what === 'recipe' || what === 'short' || what === 'forge' || what === 'temper' ? getContext()?.book.slots.find(slot => slot.kind === (what === 'recipe' || what === 'short' ? 'craft' : 'forge')) : null
    if (what === 'goal') billOpen = true
    else if (['slot', 'upgrade', 'stalled', 'recipe', 'short', 'forge', 'temper'].includes(what)) selectedSlotId = def?.id ?? id
    else {
      activeTab = { grade: 'relics', relic: 'relics', order: 'counter', bounty: 'counter', off: 'stock', spare: 'stock', temper: 'stock', evolve: 'beasts', pledge: 'relics', feast: 'counter', recruit: 'recruit' }[what] ?? activeTab
      ledgerChosen = true
    }
    refresh()
  }

  /** 欠债: what is left of it, and paying some. */
  function renderDebt(preview, book) {
    if (!book.debt || preview.debt === undefined) return null
    if (deedsOn(book)) {
      return el('div', { class: 'sim-event-bar sim-debt-bar' }, [
        el('span', { text: preview.debt ? t`${book.debt.name}：地契赎回 ${preview.deeds.length}/${book.deeds.length} 张` : t`${book.debt.name}：地契全赎回来了` }),
        el('button', { type: 'button', class: 'sim-mini-btn', text: t`看地契`, onclick: () => openDeeds() }),
      ])
    }
    const money = book.words?.money || t`金币`
    const { total, due, name } = book.debt
    if (!preview.debt) return el('div', { class: 'sim-event-bar' }, [el('span', { text: t`${name}：钱还清了` })])
    const tenth = Math.ceil(total / 10)
    const most = Math.min(10, Math.floor(preview.funds / tenth))
    const all = preview.funds >= preview.debt
    return el('div', { class: 'sim-event-bar sim-debt-bar' }, [
      el('span', { text: preview.day <= due ? t`${name}：还欠 ${moneyShown(book, preview.debt)} ${money}，第 ${due} 天到期` : t`${name}：还欠 ${moneyShown(book, preview.debt)} ${money}，已经过期` }),
      el('span', { class: 'sim-bond-bar sim-exp-bar' }, [el('i', { style: `width:${Math.round((1 - preview.debt / total) * 100)}%` })]),
      preview.debt > tenth ? el('button', { type: 'button', class: 'sim-mini-btn', disabled: most < 1, text: t`还一成（${moneyShown(book, tenth)}）`, onclick: () => pushOp({ op: 'repay', count: 1 }, 'item') }) : null,
      el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: !all, text: t`全部还清`, onclick: () => pushOp({ op: 'repay', count: 10 }, 'qteGood') }),
    ].filter(Boolean))
  }

  /** 打探: what is heard of tomorrow (engine.js forecastOf). */
  function renderForecast(preview, book, chat) {
    const heard = forecastOf(preview, book, { seedBase: chat.id })
    if (!heard) return null
    const guests = heard.guests.length ? t`明天上门的客人：${heard.guests.map(guest => guest.name).join(t`、`)}` : t`明天没有熟客上门`
    const event = heard.event === undefined ? '' : heard.event ? t`会有一件事：「${eventTitle(heard.event)}」` : t`没听说有什么事`
    const options = heard.event?.options?.length ? t`到时候可以：${heard.event.options.map((label, i) => optionLabel(heard.event, i, label)).join(' / ')}` : ''
    return el('div', { class: 'sim-event-bar sim-forecast' }, [el('span', { text: [guests, event, options].filter(Boolean).join(' · ') })])
  }

  function openHearts(finalists = null) {
    heartPick = ''
    finalList = finalists
    eventOpen = ':heart'
    playSfx('tap')
    openBoard()
  }

  function renderHearts(preview, book, scene) {
    const people = finalList ?? availableHearts(preview, book)
    const person = people.find(one => one.id === heartPick)
    const cancel = () => { eventOpen = ''; refresh() }
    const back = el('button', { type: 'button', class: 'sim-later', text: t`返回经营`, onclick: cancel })
    if (!person) {
      const offer = { title: finalList ? t`最后的心意` : t`向谁表明心意`, hearts: people }
      return el('div', { class: 'sim-tale sim-heart-picker', role: 'dialog', 'aria-label': offer.title }, [
        renderEventCard(preview, book, true, offer, false, Boolean(finalList)),
      ])
    }
    const confirm = () => {
      if (finalList) return submitDay(person.id)
      eventOpen = ''
      pushOp({ op: 'confess', eventId: person.id }, 'qteGood')
    }
    const card = el('div', { class: 'sim-event-card' }, [
      el('div', { class: 'sim-event-head' }, [el('strong', { text: eventTitle(person) })]),
      el('p', { class: 'sim-event-text', text: finalList ? t`这一局即将结束。你想和${person.who}一起走下去吗？` : eventText(person) }),
      heartWarning(),
      el('button', { type: 'button', class: 'sim-mini-btn primary sim-heart-confirm', text: finalList ? t`向${person.who}表白并进入结局` : t`向${person.who}表白`, onclick: confirm }),
      el('button', { type: 'button', class: 'sim-later', text: t`重新选人`, onclick: () => { heartPick = ''; refresh() } }),
      back,
    ])
    return taleOf(scene, person.who, card, eventTitle(person), null, eventPicture(pictureFor, person))
  }

  /** The event waiting for a choice: in a line while the board is shut, its options with the board open. */
  function renderEventCard(preview, book, open, event = boardEvent(preview, book), reselect = false, final = false) {
    if (!event) return null
    const title = eventTitle(event)
    const chosen = event.hearts ? null : preview.pending.chosen
    if (!open) {
      // Decided: it stands among what is arranged.
      if (chosen) return null
      return el('div', { class: 'sim-event-bar' }, [
        el('span', { class: 'sim-event-flag', text: '❗' }),
        el('span', { class: 'sim-event-words', text: t`有件事等你拿主意：${title}` }),
        el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`去看看`, onclick: () => { heartPick = ''; eventOpen = event.id; playSfx('tap'); openBoard() } }),
      ])
    }
    const money = book.words?.money || t`金币`
    const apWord = book.words?.ap || t`行动点`
    const head = el('div', { class: 'sim-event-head' }, [
      el('strong', { text: title }),
    ])
    const later = el('button', { type: 'button', class: 'sim-later', text: chosen ? t`合上` : t`先放着，晚点再说`, onclick: () => { eventOpen = ''; playSfx('tap'); refresh() } })
    if (event.hearts) return el('div', { class: 'sim-event-card' }, [
      head,
      el('p', { class: 'sim-event-text', text: final ? t`这是本局最后一次表白机会。也可以不表白，独自进入结局。` : t`打烊了，今晚想和谁单独说说话？` }),
      el('div', { class: 'sim-heart-list' }, event.hearts.map(person => el('button', {
        type: 'button', class: 'sim-heart-person',
        onclick: () => { heartPick = person.id; playSfx('tap'); refresh() },
      }, [
        faceOf(person.who, 'sim-word-face'),
        el('span', {}, [el('b', { text: person.who }), el('small', { text: t`好感 ${bondOf(preview, person.who) ?? 0}` })]),
      ]))),
      el('div', { class: 'small muted', text: t`点选头像后还可以重选。表白并发送后，本局只能与这位结缘。` }),
      ...(final ? [
        el('button', { type: 'button', class: 'sim-mini-btn sim-heart-solo', text: t`不表白，独自进入结局`, onclick: () => submitDay('') }),
        el('button', { type: 'button', class: 'sim-later', text: t`返回经营`, onclick: () => { eventOpen = ''; refresh() } }),
      ] : [later]),
    ])
    const text = event.text ? el('p', { class: 'sim-event-text', text: eventText(event) }) : null
    if (chosen) {
      const label = optionLabel(event, chosen.option, event.options[chosen.option]?.label) || ''
      return el('div', { class: 'sim-event-card chosen' }, [
        head,
        text,
        el('div', { class: 'small', text: chosen.who ? t`已选：${label}（派 ${chosen.who}）· 发送后揭晓结果` : t`已选：${label} · 发送后揭晓结果` }),
        later,
      ].filter(Boolean))
    }
    const moneyBase = eventMoneyBase(book, preview.day)
    const rows = event.options.map((option, i) => {
      const key = `${event.id}:${i}`
      const people = sendable(preview, book, option)
      if (option.check?.by === 'staff' && !people.some(person => person.name === eventWho[key])) eventWho[key] = people[0]?.name ?? ''
      const who = option.check?.by === 'staff' ? eventWho[key] : ''
      const cost = costOf(option, moneyBase)
      const needs = unmet(preview, book, option.when)
      const takes = needsNow(preview, book, takenBy(book, option))
      const blocked = needs.length > 0 || takes.some(one => one.have < one.count) || preview.funds < cost.money || preview.ap < cost.ap || (option.check?.by === 'staff' && !who)
      const costText = [cost.money ? `${moneyShown(book, cost.money)} ${money}` : '', cost.ap ? `${apWord} ${cost.ap}` : '', ...takes.map(one => t`${one.name} ${one.count} 份（有 ${one.have}）`)].filter(Boolean).join(' · ')
      const hints = list => list.map(effect => effectHint(effect, book, event)).filter(Boolean).join(' ')
      let picker = null
      if (option.check?.by === 'staff') {
        if (people.length) {
          const select = el('select', { class: 'sim-event-select', onchange: e => { eventWho[key] = e.target.value; refresh() } }, people.map(person => el('option', {
            value: person.name,
            text: t`${person.name}（${statLabel(book, option.check.stat)} ${person.stat}）`,
          })))
          select.value = who
          picker = el('label', { class: 'sim-event-send small' }, [t`派谁去：`, select])
        } else {
          picker = el('span', { class: 'small muted', text: t`没有能派的人（都累了或在歇着）` })
        }
      }
      return el('div', { class: `sim-event-option risk-${option.risk}` }, [
        el('div', { class: 'sim-event-option-head' }, [
          el('button', {
            type: 'button',
            class: `sim-mini-btn primary${option.fight ? ' fight' : ''}`,
            disabled: blocked,
            text: unseen(needs, book) ? t`（似乎还有别的办法）` : optionLabel(event, i, option.label),
            onclick: () => (option.fight ? openBout({ op: 'bout', kind: 'event', eventId: event.id, option: i }) : pushOp({ op: 'choose', eventId: event.id, option: i, ...(who ? { who } : {}) }, 'qteGood')),
          }),
          el('span', { class: `sim-risk-tag ${option.risk}`, text: RISK_LABELS()[option.risk] }),
          option.fight ? el('span', { class: 'sim-price-tag', text: t`进战斗 · 对手：${foesText(option.fight)}${option.spar ? '' : foesLevel(preview, book, option.fight)}` }) : option.check ? el('span', { class: 'sim-price-tag', text: t`${statLabel(book, option.check.stat)}检定 · 成功率 ${chanceFor(preview, book, option, who)}%` }) : null,
          costText ? el('span', { class: 'small muted', text: t`花费：${costText}` }) : null,
        ].filter(Boolean)),
        picker,
        event.hush ? null : el('div', { class: 'small muted', text: option.check ? t`成：${hints(option.win) || t`无事`} · 败：${hints(option.lose ?? []) || t`无事`}` : t`结果：${hints(option.win) || t`无事`}` }),
        needs.length ? el('div', { class: 'small muted', text: needs.map(need => needText(need, book)).join(t`、`) }) : null,
        option.note ? el('div', { class: 'small muted', text: option.note }) : null,
      ].filter(Boolean))
    })
    return el('div', { class: 'sim-event-card' }, [
      head,
      text,
      event.builtin === 'heart' ? heartWarning() : null,
      reselect ? el('button', { type: 'button', class: 'sim-later', text: t`重新选人`, onclick: () => { heartPick = ''; refresh() } }) : null,
      ...rows,
      event.shadow ? el('div', { class: 'small muted', text: t`过了这一关，不管怎么选，${heatName(book)}都会落下来一截。` }) : null,
      el('div', { class: 'small muted', text: t`不理会的话，打烊时这件事会自己有个结果。` }),
      later,
    ].filter(Boolean))
  }

  function renderSlotActionMenu(slot, def, preview, book, heard = null) {
    const panel = el('div', { class: 'sim-slot-actions' })
    const money = book.words?.money || t`金币`

    panel.append(el('div', { class: 'sim-subhead' }, [
      el('strong', { text: def.name }),
      el('span', { class: 'small muted', text: [SLOT_KIND_LABELS()[def.kind], t`${slot.level || 1} 级`, slot.path ? PATH_WORDS()[slot.path]?.[0] : '', slot.unlocked ? signState(slot, def, book, preview) : ''].filter(Boolean).join(' · ') }),
      el('button', { type: 'button', class: 'sim-x-btn', 'aria-label': t`收起`, html: ICON_CLOSE, onclick: closePops }),
    ]))

    if (!slot.unlocked) {
      const cost = def.unlockCost || 220
      panel.append(...[
        el('p', { class: 'hint small', text: t`扩建这处场地需要 ${moneyShown(book, cost)} ${money}，扩建后立即投入使用。` }),
        book.ventures?.place === slot.id ? el('p', { class: 'hint small', text: t`有了它，账册里会多出一页「${shadowName(book)}」：来钱快，也招风。` }) : null,
        el('button', {
          type: 'button',
          class: 'sim-mini-btn primary',
          disabled: preview.funds < cost,
          text: t`花 ${moneyShown(book, cost)} ${money} 扩建解锁`,
          onclick: () => { selectedSlotId = ''; pushOp({ op: 'unlock_slot', slotId: slot.id }, 'qteGood') },
        }),
      ].filter(Boolean))
      return panel
    }

    const quick = collectSimBonuses(preview, book).growFlat
    const seedBase = getContext()?.chat?.id ?? 'sim'
    if (houseOn(book) && ['grow', 'craft'].includes(def.kind)) {
      panel.append(...orderPanel(houseTools, slot, def, preview, book, seedBase))
    } else if (houseOn(book) && def.kind === 'service') {
      panel.append(...menuPanel(houseTools, slot, def, preview, book, seedBase, estimateDailyRevenue(preview, book, { seedBase })))
    } else if (def.kind === 'forge') {
      panel.append(...forgePanel(houseTools, slot, preview, book, statLabel))
    } else if (def.kind === 'pen') {
      panel.append(...beastCards(houseTools, preview, book, { only: one => !beastDef(book, one.id).with }))
    } else if (def.kind === 'store') {
      panel.append(el('p', { class: 'hint small', text: t`菜放在这儿坏得慢。每升一级，多放一天。` }))
    } else if (slot.status === 'ready') {
      panel.append(el('button', {
        type: 'button',
        class: 'sim-mini-btn primary',
        text: t`✨ 立即收获【${slot.itemName}】（不耗行动点）`,
        onclick: () => pushOp({ op: 'harvest', slotId: slot.id }, 'item'),
      }))
    } else if (slot.status === 'idle' && def.kind === 'grow') {
      const crops = book.catalog.filter(i => i.kind !== 'product')
      panel.append(el('div', { class: 'sim-choice-grid' }, crops.map(item => el('button', {
        type: 'button',
        class: 'sim-choice-btn',
        disabled: preview.ap < 1 || preview.funds < costFor(preview, book, item),
        onclick: () => pushOp({ op: 'plant', slotId: slot.id, itemId: item.id }, 'item'),
      }, [
        goodOf(item.name),
        el('span', { class: 'sim-choice-name', text: item.name }),
        el('span', { class: 'sim-choice-meta', text: t`本金 ${moneyShown(book, costFor(preview, book, item))} · ${daysAt(slot, item, quick)} 天 · 售 ${moneyShown(book, item.price)}` }),
      ]))))
    } else if (slot.status === 'idle' && def.kind === 'craft') {
      const products = book.catalog.filter(i => i.kind === 'product' && (!i.lockedByRecipe || preview.unlockedRecipes.includes(i.id) || preview.unlockedRecipes.includes(i.name)))
      panel.append(el('div', { class: 'sim-choice-grid' }, products.map(prod => {
        const hasMat = !prod.from || preview.stock.some(s => (s.itemId === prod.from || s.name === prod.from) && s.count > 0)
        const fromName = prod.from ? (book.catalog.find(x => x.id === prod.from)?.name || prod.from) : ''
        return el('button', {
          type: 'button',
          class: 'sim-choice-btn',
          disabled: preview.ap < 1 || !hasMat || preview.funds < costFor(preview, book, prod),
          onclick: () => pushOp({ op: 'craft', slotId: slot.id, itemId: prod.id }, 'potion'),
        }, [
          goodOf(prod.name),
          el('span', { class: 'sim-choice-name', text: prod.name }),
          el('span', { class: 'sim-choice-meta', text: fromName ? t`需【${fromName}】+${moneyShown(book, costFor(preview, book, prod))}${money} · ${daysAt(slot, prod, quick)}天 → 售${moneyShown(book, prod.price)}` : t`工费 ${moneyShown(book, costFor(preview, book, prod))} · ${daysAt(slot, prod, quick)} 天` }),
        ])
      })))
    } else if (def.kind === 'service') {
      if (preview.stock.length) {
        panel.append(el('div', { class: 'sim-mini-label', text: t`从库房摆上展售（开张时按乘区高价售出）：` }))
        panel.append(el('div', { class: 'sim-chip-wrap' }, preview.stock.map(st => el('button', {
          type: 'button',
          class: 'sim-mini-btn',
          text: `${'★'.repeat(st.star)}${st.name} ×${st.count}`,
          onclick: () => pushOp({ op: 'stock_service', slotId: slot.id, itemId: st.itemId, star: st.star }, 'item'),
        }))))
      }
    }

    // What the place can become comes before the long list of who may work there.
    const level = slot.level || 1
    // 两条路: from level 3, one of two for good.
    if (level >= PATH_AT && !slot.path && PATHS[def.kind]) {
      panel.append(
        el('div', { class: 'sim-mini-label', text: t`往后走哪条路（选定就不改了）：` }),
        el('div', { class: 'sim-paths' }, PATHS[def.kind].map(path => el('button', { type: 'button', onclick: () => pushOp({ op: 'path', slotId: slot.id, path }, 'qteGood') }, [el('b', { text: PATH_WORDS(book)[path][0] }), el('small', { text: PATH_WORDS(book)[path][1] })]))),
      )
    }
    if (level < Math.min(MAX_SLOT, topOf(def))) {
      const upCost = upgradeCost(book, slot, preview.day)
      const takes = levelNeeds(def, level)
      const works = ['craft', 'grow'].includes(def.kind)
      // What the next level brings besides a little more of everything.
      const gets = houseOn(book) ? levelGiveText(levelGives(preview, book, slot)) || t`各样再好一些` : { 2: t`各样都好一些`, 3: def.kind === 'train' ? t`一天教三个人，能选一条路` : t`多站一个人，能选一条路`, 4: works ? t`早一天做好` : t`各样再好一些`, 5: [def.kind === 'train' ? '' : t`能站三个人`, works ? t`每回多出一份` : ''].filter(Boolean).join(t`，`) || t`各样再好一些` }[level + 1]
      panel.append(el('div', { class: 'sim-slot-upgrade-row' }, [
        el('button', { type: 'button', class: 'sim-mini-btn ghost', disabled: preview.funds < upCost || !hasAll(preview, takes), text: t`升到 ${level + 1} 级 · ${moneyShown(book, upCost)} ${money}`, onclick: () => pushOp({ op: 'upgrade_slot', slotId: slot.id }, 'qteGood') }),
        takes.length ? needRow({ el }, needsNow(preview, book, takes)) : null,
        el('span', { class: 'small muted', text: gets }),
      ].filter(Boolean)))
    }

    const crew = crewOf(preview, book)
    if (def.kind === 'train') {
      const cost = trainCost(eventMoneyBase(book, preview.day), book)
      const room = pupilsAt(slot, preview, book) - (slot.taught ?? 0)
      const apWord = book.words?.ap || t`行动点`
      panel.append(
        el('div', { class: 'sim-mini-label', text: t`让谁来练（${apWord} 1、${moneyShown(book, cost)} ${money}，经验 +${lessonAt(slot, book)}）：今天还能教 ${room} 人` }),
        el('div', { class: 'sim-chip-wrap' }, crew.map(person => el('button', {
          type: 'button',
          class: 'sim-mini-btn',
          disabled: room < 1 || preview.ap < 1 || preview.funds < cost || !canTrain(preview, book, person.name),
          text: t`${person.name} ${preview.staff?.[person.name]?.level ?? 1} 级`,
          onclick: () => pushOp({ op: 'train', slotId: slot.id, who: person.name }, 'qteGood'),
        }))),
      )
    } else if (crew.length && POST_STAT[def.kind]) {
      const stat = POST_STAT[def.kind]
      const best = [...crew].sort((a, b) => statOf(preview, book, b.name, stat) - statOf(preview, book, a.name, stat))
      if (def.kind === 'guard') {
        const score = postScore(preview, book, 'guard')
        panel.append(el('p', { class: 'hint small', text: score ? t`有人守着：找上门的麻烦少了 ${Math.round((1 - guardLeaves(score)) * 100)}%。` : t`派个身手好的守着，找上门的麻烦会少一些。` }))
      } else if (def.kind === 'intel') {
        panel.append(el('p', { class: 'hint small', text: t`派个人在这儿打探消息：能提前知道明天谁来；能力到 10 可预知事件，到 14 连应对办法也能先看到。` }))
        if (heard) panel.append(heard)
      }
      const seats = seatsOf(slot, def.kind)
      panel.append(el('div', { class: 'sim-mini-label', text: seats > 1 ? t`派谁来（能站 ${seats} 个人，现在 ${crewAt(slot).length} 个；看${statLabel(book, stat)}）：` : t`派谁来（不耗行动点，这里看${statLabel(book, stat)}）：` }))
      const mates = rapportAt(preview, book, slot)
      if (mates) {
        const names = mates.who.join(t`、`)
        const what = ['craft', 'grow'].includes(def.kind) ? t`好成色的机会` : t`进账`
        const days = daysTogether(preview, book, ...mates.who)
        panel.append(el('p', { class: 'hint small sim-mates' }, [
          el('b', { text: mates.level ? t`${names}：${rapportWord(mates.level)}` : names }),
          ` ${['guard', 'intel'].includes(def.kind) ? '' : mates.gain ? `${what} ${mates.gain > 0 ? '+' : '−'}${Math.abs(Math.round(mates.gain * 100))}%` : ''}`,
          mates.level < 2 ? ` ${mates.level < 0 ? t`再一起做 ${-days} 天就好了` : t`再一起做 ${RAPPORT_AT[mates.level] - days} 天更进一步`}` : '',
        ]))
      }
      // Those here, those free, those at work elsewhere (with where), those who cannot (with why); the best first in each.
      const standing = c => {
        const at = preview.slots.find(one => crewAt(one).includes(c.name))
        return at?.id === slot.id ? { rank: 0 } : !canWork(preview, book, c.name) ? { rank: 3, says: stateOf(c.name, preview) } : at ? { rank: 2, says: t`在${book.slots.find(one => one.id === at.id)?.name ?? ''}` } : { rank: 1 }
      }
      const staffBtns = best.map(c => ({ c, ...standing(c) })).sort((a, b) => a.rank - b.rank).map(({ c, rank, says }) => {
        const energy = preview.cast?.[c.name]?.energy ?? 3
        const active = rank === 0
        return el('button', {
          type: 'button',
          class: `sim-mini-btn sim-send${['', '', ' busy', ' unfit'][rank]}${active ? ' active' : ''}`,
          disabled: rank === 3,
          title: rank === 2 ? t`${says}，点一下就调过来` : '',
          onclick: () => pushOp({ op: 'assign', slotId: slot.id, who: c.name, ...(active ? { off: true } : {}) }, 'tap'),
        }, [faceOf(c.name, 'sim-dot'), el('span', {
          text: active ? t`${c.name}（点击撤下）` : `${c.name} ${statOf(preview, book, c.name, stat)}${c.specialty ? ` [${c.specialty}]` : ''}${rank === 3 ? '' : ` ⚡${energy}`}`,
        }), says ? el('small', { class: 'sim-send-at', text: says }) : null].filter(Boolean))
      })
      panel.append(el('div', { class: 'sim-chip-wrap' }, staffBtns))
    }

    return panel
  }

  /** How someone is today, in a few words. */
  function stateOf(name, preview) {
    const st = preview.cast?.[name] ?? { energy: 3 }
    const gone = goneFrom(preview, name)
    if (gone) return gone === 'run' ? t`押货在外` : t`被扣着`
    return outToday(preview, name) || preview.away?.[name] === 'out' ? t`跟你出门在外` : preview.away?.[name] ? t`受了伤，歇着` : st.rest > 0 ? t`歇 ${st.rest} 天` : t`精力 ${st.energy}/3`
  }
  /** What of the store can be given or served in person: a few, what they like first, where there are many kinds of it. */
  const handy = (stock, likes, book) => (houseOn(book) ? [...stock].filter(item => !item.stale && !isStuff(book, item.itemId)).sort((a, b) => Number(likes(b)) - Number(likes(a)) || b.star - a.star || a.price - b.price).filter((item, i, all) => all.findIndex(one => one.itemId === item.itemId) === i).slice(0, 4) : stock.slice(0, 4))
  // 送礼 is on their page alone (user 2026-12-18: 两处送同一种物品好感不匹配，送礼统一到角色详情页): here only the way there.
  const giftsFor = c => [el('button', {
    type: 'button',
    class: 'sim-mini-btn',
    title: givenToday(getContext().preview, c.name) ? t`今天已经送过 TA 东西了，一天一件` : t`到人物页挑一件送给 TA`,
    text: givenToday(getContext().preview, c.name) ? t`今天送过礼了` : t`送礼…`,
    onclick: () => showPerson(c.name),
  })]
  /** What can be done with one of the house besides a gift: a talk, a 心得, letting them go. */
  /** 切磋 (shared/sim/bouts.js) with someone the card's 敌人图鉴 knows; null for anyone else. */
  function sparButton(name, preview, book) {
    const bars = sparBars(preview, book, name)
    if (bars === 'foe') return null
    const why = { away: t`人不在店里`, done: t`今天切磋过了`, tired: t`TA 累了，或者在歇着`, sides: t`TA 那一家正跟店里闹着`, ap: t`${book.words?.ap || t`行动点`}不够` }[bars] ?? t`进战斗画面，点到为止，不留伤`
    return el('button', {
      type: 'button',
      class: 'sim-mini-btn fight',
      disabled: Boolean(bars),
      title: why,
      text: bars === 'done' ? t`切磋过了` : t`切磋（${book.words?.ap || t`行动点`} ${SPAR.ap}，好感 +${bondStep(preview, book, name, SPAR.bond)}）`,
      onclick: () => openBout({ op: 'bout', kind: 'spar', who: name }),
    })
  }

  /** 动手: who stands opposite and how it looks, then the fight itself (app.js boutFor). What it comes to is told in the turn after it. */
  function openBout(op) {
    playSfx('tap')
    const ctx = getContext()
    if (!ctx?.preview || ctx.generating) return toast(t`这一轮还在写，写完再动手`)
    const withCrew = crew => ({ ...op, ...(crew.length ? { crew: crew.map(one => one.name) } : {}) })
    const ask = crew => boutFor(withCrew(crew), { spot: boutSpot(withCrew(crew)), gate: boutGate(ctx.preview, ctx.book, op), crew })
    let bout = ask([])
    if (!bout || bout.error) return toast(bout?.error ?? t`现在打不了`)
    const { theme, look } = lookedAt(ctx.book)
    const own = op.kind === 'spar'
    const event = op.kind === 'hunt' ? bountyNow(ctx.preview, ctx.book, op.id)?.event : pendingEventOf(ctx.preview, ctx.book)
    const title = own ? t`和${op.who}切磋` : eventTitle(event)
    const spar = own || Boolean(event?.options[op.option]?.spar)
    const go = run => () => {
      dialog.close()
      // The page about someone it was asked from would stand over the fight.
      for (const page of document.querySelectorAll('dialog.sim-person[open]')) page.close()
      eventOpen = ''
      selectedSlotId = ''
      run()
    }
    // 带人去: who of the house comes along, beside those already travelling with the player.
    const able = spar ? [] : escorts(ctx.preview, ctx.book).filter(one => !bout.party.includes(one.name))
    const room = Math.max(0, crewMost(ctx.book) - bout.party.length)
    // Those of the 游戏菜单's party fight too (one tamed, one there from the start): shown, so a seat taken is seen taken.
    const going = spar ? [] : bout.party
    let chosen = []
    const panel = el('div', { class: 'sim-bout-foes' }, [bout.panel])
    const chance = el('p', { class: 'sim-bout-chance', text: bout.line })
    const team = el('div', { class: 'sim-bout-team' })
    const about = el('p', { class: 'hint small sim-bout-about' })
    const drawTeam = () => {
      team.replaceChildren(...going.map(name => el('button', { type: 'button', class: 'on fixed', disabled: true, title: t`在「游戏菜单 → 队伍」里，打起来跟着上；点「待命」就不上`, 'aria-label': t`${name}：已在队伍里，跟着上场` }, [faceOf(name, 'sim-bout-face'), el('b', { text: name }), el('small', { text: t`已在队伍里` })])), ...able.map(one => {
        const on = chosen.includes(one), fighter = fighterOf(one.name)
        return el('button', { type: 'button', class: on ? 'on' : '', 'aria-pressed': String(on), disabled: !on && chosen.length >= room, title: fighter?.trait ? t`特性「${fighter.trait.name}」：${fighter.trait.text}` : '', onclick: () => {
          chosen = on ? chosen.filter(other => other !== one) : [...chosen, one]
          playSfx('tap')
          const next = ask(chosen)
          if (!next || next.error) return
          bout = next
          panel.replaceChildren(bout.panel)
          chance.textContent = bout.line
          about.replaceChildren(...(fighter ? aboutFighter(one.name, fighter) : []))
          drawTeam()
        } }, [faceOf(one.name, 'sim-bout-face'), el('b', { text: one.name }), el('small', { text: fighter?.trait?.name ?? '' })])
      }))
    }
    drawTeam()
    // A picture of someone of the house found after the panel was drawn: drawn again with it.
    bout.ready?.then(() => {
      if (!dialog.open) return
      const next = ask(chosen)
      if (!next || next.error) return
      bout = next
      panel.replaceChildren(bout.panel)
    })
    const dialog = el('dialog', { class: `dialog sim-report-dialog sim-bout-dialog ${theme}`, 'data-look': look, 'aria-label': title }, [
      el('div', { class: 'sim-dialog-head' }, [el('h3', { text: title }), el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: ICON_CLOSE, onclick: () => dialog.close() })]),
      panel,
      ...((able.length && room) || going.length ? [el('p', { class: 'small sim-bout-with' }, [el('b', { text: t`带谁去` }), able.length && room ? t`最多再带 ${room} 人，各花 1 点精力；倒下的要歇一天` : t`队伍满了：在「游戏菜单 → 队伍」里让人待命，就能多带店里的人`]), team, about] : []),
      chance,
      el('p', { class: 'hint small', text: spar ? (bout.ahead ? t`点到为止：伤势和内力打完都还原，用掉的药不退。对方高你一筹，先让你一招。` : t`点到为止：伤势和内力打完都还原，用掉的药不退。`) : t`是真打：受的伤、用掉的东西都算数。赢了照选项的「成」算，输了或跑了照「败」算。` }),
      el('div', { class: 'row sim-report-foot' }, [
        el('button', { type: 'button', class: 'btn ghost', text: t`再想想`, onclick: () => dialog.close() }),
        own ? null : el('button', { type: 'button', class: 'btn', title: t`不进战斗画面，按掌柜的武艺掷骰`, text: t`掷骰了结`, onclick: go(() => bout.leave()) }),
        el('button', { type: 'button', class: 'btn primary', text: bout.resumes ? t`接着打` : t`动手`, onclick: go(() => bout.start()) }),
      ].filter(Boolean)),
    ])
    dialog.addEventListener('close', () => dialog.remove())
    document.body.append(dialog)
    dialog.showModal()
  }

  const aboutFighter = (name, fighter) => [
    fighter.trait ? el('span', {}, [el('b', { text: t`${name}·${fighter.trait.name}` }), ' ', fighter.trait.text]) : null,
    ...fighter.skills.filter(skill => skill.special).map(skill => el('span', {}, [el('b', { text: skill.name }), ' ', skill.text])),
  ].filter(Boolean)

  /** 悬赏: a notice on the wall, over the day's other requests. `up`: as bouts.js wallNow has it. */
  /**
   * A long card of the 委托 page (`section`, its head the first child) folded to its head and, where `keep` says, a row
   * of what can be done there; a tap on the head folds it and unfolds it.
   */
  function foldable(section, key, { head = section.firstElementChild, keep = null } = {}) {
    if (!head) return section
    const folded = () => foldedCards.has(key)
    const button = el('button', { type: 'button', class: 'sim-fold-btn', 'aria-expanded': String(!folded()), 'aria-label': folded() ? t`展开` : t`折起来`, title: folded() ? t`展开` : t`折起来` })
    head.classList.add('sim-fold-head')
    head.append(button)
    if (keep) keep.classList.add('sim-fold-keep')
    section.classList.toggle('sim-folded', folded())
    head.addEventListener('click', event => {
      if (event.target.closest('button') && event.target.closest('button') !== button) return
      if (folded()) foldedCards.delete(key)
      else foldedCards.add(key)
      keepFoldedCards(foldedCards)
      playSfx('tap')
      refresh()
    })
    return section
  }

  function renderNotice(up, preview, book) {
    const { event, bounty, left, sent, rest, probed } = up
    const named = wallOn(book) ? { id: bounty.id } : {}
    const ask = bounty.boss && bounty.weak && !probed ? probeCost(preview, book, eventMoneyBase(book, preview.day)) : -1
    const [send, own] = event.options
    const people = sendable(preview, book, send)
    if (!people.some(person => person.name === eventWho[event.id])) eventWho[event.id] = people[0]?.name ?? ''
    const who = eventWho[event.id]
    const tired = preview.ap < (own.cost?.ap ?? 0)
    const drawn = eventPicture(pictureFor, event)
    const select = el('select', { class: 'sim-event-select', 'aria-label': t`派谁去：`, onchange: e => { eventWho[event.id] = e.target.value; refresh() } }, people.map(person => el('option', { value: person.name, text: t`${person.name}（${statLabel(book, 'arms')} ${person.stat}）` })))
    select.value = who
    let head = null, acts = null
    const card = el('section', { class: `sim-wanted${drawn ? ' drawn' : ''}${bounty.boss ? ' boss' : ''}` }, [
      drawn ? el('div', { class: 'sim-wanted-pic', style: `--pic: url("${drawn.replace(/["\\]/g, '')}")` }, [el('img', { src: drawn, alt: '' })]) : null,
      head = el('div', { class: 'sim-wanted-head' }, [el('i', { class: 'sim-seal', text: bounty.boss ? t`头目` : t`悬赏` }), el('strong', { text: event.title }), el('small', { text: [bounty.rank ? t`${RANKS()[bounty.rank]}字` : '', bounty.from, bounty.boss ? t`打赢为止` : left > 1 ? t`还挂 ${left} 天` : t`今天最后一天`].filter(Boolean).join(' · ') })]),
      el('p', { text: event.text }),
      el('p', { class: 'small' }, [el('b', { text: t`对手：` }), foesText(own.fight) + foesLevel(preview, book, own.fight, { rank: bounty.rank ?? 0, boss: Boolean(bounty.boss) })]),
      el('p', { class: 'small' }, [el('b', { text: t`赏：` }), own.win.map(effect => effectHint(effect, book, event)).filter(Boolean).join(' ')]),
      probed ? el('p', { class: 'small sim-weak' }, [el('b', { text: t`底细：` }), bounty.weak]) : null,
      sent ? el('p', { class: 'small muted', text: t`已经派${sent}去了，发送后揭晓结果。` }) : rest ? el('p', { class: 'small muted', text: t`上一回没打过，歇 ${rest} 天再去。` }) : (acts = el('div', { class: 'sim-wanted-acts' }, [
        el('button', { type: 'button', class: 'sim-mini-btn primary fight', disabled: tired, title: tired ? t`${book.words?.ap || t`行动点`}不够` : '', text: t`亲自去`, onclick: () => openBout({ op: 'bout', kind: 'hunt', ...named }) }),
        ask >= 0 ? el('button', { type: 'button', class: 'sim-mini-btn', disabled: preview.funds < ask, title: t`问问他的底细，有什么怕的`, text: ask ? t`打探（${moneyShown(book, ask)} ${book.words?.money || t`金币`}）` : t`打探（暗格有人，不花钱）`, onclick: () => pushOp({ op: 'probe', id: bounty.id }, 'qteGood') }) : null,
        bounty.boss ? el('span', { class: 'small muted', text: t`头目得你亲自去，能带人` }) : who ? select : null,
        bounty.boss ? null : who ? el('button', { type: 'button', class: 'sim-mini-btn', disabled: tired, text: t`派去（成 ${chanceFor(preview, book, send, who)}%）`, onclick: () => pushOp({ op: 'hunt', who, ...named }, 'qteGood') }) : el('span', { class: 'small muted', text: t`没有能派的人（都累了或在歇着）` }),
      ].filter(Boolean))),
    ].filter(Boolean))
    return foldable(card, `wanted:${bounty.id ?? event.id}`, { head, keep: acts })
  }

  function deedsFor(c, preview, book, push) {
    const record = preview.staff?.[c.name]
    const gone = goneFrom(preview, c.name)
    return [
      el('button', {
        type: 'button',
        class: 'sim-mini-btn primary',
        disabled: preview.ap < 1 || Boolean(gone),
        title: t`回精力，涨好感`,
        text: t`聊几句（${book.words?.ap || t`行动点`} 1，好感 +${bondStep(preview, book, c.name, talkWorth(preview, c.name, book))}）`,
        onclick: () => push({ op: 'talk_cast', who: c.name }, 'qteGood'),
      }),
      sparButton(c.name, preview, book),
      preview.insight > 0 && record && record.level < levelCapOf(record, book) ? el('button', {
        type: 'button',
        class: 'sim-mini-btn',
        text: t`给一份心得（剩 ${preview.insight}）`,
        onclick: () => push({ op: 'study', who: c.name }, 'qteGood'),
      }) : null,
      record ? el('button', {
        type: 'button',
        class: 'sim-mini-btn ghost',
        disabled: Boolean(gone) || Boolean(shadowOf(preview).tonight?.crew.includes(c.name)),
        title: gone ? t`人不在店里` : shadowOf(preview).tonight?.crew.includes(c.name) ? t`今夜还有事要 TA 去` : '',
        text: t`让 TA 离开…`,
        onclick: () => askToLeave(c.name, preview, book, () => push({ op: 'dismiss', who: c.name }, 'tap')),
      }) : null,
    ].filter(Boolean)
  }

  /** Letting someone go is asked about first: who it is, and what comes of it. */
  function askToLeave(name, preview, book, go) {
    const { theme, look } = lookedAt(book)
    const bond = bondOf(preview, name) ?? 0
    const tier = bondTierOf(bond, book)
    const partner = book.cast?.some(member => member.name === name)
    const back = dismissTokens(preview, book, name)
    const keeps = Object.values(preview.gear?.worn?.[name] ?? {}).map(id => gearById(book, id)).filter(item => item && item.slot !== 'keep').map(item => `「${item.name}」`) // i18n-ignore: brackets
    const post = preview.slots.find(slot => crewAt(slot).includes(name))
    const dialog = el('dialog', { class: `dialog sim-report-dialog sim-leave ${theme}`, 'data-look': look, 'aria-label': t`让${name}离开` })
    const yes = el('button', { type: 'button', class: 'btn', text: t`让 TA 走`, onclick: () => { dialog.close(); go() } })
    dialog.append(
      el('div', { class: 'sim-leave-who' }, [faceOf(name, 'sim-guest-face'), el('div', {}, [el('h3', { text: t`让${name}离开？` }), el('p', { class: 'small muted', text: t`${tier.name || BOND_LABELS()[tier.tier]} · 好感 ${bond}` })])]),
      el('ul', { class: 'sim-leave-what' }, [
        t`好感 −${dismissBond(book)}`,
        partner ? t`等级和本事都留着，改天可以在「伙计」页把 TA 请回来。` : factionOf(book, name) ? t`TA 还会作为来客上门；想再请来做事，得重新招。` : t`TA 就此离店，等级和本事不留；再招到才会回来。`,
        post ? t`${book.slots.find(def => def.id === post.id)?.name ?? ''}空出一个位置。` : '',
        keeps.length ? t`${keeps.join('')}留在店里。` : '',
        back ? t`退回 ${back} 张${tokenWord(book)}。` : '',
        t`发送之前，在「本轮已安排」里还能撤回。`,
      ].filter(Boolean).map(text => el('li', { text }))),
      el('div', { class: 'row sim-report-foot' }, [yes, el('button', { type: 'button', class: 'btn primary', text: t`再想想`, onclick: () => dialog.close() })]),
    )
    dialog.addEventListener('close', () => dialog.remove())
    document.body.append(dialog)
    dialog.showModal()
    dialog.querySelector('.btn.primary').focus()
  }

  /** 人物页 over the board (sim-person.js); '' is the keeper. */
  function showPerson(name, view = 'day') {
    playSfx('tap')
    openPersonPage({
      el,
      icon: ICON_CLOSE,
      name,
      view,
      context: () => {
        const ctx = getContext()
        return ctx?.preview ? { book: ctx.book, preview: ctx.preview, base: ctx.base } : null
      },
      tools: {
        push: op => pushOp(op, ['raise', 'wear', 'learn'].includes(op.op) ? 'qteGood' : 'tap'),
        fighterOf, looked: lookedAt, beasts: (name, sim, card) => beastCards(houseTools, sim, card, { only: one => beastDef(card, one.id)?.with === name, title: false }), faceOf, goodOf, statLabel, postPicker, pictureFor, momentCg, playCg, endingsSeen, eventTitle,
        growth: talents,
        card: getContext()?.chat?.cardId ?? '',
        deeds: deedsFor,
        state: (who, preview, book) => {
          const post = preview.slots.find(slot => crewAt(slot).includes(who))
          return [post ? t`在${book.slots.find(def => def.id === post.id)?.name || ''}` : '', stateOf(who, preview)].filter(Boolean).join(' · ')
        },
        bondLabel: step => step.name || BOND_LABELS()[step.tier],
        // The page keeps to the board's own window.
        frame: () => (expanded ? root.getBoundingClientRect() : null),
        portrait: who => (who || keeperWho() ? portraitFor(who || keeperWho()) : Promise.resolve(null)),
        // No whole picture of them: their face, moving where there is one that does.
        face: named => { const who = named || keeperWho(); return who ? (livesOn() && pictureFor(`头像·${who}·动`)) || faceFor(who) : '' }, // i18n-ignore: a name of a card's pictures
        scene: () => sceneNow,
        standing: (preview, book) => standing(book, gradeOf(preview)),
        openCalendar: showAlmanac,
      },
    })
  }

  /** 铺子 and what the house has of 装备 (shared/sim/gear.js), at the top of the store's page. */
  function gearRows(preview, book, seedBase) {
    if (!book.gear?.length) return []
    const money = book.words?.money || t`金币`
    const base = eventMoneyBase(book, preview.day)
    const line = (item, more, button) => el('div', { class: `sim-thing grade-${item.grade}`, title: charmNote(item) }, [
      goodOf(item.plain ?? item.name),
      el('span', {}, [el('b', { text: item.name }), el('small', { text: [gradeWord(item), gearText(item, book, statLabel), more].filter(Boolean).join(' · ') })]),
      button,
    ])
    const own = preview.gear.own.map(id => asMade(preview, gearById(book, id))).filter(Boolean).sort((a, b) => b.grade - a.grade)
    return [
      el('div', { class: 'sim-mini-label sim-shelf', text: t`铺子里（${shelfLeft(preview.day)} 天后换一批）` }),
      ...shelfOf(preview, book, base, seedBase).map(({ item, price, sold }) => line(item, charmNote(item), el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: sold || preview.funds < price, text: sold ? t`有了` : `${moneyShown(book, price)} ${money}`, onclick: () => pushOp({ op: 'buy_gear', gear: item.id }, 'item') }))),
      own.length ? el('div', { class: 'sim-mini-label', text: t`店里的家伙和饰物（${own.length}）` }) : null,
      ...own.map(item => {
        const bearer = bearerOf(preview, item.id)
        return line(item, bearer === null ? t`闲着` : t`${bearer || t`掌柜`}带着`, el('button', { type: 'button', class: 'sim-mini-btn ghost', disabled: bearer !== null, title: bearer === null ? t`按四成收` : t`先取下来`, text: t`卖 ${moneyShown(book, gearResale(item, base))}`, onclick: () => pushOp({ op: 'sell_gear', gear: item.id }, 'item') }))
      }),
      el('div', { class: 'sim-mini-label', text: t`货` }),
    ].filter(Boolean)
  }

  /** One of the house on a page of their own: what they are like, how close, where they work, what to do with them. */
  function renderPerson(c, preview, book) {
    const partner = book.cast?.some(member => member.name === c.name)
    const record = preview.staff?.[c.name] ?? null
    const st = preview.cast?.[c.name] ?? { bond: c.initialBond ?? 10, energy: 3, inspired: false }
    const tier = bondTierOf(st.bond, book)
    const next = nextBondTier(st.bond, book)
    const post = preview.slots.find(slot => crewAt(slot).includes(c.name))
    const side = factionOf(book, c.name)?.name ?? ''
    const about = [c.role || c.specialty, side, post ? t`在${book.slots.find(def => def.id === post.id)?.name || ''}` : ''].filter(Boolean).join(' · ')
    const state = stateOf(c.name, preview)
    const mates = crewOf(preview, book).filter(one => one.name !== c.name).map(one => ({ name: one.name, level: rapportOf(preview, book, c.name, one.name) })).filter(one => one.level).sort((a, b) => b.level - a.level).slice(0, 5)
    return [
      el('div', { class: `sim-sheet star-${record?.star ?? 2}` }, [
        el('button', { type: 'button', class: 'sim-gate', title: t`打开人物页`, 'aria-label': t`打开${c.name}的人物页`, onclick: () => showPerson(c.name) }, [faceOf(c.name, 'sim-gate-face')]),
        el('div', { class: 'sim-sheet-who' }, [
          el('strong', { text: c.name }),
          el('div', { class: 'small muted' }, [
            record ? el('span', { class: 'sim-draw-stars', title: starWord(book, record.star), text: '★'.repeat(record.star) }) : null,
            record ? ` ${t`${record.level} 级`}${record.rank ? ` +${record.rank}` : ''} ` : null,
          ].filter(Boolean)),
          el('div', { class: 'small muted', text: about }),
          el('div', { class: `small${st.inspired ? ' sim-glad' : ' muted'}`, text: st.inspired ? t`${state} · 兴致正好` : state }),
        ]),
      ]),
      ...growthRows(c, record, preview, book),
      el('div', { class: 'sim-thread', role: 'img', 'aria-label': t`好感 ${st.bond}：${tier.name || BOND_LABELS()[tier.tier]}`, style: `--w:${Math.min(100, st.bond)}%` }, bondTiersOf(book).map(step => el('span', {
        class: st.bond >= step.at ? 'past' : '',
        style: `left:${step.at}%`,
        text: step.name || BOND_LABELS()[step.tier],
      }))),
      c.likes?.length || partner ? el('div', { class: 'sim-cast-buffs small' }, [
        c.likes?.length ? el('span', { class: 'muted', text: t`喜好：${c.likes.join(' / ')}` }) : null,
        ...(partner ? [
        tier.tier >= 2 ? el('span', { class: 'sim-buff-tag on', text: `Lv.2 ${effectText(c.tier2Effect, book)}` }) : null,
        tier.tier >= 3 ? el('span', { class: 'sim-buff-tag on', text: `Lv.3 ${effectText(c.tier3Effect, book)}` }) : null,
        next ? el('span', { class: 'sim-buff-tag next', text: t`下一阶 (${next.at}) 解锁新加成` }) : el('span', { class: 'sim-buff-tag on', text: t`已获信物【${c.tier5Relic?.name || ''}】` }),
        ] : []),
      ].filter(Boolean)) : null,
      mates.length ? el('p', { class: 'small sim-mates', text: mates.map(one => t`${one.name}：${rapportWord(one.level)}`).join(' · ') }) : null,
      el('div', { class: 'sim-chip-wrap' }, [
        postPicker(c, preview, book),
        ...deedsFor(c, preview, book, pushOp),
        ...giftsFor(c),
      ].filter(Boolean)),
    ].filter(Boolean)
  }

  /** The keeper's own sheet, as one of the house has: their level, the four stats, what is still to be picked. */
  function renderKeeper(preview, book) {
    const keeper = keeperOf(preview)
    const top = keeper.level >= KEEPER_TOP
    return [
      el('div', { class: 'sim-sheet star-2' }, [
        el('button', { type: 'button', class: 'sim-gate', title: t`打开人物页`, 'aria-label': t`打开掌柜的人物页`, onclick: () => showPerson('') }, [keeperFace('sim-gate-face')]),
        el('div', { class: 'sim-sheet-who' }, [
          el('strong', { text: t`掌柜` }),
          el('div', { class: 'small muted', text: t`${keeper.level} 级` }),
          el('div', { class: 'small muted', text: standing(book, gradeOf(preview)) }),
        ]),
      ]),
      el('div', { class: 'sim-stats' }, SIM_STATS.map(id => el('div', { class: 'sim-stat' }, [el('span', { text: statLabel(book, id) }), el('i', { style: `--w:${Math.min(100, statOf(preview, book, '', id) / MOST_STAT * 100)}%` }), el('b', { text: String(statOf(preview, book, '', id)) })]))),
      keeper.points || artsOpen(preview) ? el('button', { type: 'button', class: 'sim-mini-btn primary', text: keeper.points ? t`还有 ${keeper.points} 点本事没加` : t`能挑一样掌柜的本事`, onclick: () => showPerson('') }) : null,
      book.keepers?.length && !keeperLook(preview, book) ? el('button', { type: 'button', class: 'sim-mini-btn', text: t`挑掌柜的样子`, onclick: () => showPerson('') }) : null,
      el('div', { class: 'sim-exp-row small muted' }, [
        el('span', { text: t`${keeper.level} 级 / 上限 ${KEEPER_TOP}` }),
        el('span', { class: 'sim-bond-bar sim-exp-bar' }, [el('i', { style: `width:${top ? 100 : Math.round((keeper.exp / keeperNeeds(keeper.level, book)) * 100)}%` })]),
        el('span', { text: top ? t`已到顶` : `${keeper.exp}/${keeperNeeds(keeper.level, book)}` }),
      ]),
    ].filter(Boolean)
  }

  /** 账册: its tabs, the page that is open, and the odd things at its foot. → the nodes of the stage's ledger. */
  function renderLedger(preview, book, view, bag, latestReport, heard) {
    const money = book.words?.money || t`金币`
    const bonuses = collectSimBonuses(preview, book)
    const crew = crewOf(preview, book)
    // What there is to sell; 材料 and odds beside it, said apart, never taken for goods lying about.
    const stocked = countGoods(preview.stock), stuff = preview.stock.reduce((sum, item) => sum + item.count, 0) - stocked
    const relicWord = book.words?.relic || t`镇店招牌`
    const mystery = mysteryOf(preview, book)
    // [id, what its tab says, the page's heading, how many]
    const tabs = [
      ...(book.features?.counter || book.features?.orders || book.bounties?.length || feastsOn(book) ? [['counter', book.features?.counter ? t`柜台` : t`委托`, book.features?.counter ? t`柜台与委托` : t`墙上的委托`, (preview.visitors ?? []).filter(v => !v.done).length + (preview.orders ?? []).length + wallNow(preview, book).filter(up => !up.sent && !up.rest).length + dishesWaiting(preview, book)]] : []),
      ...(book.factions?.length || book.vips?.length ? [['guests', t`来客`, t`今天上门的`, (preview.guests ?? []).filter(guest => !guest.served && !guest.chatted).length + (vipNow(preview, book, getContext()?.chat?.id ?? 'sim') ? 1 : 0)]] : []),
      ['cast', t`伙计`, '', 0],
      // 活物 on a page of their own, once there is one to show: they are no people of the house.
      ...(beastsHere(preview, book) ? [['beasts', beastWord(book), beastWord(book), beastsWaiting(preview, book)]] : []),
      ...(book.recruits?.length ? [['recruit', t`招募`, tokenWord(book), preview.tokens ?? 0]] : []),
      ...(shadowOpen(preview, book) ? [['shadow', shadowName(book), shadowName(book), shadowOf(preview).held.length]] : []),
      ...(mystery ? [['clues', t`线索`, '', mysteryState(preview, mystery).left]] : []),
      ['stock', t`库房`, stuff ? t`库房：能卖的 ${stocked} 件，材料和杂物 ${stuff} 件` : t`库房 (${stocked})`, houseOn(book) ? running ?? stocked : 0],
      ['relics', t`招牌`, relicWord, aimsWaiting(preview, book)],
    ]
    if (activeTab === 'guests' && !book.factions?.length && !book.vips?.length) activeTab = 'cast'
    if (activeTab === 'recruit' && !book.recruits?.length) activeTab = 'cast'
    if (activeTab === 'shadow' && !shadowOpen(preview, book)) activeTab = 'cast'
    if (activeTab === 'clues' && !mystery) activeTab = 'cast'
    if (activeTab === 'beasts' && !beastsHere(preview, book)) activeTab = 'cast'
    if (activeTab === 'counter' && !book.features?.counter && !book.features?.orders && !book.bounties?.length && !feastsOn(book)) activeTab = 'cast'

    const nav = el('div', { class: 'sim-tabs', role: 'tablist', 'aria-label': t`账册` }, tabs.map(([id, label, title, count]) => el('button', {
      type: 'button',
      role: 'tab',
      class: 'sim-tab',
      'data-tab': id,
      'aria-selected': String(ledgerOpen && activeTab === id),
      title: title || label,
      onclick: () => {
        // The tab that is open closes the book.
        ledgerChosen = !(ledgerOpen && activeTab === id)
        activeTab = id
        selectedSlotId = ''
        billOpen = queueOpen = deedsOpen = false
        playSfx('tap')
        refresh()
      },
    }, [el('span', { text: label }), count ? el('i', { text: String(count) }) : null].filter(Boolean))))

    const fold = el('button', { type: 'button', class: 'sim-ledger-fold', 'aria-label': t`收起账册`, onclick: () => { ledgerChosen = false; playSfx('tap'); refresh() } }, [el('i', { 'aria-hidden': 'true' })])
    const body = el('div', { class: `sim-side-body${activeTab === 'shadow' ? ' sim-shadow' : ''}`, role: 'tabpanel' })
    const heading = tabs.find(([id]) => id === activeTab)?.[2]
    if (heading) body.append(el('h3', { text: heading }))

    if (activeTab === 'clues') {
      body.append(...cluesPage({
        el, book, sim: preview, pick: cluePick, said: clueSaid,
        onPick: flag => {
          cluePick = cluePick.includes(flag) ? cluePick.filter(one => one !== flag) : [...cluePick, flag].slice(-2)
          clueSaid = ''
          playSfx('tap')
          refresh()
        },
        onLink: (a, b) => {
          const link = linkFor(preview, book, a, b)
          clueSaid = link ? t`对上了：${link.name}` : t`这两条对不上。也许还有别的没找着。`
          cluePick = []
          if (link) pushOp({ op: 'link', a, b }, 'qteGood')
          else { playSfx('qteFail'); refresh() }
        },
      }))
    }
    if (activeTab === 'counter') {
      const freeLeft = Math.max(0, bonuses.appraiseFree - (preview.appraisedToday || 0))
      const gains = effects => effects.map(effect => effectHint(effect, book, null)).filter(Boolean).join(t`、`)
      const table = feastCard(houseTools, preview, book, gains)
      if (table) body.append(foldable(table, `feast:${table.querySelector('strong')?.textContent ?? ''}`))
      body.append(...wallNow(preview, book).map(up => renderNotice(up, preview, book)))
      if (book.features?.counter && preview.visitors?.length) {
        body.append(el('div', { class: 'sim-mini-label', text: freeLeft > 0 ? t`今日登门来客（可免费鉴定 ${freeLeft} 次）` : t`今日登门来客` }))
        for (const v of preview.visitors) {
          if (v.done) {
            body.append(el('div', { class: 'sim-card-row muted', text: t`已接待 ${visitorName(v)}（${v.itemName}）` }))
            continue
          }
          body.append(el('div', { class: 'sim-visitor-card' }, [
            el('div', { class: 'sim-visitor-head' }, [
              goodOf(v.itemName),
              el('strong', { text: `${visitorName(v)} · ${v.itemName}` }),
              el('span', { class: 'sim-price-tag', text: t`要价 ${moneyShown(book, v.askPrice)} ${money}` }),
            ]),
            el('div', { class: 'sim-visitor-trait' }, [
              v.appraised
                ? el('span', { class: `sim-trait-pill ${v.traitMult >= 1.5 ? 'good' : v.traitMult < 1 ? 'bad' : ''}`, text: t`鉴定结果：${traitName(v)}（估值 ×${v.traitMult}）` })
                : el('button', {
                    type: 'button',
                    class: 'sim-mini-btn',
                    disabled: freeLeft <= 0 && preview.ap < 1,
                    text: freeLeft > 0 ? t`🔍 免费鉴定暗词条` : t`🔍 鉴定暗词条 (1 ${book.words?.ap || t`行动点`})`,
                    onclick: () => pushOp({ op: 'appraise', visitorId: v.id }, 'tap'),
                  }),
            ]),
            el('div', { class: 'sim-chip-wrap' }, [
              el('button', {
                type: 'button',
                class: 'sim-mini-btn',
                disabled: preview.funds < Math.round(v.askPrice * 0.72),
                text: t`压价收`,
                onclick: () => pushOp({ op: 'haggle', visitorId: v.id, stance: 'low' }, 'item'),
              }),
              el('button', {
                type: 'button',
                class: 'sim-mini-btn primary',
                disabled: preview.funds < v.askPrice,
                text: t`公道收 (${moneyShown(book, v.askPrice)})`,
                onclick: () => pushOp({ op: 'haggle', visitorId: v.id, stance: 'fair' }, 'item'),
              }),
              el('button', {
                type: 'button',
                class: 'sim-mini-btn',
                disabled: preview.funds < Math.round(v.askPrice * 1.25),
                text: v.isCast ? t`慷慨收 (+好感)` : t`慷慨收 (+口碑)`,
                onclick: () => pushOp({ op: 'haggle', visitorId: v.id, stance: 'generous' }, 'qteGood'),
              }),
              el('button', {
                type: 'button',
                class: 'sim-mini-btn ghost',
                text: t`婉拒`,
                onclick: () => pushOp({ op: 'haggle', visitorId: v.id, stance: 'pass' }, 'tap'),
              }),
            ]),
          ]))
        }
      }
      if (book.features?.orders && preview.orders?.length) {
        body.append(el('div', { class: 'sim-mini-label', text: t`限时求购委托` }))
        for (const ord of preview.orders) {
          if (ord.done) continue
          const stockOf = preview.stock.reduce((sum, s) => ((s.itemId === ord.itemId || s.name === ord.itemName) && !s.stale ? sum + s.count : sum), 0)
          const hasStock = stockOf >= (ord.count ?? 1)
          body.append(el('div', { class: 'sim-visitor-card' }, [
            el('div', { class: 'sim-visitor-head' }, [
              goodOf(ord.itemName),
              el('strong', { text: ord.count ? t`${patronName(ord)}：要「${ord.itemName}」${ord.count} 份` : t`${patronName(ord)}：求购「${ord.itemName}」` }),
              el('span', { class: 'sim-price-tag good', text: t`赏金 ${moneyShown(book, Math.round(ord.reward * Math.max(0.5, 1 + givesSum(preview, book, 'reward'))))} ${money}` }),
            ]),
            el('div', { class: 'sim-visitor-foot' }, [
              el('span', { class: 'small muted', text: ord.isCast ? t`剩余 ${ord.daysLeft} 天 · 交付提升好感` : t`剩余 ${ord.daysLeft} 天` }),
              el('button', {
                type: 'button',
                class: 'sim-mini-btn primary',
                disabled: !hasStock,
                text: hasStock ? t`交付领赏` : ord.count ? t`有 ${stockOf}/${ord.count}` : t`库房暂无`,
                onclick: () => pushOp({ op: 'fulfill_order', orderId: ord.id }, 'qtePerfect'),
              }),
            ]),
          ]))
        }
      }
      if (!body.childNodes.length) {
        body.append(el('p', { class: 'hint small', text: t`今日柜台与委托已全部处理完毕。` }))
      }
    } else if (activeTab === 'beasts') {
      body.append(...beastCards(houseTools, preview, book))
    } else if (activeTab === 'cast') {
      if (pendingEventOf(preview, book)?.builtin !== 'heart' && availableHearts(preview, book).length) {
        body.append(el('button', { type: 'button', class: 'sim-mini-btn primary sim-heart-open', text: t`表明心意`, onclick: () => openHearts() }))
      }
      if (!crew.length) {
        body.append(el('p', { class: 'hint small', text: book.recruits?.length ? t`店里还没有人手，去「招募」页看看。` : t`当前角色卡尚未识别到搭档角色，可在「角色名册」中添加角色后自动同步到这里。` }))
      }
      const mine = openPerson === KEEPER || !crew.length
      const person = mine ? null : crew.find(c => c.name === openPerson) ?? crew[0]
      body.append(...(mine ? renderKeeper(preview, book) : renderPerson(person, preview, book)))
      // A face in the row turns the sheet to them; the large one on it opens their page.
      const turnTo = name => {
        openPerson = name
        playSfx('tap')
        const sheet = root.querySelector('.sim-side-body')
        if (sheet) sheet.scrollTop = 0
        refresh()
      }
      {
        body.append(el('div', { class: 'sim-crew' }, ['', ...crew].map(c => {
          if (!c) return el('button', { type: 'button', class: `${mine ? 'on' : ''}${keeperOf(preview).points || artsOpen(preview) ? ' waiting' : ''}`, 'aria-pressed': String(mine), title: keeperOf(preview).points || artsOpen(preview) ? t`有本事点没分` : '', onclick: () => turnTo(KEEPER) }, [keeperFace('sim-crew-face'), el('span', { text: t`掌柜` })])
          const st = preview.cast?.[c.name]
          const idle = Boolean(preview.away?.[c.name]) || Boolean(goneFrom(preview, c.name)) || (st?.rest ?? 0) > 0 || (st?.energy ?? 3) < 1
          return el('button', {
            type: 'button',
            class: `${c === person ? 'on' : ''}${idle ? ' tired' : ''}`,
            'aria-pressed': String(c === person),
            onclick: () => turnTo(c.name),
          }, [faceOf(c.name, 'sim-crew-face'), el('span', { text: c.name }), canLearn(preview.staff?.[c.name]) || preview.staff?.[c.name]?.points ? el('i', { title: canLearn(preview.staff?.[c.name]) ? t`可学本事` : t`有本事点没加` }) : null].filter(Boolean))
        }).concat(Array.from({ length: book.beds ? Math.min(6, bedsLeft(preview, book)) : 0 }, () => el('span', { class: 'sim-bed', title: t`空床` }, [el('i', { 'aria-hidden': 'true' }), el('span', { text: t`空床` })])))))
      }
      if (book.beds) {
        const slot = preview.slots.find(one => one.id === book.beds)
        const room = book.slots.find(one => one.id === book.beds)?.name ?? ''
        const more = slot && (slot.level || 1) < MAX_SLOT ? t`${room}升到 ${(slot.level || 1) + 1} 级能住 ${BEDS[slot.level || 1] + (slot.path === 'busy' ? 4 : 0)} 人` : ''
        body.append(el('p', { class: 'small muted', text: [t`住了 ${Object.keys(preview.staff ?? {}).length}/${bedsOf(preview, book)} 人`, more, preview.waiting?.length ? t`等床位的：${preview.waiting.map(one => one.name).join(t`、`)}` : ''].filter(Boolean).join(' · ') }))
      }
      // Those of the card's own partners who were let go: they can be asked back.
      for (const [name, one] of Object.entries(preview.left ?? {})) {
        const today = one.day === preview.day
        body.append(el('div', { class: 'sim-away' }, [faceOf(name, 'sim-guest-face'), el('span', {}, [el('b', { text: name }), el('small', { text: t`离开了店里 · 好感 ${bondOf(preview, name) ?? 0}` })]), el('button', {
          type: 'button', class: 'sim-mini-btn', disabled: today || preview.ap < 1 || !bedsLeft(preview, book),
          text: today ? t`今天刚走` : !bedsLeft(preview, book) ? t`没有空床` : t`请 TA 回来（${book.words?.ap || t`行动点`} 1）`, onclick: () => pushOp({ op: 'recall', who: name }, 'qteGood'),
        })]))
      }
      // 收服进店: those of the party, and the boarded out, who could work here too.
      const folk = housable(preview, book, view)
      if (folk.length) {
        body.append(
          el('div', { class: 'sim-mini-label', text: t`队伍里的人，也能在店里做事` }),
          el('div', { class: 'sim-chip-wrap' }, folk.map(name => el('button', {
            type: 'button',
            class: 'sim-mini-btn',
            text: t`留下 ${name}`,
            onclick: () => pushOp({ op: 'house', who: name }, 'qteGood'),
          }))),
          el('div', { class: 'small muted', text: t`人还在队伍里。出战或受伤的日子不在岗，在「游戏菜单 → 队伍」里换成待命就能上工。` }),
        )
      }
    } else if (activeTab === 'recruit') {
      renderRecruitTab(body, preview, book)
    } else if (activeTab === 'shadow') {
      body.append(...shadowPage({
        el, book, preview, moneyBase: eventMoneyBase(book, preview.day), seedBase: getContext()?.chat?.id ?? 'sim',
        tools: { push: pushOp, faceOf, goodOf, pictureFor, statLabel, picked, redraw: refresh },
      }))
    } else if (activeTab === 'stock') {
      const shop = gearRows(preview, book, getContext()?.chat?.id ?? 'sim')
      if (houseOn(book)) {
        body.append(...storeRows(houseTools, preview, book, {
          view, opened: storeOpen, toggle: key => { storeOpen = key; playSfx('tap'); refresh() },
          fan: one => crew.find(c => one.tags.some(tag => (c.likes ?? []).includes(tag)))?.name ?? '',
        }), ...shop)
      } else body.append(...shop)
      if (!preview.stock.length) {
        body.append(el('p', { class: 'hint small', text: t`库房还是空的。先去左侧生产/采集，或到柜台进货吧。` }))
      } else if (!houseOn(book)) {
        const freeService = preview.slots.find(s => s.unlocked && book.slots.find(x => x.id === s.id)?.kind === 'service' && !s.showcase)
          ?? preview.slots.find(s => s.unlocked && book.slots.find(x => x.id === s.id)?.kind === 'service')
        const idleCraft = preview.slots.find(s => s.unlocked && s.status === 'idle' && book.slots.find(x => x.id === s.id)?.kind === 'craft')

        body.append(el('div', { class: 'sim-stock-list' }, preview.stock.map(st => {
          const recipe = idleCraft
            ? book.catalog.find(i => i.kind === 'product' && (i.from === st.itemId || i.from === st.name) && (!i.lockedByRecipe || preview.unlockedRecipes.includes(i.id) || preview.unlockedRecipes.includes(i.name)))
            : null
          const fan = crew.find(c => (st.tags ?? []).some(tag => (c.likes ?? []).includes(tag))) ?? crew[0] ?? null
          const quickCash = Math.max(5, Math.round(st.price * qualityOf(st.star, book).mult * (st.traitMult || 1) * masterWorth(preview, st.itemId, book) * 0.85))

          return el('div', { class: 'sim-visitor-card' }, [
            el('div', { class: 'sim-visitor-head' }, [
              goodOf(st.name),
              el('strong', { text: `${st.name} ×${st.count} ${'★'.repeat(st.star)}` }),
              el('span', { class: 'small muted', text: t`估值 ${moneyShown(book, st.price * qualityOf(st.star, book).mult * (st.traitMult || 1) * masterWorth(preview, st.itemId, book))} ${money} · ${(st.tags ?? []).join('/')}` }),
            ]),
            el('div', { class: 'sim-chip-wrap' }, [
              freeService ? el('button', {
                type: 'button',
                class: 'sim-mini-btn primary',
                text: t`摆上展售`,
                onclick: () => pushOp({ op: 'stock_service', slotId: freeService.id, itemId: st.itemId, star: st.star }, 'item'),
              }) : null,
              recipe && idleCraft ? el('button', {
                type: 'button',
                class: 'sim-mini-btn',
                disabled: preview.ap < 1 || preview.funds < costFor(preview, book, recipe),
                text: t`加工→${recipe.name}`,
                onclick: () => pushOp({ op: 'craft', slotId: idleCraft.id, itemId: recipe.id }, 'potion'),
              }) : null,
              fan ? el('button', {
                type: 'button',
                class: 'sim-mini-btn good',
                disabled: givenToday(preview, fan.name),
                title: givenToday(preview, fan.name) ? t`今天已经送过 TA 东西了，一天一件` : '',
                text: t`赠予${fan.name}`,
                onclick: () => pushOp({ op: 'gift', who: fan.name, itemId: st.itemId, star: st.star }, 'qteGood'),
              }) : null,
              view && baggable(book, st.itemId, st) ? el('button', {
                type: 'button',
                class: 'sim-mini-btn',
                title: t`放进游戏菜单的背包，战斗里能用`,
                text: t`带在身上`,
                onclick: () => pushOp({ op: 'to_bag', itemId: st.itemId, star: st.star }, 'item'),
              }) : null,
              el('button', {
                type: 'button',
                class: 'sim-mini-btn ghost',
                title: t`按 85% 价格立即变现周转，不耗行动点`,
                text: t`直售 (+${moneyShown(book, quickCash)})`,
                onclick: () => pushOp({ op: 'sell_stock', itemId: st.itemId, star: st.star }, 'item'),
              }),
            ].filter(Boolean)),
          ])
        })))
      }
      // 背包互通: what the player carries, to put in the store.
      const carried = view ? Object.entries(bag) : []
      if (carried.length) {
        body.append(
          el('div', { class: 'sim-mini-label', text: t`随身背包，点一下放进库房` }),
          el('div', { class: 'sim-chip-wrap' }, carried.map(([name, count]) => el('button', {
            type: 'button',
            class: 'sim-mini-btn',
            text: `${name} ×${count}`,
            onclick: () => pushOp({ op: 'from_bag', name }, 'item'),
          }))),
        )
      }
    } else if (activeTab === 'guests') {
      const apWord = book.words?.ap || t`行动点`
      const nameless = vipCard(houseTools, preview, book, getContext()?.chat?.id ?? 'sim', effects => effects.map(effect => effectDone(effect, book)).filter(Boolean).join(t`、`))
      if (nameless) body.append(nameless)
      if (!preview.guests?.length) body.append(el('div', { class: 'small muted', text: t`今天没有熟客上门。和各方处得好，他们的人才会来。` }))
      for (const guest of preview.guests ?? []) {
        const faction = factionById(book, guest.faction)
        const bond = bondOf(preview, guest.name) ?? 0
        const tier = bondTierOf(bond, book)
        const capped = bond >= bondCapOf(preview, book, guest.name)
        // Where goods are sold by the guest, what no guest ever asks for (粮) is not set before one either.
        const asked = tags => !houseOn(book) || kindsOpen(preview, book).some(kind => [...kind.wants, kind.also?.tag].some(tag => (tags ?? []).includes(tag)))
        // What is not known of them yet is not given away by the order of the dishes.
        const likes = tags => (!tastesOn(book) ? (tags ?? []).some(tag => (faction?.likes ?? []).includes(tag)) : knowsTaste(preview, book, guest.name, 'likes') && goesDown(book, guest.name, tags) === 'liked')
        const shuns = tags => tastesOn(book) && knowsTaste(preview, book, guest.name, 'shuns') && goesDown(book, guest.name, tags) === 'shunned'
        const dishes = guest.served ? [] : handy(preview.stock, item => likes(item.tags), book).filter(item => !shuns(item.tags) && asked(item.tags))
        body.append(el('div', { class: 'sim-cast-card' }, [
          el('div', { class: 'sim-cast-head' }, [
            el('button', { type: 'button', class: 'sim-face-btn', title: t`打开人物页`, 'aria-label': t`打开${guest.name}的人物页`, onclick: () => showPerson(guest.name) }, [faceOf(guest.name, 'sim-guest-face')]),
            el('div', { class: 'sim-cast-info' }, [
              el('div', { class: 'sim-cast-title' }, [
                el('strong', { text: guest.name }),
                faction ? el('span', { class: 'small muted', text: `${faction.name} · ${tierNames(book)[repTierOf(repOf(preview, book, faction.id), book).rank]}` }) : null,
                el('span', { class: 'sim-bond-badge', text: `♥ ${tier.name || BOND_LABELS()[tier.tier]} ${bond}` }),
              ].filter(Boolean)),
              tastesOn(book) ? el('div', { class: 'small muted', text: tasteLine(preview, book, guest.name) }) : faction?.likes?.length ? el('div', { class: 'small muted', text: t`爱吃：${faction.likes.join(' / ')}` }) : null,
              capped && bond < 100 ? el('div', { class: 'small muted', text: t`${faction?.name || ''}和店里不对付，好感涨不上去` }) : null,
            ].filter(Boolean)),
          ]),
          el('div', { class: 'sim-chip-wrap' }, [
            ...dishes.map(item => {
              const liked = item.itemId === preview.signature || likes(item.tags)
              return el('button', {
                type: 'button',
                class: `sim-mini-btn${liked ? ' good' : ''}`,
                text: t`上 ${'★'.repeat(item.star)}${item.name}${liked ? ' ♥' : ''} ${dishBond(preview, book, guest.name, item, liked)}`,
                onclick: () => pushOp({ op: 'serve', who: guest.name, itemId: item.itemId, star: item.star }, 'qteGood'),
              })
            }),
            guest.served ? el('span', { class: 'small muted', text: t`已上过菜` }) : !preview.stock.length ? el('span', { class: 'small muted', text: t`库房里没东西可上` }) : null,
            el('button', {
              type: 'button',
              class: 'sim-mini-btn',
              disabled: guest.chatted || preview.ap < 1,
              text: guest.chatted ? t`已说过话` : t`坐下说说话（${apWord} 1，好感 +${bondStep(preview, book, guest.name, guestWarmth(preview, book, 'chat'))}）`,
              onclick: () => pushOp({ op: 'chat', who: guest.name }, 'tap'),
            }),
            sparButton(guest.name, preview, book),
          ].filter(Boolean)),
        ]))
      }
      if (heard) body.append(el('div', { class: 'sim-mini-label', text: t`听来的` }), heard)
      body.append(el('div', { class: 'sim-mini-label', text: t`各方对店里的态度` }))
      for (const faction of book.factions ?? []) {
        const rep = repOf(preview, book, faction.id)
        const opened = openSide === faction.id
        const bottom = repTierOf(rep, book).rank === 0
        body.append(el('button', { type: 'button', class: 'sim-rep-row', 'aria-expanded': String(opened), onclick: () => { openSide = opened ? '' : faction.id; playSfx('tap'); refresh() } }, [
          el('span', { class: 'sim-rep-name', text: faction.name }),
          el('span', { class: 'sim-rep-bar' }, [el('i', { class: rep < 0 ? 'down' : '', style: `left:${rep < 0 ? 50 + rep / 2 : 50}%;width:${Math.abs(rep) / 2}%` })]),
          el('span', { class: 'small muted', text: `${tierNames(book)[repTierOf(rep, book).rank]} ${rep}` }),
        ]))
        if (!opened) continue
        // What they do for the house, and what they would: the line that is on now stands out.
        const stand = standOf(preview, book, faction.id)
        const tiers = tierNames(book)
        const neutral = neutralRank(book)
        const lines = [['friend', tiers[neutral + 1]], ['sworn', tiers[neutral + 2]], ['hostile', tiers[neutral - 1]]]
          .map(([key, tier]) => ({ key, tier, text: giveText(giveOf(faction, key), book) })).filter(line => line.text && line.tier)
        const named = ids => ids.map(id => book.factions.find(side => side.id === id)?.name).filter(Boolean).join(t`、`)
        const cost = amendsCost(book, preview.day)
        body.append(el('div', { class: 'sim-side' }, [
          faction.note ? el('p', { class: 'small', text: faction.note }) : null,
          ...lines.map(line => el('p', { class: `small${stand === line.key || (stand === 'sworn' && line.key === 'friend') ? ' on' : ''}${line.key === 'hostile' ? ' foe' : ''}` }, [el('b', { text: line.tier }), ` ${line.text}`])),
          faction.feud ? el('p', { class: `small foe${bottom ? ' on' : ''}` }, [el('b', { text: tiers[0] }), ` ${t`会派人上门寻仇`}`]) : null,
          faction.allies.length || faction.rivals.length ? el('p', { class: 'small muted', text: [faction.allies.length ? t`盟友：${named(faction.allies)}` : '', faction.rivals.length ? t`对头：${named(faction.rivals)}` : ''].filter(Boolean).join(' · ') }) : null,
          faction.members.length ? el('p', { class: 'small muted', text: t`他们的人：${faction.members.join(t`、`)}` }) : null,
          stand === 'hostile' && !bottom ? el('button', {
            type: 'button', class: 'sim-mini-btn primary', disabled: !canAmend(preview, book, faction.id) || preview.ap < 1 || preview.funds < cost,
            text: preview.amends?.[faction.id] && !canAmend(preview, book, faction.id) ? t`过几天才好再去` : t`备礼赔罪（${book.words?.ap || t`行动点`} 1、${moneyShown(book, cost)} ${money}，态度 +${AMENDS.rep}）`,
            onclick: () => pushOp({ op: 'amends', who: faction.id }, 'qteGood'),
          }) : null,
        ].filter(Boolean)))
      }
    } else if (activeTab === 'relics') {
      // 品级: the house's own standing first, with what the next step asks.
      const grade = gradeOf(preview)
      const next = nextGrade(preview, book)
      const own = typeof book.grades?.[0] === 'object' ? gradeLines(preview, book) : null
      const steps = own || book.grades?.length ? book.grades.length : MAX_GRADE + 1
      body.append(el('section', { class: 'sim-grade' }, [
        el('div', { class: 'sim-grade-head' }, [
          el('strong', { class: 'sim-plaque', text: standing(book, grade) }),
          el('span', { class: 'sim-grade-studs', role: 'img', 'aria-label': t`店的品级 ${grade + 1}/${steps}` }, Array.from({ length: steps }, (_, i) => el('i', { class: i <= grade ? 'on' : '' }))),
        ]),
        next ? el('p', { class: 'small', text: t`再升一品是「${standing(book, next.grade)}」：${own ? own.gives : GRADE_GAINS(book)[next.grade]}` }) : el('p', { class: 'small', text: book.grades?.[grade + 1]?.volume ? t`这一卷到顶了，再往上是下一卷的事。` : t`到顶了，古往今来没几家。` }),
        own ? el('ul', { class: 'sim-grade-needs small' }, own.needs.map(item => el('li', { class: item.done ? 'done' : '' }, [item.text, el('small', { text: item.have })]))) : next ? el('ul', { class: 'sim-grade-needs small' }, next.needs.map(item => el('li', { class: item.done ? 'done' : '' }, [gradeNeed(item), el('small', { text: `${Math.min(item.have, item.need)}/${item.need}` })]))) : null,
        next?.ready ? el('p', { class: 'small sim-glad', text: t`都齐了，打烊时升品。` }) : null,
      ].filter(Boolean)))
      body.append(...ledgerPage(houseTools, preview, book, { step: ask => askText(ask, book), money: n => `${moneyShown(book, n)} ${money}`, gains: effects => effects.map(effect => effectHint(effect, book, null)).filter(Boolean).join(t`、`) }, { opened: albumOpen, toggle: id => { albumOpen = id; playSfx('tap'); refresh() } }))
      // 拿手: what has been made often, and the one that hangs as the house's own.
      const made = book.catalog.filter(item => preview.mastery?.[item.id]).sort((a, b) => preview.mastery[b.id] - preview.mastery[a.id])
      if (made.length) {
        body.append(el('div', { class: 'sim-mini-label', text: t`做得多的东西会越做越好，卖得也贵些；做到家的可以立成招牌，人人爱点。` }))
        body.append(el('div', { class: 'sim-made' }, made.map(item => {
          const step = masteryOf(preview, item.id, book)
          const goal = masterSteps(book)[step]
          const signed = preview.signature === item.id
          return el('div', { class: signed ? 'signed' : '' }, [
            goodOf(item.name),
            el('span', {}, [el('b', { text: item.name }), el('small', { text: [MASTER_WORDS()[step], step ? t`卖价 +${Math.round((masterWorths(book)[step] - 1) * 100)}%` : '', goal ? t`做过 ${preview.mastery[item.id]}/${goal}` : ''].filter(Boolean).join(' · ') })]),
            signed ? el('em', { text: t`招牌` }) : maySign(preview, item.id, book) ? el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`立成招牌`, onclick: () => pushOp({ op: 'signature', itemId: item.id }, 'qteGood') }) : null,
          ].filter(Boolean))
        })))
        body.append(el('div', { class: 'sim-mini-label', text: book.words?.relic || t`镇店招牌` }))
      }
      const allRelics = allRelicsOf(book)
      for (const r of allRelics.filter(one => !one.gift || preview.unlockedRelics.includes(one.id))) {
        const owned = preview.unlockedRelics.includes(r.id)
        const equipped = preview.equippedRelics.includes(r.id)
        const desc = (r.effects ?? []).map(effect => effectText(effect, book)).filter(Boolean).join(' · ') || r.note
        body.append(el('div', { class: `sim-visitor-card${equipped ? ' equipped' : ''}` }, [
          el('div', { class: 'sim-visitor-head' }, [
            el('strong', { class: 'sim-plaque', text: r.name }),
            owned
              ? el('button', {
                  type: 'button',
                  class: `sim-mini-btn${equipped ? ' active' : ' primary'}`,
                  disabled: !equipped && preview.equippedRelics.length >= relicRoom(preview, book),
                  text: equipped ? t`已挂上（取下）` : t`挂上招牌槽`,
                  onclick: () => pushOp({ op: equipped ? 'unequip_relic' : 'equip_relic', relicId: r.id }, 'tap'),
                })
              : r.cost
                ? el('button', {
                    type: 'button',
                    class: 'sim-mini-btn primary',
                    disabled: preview.funds < r.cost,
                    text: t`购置 (${moneyShown(book, r.cost)} ${money})`,
                    onclick: () => pushOp({ op: 'buy_relic', relicId: r.id }, 'qteGood'),
                  })
                : el('span', { class: 'small muted', text: t`满好感信物` }),
          ]),
          el('div', { class: 'small muted', text: desc }),
        ]))
      }
    }

    const tools = el('div', { class: 'sim-ledger-foot' }, [
      latestReport ? el('button', { type: 'button', text: t`昨日账单`, onclick: () => openReport(latestReport, book) }) : null,
      hasEndings(book) ? el('button', { type: 'button', text: t`结局图鉴`, onclick: showEndings }) : null,
      el('button', { type: 'button', text: t`经营设置…`, onclick: () => onOpenSettings?.() }),
    ].filter(Boolean))
    return [nav, fold, body, tools]
  }

  const openReport = (report, book, onClose = null, result = null) => openSimReportModal({
    el, sound: sound?.(), report, book, onClose,
    onPrepareNext: openBoard,
    outcome: report.events?.length > 1
      ? el('div', {}, report.events.map(one => outcomeSlip({ el, result: one, book, picture: eventPicture(pictureFor, one), faceOf })))
      : result ? outcomeSlip({ el, result, book, picture: eventPicture(pictureFor, result), faceOf }) : null,
  })
  /** An event settled without the day being closed: the same slip, by itself. */
  function openOutcome(result, book) {
    const { theme, look } = lookedAt(book)
    const dialog = el('dialog', { class: `dialog sim-report-dialog sim-outcome-dialog ${theme}`, 'data-look': look, 'aria-label': eventTitle(result) }, [
      outcomeSlip({ el, result, book, picture: eventPicture(pictureFor, result), faceOf }),
      el('div', { class: 'row sim-report-foot' }, [el('button', { type: 'button', class: 'btn primary', text: t`知道了`, onclick: () => dialog.close() })]),
    ])
    dialog.addEventListener('close', () => dialog.remove())
    document.body.append(dialog)
    dialog.showModal()
  }
  /** The die first, where there was one, then what it came to. */
  async function reveal(result, book, next) {
    if (result?.check) await rollScene({ ...result.check, stat: statLabel(book, result.check.stat) }, { hint: eventTitle(result) }).catch(() => {})
    next()
  }

  // ─── 动态 CG: the card's own for an ending, and for someone whose bond has come to its last stage ───
  /** What this closing brought that has a picture of its own: the ending, the two people's with it, whoever is at 满好感 since the reply before. */
  function momentsOf(chat, reply, book) {
    const sim = reply?.sim
    if (!sim) return []
    const { ending } = sim
    const before = chat.path.slice(0, chat.path.indexOf(reply)).findLast(node => node.role === 'assistant' && node.sim)?.sim
    const known = new Set(before ? fullBonds(before, book) : [])
    return [
      ...fullBonds(sim, book).filter(name => !known.has(name)).map(name => ({ kind: 'bond', name })),
      ...(ending && sim.lastReport?.ending === ending.id && sim.lastReport.day === ending.day ? [{ kind: 'ending', name: endingName(ending) }, ...(ending.bond ? [{ kind: 'ending', name: endingById(book, ending.bond.id)?.name ?? ending.bond.name }] : [])] : []),
    ]
  }
  async function showMoments(moments) {
    for (const { kind, name } of moments) {
      const cg = momentCg(kind, name)
      if (cg) await playCg(cg, { title: name, line: cg.note, pan: true })
    }
  }

  /** What a place is doing, in a few words: under its sign and in its window. */
  function signState(slot, def, book, sim) {
    const money = book.words?.money || t`金币`
    if (!slot.unlocked) return t`扩建要 ${moneyShown(book, def.unlockCost || 220)} ${money}`
    const own = houseOn(book) ? houseState(slot, def, book, sim) : ''
    if (own) return own
    if (slot.status === 'ready') return t`${slot.itemName} 好了`
    if (slot.status === 'working') return t`${slot.itemName} 还要 ${slot.daysLeft} 天`
    if (def.kind === 'service') return slot.showcase ? t`展售 ${slot.showcase.name} ×${slot.showcase.count}` : t`营业中`
    if (def.kind === 'guard') return slot.staff ? t`有人守着` : t`没人守着`
    if (def.kind === 'intel') return slot.staff ? t`有人听着消息` : t`没人听消息`
    if (def.kind === 'train') return t`今天还能教 ${pupilsAt(slot, sim, book) - (slot.taught ?? 0)} 人`
    return t`空着`
  }

  /** A place's sign on the picture: who is there, how far along, what it is doing. */
  function renderSign(slot, preview, book, at) {
    const def = book.slots.find(s => s.id === slot.id) ?? { id: slot.id, name: slot.id, kind: 'service' }
    const ready = slot.unlocked && slot.status === 'ready'
    const done = ready ? 100 : slot.status === 'working' && slot.totalDays > 0 ? Math.max(12, Math.min(92, Math.round(((slot.totalDays - slot.daysLeft + 0.35) / slot.totalDays) * 100))) : 0
    const glyph = !slot.unlocked ? t`封` : def.kind === 'train' ? t`练` : t`缺`
    return el('button', {
      type: 'button',
      class: `sim-sign state-${slot.unlocked ? slot.status : 'locked'}${selectedSlotId === slot.id ? ' on' : ''}${houseOn(book) && stopped(slot, def) ? ' stopped' : ''}`,
      'data-slot': slot.id,
      style: `left:${at[0]}%;top:${at[1]}%`,
      title: ready ? t`收进库房` : '',
      onclick: () => {
        if (ready) return pushOp({ op: 'harvest', slotId: slot.id }, 'item')
        selectedSlotId = selectedSlotId === slot.id ? '' : slot.id
        billOpen = queueOpen = deedsOpen = false
        playSfx('tap')
        refresh()
      },
    }, [
      ready ? el('span', { class: 'sim-sign-got' }, [goodOf(slot.itemName)]) : null,
      el('span', { class: 'sim-sign-who', style: `--p:${done}%` }, [slot.staff && slot.unlocked ? faceOf(slot.staff, 'sim-sign-face') : el('span', { class: 'sim-sign-face none', 'aria-hidden': 'true', text: glyph }), ...(slot.unlocked ? (slot.aides ?? []).map((name, i) => el('span', { class: `sim-sign-aide at-${i}` }, [faceOf(name, 'sim-sign-face')])) : [])]),
      el('span', { class: `sim-sign-name${(slot.level || 1) >= MAX_SLOT ? ' gilt' : ''}` }, [def.name, slot.unlocked && (slot.level || 1) > 1 ? el('span', { class: 'sim-nails', 'aria-hidden': 'true' }, Array.from({ length: (slot.level || 1) - 1 }, () => el('i'))) : null].filter(Boolean)),
      ...beastsAt(preview, book, slot.id).map(one => el('span', { class: 'sim-sign-beast', title: one.name }, [goodOf(one.name)])),
      houseOn(book) ? plotsRow(houseTools, slot, def, book, preview) : null,
      el('span', { class: 'sim-sign-state', text: signState(slot, def, book, preview) }),
    ].filter(Boolean))
  }

  /** How tomorrow's takings are reckoned, line by line. */
  function renderBill(est, preview, book, ended) {
    const line = (label, value, cls = '') => el('div', { class: cls }, [el('span', { text: label }), el('b', { text: value })])
    if (houseOn(book) && est.patrons) {
      const flow = footfallOf(est.board ?? preview, book, getContext()?.chat?.id ?? 'sim', { guess: true })
      return el('div', { class: 'sim-bill' }, [
        est.first ? el('p', { class: 'small muted', text: t`按${onceWords(est)}来算` }) : null,
        ...billLines(est, flow, book).map(([label, value, cls]) => line(label, value, cls)),
        line(t`今日营业预估`, `+${moneyShown(book, est.earned)}`, 'sum'),
        est.first ? line(t`现在就打烊`, `+${moneyShown(book, est.now)}`, 'small') : null,
        est.wages ? line(t`工钱`, `−${moneyShown(book, est.wages)}`) : null,
        ended ? null : renderDebt(preview, book),
      ].filter(Boolean))
    }
    return el('div', { class: 'sim-bill' }, [
      ...est.steps.map(step => (step.kind === 'base' ? line(step.label, moneyShown(book, step.value)) : step.kind === 'add' ? line(stepLabel(step), `+${moneyShown(book, step.delta)}`) : line(stepLabel(step), `×${step.mult}`))),
      line(t`今日营业预估`, `+${moneyShown(book, est.earned)}`, 'sum'),
      est.wages ? line(t`工钱`, `−${moneyShown(book, est.wages)}`) : null,
      ended ? null : renderDebt(preview, book),
    ].filter(Boolean))
  }

  /** What lies over the picture: an ending until it is put away, else the event the player went to see. */
  function renderOver(preview, book, ended, scene) {
    if (ended) {
      const { ending } = preview
      if (endingShut === `${ending.id}:${ending.day}`) return null
      return taleOf(scene, ending.bond?.who ?? '', renderEnding(preview, book, true), endingName(ending), momentCg('ending', endingName(ending)))
    }
    if (eventOpen === ':heart') return renderHearts(preview, book, scene)
    const offer = boardEvent(preview, book)
    if (!offer || eventOpen !== offer.id) return null
    const event = offer.hearts?.find(candidate => candidate.id === heartPick) ?? offer
    const card = renderEventCard(preview, book, true, event, event !== offer)
    if (event.hearts) return el('div', { class: 'sim-tale sim-heart-picker', role: 'dialog', 'aria-label': event.title }, [card])
    return taleOf(scene, event.who || event.about || '', card, eventTitle(event), null, eventPicture(pictureFor, event))
  }
  const taleOf = (scene, who, card, label, cg = null, drawn = '') => {
    const { video = '', still = '' } = cg ?? {}
    if (video) return el('div', { class: 'sim-tale moving', role: 'dialog', 'aria-label': label }, [el('video', { src: video, ...(still ? { poster: still } : {}), autoplay: true, loop: true, muted: true, playsinline: true, onclick: () => playCg(cg, { title: label, line: cg.note, pan: true }) }), card])
    if (drawn) return el('div', { class: 'sim-tale drawn', role: 'dialog', 'aria-label': label }, [el('img', { src: drawn, alt: '', role: 'button', tabindex: '0', 'aria-label': t`看大图：${label}`, onclick: () => playCg({ urls: [drawn] }, { title: label, pan: true }), onkeydown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); playCg({ urls: [drawn] }, { title: label, pan: true }) } } }), card])
    // Whom it is about, large; with no one's picture, the venue as it is now.
    const face = who ? faceFor(who) : ''
    return el('div', { class: 'sim-tale', role: 'dialog', 'aria-label': label }, [el('img', { class: `${face ? '' : 'sim-tale-scene'}${!face && scene.dim ? ' dim' : ''}`, src: face || scene.src, alt: face ? who : '' }), card])
  }

  /** 本轮已安排: each queued operation, a tap takes it back. */
  function renderQueue({ ops, book }, cls = 'sim-ops-bar') {
    return el('div', { class: cls }, [
      el('span', { class: 'small muted', text: t`本轮已安排：` }),
      ...ops.map((op, i) => (staysDone(op, book)
        ? el('span', { class: 'game-chip queued', title: !['draw', 'buy_token'].includes(op.op) ? t`已经有了结果的事，不能撤` : t`招人的帖子发出去就不能撤`, text: opChipLabel(op, book) })
        : el('button', {
            type: 'button',
            class: 'game-chip queued',
            title: t`点击撤销此操作`,
            text: `${opChipLabel(op, book)} ×`,
            onclick: () => withdraw(ops, i),
          }))),
      ops.length > 1 && !ops.some(op => staysDone(op, book)) ? el('button', {
        type: 'button',
        class: 'btn tiny ghost',
        text: t`全部撤回`,
        onclick: () => { playSfx('tap'); setOps([]) },
      }) : null,
    ].filter(Boolean))
  }

  /** The same in one line under the strip: how many and what first; a tap spells them out, each to be taken back. */
  function renderArranged(ctx) {
    const { ops, book } = ctx
    const line = el('button', { type: 'button', class: 'sim-arranged', 'aria-expanded': String(arranged), onclick: () => { arranged = !arranged; playSfx('tap'); refresh() } }, [
      el('b', { text: t`已安排 ${ops.length} 件` }),
      el('span', { text: arranged ? '' : ops.map(op => opChipLabel(op, book)).join(t`、`) }),
      el('i', { class: 'sim-chevron', 'aria-hidden': 'true' }),
    ])
    return arranged ? [line, renderQueue(ctx)] : [line]
  }

  /** 上下 or 并列: what a press changes it to. */
  function layoutButton() {
    const to = layout.way() === 'beside' ? 'stack' : 'beside'
    const words = to === 'beside' ? t`并列：对话在左，经营在右` : t`上下：经营在输入框上面`
    return el('button', { type: 'button', class: 'sim-fold sim-icon', title: words, 'aria-label': words, html: LAYOUT_ICONS[to], onclick: () => { playSfx('tap'); expanded = true; layout.setWay(to) } })
  }

  function setSlim(on) {
    slim = on
    try {
      if (on) localStorage.setItem(SLIM_KEY, 'slim')
      else localStorage.removeItem(SLIM_KEY)
    } catch {
      // A private window: for this visit only.
    }
    playSfx('tap')
    refresh()
    root.querySelector(on ? '.sim-slim' : '.sim-strip-fold')?.focus({ preventScroll: true })
  }

  /** The strip put away: one thin row, all of it a button that brings the strip back. */
  function renderSlim(ctx, { season, ended }) {
    const { book, preview, ops } = ctx
    const long = hasEndings(book) && !preview.endless
    const event = ended ? null : boardEvent(preview, book)
    const asks = ended || (event && !preview.pending.chosen)
    return el('button', { type: 'button', class: 'sim-slim', title: t`展开铺面`, 'aria-expanded': 'false', onclick: () => setSlim(false) }, [
      el('b', { 'aria-hidden': 'true', text: season }),
      el('span', { text: long ? t`第 ${ended ? preview.ending.day : Math.min(preview.day, book.length)}/${book.length} 天` : t`第 ${preview.day} 天` }),
      el('span', { class: 'sim-slim-money', text: `${moneyShown(book, preview.funds)} ${book.words?.money || t`金币`}` }),
      asks ? el('em', { text: t`有事找你` }) : null,
      ops.length ? el('small', { text: t`已安排 ${ops.length} 件` }) : null,
      el('i', { class: 'sim-chevron', 'aria-hidden': 'true' }),
    ].filter(Boolean))
  }

  /** Today's guests in a few words: what sort of day it is, and whom it brings most. */
  const mixWords = (preview, book, seedBase) => {
    const mix = mixForDay(book, preview.day, seedBase), [most] = sharesOf(preview, book, mix)
    return most ? t`${mix.name}，${most.kind.name}多` : mix.name
  }
  /** The 下一步 plate and what has changed on it since it was last drawn in this chat: a line done gives way to a new one, and shows it. */
  function plate(preview, book, chat) {
    const steps = nextSteps(preview, book)
    const keyOf = step => (step.kind === 'grade' ? `${step.grade}:${step.id ?? 'ready'}` : step.kind === 'buy' ? `${step.what}:${step.id}:${step.level ?? ''}` : '')
    const now = Object.fromEntries(steps.map(step => [step.kind, keyOf(step)]))
    const same = plateWas.chat === chat.id
    const fresh = new Set(same ? Object.keys(now).filter(kind => now[kind] && plateWas.steps[kind] && plateWas.steps[kind] !== now[kind]) : [])
    const bought = new Set(same ? (preview.deeds ?? []).filter(id => !plateWas.deeds.includes(id)) : [])
    plateWas = { chat: chat.id, deeds: [...(preview.deeds ?? [])], steps: now }
    const node = nextPlate(houseTools, preview, book, { steps, fresh, open: openStep })
    if (!node) return { node: null, bought }
    // Folded, only its tab stays, with how many lines wait under it; the picture and its signs are clear again.
    const box = el('div', { class: `sim-plate-box${recallPlateFolded() ? ' folded' : ''}` })
    const caption = folded => (folded ? t`展开「下一步」` : t`收起「下一步」`)
    const fold = el('button', {
      type: 'button', class: 'sim-plate-fold', 'aria-expanded': String(!box.classList.contains('folded')), title: caption(box.classList.contains('folded')),
      onclick: () => {
        playSfx('tap')
        const folded = !box.classList.contains('folded')
        box.classList.toggle('folded', folded)
        fold.setAttribute('aria-expanded', String(!folded))
        fold.title = caption(folded)
        try {
          if (folded) localStorage.setItem(PLATE_KEY, 'folded')
          else localStorage.removeItem(PLATE_KEY)
        } catch {
          // A private window: for this visit only.
        }
      },
    }, [el('span', { text: t`下一步` }), el('b', { text: String(steps.length) }), el('i', { 'aria-hidden': 'true' })])
    box.append(fold, node)
    return { node: box, bought }
  }

  /** 店景 and all that is on it. */
  /** 黄历 over the board: it asks for the board as it stands after everything done in it. */
  function showAlmanac() {
    playSfx('tap')
    openAlmanac({
      el,
      icon: ICON_CLOSE,
      looked: lookedAt,
      faceOf,
      push: op => pushOp(op, op.op === 'trade' ? 'qteGood' : 'tap'),
      context: () => {
        const ctx = getContext()
        return ctx?.preview ? { book: ctx.book, preview: ctx.preview, seedBase: ctx.chat.id } : null
      },
    })
  }

  function drawStage(ctx, { scene, season, inSeason, est, latestReport, lastResult, ended }) {
    const { chat, book, preview } = ctx
    const money = book.words?.money || t`金币`
    const apWord = book.words?.ap || t`行动点`
    const fameWord = book.words?.fame || t`口碑`
    const goal = ended ? null : currentGoalOf(book, preview.day)
    const long = hasEndings(book) && !preview.endless
    const weather = houseOn(book) ? mixWords(preview, book, chat.id) : [preview.weather?.name, preview.weather?.tag ? t`${preview.weather.tag} ×${preview.weather.mult}` : ''].filter(Boolean).join(' · ')
    const quarter = (book.length || 56) / 4
    // 时辰 on a dial: the day opens at 辰 and each 时辰 spent moves it on, to 戌 with none left (night, time to 打烊). Other looks keep their dots.
    const clock = book.theme === 'ink' || !SIM_THEMES.includes(book.theme) ? { at: 4 + 6 * (1 - Math.min(1, Math.max(0, preview.ap) / Math.max(1, preview.maxAp))), until: 10 } : null

    // Whole windows and half pages alike have no room for long words up there.
    const short = root.classList.contains('full') || root.classList.contains('beside')
    const house = houseOn(book)
    const aims = house ? [
      goal && !(goal.daysLeft <= 1) ? t`${goal.daysLeft} 天后交${book.goals.label || t`考核`}：${moneyShown(book, goal.target)} ${money}` : '',
      !ended && book.debt && preview.debt ? (deedsOn(book) ? t`地契 ${preview.deeds.length}/${book.deeds.length} · 第 ${book.debt.due} 天以前赎完` : t`${book.debt.name}：还欠 ${moneyShown(book, preview.debt)} ${money}`) : '',
    ].filter(Boolean) : [
      goal ? t`离考核还有 ${goal.daysLeft} 天：${moneyShown(book, preview.funds)}/${moneyShown(book, goal.target)}` : '',
      !ended && book.debt && preview.debt ? t`${book.debt.name}：还欠 ${moneyShown(book, preview.debt)} ${money}` : '',
    ].filter(Boolean)
    const next = ended ? [] : nextUp(preview, book, chat.id, root.clientWidth >= 900 ? 2 : 1)
    const toggleBill = () => { billOpen = !billOpen; queueOpen = false; selectedSlotId = ''; playSfx('tap'); refresh() }
    const head = [
      el('div', { class: 'sim-date' }, [
        el('button', { type: 'button', class: 'sim-season', title: t`翻黄历`, 'aria-label': t`翻黄历`, onclick: showAlmanac }, [el('b', { 'aria-hidden': 'true', text: season })]),
        el('div', { class: 'sim-day-name', onclick: showAlmanac }, [
          el('strong', { text: long ? t`第 ${ended ? preview.ending.day : Math.min(preview.day, book.length)}/${book.length} 天` : t`第 ${preview.day} 天` }),
          el('span', { title: t`今日行情`, text: weather }),
        ]),
        el('div', { class: 'sim-aims' }, [
          ...aims.map(text => el('button', { type: 'button', text, onclick: toggleBill })),
          ...next.map(item => el('button', { type: 'button', class: 'sim-next', text: item.text, onclick: showAlmanac })),
        ]),
        long ? el('div', { class: 'sim-year', 'aria-hidden': 'true' }, [
          ...['spring', 'summer', 'autumn', 'winter'].map((name, i) => el('i', { class: name, style: `--w:${Math.max(0, Math.min(100, ((preview.day - i * quarter) / quarter) * 100))}%` })),
          book.debt && preview.debt ? el('em', { style: `left:${Math.min(100, (book.debt.due / book.length) * 100)}%`, text: book.debt.name }) : null,
        ].filter(Boolean)) : null,
      ].filter(Boolean)),
      el('div', { class: 'sim-res' }, [
        el('div', { class: 'sim-money', title: money }, [el('i', { class: 'sim-coin', 'aria-hidden': 'true' }), el('b', { text: String(moneyShown(book, preview.funds)) }), el('small', { text: money })]),
        el('div', { class: 'sim-ap', title: `${apWord} ${preview.ap}/${preview.maxAp}`, role: 'img', 'aria-label': `${apWord} ${preview.ap}/${preview.maxAp}` }, [
          ...(clock
            ? [el('span', { class: 'sim-clock', 'aria-hidden': 'true', html: clockFace(clock) }), el('span', { class: 'sim-hour' }, [el('b', { text: HOUR_WORDS()[Math.round(clock.at) % 12] }), el('small', { text: t`还剩 ${preview.ap}` })])]
            : [...Array.from({ length: Math.min(12, preview.maxAp) }, (_, i) => el('i', { class: i < preview.ap ? '' : 'out' })), el('small', { text: `${apWord} ${preview.ap}` })]),
        ]),
        shadowOpen(preview, book) && (heatOf(preview) || shadowOf(preview).runs.length || shadowOf(preview).held.length) ? el('button', { type: 'button', class: `sim-eye-btn${heatOf(preview) >= HEAT_AT.search ? ' hot' : ''}`, title: `${heatName(book)} ${heatOf(preview)}`, 'aria-label': `${heatName(book)} ${heatOf(preview)}`, onclick: () => { activeTab = 'shadow'; ledgerChosen = true; selectedSlotId = ''; billOpen = queueOpen = deedsOpen = false; playSfx('tap'); refresh() } }, [el('span', { class: 'sim-eye', html: eyeSvg(heatOf(preview)) }), el('b', { text: String(heatOf(preview)) })]) : null,
        el('button', { type: 'button', class: 'sim-fame', title: `${standing(book, gradeOf(preview))} · ${fameWord} Lv.${preview.fameLevel} (${preview.fame})`, onclick: () => goPage('relics') }, [el('b', { text: String(preview.fameLevel) }), el('small', { text: fameWord })]),
        el('button', { type: 'button', class: 'sim-fold sim-how', title: t`从头看一遍怎么玩`, 'aria-label': t`怎么玩`, text: short ? '?' : t`怎么玩`, onclick: () => { playSfx('tap'); startTour() } }),
        swap.offers() ? el('button', { type: 'button', class: 'sim-fold sim-change', title: t`换成卡或插件的盘面`, text: t`换盘面`, onclick: swap.ask }) : null,
        ...windowButtons(short),
      ].filter(Boolean)),
    ]

    const resultKey = lastResult ? `${chat.id}:${lastResult.id}:${lastResult.day}` : ''
    const notes = [
      lastResult && resultShut !== resultKey && !ctx.generating ? el('div', { class: `sim-came ${lastResult.ok ? 'ok' : lastResult.tier}` }, [
        el('button', { type: 'button', class: 'sim-came-open', title: t`看看后来怎么样了`, onclick: () => { playSfx('tap'); openOutcome(lastResult, book) } }, [
          el('i', { class: 'sim-seal', text: lastResult.ignored ? t`搁下` : lastResult.ok ? t`成` : t`败` }),
          el('span', {}, [el('b', { text: eventTitle(lastResult) }), el('small', { text: (lastResult.effects ?? []).map(effect => effectDone(effect, book)).filter(Boolean).join(t`、`) || t`没有什么变化` })]),
        ]),
        el('button', { type: 'button', class: 'sim-came-shut', 'aria-label': t`知道了`, text: '×', onclick: () => { resultShut = resultKey; refresh() } }),
      ]) : null,
    ]

    const event = ended || ctx.generating ? null : boardEvent(preview, book)
    const who = event?.who || event?.about || ''
    const openWord = book.words?.openBtn || t`开张营业`
    // On a phone the line by the date says it already.
    const market = ended || root.classList.contains('full') ? null : marketOf(preview, book, eventMoneyBase(book, preview.day), chat.id)
    const foot = [
      el('button', { type: 'button', class: 'sim-take', 'aria-expanded': String(billOpen), onclick: toggleBill }, [
        el('b', { text: t`约进 ${moneyShown(book, est.earned)} ${money}` }),
        el('span', { text: est.first ? t`${onceWords(est)} · 点开看怎么算的` : est.wages ? t`工钱 ${moneyShown(book, est.wages)} · 点开看怎么算的` : t`点开看怎么算的` }),
      ]),
      root.classList.contains('full') && ctx.ops.length ? el('button', { type: 'button', class: 'sim-queued', 'aria-expanded': String(queueOpen), onclick: () => { queueOpen = !queueOpen; billOpen = false; selectedSlotId = ''; playSfx('tap'); refresh() }, text: t`已安排 ${ctx.ops.length} 件` }) : null,
      ended ? el('button', { type: 'button', class: 'sim-word', onclick: () => { endingShut = ''; playSfx('tap'); refresh() } }, [el('span', {}, [el('small', { text: t`这一局到头了` }), el('b', { text: endingName(preview.ending) })])]) : null,
      house && !ended ? quickRow(houseTools, preview, book, { goOut: trekButton(houseTools, preview, book, () => goOut(preview, book, chat)) }) : null,
      event ? el('button', { type: 'button', class: `sim-word${preview.pending.chosen ? ' done' : ''}`, onclick: () => { heartPick = ''; eventOpen = event.id; playSfx('tap'); refresh() } }, [
        who ? faceOf(who, 'sim-word-face') : null,
        el('span', {}, [el('small', { text: preview.pending.chosen ? t`已经拿了主意` : t`有件事等你拿主意` }), el('b', { text: eventTitle(event) })]),
      ].filter(Boolean)) : null,
      market ? el('button', { type: 'button', class: 'sim-word', onclick: showAlmanac }, [el('span', {}, [el('small', { text: market.kind === 'auction' ? t`今天有拍卖` : t`今天有商人来` }), el('b', { text: market.entry.name })])]) : null,
      el('button', {
        type: 'button',
        // A short word goes on the lantern; a longer one on a plain button.
        class: `sim-open${[...openWord].length <= 4 ? ' short' : ''}`,
        disabled: ctx.generating || ended,
        title: t`提交今日排班与经营操作，结算营收并由 AI 推进新一天剧情`,
        onclick: closeDay,
      }, [el('b', { text: openWord })]),
    ]

    const slot = selectedSlotId ? preview.slots.find(s => s.id === selectedSlotId) : null
    const def = slot ? book.slots.find(s => s.id === slot.id) : null
    const at = spotsAt(preview, book, scene.place, scene.tall)
    const over = ctx.generating ? null : renderOver(preview, book, ended, scene)
    const goals = house && !ended ? plate(preview, book, chat) : { node: null, bought: new Set() }
    const many = scenesOn(book)
    const hung = preview.slots.filter(one => slotShown(preview, book, one.id) && (!many || at[one.id]))
    // A 地契 is marked where its places stand for good, not where they are put up meanwhile.
    const veiled = many ? spotsAt(preview, book, scene.place, scene.tall, { settled: true }) : at
    stage.node.classList.toggle('covered', Boolean(over))
    stage.update({
      scene,
      season: inSeason,
      ledgerOpen,
      drifting: inSeason === 'summer' ? (ctx.time === 'night' ? 'fireflies' : '') : inSeason,
      signs: [...(house && !ended ? deedVeils(houseTools, preview, book, veiled, { open: openDeeds, fresh: goals.bought }) : []), ...(many && !ended ? doorSigns(preview, book, chat, scene.place, scene.tall) : []), ...hung.map(one => renderSign(one, preview, book, at[one.id] ?? [50, 50]))],
      scenes: [many ? sceneTabs(houseTools, preview, book, { at: scene.place, go: goScene, ask: openDeeds, extra: id => (book.scenes.find(one => one.id === id)?.doors?.some(door => door.what === 'market') && !ended && marketOf(preview, book, eventMoneyBase(book, preview.day), chat.id) ? t`今天有人来做买卖` : '') }) : null],
      plan: [goals.node],
      popFor: def ? slot.id : '',
      head, notes, foot,
      ledger: renderLedger(preview, book, ctx.view, ctx.applied?.bag ?? {}, latestReport, ended ? null : renderForecast(preview, book, chat)),
      pop: [def ? renderSlotActionMenu(slot, def, preview, book, ended ? null : renderForecast(preview, book, chat)) : deedsOpen && deedsOn(book) ? deedsList(houseTools, preview, book) : billOpen ? renderBill(est, preview, book, ended) : queueOpen && ctx.ops.length && root.classList.contains('full') ? renderQueue(ctx, 'sim-queue') : null],
      over: [over],
    })
    if (scene.opening) {
      const words = sceneWords(houseTools, scene.opening)
      stage.node.querySelector('.sim-scene-come')?.remove()
      stage.node.append(words)
      playSfx('win')
      setTimeout(() => words.remove(), 4600)
    }
    // The hand goes on from where it stood: forward into a new day, back when something is taken back.
    const hand = stage.node.querySelector('.sim-clock-hand')
    if (hand) {
      const to = clock.at * 30
      const from = handAt.chat === chat.id ? handAt.turn : to
      const turn = from + (handAt.day === preview.day ? to - (((from % 360) + 360) % 360) : (((to - from) % 360) + 360) % 360)
      hand.style.transform = `rotate(${from}deg)`
      Object.assign(handAt, { chat: chat.id, day: preview.day, turn })
      if (turn !== from) {
        void hand.getBoundingClientRect()
        hand.style.transform = `rotate(${turn}deg)`
      }
    }
  }

  /** The board put away: one line of the same picture, with what must not be missed. */
  function renderStrip(ctx, { scene, season, est, ended }) {
    const { book, preview } = ctx
    const money = book.words?.money || t`金币`
    const ready = preview.slots.filter(slot => slot.status === 'ready').length
    const goal = ended ? null : currentGoalOf(book, preview.day)
    const long = hasEndings(book) && !preview.endless
    const open = () => { playSfx('tap'); openBoard() }
    return el('div', { class: 'sim-strip' }, [
      el('img', { class: `sim-strip-scene${scene.dim ? ' dim' : ''}`, src: scene.src, alt: '' }),
      el('button', { type: 'button', class: 'sim-strip-main', title: t`打开经营盘面`, 'aria-expanded': 'false', onclick: open }, [
        el('b', { class: 'sim-strip-season', 'aria-hidden': 'true', text: season }),
        el('span', { class: 'sim-strip-day' }, [
          el('strong', { text: long ? t`第 ${ended ? preview.ending.day : Math.min(preview.day, book.length)}/${book.length} 天` : t`第 ${preview.day} 天` }),
          el('small', { text: `${book.words?.venue || ARCHETYPE_SHORT()[book.archetype]} · ${houseOn(book) ? mixWords(preview, book, ctx.chat.id) : preview.weather?.name || ''}` }),
        ]),
        el('span', { class: 'sim-strip-money', title: t`预计 +${moneyShown(book, est.earned)}` }, [el('i', { class: 'sim-coin', 'aria-hidden': 'true' }), `${moneyShown(book, preview.funds)} ${money}`]),
        el('span', { class: 'sim-strip-more', text: [
          `${book.words?.ap || t`行动点`} ${preview.ap}/${preview.maxAp}`,
          ready ? t`${ready} 样可以收` : '',
          goal ? t`离考核还有 ${goal.daysLeft} 天` : '',
        ].filter(Boolean).join(' · ') }),
      ]),
      el('div', { class: 'sim-strip-btns' }, [
        layout.fits() ? layoutButton() : null,
        el('button', { type: 'button', class: 'sim-mini-btn', text: t`打理铺面`, onclick: open }),
        el('button', {
          type: 'button',
          class: 'sim-mini-btn primary',
          disabled: ctx.generating || ended,
          text: book.words?.openBtn || t`开张营业`,
          title: t`提交今日排班与经营操作，结算营收并由 AI 推进新一天剧情`,
          onclick: closeDay,
        }),
        el('button', { type: 'button', class: 'sim-strip-fold', title: t`收成一条`, 'aria-label': t`收成一条`, onclick: () => setSlim(true) }, [el('i', { class: 'sim-chevron', 'aria-hidden': 'true' })]),
      ].filter(Boolean)),
    ])
  }

  /** 打烊: where guests are served one by one, they are, at once; the turn goes off all the same. */
  function closeDay() { submitDay(null) }

  /** → whether the day was closed and sent. */
  function submitDay(heartId) {
    const ctx = getContext()
    if (!ctx?.preview || ctx.generating) return false
    const { book, chat, ops } = ctx
    const closing = { op: 'open_day', ...(heartId ? { heartId } : {}) }
    const local = applySimOps(ctx.base, book, [...ops, closing], { seedBase: chat.id, reveal: false, game: ctx.view })
    if (local.finalists?.length && heartId === null) {
      openHearts(local.finalists)
      return false
    }
    if (heartId && !local.finalists?.some(one => one.id === heartId)) {
      eventOpen = ''
      refresh()
      toast(t`情缘条件已变化，请重新确认。`)
      return false
    }
    eventOpen = ''
    playSfx('qteGood')
    if (houseOn(book)) {
      const report = local.sim.lastReport
      if (local.openedDay && report?.ticks) {
        const names = { event: t`你拿的那个主意`, hunt: t`派去揭榜的人`, night: t`今夜出去的人`, runs: t`押货上路的人`, bids: t`拍卖上出的价` }
        const sealed = sealedOf(ctx.preview, ops).map(one => ({ ...one, text: one.who ? `${names[one.id]} · ${one.who}` : names[one.id] }))
        // Left unanswered, the day's event came to what it comes to by itself: nothing about that is sealed.
        const left = local.sim.eventResult?.day === report.day && local.sim.eventResult.ignored ? local.sim.eventResult : null
        served = { chat: chat.id, day: report.day, book, sealed, sent: false, after: null, slip: left ? () => outcomeSlip({ el, result: left, book, picture: eventPicture(pictureFor, left), faceOf }) : null }
        serve.open({ report, book, ...lookedAt(book), waits: true, sealed, chat: chat.id })
        // A turn that never went off (no model set, no network) has closed no day.
        const mine = served
        setTimeout(() => { if (served === mine && !mine.sent && !getContext()?.generating) callOff() }, 6000)
      }
    }
    onOpenDay(closing)
    return true
  }

  /** The last chance to say it, asked in a window of its own: a page of a plugin's may be over the board. → an id, '' for no one, null to go back */
  function askHeart(people) {
    const { theme, look } = lookedAt(getContext().book)
    return new Promise(resolve => {
      const box = el('dialog', { class: `dialog sim-report-dialog sim-ask-heart ${theme}`, 'data-look': look, 'aria-label': t`最后的心意` })
      const pick = value => () => { resolve(value); box.close() }
      box.append(
        el('h3', { text: t`最后的心意` }),
        heartWarning(),
        el('div', { class: 'sim-ask-hearts' }, [
          ...people.map(one => el('button', { type: 'button', class: 'btn', text: t`向${one.who}表白并进入结局`, onclick: pick(one.id) })),
          el('button', { type: 'button', class: 'btn', text: t`不表白，独自进入结局`, onclick: pick('') }),
          el('button', { type: 'button', class: 'btn ghost', text: t`返回经营`, onclick: pick(null) }),
        ]),
      )
      box.addEventListener('close', () => { resolve(null); box.remove() })
      document.body.append(box)
      box.showModal()
    })
  }
  /** The turn did not go off, or was stopped: the day shown has not been. */
  function callOff() {
    if (!served) return
    const shown = serve.now
    served = null
    if (shown) serve.shut()
    toast(t`这一轮没有发出去，今天还没有打烊`)
  }
  /** The server's closing has come: the letters may be opened, and the books are held against each other. → whether it was the one on show */
  function storyCame(chat, reply, book) {
    const report = reply.sim.lastReport
    if (!served || served.chat !== chat.id || served.day !== report.day) return false
    const result = reply.sim.eventResult?.day === report.day && !reply.sim.eventResult.ignored ? reply.sim.eventResult : null
    const lines = () => shadowReport(report, book)
    const results = Array.isArray(report.events) ? report.events : result ? [result] : []
    const parts = { night: report.shadow?.length && lines().length, runs: report.shadow?.length && lines().length, bids: report.bids?.length }
    const opened = (one, outcome) => {
      if (outcome) return outcomeSlip({ el, result: outcome, book, picture: eventPicture(pictureFor, outcome), faceOf })
      if (one.id === 'bids') return el('div', { class: 'sim-report-extras' }, report.bids.map(lot => el('p', { class: `sim-report-line${lot.won ? ' good' : ''}`, text: bidText(lot, book) })))
      return el('div', { class: 'sim-report-extras' }, lines().map(line => el('p', { class: `sim-report-line ${line.good ? 'good' : 'warn'}`, text: line.text })))
    }
    // A night's work and a load home are told together: one letter for the two.
    const seen = new Set()
    const sealed = served.sealed.filter(one => { const key = one.id === 'runs' ? 'night' : one.id === 'hunt' ? one.eventId : one.id; return !seen.has(key) && seen.add(key) })
      .map(one => ({ ...one, result: letterResult(one, results) }))
      .map(one => ({ ...one, ...(one.result || parts[one.id] ? { show: async button => {
        const result = one.result
        // The die first, where the event had one: in the window of the closing, else it would roll behind it.
        if ((one.id === 'event' || one.id === 'hunt') && result?.check) {
          if (button.disabled) return
          button.disabled = true
          await rollScene({ ...result.check, stat: statLabel(book, result.check.stat) }, { hint: eventTitle(result), into: button.closest('dialog') }).catch(() => {})
        }
        const told = opened(one, result)
        button.replaceWith(told)
        told.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
      } } : {}) }))
    const moments = () => showMoments(momentsOf(chat, reply, book))
    if (serve.now) {
      served.after = moments
      serve.arrived(report, sealed)
    } else if (sealed.some(one => one.show)) reveal(result, book, () => openReport(report, book, moments, result))
    else moments()
    return true
  }

  function refresh() {
    const ctx = getContext()
    if (!ctx || !ctx.preview) {
      root.hidden = true
      swap.drop()
      root.replaceChildren()
      layout.clear()
      return
    }
    const beside = layout.beside()
    const away = beside && layout.focus() === 'chat'
    if (beside) expanded = !away
    else if (wasBeside) expanded = layout.whole()
    else if (layout.whole()) expanded = true
    wasBeside = beside
    root.hidden = away
    const { chat, book, preview, ops } = ctx
    const theme = SIM_THEMES.includes(book.theme) ? book.theme : 'ink'
    const time = ctx.time === 'night' ? 'night' : 'day'
    const ended = atEnding(preview)
    // The card's board or a plugin's, in the place of this one. What the player went to see from the app's own line (an
    // event, whom to say it to, how it ended) is still shown here, and it is theirs again when that is put away.
    const other = swap.pick()
    const told = !ctx.generating && (ended ? endingShut !== `${preview.ending.id}:${preview.ending.day}` : Boolean(eventOpen) && (eventOpen === ':heart' || boardEvent(preview, book)?.id === eventOpen))
    swapped = expanded && Boolean(other) && !told
    root.className = `sim-board-wrap sim-look sim-theme-${theme}${expanded ? ' open' : ''}${swapped ? ' swapped' : ''}`
    // At an ending the day after is already counted: the season is still that of the last day.
    const inSeason = ended ? seasonOfDay(preview.ending.day, book) : preview.season
    Object.assign(root.dataset, { look: lookOf(theme, inSeason, time), time })

    const season = SEASON_LABELS()[inSeason] || t`春`
    const full = expanded && (phone.matches || layout.whole())
    root.classList.toggle('full', full)
    const waits = atEnding(preview) ? null : boardEvent(preview, book)
    layout.place({ waiting: Boolean(waits && !preview.pending.chosen) })
    const upright = full && globalThis.innerWidth < globalThis.innerHeight * 0.8
    const looked = lookAt(preview, book, chat)
    const scene = { ...sceneOf(book, inSeason, time, pictureFor, upright, looked.name), place: looked.id, opening: looked.opening }
    sceneNow = scene.src
    // The pictures one tap away, fetched beforehand: gone to, they are there.
    if (expanded && scenesOn(book)) for (const one of scenesNow(preview, book)) if (one.open && one.scene.id !== looked.id) fetchAhead(sceneOf(book, inSeason, time, pictureFor, upright, artOf(preview, book, one.scene)).src)
    const est = estimateOnceReady(preview, book, { seedBase: chat?.id ?? 'sim' })
    const latestReply = chat.path.findLast(n => n.role === 'assistant')
    const latestReport = latestReply?.sim?.lastReport

    if (ctx.generating && served?.chat === chat.id) served.sent = true
    else if (served?.sent && served.chat === chat.id && serve.now?.waits && !serve.now.came && latestReport?.day !== served.day) callOff()
    if (!ctx.generating) {
      // One report a closing: a reply after it (talk, an event chosen) carries the same report, and does not open it again.
      // What a chat has when it is opened is only noted; a story's first closing opens like any other.
      const reportKey = latestReport ? `${chat.id}:${latestReport.day}` : ''
      if (reportChat !== chat.id) {
        reportChat = chat.id
        lastAutoReportKey = reportKey
        selectedSlotId = eventOpen = endingShut = ''
        billOpen = queueOpen = deedsOpen = false
      } else if (reportKey && lastAutoReportKey !== reportKey && latestReply.id === chat.path.at(-1)?.id) {
        lastAutoReportKey = reportKey
        const result = latestReply?.sim?.eventResult
        const ofDay = result?.day === latestReport.day ? result : null
        shownResult = ofDay ? `${chat.id}:${ofDay.id}:${ofDay.day}` : shownResult
        if (!storyCame(chat, latestReply, book)) reveal(ofDay, book, () => openReport(latestReport, book, () => showMoments(momentsOf(chat, latestReply, book)), ofDay))
      }
    }

    // 事件抉择: what came of the last event, for a day.
    const said = latestReply?.sim?.eventResult
    const lastResult = said && said.day >= preview.day - 1 && preview.pending?.id !== said.id ? said : null
    // Settled in the middle of a day: told as it comes, once; what a chat has when it is opened is only noted.
    const saidKey = said ? `${chat.id}:${said.id}:${said.day}` : ''
    if (resultChat !== chat.id) {
      resultChat = chat.id
      shownResult = saidKey
    } else if (saidKey && saidKey !== shownResult && latestReply.id === chat.path.at(-1)?.id) {
      shownResult = saidKey
      if (!said.ignored) reveal(said, book, () => openOutcome(said, book))
    }

    if (away) return

    const thin = !expanded && slim
    const children = swapped ? [swap.node] : expanded ? [stage.node] : [thin ? renderSlim(ctx, { season, ended }) : renderStrip(ctx, { scene, season, est, ended })]
    if (!expanded && !thin) {
      // One line more at most: what waits for the player, else what came of yesterday's event.
      const waiting = ended ? renderEnding(preview, book, false) : renderEventCard(preview, book, false)
      if (waiting) children.push(waiting)
      else if (lastResult) children.push(el('button', { type: 'button', class: `sim-event-result${lastResult.ok ? ' good' : ''}`, title: t`看看后来怎么样了`, onclick: () => { playSfx('tap'); openOutcome(lastResult, book) } }, [el('span', { text: eventResultText(lastResult, book) })]))
    }

    // What is arranged for this turn: a bar under the board, or behind a button where the board is the whole screen.
    if (!ops.length) arranged = false
    else if (expanded && (!full || swapped)) children.push(renderQueue(ctx))
    else if (!expanded && !thin) children.push(...renderArranged(ctx))

    // What was scrolled stays where it was, unless another page was opened. The stage itself stays in place (sim-stage.js).
    const tabs = root.querySelector('.sim-tabs')
    const tabLeft = tabs?.scrollLeft ?? 0, tabTop = tabs?.scrollTop ?? 0
    const top = drawnTab === activeTab ? root.querySelector('.sim-side-body')?.scrollTop ?? 0 : 0
    // The other board stays in the page while it is out of sight: taken out, its page would start over.
    if (!other) swap.drop()
    const stays = swap.node.parentNode === root && other ? swap.node : null
    for (const child of [...root.childNodes]) if (child !== stays && child !== children[0]) child.remove()
    if (children[0].parentNode !== root) root.prepend(children[0])
    children[0].after(...children.slice(1))
    if (swapped) drawSwap(ctx, other)
    else swap.rest()
    if (expanded && !swapped) {
      ledgerOpen = ledgerChosen ?? root.clientWidth >= WIDE
      drawStage(ctx, { scene, season, inSeason, est, latestReport, lastResult, ended })
      const nav = root.querySelector('.sim-tabs')
      if (nav && (tabLeft || tabTop)) {
        nav.scrollLeft = tabLeft
        nav.scrollTop = tabTop
      }
      const body = top ? root.querySelector('.sim-side-body') : null
      if (body) body.scrollTop = top
      // The first time this card's board is opened, on the venue's first day.
      if (ctx.preview.day === 1 && !tourSeen(ctx.chat?.cardId) && !ctx.generating && !ended) setTimeout(startTour, 350)
    }
    drawnTab = activeTab
    // The curtain, while a turn is written.
    if (expanded && ctx.generating) {
      // In the stage, which stays in place while the board is drawn anew: the lantern swings on.
      const over = swapped ? swap.node : stage.node
      if (wait.node.parentNode !== over) over.append(wait.node)
      // With the story in sight beside it, a slip at the foot: the board can be looked over meanwhile.
      wait.node.classList.toggle('slip', swapped || (beside && !full))
      wait.start()
    } else {
      wait.stop()
      wait.node.remove()
    }
  }

  /** The other board: whose it is and the ways out of it, the app's own; under that its page. */
  function drawSwap(ctx, option) {
    const { book, preview } = ctx
    const short = root.classList.contains('full') || root.classList.contains('beside')
    const event = ctx.generating || atEnding(preview) ? null : boardEvent(preview, book)
    swap.head.replaceChildren(...[
      el('span', { class: 'sim-swap-name' }, [el('b', { text: option.name }), option.by && option.by !== option.name ? el('small', { text: option.by }) : null].filter(Boolean)),
      event && !preview.pending.chosen ? el('button', { type: 'button', class: 'sim-fold sim-swap-event', title: eventTitle(event), text: short ? t`有件事` : t`有件事等你拿主意`, onclick: () => { heartPick = ''; eventOpen = event.id; playSfx('tap'); refresh() } }) : null,
      swap.offers() > 1 ? el('button', { type: 'button', class: 'sim-fold', text: t`换盘面`, onclick: swap.ask }) : null,
      el('button', { type: 'button', class: 'sim-fold', text: t`用自带盘面`, onclick: () => { playSfx('tap'); swap.own() } }),
      ...windowButtons(short),
    ].filter(Boolean))
    swap.show(option, layout.beside() || layout.whole() ? 'page' : 'home')
  }

  /** Beside or under the story, the whole window, and put away. */
  function windowButtons(short) {
    return [
      ...(phone.matches ? [] : [
        layout.fits() && !layout.whole() ? layoutButton() : null,
        el('button', { type: 'button', class: 'sim-fold sim-icon', title: layout.whole() ? t`退出全屏` : t`经营全屏，收起对话`, 'aria-label': layout.whole() ? t`退出全屏` : t`经营全屏，收起对话`, html: layout.whole() ? LAYOUT_ICONS.less : LAYOUT_ICONS.full, onclick: () => { playSfx('tap'); layout.setFocus(layout.whole() ? '' : 'game') } }),
      ]),
      layout.whole() ? null : el('button', { type: 'button', class: 'sim-fold', 'aria-label': t`收起盘面`, text: short ? t`收起` : t`收起盘面`, onclick: () => { playSfx('tap'); shutBoard() } }),
    ]
  }

  /** 怎么玩 (sim-tour.js), from its first step. `before`: what the page does first to have the board in sight. */
  function startTour({ shows = null } = {}) {
    const ctx = getContext()
    if (!ctx?.preview || document.querySelector('dialog[open]')) return
    const { theme, look } = lookedAt(ctx.book)
    openSimTour({
      el, theme, look, card: ctx.chat?.cardId,
      steps: tourSteps({ book: ctx.book, preview: ctx.preview, moneyShown }),
      board: () => root,
      opens: tab => {
        if (shows) { shows(); shows = null }
        const upright = root.classList.contains('full')
        if (expanded && !tab && !(upright && ledgerOpen)) return
        expanded = true
        if (layout.focus() === 'chat') layout.setFocus('')
        selectedSlotId = eventOpen = ''
        if (tab) { activeTab = tab; ledgerChosen = true } else if (upright) ledgerChosen = false
        refresh()
      },
    })
  }

  return {
    root,
    refresh,
    /** A venue's story opened before its first turn: the walk round it, unless it was had for this card. */
    welcome(options) {
      if (!tourSeen(getContext()?.chat?.cardId) && !swap.pick()) startTour(options)
    },
    reset() {
      expanded = ledgerOpen = billOpen = queueOpen = deedsOpen = false
      ledgerChosen = null
      activeTab = 'counter'
      selectedSlotId = openSide = albumOpen = openPerson = storeOpen = eventOpen = sceneNow = clueSaid = ''
      cluePick = []
      for (const choices of [picked, eventWho]) for (const key of Object.keys(choices)) delete choices[key]
      if (served) {
        served = null
        serve.shut()
      }
      swap.drop()
      root.hidden = true
      layout.clear()
    },
    /** Put back into a page drawn anew: a page of another board's starts over there. */
    moved: () => swap.drop(),
    /** No venue on this page: the board goes, and what it did to the page's layout. */
    hide() {
      swap.drop()
      root.hidden = true
      layout.clear()
    },
    toggle() {
      if (expanded) shutBoard()
      else openBoard()
    },
    /** What the player pressed on a page of a card's or a plugin's (CicaTavern.simAct), done as from the board. → whether it was */
    async act(op) {
      if (op.op !== 'open_day') return pushOp(op, op.op === 'dismiss' ? 'tap' : 'qteGood')
      const ctx = getContext()
      if (!ctx?.preview || ctx.generating) return false
      if (typeof op.heartId === 'string') return submitDay(op.heartId)
      const last = applySimOps(ctx.base, ctx.book, [...ctx.ops, { op: 'open_day' }], { seedBase: ctx.chat.id, reveal: false, game: ctx.view }).finalists
      const heart = last?.length ? await askHeart(last) : null
      if (last?.length && (heart === null || getContext()?.chat.id !== ctx.chat.id)) return false
      return submitDay(heart)
    },
    open: openBoard,
    fold() {
      if (expanded) shutBoard()
    },
    /** For a button elsewhere that opens it: whether something waits for the player, and in words how things stand. */
    notice() {
      const ctx = getContext()
      if (!ctx?.preview) return null
      const { preview, book } = ctx
      const event = atEnding(preview) ? null : boardEvent(preview, book)
      const waiting = event && !preview.pending.chosen ? t`有件事等你拿主意：${eventTitle(event)}` : atEnding(preview) && !preview.endless ? t`结局：${endingName(preview.ending)}` : ''
      return { waiting: Boolean(waiting), title: [t`打开经营盘面`, waiting].filter(Boolean).join(' · ') }
    },
    isOpen: () => expanded,
    /** The venue as it looks now: what a fight over something there stands before, with no scene of the story's. */
    scene: () => sceneNow,
    /** The phone's back key: puts away what is on top, then the board where it is the whole screen. → whether it did */
    back() {
      if (!expanded || root.hidden || !root.classList.contains('full')) return false
      if (eventOpen || selectedSlotId || billOpen || queueOpen || deedsOpen) {
        eventOpen = ''
        closePops()
      } else if (ledgerOpen) {
        ledgerChosen = false
        refresh()
      } else shutBoard()
      return true
    },
  }
}
