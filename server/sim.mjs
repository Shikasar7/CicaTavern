// 模拟经营规则书与回合桥接 (plans/40): cards/<id>/sim.json.
// 规则书按卡存储，导出写进 extensions.cicatavern.sim；盘面快照存在每条回复节点的 node.sim，回滚与分支天然对齐。
// 历史消息保持原样不动，保证前缀缓存 100% 命中。
import path from 'node:path'
import { deedsOn } from '../web/shared/sim/deeds.js'
import { beastLines, dayWords, deedWords, houseLines, houseOn, houseRules } from './sim-house.mjs'
import { randomFrom, seedOf } from '../web/shared/game/dice.js'
import { cleanSimBook, simOn, ITEM_TIERS, SIM_ARCHETYPES, SIM_THEMES, BASIC_SLOT_KINDS } from '../web/shared/sim/archetypes.js'
import { mysteryOf, mysteryState } from '../web/shared/sim/mystery.js'
import { SIM_STATS, crewAt, crewOf, goneFrom, keeperLook, personOf, pairOf } from '../web/shared/sim/crew.js'
import { gradeName } from '../web/shared/sim/renown.js'
import { BASIC_EFFECT_IDS, SIM_SIZES, bondTierOf, moneyShown } from '../web/shared/sim/effects.js'
import { agendaOf } from '../web/shared/sim/calendar.js'
import {
  applySimOps,
  cleanSimOps,
  currentGoalOf,
  resolveSimBook,
  settleSimReply,
  simCastNames,
  simOnPath,
  simStateOf,
  simStateWrites,
  simulateEconomy,
} from '../web/shared/sim/engine.js'
import { boutGate, boutSpot, crewOfBout, fightsOn, wallNow } from '../web/shared/sim/bouts.js'
import { heartChoices, pendingEventOf } from '../web/shared/sim/events.js'
import { HEAT_AT, comingFor, didOf, heatOf, lodgerNow, shadowOf, shadowOpen } from '../web/shared/sim/shadow.js'
import { endingById } from '../web/shared/sim/endings.js'
import { gameView, innOf, partyBar, seenBy, settleBattle, sharesParty } from '../web/shared/sim/house.js'
import { fieldedOf, rulesOn } from '../web/shared/game/sheet.js'
import { factionById, factionOf, repOf, repTierOf } from '../web/shared/sim/factions.js'
import { readJsonFile, writeJson } from './store.mjs'

const RULES_EVERY = 8
const SIM_RULES_OPEN = '<经营规则>'

const SEASON_WORDS = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' }
const TIER_WORDS = { 1: '初识', 2: '熟稔', 3: '信赖', 4: '倾心', 5: '知己' }
const STAT_WORDS = { craft: '手艺', host: '待客', arms: '武艺', wits: '机灵' }
const STAR_WORDS = ['一星', '二星', '三星', '四星', '五星']
/** How many of those at the venue the model is told of each turn. */
const MOST_TOLD = 6
const ROLL_WORDS = { crit: '大成功', success: '成功', close: '险胜', fail: '失败' }

/** What an event came to, in words the model reads (events.js playEffects). */
function effectWords(book, effects) {
  const money = book.words?.money || '金币'
  const fame = book.words?.fame || '口碑'
  return (effects ?? []).map(effect => {
    if (effect.id === 'money') return effect.amount >= 0 ? `进账 ${moneyShown(book, effect.amount)} ${money}` : `破财 ${moneyShown(book, -effect.amount)} ${money}`
    if (effect.id === 'fame') return `${fame} ${effect.amount > 0 ? '+' : ''}${effect.amount}`
    if (effect.id === 'bond' && !effect.amount) return ''
    if (effect.id === 'bond') return `${effect.who}好感 ${effect.amount > 0 ? '+' : ''}${effect.amount}`
    if (effect.id === 'rep') return [`${effect.name}声望 ${effect.amount > 0 ? '+' : ''}${effect.amount}`, ...(effect.also ?? []).map(side => `${side.name}声望 ${side.amount > 0 ? '+' : ''}${side.amount}`)].join('、')
    if (effect.id === 'item') return `得了【${effect.name}】×${effect.amount}`
    if (effect.id === 'gear') {
      const item = (book.gear ?? []).find(one => one.id === effect.gear)
      return item?.slot === 'keep' ? `${item.who}把自己的信物「${item.name}」交给了掌柜，心结解开了（这是两个人之间最要紧的一刻，请好好写）` : `得了「${effect.name}」${item?.note ? `（${item.note}）` : ''}`
    }
    if (effect.id === 'blueprint') return `得了一张图纸，能打「${effect.name}」`
    if (effect.id === 'recipe') return `得了【${effect.name}】的方子`
    if (effect.id === 'relic') return `得了一块招牌「${effect.name}」`
    if (effect.id === 'beast') return effect.full ? `${effect.name}跟了来，可兽栏满了，看了看，自己走了` : `${effect.name}从今天起在店里住下`
    if (effect.id === 'dust') return `得了 ${effect.amount} 份${book.words?.dust || '星辉'}`
    if (effect.id === 'clue') return `查到「${effect.name}」（${effect.text}）`
    if (effect.id === 'core') return `得了一颗${book.words?.core || '星核'}（极少见的东西）`
    if (effect.id === 'token') return `得了 ${effect.amount} 张${book.recruit?.token || '招贤帖'}`
    if (effect.id === 'exp') return `${effect.who}长了见识${effect.level ? `，升到 ${effect.level} 级` : ''}`
    if (effect.id === 'join') return effect.waits ? `${effect.who}愿意来，可店里没有空床，先等着` : `${effect.who}留下来，从今天起在店里做事`
    if (effect.id === 'heat') return effect.amount ? `${book.ventures?.heat || '风声'} ${effect.amount > 0 ? '+' : ''}${effect.amount}` : ''
    if (effect.id === 'held') return `${effect.who}被扣下了，人还活着，等掌柜想办法`
    if (effect.id === 'caught') return effect.amount > 1 ? '掌柜又一次被带走' : '掌柜被带走关了两天，又放了回来'
    if (effect.id === 'shut') return `店里歇业 ${effect.days} 天`
    if (effect.id === 'heart') return `掌柜和${effect.who}把心意说开了，从此是两个人的事`
    if (effect.id === 'rest') return `${effect.who}要歇 ${effect.days} 天`
    if (effect.id === 'damage') return `${book.slots.find(slot => slot.id === effect.slot)?.name || '店里一处'}坏了，${effect.days} 天用不了`
    return ''
  }).filter(Boolean).join('、') || '没有什么变化'
}

const FOUGHT_WORDS = { won: '打赢了', lost: '打输了', fled: '没打过，脱身走了' }

