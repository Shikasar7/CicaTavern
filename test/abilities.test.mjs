// 共享能力表 (plans/55 第一节): web/shared/abilities.js is the one list of what code may do; the scan, the frame's answers,
// the sandbox's refusals, the plugin window, the workshop's pages, the review script and the creator kit all read it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createTag } from '../web/shared/i18n.js'
import {
  ABILITIES, ABILITY_TABLE, ASKED, CHOSEN, GRANT_KINDS, REASONED, abilitiesSince, abilityFor, abilityWords,
  addedBy, compareAppVersions, declaredBy, knownAbilities, pluginNow, switchable, upgradeDiff, wordsOf,
} from '../web/shared/abilities.js'
import * as scan from '../server/workshop/scan.mjs'
import { cleanEntry, decideEntry, switchEntry } from '../web/shared/frame-permissions.js'
import { ABILITY_HEAD, ABILITY_WORDS, abilityRows, specFiles } from '../scripts/creator-kit-spec.mjs'
import { FIELDS } from '../server/workshop/fields.mjs'
import { cleanItem } from '../server/workshop/format.mjs'
import { FRAME_OP_NEEDS, SANDBOX_NEEDS, SLASH_NEEDS } from '../web/shared/th-api.js'

const ZH = createTag(null)
const read = file => readFile(new URL(`../${file}`, import.meta.url), 'utf8')

test('the table: every row has each field, a code once, a version, and at most one of plugin-only and card-only', () => {
  assert.ok(ABILITY_TABLE.length >= 14)
  assert.equal(new Set(ABILITIES).size, ABILITIES.length)
  for (const row of ABILITY_TABLE) {
    assert.match(row.code, /^\w+$/)
    for (const key of ['asked', 'reason', 'pluginOnly', 'cardOnly', 'page', 'server']) assert.equal(typeof row[key], 'boolean', `${row.code}.${key}`)
    assert.match(row.since, /^\d+\.\d+\.\d+$/, row.code)
    assert.ok(!(row.pluginOnly && row.cardOnly), row.code)
    assert.ok(row.page || row.server, `${row.code} runs somewhere`)
    assert.ok(Object.isFrozen(row))
  }
  // What it was before the table: the same codes in the same order.
  assert.deepEqual([...ABILITIES], ['vars', 'messages', 'book', 'preset', 'inject', 'audio', 'buttons', 'send', 'model', 'net', 'prepare', 'transport', 'request', 'system', 'recall', 'background', 'compact', 'remote', 'panel', 'settings', 'page', 'simBoard', 'plugins', 'game', 'history', 'memoryWrite', 'presets', 'personas', 'characters', 'books', 'overlay', 'navigationRead', 'navigationSwitch', 'appUi', 'libraryEdit'])
  assert.deepEqual([...REASONED], ['send', 'model', 'net', 'prepare', 'transport', 'request'])
  // Changing a preset is told, with 撤销, not asked (plans/86).
  assert.ok(ASKED.includes('transport') && !ASKED.includes('preset'))
})

test('every ability is known to the scan, its words, the sandbox, the frames and the kit', async () => {
  // The scan's lists are the table's.
  assert.equal(scan.ABILITIES, ABILITIES)
  assert.equal(scan.REASONED, REASONED)
  // Words for each, page and server alike; and the kit's.
  const words = abilityWords({ t: ZH })
  for (const code of ABILITIES) {
    assert.ok(words[code]?.words && words[code]?.short, `words for ${code}`)
    assert.ok(ABILITY_WORDS[code], `the kit's words for ${code}`)
  }
  assert.deepEqual(Object.keys(words).sort(), [...ABILITIES].sort(), 'no words for what is no ability')
  assert.deepEqual(Object.keys(ABILITY_WORDS).sort(), [...ABILITIES].sort())
  // What the frames and the sandbox check is an ability of the table, and one that runs there.
  for (const need of new Set(Object.values(FRAME_OP_NEEDS))) if (need !== 'card') assert.ok(ABILITIES.includes(need) && ABILITY_TABLE.find(row => row.code === need).page, need)
  for (const need of new Set([...Object.values(SANDBOX_NEEDS), 'audio', 'vars'])) assert.ok(ABILITY_TABLE.find(row => row.code === need)?.server, need)
  for (const need of new Set(Object.values(SLASH_NEEDS))) assert.ok(ABILITIES.includes(need), need)
  // The kit's page lists each, with its version.
  const files = await specFiles()
  for (const row of ABILITY_TABLE) assert.ok(files['api/tavern-helper.md'].includes(`| \`${row.code}\` |`), row.code)
  // The item field the author writes why in names each REASONED one.
  const about = JSON.stringify(FIELDS)
  for (const code of REASONED) assert.ok(about.includes(`${code}（`), code)
})

