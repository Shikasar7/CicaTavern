// ─── Protocols ──────────────────────────────────────────────────────────
// Each returns { text, usage: { input, cacheRead, cacheWrite, output, thinking? }, model, stopReason, reasoned, reasoning }.
// A stream's also has `ended`: whether it said it was over (reply-end.mjs). request.onData is called as anything of it
// comes; request.enough() says the answer may end here: the rest is not read (where its tokens are known by then).
export const ENOUGH = 'stop'

export async function readText(res, limit = 64 * 1024) {
  let text = ''
  res.setEncoding('utf8')
  for await (const chunk of res) {
    if (text.length < limit) text += chunk
  }
  return text.slice(0, limit)
}

export function errorMessage(text) {
  try {
    const parsed = JSON.parse(text)
    // Gemini's OpenAI-compatible address wraps its error in an array.
    const json = Array.isArray(parsed) && parsed.length === 1 ? parsed[0] : parsed
    const message = json.error?.message ?? json.error ?? json.message ?? json.detail
    if (message) return typeof message === 'string' ? message : JSON.stringify(message)
  } catch {
    // not JSON
  }
  return text.replace(/\s+/g, ' ').trim()
}

// How long a stream that has said the answer is over may stay quiet before it is let go: what still comes after the
// end (the usage, [DONE]) comes at once, and some relays keep the connection open, or send keep-alives, long after.
export const END_GRACE_MS = 4000

/**
 * A stream's end, for sse(): `said()` once the protocol has said the answer is over; from then on, END_GRACE_MS without
 * a word of data (a keep-alive is none) ends the reading, as if the connection had closed.
 */
export function streamEnd(res, grace = END_GRACE_MS) {
  let timer = null
  let cut = false
  const arm = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      cut = true
      res.destroy()
    }, grace)
  }
  return {
    said: () => timer || arm(),
    heard: () => timer && arm(),
    stop: () => clearTimeout(timer),
    get cut() {
      return cut
    },
  }
}

/**
 * Server-sent events → { event, data } (data joined, not parsed). `onData`: called at each, but for a keep-alive
 * (a ping, a comment), which is no sign that the model writes. `end`: a streamEnd(res) the caller tells of the end.
 * @param {any} res
 * @param {(() => void) | null} [onData]
 * @param {ReturnType<typeof streamEnd> | null} [end]
 */
export async function* sse(res, onData, end = null) {
  res.setEncoding('utf8')
  let buffer = ''
  try {
    for await (const chunk of res) {
      buffer += chunk
      let cut
      while ((cut = buffer.search(/\r?\n\r?\n/)) >= 0) {
        const block = buffer.slice(0, cut)
        buffer = buffer.slice(cut).replace(/^\r?\n\r?\n/, '')
        let event = ''
        const data = []
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith('event:')) event = line.slice(6).trim()
          else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''))
        }
        if (!data.length) continue
        if (event !== 'ping') {
          onData?.()
          end?.heard()
        }
        yield { event, data: data.join('\n') }
      }
    }
  } catch (error) {
    // Let go after the end: the connection closed by this app is no failure.
    if (!end?.cut) throw error
  } finally {
    end?.stop()
  }
}

export function parseJson(text) {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** What a reply's searches leave: how many, what was asked, the pages it drew on (cited first). */
export function searchLog() {
  const log = { count: 0, queries: [], sources: [], cited: new Set() }
  const add = (url, title, cited = false) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return
    const known = log.sources.find(source => source.url === url)
    if (known) {
      if (!known.title && title) known.title = String(title).slice(0, 200)
    } else if (log.sources.length < 40) {
      log.sources.push({ url: url.slice(0, 2000), title: title ? String(title).slice(0, 200) : '' })
    }
    if (cited) log.cited.add(url)
  }
  return {
    log,
    searched: () => log.count++,
    asked: query => {
      if (typeof query === 'string' && query.trim() && log.queries.length < 20) log.queries.push(query.trim().slice(0, 300))
    },
    found: (url, title) => add(url, title),
    cited: (url, title) => add(url, title, true),
    result: () => {
      if (!log.count && !log.sources.length) return null
      const sources = [...log.sources.filter(source => log.cited.has(source.url)), ...log.sources.filter(source => !log.cited.has(source.url))].slice(0, 12)
      return { count: Math.max(log.count, log.queries.length), queries: log.queries, sources }
    },
  }
}

/**
 * Text written before the last search is the model saying what it will look up ("让我查一下"),
 * not story: dropped when it is that short. `cut` is where the text stood when the last results came.
 */
export function afterSearch(text, cut) {
  if (cut <= 0 || text.slice(0, cut).trim().length >= 400) return text
  return text.slice(cut).replace(/^\s+/, '')
}

/**
 * Two calls' tokens as one, for billing. `prompt` stays the last call's: what the context held is what
 * that one was sent (a paused reply sent back again, or asked once more, is no context twice over).
 */
export const addUsage = (a, b) => (a && b ? Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(key => [key, key === 'prompt' ? b[key] ?? a[key] : (a[key] ?? 0) + (b[key] ?? 0)])) : b ?? a)

/**
 * A message with pictures ({ content, pictures: [{ type, data }] }) as a list of parts: each picture, numbered when there
 * are several, then the words (pictures read best ahead of what is said about them).
 * @param picture, text - how this API writes one
 */
export const pictureParts = (message, picture, text) => [
  ...message.pictures.flatMap((one, i) => [...(message.pictures.length > 1 ? [text(`图 ${i + 1}`)] : []), picture(one)]),
  ...(message.content ? [text(message.content)] : []),
]
/** A picture as the OpenAI-style APIs take it. */
export const dataUrl = ({ type, data }) => `data:${type};base64,${data}`
