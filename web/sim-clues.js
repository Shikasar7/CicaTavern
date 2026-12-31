// @ts-check
// 线索: the page of the board's ledger for what the story's 悬案 has come to (shared/sim/mystery.js): its question, the
// clues had and the places of those not had, two of which the player may put side by side, and what came of that.
import { mysteryOf, mysteryState } from '/shared/sim/mystery.js'
import { t } from '/i18n.js'

/**
 * @param pick - the marks of the clues picked up now (at most two); @param said - what the last try came to.
 * @param tools - { onPick(flag), onLink(a, b) }
 */
export function cluesPage({ el, book, sim, pick = [], said = '', onPick, onLink }) {
  const mystery = mysteryOf(sim, book)
  if (!mystery) return []
  const { clues, links, left, done } = mysteryState(sim, mystery)
  const got = clues.filter(clue => clue.got), reached = links.filter(link => link.got)
  const card = (one, kind) => el('button', {
    type: 'button', class: `sim-clue ${kind}${pick.includes(one.flag) ? ' on' : ''}`, 'aria-pressed': String(pick.includes(one.flag)), disabled: done, onclick: () => onPick(one.flag),
  }, [el('b', { text: one.name }), el('span', { text: one.text })])
  const next = clues.find(clue => !clue.got && clue.hint)
  return [
    el('div', { class: 'sim-clue-head' }, [
      el('h3', { text: mystery.name }),
      el('p', { text: mystery.ask }),
      el('small', { class: 'muted', text: `${t`线索 ${got.length}/${clues.length}`} · ${t`想通 ${reached.length}/${links.length}`}` }),
    ]),
    done ? el('p', { class: 'sim-clue-end', text: mystery.end.text || t`这桩旧事，到这里水落石出了。` }) : el('div', { class: 'sim-clue-try' }, [
      el('span', { text: said || (pick.length === 2 ? t`这两条放在一块儿看看？` : left ? t`手里有两条能对上。挑出来，放在一块儿。` : got.length ? t`眼下这些还拼不出什么，再往下走走。` : t`还什么都不知道。`) }),
      el('button', { type: 'button', class: 'sim-mini-btn primary', disabled: pick.length !== 2, text: t`对一对`, onclick: () => onLink(...pick) }),
    ]),
    reached.length ? el('div', { class: 'sim-clues' }, reached.slice().reverse().map(link => card(link, 'link'))) : null,
    got.length ? el('div', { class: 'sim-clues' }, got.slice().reverse().map(clue => card(clue, 'found'))) : null,
    done || got.length === clues.length ? null : el('div', { class: 'sim-clues shut' }, [
      el('div', { class: 'sim-clue shut' }, [el('b', { text: t`还差 ${clues.length - got.length} 条` }), el('span', { text: next?.hint ?? t`走着走着，总会碰上的。` })]),
    ]),
  ].filter(Boolean)
}
