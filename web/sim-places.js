// @ts-check
// 场景 on the 模拟经营 board (web/shared/sim/places.js): the tabs between a venue's pictures, with what waits on each, the
// signs on them that are no place (the wall of notices, the shop, who trades today, the road out), and the few words a
// picture opens with. `tools`: { el }.
import { t } from '/i18n.js'
import { moneyShown } from '/shared/sim/effects.js'
import { stopped } from '/sim-house.js'
import { placesAt, scenesNow } from '/shared/sim/places.js'

const defOf = (book, id) => book.slots.find(def => def.id === id)

/** What waits on a picture: [the names of those ready, of those standing idle]. */
export function sceneCount(sim, book, sceneId) {
  const here = placesAt(sim, book, sceneId).map(id => sim.slots.find(slot => slot.id === id)).filter(slot => slot?.unlocked)
  const name = slot => defOf(book, slot.id)?.name ?? slot.id
  return [here.filter(slot => slot.status === 'ready').map(name), here.filter(slot => stopped(slot, defOf(book, slot.id))).map(name)]
}

/** The tab last pressed, and when: what its numbers mean shows under it for a few seconds, then goes. */
const SAYS_FOR = 4000
const pressed = { id: '', at: 0 }

/**
 * The row of tabs. `at`: the one shown; `extra(id)`: what else there is to see there today ('' for nothing); `go(id)`;
 * `ask(deed)`: one that is not open yet was pressed. → node
 * @param tools
 * @param sim
 * @param book
 * @param {{ at: string, extra?: (id: string) => string, go: (id: string) => void, ask: (deed: any) => void }} on
 */
export function sceneTabs({ el }, sim, book, { at, extra = () => '', go, ask }) {
  const money = book.words?.money || t`金币`
  return el('div', { class: 'sim-scenes', role: 'group', 'aria-label': t`店里的几处地方` }, scenesNow(sim, book).map(({ scene, open, deed, cost, before }) => {
    if (!open) {
      const says = before.length ? t`先赎「${before[0]}」，再赎「${deed.name}」，${moneyShown(book, cost)} ${money}` : t`赎回「${deed.name}」就能进，${moneyShown(book, cost)} ${money}`
      return el('button', { type: 'button', class: `sim-scene shut${sim.funds >= cost && !before.length ? ' able' : ''}`, 'data-scene': scene.id, title: says, 'aria-label': [scene.name, says].join(' · '), onclick: () => ask(deed) }, [
        el('b', { text: scene.name }), el('small', {}, [el('span', { class: 'sim-scene-deed', text: t`赎「${deed.name}」` }), ' ', `${moneyShown(book, cost)} ${money}`]),
      ])
    }
    const [ready, still] = sceneCount(sim, book, scene.id), more = extra(scene.id), on = scene.id === at
    const says = [ready.length ? t`${ready.length} 处可收` : '', still.length ? t`${still.length} 处闲着` : '', more].filter(Boolean).join(t`、`)
    // A phone has no hover: pressed, the tab says for a moment which places its numbers are, the board not pushed about.
    const told = [ready.length ? t`可收：${ready.join(t`、`)}` : '', still.length ? t`闲着：${still.join(t`、`)}` : '', more].filter(Boolean)
    const since = pressed.id === scene.id ? Date.now() - pressed.at : SAYS_FOR
    return el('button', { type: 'button', class: `sim-scene${on ? ' on' : ''}`, 'data-scene': scene.id, 'aria-pressed': String(on), title: says, 'aria-label': [scene.name, says].filter(Boolean).join(' · '), onclick: () => { Object.assign(pressed, { id: scene.id, at: Date.now() }); go(scene.id) } }, [
      el('b', { text: scene.name }),
      ready.length ? el('i', { class: 'ready', text: String(ready.length) }) : null,
      still.length ? el('i', { class: 'still', text: String(still.length) }) : null,
      !ready.length && !still.length && more ? el('i', { class: 'more' }) : null,
      told.length && since < SAYS_FOR ? el('span', { class: 'sim-scene-says', 'aria-hidden': 'true', style: `animation-delay:-${since}ms` }, told.map(text => el('span', { text }))) : null,
    ].filter(Boolean))
  }))
}

/** A sign that is no place of the house. `state`: what is to be had there today; `lit`: something only today brings. */
export function doorSign({ el }, door, at, { state, lit = false, open }) {
  const glyph = { wall: t`榜`, shop: t`铺`, market: t`商`, road: t`路` }[door.what]
  return el('button', { type: 'button', class: `sim-sign sim-door${lit ? ' lit-door' : ''}`, 'data-door': door.what, style: `left:${at[0]}%;top:${at[1]}%`, onclick: open }, [
    el('span', { class: 'sim-sign-who' }, [el('span', { class: 'sim-sign-face none', 'aria-hidden': 'true', text: glyph })]),
    el('span', { class: 'sim-sign-name', text: door.name }),
    el('span', { class: 'sim-sign-state', text: state }),
  ])
}

/** The few words a picture opens with, over it for a moment. */
export function sceneWords({ el }, scene) {
  return el('div', { class: 'sim-scene-come', role: 'status' }, [el('b', { text: scene.name }), scene.line ? el('span', { text: scene.line }) : null].filter(Boolean))
}
