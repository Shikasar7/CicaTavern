// What a card's or a preset's display regex hides is not shown by the visual novel while the reply is still being
// written: such a regex finds a block by its closing tag, which comes last (web/render.js liveDisplayOf, hiddenHead).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { displayOf, hiddenHead, liveDisplayOf, pastHead, segments, useBlockWords } from '../web/render.js'
import { blockText, normalizeBlockWords } from '../web/shared/blockwords.js'
import { foldReasoning } from '../web/shared/basic.js'
import { normalizeScripts } from '../web/shared/regex.js'
import { splitLines } from '../web/shared/vn.js'

const names = { char: '林雪', user: '你' }
const hide = (findRegex, replaceString = '') => normalizeScripts([{ scriptName: 'x', findRegex, replaceString, placement: [2], markdownOnly: true }])
const CHECK = '01: 通过。本轮为正常的探查行动。\n02: 通过。没有替玩家说话。\n\n03: 通过。'
const STORY = '雨停了，檐下还在滴水。\n\n林雪收起伞，说：“你来晚了。”\n\n她没有回头。'
// As web/vn.js stepsOf: the story only; a page among it is not shown until the reply is whole.
const lines = (text, partial = false) => segments(text).filter(part => part.kind === 'story').flatMap(part => splitLines(part.body, { partial })).map(line => line.plain)
/** Every line offered on the way, the text coming a character at a time. */
function seen(raw, scripts, { tags = [], head = null } = {}) {
  const all = new Set()
  for (let i = 1; i <= raw.length; i++) {
    const text = raw.slice(0, i)
    if (!pastHead(text, head)) continue
    for (const line of lines(foldReasoning(liveDisplayOf(text, { scripts, names, state: {} }), tags, () => '', { open: true }), true)) all.add(line)
  }
  return [...all]
}
const leaks = list => list.filter(line => /通过|0[123]:/.test(line))
const finished = (raw, scripts) => lines(displayOf({ role: 'assistant', raw, state: {} }, { scripts, names, depth: 0 }))

for (const [what, raw, scripts, options] of [
  ['a tag a regex takes out with what is in it', `<审查>\n${CHECK}\n</审查>\n\n${STORY}`, hide('/<审查>[\\s\\S]*?<\\/审查>/g')],
  ['the same on one line, by a regex that reads one line', `<check>01: 通过。“好。”02: 通过。</check>\n${STORY}`, hide('/<check>(.*)<\\/check>/g')],
  ['one with attributes, inside another', `<plan id="1">\n<check>\n${CHECK}\n</check>\n</plan>\n${STORY}`, hide('/<plan[^>]*>[\\s\\S]*?<\\/plan>/g')],
  ['a check put into a fold', `<审查>\n${CHECK}\n</审查>\n\n${STORY}`, hide('/<审查>([\\s\\S]*?)<\\/审查>/g', '```html\n<html><body><details>$1</details></body></html>\n```')],
  ['an HTML comment', `<!--\n${CHECK}\n-->\n\n${STORY}`, []],
  ["the preset's own thinking tag", `<scratch>\n${CHECK}\n</scratch>\n\n${STORY}`, [], { tags: ['scratch'] }],
]) {
  test(`what is hidden does not show on the way: ${what}`, () => {
    const all = seen(raw, scripts, options)
    assert.deepEqual(leaks(all), [])
    assert.ok(all.includes('她没有回头。'), 'the story does')
  })
}

test('a story in a tag the regex only takes off shows as it comes', () => {
  const scripts = hide('/<content>([\\s\\S]*?)<\\/content>/g', '$1')
  const raw = `<content>\n${STORY}\n</content>`
  const live = text => lines(liveDisplayOf(text, { scripts, names, state: {} }), true)
  assert.ok(live(raw.slice(0, raw.indexOf('林雪'))).includes('雨停了，檐下还在滴水。'), 'before its closing tag')
  for (let i = 1; i <= raw.length; i++) assert.ok(!live(raw.slice(0, i)).some(line => /content/.test(line)), raw.slice(0, i))
  assert.deepEqual(live(raw), finished(raw, scripts))
  // And where no regex takes it, no closing tag is put in.
  assert.equal(liveDisplayOf('<content>\n雨停了。', { scripts: hide('/没有这个/g'), names, state: {} }), '<content>\n雨停了。')
})

test('a check that closes a tag it never opened, or ends at <content>: as the reply before had it', () => {
  for (const [raw, pattern, tag] of [
    [`${CHECK}\n</审查>\n\n${STORY}`, '/^[\\s\\S]*?<\\/审查>/', '/审查'],
    [`${CHECK}\n<content>\n${STORY}\n</content>`, '/^[\\s\\S]*?<content>|<\\/content>/g', 'content'],
  ]) {
    const scripts = hide(pattern)
    assert.deepEqual(leaks(finished(raw, scripts)), [])
    const head = hiddenHead({ role: 'assistant', raw, state: {} }, { scripts, names })
    assert.deepEqual(head, { tag, length: raw.indexOf(`<${tag}>`) })
    const all = seen(raw, scripts, { head })
    assert.deepEqual(leaks(all), [])
    assert.ok(all.includes('她没有回头。'))
    // A reply without that tag is not kept back for good.
    assert.equal(pastHead('雨停了。', head), false)
    assert.equal(pastHead('雨停了。'.repeat(200), head), true)
  }
})

test('nothing to wait for where the reply before hid nothing, or hid it in a tag of its own', () => {
  const scripts = hide('/<审查>[\\s\\S]*?<\\/审查>/g')
  const head = raw => hiddenHead(raw == null ? undefined : { role: 'assistant', raw, state: {} }, { scripts, names })
  assert.equal(head(null), null)
  assert.equal(head(''), null)
  assert.equal(head(STORY), null)
  assert.equal(head(`<审查>\n${CHECK}\n</审查>\n\n${STORY}`), null)
  assert.equal(head(`<time_box>八月初十</time_box>\n${STORY}`), null)
  assert.equal(head(`雨停了。\n</b>\n${STORY}`), null)
})

test('the 屏蔽词 go in once', () => {
  useBlockWords(normalizeBlockWords([{ id: 'w', word: '猫', mode: 'replace', replacement: '猫咪' }]), blockText)
  try {
    const shown = displayOf({ role: 'assistant', raw: '猫来了。', state: {} }, { scripts: [], names, depth: 0 })
    assert.equal(shown, '猫咪来了。')
    assert.equal(liveDisplayOf('猫来了。', { scripts: [], names, state: {} }), shown)
  } finally {
    useBlockWords([], null)
  }
})
