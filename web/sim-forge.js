// @ts-check
// 铁匠炉 and 材料 on the 模拟经营 board (web/shared/sim/forge.js, stuff.js): what the fire can make of what there is, what
// could be made better, and how a list of needs reads. web/sim-board.js calls here for a card with a `forge` place.
import { t } from '/i18n.js'
import { gearText, gradeWord, charmNote } from '/sim-person.js'
import { moneyShown } from '/shared/sim/effects.js'
import { gearById } from '/shared/sim/gear.js'
import { TEMPER_TOP, fineChance, forgeOf, plusOf, printsNow, temperNow } from '/shared/sim/forge.js'

const shown = (book, n) => `${moneyShown(book, n)} ${book.words?.money || t`金币`}`
/** 粗铁 2/3, 兽皮 1/1: what is there of what is needed. → nodes */
export const needRow = ({ el }, needs) => el('span', { class: 'sim-needs' }, needs.map(one => el('i', { class: one.have >= one.count ? 'met' : '', text: `${one.name} ${Math.min(one.have, one.count)}/${one.count}` })))
const STALLS = book => ({ busy: t`炉子占着`, stuff: t`缺材料`, funds: t`钱不够`, hands: t`没人守炉，${book.words?.ap || t`行动点`}也用完了`, level: t`炉子再升一级才打得动` })

/** What the forge is doing, under its sign. */
export function forgeState(slot, book) {
  if (!slot.work) return t`炉子空着`
  const name = gearById(book, slot.work.gear)?.name ?? ''
  return !slot.work.left ? t`${name} 打好了` : slot.work.left === 1 ? t`${name} 明天好` : t`${name} 还要 ${slot.work.left} 天`
}

/** The forge opened: what is on the fire, what it can make, what it can make better. → nodes */
export function forgePanel(tools, slot, sim, book, statLabel) {
  const { el, push, goodOf } = tools
  const why = STALLS(book)
  const prints = printsNow(sim, book)
  const rank = one => (one.own ? 3 : !one.stalled ? 0 : one.stalled === 'stuff' ? 2 : 1)
  const row = ({ print, item, needs, own, stalled }) => el('div', { class: `sim-thing grade-${item.grade}${own || stalled === 'stuff' ? ' dim' : ''}`, title: item.note ?? '' }, [
    goodOf(item.name),
    el('span', {}, [el('b', { text: item.name }), el('small', { text: [gradeWord(item), gearText(item, book, statLabel), charmNote(item)].filter(Boolean).join(' · ') }), own ? null : needRow(tools, needs)].filter(Boolean)),
    own ? el('small', { class: 'muted', text: slot.work?.gear === item.id ? t`在炉上` : t`有了` }) : el('button', {
      type: 'button', class: 'sim-mini-btn primary', disabled: Boolean(stalled), title: why[stalled] ?? '',
      text: stalled && stalled !== 'funds' ? why[stalled] : t`打造 · ${shown(book, print.cost)} · ${print.days} 天`, onclick: () => push({ op: 'forge', slotId: slot.id, blueprint: print.id }, 'qteGood'),
    }),
  ])
  const better = (sim.gear?.own ?? []).map(id => temperNow(sim, book, id)).filter(Boolean).sort((a, b) => b.item.grade - a.item.grade || b.to - a.to)
  return [
    slot.work && !slot.work.left ? el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`取出「${gearById(book, slot.work.gear)?.name ?? ''}」`, onclick: () => push({ op: 'harvest', slotId: slot.id }, 'qtePerfect') }) : null,
    el('div', { class: 'sim-mini-label', text: t`图纸（${prints.length}）` }),
    el('div', { class: 'sim-things' }, [...prints].sort((a, b) => rank(a) - rank(b) || b.item.grade - a.item.grade).map(row)),
    el('p', { class: 'hint small', text: t`有人守炉就不花${book.words?.ap || t`行动点`}；手艺好的人，有 ${Math.round(fineChance(sim, book, slot) * 100)}% 的机会打出来就带 +1。图纸从悬赏、头目和别的事里来。` }),
    better.length ? el('div', { class: 'sim-mini-label', text: t`回炉强化：一件最多 +${TEMPER_TOP}，炉子几级能打到加几` }) : null,
    better.length ? el('div', { class: 'sim-things' }, better.map(({ item, to, needs, cost, stalled }) => el('div', { class: `sim-thing grade-${item.grade}${stalled ? ' dim' : ''}` }, [
      goodOf(item.name),
      el('span', {}, [el('b', { text: `${item.name}${plusOf(sim, item.id) ? ` +${plusOf(sim, item.id)}` : ''}` }), el('small', { text: t`打到 +${to}：${statLabel(book, item.stat?.[0] ?? 'host')}多 1 点` }), needRow(tools, needs)]),
      el('button', { type: 'button', class: 'sim-mini-btn', disabled: Boolean(stalled), title: why[stalled] ?? '', text: stalled === 'level' ? why.level : t`强化 · ${shown(book, cost)}`, onclick: () => push({ op: 'temper', gear: item.id }, 'qtePerfect') }),
    ]))) : null,
  ].filter(Boolean)
}
/** Whether the forge has something done to take out. */
export const forgeReady = (sim, book) => { const slot = forgeOf(sim, book); return Boolean(slot?.work && !slot.work.left) }
