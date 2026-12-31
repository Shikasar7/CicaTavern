// @ts-check
// 外观: the page's colour style and an optional picture behind it, shared by
// the server (settings.appearance, checked here) and the page (web/theme.js).
// Light or dark (跟随系统 / 浅色 / 深色) stays with each browser, as before
// (localStorage 'theme'); each style has both.

/** @import { Appearance, CustomPalette, GlassChoices, Palette, PaletteKey, Reading, ThemeUi, WornTheme } from '../../types/settings.d.ts' */

export const STYLES = ['lamp', 'sakura', 'bamboo', 'paper', 'night', 'glass']

/** @type {Readonly<Appearance>} */
export const APPEARANCE_DEFAULTS = Object.freeze({ style: 'lamp', backdrop: '', backdropOpacity: 0.5, custom: null })

// 琉璃's own choices (主题 → 配色 → 琉璃; style.css has what each looks like), kept while another style is worn:
// the one accent colour, what lies behind the glass, 柔光 (how strong the soft lights of that wall are) and 液态感 (how far the glass
// lets through and how it catches light at its edges; 0 is thick and plain), both in percent, and whether dialogue is tinted.
// wall: 'scene' follows the chat's scene picture, 'image' is the picture behind the page (backdrop); either without a picture is 'plain'.
export const GLASS_ACCENTS = ['blue', 'ink', 'violet', 'rose', 'amber', 'green']
export const GLASS_WALLS = ['plain', 'soft', 'flow', 'scene', 'image']
/** @type {Readonly<GlassChoices>} */
export const GLASS_DEFAULTS = Object.freeze({ accent: 'blue', wall: 'soft', glow: 50, liquid: 60, quotes: false })

/**
 * Any value → 琉璃's choices, what is unknown as by default.
 * @param {Record<string, any> | null | undefined} value
 * @returns {GlassChoices}
 */
export function cleanGlass(value) {
  const one = (list, key) => (list.includes(value?.[key]) ? /** @type {Record<string, any>} */ (value)[key] : GLASS_DEFAULTS[key])
  const percent = key => (Number.isFinite(value?.[key]) ? Math.min(100, Math.max(0, Math.round(/** @type {Record<string, any>} */ (value)[key]))) : GLASS_DEFAULTS[key])
  return { accent: one(GLASS_ACCENTS, 'accent'), wall: one(GLASS_WALLS, 'wall'), glow: percent('glow'), liquid: percent('liquid'), quotes: value?.quotes === true }
}

// 新主题: the style that is news. A dot on the 主题 button until the window is opened once on this device, and a NEW on its
// swatch until it has been worn once, or for 30 days from that first look. Another new theme: put its name here, and both light again.
export const THEME_NEWS = 'glass'
const NEWS_MS = 30 * 24 * 3600 * 1000

/**
 * → { dot, fresh, kept } (kept: what to keep, as it stands)
 * @param {Record<string, any> | null | undefined} saved - what this device kept: { id, since (when the window was first opened), worn }; one kept for another theme counts for nothing.
 * @param {string} [style] - the style worn now: whoever wears it needs no telling.
 * @param {number} [now]
 */
export function themeNews(saved, style = '', now = Date.now()) {
  const mine = saved?.id === THEME_NEWS ? saved : null
  /** @type {number | null} */
  const since = Number.isFinite(mine?.since) ? /** @type {Record<string, any>} */ (mine).since : null
  const worn = mine?.worn === true || style === THEME_NEWS
  return { dot: !worn && since === null, fresh: !worn && (since === null || now - since < NEWS_MS), kept: { id: THEME_NEWS, since, worn } }
}

// 自定义配色 (主题 → 配色 → 自定义, and 对话修改 server/forge/theme-edit.mjs): the
// twelve colours a style sets (style.css), for light and for dark, by their CSS
// custom property's name. The style 'custom' is these, written into a <style>
// the page adds (paletteCss).
/** @type {PaletteKey[]} */
export const PALETTE_KEYS = ['bg', 'pane', 'surface', 'raised', 'line', 'line-soft', 'ink', 'muted', 'faint', 'accent', 'accent-ink', 'lamp']
const HEX = /^#[0-9a-f]{6}$/

