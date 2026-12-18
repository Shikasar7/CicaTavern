// 游戏式 HUD (web/vn-hud.js): a few of the story's variables kept on the picture,
// each a bar, a number or an icon, and what a reply changed (好感 +5, 获得：铜钥匙).
// Read from the chat's state and the status bar layout (web/shared/status.js)
// only; the model is asked for nothing. Pure, so Node can test it.
import { getPath, splitPath, unwrap } from './vars.js'

/** How a kept variable looks: a bar, a number, an icon and its number, or its words. */
export const LOOKS = ['meter', 'number', 'icon', 'text']
// Kept when the player has chosen nothing: the layout's first numbers.
const DEFAULT_COUNT = 4
const NUMERIC = new Set(['meter', 'number'])

const round = n => Math.round(n * 100) / 100

/** A field's look when nobody chose one: its number as laid out, else its words. */
const lookOf = field => (NUMERIC.has(field.show) ? field.show : 'text')

/**
 * Which variables the HUD keeps and how: the player's choice for this card
 * (`saved`: { paths, looks }), else the layout's first few numbers (好感, 体力, 金钱…).
 * @returns {{ path: string, look: string }[]}
 */
export function hudPicks(spec, saved = null) {
  const fields = (spec?.fields ?? []).filter(field => field.show !== 'hidden')
  // What the player has to see when there is something to see: it shows nothing the rest of the time.
  const always = fields.filter(field => field.always).map(field => ({ path: field.path, look: lookOf(field) }))
  if (Array.isArray(saved?.paths)) {
    const picks = saved.paths.map(path => {
      const field = fields.find(item => item.path === path)
      const look = saved.looks?.[path]
      return { path, look: LOOKS.includes(look) ? look : field ? lookOf(field) : 'text' }
    })
    return [...picks, ...always.filter(item => !saved.paths.includes(item.path))]
  }
  return [...fields.filter(field => NUMERIC.has(field.show)).slice(0, DEFAULT_COUNT).map(field => ({ path: field.path, look: field.show })), ...always]
}

/** A field's name as the HUD shows it: its label (or last key), after its owner's name when several own the kept ones. */
// The game rules' own numbers ($game.level, $game.life…) are the player's and named as they are: `$game` is no owner.
const RULES = /^\$game\./
function namer(spec, paths) {
  const owners = new Set(paths.filter(path => !RULES.test(path)).map(path => splitPath(path).slice(0, -1).join('.')))
  return path => {
    const field = spec?.fields?.find(item => item.path === path)
    const keys = splitPath(path)
    const label = field?.label || keys.at(-1) || path
    return owners.size > 1 && keys.length > 1 && !RULES.test(path) ? `${keys.at(-2)}·${label}` : label
  }
}

/** A value's words, all of them. */
function wordsOf(value) {
  const v = unwrap(value)
  if (v === null || v === undefined) return ''
  if (Array.isArray(v)) return v.map(wordsOf).filter(Boolean).join('、') // i18n-ignore: state values
  if (typeof v === 'object') return Object.keys(v).join('、') // i18n-ignore: state values
  return String(v)
}
const LONG = 24

/**
 * The HUD's rows for a state: { path, label, look, value?, percent?, text?, full?, on?, icon? } (on: a switch, yes or no;
 * full: the whole of words too long for their line);
 * a kept variable with no value now is left out, a number that is not one shows as words.
 */
export function hudRows(spec, picks, state) {
  const name = namer(spec, picks.map(pick => pick.path))
  const rows = []
  for (const { path, look } of picks) {
    const value = unwrap(getPath(state ?? {}, path))
    if (value === undefined || value === null || value === '') continue
    const label = name(path)
    if (typeof value === 'boolean') {
      rows.push({ path, label, look: 'text', on: value })
      continue
    }
    const n = Number(value)
    if (look === 'text' || !Number.isFinite(n)) {
      const words = wordsOf(value)
      rows.push({ path, label, look: 'text', ...(words.length > LONG ? { text: `${words.slice(0, LONG - 1)}…`, full: words } : { text: words }) })
      continue
    }
    const row = { path, label, look, value: round(n) }
    if (look === 'meter') {
      const field = spec?.fields?.find(item => item.path === path)
      const min = field?.show === 'meter' ? field.min : 0
      const max = field?.show === 'meter' ? field.max : 100
      row.percent = Math.max(0, Math.min(100, ((n - min) / (max - min)) * 100))
    }
    if (look === 'icon') row.icon = iconFor(label)
    rows.push(row)
  }
  return rows
}

