// 创作者工具包 spec/ 和 api/ (plans/35 第二节「Schema 和接口参考」, 第四节第二期): made from the app's code and kept in
// step with it. What is in creator-kit/ is what the code makes now; the code table is the checks' own; each template
// passes its schema and the checks, and with a required field taken away fails both; the CicaTavern object's members
// and Tavern Helper's functions are all on their pages.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ABILITY_WORDS, apiRow, cicaTavernApi, EJS_DECORATORS, EJS_INTERNAL, EJS_WORDS, ejsGlobals, schemas, specFiles } from '../scripts/creator-kit-spec.mjs'
import { CHECK_CODES, checkItemFile } from '../server/workshop/checks.mjs'
import { FIELDS } from '../server/workshop/fields.mjs'
import { ABILITIES } from '../server/workshop/scan.mjs'
import { compareVersions } from '../server/update/release.mjs'
import { EVENT_FIRES, FRAME_OP_NEEDS, IFRAME_EVENTS, MVU_EVENTS, NOT_FIRED, TAVERN_EVENTS, TH_FUNCTIONS } from '../web/shared/th-api.js'
import { SAMPLES, packOf } from './fixtures/workshop-samples.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const TEMPLATES = path.join(ROOT, 'test', 'fixtures', 'kit-templates')
// Each template: its kind and its one file.
const KIND = { 'card-basic': ['card', 'card.json'], 'plugin-panel': ['plugin', 'plugin.json'], 'mod-basic': ['mod', 'mod.json'], palette: ['palette', 'palette.json'], theme: ['theme', 'theme.json'], look: ['look', 'look.json'], genre: ['genre', 'genre.json'], preset: ['preset', 'preset.json'], regex: ['regex', 'regex.json'], worldbook: ['worldbook', 'worldbook.json'], style: ['style', 'style.json'] }

/** The JSON Schema the kit writes, checked as far as it goes (type, const, enum, pattern, sizes, required, nested). → problems */
function validate(schema, value, at = '$') {
  const out = []
  const kind = Array.isArray(value) ? 'array' : value === null ? 'null' : Number.isInteger(value) ? 'integer' : typeof value
  if (schema.type && !(schema.type === kind || (schema.type === 'number' && kind === 'integer'))) return [`${at}: ${kind} is not ${schema.type}`]
  if (schema.const !== undefined && value !== schema.const) out.push(`${at}: not ${schema.const}`)
  if (schema.enum && !schema.enum.includes(value)) out.push(`${at}: not one of ${schema.enum}`)
  if (schema.pattern && typeof value === 'string' && !new RegExp(schema.pattern).test(value)) out.push(`${at}: not like ${schema.pattern}`)
  if (schema.maxLength !== undefined && typeof value === 'string' && value.length > schema.maxLength) out.push(`${at}: longer than ${schema.maxLength}`)
  if (schema.maxItems !== undefined && Array.isArray(value) && value.length > schema.maxItems) out.push(`${at}: more than ${schema.maxItems}`)
  if (schema.maximum !== undefined && typeof value === 'number' && value > schema.maximum) out.push(`${at}: over ${schema.maximum}`)
  if (kind === 'object') {
    for (const name of schema.required ?? []) if (!(name in value)) out.push(`${at}.${name}: missing`)
    for (const [name, one] of Object.entries(value)) {
      if (schema.properties?.[name]) out.push(...validate(schema.properties[name], one, `${at}.${name}`))
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') out.push(...validate(schema.additionalProperties, one, `${at}.${name}`))
    }
  }
  if (kind === 'array' && schema.items) value.forEach((one, i) => out.push(...validate(schema.items, one, `${at}[${i}]`)))
  return out
}

// A mod is checked as the .cicamod pack makes of its folder (mod.json and files.json).
const errorsOf = async (type, name, value) => (await checkItemFile(type === 'mod' ? { type, name: 'mod.cicamod', data: packOf([['mod.json', Buffer.from(JSON.stringify(value))]]) } : { type, name, data: Buffer.from(JSON.stringify(value)) })).findings.filter(found => found.level === 'error')

test('what is in creator-kit/ is what the code makes now (run node scripts/creator-kit.mjs build after a change)', async () => {
  for (const [name, text] of Object.entries(await specFiles())) {
    const kept = await readFile(path.join(ROOT, 'creator-kit', ...name.split('/')), 'utf8').catch(() => null)
    assert.equal(kept?.replace(/\r\n/g, '\n'), text, `${name} is out of date`)
  }
})

