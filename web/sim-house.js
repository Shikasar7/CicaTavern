// @ts-check
// The board of a venue that makes by the batch and sells by the guest (web/shared/sim/yield.js, patrons.js, deeds.js,
// next.js): the 下一步 plate, what opens at a place (its 单子, its 菜单), the 地契, the store by kinds, and how the day is
// reckoned. web/sim-board.js draws the rest and calls here only for such a card. `tools`: { el, push, goodOf }.
import { t } from '/i18n.js'
import { collectSimBonuses, moneyShown } from '/shared/sim/effects.js'
import { canWork, crewAt, crewOf, seatsOf } from '/shared/sim/crew.js'
import { costFor, daysAt, recipesFor } from '/shared/sim/engine.js'
import { deedsNow, deedsOn } from '/shared/sim/deeds.js'
import { nextSteps } from '/shared/sim/next.js'
import { agingOf, almsFit, almsMost, almsRoom, autoLot, fillMenus, freshDays, keepsOf, kindsOpen, lotMost, lotRoom, lotWorth, menuAt, mixForDay, patronsOn, pieceWorth, seatsAt, sellable, sharesOf } from '/shared/sim/patrons.js'
import { givesOf, gradeName, nextGrade } from '/shared/sim/renown.js'
import { baggable } from '/shared/sim/house.js'
import { batchAt, batchOn, batchPlan, fitsPlace, makeable, mayUndo, plotsAt, potFor, staffed, stuffFor } from '/shared/sim/yield.js'
import { countOf } from '/shared/sim/stock.js'
import { givenToday } from '/shared/sim/dossier.js'
import { tuned } from '/shared/sim/tune.js'
import { SPICE, spicesAt, stuffOf } from '/shared/sim/stuff.js'
import { beastDef, penRoom, pensUsed } from '/shared/sim/beasts.js'
import { forgeReady, forgeState } from '/sim-forge.js'
import { pledgeAsk } from '/sim-ledger.js'

/** Whether the board of a card is this one. */
export const houseOn = book => batchOn(book) && patronsOn(book)

const moneyWord = book => book.words?.money || t`金币`
const shown = (book, n) => `${moneyShown(book, n)} ${moneyWord(book)}`
export const STAR_WORDS = () => ['', t`一星`, t`二星`, t`三星`, t`极品`]

// ─── Words ─────────────────────────────────────────────────────────────────

/** How hard a notice is: 丁 the easiest. */
export const RANKS = () => ['', t`丁`, t`丙`, t`乙`, t`甲`, t`天`]

/** What a step of the 品级 asks, in a few words; `item` as renown.js nextGrade has it. */
export function askText(item, book) {
  return ({
    patrons: () => t`一天接待 ${item.need} 位客人`,
    earned: () => t`一天进账 ${shown(book, item.need)}`,
    deeds: () => t`赎回 ${item.need} 张地契`,
    recipes: () => t`学会 ${item.need} 样要方子的货`,
    star: () => t`有一位伙计到 ${item.need} 星`,
    fame: () => t`口碑 ${item.need} 级`,
    places: () => t`${item.need} 处场地到 ${item.level} 级`,
    friends: () => t`${item.need} 家对店里友善`,
    sworn: () => t`${item.need} 家和店里是至交`,
    boss: () => t`打赢${RANKS()[item.rank]}字头目`,
  })[item.id]?.() ?? ''
}
const askHave = (item, book) => (item.id === 'earned' ? `${moneyShown(book, Math.min(item.have, item.need))}/${moneyShown(book, item.need)}` : `${Math.min(item.have, item.need)}/${item.need}`)

/** What a step of the 品级 gives, in a few words. */
export function gradeGiveText(gives, book) {
  return (gives ?? []).map(give => ({
    relic: () => t`多挂 ${give.value} 块招牌`,
    ap: () => t`每天多 ${give.value} ${book.words?.ap || t`行动点`}`,
    guest: () => t`每天多来 ${give.value} 位熟客`,
    takings: () => t`小费更多`,
    rank: () => t`能学第 ${give.value} 档货的方子`,
    wall: () => t`墙上开始贴${RANKS()[give.value]}字悬赏`,
  })[give.id]?.() ?? '').filter(Boolean).join(t`、`)
}

/** What another level of a place gives. */
export function levelGiveText(gives) {
  return gives.map(give => ({
    plots: () => t`多 ${give.n} 格`,
    batch: () => t`一锅多 ${give.n} 份`,
    seats: () => t`多坐 ${give.n} 位`,
    menu: () => t`菜单多摆 ${give.n} 样`,
    hands: () => t`多站一个人`,
    day: () => t`早一天好`,
    path: () => t`能选一条路`,
    fresh: () => t`菜多放一天`,
    temper: () => t`能强化到 +${give.n}`,
    pens: () => t`多养一只`,
  })[give.id]?.() ?? '').filter(Boolean).join(t`、`)
}

/** What a 地契 brings. → [a few words each] */
export function deedGives(deed, book) {
  const name = id => book.slots.find(slot => slot.id === id)?.name ?? id
  const { opens } = deed
  return [
    ...Object.entries(opens.plots ?? {}).map(([id, n]) => t`${name(id)}多 ${n} 格`),
    ...Object.entries(opens.seats ?? {}).map(([id, n]) => t`${name(id)}多坐 ${n} 位`),
    ...(opens.slots ?? []).map(id => t`能置办${name(id)}`),
    ...(opens.kinds ?? []).map(id => t`往后有${book.patrons?.kinds.find(kind => kind.id === id)?.name ?? ''}来`),
    opens.aging ? t`酒越放越值钱` : '',
    opens.wall > 1 ? t`墙上一次贴 ${opens.wall} 张悬赏` : '',
    opens.guests ? t`每天多来 ${opens.guests} 位客人` : '',
  ].filter(Boolean)
}

