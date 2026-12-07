// 创作者工具包 spec/ 和 api/ (plans/35 第二节「Schema 和接口参考」, 第四节第二期): made from the app's code and kept in
// step with it. What is in creator-kit/ is what the code makes now; the code table is the checks' own; each template
// passes its schema and the checks, and with a required field taken away fails both; the CicaTavern object's members
// and Tavern Helper's functions are all on their pages.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ABILITY_WORDS, cicaTavernApi, schemas, specFiles } from '../scripts/creator-kit-spec.mjs'
import { CHECK_CODES, checkItemFile } from '../server/workshop/checks.mjs'
import { FIELDS } from '../server/workshop/fields.mjs'
import { ABILITIES } from '../server/workshop/scan.mjs'
import { TH_FUNCTIONS } from '../web/shared/th-api.js'
import { SAMPLES, packOf } from './fixtures/workshop-samples.mjs'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const TEMPLATES = path.join(ROOT, 'test', 'fixtures', 'kit-templates')
// Each template: its kind and its one file.
const KIND = { 'card-basic': ['card', 'card.json'], 'plugin-panel': ['plugin', 'plugin.json'], 'mod-basic': ['mod', 'mod.json'], palette: ['palette', 'palette.json'], look: ['look', 'look.json'], genre: ['genre', 'genre.json'], preset: ['preset', 'preset.json'], regex: ['regex', 'regex.json'], worldbook: ['worldbook', 'worldbook.json'], style: ['style', 'style.json'] }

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
  for (const line of body.split(/\r?\n/)) {
    const top = /^ {4}(\w+):/.exec(line)
    const inner = /^ {6}(\w+):/.exec(line)
    if (top) {
      group = /: \{$/.test(line.trim()) && !/^ {4}compat:/.test(line) ? top[1] : ''
      if (!group) members.push(top[1])
    } else if (inner && group) members.push(`${group}.${inner[1]}`)
  }
  assert.deepEqual(api.map(one => one.name).sort(), members.sort(), 'an @api line for each member, and none for what is not one')
  for (const one of api) assert.ok(one.signature && ['卡', '插件', '都可以'].includes(one.who) && one.about, one.name)
  const files = await specFiles()
  for (const name of Object.values(TH_FUNCTIONS).flat()) assert.ok(files['api/tavern-helper.md'].includes(`\`${name}\``), name)
  assert.deepEqual(Object.keys(ABILITY_WORDS).sort(), [...ABILITIES].sort())
  for (const code of ABILITIES) assert.ok(files['api/tavern-helper.md'].includes(`\`${code}\``), code)
})

test('the skills only send the agent to AGENTS.md: no rules of their own to drift', async () => {
  const files = await specFiles()
  for (const name of ['skills/claude-code/cicatavern-workshop/SKILL.md', 'skills/codex/AGENTS.snippet.md']) {
    assert.match(files[name], /AGENTS\.md/)
    assert.ok(files[name].length < 1200, `${name} stays short`)
  }
  assert.match(files['skills/claude-code/cicatavern-workshop/SKILL.md'], /^---\nname: cicatavern-workshop\ndescription: .+\n---\n/)
})
