// @ts-check
// 换盘面 (plans/81 第三段): the 模拟经营 board drawn by the card's own page (`board.replace` in its venue rules) or a plugin's
// (`pages.simBoard`), in the place of the app's. Such a page reads and acts through CicaTavern.sim(), onSim() and simAct()
// only, so either board shows the same venue. The app's own is always one press away; the player's choice is kept for each
// card on this device, and a page that does not load is put away for the app's.
import { boardShown } from '/shared/sim/look.js'
import { t } from '/i18n.js'

const KEY = 'cicatavern.simBoard'
/** Longer than this without a word from the page, it has not loaded. */
const LOADS_WITHIN = 10000
const OWN = 'own'

function recall() {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) || '{}')
    return kept && typeof kept === 'object' && !Array.isArray(kept) ? kept : {}
  } catch {
    return {}
  }
}

/**
 * @param offered - → [{ id, name, by, sign, make }]: the boards there are for the open chat, `make()` → its frame (or a
 *   promise of it); made again when `sign` changes.
 * @param place - → { card, chat }: the ids the choice and the frame go by.
 * @param onChange - another board is to be shown: draw it.
 */
export function createBoardSwap({ el, toast, offered, place, onChange }) {
  const head = el('div', { class: 'sim-swap-head' })
  const body = el('div', { class: 'sim-swap-body' })
  const node = el('div', { class: 'sim-swap', hidden: true }, [head, body])
  const failed = new Set()
  let failedFor = ''
  let made = ''
  let timer = 0
  let watch = null

  const pick = () => {
    const { card, chat } = place()
    if (failedFor !== chat) {
      failed.clear()
      failedFor = chat
    }
    return boardShown(offered(), recall()[card], failed)
  }
  function drop() {
    made = ''
    clearTimeout(timer)
    watch?.disconnect()
    watch = null
    body.replaceChildren()
    node.hidden = true
  }
  function fail(option) {
    failed.add(option.id)
    drop()
    toast(t`「${option.name}」没有载入成功，先用自带的盘面`)
    onChange()
  }
  /** The board's page in its place. `at`: where the board stands; put elsewhere, a page starts over, so it is made as things are now. */
  async function show(option, at) {
    node.hidden = false
    const key = JSON.stringify([place().chat, option.id, option.sign, at])
    if (made === key) return
    drop()
    node.hidden = false
    made = key
    let frame = null
    try {
      frame = await option.make()
    } catch (error) {
      console.error(error)
    }
    if (made !== key) return
    if (!frame) return fail(option)
    frame.removeAttribute('loading')
    frame.title = option.name
    body.replaceChildren(frame)
    const loaded = () => 'loaded' in frame.dataset
    timer = setTimeout(() => { if (made === key && !loaded()) fail(option) }, LOADS_WITHIN)
    // Sent on to another page: nothing there is the board.
    watch = new MutationObserver(() => { if (made === key && 'away' in frame.dataset) fail(option) })
    watch.observe(frame, { attributes: true, attributeFilter: ['data-away'] })
  }
  function choose(id) {
    failed.delete(id)
    const kept = { ...recall() }
    const { card } = place()
    delete kept[card]
    try {
      localStorage.setItem(KEY, JSON.stringify(Object.fromEntries([...Object.entries(kept).slice(-199), [card, id]])))
    } catch {
      // A private window: for this visit only.
    }
    onChange()
  }
  /** 换盘面: every board there is, the one shown marked. */
  function ask() {
    const now = pick()?.id ?? OWN
    const box = el('dialog', { class: 'dialog sim-swap-ask', 'aria-label': t`换盘面` })
    const row = (id, name, by) => el('button', { type: 'button', class: 'btn sim-swap-pick', 'aria-pressed': String(id === now), onclick: () => { box.close(); choose(id) } }, [
      el('b', { text: name }), el('small', { text: by }),
    ])
    box.append(
      el('h2', { text: t`换盘面` }),
      el('p', { class: 'hint', text: t`只换样子和操作的地方，店里的事不变。按卡记住。` }),
      el('div', { class: 'sim-swap-picks' }, [row(OWN, t`自带盘面`, 'CicaTavern'), ...offered().map(one => row(one.id, one.name, one.by))]),
      el('div', { class: 'row ws-actions' }, [el('button', { type: 'button', class: 'btn ghost', text: t`取消`, onclick: () => box.close() })]),
    )
    box.addEventListener('close', () => box.remove())
    document.body.append(box)
    box.showModal()
  }
  return { node, head, pick, show, drop, ask, own: () => choose(OWN), offers: () => offered().length, rest: () => { node.hidden = true } }
}
