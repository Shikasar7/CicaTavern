// @ts-check
// 流式替换 (plans/53 第 2.5 节): a plugin's word-for-word replacements of the reply as it comes (its beforeRequest's
// streamReplaceRules), with the tags whose insides are left alone (preserveTags: an update block, a script, a style).
// Literal only, never a pattern. One way of doing it for both the stream and the whole text, and the same answer: what
// the page was shown, put together, is what is kept. Each position is settled only once as much text as any rule or tag
// could need is there behind it (or the text has ended), so how the text was cut into pieces changes nothing.

export const REPLACE_LIMITS = Object.freeze({ rules: 1000, from: 128, to: 1024, chars: 200_000, tags: 50, tag: 40, output: 1_000_000 })
const TAG_NAME = /^[A-Za-z0-9_-]+$/

/**
 * Rules and tags as a plugin gave them, cleaned: [[from, to]] (from not empty; the later of two with one `from` wins),
 * within REPLACE_LIMITS (cut to them, `cut` says what went). → { rules, tags, cut: [words] }.
 */
export function cleanRules(rules, tags) {
  const cut = []
  const kept = new Map()
  let chars = 0
  const list = Array.isArray(rules) ? rules : []
  if (list.length > REPLACE_LIMITS.rules) cut.push(`rules>${REPLACE_LIMITS.rules}`)
  for (const rule of list.slice(0, REPLACE_LIMITS.rules)) {
    if (!Array.isArray(rule) || typeof rule[0] !== 'string' || typeof rule[1] !== 'string' || !rule[0]) {
      cut.push('bad rule')
      continue
    }
    let [from, to] = rule
    if (from.length > REPLACE_LIMITS.from) {
      from = from.slice(0, REPLACE_LIMITS.from)
      cut.push(`from>${REPLACE_LIMITS.from}`)
    }
    if (to.length > REPLACE_LIMITS.to) {
      to = to.slice(0, REPLACE_LIMITS.to)
      cut.push(`to>${REPLACE_LIMITS.to}`)
    }
    if (chars + from.length + to.length > REPLACE_LIMITS.chars) {
      cut.push(`chars>${REPLACE_LIMITS.chars}`)
      break
    }
    chars += from.length + to.length
    kept.delete(from)
    kept.set(from, to)
  }
  const names = []
  const given = Array.isArray(tags) ? tags : []
  if (given.length > REPLACE_LIMITS.tags) cut.push(`tags>${REPLACE_LIMITS.tags}`)
  for (const tag of given.slice(0, REPLACE_LIMITS.tags)) {
    if (typeof tag === 'string' && tag.length <= REPLACE_LIMITS.tag && TAG_NAME.test(tag)) names.push(tag.toLowerCase())
    else cut.push('bad tag')
  }
  return { rules: [...kept], tags: [...new Set(names)], cut: [...new Set(cut)] }
}

// How far ahead a kept tag's `>` is looked for, to tell `<tag … />` (nothing inside to keep) from an opening one.
const TAG_LOOK = 256

/**
 * The most a reply may come to through the rules, for `raw` characters of it: 4 times as long (and a little room at the
 * start), never past 1,000,000. Past it the rules are dropped for this reply and the model's words go as they came.
 */
export const replaceCap = raw => Math.min(REPLACE_LIMITS.output, 4 * raw + 4096)

/**
 * A replacer for one reply: push(piece) → what may be shown of it now; flush() → the rest, at the end. Rules are tried
 * longest first at each position, and none across the start of a kept tag; inside a kept tag (from `<tag` to its
 * `</tag`, case not minded, kept tags inside it counted so the right closing ends it; one never closed, to the end)
 * nothing is replaced, nor in a `<tag … />`. `over`: what it gave out came past replaceCap of what it was given.
 * @param {{ rules?: [from: string, to: string][], tags?: string[] }} [options]
 */
export function createReplacer({ rules = [], tags = [] } = {}) {
  const byFirst = new Map()
  for (const [from, to] of rules) {
    const list = byFirst.get(from[0]) ?? []
    list.push([from, to])
    byFirst.set(from[0], list)
  }
  for (const list of byFirst.values()) list.sort((a, b) => b[0].length - a[0].length)
  const opens = tags.map(name => `<${name}`)
  const longestTag = Math.max(0, ...tags.map(name => name.length + 3))
  // Room enough behind a position for its longest rule, and for a kept tag starting at that rule's last character.
  const longest = Math.max(1, ...rules.map(([from]) => from.length)) + longestTag
  let buffer = ''
  const inside = [] // the kept tags open, innermost last
  let given = 0
  let made = 0
  const ends = (at, word) => {
    const next = buffer[at + word.length]
    return next === undefined || /[\s>/]/.test(next)
  }
  const startsAt = (at, word) => buffer.slice(at, at + word.length).toLowerCase() === word
  const openAt = at => (buffer[at] === '<' ? opens.find(word => startsAt(at, word) && ends(at, word)) : undefined)
  /** Whether a kept tag starts inside [at, at + length) past its first character. */
  const crosses = (at, length) => {
    for (let n = 1; n < length; n++) if (openAt(at + n)) return true
    return false
  }
  /** A kept tag's end `>` at its open `at`: { end, closed (`/>`) }; or null while it cannot be told yet. @returns {{ end: number, closed: boolean } | { end: null, closed: false } | null} */
  const tagEnd = (at, last) => {
    const end = buffer.indexOf('>', at)
    if (end !== -1 && end - at < TAG_LOOK) return { end: end + 1, closed: buffer[end - 1] === '/' }
    return last || buffer.length - at >= TAG_LOOK ? { end: null, closed: false } : null
  }
  /** Settles what may be settled: all of it at the end. */
  const run = last => {
    let out = ''
    let at = 0
    while (at < buffer.length && (last || buffer.length - at >= longest)) {
      const open = openAt(at)
      if (open) {
        const tag = tagEnd(at, last)
        if (!tag) break
        if (tag.closed) {
          out += buffer.slice(at, tag.end)
          at = tag.end
          continue
        }
        out += buffer.slice(at, at + open.length)
        at += open.length
        inside.push(`</${open.slice(1)}`)
        continue
      }
      if (inside.length) {
        const close = inside.at(-1)
        if (buffer[at] === '<' && startsAt(at, close) && ends(at, close)) {
          out += buffer.slice(at, at + close.length)
          at += close.length
          inside.pop()
          continue
        }
        out += buffer[at++]
        continue
      }
      const rule = byFirst.get(buffer[at])?.find(([from]) => buffer.startsWith(from, at) && !crosses(at, from.length))
      if (rule) {
        out += rule[1]
        at += rule[0].length
        continue
      }
      out += buffer[at++]
    }
    buffer = buffer.slice(at)
    made += out.length
    return out
  }
  return {
    push: piece => {
      const text = String(piece ?? '')
      given += text.length
      buffer += text
      return run(false)
    },
    flush: () => run(true),
    get over() {
      return made > replaceCap(given)
    },
  }
}

/** The whole text through the same rules, as a stream of it would have come out; null when it came past replaceCap. */
export function replaceAll(text, set) {
  const replacer = createReplacer(set)
  const out = replacer.push(text) + replacer.flush()
  return replacer.over ? null : out
}
