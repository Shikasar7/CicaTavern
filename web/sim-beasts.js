// @ts-check
// 活物 on the 模拟经营 board (web/shared/sim/beasts.js): a card for each that lives here, with what it is fed, how far it has
// come, what it does about the house, and the next form it can grow into. web/sim-board.js puts them on the crew's page and
// on the page of whoever one lives with.
import { t } from '/i18n.js'
import { tameChance, wentOut } from '/shared/sim/trek.js'
import { PLACED, beastBars, beastCap, beastDef, beastNeeds, beastWell, beastsOf, formOf, mealsFor, nextForm, penRoom, pensUsed, postsFor } from '/shared/sim/beasts.js'
import { needRow } from '/sim-forge.js'

/** What a beast does about the house, in a few words. */
export const beastJobText = job => ({
  fresh: () => t`菜多放 ${job.value} 天`,
  patrons: () => t`每天多来 ${job.value} 位客人`,
  guard: () => t`找上门的麻烦少一些`,
  carry: () => t`出门多带 ${job.value} 份干粮`,
  harvest: () => t`它在的地方多收 ${job.value} 格`,
  quality: () => t`它在的地方容易出好货`,
})[job?.id]?.() ?? ''

const bar = (el, label, have, most, text) => el('div', { class: 'sim-beast-bar' }, [el('span', { text: label }), el('span', { class: 'sim-bond-bar' }, [el('i', { style: `width:${Math.max(0, Math.min(100, Math.round((have / Math.max(1, most)) * 100)))}%` })]), el('span', { text })])

/** One of them. `tools`: { el, push, goodOf, pictureFor }. */
export function beastCard(tools, one, sim, book) {
  const { el, push, goodOf, pictureFor } = tools
  const def = beastDef(book, one.id), form = formOf(book, one), next = nextForm(sim, book, one.id)
  const fed = one.fed === sim.day, petted = one.pet === sim.day
  const meals = fed ? [] : mealsFor(sim, book, one.id).filter((meal, i, all) => all.findIndex(other => other.pile.itemId === meal.pile.itemId) === i).slice(0, 3)
  const places = postsFor(sim, book, one.id)
  const src = pictureFor(form.name), top = one.level >= beastCap(book, one)
  const placed = [form.job, form.also].some(job => PLACED[job?.id])
  return el('section', { class: `sim-beast${next?.ready ? ' ready' : ''}` }, [
    el('div', { class: 'sim-beast-pic' }, [src ? el('img', { src, alt: form.name }) : el('span', { class: 'sim-good fallback', 'aria-hidden': 'true', text: def.name.slice(0, 1) })]),
    el('div', { class: 'sim-beast-main' }, [
      el('div', { class: 'sim-beast-head' }, [el('strong', { text: form.name }), el('small', { text: [form.name === def.name ? '' : def.name, def.with ? t`跟着${def.with}住` : ''].filter(Boolean).join(' · ') })]),
      el('p', { class: 'small muted', text: form.note ?? def.note ?? '' }),
      bar(el, t`${one.level} 级`, top ? 1 : one.exp, top ? 1 : beastNeeds(one.level, book), top ? (next ? t`长不动了，等进化` : t`到顶了`) : `${one.exp}/${beastNeeds(one.level, book)}`),
      bar(el, t`亲近`, one.close, 100, String(one.close)),
      el('p', { class: 'small', text: !beastWell(sim, one, book) ? t`饿着肚子，不肯帮忙` : [form.job, form.also].map(beastJobText).filter(Boolean).join(t`、`) }),
      el('div', { class: 'sim-chip-wrap' }, [
        fed ? el('span', { class: 'small muted', text: t`今天喂过了` }) : meals.length ? null : el('span', { class: 'small muted', text: t`库房里没有它肯吃的` }),
        ...meals.map(({ pile, taste }) => el('button', { type: 'button', class: `sim-mini-btn${taste === 'loves' ? ' primary' : ''}`, title: taste === 'loves' ? t`它最爱这个` : '', onclick: () => push({ op: 'feed', beast: one.id, itemId: pile.itemId }, 'qteGood') }, [t`喂${pile.name}`, taste === 'loves' ? ' ♥' : ''])),
        petted ? null : el('button', { type: 'button', class: 'sim-mini-btn', disabled: sim.ap < 1, text: t`陪它玩（${book.words?.ap || t`行动点`} 1）`, onclick: () => push({ op: 'pet', beast: one.id }, 'qteGood') }),
        placed && places.length ? el('select', { class: 'sim-event-select', 'aria-label': t`让它去哪儿`, disabled: one.moved === sim.day, title: one.moved === sim.day ? t`一天只换一次地方` : '', onchange: e => push({ op: 'post_beast', beast: one.id, slotId: e.target.value }, 'tap') }, [el('option', { value: '', text: t`让它去哪儿` }), ...places.map(slot => el('option', { value: slot.id, selected: one.post === slot.id, text: book.slots.find(place => place.id === slot.id)?.name ?? slot.id }))]) : null,
      ].filter(Boolean)),
      next ? el('div', { class: 'sim-beast-next' }, [
        next.ready
          ? el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`进化成「${next.form.name}」`, onclick: () => { push({ op: 'evolve', beast: one.id }, 'qtePerfect'); showGrown(tools, form, next.form) } })
          : el('small', { text: [t`下一步「${next.form.name}」`, next.lacksLevel ? t`再长 ${next.lacksLevel} 级` : '', next.lacksClose ? t`亲近再 ${next.lacksClose}` : ''].filter(Boolean).join(' · ') }),
        next.needs.length ? needRow(tools, next.needs) : null,
        el('small', { class: 'muted', text: [next.form.job, next.form.also].map(beastJobText).filter(Boolean).join(t`、`) }),
      ].filter(Boolean)) : null,
    ].filter(Boolean)),
  ])
}

