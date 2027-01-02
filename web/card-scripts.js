// A card's Tavern Helper scripts on the page (server/card-scripts.mjs buttonsOf), and its 脚本按钮 on a bar above the
// input box. A script that only follows the variables runs on the server: its button is its event there. Every other
// enabled script starts here when the chat opens, as SillyTavern starts them, each in a sandboxed frame of its own
// (render.js htmlFrame with the Tavern Helper stand-in, compat.js), and stays while the chat is open; one loaded from
// an address only while 隐私与网络 → 加载酒馆助手脚本库 is on. What it puts on "SillyTavern's page" goes into its frame,
// and while there is something there the frame shows (compat.js reports it): as a big window when a button of its
// was just pressed, else as a small panel docked bottom right that does not cover the story (放大 makes it the big
// window). Put away, the script keeps running. What it needs of SillyTavern's own page that the stand-in has not (its
// chat list, its menus) does not work.
//
// The chat's preset may carry scripts too (server/preset-scripts.mjs): they start here the same way, before the card's
// (SillyTavern's order), and stop when the chat moves to another preset or the preset switches them off. A preset's
// script is the preset's own: its frame keeps its storage and asks what it may do under preset:<id>, not the card.
// Both may have a button of the same name: each shows, and each press reaches only its own script.
//
// So do the player's own scripts (全局脚本, server/global-scripts.mjs), in every chat, before the preset's: their
// frames keep their storage and ask what they may do as `global:<name>`, each on its own. A plugin's scripts
// (plans/19 第八节 5) are global scripts too, but ask and keep as their plugin (`plugin:<id>`, with its panel and
// settings page), and are held to what the plugin declared: its hosts in the frame's policy (render.js framePolicy),
// the rest by app.js pluginGate; a plugin that declared no buttons shows none.
//
// A script may ask for a window of its own, and to start only at its button (th-api.js windowMarks): the others of its
// card go on sharing theirs. And a script may say how its window shows (CicaTavern.scriptWindow): small, big, full, or
// beside the story (split-pane.js); the player puts it away, and then only the player brings it back.
//
// Two show at once at most: one beside the story, and one over the page (small, big or full). Each of the two places is
// taken by the next of its kind, which leaves the other as it is; the one that had it waits, and comes back when the
// place is free again.
// Loaded only for a card or preset that has such scripts: app.js imports this when one does.
import { t } from '/i18n.js'
import { htmlFrame, releaseScriptFrame } from '/render.js'
import { frameListens, librariesOn, moveScriptVariables, storedScriptVariables } from '/compat.js'
import { pluginRunnable } from '/shared/plugin-state.js'
import { buttonLabel } from '/shared/th-api.js'
import { splitPane } from '/split-pane.js'

