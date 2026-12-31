// @ts-check
// The app's theme as the code in a frame gets it (plans/75 第 4.1 节): CicaTavern.ui.theme() and the --cica-* variables, in
// the page's frames (web/render.js, web/compat.js) and a plugin's overlay (web/plugin-overlays.js) alike. Colours as
// numbers, the two fonts, the corners, and whether it is dark; never the CSS they come from, a picture or a setting.

/** The colours a frame is given, by the app's own names for them (style.css). A name is only ever added. */
export const THEME_COLORS = ['surface', 'raised', 'pane', 'line', 'line-soft', 'ink', 'muted', 'accent', 'accent-ink', 'accent-soft', 'lamp', 'ok', 'warn', 'bad']

// Known numeric serialisations of a computed colour, color-mix() resolved to a plain value among them.
const NUMERIC = /^(?:rgba?\(|color\((?:srgb|srgb-linear|display-p3) |okl(?:ab|ch)\(|l(?:ab|ch)\()[0-9.+eE,%/ -]+\)$/
const LENGTH = /^\d+(?:\.\d+)?px$/
// What a font list may hold: it is written into a <style>.
const FONTS = /^[^<>{};\\]{1,800}$/

let kept = null
/** The theme as the page wears it now; the same object as long as nothing of it changed. */
export function readTheme() {
  const root = document.documentElement
  const style = getComputedStyle(root)
  const read = name => style.getPropertyValue(name).trim()
  // The root's style changes with every resize too: the colours are worked out again only when one of them did.
  const sources = [style.colorScheme, style.color, root.lang, ...THEME_COLORS.map(name => read('--' + name)), ...['--ui', '--story-font', '--radius-control', '--radius-card'].map(read)]
  const key = JSON.stringify(sources)
  if (key === kept?.key) return kept.theme
  const host = document.createElement('div')
  host.hidden = true
  const probes = THEME_COLORS.map(name => {
    const probe = document.createElement('span')
    probe.style.cssText = `all:initial;color:var(--${name})`
    host.append(probe)
    return probe
  })
  root.append(host)
  const colors = {}
  try {
    for (const [i, name] of THEME_COLORS.entries()) {
      const color = getComputedStyle(probes[i]).color
      if (NUMERIC.test(color)) colors['--' + name] = color
    }
  } finally {
    host.remove()
  }
  const font = name => (FONTS.test(read(name)) ? read(name) : 'sans-serif')
  const length = (name, otherwise) => (LENGTH.test(read(name)) ? read(name) : otherwise)
  const theme = {
    dark: style.colorScheme.split(/\s+/).includes('dark'),
    lang: root.lang || 'zh-CN',
    colors,
    fonts: { ui: font('--ui'), story: font('--story-font') },
    radius: { control: length('--radius-control', '10px'), card: length('--radius-card', '16px') },
  }
  kept = { key, theme }
  return theme
}

/** The --cica-* variables of a theme, by name. Self-contained: serialised with toString() into the frames. */
export function themeVars(theme) {
  const vars = {}
  for (const [name, color] of Object.entries(theme.colors)) vars['--cica-' + name.slice(2)] = color
  vars['--cica-font'] = theme.fonts.ui
  vars['--cica-font-story'] = theme.fonts.story
  vars['--cica-radius-control'] = theme.radius.control
  vars['--cica-radius-card'] = theme.radius.card
  return vars
}

/** The same as a style sheet, first in a frame's head: what the page itself says of a variable goes before it. */
export const themeSheet = theme => `:root{${Object.entries(themeVars(theme)).map(([name, value]) => `${name}:${value}`).join(';')}}`
