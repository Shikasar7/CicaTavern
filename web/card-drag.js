// @ts-check
// 拖拽排序: cards and groups dragged up or down the card list, and the order saved.
// cardSort, redrawAfterDrag: read through a function each time: they change, or are made after this.
import { pageZoom } from '/theme.js'

export function createCardDrag({ cardSort, redrawAfterDrag, renderCards, ui, el, guard, api, refreshCards, cardGroups }) {
  // A card moves within its part of the list (置顶, ungrouped, a group, the archive); a group, its title with its cards,
  // among the groups. The others slide out of the way as it goes. While searching or showing only favorites, the cards
  // shown swap places among themselves and the hidden ones stay where they were; the groups stay put.
  // A mouse drags the browser's way, so a card let go over a folder outside the window is saved there as a file, as
  // 导出角色卡 would (Chrome and Edge); in the list it leaves a faint place where it will land. A finger holds still a
  // moment first, so a quick swipe still scrolls the list; the card then lifts and follows it.
  // The orders are the server's (PUT /api/cards/order, /api/cards/group-order), the same on every device.
  function initCardDrag(list) {
    const SLIDE = 200 // ms: the others making room, the dropped one settling (style.css .card-list.sorting)
    /** @type {any} */
    let sort = null // { units: [[li…]…], boxes, from, to, size, follow, y0, scroll0, y, dy, scroller }
    let settling = false
    let hold = null // a finger down, not yet held long enough: { x, y, timer }
    const kindOf = li => (li?.matches('li[data-id]') ? 'card' : li?.matches('li.group-head[data-group]') ? 'group' : null)
    // The groups are the player's to order whatever their cards go by, and with only some of them shown (只看收藏, a search:
    // saveGroupOrder keeps the others' places); the cards only in 手动排序.
    const sortable = li => kindOf(li) === 'group' || (kindOf(li) === 'card' && cardSort() === 'manual')
    const handle = target => (target.closest('button') ? null : target.closest('li[data-id], li.group-head[data-group]'))

    /** What moves together: a card alone, among its part's cards; a group with its cards, among the groups. */
    function unitsFor(li) {
      const cards = [...list.querySelectorAll('li[data-id]')]
      if (kindOf(li) === 'card') return cards.filter(n => n.dataset.section === li.dataset.section).map(n => [n])
      return [...list.querySelectorAll('li.group-head[data-group]')].map(head => [head, ...cards.filter(n => n.dataset.section === `group:${head.dataset.group}`)])
    }
    const lis = () => sort.units.flat()

    function begin(li, y, follow) {
      const units = unitsFor(li)
      const from = units.findIndex(unit => unit[0] === li)
      if (from < 0) return
      // Where each sits in the list's own coordinates (scrolling moves them all alike).
      const scroll = list.scrollTop
      const zoom = pageZoom()
      const boxes = units.map(unit => ({ top: unit[0].getBoundingClientRect().top / zoom + scroll, bottom: unit.at(-1).getBoundingClientRect().bottom / zoom + scroll }))
      const own = boxes[from]
      const gap = boxes[from + 1] ? boxes[from + 1].top - own.bottom : boxes[from - 1] ? own.top - boxes[from - 1].bottom : 0
      sort = { units, boxes, from, to: from, size: own.bottom - own.top + gap, follow, y0: y, scroll0: scroll, y, dy: 0 }
      list.classList.add('sorting')
      for (const n of units[from]) n.classList.add(follow ? 'lifted' : 'held')
      // Near the list's top or bottom edge, it scrolls along.
      sort.scroller = setInterval(() => {
        const box = list.getBoundingClientRect()
        const step = sort.y < box.top + 36 ? -9 : sort.y > box.bottom - 36 ? 9 : 0
        if (!step) return
        list.scrollTop += step
        place(sort.y)
      }, 16)
    }

    /** Where it would land: by its middle as it follows the finger, by the pointer as the browser drags it. */
    function place(y) {
      sort.y = y
      const { boxes, from, follow } = sort
      const scroll = list.scrollTop
      const zoom = pageZoom()
      sort.dy = (y - sort.y0) / zoom + scroll - sort.scroll0
      const at = follow ? (boxes[from].top + boxes[from].bottom) / 2 + sort.dy : y / zoom + scroll
      target(boxes.filter((box, i) => i !== from && (box.top + box.bottom) / 2 < at).length)
    }

    // s: the drag in hand (finish passes its own: `sort` is already cleared there).
    const slot = (to, s = sort) => {
      const { boxes, from } = s
      return to > from ? boxes[to].bottom - boxes[from].bottom : to < from ? boxes[to].top - boxes[from].top : 0
    }
    function target(to) {
      const { units, from, size } = sort
      sort.to = to
      units.forEach((unit, i) => {
        const shift = i === from ? (sort.follow ? sort.dy : slot(to)) : i > from && i <= to ? -size : i < from && i >= to ? size : 0
        for (const n of unit) n.style.transform = shift ? `translateY(${shift}px)` : ''
      })
    }

    function finish(commit) {
      const s = sort
      sort = null
      clearInterval(s.scroller)
      const own = s.units[s.from]
      const moved = commit && s.to !== s.from
      const order = s.units.filter((_, i) => i !== s.from)
      order.splice(s.to, 0, own)
      if (moved) {
        // Into its place for real: the others already show where they end up; it settles from where it is.
        const all = s.units.flat()
        for (const n of all) {
          n.style.transition = 'none'
          n.style.transform = ''
        }
        const after = order[s.to - 1]?.at(-1)
        if (after) after.after(...own)
        else order[1][0].before(...own)
        const from = s.follow ? s.dy - slot(s.to, s) : 0
        for (const n of own) n.style.transform = from ? `translateY(${from}px)` : ''
        void list.offsetHeight
        for (const n of all) n.style.transition = ''
      }
      for (const n of own) n.classList.remove('lifted', 'held')
      for (const n of s.units.flat()) n.style.transform = ''
      settling = true
      setTimeout(() => {
        settling = false
        list.classList.remove('sorting')
        const card = own[0].matches('li[data-id]')
        if (!moved || (card && cardSort() !== 'manual')) {
          if (redrawAfterDrag()) renderCards()
          return
        }
        if (card) saveCardOrder(s.units.map(unit => unit[0].dataset.id), order.map(unit => unit[0].dataset.id))
        else saveGroupOrder(order.map(unit => unit[0].dataset.group))
      }, SLIDE)
    }

    // The mouse: the browser's drag and drop.
    list.addEventListener('dragstart', event => {
      const li = event.target.closest?.('li[draggable="true"]')
      const kind = kindOf(li)
      if (!kind || sort || settling) return event.preventDefault()
      const transfer = event.dataTransfer
      transfer.effectAllowed = kind === 'card' ? 'copyMove' : 'move'
      transfer.setData('application/x-cicatavern', kind)
      const card = kind === 'card' && ui.cards.find(c => c.id === li.dataset.id)
      if (card) {
        // Let go over a folder: the file 导出角色卡 saves (PNG with its picture, else SillyTavern's JSON).
        const name = card.name.replace(/[\\/:*?"<>|\s]+/g, ' ').trim() || 'card'
        transfer.setData('DownloadURL', card.hasAvatar ? `image/png:${name}.png:${location.origin}/api/cards/${card.id}/png` : `application/json:${name}.json:${location.origin}/api/cards/${card.id}/sillytavern`)
      }
      // What the pointer carries: the card (or the group's title) raised off the list.
      const box = li.getBoundingClientRect()
      const ghost = el('ul', { class: 'card-list drag-ghost' }, li.cloneNode(true))
      ghost.firstChild.classList.remove('active', 'held')
      ghost.firstChild.style.width = `${box.width / pageZoom()}px`
      document.body.append(ghost)
      transfer.setDragImage(ghost, event.clientX - box.left + 10, event.clientY - box.top + 10)
      setTimeout(() => ghost.remove())
      if (sortable(li)) begin(li, event.clientY, false)
      else transfer.effectAllowed = 'copy'
    })
    list.addEventListener('dragover', event => {
      if (!sort || sort.follow) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
      place(event.clientY)
    })
    // Over the rest of the window, or out of it, it would not land in the list: its place goes back.
    const home = () => { if (sort && !sort.follow && sort.to !== sort.from) target(sort.from) }
    document.addEventListener('dragover', event => { if (!list.contains(event.target)) home() })
    document.addEventListener('dragleave', event => { if (!event.relatedTarget) home() })
    list.addEventListener('drop', event => {
      if (!sort || sort.follow) return
      event.preventDefault()
      place(event.clientY)
      finish(true)
    })
    list.addEventListener('dragend', () => {
      if (sort && !sort.follow) finish(false)
    })

    // A finger: hold, then drag.
    const letGo = () => {
      clearTimeout(hold?.timer)
      hold = null
    }
    list.addEventListener('touchstart', event => {
      letGo()
      if (event.touches.length !== 1 || sort || settling) return
      const li = handle(event.target)
      if (!sortable(li)) return
      const { clientX: x, clientY: y } = event.touches[0]
      hold = { x, y, timer: setTimeout(() => {
        hold = null
        navigator.vibrate?.(10)
        if (sortable(li) && list.contains(li)) begin(li, y, true)
      }, 380) }
    }, { passive: true })
    list.addEventListener('touchmove', event => {
      const touch = event.touches[0]
      if (hold && Math.hypot(touch.clientX - hold.x, touch.clientY - hold.y) > 8) letGo()
      if (!sort?.follow) return
      // Already scrolling (the finger moved just as the hold ended): the list scrolls, nothing moves.
      if (!event.cancelable) return finish(false)
      event.preventDefault()
      place(touch.clientY)
    }, { passive: false })
    list.addEventListener('touchend', event => {
      letGo()
      if (!sort?.follow) return
      // The tap that ends it does not open the card or fold the group.
      event.preventDefault()
      finish(true)
    })
    list.addEventListener('touchcancel', () => {
      letGo()
      if (sort?.follow) finish(false)
    })
    // A long press would open the WebView's own menu or pick the text.
    list.addEventListener('contextmenu', event => {
      if (sort || hold) event.preventDefault()
    })
  }

  // before: the dragged part's ids as they were (the cards shown); after: as dropped. They take the
  // same places among all the cards, so the ones not shown keep theirs.
  const saveCardOrder = guard(async (before, after) => {
    const places = new Set(before)
    const queue = [...after]
    const byId = new Map(ui.cards.map(card => [card.id, card]))
    ui.cards = ui.cards.map(card => (places.has(card.id) ? byId.get(queue.shift()) : card))
    renderCards()
    try {
      await api('/api/cards/order', { method: 'PUT', body: { ids: ui.cards.map(card => card.id) } })
    } catch (error) {
      await refreshCards()
      throw error
    }
  })

  /** 拖动分组: the groups shown, in their new order; the ones not shown (all their cards pinned or archived) keep their places. */
  const saveGroupOrder = guard(async shown => {
    const moved = new Set(shown)
    const queue = [...shown]
    ui.groupOrder = cardGroups().map(name => (moved.has(name) ? queue.shift() : name))
    renderCards()
    try {
      await api('/api/cards/group-order', { method: 'PUT', body: { names: ui.groupOrder } })
    } catch (error) {
      await refreshCards()
      throw error
    }
  })

  return { initCardDrag }
}
