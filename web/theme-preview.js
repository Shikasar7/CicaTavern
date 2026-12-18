// 主题预览 (plans/42): a theme worn by a sample page, for 做一套主题 (web/theme-maker.js shows this page in a frame) and for
// the pictures 工坊's 发布 takes of it. The page is made of the app's own classes and sheets; its words are made up here.
// The frame's owner calls window.themePreview.show(theme, urlOf, view) and .capture(); nothing is read from or sent anywhere.
import { t } from '/i18n.js'
import { themeCss, uiMarks, vnCss, vnMarks } from '/shared/theme-pack.js'

const root = document.documentElement
const el = (tag, cls = '', children = []) => {
  const node = document.createElement(tag)
  if (cls) node.className = cls
  node.append(...children)
  return node
}
const say = (tag, cls, text) => el(tag, cls, [text])

function page() {
  const card = (name, on) => el('li', on ? 'active' : '', [say('span', 'avatar', name.slice(0, 1)), el('span', 'item-body', [say('span', 'item-title', name)])])
  const left = el('aside', 'pane left', [
    el('header', 'brand', [Object.assign(el('img', 'brand-mark'), { src: '/icon.png', alt: '', width: 38, height: 38 }), el('span', 'brand-line', [say('span', 'brand-name', 'CicaTavern')]), say('span', 'brand-sub', t`用自己的 API 游玩角色卡`)]),
    say('button', 'import', t`创意工坊`),
    el('div', 'section-title row card-heading', [say('span', '', t`角色卡`), say('button', 'btn small ghost', t`图库`)]),
    el('ul', 'card-list', [card(t`雨巷书店`, true), card(t`山中来信`), card(t`夜航船`)]),
    el('div', 'section-title row', [say('span', '', t`对话`), say('button', 'btn small', t`新对话`)]),
    el('ul', 'chat-list', [card(t`第一夜`, true)]),
    el('footer', 'pane-foot', [say('button', 'foot-btn', t`设置`), say('button', 'foot-btn theme', t`主题`)]),
  ])
  const story = el('div', 'msg-body story')
  for (const [before, quote, after] of [
    [t`雨还没停。她把伞靠在门边，抖了抖袖口上的水，抬头看了你一眼。`, t`“你也是来避雨的？”`, ''],
    [t`柜台后面的灯晃了一下。`, t`“书随便看，”`, t`她把茶杯往你这边推了推，“茶要趁热。”`],
  ]) story.append(el('p', '', [before, say('span', 'q', quote), after]))
  const stage = el('main', 'stage', [
    el('div', 'topbar', [say('div', 'topbar-title', t`雨巷书店 · 第一夜`), say('button', 'pill', t`剧本`), say('button', 'pill', t`记忆`)]),
    el('div', 'reader', [
      el('div', 'transcript', [
        el('article', 'msg assistant', [el('div', 'msg-head', [say('span', 'name', t`店主`)]), story]),
        el('article', 'msg user', [el('div', 'msg-body', [say('p', '', t`我接过茶杯，说了声谢谢。`)])]),
      ]),
      novel(),
    ]),
    el('form', 'composer', [el('div', 'composer-box', [Object.assign(document.createElement('textarea'), { rows: 1, placeholder: t`写下你的行动或对白…` }), say('button', 'btn primary', t`发送`)])]),
  ])
  const right = el('aside', 'pane right', [
    el('section', 'panel', [say('h3', 'panel-head', t`状态`), say('p', '', t`地点：雨巷尽头的旧书店`), say('p', 'muted', t`次要文字 · 三分钟前`)]),
    el('section', 'panel', [el('div', 'row', [say('button', 'btn primary', t`确定`), say('button', 'btn', t`取消`), say('button', 'btn ghost', t`更多`)])]),
  ])
  return el('div', 'app', [left, stage, right])
}