/** One event chosen on or left alone this turn, as the model is told it. */
function eventLine(book, result) {
  if (result.ignored) return `事件「${result.title}」掌柜没有理会，由它去了；结果：${effectWords(book, result.effects)}。`
  const statWord = id => book.statWords?.[id] || STAT_WORDS[id]
  const by = result.check?.by === 'player'
    ? `，掌柜亲自出面（${statWord(result.check.stat)} ${result.check.value}）`
    : result.who ? `，派了${result.who}${result.check ? `（${statWord(result.check.stat)} ${result.check.value}）` : ''}` : ''
  const roll = result.check
    ? `；检定 ${result.check.roll}${result.check.modifier >= 0 ? '+' : ''}${result.check.modifier} = ${result.check.total}，难度 ${result.check.dc}，${ROLL_WORDS[result.check.tier]}`
    : ''
  if (result.builtin === 'spar') return `掌柜和${result.who}切磋了一场，点到为止：${FOUGHT_WORDS[result.fought?.over] ?? '没有分出胜负'}；结果：${effectWords(book, result.effects)}。`
  const fought = result.fought ? `，掌柜亲自动的手${result.fought.crew?.length ? `，带着${result.fought.crew.join('、')}一起` : ''}，对手是${result.fought.foes}，${FOUGHT_WORDS[result.fought.over] ?? ''}` : ''
  if (result.builtin === 'hunt') return `墙上的告示「${result.title}」${result.boss ? '（这是道上有名的头目，一直没人打得过，这一仗值得好好写）' : ''}${result.from ? `（${result.from}贴的）` : ''}：${result.fought || result.check?.by === 'player' ? '掌柜揭下来，自己去了' : `派了${result.who}去`}${fought}${roll}；结果：${effectWords(book, result.effects)}。${result.told ? `后文照这个写，可以写细，不要改事实：${result.told}` : ''}`
  return `事件「${result.title}」：掌柜选了${/「/.test(result.label) ? result.label : `「${result.label}」`}${fought || by}${roll}；结果：${effectWords(book, result.effects)}。${result.told ? `后文照这个写，可以写细，不要改事实：${result.told}` : ''}`
}

/** Who of the sides is in the venue: 「名字（阵营·档）」, the tier the venue stands at with their side. */
function guestWords(book, sim, guests) {
  return (guests ?? []).map(guest => {
    const faction = factionById(book, guest.faction)
    return faction ? `${guest.name}（${faction.name}·${repTierOf(repOf(sim, book, faction.id), book).name}）` : guest.name
  }).join('、')
}

/** The sides the venue's 声望 moved with this turn, as the model is told it. */
function repWords(book, before, after) {
  return (book.factions ?? [])
    .map(faction => {
      const was = repOf(before, book, faction.id)
      const now = repOf(after, book, faction.id)
      return now === was ? '' : `${faction.name} ${now > was ? '+' : ''}${now - was}（${repTierOf(now, book).name}）`
    })
    .filter(Boolean)
    .join('、')
}

/** The event that now waits on the board, as the model is told it: up to the choice, and no further. */
function waitingFor(sim, book) {
  const choices = heartChoices(sim, book)
  if (choices.length === 1) return choices[0]
  if (!choices.length) {
    const event = pendingEventOf(sim, book)
    return event?.builtin === 'heart' ? null : event
  }
  return { title: '向谁表明心意', text: '掌柜还没有选人，不要安排任何人单独留下', options: choices.map(event => ({ label: event.who })) }
}

function waitingLine(event) {
  const options = event.options.map((option, i) => `${i + 1}. ${option.label}`).join('；')
  return `接下来的事（等掌柜拿主意）：「${event.title}」${event.who ? `（${event.who}）` : ''}${event.text ? `：${event.text}` : ''}。写到这件事摆在掌柜面前为止，不要替掌柜选，也不要写出结果；盘面上的选项是：${options}。`
}

/** Someone who came to work this turn, as the model is told it: their star, side and post, what they are good at, the card's line on them. */
function hireWords(book, sim, name) {
  const person = personOf(book, name)
  const record = sim.staff?.[name]
  const lean = record ? [...SIM_STATS].sort((a, b) => record.stats[b] - record.stats[a])[0] : 'host'
  const about = [record ? book.recruit?.stars?.[record.star - 1] || STAR_WORDS[record.star - 1] : '', factionOf(book, name)?.name, person.role, `长于${book.statWords?.[lean] || STAT_WORDS[lean]}`].filter(Boolean).join('·')
  return `${name}（${about}）${person.note ? `：${person.note.replace(/。$/, '')}` : ''}`
}

/** What the 招贤帖 sent out this turn brought, as the model is told it. */
function hiresLine(book, sim, hires) {
  const fresh = [...new Set(hires.filter(hire => hire.kind === 'new').map(hire => hire.name))]
  // 收服: one tamed in the turn's fight (`foe`), or one of the party who now works at the venue as well.
  const tamed = hires.filter(hire => hire.kind === 'tame')
  const waits = [...new Set(hires.filter(hire => hire.kind === 'wait').map(hire => hire.name))]
  const again = [...new Set(hires.filter(hire => hire.kind === 'rank' && !fresh.includes(hire.name)).map(hire => hire.name))]
  return [
    fresh.length ? `今天来店里投工、已经留下做事的：${fresh.map(name => hireWords(book, sim, name)).join('；')}。${fresh.length > 2 ? '挑一两位写得细些，其余带过。' : ''}` : '',
    waits.length ? `想来做事、可店里没有空床，先等着的：${waits.join('、')}。` : '',
    again.length ? `店里原有的${again.join('、')}本事又进了一层。` : '',
    ...tamed.map(hire => (hire.foe
      ? `刚收服的${hire.foe}${hire.foe === hire.name ? '' : `（${hire.name}）`}留在店里做事了：${hireWords(book, sim, hire.name)}。`
      : `跟着掌柜的${hire.name}从今天起也在店里做事，出门同行的日子不在岗。`)),
    !fresh.length && !waits.length && !again.length && !tamed.length ? '帖子发出去，没等到肯留下的人。' : '',
  ].filter(Boolean).join('')
}

const HEAT_WORDS = [['seize', '拿人的文书已经写好了'], ['raid', '夜里有人盯着店'], ['search', '官府迟早要来搜店'], ['ask', '有人在打听这家店']]
const COMING_WORDS = { search: '官府要来搜店', raid: '有人要趁夜上门', seize: '官府要来拿人' }
const sideWords = list => (list ?? []).map(side => `${side.name}声望 ${side.amount > 0 ? '+' : ''}${side.amount}`)

