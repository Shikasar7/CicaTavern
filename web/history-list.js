// @ts-check
// The history panel owns search and numbering. This view only mounts the rows
// near the viewport and the keyboard selection. The latter stays in the DOM
// even when scrolled away, for the combobox's aria-activedescendant.
const STEP = 24
const ESTIMATE = 70 // px per row, until its block has been measured

export function historyList(list) {
  let blocks = []
  const live = new Set()
  let length = 0
  let draw = null
  let selected = -1

  function mount(i) {
    if (live.has(i)) return
    const block = blocks[i]
    const start = i * STEP
    const rows = []
    for (let n = start; n < Math.min(length, start + STEP); n++) rows.push(draw(n, 'div'))
    block.style.height = ''
    block.replaceChildren(...rows)
    live.add(i)
  }

  function blockAt(y) {
    let lo = 0, hi = blocks.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (blocks[mid].offsetTop <= y) lo = mid
      else hi = mid - 1
    }
    return lo
  }

  function paint() {
    if (!blocks.length || !list.clientHeight) return
    const top = list.scrollTop
    const bottom = top + list.clientHeight
    const anchor = blockAt(top)
    const begin = Math.max(0, anchor - 1)
    const end = Math.min(blocks.length - 1, blockAt(bottom) + 1)
    const drop = []
    for (const i of live) {
      if ((i < begin || i > end) && i !== selected) drop.push([i, blocks[i].offsetHeight])
    }
    const offset = blocks[anchor].offsetTop
    const atEnd = bottom >= list.scrollHeight - 1
    // All reads first. Preserve measured heights (wrapping text and pictures
    // vary) and compensate only if rows above the anchor changed height.
    for (const [i, height] of drop) {
      blocks[i].style.height = height + 'px'
      blocks[i].replaceChildren()
      live.delete(i)
    }
    for (let i = begin; i <= end; i++) mount(i)
    const shift = blocks[anchor].offsetTop - offset
    if (atEnd && list.scrollHeight > bottom + 1) list.scrollTop = list.scrollHeight
    else if (shift) list.scrollTop = top + shift
  }

  function reset(count = 0, render = null) {
    length = count
    draw = render
    selected = -1
    live.clear()
    blocks = []
    if (length <= 5 * STEP) {
      list.replaceChildren(...Array.from({ length }, (_, i) => draw(i, 'li')))
      return
    }
    for (let start = 0; start < length; start += STEP) {
      const block = document.createElement('li')
      block.setAttribute('role', 'presentation')
      block.style.height = Math.min(length - start, STEP) * ESTIMATE + 'px'
      blocks.push(block)
    }
    list.replaceChildren(...blocks)
  }

  function select(index) {
    if (index < 0 || index >= length) return null
    if (!blocks.length) return list.children[index]
    selected = Math.floor(index / STEP)
    mount(selected)
    return blocks[selected].children[index % STEP]
  }

  list.addEventListener('scroll', paint, { passive: true })
  new ResizeObserver(paint).observe(list)
  return { reset, select, paint }
}