/** A colour as `#rrggbb` (also from `#rgb` or upper case), or ''. @param {unknown} value */
export function cleanColor(value) {
  const text = String(value ?? '').trim().toLowerCase()
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(text)
  const full = short ? `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}` : text
  return HEX.test(full) ? full : ''
}

/**
 * Twelve colours, each from `value` or else from `fallback`; null when one is missing from both.
 * @param {Record<string, any> | null | undefined} value
 * @param {Record<string, any> | null | undefined} [fallback]
 * @returns {Palette | null}
 */
export function cleanPalette(value, fallback = null) {
  const out = /** @type {Palette} */ ({})
  for (const key of PALETTE_KEYS) {
    out[key] = cleanColor(value?.[key]) || cleanColor(fallback?.[key])
    if (!out[key]) return null
  }
  return out
}

/** { light, dark } with both complete, or null. @param {Record<string, any> | null | undefined} value @returns {CustomPalette | null} */
export function cleanCustom(value) {
  const light = cleanPalette(value?.light)
  const dark = cleanPalette(value?.dark)
  return light && dark ? { light, dark } : null
}

/** The custom style as CSS, laid out as style.css lays out the others: light, then dark both ways it can be asked for. @param {Record<string, any> | null | undefined} custom */
export function paletteCss(custom) {
  const clean = cleanCustom(custom)
  if (!clean) return ''
  const vars = (/** @type {Palette} */ palette) => PALETTE_KEYS.map(key => `--${key}: ${palette[key]};`).join(' ')
  return [
    `:root[data-style="custom"] { ${vars(clean.light)} }`,
    `@media (prefers-color-scheme: dark) { :root[data-style="custom"]:not([data-theme="light"]) { ${vars(clean.dark)} } }`,
    `:root[data-style="custom"][data-theme="dark"] { ${vars(clean.dark)} }`,
  ].join('\n')
}

/** WCAG contrast ratio of two `#rrggbb` colours (1 to 21). @param {string} a @param {string} b */
export function contrast(a, b) {
  const lum = (/** @type {string} */ hex) => {
    const [r, g, b2] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b2
  }
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x)
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100
}

// The pairs text is read on, and how far apart they must be.
/** @type {[key: PaletteKey, on: PaletteKey, need: number][]} */
const READABLE = [['ink', 'surface', 4.5], ['ink', 'bg', 4.5], ['muted', 'surface', 3], ['accent', 'surface', 3], ['accent-ink', 'accent', 4.5], ['lamp', 'surface', 3]]

/** Where a palette's text is hard to read: [{ key, on, ratio, need }]. @param {Record<string, any> | null | undefined} palette */
export function paletteIssues(palette) {
  const clean = cleanPalette(palette)
  if (!clean) return []
  return READABLE.map(([key, on, need]) => ({ key, on, ratio: contrast(clean[key], clean[on]), need })).filter(issue => issue.ratio < issue.need)
}

/** The picture's file in the data folder's ui/: its name changes with each upload, so the page never sees a stale one. */
export const BACKDROP_FILE = /^backdrop-[a-z0-9]{4,16}\.(jpg|png|webp)$/

// 字体与字号 (主题 → 字体, 字号): the story's font and size, kept by each browser
// (localStorage 'reading') because a phone and a computer want different sizes;
// index.html applies the same before the page appears. Song is the story's
// font as it always was (--serif); the others are stacks in style.css
// (--font-hei and so on), each falling back to Song where the device has none.
export const STORY_FONTS = ['song', 'hei', 'kai', 'fang', 'custom']

