// 预设条目的用途 (plans/57 第一节): a preset's entries given to the app's own tasks: `uses.compact` (how the story archive
// is written), `uses.memory` (what the 记忆簿 keeps), `uses.replace` (they take the place of the app's own words of what
// to write). At most 10 each, of the preset's own entries; gone with an entry; kept through an export and an import; read
// by scripts; never sent with a turn.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanPresetUses, editPreset, exportPreset, importOwnPreset, normalizePreset, presetDetail, renderPresetPrefix, renderPresetTailParts, turnPreset, USES_MAX } from '../server/presets.mjs'
import { applyThPreset, thPreset } from '../server/preset-scripts.mjs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const CARD = { name: '小雨', description: '一个爱下雨天的姑娘。', personality: '', scenario: '', mesExample: '', systemPrompt: '', postHistoryInstructions: '', book: null, depthPrompt: '' }
const PERSONA = { name: '旅人', description: '' }
const NAMES = { char: '小雨', user: '旅人' }
const PRESET = () => normalizePreset({
  prompts: [
    { identifier: 'main', role: 'system', content: '你是{{char}}的叙述者。' },
    { identifier: 'summary', name: '大总结', role: 'system', content: '存档要按章节写，每章一个标题。' },
    { identifier: 'chatHistory', marker: true },
    { identifier: 'memo', name: '记忆要求', role: 'system', content: '只记人物和约定。' },
    { identifier: 'rule', role: 'system', content: '正文后写选项。' },
  ],
}, '测试')

test('cleaned: known entries of its own, at most 10 each, replace only with entries; none at all is no uses', () => {
  const preset = PRESET()
  const ids = preset.prompts.map(p => p.id)
  assert.equal(USES_MAX, 10)
  assert.deepEqual(cleanPresetUses({ compact: ['summary', 'summary', 'nope', 'chatHistory'], memory: ['memo'], replace: { compact: true, memory: 'yes' } }, preset.prompts), { compact: ['summary'], memory: ['memo'], replace: { compact: true } })
  assert.equal(cleanPresetUses({ compact: [], replace: { compact: true } }, preset.prompts), undefined)
  assert.equal(cleanPresetUses(null, preset.prompts), undefined)
  const many = Array.from({ length: 12 }, (_, i) => ({ id: `e${i}`, content: 'x' }))
  assert.equal(cleanPresetUses({ compact: many.map(p => p.id) }, many).compact.length, 10)
  assert.ok(ids.includes('summary'))
})

test('set in the preset window, gone with its entry; shown in the detail; kept through an export', () => {
  const preset = PRESET()
  editPreset(preset, { uses: { compact: ['summary'], memory: ['memo'], replace: { memory: true } } })
  assert.deepEqual(preset.uses, { compact: ['summary'], memory: ['memo'], replace: { memory: true } })
  assert.deepEqual(presetDetail(preset).uses, preset.uses)
  // Exported and read in again: the same.
  const again = importOwnPreset(JSON.parse(JSON.stringify(exportPreset(preset))))
  assert.deepEqual(again.uses, preset.uses)
  // A file that says what is not there: cleaned on the way in.
  const file = JSON.parse(JSON.stringify(exportPreset(preset)))
  file.preset.uses = { compact: ['ghost'], memory: 'x' }
  assert.equal(importOwnPreset(file).uses, undefined)
  // The entry removed: gone from its use; the last one gone, no uses left.
  editPreset(preset, { remove: ['memo'] })
  assert.deepEqual(preset.uses, { compact: ['summary'], memory: [], replace: {} })
  editPreset(preset, { remove: ['summary'] })
  assert.equal(preset.uses, undefined)
  assert.deepEqual(presetDetail(preset).uses, { compact: [], memory: [], replace: {} })
  // Taken off in the window.
  editPreset(preset, { uses: { compact: ['rule'] } })
  editPreset(preset, { uses: null })
  assert.equal(preset.uses, undefined)
})