test('the code table in spec/checks.md is the checks\' own; each kind\'s page names only codes that are', async () => {
  const files = await specFiles()
  const listed = [...files['spec/checks.md'].matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map(match => match[1])
  assert.deepEqual(listed, Object.keys(CHECK_CODES))
  for (const kind of Object.keys(FIELDS)) for (const code of [...files[`spec/${kind}.md`].matchAll(/^\| `([a-z0-9-]+)` \|/gm)].map(match => match[1])) assert.ok(CHECK_CODES[code], `${kind}: ${code}`)
  // Each kind's page says the oldest version it is for (its own, from the field table), not the version that built it.
  for (const [kind, spec] of Object.entries(FIELDS)) {
    assert.match(spec.since ?? '', /^\d+\.\d+\.\d+$/, kind)
    assert.ok(files[`spec/${kind}.md`].includes(`适用：CicaTavern ${spec.since} 起。`), kind)
  }
  // Every code a sample brings out is in the table (the --json the tool prints and the spec agree).
  for (const sample of [...SAMPLES.good, ...SAMPLES.bad]) for (const found of (await checkItemFile(sample)).findings) assert.ok(listed.includes(found.code), found.code)
})

test('every template passes its schema and the checks; a required field taken away fails both', async () => {
  const all = schemas()
  assert.deepEqual((await readdir(TEMPLATES)).sort(), Object.keys(KIND).sort())
  for (const [dir, [kind, file]] of Object.entries(KIND)) {
    const value = JSON.parse(await readFile(path.join(TEMPLATES, dir, file), 'utf8'))
    const schema = all[kind]
    assert.deepEqual(validate(schema, value), [], `${dir} against its schema`)
    assert.deepEqual(await errorsOf(kind, file, value), [], `${dir} against the checks`)
    // The required fields where the file starts (a card's under data; a 正则集's in its first rule).
    const [holder, required, at] = kind === 'card' ? [value.data, schema.properties.data.required, 'data'] : kind === 'regex' ? [value[0], schema.items.required, '[0]'] : [value, schema.required, '']
    assert.ok(required?.length, `${kind} has required fields`)
    for (const name of required) {
      const copy = structuredClone(value)
      const target = kind === 'card' ? copy.data : kind === 'regex' ? copy[0] : copy
      assert.ok(name in holder, `${dir} has ${at}.${name}`)
      delete target[name]
      assert.ok(validate(schema, copy).length, `${dir} without ${at}.${name}: the schema says no`)
      assert.ok((await errorsOf(kind, file, copy)).length, `${dir} without ${at}.${name}: the checks say no`)
    }
  }
})

test('the CicaTavern object\'s members, Tavern Helper\'s functions and every ability are on their pages', async () => {
  const api = await cicaTavernApi()
  const source = await readFile(path.join(ROOT, 'web', 'compat.js'), 'utf8')
  const body = source.slice(source.indexOf('  const CicaTavern = {'), source.indexOf('  Object.assign(window, helper, { TavernHelper'))
  const members = []
  let group = ''
  let subgroup = ''
  for (const line of body.split(/\r?\n/)) {
    const top = /^ {4}(\w+):/.exec(line)
    const inner = /^ {6}(\w+):/.exec(line)
    if (top) {
      group = /: \{$/.test(line.trim()) && !/^ {4}compat:/.test(line) ? top[1] : ''
      if (!group) members.push(top[1])
      subgroup = ''
    } else if (inner && group) {
      subgroup = /: \{$/.test(line.trim()) ? inner[1] : ''
      if (!subgroup) members.push(`${group}.${inner[1]}`)
    } else if (subgroup && /^ {8}\w+:/.test(line)) members.push(`${group}.${subgroup}.${line.trim().split(':')[0]}`)
  }
  assert.deepEqual(api.map(one => one.name).sort(), members.sort(), 'an @api line for each member, and none for what is not one')
  for (const one of api) assert.ok(one.signature && ['卡', '插件', '都可以'].includes(one.who) && one.about, one.name)
  const files = await specFiles()
  for (const name of Object.values(TH_FUNCTIONS).flat()) assert.ok(files['api/tavern-helper.md'].includes(`\`${name}\``), name)
  assert.deepEqual(Object.keys(ABILITY_WORDS).sort(), [...ABILITIES].sort())
  for (const code of ABILITIES) assert.ok(files['api/tavern-helper.md'].includes(`\`${code}\``), code)
})

test('each @api has its @api-meta: since, the abilities it needs, a click, what a failure is; the page has those columns', async () => {
  const api = await cicaTavernApi()
  const source = await readFile(path.join(ROOT, 'web', 'compat.js'), 'utf8')
  const metaNames = [...source.matchAll(/^\s*\/\/ @api-meta (\S+) /gm)].map(m => m[1])
  assert.deepEqual(metaNames.sort(), api.map(one => one.name).sort(), 'an @api-meta for each @api, none for what is not one')
  const version = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8')).version
  for (const one of api) {
    assert.match(one.meta.since ?? '', /^\d+\.\d+\.\d+$/, `${one.name}: since`)
    assert.ok(compareVersions(one.meta.since, '3.2.0') <= 0 || compareVersions(one.meta.since, version) <= 0, `${one.name}: since no later than the next version`)
    for (const code of one.meta.needs ?? []) assert.ok(ABILITIES.includes(code), `${one.name}: needs ${code}`)
    for (const key of Object.keys(one.meta)) assert.ok(['since', 'needs', 'click', 'errors', 'deprecated'].includes(key), `${one.name}: ${key}`)
    if (one.meta.deprecated !== undefined) {
      assert.deepEqual(Object.keys(one.meta.deprecated).sort(), ['since', 'use'], `${one.name}: deprecated`)
      assert.ok(/^\d+\.\d+\.\d+$/.test(one.meta.deprecated.since) && compareVersions(one.meta.deprecated.since, version) <= 0, `${one.name}: deprecated.since`)
      assert.ok(one.meta.deprecated.use.trim(), `${one.name}: what to use in its place`)
    }
    assert.ok(!one.signature.includes('&#124;'), `${one.name}: &#124; put back`)
  }
  assert.match(apiRow({ name: 'x', signature: 'x', who: '卡', about: '旧的', meta: { since: '3.0.0', deprecated: { since: '4.0.0', use: '`y`' } } }).at(-1), /^\*\*已弃用（4\.0\.0 起），改用 `y`。\*\* 旧的$/)
  // A plugin's panel and settings page say what they need, as the frame checks it (shared/th-api.js FRAME_OP_NEEDS).
  for (const one of api.filter(one => /^(panel|settingsPage)\./.test(one.name))) assert.deepEqual(one.meta.needs, [one.name.startsWith('panel') ? FRAME_OP_NEEDS.pluginPanel : FRAME_OP_NEEDS.pluginSettings], one.name)
  const page = (await specFiles())['api/cicatavern.md']
  assert.ok(page.includes('| 名字 | 写法 | 谁能用 | 要声明的能力 | 从哪版起 | 要玩家刚点过 | 失败时 | 做什么 |'))
  for (const space of ['top', 'plugin', 'panel', 'settingsPage']) assert.ok(page.includes(`<a id="${space}"></a>`), space)
  for (const one of api) assert.ok(page.includes(`| \`${one.name}\` | `) && page.includes(` | ${one.meta.since} | `), one.name)
})

test('isolated overlay: tutorial, schema, scanner, version gate and host API stay in step', async () => {
  const guide = await readFile(path.join(ROOT, 'creator-kit/tutorial/05-插件.md'), 'utf8')
  const source = guide.split('<a id="overlay"></a>')[1].split('```json')[1].split('```')[0]
  const sample = JSON.parse(source)
  const schema = schemas().plugin
  assert.deepEqual(validate(schema, sample), [])
  assert.ok(validate(schema, { ...sample, pages: { overlay: {} } }).some(error => error.includes('overlay.html')))
  const check = plugin => checkItemFile({ type: 'plugin', name: 'plugin.json', data: Buffer.from(JSON.stringify(plugin)) })
  const report = await check(sample)
  assert.deepEqual(report.findings.filter(f => f.level === 'error' || f.code === 'plugin-requires'), [])
  assert.equal(report.scripts.page, 1)
  assert.equal(report.scripts.server, 0)
  assert.deepEqual(report.scripts.uses, ['overlay', 'navigationRead', 'navigationSwitch'])
  assert.equal(report.requires.app, '3.2.1')
  const old = await check({ ...sample, requires: { app: '3.2.0' } })
  assert.ok(old.findings.some(f => f.code === 'plugin-requires' && f.level === 'warn'))
  const page = (await specFiles())['api/cicatavern.md']
  const methods = {
    overlay: ['overlay.close', 'overlay.minimize', 'overlay.onOpen', 'overlay.onClose', 'overlay.preferences.get', 'overlay.preferences.set', 'ui.theme', 'ui.onThemeChange'],
    navigationRead: ['navigation.cards', 'navigation.chats', 'navigation.recent', 'navigation.avatar', 'navigation.current', 'navigation.onChange'],
    navigationSwitch: ['navigation.openChat', 'navigation.openCard'],
    appUi: ['ui.toast', 'ui.dialog', 'ui.open'],
    libraryEdit: ['library.updateCard', 'library.renameChat'],
  }
  for (const [code, names] of Object.entries(methods)) for (const name of names) {
    const method = 'CicaTavern.' + name
    assert.ok(page.split('\n').some(line => line.startsWith('| `' + method + '(') && line.includes('| `' + code + '` |')), method)
    const file = { ...sample, pages: { overlay: { html: '<script>' + method + '()</script>' } } }
    assert.deepEqual((await check(file)).scripts.uses, code === 'overlay' ? ['overlay'] : ['overlay', code], method)
  }
})

test('the events table says of each event whether it fires, when, with what, and where', async () => {
  const page = (await specFiles())['api/tavern-helper.md']
  const names = [...Object.values(TAVERN_EVENTS), ...Object.values(IFRAME_EVENTS), ...Object.values(MVU_EVENTS)]
  assert.ok(page.includes('| 常量 | 事件名 | 会触发 | 什么时候 | 参数 | 能改什么 | 页面 | 服务器 |'))
  for (const name of Object.keys(EVENT_FIRES)) {
    assert.ok(names.includes(name), `${name} is an event`)
    const fires = EVENT_FIRES[name]
    assert.ok(fires.when && fires.args && (fires.page || fires.server), name)
  }
  for (const name of Object.keys(NOT_FIRED)) assert.ok(names.includes(name) && !EVENT_FIRES[name], name)
  // What fires, page or server, is in the table as firing; what the app never fires is said so.
  const row = name => page.split('\n').find(line => line.includes(`| \`${name}\` |`))
  assert.match(row('generation_ended'), /失败.*停止.*\| 发 \| 发 \|$/)
  assert.match(row('generation_stopped'), /\| 是 \|.*generation_ended.*`\(\)`.*\| 发 \|  \|$/)
  assert.doesNotMatch(row('message_received'), /同 generation_ended/)
  assert.match(row('message_received'), /\| 是 \|.*\| 发 \| 发 \|$/)
  assert.match(row('character_message_rendered'), /\| 是 \|.*\| 发 \|  \|$/)
  assert.match(row('chat_completion_settings_ready'), /\| 是 \|.*tool_choice.*\| 发 \|  \|$/)
  assert.match(row('text_completion_settings_ready'), /\| 否 \| 不会触发：.*transport/)
  assert.match(row('app_ready'), /\| 否 \|/)
  // The events the page and the server send are all in the table (web/app.js broadcastEvent, compat.js eventEmit,
  // server/card-scripts.mjs, http.mjs and its routes).
  const sent = new Set()
  const routes = (await readdir(path.join(ROOT, 'server', 'routes'))).map(name => `server/routes/${name}`)
  for (const file of ['web/app.js', 'web/compat.js', 'server/card-scripts.mjs', 'server/http.mjs', ...routes]) {
    const text = await readFile(path.join(ROOT, file), 'utf8')
    for (const m of text.matchAll(/(TAVERN_EVENTS|MVU_EVENTS)\.([A-Z_]+)/g)) sent.add((m[1] === 'MVU_EVENTS' ? MVU_EVENTS : TAVERN_EVENTS)[m[2]])
    for (const m of text.matchAll(/eventEmit\('([a-z_]+)'/g)) sent.add(m[1])
  }
  for (const name of sent) assert.ok(EVENT_FIRES[name], `${name} fires: in EVENT_FIRES`)
})

test('api/ejs.md names every name an EJS template sees, and every @@ line the server acts on', async () => {
  const described = Object.values(EJS_WORDS).flatMap(words => Object.keys(words))
  assert.equal(new Set(described).size, described.length, 'each name once')
  const globals = (await ejsGlobals()).filter(name => !EJS_INTERNAL.includes(name))
  assert.deepEqual([...described].sort(), [...globals].sort(), 'EJS_WORDS in scripts/creator-kit-spec.mjs is what the sandbox has (server/template.mjs prelude)')
  const page = (await specFiles())['api/ejs.md']
  for (const name of described) assert.ok(page.includes(`\`${name}\``), name)
  // Every '@@…' the server's code tests for is on the page.
  const named = new Set()
  for (const file of ['server/worldbook.mjs', 'server/engine.mjs', 'server/template.mjs', 'server/prompt.mjs']) {
    for (const match of (await readFile(path.join(ROOT, ...file.split('/')), 'utf8')).matchAll(/'(@@[a-z_]+)'/g)) named.add(match[1])
  }
  const listed = Object.keys(EJS_DECORATORS).map(name => name.split(' ')[0])
  for (const name of named) assert.ok(listed.includes(name), `${name} is in EJS_DECORATORS`)
})

test('the skills only send the agent to AGENTS.md: no rules of their own to drift', async () => {
  const files = await specFiles()
  for (const name of ['skills/claude-code/cicatavern-workshop/SKILL.md', 'skills/codex/AGENTS.snippet.md']) {
    assert.match(files[name], /AGENTS\.md/)
    assert.ok(files[name].length < 1200, `${name} stays short`)
  }
  assert.match(files['skills/claude-code/cicatavern-workshop/SKILL.md'], /^---\nname: cicatavern-workshop\ndescription: .+\n---\n/)
})
