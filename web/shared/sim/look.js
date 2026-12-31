// @ts-check
// 店景 (the board as a picture of the venue): where each place's sign hangs on it, and which picture goes with the
// season and the time of day. A card brings its own as 界面图 (shared/card-images.js): 店景·春夜, 店景·春, 店景·夜 or
// just 店景 (an upright one for a phone with ·竖 after it: 店景·春夜·竖), people's faces as 头像·<名字>, goods by their own
// names; what it does not bring comes with the app, one venue for each 底子. Pure, shared by the page and the server: no DOM.

export const TIMES = ['day', 'night']
const SEASON_WORDS = { spring: ['春', 'spring'], summer: ['夏', 'summer'], autumn: ['秋', 'autumn'], winter: ['冬', 'winter'] } // i18n-ignore: names of a card's pictures
const TIME_WORDS = { day: ['日', 'day'], night: ['夜', 'night'] } // i18n-ignore

// On the app's own pictures: the places of the 底子 first, in its order, then spare ones for what a card adds. In percent.
const SPOTS = {
  estate: [[48, 45], [83, 39], [25, 46], [13, 69], [75, 82], [38, 67], [63, 61], [30, 21], [66, 23], [54, 84]],
  farm: [[29, 38], [47, 50], [86, 61], [40, 64], [86, 31], [17, 47], [53, 29], [69, 45], [70, 83], [58, 66]],
  pawn: [[50, 66], [11, 73], [77, 82], [39, 47], [71, 56], [47, 30], [26, 48], [90, 51], [58, 14], [30, 70]],
  bistro: [[66, 81], [30, 42], [49, 33], [36, 58], [82, 60], [57, 63], [17, 48], [23, 77], [45, 80], [65, 43]],
}

// The same on the app's upright pictures.
const TALL_SPOTS = {
  estate: [[47, 37], [80, 28], [16, 41], [76, 70], [32, 62], [42, 47], [70, 51], [55, 11], [22, 89], [22, 23]],
  farm: [[32, 46], [55, 52], [30, 63], [44, 80], [74, 28], [36, 30], [78, 66], [34, 14], [80, 45], [80, 86]],
  pawn: [[38, 46], [62, 56], [55, 87], [66, 37], [22, 68], [40, 21], [84, 76], [80, 25], [84, 50], [18, 89]],
  bistro: [[68, 76], [30, 38], [37, 59], [76, 62], [48, 15], [54, 27], [74, 43], [22, 84], [20, 21], [62, 91]],
}

/** A place on the picture as a card writes it: [across, down] in percent, or null. */
export function cleanSpot(raw) {
  if (!Array.isArray(raw) || raw.length !== 2) return null
  const [x, y] = raw.map(Number)
  return Number.isFinite(x) && Number.isFinite(y) ? [Math.max(3, Math.min(97, Math.round(x * 10) / 10)), Math.max(8, Math.min(94, Math.round(y * 10) / 10))] : null
}

/**
 * Where each place of a book hangs: the card's own (`at`, on an upright picture `tall`), else one of its 底子's that is
 * still free. → { slotId: [x, y] }
 */
export function spotsOf(book, tall = false) {
  const key = tall ? 'tall' : 'at'
  const own = (book?.slots ?? []).filter(slot => slot[key])
  const near = (a, b) => (tall ? Math.abs(a[0] - b[0]) < 22 && Math.abs(a[1] - b[1]) < 9 : Math.abs(a[0] - b[0]) < 9 && Math.abs(a[1] - b[1]) < 13)
  const spots = tall ? TALL_SPOTS : SPOTS
  const free = (spots[book?.archetype] ?? spots.estate).filter(spot => !own.some(slot => near(slot[key], spot)))
  const out = {}
  for (const slot of book?.slots ?? []) out[slot.id] = slot[key] ?? free.shift() ?? [50, 50]
  return out
}

/**
 * The names a card's picture of the venue may have now, the closest first: [{ name, season, time }] (what each is drawn for).
 * `place`: one of its 场景 (places.js) by name, 店景·后院·春夜.
 */
export function sceneNames(season, time, place = '') {
  const s = SEASON_WORDS[season] ?? SEASON_WORDS.spring, h = TIME_WORDS[time] ?? TIME_WORDS.day
  return [0, 1].flatMap(i => {
    const head = `${i ? 'venue' : '店景'}${place ? `·${place}` : ''}`, gap = i ? ' ' : '' // i18n-ignore
    return [
      { name: `${head}·${s[i]}${gap}${h[i]}`, season: true, time: true },
      { name: `${head}·${s[i]}`, season: true, time: false },
      { name: `${head}·${h[i]}`, season: false, time: true },
      { name: head, season: false, time: false },
    ]
  }).sort((a, b) => Number(b.season) - Number(a.season) || Number(b.time) - Number(a.time))
}

/**
 * The picture to show: the card's closest, else the app's. `has(name)` → its address or ''. `upright`: for a screen
 * taller than wide; a card that brings only wide pictures has its own shown there too, dragged along.
 * `place`: which 场景; one with no picture of its own has the venue's.
 * → { src, season: drawn for this season, dim: a picture of the day, shown at night, tall: an upright one }
 */
export function sceneOf(book, season, time, has, upright = false, place = '') {
  const found = (list, tall) => {
    for (const one of list) {
      const src = has(one.name)
      if (src) return { src, season: one.season, dim: time === 'night' && !one.time, tall }
    }
    return null
  }
  const of = names => (upright && found(names.flatMap(one => [{ ...one, name: `${one.name}·竖` }, { ...one, name: `${one.name} tall` }]), true)) || found(names, false) // i18n-ignore: names of a card's pictures
  const own = (place && of(sceneNames(season, time, place))) || of(sceneNames(season, time))
  if (own) return own
  const kind = SPOTS[book?.archetype] ? book.archetype : 'estate'
  return { src: `/sim-art/${kind}${upright ? '-tall' : ''}-${time === 'night' ? 'night' : 'day'}.webp`, season: false, dim: false, tall: upright }
}

/** A face's picture names: the card's own for the board, before the cast's 立绘. */
export const faceNames = who => [`头像·${who}`, `face·${who}`] // i18n-ignore

// 上下 or 并列 (web/sim-layout.js): how the board and the story share the page, the story's share in percent.
export const SPLIT = { usual: 38, least: 26, most: 62 }
/** What was kept, made safe. → { way: 'stack' | 'beside', split: the story's share in percent } */
export function cleanLayout(saved) {
  const split = Number(saved?.split)
  return { way: saved?.way === 'beside' ? 'beside' : 'stack', split: Number.isFinite(split) && split > 0 ? Math.min(SPLIT.most, Math.max(SPLIT.least, Math.round(split))) : SPLIT.usual }
}

/** Which board to show: the player's choice while it is there, else the first offered (the card's before a plugin's); null for the app's own. */
export function boardShown(offered, chosen, failed = new Set()) {
  const there = offered.filter(one => !failed.has(one.id))
  if (chosen === 'own') return null
  return there.find(one => one.id === chosen) ?? there[0] ?? null
}