/** 暗账 (shadow.js): what the night and the road came to, as the model is told it. */
function shadowLines(book, after, report) {
  const name = book.ventures?.name || '暗账'
  const money = amount => `${moneyShown(book, amount)} ${book.words?.money || '金币'}`
  const said = item => {
    const more = [...sideWords(item.rep), ...(item.bonds ?? []).map(one => `${one.who}好感 ${one.amount > 0 ? '+' : ''}${one.amount}`)]
    const tail = more.length ? `（${more.join('、')}）` : ''
    const hurt = item.hurt ? `，${item.hurt.who}受了伤，要歇 ${item.hurt.days} 天` : ''
    if (item.kind === 'run') return item.ok ? `${item.who}押的${item.name}平安到了，带回 ${money(item.money)}${tail}` : item.held ? `${item.who}押的${item.name}在路上被截，货没了，人被扣下${tail}` : `${item.who}押的${item.name}在路上被截，货没了，人脱身回来了${tail}`
    if (item.kind === 'job') {
      const got = [item.money ? money(item.money) : '', item.item ? `${item.item.name}×${item.item.count}` : '', item.debt ? `${book.debt?.name || '欠债'}减了 ${money(item.debt)}` : '', ...(item.gear ?? []).map(one => `「${one}」`)].filter(Boolean).join('、')
      return item.tier === 'fail' ? `夜里去「${item.name}」失了手（去的人：${item.crew.join('、')}），${item.held}没能回来，被扣下了${tail}` : `夜里去「${item.name}」${item.tier === 'win' ? '得了手' : '只得手一半'}（去的人：${item.crew.join('、')}），带回${got}${hurt}${tail}`
    }
    if (item.kind === 'rescue') return item.tier === 'fail' ? `夜里去接${item.who}没接成${hurt}` : `夜里把${item.who}接了回来（去的人：${item.crew.join('、')}）${hurt}`
    if (item.kind === 'off') return '夜里的事没去成，人手凑不齐'
    if (item.kind === 'back') return `被扣的${item.who}自己想办法回来了，没等到店里的人，心凉了半截`
    if (item.kind === 'left') return `被扣的${item.who}脱了身，没有再回店里`
    if (item.kind === 'due') return `外头传：${COMING_WORDS[item.what]}`
    if (item.kind === 'calm') return '要上门的人没有来，外头的闲话淡了'
    return ''
  }
  const lines = (report?.shadow ?? []).map(said).filter(Boolean)
  return lines.length ? [`${name}上的事：${lines.join('；')}。这些事见不得光：写气氛、人和后果，不要写货怎么做、怎么用。`] : []
}
/** Who is away, who sleeps upstairs under no name, how loud the talk is: where the shadow books stand. */
/** 悬赏 (shared/sim/bouts.js): what is on the wall, so people may talk of it: the first told whole, the rest by name. */
function wallLine(book, sim) {
  const all = wallNow(sim, book)
  if (!all.length) return []
  const [up, ...more] = all
  return [`店里墙上贴着一张悬赏告示「${up.event.title}」${up.bounty.from ? `（${up.bounty.from}贴的）` : ''}${up.left ? `，还挂 ${up.left} 天` : ''}：${up.event.text}${more.length ? `旁边还贴着${more.map(one => `「${one.event.title}」${one.bounty.boss ? '（这个是道上有名的头目，谁都想看有没有人敢揭）' : ''}`).join('、')}。` : ''}旁人可以议论，掌柜没有揭，就不要写成已经去了。`]
}

function shadowStands(book, sim) {
  if (!book.ventures || !shadowOpen(sim, book)) return []
  const { runs, held, done } = shadowOf(sim)
  const word = HEAT_WORDS.find(([what]) => heatOf(sim) >= HEAT_AT[what])?.[1]
  const lodger = lodgerNow(sim, book)
  const coming = comingFor(sim)
  const gone = [...runs.map(run => `${run.who}（押着${book.ventures.goods.find(one => one.id === run.id)?.name ?? '货'}在路上，第 ${run.day} 天回来）`), ...held.map(one => `${one.who}（被扣着，已经 ${sim.day - one.day} 天）`)]
  return [
    ...(gone.length ? [`不在店里的人：${gone.join('、')}。别写他们在店里。`] : []),
    ...(didOf(sim, 'runs') || didOf(sim, 'jobs') || Object.keys(done).length || heatOf(sim) ? [`${book.ventures.heat || '风声'} ${heatOf(sim)}/100${word ? `：${word}` : ''}${coming ? `，${COMING_WORDS[coming.what]}，就在这几天` : ''}。`] : []),
    ...(lodger ? [`${lodger.name}住在店里，没说名字，也没人知道 TA 是谁，不要提前说破。`] : []),
  ]
}

const KIND_WORDS = { venue: '这家店的结局', hidden: '少有人见过的结局', bad: '坏结局' }

/** The last chapter, as the model is asked for it (shared/sim/endings.js judgeEnding): which ending, the card's word on it, the numbers of the game. */
function endingBlock(book, ending) {
  const found = endingById(book, ending.id)
  const pair = ending.bond ? endingById(book, ending.bond.id) : null
  const { facts } = ending
  const money = book.words?.money || '金币'
  const numbers = [
    `开了 ${ending.day} 天`, `账上 ${moneyShown(book, facts.funds)} ${money}`, `${book.words?.fame || '口碑'} ${facts.fame} 级`, `店里 ${facts.crew} 人做事`,
    facts.debt === undefined ? '' : facts.debt ? `${book.debt?.name || '债'}还差 ${moneyShown(book, facts.debt)} ${money}` : `${book.debt?.name || '债'}的钱还清了`,
    facts.people.length ? `最亲近的是${facts.people.map(one => one.name).join('、')}` : '', facts.best ? `处得最好的是${facts.best}` : '', facts.worst ? `得罪最深的是${facts.worst}` : '',
  ].filter(Boolean).join('，')
  return [
    '<经营结局>',
    `这一局到了结局：「${ending.name}」（${KIND_WORDS[ending.kind] ?? KIND_WORDS.venue}）。${found?.text ?? ''}`,
    found?.epilogue ? `写法：${found.epilogue}` : '',
    pair ? `同时是和${pair.who}的结局：「${pair.name}」。${pair.text}${pair.epilogue ? `写法：${pair.epilogue}` : ''}` : '',
    `这一局：${numbers}。`,
    '这一轮写终章：从今天打烊接着写，把这个结局写完整，点到这一局里真正发生过的人和事，数字只当依据，不要罗列。写到收场为止，不要再起新的事，不要替掌柜决定以后还开不开店。',
    '</经营结局>',
  ].filter(Boolean).join('\n')
}

/** Who of the card can be a partner at the venue (web/shared/sim/engine.js simCastNames). */
export const cardCastNames = simCastNames

/** The stored book read with the card and the story's variables: the page's board reads it the same way (resolveSimBook). */
export const resolvedSimBook = resolveSimBook

