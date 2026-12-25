// 用已有的世界书 (创作角色卡): how a worldbook a card is made from is read (server/forge/book-reading.mjs), and what the
// page says it comes to before anything is sent.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { prepareReading, readingCost, withExcerpts } from '../server/forge/book-reading.mjs'
import { DISCUSS_BASE_RULES, DISCUSS_NOVEL_RULES, PLAN_BASE_RULES, PLAN_NOVEL_RULES, referenceRules } from '../server/forge/references.mjs'
import { sourceBlock } from '../server/forge/source.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const entry = (name, content, aliases = []) => ({ type: '人物', name, aliases, content, parts: 1 })
const small = { name: '雨宿', digest: '梗概。', entries: [entry('林小雨', '怕晴天。')] }
const long = { name: '长书', digest: '', entries: Array.from({ length: 10 }, (_, i) => entry(`甲子${i}`, '雨'.repeat(9000) + `秘密${i}`, [`外号${i}`])) }

test('how a book is read: whole while it fits, else in batches; 全文 of one that does not fit is refused, not cut', () => {
  const whole = prepareReading(small, 'smart', [])
  assert.deepEqual([whole.reading.method, whole.reading.batches, whole.ref.kind, whole.ref.base], ['full', 0, 'book', true])
  assert.match(whole.ref.text, /怕晴天。/)
  assert.equal(prepareReading(long, 'smart', []).reading.method, 'smart')
  assert.deepEqual(readingCost(small).batches, 0)
  assert.equal(readingCost(long).batches, 3)
  assert.throws(() => prepareReading(long, 'full', []), /智能阅读/)
  // What is attached already takes room.
  assert.throws(() => prepareReading(long, 'smart', [{ chars: 50_000 }, { chars: 40_000 }]), /附件/)
  const least = prepareReading(small, 'summary', [])
  assert.deepEqual([least.reading.method, least.ref.kind, least.ref.base], ['summary', 'novel', undefined])
})

test('the rules that go with it: the book the card is made from has its own, one only attached has none', () => {
  const { ref } = prepareReading(small, 'smart', [])
  assert.ok(referenceRules([ref], '', '', DISCUSS_NOVEL_RULES).includes(DISCUSS_BASE_RULES))
  assert.ok(referenceRules([ref], '', '', PLAN_NOVEL_RULES).includes(PLAN_BASE_RULES))
  assert.ok(!referenceRules([ref], '', '', DISCUSS_NOVEL_RULES).includes(DISCUSS_NOVEL_RULES))
  assert.equal(referenceRules([{ kind: 'book' }], '', '', DISCUSS_NOVEL_RULES), '')
  assert.equal(referenceRules([{ kind: 'novel' }], '', '', DISCUSS_NOVEL_RULES), DISCUSS_NOVEL_RULES)
})

test('a round gets the words of the book on whom it names, the draft kept as it was; a book sent whole is not sent twice', () => {
  const { ref, reading } = prepareReading(long, 'smart', [])
  const draft = { references: [ref], source: { reading }, rounds: [{ user: { text: '外号7 是什么人' } }], brief: { items: [] } }
  const [given] = withExcerpts(draft, long)
  assert.match(given.text, /秘密7/)
  assert.doesNotMatch(given.text, /秘密3/)
  assert.doesNotMatch(ref.text, /秘密7/)
  const asked = [{ name: '甲子7', type: 'NPC' }]
  assert.match(sourceBlock({ ...long, roomy: true }, asked), /秘密7/, 'an entry of 9,000 characters goes whole')
  assert.doesNotMatch(sourceBlock(long, asked), /秘密7/, 'a novel keeps its 4,000 an entry')
  assert.equal(sourceBlock({ ...long, alreadyIncluded: true }, asked), '')
})

test('the page says how many calls reading the picked book takes (in a browser, a phone)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-reading-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  await app.store.saveSettings({ privacyNotice: 1 })
  for (const [name, count] of [['短书', 1], ['长书', 10]]) {
    const entries = Array.from({ length: count }, (_, i) => ({ comment: `人物：甲子${i}`, key: [`甲子${i}`], content: '雨'.repeat(9000) }))
    await fetch(`${root}/api/worldbooks/import`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ filename: `${name}.json`, data: Buffer.from(JSON.stringify({ entries })).toString('base64') }) })
  }
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  // Pressed until it answers: the page may still be starting.
  await page.until("document.querySelector('#forge-dialog').open || (document.querySelector('#forge-open').click(), false)")
  await page.clickWhen("[...document.querySelectorAll('button')].find(b => b.textContent.includes('用已有的世界书'))")
  await page.until("document.querySelector('.forge-attach-row select')")
  const pick = name => page.evaluate(`(() => { const select = document.querySelector('.forge-attach-row select'); select.value = [...select.options].find(o => o.textContent.startsWith(${JSON.stringify(name)})).value; select.dispatchEvent(new Event('change')); return true })()`)
  const said = "document.querySelector('.forge-attach-row .hint').textContent"
  await pick('长书')
  await page.until(`${said}.includes('多调用 3 次模型')`)
  if (process.env.SCREENSHOTS) {
    await page.evaluate("document.querySelector('.forge-attach-row').scrollIntoView({ block: 'center', behavior: 'instant' }); true")
    await page.until("Math.abs(document.querySelector('.forge-attach-row').getBoundingClientRect().top - 370) < 200")
    await writeFile(path.join(process.env.SCREENSHOTS, 'book-reading.png'), await page.screenshot())
  }
  await page.evaluate("(() => { const how = document.querySelectorAll('.forge-attach-row select')[1]; how.value = 'full'; how.dispatchEvent(new Event('change')); return true })()")
  await page.until(`${said}.includes('请选智能阅读')`)
  await pick('短书')
  await page.until(`${said}.includes('放得下')`)
})