/** What a place has stopped for. */
const STALLS = () => ({ funds: t`没本钱了`, stock: t`缺原料`, hands: t`没人守着`, order: t`还没定单子` })
const whyStopped = (slot, book, sim) => (!slot.order ? 'order' : !staffed(sim, book, slot) ? 'hands' : slot.stalled && slot.stalled !== 'hands' ? slot.stalled : 'stock')
/** Whether a place that makes things stands still. */
export const stopped = (slot, def) => slot.unlocked && slot.status === 'idle' && ['grow', 'craft'].includes(def.kind)

/** What a place is doing, under its sign: '' for a kind this has nothing of its own to say of. */
export function houseState(slot, def, book, sim) {
  if (!slot.unlocked) return ''
  if (def.kind === 'grow' || def.kind === 'craft') {
    // How many is for the row of plots over it to say.
    if (slot.status === 'ready') return t`${slot.itemName} 好了`
    if (slot.status === 'working') return slot.daysLeft <= 1 ? t`${slot.itemName} 明天好` : t`${slot.itemName} 还要 ${slot.daysLeft} 天`
    return STALLS()[whyStopped(slot, book, sim)]
  }
  if (def.kind === 'service') return slot.menu?.length ? t`摆 ${slot.menu.length} 样 · 坐 ${seatsAt(sim, book, slot, def)} 位` : t`菜单空着`
  if (def.kind === 'forge') return forgeState(slot, book)
  if (def.kind === 'pen') return t`养着 ${pensUsed(sim, book)}/${penRoom(sim, book)}`
  return def.kind === 'store' ? t`菜能放 ${freshDays(sim, book)} 天` : ''
}

/** A row of the place's plots, or what is in its pot: how many, and how far on. */
export function plotsRow({ el }, slot, def, book, sim) {
  if (!slot.unlocked || !['grow', 'craft'].includes(def.kind)) return null
  const all = def.kind === 'grow' ? plotsAt(slot, def, sim, book) : batchAt(slot, def, sim, book)
  const stage = slot.status === 'ready' ? 'ripe' : slot.status !== 'working' ? '' : slot.totalDays > 1 && slot.daysLeft >= slot.totalDays ? 'new' : 'grown'
  return el('span', { class: `sim-plots ${def.kind}`, 'aria-hidden': 'true' }, Array.from({ length: Math.min(all, 20) }, (_, i) => el('i', { class: i < (slot.count ?? 0) ? stage : '' })))
}

// ─── 下一步 ────────────────────────────────────────────────────────────────

const BUY_WORDS = () => ({ deed: t`赎回`, slot: t`置办`, upgrade: t`升级`, recipe: t`学`, relic: t`添置`, forge: t`打造`, temper: t`强化` })
/** What money would get. → [its name, what it gives] */
function buyWords(step, book) {
  const place = book.slots.find(slot => slot.id === step.id)?.name ?? ''
  if (step.what === 'deed') {
    const deed = book.deeds.find(one => one.id === step.id)
    return [t`赎回「${deed.name}」的地契`, deedGives(deed, book).join(t`、`)]
  }
  if (step.what === 'slot') return [t`置办${place}`, '']
  if (step.what === 'upgrade') return [t`${place}升到 ${step.level} 级`, levelGiveText(step.gives)]
  if (step.what === 'forge') return [t`打造「${step.name}」`, t`材料齐了`]
  if (step.what === 'temper') return [t`「${step.name}」强化到 +${step.to}`, t`材料齐了`]
  if (step.what === 'recipe') {
    const item = book.catalog.find(one => one.id === step.id)
    return [t`学【${item.name}】的方子`, t`一份卖 ${shown(book, item.price)}`]
  }
  return [t`添置「${book.relics.find(one => one.id === step.id)?.name ?? ''}」`, '']
}
/** What will not wait past today. → [its name, a few words, whether it is seen to] */
function todayWords(step, book) {
  if (step.what === 'goal') return [t`今天要交${book.goals.label || t`考核`}`, `${moneyShown(book, step.have)}/${shown(book, step.need)}`, step.have >= step.need]
  if (step.what === 'debt') return [t`${book.debt.name}：还有 ${step.left} 天到期`, t`还差 ${shown(book, step.need)} 的地契`, false]
  if (step.what === 'order') return [t`委托今天到期：${step.name} ×${step.count}`, `${Math.min(step.have, step.count)}/${step.count}`, step.have >= step.count]
  if (step.what === 'feast') return [step.left > 1 ? t`${step.name}还有 ${step.left - 1} 天开席` : t`${step.name}今晚开席`, t`备下 ${step.have}/${step.need} 样`, false]
  if (step.what === 'short') return [step.left >= step.count / 2 ? t`昨天有 ${step.count} 位${step.kind}见没${step.wants.join(t`、`)}，走了` : t`昨天有 ${step.count} 位${step.kind}没吃上`, t`他们要${step.wants.join(t`、`)}：多做一些，摆上菜单`, false]
  if (step.what === 'recruit') return [t`人手不够，先去招人`, t`手里有 ${step.count} 张${book.recruit?.token || t`招贤帖`}`, false]
  if (step.what === 'stalled') return [t`${book.slots.find(slot => slot.id === step.id)?.name ?? ''}停着`, STALLS()[step.why] ?? '', false]
  if (step.what === 'spare') return [step.off ? t`多出 ${step.count} 份${step.name}，${step.off} 份过了今晚就不新鲜` : t`多出 ${step.count} 份${step.name}`, step.ways.map(way => ({ lot: () => t`走货`, alms: () => t`舍饭`, feed: () => t`喂活物`, keep: () => t`做成${step.into}`, feast: () => t`备席面` })[way]()).join(' / '), false]
  if (step.what === 'off') return [t`有 ${step.count} 份菜今晚不卖掉就不新鲜了`, '', false]
  return [t`悬赏今天撤榜`, step.title ?? '', false]
}

