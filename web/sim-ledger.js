// @ts-check
// 掌柜的账本 and the 名录 on the 模拟经营 board (web/shared/sim/ledger.js): the aims of these seven days, one of them to take on, and
// the pages of what the house has come to know. web/sim-board.js puts both on the page of its standing.
import { t } from '/i18n.js'
import { dishChoices, feastNow, feastsOn, laidOn } from '/shared/sim/feasts.js'
import { albumOf, roundDays, ledgerOn, offersNow, pledgeNow } from '/shared/sim/ledger.js'

/** What an aim asks, in a few words. `step`: how one the 品级 asks too is told; `money`: how an amount is. */
export function pledgeAsk(ask, { step, money }) {
  return ({
    sold: () => (ask.tag ? t`卖出 ${ask.need} 份${ask.tag}` : t`卖出 ${ask.need} 份`),
    served: () => t`招呼 ${ask.need} 位客人`,
    fine: () => t`做出 ${ask.need} 份三星以上的货`,
    hunts: () => t`办成 ${ask.need} 张悬赏`,
    treks: () => t`出门 ${ask.need} 趟`,
    forged: () => t`打出 ${ask.need} 件装备`,
    fed: () => t`喂活物 ${ask.need} 顿`,
    takings: () => t`进账 ${money(ask.need)}`,
    bought: () => t`再赎 ${ask.need} 张地契`,
  })[ask.id]?.() ?? step(ask)
}
const PAGE_WORDS = () => ({ goods: [t`菜谱`, t`做过的货`], best: [t`极品`, t`出过极品的货`], guests: [t`来客`, t`亲手上过菜的客人`], bosses: [t`头目`, t`打赢过的头目`], wild: [t`山野`, t`养过的活物、去过的地方`] })
const GOOD_WORDS = gives => ({ patrons: () => t`每天多来 ${gives.n} 位客人`, fresh: () => t`菜多放 ${gives.n} 天`, warm: () => t`陪客人好感涨得更快`, thrift: () => t`打造每样省一份料`, carry: () => t`出门多带 ${gives.n} 份吃食` })[gives.id]?.() ?? ''

/** @param words - { step(ask), money(n), gains(effects): what an aim brings, in a line } → nodes */
export function ledgerPage({ el, push }, sim, book, words, { opened, toggle }) {
  if (!ledgerOn(book)) return []
  const now = pledgeNow(sim, book), offers = offersNow(sim, book)
  const aim = (item, extra) => el('section', { class: `sim-pledge${now?.done ? ' done' : ''}` }, [
    el('div', { class: 'sim-pledge-head' }, [el('strong', { text: item.name }), el('small', { text: pledgeAsk(item.ask, words) })]),
    item.note ? el('p', { class: 'small muted', text: item.note }) : null,
    el('p', { class: 'small' }, [el('b', { text: t`奖：` }), words.gains(item.gives)]),
    ...extra,
  ].filter(Boolean))
  const pages = albumOf(sim, book)
  return [
    el('div', { class: 'sim-mini-label', text: now ? now.done ? t`这七天的盼头：成了！` : t`这七天的盼头（还剩 ${now.left} 天）` : t`这七天的盼头：挑一件认下，从认下那天数起，做不成也不罚` }),
    ...(now ? [aim(now.item, [el('div', { class: 'sim-beast-bar' }, [el('span', { text: now.done ? t`成了` : '' }), el('span', { class: 'sim-bond-bar' }, [el('i', { style: `width:${Math.round((now.done ? 1 : now.have / now.need) * 100)}%` })]), el('span', { text: now.done ? '✓' : now.item.ask.id === 'takings' || now.item.ask.id === 'earned' ? `${words.money(now.have)} / ${words.money(now.need)}` : `${now.have}/${now.need}` })])])]
      : offers.map(item => aim(item, [el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`认下这件`, onclick: () => push({ op: 'pledge', id: item.id }, 'qteGood') })]))),
    el('div', { class: 'sim-mini-label', text: t`名录` }),
    el('div', { class: 'sim-album' }, pages.map(page => {
      const [name, note] = PAGE_WORDS()[page.id], open = opened === page.id, next = page.marks.find(mark => !mark.done)
      return el('div', { class: `sim-album-page${open ? ' open' : ''}` }, [
        el('button', { type: 'button', 'aria-expanded': String(open), title: note, onclick: () => toggle(open ? '' : page.id) }, [
          el('b', { text: name }), el('span', { text: `${page.names.length}/${page.all}` }),
          el('small', { text: next ? t`到 ${next.at}：${GOOD_WORDS(next.gives)}` : t`都拿到了` }),
        ]),
        open ? el('div', { class: 'sim-album-names' }, [
          ...page.names.map(one => el('span', { text: one })), page.names.length < page.all ? el('span', { class: 'none', text: t`还差 ${page.all - page.names.length}` }) : null,
          ...page.marks.map(mark => el('p', { class: `small${mark.done ? ' met' : ' muted'}`, text: `${mark.done ? '✓ ' : ''}${mark.at} · ${GOOD_WORDS(mark.gives)}` })),
        ].filter(Boolean)) : null,
      ].filter(Boolean))
    })),
  ]
}
/** Whether an aim waits to be taken on. */
export const aimsWaiting = (sim, book) => Number(offersNow(sim, book).length > 0 && (sim.day - 1) % roundDays(book) < roundDays(book) - 1)

