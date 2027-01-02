// @ts-check
// 音乐与音效 (设置 → 配图与声音) on the page: the one player (web/game-sound.js), made once there is something for it to
// play, and told where the page is: the open card and its tracks, the chat or the visual novel, who is reading aloud,
// whether the card's own scripts play music. A chat read in quiet never loads the player, nor asks for a track.
import { t } from '/i18n.js'
import { cleanSound, layerLevel, ofPlace, switched } from '/shared/game/sound.js'
import { latestPlace, normalizePlace } from '/shared/vn.js'

const KEY = 'cicatavern.sound'
// Between two tracks of the card's own list there is a moment of nothing: the player's music does not come in there.
const HELD_LEFT_MS = 1200

/** The settings as this device keeps them. */
export function recallPrefs() {
  try {
    return cleanSound(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return cleanSound(null)
  }
}

export function keepPrefs(prefs) {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs))
  } catch {
    // Private mode: for this visit.
  }
}

/**
 * One sound's line: its name, its switch, its volume (the visual novel's 声音 menu, the 音乐与音效 window).
 * `off`: nothing to set here now; `done` (): the slider was let go.
 * @param {any} el
 * @param {string} label
 * @param {string} hint
 * @param {{ on: boolean, level: number, off?: boolean, toggle: (on: boolean) => void, change: (level: number) => void, done?: (() => void) | null }} row
 */
export function mixRow(el, label, hint, row) {
  const { on, level, off = false, toggle, change, done = null } = row
  const tick = el('input', { type: 'checkbox', class: 'switch', checked: on, disabled: off, 'aria-label': label })
  const slider = el('input', { type: 'range', min: 0, max: 100, value: Math.round(level * 100), disabled: off, 'aria-label': t`${label}音量` })
  const shown = el('span', { class: 'vn-sound-level', text: `${Math.round(level * 100)}%` })
  tick.addEventListener('change', () => toggle(tick.checked))
  slider.addEventListener('input', () => {
    shown.textContent = `${slider.value}%`
    change(Number(slider.value) / 100)
  })
  if (done) slider.addEventListener('change', done)
  return el('div', { class: 'vn-sound-row' }, [el('span', { class: 'vn-sound-name' }, [label, el('small', { text: hint })]), tick, slider, shown])
}

/**
 * The lines of 音乐, 音效 and 环境音. `player`: null until it is made, and nothing can be set. `ruled`: the card's 游戏规则 are
 * on; without them there are no effects, and the weather waits to be asked for. `redraw` (): a switch was turned.
 */
export function layerRows(el, player, { ruled, redraw }) {
  const now = player?.prefs() ?? recallPrefs()
  const plainAir = !ruled && !now.plainAmbience
  const row = (id, label, hint, { on = true, off = false, turn = null, done = null } = {}) => mixRow(el, label, hint, {
    on: on && now.on && !now.off.includes(id) && now[id] > 0,
    level: now[id],
    off: !player || off,
    toggle: wanted => {
      player.setPrefs(turn?.(wanted) ?? switched(player.prefs(), id, wanted))
      redraw()
    },
    change: level => player.setPrefs({ [id]: level }),
    done,
  })
  return [
    row('music', t`音乐`, t`你上传的背景音乐`),
    row('effects', t`音效`, ruled ? t`掷骰、命中、治疗、胜负` : t`打开这张卡的游戏规则才有`, { on: ruled, off: !ruled, done: () => player?.play('hit') }),
    row('ambience', t`环境音`, t`跟着天气的雨、风、雷`, {
      on: !plainAir,
      // Off on a card without the rules is off for those cards: the others keep theirs.
      turn: wanted => (ruled ? null : { ...(wanted ? switched(player.prefs(), 'ambience', true) : {}), plainAmbience: wanted }),
    }),
  ]
}

const samePlace = (a, b) => normalizePlace(a) === normalizePlace(b)

/**
 * @param deps - { api, getChat (the open chat or null), rulesRunning, onPhone, onChange () (what plays, or may, changed:
 *   the button in the top bar) }
 */
