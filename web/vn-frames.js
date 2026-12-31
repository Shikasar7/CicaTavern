// @ts-check
// A card's page with scripts in it lives once. The visual novel shows a reply's pages again over the transcript (the panel
// of a line that is a page, 状态, 全文): a second frame of the same page would run its scripts a second time, beside the
// first: its variables changed twice, its messages sent twice, its sounds over each other. So the transcript's own frame
// is lent: taken over to where it is looked at, a mark keeping its place, and put back when that closes. A browser that
// can move a frame as it is (moveBefore) keeps what the page was doing; in the others it starts again where it arrives,
// still the only one. A frame not wanted never enters the page, not for a moment: taken out again at once, its scripts
// could still run (a sandboxed page loads in a process of its own, and hears of it late).

/** `node` to before `ref` in `parent`, a frame in it left running where the browser can. */
function moveTo(parent, node, ref) {
  if (parent.moveBefore) {
    try {
      return parent.moveBefore(node, ref)
    } catch {
      // Not while one of them is out of the page: put in the old way.
    }
  }
  parent.insertBefore(node, ref)
}

const FRAMES = 'iframe.card-frame'

/**
 * @param {object} deps
 * @param {HTMLElement} deps.transcript - the element the replies are in, each `.msg[data-id]`.
 * @param {(ours: HTMLElement, original: HTMLElement) => void} [deps.taken] - (ours, original) told of each one changed for the transcript's.
 * @param {(root: HTMLElement) => void} [deps.stray] - (root) told when the transcript drew a page of its reply that `root` does not have (its trust was
 *   changed, its text edited): what is there is out of date.
 */
export function frameLender({ transcript, taken = () => {}, stray = () => {} }) {
  // frame → the marks of the places it was taken from, the transcript's first (a page opened over the panel takes it on from there).
  const loans = new Map()
  // Where frames are shown now → the reply they are of.
  const shown = new Map()
  // The transcript's pages a place was told it does not have, each told once.
  const told = new WeakMap()
  // A page kept out of the transcript till it is near the screen (render.js frameSlot): its slot, out meanwhile. frame → { mark, slot }
  const slots = new Map()

  const markFor = thing => {
    const mark = document.createElement('div')
    mark.className = 'frame-lent'
    mark.dataset.key = thing.dataset.key
    mark.style.height = `${thing.offsetHeight || parseFloat(thing.style.height) || 0}px`
    return mark
  }
  // A frame drawn anew, not in the page yet → what holds its place until the transcript's is there.
  const held = new WeakMap()
  /** `drawn` (a piece of page not put in yet) with a holder for each of its frames: lend() puts the right one there. */
  function hold(drawn) {
    for (const ours of [...drawn.querySelectorAll(FRAMES)]) {
      const holder = markFor(ours)
      holder.classList.add('held')
      held.set(holder, ours)
      ours.replaceWith(holder)
    }
    return drawn
  }

  /** The transcript about to draw a reply again (`article`, not in the page yet) while its frame is away: the mark goes in, not a second frame. */
  function keepOut(article) {
    const nodeId = article?.dataset?.id
    if (!nodeId || !loans.size) return
    const away = [...loans.keys()].filter(frame => [...shown].some(([root, id]) => id === nodeId && root.contains(frame)))
    for (const fresh of [...article.querySelectorAll(FRAMES)]) {
      const at = away.findIndex(frame => frame.dataset.key === fresh.dataset.key)
      if (at < 0) continue
      const [frame] = away.splice(at, 1)
      const mark = markFor(frame)
      loans.get(frame)[0] = mark
      fresh.replaceWith(mark)
    }
  }

  const homeOf = nodeId => transcript.querySelector(`.msg[data-id="${CSS.escape(nodeId)}"]`)

  const watch = new MutationObserver(() => {
    // Drawn again some other way than keepOut knows of, while its frame is away: the new one gives its place to a mark.
    for (const [frame, marks] of loans) {
      if (marks[0].isConnected) continue
      const root = [...shown.keys()].find(one => one.contains(frame))
      const fresh = root && [.../** @type {NodeListOf<HTMLElement> | never[]} */ (homeOf(shown.get(root))?.querySelectorAll(FRAMES) ?? [])].find(one => one.dataset.key === frame.dataset.key && !loans.has(one))
      if (!fresh) continue
      marks[0] = markFor(frame)
      fresh.replaceWith(marks[0])
    }
    for (const [root, nodeId] of shown) {
      lend(root, nodeId)
      const left = [.../** @type {NodeListOf<HTMLElement> | never[]} */ (homeOf(nodeId)?.querySelectorAll(FRAMES) ?? [])].map(frame => frame.dataset.key)
      const had = told.get(root) ?? []
      told.set(root, left)
      if (left.some(key => !had.includes(key))) stray(root)
    }
  })

  /** `root`, in the page now: in each holder (hold) the frame the reply `nodeId` has in the transcript, or the one drawn for it when there is none. */
  function lend(root, nodeId) {
    const home = homeOf(nodeId)
    if (!home) {
      for (const holder of root.querySelectorAll('.frame-lent.held')) holder.replaceWith(held.get(holder))
      return
    }
    if (!shown.size) watch.observe(transcript, { childList: true, subtree: true })
    shown.set(root, nodeId)
    // Lent already, to what is under this one: taken on from there.
    const out = [...loans.keys()].filter(frame => !root.contains(frame) && [...shown].some(([other, id]) => id === nodeId && other.contains(frame)))
    const theirs = [...out, ...home.querySelectorAll(`${FRAMES}, .frame-slot`)]
    for (const place of [...root.querySelectorAll(`${FRAMES}, .frame-lent.held`)]) {
      if (loans.has(place) || slots.has(place)) continue
      const ours = held.get(place) ?? place
      const at = theirs.findIndex(one => one.dataset.key === ours.dataset.key)
      if (at < 0) {
        if (ours !== place) place.replaceWith(ours)
        continue
      }
      const [original] = theirs.splice(at, 1)
      const mark = markFor(original)
      if (original.matches('.frame-slot')) {
        original.replaceWith(mark)
        slots.set(ours, { mark, slot: original })
        if (ours !== place) place.replaceWith(ours)
        continue
      }
      original.before(mark)
      loans.set(original, [...(loans.get(original) ?? []), mark])
      moveTo(place.parentNode, original, place)
      place.remove()
      taken(ours, original)
      // Asked for now, not when it comes near the screen: over the transcript it never would.
      original.removeAttribute('loading')
    }
  }

  /** `root` is about to close: its frames go back to where they were, or out with the reply they were of. */
  function giveBack(root) {
    if (!shown.delete(root)) return
    for (const frame of [...root.querySelectorAll(FRAMES)]) {
      const slot = slots.get(frame)
      if (slot) {
        slots.delete(frame)
        if (slot.mark.isConnected) slot.mark.replaceWith(slot.slot)
        continue
      }
      const marks = loans.get(frame)
      if (!marks) continue
      let mark = null
      while (marks.length && !mark) {
        const last = marks.pop()
        if (last.isConnected && !root.contains(last)) mark = last
      }
      if (mark) {
        moveTo(mark.parentNode, frame, mark)
        mark.remove()
      } else frame.remove()
      if (!marks.length) loans.delete(frame)
    }
    if (!shown.size) watch.disconnect()
  }

  return { hold, keepOut, lend, giveBack }
}
