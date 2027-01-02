// 创作者工具包的检查和打包命令 (plans/35 第二节, 第四节第二期): scripts/creator-kit.mjs build makes one file of the
// command and the app's checks. It carries no store, no author key, no backend; it imports nothing but Node's own
// modules; it says of the same files what the app and the review say; its templates pass; what it packs, the app reads.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { builtinModules } from 'node:module'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { zipEntries } from '../web/shared/zip.js'
import { createApp } from '../server/http.mjs'
import { buildTool, FORBIDDEN, LICENSE_ID, templates, staleKitFiles } from '../scripts/creator-kit.mjs'
import { schemas, writeSpec } from '../scripts/creator-kit-spec.mjs'
import { CHECK_CODES, checkItemFile } from '../server/workshop/checks.mjs'
import { cardFileOfPack, checkCicapack } from '../server/workshop/publish.mjs'
import { readModFile } from '../server/workshop/mods.mjs'
import { SAMPLES, cardPng, json } from './fixtures/workshop-samples.mjs'

const PACKAGE = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
let built = null

/** The tool, built once into a folder of its own (not the kit's). */
async function tool(t) {
  if (!built) {
    const dir = await mkdtemp(path.join(tmpdir(), 'tavern-kit-'))
    built = { dir, ...(await buildTool({ out: path.join(dir, 'tools', 'cica-workshop.mjs') })) }
  }
  return built
}

test.after(() => built && rm(built.dir, { recursive: true, force: true, maxRetries: 5 }))

function run(file, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', chunk => (out += chunk))
    child.stderr.on('data', chunk => (err += chunk))
    child.on('error', reject)
    child.on('exit', code => resolve({ code, out, err }))
  })
}

/** What a run printed as JSON; one that printed none says how it ended (its code and what it wrote to stderr). */
function parsed(done, what = '') {
  try {
    return JSON.parse(done.out)
  } catch {
    throw new Error(`${what}the tool printed no JSON (exit code ${done.code}, ${done.out.length} characters out): ${done.err.slice(0, 2000) || 'nothing on stderr'}`)
  }
}

const report = async (file, args) => {
  const done = await run(file, [...args, '--json'])
  return { code: done.code, ...parsed(done) }
}

// A clean source checkout intentionally has no tools/. Once built locally,
// however, the installed CLI must follow changes even without a version bump.
if (existsSync(new URL('../creator-kit/tools/', import.meta.url))) {
  test('the local creator kit is current (run node scripts/creator-kit.mjs build)', async () => {
    assert.deepEqual(await staleKitFiles(), [])
  })
}

test('verify checks the generated tool, license and reference, even at the same app version', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'kit-verify-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  await writeSpec(dir)
  const file = path.join(dir, 'tools', 'cica-workshop.mjs')
  await buildTool({ out: file })
  assert.deepEqual(await staleKitFiles(dir), [])
  const text = await readFile(file, 'utf8')
  await writeFile(file, text + '// old checks')
  await rm(path.join(dir, 'tools', 'LICENSE'))
  await writeFile(path.join(dir, 'api', 'cicatavern.md'), 'old documentation')
  assert.deepEqual((await staleKitFiles(dir)).sort(), ['api/cicatavern.md', 'tools/LICENSE', 'tools/cica-workshop.mjs'])
})

