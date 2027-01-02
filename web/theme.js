// 主题 (the button at the foot of the card list): light or dark, a colour
// style, the story's font and size, and a picture behind the page with its opacity.
// - Light or dark stays with this browser (localStorage 'theme'), as before.
// - So do the story's font and size (localStorage 'reading'): a phone wants
//   other sizes than a computer. They change the replies, the player's lines,
//   the input box and the visual novel's text, not the buttons and menus.
// - The style and the picture are settings (settings.appearance,
//   web/shared/appearance.js), mirrored to localStorage 'appearance' so the
//   next start draws them before the page appears (index.html).
// - A picture is shrunk here before it is sent: at most 2560 px on its long
//   side, as JPEG (server/appearance.mjs keeps one file).
// - 自定义 is twelve colours for light and twelve for dark (settings.appearance.custom),
//   written into a <style> of their own (paletteCss); 细调颜色 changes them one by
//   one, 对话修改 (talk-dialog.js) has them written from a few words, previewed first.
import { t } from '/i18n.js'
import { namedPhone } from '/finger.js'
import { currentLook, currentVnTheme, followStyle, lookNames, namePlaces, setLook, setVnTheme } from '/game-look.js'
import { themeCss, themeSwatch, uiMarks } from '/shared/theme-pack.js'
import { createReveal } from '/stream-reveal.js'
import { REVEAL_MODES } from '/shared/reveal.js'
import { APPEARANCE_DEFAULTS, GLASS_ACCENTS, GLASS_WALLS, PALETTE_KEYS, READING_DEFAULTS, READ_WIDTH, STORY_FONTS, STORY_LEADING, STORY_SCALE, STYLES, THEME_NEWS, UI_SCALE, cleanAppearance, cleanColor, cleanCustom, cleanFontName, cleanGlass, cleanPalette, cleanReading, paletteCss, paletteIssues, storyFontOf, themeNews } from '/shared/appearance.js'

const MODES = ['auto', 'light', 'dark']
const MODE_LABEL = { auto: t`跟随系统`, light: t`浅色`, dark: t`深色` }
// The colours 默认 had when 琉璃 was put on (this device).
const PLAIN_KEY = 'cicatavern.plainStyle'
const STYLE_LABEL = { lamp: t`灯下`, sakura: t`樱粉`, bamboo: t`竹青`, paper: t`旧纸`, night: t`星夜`, glass: t`琉璃`, custom: t`自定义` }
const styleName = look => (look.style === 'theme' ? look.theme.name : STYLE_LABEL[look.style])
// What each of the twelve colours paints (细调颜色, and what is hard to read).
const KEY_LABEL = {
  bg: t`页面底色`, pane: t`侧栏`, surface: t`纸面和卡片`, raised: t`浮起的面板`, line: t`分隔线`, 'line-soft': t`淡分隔线`,
  ink: t`正文文字`, muted: t`次要文字`, faint: t`提示文字`, accent: t`强调色`, 'accent-ink': t`强调色上的字`, lamp: t`对白高亮`,
}
// The custom style's CSS, kept for index.html to put on the page before it appears.
const PALETTE_KEY = 'appearance-palette'
// A worn 主题's CSS and marks, for the same: { css, marks, wall }.
const THEME_KEY = 'appearance-theme'
const themePicture = name => `/api/themes/pictures/${name}`
const FONT_LABEL = { song: t`宋体`, hei: t`黑体`, kai: t`楷体`, fang: t`仿宋`, custom: t`自选` }
const READING_KEY = 'reading'
// 出字效果 (web/stream-reveal.js), with what each looks like.
const REVEAL_LABEL = { fade: t`淡入`, ink: t`墨晕`, type: t`打字机`, sentence: t`逐句`, none: t`直接显示`, whole: t`写完再显示` }
const REVEAL_HINT = {
  fade: t`新写出的字轻轻浮现，节奏均匀。`,
  ink: t`像墨落在纸上，字由虚到实。`,
  type: t`一个字一个字打出来，末尾跟着光标。`,
  sentence: t`写完一句，整句浮现，读起来不被半句话打断。`,
  none: t`来多少显示多少，不加动效。`,
  whole: t`写的时候只有加载动效，写完整段一起出现。`,
}
// The sample a choice plays: sent in lumps with gaps, as a relay sends a reply, so the evening-out shows too.
const REVEAL_SAMPLE = t`雨还没停。她把伞靠在门边，抖了抖袖口上的水，抬头看了你一眼。“你也是来避雨的？”`
// Each style's page and accent colours, light then dark (style.css has the full sets).
const SWATCH = {
  lamp: [['#eceeea', '#2b5869'], ['#0f1417', '#8dbfcb']],
  sakura: [['#f6efef', '#b04a68'], ['#171214', '#e89ab0']],
  bamboo: [['#edf1e9', '#3f7a4a'], ['#101511', '#8fcf9b']],
  paper: [['#f1eadc', '#8a4b23'], ['#16120d', '#e0a874']],
  night: [['#eeeef5', '#5148a8'], ['#111120', '#a9a2f0']],
  glass: [['#f4f4f6', '#1668dc'], ['#0e0e10', '#3d86f6']],
}
// 琉璃's choices in words (its dots and tiles are drawn by style.css).
const ACCENT_LABEL = { blue: t`蓝`, ink: t`黑白`, violet: t`紫`, rose: t`玫红`, amber: t`琥珀`, green: t`绿` }
const WALL_LABEL = { plain: t`素净`, soft: t`柔光`, flow: t`流彩`, scene: t`场景色`, image: t`自己的图片` }
const WALL_HINT = {
  plain: t`近乎无色，颜色只留给图片。`,
  soft: t`几团淡淡的冷暖光，透过玻璃能看见一点颜色。`,
  flow: t`彩色的流动背景，正文底下垫一层厚玻璃。`,
  scene: t`跟着当前对话的场景图变，虚化后垫在后面。没有场景图时和素净一样。`,
  image: t`你自己的一张图，正文底下垫一层厚玻璃。`,
}
// 新主题 on this device (shared/appearance.js themeNews), and the word on its swatch and on the 指南 button (web/app.js), written
// by hand: no font is loaded for it.
const NEWS_KEY = 'cicatavern.themeNews'
export const NEW_INK = '<svg viewBox="0 0 46 26" aria-hidden="true"><path d="M3.6 9.2c1.5 2.7 1.7 6.2 1.2 10.1M4.9 14.6c1.7-4.3 6-6.3 7-2.9.7 2.5-.6 5.6 1 7.1M15.7 14.7c4.5.4 7.6-2.1 7.1-4.7-.5-2.7-4.9-2-6.2 1.7-1.4 4 .6 7.6 4 7.2 2.2-.2 3.7-1.6 4.8-3.2M28.2 8.8c-.8 3.9-1 9.7 1.5 9.9 2.3.2 3.7-3.8 4.3-7.2-.2 3.5.2 7 2.7 6.9 3.4-.1 5.7-6.4 5.2-12"/><path class="under" d="M7.5 23.9c9.8-2.4 21.7-2.9 33.6-1.6"/></svg>'
const CACHE_KEY = 'appearance'
const MAX_SIDE = 2560

function remember(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Private mode: the look is just not remembered for the next start.
  }
}

export function currentMode() {
  return document.documentElement.dataset.theme || 'auto'
}

/** What a 模拟经营 board that takes the whole screen is painted on (its --veil: the background itself fades in); '' without one. */
function boardColor() {
  const board = document.querySelector('.sim-board-wrap.full:not([hidden])')
  const color = board ? getComputedStyle(board).getPropertyValue('--veil').trim() : ''
  return /^#[\da-f]{6}$/i.test(color) ? color : ''
}

/** The browser bar takes the page colour (phones), goes dark over the visual novel's scene, or takes that of a board over the whole screen; the phone app paints its bars the same ('barcolor', app.js). */
export function syncThemeColor() {
  const color = document.querySelector('.stage.vn-on') ? '#0b0b0d' : boardColor() || getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()
  if (!color) return
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color)
  window.dispatchEvent(new CustomEvent('barcolor', { detail: color }))
}

/** A <style> of the page's own by its id; empty CSS takes it away. */
function styleTag(id, css) {
  let tag = document.getElementById(id)
  if (!css) return tag?.remove()
  if (!tag) {
    tag = document.createElement('style')
    tag.id = id
    document.head.append(tag)
  }
  tag.textContent = css
}

/** The twelve colours the page shows in light or dark, read off the page as it is styled now. */
export function readPalette(mode) {
  const root = document.documentElement
  const before = root.dataset.theme
  root.dataset.theme = mode
  const style = getComputedStyle(root)
  const palette = Object.fromEntries(PALETTE_KEYS.map(key => [key, cleanColor(style.getPropertyValue(`--${key}`))]))
  if (before) root.dataset.theme = before
  else delete root.dataset.theme
  return cleanPalette(palette)
}

/** The app's own styles and the one on the page now, each as both its palettes: what a new theme may start from. */
function palettesOfStyles(worn) {
  const root = document.documentElement
  const before = root.dataset.style
  const read = () => ({ light: readPalette('light'), dark: readPalette('dark') })
  const now = read()
  const all = STYLES.map(style => {
    if (style === APPEARANCE_DEFAULTS.style) delete root.dataset.style
    else root.dataset.style = style
    return { id: style, name: STYLE_LABEL[style], ...read() }
  })
  if (before === undefined) delete root.dataset.style
  else root.dataset.style = before
  if (worn.custom) all.push({ id: 'custom', name: STYLE_LABEL.custom, ...worn.custom })
  return { now, all }
}

