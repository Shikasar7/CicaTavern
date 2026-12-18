// 做一套主题 (plans/42): the window a theme is made or changed in. On the left what can be set (numbers, colours, pictures:
// shared/theme-pack.js), on the right a sample page wearing it (web/theme-preview.html, in a frame). Nothing is kept until
// 保存. Opened from 主题 → 我的主题; `themeShots` takes the pictures 工坊's 发布 shows.
import { lang, t } from '/i18n.js'
import { lookNames, namePlaces, paletteNames } from '/game-look.js'
import { PALETTE_KEYS, paletteIssues } from '/shared/appearance.js'
import { LOOKS, PALETTES } from '/shared/look.js'
import { FRAME_NUMBERS, PART_NUMBERS, THEME_LIMITS, THEME_PARTS, UI_NUMBERS, cleanTheme, themePictures, themeVnIssues } from '/shared/theme-pack.js'

const FONT_NAMES = () => ({ '': t`不改`, song: t`宋体`, hei: t`黑体`, kai: t`楷体`, fang: t`仿宋` })
const MOTION_NAMES = () => ({ '': t`照底子`, none: t`没有`, soft: t`柔和`, spring: t`回弹` })
const PART_NAMES = () => ({ box: t`对话框`, name: t`名牌`, choice: t`行动选项`, hud: t`数值卡和按钮` })
// What a part starts as once it is dressed: dark paper, warm light, so it can be seen at once that it changed.
const PART_START = {
  box: { fill: '#17181d', ink: '#f5f2ea', accent: '#e6c089', edge: '#e6c089' },
  name: { fill: '#e6c089', ink: '#17181d', accent: '#17181d', edge: '#e6c089', solid: 100 },
  choice: { fill: '#17181d', ink: '#f5f2ea', accent: '#e6c089', edge: '#6b665c' },
  hud: { fill: '#17181d', ink: '#f5f2ea', accent: '#e6c089', edge: '#6b665c', solid: 80 },
}
const SIZES = { wide: [1280, 800], phone: [390, 800] }
// The longest side of a picture behind the page, and of one round a part.
const SIDES = { wall: 2560, frame: 900 }

const usual = ranges => Object.fromEntries(Object.entries(ranges).map(([key, range]) => [key, range[2]]))
/** The page as it is, as a theme: its numbers change nothing yet. */
const plainUi = palettes => ({ ...structuredClone(palettes), ...usual(UI_NUMBERS), float: false, font: '', story: '', wall: { light: '', dark: '', opacity: 60 } })
const plainPart = part => ({ ...usual(PART_NUMBERS), ...PART_START[part], frame: null })

/** The sample page in a frame; `ready`: what it can be asked (theme-preview.js). */
function previewFrame(el, [width, height]) {
  const frame = el('iframe', { src: `/theme-preview.html?lang=${lang}`, title: t`主题预览`, width: String(width), height: String(height), tabindex: '-1', style: 'border:0' })
  const ready = new Promise((resolve, reject) => {
    frame.addEventListener('load', () => {
      const inside = frame.contentWindow
      if (inside.themePreview) return resolve(inside.themePreview)
      inside.addEventListener('preview-ready', () => resolve(inside.themePreview), { once: true })
      setTimeout(() => reject(new Error(t`预览打不开，关掉再试一次`)), 15000)
    }, { once: true })
  })
  ready.catch(() => {})
  return { frame, ready }
}

/** 工坊's preview pictures from a theme's file: the page light and dark, the visual novel and its choices, a phone; as many as the theme has parts for. */
export async function themeShots(el, file) {
  const given = file.pictures ?? {}
  const theme = cleanTheme(file, name => (Object.hasOwn(given, name) ? name : ''))
  if (!theme) throw new Error(t`这套主题画不出来`)
  const wanted = {
    wide: [
      ...(theme.ui ? [{ part: 'ui', dark: false }, { part: 'ui', dark: true }] : []),
      ...(theme.vn ? [{ part: 'vn', dark: true }, { part: 'choices', dark: true }] : []),
    ],
    phone: [{ part: theme.vn ? 'vn' : 'ui', dark: false }],
  }
  const host = el('div', { style: 'position:fixed;left:-20000px;top:0', 'aria-hidden': 'true' })
  document.body.append(host)
  try {
    const out = []
    for (const [size, views] of Object.entries(wanted)) {
      const { frame, ready } = previewFrame(el, SIZES[size])
      host.replaceChildren(frame)
      const preview = await ready
      for (const view of views) {
        await preview.show(theme, name => given[name], view)
        out.push(await preview.capture())
      }
    }
    return out
  } finally {
    host.remove()
  }
}

