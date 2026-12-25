// Plugin-only overlay: from the author's JSON through workshop and installed records.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createStore } from '../server/store.mjs'
import { cleanPluginFile, createPlugins, PLUGIN_FORMAT, PLUGIN_LIMITS, pluginCapacity, pluginNeedsApp, scanPlugin } from '../server/plugins.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { appFeatures, checkRequires, newKeyPair } from '../server/workshop/format.mjs'
import { scanPieces } from '../server/workshop/scan.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const version = '3.2.1'
const html = '<script>CicaTavern.navigation.cards(); CicaTavern.navigation.openChat("b")</script>'
const file = (text = html) => ({
  format: PLUGIN_FORMAT, version: 1, name: '悬浮书签',
  requires: { app: version }, pages: { overlay: { title: '书签', html: text } },
})
const uses = text => scanPlugin(cleanPluginFile(file(text))).uses

test('overlay: plugin-only, read and switch independently detected, no scripts needed', () => {
  assert.deepEqual(uses('<p>书签</p>'), ['overlay'])
  assert.deepEqual(uses(html), ['overlay', 'navigationRead', 'navigationSwitch'])
  for (const method of ['current', 'cards', 'chats', 'recent', 'avatar', 'onChange']) {
    assert.deepEqual(uses(`CicaTavern?.navigation?.${method}()`), ['overlay', 'navigationRead'])
  }
  for (const method of ['openCard', 'openChat']) {
    assert.deepEqual(uses(`CicaTavern["navigation"]["${method}"]()`), ['overlay', 'navigationSwitch'])
  }
  assert.deepEqual(scanPieces([{ where: 'page', name: 'card', code: html + ' CicaTavern.overlay.close()' }], { card: true }).uses, [])
  assert.equal(cleanPluginFile(file(' ')), null)
  const limit = PLUGIN_LIMITS.page
  const full = file('a'.repeat(limit))
  assert.equal(pluginCapacity(full).overlay, limit)
  assert.ok(pluginCapacity(full).extended)
  assert.equal(cleanPluginFile(full).pages.overlay.html.length, limit)
  assert.throws(() => cleanPluginFile(file('a'.repeat(limit + 1))), /pages\.overlay\.html/)
})

test('overlay: host UI and library editing are separate; its other pages and scripts ask for them too, which needs 4.0.0', async () => {
  assert.deepEqual(uses('CicaTavern.ui.theme(); CicaTavern.ui.onThemeChange(fn); CicaTavern.overlay.preferences.get(); CicaTavern.overlay.preferences.set({})'), ['overlay'])
  for (const method of ['toast', 'dialog', 'open']) {
    assert.deepEqual(uses(`CicaTavern?.ui?.${method}()`), ['overlay', 'appUi'])
  }
  for (const method of ['updateCard', 'renameChat']) {
    assert.deepEqual(uses(`CicaTavern['library']['${method}']()`), ['overlay', 'libraryEdit'])
  }
  const all = html + '<script>CicaTavern.ui.dialog(); CicaTavern.library.updateCard()</script>'
  const unsafeElsewhere = file('<p>hello</p>')
  unsafeElsewhere.pages.settings = { html: all }
  unsafeElsewhere.scripts = [{ name: 'overlay', content: all }]
  assert.deepEqual(scanPlugin(cleanPluginFile(unsafeElsewhere)).uses, ['settings', 'overlay', 'navigationRead', 'navigationSwitch', 'libraryEdit'], 'a dialog needs nothing there')
  assert.deepEqual(pluginNeedsApp(cleanPluginFile(unsafeElsewhere)), { app: '4.0.0', file: version, abilities: { version: '4.0.0', codes: ['navigationRead', 'navigationSwitch', 'libraryEdit'] } })
  assert.deepEqual(pluginNeedsApp(cleanPluginFile(file('CicaTavern.events.on("*", fn)'))).abilities, { version: '4.0.0', codes: ['overlay'] })
  assert.equal(pluginNeedsApp(cleanPluginFile(file(all))).app, version)
  const report = await checkItemFile({ type: 'plugin', name: 'plugin.json', data: Buffer.from(JSON.stringify(file(all))) })
  assert.deepEqual(report.scripts.uses, ['overlay', 'navigationRead', 'navigationSwitch', 'appUi', 'libraryEdit'])
  assert.equal(report.requires.app, version)
  assert.deepEqual(report.findings.filter(entry => entry.level === 'error'), [])
})