/** The card's 游戏规则 as its venue sees them (shared/sim/house.js gameView). */
const viewOf = (sheet, gameBook) => (sheet && rulesOn(gameBook) ? gameView(sheet, gameBook, fieldedOf(sheet).map(member => member.name)) : null)

/** 收服进店: what a fight needs to know of the venue as the turn begins (encounter.js encounterSetup `inn`), or null. */
export function simInn(chat, parent, { simBook, card = null, path = [], gameBook = null, sheet = null } = {}) {
  const book = resolvedSimBook(simBook, card, parent?.state, { gameBook })
  return simOn(book) ? innOf(simStateOf(book, simOnPath(path), parent?.state, { seedBase: chat.id, game: viewOf(sheet, gameBook) }), book, { seedBase: chat.id }) : null
}

/**
 * 入队 (shared/sim/house.js partyBar): why the venue would not have someone join the party or the fight this turn, as
 * the board stood when the turn began: name → reason or ''. null on a card without a venue. The page asks the same of
 * the same board (web/app.js partyBarFor), so what it lets through is what is done here.
 */
export function simPartyBar(chat, parent, { simBook, card = null, path = [], gameBook = null } = {}) {
  const book = resolvedSimBook(simBook, card, parent?.state, { gameBook })
  if (!simOn(book)) return null
  const sim = simStateOf(book, simOnPath(path), parent?.state, { seedBase: chat.id })
  return barOf(sim, book)
}
/** `venue`: what the place is called where its staff and the party are the same people, for what the model is told; else ''. */
const barOf = (sim, book) => Object.assign(name => partyBar(sim, book, name), { venue: sharesParty(book) ? book.words?.venue || '店里' : '' })

/**
 * The same for what a reply's own marks bring into the party (game.mjs settledSheet): as the board stands once the
 * turn's operations and the reply are settled, so whoever came to stay this very turn may join. The next turn reads
 * this board as it begins (simPartyBar), and tells the model of whoever was turned away.
 */
export function settledPartyBar(rawBook, path, userNode, replyText, state, { card = null, chatId = 'sim', gameBook = null } = {}) {
  const { sim } = settledSim(rawBook, path, userNode, replyText, state, { card, chatId, gameBook })
  return sim ? barOf(sim, resolvedSimBook(rawBook, card, state, { gameBook })) : null
}

/**
 * 动手 (shared/sim/bouts.js): the fight a turn's operations say was fought on the venue's board, before any reply asked
 * for it: { gate, spot }, or null with none among them, or false for one the board has nothing of (gone, already done).
 */
export function simBout(chat, parent, simPayload, { simBook, card = null, path = [], gameBook = null } = {}) {
  const ops = Array.isArray(simPayload?.ops) ? simPayload.ops : []
  const op = cleanSimOps(ops.filter(one => one?.op === 'bout'))[0]
  if (!op) return null
  const book = resolvedSimBook(simBook, card, parent?.state, { gameBook })
  if (!simOn(book) || !fightsOn(book) || ops.some(one => one?.op === 'open_day')) return false
  const start = simStateOf(book, simOnPath(path), parent?.state, { seedBase: chat.id })
  const { sim } = applySimOps(start, book, ops.filter(one => one?.op !== 'bout'), { seedBase: chat.id })
  const gate = boutGate(sim, book, op)
  const crew = crewOfBout(sim, book, op)
  return gate && crew ? { gate, spot: boutSpot(op), crew } : false
}

/** Who the turn's block names as being at the venue: in today or the next day, newly come, or whose event it is. */
export const simPeople = turn => [...new Set([
  ...(turn?.before?.guests ?? []).map(guest => guest.name), ...(turn?.after?.guests ?? []).map(guest => guest.name),
  ...(turn?.hires ?? []).map(hire => hire.name), ...(turn?.events ?? []).map(result => result.about ?? ''), turn?.waiting?.who ?? '',
].filter(Boolean))]

/**
 * 处理玩家发来的一轮经营操作（在创建 userNode 前执行）。
 * 返回 null 表示该卡未启用模拟经营。
 * @param sheet, battle - 游戏规则: the sheet with this turn's own operations done, and the fight this turn settled
 *   (engine.mjs gameTurn). `gameOps` of what comes back is for the caller to do to that sheet.
 */