/**
 * The plate: at most three lines, what is nearest of each kind, or null. `open(what, id)`: what a tap on one opens;
 * `fresh`: the kinds that have just changed for a new one.
 */
export function nextPlate({ el, push }, sim, book, { open, steps = nextSteps(sim, book), fresh = new Set() }) {
  if (!steps.length) return null
  const line = (kind, name, sub, { have = 0, need = 0, act = null, tap, met = false }) => el('div', { class: `sim-aim ${kind}${met ? ' met' : ''}${fresh.has(kind) ? ' fresh' : ''}` }, [
    el('button', { type: 'button', class: 'sim-aim-main', onclick: tap }, [
      el('b', { text: name }),
      sub ? el('small', { text: sub }) : null,
      need ? el('span', { class: 'sim-aim-bar', 'aria-hidden': 'true' }, [el('i', { style: `width:${Math.max(0, Math.min(100, Math.round((have / need) * 100)))}%` })]) : null,
    ].filter(Boolean)),
    act,
  ].filter(Boolean))
  return el('div', { class: 'sim-plate', role: 'group', 'aria-label': t`下一步` }, steps.map(step => {
    if (step.kind === 'grade') {
      const gives = gradeGiveText(step.gives, book)
      const name = gradeName(book, step.grade)
      return step.ready
        ? line('grade', t`今晚打烊就升「${name}」`, gives, { have: 1, need: 1, tap: () => open('grade'), met: true })
        : line('grade', `${askText(step, book)} ${askHave(step, book)}`, t`升「${name}」已成 ${step.done}/${step.of} · ${gives}`, { have: step.have, need: step.need, tap: () => open('grade') })
    }
    if (step.kind === 'buy') {
      const [name, gives] = buyWords(step, book)
      return line('buy', name, [step.short ? t`还差 ${shown(book, step.short)}，约 ${step.days} 天` : shown(book, step.cost), gives].filter(Boolean).join(' · '), {
        have: Math.min(sim.funds, step.cost), need: step.cost, tap: () => open(step.what, step.id), met: !step.short,
        act: step.short ? null : el('button', { type: 'button', class: 'sim-mini-btn primary', text: BUY_WORDS()[step.what], onclick: () => push(step.op, 'qteGood') }),
      })
    }
    if (step.kind === 'pledge') return line('pledge', `${pledgeAsk(step.ask, { step: ask => askText(ask, book), money: n => shown(book, n) })} ${step.ask.id === 'takings' ? `${moneyShown(book, step.have)}/${moneyShown(book, step.need)}` : `${step.have}/${step.need}`}`, t`「${step.name}」还剩 ${step.left} 天`, { have: step.have, need: step.need, tap: () => open('pledge') })
    if (step.kind === 'due') return line('today', t`离当票到期还剩 ${step.left} 天，还有 ${step.count} 张地契没赎`, step.have >= step.need ? t`钱够了，赶紧赎：要 ${shown(book, step.need)}` : t`一共要 ${shown(book, step.need)}，还差 ${shown(book, step.need - step.have)}`, { have: step.have, need: step.need, tap: () => open('deed') })
    if (step.what === 'evolve') return step.ready ? line('raise', t`${step.name}能进化成「${step.form}」了`, '', { tap: () => open('evolve'), met: true }) : line('raise', t`${step.name}：下一步「${step.form}」`, [step.level ? t`再长 ${step.level} 级` : '', step.close ? t`亲近再 ${step.close}` : '', ...step.lacks.map(one => t`${one.name} ${one.count} 份`)].filter(Boolean).join(' · '), { tap: () => open('evolve') })
    if (step.kind === 'raise') return line('raise', t`再来${step.lacks.map(one => t`${one.name} ${one.count} 份`).join(t`、`)}，能打「${step.name}」`, '', { tap: () => open('forge') })
    const [name, sub, met] = todayWords(step, book)
    return line('today', name, sub, { tap: () => open(step.what, step.id), met })
  }))
}

/** 全收, 补菜单, 补人手: each only while there is something for it to do. */
export function quickRow({ el, push }, sim, book, { goOut = null } = {}) {
  const ready = sim.slots.filter(slot => slot.unlocked && slot.status === 'ready').length + Number(forgeReady(sim, book))
  const menus = fillMenus({ ...sim, slots: sim.slots.map(slot => ({ ...slot })) }, book)
  const posted = new Set(sim.slots.flatMap(crewAt))
  const free = crewOf(sim, book).some(person => !posted.has(person.name) && canWork(sim, book, person.name) && (sim.cast[person.name]?.energy ?? 0) > 1)
  const empty = sim.slots.some(slot => {
    const kind = book.slots.find(def => def.id === slot.id)?.kind
    return slot.unlocked && !(slot.damaged > 0) && ['service', 'craft', 'grow', 'forge', 'guard', 'intel'].includes(kind) && crewAt(slot).length < seatsOf(slot, kind)
  })
  const buttons = [
    ready ? el('button', { type: 'button', class: 'sim-quick-btn reap', title: t`把熟了的、做好的都收进库房`, onclick: () => push({ op: 'harvest_all' }, 'item') }, [el('b', { text: t`全收` }), el('i', { text: String(ready) })]) : null,
    menus ? el('button', { type: 'button', class: 'sim-quick-btn', title: t`卖断的换上别的，空着的补上`, text: t`补菜单`, onclick: () => push({ op: 'menu_same' }, 'tap') }) : null,
    free && empty ? el('button', { type: 'button', class: 'sim-quick-btn', title: t`空着的岗位，派最合适的闲人去`, text: t`补人手`, onclick: () => push({ op: 'fill_posts' }, 'tap') }) : null,
    goOut,
  ].filter(Boolean)
  return buttons.length ? el('div', { class: 'sim-quick' }, buttons) : null
}