/** A picture file → a data URL within `most` bytes. WebP, as it keeps the clear parts of a frame clear. */
async function pictureData(file, side, most) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error(t`读不出这张图片，换一张 PNG、JPG 或 WebP 试试`) })
  try {
    for (let scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height)); ; scale *= 0.8) {
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.round(bitmap.width * scale)), height: Math.max(1, Math.round(bitmap.height * scale)) })
      canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      // A browser that cannot write WebP gives a PNG instead: as clear, and heavier.
      const url = canvas.toDataURL('image/webp', 0.88)
      if (url.length * 0.75 <= most) return url
    }
  } finally {
    bitmap.close()
  }
}

/**
 * @param id - a theme of 我的主题 to change; none: a new one.
 * @param agent - with 让 agent 来改 on from the start.
 * @param palettes - { light, dark }: the page's colours now, what a new theme starts from.
 * @param styles - [{ id, name, light, dark }]: the app's styles, to start from one of them.
 * @param keyNames - what each of the twelve colours paints, in words.
 * @param look - the visual novel's look now ({ look, palette }).
 * @param onSaved - (the saved theme) → …
 */
export async function openThemeMaker({ api, el, toast, guard, copyText, id = '', agent = false, palettes, styles, keyNames, look, onSaved }) {
  const given = id ? await api(`/api/themes/${encodeURIComponent(id)}/file`) : null
  const pictures = { ...given?.pictures }
  const draft = { name: given?.name ?? '', ...(given ? cleanTheme(given, name => (Object.hasOwn(pictures, name) ? name : '')) : { ui: plainUi(palettes), vn: null }) }
  // A part taken off and put back is as it was left.
  const aside = {}
  const view = { part: draft.ui ? 'ui' : 'vn', dark: false, size: innerWidth < 780 ? 'phone' : 'wide' }
  let touched = false
  let link = null // 让 agent 来改: lent to an agent while it stands (agentLink)
  let nextPicture = 1

  const dialog = el('dialog', { class: 'dialog theme-maker', 'aria-label': t`做一套主题` })
  const side = el('div', { class: 'tm-side' })
  const stage = el('div', { class: 'tm-stage' })
  const bar = el('div', { class: 'tm-view-bar' })
  const clean = () => cleanTheme(draft, name => (Object.hasOwn(pictures, name) ? name : ''))

  // ─── The preview ──────────────────────────────────────────────────
  let shown = null
  function fit() {
    const [width, height] = SIZES[view.size]
    const scale = Math.min(stage.clientWidth / width, stage.clientHeight / height)
    if (!shown || !(scale > 0)) return
    shown.frame.style.transform = `scale(${scale}) translateX(-50%)`
    shown.frame.style.top = `${Math.max(0, (stage.clientHeight - height * scale) / 2)}px`
  }
  let drawing = false
  let again = false
  /** Draws what is set now; asked again meanwhile, once more after. */
  async function draw() {
    again = true
    if (drawing) return
    drawing = true
    try {
      while (again) {
        again = false
        if (shown?.size !== view.size) {
          shown = { size: view.size, ...previewFrame(el, SIZES[view.size]) }
          stage.replaceChildren(shown.frame)
          fit()
        }
        const preview = await shown.ready
        await preview.show(clean() ?? { ui: null, vn: null }, name => pictures[name], view)
      }
    } catch (error) {
      toast(error.message)
    } finally {
      drawing = false
    }
  }
  const changed = () => {
    touched = true
    draw()
    link?.changed()
  }
  const redraw = () => {
    drawSide()
    changed()
  }

  const segment = (label, options, value, pick) => el('div', { class: 'seg', role: 'group', 'aria-label': label }, options.map(([key, name]) => el('button', { type: 'button', 'aria-pressed': String(key === value), text: name, onclick: () => pick(key) })))
  function drawBar() {
    const set = patch => {
      Object.assign(view, patch)
      drawBar()
      draw()
      // What is set is what is looked at: its part, and the twelve colours of its mode.
      if ('part' in patch || 'dark' in patch) drawSide()
    }
    bar.replaceChildren(
      segment(t`看哪里`, [['ui', t`应用界面`], ['vn', t`视觉小说`], ['choices', t`选项`]], view.part, part => set({ part })),
      segment(t`明暗`, [[false, t`浅色`], [true, t`深色`]], view.dark, dark => set({ dark })),
      segment(t`屏幕`, [['wide', t`电脑`], ['phone', t`手机`]], view.size, size => set({ size })),
    )
  }

  // ─── What can be set ──────────────────────────────────────────────
  const row = (label, ...content) => el('label', { class: 'tm-row' }, [el('span', { text: label }), ...content])
  const wide = (label, content) => el('div', { class: 'tm-row' }, [el('span', { text: label }), el('div', { class: 'wide' }, content)])
  const hint = text => el('p', { class: 'hint', text })
  const tick = (label, on, set) => el('label', { class: 'front-check' }, [el('input', { type: 'checkbox', checked: on, 'aria-label': label, onchange: event => set(event.target.checked) }), el('span', { text: label })])
  function slider(label, holder, key, [min, max], unit = '') {
    const said = el('output', { text: `${holder[key]}${unit}` })
    return row(label, el('input', { type: 'range', min: String(min), max: String(max), value: String(holder[key]), 'aria-label': label, oninput: event => {
      holder[key] = Number(event.target.value)
      said.textContent = `${holder[key]}${unit}`
      changed()
    } }), said)
  }
  const choose = (label, holder, key, options) => row(label, el('select', { 'aria-label': label, onchange: event => {
    holder[key] = event.target.value
    changed()
  } }, Object.entries(options).map(([value, text]) => el('option', { value, text, selected: value === (holder[key] ?? '') }))))
  const colour = (label, holder, key, then = () => {}) => el('label', { class: 'tm-color' }, [el('input', { type: 'color', value: holder[key], 'aria-label': label, oninput: event => {
    holder[key] = event.target.value
    then()
    changed()
  } }), el('span', { text: label })])

  /** A picture's row: its small copy, 换 and 去掉. `set(name)`: '' takes it off. */
  function pictureRow(label, name, kind, set) {
    const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true, onchange: guard(async event => {
      const [picked] = event.target.files
      event.target.value = ''
      if (!picked) return
      const url = await pictureData(picked, SIDES[kind], THEME_LIMITS[kind])
      let free
      do free = `picture-${nextPicture++}`
      while (Object.hasOwn(pictures, free))
      pictures[free] = url
      set(free)
      redraw()
    }) })
    return wide(label, [
      name ? el('img', { class: 'tm-thumb', src: pictures[name], alt: '' }) : null,
      el('button', { type: 'button', class: 'btn small', text: name ? t`换一张` : t`选图片`, onclick: () => file.click() }),
      name ? el('button', { type: 'button', class: 'btn small ghost', text: t`去掉`, onclick: () => { set(''); redraw() } }) : null,
      file,
    ].filter(Boolean))
  }

  function uiPart() {
    const { ui } = draft
    const mode = view.dark ? 'dark' : 'light'
    const issues = el('ul', { class: 'tm-issues' })
    const tell = () => issues.replaceChildren(...paletteIssues(ui[mode]).map(issue => el('li', { text: t`${keyNames[issue.key]}在${keyNames[issue.on]}上对比度 ${issue.ratio}，要 ${issue.need} 以上才好认` })))
    tell()
    const start = el('select', { 'aria-label': t`从现成的配色开始`, onchange: event => {
      const style = styles.find(one => one.id === event.target.value)
      if (!style) return
      // Only the one being dressed, as everything else here: the other may be the one already made to liking.
      ui[mode] = { ...style[mode] }
      redraw()
    } }, [el('option', { value: '', text: t`选一套…` }), ...styles.map(one => el('option', { value: one.id, text: one.name }))])
    return [
      el('fieldset', {}, [
        el('legend', { text: view.dark ? t`颜色：深色` : t`颜色：浅色` }),
        row(t`从现成的开始`, start),
        hint(t`浅色、深色各一套。预览切到哪一种，这里调的就是哪一种。`),
        el('div', { class: 'tm-colors' }, PALETTE_KEYS.map(key => colour(keyNames[key], ui[mode], key, tell))),
        issues,
      ]),
      el('fieldset', {}, [
        el('legend', { text: t`材质和形状` }),
        wide('', [tick(t`两侧的栏浮起来`, ui.float, on => { ui.float = on; changed() })]),
        slider(t`不透明度`, ui, 'solid', UI_NUMBERS.solid, '%'),
        slider(t`背后模糊`, ui, 'blur', UI_NUMBERS.blur),
        slider(t`圆角`, ui, 'round', UI_NUMBERS.round, '%'),
        slider(t`边线粗细`, ui, 'line', UI_NUMBERS.line),
        slider(t`阴影`, ui, 'shadow', UI_NUMBERS.shadow, '%'),
        slider(t`高光`, ui, 'gloss', UI_NUMBERS.gloss, '%'),
        hint(t`调得太透、字看不清时，应用会自动把底色加厚到看得清。`),
      ]),
      el('fieldset', {}, [
        el('legend', { text: t`背景图` }),
        pictureRow(t`浅色`, ui.wall.light, 'wall', name => { ui.wall.light = name }),
        pictureRow(t`深色`, ui.wall.dark, 'wall', name => { ui.wall.dark = name }),
        ui.wall.light || ui.wall.dark ? slider(t`图的浓淡`, ui.wall, 'opacity', [5, 100], '%') : null,
      ].filter(Boolean)),
      el('fieldset', {}, [
        el('legend', { text: t`字体` }),
        choose(t`应用界面`, ui, 'font', FONT_NAMES()),
        choose(t`正文`, ui, 'story', FONT_NAMES()),
        hint(t`用的是每台设备自己有的字体，没有的用宋体代替。自己在「主题 → 字体」里选过的，以选的为准。`),
      ]),
    ]
  }

  function vnPart() {
    const { vn } = draft
    const places = namePlaces()
    const issues = el('ul', { class: 'tm-issues' })
    const tell = () => issues.replaceChildren(...themeVnIssues(clean()?.vn).map(({ part, ratio }) => el('li', { text: t`${PART_NAMES()[part]}：字和底色太接近（对比度 ${ratio}），会自动换成黑字或白字` })))
    tell()
    const base = el('select', { 'aria-label': t`从哪套改`, onchange: event => {
      Object.assign(vn, { base: event.target.value, palette: PALETTES[event.target.value][0] ?? '', nameAt: '' })
      redraw()
    } }, LOOKS.map(key => el('option', { value: key, text: lookNames()[key], selected: key === vn.base })))
    const colours = paletteNames()
    function dressed(part) {
      const one = vn[part]
      const frame = one?.frame
      const head = el('legend', {}, [tick(PART_NAMES()[part], Boolean(one), on => {
        if (!on) aside[part] = one
        vn[part] = on ? aside[part] ?? plainPart(part) : null
        redraw()
      })])
      if (!one) return el('fieldset', {}, [head, hint(t`现在照底子的样子。勾上就能换颜色、边框和圆角。`)])
      return el('fieldset', {}, [
        head,
        el('div', { class: 'tm-colors' }, [
          colour(t`底色`, one, 'fill', tell), colour(t`字的颜色`, one, 'ink', tell),
          part === 'name' ? null : colour(t`强调色`, one, 'accent'),
          frame ? null : colour(t`边线`, one, 'edge'),
        ].filter(Boolean)),
        slider(t`不透明度`, one, 'solid', PART_NUMBERS.solid, '%'),
        slider(t`背后模糊`, one, 'blur', PART_NUMBERS.blur),
        ...(frame ? [] : [slider(t`圆角`, one, 'round', PART_NUMBERS.round), slider(t`边线粗细`, one, 'line', PART_NUMBERS.line), slider(t`阴影`, one, 'shadow', PART_NUMBERS.shadow, '%')]),
        pictureRow(t`边框图`, frame?.picture ?? '', 'frame', name => { one.frame = name ? { ...usual(FRAME_NUMBERS), repeat: 'stretch', ...frame, picture: name } : null }),
        ...(frame ? [slider(t`切多少`, frame, 'slice', FRAME_NUMBERS.slice, '%'), slider(t`画多宽`, frame, 'size', FRAME_NUMBERS.size), slider(t`底色伸进去`, frame, 'under', FRAME_NUMBERS.under, '%'), choose(t`四边怎么铺`, frame, 'repeat', { stretch: t`拉伸`, round: t`重复` })] : [hint(t`边框图按九宫格切：四角不变形，四边拉伸，中间用上面的底色。`)]),
      ])
    }
    return [
      el('fieldset', {}, [
        el('legend', { text: t`底子` }),
        row(t`从哪套改`, base),
        PALETTES[vn.base].length ? choose(t`底子的配色`, vn, 'palette', Object.fromEntries(PALETTES[vn.base].map(key => [key, colours[key]]))) : null,
        vn.base === 'glass' ? choose(t`角色名`, vn, 'nameAt', { '': places.in, side: places.side, out: places.out }) : null,
        wide('', [tick(t`对话框贴底铺满`, vn.bar === true, on => { vn.bar = on; changed() })]),
        choose(t`正文字体`, vn, 'font', FONT_NAMES()),
        choose(t`选项动效`, vn, 'motion', MOTION_NAMES()),
        hint(t`排法、战斗和掷骰照底子来。视觉小说不分浅色深色。`),
        issues,
      ].filter(Boolean)),
      ...THEME_PARTS.map(dressed),
      vn.box ? el('fieldset', {}, [
        el('legend', {}, [tick(t`对白单独一种颜色`, Boolean(vn.quote), on => { vn.quote = on ? vn.box.accent : ''; redraw() })]),
        vn.quote ? el('div', { class: 'tm-colors' }, [colour(t`对白`, vn, 'quote')]) : hint(t`现在用对话框的强调色。`),
      ]) : null,
    ].filter(Boolean)
  }

  let sidePart = ''
  function drawSide() {
    const top = side.scrollTop
    const whole = (key, label, make) => tick(label, Boolean(draft[key]), on => {
      if (!on) aside[key] = draft[key]
      draft[key] = on ? aside[key] ?? make() : null
      // What was just put on is what is looked at.
      if (on) view.part = key
      drawBar()
      redraw()
    })
    side.replaceChildren(
      agentBox,
      wide(t`这套主题包括`, [
        whole('ui', t`应用界面`, () => plainUi(palettes)),
        whole('vn', t`视觉小说`, () => ({ base: look.look, palette: look.palette ?? '', nameAt: '', bar: false, quote: '', font: '', motion: '', box: plainPart('box'), name: null, choice: null, hud: null })),
      ]),
      ...(draft.ui || draft.vn ? [] : [hint(t`至少勾一样。`)]),
      ...(view.part === 'ui' ? draft.ui ? uiPart() : [hint(t`没有勾「界面」：换上这套主题时界面不变。`)] : draft.vn ? vnPart() : [hint(t`没有勾「视觉小说」：换上这套主题时视觉小说不变。`)]),
    )
    side.scrollTop = sidePart === view.part ? top : 0
    sidePart = view.part
  }

  // ─── 让 agent 来改 (server/theme-link.mjs) ─────────────────────────
  const agentBox = el('fieldset', { class: 'tm-agent' })
  /** What the link says of itself: off, waiting for the agent, or what it did last. */
  function drawAgent(say = '') {
    agentBox.replaceChildren(
      el('legend', { text: t`让 agent 来改` }),
      ...(link ? [
        el('p', { class: 'tm-agent-state', role: 'status', text: say || t`等 agent 连上来。把下面的说明复制给它，再说说你想要什么样子。` }),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'btn small primary', text: t`复制连接说明`, onclick: guard(() => copyText(link.words)) }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`换回连接前的样子`, onclick: () => link.back() }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`断开`, onclick: () => link.close() }),
        ]),
        hint(t`它改的马上显示在预览里，你也可以同时改。满意了点「保存」，不点就不会留下。关掉这个窗口，连接就断开。`),
      ] : [
        say ? el('p', { class: 'tm-agent-state', role: 'status', text: say }) : null,
        hint(t`用 Claude Code、Codex 这类装在这台电脑上的 agent：它能读和改正在编辑的这一套主题，还能截图自己看效果。`),
        el('button', { type: 'button', class: 'btn small', text: t`连接 agent…`, onclick: guard(openLink) }),
      ].filter(Boolean)),
    )
  }

  /** The draft as the server is told it; a picture it has is said by `true`. */
  const told = known => ({
    name: draft.name, ...(draft.ui ? { ui: draft.ui } : {}), ...(draft.vn ? { vn: draft.vn } : {}),
    pictures: Object.fromEntries(themePictures(clean()).map(({ name }) => [name, known.get(name) === pictures[name] ? true : pictures[name]])),
  })
  // Reapply only fields edited since the last shared revision. A local edit wins a tie,
  // including when the agent removed the part the player is still editing.
  const merged = (base, local, remote) => {
    if (JSON.stringify(local) === JSON.stringify(base)) return remote
    if (!local || !base || !remote || typeof local !== 'object') return local
    const out = { ...remote }
    for (const key of Object.keys(local)) out[key] = merged(base[key], local[key], remote[key])
    return out
  }
  const wear = ({ draft: next, pictures: given }) => {
    Object.assign(draft, { name: next.name, ui: next.ui ?? null, vn: next.vn ?? null })
    for (const [one, url] of Object.entries(given)) if (url !== true) pictures[one] = url
    if (name.value !== draft.name) name.value = draft.name
  }

  async function openLink() {
    if (!clean()) return toast(t`至少做「界面」和「视觉小说」里的一样`)
    const before = { draft: structuredClone(draft), pictures: { ...pictures } }
    const initial = told(new Map())
    const { id: linkId, token, rev: first, url } = await api('/api/theme-link', { method: 'POST', body: { json: initial } })
    const at = `/api/theme-link/${linkId}`
    let rev = first
    let known = new Map(Object.entries(initial.pictures))
    let base = before.draft
    let sending = null
    const dirty = () => draft.name !== base.name || JSON.stringify(draft.ui) !== JSON.stringify(base.ui) || JSON.stringify(draft.vn) !== JSON.stringify(base.vn)
    let timer = 0
    let shots = null
    const mine = {
      words: t`请帮我改 CicaTavern 里正在编辑的这套主题。\n\n先读说明，再照说明改：\ncurl -s -H "Authorization: Bearer ${token}" ${url}\n\n每个请求都带上这个口令。改完自己截图看看效果，再告诉我改了什么。\n\n我想要的样子：`,
      /** The player changed something: sent when they pause. */
      changed() {
        clearTimeout(timer)
        timer = setTimeout(async () => {
          if (link !== mine || sending || !clean()) return
          const sent = structuredClone(draft)
          const json = told(known)
          const used = new Map(Object.keys(json.pictures).map(key => [key, pictures[key]]))
          sending = api(at, { method: 'PUT', body: { rev, json } }).catch(() => null)
          const answer = await sending
          sending = null
          if (link !== mine) return
          if (!answer) return toast(t`草稿还没有同步给 agent。请检查连接和图片大小，再改一次或重新连接。`)
          // A late edit stays local until the poll brings the revision to merge it onto.
          if (answer.late) return
          rev = answer.rev
          base = sent
          known = used
          if (dirty()) mine.changed()
        }, 300)
      },
      back() {
        wear(structuredClone(before))
        if (draft[view.part === 'ui' ? 'ui' : 'vn'] === null) view.part = draft.ui ? 'ui' : 'vn'
        drawBar()
        redraw()
      },
      close(say = '') {
        if (link !== mine) return
        link = null
        clearTimeout(timer)
        shots?.remove()
        api(at, { method: 'DELETE' }).catch(() => {})
        drawAgent(say)
      },
    }
    /** A picture for the agent, taken in frames of its own: what the player looks at stays. */
    async function shoot({ part, mode, size }) {
      if (!shots) {
        shots = el('div', { style: 'position:fixed;left:-20000px;top:0', 'aria-hidden': 'true' })
        shots.frames = {}
        document.body.append(shots)
      }
      if (!shots.frames[size]) {
        shots.frames[size] = previewFrame(el, SIZES[size])
        shots.append(shots.frames[size].frame)
      }
      const framed = shots.frames[size]
      const preview = await framed.ready
      await preview.show(clean(), one => pictures[one], { part, dark: mode === 'dark' })
      return preview.capture()
    }
    link = mine
    if (dirty()) mine.changed()
    drawAgent()
    let after = 0
    while (link === mine) {
      let news
      try {
        news = await api(`${at}/next?after=${after}`)
      } catch (error) {
        if (error.status === 410) return mine.close(t`连接断开了，要再连就重新点一次。`)
        // The service is restarting, or the network of a phone came and went: asked again a little later.
        await new Promise(resolve => setTimeout(resolve, 1500))
        continue
      }
      if (link !== mine) return
      for (const message of news.messages) {
        after = message.n
        if (message.type === 'draft') {
          // A successful PUT may already be in this revision even if its response came second.
          if (sending) await sending
          if (link !== mine) return
          if (message.rev <= rev) continue
          clearTimeout(timer)
          wear({ draft: merged(base, draft, message.draft), pictures: message.pictures })
          base = structuredClone(message.draft)
          rev = message.rev
          known = new Map(Object.keys(message.pictures).map(key => [key, pictures[key]]))
          if (dirty()) mine.changed()
          touched = true
          // The part looked at was taken off: the other one.
          if (draft[view.part === 'ui' ? 'ui' : 'vn'] === null) view.part = draft.ui ? 'ui' : 'vn'
          drawBar()
          drawSide()
          draw()
        } else if (message.type === 'shot') {
          const image = await shoot(message.view).catch(error => ({ error: error.message }))
          await api(`${at}/shot`, { method: 'POST', body: { shot: message.id, ...(typeof image === 'string' ? { image } : image) } }).catch(() => {})
        }
      }
      if (news.called) drawAgent(news.count ? t`agent 已连上，改了 ${news.count} 次。` : t`agent 已连上，正在看。`)
    }
  }

  // ─── Keeping it ───────────────────────────────────────────────────
  const name = el('input', { type: 'text', maxlength: String(THEME_LIMITS.name), value: draft.name, placeholder: t`给主题起个名字`, 'aria-label': t`主题名`, oninput: event => {
    draft.name = event.target.value
    touched = true
    link?.changed()
  } })
  const keep = asNew => guard(async () => {
    const theme = clean()
    if (!theme) return toast(t`至少做「界面」和「视觉小说」里的一样`)
    if (!draft.name.trim()) {
      name.focus()
      return toast(t`先给主题起个名字`)
    }
    const used = Object.fromEntries(themePictures(theme).map(one => [one.name, pictures[one.name]]))
    const json = { format: 'cicatavern-theme', version: 1, name: draft.name.trim(), ...(theme.ui ? { ui: theme.ui } : {}), ...(theme.vn ? { vn: theme.vn } : {}), pictures: used }
    const buttons = [...dialog.querySelectorAll('.tm-foot button')]
    for (const button of buttons) button.disabled = true
    try {
      const saved = id && !asNew ? await api(`/api/themes/${encodeURIComponent(id)}`, { method: 'PUT', body: { json } }) : await api('/api/themes', { method: 'POST', body: { json } })
      dialog.close()
      await onSaved(saved)
    } finally {
      for (const button of buttons) button.disabled = false
    }
  })
  const leave = () => {
    if (!touched || confirm(t`还没保存，改的会丢掉。确定关掉吗？`)) dialog.close()
  }
  dialog.append(
    el('div', { class: 'tm-head' }, [el('h2', { text: id ? t`修改主题` : t`做一套主题` }), name, el('span', { class: 'tm-space' }), el('button', { type: 'button', class: 'btn small', text: t`关闭`, onclick: leave })]),
    side,
    el('div', { class: 'tm-view' }, [bar, stage]),
    el('div', { class: 'tm-foot' }, [
      hint(t`主题只有颜色、数值和图片，不带代码。存好后在「我的主题」里换上、导出或发布到工坊。`),
      id ? el('button', { type: 'button', class: 'btn', text: t`另存一份`, onclick: keep(true) }) : null,
      el('button', { type: 'button', class: 'btn primary', text: t`保存`, onclick: keep(false) }),
    ].filter(Boolean)),
  )
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    leave()
  })
  const sizes = new ResizeObserver(fit)
  dialog.addEventListener('close', () => {
    sizes.disconnect()
    link?.close()
    dialog.remove()
  })
  document.body.append(dialog)
  dialog.showModal()
  sizes.observe(stage)
  drawBar()
  // Not where the app itself runs on a phone: no agent of the player's is there.
  agentBox.hidden = document.documentElement.dataset.edition === 'android'
  drawAgent()
  drawSide()
  draw()
  if (agent && !agentBox.hidden) agentBox.querySelector('button').click()
}
