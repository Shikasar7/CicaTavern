// @ts-check
// 识客 on the 模拟经营 board (web/shared/sim/tastes.js): what is known of a guest's likings, and whoever comes in without a name.
import { t } from '/i18n.js'
import { knowsTaste, tasteOf, vipNow } from '/shared/sim/tastes.js'
import { isStuff } from '/shared/sim/stuff.js'

export const tierNames = book => book.factionTiers?.map(tier => tier.name) ?? [t`死敌`, t`敌视`, t`冷淡`, t`中立`, t`友善`, t`敬重`, t`莫逆`]

/** 爱吃：酒；忌口：？ */
export function tasteLine(sim, book, who) {
  const taste = tasteOf(book, who), say = part => (knowsTaste(sim, book, who, part) ? taste[part].join(' / ') : t`？`)
  return [taste.likes.length ? t`爱吃：${say('likes')}` : '', taste.shuns.length ? t`忌口：${say('shuns')}` : ''].filter(Boolean).join(' · ')
}

/** The one without a name, with what there is to set before them; or how it went, on the day. `told(effects)`: what came of it, in a line. */
export function vipCard({ el, push, goodOf }, sim, book, seedBase, told) {
  const vip = vipNow(sim, book, seedBase)
  const came = !vip && sim.vipCame?.day === sim.day ? sim.vipCame : null
  const who = vip ?? (came ? book.vips?.find(one => one.id === came.id) : null)
  if (!who) return null
  const dishes = vip ? (sim.stock ?? []).filter(pile => !pile.stale && !isStuff(book, pile.itemId)).sort((a, b) => b.star - a.star || b.price - a.price).filter((pile, i, all) => all.findIndex(one => one.itemId === pile.itemId) === i).slice(0, 12) : []
  return el('section', { class: 'sim-feast sim-vip' }, [
    el('div', { class: 'sim-pledge-head' }, [el('strong', { text: who.name }), el('small', { text: vip ? t`不报名号，只说随便上点什么` : came.ok ? t`正中心思` : t`不对心思` })]),
    el('ul', {}, who.looks.map(look => el('li', { text: look }))),
    vip ? el('p', { class: 'small muted', text: t`猜猜 TA 想要什么，上一样，只有一回。上对了有重谢，上错了也不罚。` }) : el('p', { class: 'sim-vip-told', text: came.ok ? who.told : who.toldLose }),
    vip ? el('div', { class: 'sim-chip-wrap' }, dishes.length ? dishes.map(pile => el('button', { type: 'button', class: 'sim-mini-btn sim-dish', onclick: () => push({ op: 'treat', itemId: pile.itemId, star: pile.star }, 'qtePerfect') }, [goodOf(pile.name), el('span', { text: `${'★'.repeat(pile.star)}${pile.name}` })])) : el('span', { class: 'small muted', text: t`库房里没东西可上` }))
      : came.effects.length ? el('p', { class: 'small' }, [el('b', { text: told(came.effects) })]) : null,
  ].filter(Boolean))
}
