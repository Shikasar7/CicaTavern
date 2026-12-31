// @ts-check
// 黄历: the venue's days on one page (web/shared/sim/calendar.js works out what is on them). Opened from the date on the
// board: the days by season, what the day picked holds and what to have ready for it, people to agree a day with, the
// player's own notes, and on their days the travelling merchant's goods and the auction's lots.
import { DATE_AHEAD, DATE_BOND, DATE_MISSED, FESTIVAL_MULT, LOCKDOWN_MULT, agendaOf, bidOf, canMeet, dateWith, dayHas, marketOf, spanOf } from '/shared/sim/calendar.js'
import { moneyShown, seasonOfDay } from '/shared/sim/effects.js'
import { currentGoalOf, eventMoneyBase } from '/shared/sim/engine.js'
import { memberNames } from '/shared/sim/factions.js'
import { gearById } from '/shared/sim/gear.js'
import { gearText, gradeWord } from '/sim-person.js'
import { comingWord } from '/sim-shadow.js'
import { t } from '/i18n.js'

const SEASONS = () => ({ spring: t`春`, summer: t`夏`, autumn: t`秋`, winter: t`冬` })
/** The seal a thing is marked with: 朱 what is owed, 金 what everyone knows of, 墨 what is posted, 桃 people, 青 what follows. */
const SEAL = { goal: 'due', debt: 'due', last: 'due', festival: 'open', feast: 'open', auction: 'open', peddler: 'open', event: 'open', lockdown: 'posted', notice: 'posted', date: 'people', birthday: 'people', follow: 'next', ready: 'next', back: 'next', order: 'next', run: 'next', note: 'own' }
const BID_WORDS = () => ({ low: t`压着出`, fair: t`实价`, generous: t`志在必得` })
const KIND_WORDS = () => ({ festival: t`节日`, feast: t`席面`, auction: t`拍卖会`, peddler: t`云游商人`, lockdown: t`封锁`, notice: t`告示`, event: t`有事`, date: t`约定`, birthday: t`生辰`, goal: t`考核`, debt: t`还债`, last: t`最后一天`, follow: t`后续`, ready: t`收成`, back: t`归队`, order: t`委托`, run: t`夜路`, note: t`自己记的` })

/** What a thing on the calendar is called. */
export function entryTitle(item, book) {
  if (item.kind === 'goal') return item.big ? t`季末大考` : book.goals?.label || t`考核`
  if (item.kind === 'debt') return t`${item.name}到期`
  if (item.kind === 'last') return t`这一局的最后一天`
  if (item.kind === 'event') return item.title
  if (item.kind === 'date') return item.by === 'them' ? t`${item.who}想约你` : t`和${item.who}有约`
  if (item.kind === 'birthday') return t`${item.who}的生辰`
  if (item.kind === 'run') return t`${item.who}押${item.name}回来`
  if (item.kind === 'follow' && item.shadow) return comingWord(item.shadow)
  if (item.kind === 'follow') return item.hint || (item.title ? t`「${item.title}」还没完` : t`还有后续`)
  if (item.kind === 'ready') return t`${item.item}可以收了`
  if (item.kind === 'back') return t`${item.who}歇好了`
  if (item.kind === 'order') return t`要${item.item}的委托到期`
  if (item.kind === 'note') return item.text
  return item.name
}

const whenWord = days => (days <= 0 ? t`今天` : days === 1 ? t`明天` : days === 2 ? t`后天` : t`${days} 天后`)

/** The next things worth a line by the date: [{ day, text }], at most `most`. What ripens and who is back are on the board already. */
export function nextUp(sim, book, seedBase, most = 2) {
  return agendaOf(sim, book, { seedBase })
    .filter(item => (item.to ?? item.day) >= sim.day && item.day <= sim.day + 7 && !item.done && !['goal', 'ready', 'back', 'order', 'last'].includes(item.kind))
    .slice(0, most)
    .map(item => ({ day: item.day, kind: item.kind, text: t`${whenWord(item.day - sim.day)} ${entryTitle(item, book)}` }))
}