// ─── What opens at a place ─────────────────────────────────────────────────

/** What sort of guests today and tomorrow bring, the most first. */
export function mixLine({ el }, sim, book, seedBase) {
  const row = (word, day) => {
    const mix = mixForDay(book, day, seedBase)
    return el('p', { class: 'sim-mix', title: mix.note ?? '' }, [
      el('b', { text: t`${word} · ${mix.name}` }),
      el('span', { text: sharesOf(sim, book, mix).map(({ kind, part }) => t`${kind.name} ${Math.round(part * 10)} 成`).join(' · ') }),
    ])
  }
  return el('div', { class: 'sim-mixes' }, [row(t`今天`, sim.day), row(t`明天`, sim.day + 1)])
}
const askedBy = (item, sim, book) => kindsOpen(sim, book).filter(kind => kind.wants.some(tag => item.tags.includes(tag)) || (kind.also && item.tags.includes(kind.also.tag))).map(kind => kind.name)
const KEEP_WORDS = () => ({ fresh: t`放两天就不新鲜`, keeps: t`放得住`, ages: t`越放越值钱` })
const fromName = (item, book) => (item?.from ? book.catalog.find(one => one.id === item.from || one.name === item.from)?.name ?? item.from : '')

/** A 培育 or 加工 place: what it is at, its 单子, the keeper's own hand. → nodes */
export function orderPanel(tools, slot, def, sim, book, seedBase) {
  const { el, push, goodOf } = tools
  const grow = def.kind === 'grow'
  const apWord = book.words?.ap || t`行动点`
  const posted = staffed(sim, book, slot)
  const out = []
  if (slot.status === 'ready') out.push(el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`收下【${slot.itemName}】`, onclick: () => push({ op: 'harvest', slotId: slot.id }, 'item') }))
  if (slot.tended) out.push(el('p', { class: 'hint small', text: t`这一批照看过了，每份都高一星。` }))
  else if (slot.status !== 'idle') {
    out.push(el('div', { class: 'sim-slot-upgrade-row' }, [
      el('button', { type: 'button', class: 'sim-mini-btn', disabled: sim.ap < 1, text: t`亲自照看（${apWord} 1）`, onclick: () => push({ op: 'tend', slotId: slot.id }, 'qteGood') }),
      ...(grow ? [] : spicesAt(sim, book)).map(({ item, have }) => el('button', { type: 'button', class: 'sim-mini-btn', text: t`加料：${item.name} ×${SPICE}（有 ${have}）`, onclick: () => push({ op: 'tend', slotId: slot.id, itemId: item.id }, 'qteGood') })),
      el('span', { class: 'small muted', text: t`这一批每份都高一星` }),
    ]))
  }
  if (slot.status === 'idle' && slot.order) {
    const item = book.catalog.find(one => one.id === slot.order.itemId)
    const why = whyStopped(slot, book, sim)
    out.push(el('p', { class: 'hint small sim-halt', text: why === 'hands' ? t`单子停着：没人守着。派个人来，TA 会照单子一直做下去。` : why === 'stock' && fromName(item, book) ? t`单子停着：缺【${fromName(item, book)}】，收上来就接着做。` : t`单子停着：${STALLS()[why]}。` }))
    const hand = posted ? null : batchPlan(sim, book, slot, { byKeeper: true })
    if (hand && !hand.stalled) out.push(el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: sim.ap < 1, text: t`自己动手做一批（${apWord} 1）`, onclick: () => push({ op: grow ? 'plant' : 'craft', slotId: slot.id, itemId: slot.order.itemId }, 'item') }))
  }
  const flat = collectSimBonuses(sim, book).growFlat
  const room = grow ? plotsAt(slot, def, sim, book) : batchAt(slot, def, sim, book)
  const nextCrop = grow && slot.status !== 'idle' && slot.order?.itemId !== slot.itemId
    ? book.catalog.find(item => item.id === slot.order?.itemId) : null
  const orderHint = nextCrop
    ? t`收完这茬${slot.itemName}就改种${nextCrop.name}，按新单计费。`
    : grow && slot.cuts > 0 && !(posted && mayUndo(sim, slot))
      ? t`换单后收完这茬就改种，放弃余下的 ${slot.cuts} 茬。`
      : slot.status === 'working' && !mayUndo(sim, slot) ? t`这一批已经做到一半，换单子从下一批起。` : t`派了人就照单子一直做，不花${apWord}。`
  out.push(
    el('div', { class: 'sim-mini-label', text: grow ? t`单子：${room} 格都种什么` : t`单子：一锅 ${room} 份，做什么` }),
    el('div', { class: 'sim-choice-grid' }, makeable(sim, book, def).map(item => {
      const on = slot.order?.itemId === item.id
      const stuff = item.from ? countOf(sim.stock, stuffFor(item)) : 0
      const who = askedBy(item, sim, book)
      return el('button', {
        type: 'button', class: `sim-choice-btn${on ? ' on' : ''}${item.from && !stuff && !on ? ' bare' : ''}`, 'aria-pressed': String(on), title: [item.note, KEEP_WORDS()[item.keeps]].filter(Boolean).join(' · '),
        onclick: () => { if (!on) push({ op: 'order', slotId: slot.id, itemId: item.id }, 'item') },
      }, [
        goodOf(item.name),
        el('span', { class: 'sim-choice-name', text: item.name }),
        el('span', { class: 'sim-choice-meta', text: t`${daysAt(slot, item, flat, book)} 天 · 本 ${moneyShown(book, costFor(sim, book, item))} · 卖 ${moneyShown(book, item.price)}` }),
        el('span', { class: 'sim-choice-meta', text: [item.from ? t`用${fromName(item, book)}（有 ${stuff}）` : item.regrow ? t`种一次收 ${item.regrow} 茬` : '', potFor(item, room) < room ? t`一锅只出一半` : ''].filter(Boolean).join(' · ') || (who.length ? who.join('/') : t`拿去做东西`) }),
      ])
    })),
    el('p', { class: 'hint small', text: orderHint }),
  )
  // Only what this place would make once learnt: no dishes on the 药房's list.
  const shut = grow ? [] : recipesFor(sim, book).filter(one => fitsPlace(def, one.item))
  if (shut.length) {
    out.push(
      el('div', { class: 'sim-mini-label', text: t`还没学会的方子` }),
      el('div', { class: 'sim-recipes' }, shut.sort((a, b) => Number(b.open) - Number(a.open) || a.price - b.price).map(one => recipeRow(tools, one, sim, book))),
    )
  }
  out.push(mixLine(tools, sim, book, seedBase))
  return out
}