export function simTurn(chat, parent, input, simPayload, { simBook, card = null, path = [], gameBook = null, sheet = null, battle = null } = {}) {
  const book = resolvedSimBook(simBook, card, parent?.state, { gameBook })
  if (!simOn(book)) return null

  const view = viewOf(sheet, gameBook)
  const migration = {}
  const before = simStateOf(book, simOnPath(path), parent?.state, { seedBase: chat.id, game: view, migration })
  const rawOps = Array.isArray(simPayload?.ops) ? simPayload.ops : []
  // 收服进店 and 不打不相识 (house.js): what the turn's fight comes to here, before anything done on the board.
  const began = battle ? structuredClone(before) : before
  const fought = battle ? settleBattle(began, book, battle, { seedBase: chat.id }) : { hires: [] }
  const applied = applySimOps(began, book, rawOps, { seedBase: chat.id, game: view, battle })
  // The change from converting an old debt belongs to this turn, even without a board action.
  const prior = migration.refund ? { ...before, funds: before.funds - migration.refund } : before
  const writes = applied.done.length || battle || migration.refund ? simStateWrites(book, parent?.state ?? {}, applied.sim, prior) : []

  // 若玩家在 2D 盘面提交了操作或点了【开张营业】，但输入框没打字，自动生成一句顺畅的剧情行动描述
  const trimmed = String(input ?? '').trim()
  let effectiveInput = trimmed
  if (!effectiveInput && applied.done.length) {
    const venue = book.words?.venue || '铺面'
    // An event chosen on is what the player did too (its outcome is the model's to tell, from the summary).
    const chose = (applied.events ?? []).filter(result => !result.ignored).map(result => `对「${result.title}」${result.label}`)
    // What a note asks of the model is not for the player to have said.
    const brief = [...chose, ...applied.notes.map(note => note.replace(/（请写[^）]*）/g, '').replace(/后文照这个写[\s\S]*$/, '').replace(/。[^。]*请(写|好好写)[^。]*$/, ''))].slice(0, 2).join('，')
    effectiveInput = applied.openedDay
      ? houseOn(book) ? `（在${venue}忙了一天${brief ? `：${brief}` : ''}。天黑掌灯，客人一位位进来，直到打烊。）` : `（在${venue}${brief ? `${brief}，随后` : ''}挂牌开张迎客，打理今日生意。）`
      : `（在${venue}${brief || '打理日常庶务'}。）`
  }

  // 抽取今日经营随机事件或好感突破事件（仅在点击开张跨天时触发，种子固定防刷档）
  let drawnEvent = ''
  if (applied.openedDay) {
    const rand = randomFrom(seedOf('sim-story-event', chat.id, parent.id, String(before.day)))
    const report = applied.sim.lastReport
    if (report?.ending) {
      // The last chapter has the turn to itself (endingBlock).
    } else if (report?.goalResult) {
      const g = report.goalResult
      drawnEvent = g.passed
        ? `【阶段考核达成】今日是「${g.label}」截止之日，账面充裕顺利交纳了 ${moneyShown(book, g.fee)} ${book.words?.money || '金'}，声望大振！`
        : g.mild
        ? `【税银没交上】今日「${g.label}」差了一截（该有 ${moneyShown(book, g.target)} ${book.words?.money || '金'}）${g.rescueBy ? `，【${g.rescueBy}】把自己攒的 ${moneyShown(book, g.rescue)} ${book.words?.money || '金'}塞了过来` : ''}。丢的是脸面，店不会因为这个没了。`
        : `【经营危机】今日「${g.label}」资金未能凑足目标（${moneyShown(book, g.target)} ${book.words?.money || '金'}）${g.rescueBy ? `，危急关头【${g.rescueBy}】主动拿出私房积蓄替你垫付了 ${moneyShown(book, g.rescue)} ${book.words?.money || '金'}解围` : '，债主或管事登门施压，气氛紧绷'}。`
    } else if (applied.unlocks.length) {
      const u = applied.unlocks[0]
      drawnEvent = u.kind === 'relic'
        ? `【羁绊至深】与【${u.who}】情谊深厚，对方郑重赠予了镇店信物「${u.name}」！`
        : `【独门倾授】与【${u.who}】越发投契，对方主动献出了私藏秘方「${u.name}」！`
    } else if (!applied.sim.pending && rand() < 0.55) {
      // 优先检查今日驻场角色是否有专属事件，否则从通用经营事件池抽取
      const activeStaff = before.slots.flatMap(crewAt)
      const staffPool = (book.cast ?? [])
        .filter(c => activeStaff.includes(c.name) && c.events?.length)
        .flatMap(c => c.events.map(e => `（${c.name}驻场期间）${e}`))
      const pool = [...staffPool, ...(book.moods ?? [])]
      if (pool.length) drawnEvent = pool[Math.floor(rand() * pool.length)]
    }
  }

  return {
    book,
    before,
    after: applied.sim,
    ops: applied.done,
    notes: applied.notes,
    openedDay: applied.openedDay,
    seedBase: chat.id,
    report: applied.openedDay ? applied.sim.lastReport : null,
    drawnEvent,
    // 事件抉择 (events.js): what came of the events chosen on or left alone this turn, and the one now waiting.
    events: applied.events ?? [],
    // 招募 (staff.js): whom the 招贤帖 of this turn brought.
    hires: [...fought.hires, ...(applied.hires ?? [])],
    // 背包互通: what the moves between the store and the bag are to the sheet, and what of it the turn went by.
    gameOps: applied.gameOps ?? [],
    seen: applied.done.length || battle ? seenBy(view, applied.done) : null,
    waiting: waitingFor(applied.sim, book),
    writes,
    input: effectiveInput,
  }
}

/** 悬案 (mystery.js): the whole of it, for the model to write by and keep to itself; what the keeper knows so far. */
function mysteryRules(book, sim) {
  const mystery = mysteryOf(sim, book)
  if (!mystery) return []
  const { clues, links, done } = mysteryState(sim, mystery)
  const known = [...clues, ...links].filter(one => one.got).map(one => one.name)
  return [
    `- 店里有一桩旧事「${mystery.name}」，掌柜想弄明白：${mystery.ask}${done ? '如今已经水落石出。' : ''}`,
    ...(mystery.truth ? [done ? `  底细：${mystery.truth}` : `  底细只有你知道：${mystery.truth}掌柜还没有查到的，不要说破，也不要让旁人说破；可以在动作和闲话里露一点影子，前后对得上就好。该揭开的时候，盘面上的事件会揭开。`] : []),
    ...(known.length ? [`  掌柜已经知道的：${known.join('、')}。`] : []),
  ]
}

function simRulesBlock(book, sim = null) {
  const money = book.words?.money || '金币'
  const fame = book.words?.fame || '口碑'
  const venue = book.words?.venue || '铺面'
  const look = keeperLook(sim, book)
  return [
    SIM_RULES_OPEN,
    `这个故事开启了 2D 模拟经营（${venue}）：每日收支、库房存货、培育天数和好感加成均由应用精确计算，你只负责写生动的人物互动、顾客百态与事件剧情。`,
    `- 玩家每轮在经营盘面上的操作和账单已总结在 <本轮经营纪要> 中，请将其自然融入正文描写，不要在正文里罗列生硬的系统账本数字。`,
    `- 若玩家本轮没有点开张结算（显示为「当日时段内自由交谈」），则时间留在当天，专注回应玩家与角色的对话或眼前的事，不要擅自快进到第二天。`,
    `- <本轮经营纪要> 里写着「接下来的事（等掌柜拿主意）」时，把这件事写到摆在掌柜面前为止就停：不替掌柜选，不写结果，选项在盘面上。掌柜选了以后，纪要会写明检定和结果，照着写，不要改结果。`,
    ...(houseOn(book) ? houseRules(book) : []),
    ...(look ? [`- 掌柜就是玩家，样子是：${look.say || look.name}。玩家自己的人设里写了长相或性别的，以人设为准。`] : []),
    ...(book.recruits?.length ? ['- 谁在店里做事由盘面决定：<本轮经营纪要> 写明了谁来投工、谁留下、谁被辞退，才有这回事；不要在正文里自己让人入伙或离开。'] : []),
    `- 故事中若因剧情抉择显著提升了${fame}，可在回复末尾附 【经营|口碑|+2】；若剧情里角色或奇客额外赠予了特殊藏品/食材，可附 【奇物|物品名|标签】（没有就不写；${money}已由程序结算，无需手算）。`,
    ...(book.calendar?.length || book.notices?.length ? ['- 纪要里的「日程」是已经定下的日子：到了哪天才写哪天的事，没到的可以让人提起，不要提前发生，也不要自己编别的节日和告示。剧情里掌柜和某人约定了几天后见面，就在回复末尾附 【约定|名字|第N天】（十四天以内，一次一人；没约就不写）。'] : []),
    ...mysteryRules(book, sim),
    '</经营规则>',
  ].join('\n')
}