/** The moment itself: the one it was goes white, and the one it is stands there. */
function showGrown({ el, pictureFor, looked }, was, now) {
  const { theme, look } = looked()
  const [before, after] = [pictureFor(was.name), pictureFor(now.name)]
  const dialog = el('dialog', { class: `dialog sim-report-dialog sim-grown ${theme}`, 'data-look': look, 'aria-label': t`进化成「${now.name}」`, onclick: () => dialog.close() }, [
    el('div', { class: 'sim-grown-pic' }, [before ? el('img', { class: 'was', src: before, alt: '' }) : null, after ? el('img', { class: 'now', src: after, alt: now.name }) : el('span', { class: 'sim-good fallback', text: now.name.slice(0, 1) })].filter(Boolean)),
    el('div', { class: 'sim-grown-words' }, [
      el('strong', { text: now.name }), now.note ? el('p', { text: now.note }) : null,
      el('p', { class: 'small', text: [now.job, now.also].map(beastJobText).filter(Boolean).join(t`、`) }),
      el('button', { type: 'button', class: 'btn primary', text: t`真好看`, onclick: () => dialog.close() }),
    ].filter(Boolean)),
  ])
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}

/** All of them, with how many there is room for; nothing while there is neither. `only(one)`: whom to leave. → nodes */
export function beastCards(tools, sim, book, { only = () => true, title = true } = {}) {
  const { el, push } = tools
  const all = beastsOf(sim).filter(only), room = penRoom(sim, book)
  const met = title && wentOut(sim) ? beastDef(book, sim.out.met) : null
  if (!all.length && !room && !met) return []
  const hungry = all.filter(one => one.fed !== sim.day && mealsFor(sim, book, one.id).length)
  return [
    title && room ? el('div', { class: 'sim-mini-label', text: t`兽栏 ${pensUsed(sim, book)}/${room}` }) : null,
    title && hungry.length > 1 ? el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`都喂一遍`, onclick: () => {
      let fed = 0
      for (const one of hungry) {
        const meal = mealsFor(tools.current(), book, one.id)[0]
        if (!meal) continue
        push({ op: 'feed', beast: one.id, itemId: meal.pile.itemId }, 'qteGood')
        if (beastsOf(tools.current()).some(now => now.id === one.id && now.fed === sim.day)) fed++
      }
      const left = all.filter(one => one.fed !== sim.day).length - fed
      tools.toast(t`喂了 ${fed} 只，还有 ${left} 只没喂`)
    } }) : null,
    met ? metCard(tools, met, sim, book) : null,
    ...all.map(one => beastCard(tools, one, sim, book)),
    title && room > pensUsed(sim, book) ? el('p', { class: 'hint small', text: t`兽栏还空着。出门探路的时候遇上投缘的，能带回来。` }) : null,
  ].filter(Boolean)
}
/** One met on the road today (trek.js), standing at the door: what it might come in for. */
function metCard({ el, push, pictureFor }, def, sim, book) {
  const src = pictureFor(def.forms[0].name)
  const foods = (sim.stock ?? []).map(pile => ({ pile, chance: tameChance(sim, book, pile) })).filter(one => one.chance).filter((one, i, all) => all.findIndex(other => other.pile.itemId === one.pile.itemId) === i).sort((a, b) => b.chance - a.chance).slice(0, 4)
  return el('section', { class: 'sim-beast ready' }, [
    el('div', { class: 'sim-beast-pic' }, [src ? el('img', { src, alt: def.name }) : el('span', { class: 'sim-good fallback', 'aria-hidden': 'true', text: def.name.slice(0, 1) })]),
    el('div', { class: 'sim-beast-main' }, [
      el('div', { class: 'sim-beast-head' }, [el('strong', { text: def.name }), el('small', { text: t`跟到了门口，还没拿定主意` })]),
      el('p', { class: 'small muted', text: def.note ?? '' }),
      beastBars(sim, book, def.id) === 'full' ? el('p', { class: 'small', text: t`兽栏满了，留不下它` }) : foods.length ? el('div', { class: 'sim-chip-wrap' }, foods.map(({ pile, chance }) => el('button', { type: 'button', class: 'sim-mini-btn primary', text: t`拿${pile.name}哄它（成 ${chance}%）`, onclick: () => push({ op: 'tame', itemId: pile.itemId }, 'qtePerfect') }))) : el('p', { class: 'small', text: t`库房里没有它肯吃的` }),
      el('p', { class: 'small muted', text: t`只有这一回，过了今天它就走了。` }),
    ]),
  ])
}
/** Whether the house has any to show (its own, a 栏 for one, or one met at the door today): the 灵宠 page is there for them. */
export const beastsHere = (sim, book) => Boolean(beastsOf(sim).length || penRoom(sim, book) || (wentOut(sim) && beastDef(book, sim.out.met)))
/** What the card calls them, on the tab of their own. */
export const beastWord = book => book.words?.beasts || t`灵宠`
/** How many of them wait for something today: a meal there is, a form to grow into. */
export const beastsWaiting = (sim, book) => Number(wentOut(sim) && Boolean(sim.out.met)) + beastsOf(sim).filter(one => nextForm(sim, book, one.id)?.ready || (one.fed !== sim.day && mealsFor(sim, book, one.id).length)).length
/** Whoever of them is put at a place. → [{ id, name }] */
export const beastsAt = (sim, book, slotId) => beastsOf(sim).filter(one => one.post === slotId).map(one => ({ id: one.id, name: formOf(book, one).name }))