function recipeRow({ el, push, goodOf }, { item, price, open }, sim, book) {
  const step = (book.grades ?? []).findIndex((_, grade) => givesOf(book, grade).some(give => give.id === 'rank' && give.value >= (item.rank ?? 1)))
  return el('div', { class: `sim-recipe${open ? '' : ' shut'}`, title: item.note ?? '' }, [
    goodOf(item.name),
    el('span', {}, [el('b', { text: item.name }), el('small', { text: open ? t`用${fromName(item, book)} · 一份卖 ${shown(book, item.price)}` : step > 0 ? t`店升到「${gradeName(book, step)}」才学得到` : t`还没有门路` })]),
    open ? el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: sim.funds < price, text: t`学（${shown(book, price)}）`, onclick: () => push({ op: 'buy_recipe', itemId: item.id }, 'qteGood') }) : null,
  ].filter(Boolean))
}

/** A 营业 place: its 菜单, and what it comes to as it stands. → nodes */
export function menuPanel(tools, slot, def, sim, book, seedBase, est) {
  const { el, push, goodOf } = tools
  const room = menuAt(slot, def)
  const on = slot.menu ?? []
  const have = sellable(sim)
  const nameOf = id => have.find(one => one.itemId === id)?.name ?? book.catalog.find(item => item.id === id)?.name ?? id
  const asked = new Set(kindsOpen(sim, book).flatMap(kind => [...kind.wants, ...(kind.also ? [kind.also.tag] : [])]))
  const elsewhere = new Map(sim.slots.filter(one => one.id !== slot.id && one.unlocked).flatMap(one => (one.menu ?? []).map(id => [id, book.slots.find(place => place.id === one.id)?.name ?? ''])))
  const set = items => push({ op: 'menu', slotId: slot.id, items }, 'tap')
  const left = have.filter(one => !on.includes(one.itemId) && one.tags.some(tag => asked.has(tag)))
  return [
    el('div', { class: 'sim-mini-label', text: t`菜单：能摆 ${room} 样，点一下撤下` }),
    el('div', { class: 'sim-menu' }, Array.from({ length: room }, (_, i) => {
      if (!on[i]) return el('span', { class: 'sim-menu-slot', text: t`空` })
      const count = have.find(one => one.itemId === on[i])?.count ?? 0
      return el('button', { type: 'button', class: `sim-menu-slot on${count ? '' : ' out'}`, title: t`点一下撤下`, onclick: () => set(on.filter(one => one !== on[i])) }, [goodOf(nameOf(on[i])), el('b', { text: nameOf(on[i]) }), el('small', { text: count ? `×${count}` : t`没货` })])
    })),
    ...(left.length ? [
      el('div', { class: 'sim-mini-label', text: t`库房里还能摆的` }),
      el('div', { class: 'sim-chip-wrap' }, left.map(one => el('button', {
        type: 'button', class: `sim-mini-btn sim-dish${elsewhere.has(one.itemId) ? ' there' : ''}`, title: elsewhere.has(one.itemId) ? t`${elsewhere.get(one.itemId)}已经摆着了` : on.length < room ? '' : t`摆满了，点它换下最后一样`,
        onclick: () => set(on.length < room ? [...on, one.itemId] : [...on.slice(0, room - 1), one.itemId]),
      }, [el('span', { text: `${one.name} ×${one.count}` }), el('small', { text: shown(book, one.price) })]))),
    ] : []),
    est?.patrons ? el('p', { class: 'hint small', text: [t`照现在的菜单，今天约来 ${est.patrons.came} 位`, est.patrons.missed ? t`有 ${est.patrons.missed} 位吃不上` : t`都吃得上`, est.patrons.turned ? t`还有 ${est.patrons.turned} 位没座位` : ''].filter(Boolean).join(t`，`) }) : null,
    mixLine(tools, sim, book, seedBase),
  ].filter(Boolean)
}

// ─── 地契 ──────────────────────────────────────────────────────────────────

