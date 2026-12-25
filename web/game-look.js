// 界面主题: the look of the visual novel, the fights and the rolls, on this device. The choice sits on <html> as data-look and
// data-look-palette, with data-look-tone for the app's light or dark; web/look.css does the rest. The moves that want more than a
// style sheet (a fight opening, the banner across the screen) are here.
import { lang, t, zh } from '/i18n.js'
import { zoomView } from '/zoom-view.js'
import { LOOKS, PALETTES, cleanLook, faceOf, headCrop, washStrength } from '/shared/look.js'
import { THEME_PICTURE, cleanThemeVn, vnCss, vnMarks } from '/shared/theme-pack.js'

const KEY = 'cicatavern.look'
const root = document.documentElement

/** What holds the player back, as named: the two the rules give have words of their own. */
export const ailName = name => ({ 重伤: t`重伤`, 透支: t`透支`, 疯狂: t`疯狂`, 动摇: t`动摇`, 濒临崩溃: t`濒临崩溃` })[name] ?? name

export const lookNames = () => ({ plain: t`简约`, ink: t`古风`, console: t`怀旧游戏机`, bold: t`撞色`, glass: t`琉璃` })
export const lookHints = () => ({
  plain: t`安静克制，跟随应用的浅色和深色`,
  ink: t`水墨和宣纸，竹简、罗盘和朱印`,
  console: t`老游戏机的窗口，动作一格一格跳`,
  bold: t`纯色切割和技能横幅，动作夸张`,
  glass: t`半透明的玻璃，黑白灰，名字写在对话框里`,
})
/** 琉璃: where the speaker's name stands ('in' is kept by leaving it out: shared/look.js NAME_PLACES). */
export const namePlaces = () => ({ in: t`框内上方`, side: t`左边一栏`, out: t`框外` })
export const paletteNames = () => ({ ink: t`水墨`, qing: t`青绿山水`, blue: t`午夜蓝`, teal: t`青绿`, plum: t`葡萄紫`, gold: t`金红`, ice: t`冰蓝`, night: t`紫金` })

function recall() {
  try {
    return JSON.parse(localStorage.getItem(KEY))
  } catch {
    return null
  }
}

// The page's colour style, as index.html or theme.js put it on the page: 琉璃 there brings 琉璃 here for whoever never picked a look.
const pageStyle = () => root.dataset.style ?? ''
let own = cleanLook(recall(), pageStyle())
// Whether a look was ever picked: only then is it kept. (Before 琉璃 it was kept with any change here: that counts as picked.)
let picked = LOOKS.includes(recall()?.look)
// Whether 场景滤镜 was moved: only then is the strength kept, so a new default reaches everyone who never touched it.
let chose = recall()?.chose === true

// A 主题's 视觉小说 (plans/42) worn on this device: { id, name, stamp, vn }, kept beside the look the player picked, which is back
// once the theme is taken off. While it is worn its ground is the look everything else goes by.
const THEME_KEY = 'cicatavern.vnTheme'
function cleanVnTheme(saved) {
  const vn = cleanThemeVn(saved?.vn, name => (THEME_PICTURE.test(String(name ?? '')) ? name : ''))
  return vn && typeof saved.id === 'string' ? { id: saved.id, name: String(saved.name ?? ''), stamp: String(saved.stamp ?? ''), vn } : null
}
function recallTheme() {
  try {
    return cleanVnTheme(JSON.parse(localStorage.getItem(THEME_KEY)))
  } catch {
    return null
  }
}
let theme = recallTheme()
const dressed = () => {
  if (!theme) return own
  const { base, palette, nameAt } = theme.vn
  return { ...own, look: base, palette, ...(own.nameAt || !nameAt ? {} : { nameAt }) }
}
let current = dressed()

export const currentLook = () => current
/** The 主题 the visual novel wears here, or null. */
export const currentVnTheme = () => theme

