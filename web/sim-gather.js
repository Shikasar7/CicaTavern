// @ts-check
// 收获 on the 模拟经营 board: what a place had ready hops out of it one piece after another and flies to the 库房 tab,
// whose number runs up as each lands; a three-star piece is edged with gold, one of the best is held for a moment and
// shown on a card. Only looks: what came of it is already on the board (shared/sim/yield.js harvestBatch).
import { t } from '/i18n.js'
import { STAR_WORDS } from '/sim-house.js'

const calm = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
/** The most pieces one place sends off, and all of them together: past it one stands for several. */
const MOST = 12
const MOST_ALL = 36
const GAP = 62
const FLIGHT = 620

const overlap = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]))
/**
 * Where something `w` by `h` about a place goes, so that it lies on nobody's name: over the place's head, on its
 * face, under it, or moved aside; what hides least where nothing is free. `own`: [left, top, right, bottom] of its
 * own sign; `others`: of what is not to be hidden. → [x, y] of its middle.
 */
export function clearSpot([w, h], own, others, [wide, tall], top = 0) {
  const mid = (own[0] + own[2]) / 2, gap = 4
  const ys = [own[1] - gap - h / 2, own[1] + h / 2, own[3] + gap + h / 2, own[3] + 2 * gap + h * 1.5, own[3] + 3 * gap + h * 2.5]
  const xs = [mid, ...[0.25, 0.5, 0.75, 1].flatMap(n => [mid - n * w / 2, mid + n * w / 2])]
  let best = null
  for (const [i, y0] of ys.entries()) for (const [j, x0] of xs.entries()) {
    const x = Math.min(Math.max(x0, w / 2 + gap), wide - w / 2 - gap), y = Math.min(Math.max(y0, top + h / 2 + gap), tall - h / 2 - gap)
    const box = [x - w / 2, y - h / 2, x + w / 2, y + h / 2]
    // The least hidden first; of those, the nearest to where it belongs.
    const bad = others.reduce((sum, one) => sum + overlap(box, one), 0) * 100 + i * 3 + j
    if (!best || bad < best.bad) best = { bad, at: [x, y] }
  }
  return best.at
}

/** What was taken in, in as little room as there is on a full board. → [what, how good] */
export function gatherWords(one) {
  if (one.paid !== undefined) return [t`「${one.name}」店里已经有了，让了出去，收回工本`, '']
  if (one.gear) return [one.name, one.fine ? t`打好了，火候正好，带 +1` : t`打好了`]
  return [`${one.name} ×${one.count}`, [3, 2].filter(i => one.stars[i]).map(i => `${STAR_WORDS()[i + 1]} ${one.stars[i]}`).join(' ')]
}
/**
 * Each line goes with its own pieces, and never over another place's sign.
 * @param from - (slotId) → the element a place's things come out of; to - () → the element they fly to; count - (n) → the
 *   number on it as it runs; stage - what it all lies over.
 */
