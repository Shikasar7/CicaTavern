// @ts-check
// The visual novel's next lines synthesised while the one on screen is read (提前合成). A clip is asked for once: the
// line that comes to be read takes it over, finished or still under way. No listeners are installed here.

// However few lines are asked for, this much to listen to is made ready: 「嗯。」 is over before the line after it is made.
export const AHEAD_SECONDS = 4

/** About how long a text takes to say: a Chinese, Japanese or Korean character a fifth of a second, another letter or digit a third of that. */
export function speechSeconds(text) {
  const said = String(text ?? '').replace(/\[[^\]]*\]/g, '')
  const wide = said.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/gu)?.length ?? 0
  const all = said.match(/[\p{L}\p{N}]/gu)?.length ?? 0
  return wide / 5 + (all - wide) / 15
}

/**
 * @param request - (chunk, signal) → a promise of { url, track }.
 * @param busy - () → how many requests the line being read has under way or still needs (0: it has all its audio).
 */
export function createVoiceAhead({ request, busy }) {
  let wanted = [] // [{ key, chunk }], nearest first
  let atOnce = 1
  const clips = new Map() // key → { controller, promise, settled }

  function drop(key) {
    const clip = clips.get(key)
    clips.delete(key)
    clip.controller.abort()
    clip.promise.then(({ url }) => URL.revokeObjectURL(url), () => {})
  }

  /**
   * What is read next, nearest first ([] for nothing); a clip no longer among it is given up.
   * @param parallel - how many requests at once (同时合成), the line being read included: with 1, that one goes first.
   */
  function want(list, parallel = 1) {
    wanted = list
    atOnce = parallel
    const keys = new Set(list.map(item => item.key))
    for (const key of [...clips.keys()]) if (!keys.has(key)) drop(key)
    next()
  }

  /** As many as there is room for. One that failed is left at that: its line asks again when it comes to be read, and says so then. */
  function next() {
    for (let room = atOnce - busy() - [...clips.values()].filter(clip => !clip.settled).length; room > 0; room--) {
      const item = wanted.find(({ key }) => !clips.has(key))
      if (!item) return
      start(item)
    }
  }

  function start(item) {
    const controller = new AbortController()
    const clip = { controller, settled: false, promise: request(item.chunk, controller.signal) }
    clips.set(item.key, clip)
    const settled = () => {
      clip.settled = true
      next()
    }
    clip.promise.then(settled, settled)
  }

  /** The clip for a chunk being read now, or null. It is the reader's from here on: its signal ends it, its URL is the reader's to let go of. */
  function take(key, chunk, signal) {
    const clip = clips.get(key)
    if (!clip) return null
    clips.delete(key)
    wanted = wanted.filter(item => item.key !== key)
    signal.addEventListener('abort', () => clip.controller.abort(), { once: true })
    return clip.promise.catch(error => {
      if (signal.aborted) throw error
      return request(chunk, signal)
    })
  }

  return { want, next, take }
}