/** Puts a 主题's 视觉小说 on (as 我的主题 gives it), or takes it off (null). */
export function setVnTheme(value) {
  theme = value ? cleanVnTheme(value) : null
  try {
    if (theme) localStorage.setItem(THEME_KEY, JSON.stringify(theme))
    else localStorage.removeItem(THEME_KEY)
  } catch {
    // Private mode: for this visit only.
  }
  applyLook()
}

/** What the theme changes, as CSS of its own over the look's. */
function applyTheme() {
  if (!theme && !root.dataset.v) return
  const css = theme ? vnCss(theme.vn, { urlOf: name => `/api/themes/pictures/${name}` }) : ''
  const tag = document.getElementById('vn-theme') ?? document.head.appendChild(Object.assign(document.createElement('style'), { id: 'vn-theme' }))
  tag.textContent = css
  if (theme) root.dataset.v = vnMarks(theme.vn)
  else delete root.dataset.v
}
export const palettesOf = look => PALETTES[look]
export const quiet = () => matchMedia('(prefers-reduced-motion: reduce)').matches

const isDark = () => root.dataset.theme === 'dark' || (root.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches)

function applyTone() {
  root.dataset.lookTone = isDark() ? 'dark' : 'light'
}

/** The choice onto the page. */
function applyLook() {
  current = dressed()
  applyTheme()
  if (current.look === 'ink') import('/look-ink.js').then(ink => ink.paintTextures(root))
  // Asked for now, so that the first banner does not wait for its letters.
  document.fonts?.load(current.look === 'bold' ? '16px "Look Display"' : current.look === 'ink' ? '16px "Look Brush"' : '16px serif').catch(() => {})
  root.dataset.look = current.look
  root.dataset.lookPalette = current.palette
  root.dataset.lookName = current.nameAt ?? 'in'
  root.classList.toggle('speakers-shown', current.speakers === true)
  root.classList.toggle('sprites-outlined', current.outline === true)
  root.style.setProperty('--look-strength', String(washStrength(current.strength)))
  applyTone()
  // The visual novel, if it is up, places what stands by the box again (vn.js).
  globalThis.dispatchEvent?.(new Event('lookchange'))
}

export function setLook(patch) {
  // A look picked takes a theme off.
  if (patch.look !== undefined && theme) setVnTheme(null)
  // Another look starts from its own first palette.
  const palette = patch.look && patch.look !== own.look ? undefined : own.palette
  own = cleanLook({ ...own, palette, ...patch, chose: true })
  if (patch.strength !== undefined) chose = true
  if (patch.look !== undefined) picked = true
  const { strength, look, palette: colours, ...rest } = own
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...(picked ? { look, palette: colours } : {}), ...rest, ...(chose ? { strength, chose } : {}) }))
  } catch {
    // Private mode: for this visit only.
  }
  applyLook()
}

/** The page took another colour style (theme.js): the look goes along while none was picked. */
export function followStyle() {
  if (picked) return
  const { look: _look, palette: _palette, ...rest } = own
  own = cleanLook({ ...rest, chose: true }, pageStyle())
  applyLook()
}

const NUMERALS = zh`一二三四五六七八九`

/** 十二 for 12: a number as the page writes it where it reads as words. */
export function countWord(n) {
  if (lang === 'en' || n > 99) return String(n)
  const [tens, ones] = [Math.floor(n / 10), n % 10]
  return `${tens > 1 ? NUMERALS[tens - 1] : ''}${tens ? zh`十` : ''}${ones ? NUMERALS[ones - 1] : ''}`
}

/**
 * A fight opening. The page's own way of leaving the screen, then the fight there; 简约 has its veil in the style sheet.
 * → a promise, when it can be played.
 */
