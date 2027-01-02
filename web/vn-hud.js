// 游戏式 HUD in the visual novel mode (web/vn.js): a few of the story's
// variables in the corner, each a bar, a number or an icon (chosen per card on
// this device; by default the layout's first few numbers), a page at a time
// when there are more than fit, and what a reply changed popping up as the
// player reaches it, or the end of the reply (好感 +5, 获得：铜钥匙).
// Only reads the chat's state (web/shared/hud.js); the model is asked for nothing.
import { t } from '/i18n.js'
import { inputQuery } from '/finger.js'
import { HUD_GROUND, HUD_LINES, HUD_SHARE, HUD_SIZE, hasIcon, hudFit, hudPages, hudPicks, hudRows, hudView, iconFor, letterFor, noteIcon, pageOwner } from '/shared/hud.js'

// Per card: { paths, looks, breaks, page } — what the player chose to keep (in their order) and how, which of them
// begin a page of their own, and the page last looked at. One kept before there were pages has the first two only.
const PICKS_KEY = 'cicatavern.vnHud'
// How long a note stays, and the gap between notes popping up together.
const NOTE_MS = 4600
const NOTE_GAP = 320
// How far a finger goes across the HUD before it is turning the page, not touching it.
const SWIPE = 8
const SWIPED = 28
const GLYPH = (path, size = 14) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`
const GLYPHS = {
  bars: 'M3 4.5h10M3 8h6.5M3 11.5h8.5',
  fold: 'M4.5 8h7',
  back: 'M9.5 4 5.5 8l4 4',
  next: 'M6.5 4l4 4-4 4',
  up: 'M8 12.5v-9M4.5 7 8 3.5 11.5 7',
  down: 'M8 3.5v9M4.5 9 8 12.5 11.5 9',
  cut: 'M2.5 8h1.5M7.2 8h1.6M12 8h1.5M8 2v2.6M6.6 3.4 8 4.8l1.4-1.4M4 12.5h8',
}

function recall(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}

function remember(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Private mode: kept for this page only.
  }
}

const signed = n => (n > 0 ? `+${n}` : `−${Math.abs(n)}`)
const shown = n => String(Math.round(n * 100) / 100)

/** Changes as chips, for the transcript and the 回看. */
export const noteChips = (el, notes) => el('div', { class: 'game-changes' }, notes.map(note => el('span', { class: `game-change ${note.kind}`, text: `${noteIcon(note)} ${noteText(note)}` })))

/** What a change says: 好感 +5, 获得：铜钥匙. */
export function noteText(note) {
  if (note.text) return note.text
  if (note.kind === 'up' || note.kind === 'down') return `${note.label} ${signed(note.delta)}`
  if (note.kind === 'gain') return t`获得：${note.item}${note.count > 1 ? ` ×${note.count}` : ''}`
  if (note.kind === 'lose') return t`失去：${note.item}${note.count > 1 ? ` ×${note.count}` : ''}`
  return note.kind === 'on' ? t`${note.label}：是` : t`${note.label}：否`
}

/**
 * @param deps.prefs - the mode's settings (prefs.hud, prefs.hudNotes: false turns them off; hudSize, hudLines, hudLayout,
 *   hudGround, hudSide, hudShut: web/shared/hud.js hudView); deps.savePrefs keeps them.
 * @param deps.open - () opens the HUD's settings (a click on the HUD).
 * @param deps.slider - a slider whose menu fades while it is held (web/vn.js peekSlider).
 * @param deps.narrow - () → whether this is a phone's screen; deps.tall - () → how tall the picture is.
 * @param deps.moved - () after it changed its size or its corner.
 */
export function initVnHud({ el, prefs, savePrefs, open, slider, narrow = () => false, tall = () => 0, moved = () => {} }) {
  const glyph = name => GLYPH(GLYPHS[name])
  const view = el('div', { class: 'vn-hud-view' })
  const dots = el('div', { class: 'vn-hud-dots' })
  const turnButton = (name, title, by) => el('button', { type: 'button', class: 'vn-hud-turn', title, 'aria-label': title, html: glyph(name), onclick: event => {
    event.stopPropagation()
    goTo(page + by)
  } })
  // Whose the variables on this page are, when they are all one's: said here once, not at each of them.
  const whose = el('span', { class: 'vn-hud-whose' })
  const [back, next] = [turnButton('back', t`上一页`, -1), turnButton('next', t`下一页`, 1)]
  const foot = el('div', { class: 'vn-hud-foot', hidden: true }, [whose, el('span', { class: 'vn-hud-turns' }, [back, dots, next])])
  // Under a finger the whole foot turns the page: a dot is too small to aim at.
  foot.addEventListener('click', event => {
    if (!swiped && inputQuery('(hover: none)').matches) {
      event.stopPropagation()
      goTo(page + 1 < pages.length ? page + 1 : 0)
    }
  })
  const shutTo = shut => {
    prefs.hudShut = shut
    savePrefs()
    if (last) draw(last)
    moved()
  }
  const button = (cls, name, title, act) => el('button', { type: 'button', class: cls, title, 'aria-label': title, html: glyph(name), onclick: event => {
    event.stopPropagation()
    act()
  } })
  const fold = button('vn-hud-fold', 'fold', t`收起状态栏`, () => shutTo(true))
  const opener = button('vn-hud-open', 'bars', t`展开状态栏`, () => shutTo(false))
  const main = el('div', { class: 'vn-hud', title: t`HUD：点一下选显示哪些变量` }, [view, foot])
  // Its ground again, behind it, for 底色: it fades there, and the words stay. Only while less than whole.
  const ground = el('div', { class: 'vn-hud vn-hud-ground', 'aria-hidden': 'true' })
  const box = el('div', { class: 'vn-hud-wrap', hidden: true }, [main, ground, fold, opener])
  const notes = el('div', { class: 'vn-notes', 'aria-live': 'polite' })
  // The rows on screen by path, kept between draws so a bar slides to its new length.
  const rowsOn = new Map()
  // What the HUD last drew: { cardId, spec, state }; its pages (rows) and the one shown.
  let last = null
  let pages = []
  let page = 0
  // 自动's lines to a page, and what they were worked out from.
  let fitted = { each: Infinity, sign: '' }
  // A finger turning the page, so letting it go is no tap.
  let swiped = false

  const savedFor = cardId => recall(PICKS_KEY, {})[cardId] ?? null
  const picksOf = (cardId, spec) => hudPicks(spec, savedFor(cardId))
  function keep(cardId, next) {
    const all = recall(PICKS_KEY, {})
    if (next) all[cardId] = next
    else delete all[cardId]
    remember(PICKS_KEY, all)
  }

  main.addEventListener('click', event => {
    event.stopPropagation()
    if (swiped) return
    // Words cut short: the whole of them in place, and back. Anywhere else, the settings.
    const row = event.target.closest('.vn-hud-row')
    if (row && (row.classList.contains('whole') || isCut(row) || box.dataset.layout === 'mini')) {
      const item = [...rowsOn.values()].find(one => one.node === row)
      row.classList.toggle('whole')
      if (item) writeValue(item)
      return moved()
    }
    open()
  })
  const isCut = row => {
    const value = row.querySelector('.vn-hud-value')
    return row.classList.contains('look-text') && (Boolean(row.dataset.full) || value.scrollWidth > value.clientWidth + 1)
  }

  function rowNode(row) {
    const value = el('b', { class: 'vn-hud-value' })
    const icon = () => el('span', { class: `vn-hud-icon${row.letter ? ' letter' : ''}`, 'aria-hidden': 'true', text: row.letter ?? row.icon })
    const parts = row.look === 'icon'
      ? [icon(), value]
      : row.look === 'meter'
        ? [el('span', { class: 'vn-hud-label' }), el('span', { class: 'vn-hud-bar' }, el('i')), value]
        : [row.icon ? icon() : el('span', { class: 'vn-hud-label' }), value]
    return el('div', { class: `vn-hud-row look-${row.look}` }, parts)
  }

  function writeValue({ node, row }) {
    // 迷你, pressed: its name too.
    const name = node.classList.contains('whole') && row.mini ? node.querySelector('.vn-hud-name') ?? node.querySelector('.vn-hud-icon').appendChild(el('span', { class: 'vn-hud-name' })) : null
    if (name) name.textContent = row.label
    else node.querySelector('.vn-hud-name')?.remove()
    const words = row.look !== 'text' ? shown(row.value) : row.on === undefined ? row.text : row.on ? t`是` : t`否`
    node.querySelector('.vn-hud-value').textContent = node.classList.contains('whole') && row.full ? row.full : words
    return words
  }

  /** `nodes` as `parent`'s children, left alone when they are already (put back in, a bar would jump instead of sliding). */
  const fill = (parent, nodes) => {
    if (nodes.length !== parent.children.length || nodes.some((node, i) => parent.children[i] !== node)) parent.replaceChildren(...nodes)
  }

  /** The rows of a state, as this device draws them. */
  function rowsFor({ cardId, spec, state }, how) {
    const picks = picksOf(cardId, spec).map(pick => (how.layout === 'mini' ? { ...pick, look: 'icon' } : pick))
    if (how.layout !== 'mini') return hudRows(spec, picks, state)
    return hudRows(spec, picks, state).map(row => ({ ...row, mini: true, icon: iconFor(row.label), ...(hasIcon(row.label) ? {} : { letter: letterFor(row.label) }) }))
  }

  /** 自动: how many variables a page takes here and now (shared/hud.js hudFit), by how tall the lines on screen are. */
  function fit(how, count) {
    const lines = Math.ceil(count / how.across)
    // Put away or out of sight there is nothing to measure: as it was.
    const rows = [...view.querySelectorAll('.vn-hud-row:not(.whole)')].map(row => row.offsetHeight).filter(Boolean)
    if (!rows.length) return fitted.each
    const gap = parseFloat(getComputedStyle(view.firstElementChild).rowGap) || 0
    const [style, under] = [getComputedStyle(main), getComputedStyle(foot)]
    const pad = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, key) => sum + (parseFloat(style[key]) || 0), 0)
    const room = (tall() * HUD_SHARE[narrow() ? 'narrow' : 'wide']) / (how.size / 100)
    return hudFit({ lines, room, line: Math.max(...rows), gap, pad, foot: parseFloat(under.height) + parseFloat(under.marginBottom) + gap }) * how.across
  }

  /** The picture changed its size: 自动 is worked out again. */
  function refit() {
    if (!last || box.hidden || prefs.hudShut) return
    const how = hudView(prefs, narrow())
    if (how.lines === null && fit(how, pages.flat().length) !== fitted.each) draw(last)
  }

  /** The HUD showing `state` (the one before a reply until the player reaches its end). */
  function draw(now) {
    // Another card: its remembered page, in both drawings (the first one's pages may be fewer than the measured ones).
    const other = now.cardId !== last?.cardId
    drawPages(now, other)
    const how = hudView(prefs, narrow())
    if (how.lines !== null) return
    // Drawn once to be measured, and again in the pages that came out.
    const each = fit(how, pages.flat().length)
    if (each === fitted.each) return
    fitted.each = each
    drawPages(now, other)
  }

  function drawPages({ cardId, spec, state }, other = cardId !== last?.cardId) {
    last = { cardId, spec, state }
    const how = hudView(prefs, narrow())
    const rows = prefs.hud === false || !spec ? [] : rowsFor(last, how)
    const saved = savedFor(cardId)
    const lit = new Set()
    pages = hudPages(rows, { each: how.lines === null ? fitted.each : how.lines * how.across, breaks: saved?.breaks ?? [] })
    if (other) page = Number.isInteger(saved?.page) ? saved.page : 0
    page = Math.max(0, Math.min(page, pages.length - 1))
    const owners = pages.map(list => (pages.length > 1 ? pageOwner(list) : ''))
    const drawn = pages.map((list, at) => {
      const nameOf = row => (owners[at] ? row.label.slice(owners[at].length + 1) : row.label)
      const nodes = list.map(row => {
        let item = rowsOn.get(row.path)
        const kind = `${row.look}${row.mini ? `+${row.letter ?? ''}` : ''}`
        if (!item || item.kind !== kind) item = { kind, node: rowNode(row), said: undefined }
        rowsOn.set(row.path, item)
        const { node } = item
        const before = item.row
        item.row = row
        if (row.full) node.dataset.full = 'yes'
        else delete node.dataset.full
        node.title = row.full ? `${row.label}：${row.full}` : row.look === 'icon' || row.icon ? `${row.label} ${row.text ?? shown(row.value)}` : row.label // i18n-ignore: a name and its value
        node.querySelector('.vn-hud-label')?.replaceChildren(nameOf(row))
        const said = writeValue(item)
        if (row.look === 'meter') node.querySelector('.vn-hud-bar i').style.width = `${row.percent.toFixed(1)}%`
        // A number that moved: it lights up for a moment.
        if (typeof row.value === 'number' && typeof before?.value === 'number' && row.value !== before.value) {
          node.classList.remove('bump', 'up', 'down')
          void node.offsetWidth
          node.classList.add('bump', row.value > before.value ? 'up' : 'down')
        }
        if (!other && item.said !== undefined && item.said !== said) lit.add(at)
        item.said = said
        return node
      })
      const sheet = view.children[at] ?? el('div', { class: 'vn-hud-page' })
      fill(sheet, nodes)
      sheet.dataset.whose = owners[at]
      return sheet
    })
    for (const path of [...rowsOn.keys()]) if (!rows.some(row => row.path === path)) rowsOn.delete(path)
    fill(view, drawn)
    box.hidden = !pages.length
    box.dataset.layout = how.layout
    box.dataset.side = how.side
    box.style.setProperty('--hud-across', String(how.across))
    box.classList.toggle('sized', how.size !== HUD_SIZE.home)
    box.style.setProperty('--hud-size', String(how.size / 100))
    box.classList.toggle('thin', how.ground < HUD_GROUND.home)
    // Little or no ground under the words: they carry their own edge.
    box.classList.toggle('bare-words', how.ground < 50)
    box.style.setProperty('--hud-ground', String(how.ground / 100))
    box.classList.toggle('shut', how.shut)
    main.hidden = ground.hidden = fold.hidden = how.shut
    opener.hidden = !how.shut
    foot.hidden = pages.length < 2
    if (dots.children.length !== pages.length) {
      dots.replaceChildren(...pages.map((_, i) => el('button', { type: 'button', class: 'vn-hud-dot', 'aria-label': t`第 ${i + 1} 页`, title: t`第 ${i + 1} 页`, onclick: event => {
        event.stopPropagation()
        goTo(i)
      } })))
    }
    showPage()
    // Something changed on a page that is not the one shown, or with the whole of it put away: a light where it is.
    for (const at of lit) if (at !== page) light(dots.children[at])
    if (lit.size && how.shut) light(opener)
  }

  function light(node) {
    if (!node) return
    node.classList.remove('lit')
    void node.offsetWidth
    node.classList.add('lit')
  }

  /** The pages side by side, the one shown in view; the rest are out of reach as well as out of sight. */
  function showPage() {
    ;[...view.children].forEach((sheet, i) => {
      sheet.style.setProperty('--at', String(i - page))
      sheet.classList.toggle('now', i === page)
      sheet.inert = i !== page
    })
    ;[...dots.children].forEach((dot, i) => {
      if (i === page) dot.setAttribute('aria-current', 'true')
      else dot.removeAttribute('aria-current')
    })
    back.disabled = page === 0
    next.disabled = page >= pages.length - 1
    whose.textContent = view.children[page]?.dataset.whose ?? ''
    foot.classList.toggle('owned', Boolean(whose.textContent))
  }

  function goTo(to) {
    const at = Math.max(0, Math.min(to, pages.length - 1))
    if (at === page || !last) return
    page = at
    dots.children[page]?.classList.remove('lit')
    showPage()
    keep(last.cardId, { ...savedFor(last.cardId), page })
  }

  // A finger across it turns the page, which follows the finger; a mouse has the arrows and the dots.
  main.addEventListener('pointerdown', event => {
    swiped = false
    if (event.pointerType === 'mouse' || pages.length < 2) return
    const [x, y, id] = [event.clientX, event.clientY, event.pointerId]
    const move = moved => {
      if (moved.pointerId !== id) return
      const [dx, dy] = [moved.clientX - x, moved.clientY - y]
      if (!swiped && (Math.abs(dx) < SWIPE || Math.abs(dx) < Math.abs(dy))) return
      swiped = true
      view.classList.add('held')
      // Past the first or the last one it gives a little and no more.
      const over = (dx > 0 && page === 0) || (dx < 0 && page === pages.length - 1)
      view.style.setProperty('--drag', `${over ? dx / 4 : dx}px`)
    }
    const end = ended => {
      if (ended.pointerId !== id) return
      for (const type of ['pointerup', 'pointercancel']) window.removeEventListener(type, end, true)
      window.removeEventListener('pointermove', move, true)
      view.classList.remove('held')
      view.style.removeProperty('--drag')
      const dx = ended.clientX - x
      if (swiped && Math.abs(dx) > SWIPED && ended.type === 'pointerup') goTo(page + (dx < 0 ? 1 : -1))
      // The click of this same touch is still to come.
      if (swiped) setTimeout(() => { swiped = false }, 60)
    }
    window.addEventListener('pointermove', move, true)
    for (const type of ['pointerup', 'pointercancel']) window.addEventListener(type, end, true)
  })

  /** What a reply changed, each a note popping up for a moment (web/shared/hud.js changeNotes). */
  function notify(list) {
    if (prefs.hudNotes === false) return
    list.forEach((note, i) => {
      const pill = el('div', { class: `vn-note ${note.kind}`, style: `--delay: ${i * NOTE_GAP}ms` }, [
        el('span', { class: 'vn-note-icon', 'aria-hidden': 'true', text: noteIcon(note) }),
        el('span', { text: noteText(note) }),
      ])
      notes.append(pill)
      setTimeout(() => pill.remove(), NOTE_MS + i * NOTE_GAP)
    })
  }

  function clear() {
    box.hidden = true
    view.replaceChildren()
    rowsOn.clear()
    notes.replaceChildren()
    last = null
    pages = []
  }

  /**
   * The settings (the ▾ menu's body): the HUD and its notes on or off, how it is drawn on this device, then the kept
   * variables of this card in their pages, to put in order, and the rest of them.
   * @param redraw - () draws the menu again after a change.
   */
  function settings(redraw) {
    if (!last?.spec) return [el('p', { class: 'muted small', text: t`这个对话还没有变量。角色卡用 MVU 变量或状态栏时，这里可以挑几个常驻在画面角落。` })]
    const { cardId, spec, state } = last
    const picks = picksOf(cardId, spec)
    const how = hudView(prefs, narrow())
    const breaks = savedFor(cardId)?.breaks ?? []
    const save = next => {
      keep(cardId, next)
      if (!next) page = 0
      draw(last)
      redraw()
      moved()
    }
    const asSaved = () => ({ paths: picks.map(pick => pick.path), looks: Object.fromEntries(picks.map(pick => [pick.path, pick.look])), breaks: [...breaks], page })
    // This device's: drawn at once, the menu left as it is while a slider moves.
    const set = (patch, again = false) => {
      Object.assign(prefs, patch)
      savePrefs()
      draw(last)
      moved()
      if (again) redraw()
    }
    const switchRow = (text, hint, on, onChange) => {
      const input = el('input', { type: 'checkbox', class: 'switch', checked: on })
      input.addEventListener('change', () => onChange(input.checked))
      return el('label', { class: 'vn-pop-switch' }, [el('span', {}, [text, el('small', { text: hint })]), input])
    }
    const choice = (label, options, now, key) => el('div', { class: 'vn-pop-row' }, [el('span', { text: label }), el('div', { class: 'seg', role: 'group', 'aria-label': label }, Object.entries(options).map(([value, text]) =>
      el('button', { type: 'button', 'aria-pressed': String(value === now), text, onclick: () => set({ [key]: value }, true) })))])
    const device = [
      slider({ name: t`大小`, hint: t`整块一起缩放`, ...HUD_SIZE, value: how.size, text: value => `${value}%`, undo: t`回到默认大小（100%）`, set: value => set({ hudSize: value }) }),
      // One step under the least is 自动.
      slider({ name: t`每页几行`, hint: t`自动：太高才分页`, min: HUD_LINES.min - 1, max: HUD_LINES.max, step: 1, home: HUD_LINES.min - 1, value: how.lines ?? HUD_LINES.min - 1, text: value => (value < HUD_LINES.min ? t`自动` : t`${value} 行`), undo: t`回到自动`, set: (value, kept) => {
        set({ hudLines: value < HUD_LINES.min ? null : value })
        if (kept) redraw()
      } }),
      slider({ name: t`底色`, hint: t`0% 只剩字`, ...HUD_GROUND, value: how.ground, text: value => `${value}%`, undo: t`回到默认底色（100%）`, set: value => set({ hudGround: value }) }),
      choice(t`排列`, { column: t`竖排`, row: t`横排`, mini: t`迷你` }, how.layout, 'hudLayout'),
      choice(t`位置`, { left: t`左上`, right: t`右上` }, how.side, 'hudSide'),
    ]

    const lookNames = { meter: t`条`, number: t`数字`, icon: t`图标` }
    const fields = spec.fields.filter(field => field.show !== 'hidden')
    const rowsNow = hudRows(spec, fields.map(field => ({ path: field.path, look: 'text' })), state)
    const now = path => rowsNow.find(row => row.path === path)
    const told = path => {
      const row = now(path)
      return row ? (row.on === undefined ? row.text : row.on ? t`是` : t`否`) : t`现在没有值，不占位置`
    }
    const named = path => now(path)?.label ?? fields.find(field => field.path === path)?.label ?? path
    const tickOf = (path, kept) => {
      const tick = el('input', { type: 'checkbox', checked: kept })
      tick.addEventListener('change', () => {
        const next = asSaved()
        const field = fields.find(one => one.path === path)
        if (tick.checked) {
          next.paths.push(path)
          next.looks[path] = field?.show === 'meter' || field?.show === 'number' ? field.show : 'text'
        } else {
          next.paths = next.paths.filter(one => one !== path)
          next.breaks = next.breaks.filter(one => one !== path)
        }
        save(next)
      })
      return el('label', {}, [tick, el('span', { text: named(path) }), el('small', { class: 'muted', text: told(path) })])
    }
    const small = (name, title, act, attrs = {}) => el('button', { type: 'button', class: 'vn-hud-act', title, 'aria-label': title, html: glyph(name), onclick: act, ...attrs })
    const keptRow = (pick, i) => {
      const { path } = pick
      const field = fields.find(one => one.path === path)
      const numeric = field?.show === 'meter' || field?.show === 'number'
      const look = numeric
        ? el('select', { class: 'vn-hud-look', 'aria-label': t`「${named(path)}」怎么显示` }, Object.entries(lookNames).map(([value, text]) => el('option', { value, text, selected: pick.look === value })))
        : null
      look?.addEventListener('change', () => {
        const next = asSaved()
        next.looks[path] = look.value
        save(next)
      })
      const move = by => () => {
        const next = asSaved()
        next.paths.splice(i + by, 0, ...next.paths.splice(i, 1))
        save(next)
      }
      const cut = breaks.includes(path)
      return el('div', { class: 'vn-hud-pick kept', 'data-key': path }, [
        el('span', { class: 'vn-hud-grip', title: t`拖动排顺序`, 'aria-hidden': 'true' }),
        tickOf(path, true),
        look,
        el('span', { class: 'vn-hud-acts' }, [
          small('cut', cut ? t`不再从「${named(path)}」另起一页` : t`从「${named(path)}」另起一页`, () => {
            const next = asSaved()
            next.breaks = cut ? next.breaks.filter(one => one !== path) : [...next.breaks, path]
            save(next)
          }, { 'aria-pressed': String(cut), disabled: i === 0 }),
          small('up', t`上移「${named(path)}」`, move(-1), { disabled: i === 0 }),
          small('down', t`下移「${named(path)}」`, move(1), { disabled: i === picks.length - 1 }),
        ]),
      ])
    }
    // The pages as they are drawn: one with no value now takes no line, so it counts for none here either.
    const drawnPages = hudPages(picks, { each: how.lines === null ? fitted.each : how.lines * how.across, breaks, on: pick => Boolean(now(pick.path)) })
    const opens = new Map(drawnPages.map((list, i) => [list[0].path, i + 1]))
    const list = el('div', { class: 'vn-hud-picks' })
    picks.forEach((pick, i) => {
      if (drawnPages.length > 1 && opens.has(pick.path)) list.append(el('div', { class: 'vn-hud-cut' }, [el('span', { text: t`第 ${opens.get(pick.path)} 页` })]))
      list.append(keptRow(pick, i))
    })
    if (!picks.length) list.append(el('p', { class: 'muted small', text: t`还没选，画面上不显示状态栏` }))
    import('/sort-rows.js').then(({ sortRows }) => sortRows(list, { rows: '.vn-hud-pick', handle: '.vn-hud-grip', key: 'key', onMove: keys => save({ ...asSaved(), paths: keys }) })).catch(() => {})
    const rest = fields.filter(field => !picks.some(pick => pick.path === field.path))
    return [
      switchRow(t`显示 HUD`, t`常驻在画面角落，点一下回到这里`, prefs.hud !== false, on => set({ hud: on }, true)),
      switchRow(t`数值变化提示`, t`读到变化的地方时，弹出「好感 +5」「获得：铜钥匙」`, prefs.hudNotes !== false, on => set({ hudNotes: on }, true)),
      el('p', { class: 'vn-pop-title', text: t`样子（这台设备）` }),
      ...device,
      el('p', { class: 'vn-pop-title', text: t`显示哪些（这张卡，这台设备）` }),
      list,
      rest.length ? el('p', { class: 'muted small', text: t`没显示的，勾上就加到最后：` }) : null,
      rest.length ? el('div', { class: 'vn-hud-rest' }, rest.map(field => el('div', { class: 'vn-hud-pick' }, [tickOf(field.path, false)]))) : null,
      el('div', { class: 'row' }, [el('button', { type: 'button', class: 'btn small', text: t`恢复默认`, title: t`默认显示前几个数值（好感、体力、金钱……）`, onclick: () => save(null) })]),
    ].filter(Boolean)
  }

  return { box, notes, draw, notify, clear, settings, refit }
}