/** Whether the page shows dark now (chosen, or the system's when following it). */
const showsDark = () => currentMode() === 'dark' || (currentMode() === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches)

let previewing = null // { style, key }: what the page had before a palette was previewed, and which one shows
/** Shows a palette (both modes) on the page without saving it; null puts back what it had. `key` names it. */
export function previewPalette(custom, key = '') {
  const root = document.documentElement
  if (!custom) {
    if (!previewing) return
    if (previewing.style) root.dataset.style = previewing.style
    else delete root.dataset.style
    if (previewing.marks !== undefined) root.dataset.t = previewing.marks
    styleTag('palette-preview', '')
    previewing = null
    syncThemeColor()
    return
  }
  previewing = previewing ?? ({ style: root.dataset.style ?? '', marks: root.dataset.t })
  // A palette alone: what a worn theme does besides its colours steps aside meanwhile.
  delete root.dataset.t
  previewing.key = key
  styleTag('palette-preview', paletteCss(custom).replaceAll('data-style="custom"', 'data-style="preview"'))
  root.dataset.style = 'preview'
  syncThemeColor()
}

// 琉璃: the chat's scene picture, for the wall that follows it (vn.js tells it as the scene changes).
let sceneUrl = ''
let wearing = null // the appearance on the page
/** The scene picture of the chat on the page, '' for none: what 琉璃's 场景色 shows behind the glass. */
export function glassScene(url) {
  if (sceneUrl === (url || '')) return
  sceneUrl = url || ''
  if (wearing?.style === 'glass') applyGlass(wearing)
}
/** Whether 琉璃 wants the scene picture (vn.js looks it up only then); 'glasswall' on the window says when that changed. */
export const wantsGlassScene = () => wearing?.style === 'glass' && cleanGlass(wearing.glass).wall === 'scene'

/** 琉璃's choices as attributes of the root (style.css draws them); gone with any other style. A wall with no picture to show is the plain one. */
function applyGlass(look) {
  const root = document.documentElement
  const on = look.style === 'glass'
  const glass = cleanGlass(look.glass)
  const bare = (glass.wall === 'image' && !look.backdrop) || (glass.wall === 'scene' && !sceneUrl)
  const set = (name, value) => (on && value !== null ? root.setAttribute(`data-glass-${name}`, value) : root.removeAttribute(`data-glass-${name}`))
  set('accent', glass.accent)
  set('wall', bare ? 'plain' : glass.wall)
  for (const key of ['glow', 'liquid']) {
    // 液态感 goes for the visual novel's 琉璃 as well, whatever the page wears.
    if (on || (key === 'liquid' && look.glass)) root.style.setProperty(`--${key}`, String(glass[key] / 100))
    else root.style.removeProperty(`--${key}`)
  }
  set('quotes', glass.quotes ? '' : null)
  if (on && glass.wall === 'scene' && sceneUrl) root.style.setProperty('--glass-scene', `url("${sceneUrl}")`)
  else root.style.removeProperty('--glass-scene')
}

/** A 主题's 界面 (plans/42) on the page: its CSS in a <style> of its own, what it dresses in the root's data-t (theme-pack.css). → whether it brings a picture. */
function applyTheme(look) {
  const root = document.documentElement
  const ui = look.style === 'theme' ? look.theme.ui : null
  const wall = Boolean(ui && (ui.wall.light || ui.wall.dark))
  const pictured = wall || Boolean(look.backdrop)
  const css = ui ? themeCss(ui, { urlOf: themePicture, opacity: wall ? ui.wall.opacity / 100 : look.backdrop ? look.backdropOpacity : 0 }) : ''
  const marks = ui ? uiMarks(ui, pictured) : ''
  styleTag('theme-css', css)
  if (ui) root.dataset.t = marks
  else delete root.dataset.t
  remember(THEME_KEY, ui ? JSON.stringify({ css, marks, wall }) : 'null')
  return wall
}

/** Puts an appearance on the page and remembers it for the next start. */
export function applyAppearance(value) {
  const look = cleanAppearance(value)
  const root = document.documentElement
  previewPalette(null)
  const css = paletteCss(look.custom)
  styleTag('custom-palette', css)
  remember(PALETTE_KEY, css)
  if (look.style === APPEARANCE_DEFAULTS.style) delete root.dataset.style
  else root.dataset.style = look.style
  const wanted = wantsGlassScene()
  wearing = look
  applyGlass(look)
  const wall = applyTheme(look)
  if (wantsGlassScene() !== wanted) window.dispatchEvent(new Event('glasswall'))
  followStyle()
  // 琉璃 shows the picture only as one of its walls (自己的图片).
  if (look.backdrop && !wall && (look.style !== 'glass' || cleanGlass(look.glass).wall === 'image')) {
    root.dataset.backdrop = ''
    root.style.setProperty('--backdrop-image', `url("/api/appearance/${look.backdrop}")`)
    root.style.setProperty('--backdrop-opacity', String(look.backdropOpacity))
  } else {
    delete root.dataset.backdrop
    root.style.removeProperty('--backdrop-image')
    root.style.removeProperty('--backdrop-opacity')
  }
  remember(CACHE_KEY, JSON.stringify(look))
  syncThemeColor()
}

// 卡片动效 on this device: off is kept, and marked on the page for the styles and the bar's code to read.
const MOTION_KEY = 'cardMotion'
export function cardMotion() {
  try {
    return localStorage.getItem(MOTION_KEY) !== 'off'
  } catch {
    return true
  }
}
export function setCardMotion(on) {
  try {
    if (on) localStorage.removeItem(MOTION_KEY)
    else localStorage.setItem(MOTION_KEY, 'off')
  } catch {
    // A private window: it lasts as long as the page.
  }
  if (on) delete document.documentElement.dataset.cardMotion
  else document.documentElement.dataset.cardMotion = 'off'
  // What is on the page was drawn the other way: whoever drew it draws it again.
  window.dispatchEvent(new Event('cardmotion'))
}
if (!cardMotion()) document.documentElement.dataset.cardMotion = 'off'

/** The story's font and size on this device, as index.html put them on the page at start. */
export function currentReading() {
  try {
    return cleanReading(JSON.parse(localStorage.getItem(READING_KEY)))
  } catch {
    return { ...READING_DEFAULTS }
  }
}

/** Puts the story's font and size on the page and remembers them on this device. */
export function applyReading(value) {
  const reading = cleanReading(value)
  const root = document.documentElement
  const family = storyFontOf(reading)
  if (family) root.style.setProperty('--story-font', family)
  else root.style.removeProperty('--story-font')
  if (reading.scale === READING_DEFAULTS.scale) root.style.removeProperty('--story-scale')
  else root.style.setProperty('--story-scale', String(reading.scale))
  if (reading.leading === READING_DEFAULTS.leading) root.style.removeProperty('--story-leading')
  else root.style.setProperty('--story-leading', String(reading.leading))
  if (reading.width === READING_DEFAULTS.width) root.style.removeProperty('--read')
  else root.style.setProperty('--read', `${reading.width}px`)
  remember(READING_KEY, JSON.stringify(reading))
  fitInterface(reading.ui)
  return reading
}

// A phone that says it has a mouse (finger.js) is sized as the others are; index.html reads it the same way.
const touchScreen = namedPhone ? { matches: true } : matchMedia('(hover: none)')
const DEVICE_VIEWPORT = 'width=device-width, initial-scale=1, viewport-fit=cover'
// The Mac app zooms its own view (launcher/mac/main.swift).
const nativeZoom = () => (window.cicatavernNative?.pageZoom ? window.webkit?.messageHandlers?.pageZoom : null)
// A page zoomed with CSS measures in screen pixels only where zoom has its standard meaning; that comes with this property.
const cssZoom = 'currentCSSZoom' in Element.prototype
const canSizeInterface = () => touchScreen.matches || Boolean(nativeZoom()) || cssZoom

/** How much 界面大小 zooms the page with CSS: a screen position (a rect, a pointer) divided by it is a length on the page. */
export const pageZoom = () => document.documentElement.currentCSSZoom ?? 1

/** A media query as the page's own CSS has it now, for matchMedia. */
export const zoomedQuery = query => query.replace(/(\d+)px/g, (_, px) => `${px * pageZoom()}px`)

let zoomedTo = 1
const plainQueries = new WeakMap()
/** The stylesheet's widths are the page's, and media queries measure the screen: each moves with the zoom. */
function zoomQueries(rules, zoom) {
  for (const rule of rules) {
    if (rule instanceof CSSMediaRule) {
      if (!plainQueries.has(rule)) plainQueries.set(rule, rule.media.mediaText)
      rule.media.mediaText = plainQueries.get(rule).replace(/(\d+(?:\.\d+)?)px/g, (_, px) => `${px * zoom}px`)
    }
    if (rule.cssRules) zoomQueries(rule.cssRules, zoom)
  }
}