export function initPageSound({ api, getChat, rulesRunning, onPhone, onChange = () => {} }) {
  /** @type {ReturnType<typeof import('/game-sound.js').createSound> | null} */
  let player = null
  let making = null
  let cardId = null
  let tracks = []
  // Which card the tracks are of ('' for none), to ask for them once.
  let tracksOf = ''
  let request = 0
  // The visual novel's line, while that is on: { weather, place }.
  let stage = null
  let chatReading = false
  let cardPlays = false
  let heldTimer = 0

  const prefs = () => player?.prefs() ?? recallPrefs()
  const musicOn = () => layerLevel(prefs(), 'music') > 0

  /** The player, made when first asked for. */
  function make() {
    if (making) return making
    making = import('/game-sound.js').then(({ createSound }) => {
      player = createSound({ phone: onPhone })
      player.watch(onChange)
      player.setRules(rulesRunning())
      player.setReading(chatReading, 'chat')
      player.setHeld(cardPlays)
      if (stage) player.setStage(stage.weather, stage.place)
      player.setTracks(tracks, samePlace)
      followChat()
      loadTracks()
      return player
    }).catch(error => {
      // Offline, an older copy of the page: asked for again next time.
      making = null
      throw error
    })
    return making
  }

  /** Made for what the page shows now, if that is to be heard. */
  function makeIfWanted() {
    if (player || making) return
    const now = prefs()
    const music = tracks.length && musicOn() && (stage || now.chatMusic)
    const air = stage?.weather && now.plainAmbience && layerLevel(now, 'ambience')
    if (rulesRunning() || music || air) make().catch(() => {})
  }

  /** Where the chat's story is, for the music of a place: looked for only where a track asks. */
  function followChat() {
    const chat = getChat()
    if (!player) return
    const asks = Boolean(chat) && !stage && tracks.some(ofPlace)
    player.setChat(Boolean(chat), asks ? latestPlace(chat.path)?.place ?? '' : '')
  }

  /** The open card's tracks and those for every card. @param force - they have changed. */
  async function loadTracks(force = false) {
    const id = cardId ?? ''
    if (!id || (!musicOn() && !player)) return
    if (!force && tracksOf === id) return
    tracksOf = id
    const asked = ++request
    const view = await api(`/api/cards/${id}/music`).catch(() => null)
    if (asked !== request || (cardId ?? '') !== id) return
    if (!view) tracksOf = ''
    setTracks([
      ...(view?.tracks ?? []).map(track => ({ ...track, url: `/api/music/${id}/${track.file}` })),
      ...(view?.shared ?? []).map(track => ({ ...track, shared: true, url: `/api/music/shared/${track.file}` })),
    ])
  }

  function setTracks(list) {
    tracks = list
    player?.setTracks(tracks, samePlace)
    followChat()
    makeIfWanted()
    onChange()
  }

  return {
    player: () => player,
    make,
    prefs,
    /** The card on the page is this one now (null: none), its rules read. */
    followCard(id) {
      if (id !== cardId) {
        cardId = id
        request++
        tracksOf = ''
        // One for every card plays on into the next, until that one's own are known.
        const on = id ? player?.playing()?.id : null
        setTracks(tracks.filter(track => track.shared && track.id === on))
      }
      player?.setRules(rulesRunning())
      makeIfWanted()
      loadTracks()
    },
    /** The chat on the page was drawn: another, or a reply more. */
    followChat,
    /** The tracks were changed in the window, or music was turned on. */
    reload: () => loadTracks(true),
    hasTracks: () => tracks.length > 0,
    /** The visual novel's line. */
    setStage(weather, place) {
      // Asked at every drawing of it, each frame while a reply comes in.
      if (stage?.weather === weather && stage?.place === place) return
      stage = { weather, place }
      if (player) player.setStage(weather, place)
      else makeIfWanted()
    },
    leaveStage() {
      stage = null
      // The chat's place first: one and the same as the line's, its music plays on.
      followChat()
      player?.leaveStage()
      onChange()
    },
    setReading: on => player?.setReading(on),
    /** The page's own 朗读 (cicatavern:reading): '' none, 'loading', 'playing' or 'paused'. */
    chatReads(state) {
      chatReading = state === 'playing' || state === 'loading'
      player?.setReading(chatReading, 'chat')
    },
    /** The card's own scripts began to play music, or stopped. */
    cardMusic(on) {
      clearTimeout(heldTimer)
      if (on === cardPlays) return
      const set = () => {
        cardPlays = on
        player?.setHeld(on)
      }
      if (on) set()
      else heldTimer = setTimeout(set, HELD_LEFT_MS)
    },
    /** Where the player is: 'stage' (the visual novel), 'chat', or '' with none open. */
    where: () => (stage ? 'stage' : getChat() ? 'chat' : ''),
    /** Whether the top bar has a button for it: music in this chat, which would else be stopped only from the settings. */
    shown: () => Boolean(getChat()) && !stage && prefs().chatMusic && tracks.length > 0,
  }
}