/** The 地契, one under another: what each costs and brings, and whose turn it is. */
export function deedsList({ el, push }, sim, book) {
  const { due, name } = book.debt
  const all = deedsNow(sim, book)
  const left = all.filter(one => !one.own).length
  return el('div', { class: 'sim-deeds' }, [
    el('div', { class: 'sim-subhead' }, [el('strong', { text: name }), el('span', { class: 'small muted', text: !left ? t`全赎回来了` : sim.day <= due ? t`还有 ${left} 张，第 ${due} 天以前赎完` : t`还有 ${left} 张，已经过期` })]),
    ...all.map(({ deed, own, before, cost, able }) => el('div', { class: `sim-deed${own ? ' own' : able ? ' able' : ''}` }, [
      el('i', { class: 'sim-deed-mark', 'aria-hidden': 'true', text: own ? '✓' : '契' }), // i18n-ignore: the stamp on a deed
      el('div', {}, [
        el('b', { text: deed.name }),
        own ? null : el('em', { text: shown(book, cost) }),
        el('small', { text: deedGives(deed, book).join(t`、`) }),
        deed.note ? el('small', { class: 'muted', text: deed.note }) : null,
        deed.opens.later ? el('small', { class: 'muted', text: t`以后的版本开放：${deed.opens.later}` }) : null,
      ].filter(Boolean)),
      own ? el('span', { class: 'small muted', text: t`已赎回` })
        : before.length ? el('span', { class: 'small muted', text: before.length > 1 ? t`先赎回另外 ${before.length} 张` : t`先赎回「${before[0].name}」` })
          : el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: !able, text: able ? t`赎回` : t`还差 ${shown(book, cost - sim.funds)}`, onclick: () => push({ op: 'redeem', id: deed.id }, 'qtePerfect') }),
    ])),
  ])
}

/**
 * The parts of the house not bought back yet, on the picture: a dim patch over where each is, with its name and price. One
 * just bought (`fresh`) lights up. `at`: where each place's sign hangs. → nodes
 */
export function deedVeils({ el }, sim, book, at, { open, fresh = new Set() }) {
  if (!deedsOn(book)) return []
  const spot = deed => [...(deed.opens.slots ?? []), ...Object.keys(deed.opens.plots ?? {}), ...Object.keys(deed.opens.seats ?? {})].map(id => at[id]).find(Boolean)
  return deedsNow(sim, book).flatMap(({ deed, own, cost, able }) => {
    // One that opens a picture of its own (places.js) has its price on that one's tab.
    if (book.scenes?.some(scene => scene.deed === deed.id)) return []
    const where = spot(deed)
    if (!where || (own && !fresh.has(deed.id))) return []
    const style = `left:${where[0]}%;top:${where[1]}%`
    const patch = el('span', { class: `sim-lot${own ? ' lit' : ''}`, style, 'aria-hidden': 'true' })
    return own ? [patch] : [patch, el('button', { type: 'button', class: `sim-lot-tag${able ? ' able' : ''}${Object.keys(deed.opens.seats ?? {}).length ? ' over' : ''}`, style, onclick: open, text: `${deed.name} ${shown(book, cost)}` })]
  })
}

// ─── 库房 ──────────────────────────────────────────────────────────────────

/** So many out of piles as the house would let them go: what has been kept longest first, of that the plainest make (stock.js takeMany). */
function taken(piles, count) {
  const out = []
  let left = count
  for (const pile of [...piles].sort((a, b) => (b.stale ? 1000 : 0) + (b.age || 0) - (a.stale ? 1000 : 0) - (a.age || 0) || a.star - b.star)) {
    if (left <= 0) break
    const n = Math.min(left, pile.count)
    out.push({ ...pile, count: n })
    left -= n
  }
  return out
}

