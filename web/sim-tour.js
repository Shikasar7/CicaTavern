// @ts-check
// 怎么玩: a first walk round the venue's board (web/sim-board.js), a lit part at a time: what the player is here to do,
// what each part is for, how hours, days and turns go, when an order takes effect and what the writing model does with
// it. Shown once for each card (kept on the device), at a venue's first story or the first time its board is opened on the
// first day; skipped with one tap and had again from the board's 怎么玩.
import { hasEndings } from '/shared/sim/endings.js'
import { t } from '/i18n.js'
import { houseOn } from '/sim-house.js'

/** Where a card's walk is noted as had. A card imported anew is another card: its player may be new to it. */
export const tourKey = card => 'cicatavern.simTour.' + card
export const tourSeen = card => { try { return localStorage.getItem(tourKey(card)) === '1' } catch { return true } }
const noteSeen = card => { try { localStorage.setItem(tourKey(card), '1') } catch {} }
/** Closed with this, the walk was cut short by the page and not by the player: it is had again next time. */
export const TOUR_LATER = 'later'

/**
 * The steps for a venue, in its own words. Each: { title, text: [paragraphs], at (a selector in the board, '' for none),
 * tab (the ledger's page it needs), list (short lines to do) }.
 */
export function tourSteps({ book, preview, moneyShown }) {
  const venue = book.words?.venue || t`铺面`
  const money = book.words?.money || t`金币`
  const hour = book.words?.ap || t`行动点`
  const close = book.words?.openBtn || t`开张营业`
  const named = kind => book.slots?.find(slot => slot.kind === kind && preview.slots?.some(one => one.id === slot.id && one.unlocked))?.name
  const [hall, field, stove] = [named('service'), named('grow'), named('craft')]
  // One that makes by the batch and sells by the guest has its own way of getting through a day.
  const house = houseOn(book)
  return [
    {
      title: t`你是这间${venue}的掌柜`, at: '',
      text: [
        hasEndings(book) ? t`这一局一共 ${book.length} 天，怎么收场，看你这些天怎么过。` : t`一天一天把它开下去，没有尽头。`,
        book.debt && preview.debt ? t`眼下最要紧的一件：${book.debt.name}。还欠 ${moneyShown(book, preview.debt)} ${money}，第 ${book.debt.due} 天到期。` : '',
        t`先花一分钟看看怎么玩，也可以跳过，以后点盘面上的「怎么玩」再看。`,
      ],
    },
    { title: t`日子`, at: '.sim-date', text: [t`左上角是第几天、今天的行情和要还的钱。点季节那个大字翻黄历，节日、考核、约好的人都写在上面。`] },
    { title: t`${hour}：一天能做几件事`, at: '.sim-ap', text: [house ? t`一天有 ${preview.maxAp} 个，花在人和外头的事上：陪人说话、谈心、练功、去打一张悬赏，或亲自照看一批货。排班、生产和定菜单都不花。` : t`一天有 ${preview.maxAp} 个。种东西、做东西、陪人说话、教人练功，各花 1 个；派人去哪儿干活、买卖东西不花。`, t`用完也不要紧，过了这一天又是满的。`] },
    { title: t`木牌是店里的地方`, at: '.sim-sign', text: [house ? t`地和灶要定一张单子，派个人守着，TA 就照单子一直做下去；大堂这些地方要摆菜单，客人只点菜单上有的。` : t`点一块木牌，派谁去、种什么、做什么，都在里面。没人的地方不出活，也少进账。`] },
    book.scenes?.length > 1 ? { title: t`店里不止一处`, at: '.sim-scenes', text: [t`点这几块牌子，换到${book.scenes.slice(1).map(scene => scene.name).join(t`、`)}去看。锁着的写着要赎哪张地契、多少钱。`, t`黄的数字是那边有几处东西好了可收，红的是有几处闲着没活干；点一下牌子，底下会写是哪几处。「全收」这些按钮一下管所有地方。`] } : null,
    house ? { title: t`下一步`, at: '.sim-plate', text: [t`不知道干什么的时候看这儿：这一章还差什么，钱够了先买哪样，今天有什么事不能拖。`] } : null,
    house ? { title: t`客人`, at: '.sim-take', text: [t`每天来的客人分几类，各自偏好不同货品。今天明天哪类客人多，点开对应场地就能看到，照着提前备货。`] } : null,
    { title: t`账册`, at: '.sim-tabs', tab: 'cast', text: [t`这一排是账册的几页：来客、伙计、招募、库房这些，各管一摊。带数字的，是那一页有事等你看。`] },
    { title: t`先安排，再发出去`, at: '.sim-ops-bar, .sim-foot', text: [t`在盘面上点的事，先记在「本轮已安排」里，这时候还没有真的发生，点 × 就能撤回。`, t`等你发出一句话，或者点「${close}」，才一起生效，写故事的模型照着写出来。`] },
    { title: t`一轮和一天`, at: '.sim-open', text: [t`在输入框里说话是一轮：还在同一天，用来和人聊天、办眼前的事，说几轮都行。`, t`点「${close}」也是一轮，但会结账、发工钱，然后到第二天。天数只在这时候往前走。`] },
    { title: t`盘面管账，模型写故事`, at: '', text: [t`钱、库存、谁在哪儿，由盘面算，模型不会算错你的账。`, t`盘面上写着「有件事等你拿主意」的，在盘面上选，结果会动钱、好感和各方的态度。故事末尾给的选项，等于替你写好的一句话，选了就发出去。`] },
    {
      title: t`第一天可以这么过`, at: '',
      text: [],
      list: [
        hall ? t`点「${hall}」，派一个会待客的去` : t`点一块木牌，派个人去`,
        field ? (house ? t`点「${field}」，定一张单子，派个人守着` : t`点「${field}」，放点东西进去，过几天能收`) : '',
        house && stove ? t`点「${stove}」，也定一张单子：菜做熟了才卖得上价` : '',
        book.factions?.length ? t`在「来客」页挑个人说几句话` : t`在「伙计」页挑个人说几句话`,
        t`在输入框里说一句话，看看故事怎么接`,
        t`点「${close}」，看今天的账`,
      ].filter(Boolean),
    },
  ].filter(Boolean).map(step => ({ ...step, text: step.text.filter(Boolean) }))
}

