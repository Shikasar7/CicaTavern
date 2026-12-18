// 共用检查 (server/workshop/checks.mjs, plans/35 第二节): one set of checks on a work's file for the app before a 投稿,
// the owner's review script and the 创作者工具包. A batch of good and bad files, one of each kind: the good pass with no
// error, each bad one gives its code, every code is in the table. (The app and the review saying the same of each:
// test/workshop-review-checks.test.mjs, kept with the review script out of the public tree.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CHECK_CODES, checkItemFile } from '../server/workshop/checks.mjs'
import { SAMPLES, json, rule } from './fixtures/workshop-samples.mjs'

test('the good files: no error; each bad one: its code; every code and level as in the table', async () => {
  for (const sample of SAMPLES.good) {
    const { findings } = await checkItemFile(sample)
    assert.deepEqual(findings.filter(found => found.level === 'error'), [], `${sample.type} should pass`)
    for (const found of findings) assert.equal(found.level, CHECK_CODES[found.code]?.level, found.code)
  }
  for (const sample of SAMPLES.bad) {
    const { findings } = await checkItemFile(sample)
    assert.ok(findings.some(found => found.code === sample.code && found.level === 'error'), `${sample.code}: ${JSON.stringify(findings.map(found => found.code))}`)
    for (const found of findings) {
      assert.equal(found.level, CHECK_CODES[found.code]?.level, found.code)
      assert.ok(found.message && found.fix, found.code)
    }
  }
  assert.equal((await checkItemFile({ type: 'thing', data: Buffer.from('') })).findings[0].code, 'type-unknown')
})

test('the smaller checks: a never-used entry, a slow pattern, nowhere to apply, an empty preset, the reasons for code', async () => {
  const codes = async sample => (await checkItemFile(sample)).findings.map(found => found.code)
  assert.ok((await codes({ type: 'worldbook', name: 'b.json', data: json({ entries: { 0: { uid: 0, key: [], content: '没人会读到。', comment: '孤条' } } }) })).includes('worldbook-never'))
  assert.ok((await codes({ type: 'regex', name: 'r.json', data: json([rule('慢', '/(a+)+b/')]) })).includes('regex-slow'))
  assert.ok((await codes({ type: 'regex', name: 'r.json', data: json([rule('哪儿也不', '/x/', { placement: [] })]) })).includes('regex-no-placement'))
  assert.ok((await codes({ type: 'preset', name: 'p.json', data: json({ prompts: [{ identifier: 'main', content: '' }] }) })).includes('preset-empty'))
  const sends = { type: 'plugin', name: 'plugin.json', data: json({ format: 'cicatavern-plugin', version: 1, name: '发消息', scripts: [{ name: '发', content: 'CicaTavern.plugin.post?.("x"); fetch("https://example.invalid/data")' }] }) }
  const missing = (await checkItemFile({ ...sends, item: { scriptsWhy: {} } })).findings.find(found => found.code === 'scripts-why-missing')
  assert.equal(missing?.where, 'scriptsWhy.net')
  assert.equal((await checkItemFile({ ...sends, item: { scriptsWhy: { net: '读数据' } } })).findings.find(found => found.code === 'scripts-why-missing'), undefined)
  assert.equal((await checkItemFile(sends)).findings.find(found => found.code === 'scripts-why-missing'), undefined, 'no 投稿单, no reasons asked')
})

test('a card: what 检查这张卡 finds 可能有问题 is listed too, as a warning; 可以更好 is not', async () => {
  const card = { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '林雪', description: '看守灯塔的人。', first_mes: '雪下了一整夜。', character_book: { entries: [{ keys: [], constant: true, enabled: true, comment: '[InitVar]', content: '好感度: 10' }] }, extensions: { cicatavern: { status_bar: { title: '', fields: [{ path: '好感', label: '好感', show: 'number' }] } } } } }
  const { findings } = await checkItemFile({ type: 'card', name: 'card.json', data: json(card) })
  const listed = findings.filter(found => found.code.startsWith('card-check'))
  assert.ok(listed.some(found => found.code === 'card-check-warn' && found.level === 'warn' && found.where === 'status-path-missing:card'), JSON.stringify(listed))
  assert.ok(!listed.some(found => found.code === 'card-check-error'))
  assert.ok(!listed.some(found => found.where === 'status-none:card' || found.where === 'no-hide-regex:card'))
})
