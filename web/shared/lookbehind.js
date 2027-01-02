// @ts-check
// A regular expression that begins with a look back over the whole text, `(?<=<a>(?:(?!</a>)[\s\S])*)<b>`, asks at every
// position of the text first what came before it, all the way back, and only then whether `<b>` is there. Chrome's
// engine looks at the letters first by itself; Safari's, which the iPhone's and the Mac's app show the page with, does
// not: a card with five such rules took 7 s for one reply and held the page for a minute and a half as its chat was
// opened (an iPhone 17 Pro Max, 2027-01-02; the same in Chrome: 0.05 s).
// There the letters are put first in the pattern itself: `(?=<b>)(?<=…)<b>`. What is put first is part of what has to
// match at that very place in any case, takes nothing and captures nothing, so the matches are the same ones.
// Only where it surely helps: the look back may run over anything at all, and what is put first is a few letters to
// compare, never a search of its own. A pattern with anything in it this does not read for certain stays as it was.

/**
 * @typedef {{ kind: 'assert' | 'behind' | 'letter' | 'class' | 'wide' | 'group' | 'unknown', text: string, quantifier: string, least: number, endless: boolean, any?: boolean, inside?: Term[][] }} Term
 *   letter: one character as it is; class: one of a few ([ab], \d); wide: nearly any ([^a], ., \S), `any` one that
 *   takes whatever there is ([\s\S], [^], .); unknown: what it matches hangs on something else (\1)
 */

/** The pattern as its alternatives, each a list of terms; null or an error for what this does not read. @param {string} source @param {boolean} whole - by whole characters (the flag u), not by their halves @returns {Term[][] | null} */
function read(source, whole) {
  let at = 0
  /** @returns {Term[][]} */
  const alternatives = () => {
    /** @type {Term[][]} */
    const list = [[]]
    while (at < source.length && source[at] !== ')') {
      if (source[at] === '|') {
        at++
        list.push([])
      } else list[list.length - 1].push(term())
    }
    return list
  }
  /** @returns {Term} */
  const term = () => {
    const from = at
    /** @type {Term} */
    const made = { kind: 'letter', text: '', quantifier: '', least: 1, endless: false }
    const sign = source[at]
    if (sign === '(') {
      const head = /^\((?:\?(?:[:=!]|<[=!]|<[^>]*>))?/.exec(source.slice(at, at + 200))?.[0] ?? ''
      if (head === '(' && source[at + 1] === '?') throw new SyntaxError('a group of another kind')
      at += head.length
      made.inside = alternatives()
      if (source[at] !== ')') throw new SyntaxError('a group left open')
      at++
      made.kind = head === '(?=' || head === '(?!' ? 'assert' : head === '(?<=' || head === '(?<!' ? 'behind' : 'group'
    } else if (sign === '[') {
      at++
      const not = source[at] === '^'
      while (source[at] !== ']') {
        if (at >= source.length) throw new SyntaxError('a class left open')
        at += source[at] === '\\' ? 2 : 1
      }
      at++
      const text = source.slice(from, at)
      made.any = text === '[^]' || (!not && ['s', 'w', 'd'].some(one => text.includes('\\' + one) && text.includes('\\' + one.toUpperCase())))
      made.kind = not || /\\[SWDP]/.test(text) ? 'wide' : 'class'
    } else if (sign === '\\') {
      const rest = source.slice(at, at + 60)
      const escape = (whole ? /^\\(?:u[dD][89abAB][\da-fA-F]{2}\\u[dD][c-fC-F][\da-fA-F]{2}|u\{[\da-fA-F]+\}|[pP]\{[^}]*\})/.exec(rest) : null)?.[0]
        ?? /^\\(?:u[\da-fA-F]{4}|x[\da-fA-F]{2}|c[a-zA-Z]|[1-9]\d*|[^uxcpPk\d])/.exec(rest)?.[0]
      // \0, \p without u, half a \x: each means something else from case to case.
      if (!escape) throw new SyntaxError('an escape this does not read')
      at += escape.length
      made.kind = /^\\[bB]$/.test(escape) ? 'assert' : /^\\[1-9]/.test(escape) ? 'unknown' : /^\\[sSWDpP]/.test(escape) ? 'wide' : /^\\[wd]$/.test(escape) ? 'class' : 'letter'
    } else {
      // A brace on its own is a letter, until what is put first brings it next to a number.
      if (sign === '{' || sign === '}') throw new SyntaxError('a brace on its own')
      at += whole && /^[\uD800-\uDBFF][\uDC00-\uDFFF]/.test(source.slice(at, at + 2)) ? 2 : 1
      made.kind = sign === '^' || sign === '$' ? 'assert' : sign === '.' ? 'wide' : 'letter'
      made.any = sign === '.'
    }
    made.text = source.slice(from, at)
    const quantifier = /^(?:[*+?]|\{(\d+)(?:,\d*)?\})\??/.exec(source.slice(at, at + 30))
    if (quantifier) {
      at += quantifier[0].length
      made.quantifier = quantifier[0]
      made.least = quantifier[0][0] === '+' ? 1 : quantifier[1] ? Number(quantifier[1]) : 0
      made.endless = /^(?:[*+]|\{\d+,\})/.test(quantifier[0])
    }
    return made
  }
  const list = alternatives()
  return at === source.length ? list : null
}

