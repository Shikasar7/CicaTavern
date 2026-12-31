// @ts-check
// The 模拟经营 board's stage: the venue as a picture (shared/sim/look.js says which), its signs hung on it, what drifts
// through the air in each season, and the layers over it. Kept while the board is drawn anew at every click, so the
// picture fades from one to the next and the air does not start over. sim-board.js says what goes in each layer.

const WIDE_RATIO = 1600 / 896
/** An upright picture's, for a phone. */
const TALL_RATIO = 768 / 1536
/** How much larger than the stage's height the picture may grow to fill its width, and how much smaller to show every sign. */
const MOST = 1.16
const LEAST = 0.8
export const SHEET = 640
/** A phone, upright or on its side: there the open board takes the whole screen. */
export const PHONE = '(max-width: 640px), (orientation: landscape) and (max-height: 520px)'
/** From this wide the ledger stands beside the picture; narrower it lies over it. */
export const WIDE = 980
const AIR = {
  spring: { count: 26, color: '#f7cdd3', size: [3, 3], flat: 0.55 },
  autumn: { count: 16, color: '#dd9a3c', size: [3, 3], flat: 0.55 },
  winter: { count: 80, color: '#ffffff', size: [1, 2.6], flat: 1 },
  fireflies: { count: 34, color: '#d8ff9a', size: [1, 1.6], flat: 1 },
}

/** @param onWidth - called when there comes to be room for the ledger beside the picture, or no more.
 * @param onPull - what stood over the foot was swiped away. */