/** The visual novel: a line being said, or the choices up (view.part 'choices'). */
function novel() {
  const hudRow = (label, value, percent) => {
    const fill = document.createElement('i')
    fill.style.width = `${percent}%`
    return el('div', 'vn-hud-row', [say('span', 'vn-hud-label', label), el('span', 'vn-hud-bar', [fill]), say('b', 'vn-hud-value', value)])
  }
  const choice = (n, text, risk = '') => el('div', 'vn-choice-row', [
    el('button', 'vn-choice', [say('span', 'vn-choice-n', String(n)), say('span', 'vn-choice-text', text), ...(risk ? [say('span', 'choice-risk risky', risk)] : [])]),
    say('button', 'vn-choice-edit', '✎'),
  ])
  const figure = el('div', 'tp-figure')
  figure.innerHTML = '<svg viewBox="0 0 200 420" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><path fill="#3b3a4a" d="M100 24c30 0 46 22 46 52 0 24-9 40-18 50 34 10 56 34 62 84l10 210H0l10-210c6-50 28-74 62-84-9-10-18-26-18-50 0-30 16-52 46-52Z"/><path fill="#e9cdb8" d="M100 48c20 0 30 14 30 34s-12 40-30 40-30-20-30-40 10-34 30-34Z"/></svg>'
  const box = el('div', 'vn-box', [
    say('div', 'vn-name', t`店主`),
    el('div', 'vn-text story', [el('p', '', [say('span', 'q', t`“你也是来避雨的？那就进来坐一会儿吧，茶刚泡好。”`)])]),
    el('div', 'vn-quickbar', [['log', t`回看`], ['auto', t`自动`], ['skip', t`跳过`], ['save', t`存档`]].map(([op, word]) => {
      const button = say('button', 'vn-btn', word)
      button.dataset.op = op
      return button
    })),
  ])
  box.dataset.kind = 'dialogue'
  const menu = el('div', 'vn-menu', [
    el('div', 'vn-menu-head', [say('b', '', t`行动`)]),
    el('div', 'vn-menu-list', [choice(1, t`在窗边坐下，听雨`), choice(2, t`问起墙上那张旧照片`), choice(3, t`趁她转身，翻开柜台上的账本`, t`有风险`)]),
  ])
  const hud = el('div', 'vn-hud-wrap', [el('div', 'vn-hud', [el('div', 'vn-hud-view', [el('div', 'vn-hud-page now', [hudRow(t`好感`, '63', 63), hudRow(t`体力`, '46', 46)])])])])
  hud.dataset.layout = 'list'
  const time = el('div', 'time-box', [say('span', 'time-box-text', t`黄昏 · 第三天`)])
  return el('div', 'vn has-picture', [
    el('div', 'vn-bg tp-scene'), figure,
    el('div', 'vn-corner', [el('div', 'vn-sign', [time]), hud]),
    el('div', 'vn-controls', [say('button', 'vn-btn on', t`朗读`), say('button', 'vn-btn vn-menu-btn', t`界面`)]),
    menu, box,
  ])
}

function sheet(id, css) {
  const tag = document.getElementById(id) ?? document.head.appendChild(Object.assign(document.createElement('style'), { id }))
  tag.textContent = css
}

/**
 * @param theme - { ui, vn } as shared/theme-pack.js cleans them; @param urlOf - a picture's name → its address.
 * @param view - { part: 'ui' | 'vn' | 'choices', dark }
 */
async function show({ ui, vn }, urlOf, { part = 'ui', dark = false } = {}) {
  const mode = dark ? 'dark' : 'light'
  root.dataset.theme = mode
  root.dataset.lookTone = mode
  const walled = Boolean(ui?.wall[mode])
  sheet('theme-css', ui ? themeCss(ui, { urlOf, opacity: walled ? ui.wall.opacity / 100 : 0 }) : '')
  if (ui) Object.assign(root.dataset, { style: 'theme', t: uiMarks(ui, walled) })
  else {
    delete root.dataset.style
    delete root.dataset.t
  }
  const base = vn?.base ?? 'plain'
  if (base === 'ink' && !root.dataset.painted) {
    root.dataset.painted = ''
    await import('/look-ink.js').then(ink => ink.paintTextures(root)).catch(() => {})
  }
  Object.assign(root.dataset, { look: base, lookPalette: vn?.palette ?? '', lookName: vn?.nameAt || 'in' })
  sheet('vn-theme', vn ? vnCss(vn, { urlOf }) : '')
  if (vn) root.dataset.v = vnMarks(vn)
  else delete root.dataset.v
  const novelOn = part !== 'ui'
  const view = document.querySelector('.vn')
  view.hidden = !novelOn
  view.classList.toggle('choosing', part === 'choices')
  document.querySelector('.stage').classList.toggle('vn-on', novelOn)
  document.querySelector('.stage').classList.toggle('vn-aside', part === 'choices' && matchMedia('(orientation: landscape) and (max-height: 520px)').matches)
  document.querySelector('.vn-menu').hidden = part !== 'choices'
  for (const node of document.querySelectorAll('.composer, .pane')) node.hidden = novelOn
  view.style.setProperty('--vn-below', `${view.clientHeight - document.querySelector('.vn-box').offsetTop + 10}px`)
}

