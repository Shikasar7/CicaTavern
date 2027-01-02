// The declarations of the CicaTavern object for authors (types/plugin-api.d.ts → creator-kit/api/cicatavern.d.ts,
// scripts/creator-kit-types.mjs): one for each @api line of web/compat.js and in its place; the kit's own templates and
// examples pass as they are; what is written wrong is told.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import ts from 'typescript'
import { cicaTavernApi, specFiles } from '../scripts/creator-kit-spec.mjs'
import { apiTypes } from '../scripts/creator-kit-types.mjs'

const ROOT = path.join(import.meta.dirname, '..')
const read = file => readFileSync(path.join(ROOT, ...file.split('/')), 'utf8').replace(/\r\n/g, '\n')
const source = read('types/plugin-api.d.ts')
// In no page's object, so without an @api line: documented under headings of their own.
const APART = ['transport.register', 'background.register', 'overlay.onOpen', 'overlay.onClose', 'overlay.close', 'overlay.minimize', 'overlay.preferences.get', 'overlay.preferences.set', 'memory.provideRecall', 'memory.notifiesSwitch']

/** Every member of Cica.Api by its path ('ui.menu.add'), with the @api name over it ('' for none). */
function members() {
  const file = ts.createSourceFile('api.d.ts', source, ts.ScriptTarget.ES2020, true)
  const shapes = new Map()
  const collect = node => {
    if (ts.isInterfaceDeclaration(node)) shapes.set(node.name.text, node)
    ts.forEachChild(node, collect)
  }
  collect(file)
  const out = []
  const walk = (shape, at) => {
    for (const member of shape.members) {
      const name = [...at, member.name.getText()].join('.')
      const above = source.slice(member.pos, member.getStart()).match(/\/\/ @api (\S+)\s*$/)?.[1] ?? ''
      const type = ts.isPropertySignature(member) ? member.type : null
      const inner = type && ts.isTypeLiteralNode(type) ? type : type && ts.isTypeReferenceNode(type) ? shapes.get(type.typeName.getText()) : null
      if (inner && !above) walk(inner, [...at, member.name.getText()])
      else out.push({ name, above })
    }
  }
  walk(shapes.get('Api'), [])
  return out
}

