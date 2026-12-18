import test from 'node:test'
import assert from 'node:assert/strict'
import { cleanPluginFile, pluginCapacity, PLUGIN_FORMAT } from '../server/plugins.mjs'
import { checkItemFile } from '../server/workshop/checks.mjs'
import { MAX_FILE } from '../server/workshop/format.mjs'

const make = n => ({ format: PLUGIN_FORMAT, scripts: Array.from({ length: n }, (_, i) => ({ name: String(i), content: '1' })) })
const checked = file => checkItemFile({ type: 'plugin', name: 'plugin.json', data: Buffer.from(JSON.stringify(file)) })

test('plugin boundaries are inclusive and UTF-16, separately per page and summed across scripts', async () => {
  const file = make(20)
  const html = '🌱'.repeat(1_000_000)
  file.pages = { panel: { html }, settings: { html } }
  file.scripts[0].content = 'x'.repeat(8_000_000 - 19)
  const kept = cleanPluginFile(file)
  assert.equal(kept.scripts.length, 20)
  assert.equal(kept.pages.panel.html, html)
  assert.equal(kept.pages.settings.html, html)
  assert.equal(pluginCapacity(kept).scriptChars, 8_000_000)
  file.scripts[19].content += '🌱'
  assert.throws(() => cleanPluginFile(file), /正文合计.*超出 2 /)
  file.scripts = make(21).scripts
  file.pages.panel.html += '1'
  file.pages.settings.html += '🌱'
  const result = await checked(file)
  assert.equal(result.plugin, null)
  assert.match(result.findings.find(f => f.level === 'error').message, /panel.*超出 1 .*settings.*超出 2 .*超出 1 段/)
})

// The review of b33e044 (2026-12-14): past a limit the whole file is refused, but an item that is not one is passed
// over and the rest installed, as before a5b4fc0 (9217780).
test('a script with no text and a page with no HTML are passed over; the rest of the plugin is kept', () => {
  const kept = cleanPluginFile({ ...make(1), scripts: [{}, { name: 'n', content: 7 }, null, ...make(2).scripts], pages: { settings: { html: 1 }, panel: { title: '板', html: '<p>1</p>' } } })
  assert.deepEqual(kept.scripts.map(script => script.name), ['0', '1'])
  assert.deepEqual(kept.pages, { panel: { title: '板', html: '<p>1</p>' } })
  // A blank page is none; a page that is not an object is none.
  assert.deepEqual(cleanPluginFile({ ...make(1), pages: { panel: { html: ' \n\t ' }, settings: 'x' } }).pages, {})
  // Nothing left of it: not a plugin file.
  assert.equal(cleanPluginFile({ ...make(0), scripts: [{}], pages: { panel: { html: '  ' } } }), null)
  // Past a limit: still refused whole.
  assert.throws(() => cleanPluginFile(make(21)), /超出 1 段/)
})

test('near a limit or past what older versions take: the page asks before installing; a small plugin is neither', () => {
  assert.deepEqual([pluginCapacity(make(1), 1000).near, pluginCapacity(make(1), 1000).extended], [false, false])
  assert.equal(pluginCapacity(make(18)).near, false)
  assert.equal(pluginCapacity(make(19)).near, true)
  assert.equal(pluginCapacity({ ...make(1), pages: { panel: { html: 'x'.repeat(1_800_001) } } }).near, true)
  assert.equal(pluginCapacity(make(1), MAX_FILE * 0.95).near, true)
})

test('workshop bytes are not UTF-16 units; capacity includes the legacy threshold', async () => {
  const file = make(10)
  assert.equal(pluginCapacity(file, MAX_FILE).errors.length, 0)
  assert.equal(pluginCapacity(file, MAX_FILE + 1).errors.length, 1)
  assert.equal((await checked(file)).capacity.extended, false)
  file.pages = { panel: { html: '字'.repeat(500_001) } }
  const result = await checked(file)
  assert.equal(result.capacity.extended, true)
  assert.equal(result.capacity.bytes, Buffer.byteLength(JSON.stringify(file)))
  assert.equal(result.capacity.panel, 500_001)
  assert.equal(pluginCapacity(make(11)).extended, true)
})

// The review of b33e044 took prepare's `capacity.errors` → findings for dead code (cleanPluginFile throws first). It is
// not: cleanPluginFile counts UTF-16 units, and the 20 MiB of the file is bytes, which only prepare's count has. A
// plugin within every unit limit whose text is three bytes a unit is past it, and the wizard's first page says so.
test('发布到工坊: a plugin within its unit limits but past 20 MiB of JSON is told so on the first page', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const path = await import('node:path')
  const { createPublisher } = await import('../server/workshop/publish.mjs')
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-capacity-publish-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5 }))
  const file = make(1)
  file.scripts[0].content = '字'.repeat(7_500_000)
  assert.ok(cleanPluginFile(file), 'installs: within the unit limits')
  const data = Buffer.from(JSON.stringify(file))
  assert.ok(data.length > MAX_FILE)
  const publisher = createPublisher({
    root,
    author: { status: async () => null },
    backend: { status: async () => ({ loggedIn: false }) },
    fileOf: async () => ({ name: 'plugin.json', data, plugin: file }),
    labelOf: async () => '大的',
    checkOf: async () => [],
  })
  const prep = await publisher.prepare({ type: 'plugin', localId: 'x' })
  assert.equal(prep.errors.length, 1)
  assert.match(prep.errors[0].title, /工坊 JSON（20 MiB）：\d+ \/ 20971520 字节（超出 \d+ 字节）/)
  // One within it: no error.
  const small = make(1)
  const fine = createPublisher({ root, author: { status: async () => null }, backend: { status: async () => ({ loggedIn: false }) }, fileOf: async () => ({ name: 'plugin.json', data: Buffer.from(JSON.stringify(small)), plugin: small }), labelOf: async () => '小的', checkOf: async () => [] })
  assert.deepEqual((await fine.prepare({ type: 'plugin', localId: 'y' })).errors, [])
})