export async function enterFight(dialog) {
  if (current.look === 'plain' || current.look === 'glass' || quiet()) return
  dialog.classList.add('entering')
  if (current.look === 'ink') {
    const { bleed } = await import('/look-ink.js')
    const cover = Object.assign(document.createElement('canvas'), { className: 'look-cover' })
    const tall = innerHeight > innerWidth
    cover.width = tall ? 180 : 320
    cover.height = tall ? 390 : 180
    dialog.append(cover)
    await bleed(cover, 0, 1, 900)
    dialog.classList.remove('entering')
    await bleed(cover, 1, 0, 1000)
    cover.remove()
  }
  if (current.look === 'console') {
    const cover = Object.assign(document.createElement('canvas'), { className: 'look-cover', width: innerWidth, height: innerHeight })
    dialog.append(cover)
    await turnTiles(cover, 0, 1, 620)
    dialog.classList.remove('entering')
    await turnTiles(cover, 1, 0, 620)
    cover.remove()
  }
  if (current.look === 'bold') {
    await sweep(dialog, () => dialog.classList.remove('entering'), t`遭遇战`)
    return
  }
  dialog.classList.remove('entering')
}

const nap = ms => new Promise(done => setTimeout(done, ms))
const BAND_HEAD = 1.12
const BAND_FACE_AT = 0.72

/** Two panels cross the screen; what `swap` changes is behind them, with a word over them if there is one. */
export async function sweep(host, swap, word = '') {
  const panels = document.createElement('div')
  panels.className = 'look-sweep in'
  panels.innerHTML = '<i class="one"></i><i class="two"></i>'
  host.append(panels)
  await nap(560)
  swap()
  if (word) {
    const title = document.createElement('div')
    title.className = 'look-sweep-word'
    title.style.setProperty('--letters', [...word].length)
    title.append(...[...word].map((letter, i) => {
      const box = document.createElement('span')
      box.className = 'look-letter'
      box.style.cssText = `--i: ${i}; --r: ${[-4, 3, -2, 5, -3][i % 5]}deg`
      box.textContent = letter
      return box
    }))
    host.append(title)
    await nap(780)
    title.remove()
  }
  panels.className = 'look-sweep out'
  await nap(620)
  panels.remove()
}

/**
 * The banner across the screen: a figure's eyes, the words. Without a figure, the words alone.
 * @param options - { text, small, picture, ms }. → a promise, when it has gone.
 */
export async function banner(el, host, { text, small = '', picture = '', ms = 1250 }) {
  const face = el('div', { class: 'look-band-face' })
  const band = el('div', { class: 'look-band' }, [el('i', { class: 'look-lines' }), picture ? face : null, el('div', { class: 'look-band-text' }, [el('b', { text }), small ? el('small', { text: small }) : null])])
  const box = el('div', { class: 'look-band-box', style: `--ms: ${ms}ms` }, [el('i', { class: 'look-dim' }), band])
  host.append(box)
  const place = picture ? await headIn(picture) : null
  if (place) {
    // The whole face in the band, whatever the picture's shape: the head a little taller than the band, on the right of the screen.
    const tall = (band.clientHeight * BAND_HEAD) / place.face.side
    const wide = tall / place.ratio
    const across = host.clientWidth * BAND_FACE_AT - band.offsetLeft - face.offsetLeft
    face.style.backgroundImage = `url("${picture}")`
    face.style.backgroundSize = `${wide}px ${tall}px`
    face.style.backgroundPosition = `${across - place.face.x * wide}px ${band.clientHeight * 0.5 - place.face.y * tall}px`
  }
  await nap(ms)
  box.remove()
}

// 技能特写: how long the picture holds the screen at normal speed, and how wide 怀旧游戏机 draws it before it is blown up.
export const CUT_IN_MS = 1400
const CUT_IN_PIXELS = 256
const CUT_IN_WAIT = 1500
const pictures = new Map()

/** A picture loaded and decoded ahead, once per address: → a promise of the image, or null when it will not load. */
export function loadCutIn(url) {
  if (!pictures.has(url)) {
    const image = new Image()
    image.decoding = 'async'
    image.src = url
    pictures.set(url, image.decode().then(() => image, () => null))
  }
  return pictures.get(url)
}

/** Whether this device shows 技能特写 (主题 → 技能特写). */
export const cutInsOn = () => current.cutIns !== false

/**
 * 技能特写: a skill's own picture over the whole screen, pushing in and drifting a little, a slanted band with its name
 * sliding in from the right, a flash as it cuts in. Each look dresses it its own way (look.css); `still` (减少动态效果)
 * holds it without moving or flashing.
 * @param options - { picture, text, small, ms, still }. → a promise: true when it has played and gone, false (and
 *   nothing shown) when the picture would not load in time.
 */