/** 日程 of today and the next three days, as the model is told it (the player's own notes are not its business). */
function agendaWords(book, sim, seedBase = 'sim') {
  const said = item => {
    if (item.kind === 'goal') return item.big ? '季末大考' : '考核'
    if (item.kind === 'debt') return `${item.name}到期`
    if (item.kind === 'date') return item.by === 'them' ? `${item.who}想约掌柜见面，掌柜还没答应` : item.done ? '' : `掌柜和${item.who}有约`
    if (item.kind === 'birthday') return `${item.who}的生辰`
    if (item.kind === 'follow') return item.shadow ? COMING_WORDS[item.shadow] : item.hint
    if (item.kind === 'run') return `${item.who}押货回来`
    if (item.kind === 'event') return item.title
    return ['festival', 'auction', 'peddler', 'lockdown', 'notice'].includes(item.kind) ? `${item.name}${item.note ? `（${item.note}）` : ''}` : ''
  }
  const days = new Map()
  for (const item of agendaOf(sim, book, { seedBase })) {
    const day = Math.max(item.day, sim.day)
    const word = (item.to ?? item.day) >= sim.day && day <= sim.day + 3 ? said(item) : ''
    if (word) days.set(day, [...(days.get(day) ?? []), word])
  }
  return days.size ? `日程：${[...days].map(([day, words]) => `${['今天', '明天', '后天'][day - sim.day] ?? `第 ${day} 天`}：${words.join('、')}`).join('；')}。` : ''
}

/** 生成拼入本轮玩家 prompt 的 `<经营规则>` 与 `<本轮经营纪要>`。 */
export function simPrompt(turnInfo, recentNodes = []) {
  if (!turnInfo) return ''
  const { book, before, after, ops, notes, openedDay, report, drawnEvent, events = [], hires = [], waiting = null } = turnInfo
  const recentUsers = recentNodes.filter(n => n.role === 'user').slice(-RULES_EVERY)
  const hasRulesRecently = recentUsers.some(n => String(n.prompt ?? '').includes(SIM_RULES_OPEN))
  const parts = []
  if (!hasRulesRecently) parts.push(simRulesBlock(book, after))

  const money = book.words?.money || '金币'
  const venue = book.words?.venue || '铺面'
  const season = SEASON_WORDS[before.season] || '春'
  const goal = currentGoalOf(book, after.day)

  if (!ops.length) {
    const staffLine = before.slots
      .filter(s => s.staff)
      .map(s => `${crewAt(s).join('和')}在${book.slots.find(x => x.id === s.id)?.name || '店内'}`)
      .join('、')
    parts.push([
      '<当前铺面>',
      `${venue} · ${season}第 ${before.day} 天（${houseOn(book) ? dayWords(book, before, turnInfo.seedBase) : before.weather?.name || '晴'}）｜账面 ${moneyShown(book, before.funds)} ${money}${staffLine ? `｜当前排班：${staffLine}` : ''}。`,
      '（本轮玩家未推进打烊跨天，属于当日时段内的自由交谈与互动。）',
      ...(hires.length ? [hiresLine(book, after, hires)] : []),
      ...(repWords(book, before, after) ? [`各方对店里的态度变了：${repWords(book, before, after)}。`] : []),
      ...(before.guests?.length ? [`今天店里的客人：${guestWords(book, before, before.guests)}。`] : []),
      ...shadowStands(book, after), ...wallLine(book, after), ...beastLines(book, after),
      ...(waiting ? [`还有一件事等掌柜拿主意：「${waiting.title}」，选项在盘面上；别替掌柜决定，也别写出结果。`] : []),
      ...(agendaWords(book, after, turnInfo.seedBase) ? [agendaWords(book, after, turnInfo.seedBase)] : []),
      '</当前铺面>',
    ].join('\n'))
    return parts.join('\n\n')
  }

  const lines = [
    '<本轮经营纪要>',
    `时间：${venue} · ${season}第 ${before.day} 天（${houseOn(book) ? dayWords(book, before, turnInfo.seedBase) : `${before.weather?.name || '晴'}：${before.weather?.note || ''}`}）`,
  ]
  if (notes.length) {
    lines.push(`玩家今日运营：${notes.join('；')}。`)
  }
  if (openedDay && report) {
    const house = houseOn(book) && report.patrons
    if (house) lines.push(...houseLines(book, report))
    const multHighlights = (report.steps ?? [])
      .filter(s => s.kind === 'mult' || s.kind === 'add')
      .map(s => s.kind === 'mult' ? `${s.label} ×${s.mult}` : `${s.label} +${moneyShown(book, s.delta)}`)
      .slice(0, 4)
      .join('、')
    const soldText = !house && report.soldItems?.length
      ? `售出${report.soldItems.map(i => `${i.star > 1 ? `${'★'.repeat(i.star)}` : ''}${i.name}×${i.count}`).join('、')}，`
      : ''
    lines.push(
      `打烊账单：${soldText}${multHighlights ? `触发加成（${multHighlights}），` : ''}今日净入 ${moneyShown(book, report.earned)} ${money}，现存 ${moneyShown(book, after.funds)} ${money}`
        + `${goal ? `（距「${goal.label}」剩 ${goal.daysLeft} 天，目标 ${moneyShown(book, goal.target)} ${money}）` : ''}。`,
    )
    if (report.wages) {
      lines.push(report.wages.paid < report.wages.wages
        ? `工钱没发齐：该发 ${moneyShown(book, report.wages.wages)} ${money}，只发了 ${moneyShown(book, report.wages.paid)} ${money}，伙计们有怨气${report.wages.left ? `，${report.wages.left}收拾东西走了` : ''}。`
        : `给伙计发了工钱 ${moneyShown(book, report.wages.paid)} ${money}。`)
    }
    if (report.matured?.length) {
      lines.push(`新近出炉：${report.matured.map(m => `${m.slotName}的【${m.itemName}】已就绪`).join('；')}。`)
    }
  }
  if (hires.length) lines.push(hiresLine(book, after, hires))
  lines.push(...shadowLines(book, after, report), ...shadowStands(book, after), ...wallLine(book, after), ...beastLines(book, after))
  for (const who of report?.movedIn ?? []) lines.push(`空出了床位，${who}搬进来，从明天起在店里做事。`)
  if (report?.turned) lines.push(`本来要出的事「${report.turned.title}」，被${report.turned.who}挡在门外了。`)
  if (report?.grade) lines.push(`店的名头升了一步：从今天起，这家店在别人嘴里是「${gradeName(book, report.grade)}」（原来是「${gradeName(book, report.grade - 1)}」）。${report.gradeGives?.some(give => give.id === 'rank') ? '从今天起有门路学更难得的方子了。' : ''}请写一小段让人看得见的变化，比如谁先改了口、门口多了什么。`)
  for (const pair of report?.pairUps ?? []) {
    const note = pairOf(book, ...pair.who)?.note
    lines.push(`${pair.who.join('和')}在${book.slots.find(slot => slot.id === pair.slotId)?.name || '店里'}一起忙久了，${pair.mended ? '原来合不来，如今磨合过来了' : pair.level > 1 ? '成了不用开口的老搭档' : '有了默契'}${note ? `（${note}）` : ''}。`)
  }
  if (report?.levelUps?.length) lines.push(`长了本事的：${report.levelUps.map(up => `${up.name}升到 ${up.level} 级`).join('、')}。`)
  // Everyone while they are few; of a fuller house those at work first, then those who like the keeper best.
  const crew = crewOf(after, book).filter(person => !goneFrom(after, person.name))
  const onDuty = new Set([...before.slots, ...after.slots].flatMap(crewAt))
  const told = crew.length <= MOST_TOLD || !book.recruits?.length
    ? crew
    : [...crew].sort((a, b) => Number(onDuty.has(b.name)) - Number(onDuty.has(a.name)) || (after.cast?.[b.name]?.bond ?? 0) - (after.cast?.[a.name]?.bond ?? 0)).slice(0, MOST_TOLD)
  const castSummary = told
    .map(c => {
      const st = after.cast?.[c.name]
      if (!st) return ''
      const reached = bondTierOf(st.bond, book)
      const tierName = reached.name || TIER_WORDS[reached.tier] || '初识'
      return `${c.name}（${tierName} ${st.bond}${st.energy <= 1 ? '·略疲惫' : st.inspired ? '·心情极佳' : ''}）`
    })
    .filter(Boolean)
    .join('、')
  if (castSummary) lines.push(`店内人物状态：${castSummary}。`)
  if (before.guests?.length) lines.push(`今天店里的客人：${guestWords(book, after, before.guests)}。`)
  if (openedDay && after.guests?.length) lines.push(`第二天上门的客人：${guestWords(book, after, after.guests)}。`)
  const repMoved = repWords(book, before, after)
  if (repMoved) lines.push(`各方对店里的态度变了：${repMoved}。`)
  for (const result of events) lines.push(eventLine(book, result))
  if (waiting && (openedDay || events.length)) lines.push(waitingLine(waiting))
  else if (waiting) lines.push(`还有一件事等掌柜拿主意：「${waiting.title}」，选项在盘面上；别替掌柜决定，也别写出结果。`)
  if (book.debt && after.debt > 0 && openedDay) lines.push(deedsOn(book) ? deedWords(book, after) : `${book.debt.name}：还欠${book.debt.to ?? ''} ${moneyShown(book, after.debt)} ${money}，${after.day <= book.debt.due ? `第 ${book.debt.due} 天到期` : '已经过期'}。`)
  if (ops.some(op => op.op === 'continue')) lines.push('上一局已经有了结局，掌柜决定接着把店开下去：从结局之后的日子接着写，人和事都照旧，不要推翻结局。')
  const dates = agendaWords(book, after, turnInfo.seedBase)
  if (dates) lines.push(dates)
  if (drawnEvent) {
    lines.push(`今日焦点事件：${drawnEvent} —— 请将今日经营景象、人物互动与该事件自然串联写进剧情，并在结尾留出合理的应对余地。`)
  }
  lines.push('</本轮经营纪要>')
  parts.push(lines.join('\n'))
  if (report?.ending && after.ending) parts.push(endingBlock(book, after.ending))
  return parts.join('\n\n')
}

