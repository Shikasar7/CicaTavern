// 主题 (plans/42): a theme a player makes, keeps, gives away or gets from 工坊. It has two parts, either may be left out:
// `ui` (界面: the page's colours, what its sheets are made of, fonts, a picture behind it) and `vn` (视觉小说: one of the app's
// looks as the ground, and what its text box, name, choices and figures wear). A theme is numbers, colours and pictures, never
// CSS or code: the CSS is written here, from values checked here, so a theme cannot hide or move what the app has to say.
//
// The file: { format: 'cicatavern-theme', version: 1, name, ui?, vn?, pictures: { name: data URL } }; `ui` and `vn` name their
// pictures. Kept by the server (server/themes.mjs) the names are files of the data folder's ui/ instead.
//
// What is written on a see-through sheet has to read whatever lies under it: a sheet asked thinner than that is drawn as thick
// as it takes (solidFor), and words no thickness can save are drawn in black or white (inkOn).
import { THEME_FONTS, cleanColor, cleanThemeUi, contrast, isRecord, number, numbers, oneOf } from './appearance.js'
import { LOOKS, NAME_PLACES, PALETTES } from './look.js'

export const THEME_FORMAT = 'cicatavern-theme'
/** What a picture may weigh: one behind the page, one round a sheet; and all of a theme's together. */
export const THEME_LIMITS = Object.freeze({ name: 30, wall: 5 * 1024 * 1024, frame: 1024 * 1024, total: 14 * 1024 * 1024, pictures: 8 })

// 界面's half is in appearance.js, with the appearance that wears it.
export { THEME_FONTS, THEME_PICTURE, UI_NUMBERS, cleanThemeUi } from './appearance.js'
export const THEME_PARTS = ['box', 'name', 'choice', 'hud']
export const THEME_MOTIONS = ['none', 'soft', 'spring']
const REPEATS = ['stretch', 'round']

export const PART_NUMBERS = Object.freeze({ solid: [0, 100, 88], blur: [0, 40, 10], round: [0, 40, 14], line: [0, 6, 1], shadow: [0, 100, 40] })
// Cut in from each side, how wide it is drawn, and how far the part's own colour reaches in under it (percent each, but for the width in pixels).
export const FRAME_NUMBERS = Object.freeze({ slice: [1, 50, 30], size: [4, 80, 24], under: [0, 100, 60] })

// ─── Reading ────────────────────────────────────────────────────────
const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
const hexOf = rgb => `#${rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`
/** `over` laid on `under`, `alpha` of it. */
export const blend = (over, under, alpha) => hexOf(channels(over).map((c, i) => c * alpha + channels(under)[i] * (1 - alpha)))
const [WHITE, BLACK] = ['#ffffff', '#000000']
/** The least contrast `ink` has on `sheet` at `alpha`, over any of `grounds`. */
const worst = (ink, sheet, alpha, grounds) => Math.min(...grounds.map(under => contrast(ink, blend(sheet, under, alpha))))

/**
 * How solid a sheet is drawn, in percent: as asked, or as much more as its words need.
 * @param inks - [[colour, the contrast it needs]]; @param grounds - what may lie under it (anything, unless said).
 */
export function solidFor(sheet, inks, asked, grounds = [WHITE, BLACK]) {
  for (let percent = asked; percent < 100; percent++) if (inks.every(([ink, need]) => worst(ink, sheet, percent / 100, grounds) >= need)) return percent
  return 100
}

/** A colour for words on a sheet: the one asked, or black or white where that one could not be read even on the solid sheet. */
export function inkOn(sheet, ink, need = 4.5) {
  if (contrast(ink, sheet) >= need) return ink
  return contrast(WHITE, sheet) >= contrast('#111111', sheet) ? WHITE : '#111111'
}

/** The quieter words on a sheet: the ink let down toward the sheet, as far as still reads. */
function quietInk(ink, sheet, alpha) {
  for (let share = 0.34; share > 0; share -= 0.04) {
    const quiet = blend(sheet, ink, share)
    if (worst(quiet, sheet, alpha, [WHITE, BLACK]) >= 4.5) return quiet
  }
  return ink
}

// ─── Cleaning ───────────────────────────────────────────────────────
function cleanFrame(value, pictureOf) {
  const picture = pictureOf(value?.picture) || ''
  return picture ? { picture, ...numbers(value, FRAME_NUMBERS), repeat: oneOf(REPEATS, value.repeat) || 'stretch' } : null
}

/** One dressed part, or null: the look's own. */
function cleanPart(value, pictureOf) {
  if (!isRecord(value)) return null
  const fill = cleanColor(value.fill)
  const ink = cleanColor(value.ink)
  if (!fill || !ink) return null
  return { fill, ink, accent: cleanColor(value.accent) || ink, edge: cleanColor(value.edge) || ink, ...numbers(value, PART_NUMBERS), frame: cleanFrame(value.frame, pictureOf) }
}