const statLabel = (book, id) => book?.statWords?.[id] || { craft: t`手艺`, host: t`待客`, arms: t`武艺`, wits: t`机灵` }[id]
/** What a lot or a piece of goods is. */
export function offerTitle(offer, book) {
  if (offer.what === 'token') return t`${book.recruit?.token || t`招贤帖`} ×${offer.count}`
  if (offer.what === 'insight') return t`心得 ×${offer.count}`
  if (offer.what === 'core') return t`${book.words?.core || t`星核`} ×${offer.count}（升五星用，难得一见）`
  if (offer.what === 'dust') return t`${book.words?.dust || t`星辉`} ×${offer.count}（给人升星用）`
  if (offer.what === 'gear') {
    const item = gearById(book, offer.gear)
    return item ? `${item.name}（${gradeWord(item)} · ${gearText(item, book, statLabel)}）` : offer.name // i18n-ignore: brackets
  }
  if (offer.what === 'recipe') return t`${offer.name}的方子`
  return `${offer.star ? `${'★'.repeat(offer.star)} ` : ''}${offer.name} ×${offer.count}`
}

/**
 * Opens the 黄历. `context()` → { book, preview, seedBase } as the board shows them now (asked for again after every
 * operation), or null when the chat is gone; `push(op)` queues an operation; `looked(book)` → { theme, look }; `icon`, the cross that closes it.
 */