/**
 * The sheets' rules as they are in force here, as text. What depends on the window is settled first: a picture drawn from an SVG
 * answers media queries, and measures vw and vmin, by a size of its own.
 */
function rulesFor(rules) {
  const unit = { vw: innerWidth, vh: innerHeight, dvh: innerHeight, vmin: Math.min(innerWidth, innerHeight), vmax: Math.max(innerWidth, innerHeight) }
  let css = ''
  for (const rule of rules) {
    if (rule instanceof CSSFontFaceRule) continue
    if (rule instanceof CSSMediaRule) css += matchMedia(rule.media.mediaText).matches ? rulesFor(rule.cssRules) : ''
    else css += `${rule.cssText}\n`
  }
  return css.replace(/(\d*\.?\d+)(dvh|vw|vh|vmin|vmax)\b/g, (_, n, of) => `${(n * unit[of]) / 100}px`)
}

/** An image on the page as data, small. */
function small(image) {
  const canvas = Object.assign(document.createElement('canvas'), { width: 76, height: 76 })
  canvas.getContext('2d').drawImage(image, 0, 0, 76, 76)
  return canvas.toDataURL()
}

// A window behind another is not drawn at all, and an agent asks for its pictures from just there: not waited for long.
const drawn = () => new Promise(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(resolve))
  setTimeout(resolve, 400)
})

/**
 * What shows now as a picture (a JPEG data URL). The page is written into an SVG with the sheets' rules in it, as
 * look-capture.js does for a status bar: such a picture may fetch nothing, so a theme's pictures have to be data URLs.
 */
async function capture() {
  await document.fonts?.ready
  await drawn()
  const [width, height] = [innerWidth, innerHeight]
  const copy = root.cloneNode(true)
  for (const node of copy.querySelectorAll('script, head')) node.remove()
  copy.setAttribute('style', `${root.getAttribute('style') ?? ''};display:block;width:${width}px;height:${height}px;overflow:hidden`)
  // The app's mark, the one picture here that is an address.
  const marks = document.querySelectorAll('img')
  copy.querySelectorAll('img').forEach((image, i) => image.setAttribute('src', small(marks[i])))
  let css = ''
  for (const one of document.styleSheets) css += rulesFor(one.cssRules)
  // Inside the picture the root is the <svg>: what is said of the page's root goes to the <html> written into it, no weaker.
  // Nothing moves in a picture, and the page's colour is under it already (below): on the body it would hide the theme's own picture.
  css = `${css.replaceAll(':root', 'html:not(._)')}\n*, ::before, ::after { animation: none !important; transition: none !important; } body { background: none !important; }`
  const html = new XMLSerializer().serializeToString(copy)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><style>${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style><foreignObject width="100%" height="100%">${html}</foreignObject></svg>`
  const image = new Image()
  await new Promise((resolve, reject) => {
    image.onload = resolve
    image.onerror = () => reject(new Error('the sample page could not be drawn'))
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  })
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const g = canvas.getContext('2d')
  g.fillStyle = getComputedStyle(document.body).backgroundColor
  g.fillRect(0, 0, width, height)
  g.drawImage(image, 0, 0)
  return canvas.toDataURL('image/jpeg', 0.88)
}

document.body.append(page())
window.themePreview = { show, capture }
window.dispatchEvent(new Event('preview-ready'))
