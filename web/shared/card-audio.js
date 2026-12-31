// The two audio channels of the cards' scripts (Tavern Helper's playAudio and the rest): what a call does to a channel's
// playlist and settings, and what it answers. The page plays them (web/compat.js cardAudio); a frame whose code asks
// what is in them keeps the same lists, as Tavern Helper answers at once (shimMain). No sound here.

/** Runs in the frames too, by its text: it uses nothing from outside itself. */
export function audioChannels() {
  const MODES = ['repeat_one', 'repeat_all', 'shuffle', 'play_one_and_stop']
  const audioUrl = url => (typeof url === 'string' && /^(https?:|data:audio\/)/i.test(url.trim()) ? url.trim() : '')
  const titled = item => ({ url: audioUrl(item?.url), title: String(item?.title || decodeURIComponent(String(item?.url ?? '').split(/[?#]/)[0].split('/').pop() || '')) })
  return {
    kindOf: type => (type === 'ambient' ? 'ambient' : 'bgm'),
    channel: () => ({ list: [], index: -1, settings: { enabled: true, mode: 'repeat_all', muted: false, volume: 100 } }),
    /**
     * One call on `channel`, changed in place → { value: what it returns, does: 'play', 'pause', 'settings' or '' (what the
     * player has to do of it) }. `by`: whose call it is, kept with the tracks it puts in. `now`: { playing, progress }.
     */
    run(channel, { action, audio, list, settings } = {}, by = '', now = {}) {
      const items = value => (Array.isArray(value) ? value : []).map(titled).filter(item => item.url).map(item => ({ ...item, by }))
      switch (action) {
        case 'play': {
          const item = titled(audio)
          if (!item.url) return { value: null, does: '' }
          let at = channel.list.findIndex(known => known.url === item.url)
          if (at < 0) at = channel.list.push({ ...item, by }) - 1
          if (channel.settings.enabled) channel.index = at
          return { value: null, does: channel.settings.enabled ? 'play' : '' }
        }
        case 'pause':
          return { value: null, does: 'pause' }
        case 'replace':
          channel.list = items(list)
          channel.index = -1
          return { value: null, does: '' }
        case 'append':
          for (const item of items(list)) if (!channel.list.some(known => known.url === item.url || known.title === item.title)) channel.list.push(item)
          return { value: null, does: '' }
        case 'settings': {
          const next = settings && typeof settings === 'object' ? settings : {}
          if (typeof next.enabled === 'boolean') channel.settings.enabled = next.enabled
          if (MODES.includes(next.mode)) channel.settings.mode = next.mode
          if (typeof next.muted === 'boolean') channel.settings.muted = next.muted
          if (Number.isFinite(next.volume)) channel.settings.volume = Math.max(0, Math.min(100, next.volume))
          return { value: null, does: 'settings' }
        }
        case 'list':
          return { value: channel.list.map(({ url, title }) => ({ url, title })), does: '' }
        case 'getSettings':
          return { value: { ...channel.settings }, does: '' }
        case 'current': {
          const item = channel.list[channel.index]
          return { value: { src: item?.url ?? '', title: item?.title ?? '', playing: Boolean(now.playing), progress: now.progress ?? 0 }, does: '' }
        }
        default:
          return { value: null, does: '' }
      }
    },
  }
}