test('the pages and the server read the table, not a list of their own', async () => {
  for (const file of ['web/plugins.js', 'web/workshop.js', 'web/workshop-publish.js', 'web/app.js', 'server/card-scripts.mjs', 'server/workshop/scan.mjs', 'scripts/creator-kit-spec.mjs']) {
    const text = await read(file)
    assert.doesNotMatch(text, /transport: (?:t|msg)`/, `${file} names an ability's words itself`)
    assert.doesNotMatch(text, /\['send', 'model', 'net'/, `${file} lists abilities itself`)
  }
  const { STATIC } = await import('../server/static-files.mjs')
  assert.deepEqual(STATIC['/shared/abilities.js'], ['shared/abilities.js', 'text/javascript; charset=utf-8'], 'the page can load the table')
})

test('the frame keeps an answer only for what the table names', () => {
  assert.deepEqual([...GRANT_KINDS].sort(), ['generate', 'play', 'preset', 'relay', 'request', 'send'])
  assert.deepEqual(cleanEntry({ send: 'allow', generate: 'deny', preset: 'allow', transport: 'allow', net: 'allow', relay: { 'https://a.example': 'allow' } }), { send: 'allow', generate: 'deny', preset: 'allow', relay: { 'https://a.example': 'allow' } })
  assert.deepEqual(decideEntry({}, 'transport', 'allow'), {})
  assert.deepEqual(decideEntry({}, 'send', 'allow'), { send: 'allow' })
})

test('only a card has a card-only ability, only a plugin a plugin-only one', () => {
  assert.equal(abilityFor('preset', 'card'), true)
  assert.equal(abilityFor('preset', 'plugin'), false)
  assert.deepEqual(['card', 'preset', 'plugin'].map(kind => abilityFor('request', kind)), [true, true, false], 'a preset changes requests too; a plugin has transport')
  assert.deepEqual(scan.scanPieces([{ where: 'script', name: 'p', code: 'eventOn(tavern_events.CHAT_COMPLETION_SETTINGS_READY, f)' }]).uses, ['request'])
  assert.equal(abilityFor('transport', 'plugin'), true)
  assert.equal(abilityFor('transport', 'card'), false)
  assert.equal(abilityFor('panel', 'card'), false)
  assert.equal(abilityFor('vars', 'preset'), true)
  assert.equal(abilityFor('nothing', 'card'), false)
  const panel = [{ where: 'script', name: 'p', code: 'CicaTavern.panel.open(); loadPreset("x")' }]
  assert.deepEqual(scan.scanPieces(panel, { plugin: true }).uses, ['panel', 'presets'])
  assert.deepEqual(scan.scanPieces(panel, { card: true }).uses, ['preset'])
})

test('isolated overlay abilities are plugin page only and do not enter the normal permission store', () => {
  const codes = ['overlay', 'navigationRead', 'navigationSwitch', 'appUi', 'libraryEdit']
  assert.deepEqual(abilitiesSince(['panel', ...codes]), { version: '3.2.1', codes })
  for (const code of codes) {
    const row = ABILITY_TABLE.find(row => row.code === code)
    assert.deepEqual(row, { code, asked: false, reason: false, pluginOnly: true, cardOnly: false, page: true, server: false, since: '3.2.1', grant: null })
    for (const kind of ['card', 'preset', 'plugin']) assert.equal(abilityFor(code, kind), kind === 'plugin')
    assert.deepEqual(decideEntry({}, code, 'allow'), {})
  }
})

test('a plugin\'s switches: each ability has one but the three answered three ways and what nothing can hold back; what is off is kept with its answers', () => {
  assert.deepEqual([...CHOSEN], ['send', 'model', 'transport'])
  assert.deepEqual(ABILITIES.filter(code => abilityFor(code, 'plugin') && !switchable(code)), ['send', 'model', 'transport', 'remote'])
  assert.equal(switchable('preset'), false, 'a card\'s own')
  assert.deepEqual(switchEntry({ send: 'allow' }, 'history', false), { send: 'allow', off: ['history'] })
  assert.deepEqual(switchEntry({ off: ['history', 'net'] }, 'history', false), { off: ['history', 'net'] })
  // All on again is said too: an entry an older app wrote has no list at all.
  assert.deepEqual(switchEntry({ off: ['history'] }, 'history', true), { off: [] })
  // Another answer given later keeps it; an ability a later version brings is kept as it is written.
  assert.deepEqual(decideEntry({ off: ['net', 'aLaterOne'] }, 'send', 'allow'), { send: 'allow', off: ['net', 'aLaterOne'] })
  assert.deepEqual(cleanEntry({ off: ['net', 'net', 1, 'a b', '<x>'] }), { off: ['net'] })
  assert.deepEqual(cleanEntry({ off: 'net' }), {})
})

test('a plugin as it runs: without what is off, its hosts and pages with it; the record itself as it was', () => {
  const record = { id: 'p', uses: ['vars', 'send', 'net', 'panel', 'settings'], hosts: ['a.example'], pages: { panel: { title: '' }, settings: { title: '设置' } } }
  const before = JSON.stringify(record)
  assert.equal(pluginNow(record, undefined), record)
  assert.equal(pluginNow(record, ['history', 'send', 'remote']), record, 'not declared, or answered elsewhere')
  const now = pluginNow(record, ['net', 'panel', 'history'])
  assert.deepEqual(now, { id: 'p', uses: ['vars', 'send', 'settings'], hosts: [], offHosts: ['a.example'], pages: { settings: { title: '设置' } }, off: ['net', 'panel'] })
  assert.deepEqual(declaredBy(now), record.uses)
  assert.deepEqual(pluginNow({ uses: ['vars'] }, ['vars']), { uses: [], off: ['vars'] })
  assert.equal(JSON.stringify(record), before)
})

test('what a new version can do more, in one place', () => {
  const old = { uses: ['vars', 'net'], hosts: ['a.example'] }
  assert.deepEqual(upgradeDiff(old, { uses: ['vars', 'model'], hosts: ['b.example'] }), { uses: { added: ['model'], removed: ['net'] }, hosts: { added: ['b.example'], removed: ['a.example'] }, code: false, more: true })
  assert.equal(upgradeDiff(old, old).more, false)
  assert.equal(upgradeDiff(old, null).more, false)
  // Code where there was none is more, even code the scan finds nothing in.
  assert.deepEqual(addedBy(upgradeDiff(null, { uses: [], hosts: [] })), { uses: [], hosts: [], code: true })
  assert.equal(upgradeDiff(null, { uses: [], hosts: [] }).more, true)
  assert.equal(upgradeDiff(null, null).more, false)
})

test('an ability added to a table is known to what reads it', () => {
  const fake = { code: 'fakeAbility', asked: true, reason: true, pluginOnly: true, cardOnly: false, page: true, server: false, since: '9.9.0', grant: null }
  const table = [...ABILITY_TABLE, fake]
  assert.deepEqual(knownAbilities(['fakeAbility', 'vars', 'nope'], table), ['vars', 'fakeAbility'])
  assert.equal(abilityFor('fakeAbility', 'plugin', table), true)
  assert.equal(abilityFor('fakeAbility', 'card', table), false)
  assert.deepEqual(abilitiesSince(['vars', 'fakeAbility'], table), { version: '9.9.0', codes: ['fakeAbility'] })
  // The kit's table gets a row (named by its code until the kit has words for it).
  const rows = abilityRows(table)
  assert.equal(rows.length, ABILITY_TABLE.length + 1)
  assert.deepEqual(rows.at(-1), ['`fakeAbility`', 'fakeAbility', '只限插件', '页面', '是', '是', '9.9.0'])
  assert.equal(rows[0].length, ABILITY_HEAD.length)
  // Words: its code until it has some.
  assert.deepEqual(wordsOf('fakeAbility', abilityWords({ t: ZH })), { words: 'fakeAbility', short: 'fakeAbility', tag: null })
})

test('the newest version among abilities; versions compared by their numbers', () => {
  assert.equal(compareAppVersions('3.10.0', '3.9.9') > 0, true)
  assert.equal(compareAppVersions('3.2.0', '3.2.0-beta.1'), 0)
  assert.equal(compareAppVersions('3.1.0', '3.2.0') < 0, true)
  assert.equal(abilitiesSince([]), null)
  assert.deepEqual(abilitiesSince(['vars', 'net']), { version: '3.0.0', codes: ['vars', 'net'] })
  assert.equal(abilitiesSince(['vars', 'transport']).version, ABILITY_TABLE.find(row => row.code === 'transport').since)
})

test('an item lists up to 32 abilities and 32 reasons; more are cut, none refused', () => {
  const uses = Array.from({ length: 40 }, (_, i) => `a${i}`)
  const why = Object.fromEntries(uses.map(code => [code, 'because']))
  const item = cleanItem({ id: 'someone.thing', type: 'plugin', rating: 'all', name: 'x', version: '1.0.0', file: { tag: 'v1', name: 'x.json', size: 1, sha256: 'a'.repeat(64) }, scripts: { count: 1, uses, why } })
  assert.equal(item.scripts.uses.length, 32)
  assert.equal(Object.keys(item.scripts.why).length, 32)
})