/**
 * @param options - { el, steps (tourSteps), board() → the board's element, opens(tab): the board opened (at the ledger's
 *   page `tab`, if any) before a step that points at it, theme, look, done(), card: whose walk it is }
 * @returns the dialog, or null when one is open already
 */
export function openSimTour({ el, steps, board, opens, theme = '', look = '', card: whose = '', done = () => {} }) {
  if (document.querySelector('.sim-tour')) return null
  let at = 0
  const light = el('div', { class: 'sim-tour-light', 'aria-hidden': 'true' })
  const card = el('div', { class: 'sim-tour-card' })
  const dialog = el('dialog', { class: `sim-tour ${theme}`, 'data-look': look, 'aria-label': t`怎么玩` }, [light, card])
  const target = () => {
    const found = steps[at].at ? [...(board()?.querySelectorAll(steps[at].at) ?? [])].filter(one => one.getClientRects().length) : []
    return found[0] ?? null
  }

  function place() {
    const part = target()
    const r = part?.getBoundingClientRect()
    const [vw, vh] = [innerWidth, innerHeight]
    const lit = r && r.bottom > 0 && r.top < vh && r.width > 0
    light.hidden = !lit
    dialog.classList.toggle('plain', !lit)
    const box = card.getBoundingClientRect()
    if (!lit) return Object.assign(card.style, { left: `${(vw - box.width) / 2}px`, top: `${Math.max(12, (vh - box.height) / 2)}px` })
    const pad = 6
    const [left, top, right, bottom] = [Math.max(4, r.left - pad), Math.max(4, r.top - pad), Math.min(vw - 4, r.right + pad), Math.min(vh - 4, r.bottom + pad)]
    Object.assign(light.style, { left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px` })
    // Below it, above it, else beside it: wherever the card is whole.
    const y = bottom + 12 + box.height < vh - 8 ? bottom + 12 : top - 12 - box.height > 8 ? top - 12 - box.height : Math.max(8, Math.min(vh - box.height - 8, top))
    const beside = y < bottom && y + box.height > top
    const x = beside ? (left - 12 - box.width > 8 ? left - 12 - box.width : right + 12) : (left + right - box.width) / 2
    Object.assign(card.style, { left: `${Math.max(8, Math.min(vw - box.width - 8, x))}px`, top: `${y}px` })
  }

  function show(next) {
    at = Math.max(0, Math.min(steps.length - 1, next))
    const step = steps[at]
    const last = at === steps.length - 1
    if (step.at) opens(step.tab ?? '')
    card.replaceChildren(...[
      el('h3', { text: step.title }),
      ...step.text.map(text => el('p', { text })),
      step.list?.length ? el('ol', {}, step.list.map(text => el('li', { text }))) : null,
      el('div', { class: 'sim-tour-foot' }, [
        el('span', { class: 'sim-tour-dots', role: 'img', 'aria-label': `${at + 1} / ${steps.length}` }, steps.map((_, i) => el('i', { class: i === at ? 'on' : '' }))),
        last ? null : el('button', { type: 'button', class: 'btn small ghost', text: t`跳过`, onclick: () => dialog.close() }),
        at ? el('button', { type: 'button', class: 'btn small', text: t`上一步`, onclick: () => show(at - 1) }) : null,
        el('button', { type: 'button', class: 'btn small primary', text: last ? t`开始吧` : at ? t`下一步` : t`带我看看`, onclick: () => (last ? dialog.close() : show(at + 1)) }),
      ].filter(Boolean)),
    ].filter(Boolean))
    const part = target()
    const r = part?.getBoundingClientRect()
    if (r && (r.top < 60 || r.bottom > innerHeight - 20)) part.scrollIntoView({ block: 'center', behavior: 'instant' })
    place()
    card.querySelector('.btn.primary').focus({ preventScroll: true })
  }

  const onKey = event => {
    if (event.key === 'ArrowRight' && at < steps.length - 1) show(at + 1)
    else if (event.key === 'ArrowLeft' && at) show(at - 1)
  }
  dialog.addEventListener('keydown', onKey)
  addEventListener('resize', place)
  // The board's pictures come in after it opens, and move what is pointed at.
  const settle = setInterval(place, 400)
  dialog.addEventListener('close', () => {
    clearInterval(settle)
    removeEventListener('resize', place)
    if (dialog.returnValue !== TOUR_LATER) noteSeen(whose)
    dialog.remove()
    done()
  })
  document.body.append(dialog)
  dialog.showModal()
  show(0)
  return dialog
}