/**
 * 回复写完落盘时，计算最终保存进 `node.sim` 的快照。
 * The turn's operations are played once more from where simTurn played them: the board on the path and the variables
 * of the reply the turn continues (`path.at(-1).state`), never the variables as they are after the reply, which
 * already hold what the turn wrote (played from those, the money is spent twice and what it paid for is dropped).
 * The same start, operations and seed give the same board, so a reply made again settles the same. What the reply
 * itself then did to the bound variables (money, bonds) is read from `finalState`.
 * @param path - the story up to the reply the turn continues.
 */
export function settledSim(rawBook, path, userNode, replyText, finalState, { card = null, chatId = 'sim', gameBook = null } = {}) {
  const began = path.at(-1)?.state ?? null
  const book = resolvedSimBook(rawBook, card, began, { gameBook })
  if (!simOn(book)) return { sim: null, writes: [] }
  // The rules as the venue saw them when the turn was taken (userNode.simSeen), not as they are after it.
  const seen = userNode?.simSeen
  const before = simStateOf(book, simOnPath(path), began, { seedBase: chatId, ...(seen ? { game: seen } : {}) })
  if (userNode?.battle) settleBattle(before, book, userNode.battle, { seedBase: chatId })
  const applied = applySimOps(before, book, userNode?.simOps ?? [], { seedBase: chatId, game: seen ?? null, battle: userNode?.battle ?? null })
  const settled = settleSimReply(applied.sim, book, replyText)
  // 若本轮模型自己在 MVU <state> 里更新了绑定的金钱或好感度（比如剧情对话加了 3 点好感），将其吸纳进 node.sim
  // Read with the book as the next turn will read it (from these variables): one the reply wrote for the first time
  // (the opening had no money yet) is bound from here on.
  const synced = simStateOf(resolvedSimBook(rawBook, card, finalState, { gameBook }), settled, finalState, { seedBase: chatId })
  return { sim: synced, writes: [] }
}

const SIM_CARD_READ = 6000
const SIM_LORE_READ = 2200

/** What the requests for a venue's parts read of a card (sim-write.mjs): what it says of itself, its people, and as much of its worldbook as fits. */
export function simCardText(card, state = null) {
  const entries = (card.book?.entries ?? []).filter(entry => entry.enabled !== false && !/<%|@@/.test(String(entry.content ?? '')))
  return [
    `${card.name}`, card.description, card.personality, card.scenario,
    `人物：${cardCastNames(card, state).join('、')}`,
    ...entries.map(entry => `【${entry.comment || (entry.keys ?? [])[0] || ''}】${String(entry.content ?? '').slice(0, 400)}`),
  ].filter(Boolean).join('\n')
}