// width 0 is the page's own (style.css --read).
// 出字效果: how a reply being written comes onto the page (淡入, 墨晕, 打字机, 逐句, 直接显示, 写完再显示; web/stream-reveal.js).
// Here, not in shared/reveal.js, so the server's copy of this file needs nothing beside it.
export const REVEAL_MODES = ['fade', 'ink', 'type', 'sentence', 'none', 'whole']
export const REVEAL_DEFAULT = 'fade'

/** @type {Readonly<Reading>} */
export const READING_DEFAULTS = Object.freeze({ font: 'song', custom: '', scale: 1, leading: 1, ui: 1, width: 0, reveal: REVEAL_DEFAULT })

export const STORY_SCALE = Object.freeze({ min: 0.8, max: 1.6, step: 0.05 })

// 行距: the story's line height as a share of its usual one (each place keeps its own, 2 for a reply).
export const STORY_LEADING = Object.freeze({ min: 0.8, max: 1.4, step: 0.05 })

// 界面大小: the whole page on a touch screen (theme.js fitInterface).
export const UI_SCALE = Object.freeze({ min: 0.85, max: 1.3, step: 0.05 })

// 正文宽度: the story's column, in pixels (theme.js).
export const READ_WIDTH = Object.freeze({ min: 480, usual: 640, max: 1600, step: 8 })

