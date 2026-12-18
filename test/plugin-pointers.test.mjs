// 插件文件指路 (plans/55 第四节): a plugin file as the app exports it, as it goes to the workshop and as the kit packs it
// starts with $schema and $comment (the kit's address, made anew, passed over on install); the schemas' $id under the same
// address; CicaTavern.help() from the @api lines and the abilities table; 「复制给 AI 的说明」 with nothing of the player's;
// each plugin template with a short AGENTS.md and a $schema.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createStore } from '../server/store.mjs'
import { cleanPluginFile, createPlugins, PLUGIN_FORMAT } from '../server/plugins.mjs'
import { hostsIn } from '../server/workshop/scan.mjs'
import { MAX_FILE } from '../server/workshop/format.mjs'
import { schemas } from '../scripts/creator-kit-spec.mjs'
import { KIT, pluginFileHeader, pluginNoteForAi, SCHEMA_BASE, withPluginHeader } from '../web/shared/kit-links.js'
import { apiLines } from '../web/shared/api-lines.js'
import { createTag } from '../web/shared/i18n.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const t = createTag(null)
const script = (name, content) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data: {} })
const pluginFile = (more = {}) => ({ format: PLUGIN_FORMAT, version: 1, name: '天气', about: '报天气', scripts: [script('报天气', "toastr.info('晴')")], ...more })

test('the header: the schema on GitHub\'s raw files, a line to the kit\'s AGENTS.md and its mirror', () => {
  const header = pluginFileHeader()
  assert.equal(header.$schema, 'https://raw.githubusercontent.com/CicaTavern-Workshop/creator-kit/main/spec/schema/plugin.schema.json')
  assert.ok(header.$comment.includes(`${KIT.raw}/AGENTS.md`) && header.$comment.includes(`${KIT.mirrorRaw}/AGENTS.md`))
  assert.match(header.$comment, /CicaTavern 插件/)
  // First, and made anew: one written by hand before is replaced.
  const file = withPluginHeader({ format: PLUGIN_FORMAT, $schema: 'https://example.com/old.json', $comment: 'old', name: 'x' })
  assert.deepEqual(Object.keys(file).slice(0, 3), ['$schema', '$comment', 'format'])
  assert.equal(file.$schema, header.$schema)
  // Every schema's $id under the same address; the plugin's is the one $schema names, and it says what the two are.
  for (const [kind, schema] of Object.entries(schemas())) assert.equal(schema.$id, `${SCHEMA_BASE}/${kind}.schema.json`)
  assert.equal(schemas().plugin.$id, header.$schema)
  assert.ok(schemas().plugin.properties.$schema && schemas().plugin.properties.$comment)
  assert.ok(existsSync(path.join(ROOT, 'creator-kit', 'spec', 'schema', 'plugin.schema.json')), 'the path is the kit\'s own')
})

test('exported and published with the header; read in without it; the size limit unchanged', async t2 => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-pointers-'))
  t2.after(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const plugins = createPlugins(createStore(root), { appVersion: '3.2.0' })
  // A file carrying one installs as any other: the header is no part of the plugin.
  const saved = await plugins.importJson(pluginFile({ $schema: 'https://example.com/x.json', $comment: 'hand-written' }), '')
  assert.equal(cleanPluginFile(pluginFile({ $schema: 'x' })).$schema, undefined)
  for (const file of [await plugins.exportOf(saved.id), await plugins.fileOf(saved.id)]) {
    assert.deepEqual(Object.keys(file).slice(0, 3), ['$schema', '$comment', 'format'])
    assert.deepEqual({ $schema: file.$schema, $comment: file.$comment }, pluginFileHeader())
  }
  // The header's addresses are no host of the plugin's: they are not in its code.
  assert.deepEqual((await plugins.get(saved.id)).hosts, [])
  assert.ok(hostsIn(JSON.stringify(pluginFileHeader())).length, 'they would be, were they in its code')
  const bytes = Buffer.byteLength(JSON.stringify(pluginFileHeader()))
  assert.ok(bytes < 600 && bytes < MAX_FILE / 10_000, `${bytes} bytes`)
  // Exported, it comes back as itself.
  const again = await plugins.importJson(await plugins.exportOf(saved.id), '', { check: true })
  assert.equal(again.matches[0].id, saved.id)
})

test('every plugin template: a short AGENTS.md naming the kit, a $schema, no address in its code', async () => {
  const dir = path.join(ROOT, 'creator-kit', 'templates')
  const plugins = (await readdir(dir)).filter(name => name.startsWith('plugin-'))
  assert.ok(plugins.length >= 2)
  for (const name of plugins) {
    const agents = await readFile(path.join(dir, name, 'AGENTS.md'), 'utf8')
    assert.ok(agents.includes(KIT.github) && agents.includes(KIT.mirror), `${name}: the kit's addresses`)
    assert.ok(agents.split('\n').length < 20, `${name}: short`)
    const file = JSON.parse(await readFile(path.join(dir, name, 'plugin.json'), 'utf8'))
    assert.equal(file.$schema, pluginFileHeader().$schema, name)
    for (const src of await readdir(path.join(dir, name, 'src'))) assert.doesNotMatch(await readFile(path.join(dir, name, 'src', src), 'utf8'), /https?:\/\//, `${name}/src/${src}`)
  }
})

test('CicaTavern.help(): an @api line for it, and what it hands over read from the lines', async () => {
  const text = await readFile(path.join(ROOT, 'web', 'compat.js'), 'utf8')
  const api = apiLines(text)
  const help = api.find(one => one.name === 'help')
  assert.ok(help && help.who === '都可以' && help.meta.since)
  assert.ok(text.includes("help: () => call('help', {})"), 'the frame asks the page')
  assert.match(text, /const ANSWERED = \[[^\]]*'help'/, 'the page answers it')
  const app = await readFile(path.join(ROOT, 'web', 'app.js'), 'utf8')
  const handler = app.slice(app.indexOf('  async help() {'), app.indexOf('  pluginPanel: ('))
  for (const word of ['apiLines', 'ABILITY_TABLE', 'KIT.github', 'KIT.mirror', 'ui.appVersion']) assert.ok(handler.includes(word), word)
  // `|` in a signature, &#124; on the line.
  assert.deepEqual(apiLines("  // @api x | f(a &#124; b) → c | 卡 | 做事\n  // @api-meta x {\"since\":\"3.2.0\"}").map(({ signature, meta }) => [signature, meta]), [['f(a | b) → c', { since: '3.2.0' }]])
})

test('「复制给 AI 的说明」: the plugin, the app, its abilities, requires.app, the kit; nothing of the player\'s', () => {
  const note = pluginNoteForAi({ t }, { name: '天气', uses: ['net', 'transport'], requires: { app: '3.2.0' }, hosts: ['api.example.com'], id: 'abc', on: true, about: '玩家的秘密' }, '3.2.1', { net: '连接网络' })
  for (const part of ['天气', '3.2.1', 'net（连接网络）', 'transport', '3.2.0', KIT.github, KIT.mirror]) assert.ok(note.includes(part), part)
  for (const part of ['abc', '玩家的秘密']) assert.ok(!note.includes(part), part)
  assert.match(pluginNoteForAi({ t }, { name: 'x' }, '', {}), /没写/)
})
