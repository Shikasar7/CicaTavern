// 扩展 in the creator kit (creator-kit/tutorial/12, templates/extension-*, examples/extension-broken; plans/86 第 3.8 节 7):
// `new`, `check` and `pack` know one; every example is one the app installs; the tutorial names every member of ctx,
// every event and every element promised.
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { buildTool } from '../scripts/creator-kit.mjs'
import { readPackage } from '../server/extension-format.mjs'
import { IMPORTED_HERE, fileKind, notHere } from '../web/shared/file-kind.js'
import { FRAME_EVENT_KINDS } from '../web/shared/frame-events.js'
import { BROKEN, SAMPLES } from './extension-fixtures.mjs'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

test('new, check and pack: the examples, and what an author gets wrong', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'extension-kit-'))
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }))
  const { file } = await buildTool({ out: path.join(dir, 'cica-workshop.mjs') })
  const { main } = await import(pathToFileURL(file).href)
  const run = async (...args) => {
    const lines = []
    const log = console.log
    console.log = line => lines.push(line)
    try {
      return { code: await main([...args, '--json']), report: JSON.parse(lines.join('\n')) }
    } catch (error) {
      if (error instanceof SyntaxError) return { code: null, report: lines.join('\n') }
      throw error
    } finally {
      console.log = log
    }
  }
  for (const folder of [...Object.values(SAMPLES), ...Object.values(BROKEN)]) {
    const out = path.join(dir, `${path.basename(folder)}.cicaext`)
    const { code, report } = await run('pack', path.join(ROOT, 'creator-kit', folder), '--out', out)
    // The broken ones are for nobody's workshop: they say nothing of what they use, which is told and no more.
    assert.deepEqual([code, report.findings.map(found => [found.code, found.level]), report.out], [0, Object.values(BROKEN).includes(folder) ? [['extension-access-local', 'warn']] : [], out], folder)
    const { manifest, files } = await readPackage(await readFile(out))
    assert.equal(manifest.id, report.extension.id)
    assert.ok(!files.some(one => /\.md$/.test(one.name)), 'what is written for people stays out')
    assert.equal((await run('check', out)).report.extension.print, report.extension.print)
  }
  const mine = path.join(dir, 'mine')
  await run('new', 'extension', mine)
  const manifest = JSON.parse(await readFile(path.join(mine, 'manifest.json'), 'utf8'))
  await writeFile(path.join(mine, 'manifest.json'), JSON.stringify({ ...manifest, about: '', app: {} }))
  await writeFile(path.join(mine, 'index.js'), 'console.log(1)')
  let done = await run('check', mine)
  assert.deepEqual([done.code, done.report.findings.map(found => found.code)], [0, ['extension-no-activate', 'extension-not-tested', 'extension-no-about']])
  await writeFile(path.join(mine, 'manifest.json'), JSON.stringify({ ...manifest, main: 'gone.js' }))
  done = await run('pack', mine, '--out', path.join(dir, 'never.cicaext'))
  assert.deepEqual([done.code, done.report.out, done.report.findings[0].level], [1, null, 'error'])
  await assert.rejects(readFile(path.join(dir, 'never.cicaext')), 'one that would not install is not written')
  // Code from the web: the workshop takes none, but a file for one's own use may be made of it. Where things are, for the author.
  await writeFile(path.join(mine, 'manifest.json'), JSON.stringify(manifest))
  await writeFile(path.join(mine, 'index.js'), "import 'https://a.example/x.js'\nexport function activate(ctx) {\n  ctx.chat()\n}")
  done = await run('pack', mine, '--out', path.join(dir, 'own.cicaext'))
  assert.deepEqual([done.code, done.report.out, done.report.findings.map(found => found.code)], [1, path.join(dir, 'own.cicaext'), ['extension-remote-code', 'extension-use-unsaid', 'extension-host-unsaid']])
  assert.deepEqual(done.report.extension.found.access.chats.map(({ file, line }) => [file, line]), [['index.js', 3]])
  assert.deepEqual(done.report.extension.found.code.map(({ file, line }) => [file, line]), [['index.js', 1]])
  // With its 投稿信息, what the workshop asks for is an error.
  await writeFile(path.join(mine, 'manifest.json'), JSON.stringify({ ...manifest, access: undefined }))
  await writeFile(path.join(mine, 'index.js'), 'export function activate() {}')
  await writeFile(path.join(dir, 'item.json'), JSON.stringify({ version: '1.0.0' }))
  assert.deepEqual((await run('check', mine)).code, 0)
  done = await run('check', mine, '--item', path.join(dir, 'item.json'))
  assert.deepEqual([done.code, done.report.findings.map(found => found.code)], [1, ['extension-access', 'extension-code']])
})

test('a bare manifest.json dropped on the window is told apart', () => {
  const kind = fileKind({ format: 'cicatavern-extension', version: 1 })
  assert.equal(kind, 'extension')
  assert.ok(!IMPORTED_HERE.includes(kind))
  assert.match(notHere({ t: (parts, ...values) => String.raw({ raw: parts }, ...values), kind, name: 'manifest.json' }), /选整个 \.cicaext 文件/)
})

test('the tutorial has every member of ctx, every event and every element promised', async () => {
  const guide = await readFile(path.join(ROOT, 'creator-kit/tutorial/12-扩展.md'), 'utf8')
  const code = await readFile(path.join(ROOT, 'web/extensions.js'), 'utf8')
  for (const member of ['on', 'beforeSend', 'onRender', 'ui.menu', 'ui.toast', 'ui.dialog', 'ui.settingsPage', 'ui.style', 'command', 'storage', 'api', 'chat', 'card', 'settings', 'app', 'id', 'release']) assert.ok(guide.includes(`\`ctx.${member}`), member)
  for (const kind of [...FRAME_EVENT_KINDS.filter(one => !/^(panel|page|injection)\./.test(one)), 'chat.open']) assert.ok(guide.includes(`\`${kind}\``), kind)
  const elements = /STABLE_ELEMENTS = Object\.freeze\(\{([^}]+)\}/.exec(code)[1].match(/'[^']+'/g).map(one => one.slice(1, -1))
  assert.equal(elements.length, 7)
  for (const selector of elements) assert.ok(guide.includes(`\`${selector}\``), selector)
})