test('a script reads them (getPreset); what it puts back leaves them as they were', () => {
  const preset = PRESET()
  editPreset(preset, { uses: { compact: ['summary', 'rule'] } })
  const th = thPreset(preset)
  assert.deepEqual(th.uses, { compact: ['summary', 'rule'], memory: [], replace: {} })
  th.uses.compact = []
  assert.deepEqual(preset.uses.compact, ['summary', 'rule'], 'a copy')
  // An entry a script leaves out stays (switched off when moved to prompts_unused): its use stays with it.
  applyThPreset(preset, { ...thPreset(preset), prompts: thPreset(preset).prompts.filter(p => p.identifier !== 'rule') })
  assert.deepEqual(preset.uses.compact, ['summary', 'rule'])
})

test('never sent with a turn: not in the prefix, not after the history; on in its own switch all the same', () => {
  const preset = PRESET()
  const before = renderPresetPrefix(preset, { card: CARD, persona: PERSONA, names: NAMES }).text
  assert.match(before, /存档要按章节写/)
  editPreset(preset, { uses: { compact: ['summary'], memory: ['memo'] } })
  const prefix = renderPresetPrefix(preset, { card: CARD, persona: PERSONA, names: NAMES })
  assert.doesNotMatch(prefix.text, /存档要按章节写/)
  const tail = renderPresetTailParts(preset, { card: CARD, persona: PERSONA, names: NAMES, vars: prefix.vars, input: '你好' })
  assert.doesNotMatch(tail.text, /只记人物和约定/)
  assert.match(tail.text, /正文后写选项/)
  assert.equal(preset.prompts.find(p => p.id === 'summary').enabled, true, 'its switch is its own')
  assert.equal(turnPreset(preset).prompts.find(p => p.id === 'summary').enabled, false)
  const plain = PRESET()
  assert.equal(turnPreset(plain), plain, 'no uses: the same preset')
})

test('a preset file made for this app (SillyTavern\'s shape) may carry uses by its identifiers; SillyTavern\'s own carry none', () => {
  const made = normalizePreset({ prompts: [{ identifier: 'main', content: '主' }, { identifier: 'sum', content: '存档按章写' }], uses: { compact: ['sum', 'nope'], replace: { compact: true } } }, '工坊的')
  assert.deepEqual(made.uses, { compact: ['sum'], memory: [], replace: { compact: true } })
  assert.equal(PRESET().uses, undefined)
})

test('「设成压缩要求」: its switch and its use in one edit; a use already full is refused whole, the entry left off', () => {
  const preset = PRESET()
  const extra = Array.from({ length: 10 }, (_, i) => ({ identifier: `s${i}`, role: 'system', content: `第${i}条` }))
  const full = normalizePreset({ prompts: [...preset.prompts.map(p => ({ ...p, identifier: p.id })), ...extra, { identifier: 'late', name: '总结补充', role: 'system', content: '再补一句。', enabled: false }] }, '满的')
  editPreset(full, { uses: { compact: extra.map(p => p.identifier) } })
  const late = () => full.prompts.find(p => p.id === 'late')
  assert.equal(late().enabled, false)
  assert.throws(() => editPreset(full, { prompts: [{ id: 'late', enabled: true }], uses: { ...full.uses, compact: [...full.uses.compact, 'late'] } }), error => error.status === 400)
  assert.equal(late().enabled, false, 'not switched on to go to every turn')
  assert.equal(full.uses.compact.length, 10)
  // With room: both at once.
  editPreset(full, { uses: { compact: full.uses.compact.slice(1) } })
  editPreset(full, { prompts: [{ id: 'late', enabled: true }], uses: { ...full.uses, compact: [...full.uses.compact, 'late'] } })
  assert.equal(late().enabled, true)
  assert.ok(full.uses.compact.includes('late'))
})

test('the preset window (web/presets.js, which needs a whole page to load): what the server kept, the prefix marked, the counts without them', async () => {
  const { readFileSync } = await import('node:fs')
  const source = readFileSync(new URL('../web/presets.js', import.meta.url), 'utf8')
  // The last entry of a use given back: the server drops its 替换, and the window takes the uses as the server kept them.
  const preset = PRESET()
  editPreset(preset, { uses: { compact: ['summary'], replace: { compact: true } } })
  editPreset(preset, { uses: { compact: [], replace: { compact: true } } })
  assert.equal(presetDetail(preset).uses.replace.compact, undefined)
  assert.match(source, /const detail = await save\(\{ uses \}, false\)\s+state\.detail\.uses = detail\.uses \?\? uses\s+if \(prefixChanged\) markStale\(\)/)
  assert.match(source, /state\.detail\.uses = saved\.uses \?\? next/)
  // An entry of the prefix given a use (or given back) asks for 应用到当前对话.
  assert.match(source, /await saveUses\(uses, moved && p\.enabled && p\.placement !== 'turn'\)/)
  // 前缀约 N 字，每轮约 M 字 leaves out the entries with a use.
  assert.match(source, /function sumChars[\s\S]{0,400}p\.enabled && !useOf\(detail, p\.id\)/)
  // Past 8000 characters: the 记忆要求 are cut when the 记忆簿 is written, not when compacting.
  assert.match(source, /kind === 'memory' \? t`\$\{USE_NAMES\(\)\[kind\]\}合计 \$\{chars\.toLocaleString\(\)\} 字，超过 \$\{USES_CHARS\} 字的部分整理记忆时会截掉`/)
})