// ─── 席面 (web/shared/sim/feasts.js) ─────────────────────────────────────────

const STARS = () => ['', '', t`二星`, t`三星`, t`极品`]
/** What a dish asks for, in a few words. */
const dishText = (dish, book) => {
  const name = dish.any ? t`随你放什么` : dish.item ? book.catalog.find(item => item.id === dish.item)?.name ?? '' : t`${dish.tag}类`
  return `${dish.star ? t`${STARS()[dish.star]}以上的` : ''}${name} ×${dish.count}`
}
/** The table being laid, dish by dish; null with none made known. `gains`: what it brings, in a line. */
export function feastCard({ el, push, goodOf }, sim, book, gains) {
  const now = feastsOn(book) ? feastNow(sim, book) : null
  if (!now) return null
  const { feast, left } = now, dishes = laidOn(sim, feast), there = dishes.filter(one => one.laid).length
  return el('section', { class: `sim-feast${there === dishes.length ? ' full' : ''}` }, [
    el('div', { class: 'sim-pledge-head' }, [el('strong', { text: feast.name }), el('small', { text: left > 1 ? t`第 ${feast.day} 天开席，还有 ${left - 1} 天` : t`今晚开席` }), el('em', { text: `${there}/${dishes.length}` })]),
    feast.note ? el('p', { class: 'small muted', text: feast.note }) : null,
    el('div', { class: 'sim-feast-dishes' }, dishes.map(({ dish, laid }, i) => {
      const choices = laid ? [] : dishChoices(sim, book, dish).slice(0, 3)
      return el('div', { class: laid ? 'laid' : '' }, [
        el('span', { class: 'sim-feast-dish' }, [laid ? goodOf(laid.name) : null, el('b', { text: laid ? `${laid.name} ×${laid.count}` : dishText(dish, book) }), laid ? el('small', { text: t`备下了` }) : null].filter(Boolean)),
        laid ? null : choices.length ? el('span', { class: 'sim-chip-wrap' }, choices.map(one => el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`放${one.name}（有 ${one.count}）`, onclick: () => push({ op: 'lay', id: feast.id, dish: i, itemId: one.itemId }, 'qteGood') }))) : el('small', { class: 'muted', text: t`库房里还不够` }),
      ].filter(Boolean))
    })),
    el('p', { class: 'small' }, [el('b', { text: t`齐了：` }), gains(feast.gives)]),
    feast.some.length ? el('p', { class: 'small' }, [el('b', { text: t`差一样：` }), gains(feast.some)]) : null,
    el('p', { class: 'small muted', text: t`放上去就拿不下来了，也不会放坏。备到只差一样，当晚的客人会多三成。` }),
  ].filter(Boolean))
}
/** How many of its dishes could be put by now. */
export const dishesWaiting = (sim, book) => {
  const now = feastsOn(book) ? feastNow(sim, book) : null
  return now ? laidOn(sim, now.feast).filter(({ dish, laid }) => !laid && dishChoices(sim, book, dish).length).length : 0
}
