// 思考区间 (plans/58 第 2.1 节): one place says what a reply's thinking is: FOLD_TAG's tags and a reply's own (literal
// names), closed or running to the end, the outer one of nested ones; the page, the server, the regex and the
// templates read it from there.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { FOLD_TAG, REASONING, foldReasoning, outsideReasoning, reasoningNames, reasoningRegex, reasoningSpans } from '../web/shared/basic.js'
import { displayText } from '../server/state.mjs'

test('the default is what it was: FOLD_TAG\'s tags, closed or open at the end', () => {
  assert.equal(REASONING.source, new RegExp(`<(${FOLD_TAG})>[\\s\\S]*?</\\1>|<(${FOLD_TAG})>(?![\\s\\S]*</\\2>)[\\s\\S]*$`, 'gi').source)
  const text = '甲<think>想</think>乙<思考>再想</思考>丙<thinking>没写完'
  assert.equal(outsideReasoning(text), '甲乙丙')
  assert.deepEqual(reasoningSpans(text).map(span => [span.tag, text.slice(span.inner, span.close)]), [['think', '想'], ['思考', '再想']])
  const open = reasoningSpans(text, [], { open: true }).at(-1)
  assert.deepEqual([open.tag, open.open, text.slice(open.inner, open.close)], ['thinking', true, '没写完'])
})

test('a reply\'s own tags: literal names only, besides FOLD_TAG\'s or alone', () => {
  assert.equal(outsideReasoning('甲<scratch>想</scratch>乙', ['scratch']), '甲乙')
  assert.equal(outsideReasoning('甲<scratch>想</scratch>乙'), '甲<scratch>想</scratch>乙', 'not without it')
  assert.equal(reasoningNames(['a.b', 'x|y', 'ok-1', '太长'.repeat(30)]), `${FOLD_TAG}|ok\\-1`, 'no regex, no other characters')
  assert.deepEqual(reasoningSpans('<z>1</z><think>2</think>', ['z'], { builtin: false }).map(span => span.tag), ['z'])
  assert.equal(reasoningRegex([], { builtin: false }).test('<think>x</think>'), false)
  // Nested: the outer one is where it starts.
  assert.equal(reasoningSpans('<think>外<think>内</think>外</think>')[0].start, 0)
})

test('the places that read thinking build their patterns here', async () => {
  for (const file of ['server/state.mjs', 'web/shared/vn.js']) assert.match(await readFile(new URL(`../${file}`, import.meta.url), 'utf8'), /reasoningRegex\(/, file)
  assert.match(await readFile(new URL('../web/shared/regex.js', import.meta.url), 'utf8'), /reasoningSpans\(/)
})

test('openReasoning: a block left open at the end, of the built-in names and a reply\'s own, as the page folds it and a 预填 leads with it', async () => {
  const { openReasoning } = await import('../web/shared/basic.js')
  assert.deepEqual([...openReasoning().exec('正文<think>想着')].slice(1), ['think', '想着'])
  assert.equal(openReasoning().exec('<think>a</think>正文'), null)
  assert.equal(openReasoning().exec('<dream>想着'), null)
  assert.deepEqual([...openReasoning(['dream']).exec('<dream>想着')].slice(1), ['dream', '想着'])
  assert.equal(openReasoning(['dream'], { builtin: false }).exec('<think>想着'), null)
  // A 预填's lead: nothing of another tag after it.
  assert.equal(openReasoning([], { tail: '[^<]*' }).exec('<think>a<b>'), null)
  assert.equal(openReasoning(['dream'], { tail: '[^<]*' }).exec('好。<dream>\n')[1], 'dream')
})

// As reasoningSpans was (the regex's matches), for the built-in names: they stay so.
function regexSpans(text, tags = [], { open = false, builtin = true } = {}) {
  const spans = []
  for (const match of text.matchAll(reasoningRegex(tags, { open, builtin }))) {
    const end = match.index + match[0].length
    if (match[1] !== undefined) spans.push({ start: match.index, inner: match.index + match[1].length + 2, close: end - match[1].length - 3, end, tag: match[1], open: false })
    else spans.push({ start: match.index, inner: match.index + match[2].length + 2, close: end, end, tag: match[2], open: true })
  }
  return spans
}

test('the built-in names: the same blocks as before, whatever the mix (closed at the first closing, open to the end)', () => {
  const pieces = ['<think>', '</think>', '<THINK>', '<draft>', '</draft>', '<思考>', '</思考>', '甲', '<b>', '</b>', '<thin', 'k>']
  let seed = 7
  const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let round = 0; round < 3000; round++) {
    const text = Array.from({ length: 1 + Math.floor(random() * 9) }, () => pieces[Math.floor(random() * pieces.length)]).join('')
    for (const open of [false, true]) assert.deepEqual(reasoningSpans(text, [], { open }), regexSpans(text, [], { open }), `${text} open=${open}`)
  }
})

test('a reply\'s own tags: nested ones of the same name pair by depth; one never closed runs to the end', () => {
  const text = '甲<scratch>外<scratch>内</scratch>还在想</scratch>乙'
  assert.equal(outsideReasoning(text, ['scratch']), '甲乙')
  assert.equal(foldReasoning(text, ['scratch'], () => '', { builtin: false }), '甲乙', 'the tail is not left in the story')
  assert.deepEqual(reasoningSpans(text, ['scratch']).map(span => text.slice(span.inner, span.close)), ['外<scratch>内</scratch>还在想'])
  // Never closed: from its opening to the end, with `open`.
  assert.equal(foldReasoning('甲<scratch>想到一半', ['scratch'], () => '', { open: true }), '甲')
  assert.equal(foldReasoning('甲<scratch>外<scratch>内</scratch>没关', ['scratch'], () => '', { open: true }), '甲', 'the outer one open: all of it')
  assert.equal(foldReasoning('甲<scratch>外<scratch>内</scratch>没关', ['scratch'], () => '[想]'), '甲<scratch>外[想]没关', 'without `open`: only the closed one')
  // The server's story text (the archive, the pictures) leaves them out too; a built-in one left open stays as it was.
  assert.equal(displayText('甲<scratch>外<scratch>内</scratch>尾</scratch>乙', ['scratch']), '甲乙')
  assert.equal(displayText('甲<scratch>想到一半', ['scratch']), '甲')
  assert.equal(displayText('甲<scratch>想到一半'), '甲<scratch>想到一半', 'not a tag of this reply\'s')
  // Many openings never closed: one pass, not a look ahead from each.
  const many = '<scratch>'.repeat(20000)
  const started = Date.now()
  assert.equal(reasoningSpans(many, ['scratch'], { open: true }).length, 1)
  assert.ok(Date.now() - started < 1000)
})
