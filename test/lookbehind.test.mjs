// @ts-check
// A rule that begins with a look back over the whole text has its letters asked for first in Safari's engine
// (web/shared/lookbehind.js): the same matches, without the minute and a half a card's chat took to open on an iPhone.
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { lettersFirst } from '../web/shared/lookbehind.js'

const matches = (source, flags, text) => [...text.matchAll(new RegExp(source, flags.includes('g') ? flags : flags + 'g'))].map(one => [one.index, ...one])

test('what is put first: the letters that have to follow, no groups of its own, before the first long look back', () => {
  const cases = [
    ['(?<=<a>(?:(?!<\\/a>)[\\s\\S])*)<spk\\s*=\\s*([^<>]{1,24})\\s*>', '(?=<spk)(?<=<a>(?:(?!<\\/a>)[\\s\\S])*)<spk\\s*=\\s*([^<>]{1,24})\\s*>'],
    ['(?<=a[\\s\\S]*)[ \\t]*((?:<div|<(b|i)>))', '(?=[ \\t]*(?:(?:<div|<(?:b|i))))(?<=a[\\s\\S]*)[ \\t]*((?:<div|<(b|i)>))'],
    ['(?<=a.*)`{3}', '(?=`{3})(?<=a.*)`{3}'],
    ['^(?![\\s\\S]*x)(?<!a.*)(q)\\1', '^(?![\\s\\S]*x)(?=(?:q))(?<!a.*)(q)\\1'],
    // More of them may follow: only as many as have to be there are asked for.
    ['(?<=a[^]*)b{2,}c', '(?=b{2})(?<=a[^]*)b{2,}c'],
    ['(?<=a.*)b|(?<=c.*)d', '(?=b)(?<=a.*)b|(?=d)(?<=c.*)d'],
  ]
  for (const [from, to] of cases) assert.equal(lettersFirst(from, 'gi'), to)
})

test('left as it was: a short look back, one not at the beginning, nothing certain after it, what it does not read', () => {
  for (const source of ['(?<=ab)c', '(?<!<)b+', 'x(?<=a.*)b', '(?<=a.*)[\\s\\S]*b?', '(?<=a.*)(?:b|)', '(?<=(a).*)\\1', '(?<=a.*)', 'a(b)c', '(?<=a.*)[^b]',
    // Quick as it is: what is looked back over ends by itself.
    '(?<=<status>\\s*)b', '(?<!a+)(q)\\1', '(?<=“[^”]*)b',
    // What would be put first is a search of its own.
    '(?<=a.*)[\\s\\S]+?<b>', '(?<=a.*)[^<]+<b>', '(?<=a.*)(?:x+)*b', '(?<=a.*)(?:x+)?b', '(?<=a.*)x*y*b',
    // Read one way here and another there.
    '(?<=a.*)\\01', '(?<=a.*)\\0b', '(?<=a.*)\\p{(b)}(c)', '(?<=a.*)b\\x6', '(?<=a.*)b{', '(?<=a.*)\\k<b>']) assert.equal(lettersFirst(source), source, source)
  assert.equal(lettersFirst('(?<=a.*)b', 'v'), '(?<=a.*)b')
  // By whole characters with u, by their halves without.
  assert.equal(lettersFirst('(?<=a.*)😀+', 'u'), '(?=😀)(?<=a.*)😀+')
  assert.equal(lettersFirst('(?<=a.*)\\uD83D\\uDE00+', 'u'), '(?=\\uD83D\\uDE00)(?<=a.*)\\uD83D\\uDE00+')
  for (const flags of ['g', 'gu']) assert.deepEqual(matches(lettersFirst('(?<=a.*)😀+', flags), flags, 'a😀😀b😀'), matches('(?<=a.*)😀+', flags, 'a😀😀b😀'))
})