/** What TypeScript says of files ({ name: text }) with the declarations beside them. */
function said(files, declarations, { strict = true } = {}) {
  const all = new Map([...Object.entries(files), ['cicatavern.d.ts', declarations]].map(([name, text]) => [`/${name}`, text]))
  const options = { allowJs: true, checkJs: true, strict, noImplicitAny: false, noEmit: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, moduleDetection: ts.ModuleDetectionKind.Force, lib: ['lib.es2022.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], types: [], skipLibCheck: false }
  const base = ts.createCompilerHost(options)
  const host = {
    ...base,
    getCurrentDirectory: () => '/',
    fileExists: name => all.has(name) || base.fileExists(name),
    readFile: name => all.get(name) ?? base.readFile(name),
    getSourceFile: (name, target) => (all.has(name) ? ts.createSourceFile(name, all.get(name), target, true) : base.getSourceFile(name, target)),
  }
  const program = ts.createProgram([...all.keys()], options, host)
  return ts.getPreEmitDiagnostics(program).map(one => ({ file: one.file?.fileName.slice(1) ?? '', code: one.code, text: ts.flattenDiagnosticMessageText(one.messageText, '\n') }))
}

// Tavern Helper's functions and what a sandbox has are not declared; a page's elements are none of the declarations'.
const ofTheObject = one => one.file === 'cicatavern.d.ts' || !(one.code === 2304 || one.code === 2552 || /type '(HTMLElement|Element|EventTarget|Event|Node|ParentNode|Window)\b/.test(one.text) || /is possibly 'null'|is of type 'unknown'/.test(one.text))

test('each @api member has its type in its place, and the rest is known to be apart', async () => {
  const found = members()
  const api = await cicaTavernApi()
  assert.deepEqual(found.filter(one => one.above && one.above !== one.name), [], 'the @api name over a member is the member\'s own path')
  assert.deepEqual(found.filter(one => one.above).map(one => one.name).sort(), api.map(one => one.name).sort())
  assert.deepEqual(found.filter(one => !one.above).map(one => one.name).sort(), [...APART].sort())
  const page = read('creator-kit/api/cicatavern.md')
  for (const name of APART) assert.ok(page.includes(`CicaTavern.${name}`) || read('web/compat.js').includes(`CicaTavern.${name}`), `${name} is written about`)
})

test('the generated file: each description from its @api line, one missing or unknown stops it', async () => {
  const api = await cicaTavernApi()
  const made = (await specFiles())['api/cicatavern.d.ts']
  for (const one of api) assert.ok(made.includes(one.about.replace(/\*\//g, '*\u200b/')), one.name)
  assert.doesNotMatch(made, /\/\/ @api /)
  assert.throws(() => apiTypes(source, api.slice(1), '4.0.1'), /has no @api line/)
  assert.throws(() => apiTypes(source, [...api, { ...api[0], name: 'new.one' }], '4.0.1'), /no type for: new\.one/)
  const old = apiTypes(source, api.map(one => (one.name === 'help' ? { ...one, about: 'a */ b', meta: { ...one.meta, deprecated: { since: '4.0.1', use: '`x`' } } } : one)), '4.0.1')
  assert.match(old, /@deprecated 4\.0\.1 起弃用，改用 `x`/)
  assert.deepEqual(said({}, old), [], 'words that would end the comment do not')
})

test('the kit\'s templates pass as they are, and a new sample does', async () => {
  const declarations = (await specFiles())['api/cicatavern.d.ts']
  const files = {}
  const add = (dir, at) => {
    for (const one of readdirSync(path.join(ROOT, ...dir.split('/')), { withFileTypes: true })) {
      const file = `${dir}/${one.name}`
      if (one.isDirectory()) add(file, at)
      else if (/\.js$/.test(one.name)) files[file.replace(/\//g, '__')] = read(file)
      else if (/\.html$/.test(one.name)) [...read(file).matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach((match, i) => { files[`${file.replace(/\//g, '__')}.${i}.js`] = match[1] })
    }
  }
  for (const name of readdirSync(path.join(ROOT, 'creator-kit', 'templates')).filter(one => one.startsWith('plugin-') || ['card-frame-ui', 'card-stage'].includes(one))) add(`creator-kit/templates/${name}`)
  const uses = Object.values(files).filter(text => text.includes('CicaTavern.')).length
  assert.ok(uses >= 7, `${uses} pieces of the templates use the object`)
  files['sample.js'] = `
    const stop = CicaTavern.events.on(['message.received', 'chat.changed'], event => console.log(event.kind))
    stop()
    CicaTavern.ui.menu.add({ id: 'a', label: '看看', where: 'message' }, ({ messageId, text }) => CicaTavern.ui.toast(messageId + text))
    const run = async () => {
      const { text, cut } = await CicaTavern.model.generate({ prompt: '一句话', maxTokens: 200 })
      const { messages } = await CicaTavern.chat.messages({ from: -10 })
      if (!cut) await CicaTavern.memory.add({ kind: 'event', title: '一件事', text: text + messages.length })
      const sheet = window.CicaTavern?.sheet?.()
      if (sheet) await CicaTavern.plugin.storage.write([['a', JSON.stringify(sheet)]])
    }
    run()`
  assert.deepEqual(said(files, declarations, { strict: false }).filter(ofTheObject), [])
  assert.deepEqual(said({ 'sample.js': files['sample.js'] }, declarations), [], 'the new sample, by the strictest')
})

test('what is written wrong is told', async () => {
  const declarations = (await specFiles())['api/cicatavern.d.ts']
  const wrong = {
    'no such member': 'CicaTavern.ui.toats("x")',
    'a field misspelt': 'CicaTavern.chat.messages({ form: -10 })',
    'a kind there is not': 'CicaTavern.memory.add({ kind: "events", title: "x", text: "y" })',
    'left out': 'CicaTavern.memory.add({ kind: "event", title: "x" })',
    'arguments the other way round': 'CicaTavern.commands.register(() => {}, { name: "x" })',
    'a promise not waited for': 'CicaTavern.model.list().map(one => one.id)',
    'null not looked at': 'CicaTavern.sheet().level',
  }
  for (const [what, code] of Object.entries(wrong)) assert.ok(said({ 'wrong.js': code }, declarations).length, what)
})