test('overlay: intact through install, export, update, undo, portable copy and uninstall; older apps refuse it', async t => {
  async function local(appVersion = version) {
    const dir = await mkdtemp(path.join(tmpdir(), 'tavern-overlay-'))
    t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5 }))
    return createPlugins(createStore(dir), { appVersion })
  }
  const old = await local('3.2.0')
  await assert.rejects(old.importJson(file(), ''), { needsApp: version })
  assert.deepEqual(await old.list(), [])
  const plugins = await local()
  const first = file('<button>hello</button>')
  const initial = await plugins.importJson(first, '')
  const { id } = initial
  assert.equal(initial.on, false)
  assert.deepEqual(initial.pages.overlay, { title: '书签' })
  assert.deepEqual((await plugins.exportOf(id)).pages, first.pages)
  await plugins.setOn(id, true)
  const next = await plugins.importJson(file(), '', { replace: id })
  assert.equal(next.on, true, 'an update leaves its switch')
  assert.deepEqual(next.added, uses(html).filter(code => code !== 'overlay'), 'and what is new is marked')
  assert.deepEqual(next.uses, uses(html))
  assert.equal(await plugins.page(id, 'overlay'), html)
  assert.deepEqual((await plugins.fileOf(id)).pages, file().pages)
  const other = await local()
  await other.takePortable(await plugins.portable())
  assert.equal(await other.page(id, 'overlay'), html)
  assert.deepEqual((await other.get(id)).uses, next.uses)
  await plugins.undo(id, next.backup)
  assert.deepEqual((await plugins.exportOf(id)).pages, first.pages)
  await plugins.setOn(id, true)
  const edited = await plugins.importJson(file('CicaTavern.ui.open(); CicaTavern.library.renameChat()'), '', { replace: id })
  assert.deepEqual(edited.uses, ['overlay', 'appUi', 'libraryEdit'])
  assert.equal(edited.on, true)
  assert.deepEqual(edited.added, ['appUi', 'libraryEdit'])
  await plugins.remove(id)
  assert.equal(await plugins.page(id, 'overlay'), '')
})

test('workshop: an overlay cannot be downgraded to an optional feature or omit its minimum app version', async () => {
  const plugin = file(html + ' '.repeat(500_001))
  delete plugin.requires
  const bytes = Buffer.from(JSON.stringify(plugin))
  const report = await checkItemFile({ type: 'plugin', name: 'plugin.json', data: bytes })
  assert.ok(report.findings.some(item => item.code === 'plugin-requires'))
  assert.deepEqual(report.scripts.uses, uses(html))
  const meta = {
    id: 'someone.bookmarks', type: 'plugin', name: plugin.name, version: '1.0.0', rating: 'all',
    requires: { app: '3.1.0', features: { pluginCapacityV2: 'optional', pluginOverlayV1: 'optional' } },
    scripts: { read: true },
  }
  const files = buildSource({ items: [{ meta, bytes }], privateKeyPem: newKeyPair().privateKeyPem })
  const [listed] = JSON.parse(files.get(JSON.parse(files.get('source.json')).shards[0].file))
  assert.equal(listed.requires.app, version)
  assert.equal(listed.requires.features.pluginOverlayV1, 'required')
  assert.equal(listed.requires.features.pluginCapacityV2, 'required')
  assert.deepEqual(listed.scripts.uses, uses(html))
  const { pluginOverlayV1, ...old } = appFeatures()
  assert.deepEqual(checkRequires(listed, { version: '3.2.0', features: appFeatures() }).blocks,
    [{ code: 'app', need: version, have: '3.2.0' }])
  assert.equal(pluginOverlayV1, true)
  assert.ok(checkRequires(listed, { version, features: old }).blocks.some(block => block.code === 'unknown-feature'))
  assert.deepEqual(checkRequires(listed, { version, features: appFeatures(), official: true }).blocks, [])
})