export function createStage(el, onWidth, onPull) {
  const layer = name => el('div', { class: `sim-${name}` })
  const pictures = [el('img', { class: 'sim-picture', alt: '' }), el('img', { class: 'sim-picture', alt: '' })]
  const spots = layer('spots')
  const view = el('div', { class: 'sim-view' }, [...pictures, spots])
  const scroller = el('div', { class: 'sim-scroller' }, [view])
  const back = layer('back')
  const air = el('canvas', { class: 'sim-air', 'aria-hidden': 'true' })
  const layers = Object.fromEntries(['head', 'scenes', 'plan', 'notes', 'foot', 'ledger', 'pop', 'over'].map(name => [name, layer(name)]))
  const node = el('div', { class: 'sim-stage' }, [back, scroller, layer('veil'), air, layers.head, layers.scenes, layers.plan, layers.notes, layers.foot, layers.ledger, layers.pop, layers.over])
  let shown = ''
  let at = 0
  let placed = ''
  let room = 0

  let ratio = WIDE_RATIO
  // Which of the venue's pictures (shared/sim/places.js): one gone to is looked at from its own middle.
  let place = ''

  function picture(src, dim) {
    if (shown !== src) {
      shown = src
      at = 1 - at
      const next = pictures[at]
      next.onload = () => { pictures.forEach(one => one.classList.toggle('on', one === next)) }
      next.src = src
      back.style.backgroundImage = `url("${src.replace(/"/g, '%22')}")`
    }
    node.classList.toggle('dim', Boolean(dim))
  }

  /** The picture over what the ledger leaves free: all its signs in sight where they can be, else dragged along. */
  function fit() {
    const width = node.clientWidth, height = node.clientHeight
    if (!width || !height) return
    // The ledger's tabs stand out beside it. The picture goes on behind it; its signs keep to what is left free.
    room = width - (width >= WIDE && !node.classList.contains('shut-ledger') ? layers.ledger.offsetWidth + 40 : 0)
    const across = [...spots.querySelectorAll('.sim-sign')].map(sign => parseFloat(sign.style.left))
    const from = Math.min(...across, 50) / 100, to = Math.max(...across, 50) / 100
    const margin = 120
    let wide = Math.min(Math.max(room, height * ratio), height * MOST * ratio)
    // An upright picture fills an upright screen: its signs are all in it.
    if (ratio === TALL_RATIO) wide = Math.max(room, height * ratio)
    else if ((to - from) * wide + margin > room) wide = Math.max((room - margin) / Math.max(0.1, to - from), height * LEAST * ratio)
    const tall = wide / ratio
    scroller.style.width = `${width}px`
    view.style.marginRight = `${width - room}px`
    view.style.width = `${wide}px`
    view.style.height = `${tall}px`
    view.style.marginTop = `${(height - tall) * 0.45}px`
    view.style.marginLeft = `${Math.max(0, (room - wide) / 2)}px`
    // The signs in the middle, whenever the room for them changes.
    if (placed !== `${room}:${Math.round(wide)}:${place}`) {
      placed = `${room}:${Math.round(wide)}:${place}`
      scroller.scrollLeft = (ratio === TALL_RATIO ? 0.5 : (from + to) / 2) * wide - room / 2
    }
    // On a phone the 下一步 lies along the top of the foot, however many lines that has.
    node.style.setProperty('--over-foot', `${Math.max(0, height - layers.foot.offsetTop) + 6}px`)
    if (air.width !== width) air.width = width
    if (air.height !== height) air.height = height
  }
  let wide = null
  const watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    const now = node.clientWidth >= WIDE
    if (node.clientWidth && wide !== now) {
      const first = wide === null
      wide = now
      if (!first) onWidth?.()
    }
    fit()
  }) : null
  watcher?.observe(node)

  // On a phone what rises from the foot goes away with a swipe down, where it is not scrolled.
  let pull = null
  node.addEventListener('touchstart', e => {
    const box = node.clientWidth < SHEET ? e.target.closest('.sim-slot-actions, .sim-bill, .sim-queue, .sim-deeds') : null
    // The ledger is not one of them: it is read by scrolling, and folds at its own button or a tap beside it.
    pull = box && e.touches.length === 1 && !(box.scrollTop > 0) ? { y: e.touches[0].clientY, box } : null
  }, { passive: true })
  node.addEventListener('touchend', e => {
    if (pull && e.changedTouches[0].clientY - pull.y > 70) onPull?.()
    pull = null
  }, { passive: true })

  // ─── What drifts by ─────────────────────────────────────────────────────
  const calm = () => Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
  let kind = ''
  let bits = []
  let frame = 0
  function drift(next) {
    if (next !== kind) {
      kind = next
      const what = AIR[kind]
      bits = what ? Array.from({ length: what.count }, () => ({ x: Math.random(), y: Math.random(), r: what.size[0] + Math.random() * what.size[1], v: 0.25 + Math.random() * 0.6, a: Math.random() * 6 })) : []
    }
    if (!frame && bits.length && !calm()) frame = requestAnimationFrame(step)
  }
  function step() {
    frame = 0
    const pen = air.getContext('2d')
    pen.clearRect(0, 0, air.width, air.height)
    // Out of sight (shut, another chat) it stops; drift() starts it again.
    if (!bits.length || !node.offsetParent) return
    const what = AIR[kind]
    pen.fillStyle = what.color
    for (const bit of bits) {
      bit.a += 0.012
      bit.y += (kind === 'fireflies' ? Math.sin(bit.a * 1.7) * 0.3 : bit.v) / Math.max(1, air.height)
      bit.x += (Math.sin(bit.a) * 0.5 + 0.12) / Math.max(1, air.width)
      if (bit.y > 1.02) Object.assign(bit, { y: -0.02, x: Math.random() })
      pen.globalAlpha = kind === 'fireflies' ? 0.35 + 0.5 * Math.abs(Math.sin(bit.a * 2)) : 0.85
      pen.beginPath()
      pen.ellipse(bit.x * air.width, bit.y * air.height, bit.r, bit.r * what.flat, bit.a, 0, 7)
      pen.fill()
    }
    frame = requestAnimationFrame(step)
  }

  /** The popup by its sign: beside it where there is room, inside the stage always. */
  function placePop(sign) {
    const box = layers.pop.firstElementChild
    if (!box || !sign || node.clientWidth < SHEET) return void box?.removeAttribute('style')
    const a = sign.getBoundingClientRect(), b = node.getBoundingClientRect()
    const width = box.offsetWidth
    let x = a.right - b.left + 8
    if (x + width > room - 46) x = a.left - b.left - width - 8
    box.style.left = `${Math.max(10, Math.min(x, room - width - 10))}px`
    box.style.top = `${Math.max(64, Math.min(a.top - b.top - 20, node.clientHeight - box.offsetHeight - 12))}px`
  }

  return {
    node,
    layers,
    spots,
    /** Everything the board drew: each layer's nodes (none empties it), then what depends on their sizes. */
    update({ scene, season, ledgerOpen, drifting, signs, popFor, ...parts }) {
      ratio = scene.tall ? TALL_RATIO : WIDE_RATIO
      // Gone to by hand it is there at once; come to as it opens it fades in.
      node.classList.toggle('hop', Boolean(scene.place) && scene.place !== place && !scene.opening)
      place = scene.place ?? ''
      picture(scene.src, scene.dim)
      node.classList.toggle('tall', Boolean(scene.tall))
      node.classList.toggle('shut-ledger', !ledgerOpen)
      for (const name of ['summer', 'autumn', 'winter']) node.classList.toggle(name, !scene.season && !scene.dim && season === name)
      spots.replaceChildren(...signs)
      for (const name of Object.keys(layers)) layers[name].replaceChildren(...(parts[name] ?? []).filter(Boolean))
      fit()
      placePop(popFor ? signs.find(sign => sign.dataset.slot === popFor) : null)
      drift(drifting)
    },
    fit,
  }
}