export function openAlmanac({ el, icon, context, push, looked, faceOf }) {
  const first = context()
  if (!first) return null
  const { theme, look } = looked(first.book)
  let picked = first.preview.day
  let moving = ''
  let who = ''
  const dialog = el('dialog', { class: `dialog sim-report-dialog sim-almanac ${theme}`, 'data-look': look, 'aria-label': t`黄历` })
  const grid = el('div', { class: 'sim-days', role: 'grid', 'aria-label': t`日子` })
  const side = el('div', { class: 'sim-day-side' })
  const title = el('h3', {})
  const act = op => { push(op); draw() }

  /** What to have ready, what the day is like, what comes of missing it. */
  function told(item, { book, preview, seedBase }) {
    const money = book.words?.money || t`金币`
    if (item.kind === 'goal') {
      const goal = currentGoalOf(book, item.day)
      return goal ? t`打烊时账上要有 ${moneyShown(book, goal.target)} ${money}，现在有 ${moneyShown(book, preview.funds)}。` : ''
    }
    if (item.kind === 'debt') return t`还欠 ${moneyShown(book, preview.debt)} ${money}，在这天打烊前还清。`
    if (item.kind === 'last') return t`这天打烊以后就是结局。`
    if (item.kind === 'festival') return [item.note, item.tag ? t`「${item.tag}」的货和人手这天生意 ×${FESTIVAL_MULT}。` : t`这天生意 ×${FESTIVAL_MULT}。`, t`来客更多；约在这天见面，好感加倍。`].filter(Boolean)
    if (item.kind === 'auction') return [item.note, t`只这一天。出价压着，发送以后才知道拍没拍到；没拍到不花钱。`].filter(Boolean)
    if (item.kind === 'peddler') return [item.note, t`货比市面上好，也便宜些，过了这几天就走。`].filter(Boolean)
    if (item.kind === 'lockdown') return [item.note, t`没有新客上门；走不掉的客人多住几晚，生意 ×${LOCKDOWN_MULT}。要紧的货提前备下。`].filter(Boolean)
    if (item.kind === 'date') {
      if (item.done) return t`已经见过了。`
      if (item.by === 'them') return t`还没答应。不答应也不伤和气。`
      const feast = dayHas(book, item.day, 'festival', seedBase)
      return t`当天花 1 点${book.words?.ap || t`行动点`}赴约，好感 +${DATE_BOND * (feast ? 2 : 1)}；没去 −${DATE_MISSED}。提前一天改期不要紧。`
    }
    if (item.kind === 'birthday') return t`这天送礼，好感加倍。`
    return item.note ?? ''
  }

  function marketRows(ctx) {
    const { book, preview, seedBase } = ctx
    const market = marketOf(preview, book, eventMoneyBase(book, preview.day), seedBase)
    if (!market) return []
    const money = book.words?.money || t`金币`
    return market.offers.map(offer => {
      const done = offer.done
      const said = done === true || done?.bought ? t`买下了` : done?.bid && done.won === undefined ? t`出了 ${moneyShown(book, done.bid)} ${money}，发送后揭晓` : done?.won ? t`拍下了，花了 ${moneyShown(book, done.paid)} ${money}` : done ? t`被别人拍走了` : ''
      const worth = offer.what === 'token' || offer.what === 'insight' || offer.what === 'recipe' || offer.what === 'dust' && market.kind !== 'auction' ? '' : market.kind === 'auction' ? t`估价 ${moneyShown(book, offer.price)} ${money}` : ''
      const buttons = said ? null : market.kind === 'auction'
        ? el('span', { class: 'sim-bids' }, ['low', 'fair', 'generous'].map(stance => el('button', { type: 'button', class: 'sim-mini-btn', disabled: preview.funds < bidOf(offer, stance), title: t`出 ${moneyShown(book, bidOf(offer, stance))} ${money}`, text: `${BID_WORDS()[stance]} ${moneyShown(book, bidOf(offer, stance))}`, onclick: () => act({ op: 'trade', offer: offer.id, stance, ...(offer.gear ? { gear: offer.gear } : {}) }) })))
        : el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: preview.funds < offer.price, text: t`买 · ${moneyShown(book, offer.price)} ${money}`, onclick: () => act({ op: 'trade', offer: offer.id, ...(offer.gear ? { gear: offer.gear } : {}) }) })
      return el('div', { class: 'sim-offer' }, [el('span', {}, [el('b', { text: offerTitle(offer, book) }), said || worth ? el('small', { text: said || worth }) : null].filter(Boolean)), buttons].filter(Boolean))
    })
  }

  function entry(item, ctx) {
    const { preview } = ctx
    const own = item.kind === 'date' && !item.done
    return el('div', { class: `sim-entry seal-${SEAL[item.kind] ?? 'open'}` }, [
      item.kind === 'date' ? faceOf(item.who, 'sim-entry-face') : el('i', { 'aria-hidden': 'true', text: [...(KIND_WORDS()[item.kind] ?? '')][0] ?? '·' }),
      el('div', {}, [
        el('strong', { text: entryTitle(item, ctx.book) }),
        item.to ? el('small', { text: t`第 ${item.day} 到 ${item.to} 天` }) : null,
        ...[told(item, ctx)].flat().filter(Boolean).map(text => el('p', { text })),
        own && item.by === 'them' ? el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: item.day <= preview.day, text: t`答应`, onclick: () => act({ op: 'agree', who: item.who, day: item.day }) }) : null,
        own && item.day === preview.day ? el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: preview.ap < 1, text: t`赴约`, onclick: () => act({ op: 'meet', who: item.who }) }) : null,
        own && item.by !== 'them' && item.day > preview.day ? el('button', { type: 'button', class: 'sim-mini-btn', 'aria-pressed': String(moving === item.who), text: moving === item.who ? t`点一天改过去` : t`改期`, onclick: () => { moving = moving === item.who ? '' : item.who; draw() } }) : null,
        item.kind === 'note' ? el('button', { type: 'button', class: 'sim-mini-btn', text: t`划掉`, onclick: () => act({ op: 'unnote', id: item.id }) }) : null,
      ].filter(Boolean)),
    ])
  }

  function drawDay(ctx, all) {
    const { book, preview } = ctx
    const items = all.filter(item => picked >= item.day && picked <= (item.to ?? item.day))
    const away = picked - preview.day
    const people = [...new Set([...Object.keys(preview.cast ?? {}), ...Object.keys(preview.bonds ?? {}), ...memberNames(book)])].filter(name => canMeet(preview, book, name) && !dateWith(preview, name))
    if (!people.includes(who)) who = people[0] ?? ''
    const choose = el('select', { 'aria-label': t`约谁`, onchange: e => { who = e.target.value } }, people.map(name => el('option', { value: name, text: name })))
    choose.value = who
    const note = el('input', { type: 'text', maxlength: 40, placeholder: t`在这天记一笔`, 'aria-label': t`在这天记一笔` })
    const keep = () => { if (note.value.trim()) act({ op: 'note', day: picked, text: note.value.trim() }) }
    note.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing) keep() })
    const open = away === 0 ? marketRows(ctx) : []
    const soon = all.filter(item => item.day > picked).slice(0, 5)
    side.replaceChildren(...[
      el('div', { class: 'sim-day-head' }, [el('h4', { text: t`第 ${picked} 天` }), el('span', { text: away < 0 ? t`过去了` : whenWord(away) })]),
      ...items.map(item => entry(item, ctx)),
      items.length ? null : el('p', { class: 'muted', text: t`这天还没有事。` }),
      open.length ? el('div', { class: 'sim-market' }, open) : null,
      away > 0 && away <= DATE_AHEAD && people.length ? el('div', { class: 'sim-day-row' }, [choose, el('button', { type: 'button', class: 'sim-mini-btn', text: t`约在这天`, onclick: () => act({ op: 'agree', who, day: picked }) })]) : null,
      away >= 0 ? el('div', { class: 'sim-day-row' }, [note, el('button', { type: 'button', class: 'sim-mini-btn', text: t`记下`, onclick: keep })]) : null,
      soon.length ? el('div', { class: 'sim-soon' }, [el('h5', { text: t`再往后` }), ...soon.map(item => el('button', { type: 'button', class: `seal-${SEAL[item.kind] ?? 'open'}`, onclick: () => { picked = item.day; draw() } }, [el('b', { text: String(item.day) }), el('span', { text: entryTitle(item, book) })]))]) : null,
    ].filter(Boolean))
  }

  function draw() {
    const ctx = context()
    if (!ctx) return dialog.close()
    const { book, preview, seedBase } = ctx
    const [from, to] = spanOf(preview, book)
    picked = Math.max(from, Math.min(to, picked))
    const all = agendaOf(preview, book, { seedBase })
    title.textContent = t`黄历 · 第 ${preview.day} 天`
    const focused = grid.contains(document.activeElement)
    let season = ''
    const cells = []
    for (let day = from; day <= to; day++) {
      const now = seasonOfDay(day, book)
      if (now !== season) {
        season = now
        cells.push(el('b', { class: `sim-days-season ${season}`, text: SEASONS()[season] }))
      }
      const on = all.filter(item => day >= item.day && day <= (item.to ?? item.day))
      const main = on.find(item => !['ready', 'back', 'order'].includes(item.kind))
      cells.push(el('button', {
        type: 'button',
        class: `sim-day ${season}${day < preview.day ? ' past' : ''}${day === preview.day ? ' today' : ''}`,
        'aria-pressed': String(day === picked),
        'aria-label': [t`第 ${day} 天`, ...on.map(item => entryTitle(item, book))].join(t`，`),
        onclick: () => {
          if (moving && day > preview.day) act({ op: 'postpone', who: moving, day })
          moving = ''
          picked = day
          draw()
        },
      }, [
        el('span', { text: String(day) }),
        main ? el('em', { class: `seal-${SEAL[main.kind] ?? 'open'}`, text: main.who ?? entryTitle(main, book) }) : null,
        el('i', { 'aria-hidden': 'true' }, [...new Set(on.map(item => SEAL[item.kind] ?? 'open'))].slice(0, 4).map(seal => el('u', { class: `seal-${seal}` }))),
      ].filter(Boolean)))
    }
    grid.replaceChildren(...cells)
    grid.classList.toggle('moving', Boolean(moving))
    if (focused) grid.querySelector('[aria-pressed="true"]')?.focus()
    drawDay(ctx, all)
  }

  dialog.append(
    el('div', { class: 'sim-dialog-head' }, [title, el('button', { type: 'button', class: 'btn ghost icon', 'aria-label': t`关闭`, html: icon, onclick: () => dialog.close() })]),
    el('div', { class: 'sim-almanac-body' }, [grid, side]),
  )
  dialog.addEventListener('close', () => dialog.remove())
  draw()
  document.body.append(dialog)
  dialog.showModal()
  grid.querySelector('.today')?.focus()
  return dialog
}