export async function cutIn(el, host, { picture, text, small = '', ms = CUT_IN_MS, still = false }) {
  const image = await Promise.race([loadCutIn(picture), nap(CUT_IN_WAIT).then(() => null)])
  if (!image) return false
  let art
  if (current.look === 'console') {
    // Few pixels, blown up without smoothing: the picture as an old console would show it.
    const width = Math.min(CUT_IN_PIXELS, image.naturalWidth)
    art = Object.assign(document.createElement('canvas'), { className: 'look-cutin-art', width, height: Math.max(1, Math.round((image.naturalHeight / image.naturalWidth) * width)) })
    art.getContext('2d').drawImage(image, 0, 0, art.width, art.height)
  } else art = el('img', { class: 'look-cutin-art', src: picture, alt: '' })
  const box = el('div', { class: `look-cutin${still ? ' still' : ''}`, style: `--ms: ${ms}ms`, 'aria-hidden': 'true' }, [
    el('div', { class: 'look-cutin-frame' }, [art]),
    el('div', { class: 'look-cutin-band' }, [el('div', { class: 'look-cutin-text' }, [el('b', { text }), small ? el('small', { text: small }) : null])]),
    current.look === 'ink' ? el('i', { class: 'look-cutin-seal', text: t`技` }) : null,
    el('i', { class: 'look-cutin-flash' }),
  ])
  host.append(box)
  await nap(ms)
  if (!still) {
    box.classList.add('out')
    await nap(Math.min(220, ms / 6))
  }
  box.remove()
  return true
}

/** The fields under the 撞色 look, for a page to put behind what it shows. */
export function lookFields(el) {
  const washed = () => el('i', { class: 'look-wash-picture' })
  return el('div', { class: 'look-fields', 'aria-hidden': 'true' }, [
    el('div', { class: 'look-wash' }, [washed(), el('div', { class: 'look-red' }, [washed(), el('i', { class: 'look-rays' })])]),
    el('i', { class: 'look-dots' }),
  ])
}

/** One slab under a list, going to the row in hand. Only 撞色 shows it; what it marks works by the keys and the mouse alike. */
export function slideSlab(el, list, rows) {
  const slab = el('i', { class: 'look-slab', 'aria-hidden': 'true' })
  list.prepend(slab)
  const move = row => {
    if (!row) return
    const box = list.getBoundingClientRect()
    const at = row.getBoundingClientRect()
    const scale = box.height && list.offsetHeight ? list.offsetHeight / box.height : 1
    slab.style.transform = `translateY(${(at.top - box.top) * scale - list.clientTop + list.scrollTop}px)`
    slab.style.height = `${at.height * scale}px`
    for (const other of list.querySelectorAll(rows)) other.classList.toggle('look-on', other === row)
  }
  const pointed = event => move(event.target.closest?.(rows))
  list.addEventListener('pointerover', pointed)
  list.addEventListener('focusin', pointed)
  requestAnimationFrame(() => move(list.querySelector(`${rows}:not(:disabled)`)))
}

let hero = ''

/**
 * Who stands for the player where a look wants a figure: a picture, or a function that finds it when asked (the
 * visual novel's: one of the player's side, never this round's foe). → the picture's URL, or ''.
 */
export const heroNow = () => (typeof hero === 'function' ? hero() || '' : hero)
export const setHero = url => {
  hero = url || ''
}

