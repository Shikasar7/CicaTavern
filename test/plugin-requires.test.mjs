// 插件文件的最低应用版本 (plans/55 第二节): `requires: { app }` kept wherever the file goes (cleaned, kept, exported,
// published, replaced, put back by 撤销, synced); a file asking for a newer app refused here; the workshop's source the
// newest of what the item, the file and its abilities need; the check's warning for a new ability with no requires.app.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createStore } from '../server/store.mjs'
import { cleanPluginFile, createPlugins, newestVersion, pluginNeedsApp, PLUGIN_FORMAT, requiresOf } from '../server/plugins.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { newKeyPair } from '../server/workshop/format.mjs'
import { appFeatures, checkRequires } from '../server/workshop/format.mjs'
import { buildSource, surveyPlugin } from '../scripts/workshop-source.mjs'
import { ABILITY_TABLE } from '../web/shared/abilities.js'
import { EXTEND_SINCE } from '../web/shared/plugin-api.js'

const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const plain = "eventOn(tavern_events.MESSAGE_RECEIVED, () => { toastr.info('晴') })"
const hooks = 'CicaTavern.transport.register({ beforeRequest(request) { return request } })'
const pluginFile = (more = {}, scripts = [script('报天气', plain)]) => ({ format: PLUGIN_FORMAT, version: 1, name: '天气', about: '报天气', scripts, ...more })
test('memory bridge: both version and capability required; an old host retains the installed plugin on both install paths', async t => {
  const modern = pluginFile({ requires: { app: '3.2.2' } }, [script('手记', 'CicaTavern.memory.turns(); ' + hooks)])
  const old = pluginFile({}, [script('手记', 'CicaTavern.memory.list()')])
  const { plugins: first } = await plugins(t, '3.2.1')
  const { id } = await first.importJson(old, '')
  await first.setOn(id, true)
  const original = await first.exportOf(id)
  await assert.rejects(first.importJson(modern, '', { replace: id }), { needsApp: '3.2.2' })
  assert.throws(() => first.put(modern, { from: 'workshop', replace: id }), { needsApp: '3.2.2' })
  assert.deepEqual(await first.exportOf(id), original)
  assert.equal((await first.get(id)).on, true)
  const { plugins: fresh } = await plugins(t, '3.2.2')
  const before = await fresh.importJson(old, '')
  await fresh.setOn(before.id, true)
  const upgraded = await fresh.importJson(modern, '', { replace: before.id })
  assert.equal(upgraded.on, true)
  assert.deepEqual(upgraded.added, ['messages', 'transport'])
  await fresh.undo(before.id, upgraded.backup)
  assert.deepEqual((await fresh.exportOf(before.id)).scripts, original.scripts)
  const bytes = Buffer.from(JSON.stringify({ ...modern, requires: { app:'3.2.0' } }))
  const report = await checkItemFile({ type:'plugin', name:'plugin.json', data:bytes })
  assert.ok(report.findings.some(item=>item.code === 'plugin-requires'))
  const { app, features } = surveyPlugin(bytes)
  assert.equal(features.pluginMemoryV1,'required')
  assert.equal(app, '3.2.2')
  const item = { type: 'plugin', file: { name:'plugin.json', size:bytes.length }, requires: { app, features } }
  const { pluginMemoryV1, ...missing } = appFeatures()
  assert.equal(pluginMemoryV1, true)
  const blocked = (version, features) => checkRequires(item, {version, features, official:true}).blocks
  assert.ok(blocked('3.2.1', appFeatures()).some(row=>row.code === 'app'))
  assert.ok(blocked('3.2.2', missing).some(row=>row.code === 'unknown-feature'))
  assert.deepEqual(blocked('3.2.2', appFeatures()), [])
})

test('CicaTavern.commands needs the app that has it; SillyTavern\'s own way of registering does not', () => {
  const needs = code => pluginNeedsApp(cleanPluginFile(pluginFile({}, [script('令', code)])))
  assert.deepEqual(needs("CicaTavern.commands.register({ name: 'x', run() {} })"), { app: EXTEND_SINCE, file: '', abilities: { version: EXTEND_SINCE, codes: ['commands'] } })
  assert.equal(needs("SillyTavern.registerSlashCommand('x', () => '')").app, '')
  assert.equal(needs("SillyTavern.SlashCommandParser.addCommandObject(SillyTavern.SlashCommand.fromProps({ name: 'x', callback() {} })); console.log(CicaTavern.apiVersion)").app, '')
  assert.equal(needs("CicaTavern.plugins.list(); CicaTavern.commands.list()").app, newestVersion(['4.0.0', EXTEND_SINCE]))
})