test('the preset window in a browser: a use on an entry of the prefix offers 应用到当前对话 and leaves the counts; 替换 goes with the last entry; the menu stays small', { skip: !browserPath() && 'no Chrome or Edge here', timeout: 180000 }, async t => {
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-preset-uses-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  let page
  t.after(async () => {
    await page?.close()
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => (await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })).json()
  const file = value => Buffer.from(JSON.stringify(value)).toString('base64')
  const preset = await call('/api/presets/import', { method: 'POST', body: { filename: '雨夜.json', data: file({ prompts: [
    { identifier: 'main', name: '主要', role: 'system', content: '甲'.repeat(200) },
    { identifier: 'summary', name: '叙述要求', role: 'system', content: '乙'.repeat(300) },
    { identifier: 'chatHistory', marker: true },
  ] }) } })
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1, presetId: preset.id } })
  const card = await call('/api/cards/import', { method: 'POST', body: { filename: 'c.json', data: file({ spec: 'chara_card_v2', data: { name: '小雨', first_mes: '雨夜。', extensions: {} } }) } })
  await call('/api/chats', { method: 'POST', body: { cardId: card.id } })
  page = await openPage(`${root}/?mute`)
  await page.clickWhen("document.querySelector('#chat-list li .item-title')")
  await page.until("document.querySelector('#transcript .msg')")
  await page.click('#open-presets')
  const row = id => `document.querySelector('#prompt-list .prow[data-id="${id}"]')`
  await page.until(`${row('summary')}?.querySelector('.prow-use')`)
  const pick = (id, value) => page.evaluate(`(() => { const s = ${row(id)}.querySelector('.prow-use'); s.value = ${JSON.stringify(value)}; s.dispatchEvent(new Event('change')) })()`)
  const meta = "document.querySelector('#preset-main .preset-meta').textContent"
  assert.match(await page.evaluate(meta), /前缀约 500 字/)
  // Small beside the row's tags, the name not pushed out.
  const sizes = await page.evaluate(`(() => { const r = ${row('summary')}; const s = getComputedStyle(r.querySelector('.prow-use')); return [s.fontSize, r.querySelector('.prow-line').getBoundingClientRect().height, r.querySelector('.prow-name').getBoundingClientRect().width] })()`)
  assert.equal(sizes[0], '11px')
  assert.ok(sizes[1] < 44, `row ${sizes[1]}px high`)
  assert.ok(sizes[2] > 80, `name ${sizes[2]}px wide`)
  await pick('summary', 'compact')
  await page.until(`${row('summary')}?.querySelector('.badge.use')`)
  assert.match(await page.evaluate(meta), /前缀约 200 字/, 'not counted where it no longer goes')
  await page.until("document.querySelector('.preset-apply')")
  // 替换 on, the last entry given back, then a use again: it starts as 追加, as the server kept it.
  await page.evaluate("document.querySelector('.preset-uses input[type=checkbox]').click()")
  await page.until(`${row('summary')}?.querySelector('.badge.use')?.textContent.includes('替换')`)
  await pick('summary', '')
  await page.until(`!${row('summary')}?.querySelector('.badge.use')`)
  await pick('summary', 'compact')
  await page.until(`${row('summary')}?.querySelector('.badge.use')`)
  assert.match(await page.evaluate(`${row('summary')}.querySelector('.badge.use').textContent`), /追加/)
  assert.equal(await page.evaluate("document.querySelector('.preset-uses input[type=checkbox]').checked"), false)
})