/** Squares turn over corner to corner until the canvas is covered, or the other way. → a promise, when they have. */
function turnTiles(canvas, from, to, ms) {
  const context = canvas.getContext('2d')
  const { width, height } = canvas
  const size = 44
  const style = getComputedStyle(root)
  const [one, two] = [style.getPropertyValue('--win-deep').trim(), style.getPropertyValue('--win').trim()]
  const [cols, rows] = [Math.ceil(width / size), Math.ceil(height / size)]
  const paint = share => {
    context.clearRect(0, 0, width, height)
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
      const turned = Math.round(Math.min(1, Math.max(0, (share * (cols + rows + 6) - (x + y)) / 6)) * 4) / 4
      if (!turned) continue
      context.fillStyle = (x + y) % 2 ? one : two
      context.fillRect(x * size + (size * (1 - turned)) / 2, y * size, size * turned, size)
    }
  }
  const began = performance.now()
  return new Promise(done => {
    const frame = now => {
      const share = Math.min(1, (now - began) / ms)
      paint(from + (to - from) * share)
      if (share < 1) requestAnimationFrame(frame)
      else done()
    }
    paint(from)
    requestAnimationFrame(frame)
  })
}

const heads = new Map()
const FACE_SAMPLE = 256

/** A figure in a look's style sheet (--at-x, --at-y say where its head goes): where the head is in this picture. */
export async function fitFigure(node, url) {
  const place = await headIn(url)
  if (!place) return
  node.style.setProperty('--face-x', String(place.face.x))
  node.style.setProperty('--face-y', String(place.face.y))
  node.style.setProperty('--face-side', String(place.face.side))
}

/**
 * A picture in a small square frame (its box positioned, what is past it hidden) shows its head and no more: a whole
 * upper body that small says nothing of the face. Until the head is found, and where none is, it stays as its style has it.
 */
export async function showHead(image, url = image.src) {
  const place = await headIn(url)
  if (!place) return
  const tall = place.size * place.ratio
  Object.assign(image.style, {
    position: 'absolute', width: `${place.size}%`, height: `${tall}%`, maxWidth: 'none', objectFit: 'fill',
    left: `${(place.x / 100) * (100 - place.size)}%`, top: `${(place.y / 100) * (100 - tall)}%`,
  })
}

/** Where the head is in a picture, for a frame to show it: { size, x, y } in percent, or null. Worked out once per picture. */
export function headIn(url) {
  if (!heads.has(url)) {
    heads.set(url, new Promise(done => {
      const image = new Image()
      image.onload = () => {
        // A canvas that fails (a phone out of memory) finds no face: the picture's top is shown, not nothing.
        try {
          const width = FACE_SAMPLE
          const height = Math.max(1, Math.round((image.naturalHeight / image.naturalWidth) * width))
          const canvas = Object.assign(document.createElement('canvas'), { width, height })
          const context = canvas.getContext('2d', { willReadFrequently: true })
          context.drawImage(image, 0, 0, width, height)
          const face = faceOf(context.getImageData(0, 0, width, height))
          done(face ? { ...headCrop(face, width, height), face, ratio: image.naturalHeight / image.naturalWidth } : null)
        } catch {
          done(null)
        }
      }
      image.onerror = () => done(null)
      image.src = url
    }))
  }
  return heads.get(url)
}

/** One letter to a box, for the looks that set a title in cut-out letters. */
export function letters(el, text) {
  return [...text].map((letter, i) => el('span', { class: 'look-letter', style: `--i: ${i}; --r: ${[-4, 3, -2, 5, -3][i % 5]}deg`, text: letter }))
}

applyLook()
new MutationObserver(applyTone).observe(root, { attributes: true, attributeFilter: ['data-theme'] })
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTone)

// ─── 卡的 CG 全屏放 ───
// 卡的 CG 全屏放一组：普通对话里点开回复下面的 CG、战斗结束时的战败/胜利立绘（视觉小说里有自己的一份：vn.js showCardCg，
// 动起来的样子同样用 cgMotion）。点画面、Enter、空格或 → 看下一张，← 往回，Esc 关，放完自己关。
/**
 * 假动态: the classes a picture moves by. calm, a slow push and breathing (the direction turns with each picture);
 * climax, the same, and the group's last picture lands with a shake and a white flash. '' (or the viewer asking for
 * less motion): still.
 */
export function cgMotion(motion, at, count) {
  if (motion !== 'calm' && motion !== 'climax') return ''
  const classes = ['cg-moving', at % 2 ? 'cg-push-left' : 'cg-push-right']
  if (motion === 'climax' && at === count - 1) classes.push('cg-climax')
  return classes.join(' ')
}