const TRANSPORT_SINCE = ABILITY_TABLE.find(row => row.code === 'transport').since

async function plugins(t, appVersion = '3.2.0') {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-requires-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const store = createStore(root)
  return { store, plugins: createPlugins(store, { appVersion }) }
}

test('requires.app read as the workshop writes it: a version, or passed over with why', () => {
  assert.deepEqual(requiresOf({}), { requires: null, problems: [] })
  assert.deepEqual(requiresOf({ requires: { app: '3.2.0' } }), { requires: { app: '3.2.0' }, problems: [] })
  assert.deepEqual(requiresOf({ requires: { app: '3.2.0-beta.1' } }).requires, { app: '3.2.0-beta.1' })
  assert.equal(requiresOf({ requires: { app: 'latest' } }).requires, null)
  assert.equal(requiresOf({ requires: { app: 'latest' } }).problems.length, 1)
  assert.equal(requiresOf({ requires: '3.2.0' }).problems.length, 1)
  assert.deepEqual(requiresOf({ requires: { items: [] } }), { requires: null, problems: [] })
  assert.deepEqual(cleanPluginFile(pluginFile({ requires: { app: '3.2.0' } })).requires, { app: '3.2.0' })
  assert.equal(cleanPluginFile(pluginFile({ requires: { app: 'x' } })).requires, undefined)
  assert.equal(newestVersion(['', '3.1.0', 'nope', '3.10.0', '3.2.0']), '3.10.0')
  assert.equal(newestVersion(['', 'x']), '')
})

test('kept with the plugin: its record, export, the file published, a replacement, 撤销, and sync', async t => {
  const { plugins: one } = await plugins(t)
  const saved = await one.importJson(pluginFile({ requires: { app: '3.1.0' } }), '', { fileName: 'weather.json' })
  assert.deepEqual(saved.requires, { app: '3.1.0' })
  assert.deepEqual((await one.get(saved.id)).requires, { app: '3.1.0' })
  assert.deepEqual((await one.exportOf(saved.id)).requires, { app: '3.1.0' })
  assert.deepEqual((await one.fileOf(saved.id)).requires, { app: '3.1.0' })
  // 从文件更新: the new file's own; 撤销 puts the old one's back.
  const replaced = await one.importJson(pluginFile({ requires: { app: '3.2.0' } }), '', { replace: saved.id, fileName: 'weather.json' })
  assert.deepEqual((await one.get(saved.id)).requires, { app: '3.2.0' })
  await one.undo(saved.id, replaced.backup)
  assert.deepEqual((await one.get(saved.id)).requires, { app: '3.1.0' })
  // A file without it: none.
  const bare = await one.importJson(pluginFile({ name: '闹钟' }), '')
  assert.equal((await one.get(bare.id)).requires, undefined)
  assert.equal((await one.exportOf(bare.id)).requires, undefined)
  // 多端同步: on to another device and back in.
  const doc = await one.portable()
  assert.deepEqual(doc.plugins.find(p => p.id === saved.id).requires, { app: '3.1.0' })
  const { plugins: other } = await plugins(t)
  await other.takePortable(doc)
  assert.deepEqual((await other.get(saved.id)).requires, { app: '3.1.0' })
  assert.deepEqual((await other.exportOf(saved.id)).requires, { app: '3.1.0' })
})

test('kept when the app reads its data folder again', async t => {
  const { store, plugins: one } = await plugins(t)
  const saved = await one.importJson(pluginFile({ requires: { app: '3.1.0' } }), '')
  // A backup copies global-scripts.json as it is (backup.mjs GLOBAL_SCRIPT_FILES); read back by a new app on it.
  const again = createPlugins(store, { appVersion: '3.2.0' })
  assert.deepEqual((await again.get(saved.id)).requires, { app: '3.1.0' })
})