/** How the HUD is drawn on this device (web/vn-hud.js): its size in percent, its lines to a page, how solid its ground is. */
export const HUD_SIZE = Object.freeze({ min: 70, max: 150, step: 5, home: 100 })
export const HUD_LINES = Object.freeze({ min: 2, max: 8 })
/** 自动: everything on one page while it is no taller than this share of the picture, on a wide screen and on a phone. */
export const HUD_SHARE = Object.freeze({ wide: 0.4, narrow: 0.25 })
export const HUD_GROUND = Object.freeze({ min: 0, max: 100, step: 5, home: 100 })
/** 竖排 one to a line, 横排 a few, 迷你 icons and numbers only; how many each has to a line, on a wide screen and on a phone. */
export const HUD_LAYOUTS = Object.freeze({ column: [1, 1], row: [3, 2], mini: [4, 3] })
export const HUD_SIDES = Object.freeze(['left', 'right'])

const within = (value, { min, max }, otherwise) => (value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? otherwise : Math.min(max, Math.max(min, Math.round(Number(value)))))

/** The choices kept on this device (prefs.hudSize…), what is missing or odd as the HUD always was. `lines`: how many to a page, null for 自动; `across`: variables to a line. */
export function hudView(prefs = {}, narrow = false) {
  const layout = Object.hasOwn(HUD_LAYOUTS, prefs?.hudLayout ?? '') ? prefs.hudLayout : 'column'
  return {
    layout, lines: within(prefs?.hudLines, HUD_LINES, null), across: HUD_LAYOUTS[layout][narrow ? 1 : 0],
    size: within(prefs?.hudSize, HUD_SIZE, HUD_SIZE.home),
    ground: within(prefs?.hudGround, HUD_GROUND, HUD_GROUND.home),
    side: HUD_SIDES.includes(prefs?.hudSide) ? prefs.hudSide : 'left',
    shut: prefs?.hudShut === true,
  }
}

/**
 * The HUD's rows in pages: `each` to a page, and a new one before each row whose path is in `breaks` (从这里另起一页).
 * `on(row)`: whether it shows now. One that does not takes no room, and the page it would have begun begins at the next.
 */
export function hudPages(rows, { each = Infinity, breaks = [], on = () => true } = {}) {
  const pages = []
  let due = false
  for (const row of rows) {
    if (breaks.includes(row.path)) due = true
    if (!on(row)) continue
    if (!pages.length || pages.at(-1).length >= each || due) pages.push([])
    due = false
    pages.at(-1).push(row)
  }
  return pages
}

/**
 * 自动: how many lines a page has when `lines` of them may stand no taller than `room`. All of them while they fit;
 * else as many as do, with the dots under them. `line` is one line's height, `gap` between two, `pad` around them all,
 * `foot` the dots' own (its gap too).
 */
export function hudFit({ lines, room, line, gap = 0, pad = 0, foot = 0 }) {
  if (!(line > 0) || pad + lines * line + (lines - 1) * gap <= room) return Infinity
  return Math.max(HUD_LINES.min, Math.floor((room - pad - foot + gap) / (line + gap)))
}

/** Whose a page's variables are when they are all one's (主角·体力, 主角·内力): said once for the page; '' for a page of several. */
export function pageOwner(rows) {
  const owner = splitPath(rows[0]?.path ?? '').at(-2) ?? ''
  return owner && rows.every(row => splitPath(row.path).at(-2) === owner && row.label.startsWith(`${owner}·`)) ? owner : ''
}

/** A variable with no picture of its own, in a small round: the first letter of its name (its owner's left out). */
export const letterFor = label => [...(String(label ?? '').split('·').at(-1).trim() || '?')][0].toUpperCase()

