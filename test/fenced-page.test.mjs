// A web page in a ``` block whose own code holds ``` (web/shared/regex.js fencedBlocks): 凡人修仙传's 2.7 MB page was cut
// into 15 pieces at the ``` in its scripts, and shown as bits of code. Closed as SillyTavern closes one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { segments, stripHidden } from '../web/render.js'
import { fencedBlocks, withoutPages } from '../web/shared/regex.js'

const F = '```'
const kinds = text => segments(text).map(part => part.kind)
const CODE = `<script>\n  const m = log.match(/${F}html([\\s\\S]*?)${F}/)\n  const kept = '${F}html\\n' + page + '\\n${F}';\n  const re = /${F}(?:json|worldbook)?\\s*([\\s\\S]*?)\\s*${F}/g;\n</script>`
const PAGE = `<!DOCTYPE html>\n<html lang="zh-CN">\n<body><p>主界面</p>\n${CODE}\n</body>\n</html>`

test('a page whose script holds ``` is one page, with the story around it kept', () => {
  const parts = segments(`开场。\n${F}html\n${PAGE}\n${F}\n后文。`)
  assert.deepEqual(parts.map(part => part.kind), ['story', 'html', 'story'])
  assert.equal(parts[1].body.trim(), PAGE)
  // Windows line ends, a page named by no language, and one closed right after </html>.
  assert.deepEqual(kinds(`${F}html\r\n${PAGE.replaceAll('\n', '\r\n')}\r\n${F}\r\n`), ['html'])
  assert.deepEqual(kinds(`${F}\n${PAGE}\n${F}`), ['html'])
  assert.deepEqual(kinds(`${F}html\n${PAGE}${F}\n后文。`), ['html', 'story'])
  assert.deepEqual(kinds(`${F}HTML\n<div>面板</div>\n${CODE}\n${F}\n后文。`), ['html', 'story'], 'a piece of a page too')
})

test('two pages stay two, however each is closed; a page never closed ends at the next fence, as before', () => {
  const small = `${F}html\n<div>甲</div>${F} 中间\n${F}html\n<div>乙</div>\n${F}`
  assert.deepEqual(kinds(small), ['html', 'story', 'html'])
  assert.deepEqual(kinds(`${F}html\n${PAGE}\n${F}\n中间\n${F}html\n${PAGE}\n${F}`), ['html', 'story', 'html'])
  assert.deepEqual([...fencedBlocks(`${F}html\n<p>x\n甲${F}乙`)].map(block => block.body), ['<p>x\n甲'])
})

test('other code blocks are read as they were', () => {
  const blocks = text => [...fencedBlocks(text)].map(({ lang, body }) => [lang, body])
  assert.deepEqual(blocks(`${F}js\nlet a = 1\n${F}\n话\n${F}\nb${F} 尾`), [['js', 'let a = 1\n'], ['', 'b']])
  assert.deepEqual(blocks(`${F}${F}html\n${PAGE}\n${F}${F}`).map(([lang]) => lang), ['html'])
  assert.deepEqual(blocks('没有代码'), [])
})

test('the page’s ``` do not hide the story after it, and its update block is not taken for the story’s', () => {
  const page = PAGE.replace('<p>主界面</p>', `<script>send('<UpdateVariable>')</script>`)
  assert.equal(stripHidden(`${F}html\n${page}\n${F}\n后文。<UpdateVariable>x</UpdateVariable>`), `${F}html\n${page}\n${F}\n后文。`)
  assert.equal(withoutPages(`前${F}html\n${page}\n${F}后`), '前后')
})

test('a long page full of ``` that is never closed is read quickly', () => {
  const started = performance.now()
  ;[...fencedBlocks(`${F}html\n<!DOCTYPE html>\n${`x '${F}html' + a + '${F}';\n`.repeat(20000)}`)]
  assert.ok(performance.now() - started < 3000, `${Math.round(performance.now() - started)} ms`)
})