/** Whether a look back may run over anything at all, however long: `[\s\S]*`, `.*`, `(?:(?!</a>)[\s\S])*`. @param {Term[][]} alternatives @returns {boolean} */
function runsFar(alternatives) {
  return alternatives.some(terms => terms.some(term => term.kind === 'group'
    ? runsFar(term.inside ?? []) || (term.endless && (term.inside ?? []).some(inside => inside.some(one => one.any)))
    : Boolean(term.any) && term.endless))
}

/**
 * What has to stand at the place where `terms` match, as far as their first certain letters; '' when nothing certain
 * does, or when it would take more than comparing a few letters: nothing of any length but one run of a few characters
 * ([ \t]*), no group that repeats or may be left out.
 * @param {Term[]} terms
 * @returns {string}
 */
function first(terms) {
  let out = ''
  let runs = 0
  for (const [index, term] of terms.entries()) {
    if (term.kind === 'assert' || term.kind === 'behind') continue
    // As many as there have to be: more of them may follow.
    const least = term.least > 1 ? `{${term.least}}` : ''
    if (term.least > 0 && (term.kind === 'letter' || term.kind === 'class')) {
      out += term.text + least
      if (term.kind === 'class' || term.quantifier) return out
      for (const next of terms.slice(index + 1)) {
        if (next.kind === 'assert' || next.kind === 'behind') continue
        if (next.kind === 'group') return out + eachFirst(next)
        if (next.kind !== 'letter' || next.quantifier) break
        out += next.text
      }
      return out
    }
    if (term.kind === 'group') {
      const each = eachFirst(term)
      return each && out + each
    }
    if (term.kind === 'unknown' || (term.kind === 'wide' && term.quantifier) || (term.endless && ++runs > 1)) return ''
    out += term.text + term.quantifier
  }
  return ''
}

/** `first` of each way through a group that has to come, or ''. @param {Term} group @returns {string} */
function eachFirst(group) {
  const each = group.least > 0 ? (group.inside ?? []).map(first) : []
  return each.length && each.every(Boolean) ? `(?:${each.join('|')})` : ''
}

/**
 * The same pattern with the letters asked for before a look back that may run over the whole text; as it was when it has
 * none at its beginning, or nothing certain follows.
 * @param {string} source
 * @param {string} [flags]
 */
export function lettersFirst(source, flags = '') {
  if (!source.includes('(?<') || flags.includes('v')) return source
  let list
  try {
    list = read(source, flags.includes('u'))
  } catch {
    return source
  }
  if (!list) return source
  let changed = false
  const out = list.map(terms => {
    const whole = terms.map(term => term.text + term.quantifier)
    const begins = terms.findIndex(term => term.kind !== 'assert' && term.kind !== 'behind')
    const back = terms.slice(0, begins < 0 ? 0 : begins).findIndex(term => term.kind === 'behind' && runsFar(term.inside ?? []))
    const ask = back < 0 ? '' : first(terms.slice(begins))
    if (!ask) return whole.join('')
    changed = true
    return [...whole.slice(0, back), `(?=${ask})`, ...whole.slice(back)].join('')
  })
  return changed ? out.join('|') : source
}

const kept = new Map()
/** lettersFirst for a card's rule, which is made anew for every message. @param {string} source @param {string} flags */
function keptFirst(source, flags) {
  const key = `${flags}/${source}`
  let out = kept.get(key)
  if (out === undefined) {
    if (kept.size >= 500) kept.clear()
    kept.set(key, (out = lettersFirst(source, flags)))
  }
  return out
}

let looksBackFirst = false
/**
 * Said once by whatever runs rules in a browser (web/render.js for the page, web/regex-vet.js for its worker), before the
 * first: Safari and the apps of its engine name it and not Chrome, which names both. Not said, rules run as they are.
 * @param {string} [userAgent]
 */
export function swiftFor(userAgent = '') {
  looksBackFirst = /AppleWebKit\//.test(userAgent) && !/Chrom(e|ium)\//.test(userAgent)
}

/** `regex` as this browser's engine does it best: the same matches. @param {RegExp} regex */
export function swift(regex) {
  if (!looksBackFirst) return regex
  const source = keptFirst(regex.source, regex.flags)
  if (source === regex.source) return regex
  try {
    return new RegExp(source, regex.flags)
  } catch {
    return regex
  }
}

/** swift and what it is made of, as code for a page that cannot import this file (shared/regex.js frameRegexSource). */
export const swiftSource = () => `const kept = new Map()
const looksBackFirst = ${looksBackFirst}
${[read, runsFar, first, eachFirst, lettersFirst, keptFirst, swift].join('\n')}`
