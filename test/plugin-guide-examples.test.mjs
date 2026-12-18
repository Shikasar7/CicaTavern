// The two examples in docs/plugin-guide.md (docs/plugin-examples/): each file is taken by 从文件安装 as written, what it
// may do is read as the guide says, its buttons reach the bar, its pages are kept; and the guide shows the same files.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const { createApp } = await import('../server/http.mjs')
const { cleanPluginFile, scanPlugin } = await import('../server/plugins.mjs')
const { helperSummary } = await import('../server/helper-scripts.mjs')
const { missingCalls } = await import('../web/shared/th-api.js')

const here = path.dirname(fileURLToPath(import.meta.url))
const docs = path.join(here, '..', 'docs')
const EXAMPLES = [
  { file: 'scoreboard.cicaplugin.json', name: '记分板', uses: ['vars', 'buttons'], buttons: ['加一分', '看分数'], pages: [] },
  { file: 'dice-panel.cicaplugin.json', name: '掷骰', uses: ['vars', 'buttons', 'panel', 'settings'], buttons: ['掷骰'], pages: ['panel', 'settings'] },
]
const readExample = async file => JSON.parse(await readFile(path.join(docs, 'plugin-examples', file), 'utf8'))
// The public export (scripts/export-public.mjs) copies test/ but not this guide: skipped where it is not.
const skip = !existsSync(path.join(docs, 'plugin-guide.md')) || !existsSync(path.join(docs, 'plugin-examples')) ? 'docs/plugin-guide.md is not here' : false

test('the guide shows each example file whole, and its code as written', { skip }, async () => {
  const guide = (await readFile(path.join(docs, 'plugin-guide.md'), 'utf8')).replace(/\r\n/g, '\n')
  const blocks = [...guide.matchAll(/```(\w*)\n([\s\S]*?)```/g)].map(match => ({ lang: match[1], text: match[2] }))
  const files = blocks.filter(block => block.lang === 'json' && block.text.includes('"cicatavern-plugin"')).map(block => JSON.parse(block.text))
  for (const { file } of EXAMPLES) {
    const json = await readExample(file)
    assert.ok(files.some(shown => JSON.stringify(shown) === JSON.stringify(json)), `${file} is in the guide as it is`)
    for (const script of json.scripts) assert.ok(blocks.some(block => block.lang === 'js' && block.text === script.content), `${file}: script「${script.name}」shown as written`)
    for (const page of Object.values(json.pages ?? {})) assert.ok(blocks.some(block => block.lang === 'html' && block.text === page.html), `${file}: a page shown as written`)
  }
})

test('each example is a plugin file, runs on the page, and may do just what the guide says', { skip }, async () => {
  for (const example of EXAMPLES) {
    const plugin = cleanPluginFile(await readExample(example.file))
    assert.ok(plugin, example.file)
    assert.equal(plugin.name, example.name)
    assert.deepEqual(Object.keys(plugin.pages), example.pages)
    const found = scanPlugin(plugin)
    assert.deepEqual(found.uses, example.uses)
    assert.deepEqual(found.hosts, [])
    assert.equal(found.remote, false)
    for (const item of helperSummary(plugin.scripts)) {
      assert.equal(item.kind, 'custom', 'a script for the page (not the server sandbox)')
      assert.deepEqual(item.buttons, example.buttons)
    }
    for (const script of plugin.scripts) assert.deepEqual(missingCalls(script.content, 'page'), [])
  }
})

test('从文件安装: each comes in off and 未审核, goes on, and its buttons and pages are there', { skip }, async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-guide-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body, method = 'POST') => fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const get = async p => (await fetch(base + p)).json()

  for (const example of EXAMPLES) {
    const json = await readExample(example.file)
    const res = await send('/api/plugins/import', { filename: example.file, data: Buffer.from(JSON.stringify(json)).toString('base64') })
    assert.equal(res.status, 200, await res.clone().text())
    const record = await res.json()
    assert.equal(record.name, example.name)
    assert.equal(record.on, false)
    assert.equal(record.unreviewed, true)
    assert.equal(record.from, 'file')
    assert.deepEqual(record.uses, example.uses)
    assert.equal((await send(`/api/plugins/${record.id}`, { on: true }, 'PUT')).status, 200)
    for (const which of example.pages) assert.equal((await get(`/api/plugins/${record.id}/pages/${which}`)).html, json.pages[which].html)
    const kept = await get(`/api/plugins/${record.id}/file`)
    assert.deepEqual(kept.scripts.map(script => script.content), json.scripts.map(script => script.content))
  }

  const list = await get('/api/plugins')
  const bar = await get('/api/global-scripts/script-buttons')
  for (const example of EXAMPLES) {
    const plugin = list.find(one => one.name === example.name)
    assert.ok(plugin.on)
    const scripts = bar.page.filter(script => script.plugin === plugin.id)
    assert.equal(scripts.length, 1)
    assert.equal(scripts[0].name, `${example.name}/${(await readExample(example.file)).scripts[0].name}`)
    assert.deepEqual(scripts[0].buttons, example.buttons)
  }

  // What the guide says is refused.
  const refused = async json => (await send('/api/plugins/import', { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })).status
  assert.equal(await refused({ format: 'cicatavern-plugin', version: 1, name: '空的', scripts: [], pages: {} }), 400)
  assert.equal(await refused({ format: 'tavern-helper', name: '别的格式', scripts: [{ name: 'a', content: '1' }] }), 400)
  assert.equal((await send('/api/plugins/import', { filename: 'x.json', data: Buffer.from('{ 不是 JSON').toString('base64') })).status, 400)
})