test('an app older than the file asks for refuses it: installed, checked, or put over an old one', async t => {
  const { plugins: old } = await plugins(t, '3.1.0')
  const newer = pluginFile({ requires: { app: '3.2.0' } })
  await assert.rejects(old.importJson(newer, ''), error => error.status === 400 && /要 CicaTavern 3\.2\.0 以上/.test(error.message) && error.needsApp === '3.2.0')
  await assert.rejects(old.importJson(newer, '', { check: true }), /3\.2\.0 以上/)
  const kept = await old.importJson(pluginFile({ requires: { app: '3.1.0' } }), '')
  await assert.rejects(old.importJson(newer, '', { replace: kept.id }), /3\.2\.0 以上/)
  assert.deepEqual((await old.get(kept.id)).requires, { app: '3.1.0' }, 'the old one stays')
  await assert.rejects(async () => old.put(newer, { from: 'workshop' }), /3\.2\.0 以上/)
  // Its own version or older: taken.
  assert.ok((await old.importJson(pluginFile({ name: '闹钟', requires: { app: '3.1.0' } }), '')).id)
  assert.ok((await old.importJson(pluginFile({ name: '旧的', requires: { app: '2.9.0' } }), '')).id)
})

test('the workshop source: the newest of the item, the file and the abilities; a lower never covers a higher', () => {
  const KEYS = newKeyPair()
  const listed = (bytes, meta = {}) => {
    const files = buildSource({ items: [{ meta: { id: 'someone.weather', type: 'plugin', name: '天气', version: '1.0.0', rating: 'all', fileName: 'someone.weather-1.0.0.json', ...meta }, bytes: Buffer.from(JSON.stringify(bytes)) }], privateKeyPem: KEYS.privateKeyPem, serial: 1 })
    return JSON.parse(files.get(JSON.parse(files.get('source.json')).shards[0].file))[0].requires.app
  }
  assert.equal(listed(pluginFile()), '', 'nothing asked: any app with the workshop')
  assert.equal(listed(pluginFile(), { requires: { app: '3.1.0' } }), '3.1.0')
  assert.equal(listed(pluginFile({ requires: { app: '3.1.5' } }), { requires: { app: '3.1.0' } }), '3.1.5')
  assert.equal(listed(pluginFile({ requires: { app: '3.1.0' } }), { requires: { app: '3.3.0' } }), '3.3.0')
  // Its request hooks need the app that has them, whatever the item and the file say lower.
  assert.equal(listed(pluginFile({ requires: { app: '3.0.0' } }, [script('钩子', hooks)]), { requires: { app: '3.1.0' } }), TRANSPORT_SINCE)
  assert.equal(listed(pluginFile({}, [script('钩子', hooks)]), { requires: { app: '9.0.0' } }), '9.0.0')
})

test('the check: a new ability without requires.app (or with a lower one) is a warning; a bad one says why', async () => {
  const check = async json => (await checkItemFile({ type: 'plugin', name: 'plugin.json', data: Buffer.from(JSON.stringify(json)) })).findings.filter(found => found.code === 'plugin-requires')
  assert.deepEqual(await check(pluginFile()), [])
  const missing = await check(pluginFile({}, [script('钩子', hooks)]))
  assert.equal(missing.length, 1)
  assert.equal(missing[0].level, 'warn')
  assert.match(missing[0].message, new RegExp(`用到了 transport（${TRANSPORT_SINCE.replace(/\./g, '\\.')} 起），建议写 requires\\.app`))
  assert.match((await check(pluginFile({ requires: { app: '3.0.0' } }, [script('钩子', hooks)])))[0].message, /低了/)
  assert.deepEqual(await check(pluginFile({ requires: { app: TRANSPORT_SINCE } }, [script('钩子', hooks)])), [])
  assert.match((await check(pluginFile({ requires: { app: 'soon' } })))[0].message, /requires\.app 要写成/)
  assert.deepEqual(pluginNeedsApp(cleanPluginFile(pluginFile({ requires: { app: '3.1.0' } }, [script('钩子', hooks)]))), { app: TRANSPORT_SINCE, file: '3.1.0', abilities: { version: TRANSPORT_SINCE, codes: ['transport'] } })
})