test('the same matches, groups and all, for thousands of patterns made by chance', () => {
  let seed = 20270102
  const chance = n => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  const one = list => list[chance(list.length)]
  const atom = depth => {
    const kind = chance(depth > 0 ? 12 : 7)
    if (kind < 3) return one(['a', 'b', '<', '\\/', 'A', '😀', '\\uD83D\\uDE00', '\\x61', '\\0', '\\01', '{'])
    if (kind === 3) return one(['[ab]', '[^a]', '[a<]', '\\w', '\\s', '[\\s\\S]', '.'])
    if (kind < 7) return one(['a', 'b', '<', ' '])
    if (kind < 9) return `(${alternatives(depth - 1)})`
    if (kind === 9) return `(?:${alternatives(depth - 1)})`
    if (kind === 10) return `(?${one(['=', '!'])}${alternatives(depth - 1)})`
    return one(['\\b', '^', '$', `(?<!${sequence(0)})`])
  }
  const term = depth => {
    const made = atom(depth)
    return /^\(\?(<?[=!])|^\\b|^[\^$]/.test(made) ? made : made + one(['', '', '', '', '*', '+', '?', '{2}', '{1,2}', '*?', '+?'])
  }
  const sequence = depth => Array.from({ length: 1 + chance(3) }, () => term(depth)).join('')
  const alternatives = depth => Array.from({ length: 1 + (chance(3) === 0 ? 1 : 0) }, () => sequence(depth)).join('|')
  let changed = 0
  let found = 0
  for (let n = 0; n < 12_000; n++) {
    const back = `(?<${one(['=', '!'])}${alternatives(1)}${one(['.*', '[\\s\\S]*', '(?:(?!b)[\\s\\S])*', '[^]*'])})`
    const source = `${one(['', '', '', '^', '(?!b)', '(?=a|<)'])}${back}${alternatives(2)}${chance(4) ? '' : '\\1'}`
    const flags = one(['g', 'gi', 'gs', 'gm', 'gu'])
    try { new RegExp(source, flags) } catch { continue }
    const made = lettersFirst(source, flags)
    if (made === source) continue
    changed++
    for (let i = 0; i < 4; i++) {
      const text = Array.from({ length: 3 + chance(14) }, () => one(['a', 'b', '<', '/', ' ', 'A', '\n', 'c', '😀', '\uD83D', '\0', '{'])).join('')
      const was = matches(source, flags, text)
      found += was.length
      assert.deepEqual(matches(made, flags, text), was, `/${source}/${flags} on ${JSON.stringify(text)}`)
    }
  }
  assert.ok(changed > 1500 && found > 1000, `${changed} rewritten, ${found} matches`)
})

test('in Safari’s engine a rule is run so, on the page, in the worker that looks for endless ones and in a card’s frame, which carries the code; elsewhere it is left', () => {
  const look = by => `
    globalThis.onmessage = null
    const { applyScripts, frameRegexSource, normalizeScripts, patternOf } = await import(${JSON.stringify(new URL('../web/shared/regex.js', import.meta.url).href)})
    await import(${JSON.stringify(new URL(`../web/${by}`, import.meta.url).href)})
    const [script] = normalizeScripts([{ findRegex: '/(?<=<a>[\\\\s\\\\S]*)<b=(.)>/g', replaceString: '[$1]', placement: [2] }])
    const options = { placement: 2, target: 'display', depth: 0 }
    const framed = (0, eval)(frameRegexSource())
    console.log(JSON.stringify([patternOf(script).source.startsWith('(?=<b=)'), frameRegexSource().includes('looksBackFirst = true'), applyScripts('<b=1><a> <b=2>', [script], options), framed.applyScripts('<b=1><a> <b=2>', [script], options)]))`
  const run = (agent, by = 'render.js') => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', `Object.defineProperty(globalThis, 'navigator', { value: { userAgent: ${JSON.stringify(agent)} }, configurable: true })\n${look(by)}`], { encoding: 'utf8', windowsHide: true }))
  const phone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
  for (const by of ['render.js', 'regex-vet.js']) assert.deepEqual(run(phone, by), [true, true, '<b=1><a> [2]', '<b=1><a> [2]'], by)
  assert.deepEqual(run(chrome), [false, false, '<b=1><a> [2]', '<b=1><a> [2]'])
})
