// 看全文 in the visual novel mode (web/vn.js): a whole reply on one page, read ones and lines still to come alike, drawn by
// the transcript's own renderer (web/app.js replyPage), so its tables, the card's own pages and its status bar are the same
// here. It stands over the picture but outside `.vn`: a look's colours are for the picture, and a card's page is made for
// the app's. Looking changes nothing: the player's place moves only with 从这里读.
import { t } from '/i18n.js'
import { linesIn } from '/shared/vn.js'

// How near the end counts as reading along with a reply being written, and where the line being read stands on opening.
const NEAR_END = 60
const LINE_AT = 0.36
// What is drawn in the story's place but is none of its lines.
const ASIDE = 'details.fold, button, .speaker, .story-cg, .reply-images'

/**
 * @param deps.after - the element it stands after (over the picture, inside the reader).
 * @param deps.control - (label, title, act) → a button as the mode's others are.
 * @param deps.rounds - () → the rounds: { name, label, now, live, … } (vn.js readingRounds).
 * @param deps.story - (round) → { head, draw | html, sign } (vn.js pageOf).
 * @param deps.lines - () → the words of each line of the reply on screen ('' for one that is no line).
 * @param deps.here - () → { index, available }: the line on screen, and how many may be read so far.
 * @param deps.go - (index) reads on from that line; deps.pick - (text) takes a choice; deps.leave - () puts the choices away.
 * @param deps.frames - { hold(article), lend(root, nodeId), giveBack(root) }: the transcript's own frames for the page's (web/vn-frames.js).
 * @param deps.log - () opens 回看; deps.onOpen - () before this opens.
 */