/** The things a value holds, with how many of each: a list, a {名字: 数量} bag, or words split on commas. */
function itemsOf(value) {
  const v = unwrap(value)
  const items = new Map()
  const add = (name, count = 1) => {
    const key = String(name).trim()
    if (key) items.set(key, (items.get(key) ?? 0) + count)
  }
  if (v === undefined || v === null || v === '') return items
  if (Array.isArray(v)) {
    for (const item of v) {
      const inner = unwrap(item)
      if (inner !== null && typeof inner === 'object') add(inner.name ?? inner.名称 ?? Object.keys(inner)[0] ?? '') // i18n-ignore: a state key
      else add(inner)
    }
  } else if (typeof v === 'object') {
    for (const [key, count] of Object.entries(v)) {
      const n = Number(unwrap(count))
      add(key, Number.isFinite(n) && n > 0 ? n : 1)
    }
  } else String(v).split(/[、，,;；]/).forEach(part => add(part))
  return items
}

/**
 * What a reply changed, for the notes that pop up at its end: numbers that
 * moved (up / down, by how much), things gained or lost from a list or a bag,
 * switches turned on or off. Words that changed (心情, 位置) say nothing: they
 * change every turn. None when there was no state before.
 * @returns {{ kind: 'up'|'down'|'gain'|'lose'|'on'|'off', label: string, delta?: number, item?: string, count?: number }[]}
 */
export function changeNotes(spec, before, after, { max = 6 } = {}) {
  if (!before || !after) return []
  const fields = (spec?.fields ?? []).filter(field => field.show !== 'hidden')
  const name = namer(spec, fields.map(field => field.path))
  const notes = []
  for (const field of fields) {
    const was = unwrap(getPath(before, field.path))
    const now = unwrap(getPath(after, field.path))
    if (NUMERIC.has(field.show)) {
      const [a, b] = [Number(was), Number(now)]
      if (was === undefined || now === undefined || !Number.isFinite(a) || !Number.isFinite(b) || a === b) continue
      const delta = round(b - a)
      notes.push({ kind: delta > 0 ? 'up' : 'down', label: name(field.path), delta })
    } else if (field.show === 'tags' && was !== undefined) {
      const [had, has] = [itemsOf(was), itemsOf(now)]
      for (const [item, count] of has) if (count > (had.get(item) ?? 0)) notes.push({ kind: 'gain', label: name(field.path), item, count: count - (had.get(item) ?? 0) })
      for (const [item, count] of had) if (count > (has.get(item) ?? 0)) notes.push({ kind: 'lose', label: name(field.path), item, count: count - (has.get(item) ?? 0) })
    } else if (field.show === 'flag' && was !== undefined && now !== undefined) {
      const on = value => Boolean(value) && value !== 'false' && value !== '否' // i18n-ignore: a state value
      if (on(was) !== on(now)) notes.push({ kind: on(now) ? 'on' : 'off', label: name(field.path) })
    }
  }
  return notes.slice(0, max)
}

// A little picture for a variable's name, for the HUD's icon look.
const ICONS = [
  ['❤️', /好感|爱意|喜欢|亲密|羁绊|恋|affection|love/i],
  ['🤝', /信任|友谊|友情|关系|trust/i],
  ['⚡', /体力|精力|耐力|活力|stamina|energy/i],
  ['🩸', /生命|血量|血|健康|伤|\bhp\b|health/i],
  ['🔮', /魔力|法力|灵力|内力|真气|\bmp\b|mana/i],
  ['💰', /金钱|金币|银两|铜钱|货币|钱|金|币|gold|money|coin/i],
  ['🔥', /欲望|性欲|兴奋|情欲|热情|lust|arous/i],
  ['🧠', /理智|san|理性|sanity/i],
  ['😊', /心情|情绪|快乐|mood/i],
  ['🍖', /饥饿|饱食|食物|hunger/i],
  ['⭐', /声望|名望|名声|人气|fame|reputation/i],
  ['✨', /经验|exp/i],
  ['🎖️', /等级|级别|\blv\b|level/i],
  ['😨', /恐惧|压力|紧张|fear|stress/i],
]

const NO_ICON = '◆'
/** The icon for a variable's name, or a plain diamond. */
export function iconFor(label) {
  return ICONS.find(([, pattern]) => pattern.test(String(label ?? '')))?.[0] ?? NO_ICON
}
export const hasIcon = label => iconFor(label) !== NO_ICON

/** The icon a change comes with: its own, a bag for what was gained or lost, else its variable's. */
export function noteIcon(note) {
  return note.icon ?? (note.kind === 'gain' || note.kind === 'lose' ? '🎒' : iconFor(note.label))
}
