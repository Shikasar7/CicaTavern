import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exportCard } from '../server/cards.mjs'
import { scanPlugin } from '../server/plugins.mjs'
import { upgradeDiff } from '../web/shared/abilities.js'
import { exportPreset } from '../server/presets.mjs'
import { scanCard, scanPromptCode, unionScripts } from '../server/workshop/scan.mjs'

const card = data => ({ spec: 'chara_card_v3', data: { name: 'Card', ...data } })
const preset = content => ({ prompts: [{ identifier: 'main', content }] })
const book = content => ({ entries: { 7: { content } } })
const scripted = content => card({ extensions: { tavern_helper: { scripts: [{ name: 'Helper', content }] } } })

test('W3: each script-like marker is advisory in presets, world books and card descriptions', () => {
  for (const text of ['<SCRIPT>', '<img onerror = "">', 'javascript:']) {
    assert.deepEqual(scanPromptCode('preset', preset(text)), { count: 1, where: ['prompts #1'] })
    assert.deepEqual(scanPromptCode('worldbook', book(text)), { count: 1, where: ['entries #1'] })
    assert.deepEqual(scanPromptCode('card', card({ description: text })), { count: 1, where: ['description'] })
    assert.equal(scanCard(card({ description: text })), null)
  }
  const clean = '<p data-onerror="text">a description of JavaScript</p>'
  assert.equal(scanPromptCode('preset', preset(clean)), null)
  assert.equal(scanPromptCode('worldbook', book(clean)), null)
  assert.equal(scanPromptCode('card', card({ description: clean })), null)
})

test('W3 X9: decodes entities, fullwidth ASCII and scheme whitespace', () => {
  for (const text of [
    '&lt;script&gt;', '&ltscript&gt', 'javas&#99;ript:', 'javas&#99ript&colon',
    '&#x3C;img onerror=', '＜script＞', '＜img　onerror＝&quot;&quot;',
    'java\tscript:', 'java\r\nscript:', 'java&Tab;script&NewLine;&colon;',
  ]) {
    assert.deepEqual(scanPromptCode('worldbook', book(text)), { count: 1, where: ['entries #1'] }, text)
  }
})

test('W3 X9: flags data URLs and iframe srcdoc on the relevant tags', () => {
  for (const text of [
    '<iframe src="data:text/html,...">', '<iframe srcdoc=...>', '<iframe srcdoc>',
    '<IFRAME title="a > b" SRC = &quot;da&Tab;ta&colon;text/html,...&quot;>',
    '<object data=DATA:text/html,...>', "<embed src='data:text/html,...'>",
  ]) {
    assert.deepEqual(scanPromptCode('preset', preset(text)), { count: 1, where: ['prompts #1'] }, text)
  }
})

test('W3 X9: leaves ordinary prose and unrelated attributes unflagged', () => {
  for (const text of [
    'online = yes; only = this; A &amp; B。中文（标点）：正常！',
    '<p data-onerror="text">a description of JavaScript</p>',
    '<iframe title="srcdoc=..." data-src="data:text/html,..." src="https://example.invalid/">',
    '<iframe src="https://example.invalid/data:text/html">',
    '<object title="data:text/html,..."><embed title="data:text/html,...">',
    '<iframe></iframe> srcdoc=... <img src="data:image/png,...">',
  ]) {
    assert.equal(scanPromptCode('worldbook', book(text)), null, text)
  }
})

test('W3: all named card fields and embedded book entries have distinct locations', () => {
  const fields = ['description', 'personality', 'scenario', 'first_mes', 'mes_example', 'system_prompt', 'post_history_instructions', 'creator_notes']
  const input = card({
    ...Object.fromEntries(fields.map(field => [field, 'onerror='])),
    alternate_greetings: ['clean', '<script>'],
    character_book: { entries: [{ content: 'javascript:' }, { content: 'clean' }] },
  })
  assert.deepEqual(scanPromptCode('card', input), {
    count: fields.length + 2,
    where: [...fields, 'alternate_greetings #2', 'character_book.entries #1'],
  })
})

test('W3: own exports and wrapped books scan text, not unrelated metadata', () => {
  const own = exportCard({ name: 'Card', systemPrompt: 'javascript:', firstMes: 'clean', book: { entries: [{ content: 'onclick=' }] } })
  assert.deepEqual(scanPromptCode('card', own), { count: 2, where: ['system_prompt', 'character_book.entries #1'] })
  const ownPreset = exportPreset({ name: '<script>', prompts: [{ id: 'main', content: 'onclick=' }, { id: 'other', content: 'clean' }] })
  assert.deepEqual(scanPromptCode('preset', ownPreset), { count: 1, where: ['prompts #1'] })
  assert.deepEqual(scanPromptCode('worldbook', { kind: 'worldbook', raw: book('<script>') }), { count: 1, where: ['entries #1'] })
  assert.equal(scanPromptCode('card', card({ extensions: { unused: '<script>' } })), null)
})

test('W3 X9: scans depth prompts and group-only greetings in both card shapes', () => {
  const expected = { count: 2, where: ['depth_prompt', 'group_only_greetings #2'] }
  assert.deepEqual(scanPromptCode('card', card({
    extensions: { depth_prompt: { prompt: '&lt;script&gt;' } },
    group_only_greetings: ['clean', 'javascript:'],
  })), expected)
  assert.deepEqual(scanPromptCode('card', exportCard({
    name: 'Card', depthPrompt: '&lt;script&gt;', groupOnlyGreetings: ['clean', 'javascript:'],
  })), expected)
  assert.deepEqual(scanPromptCode('card', exportCard({
    name: 'Card', group_only_greetings: [null, '<script>'],
  })), { count: 1, where: ['group_only_greetings #2'] })
})

test('W3 X9: scans style content and legacy text, not other fields', () => {
  assert.deepEqual(scanPromptCode('style', { content: '&lt;script&gt;' }), { count: 1, where: ['content'] })
  assert.deepEqual(scanPromptCode('style', { kind: 'style', raw: { text: '<iframe srcdoc>' } }), { count: 1, where: ['content'] })
  assert.equal(scanPromptCode('style', { name: '<script>', content: '', text: '<script>' }), null)
})

test('W2: preset changes are a card-only ability and count as more on updates', () => {
  const before = scanCard(scripted('getPreset("in_use")'))
  assert.ok(before)
  assert.ok(!before.uses.includes('preset'))
  for (const api of ['replacePreset', 'setPreset', 'updatePresetWith', 'createOrReplacePreset', 'createPreset', 'renamePreset', 'deletePreset', 'loadPreset']) {
    const content = `TavernHelper.${api}("in_use")`
    const after = scanCard(scripted(content))
    assert.ok(after.uses.includes('preset'), api)
    assert.ok(!scanPlugin({ scripts: [{ name: 'Helper', content }], pages: {} }).uses.includes('preset'), api)
    const more = upgradeDiff(before, unionScripts(before, after))
    assert.deepEqual(more.uses.added, ['preset'], api)
    assert.ok(more.more, api)
  }
  assert.equal(scanCard(card({ description: 'replacePreset("in_use")' })), null)
})
