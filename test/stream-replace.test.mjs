// 流式替换 (plans/53 第 2.5 节; server/stream-replace.mjs): word for word, longest first, the kept tags left alone, within
// its limits; and however the reply comes in pieces, what is shown put together is what the whole text comes to.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { REPLACE_LIMITS, cleanRules, createReplacer, replaceAll, replaceCap } from '../server/stream-replace.mjs'

const streamed = (text, cuts, set) => {
  const replacer = createReplacer(set)
  let out = ''
  let at = 0
  for (const cut of [...cuts, text.length]) {
    out += replacer.push(text.slice(at, cut))
    at = cut
  }
  return out + replacer.flush()
}

test('longest first, a word cut across pieces still replaced whole', () => {
  const set = cleanRules([['哈', '嘿'], ['哈哈哈', '呵呵'], ['天', '日']])
  assert.equal(replaceAll('哈哈哈哈，天哪', set), '呵呵嘿，日哪')
  assert.equal(streamed('哈哈哈哈，天哪', [1, 2, 3, 5], set), '呵呵嘿，日哪')
  const one = cleanRules([['abcdef', 'X']])
  assert.equal(streamed('zzabcdefzz', [3, 4, 5, 6, 7], one), 'zzXzz')
})

test('literal only: what looks like a pattern is a word', () => {
  assert.equal(replaceAll('a.c abc a.*', cleanRules([['a.c', '1'], ['.*', '2']])), '1 abc a2')
})

test('inside a kept tag nothing changes, in the stream as in the whole; its name in any case', () => {
  const set = cleanRules([['雨', '雪']], ['UpdateVariable', 'script'])
  const text = '雨停了<updatevariable>\n_.set("雨", 1)</UpdateVariable>雨<script>let 雨</script>雨<UpdateVariableX>雨</UpdateVariableX>'
  const want = '雪停了<updatevariable>\n_.set("雨", 1)</UpdateVariable>雪<script>let 雨</script>雪<UpdateVariableX>雪</UpdateVariableX>'
  assert.equal(replaceAll(text, set), want)
  for (let cut = 1; cut < text.length; cut++) assert.equal(streamed(text, [cut], set), want, `cut at ${cut}`)
})

test('the stream put together is the whole, however it is cut (random pieces)', () => {
  const set = cleanRules([['ab', 'X'], ['abc', 'YY'], ['b', 'zz'], ['ca', ''], ['<a', '!']], ['keep'])
  const letters = 'abc<>/ kep'
  let seed = 7
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let round = 0; round < 300; round++) {
    const text = Array.from({ length: 5 + Math.floor(random() * 60) }, () => letters[Math.floor(random() * letters.length)]).join('').replace(/k/g, () => (random() < 0.3 ? '<keep>' : random() < 0.5 ? '</keep>' : 'k'))
    const cuts = [...new Set(Array.from({ length: Math.floor(random() * 8) }, () => Math.floor(random() * text.length)))].sort((a, b) => a - b)
    assert.equal(streamed(text, cuts, set), replaceAll(text, set), JSON.stringify({ text, cuts }))
  }
})

test('the tail held back is less than the longest word', () => {
  const replacer = createReplacer(cleanRules([['abcd', 'X']]))
  assert.equal(replacer.push('0123456789'), '0123456')
  assert.equal(replacer.flush(), '789')
})

test('limits: 1000 rules, 128 / 1024 characters, 200,000 in all, 50 tags of 40; an empty from, the later of two', () => {
  const many = Array.from({ length: 1200 }, (_, i) => [`w${i}`, 'x'])
  const cut = cleanRules(many)
  assert.equal(cut.rules.length, REPLACE_LIMITS.rules)
  assert.ok(cut.cut.length)
  const long = cleanRules([['a'.repeat(200), 'b'.repeat(2000)]])
  assert.deepEqual([long.rules[0][0].length, long.rules[0][1].length], [REPLACE_LIMITS.from, REPLACE_LIMITS.to])
  const big = cleanRules(Array.from({ length: 300 }, (_, i) => [`${i}`.padEnd(100, 'x'), 'y'.repeat(1000)]))
  assert.ok(big.rules.reduce((sum, [from, to]) => sum + from.length + to.length, 0) <= REPLACE_LIMITS.chars)
  assert.deepEqual(cleanRules([['', 'x'], ['a', '1'], ['a', '2'], 'bad']).rules, [['a', '2']])
  const tags = cleanRules([], [...Array.from({ length: 60 }, (_, i) => `t${i}`), 'bad tag', 'x'.repeat(41)])
  assert.equal(tags.tags.length, REPLACE_LIMITS.tags)
})

test('kept tags inside kept tags: the right closing ends it; `<tag … />` keeps nothing open; no rule across a kept tag\'s start', () => {
  const set = cleanRules([['雨', '雪'], ['了<s', 'X']], ['s'])
  const cases = [
    ['<s>雨<s>雨</s>雨</s>雨', '<s>雨<s>雨</s>雨</s>雪'],
    ['雨<s a="雨"/>雨', '雪<s a="雨"/>雪'],
    ['停了<s>雨</s>', '停了<s>雨</s>'],
    ['<s 雨', '<s 雨'],
  ]
  for (const [text, want] of cases) {
    assert.equal(replaceAll(text, set), want, text)
    for (let cut = 1; cut < text.length; cut++) assert.equal(streamed(text, [cut], set), want, `${text} cut at ${cut}`)
  }
})

test('too much made of a reply: over 4 times what came (and a little room), or past 1,000,000', () => {
  assert.equal(replaceCap(0), 4096)
  assert.equal(replaceCap(10_000_000), REPLACE_LIMITS.output)
  const set = cleanRules([['a', 'b'.repeat(1024)]])
  assert.equal(replaceAll('a'.repeat(3), set).length, 3072)
  assert.equal(replaceAll('a'.repeat(100), set), null)
  const replacer = createReplacer(set)
  replacer.push('a'.repeat(5))
  assert.equal(replacer.over, true)
})