/** The store by kinds: one line a thing, its makes and ages spelled out when it is opened. → nodes */
export function storeRows({ el, push, goodOf }, whole, book, { view, opened, toggle, fan }) {
  // 材料 stand by themselves at the end: nothing is done with them here.
  const stuff = whole.stock.filter(pile => stuffOf(book, pile.itemId))
  const sim = stuff.length ? { ...whole, stock: whole.stock.filter(pile => !stuff.includes(pile)) } : whole
  const days = freshDays(sim, book)
  const kept = pile => {
    if (pile.stale) return t`不新鲜，卖 ${Math.round(book.patrons.fresh.stale * 10)} 折`
    const keeps = keepsOf(book, pile.itemId), more = keeps === 'ages' ? agingOf(sim, book, pile) : 0
    if (keeps === 'fresh') return days - (pile.age || 0) <= 1 ? t`过了今晚就不新鲜` : t`还能放 ${days - (pile.age || 0)} 天`
    return more ? t`陈酿，贵 ${Math.round(more * 100)}%` : keeps === 'ages' && pile.age ? t`放了 ${pile.age} 天` : ''
  }
  const things = new Map()
  for (const pile of sim.stock) {
    const key = `${pile.itemId}${pile.stale ? '*' : ''}`
    const one = things.get(key) ?? { key, itemId: pile.itemId, name: pile.name, tags: pile.tags ?? [], stale: Boolean(pile.stale), head: pile.stale ? t`不新鲜的` : pile.tags?.[0] ?? t`别的`, piles: [], count: 0 }
    one.piles.push(pile)
    one.count += pile.count
    things.set(key, one)
  }
  const all = [...things.values()].sort((a, b) => Number(a.stale) - Number(b.stale) || b.piles[0].price - a.piles[0].price)
  const places = sim.slots.map(slot => ({ slot, def: book.slots.find(def => def.id === slot.id) })).filter(({ slot, def }) => slot.unlocked && def?.kind === 'service')
  const free = places.find(({ slot, def }) => (slot.menu ?? []).length < menuAt(slot, def))?.slot
  const stuffs = stuff.length ? [
    el('div', { class: 'sim-mini-label', text: t`材料 · ${stuff.reduce((sum, pile) => sum + pile.count, 0)}` }),
    el('div', { class: 'sim-stuffs' }, stuff.map(pile => el('span', { class: 'sim-stuff', title: stuffOf(book, pile.itemId).note ?? '' }, [goodOf(pile.name), el('b', { text: pile.name }), el('i', { text: `×${pile.count}` })]))),
  ] : []
  // 走货 and 舍饭: how many more today, and whether what goes off tonight is sent off at closing by itself.
  const over = book.patrons?.lots || book.patrons?.alms ? [el('div', { class: 'sim-store-over small' }, [
    book.patrons.lots ? el('span', { text: t`走货：今天还收 ${lotRoom(sim, book)}/${lotMost(sim, book)} 份` }) : null,
    book.patrons.alms ? el('span', { text: t`舍饭：还能舍 ${almsRoom(sim, book)}/${almsMost(sim, book)} 份` }) : null,
    book.patrons.lots ? el('label', { class: 'sim-store-auto', title: t`打烊时，过了今晚就不新鲜的货自动批给行商，不让它白白放坏` }, [
      el('input', { type: 'checkbox', checked: autoLot(sim, book), onchange: event => push(event.target.checked ? { op: 'keep_over', off: true } : { op: 'keep_over' }, 'item') }),
      el('span', { text: t`快放坏的，打烊时自动走货` }),
    ]) : null,
  ].filter(Boolean))] : []
  return [...over, ...[...new Set(all.map(one => one.head))].flatMap(head => {
    const list = all.filter(one => one.head === head)
    return [
      el('div', { class: 'sim-mini-label', text: `${head} · ${list.reduce((sum, one) => sum + one.count, 0)}` }),
      ...list.flatMap(one => {
        const open = opened === one.key
        const stars = [4, 3, 2, 1].map(star => [star, one.piles.reduce((sum, pile) => (pile.star === star ? sum + pile.count : sum), 0)]).filter(([, n]) => n)
        const row = el('button', { type: 'button', class: `sim-store-row${one.stale ? ' stale' : ''}`, 'aria-expanded': String(open), onclick: () => toggle(open ? '' : one.key) }, [
          goodOf(one.name),
          el('span', {}, [el('b', { text: `${one.name} ×${one.count}` }), el('small', { text: [stars.map(([star, n]) => `${STAR_WORDS()[star]} ${n}`).join(' · '), one.piles.map(kept).find(Boolean) ?? ''].filter(Boolean).join(' · ') })]),
          el('em', { text: shown(book, Math.round(pieceWorth(sim, book, one.piles[0]))) }),
        ])
        if (!open) return [row]
        const best = [...one.piles].sort((a, b) => b.star - a.star)[0], who = one.stale ? '' : fan(one)
        // 走货: all of it where the pedlar takes any number, else as many as he still takes today, the plainest first.
        const going = Math.min(one.count, lotRoom(sim, book)), given = one.piles.some(pile => almsFit(book, pile)) ? Math.min(one.count, almsRoom(sim, book)) : 0
        const carry = view && one.piles.filter(pile => baggable(book, one.itemId, pile)).sort((a, b) => b.star - a.star)[0]
        const lot = going > 0 ? lotWorth(sim, book, taken(one.piles, going)) : 0
        return [row, el('div', { class: 'sim-store-more' }, [
          el('ul', { class: 'small' }, one.piles.map(pile => el('li', { text: [`${STAR_WORDS()[pile.star]} ×${pile.count}`, kept(pile), t`一份约 ${shown(book, Math.round(pieceWorth(sim, book, pile)))}`].filter(Boolean).join(' · ') }))),
          el('div', { class: 'sim-chip-wrap' }, [
            places.some(({ slot }) => slot.menu?.includes(one.itemId)) ? el('span', { class: 'small muted', text: t`在菜单上` }) : free ? el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`摆上菜单`, onclick: () => push({ op: 'menu', slotId: free.id, items: [...(free.menu ?? []), one.itemId] }, 'item') }) : null,
            who ? el('button', { type: 'button', class: 'sim-mini-btn', disabled: givenToday(sim, who), title: givenToday(sim, who) ? t`今天已经送过 TA 东西了，一天一件` : '', text: t`赠予${who}`, onclick: () => push({ op: 'gift', who, itemId: one.itemId, star: best.star }, 'qteGood') }) : null,
            carry ? el('button', { type: 'button', class: 'sim-mini-btn', title: t`放进游戏菜单的背包，战斗里能用`, text: t`带在身上`, onclick: () => push({ op: 'to_bag', itemId: one.itemId, star: carry.star }, 'item') }) : null,
            !book.patrons.lots ? el('button', { type: 'button', class: 'sim-mini-btn ghost', title: t`货郎给的价低，卖不动的才找他`, text: t`全批给货郎（+${shown(book, lot)}）`, onclick: () => push({ op: 'sell_stock', itemId: one.itemId, stale: one.stale, count: one.count }, 'item') })
              : el('button', { type: 'button', class: 'sim-mini-btn ghost', disabled: going < 1, title: going < 1 ? t`行商今天收够了，明天再来` : t`批给行商，一下卖掉，价钱比堂卖低不少`, text: going < 1 ? t`走货（今天收够了）` : t`走货 ${going} 份（+${shown(book, lot)}）`, onclick: () => push({ op: 'sell_stock', itemId: one.itemId, stale: one.stale, count: going }, 'item') }),
            given > 0 ? el('button', { type: 'button', class: 'sim-mini-btn ghost', title: (sim.fameLevel ?? 1) >= tuned(book, 'fame.topLevel') ? t`舍给过路的人，不换钱；${book.words?.fame || t`口碑`}已经到顶，每舍 ${book.patrons.alms.each} 份，明天多来 1 位客人` : t`舍给过路的人，不换钱；每舍 ${book.patrons.alms.each} 份，${book.words?.fame || t`口碑`}涨一点`, text: t`舍饭 ${given} 份`, onclick: () => push({ op: 'alms', itemId: one.itemId, count: given }, 'qteGood') }) : null,
          ].filter(Boolean)),
        ])]
      }),
    ]
  }), ...stuffs]
}

