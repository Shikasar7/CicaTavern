// @ts-check
// 状态栏外观的预览图 (plans/19 第八节 4.2): a look from 外观库 drawn on a sample bar off screen, at a phone's width and a
// computer's, and made into pictures — the same for every look, so a preview cannot show what the look does not.
// The bar is copied into an SVG picture with the page's styles and colours written into it (a picture drawn from
// SVG reads no style sheets of the page) and the look's own pictures as data; nothing is fetched from anywhere.
import { t } from '/i18n.js'
import { statusBar } from '/status.js'
import { cleanStatusSpec } from '/shared/status.js'

/** A bar of the usual kinds of thing, with values, for every look to be shown on. */
const SAMPLE = () => ({
  title: t`状态`,
  fields: [
    { path: t`主角.生命`, label: t`生命`, show: 'meter', min: 0, max: 100 },
    { path: t`主角.体力`, label: t`体力`, show: 'meter', min: 0, max: 100 },
    { path: t`主角.心情`, label: t`心情`, show: 'text' },
    { path: t`世界.地点`, label: t`地点`, show: 'text' },
    { path: t`世界.时间`, label: t`时间`, show: 'text' },
    { path: t`主角.好感`, label: t`好感`, show: 'meter', min: 0, max: 100 },
  ],
})
const SAMPLE_STATE = () => ({
  [t`主角`]: { [t`生命`]: 82, [t`体力`]: 46, [t`心情`]: t`有点紧张，但还撑得住`, [t`好感`]: 63 },
  [t`世界`]: { [t`地点`]: t`雨巷尽头的旧书店`, [t`时间`]: t`黄昏 · 第三天` },
})

/** Every rule of the page's own style sheets, as text. */
function pageCss() {
  let css = ''
  for (const sheet of document.styleSheets) {
    try {
      for (const rule of sheet.cssRules) css += `${rule.cssText}\n`
    } catch {
      // a sheet from elsewhere: none on this page, and its rules could not go into the picture anyway
    }
  }
  return css
}

/** The page's colours and other variables as they are now (they are set on :root, which the picture has not). */
function rootVars() {
  const style = getComputedStyle(document.documentElement)
  const out = []
  for (let i = 0; i < style.length; i++) {
    const name = style[i]
    if (name.startsWith('--')) out.push(`${name}:${style.getPropertyValue(name)}`)
  }
  return out.join(';')
}

const frame = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))

/**
 * One picture of the look: { skin, palette?, pictures: { token: data URL } } (外观库's file) → a PNG data URL.
 * @param width - the bar's width in CSS pixels (a phone's 390, a computer's 760).
 */
export async function captureLook(el, look, width) {
  const spec = cleanStatusSpec({ ...SAMPLE(), skin: look.skin, ...(look.palette ? { palette: look.palette } : {}) })
  if (!spec) throw new Error(t`这套外观画不出来`)
  const bar = statusBar(el, spec, SAMPLE_STATE(), { collapsible: false, remembers: false, live: false })
  const host = el('div', { class: 'status-preview', style: `position:fixed;left:-20000px;top:0;width:${width}px;padding:12px;background:var(--bg)` }, [bar])
  document.body.append(host)
  try {
    // Its own pictures, as data: the bar draws them where the look names them.
    const skinned = host.querySelector('.skinned') ?? bar
    for (const [token, url] of Object.entries(look.pictures ?? {})) if (/^data:image\//.test(url)) skinned.style.setProperty(token, `url("${url}")`)
    await document.fonts?.ready
    await frame()
    const height = Math.ceil(host.getBoundingClientRect().height)
    const html = new XMLSerializer().serializeToString(host)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width + 24}" height="${height}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="${rootVars().replace(/"/g, '&quot;')}"><style>${pageCss().replace(/</g, '\\3c ')}</style>${html.replace('position:fixed;left:-20000px;', 'position:static;')}</div></foreignObject></svg>`
    const image = new Image()
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
    await image.decode()
    const scale = 2
    const canvas = document.createElement('canvas')
    canvas.width = (width + 24) * scale
    canvas.height = height * scale
    const g = canvas.getContext('2d')
    g.scale(scale, scale)
    g.drawImage(image, 0, 0)
    return canvas.toDataURL('image/png')
  } finally {
    host.remove()
  }
}

/** Both pictures: a phone's width, then a computer's. */
export async function captureLookPair(el, look) {
  return [await captureLook(el, look, 390), await captureLook(el, look, 760)]
}
