// @ts-check
// The top bar's pills in the player's order: held and dragged along the bar, kept in this browser.
import { t } from '/i18n.js'
import { inputQuery } from '/finger.js'

export function createPillOrder({ el, toast }) {
  // Right-click the row (a long press on a phone) and the pills can be dragged; 完成, Esc or a click elsewhere keeps the
  // order (this device's). Alt + ← / → moves the pill in focus. Pills the page shows later take their place in it too.
  const PILL_ORDER_KEY = 'cicatavern.pillOrder'
  const LONG_PRESS = 500

  function initPillOrder(row) {
    const defaults = [...row.children].map(pill => pill.id)
    const pills = () => [...row.children].filter(pill => pill.id && pill.id !== 'pill-order-done')
    const save = () => {
      try {
        localStorage.setItem(PILL_ORDER_KEY, JSON.stringify(pills().map(pill => pill.id)))
      } catch {
        // Not remembered: this visit only.
      }
    }
    const arrange = ids => {
      const rank = id => (ids.includes(id) ? ids.indexOf(id) : ids.length + defaults.indexOf(id))
      for (const pill of pills().sort((a, b) => rank(a.id) - rank(b.id))) row.appendChild(pill)
    }
    try {
      const saved = JSON.parse(localStorage.getItem(PILL_ORDER_KEY))
      if (Array.isArray(saved)) arrange(saved.filter(id => typeof id === 'string'))
    } catch {
      // The order as the page has it.
    }

    let ordering = false
    let dragged = null
    // The pill held: where in it the finger took it (dx), the pointer holding it.
    let grab = null
    let swallowClick = false
    const done = el('button', { type: 'button', class: 'pill pill-order-done', id: 'pill-order-done', text: t`完成`, title: t`保存这个顺序` })
    const shown = () => pills().filter(pill => !pill.hidden && pill.getClientRects().length)
    const pillAt = x => shown().find(pill => {
      const box = pill.getBoundingClientRect()
      return x >= box.left && x <= box.right
    })
    const inRow = (x, y) => shown().some(pill => {
      const box = pill.getBoundingClientRect()
      return y >= box.top - 6 && y <= box.bottom + 6 && x >= box.left - 6 && x <= box.right + 6
    })
    // Where a pill sits, without the moves drawn over it (the held one's, the others' sliding): its layout box on screen.
    const home = pill => pill.offsetParent.getBoundingClientRect().left + pill.offsetLeft - (row.scrollWidth > row.clientWidth ? row.scrollLeft : 0)
    const leave = () => {
      if (!ordering) return
      drop()
      ordering = false
      row.classList.remove('ordering')
      document.querySelector('.topbar').classList.remove('pills-ordering')
      done.remove()
      save()
    }
    const enter = ({ quiet = false } = {}) => {
      if (ordering) return
      ordering = true
      row.classList.add('ordering')
      document.querySelector('.topbar').classList.add('pills-ordering')
      // Beside the row, not in it: on a phone the row scrolls, and the end of it may be out of sight.
      row.after(done)
      told()
      if (!quiet) toast(t`拖动按钮调整顺序，点「完成」保存；也可以选中一个按 Alt + ← / →`, 5000)
    }
    done.addEventListener('click', leave)

    // ─── Dragging: the pill held goes with the finger; the others slide out of its way ───
    const follow = x => {
      dragged.style.transform = `translateX(${Math.round(x - grab.dx - home(dragged))}px)`
    }
    function take(pill, event) {
      dragged = pill
      grab = { dx: event.clientX - pill.getBoundingClientRect().left, pointerId: event.pointerId }
      pill.classList.add('dragging')
      try {
        bar.setPointerCapture(event.pointerId)
      } catch {
        // A pointer already gone: the drag ends with the next up.
      }
      follow(event.clientX)
    }
    function moveTo(x) {
      // A phone's row scrolls: held near its edge, it scrolls on, so a pill out of sight can be reached.
      const box = row.getBoundingClientRect()
      if (row.scrollWidth > row.clientWidth) {
        if (x < box.left + 36) row.scrollLeft -= 10
        else if (x > box.right - 36) row.scrollLeft += 10
      }
      const others = shown().filter(pill => pill !== dragged)
      // Its middle against theirs, where they sit (not where they are sliding).
      const middle = x - grab.dx + dragged.offsetWidth / 2
      const before = others.find(pill => middle < home(pill) + pill.offsetWidth / 2) ?? null
      const list = shown()
      const next = list[list.indexOf(dragged) + 1] ?? null
      if (before !== next) {
        const from = new Map(others.map(pill => [pill, home(pill)]))
        row.insertBefore(dragged, before ?? others.at(-1)?.nextSibling ?? null)
        for (const pill of others) {
          const by = from.get(pill) - home(pill)
          if (by) pill.animate?.([{ transform: `translateX(${by}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' })
        }
      }
      follow(x)
    }
    function drop() {
      if (!dragged) return
      const pill = dragged
      const by = pill.style.transform
      pill.style.transform = ''
      pill.classList.remove('dragging')
      if (by) pill.animate?.([{ transform: by }, { transform: 'none' }], { duration: 140, easing: 'ease-out' })
      dragged = null
      grab = null
    }

    row.addEventListener('contextmenu', event => {
      event.preventDefault()
      if (!ordering) enter()
    })
    // A long press on a phone (iOS has no contextmenu for it): the pill under the finger is taken at once, and moved
    // without lifting it; the tap it ends in opens nothing.
    let press = null
    row.addEventListener('pointerdown', event => {
      if (ordering || event.pointerType === 'mouse') return
      const start = { x: event.clientX, y: event.clientY }
      const pill = event.target.closest?.('.topbar-pills > [id]')
      clearTimeout(press?.timer)
      press = {
        start,
        timer: setTimeout(() => {
          press = null
          swallowClick = true
          enter({ quiet: true })
          if (pill && pill !== done) {
            take(pill, event)
            navigator.vibrate?.(15)
          }
        }, LONG_PRESS),
      }
    })
    const cancelPress = event => {
      if (!press) return
      if (event.type === 'pointermove' && Math.hypot(event.clientX - press.start.x, event.clientY - press.start.y) < 10) return
      clearTimeout(press.timer)
      press = null
    }
    for (const type of ['pointermove', 'pointerup', 'pointercancel']) row.addEventListener(type, cancelPress)
    // While a pill is held the row does not scroll under the finger (it scrolls by itself near its edges).
    row.addEventListener('touchmove', event => {
      if (dragged && event.cancelable) event.preventDefault()
    }, { passive: false })
    row.addEventListener('click', event => {
      if (!swallowClick) return
      swallowClick = false
      event.preventDefault()
      event.stopPropagation()
    }, true)

    // While ordering the pills take no pointer (CSS), so the press lands on the bar: it is found by where it is.
    const bar = /** @type {HTMLElement} */ (document.querySelector('.topbar'))
    bar.addEventListener('pointerdown', event => {
      if (!ordering || dragged) return
      if (/** @type {Element} */ (event.target).closest('#pill-order-done')) return
      const pill = inRow(event.clientX, event.clientY) ? pillAt(event.clientX) : null
      if (!pill) return
      event.preventDefault()
      take(pill, event)
    })
    bar.addEventListener('pointermove', event => {
      if (!ordering || !dragged || event.pointerId !== grab.pointerId) return
      moveTo(event.clientX)
    })
    const release = event => {
      if (grab && event.pointerId !== grab.pointerId) return
      drop()
    }
    bar.addEventListener('pointerup', release)
    bar.addEventListener('pointercancel', release)
    // The held pill's own pointer (a long press's) lands on it, not on the bar: let go there too.
    row.addEventListener('pointerup', release)
    row.addEventListener('pointercancel', release)
    // A press outside the row, or Esc, ends it; so does leaving the chat.
    document.addEventListener('pointerdown', event => {
      if (ordering && !dragged && !inRow(event.clientX, event.clientY) && !/** @type {Element} */ (event.target).closest?.('#pill-order-done')) leave()
    }, true)

    // Told once on each device that the row can be put in order: a while after the first chat with it is open.
    const TOLD_KEY = 'cicatavern.pillOrderTold'
    function told() {
      try {
        localStorage.setItem(TOLD_KEY, '1')
      } catch {
        // Told again next time.
      }
    }
    setTimeout(function tell() {
      try {
        if (localStorage.getItem(TOLD_KEY)) return
      } catch {
        return
      }
      if (!shown().length) return void setTimeout(tell, 30_000)
      told()
      const how = inputQuery('(pointer: coarse)').matches ? t`长按` : t`右键`
      toast(t`顶栏的这排按钮可以调顺序：${how}其中一个，拖到想要的位置。`, 9000, { action: { text: t`现在排`, run: () => enter() } })
    }, 20_000)
    document.addEventListener('keydown', event => {
      if (ordering && event.key === 'Escape') leave()
    })
    row.addEventListener('keydown', event => {
      if (!event.altKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
      const pill = event.target.closest('.topbar-pills > [id]')
      if (!pill || pill === done) return
      event.preventDefault()
      const list = shown()
      const at = list.indexOf(pill)
      const next = list[at + (event.key === 'ArrowLeft' ? -1 : 1)]
      if (!next) return
      row.insertBefore(pill, event.key === 'ArrowLeft' ? next : next.nextSibling)
      pill.focus()
      save()
    })
  }

  return { initPillOrder }
}