const VIDEO_CG = /\.(mp4|webm)(?:[?#]|$)/i
/** 动态 CG (plans/29): a CG file or address that is a short video (MP4, WebM) rather than a picture. */
export const isVideoCg = name => VIDEO_CG.test(String(name ?? ''))

/**
 * A video CG as a thumbnail (图库, CG 回廊): its first frame, still, with a play mark; `hoverPlay` on the tile around
 * it plays it muted while pointed at or focused. Only the first bit is fetched until then (preload metadata).
 */
export function videoThumb(src) {
  const video = document.createElement('video')
  Object.assign(video, { muted: true, loop: true, playsInline: true, preload: 'metadata' })
  video.className = 'video-thumb'
  // #t: the frame a little in, not a black first one.
  video.src = `${src}#t=0.1`
  video.setAttribute('aria-hidden', 'true')
  const mark = document.createElement('span')
  mark.className = 'video-mark'
  mark.setAttribute('aria-hidden', 'true')
  const box = document.createElement('span')
  box.className = 'video-thumb-box'
  box.append(video, mark)
  return box
}

/** The thumbnail video in `tile` plays while the pointer is on it or it has focus, and rests at its first frame after. */
export function hoverPlay(tile) {
  const video = () => tile.querySelector('video')
  const play = () => {
    const v = video()
    if (v && !quiet()) v.play?.()?.catch?.(() => {})
  }
  const rest = () => {
    const v = video()
    if (!v) return
    v.pause?.()
    v.currentTime = 0.1
  }
  tile.addEventListener('pointerenter', play)
  tile.addEventListener('focus', play)
  tile.addEventListener('pointerleave', rest)
  tile.addEventListener('blur', rest)
  return tile
}

/**
 * @param group - { name, motion?, urls: [address] }.
 * @param options.into - where the dialog goes (a dialog already open on the top layer: the fight's), else the body.
 * @param options.auto - each picture a while, then on (ms); 0 waits for the player.
 * @param options.start - the picture it opens on.
 * @param options.title, options.line - words over its foot: what the moment is called, and a line under it.
 * @param options.pan - a wide picture on an upright screen fills it and moves slowly from side to side (铺满 shows it whole).
 * → a promise settled once it is closed.
 */
export function playCg(group, { into = document.body, auto = 0, start = 0, title = '', line = '', pan = false } = {}) {
  const urls = (group?.urls ?? []).filter(Boolean)
  if (!urls.length) return Promise.resolve()
  return new Promise(resolve => {
    let at = Math.min(Math.max(0, start), urls.length - 1)
    let timer = null
    const dialog = document.createElement('dialog')
    dialog.className = 'cg-player'
    const frame = document.createElement('div')
    frame.className = 'cg-frame'
    const picture = document.createElement('img')
    picture.alt = group.name ?? ''
    frame.append(picture)
    const flash = document.createElement('div')
    flash.className = 'cg-flash'
    const bar = document.createElement('div')
    bar.className = 'cg-bar'
    const count = document.createElement('span')
    count.className = 'cg-count'
    const button = (text, title, onclick) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = text
      b.title = title
      b.addEventListener('click', event => { event.stopPropagation(); onclick() })
      return b
    }
    // ‹ › at the sides, apart from ✕; a tap on the picture is the next one, a pinch, a drag or a double tap looks closer.
    const prev = button('‹', t`上一张（←，或在画面上往右滑）`, () => go(-1))
    const next = button('›', t`下一张（→，或在画面上往左滑）`, () => go(1))
    prev.className = 'cg-side prev'
    next.className = 'cg-side next'
    const close = button('✕', t`关掉（Esc）`, () => done())
    close.className = 'cg-close'
    const panning = () => frame.classList.contains('pan')
    const fit = button(t`铺满`, t`铺满屏幕 / 看全貌（双击画面也行；双指或滚轮缩放，放大后拖动看别处；键盘 + − 0）`, () => {
      if (!panning()) return zoom.toggle()
      frame.classList.remove('pan')
      fit.textContent = t`铺满`
    })
    fit.className = 'cg-fit'
    const zoom = zoomView(frame, {
      onTap: () => go(1),
      onStep: by => go(by),
      canStep: by => by > 0 || at > 0,
      onChange: ({ zoomed, covers }) => {
        fit.textContent = panning() || zoomed ? t`看全貌` : covers ? t`铺满` : t`放大`
        fit.setAttribute('aria-pressed', String(zoomed))
      },
    })
    bar.append(count, fit, close)
    dialog.append(frame, flash, ...(urls.length > 1 ? [prev, next] : []), bar)
    if (title) {
      const words = document.createElement('div')
      words.className = 'cg-words'
      const [head, under] = [document.createElement('b'), document.createElement('span')]
      head.textContent = title
      under.textContent = line
      words.append(head, ...(line ? [under] : []))
      dialog.append(words)
      bar.classList.add('bare')
    }
    if (pan && globalThis.innerWidth < globalThis.innerHeight) frame.classList.add('pan')
    // 动态 CG (plans/29): a short video loops without sound; where it cannot play, the group's next still, pushed in.
    const still = from => group.still ?? urls.slice(from).concat(urls.slice(0, from)).find(url => !VIDEO_CG.test(url)) ?? ''
    const moving = url => {
      const video = document.createElement('video')
      Object.assign(video, { src: url, autoplay: true, loop: true, muted: true, playsInline: true })
      video.setAttribute('aria-label', group.name ?? '')
      const back = () => {
        const instead = picture.cloneNode()
        instead.src = still(at)
        instead.className = 'cg-moving cg-push-left'
        if (instead.src && video.isConnected) zoom.show(instead)
      }
      video.addEventListener('error', back, { once: true })
      if (typeof video.canPlayType === 'function' && !video.canPlayType(/\.webm/i.test(url) ? 'video/webm' : 'video/mp4')) queueMicrotask(back)
      video.play?.()?.catch?.(() => {})
      return video
    }
    const show = () => {
      // A new element each time, so its motion starts over.
      const fresh = VIDEO_CG.test(urls[at]) ? moving(urls[at]) : picture.cloneNode()
      if (fresh.tagName === 'IMG') fresh.src = urls[at]
      fresh.className = fresh.tagName === 'IMG' ? cgMotion(group.motion, at, urls.length) : ''
      zoom.show(fresh)
      flash.classList.remove('on')
      if (fresh.classList.contains('cg-climax')) {
        void flash.offsetWidth
        flash.classList.add('on')
      }
      if (panning()) fit.textContent = t`看全貌`
      count.textContent = title ? '' : urls.length > 1 ? `${group.name ?? ''} · ${at + 1} / ${urls.length}` : group.name ?? ''
      prev.disabled = at === 0
      clearTimeout(timer)
      if (auto) timer = setTimeout(() => go(1), auto)
    }
    const go = by => {
      if (at + by >= urls.length) return done()
      at = Math.max(0, at + by)
      show()
    }
    let finished = false
    const done = () => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      zoom.destroy()
      if (dialog.open) dialog.close()
      dialog.remove()
      resolve()
    }
    dialog.addEventListener('click', event => { event.stopPropagation(); go(1) })
    dialog.addEventListener('cancel', event => { event.preventDefault(); done() })
    // Its keys are its own: the fight under it (or the chat) never gets them, and Esc closes it even where the page
    // under it holds Esc for itself.
    dialog.addEventListener('keydown', event => {
      event.stopPropagation()
      if (event.key === 'ArrowLeft') go(-1)
      else if (event.key === 'ArrowRight' || event.key === 'Enter' || event.key === ' ') go(1)
      else if (event.key === 'Escape') done()
      else if (event.key === '+' || event.key === '=') zoom.zoomBy(1.25)
      else if (event.key === '-' || event.key === '_') zoom.zoomBy(0.8)
      else if (event.key === '0') zoom.fit()
      else return
      event.preventDefault()
    })
    into.append(dialog)
    show()
    dialog.showModal()
  })
}
