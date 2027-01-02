// @ts-check
// 音乐与音效 (设置 → 配图与声音): what plays and how loud, and the player's own tracks: the open card's, and those for every
// card. Everything here takes effect at once. The player itself is the page's (web/page-sound.js).
import { layerRows } from '/page-sound.js'
import { t } from '/i18n.js'

const MAX_TRACK = 28 * 1024 * 1024
const MODE_WORDS = () => [['all', t`列表循环`], ['shuffle', t`随机播放`], ['one', t`单曲循环`]]

/** @param {File} file @returns {Promise<string>} */
const readFile = file => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

/**
 * @param deps - { el, api, toast, sound (the page's player), card ({ id, name } or null: no chat open), places (names the
 *   story has been to), where () → 'stage' (the visual novel), 'chat' or '' (none), hasTracks (), onTracks () (the tracks changed) }
 */
export function openSoundWindow({ el, api, toast, sound, card, places = [], where, hasTracks, onTracks }) {
  /** @type {{ tracks: any[], shared: any[] } | null} */
  let kept = null
  let failed = ''
  // How far an upload of several is: 'own' or 'shared' → '2/5'.
  let sending = null
  const body = el('div', { class: 'sound-body' })
  const now = el('div', { class: 'sound-now' })
  const dialog = el('dialog', { class: 'dialog sound-window', 'aria-label': t`音乐与音效` }, [
    el('div', { class: 'sound-head' }, [
      el('div', { class: 'sound-title' }, [el('h2', { text: t`音乐与音效` }), el('button', { type: 'button', class: 'btn small', text: t`关闭`, onclick: () => dialog.close() })]),
      now,
    ]),
    body,
  ])

  /** What plays, or what keeps it from playing. */
  function drawNow() {
    const playing = sound.playing()
    const prefs = sound.prefs()
    const why = () => {
      if (!prefs.on) return t`声音总开关关着。`
      if (prefs.off.includes('music') || !prefs.music) return t`音乐关着。`
      if (!where()) return t`现在没有打开对话。打开对话后才会放。`
      if (kept && !kept.tracks.length && !kept.shared.length) return t`还没有音乐，在下面上传。`
      if (where() === 'chat' && !prefs.chatMusic) return t`普通聊天里没打开音乐：打开下面的「普通聊天也放音乐」，或者进视觉小说。`
      if (sound.held()) return t`这张卡自己的音乐正在放，你的音乐先停着。`
      if (!playing) return t`这里没有合适的音乐：上传的都用在别的地方。`
      return t`「${playing.name}」停着。`
    }
    const list = sound.playlist()
    const mode = el('select', { 'aria-label': t`播放方式`, 'data-tool': 'mode' }, MODE_WORDS().map(([key, text]) => el('option', { value: key, text, selected: key === prefs.musicMode })))
    mode.addEventListener('change', () => sound.setPrefs({ musicMode: mode.value }))
    // Something is there to play, and nothing but 暂停 in its way.
    const ready = playing && prefs.on && prefs.music && !prefs.off.includes('music') && !sound.held()
    // Drawn again at every change of what plays: the keyboard stays on the button it was on.
    const held = now.contains(document.activeElement) ? document.activeElement.getAttribute('data-tool') : ''
    const tool = (name, text, onclick, disabled = false) => el('button', { type: 'button', class: 'btn small', 'data-tool': name, disabled, text, onclick })
    now.replaceChildren(...[
      el('p', { class: `sound-now-line${playing?.on ? ' on' : ''}`, role: 'status', text: playing?.on ? t`正在放：${playing.name}` : why() }),
      kept && kept.tracks.length + kept.shared.length > 0 && el('div', { class: 'sound-now-tools' }, [
        mode,
        tool('pause', playing?.on || !ready ? t`暂停` : t`接着放`, () => sound.pause(Boolean(sound.playing()?.on)), !ready),
        tool('next', t`下一首`, () => sound.skip(), list.length < 2),
      ]),
    ].filter(Boolean))
    if (held) now.querySelector(`[data-tool="${held}"]`)?.focus()
    for (const row of body.querySelectorAll('.sound-track')) {
      row.classList.toggle('on', Boolean(playing?.on) && row.dataset.id === playing.id)
      row.querySelector('.sound-play').disabled = !list.some(track => track.id === row.dataset.id)
    }
  }

  const switchRow = (label, hint, on, set) => {
    const tick = el('input', { type: 'checkbox', class: 'switch', checked: on, 'aria-label': label })
    tick.addEventListener('change', () => {
      set(tick.checked)
      draw()
    })
    return el('div', { class: 'sound-switch' }, [el('span', { class: 'vn-sound-name' }, [label, el('small', { text: hint })]), tick])
  }

  function useChoices(value, shared) {
    const list = [['story', t`故事`], ['battle', t`战斗`], ...(shared ? [] : places.map(name => [name, name]))]
    if (value && !list.some(([key]) => key === value)) list.push([value, value])
    return list.map(([key, text]) => el('option', { value: key, text, selected: key === value }))
  }

  /** A list of tracks: `base` its address, `key` its name in `kept`. */
  function trackList(key, base) {
    const shared = key === 'shared'
    const changed = () => {
      onTracks()
      draw()
    }
    const trackRow = track => {
      const use = el('select', { 'aria-label': t`${track.name}用在哪里` }, useChoices(track.use, shared))
      use.addEventListener('change', () => api(`${base}/${track.id}`, { method: 'PUT', body: { use: use.value } }).then(next => {
        Object.assign(track, next)
        onTracks()
      }, error => {
        toast(error.message)
        use.value = track.use
      }))
      const remove = () => {
        if (!confirm(t`删除「${track.name}」？上传的文件会一起删掉。`)) return
        api(`${base}/${track.id}`, { method: 'DELETE' }).then(() => {
          kept[key] = kept[key].filter(item => item !== track)
          changed()
        }, error => toast(error.message))
      }
      return el('div', { class: 'sound-track', 'data-id': track.id }, [
        el('button', { type: 'button', class: 'sound-play', title: t`放这一首`, text: track.name, onclick: () => sound.choose(track.id) }),
        use,
        el('button', { type: 'button', class: 'btn small ghost danger', text: t`删除`, 'aria-label': t`删除「${track.name}」`, onclick: remove }),
      ])
    }
    const send = async files => {
      const first = !kept.tracks.length && !kept.shared.length
      for (const [i, file] of files.entries()) {
        sending = { key, text: files.length > 1 ? `${i + 1}/${files.length}` : '' }
        draw()
        try {
          if (file.size > MAX_TRACK) throw new Error(t`「${file.name}」太大，音乐不能超过 28 MB`)
          const track = await api(base, { method: 'POST', body: { name: file.name.replace(/\.[^.]+$/, ''), use: 'story', data: await readFile(file) } })
          if (!kept[key].some(item => item.id === track.id)) kept[key] = [...kept[key], track]
        } catch (error) {
          toast(error.message)
        }
      }
      sending = null
      // Music is off until there is some: the player has just asked for it.
      if (first && (kept.tracks.length || kept.shared.length) && !sound.prefs().music) sound.setPrefs({ music: 0.6 })
      changed()
    }
    const pick = el('input', { type: 'file', accept: 'audio/*', multiple: true, hidden: true })
    pick.addEventListener('change', () => {
      const files = [...pick.files]
      pick.value = ''
      if (files.length) send(files)
    })
    const busy = sending?.key === key
    return [
      ...kept[key].map(trackRow),
      pick,
      el('button', { type: 'button', class: 'btn small', disabled: Boolean(sending), text: busy ? t`正在上传 ${sending.text}` : t`上传音乐`, onclick: () => pick.click() }),
    ]
  }

  function lists() {
    if (failed) return [el('p', { class: 'hint warn', text: failed }), el('button', { type: 'button', class: 'btn small', text: t`重试`, onclick: load })]
    if (!kept) return [el('p', { class: 'hint', text: t`正在读…` })]
    return [
      ...(card ? [
        el('h3', { text: t`「${card.name}」的音乐` }),
        el('p', { class: 'hint', text: t`只在这张卡里放，不随卡导出。可以用在故事、战斗，或者到了某个地方。` }),
        ...trackList('tracks', `/api/cards/${card.id}/music`),
      ] : []),
      el('h3', { text: t`所有卡通用的音乐` }),
      el('p', { class: 'hint', text: t`哪张卡都能放。卡有自己的音乐时，同一处先放卡自己的。` }),
      ...trackList('shared', '/api/music'),
      el('p', { class: 'hint', text: t`用在同一处的几首排成一个歌单，按上面选的方式接着放。支持 mp3、ogg、wav、m4a、flac，单个不超过 28 MB。` }),
    ]
  }

  function draw() {
    const prefs = sound.prefs()
    const at = dialog.scrollTop
    body.replaceChildren(
      switchRow(t`打开声音`, t`音乐、音效和环境音的总开关，记在这台设备上。`, prefs.on, on => sound.setPrefs({ on })),
      ...layerRows(el, sound, { ruled: true, redraw: draw }),
      switchRow(t`普通聊天也放音乐`, t`关着时，音乐只在视觉小说和战斗里放。`, prefs.chatMusic, chatMusic => sound.setPrefs({ chatMusic })),
      switchRow(t`没开游戏规则的卡也放环境音`, t`环境音只在视觉小说里响。开了游戏规则的卡不用管这个。`, prefs.plainAmbience, plainAmbience => sound.setPrefs({ plainAmbience })),
      ...lists(),
    )
    dialog.scrollTop = at
    drawNow()
  }

  function load() {
    failed = ''
    draw()
    api(card ? `/api/cards/${card.id}/music` : '/api/music').then(view => {
      kept = { tracks: view.tracks ?? [], shared: view.shared ?? [] }
      // The player's earlier read may have failed. Leave a player that already has its tracks alone.
      if ((kept.tracks.length || kept.shared.length) && !hasTracks()) onTracks()
    }, error => {
      failed = t`没读到音乐列表：${error.message}`
    }).then(() => dialog.open && draw())
  }

  const unwatch = sound.watch(drawNow)
  dialog.addEventListener('close', () => {
    unwatch()
    dialog.remove()
  }, { once: true })
  document.body.append(dialog)
  load()
  dialog.showModal()
  return dialog
}