/** A stylesheet's rules, or none for one the page may not read: another site's (the web font's) throws on cssRules. */
function rulesOf(sheet) {
  try {
    return sheet.cssRules ?? []
  } catch {
    return []
  }
}

/**
 * 界面大小. On a touch screen: the page laid out for a narrower screen and shown larger, as a browser's own zoom does, so
 * everything grows together and the layout still fits; again when the screen changes (turned, folded). In the Mac app: its
 * view's zoom. In a computer's browser, which keeps its zoom to itself: CSS zoom, with what that leaves out seen to here,
 * in style.css (--page-zoom) and where a screen position becomes a length (pageZoom).
 */
function fitInterface(ui) {
  const root = document.documentElement
  if (touchScreen.matches) {
    const tag = document.querySelector('meta[name="viewport"]')
    const view = window.visualViewport
    if (!tag || !view) return
    const content = ui === 1 ? DEVICE_VIEWPORT : `width=${Math.round((view.width * view.scale) / ui)}, initial-scale=${ui}, viewport-fit=cover`
    if (tag.content !== content) tag.content = content
  } else if (nativeZoom()) nativeZoom().postMessage(ui)
  else if (cssZoom && ui !== zoomedTo) {
    zoomedTo = ui
    root.style.zoom = ui === 1 ? '' : String(ui)
    if (ui === 1) root.style.removeProperty('--page-zoom')
    else root.style.setProperty('--page-zoom', String(ui))
    for (const sheet of document.styleSheets) zoomQueries(rulesOf(sheet), ui)
  }
}

let probe = null
/** Whether this device has a font: a sample measures differently with it than with a generic family alone. */
function hasFont(name) {
  probe = probe ?? (document.createElement('canvas').getContext('2d'))
  const sample = 'mmmmmmmmmmlli 0123456789 AaBbQqWw'
  return ['monospace', 'serif', 'sans-serif'].some(base => {
    probe.font = `40px ${base}`
    const plain = probe.measureText(sample).width
    probe.font = `40px "${name}", ${base}`
    return probe.measureText(sample).width !== plain
  })
}

/** The fonts a stack in style.css (--font-kai…) names before Song's, which it falls back to. */
function namesIn(property) {
  const style = getComputedStyle(document.documentElement)
  const names = value => value.split(',').map(name => name.trim().replace(/^["']|["']$/g, '')).filter(Boolean)
  const song = new Set(names(style.getPropertyValue('--serif')))
  return names(style.getPropertyValue(property)).filter(name => !song.has(name) && !/^(sans-)?serif$/.test(name))
}

/** Song is always there (or the page's own), and Hei ends in the device's sans-serif; Kai and FangSong may not be. */
const fontHere = font => font === 'song' || font === 'hei' || font === 'custom' || namesIn(`--font-${font}`).some(hasFont)

/** A picture file → a JPEG data URL no larger than MAX_SIDE on its long side. */
export async function shrink(file, rect = null) {
  // `rect`: the part the player framed (crop.js); none: the whole picture.
  const bitmap = await (rect ? createImageBitmap(file, rect.x, rect.y, rect.w, rect.h) : createImageBitmap(file)).catch(() => {
    throw new Error(t`读不出这张图片，换一张 PNG、JPG 或 WebP 试试`)
  })
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) })
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.toDataURL('image/jpeg', 0.88)
}

/**
 * @param getSettings / setSettings - the page's copy of the settings.
 * @param onReading - after the story's font or size changed (the input box fits its text again).
 * @param openTalk - talk-dialog.js: 对话修改 on the look.
 */