const READY_MS = 8000
// After the chat is drawn: its own frames first.
const START_AFTER_MS = 800
// What a script shows this soon after a press of its button is that button's window.
const PRESS_SHOWS_MS = 5000
// What a script shows this soon after its frame is made is it coming back with the chat, not news of its own.
const COMING_BACK_MS = 15000
// The scripts whose window the player put away, by key (its owner's and its name), on this device: another chat, or
// the page loaded again, makes their frames anew, and they stay put away.
const AWAY_KEY = 'agentTavernScriptsAway'
const AWAY_KEPT = 200
// The scripts whose layers over the whole window stay in the small window (自动全屏 off), by key, on this device.
const NO_FULL_KEY = 'agentTavernScriptNoFull'
// Told once on this device, the first time a script's window goes full by itself.
const FULL_TOLD_KEY = 'agentTavernScriptFullTold'
// The script's answer to an Escape the page sent it (its back key): no answer this soon, the page shrinks the window.
const KEY_ANSWER_MS = 700
// A script's error this soon after its window is made is it failing to start: said once (later ones go to the console).
const FAILS_STARTING_MS = 10000
// A script that reloads its window more than this often within this long is not reloaded again.
const RELOADS_MAX = 3
const RELOADS_WITHIN_MS = 10000
// A script that uses Tavern Helper's preset or regex functions gets the chat's presets and regex in its frame (GET
// /api/chats/:id/th-preset): Tavern Helper answers those at once, not later.
// A script that reads the card's data as SillyTavern keeps it (characters[…].data.extensions, getCharData().data…).
const READS_EXTENSIONS = /\bextensions\b/
// One that waits for its button is likely a 3D engine, whose code says `extensions` of the graphics card: there only
// beside a word for the card itself (they can be megabytes, the script's own code among them).
const READS_CARD = /\b(?:characters|getCharData|getCharacter)\b/
const USES_PRESETS = /\b(?:getPreset|getLoadedPresetName|getPresetNames|replacePreset|updatePresetWith|setPreset|loadPreset|getTavernRegexes|formatAsDisplayedMessage|retrieveDisplayedMessage|getCompletionPresetByName|readPresetExtensionField|getPresetList|getPresetSettings)\s*\(|\bchatCompletionSettings\b/
// Or one whose code is not all here: it loads more from the web (a <script src>, import(), $.getScript), which may well
// call them, and gets a promise where Tavern Helper answers at once (one card's workshop: `getTavernRegexes().find`).
const LOADS_CODE = /createElement\(\s*['"`]script['"`]\s*\)|\bimport\s*\(|\bgetScript\s*\(/
const mayUsePresets = (code, remote = false) => remote || USES_PRESETS.test(code) || LOADS_CODE.test(code)

// A script that looks for SillyTavern's chat messages (a status bar put under the latest reply): its frame gets one to
// find (compat.js stubChat).
const LOOKS_FOR_CHAT = /\.mes(?:_text)?\b|#chat\b/
// One that looks for the bar over it or the input box under it, to lay its own between them (compat.js stubBars).
const LOOKS_FOR_BARS = /\btop-bar\b|\btop-settings-holder\b|\bform_sheld\b|\bsend_form\b/

/**
 * @param deps - { api, el, toast, getChat: () => the open chat, frameContext(chat): the latest floor's frame
 *   context, ownerContext(owner): what a preset's script frame has of its own instead of the card's (its storage,
 *   the addresses it may reach), serverEvent(type, args, owner): a button's event to the scripts on the server of
 *   'card' or 'preset' (app.js),
 *   pluginOf(id): the plugin a global script belongs to ({ name, uses, hosts }), null for one gone,
 *   toPluginFrames(id, message): to plugin `id`'s frames other than its scripts' windows (its panel, its settings page) }
 */
/**
 * The buttons on the bar from the server's lists (buttonsOf, all owners together): the ones run there, then the page's.
 * A plugin's (from its settings or its code) only when it declared buttons (plugins.mjs scanPlugin), the ones run on
 * the server too. `pluginOf(id)` → { uses } or null. → [{ kind: 'server' | 'page', item, name }].
 */
/**
 * What a bar button's tip says it is: a plugin's by the plugin's name (not 全局脚本, the reviewer's 3 on the release-p0
 * merge), the player's own script's, a preset's, the card's. `item.script`: the script's name.
 */
export function buttonTitle(item, pluginOf) {
  if (item.plugin) return t`插件「${pluginOf(item.plugin)?.name ?? item.plugin}」的按钮`
  return item.owner === 'global' ? t`全局脚本「${item.script}」的按钮` : item.owner === 'preset' ? t`预设「${item.ownerName}」的「${item.script}」脚本的按钮` : t`「${item.script}」脚本的按钮`
}

export function barButtons(list, pluginOf) {
  const may = item => !item.plugin || Boolean(pluginOf(item.plugin)?.uses?.includes('buttons'))
  return [
    ...(list?.server ?? []).filter(may).map(item => ({ kind: 'server', item, name: item.name })),
    ...(list?.page ?? []).filter(may).flatMap(script => (script.buttons ?? []).map(name => ({ kind: 'page', item: script, name }))),
  ]
}

/** How long the chips stay out when the player puts a window away, before they go in behind their tab. */
const CHIPS_PEEK_MS = 1600

/** The sizes a script may ask its own window to show at (CicaTavern.scriptWindow.open). */
const WINDOW_SIZES = ['big', 'docked', 'full', 'split']

export function initCardScripts({ api, el, toast, getChat, frameContext, ownerContext, serverEvent, pluginOf = () => null, toPluginFrames = () => {}, logError = () => {} }) {
  const bar = el('div', { class: 'script-bar', role: 'toolbar', 'aria-label': t`卡的脚本按钮`, hidden: true })
  // With the quick replies over the input box: they fold away together (app.js quick area).
  const home = document.querySelector('#quick-area-inner')
  if (home) home.append(bar)
  else document.querySelector('#composer .composer-box')?.before(bar)
  /**
   * The window of `key`'s frame, made with it and gone with it: moved in the page a frame would load anew, so each has one
   * of its own, however it shows. Always laid out, put away by being invisible (not a closed <dialog>, whose content is
   * not laid out): a frame keeps its size while put away, for a script that measures what it draws.
   */
  function layerFor(key, label) {
    const body = el('div', { class: 'script-window-body' })
    // 放大 a docked window; 全屏 one whose script has a layer over the whole window (a galgame the player shrank).
    const enlarge = el('button', {
      type: 'button',
      class: 'btn small ghost script-enlarge',
      onclick: () => by('player', key, () => {
        const entry = frames.get(key)
        if (entry.full || entry.split) goFull(entry)
        else showFrame(entry, 'big')
      }),
    })
    // Whether this script's layers over the whole window go full by themselves (on unless the player turned it off).
    const autoSwitch = el('button', { type: 'button', class: 'btn small ghost script-auto-full', onclick: () => toggleAutoFull(key) })
    const head = el('div', { class: 'script-window-head' }, [
      el('h2', { class: 'script-window-title', text: label }),
      el('div', { class: 'script-window-tools' }, [
        autoSwitch,
        enlarge,
        el('button', { type: 'button', class: 'btn small ghost', text: t`收起`, title: t`收起窗口，脚本还在运行；屏幕边上留一个小标签，从那里或按脚本的按钮都会再打开`, onclick: () => close(key) }),
      ]),
    ])
    const panel = el('div', { class: 'script-window', role: 'dialog', 'aria-modal': 'true' }, [head, body])
    // Full over the app, the window has no head: this bar is the app's own way out, which no script can cover or take away.
    const fullBar = el('div', { class: 'script-full-bar', role: 'toolbar', 'aria-label': t`脚本全屏` }, [
      el('button', { type: 'button', class: 'btn small', text: t`缩小`, title: t`退出全屏，脚本的界面还在`, onclick: () => shrink(key) }),
      el('button', { type: 'button', class: 'btn small', text: t`收起`, title: t`收起窗口，脚本还在运行；屏幕边上留一个小标签`, onclick: () => close(key) }),
    ])
    const box = el('div', { class: 'script-layer', 'aria-hidden': 'true' }, [panel, fullBar])
    box.addEventListener('click', event => event.target === box && frames.get(key)?.shape === 'big' && close(key))
    const layer = { box, panel, head, body, enlarge, autoSwitch }
    dockable(layer, () => frames.get(key)?.layer === layer && frames.get(key).shape === 'docked')
    return layer
  }
  // Where a window put away with something still on it comes back: a small chip for each. A status bar has no button of
  // its own to bring it back. The chips lie behind a slim tab at the edge of the screen (the player's ask, 2026-12-10:
  // their names covered the story on a phone): pressed, they slide out; a press elsewhere puts them back.
  const chipList = el('div', { class: 'script-chips-list', id: 'script-chips-list' })
  const chipCount = el('span', { class: 'script-chips-count' })
  const chipTab = el('button', { type: 'button', class: 'script-chips-tab', 'aria-controls': 'script-chips-list', onclick: () => setChipsOut(!chipsOut) }, [
    el('span', { class: 'script-chips-chevron', 'aria-hidden': 'true', html: '<svg viewBox="0 0 20 20"><path d="M12 6l-4 4 4 4" /></svg>' }),
    chipCount,
  ])
  const chips = el('div', { class: 'script-chips', role: 'toolbar', 'aria-label': t`收起的脚本窗口`, hidden: true }, [chipTab, chipList])
  document.body.append(chips)
  // What shows now, by key: the window over the page (`showing`), the one beside the story (`beside`). How each shows is
  // its entry's `shape`: 'docked', 'big', 'full', 'split', or '' put away.
  let showing = null
  let beside = null
  const floating = () => frames.get(showing) ?? null
  const fullKey = () => (floating()?.shape === 'full' ? showing : null)
  const isFull = () => fullKey() !== null
  /** Over the story: not the small panel, nor the one beside it. */
  const isOver = () => Boolean(floating()) && floating().shape !== 'docked'
  const pane = splitPane(() => placeIfShown())
  // Who changes how the windows show, for CicaTavern.scriptWindow.onChange: the player (收起, 缩小, Escape, a chip, 放大, a
  // button of the bar), a script or a plugin by its own scriptWindow calls, else the app (a script drew or cleared its
  // window, another chat, a window made again). Said only of the window it was done to (`key`): another window that
  // goes away or comes back with it hears 'app'.
  let cause = null
  function by(who, key, run) {
    const was = cause
    cause = { who, key }
    try {
      return run()
    } finally {
      cause = was
    }
  }
  /** How window `key` shows now: 'full', 'big', 'docked', 'split' or 'away'. Under a full one nothing is seen of the one beside the story: it need not draw. */
  const modeOf = key => {
    const shape = frames.get(key)?.shape || 'away'
    return shape === 'split' && isFull() ? 'away' : shape
  }
  /**
   * Docked, the panel sits above the input box and the script buttons, wherever they are on this screen; in the visual
   * novel, above its text box (or the input box over it, while that is open).
   */
  function placeDock() {
    const vn = document.querySelector('.stage.vn-on')
    const spots = vn ? [vn.querySelector('.vn-box'), vn.classList.contains('vn-compose') ? document.querySelector('#composer') : null] : [document.querySelector('#composer')]
    const tops = spots.map(node => node?.getBoundingClientRect().top).filter(top => top > 0)
    const top = tops.length ? Math.min(...tops) : 0
    if (top > 0) for (const box of [floating()?.layer.box, chips]) box?.style.setProperty('--dock-bottom', `${Math.max(12, Math.round(window.innerHeight - top + 8))}px`)
  }
  const placeIfShown = () => {
    // The visual novel has no story to be beside: small there (or waiting for a big one to be put away), and beside it
    // again after.
    const stage = frames.get(beside) ?? (floating()?.split && floating().shape === 'docked' ? floating() : null)
    if (stage && (stage.shape === 'split') !== pane.possible()) {
      if (stage.shape === 'split' && isOver()) putAway(stage)
      else showFrame(stage, 'split')
    } else if (beside && fill()) settled(fullKey())
    const docked = floating()?.shape === 'docked'
    if (docked || !chips.hidden) placeDock()
    if (docked) placeSpot()
    if (!chips.hidden) placeChips()
  }
  window.addEventListener('resize', placeIfShown)

  // The docked panel dragged by its title row to where the player wants it, and resized by its edges and corners, both
  // kept on this device; a double click there puts it back above the input box, at its first size.
  const SPOT_KEY = 'agentTavernScriptDock'
  let spot = (() => {
    try {
      const kept = JSON.parse(localStorage.getItem(SPOT_KEY) || 'null')
      return kept && Number.isFinite(kept.x) && Number.isFinite(kept.y) ? kept : null
    } catch {
      return null
    }
  })()
  const keepSpot = () => {
    try {
      if (spot) localStorage.setItem(SPOT_KEY, JSON.stringify(spot))
      else localStorage.removeItem(SPOT_KEY)
    } catch {}
  }
  /** Where `spot` puts the docked panel, kept inside the window (a smaller window, a phone turned). */
  function placeSpot() {
    if (floating()?.shape !== 'docked') return spot
    const { box, panel } = floating().layer
    box.classList.toggle('moved', Boolean(spot))
    if (!spot) return null
    const x = Math.min(Math.max(0, spot.x), Math.max(0, window.innerWidth - panel.offsetWidth))
    const y = Math.min(Math.max(0, spot.y), Math.max(0, window.innerHeight - panel.offsetHeight))
    panel.style.setProperty('--dock-x', `${Math.round(x)}px`)
    panel.style.setProperty('--dock-y', `${Math.round(y)}px`)
    return { x, y }
  }
  // The docked panel's size: its width and its frame's height (--size-w, --size-body in style.css). Resized by a top or
  // left edge while above the input box, it stays there; by a right or bottom edge it stays where the player put it.
  const SIZE_KEY = 'agentTavernScriptDockSize'
  let size = null
  let forgetSize = () => {}
  const applySize = () => {
    const panel = floating()?.shape === 'docked' ? floating().layer.panel : null
    for (const [name, value] of [['--size-w', size?.w], ['--size-body', size?.h]]) {
      if (value) panel?.style.setProperty(name, `${Math.round(value)}px`)
      else panel?.style.removeProperty(name)
    }
  }
  // Loaded when it can be: an older server that has not the file still has the panel, without resizing.
  const resizing = import('/resize-grips.js').then(grips => {
    size = grips.readSize(SIZE_KEY)
    applySize()
    forgetSize = () => grips.keepSize(SIZE_KEY, null)
    return grips
  }).catch(() => null)
  /** A window's panel dragged, resized and put back while it is the docked one (`isDocked`). */
  function dockable({ box: layer, panel, head, body }, isDocked) {
    head.addEventListener('pointerdown', event => {
      if (!isDocked() || event.button !== 0 || event.target.closest('button')) return
      event.preventDefault()
      const box = panel.getBoundingClientRect()
      const dx = event.clientX - box.left
      const dy = event.clientY - box.top
      // The whole layer takes the pointer while dragging: over a frame (the story's, a script's) the moves would go to it.
      layer.classList.add('dragging')
      const move = moved => {
        spot = { x: moved.clientX - dx, y: moved.clientY - dy }
        spot = placeSpot()
      }
      const end = () => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', end)
        window.removeEventListener('pointercancel', end)
        layer.classList.remove('dragging')
        keepSpot()
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', end)
      window.addEventListener('pointercancel', end)
    })
    head.addEventListener('dblclick', event => {
      if (!isDocked() || event.target.closest('button')) return
      spot = null
      keepSpot()
      size = null
      applySize()
      forgetSize()
      placeSpot()
    })
    resizing.then(grips => grips?.addResizeGrips(panel, {
      el,
      min: { w: 260, h: 180 },
      allowed: isDocked,
      // As for a drag: the layer takes the pointer, not the frames under it.
      onStart: () => layer.classList.add('dragging'),
      onResize: (box, edge) => {
        const chrome = panel.offsetHeight - body.offsetHeight
        size = { w: box.w, h: Math.max(80, box.h - chrome) }
        applySize()
        if (spot || /[es]/.test(edge)) {
          spot = { x: box.left, y: box.top }
          spot = placeSpot()
        }
      },
      onEnd: () => {
        layer.classList.remove('dragging')
        grips.keepSize(SIZE_KEY, size)
        keepSpot()
      },
    }))
  }
  // The visual novel turned on or off, its input box opened or put away.
  const stage = document.querySelector('.stage')
  if (stage) new MutationObserver(() => requestAnimationFrame(placeIfShown)).observe(stage, { attributes: true, attributeFilter: ['class'] })

  const away = new Set((() => {
    try {
      const kept = JSON.parse(localStorage.getItem(AWAY_KEY) || '[]')
      return Array.isArray(kept) ? kept.filter(key => typeof key === 'string') : []
    } catch {
      return []
    }
  })())
  // Kept before a card's scripts shared a window: by each script's key (owner/name). One of the window's put away is
  // the window put away; they go when it is put away or brought back.
  const olderKeys = key => (key.startsWith('global/') ? [] : [...away].filter(kept => kept.startsWith(`${key}/`)))
  const isAway = key => away.has(key) || olderKeys(key).length > 0
  /** The player put a window away (on), or brought it back. */
  function setDismissed(entry, on) {
    entry.dismissed = on
    const key = entry.frame.dataset.script
    const older = olderKeys(key)
    if (away.has(key) === on && !older.length) return
    for (const kept of older) away.delete(kept)
    if (on) away.add(key)
    else away.delete(key)
    try {
      localStorage.setItem(AWAY_KEY, JSON.stringify([...away].slice(-AWAY_KEPT)))
    } catch {}
  }
  // The scripts whose layers over the whole window the player keeps small (自动全屏 off), by key, on this device.
  const noFull = new Set((() => {
    try {
      const kept = JSON.parse(localStorage.getItem(NO_FULL_KEY) || '[]')
      return Array.isArray(kept) ? kept.filter(key => typeof key === 'string') : []
    } catch {
      return []
    }
  })())
  const autoFull = entry => !noFull.has(entry.frame.dataset.script)
  function toggleAutoFull(key) {
    if (noFull.has(key)) noFull.delete(key)
    else noFull.add(key)
    try {
      localStorage.setItem(NO_FULL_KEY, JSON.stringify([...noFull].slice(-AWAY_KEPT)))
    } catch {}
    drawTools(frames.get(key))
  }
  // Which script's window was in front when its chat was left, the latest the highest: it is in front again when
  // several come back.
  const fronts = new Map()
  let frontCount = 0

  let chipsOut = false
  let peekTimer = 0
  function setChipsOut(out) {
    // Drawn again as they are (a window said its size just then), a moment's look goes on to its end.
    if (out !== chipsOut) clearTimeout(peekTimer)
    chipsOut = out
    chips.classList.toggle('out', out)
    chipList.inert = !out
    const names = [...chipList.children].map(chip => chip.textContent).join(' / ')
    const label = out ? t`收回屏幕边上` : t`收起的脚本窗口：${names}`
    chipTab.setAttribute('aria-expanded', String(out))
    chipTab.setAttribute('aria-label', label)
    chipTab.title = out ? label : t`${label}；点一下展开，按住拖动可以换位置`
  }
  // A press elsewhere on the page; one in a frame (the story's) only takes the focus from the page.
  document.addEventListener('pointerdown', event => chipsOut && !chips.contains(event.target) && setChipsOut(false), true)
  window.addEventListener('blur', () => chipsOut && setChipsOut(false))
  chips.addEventListener('pointerenter', () => clearTimeout(peekTimer))
  chips.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !chipsOut) return
    event.stopPropagation()
    setChipsOut(false)
    chipTab.focus()
  })

  // The tab dragged along the edge, or to the other one, to where it covers nothing (on a phone it sat over the 楼层
  // bar), kept on this device: a press that moves is a drag, not a press. Dragged back to where it started it follows
  // the input box again. Kept as { side, y }; before the tab it was the chips' own { x, y }.
  const CHIPS_KEY = 'agentTavernScriptChips'
  let chipSpot = (() => {
    try {
      const kept = JSON.parse(localStorage.getItem(CHIPS_KEY) || 'null')
      if (!kept || !Number.isFinite(kept.y)) return null
      if (kept.side === 'left' || kept.side === 'right') return { side: kept.side, y: kept.y }
      return Number.isFinite(kept.x) ? { side: kept.x + 60 < window.innerWidth / 2 ? 'left' : 'right', y: kept.y } : null
    } catch {
      return null
    }
  })()
  /** Where `chipSpot` puts the tab, inside the window, the chips opening toward its middle; → the spot as it was put. */
  function placeChips() {
    chips.classList.toggle('moved', Boolean(chipSpot))
    chips.classList.toggle('left', chipSpot?.side === 'left')
    const y = chipSpot ? Math.round(Math.min(Math.max(4, chipSpot.y), Math.max(4, window.innerHeight - chips.offsetHeight - 4))) : 0
    chips.classList.toggle('down', Boolean(chipSpot) && y < window.innerHeight / 2)
    if (!chipSpot) return null
    chips.style.setProperty('--chips-y', `${y}px`)
    return { side: chipSpot.side, y }
  }
  let chipDragged = false
  chips.addEventListener('pointerdown', event => {
    if (event.button !== 0) return
    const box = chips.getBoundingClientRect()
    const from = { x: event.clientX, y: event.clientY }
    let dragging = false
    const move = moved => {
      if (moved.pointerId !== event.pointerId) return
      // A finger moves a little in a tap: more room before it is a drag than for a mouse.
      if (!dragging && Math.hypot(moved.clientX - from.x, moved.clientY - from.y) < (event.pointerType === 'mouse' ? 6 : 12)) return
      if (!dragging) setChipsOut(false)
      dragging = true
      chips.classList.add('dragging')
      chipSpot = { side: moved.clientX < window.innerWidth / 2 ? 'left' : 'right', y: box.top + moved.clientY - from.y }
      chipSpot = placeChips()
    }
    const end = ended => {
      if (ended.pointerId !== event.pointerId) return
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      chips.classList.remove('dragging')
      if (!dragging) return
      // The press a drag ends with is not a press of the tab or a chip.
      chipDragged = true
      setTimeout(() => { chipDragged = false }, 0)
      // Back near where it started from: it follows the input box again.
      const home = window.innerHeight - (parseFloat(chips.style.getPropertyValue('--dock-bottom')) || 124)
      if (chipSpot?.side === 'right' && Math.abs(chipSpot.y + chips.offsetHeight - home) < 32) {
        chipSpot = null
        placeChips()
      }
      try {
        if (chipSpot) localStorage.setItem(CHIPS_KEY, JSON.stringify(chipSpot))
        else localStorage.removeItem(CHIPS_KEY)
      } catch {}
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  })
  chips.addEventListener('click', event => {
    if (!chipDragged) return
    event.preventDefault()
    event.stopPropagation()
  }, true)

  /** A chip for each script the player put away while it still has something on it; pressed, it comes back docked. */
  const overlayChips = new Map()
  function setOverlayChip(id, label, open) {
    if (!open) overlayChips.delete(id)
    else overlayChips.set(id, el('button', {
      type: 'button', class: 'btn small script-chip overlay-chip', text: label,
      onclick: () => { setChipsOut(false); open() },
    }))
    drawChips()
  }
  function drawChips() {
    // With one beside the story, whatever has no place then is a press away.
    const put = [...frames.values()].filter(entry => entry.visible && !entry.shape && (entry.dismissed || beside))
    chipList.replaceChildren(...put.map(entry => el('button', {
      type: 'button',
      class: 'btn small script-chip',
      text: entry.label,
      title: t`打开「${entry.label}」`,
      onclick: () => by('player', entry.frame.dataset.script, () => {
        setDismissed(entry, false)
        entry.declined = false
        entry.held = false
        showFrame(entry, wantsFull(entry) ? 'full' : smallOf(entry))
      }),
    })))
    // Not over the window while it is open: they come back when it is put away. Beside the small panel, though, where the
    // one from beside the story is among them, or is open.
    chipList.prepend(...overlayChips.values())
    const count = put.length + overlayChips.size
    const docked = floating()?.shape === 'docked'
    chips.hidden = !count || (Boolean(floating()) && !(docked && (beside || put.some(entry => entry.split))))
    chips.classList.toggle('by-panel', docked)
    chipCount.textContent = count > 1 ? String(count) : ''
    setChipsOut(chipsOut && !chips.hidden)
    if (!chips.hidden) {
      placeDock()
      placeChips()
    }
  }
  /** The docked window's head: 放大 or 全屏, and the 自动全屏 switch for a script that has had a layer over the whole window. */
  function drawTools(entry) {
    const { enlarge, autoSwitch } = entry.layer
    const full = Boolean(entry.full || entry.split)
    enlarge.hidden = entry.shape !== 'docked' && entry.shape !== 'split'
    enlarge.textContent = full ? t`全屏` : t`放大`
    enlarge.title = full ? t`盖住整个应用显示脚本的界面` : t`在大窗口里看`
    autoSwitch.hidden = entry.shape !== 'docked' || !entry.everFull || entry.split
    const on = autoFull(entry)
    autoSwitch.textContent = on ? t`自动全屏：开` : t`自动全屏：关`
    autoSwitch.title = on ? t`这个脚本的界面铺满窗口时自动盖住整个应用；点一下改成留在小窗里` : t`这个脚本的界面铺满窗口时也留在小窗里；点一下改成自动盖住整个应用`
    autoSwitch.setAttribute('aria-pressed', String(on))
  }
  // What had the focus before the window went full: it gets it back after.
  let focusBefore = null
  /**
   * Full for a layer that leaves SillyTavern's input box free (compat.js covers: 'stage'), the window lets the app's own
   * through: a hole in it where the box is, which its frame is told of, so that the script lays its own around it. Not in
   * the visual novel, which has the box put away.
   */
  const composer = document.querySelector('#composer')
  function placeStage(entry) {
    const { frame, shape, layer: { box: layer } } = entry
    if (shape !== 'full' && !entry.hole && !layer.style.clipPath) return
    const box = shape === 'full' && entry.full && entry.stage && !document.querySelector('.stage.vn-on') ? composer?.getBoundingClientRect() : null
    const all = layer.getBoundingClientRect()
    const shows = Boolean(box && box.height > 0 && box.top > all.height / 3)
    layer.classList.toggle('stage', shows)
    const at = shows ? ['left', 'top', 'right'].map(name => Math.round(box[name])) : []
    const [left, top, right] = at
    // As wide as the window, as on a phone, the box is cut off below: a plain rectangle. Any other shape costs a mask as big
    // as the screen for every layer of the script's, and Chrome on an Android phone then left pieces of them out.
    const wide = shows && left <= all.left && right >= all.right
    layer.style.clipPath = wide ? `inset(0 0 ${all.bottom - top}px)` : shows ? `polygon(0 0, 100% 0, 100% 100%, ${right}px 100%, ${right}px ${top}px, ${left}px ${top}px, ${left}px 100%, 0 100%)` : ''
    const now = shows ? `${at}/${all.height}` : ''
    if (now === entry.hole) return
    entry.hole = now
    const inner = frame.getBoundingClientRect()
    frame.contentWindow?.postMessage({ agentTavernInputBox: shows ? { left: left - inner.left, top: top - inner.top, width: right - left, height: inner.bottom - top } : null }, '*')
  }
  const stageAgain = () => floating() && placeStage(floating())
  if (composer) new ResizeObserver(stageAgain).observe(composer)
  window.addEventListener('resize', stageAgain)
  /** How a window shows, on its own layer. */
  function dress(entry, shape) {
    const { box, panel, head } = entry.layer
    entry.shape = shape
    box.classList.toggle('open', Boolean(shape))
    for (const name of ['docked', 'full', 'split']) box.classList.toggle(name, shape === name)
    box.setAttribute('aria-hidden', String(!shape))
    panel.setAttribute('aria-modal', String(shape === 'big' || shape === 'full'))
    head.title = shape === 'docked' ? t`按住标题拖到想放的地方，拖边角调大小；双击标题回到右下角、恢复原来的大小` : ''
    entry.frame.classList.toggle('shown', Boolean(shape))
  }
  /** A window out of its place, which is free then. */
  function leave(entry) {
    const key = entry.frame.dataset.script
    if (entry.shape === 'split') keepSize(entry.frame, true)
    if (showing === key) showing = null
    if (beside === key) beside = null
    entry.called = false
    // What its button was pressed for has been shown: what it draws from now on is no answer to that press.
    entry.pressedAt = 0
    dress(entry, '')
    placeStage(entry)
  }
  /**
   * A free place goes to a window waiting for one (not one put away, by the player or by itself; nor `but`, which just
   * left). Where the story has only the lower half left, on a phone, a small panel over it would leave nothing to read:
   * there it waits for the other to be put away, or shows when it is asked for. → whether anything changed.
   */
  function fill(but = '') {
    let changed = false
    const possible = pane.possible()
    const crowded = () => Boolean(beside) && pane.above()
    if (crowded() && floating()?.shape === 'docked' && !floating().called) {
      leave(floating())
      changed = true
    }
    const waiting = [...frames.values()].filter(entry => entry.visible && !entry.shape && !entry.dismissed && !entry.held && entry.frame.dataset.script !== but)
    const take = (entry, shape) => {
      keepSize(entry.frame, false)
      dress(entry, shape)
      changed = true
      return entry.frame.dataset.script
    }
    const stage = beside || !possible ? null : waiting.find(entry => entry.split)
    if (stage) beside = take(stage, 'split')
    const next = showing ? null : waiting.find(entry => !(possible && entry.split) && (wantsFull(entry) || !crowded()))
    if (next) showing = take(next, wantsFull(next) ? 'full' : 'docked')
    return changed
  }
  /** After the places changed hands: the story's room, where the small panel lies, the chips, the focus, and what each script is told. `before`: the window that was full till now. */
  function settled(before) {
    pane.set(frames.get(beside)?.layer.box ?? null)
    if (floating()?.shape === 'docked') {
      placeDock()
      applySize()
      placeSpot()
    }
    for (const entry of frames.values()) {
      placeStage(entry)
      if (entry.shape) drawTools(entry)
    }
    drawChips()
    const now = fullKey()
    if (now && now !== before) enterFull(before)
    if (!now && before) leaveFull()
    tellModes()
  }
  /**
   * A window shown small ('docked'), 'big', 'full' over the whole app, or beside the story ('split'; small where there is
   * no story to be beside): in the place of the one there, if there is one.
   */
  function showFrame(entry, mode) {
    const key = entry.frame.dataset.script
    const before = fullKey()
    const shape = mode === 'split' && !pane.possible() ? 'docked' : mode
    const other = frames.get(shape === 'split' ? beside : showing)
    if (other && other !== entry) leave(other)
    if (showing === key) showing = null
    if (beside === key) beside = null
    if (shape === 'split') beside = key
    else showing = key
    // By somebody's word, not for having drawn something: so till it is put away.
    entry.called = cause?.key === key || (entry.called && Boolean(entry.shape))
    keepSize(entry.frame, false)
    dress(entry, shape)
    fill()
    settled(before)
  }
  /** The keys go to the script (a galgame steps on with Enter and Space); told once that the app is under it. */
  function enterFull(before) {
    if (!before) focusBefore = document.activeElement
    // A stage leaves the input box free, and may be ready only seconds after the player began to type there.
    const entry = floating()
    if (!(entry.layer.box.classList.contains('stage') && composer?.contains(focusBefore))) entry.frame.focus()
    // Beside the story it was the player who pressed 全屏: nothing to explain.
    if (entry.split) return
    try {
      if (localStorage.getItem(FULL_TOLD_KEY)) return
      localStorage.setItem(FULL_TOLD_KEY, '1')
    } catch {
      return
    }
    toast(entry.stage ? t`脚本的界面铺满了窗口，输入框留在下面；顶部可以缩小或收起` : t`脚本的界面铺满了窗口，盖住了整个应用；顶部可以缩小或收起`, 6000)
  }
  function leaveFull() {
    if (focusBefore?.isConnected && !composer?.contains(document.activeElement)) focusBefore.focus?.({ preventScroll: true })
    focusBefore = null
  }
  /**
   * Each frame told how it shows now, so a script's window measures itself again when it goes full (compat.js), and
   * with whose doing it changed (CicaTavern.scriptWindow.onChange). A plugin's frames that are not a window (its panel,
   * its settings page) are told of the plugin's own window (windowKeyOf).
   */
  function tellModes() {
    for (const entry of frames.values()) {
      const key = entry.frame.dataset.script
      const now = modeOf(key)
      if (entry.mode !== now) {
        entry.mode = now
        entry.modeBy = cause?.key === key ? cause.who : 'app'
        if (now !== entry.asked) entry.asked = ''
        if (entry.plugin && windowKeyOf(`plugin:${entry.plugin}`) === key) toPluginFrames(entry.plugin, { agentTavernMode: now, by: entry.modeBy })
      }
      if (entry.toldMode === now) continue
      if (!frameListens(entry.frame)) continue
      entry.toldMode = now
      entry.frame.contentWindow?.postMessage({ agentTavernMode: now, by: entry.modeBy }, '*')
    }
  }
  /**
   * Full when it has a layer over the whole window that the player did not shrink, and it goes full by itself. One that
   * asked to be beside the story fills the room it has there: that is no wish for the whole app.
   */
  const wantsFull = entry => Boolean(entry.full && !entry.split && !entry.declined && autoFull(entry))
  /** Where it shows when it is not big or full: beside the story when it asked for that, else the small panel. */
  const smallOf = entry => (entry.split ? 'split' : 'docked')
  /**
   * A window put away from beside the story stays laid out at the size it had, till it is shown again: in the big
   * window's room a script drawing to a canvas would make a new one for nobody, and a far
   * bigger one (559 × 978 to 1398 × 1053).
   */
  function keepSize(frame, on) {
    const { clientWidth, clientHeight } = on ? frame : {}
    for (const [end, side] of [['Width', clientWidth], ['Height', clientHeight]]) frame.style[`min${end}`] = frame.style[`max${end}`] = on ? `${side}px` : ''
  }
  /**
   * A window put away. Another one that waits for its place and that the player has not put away comes in it (a floating
   * panel the big window covered: small again, or full when that is what it has), unless `next` is false.
   */
  function putAway(entry, { next = true } = {}) {
    const before = fullKey()
    leave(entry)
    if (next) fill(entry.frame.dataset.script)
    settled(before)
  }
  /** The player puts the window away: what it shows stays away until its button is pressed, though it changes. */
  function close(key) {
    const entry = frames.get(key)
    if (!entry?.shape) return
    setDismissed(entry, true)
    by('player', key, () => putAway(entry))
    // Out for a moment, then in behind the tab: seen where it went.
    if (!chips.hidden) peekChips()
  }
  /** The chips out for a moment, then in behind the tab. */
  function peekChips() {
    setChipsOut(true)
    clearTimeout(peekTimer)
    peekTimer = setTimeout(() => setChipsOut(false), CHIPS_PEEK_MS)
  }
  /** Full no more by the player's word: small (or beside the story) again, and not full by itself while that same layer stays. */
  function shrink(key) {
    const entry = frames.get(key)
    if (!entry) return
    entry.declined = true
    by('player', key, () => showFrame(entry, smallOf(entry)))
  }
  function goFull(entry) {
    entry.declined = false
    showFrame(entry, 'full')
  }
  // An Escape (or the back key) for the full window goes to its script first; it answers whether it did something with
  // it (scriptKey), and the window shrinks when it did not, or did not answer at all.
  let keyWait = 0
  function escapeToScript() {
    const key = showing
    const entry = frames.get(key)
    if (!entry) return
    clearTimeout(keyWait)
    keyWait = setTimeout(() => fullKey() === key && shrink(key), KEY_ANSWER_MS)
    if (frameListens(entry.frame)) entry.frame.contentWindow?.postMessage({ agentTavernKey: 'Escape' }, '*')
  }
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !isOver()) return
    if (isFull()) {
      event.preventDefault()
      escapeToScript()
    } else close(showing)
  })

  // For the chat open now: whose scripts (`owners`: its card and preset as they were read), the scripts, the windows
  // made so far (a window's key → { frame, ready, scripts, … }) and the presets for the scripts that read them.
  let shown = { chatId: '', owners: '', list: null, presets: null, cardName: '' }
  const frames = new Map()
  let starting = 0 // which start of the chat's scripts is current (a later chat drops an earlier one)

  function dropFrames() {
    for (const key of [beside, showing]) if (key) fronts.set(key, ++frontCount)
    const before = fullKey()
    for (const entry of frames.values()) if (entry.shape) leave(entry)
    settled(before)
    for (const entry of frames.values()) {
      releaseScriptFrame(entry.frame)
      entry.layer.box.remove()
    }
    frames.clear()
    starting++
    drawChips()
  }

  /** One window gone (its owner's scripts changed, or it is made again): the others keep running. */
  function dropWindow(key) {
    const entry = frames.get(key)
    if (!entry) return
    if (entry.shape) putAway(entry, { next: false })
    releaseScriptFrame(entry.frame)
    entry.layer.box.remove()
    frames.delete(key)
    drawChips()
  }

  /**
   * A script's key (its variables, its window): a plugin's under its plugin's id (plugin/<id>/<name>), never its name
   * alone, so a script of the player's named so after the plugin is gone starts with nothing of it (the reviewer's 2 on
   * the release-p0 merge); what it kept under its name before is moved there once. A plugin renamed since goes on under
   * the name it had first (`keptAs`, server/plugins.mjs keptNameOf): its variables stay where every browser has them.
   */
  function keyOfScript(script, owner) {
    if (!script.plugin) return `${owner.ownerKey}/${script.name}`
    const name = script.keptAs ?? script.name
    const key = `plugin/${script.plugin}/${name}`
    moveScriptVariables(`${owner.ownerKey}/${name}`, key)
    return key
  }

  /**
   * A list of the server's (buttonsOf) as this page keeps it: each script and button says whose it is, and which window
   * the script runs in (`group`): its card's, its preset's; its own when it asked for one; a global script's own (each
   * global script is its own owner, a plugin's script too).
   */
  function tagged(list, owner) {
    return {
      page: (list?.page ?? []).map(script => {
        const key = keyOfScript(script, owner)
        return { ...script, ...owner, key, group: script.own || owner.owner === 'global' ? key : owner.ownerKey }
      }),
      server: (list?.server ?? []).map(item => ({ ...item, ...owner })),
    }
  }

  /** The scripts that run in window `group` now (one loaded from an address only while the library switch is on). */
  // A plugin's script whose plugin is gone (another device took it out) is not run either.
  const scriptsOf = group => (shown.list?.page ?? []).filter(script => script.group === group && !(script.remote && !librariesOn()) && !(script.plugin && !pluginOf(script.plugin)))
  // A script's code and the variables it ships with, as a short sign (worked out once for each script read).
  const codeSigns = new WeakMap()
  function codeSign(script) {
    if (!codeSigns.has(script)) {
      const text = `${script.onDemand || script.content}\n${JSON.stringify(script.data ?? {})}`
      let hash = 2166136261
      for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
      codeSigns.set(script, `${text.length}:${(hash >>> 0).toString(36)}`)
    }
    return codeSigns.get(script)
  }
  /**
   * What a window was made from: when this changes (a script edited, added, taken away), it is made again. So are the
   * hosts of its plugin (联网 off or on again): its policy is set once, when it is made.
   */
  const signOf = scripts => JSON.stringify(scripts.map(script => [script.key, script.id ?? '', codeSign(script), script.plugin ? pluginOf(script.plugin)?.hosts ?? [] : 0]))

  /**
   * The bar for `chat` (null: none open). Another chat drops every window and starts its own; the same chat with its
   * preset or global scripts changed drops and starts again only the windows whose scripts changed.
   * @param which - { card: the card has scripts for the page, cardName, cardSign (changes when they may have), preset: { id, name, sign } when the chat's preset
   *   has (sign changes with its scripts and switches), else null; global: { sign } when the global scripts have }
   */
  async function show(chat, which = {}) {
    const preset = chat && which.preset ? which.preset : null
    const global = chat && which.global ? which.global : null
    const owners = chat ? JSON.stringify([chat.cardId, which.card === true, which.card ? which.cardSign ?? 0 : 0, preset?.id ?? '', preset?.sign ?? '', global?.sign ?? '']) : ''
    const otherChat = !chat || chat.id !== shown.chatId
    // Asked again while the first reading is on its way: the later one's answer counts, and starts the scripts.
    const fresh = otherChat || owners !== shown.owners || !shown.list
    if (otherChat) dropFrames()
    if (!chat) {
      shown = { chatId: '', owners: '', list: null, presets: null, cardName: '', cardExtensions: null }
      bar.hidden = true
      // Each button holds its script, a stage's megabytes of code with it.
      bar.replaceChildren()
      return
    }
    if (owners !== shown.owners || !shown.list) {
      // The same chat: its windows go on with the presets as they were till they are read again (startAll), and are told of
      // a change meanwhile (refreshPresets). The code brought for a press is not asked for again.
      const brought = new Map((otherChat ? [] : shown.list?.page ?? []).filter(script => script.onDemand && script.content).map(script => [script.onDemand, script.content]))
      shown = { chatId: chat.id, owners, list: null, presets: otherChat ? null : shown.presets, reread: true, cardName: which.cardName ?? '', cardExtensions: null }
      const reading = shown
      const none = { page: [], server: [] }
      const [own, presetList, globalList] = await Promise.all([
        which.card ? api(`/api/cards/${chat.cardId}/script-buttons?later=1`).catch(() => null) : none,
        preset ? api(`/api/presets/${preset.id}/script-buttons`).catch(() => null) : none,
        global ? api('/api/global-scripts/script-buttons').catch(() => null) : none,
      ])
      // The card's extensions (its data as SillyTavern keeps it) for a script that reads them: they can be megabytes.
      const extensions = own?.page?.some(script => !script.onDemand && READS_EXTENSIONS.test(String(script.content ?? ''))) ? await api(`/api/cards/${chat.cardId}/extensions`).catch(() => null) : null
      if (shown !== reading) return
      shown.cardExtensions = extensions
      const fromGlobal = tagged(globalList, { owner: 'global', ownerKey: 'global', ownerName: '' })
      const fromPreset = tagged(presetList, { owner: 'preset', ownerKey: `preset:${preset?.id}`, ownerName: preset?.name ?? '' })
      const fromCard = tagged(own, { owner: 'card', ownerKey: chat.cardId, ownerName: '' })
      const all = [fromGlobal, fromPreset, fromCard]
      shown.list = { page: all.flatMap(list => list.page), server: all.flatMap(list => list.server) }
      for (const script of shown.list.page) if (script.onDemand && !script.content) script.content = brought.get(script.onDemand) ?? ''
      // The same chat: the windows whose scripts are as they were keep running.
      for (const [key, entry] of [...frames]) if (entry.sign !== signOf(scriptsOf(key))) dropWindow(key)
    }
    shown.chatId = chat.id
    const titleOf = item => buttonTitle(item, pluginOf)
    // Shown cleaned and cut short (buttonLabel), the whole name in its tip when cut; pressed with the name as written,
    // the event its script listens for.
    const shownAs = (name, title) => {
      const label = buttonLabel(name)
      return { label, title: label === buttonLabel(name, Infinity) ? title : `${buttonLabel(name, Infinity)}\n${title}` }
    }
    const buttons = barButtons(shown.list, pluginOf).map(({ kind, item, name }) => (kind === 'server'
      ? { ...shownAs(name, titleOf(item)), owner: item.owner, press: () => serverEvent(name, [], item.owner) }
      : { ...shownAs(name, titleOf({ ...item, script: item.name })), owner: item.owner, beside: Boolean(item.onDemand), press: () => pressOnPage(item, name) }))
    bar.replaceChildren(...buttons.map(item => el('button', {
      type: 'button',
      class: `btn small script-btn${item.owner === 'card' ? '' : ' from-preset'}`,
      text: item.label,
      title: item.title,
      // Opening a stage beside the story is no reason to lose the place in a line half written.
      onpointerdown: event => item.beside && event.pointerType === 'mouse' && composer?.contains(document.activeElement) && event.preventDefault(),
      onclick: () => Promise.resolve(item.press()).catch(error => toast(error.message, 6000)),
    })))
    bar.hidden = !buttons.length
    if (fresh) startAll(chat.id)
  }

  /**
   * Every window of the chat's page scripts not running yet, one after another once the chat is drawn: the global ones,
   * the preset's, then the card's; not one that waits for its button.
   */
  async function startAll(chatId) {
    const run = ++starting
    await new Promise(resolve => setTimeout(resolve, START_AFTER_MS))
    const page = (shown.list?.page ?? []).filter(script => !script.onDemand)
    if ((!shown.presets || shown.reread) && page.some(script => mayUsePresets(String(script.content ?? ''), script.remote === true))) {
      const presets = await api(`/api/chats/${chatId}/th-preset`).catch(() => null)
      if (run !== starting) return
      shown.presets = presets ?? shown.presets
      shown.reread = false
      // The windows kept running from before the chat's preset changed read the presets as they are now.
      if (presets) for (const entry of frames.values()) if (frameListens(entry.frame)) entry.frame.contentWindow?.postMessage({ agentTavernPresets: presets }, '*')
    }
    for (const group of new Set(page.map(script => script.group))) {
      if (run !== starting || shown.chatId !== chatId) return
      if (!scriptsOf(group).length) continue
      try {
        await windowOf(group).ready
      } catch {
        return // no chat open any more
      }
    }
  }

  /**
   * What a script that waited for its button needs to start, read at the press: its code, and the presets or the card's
   * extensions when it uses them. → whether the chat it was pressed in is still open.
   */
  async function bringCode(script) {
    const chatId = shown.chatId
    const here = () => shown.chatId === chatId && getChat()?.id === chatId
    // The list may be read again meanwhile (the chat's preset changed): the code goes to the script as it is listed then.
    const listed = () => shown.list?.page.find(one => one.key === script.key) ?? script
    if (!listed().content) {
      const { content, onDemand } = await api(`/api/cards/${script.ownerKey}/script-code?name=${encodeURIComponent(script.name)}`)
      if (!here()) return false
      // The card was changed on another device since the chat was opened.
      if (onDemand !== listed().onDemand) throw new Error(t`这张卡刚更新过，请重新打开对话`)
      listed().content = content
    }
    const code = listed().content
    if (!shown.presets && mayUsePresets(code, script.remote === true)) {
      const presets = await api(`/api/chats/${chatId}/th-preset`).catch(() => null)
      if (!here()) return false
      shown.presets = presets
    }
    if (!shown.cardExtensions && script.owner === 'card' && READS_EXTENSIONS.test(code) && READS_CARD.test(code)) {
      const extensions = await api(`/api/cards/${script.ownerKey}/extensions`).catch(() => null)
      if (!here()) return false
      shown.cardExtensions = extensions
    }
    return true
  }

  /** The code a window's page holds as data, and has its stand-in load (compat.js __agentTavernRunScripts). */
  const scriptsPage = scripts => `<script type="application/json" id="agent-tavern-scripts">${JSON.stringify(scripts.map(script => String(script.content))).replace(/</g, '\\u003c')}</script><script>window.__agentTavernRunScripts && window.__agentTavernRunScripts()</script>`

  /** What the panel calls a window: its script's name, or whose scripts they are when there are several. */
  function labelOf(scripts) {
    const [first] = scripts
    if (first.plugin) return t`${first.name}（插件）`
    if (first.owner === 'global') return t`${first.name}（全局）`
    if (scripts.length === 1) return first.owner === 'preset' ? t`${first.name}（预设）` : first.name
    if (first.owner === 'preset') return t`预设「${first.ownerName}」的脚本`
    return shown.cardName ? t`「${shown.cardName}」的脚本` : t`这张卡的脚本`
  }

  /**
   * Window `group`: its owner's page scripts together, each a module of its own, as they share SillyTavern's page there
   * (compat.js). Made when the chat opens or at the first press of one of its buttons: loaded when `ready` resolves.
   */
  function windowOf(group) {
    const scripts = scriptsOf(group)
    const made = frames.get(group)
    // One whose page went elsewhere (render.js marks it away and empties it) is made again; one between its own pages
    // (leaving) is told nothing until it says hello again.
    const gone = made && (!made.frame.isConnected || 'away' in made.frame.dataset)
    const chat = getChat()
    const context = chat && scripts.length ? frameContext(chat) : null
    // The card's own markup its scripts look for (plans/63): only the card's window gets copies of it, in its stand-in
    // chat. Known only once the chat's frame-info came: a window made before then is made again (发版前审查 13).
    const mirrorAnchors = scripts[0]?.owner === 'card' && !scripts[0].plugin && Array.isArray(context?.mirrorAnchors) && context.mirrorAnchors.length ? context.mirrorAnchors : null
    if (made && !gone && made.sign === signOf(scripts) && (!context || made.mirror === JSON.stringify(mirrorAnchors))) return made
    if (made) dropWindow(group)
    if (!scripts.length) throw new Error(t`没有可以运行的脚本`)
    if (!context) throw new Error(t`没有打开的对话`)
    const [first] = scripts
    // A global script is its own owner (global:<name>): its storage and what it may do are its own, not all of theirs.
    // A plugin's is its plugin's (plugin:<id>, from its record, never its name: the reviewer's M-a on b730d1a and 6 on
    // 51e5c05), for its storage and what it may do alike, held to the hosts the plugin declared.
    const plugin = first.plugin ? pluginOf(first.plugin) : null
    if (first.plugin && !plugin) throw new Error(t`这个插件已经不在了`)
    const ownerKey = plugin ? `plugin:${plugin.id}` : first.owner === 'global' ? `global:${first.name}` : first.ownerKey
    // A plugin's window follows the plugin's own state (on, not locked), never the open card's: a card with 脚本 off or
    // held by the workshop does not stop a plugin (the reviewer's 1 on the release-p0 merge).
    const own = first.owner === 'card' ? {} : { owner: ownerKey, ...ownerContext(ownerKey), ...(plugin ? { plugin: true, hosts: plugin.hosts, scriptsOff: !pluginRunnable(plugin) } : {}) }
    const code = scripts.map(script => script.content).join('\n')
    const presets = shown.presets && mayUsePresets(code, scripts.some(script => script.remote === true)) ? { presets: shown.presets } : {}
    // Each script's own id, as Tavern Helper has it (getScriptId), none the same in one window.
    const ids = new Set()
    const listed = scripts.map(script => {
      const id = script.id && !ids.has(script.id) ? script.id : script.key
      ids.add(id)
      return { key: script.key, id, name: script.name, ...(script.onServer ? { onServer: true } : {}) }
    })
    // Their own variables: what each one's author shipped (its data), as it last saved them here.
    const vars = { ...context.vars, scripts: Object.fromEntries(scripts.map(script => [script.key, storedScriptVariables(script.key, script.data)])) }
    const cardData = first.owner === 'card' && shown.cardExtensions ? { cardData: { extensions: shown.cardExtensions } } : {}
    const frame = htmlFrame(scriptsPage(scripts), { ...context, ...own, ...presets, ...cardData, vars, scripts: listed, scriptCode: code, scriptFrame: labelOf(scripts), stubChat: LOOKS_FOR_CHAT.test(code) || Boolean(mirrorAnchors), stubBars: LOOKS_FOR_BARS.test(code), mirrorAnchors })
    frame.classList.add('script-frame')
    frame.removeAttribute('loading')
    frame.dataset.script = group
    frame.dataset.scripts = JSON.stringify(scripts.map(script => script.key))
    const ready = new Promise(resolve => {
      const timer = setTimeout(resolve, READY_MS)
      // Their own setup (`$(fn)`, after waitGlobalInitialized) runs right after it loads.
      frame.addEventListener('pageload', () => {
        clearTimeout(timer)
        setTimeout(resolve, 150)
      }, { once: true })
    })
    const label = labelOf(scripts)
    const layer = layerFor(group, label)
    chips.before(layer.box)
    layer.body.append(frame)
    // full: it has a layer over the whole window; declined: the player shrank it while that layer stays; everFull: it
    // has had one (its 自动全屏 switch shows). By its own asking (CicaTavern.scriptWindow): held, it put itself away and
    // stays away till asked for or drawn anew; wanted, the size it asked for before anything was drawn ({ size, at });
    // asked, the size it shows at by that, till it shows otherwise; split, it goes beside the story where others are small.
    // shape: how it shows on its layer; called: that was somebody's word (showFrame); hole: where the input box shows
    // through it (placeStage). `plugin`: whose it is, for a plugin's. mode, modeBy: what it was told, and whose doing that
    // was (tellModes).
    const entry = { frame, ready, sign: signOf(scripts), mirror: JSON.stringify(mirrorAnchors), scripts: scripts.map(script => script.key), visible: false, full: false, stage: false, declined: false, everFull: false, pressedAt: 0, backAs: '', madeAt: Date.now(), dismissed: isAway(group), label, layer, shape: '', called: false, hole: '', toldMode: '', failed: false, plugin: first.plugin ?? null, held: false, wanted: null, asked: '', split: false, mode: 'away', modeBy: 'app' }
    frames.set(group, entry)
    // Told as its page loads too: nobody was there to hear what it was told before (one made again while put away drew on).
    frame.addEventListener('pageload', () => {
      if (frames.get(group) !== entry) return
      entry.toldMode = ''
      tellModes()
    })
    return entry
  }

  async function pressOnPage(script, name, args = []) {
    if (script.remote && !librariesOn()) throw new Error(t`「${script.name}」要从网上加载，先在 设置 → 更多 → 隐私与网络 里打开「加载酒馆助手脚本库」`)
    if (script.onDemand && !(await bringCode(script))) return
    const entry = windowOf(script.group)
    entry.pressedAt = Date.now()
    entry.declined = false
    entry.held = false
    setDismissed(entry, false)
    await entry.ready
    // Its page may take seconds to load: what it then shows is still this press's, unless the player put it away or left.
    if (frames.get(script.group) !== entry) return
    if (!entry.dismissed) entry.pressedAt = Date.now()
    // To that script's listeners only: another of the window may have a button of the same name.
    if (frameListens(entry.frame)) entry.frame.contentWindow?.postMessage({ agentTavernButton: name, args, script: script.key }, '*')
    // Its window put away with something still on it: a press brings it back (the frame says nothing new then). One
    // script's window comes back big. In a window of several, what is on it may be another's (a floating ball beside a
    // button that draws nothing): it stays as it is, or comes back small, and goes big when more is drawn after the
    // press (the frame says so then, compat.js).
    if (!entry.visible) return
    by('player', script.group, () => {
      if (wantsFull(entry)) showFrame(entry, 'full')
      else if (entry.split) showFrame(entry, 'split')
      else if (entry.scripts.length === 1) showFrame(entry, 'big')
      else if (!entry.shape) showFrame(entry, 'docked')
    })
  }

  /**
   * The window `owner`'s frame means by CicaTavern.scriptWindow (`owner`: a card's id, 'preset:…', 'global:…' or
   * 'plugin:…', as its frames have it): its own when it is a script's window; else, for a plugin's panel or settings page,
   * that of the plugin's first script that runs on the page. A page inside a message has none.
   */
  function windowKeyOf(owner, frameId = '') {
    const own = frameId ? [...frames.values()].find(entry => entry.frame.dataset.frame === frameId) : null
    if (own && own.frame.dataset.card === owner) return own.frame.dataset.script
    if (!owner.startsWith('plugin:')) return null
    const first = (shown.list?.page ?? []).find(script => script.plugin === owner.slice('plugin:'.length) && scriptsOf(script.group).length)
    return first?.group ?? null
  }

  /**
   * A frame asks about its own window (app.js, CicaTavern.scriptWindow): `open` at `size` (WINDOW_SIZES), `close`, or how
   * it shows now (`mode`). `clicked`: the player just clicked in the frame that asks
   * (compat.js installFrameBridge); a click in another frame of the same owner counts as well (a plugin's panel's button
   * that asks its script to open the window): one of them has the focus, and the click's activation reaches this page.
   * → { ok, mode, reason? }; reason 'dismissed' (the player put it away and has not clicked in its frames since),
   * 'no-chat', 'no-script' (no script of the owner's runs on the page).
   * Rules (plans/75 第 2 节): what the player did in the owner's own frames is the player's word, as a press of its button
   * on the bar: a window the player put away comes back and is no longer kept away. Without that, a window the player
   * put away stays away (its chip lights up a moment, for the player to see where it is); one not put away opens. The
   * script putting it away is not the player's word: nothing is kept, the buttons and the script open it again.
   */
  async function scriptWindow(owner, { action = 'mode', size } = {}, { frame = '', clicked = false } = {}) {
    const key = windowKeyOf(owner, frame)
    const who = owner.startsWith('plugin:') ? 'plugin' : 'script'
    const focused = document.activeElement
    const inOwn = clicked || (navigator.userActivation?.isActive === true && focused?.tagName === 'IFRAME' && focused.dataset.card === owner)
    if (action === 'mode') return { ok: true, mode: modeOf(key) }
    if (action === 'close') {
      const entry = key ? frames.get(key) : null
      if (!entry) return { ok: true, mode: 'away' }
      entry.wanted = null
      if (entry.visible) entry.held = true
      if (entry.shape) by(who, key, () => putAway(entry))
      return { ok: true, mode: modeOf(key) }
    }
    if (!getChat()) return { ok: false, mode: 'away', reason: 'no-chat' }
    if (!key) return { ok: false, mode: 'away', reason: 'no-script' }
    let entry
    try {
      const [script] = scriptsOf(key)
      if (script?.onDemand && !(await bringCode(script))) return { ok: false, mode: 'away', reason: 'no-chat' }
      entry = windowOf(key)
    } catch {
      return { ok: false, mode: 'away', reason: 'no-script' }
    }
    if (entry.dismissed && !inOwn) {
      drawChips()
      if (!chips.hidden && entry.visible) peekChips()
      return { ok: false, mode: modeOf(key), reason: 'dismissed' }
    }
    const want = WINDOW_SIZES.includes(size) ? size : 'big'
    if (inOwn) setDismissed(entry, false)
    entry.held = false
    entry.declined = false
    entry.split = want === 'split'
    // Nothing drawn yet (a plugin that opens, then draws): it opens at that size when it draws, soon (as after a press).
    entry.wanted = { size: want, at: Date.now() }
    await entry.ready
    if (frames.get(key) !== entry) return { ok: false, mode: modeOf(key), reason: 'no-script' }
    if (entry.visible) {
      entry.wanted = null
      by(who, key, () => showFrame(entry, want))
      entry.asked = want
    }
    return { ok: true, mode: modeOf(key) }
  }

  /**
   * A card event another frame emitted (a status bar's button, another owner's script): to the windows with scripts
   * that listen for it, made if not yet, as an event (not a press: nothing pops up). Not back to the frame it came from,
   * and not passed on again from there.
   */
  async function deliver(type, args = [], from = '') {
    const heard = (shown.list?.page ?? []).filter(script => (script.events.includes(type) || (script.onDemand && script.buttons.includes(type))) && !(script.remote && !librariesOn()))
    for (const group of new Set(heard.map(script => script.group))) {
      let entry
      try {
        // One that waits for its button is started by that button's event alone (a link in the story that opens the stage).
        const waits = frames.has(group) ? null : heard.find(script => script.group === group && script.onDemand)
        if (waits && (!waits.buttons.includes(type) || !(await bringCode(waits)))) continue
        entry = windowOf(group)
      } catch {
        continue
      }
      if (entry.frame.dataset.frame === from) continue
      await entry.ready
      if (frameListens(entry.frame)) entry.frame.contentWindow?.postMessage({ agentTavernEvent: { type, args } }, '*')
    }
  }

  /**
   * A script of a window failed as it started (compat.js): said once for that window, the message cut short there (in
   * Safari it holds the code that failed), and each one whole in 错误日志 with its line and stack.
   */
  function scriptError({ script, message, line = 0, stack = '' }, context = {}) {
    const entry = [...frames.values()].find(item => item.frame.dataset.frame === context.frame)
    if (!entry || Date.now() - entry.madeAt > FAILS_STARTING_MS) return
    const logged = entry.logged || (entry.logged = new Set())
    const key = `${script}\n${message}`
    if (logged.has(key) || logged.size >= 10) return
    logged.add(key)
    // Whose it is: the window's name says (a card's, a preset's, a global one, a plugin's).
    const where = entry.scripts.length > 1 ? t`${entry.label}「${script}」` : t`脚本「${entry.label}」`
    logError(line ? t`${where}第 ${line} 行：${message}` : t`${where}：${message}`, stack)
    if (entry.failed) return
    entry.failed = true
    const short = message.length > 120 ? `${message.slice(0, 120)}…` : message
    toast(t`脚本「${script}」出错了：${short}`, 8000, { log: true })
  }

  // A script that reloads its window (reloadIframe): made again with the chat as it is now; not over and over.
  // Counted for each window (several windows each reloading once are not one reloading over and over).
  const reloadsOf = new Map()
  function reloadScripts(context = {}) {
    const entry = [...frames.values()].find(item => item.frame.dataset.frame === context.frame)
    if (!entry) return
    const group = entry.frame.dataset.script
    const now = Date.now()
    const reloads = (reloadsOf.get(group) ?? []).filter(at => now - at <= RELOADS_WITHIN_MS)
    reloadsOf.set(group, reloads)
    if (reloads.length >= RELOADS_MAX) return console.warn('[酒馆] 脚本在短时间里反复重新载入，这次不再载入') // i18n-ignore: the console, for a card's author
    reloads.push(now)
    // Made again while it was in front: it comes back as it was shown, small or big (full by what it then draws).
    const was = entry.shape
    const { split } = entry
    dropWindow(group)
    const again = windowOf(group)
    again.split = split
    if (was) again.backAs = was === 'big' ? 'big' : smallOf(again)
  }

  /**
   * A script frame says whether it has something on it, and whether that covers its whole window (compat.js): the
   * window shows it full over the app for a layer over the whole window, big right after a press of its button, docked
   * otherwise; or is put away.
   */
  function scriptView({ visible, full = false, stage = false, again = false }, context = {}) {
    const entry = [...frames.values()].find(item => item.frame.dataset.frame === context.frame)
    if (!entry) return
    // Said again as the window came back (compat.js): news only when it is not what the page has.
    if (again && entry.visible === visible && entry.full === Boolean(visible && full) && entry.stage === Boolean(full && stage)) return
    const wasFull = entry.full
    entry.stage = Boolean(full && stage)
    entry.visible = visible
    entry.full = Boolean(visible && full)
    const name = entry.frame.dataset.script
    // A layer over the whole window that was not there: the script opened it (a galgame from its opening page, which
    // has no button of its own). Shrunk or put away before, it goes full again.
    if (entry.full && !wasFull) {
      entry.declined = false
      entry.everFull = true
      entry.held = false
      if (!entry.split && autoFull(entry)) setDismissed(entry, false)
    }
    if (!visible) {
      // Drawn anew later, it shows as anything newly drawn does, though its plugin had put it away.
      entry.held = false
      if (!entry.shape) return drawChips()
      // Cleared to be drawn anew: still that press's.
      const { pressedAt } = entry
      putAway(entry)
      entry.pressedAt = pressedAt
      return
    }
    // Made again by its own script (reloadIframe) while in front: where it was shown, taken at the first thing it has
    // on it (soon after: one that shows something much later is shown as any other).
    const backAs = Date.now() - entry.madeAt < COMING_BACK_MS ? entry.backAs : ''
    entry.backAs = ''
    if (wantsFull(entry)) {
      // Another one full already: this one waits for it.
      if (showing !== name && isFull()) return drawChips()
      return showFrame(entry, 'full')
    }
    // Full, and its layer is gone (it closed it): small again; not when it asked to be full, nor one from beside the
    // story, which the player made full.
    if (entry.shape === 'full' && entry.asked !== 'full' && !entry.split) return showFrame(entry, 'docked')
    if (entry.shape) drawTools(entry)
    // It asked to be shown (scriptWindow.open) before it drew anything: at that size.
    const wanted = entry.wanted && Date.now() - entry.wanted.at < PRESS_SHOWS_MS ? entry.wanted.size : ''
    entry.wanted = null
    if (wanted) {
      by(entry.plugin ? 'plugin' : 'script', name, () => showFrame(entry, wanted))
      entry.asked = wanted
      return
    }
    if (entry.shape && entry.split) return
    const pressed = Date.now() - entry.pressedAt < PRESS_SHOWS_MS
    if (pressed) return by('player', name, () => showFrame(entry, entry.split ? 'split' : 'big'))
    // The one in its place now: beside the story, or over the page.
    const split = entry.split && pane.possible()
    const other = [split ? beside : showing].find(key => key && key !== name)
    // Back where it was, unless another took its place.
    if (backAs && !entry.dismissed && !entry.held && !other) return showFrame(entry, backAs)
    if (entry.dismissed || entry.held) return drawChips()
    // The big or full window open on another script stays; this one waits for its button or that window to close.
    // So does one beside the story for another that would be there; this one's chip is there to press.
    if (other && (split || isOver())) return drawChips()
    // Come back with the chat behind the one that was in front: it waits for that one to be put away.
    const front = key => fronts.get(key) ?? 0
    if (other && Date.now() - entry.madeAt < COMING_BACK_MS && front(other) > front(name)) return
    // No room for a small panel under the one above the story (fill): it waits.
    if (!entry.shape && !split && beside && pane.above()) return drawChips()
    showFrame(entry, entry.shape || smallOf(entry))
  }

  /** A script's answer to an Escape (compat.js): one it did nothing with shrinks its full window, or closes its big one. */
  function scriptKey({ key, handled }, context = {}) {
    const entry = [...frames.values()].find(item => item.frame.dataset.frame === context.frame)
    if (key !== 'Escape' || !entry || entry.frame.dataset.script !== showing) return
    clearTimeout(keyWait)
    if (handled) return
    if (isFull()) shrink(showing)
    else if (isOver()) close(showing)
  }

  /** The phone's back key: the full window's script hears it first; the big window closes. Whether it was taken. */
  function back() {
    if (!isOver()) return false
    if (isFull()) escapeToScript()
    else close(showing)
    return true
  }

  /**
   * The presets and the chat's regex as the script frames hold them, read again and told to them: after 正则集 were
   * attached to the card or taken off (专门复核 W4: a script writing back a list read before would otherwise take in the
   * regex of a 正则集 no longer there).
   */
  async function refreshPresets() {
    const chat = getChat()
    if (!chat || shown.chatId !== chat.id || !shown.presets) return
    const info = await api(`/api/chats/${chat.id}/th-preset`).catch(() => null)
    if (!info || shown.chatId !== chat.id) return
    shown.presets = info
    for (const entry of frames.values()) if (frameListens(entry.frame)) entry.frame.contentWindow?.postMessage({ agentTavernPresets: info }, '*')
  }

  /**
   * The chat's frame-info came (app.js loadFrameInfo) after its windows were made: one made without the card's markup
   * its scripts look for (plans/63) is made again with it.
   */
  function frameInfoChanged() {
    for (const key of [...frames.keys()]) {
      try {
        windowOf(key)
      } catch {}
    }
  }

  return { show, setOverlayChip, scriptView, scriptKey, back, deliver, scriptError, reloadScripts, refreshPresets, frameInfoChanged, scriptWindow }
}