/** 构造让辅助模型读角色卡并为其量身定制 2D 模拟经营规则书的请求。 */
export function suggestSimRequest(card, state = null) {
  const entries = (card.book?.entries ?? []).filter(entry => entry.enabled !== false)
  const lore = entries.map(entry => entry.content).join('\n').slice(0, SIM_LORE_READ)
  const story = [card.description, card.personality, card.scenario, card.firstMes, lore].filter(Boolean).join('\n\n').slice(0, SIM_CARD_READ)
  const roster = cardCastNames(card, state)
  const content = `读这张角色卡，为它量身定制一套 2D 模拟经营玩法配置。只输出一个 JSON 对象，不要别的文字：
{
  "archetype": "estate",
  "theme": "ink",
  "words": { "venue": "场地名", "money": "货币名", "fame": "口碑名", "ap": "行动点名", "relic": "招牌名", "openBtn": "开张按钮文字" },
  "goals": { "enabled": true, "everyDays": 7, "label": "定期考核或交租的名目" },
  "slots": [
    { "id": "slot-1", "name": "房间或地块名", "kind": "service", "unlocked": true, "icon": "🏮" },
    { "id": "slot-2", "name": "培育或采集处", "kind": "grow", "unlocked": true, "icon": "🌱" },
    { "id": "slot-3", "name": "加工或整修坊", "kind": "craft", "unlocked": true, "icon": "🔨" },
    { "id": "slot-4", "name": "待扩建高级区域", "kind": "service", "unlocked": false, "unlockCost": 260, "icon": "🎭" }
  ],
  "catalog": [
    { "id": "raw-1", "name": "基础原料或待修奇物名", "kind": "crop", "tier": "cheap", "days": 1, "tags": ["标签1"], "note": "一句话风味" },
    { "id": "prod-1", "name": "精制成品或名曲名菜", "kind": "product", "from": "raw-1", "tier": "fine", "days": 1, "tags": ["标签1"], "note": "一句话风味" }
  ],
  "relics": [
    { "id": "relic-1", "name": "镇店招牌或摆件名", "note": "一句话说明", "starter": true, "effects": [{ "id": "add_base", "size": "small", "tag": "标签1" }] }
  ],
  "cast": [
    {
      "name": "角色名",
      "role": "店内身份",
      "specialty": "标签1",
      "likes": ["标签1", "标签2"],
      "tier2Effect": { "id": "add_base", "size": "small", "tag": "标签1" },
      "tier3Effect": { "id": "mult_tag", "size": "medium", "tag": "标签1" },
      "tier3Recipe": "好感达信赖时倾授的独门产物名",
      "tier4Effect": { "id": "quality_up", "size": "medium" },
      "tier5Relic": { "name": "满好感赠予的镇店信物名", "note": "一句话说明" },
      "events": ["该角色在店内驻场时可能触发的一句剧情引子"]
    }
  ],
  "events": ["贴合这张卡世界观的日常经营随机事件引子，一句话一条"]
}

要求：
- archetype 从 ${SIM_ARCHETYPES.join('、')} 里选最贴合这张卡的（estate 楼阁/客栈/青楼/宗门/事务所排班养成；farm 种田/牧场/药园/荒岛工坊；pawn 当铺/古董/星际黑市鉴定交易；bistro 酒馆/小食堂/咖啡厅/炼金铺）。
- theme 从 ${SIM_THEMES.join('、')} 选（ink 古风绀金、meadow 田园暖木、neon 科幻霓虹、warm 琥珀暖灯）。
- slots 写 5 到 7 个（前 4 个 unlocked 为 true，至少包含 1 个 service 营业槽、1 个 grow 培育/采集槽、1 个 craft 加工/整修槽；后 1~3 个 unlocked 为 false 待扩建），kind 只能是 ${BASIC_SLOT_KINDS.join('、')}。
- catalog 写 6 到 10 样贴合世界观的产物：3~5 个基础品（kind 为 crop 或 pawn，days 1~4，tier 从 ${ITEM_TIERS.join('、')} 选）和 3~5 个高溢价加工成品（kind 为 product，from 填上面某个基础品的 id）。tags 用 2~4 个贯穿全表的短标签（如 佳酿、曲艺、古董、科技、灵草），让角色专长和招牌能联动。
- relics 写 4 到 5 件镇店摆件（第 1 件 starter 为 true，其余 starter 为 false），effects 的 id 只能从 ${BASIC_EFFECT_IDS.join('、')} 选，size 从 ${SIM_SIZES.join('、')} 选。
- cast 为卡里的核心角色（${roster.length ? `优先包含：${roster.join('、')}` : '从卡里提炼 1~4 位主要角色'}）配置驻场专长与好感奖励。
- events 写 3 到 5 条贴合卡世界观的客人或突发小事引子，不替玩家做决定。

角色卡内容：
${story}`
  return { system: '你是 2D 模拟经营玩法策划，只输出合法的 JSON 对象。', messages: [{ role: 'user', content }] }
}

/** 解析辅助模型返回的定制经营配置，经 cleanSimBook 清洗与 30 日经济模拟器自动校准。 */
export function parseSimSuggestion(text) {
  const answer = String(text ?? '').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, '')
  const start = answer.indexOf('{')
  const end = answer.lastIndexOf('}')
  if (start < 0 || end < start) return null
  let found
  try {
    found = JSON.parse(answer.slice(start, end + 1))
  } catch {
    return null
  }
  if (!found || typeof found !== 'object') return null
  // The proposal is what gets saved: the names and bindings read from the card as it is played are left out of it.
  return simulateEconomy({ ...found, level: 'on' }, { days: 30, calibrate: true }).book
}

/** 管理 `cards/<id>/sim.json` 的持久化存储（与 createRulebooks 完全对称）。 */
export function createSimbooks(store) {
  const file = cardId => path.join(store.dirs.cards, cardId, 'sim.json')
  const locks = new Map()

  async function read(cardId) {
    // A card that is not there has no book (404), and none is written for it.
    await store.getCard(cardId)
    const saved = await readJsonFile(file(cardId), null)
    return cleanSimBook(saved)
  }

  function change(cardId, patch) {
    const previous = locks.get(cardId) ?? Promise.resolve()
    const run = previous.then(async () => {
      const current = await read(cardId)
      const delta = typeof patch === 'function' ? await patch(current) : patch
      const merged = { ...current, ...(delta && typeof delta === 'object' ? delta : {}) }
      let book = cleanSimBook(merged)
      if (delta?.calibrate && book.level === 'on') {
        book = simulateEconomy(book, { days: 30, calibrate: true }).book
      }
      await writeJson(file(cardId), book)
      return book
    })
    locks.set(cardId, run.catch(() => {}))
    return run
  }

  async function inherit(fromId, toId) {
    const saved = await readJsonFile(file(fromId), null)
    if (!saved) return
    await writeJson(file(toId), cleanSimBook(saved))
  }

  async function portable(cardId) {
    const saved = await readJsonFile(file(cardId), null)
    if (!saved) return null
    const clean = cleanSimBook(saved)
    return clean.level === 'on' ? clean : null
  }

  /** A book a card's file brings, as the file `arrive` would make of it. */
  const asFile = incoming => Buffer.from(JSON.stringify(cleanSimBook(incoming), null, 2))
  async function arrive(cardId, incoming) {
    if (incoming && !(await readJsonFile(file(cardId), null))) {
      await writeJson(file(cardId), cleanSimBook(incoming))
    }
  }

  /** The book a card pack brings, whole, over the one the card has. */
  function replace(cardId, incoming) {
    const run = (locks.get(cardId) ?? Promise.resolve()).then(() => writeJson(file(cardId), cleanSimBook(incoming)))
    locks.set(cardId, run.catch(() => {}))
    return run
  }

  return { read, change, inherit, portable, arrive, asFile, replace }
}