export function initVnPage({ el, after, control, rounds, story, lines, here, go, pick, leave, log, frames, onOpen }) {
  const mark = el('i', { class: 'vn-page-mark', 'aria-hidden': 'true', hidden: true })
  const from = el('button', { type: 'button', class: 'vn-page-from', hidden: true, text: t`从这里读` })
  const text = el('div', { class: 'vn-page-text' })
  const body = el('div', { class: 'vn-page-body', tabindex: '-1' }, [text])
  const head = el('div', { class: 'vn-log-head vn-page-head' })
  const sheet = el('div', { class: 'vn-page-sheet' }, [head, body])
  const box = el('section', { class: 'vn-page', hidden: true, role: 'dialog', 'aria-label': t`全文` }, [sheet])
  after.after(box)

  // The round shown: { list, at, round, sign }; where its lines stand: a range each, or null.
  let shown = null
  let ranges = []
  // Until the player moves it, the page keeps the line being read in sight while pictures and frames take their room.
  let settling = false
  let chosen = -1
  let lastFocus = null

  const isOpen = () => !box.hidden

  /** 回看 | 全文, at the top of each: from one to the other without closing first. */
  function tabs(now) {
    const go = { log: () => { close(); log() }, page: () => open() }
    return el('div', { class: 'seg vn-page-tabs', role: 'group', 'aria-label': t`回看和全文` }, [['log', t`回看`], ['page', t`全文`]].map(([key, name]) =>
      el('button', { type: 'button', 'aria-pressed': String(key === now), text: name, onclick: event => {
        event.stopPropagation()
        if (key !== now) go[key]()
      } })))
  }

  function open() {
    onOpen()
    lastFocus = document.activeElement
    box.hidden = false
    // Tab stays on the page: the picture behind waits.
    after.inert = true
    const list = rounds()
    show(list, Math.max(0, list.findLastIndex(round => round.now)))
    body.focus({ preventScroll: true })
  }

  function close() {
    if (box.hidden) return
    // Its frames go back to the transcript as they are; one that was only here stops with it.
    frames.giveBack(text)
    box.hidden = true
    after.inert = false
    text.replaceChildren()
    shown = null
    ranges = []
    if (lastFocus?.isConnected && lastFocus !== document.body) lastFocus.focus({ preventScroll: true })
  }

  /** The round at `at` from its own start; the one on screen at the line being read. */
  function show(list, at) {
    const to = Math.max(0, Math.min(at, list.length - 1))
    const round = list[to]
    shown = { list, at: to, round, sign: null }
    drawHead()
    fill()
    settling = Boolean(round?.now)
    body.scrollTop = 0
    if (round?.now) toLine()
  }

  function drawHead() {
    const { list, at } = shown
    const jump = el('select', { class: 'vn-log-jump', 'aria-label': t`跳到某一轮` }, list.map((round, i) => el('option', { value: String(i), text: round.label, selected: i === at })))
    jump.addEventListener('change', () => show(rounds(), Number(jump.value)))
    const [back, next] = [control('‹', t`上一轮`, () => show(rounds(), shown.at - 1)), control('›', t`下一轮`, () => show(rounds(), shown.at + 1))]
    back.disabled = at === 0
    next.disabled = at >= list.length - 1
    head.replaceChildren(tabs('page'), list.length ? el('span', { class: 'vn-log-nav' }, [back, jump, next]) : el('span'), control(t`关闭`, t`Esc`, () => close()))
  }

  function fill() {
    const { round } = shown
    const page = round ? story(round) : null
    shown.sign = page?.sign ?? ''
    from.hidden = true
    chosen = -1
    frames.giveBack(text)
    if (!page) return text.replaceChildren(el('p', { class: 'muted', text: t`还没有内容` }))
    const rows = page.head()
    const article = page.html
      ? el('article', { class: 'msg assistant streaming' }, [el('div', { class: 'msg-body' }, [el('div', { class: 'story', html: page.html() })])])
      : page.nodeId ? frames.hold(page.draw()) : null
    text.replaceChildren(...[el('p', { class: 'vn-page-round', text: round.name }), rows.length ? el('div', { class: 'vn-page-turn' }, rows) : null, article, mark, from].filter(Boolean))
    if (page.nodeId) frames.lend(text, page.nodeId)
    // What picks a choice here picks it in the story: its words take it, as on the picture.
    for (const choice of text.querySelectorAll('.choice-fill')) choice.title = t`选这一项`
    findLines()
  }

  /** Where each line of the reply on screen stands on the page. */
  function findLines() {
    ranges = []
    const { round } = shown
    if (!round?.now) return drawMark()
    const nodes = []
    let whole = ''
    for (const block of text.querySelectorAll('.msg-body .story')) {
      const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
      while (walker.nextNode()) {
        const node = walker.currentNode
        if (node.parentElement.closest(ASIDE)) continue
        nodes.push({ node, at: whole.length })
        whole += node.data
      }
    }
    const spot = (at, end) => {
      const item = nodes.findLast(one => one.at <= at && (!end || one.at < at)) ?? nodes[0]
      return [item.node, Math.min(item.node.length, at - item.at)]
    }
    ranges = linesIn(whole, lines()).map(place => {
      if (!place) return null
      const range = document.createRange()
      range.setStart(...spot(place[0], false))
      range.setEnd(...spot(place[1], true))
      return range
    })
    drawMark()
  }

  /** Where something is on the page, in the page's own pixels (the app may be zoomed). */
  function placeOn(range) {
    const [at, frame] = [range.getBoundingClientRect(), text.getBoundingClientRect()]
    const scale = frame.height ? text.offsetHeight / frame.height : 1
    return { top: (at.top - frame.top) * scale, height: at.height * scale }
  }

  /** A thin line beside the words on screen in the story. */
  function drawMark() {
    const { index } = here()
    // One that could not be found: the nearest before it.
    const range = ranges.slice(0, index + 1).findLast(Boolean)
    mark.hidden = !range
    if (!range) return
    const { top, height } = placeOn(range)
    mark.style.top = `${top}px`
    mark.style.height = `${height}px`
  }

  function toLine() {
    if (mark.hidden) return
    body.scrollTop = Math.max(0, text.offsetTop + mark.offsetTop - body.clientHeight * LINE_AT)
  }

  const held = () => { settling = false }
  for (const type of ['wheel', 'touchstart', 'pointerdown', 'keydown']) box.addEventListener(type, held, { passive: true, capture: true })
  new ResizeObserver(() => {
    if (!isOpen()) return
    drawMark()
    placeFrom()
    if (settling) toLine()
  }).observe(text)

  /** The reply goes on being written, is done, or was changed: the page follows, where the player is looking staying put. */
  function follow(anew = false) {
    if (!isOpen()) return
    const list = rounds()
    // Being written: the round it is, and once it is done that same one, its place in the list unchanged.
    const round = list[shown.at]
    if (!round) return close()
    const page = story(round)
    const grows = Boolean(page.html) && shown.round?.live
    if (!grows && !anew && page.sign === shown.sign) return
    // Once the player has taken over, follow again only at the bottom (allow fractional pixels).
    const along = body.scrollHeight - body.scrollTop - body.clientHeight <= (settling ? NEAR_END : 1)
    const top = body.scrollTop
    const longer = list.length !== shown.list.length
    shown = { ...shown, list, round }
    if (grows) {
      const block = text.querySelector('.msg.streaming .story')
      if (block) block.innerHTML = page.html()
      findLines()
      placeFrom()
    } else fill()
    if (longer || !grows) drawHead()
    body.scrollTop = along && round.live ? body.scrollHeight : top
  }

  // ─── 从这里读 ─────────────────────────────────────────────────────
  /** The line under a click: the one its words are in, else the first of that paragraph. */
  function lineAt(event) {
    const caret = document.caretPositionFromPoint?.(event.clientX, event.clientY)
    const old = caret ? null : document.caretRangeFromPoint?.(event.clientX, event.clientY)
    const [node, offset] = caret ? [caret.offsetNode, caret.offset] : old ? [old.startContainer, old.startOffset] : []
    const block = event.target.closest('p, .say, li, blockquote')
    if (node && block?.contains(node)) {
      const at = ranges.findIndex(range => range && range.comparePoint(node, Math.min(offset, node.length ?? node.childNodes.length)) === 0)
      if (at >= 0) return at
    }
    return block ? ranges.findIndex(range => range && range.intersectsNode(block)) : -1
  }

  function placeFrom() {
    const range = ranges[chosen]
    from.hidden = !range
    if (range) from.style.top = `${placeOn(range).top}px`
  }

  from.addEventListener('click', event => {
    event.stopPropagation()
    const at = chosen
    close()
    go(at)
  })

  // Before the transcript's own: there the words of a choice go into the input box, here they are taken, as on the picture.
  text.addEventListener('click', event => {
    const choice = event.target.closest('.choice-fill, .story .choice')
    if (!choice) return
    event.preventDefault()
    event.stopPropagation()
    if (choice.disabled || !shown?.round?.now) return
    const words = choice.dataset.choice ?? choice.querySelector('.choice-text')?.textContent ?? ''
    close()
    pick(words)
  }, { capture: true })
  text.addEventListener('click', event => {
    // A roll or a fight goes its own way, over the picture.
    if (event.target.closest('.gate-card button')) {
      close()
      return leave()
    }
    if (event.target.closest('button, a, summary, iframe, input, select, textarea') || String(getSelection?.() ?? '').trim()) return
    const at = shown?.round?.now && event.target.closest('.msg-body .story') ? lineAt(event) : -1
    chosen = at >= 0 && at < here().available && at !== chosen ? at : -1
    placeFrom()
  })
  box.addEventListener('click', event => {
    event.stopPropagation()
    // The darkened picture beside the page: back to it.
    if (event.target === box) close()
  })

  // Tab goes round the page: past its end are the transcript's buttons, out of sight under the picture.
  const stops = () => [...box.querySelectorAll('button, select, input, textarea, a[href], summary, iframe')].filter(node => !node.disabled && node.offsetParent)
  box.addEventListener('keydown', event => {
    if (event.key !== 'Tab') return
    const list = stops()
    const at = document.activeElement
    if (event.shiftKey ? at !== list[0] && at !== body : at !== list.at(-1)) return
    event.preventDefault()
    ;(event.shiftKey ? list.at(-1) : list[0])?.focus()
  })
  // Out of a card's page the browser goes on by itself: back to the top then.
  document.addEventListener('focusin', event => {
    if (isOpen() && !box.contains(event.target) && !event.target.closest('dialog, .pop-menu')) stops()[0]?.focus()
  })

  /** A key while the page is open (web/vn.js's own go no further than it). */
  function key(event) {
    if (event.key === 'r' || event.key === 'R') {
      event.preventDefault()
      return close()
    }
    if (event.key === 'l' || event.key === 'L') {
      event.preventDefault()
      close()
      return log()
    }
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const to = shown.at + (event.key === 'ArrowLeft' ? -1 : 1)
      if (to >= 0 && to < shown.list.length) show(rounds(), to)
      return
    }
    // The rest scroll it, wherever the keyboard was.
    if ([' ', 'PageDown', 'PageUp', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) && !body.contains(document.activeElement)) body.focus({ preventScroll: true })
  }

  return { open, close, isOpen, follow, key, tabs, holds: root => root === text, moved: () => { if (isOpen()) drawMark() } }
}