export function initTheme({ api, el, toast, guard, getSettings, setSettings, onReading, openTalk, saveFile = () => {}, openWorkshop = null, publish = null, copyText = async () => {} }) {
  const button = document.getElementById('toggle-theme')
  const look = () => cleanAppearance(getSettings()?.appearance)
  let dialog = null
  let tuning = false // 细调颜色 is open

  /** What this device knows of the new theme; worn once, that is kept. */
  function news(style = look().style) {
    let saved = null
    try {
      saved = JSON.parse(localStorage.getItem(NEWS_KEY))
    } catch {
      // Nothing kept, or nothing readable.
    }
    const now = themeNews(saved, style)
    if (now.kept.worn && saved?.worn !== true) remember(NEWS_KEY, JSON.stringify(now.kept))
    return now
  }

  function renderButton() {
    const mode = currentMode()
    button.textContent = t`主题：${MODE_LABEL[mode]}`
    // Not before the settings say what is worn.
    const dot = Boolean(getSettings()) && news().dot
    button.classList.toggle('new-theme', dot)
    if (dot) button.setAttribute('aria-label', t`主题：${MODE_LABEL[mode]}，有新主题`)
    else button.removeAttribute('aria-label')
    button.title = t`主题：${styleName(look())} · ${MODE_LABEL[mode]}（明暗、配色、字体字号、背景图）`
  }

  function setReading(patch) {
    applyReading({ ...currentReading(), ...patch })
    onReading?.()
  }

  /** 字体: each choice written in its own font, one this device lacks dimmed; 本机字体 takes a name. */
  function fontRow(reading) {
    const sampleOf = font => {
      const family = font === 'custom' ? storyFontOf({ font, custom: reading.custom }) : storyFontOf({ font })
      return el('span', { class: 'theme-font-sample', style: family ? `font-family:${family}` : '', text: font === 'custom' && !reading.custom ? '…' : t`永` })
    }
    const choices = el('div', { class: 'theme-styles' }, STORY_FONTS.map(font => {
      const here = fontHere(font)
      const b = el('button', { type: 'button', class: `theme-style theme-font${here ? '' : ' missing'}`, 'aria-pressed': String(font === reading.font), title: here ? '' : t`这台设备没有${FONT_LABEL[font]}，会用宋体显示` }, [
        sampleOf(font),
        el('span', { text: FONT_LABEL[font] }),
      ])
      b.addEventListener('click', () => {
        setReading({ font })
        render()
        if (font === 'custom') dialog.querySelector('.theme-font-name')?.focus()
      })
      return b
    }))
    const parts = [choices]
    if (reading.font === 'custom') {
      const name = el('input', { type: 'text', class: 'theme-font-name', value: reading.custom, maxlength: '60', placeholder: t`字体的名字，比如 霞鹜文楷`, spellcheck: 'false', autocomplete: 'off', 'aria-label': t`本机字体的名字` })
      const note = el('p', { class: 'hint' })
      const tell = () => {
        const typed = cleanFontName(name.value)
        note.textContent = !typed
          ? t`填这台设备上装的字体，名字要和系统里显示的一致。`
          : hasFont(typed) ? t`找到了「${typed}」，正文已经换上。` : t`这台设备上找不到「${typed}」，正文用宋体显示。`
      }
      // Each letter shows at once; the chip above shows the font too.
      name.addEventListener('input', () => {
        setReading({ custom: name.value })
        reading = currentReading()
        choices.lastElementChild.firstElementChild.replaceWith(sampleOf('custom'))
        tell()
      })
      tell()
      parts.push(name, note)
    } else if (!fontHere(reading.font)) {
      parts.push(el('p', { class: 'hint', text: t`这台设备没有${FONT_LABEL[reading.font]}，正文用宋体显示。手机上一般只有宋体和黑体。` }))
    }
    return el('div', { class: 'theme-row top' }, [el('span', { class: 'theme-label', text: t`字体` }), el('div', { class: 'theme-reading' }, parts)])
  }

  /** 字号: a slider from small to large, with a line of story in the chosen font and size. */
  function sizeRow(reading) {
    const percent = value => `${Math.round(value * 100)}%`
    const size = el('input', { type: 'range', min: String(STORY_SCALE.min * 100), max: String(STORY_SCALE.max * 100), step: String(STORY_SCALE.step * 100), value: String(Math.round(reading.scale * 100)), 'aria-label': t`字号` })
    const shown = el('span', { class: 'theme-opacity-value', text: percent(reading.scale) })
    const usual = el('button', { type: 'button', class: 'btn small ghost', text: t`默认大小`, disabled: reading.scale === READING_DEFAULTS.scale })
    size.addEventListener('input', () => {
      setReading({ scale: size.value / 100 })
      shown.textContent = percent(size.value / 100)
      usual.disabled = currentReading().scale === READING_DEFAULTS.scale
    })
    usual.addEventListener('click', () => {
      setReading({ scale: READING_DEFAULTS.scale })
      render()
    })
    return el('div', { class: 'theme-row top' }, [
      el('span', { class: 'theme-label', text: t`字号` }),
      el('div', { class: 'theme-reading' }, [
        el('label', { class: 'theme-opacity' }, [el('span', { class: 'theme-size-a', 'aria-hidden': 'true', text: 'A' }), size, el('span', { class: 'theme-size-a big', 'aria-hidden': 'true', text: 'A' }), shown]),
        el('p', { class: 'theme-reading-sample', text: t`雨下得正紧，她把伞往你这边偏了偏：「今晚怕是回不去了。」` }),
        el('div', { class: 'row between' }, [el('p', { class: 'hint', text: t`字体、字号和行距只改故事正文：回复、你的输入和视觉小说的文本框。只记在这台设备上，电脑和手机可以各用各的。` }), usual]),
      ]),
    ])
  }

  /** 行距: a slider from tight to loose; the sample above shows it too. */
  function leadingRow(reading) {
    const percent = value => `${Math.round(value * 100)}%`
    const leading = el('input', { type: 'range', min: String(STORY_LEADING.min * 100), max: String(STORY_LEADING.max * 100), step: String(STORY_LEADING.step * 100), value: String(Math.round(reading.leading * 100)), 'aria-label': t`行距` })
    const shown = el('span', { class: 'theme-opacity-value', text: percent(reading.leading) })
    const usual = el('button', { type: 'button', class: 'btn small ghost', text: t`默认行距`, disabled: reading.leading === READING_DEFAULTS.leading })
    leading.addEventListener('input', () => {
      setReading({ leading: leading.value / 100 })
      shown.textContent = percent(leading.value / 100)
      usual.disabled = currentReading().leading === READING_DEFAULTS.leading
    })
    usual.addEventListener('click', () => {
      setReading({ leading: READING_DEFAULTS.leading })
      render()
    })
    return el('div', { class: 'theme-row' }, [
      el('span', { class: 'theme-label', text: t`行距` }),
      el('div', { class: 'theme-reading' }, [
        el('div', { class: 'row between' }, [
          el('label', { class: 'theme-opacity' }, [el('span', { class: 'theme-leading-mark', 'aria-hidden': 'true', text: t`紧` }), leading, el('span', { class: 'theme-leading-mark', 'aria-hidden': 'true', text: t`松` }), shown]),
          usual,
        ]),
      ]),
    ])
  }

  /** 出字效果: how a reply being written comes onto the page; a choice plays the sample in its way. */
  let playing = null // the sample being played
  function revealRow(reading) {
    const box = el('div', { class: 'msg-body theme-reveal-sample', 'aria-hidden': 'true' })
    const play = mode => {
      playing?.stop()
      box.replaceChildren()
      const quote = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/(“[^”]*”?)/g, '<span class="q">$1</span>')
      const reveal = createReveal({ target: () => (box.isConnected ? box : null), html: text => `<p>${quote(text)}</p>`, source: text => text, scroller: box, following: () => false, mode })
      playing = reveal
      let at = 0
      const send = () => {
        if (playing !== reveal || !box.isConnected) return
        at = Math.min(REVEAL_SAMPLE.length, at + 9 + Math.floor(Math.random() * 10))
        reveal.push(REVEAL_SAMPLE.slice(0, at))
        if (at < REVEAL_SAMPLE.length) setTimeout(send, 260 + Math.random() * 260)
        else reveal.finish()
      }
      setTimeout(send, 150)
    }
    const choices = el('div', { class: 'theme-styles theme-reveals' }, REVEAL_MODES.map(mode => {
      const b = el('button', { type: 'button', class: 'theme-style', 'aria-pressed': String(mode === reading.reveal), title: REVEAL_HINT[mode], text: REVEAL_LABEL[mode] })
      b.addEventListener('click', () => {
        setReading({ reveal: mode })
        for (const other of choices.children) other.setAttribute('aria-pressed', String(other === b))
        hint.textContent = REVEAL_HINT[mode]
        play(mode)
      })
      return b
    }))
    const hint = el('p', { class: 'hint', text: REVEAL_HINT[reading.reveal] })
    const again = el('button', { type: 'button', class: 'btn small ghost', text: t`再看一遍` })
    again.addEventListener('click', () => play(currentReading().reveal))
    // Shown as it stands when the dialog opens, played on a choice.
    box.innerHTML = `<p>${REVEAL_SAMPLE.replace(/(“[^”]*”)/g, '<span class="q">$1</span>')}</p>`
    return el('div', { class: 'theme-row top' }, [
      el('span', { class: 'theme-label', text: t`出字效果` }),
      el('div', { class: 'theme-reading' }, [choices, box, el('div', { class: 'row between' }, [hint, again])]),
    ])
  }

  /** The widest the column goes here: what the stage has inside its padding (style.css .read-edge). */
  const widestColumn = () => {
    const padding = parseFloat(getComputedStyle(document.getElementById('read-left')).getPropertyValue('--gutter')) || 0
    return Math.max(READ_WIDTH.min, Math.min(READ_WIDTH.max, document.querySelector('.reader').getBoundingClientRect().width / pageZoom() - padding))
  }
  // Even: the column stays centred on a whole pixel.
  const fitColumn = (width, widest = widestColumn()) => Math.round(Math.min(widest, Math.max(READ_WIDTH.min, width)) / 2) * 2

  /** 卡片动效: what drifts over a card's status bar and cover, and how they come in. Off on this device for a slow phone or a tired eye. */
  function motionRow() {
    const box = el('input', { type: 'checkbox', 'aria-label': t`卡片动效` })
    box.checked = cardMotion()
    box.addEventListener('change', () => {
      setCardMotion(box.checked)
      onReading?.()
    })
    return el('div', { class: 'theme-row top' }, [
      el('span', { class: 'theme-label', text: t`卡片动效` }),
      el('div', { class: 'theme-reading' }, [
        el('label', { class: 'front-check' }, [box, el('span', { text: t`显示` })]),
        el('p', { class: 'hint', text: t`角色卡的状态栏和开场页上飘动的雨、雪、花瓣，立绘和文字出现时的动画，数值条的涨落。手机发热、耗电快或者觉得晃眼时关掉；所有卡都不动，卡本身不变。只记在这台设备上。` }),
      ]),
    ])
  }

  /** 技能特写: a skill with a picture of its own cuts to it full screen in a fight; this device can do without. */
  function cutInRow() {
    const box = el('input', { type: 'checkbox', 'aria-label': t`技能特写` })
    box.checked = currentLook().cutIns !== false
    box.addEventListener('change', () => setLook({ cutIns: box.checked }))
    return el('div', { class: 'theme-row top' }, [
      el('span', { class: 'theme-label', text: t`技能特写` }),
      el('div', { class: 'theme-reading' }, [
        el('label', { class: 'front-check' }, [box, el('span', { text: t`显示` })]),
        el('p', { class: 'hint', text: t`战斗里放有配图的技能时，切到一张全屏特写再回到战场。技能图在卡的「游戏规则」里配。只记在这台设备上。` }),
      ]),
    ])
  }

  /** 缠斗的 QTE (plans/29): played as it comes, with more time, or rolled for (for one who would rather not, or cannot). */
  function qteRow() {
    const pick = el('select', { 'aria-label': t`缠斗 QTE` }, [['', t`正常`], ['slow', t`放慢`], ['auto', t`自动判定`]].map(([value, text]) => el('option', { value, text, selected: (currentLook().qte ?? '') === value })))
    pick.addEventListener('change', () => setLook({ qte: pick.value || undefined }))
    return el('div', { class: 'theme-row top' }, [
      el('span', { class: 'theme-label', text: t`缠斗 QTE` }),
      el('div', { class: 'theme-reading' }, [
        pick,
        el('p', { class: 'hint', text: t`战斗里被擒技缠住（或擒住对方）时的限时操作。放慢：时间多一半，判定更宽。自动判定：不用操作，按成功率掷骰。只记在这台设备上。` }),
      ]),
    ])
  }

  /** 说话人名字: in the 视觉小说格式 the model says who speaks each line. The visual novel shows it anyway; the plain chat only if asked. */
  function speakersRow() {
    const box = el('input', { type: 'checkbox', 'aria-label': t`说话人名字` })
    box.checked = currentLook().speakers === true
    box.addEventListener('change', () => setLook({ speakers: box.checked }))
    return el('div', { class: 'theme-row top' }, [
      el('span', { class: 'theme-label', text: t`说话人名字` }),
      el('div', { class: 'theme-reading' }, [
        el('label', { class: 'front-check' }, [box, el('span', { text: t`普通对话里也显示` })]),
        el('p', { class: 'hint', text: t`视觉小说模式写的回复，每句对白前标着谁在说。关着时普通对话里不显示，视觉小说不受影响。只记在这台设备上。` }),
      ]),
    ])
  }

  /** 正文宽度: the same as dragging the column's edges, for a phone-sized hand or a keyboard; not on a phone, where the column is the screen. */
  function widthRow(reading) {
    if (matchMedia(zoomedQuery('(max-width: 560px)')).matches) return null
    const shown = el('span', { class: 'theme-opacity-value', text: `${reading.width || READ_WIDTH.usual}` })
    const width = el('input', { type: 'range', min: String(READ_WIDTH.min), max: String(widestColumn()), step: String(READ_WIDTH.step), value: String(reading.width || READ_WIDTH.usual), 'aria-label': t`正文宽度` })
    const usual = el('button', { type: 'button', class: 'btn small ghost', text: t`默认宽度`, disabled: !reading.width })
    width.addEventListener('input', () => {
      setReading({ width: Number(width.value) })
      shown.textContent = width.value
      usual.disabled = false
    })
    usual.addEventListener('click', () => {
      setReading({ width: READING_DEFAULTS.width })
      render()
    })
    return el('div', { class: 'theme-row top' }, [
      el('span', { class: 'theme-label', text: t`正文宽度` }),
      el('div', { class: 'theme-reading' }, [
        el('label', { class: 'theme-opacity' }, [width, shown]),
        el('div', { class: 'row between' }, [el('p', { class: 'hint', text: t`普通对话的正文和输入框有多宽，也可以直接拖正文两边的竖条。窗口放不下时按窗口宽度。只记在这台设备上。` }), usual]),
      ]),
    ])
  }

  /**
   * The column's two edges. The column stays centred, so an edge moved one way takes the other with it and stays under the
   * finger; the place being read stays where it is while the lines above it change. Saved when let go.
   * A mouse moves the column as it goes, once a frame. A finger moves the edges only and the story follows when let go:
   * every width lays out the whole story again, which a phone cannot do as fast as a finger moves.
   */
  function bindReadEdges() {
    const root = document.documentElement
    const box = document.getElementById('transcript')
    const edges = { left: document.getElementById('read-left'), right: document.getElementById('read-right') }
    const columnNow = () => (edges.right.getBoundingClientRect().left - edges.left.getBoundingClientRect().left) / pageZoom() - 24
    /** Where the stage leaves next to nothing to choose from, the edges keep out of the way; again as it changes (a pane folded, the window turned). */
    const say = () => {
      const widest = Math.round(widestColumn())
      const room = widest - READ_WIDTH.min >= 64
      for (const edge of Object.values(edges)) edge.hidden = !room
      if (!room) return
      const now = Math.round(columnNow())
      for (const edge of Object.values(edges)) for (const [name, value] of [['aria-valuemin', READ_WIDTH.min], ['aria-valuemax', widest], ['aria-valuenow', now]]) edge.setAttribute(name, String(value))
    }
    /** How far through the first message in view the top of the view is; the function puts it back there. */
    const holdPlace = () => {
      const top = box.getBoundingClientRect().top
      const message = [...box.querySelectorAll('.msg')].find(node => node.getBoundingClientRect().bottom > top)
      if (!message) return () => {}
      const before = message.getBoundingClientRect()
      const through = (top - before.top) / (before.height || 1)
      return () => {
        const now = message.getBoundingClientRect()
        box.scrollTop += now.top + through * now.height - top
      }
    }
    for (const [side, edge] of Object.entries(edges)) {
      const outward = side === 'right' ? 1 : -1
      edge.addEventListener('pointerdown', event => {
        if (event.button) return
        event.preventDefault()
        edge.setPointerCapture(event.pointerId)
        edge.classList.add('dragging')
        const from = columnNow()
        const startX = event.clientX
        const zoom = pageZoom()
        const widest = widestColumn()
        const live = event.pointerType === 'mouse'
        const putBack = holdPlace()
        let width = 0
        let frame = 0
        const show = () => {
          frame = 0
          if (live) {
            root.style.setProperty('--read', `${width}px`)
            putBack()
          } else for (const each of Object.values(edges)) each.style.setProperty('--read', `${width}px`)
        }
        const move = moved => {
          width = fitColumn(from + (2 * outward * (moved.clientX - startX)) / zoom, widest)
          frame = frame || (requestAnimationFrame(show))
        }
        const end = () => {
          cancelAnimationFrame(frame)
          edge.removeEventListener('pointermove', move)
          edge.removeEventListener('pointerup', end)
          edge.removeEventListener('pointercancel', end)
          edge.classList.remove('dragging')
          for (const each of Object.values(edges)) each.style.removeProperty('--read')
          // A press that did not move leaves the column as it was.
          if (width) {
            setReading({ width })
            putBack()
          }
          say()
        }
        edge.addEventListener('pointermove', move)
        edge.addEventListener('pointerup', end)
        edge.addEventListener('pointercancel', end)
      })
      edge.addEventListener('keydown', event => {
        const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
        if (!step) return
        event.preventDefault()
        const putBack = holdPlace()
        setReading({ width: fitColumn(columnNow() + step * outward * 32) })
        putBack()
        say()
      })
      edge.addEventListener('dblclick', () => {
        const putBack = holdPlace()
        setReading({ width: READING_DEFAULTS.width })
        putBack()
        say()
      })
    }
    new ResizeObserver(say).observe(document.querySelector('.reader'))
  }

  /** 界面大小: applied when the slider is let go, or it would run away from under the finger. */
  function interfaceRow(reading) {
    if (!canSizeInterface()) return null
    const percent = value => `${Math.round(value * 100)}%`
    const size = el('input', { type: 'range', min: String(UI_SCALE.min * 100), max: String(UI_SCALE.max * 100), step: String(UI_SCALE.step * 100), value: String(Math.round(reading.ui * 100)), 'aria-label': t`界面大小` })
    const shown = el('span', { class: 'theme-opacity-value', text: percent(reading.ui) })
    const usual = el('button', { type: 'button', class: 'btn small ghost', text: t`默认大小`, disabled: reading.ui === READING_DEFAULTS.ui })
    size.addEventListener('input', () => { shown.textContent = percent(size.value / 100) })
    size.addEventListener('change', () => {
      setReading({ ui: size.value / 100 })
      usual.disabled = currentReading().ui === READING_DEFAULTS.ui
    })
    usual.addEventListener('click', () => {
      setReading({ ui: READING_DEFAULTS.ui })
      render()
    })
    return el('div', { class: 'theme-row top' }, [
      el('span', { class: 'theme-label', text: t`界面大小` }),
      el('div', { class: 'theme-reading' }, [
        el('label', { class: 'theme-opacity' }, [el('span', { class: 'theme-size-a', 'aria-hidden': 'true', text: 'A' }), size, el('span', { class: 'theme-size-a big', 'aria-hidden': 'true', text: 'A' }), shown]),
        el('div', { class: 'row between' }, [el('p', { class: 'hint', text: t`菜单、按钮、设置窗口和正文一起放大缩小，松手时生效。只记在这台设备上。` }), usual]),
      ]),
    ])
  }

  function setMode(mode) {
    if (mode === 'auto') delete document.documentElement.dataset.theme
    else document.documentElement.dataset.theme = mode
    remember('theme', mode)
    syncThemeColor()
    renderButton()
  }

  // ─── 自定义配色 ─────────────────────────────────────────────────────────
  /** 细调颜色: opening it makes the colours on screen the custom style, to change from there. */
  async function toggleTuning() {
    // A theme's colours are changed where the rest of it is.
    if (look().style === 'theme') return openMaker(look().theme.id)
    tuning = !tuning
    if (tuning && look().style !== 'custom') {
      const custom = cleanCustom({ light: readPalette('light'), dark: readPalette('dark') })
      if (custom) await save({ style: 'custom', custom })
    }
    render()
  }

  /** Where a palette is hard to read, said in words. */
  const issueText = issue => t`${KEY_LABEL[issue.key]}在${KEY_LABEL[issue.on]}上对比度 ${issue.ratio}，要 ${issue.need} 以上才好认`

  /** The twelve colours of the mode the page shows, each with a picker; a change shows at once and saves when let go. */
  function tuner(current) {
    const mode = showsDark() ? 'dark' : 'light'
    const live = { ...current.custom[mode] }
    const issues = el('ul', { class: 'theme-issues' })
    const tell = () => issues.replaceChildren(...paletteIssues(live).map(issue => el('li', { text: issueText(issue) })))
    const pickers = PALETTE_KEYS.map(key => {
      const input = el('input', { type: 'color', value: live[key], 'aria-label': KEY_LABEL[key] })
      input.addEventListener('input', () => {
        live[key] = input.value
        styleTag('custom-palette', paletteCss({ ...current.custom, [mode]: live }))
        tell()
      })
      input.addEventListener('change', guard(() => save({ custom: { ...look().custom, [mode]: { ...live } } })))
      return el('label', { class: 'theme-tune' }, [input, el('span', { text: KEY_LABEL[key] })])
    })
    tell()
    return el('div', { class: 'theme-tuner' }, [
      el('p', { class: 'hint', text: mode === 'dark' ? t`调的是深色的一套；把上面的明暗换成浅色，就调浅色的一套。` : t`调的是浅色的一套；把上面的明暗换成深色，就调深色的一套。` }),
      el('div', { class: 'theme-tunes' }, pickers),
      issues,
    ])
  }

  // ─── 对话修改 (talk-dialog.js) ─────────────────────────────────────────
  function swatchRow(label, palette) {
    return el('div', { class: 'talk-swatches' }, [
      el('span', { text: label }),
      ...PALETTE_KEYS.map(key => el('i', { style: `background:${palette[key]}`, title: `${KEY_LABEL[key]} ${palette[key]}` })),
    ])
  }

  /** A few lines in the palette: page, a card on it, story text, a line of dialogue, a button. */
  function sample(p) {
    return el('div', { class: 'talk-mock', style: `background:${p.bg};border-color:${p.line}` }, [
      el('div', { class: 'talk-mock-card', style: `background:${p.surface};border-color:${p['line-soft']}` }, [
        el('p', { style: `color:${p.ink}`, text: t`雨下得正紧，她把伞往你这边偏了偏：` }),
        el('p', { style: `color:${p.lamp}`, text: t`「今晚怕是回不去了。」` }),
        el('p', { style: `color:${p.muted}`, text: t`次要文字 · 三分钟前` }),
        el('span', { class: 'talk-mock-btn', style: `background:${p.accent};color:${p['accent-ink']}`, text: t`发送` }),
      ]),
    ])
  }

  function paletteBody(change) {
    const key = `${change.mode}:${change.after.bg}:${change.after.accent}`
    const preview = el('button', { type: 'button', class: 'btn small ghost talk-preview', 'data-key': key, text: previewing?.key === key ? t`停止预览` : t`在界面上预览` })
    preview.addEventListener('click', () => {
      // One preview at a time: this one goes off, or takes the place of another.
      previewPalette(previewing?.key === key ? null : { ...change.base, [change.mode]: change.after }, key)
      for (const button of document.querySelectorAll('.talk-preview')) button.textContent = previewing?.key === button.dataset.key ? t`停止预览` : t`在界面上预览`
    })
    return [
      change.before ? swatchRow(t`原来`, change.before) : null,
      swatchRow(t`改成`, change.after),
      sample(change.after),
      change.issues.length ? el('ul', { class: 'theme-issues' }, change.issues.map(issue => el('li', { text: issueText(issue) }))) : null,
      el('div', { class: 'row' }, [preview, el('span', { class: 'hint', text: change.mode === 'dark' ? t`预览深色要把明暗切到深色` : t`预览浅色要把明暗切到浅色` })]),
    ]
  }

  function talkAbout() {
    openTalk?.({
      url: '/api/talk/theme/appearance',
      title: t`对话修改主题`,
      name: '',
      intro: () => t`说说想要什么样的界面：一种心情、一个地方、一部作品的感觉，或者只改一处（比如「强调色换成红的」）。向导配好浅色和深色两套，标出不好认的地方，可以先在界面上预览，勾上的才会换上。想要背景图也可以说，会用现在的画图方式画一张。`,
      ideas: () => [t`水墨风，淡一点`, t`赛博朋克的夜晚`, t`秋天的旧书店，再画一张背景图`],
      placeholder: () => t`说说想要什么样的界面，比如：雨夜的茶馆`,
      busy: job => (job.chars ? t`正在配色，已经写了 ${job.chars.toLocaleString()} 字…` : t`正在想配色…`),
      changeTitle: change => (change.kind === 'backdrop' ? t`背景图` : change.mode === 'dark' ? t`深色的一套` : t`浅色的一套`),
      changeWhere: change => {
        if (change.kind === 'backdrop') return [t`要画一会儿`, 'key', t`采用时用现在的画图方式画`]
        return change.issues.length ? [t`${change.issues.length} 处不好认`, 'off', ''] : [t`都好认`, 'on', '']
      },
      changeNotes: () => [],
      changeBody: change => (change.kind === 'backdrop'
        ? [el('p', { class: 'ce-change-note', text: t`采用时用现在的画图方式画一张横图，铺在界面后面，要等一会儿。` }), el('pre', { class: 'talk-prompt', text: change.prompt })]
        : paletteBody(change)),
      context: () => ({ palette: { light: readPalette('light'), dark: readPalette('dark') } }),
      targetLabel: () => '',
      onApplied: result => themed(result, t`已换上新的样子`),
      onUndone: result => themed(result, t`已改回原来的样子`),
      onClose: () => previewPalette(null),
    })
  }

  /** What the talk took in or undid: the page wears it, the window shows it. */
  function themed(result, said) {
    setSettings(result.settings)
    applyAppearance(result.settings.appearance)
    renderButton()
    if (dialog?.parentElement.open) render()
    toast(said)
  }

  /** Saves part of the appearance; the page shows it before the answer comes. */
  async function save(patch) {
    applyAppearance({ ...look(), ...patch })
    const saved = await api('/api/settings', { method: 'PUT', body: { appearance: { ...look(), ...patch } } })
    setSettings(saved)
    applyAppearance(saved.appearance)
    renderButton()
  }

  // ─── 我的主题 (plans/42) ─────────────────────────────────────────────────
  /** The window a theme is made or changed in (web/theme-maker.js, loaded when it is opened). */
  async function openMaker(id = '', { agent = false } = {}) {
    const { openThemeMaker } = await import('/theme-maker.js')
    const { now, all } = palettesOfStyles(look())
    await openThemeMaker({
      api, el, toast, guard, copyText, id, agent, palettes: now, styles: all, keyNames: KEY_LABEL, look: currentLook(),
      onSaved: async saved => {
        await refreshThemes()
        if (dialog?.parentElement.open) render()
        toast(t`存好了「${saved.name}」`)
      },
    })
  }

  /** After a theme changed or went (here, in 工坊, on another device): what wears it goes along. → the list */
  async function refreshThemes() {
    const [list, settings] = await Promise.all([api('/api/themes'), api('/api/settings')])
    setSettings(settings)
    applyAppearance(settings.appearance)
    renderButton()
    const worn = currentVnTheme()
    if (worn) {
      const now = list.find(one => one.id === worn.id)
      if (!now?.vn) setVnTheme(null)
      else if (now.stamp !== worn.stamp) setVnTheme(now)
    }
    return list
  }

  /** The themes here: each put on (both parts, or one), changed, written to a file, handed to 工坊. Filled once read. */
  function myThemes() {
    const box = el('div', { class: 'theme-palettes' }, [hintLine(t`正在读…`)])
    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true })
    file.addEventListener('change', guard(async () => {
      const [picked] = file.files
      file.value = ''
      if (!picked) return
      let json
      try {
        json = JSON.parse(await picked.text())
      } catch {
        return toast(t`这个文件读不懂`)
      }
      const saved = await api('/api/themes', { method: 'POST', body: { json } })
      toast(t`读进来了「${saved.name}」`)
      render()
    }))
    const small = (text, onclick, cls = ' ghost') => el('button', { type: 'button', class: `btn small${cls}`, text, onclick })
    const at = one => `/api/themes/${encodeURIComponent(one.id)}`
    const row = one => {
      const worn = { ui: look().style === 'theme' && look().theme.id === one.id, vn: currentVnTheme()?.id === one.id }
      const has = { ui: Boolean(one.ui), vn: Boolean(one.vn) }
      const wear = (ui, vn) => guard(async () => {
        if (ui) {
          const saved = await api(`${at(one)}/use`, { method: 'POST', body: {} })
          setSettings(saved)
          applyAppearance(saved.appearance)
          renderButton()
        }
        if (vn) setVnTheme(one)
        render()
        toast(t`换上了「${one.name}」`)
      })
      const off = guard(async () => {
        if (worn.vn) setVnTheme(null)
        if (worn.ui) await save({ style: APPEARANCE_DEFAULTS.style })
        render()
      })
      const swatch = themeSwatch(one)
      const half = ([page, , accent]) => el('span', { style: `background:${page}` }, [el('i', { style: `background:${accent}` })])
      const parts = has.ui && has.vn ? t`界面和视觉小说` : has.ui ? t`只有界面` : t`只有视觉小说`
      const on = worn.ui && worn.vn ? t`正在用` : worn.ui ? t`界面正在用` : worn.vn ? t`视觉小说正在用` : ''
      const left = { ui: has.ui && !worn.ui, vn: has.vn && !worn.vn }
      return el('li', { class: worn.ui || worn.vn ? 'worn' : '' }, [
        has.ui ? el('span', { class: 'theme-swatch' }, [swatch.light, swatch.dark].map(half)) : null,
        has.vn ? el('span', { class: 'theme-own-vn', 'aria-hidden': 'true', ...(swatch.vn.length ? { style: `background:${swatch.vn[0]};color:${swatch.vn[1]};border-color:${swatch.vn[2]}` } : {}), text: 'VN' }) : null,
        el('span', { class: 'theme-own-name' }, [one.name, el('small', { text: [parts, on].filter(Boolean).join(' · ') })]),
        left.ui || left.vn ? small(t`用上`, wear(left.ui, left.vn), '') : null,
        left.ui && left.vn ? small(t`只用界面`, wear(true, false)) : null,
        left.ui && left.vn ? small(t`只用视觉小说`, wear(false, true)) : null,
        worn.ui || worn.vn ? small(t`不用了`, off) : null,
        small(t`修改`, guard(() => openMaker(one.id))),
        small(t`导出`, guard(async () => saveFile(`${one.name}.theme.json`, JSON.stringify(await api(`${at(one)}/file`)), t`已导出「${one.name}」`))),
        publish ? small(t`发布到工坊…`, () => publish('theme', one.id)) : null,
        small(t`删除`, guard(async () => {
          if (!confirm(worn.ui || worn.vn ? t`删除主题「${one.name}」？它正在用，删掉后会换回默认的样子。` : t`删除主题「${one.name}」？`)) return
          await api(at(one), { method: 'DELETE' })
          await refreshThemes()
          render()
        }), ' ghost danger'),
      ].filter(Boolean))
    }
    const fill = list => box.replaceChildren(
      list.length ? el('ul', { class: 'theme-own-list' }, list.map(row)) : hintLine(t`主题是一整套样子：颜色、面板的材质和圆角、字体、背景图，还有视觉小说的对话框、名牌和选项。自己做一套，或者从工坊找别人做的。`),
      el('div', { class: 'row' }, [
        small(t`做一套主题…`, guard(() => openMaker()), ''),
        document.documentElement.dataset.edition === 'android' ? null : small(t`让 agent 做…`, guard(() => openMaker('', { agent: true }))),
        small(t`从文件读进来`, () => file.click()),
        openWorkshop ? small(t`从工坊找`, () => { dialog.parentElement.close(); openWorkshop('theme') }) : null,
        file,
      ].filter(Boolean)),
    )
    api('/api/themes').then(fill, () => fill([]))
    return box
  }
  const hintLine = text => el('p', { class: 'hint', text })

  // ─── 我的配色 (plans/19 第八节 4.1) ──────────────────────────────────────
  /** Saved palettes: worn with a click, read from and written to a file, and the workshop's. Filled once read. */
  function myPalettes() {
    const box = el('div', { class: 'theme-palettes' }, [el('p', { class: 'hint', text: t`正在读…` })])
    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true })
    file.addEventListener('change', guard(async () => {
      const [picked] = file.files
      file.value = ''
      if (!picked) return
      let json
      try {
        json = JSON.parse(await picked.text())
      } catch {
        return toast(t`这个文件读不懂`)
      }
      const saved = await api('/api/palettes/import', { method: 'POST', body: { json } })
      toast(t`读进来了「${saved.name}」`)
      render()
    }))
    const swatchOf = one => el('span', { class: 'theme-swatch' }, [one.light, one.dark].map(p => el('span', { style: `background:${p.bg}` }, [el('i', { style: `background:${p.accent}` })])))
    const wear = (one, colorsOnly) => guard(async () => {
      const saved = await api(`/api/palettes/${encodeURIComponent(one.id)}/use`, { method: 'POST', body: { colorsOnly } })
      setSettings(saved)
      applyAppearance(saved.appearance)
      renderButton()
      render()
      toast(t`换上了「${one.name}」`)
    })
    const fill = list => {
      box.replaceChildren(
        list.length ? el('ul', { class: 'theme-palette-list' }, list.map(one => el('li', {}, [
          swatchOf(one),
          one.backdrop ? el('img', { class: 'theme-palette-pic', src: `/api/palettes/pictures/${one.backdrop}`, alt: '' }) : null,
          el('span', { class: 'theme-palette-name', text: one.name }),
          el('button', { type: 'button', class: 'btn small', text: t`用上`, onclick: wear(one, false) }),
          one.backdrop ? el('button', { type: 'button', class: 'btn small ghost', text: t`只用颜色`, onclick: wear(one, true) }) : null,
          el('button', { type: 'button', class: 'btn small ghost', text: t`导出`, onclick: guard(async () => saveFile(`${one.name}.palette.json`, JSON.stringify(await api(`/api/palettes/${encodeURIComponent(one.id)}/file`), null, 1), t`已导出「${one.name}」`)) }),
          publish ? el('button', { type: 'button', class: 'btn small ghost', text: t`发布到工坊…`, onclick: () => publish('palette', one.id) }) : null,
          el('button', { type: 'button', class: 'btn small ghost danger', text: t`删除`, onclick: guard(async () => { if (!confirm(t`删除配色「${one.name}」？正在用的颜色不变。`)) return; await api(`/api/palettes/${encodeURIComponent(one.id)}`, { method: 'DELETE' }); render() }) }),
        ]))) : el('p', { class: 'hint', text: t`把现在的颜色（和背景图）存成一套，以后一点就换回来；也能存成文件给别人，或者从工坊找别人配的。` }),
        el('div', { class: 'row' }, [
          el('button', {
            type: 'button', class: 'btn small', text: t`把现在的存成一套`, onclick: guard(async () => {
              const name = prompt(t`给这套配色起个名字：`, '')
              if (name === null) return
              const withBackdrop = Boolean(look().backdrop) && confirm(t`背景图也一起存进去吗？\n\n确定：一起存\n取消：只存颜色`)
              await api('/api/palettes', { method: 'POST', body: { name, light: readPalette('light'), dark: readPalette('dark'), withBackdrop } })
              toast(t`存好了`)
              render()
            }),
          }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`从文件读进来`, onclick: () => file.click() }),
          openWorkshop ? el('button', { type: 'button', class: 'btn small ghost', text: t`从工坊找`, onclick: () => { dialog.parentElement.close(); openWorkshop('palette') } }) : null,
          file,
        ]),
      )
    }
    api('/api/palettes').then(fill, () => fill([]))
    return box
  }

  // ─── 琉璃 ────────────────────────────────────────────────────────────
  // One choice made before the last is saved goes on top of it, not over it: what is wanted so far, and the saves in their order.
  let wantedGlass = null
  let glassSaves = Promise.resolve()
  async function saveGlass(patch) {
    const wanted = { ...(wantedGlass ?? cleanGlass(look().glass)), ...patch }
    wantedGlass = wanted
    const turn = glassSaves.then(() => (wantedGlass === wanted ? save({ glass: wanted }) : null))
    glassSaves = turn.catch(() => {})
    try {
      await turn
    } finally {
      if (wantedGlass === wanted) wantedGlass = null
    }
  }

  /** 琉璃's own rows, there only while it is worn. `picture`: the picture's buttons, shared with the other styles. */
  function glassRows(current, picture, pickPicture) {
    const glass = cleanGlass(current.glass)
    const choose = patch => guard(async () => {
      await saveGlass(patch)
      render()
    })
    const segment = (label, options, value, pick) => el('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([key, name]) => el('button', { type: 'button', 'aria-pressed': String(key === value), text: name, onclick: pick(key) })))
    const row = (label, content, top = false) => el('div', { class: `theme-row${top ? ' top' : ''}` }, [el('span', { class: 'theme-label', text: label }), content])
    /** 柔光 and 液态感: the page follows the finger, and it is saved when let go. */
    const slider = (key, label) => {
      const shown = el('span', { class: 'theme-opacity-value', text: `${glass[key]}%` })
      const range = el('input', { type: 'range', min: '0', max: '100', step: '5', value: String(glass[key]), 'aria-label': label })
      range.addEventListener('input', () => {
        document.documentElement.style.setProperty(`--${key}`, String(range.value / 100))
        shown.textContent = `${range.value}%`
      })
      // Not drawn again: the other slider may be in hand by then.
      range.addEventListener('change', guard(() => saveGlass({ [key]: Number(range.value) })))
      return el('label', { class: 'theme-opacity' }, [range, shown])
    }
    const tile = wall => el('button', {
      type: 'button', class: 'glass-wall', 'data-wall': wall, 'aria-pressed': String(wall === glass.wall), title: WALL_HINT[wall],
      // No picture yet: choosing it asks for one, and the one taken in puts the wall on.
      onclick: wall === 'image' && !current.backdrop ? pickPicture : choose({ wall }),
    }, [el('span', { class: 'glass-thumb', 'aria-hidden': 'true', ...(wall === 'image' && current.backdrop ? { style: `background-image: url("/api/appearance/${current.backdrop}")` } : {}) }, [el('i'), el('i')]), el('span', { text: WALL_LABEL[wall] })])
    const quotes = el('input', { type: 'checkbox', checked: glass.quotes, 'aria-label': t`给对白上色`, onchange: event => choose({ quotes: event.target.checked })() })
    const now = currentLook()
    return [
      row(t`强调色`, el('div', { class: 'theme-reading' }, [
        el('div', { class: 'glass-dots', role: 'group', 'aria-label': t`强调色` }, GLASS_ACCENTS.map(accent => el('button', { type: 'button', class: 'glass-dot', 'data-accent': accent, 'aria-pressed': String(accent === glass.accent), title: ACCENT_LABEL[accent], 'aria-label': ACCENT_LABEL[accent], onclick: choose({ accent }) }))),
        el('p', { class: 'hint', text: t`只用在发送、开关和选中的地方。` }),
      ]), true),
      row(t`背景`, el('div', { class: 'theme-backdrop' }, [el('div', { class: 'glass-walls' }, GLASS_WALLS.map(tile)), el('p', { class: 'hint', text: WALL_HINT[glass.wall] }), glass.wall === 'image' ? picture : null]), true),
      glass.wall === 'soft' ? row(t`柔光`, el('div', { class: 'theme-reading' }, [slider('glow', t`柔光`), el('p', { class: 'hint', text: t`背景里那几团光有多亮。` })]), true) : null,
      row(t`液态感`, el('div', { class: 'theme-reading' }, [slider('liquid', t`液态感`), el('p', { class: 'hint', text: t`越高，玻璃越透，边上的高光和折光越明显；越低越厚实，字越清楚。视觉小说用琉璃时，对话框和按钮也跟着变。` })]), true),
      row(t`对白`, el('div', { class: 'theme-reading' }, [el('label', { class: 'front-check' }, [quotes, el('span', { text: t`给对白上色` })]), el('p', { class: 'hint', text: t`关着时对白用粗一点的字区分。` })]), true),
      now.look === 'glass'
        ? row(t`视觉小说的名字`, segment(t`视觉小说的名字`, Object.entries(namePlaces()), now.nameAt ?? 'in', place => () => {
          setLook({ nameAt: place })
          render()
        }))
        : row(t`视觉小说`, el('div', { class: 'glass-vn' }, [
          el('span', { text: t`视觉小说现在用的是${lookNames()[now.look]}` }),
          el('button', { type: 'button', class: 'btn small', text: t`也换成琉璃`, onclick: () => { setLook({ look: 'glass' }); render() } }),
        ])),
    ]
  }

  function render() {
    const current = look()
    const mode = currentMode()
    const seg = el('div', { class: 'seg' }, MODES.map(value => {
      const b = el('button', { type: 'button', 'aria-pressed': String(value === mode), text: MODE_LABEL[value] })
      b.addEventListener('click', () => {
        setMode(value)
        render()
      })
      return b
    }))

    const fresh = news().fresh
    const glassy = current.style === 'glass'
    const custom = current.custom
    const swatchOf = style => (style === 'custom' ? [[custom.light.bg, custom.light.accent], [custom.dark.bg, custom.dark.accent]] : SWATCH[style])
    // 默认 goes back to the colours it had; none remembered on this device (or a 自定义 gone since): 灯下.
    // One of 我的主题 worn is neither of the two.
    const plain = style => (style === 'custom' ? Boolean(custom) : style !== 'glass' && STYLES.includes(style))
    const plainStyle = [current.style, localStorage.getItem(PLAIN_KEY)].find(plain) ?? STYLES[0]
    const styleButton = (style, swatch, { label = STYLE_LABEL[style], pressed = style === current.style } = {}) => {
      const half = ([page, accent]) => el('span', { style: `background:${page}` }, [el('i', { style: `background:${accent}` })])
      const isNew = fresh && style === THEME_NEWS
      const b = el('button', { type: 'button', class: 'theme-style', 'aria-pressed': String(pressed), 'aria-label': isNew ? t`${label}（新）` : null }, [
        // 琉璃's is a small piece of itself: its lights, light and dark, under a drop of glass.
        style === 'glass' ? el('span', { class: 'theme-swatch glass' }, [el('i')]) : el('span', { class: 'theme-swatch' }, swatch.map(half)),
        el('span', { text: label }),
        isNew ? el('span', { class: 'theme-new', html: NEW_INK }) : null,
      ])
      b.addEventListener('click', guard(async () => {
        const was = wearing?.style ?? look().style
        if (style === 'glass' && plain(was)) try { localStorage.setItem(PLAIN_KEY, was) } catch {}
        await save({ style })
        render()
      }))
      return b
    }
    // Two themes, each with choices of its own under it (the user, 2026-12-25): 琉璃 is more than a set of colours, and
    // was taken for one among them.
    const kinds = el('div', { class: 'theme-styles theme-kinds' }, [
      styleButton(plainStyle, swatchOf(plainStyle), { label: t`默认`, pressed: plain(current.style) }),
      styleButton('glass', null),
    ])
    const styles = el('div', { class: 'theme-styles' }, [
      ...STYLES.filter(style => style !== 'glass').map(style => styleButton(style, SWATCH[style])),
      custom ? styleButton('custom', swatchOf('custom')) : null,
    ])
    const colorTools = el('div', { class: 'row theme-color-tools' }, [
      el('button', { type: 'button', class: 'btn small', text: t`对话修改`, title: t`说说想要什么样的界面，向导配好浅色和深色两套，可以先预览`, onclick: () => talkAbout() }),
      el('button', { type: 'button', class: 'btn small ghost', 'aria-expanded': String(tuning), text: tuning ? t`收起细调` : t`细调颜色`, onclick: guard(toggleTuning) }),
    ])

    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true })
    const upload = el('button', { type: 'button', class: 'btn small', text: current.backdrop ? t`换一张` : t`上传图片` })
    upload.addEventListener('click', () => file.click())
    file.addEventListener('change', guard(async () => {
      const [picked] = file.files
      file.value = ''
      if (!picked) return
      // Any part of it, or the whole picture (the frame starts on the whole: left there, as before).
      const { cropImage } = await import('/crop.js')
      const chosen = await cropImage(picked, { whole: true, start: 'whole', title: t`裁切背景图` })
      if (!chosen) return
      upload.disabled = true
      upload.textContent = t`上传中…`
      try {
        const saved = await api('/api/appearance/backdrop', { method: 'PUT', body: { image: await shrink(picked, chosen.whole || !chosen.moved ? null : chosen) } })
        setSettings(saved)
        if (saved.appearance.style === 'glass') await saveGlass({ wall: 'image' })
        else applyAppearance(saved.appearance)
        toast(t`背景图已换上`)
      } finally {
        render()
      }
    }))
    const remove = current.backdrop ? el('button', { type: 'button', class: 'btn small ghost', text: t`移除` }) : null
    remove?.addEventListener('click', guard(async () => {
      const saved = await api('/api/appearance/backdrop', { method: 'DELETE' })
      setSettings(saved)
      applyAppearance(saved.appearance)
      render()
    }))

    const percent = value => `${Math.round(value * 100)}%`
    const opacity = el('input', { type: 'range', min: '5', max: '100', step: '5', value: String(Math.round(current.backdropOpacity * 100)), disabled: !current.backdrop })
    const opacityValue = el('span', { class: 'theme-opacity-value', text: percent(current.backdropOpacity) })
    // Dragging shows it at once; letting go saves it.
    opacity.addEventListener('input', () => {
      document.documentElement.style.setProperty('--backdrop-opacity', String(opacity.value / 100))
      opacityValue.textContent = percent(opacity.value / 100)
    })
    opacity.addEventListener('change', guard(() => save({ backdropOpacity: opacity.value / 100 })))

    const picture = el('div', { class: 'theme-backdrop' }, [
      current.backdrop ? el('img', { class: 'theme-preview', src: `/api/appearance/${current.backdrop}`, alt: '' }) : null,
      el('div', { class: 'row' }, [upload, remove]),
      el('label', { class: 'theme-opacity' }, [t`透明度`, opacity, opacityValue]),
      el('p', { class: 'hint', text: current.backdrop ? t`透明度越低，图越淡，字越好认。` : t`选一张图放在界面后面，存在酒馆的数据文件夹里。` }),
    ])
    // Rows a device does not have (正文宽度 on a phone) come as null: left out, not written out as text.
    dialog.replaceChildren(...[
      el('button', { type: 'submit', class: 'btn small dialog-x', value: 'close', text: t`关闭` }),
      el('h2', { text: t`主题` }),
      el('div', { class: 'theme-row' }, [el('span', { class: 'theme-label', text: t`明暗` }), seg]),
      el('div', { class: 'theme-row top' }, [el('span', { class: 'theme-label', text: t`主题` }), el('div', { class: 'theme-colors' }, [kinds])]),
      ...(glassy ? glassRows(current, picture, () => file.click()) : [
        el('div', { class: 'theme-row top' }, [el('span', { class: 'theme-label', text: t`配色` }), el('div', { class: 'theme-colors' }, [styles, colorTools, tuning && current.custom ? tuner(current) : null])]),
        el('div', { class: 'theme-row top' }, [el('span', { class: 'theme-label', text: t`我的配色` }), myPalettes()]),
        el('div', { class: 'theme-row top' }, [el('span', { class: 'theme-label', text: t`背景图` }), picture]),
      ]),
      el('div', { class: 'theme-row top' }, [el('span', { class: 'theme-label', text: t`我的主题` }), myThemes()]),
      fontRow(currentReading()),
      sizeRow(currentReading()),
      leadingRow(currentReading()),
      revealRow(currentReading()),
      widthRow(currentReading()),
      motionRow(),
      speakersRow(),
      interfaceRow(currentReading()),
      el('div', { class: 'theme-row' }, [
        el('span', { class: 'theme-label', text: t`游戏界面` }),
        el('select', { 'aria-label': t`视觉小说、战斗和掷骰的样子`, onchange: event => { const themed = currentVnTheme(); setLook({ look: event.target.value }); if (glassy || themed) render() } }, Object.entries(lookNames()).map(([look, name]) => el('option', { value: look, text: name, selected: !currentVnTheme() && look === currentLook().look })).concat(currentVnTheme() ? [el('option', { value: '', text: t`主题「${currentVnTheme().name}」`, selected: true, disabled: true })] : [])),
      ]),
      cutInRow(),
      qteRow(),
      file,
    ].filter(Boolean))
  }

  button.addEventListener('click', () => {
    if (!dialog) {
      dialog = el('form', { method: 'dialog' })
      const shell = el('dialog', { class: 'dialog theme-dialog' }, [dialog])
      document.body.append(shell)
    }
    render()
    dialog.parentElement.showModal()
    // Seen: the dot goes, the NEW counts its days from here.
    const { kept } = news()
    if (kept.since === null) remember(NEWS_KEY, JSON.stringify({ ...kept, since: Date.now() }))
    renderButton()
  })
  // Following the system: the bar colour follows it too.
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', syncThemeColor)
  // A look that fails to apply must not stop the page from starting (its cards, chats and settings come after this).
  try {
    applyReading(currentReading())
  } catch (error) {
    console.error(error)
  }
  addEventListener('resize', () => fitInterface(currentReading().ui))
  renderButton()
  bindReadEdges()
  return {
    renderButton,
    /** 液态感, in percent: the visual novel sets the same one (界面 → 主题, while it wears 琉璃). */
    liquid: () => cleanGlass(look().glass).liquid,
    setLiquid: guard(liquid => saveGlass({ liquid })),
    apply: () => {
      applyAppearance(getSettings()?.appearance)
      renderButton()
      // The visual novel's theme is kept on this device: changed or gone since, it goes along (the list is asked only then).
      if (currentVnTheme()) refreshThemes().catch(() => {})
    },
    /** 工坊 put one in, or a new version of one. */
    refreshThemes: async () => { await refreshThemes(); if (dialog?.parentElement.open) render() },
  }
}