export function cleanThemeVn(value, pictureOf = () => '') {
  if (!isRecord(value) || !LOOKS.includes(value.base)) return null
  const palettes = PALETTES[value.base]
  const quote = cleanColor(value.quote)
  return {
    base: value.base,
    palette: palettes.includes(value.palette) ? value.palette : palettes[0] ?? '',
    nameAt: value.base === 'glass' ? oneOf(NAME_PLACES, value.nameAt) : '',
    bar: value.bar === true,
    quote,
    font: oneOf(THEME_FONTS, value.font),
    motion: oneOf(THEME_MOTIONS, value.motion),
    ...Object.fromEntries(THEME_PARTS.map(part => [part, cleanPart(value[part], pictureOf)])),
  }
}

/** Both parts, or null with neither. */
export function cleanTheme(value, pictureOf) {
  const ui = cleanThemeUi(value?.ui, pictureOf)
  const vn = cleanThemeVn(value?.vn, pictureOf)
  return ui || vn ? { ui, vn } : null
}

/** The names of the pictures a theme uses: [{ name, kind: 'wall' | 'frame' }], each once. */
export function themePictures({ ui, vn }) {
  const used = new Map()
  for (const mode of ['light', 'dark']) if (ui?.wall[mode]) used.set(ui.wall[mode], 'wall')
  for (const part of THEME_PARTS) if (vn?.[part]?.frame) used.set(vn[part].frame.picture, used.get(vn[part].frame.picture) ?? 'frame')
  return [...used].map(([name, kind]) => ({ name, kind }))
}

/** A theme with its pictures called something else. */
export function renamePictures(theme, rename) {
  const out = structuredClone(theme)
  if (out.ui) for (const mode of ['light', 'dark']) if (out.ui.wall[mode]) out.ui.wall[mode] = rename(out.ui.wall[mode])
  for (const part of THEME_PARTS) if (out.vn?.[part]?.frame) out.vn[part].frame.picture = rename(out.vn[part].frame.picture)
  return out
}

/** Words in the visual novel that could not be read on their own sheet, so are drawn in black or white: [{ part, ratio }]. */
export const themeVnIssues = vn => THEME_PARTS.filter(part => vn?.[part]).map(part => ({ part, ratio: contrast(vn[part].ink, vn[part].fill) })).filter(issue => issue.ratio < 4.5)

// ─── Drawing: 界面 ───────────────────────────────────────────────────
const fontOf = font => (font === 'song' ? 'var(--serif)' : `var(--font-${font})`)
const rgb = hex => channels(hex).join(' ')
const see = (hex, percent) => `rgb(${rgb(hex)} / ${percent / 100})`
const block = (selector, vars) => `${selector} { ${Object.entries(vars).map(([key, value]) => `--${key}: ${value};`).join(' ')} }`

/**
 * What a 界面 theme puts on the root's data-t (theme-pack.css reads it). `pictured`: a picture lies behind the page, the theme's
 * own or the player's.
 */
export function uiMarks(ui, pictured) {
  return [
    ui.float && 'float',
    (ui.wall.light || ui.wall.dark) && 'wall',
    pictured && 'sheet',
    (ui.solid < 100 || ui.blur > 0) && 'glass',
    ui.round !== 100 && 'round',
    ui.line !== 1 && 'line',
    ui.gloss > 0 && 'gloss',
  ].filter(Boolean).join(' ')
}

/**
 * A 界面 theme as CSS: its variables, light and then dark both ways it can be asked for, laid out as style.css lays out the styles.
 * @param urlOf - a picture's name → its address; @param opacity - how strong the picture behind the page is, 0 to 1 (0: none).
 */