// ─── How the day is reckoned ───────────────────────────────────────────────

const WHY = book => ({ base: t`平常日子`, fame: book.words?.fame || t`口碑`, grade: t`店的品级`, draw: t`招牌和伙计招来的`, deeds: t`赎回来的地方`, permit: t`税银交过，街面太平`, beasts: t`活物招来的`, album: t`名录攒下的`, alms: t`昨天舍饭招来的`, feast: t`今晚开席` })
/** What 「约进」 still waits for (engine.js estimateOnceReady), or ''. */
export const onceWords = est => (!est.first ? '' : est.first.length > 1 ? t`收了货、补了菜单后` : est.first[0] === 'menu_same' ? t`补了菜单后` : t`收了货后`)
/** A line of a day sold by the guest (patrons.js servePatrons). */
export const stepWord = step => ({ goods: () => t`卖货 ${step.count} 份`, tips: () => t`小费`, tea: () => t`茶水钱 ${step.count} 位` })[step.kind]?.() ?? ''
/** Who is expected and why, then what they leave. → [[label, value, class]] */
export function billLines(est, flow, book) {
  const { came, missed } = est.patrons
  return [
    ...flow.why.map(one => [one.id === 'day' ? one.label : one.id === 'streak' ? t`连庄` : WHY(book)[one.id] ?? '', ['day', 'streak', 'feast'].includes(one.id) ? `×${Math.round(one.n * 100) / 100}` : t`${Math.round(one.n * 10) / 10} 位`, 'small']),
    ...(flow.mix.more ? [[t`行情 · ${flow.mix.name}`, `×${Math.round((1 + flow.mix.more) * 100) / 100}`, 'small']] : []),
    [t`坐得下`, t`${flow.capacity} 位`, 'small'],
    ...(flow.left ? [[t`货够招呼`, t`${flow.ready} 份 · 约 ${came} 位`, 'small'], [t`见没货走了`, t`${flow.left} 位`, 'small']] : []),
    [t`约来客人`, missed ? t`${came} 位，${missed} 位吃不上` : t`${came} 位`, 'mid'],
    ...est.steps.map(step => [stepWord(step), `+${moneyShown(book, step.value ?? step.delta)}`, '']),
  ]
}

/** The next 品级 as the ledger's page has it: { grade, needs: [{ done, text, have }], gives, ready }, or null at the top. */
export function gradeLines(sim, book) {
  const next = nextGrade(sim, book)
  return next ? { grade: next.grade, needs: next.needs.map(item => ({ done: item.done, text: askText(item, book), have: askHave(item, book) })), gives: gradeGiveText(next.gives ?? givesOf(book, next.grade), book), ready: next.ready } : null
}

const areaName = (book, id) => book.areas?.find(one => one.id === id)?.name ?? ''
const beastName = (book, id) => beastDef(book, id)?.name ?? ''
const gearName = (book, id) => book.gear?.find(one => one.id === id)?.name ?? ''
/** What an operation only such a board has is called in the queue, or '' for any other. */
export function houseOpLabel(op, book) {
  const slot = book.slots?.find(one => one.id === op.slotId)?.name ?? op.slotId
  const item = book.catalog?.find(one => one.id === op.itemId)?.name ?? op.itemId
  return ({
    order: () => t`${slot}做${item}`, harvest_all: () => t`全收`, tend: () => (op.itemId ? t`${slot}加${stuffOf(book, op.itemId)?.name ?? ''}` : t`亲自照看${slot}`), menu: () => t`换${slot}的菜单`, menu_same: () => t`补菜单`, fill_posts: () => t`补人手`,
    treat: () => t`给贵客上${item}`,
    sell_stock: () => (book.patrons?.lots ? t`走货 ${item} ×${op.count ?? 1}` : ''),
    alms: () => t`舍${item}${op.count > 1 ? ` ×${op.count}` : ''}`, keep_over: () => (op.off ? t`快放坏的自动走货` : t`快放坏的先留着`),
    lay: () => t`备席：${item}`,
    pledge: () => t`认下「${book.pledges?.find(one => one.id === op.id)?.name ?? ''}」`,
    trek: () => (op.stroll ? t`和${op.crew?.[0] ?? ''}走走` : t`去${areaName(book, op.area)}`), tame: () => t`哄它留下`,
    feed: () => t`喂${beastName(book, op.beast)}`, pet: () => t`陪${beastName(book, op.beast)}`, evolve: () => t`${beastName(book, op.beast)}进化`, post_beast: () => t`${beastName(book, op.beast)}换个地方`,
    redeem: () => t`赎回「${book.deeds?.find(one => one.id === op.id)?.name ?? ''}」`, buy_recipe: () => t`学【${item}】`,
    forge: () => t`打造「${gearName(book, book.blueprints?.find(one => one.id === op.blueprint)?.gear)}」`, temper: () => t`强化「${gearName(book, op.gear)}」`, probe: () => t`打探「${book.bounties?.find(one => one.id === op.id)?.title ?? ''}」`,
  })[op.op]?.() ?? ''
}