/** A font name as typed: no quotes or CSS punctuation, at most 60 characters. @param {unknown} name */
export function cleanFontName(name) {
  return String(name ?? '').replace(/["'\\;{}<>\r\n\t]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60)
}

/** Any value → a valid { font, custom, scale, ui, width }. @param {unknown} value @returns {Reading} */
export function cleanReading(value) {
  const raw = /** @type {Record<string, any>} */ (value && typeof value === 'object' ? value : {})
  const scale = Number(raw.scale)
  const leading = Number(raw.leading)
  const ui = Number(raw.ui)
  const width = Number(raw.width)
  return {
    font: STORY_FONTS.includes(raw.font) ? raw.font : READING_DEFAULTS.font,
    custom: cleanFontName(raw.custom),
    ui: raw.ui !== undefined && Number.isFinite(ui) ? Math.min(UI_SCALE.max, Math.max(UI_SCALE.min, Math.round(ui * 100) / 100)) : READING_DEFAULTS.ui,
    scale: Number.isFinite(scale) ? Math.min(STORY_SCALE.max, Math.max(STORY_SCALE.min, Math.round(scale * 100) / 100)) : READING_DEFAULTS.scale,
    leading: raw.leading !== undefined && Number.isFinite(leading) ? Math.min(STORY_LEADING.max, Math.max(STORY_LEADING.min, Math.round(leading * 100) / 100)) : READING_DEFAULTS.leading,
    width: width > 0 ? Math.min(READ_WIDTH.max, Math.max(READ_WIDTH.min, Math.round(width))) : READING_DEFAULTS.width,
    // 出字效果: how a reply being written comes onto the page (shared/reveal.js).
    reveal: REVEAL_MODES.indexOf(raw.reveal) >= 0 ? raw.reveal : READING_DEFAULTS.reveal,
  }
}

/** The CSS font-family for the story, or '' for the usual Song (also for a custom font with no name yet). @param {unknown} reading */
export function storyFontOf(reading) {
  const { font, custom } = cleanReading(reading)
  if (font === 'custom') return custom ? `"${custom}", var(--serif)` : ''
  return font === 'song' ? '' : `var(--font-${font})`
}

// ─── 主题's 界面 (plans/42; the rest of a theme is in shared/theme-pack.js) ───
// Here, so the server's copy of this file needs nothing beside it.
export const THEME_PICTURE = /^theme-[a-z0-9]{6,20}\.(jpg|png|webp)$/
/** @type {Exclude<ThemeUi['font'], ''>[]} */
export const THEME_FONTS = ['song', 'hei', 'kai', 'fang']
// Each number: least, most, and what leaves the page as the app draws it.
export const UI_NUMBERS = Object.freeze({
  solid: [30, 100, 100], blur: [0, 40, 0], round: [0, 220, 100], line: [0, 3, 1], shadow: [0, 200, 100], gloss: [0, 100, 0],
})
/** @type {(value: unknown) => value is Record<string, any>} */
export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value)
/** @param {unknown} value @param {readonly number[]} range - least, most, and what no number is taken as */
export const number = (value, [least, most, usual]) => {
  const n = Number(value)
  return value !== null && value !== '' && Number.isFinite(n) ? Math.min(most, Math.max(least, Math.round(n))) : usual
}
/**
 * @template {string} Key
 * @param {Record<string, any> | null | undefined} value
 * @param {Readonly<Record<Key, readonly number[]>>} ranges
 */
export const numbers = (value, ranges) => /** @type {Record<Key, number>} */ (Object.fromEntries(/** @type {[Key, readonly number[]][]} */ (Object.entries(ranges)).map(([key, range]) => [key, number(value?.[key], range)])))
/** @template {string} Name @param {readonly Name[]} list @param {any} value @returns {Name | ''} */
export const oneOf = (list, value) => (list.includes(value) ? value : '')

/**
 * @param {unknown} value
 * @param {(name: any) => string} [pictureOf] - a picture's name → the name kept, or '' for one there is not (a file has its own names, the server its files').
 * @returns {ThemeUi | null}
 */
export function cleanThemeUi(value, pictureOf = () => '') {
  if (!isRecord(value)) return null
  const light = cleanPalette(value.light)
  const dark = cleanPalette(value.dark)
  if (!light || !dark) return null
  const wall = { light: pictureOf(value.wall?.light) || '', dark: pictureOf(value.wall?.dark) || '', opacity: number(value.wall?.opacity, [5, 100, 60]) }
  return {
    light, dark,
    float: value.float === true,
    ...numbers(value, UI_NUMBERS),
    font: oneOf(THEME_FONTS, value.font),
    story: oneOf(THEME_FONTS, value.story),
    wall,
  }
}

/**
 * A 主题's 界面 as it is worn (style 'theme', plans/42): { id, name, ui }, its pictures by their files' names; null for none.
 * @param {Record<string, any> | null | undefined} value
 * @returns {WornTheme | null}
 */
export function cleanWornTheme(value) {
  const ui = cleanThemeUi(value?.ui, name => (THEME_PICTURE.test(String(name ?? '')) ? name : ''))
  return ui && /^[\w-]{1,64}$/.test(String(/** @type {Record<string, any>} */ (value).id ?? '')) ? { id: /** @type {Record<string, any>} */ (value).id, name: String(/** @type {Record<string, any>} */ (value).name ?? '').slice(0, 30), ui } : null
}

/** Any value → a valid appearance; what is unknown falls back to the defaults. @param {unknown} value @returns {Appearance} */
export function cleanAppearance(value) {
  const raw = /** @type {Record<string, any>} */ (value && typeof value === 'object' ? value : {})
  const opacity = Number(raw.backdropOpacity)
  const custom = cleanCustom(raw.custom)
  const theme = raw.style === 'theme' ? cleanWornTheme(raw.theme) : null
  return {
    style: STYLES.includes(raw.style) || (raw.style === 'custom' && custom) || theme ? raw.style : APPEARANCE_DEFAULTS.style,
    backdrop: typeof raw.backdrop === 'string' && BACKDROP_FILE.test(raw.backdrop) ? raw.backdrop : '',
    backdropOpacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0.05, Math.round(opacity * 100) / 100)) : APPEARANCE_DEFAULTS.backdropOpacity,
    custom,
    // Only while it is worn.
    ...(theme ? { theme } : {}),
    // Only once 琉璃 has been used: an appearance from before it stays as it was saved.
    ...(raw.glass && typeof raw.glass === 'object' ? { glass: cleanGlass(raw.glass) } : {}),
  }
}