test('the bundle: no store, author key, backend or language files; only Node\'s own modules; one file that says its version', async t => {
  const { file, inputs } = await tool(t)
  assert.deepEqual(inputs.filter(name => FORBIDDEN.some(re => re.test(name))), [])
  for (const needed of ['server/workshop/checks.mjs', 'server/forge/check.mjs', 'scripts/creator-kit-shims/store.mjs']) assert.ok(inputs.includes(needed), needed)
  const text = await readFile(file, 'utf8')
  // Not the 投稿 either (publish.mjs is in for its pack readers; its publisher, signing and sending stay out).
  for (const word of ['createAuthorKey', 'createBackend', 'createStore', 'api.cicatavern.com', 'createPublisher', 'registerKey', 'author.sign']) assert.ok(!text.includes(word), word)
  const imported = [...text.matchAll(/(?:^|\n)\s*import\s[^'"]*?from\s*["']([^"']+)["']/g), ...text.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g)].map(match => match[1])
  assert.deepEqual(imported.filter(name => !name.startsWith('node:') && !builtinModules.includes(name)), [], 'Node\'s own modules only')
  // The app's license: said at its top, its text beside it.
  assert.match(text, /^#!\/usr\/bin\/env node\r?\n\/\/ SPDX-License-Identifier: AGPL-3\.0-only\r?\n/)
  assert.equal(LICENSE_ID, PACKAGE.license)
  assert.match(await readFile(path.join(path.dirname(file), 'LICENSE'), 'utf8'), /GNU AFFERO GENERAL PUBLIC LICENSE/)
  const version = await run(file, ['version'])
  assert.equal(version.code, 0)
  assert.match(version.out, new RegExp(`CicaTavern ${PACKAGE.version.replace(/\./g, '\\.')}`))
  // The schemas it carries are the spec's (scripts/creator-kit-spec.mjs).
  const schema = await run(file, ['schema', 'plugin'])
  assert.deepEqual(parsed(schema), schemas().plugin)
  assert.equal((await run(file, ['schema', 'nothing'])).code, 2)
})

test('the same files, the same findings: the tool and the shared checks (the app and the review use them too)', async t => {
  const { file, dir } = await tool(t)
  const at = path.join(dir, 'samples')
  await mkdir(at, { recursive: true })
  let i = 0
  for (const sample of [...SAMPLES.good, ...SAMPLES.bad]) {
    const where = path.join(at, `${i++}-${sample.name}`)
    await writeFile(where, sample.data)
    const said = await report(file, ['check', where, '--type', sample.type])
    const expected = (await checkItemFile({ type: sample.type, name: sample.name, data: sample.data })).findings
    const mine = said.findings.filter(found => !['schema-skipped', 'kit-outdated'].includes(found.code))
    assert.deepEqual(mine.map(found => [found.code, found.level, found.message]), expected.map(found => [found.code, found.level, found.message]), `${sample.code ?? sample.type}`)
    assert.equal(said.code, expected.some(found => found.level === 'error') ? 1 : 0, 'exit 1 on an error')
    for (const found of said.findings) assert.ok(CHECK_CODES[found.code], `${found.code} is in the code table`)
  }
})

test('every template: new, then check, no error; the kind found by itself', async t => {
  const { file, dir } = await tool(t)
  const { templates: all } = await templates()
  assert.ok(Object.keys(all).length >= 10)
  for (const name of Object.keys(all)) {
    const to = path.join(dir, 'new', name)
    const made = await run(file, ['new', name, to])
    assert.equal(made.code, 0, made.err)
    const said = await report(file, ['check', to])
    assert.equal(said.errors, 0, `${name}: ${JSON.stringify(said.findings)}`)
    assert.ok(said.type, name)
  }
  assert.equal((await run(file, ['new', 'card-basic', path.join(dir, 'new', 'card-basic')])).code, 2, 'not over a folder with files')
})

test('pack: a card folder with a picture → a 文件包 the app reads; a mod folder → a mod; files.json worked out, not written by hand', async t => {
  const { file, dir } = await tool(t)
  const card = path.join(dir, 'pack', 'tea-house')
  await mkdir(path.join(card, 'images'), { recursive: true })
  await writeFile(path.join(card, 'card.png'), cardPng('茶馆说书人'))
  await writeFile(path.join(card, 'images', 'sign.png'), cardPng('招牌'))
  await writeFile(path.join(card, 'files.json'), '{"by hand": true}')
  await writeFile(path.join(card, '.DS_Store'), 'litter')
  const packed = await report(file, ['pack', card])
  assert.equal(packed.code, 0, JSON.stringify(packed.findings))
  assert.equal(path.basename(packed.out), 'tea-house.cicapack')
  const bytes = await readFile(packed.out)
  await checkCicapack(bytes)
  assert.equal(cardFileOfPack(bytes).name, 'card.png')
  assert.ok(packed.notes.some(note => note.includes('cicatavern-pack.json')), 'says it wrote the smallest manifest')

  await mkdir(path.join(card, 'files'))
  await writeFile(path.join(card, 'files', 'bell.bin'), 'ring')
  await writeFile(path.join(card, 'files', 'private.txt'), 'notes')
  await writeFile(path.join(card, 'cicatavern-pack.json'), json({ format: 'cicatavern-card-pack', version: 1, card: 'card.png', parts: ['files'], files: { 铃: 'bell.bin' } }))
  const again = await report(file, ['pack', card])
  assert.equal(again.code, 0, JSON.stringify(again.findings))
  assert.deepEqual(zipEntries(await readFile(again.out)).map(one => one.name).filter(name => name.startsWith('files/')), ['files/bell.bin'])
  assert.ok(again.notes.some(note => note.includes('没打进去') && note.includes('files/private.txt')))

  const mod = path.join(dir, 'pack', 'more-tea')
  await mkdir(mod, { recursive: true })
  await writeFile(path.join(mod, 'mod.json'), json({ format: 'cicatavern-mod', version: 1, for: 'someone.tea-house', entries: { add: [{ keys: ['茶'], content: '茶是新的。', comment: '茶' }] } }))
  const modPacked = await report(file, ['pack', mod, '--out', path.join(dir, 'pack', 'x.cicamod')])
  assert.equal(modPacked.code, 0, JSON.stringify(modPacked.findings))
  assert.equal((await readModFile(await readFile(path.join(dir, 'pack', 'x.cicamod')))).mod.for, 'someone.tea-house')
})

test('what the tool does not know: a newer format says to update the tool; an unknown file says to give --type; usage', async t => {
  const { file, dir } = await tool(t)
  const newer = path.join(dir, 'newer.json')
  await writeFile(newer, json({ format: 'cicatavern-plugin', version: 2, name: '新的', scripts: [{ name: 'x', content: '1' }] }))
  assert.ok((await report(file, ['check', newer])).findings.some(found => found.code === 'kit-outdated'))
  const odd = path.join(dir, 'odd.json')
  await writeFile(odd, json({ what: 'nothing' }))
  const said = await report(file, ['check', odd])
  assert.equal(said.findings[0].code, 'type-unknown')
  assert.equal(said.code, 1)
  const usage = await run(file, [])
  assert.match(usage.out, /check <文件或文件夹>/)
})

test('the kit\'s own templates: packed by the tool, they come into the app as their tutorials say (@file put in, sources left out)', async t => {
  const { file, dir } = await tool(t)
  const kit = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'creator-kit', 'templates')
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-kit-app-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, body) => (await fetch(`${root}${pathname}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })).json()

  // The card with its interface: a 文件包 the card picker takes, its @frame-ui entry the file's code.
  const packed = await report(file, ['pack', path.join(kit, 'card-frame-ui'), '--out', path.join(dir, 'frame.cicapack')])
  assert.equal(packed.code, 0, JSON.stringify(packed.findings))
  assert.ok(packed.notes.some(note => note.includes('frame-ui.js')))
  const bytes = await readFile(path.join(dir, 'frame.cicapack'))
  const names = (await import('../web/shared/zip.js')).zipEntries(bytes).map(entry => entry.name)
  assert.ok(!names.includes('README.md') && !names.includes('frame-ui.js'), 'sources and notes left out')
  const sent = await (await fetch(`${root}/api/card-packs`, { method: 'POST', headers: { 'content-type': 'application/zip', 'x-agent-tavern': '1' }, body: bytes })).json()
  const card = await call('/api/cards/import', { pack: sent.pack })
  const kept = JSON.parse(await readFile(path.join(dataRoot, 'cards', card.id, 'card.json'), 'utf8'))
  const entry = kept.book.entries.find(one => /^@frame-ui/.test(one.comment))
  assert.equal(entry.content.replace(/\r\n/g, '\n'), (await readFile(path.join(kit, 'card-frame-ui', 'frame-ui.js'), 'utf8')).replace(/\r\n/g, '\n'))

  // The plugin: one JSON with its script and page put in, installed from a file.
  const plugin = await report(file, ['pack', path.join(kit, 'plugin-panel'), '--out', path.join(dir, 'plugin.json')])
  assert.equal(plugin.code, 0, JSON.stringify(plugin.findings))
  assert.equal(plugin.capacity.bytes, (await readFile(path.join(dir, 'plugin.json'))).length)
  const oversized = path.join(dir, 'oversized.json')
  await writeFile(oversized, JSON.stringify({ format: 'cicatavern-plugin', scripts: [{ content: '1' }], pages: { panel: { html: 'x'.repeat(2_000_004) } } }))
  const rejected = await report(file, ['check', oversized])
  assert.equal(rejected.code, 1)
  assert.match(rejected.capacity.errors[0], /panel.*超出 4 /)
  const saved = await call('/api/plugins/import', { filename: 'plugin.json', data: (await readFile(path.join(dir, 'plugin.json'))).toString('base64') })
  assert.equal(saved.name, '回合计数')
  const json = JSON.parse(await readFile(path.join(dir, 'plugin.json'), 'utf8'))
  assert.ok(!JSON.stringify(json).includes('@file '), 'nothing left to put in')
  assert.equal(json.scripts[0].content.replace(/\r\n/g, '\n'), (await readFile(path.join(kit, 'plugin-panel', 'src', 'script.js'), 'utf8')).replace(/\r\n/g, '\n'))
})

test('a long --json report comes out whole through a pipe, even where stdout is written later (macOS); the code with it', async t => {
  const { file, dir } = await tool(t)
  // A regex set of a thousand broken rules: three findings each, some 750 KB of JSON.
  const regex = path.join(dir, 'many-regex.json')
  await writeFile(regex, json(Array.from({ length: 1000 }, (_, i) => ({ id: `r${i}`, scriptName: `坏的正则${i}`, findRegex: '/(a+)+[/g', replaceString: '', placement: [] }))))
  // stdout and stderr written a moment later, as to a pipe on macOS: what Windows (whose pipes are written at once)
  // would never show. Exiting right after printing loses all of it here.
  const later = path.join(dir, 'write-later.mjs')
  await writeFile(later, `for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream)
  stream.write = (chunk, encoding, done) => {
    if (typeof encoding === 'function') [encoding, done] = [undefined, encoding]
    setTimeout(() => write(chunk, encoding, done), 5)
    return true
  }
}
`)
  const runWith = (pre, args) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [...pre, file, ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    child.stdout.on('data', chunk => (out += chunk))
    child.stderr.on('data', chunk => (err += chunk))
    child.on('error', reject)
    child.on('exit', code => resolve({ code, out, err }))
  })
  for (const pre of [[], ['--import', pathToFileURL(later).href]]) {
    const done = await runWith(pre, ['check', regex, '--type', 'regex', '--json'])
    const how = pre.length ? 'written later: ' : 'a pipe: '
    const said = parsed(done, how)
    assert.ok(done.out.length > 300_000, `${how}${done.out.length} characters`)
    assert.equal(said.findings.filter(found => found.code === 'regex-invalid').length, 1000)
    assert.equal(done.code, 1, 'errors found: 1')
  }
  // The usage (no --json) too, and the code 0 with it.
  const usage = await runWith(['--import', pathToFileURL(later).href], [])
  assert.match(usage.out, /check <文件或文件夹>/, `the usage (exit code ${usage.code}): ${usage.err.slice(0, 2000)}`)
  assert.equal(usage.code, 0)
})

test('run through a linked folder (macOS\'s /tmp and /var are links to /private/…): the tool still runs and says what it says', async t => {
  const { file, dir } = await tool(t)
  // A junction on Windows (no rights needed), a symbolic link elsewhere: the path typed is not the file's real one.
  const linked = path.join(dir, 'linked-tools')
  await symlink(path.dirname(file), linked, 'junction')
  const through = path.join(linked, path.basename(file))
  const version = await run(through, ['version', '--json'])
  assert.equal(parsed(version, 'through a link: ').version, PACKAGE.version)
  assert.equal(version.code, 0)
  const usage = await run(through, [])
  assert.match(usage.out, /check <文件或文件夹>/, `the usage through a link (exit code ${usage.code}): ${usage.err.slice(0, 2000)}`)
})

test('@file reads only inside the folder', async t => {
  const { file, dir } = await tool(t)
  const at = path.join(dir, 'escape')
  await mkdir(at, { recursive: true })
  await writeFile(path.join(at, 'plugin.json'), json({ format: 'cicatavern-plugin', version: 1, name: '越界', scripts: [{ name: 'x', content: '@file ../secret.txt' }] }))
  await writeFile(path.join(dir, 'secret.txt'), 'nope')
  const done = await run(file, ['pack', at, '--json'])
  assert.match(parsed(done).error, /只能读文件夹里的文件/)
  assert.equal(done.code, 2)
})

// 检查命令的 --json (plans/55 第三节): the old fields kept; what the code can do, the hosts, the oldest app and the reasons
// still to write (null without 投稿信息) added; check and pack say the same.
test('--json: the old fields, and uses, hosts, requires and requiredReasons; check and pack the same', async t => {
  const { file, dir } = await tool(t)
  const at = path.join(dir, 'json-fields')
  await mkdir(at, { recursive: true })
  const plugin = { format: 'cicatavern-plugin', version: 1, name: '钩子', about: '', scripts: [{ name: '钩子', content: "CicaTavern.transport.register({ beforeRequest: r => r }); fetch('https://api.example.com/x')" }] }
  await writeFile(path.join(at, 'plugin.json'), json(plugin))
  const said = await report(file, ['check', path.join(at, 'plugin.json')])
  for (const key of ['tool', 'version', 'kitFormat', 'path', 'type', 'capacity', 'notes', 'findings', 'errors', 'warnings', 'peopleLook']) assert.ok(key in said, key)
  assert.deepEqual(said.uses, ['net', 'transport'])
  assert.deepEqual(said.hosts, ['api.example.com'])
  assert.equal(said.requires.file, null)
  assert.deepEqual(said.requires.abilities.codes, ['transport'])
  assert.equal(said.requires.app, said.requires.abilities.version)
  assert.equal(said.requiredReasons, null, 'no 投稿信息: null')
  assert.ok(said.findings.some(found => found.code === 'plugin-requires' && found.level === 'warn'))
  // With 投稿信息: the reasons it still lacks.
  const item = path.join(dir, 'json-fields-item.json')
  await writeFile(item, json({ slug: 'hooks', scriptsWhy: { net: '查天气' } }))
  const withItem = await report(file, ['check', path.join(at, 'plugin.json'), '--item', item])
  assert.deepEqual(withItem.requiredReasons, ['transport'])
  assert.ok(withItem.findings.some(found => found.code === 'scripts-why-missing' && found.where === 'scriptsWhy.transport'))
  // Written as it should be: no warning, the file's version taken.
  await writeFile(path.join(at, 'plugin.json'), json({ ...plugin, requires: { app: said.requires.app } }))
  const fixed = await report(file, ['check', path.join(at, 'plugin.json')])
  assert.ok(!fixed.findings.some(found => found.code === 'plugin-requires'))
  assert.equal(fixed.requires.file, said.requires.app)
  // pack says the same of what it packed.
  const packed = await report(file, ['pack', at, '--out', path.join(dir, 'json-fields-packed.json')])
  for (const key of ['uses', 'hosts', 'requires', 'requiredReasons']) assert.deepEqual(packed[key], fixed[key], key)
  // Other kinds: no requires; a work with no code, nothing it can do.
  const style = path.join(dir, 'json-fields-style.txt')
  await writeFile(style, '短句，多用白描。')
  const plain = await report(file, ['check', style])
  assert.deepEqual([plain.uses, plain.hosts, plain.requires, plain.requiredReasons], [[], [], null, null])
})

// 插件文件指路 (plans/55 第四节): pack writes the kit's address at the top of a plugin's JSON, as the app's 导出 does.
test('pack: a plugin\'s JSON starts with $schema and $comment, made anew; other works as they are', async t => {
  const { pluginFileHeader } = await import('../web/shared/kit-links.js')
  const { file, dir } = await tool(t)
  const made = path.join(dir, 'pointers', 'plugin')
  assert.equal((await run(file, ['new', 'plugin-panel', made])).code, 0)
  const out = path.join(dir, 'pointers', 'plugin.json')
  const done = await report(file, ['pack', made, '--out', out])
  assert.equal(done.errors, 0)
  const json = JSON.parse(await readFile(out, 'utf8'))
  assert.deepEqual(Object.keys(json).slice(0, 3), ['$schema', '$comment', 'format'])
  assert.deepEqual({ $schema: json.$schema, $comment: json.$comment }, pluginFileHeader())
  const palette = path.join(dir, 'pointers', 'palette')
  assert.equal((await run(file, ['new', 'palette', palette])).code, 0)
  const paletteOut = path.join(dir, 'pointers', 'palette.json')
  await report(file, ['pack', palette, '--out', paletteOut])
  assert.ok(!('$comment' in JSON.parse(await readFile(paletteOut, 'utf8'))))
})