export function createGather({ el, stage, goodOf, sound, from, to, count }) {
  let ending = null

  function play(harvests, { before, after }) {
    ending?.()
    const layer = el('div', { class: 'sim-gather', 'aria-hidden': 'true' })
    stage.append(layer)
    const box = stage.getBoundingClientRect()
    const spotOf = part => { const r = part?.getBoundingClientRect(); return r?.width ? [r.left + r.width / 2 - box.left, r.top + r.height / 2 - box.top] : null }
    const timers = []
    const later = (run, ms) => timers.push(setTimeout(run, ms))
    const done = () => { timers.forEach(clearTimeout); layer.remove(); count(null); if (ending === done) ending = null }
    ending = done

    const rectOf = part => { const r = part.getBoundingClientRect(); return [r.left - box.left, r.top - box.top, r.right - box.left, r.bottom - box.top] }
    const narrow = box.width <= 640
    const shown = new Set()
    /** Puts a line or a card by its place: over no sign's words, and over no other line still up. (The signs as they stand now: the board is drawn anew meanwhile.) */
    const lay = (part, slotId) => {
      layer.append(part)
      const own = from(slotId), words = [...stage.querySelectorAll(':is(.sim-sign-name, .sim-sign-state, .sim-scene, .sim-foot > *, .sim-plate, .sim-ledger)')]
      /** @type {[number, number]} */
      const size = [part.offsetWidth, part.offsetHeight]
      const [x, y] = own ? clearSpot(size, rectOf(own), [...words.map(rectOf), ...[...shown].map(one => one.lies)], [box.width, box.height], narrow ? 84 : 60) : [box.width / 2, box.height / 2]
      part.style.left = `${x}px`
      part.style.top = `${y}px`
      const up = { lies: [x - size[0] / 2, y - size[1] / 2, x + size[0] / 2, y + size[1] / 2] }
      shown.add(up)
      return () => { shown.delete(up); part.remove() }
    }

    const goal = spotOf(to()) ?? [box.width - 20, 40]
    const total = harvests.reduce((sum, one) => sum + one.count, 0)
    const share = Math.max(1, Math.ceil(total / MOST_ALL))
    let at = 0, landed = before, pitch = 0
    for (const one of harvests) {
      const start = spotOf(from(one.slotId)) ?? [box.width / 2, box.height / 2]
      const [what, how] = gatherWords(one)
      const note = el('div', { class: 'sim-gather-note', role: 'status' }, [el('b', { text: what }), how ? el('small', { text: how }) : null, one.good ? el('small', { text: narrow ? t`好收成 ×2` : t`好收成，翻了一倍` }) : null].filter(Boolean))
      let away = null
      later(() => { away = lay(note, one.slotId) }, at)
      if (calm()) { at += 80; continue }
      // The best last, so there is something to look forward to.
      const pieces = one.stars.flatMap((n, i) => Array.from({ length: n }, () => i + 1))
      const each = Math.max(share, Math.ceil(pieces.length / MOST))
      for (let i = 0; i < pieces.length; i += each) {
        const bunch = pieces.slice(i, i + each), star = Math.max(...bunch), best = star === 4 && one.stars[3] > 0 && i + each >= pieces.length
        if (best) at += 260
        const n = pitch++
        later(() => {
          const piece = el('span', { class: `sim-gather-piece star-${star}` }, [goodOf(one.name)])
          piece.style.left = `${start[0]}px`
          piece.style.top = `${start[1]}px`
          layer.append(piece)
          sound?.play?.(best ? 'qtePerfect' : 'item', 0.85 + Math.min(0.75, n * 0.035))
          if (best) {
            const card = el('div', { class: 'sim-gather-best' }, [goodOf(one.name), el('b', { text: one.name }), el('em', { text: STAR_WORDS()[4] })])
            away?.()
            const gone = lay(card, one.slotId)
            from(one.slotId)?.classList.add('lit')
            later(() => { gone(); from(one.slotId)?.classList.remove('lit') }, 1300)
          }
          const side = ((n % 5) - 2) * 16, [dx, dy] = [goal[0] - start[0], goal[1] - start[1]]
          const flown = piece.animate?.([
            { transform: 'translate(-50%, -50%) scale(.4)', opacity: 0 },
            { transform: `translate(calc(-50% + ${side}px), calc(-50% - 46px)) scale(1.1)`, opacity: 1, offset: 0.3, easing: 'ease-in' },
            { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(.45)`, opacity: 0.9 },
          ], { duration: FLIGHT, easing: 'ease-out' })
          const land = () => { piece.remove(); landed = Math.min(after, landed + bunch.length); count(landed); to()?.animate?.([{ transform: 'scale(1.12)' }, { transform: 'none' }], { duration: 160 }) }
          if (flown) flown.onfinish = land
          else land()
        }, at)
        at += GAP + (best ? 420 : 0)
      }
      later(() => away?.(), at + 1100)
    }
    if (!calm()) count(before)
    later(done, at + FLIGHT + 1700)
  }
  return { play, stop: () => ending?.() }
}