export function themeCss(ui, { urlOf, opacity = 0, root = ':root[data-style="theme"]' } = {}) {
  const of = mode => {
    const p = ui[mode]
    const dark = mode === 'dark'
    // What may lie under a sheet: the page's colour, and over it the picture at its strength, whatever it shows.
    const grounds = opacity ? [blend(WHITE, p.bg, opacity), blend(BLACK, p.bg, opacity)] : [p.bg]
    const solid = solidFor(p.pane, [[p.ink, 4.5], [p.muted, 3]], ui.solid, grounds)
    const strong = solidFor(p.raised, [[p.ink, 4.5], [p.muted, 3]], Math.max(solid, Math.round((ui.solid + 200) / 3)))
    const [shade, deep] = dark ? ['0 0 0', 2.6] : ['18 28 32', 1]
    const dim = share => (Math.min(1, share * deep * ui.shadow / 100)).toFixed(3)
    return {
      ...p,
      'shadow-1': `0 1px 2px rgb(${shade} / ${dim(0.06)})`,
      'shadow-2': `0 1px 2px rgb(${shade} / ${dim(0.05)}), 0 10px 30px rgb(${shade} / ${dim(0.09)})`,
      'shadow-3': `0 2px 6px rgb(${shade} / ${dim(0.08)}), 0 24px 64px rgb(${shade} / ${dim(0.18)})`,
      // Written out as colours, not mixed in the sheet: a browser too old for color-mix() reads these.
      't-pane': see(p.pane, solid),
      't-drawer': see(p.pane, Math.max(94, strong)),
      't-raised': see(p.raised, strong),
      't-sheet': see(p.bg, opacity ? solidFor(p.bg, [[p.ink, 4.5], [p.muted, 3], [p.lamp, 3]], Math.max(70, ui.solid), grounds) : 100),
      't-gloss': (ui.gloss / 100 * (dark ? 0.3 : 0.9)).toFixed(3),
      't-wall': ui.wall[mode] ? `url("${urlOf(ui.wall[mode])}")` : 'none',
    }
  }
  const all = { 't-blur': `${ui.blur}px`, 't-round': ui.round / 100, 't-line': `${ui.line}px`, 't-wall-strength': ui.wall.opacity / 100 }
  if (ui.font) all.ui = fontOf(ui.font)
  // The player's own choice of a story font is on the root itself (theme.js applyReading) and goes before this.
  if (ui.story) all['story-font'] = fontOf(ui.story)
  const dark = of('dark')
  return [
    block(root, { ...all, ...of('light') }),
    `@media (prefers-color-scheme: dark) { ${block(`${root}:not([data-theme="light"])`, dark)} }`,
    block(`${root}[data-theme="dark"]`, dark),
  ].join('\n')
}

// ─── Drawing: 视觉小说 ────────────────────────────────────────────────
/** What a 视觉小说 theme puts on the root's data-v (theme-pack.css reads it). */
export function vnMarks(vn) {
  return [...THEME_PARTS.filter(part => vn[part]), ...THEME_PARTS.filter(part => vn[part]?.frame).map(part => `${part}-frame`), vn.bar && 'bar', vn.font && 'font', vn.motion && `motion-${vn.motion}`].filter(Boolean).join(' ')
}

function partVars(name, part, urlOf, quote) {
  const ink = inkOn(part.fill, part.ink)
  const tint = inkOn(part.fill, quote || part.accent, 3)
  const solid = solidFor(part.fill, [[ink, 4.5], [tint, 3]], part.solid)
  const frame = part.frame
  return {
    [`${name}-fill`]: see(part.fill, solid),
    [`${name}-flat`]: part.fill,
    [`${name}-ink`]: ink,
    [`${name}-ink-c`]: rgb(ink),
    [`${name}-quiet`]: quietInk(ink, part.fill, solid / 100),
    [`${name}-accent`]: inkOn(part.fill, part.accent, 3),
    [`${name}-on-accent`]: inkOn(inkOn(part.fill, part.accent, 3), part.fill),
    [`${name}-quote`]: tint,
    [`${name}-edge`]: part.edge,
    [`${name}-line`]: `${part.line}px`,
    [`${name}-round`]: `${frame ? 0 : part.round}px`,
    [`${name}-blur`]: solid === 100 || !part.blur ? 'none' : `blur(${part.blur}px)`,
    [`${name}-shadow`]: part.shadow ? `0 2px 6px rgb(0 0 0 / ${(part.shadow / 100 * 0.3).toFixed(3)}), 0 12px 36px rgb(0 0 0 / ${(part.shadow / 100 * 0.45).toFixed(3)})` : 'none',
    ...(frame ? { [`${name}-frame`]: `url("${urlOf(frame.picture)}")`, [`${name}-slice`]: `${frame.slice}%`, [`${name}-size`]: `min(${frame.size}px, 3.5vmin)`, [`${name}-bare`]: (2 * (1 - frame.under / 100)).toFixed(2), [`${name}-repeat`]: frame.repeat } : {}),
  }
}

/** A 视觉小说 theme as CSS: its variables, on the root. One set for light and dark: what it lies on is a picture either way. */
export function vnCss(vn, { urlOf, root = ':root[data-v]' } = {}) {
  const vars = Object.assign({}, ...THEME_PARTS.filter(part => vn[part]).map(part => partVars(`v-${part}`, vn[part], urlOf, part === 'box' ? vn.quote : '')))
  if (vn.font) vars['v-font'] = fontOf(vn.font)
  return Object.keys(vars).length ? block(root, vars) : ''
}

/** A few colours to know a theme by, in lists and in 工坊 without fetching its file: { light, dark, vn }, each [ground, ink, accent]. */
export function themeSwatch({ ui, vn }) {
  const of = p => [p.bg, p.ink, p.accent]
  return { light: ui ? of(ui.light) : null, dark: ui ? of(ui.dark) : null, vn: vn ? (vn.box ? [vn.box.fill, vn.box.ink, vn.box.accent] : []) : null, base: vn?.base ?? '' }
}
