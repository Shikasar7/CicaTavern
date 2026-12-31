// 专门复核 W1, W4 (plans/19-工坊代码审查): what a plugin writes into a chat (regex it adds or changes, a message, the
// variables) is kept as that plugin's, so the page holds it as the workshop's until the player trusts the plugin; and a
// list a script read before is never the way the workshop's regex becomes the chat's own.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { browserPath, openPage } from './browser-page.mjs'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'
import { cleanRegexChanges, contentOf, regexChanges, scriptFromTh, thRegex, withRegexChanges } from '../web/shared/regex.js'

const th = (id, find, replace, extra = {}) => ({ id, script_name: id, find_regex: find, replace_string: replace, trim_strings: [], source: { ai_output: true }, destination: { display: true, prompt: false }, enabled: true, ...extra })
const own = { id: 'bar', scriptName: 'bar', findRegex: '/x/', replaceString: '<div>bar</div>', trimStrings: [], placement: [2], disabled: false, markdownOnly: true, promptOnly: false, substituteRegex: 0, minDepth: null, maxDepth: null }

test('W1: what a plugin adds or changes carries it; written back unchanged by anyone else, it stays theirs', () => {
  const by = 'plugin:p1'
  const first = regexChanges([own], [thRegex(own), th('new', '/$/', '<div><script>x()</script></div>')], null, { own: true, by })
  assert.equal(first.added[0].by, by)
  const changed = regexChanges([own], [{ ...thRegex(own), replace_string: '<div><script>y()</script></div>' }], null, { own: true, by })
  assert.equal(changed.changed.bar.by, by)
  assert.equal(changed.changed.bar.replaceString, '<div><script>y()</script></div>')
  // A trusted script replacing the whole list as it read it (the plugin's additions and changes in it): still the plugin's.
  const read = withRegexChanges([own], { changed: changed.changed, added: first.added }).map(thRegex)
  const again = regexChanges([own], read, { changed: changed.changed, added: first.added }, { own: true })
  assert.equal(again.added[0].by, by)
  assert.equal(again.changed.bar.by, by)
  // Kept through the chat's own copy, and on what the page runs.
  const clean = cleanRegexChanges(again)
  assert.equal(clean.added[0].by, by)
  const shown = withRegexChanges([own], clean)
  assert.equal(shown.find(script => script.id === 'bar').by, by)
  assert.equal(shown.find(script => script.id === 'new').by, by)
  // Nothing but a plugin's own name stays as a writer.
  assert.equal(cleanRegexChanges({ changed: { bar: { disabled: true, by: 'card' } }, added: [] }).changed.bar.by, undefined)
})

test('W4: a list read while the workshop\'s 正则集 was attached does not take its regex in as the chat\'s own', () => {
  const workshop = new Set([contentOf({ findRegex: '/ws/', replaceString: '<div>ws</div>' })])
  const next = regexChanges([own], [thRegex(own), th('ws1', '/ws/', '<div>ws</div>'), th('mine', '/m/', 'M')], null, { own: true, workshop })
  assert.deepEqual(next.added.map(script => script.id), ['mine'])
})

// A workshop with one plugin; a card and a chat to write into.
const KEYS = newKeyPair()
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const pluginFile = Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '写手', about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content: "replaceTavernRegexes([])", info: '', button: { enabled: true, buttons: [] }, data: {} }] }))
const PLUGIN = { meta: { id: 'someone.writer', type: 'plugin', name: '写手', version: '1.0.0', rating: 'all', fileName: 'someone.writer-1.0.0.json', scripts: { read: true } }, bytes: pluginFile }

// A 正则集 from the workshop (第九次复核 X8).
const REGEX_SET = { meta: { id: 'someone.bar', type: 'regex', name: '状态栏', version: '1.0.0', rating: 'all', fileName: 'someone.bar-1.0.0.json' }, bytes: Buffer.from(JSON.stringify([{ id: 'ws1', scriptName: '状态栏', findRegex: '/ws/', replaceString: '<div>ws</div>', placement: [2], markdownOnly: true }])) }

async function world(t, edition = 'release') {
  const files = buildSource({ items: [PLUGIN, REGEX_SET], privateKeyPem: KEYS.privateKeyPem, serial: 1 })
  const server = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-w1-'))
  const app = createApp({ dataRoot, proxy: 'off', edition, workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${server.address().port}` }] }] } })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const call = async (pathname, { method = 'GET', body } = {}) => {
    const res = await fetch(`${root}${pathname}`, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, body: await res.json() }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  return { call, root, dataRoot }
}

test('W1: the server keeps which plugin wrote a chat\'s regex, a message or its variables; a plugin from the workshop says its file', async t => {
  const { call } = await world(t)
  assert.equal((await call('/api/workshop/items/someone.writer/install', { method: 'POST', body: {} })).status, 200)
  const [plugin] = (await call('/api/plugins')).body
  const print = createHash('sha256').update(pluginFile).digest('hex')
  assert.equal(plugin.workshopPrint, print, 'the page trusts that file')
  assert.equal((await call('/api/global-scripts')).body.plugins[0].workshopPrint, print)
  assert.equal((await call('/api/global-scripts')).body.plugins[0].workshopItem, 'someone.writer', 'and which item it is, for the other plugins')
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  const by = `plugin:${plugin.id}`
  // Regex it adds.
  const regex = (await call(`/api/chats/${chat.id}/regexes`, { method: 'POST', body: { action: 'replace', list: [th('p', '/$/', '<div><script>1</script></div>')], option: { type: 'character' }, by } })).body
  assert.equal(regex.chat.regexChanges.added[0].by, by)
  // A message it writes (here the opening it puts in; a reply's edit goes the same way, PUT …/messages/:id).
  const opened = (await call(`/api/chats/${chat.id}/opening`, { method: 'POST', body: { text: '<div>它写的开场</div>', by } })).body
  assert.deepEqual(opened.path[0].pluginEdits, [by])
  // Its variables.
  await call(`/api/chats/${chat.id}/frame-vars`, { method: 'PUT', body: { set: { a: 1 }, by } })
  assert.deepEqual((await call(`/api/chats/${chat.id}`)).body.pluginVars, [by])
  // A writer it cannot tell is kept as plugin:unknown, held as a plugin's (第十四次复核 F6); nobody named, nothing.
  const other = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  await call(`/api/chats/${other.id}/frame-vars`, { method: 'PUT', body: { set: { a: 1 }, by: 'card' } })
  assert.deepEqual((await call(`/api/chats/${other.id}`)).body.pluginVars, ['plugin:unknown'])
  const third = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  await call(`/api/chats/${third.id}/frame-vars`, { method: 'PUT', body: { set: { a: 1 } } })
  assert.equal((await call(`/api/chats/${third.id}`)).body.pluginVars, undefined)
})

test('W1: the page holds what an untrusted workshop plugin wrote (source of app.js)', async () => {
  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  // Its regex left out of the trusted pass; its messages and, once it wrote variables, every page of the chat held.
  assert.match(app, /!\(script\.by && drop\.has\(script\.by\)\)/)
  assert.match(app, /\(source\.kind === 'plugin' \|\| source\.kind === 'unknown'\) && \(source\.vars \|\| source\.nodes\?\.has\(node\.id\)\)/)
  assert.match(app, /trustedFrames\.set\(node\.id, new Set\(\)\)/)
  // What a plugin's frame sends is said to be the plugin's, from the frame's owner.
  for (const handler of ['regexes', 'state', 'messages']) assert.match(app, new RegExp(`/api/chats/\\$\\{chatId\\}/${handler}[^\\n]*by: writersBody\\(context\\)`))
})

test('第九次复核 X1: what a plugin\'s frame writes with /setvar, /setglobalvar, /sendas carries the plugin (source of app.js)', async () => {
  const { readFileSync } = await import('node:fs')
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const start = app.indexOf('async function runFrameSlash(')
  const end = app.indexOf('async function hideFloors(', start)
  assert.ok(start >= 0 && end > start, 'check the boundaries of runFrameSlash before inspecting its handlers')
  const slash = app.slice(start, end)
  const calls = slash.match(/frameHandlers\.(chatVars|globalVars|createMessages|worldbook)\(\{ action: 'field'[^\n]*|frameHandlers\.(chatVars|globalVars|createMessages)\([^\n]*/g) ?? []
  for (const name of ['chatVars', 'globalVars', 'createMessages', 'worldbook']) {
    assert.ok(calls.some(call => call.startsWith('frameHandlers.' + name + '(')), name)
  }
  for (const call of calls) assert.match(call, /context\)/, call)
})

test('第九次复核 X2, X3: the server keeps which workshop plugin wrote the global variables, with its file; a plugin from a file is the player\'s', async t => {
  const { call } = await world(t)
  await call('/api/workshop/items/someone.writer/install', { method: 'POST', body: {} })
  const [workshopPlugin] = (await call('/api/plugins')).body
  const by = `plugin:${workshopPlugin.id}`
  // Written from a page (a plugin frame's setGlobal): kept on the server, said with every chat opened.
  const saved = (await call('/api/settings', { method: 'PUT', body: { globalVarsPatch: { set: { hp: 1 } }, by } })).body
  assert.deepEqual(saved.pluginWriters[by], { print: workshopPlugin.workshopPrint, globals: true })
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  assert.equal((await call(`/api/chats/${chat.id}`)).body.pluginWriters[by].globals, true)
  // A plugin from a file: the page never names it (writersBody), so nothing of it is kept; named straight to the server,
  // it is one the server cannot tell (第十四次复核 F6), never kept as the plugin itself.
  const fromFile = (await call('/api/plugins/import', { method: 'POST', body: { filename: 'p.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '我的', about: '', scripts: [] })).toString('base64') } })).body
  const mine = `plugin:${fromFile.id ?? fromFile.plugin?.id}`
  await call(`/api/chats/${chat.id}/frame-vars`, { method: 'PUT', body: { set: { a: 1 }, by: mine } })
  await call('/api/settings', { method: 'PUT', body: { globalVarsPatch: { set: { b: 1 } }, by: mine } })
  assert.deepEqual((await call(`/api/chats/${chat.id}`)).body.pluginVars, ['plugin:unknown'])
  assert.equal((await call('/api/settings')).body.pluginWriters[mine], undefined)
  const { readFileSync } = await import('node:fs')
  assert.match(readFileSync(new URL('../web/app.js', import.meta.url), 'utf8'), /pluginById\(by\.slice\('plugin:'\.length\)\)\?\.workshopPrint/)
  // The workshop one uninstalled: its file is still known, so what it wrote can be trusted.
  await call('/api/workshop/installed/someone.writer', { method: 'DELETE', body: {} })
  assert.equal((await call('/api/settings')).body.pluginWriters[by].print, workshopPlugin.workshopPrint)
})

test('第九次复核 X8: a workshop 正则集 deleted since still never becomes the chat\'s own when a list read before is written back', async t => {
  const { call } = await world(t)
  await call('/api/workshop/items/someone.bar/install', { method: 'POST', body: {} })
  const [set] = (await call('/api/regex')).body.sets
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  await call(`/api/regex/sets/${set.id}`, { method: 'DELETE' })
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  const answer = (await call(`/api/chats/${chat.id}/regexes`, { method: 'POST', body: { action: 'replace', list: [th('ws1', '/ws/', '<div>ws</div>'), th('mine', '/m/', 'M')], option: { type: 'character' } } })).body
  assert.deepEqual(answer.chat.regexChanges.added.map(script => script.id), ['mine'])
})

const choicePath = '/api/workshop/plugin-trust'
const marksPath = '/api/workshop/trust-marks'

test('device plugin trust: one migration, matching installed file only, no export to a desktop browser', async t => {
  const desktop = await world(t)
  assert.equal((await desktop.call(marksPath)).body.deviceTrust, undefined)
  assert.equal((await desktop.call(choicePath, { method: 'PUT', body: { migrate: {} } })).status, 404)
  const { call, dataRoot } = await world(t, 'android')
  await call('/api/workshop/items/someone.writer/install', { method: 'POST', body: {} })
  const [plugin] = (await call('/api/plugins')).body
  const key = 'plugin:' + plugin.id
  const print = plugin.workshopPrint
  const put = body => call(choicePath, { method: 'PUT', body })
  assert.equal((await call(marksPath)).body.deviceTrust.revision, 0)
  assert.deepEqual((await put({ migrate: { [key]: print, 'plugin:gone': print } })).body.choices, { [key]: print })
  assert.equal((await put({ key, print: '0'.repeat(64) })).status, 409)
  assert.equal((await put({ key: 'set:test', print })).status, 400)
  assert.equal((await put({ key: 'plugin:unknown-globals', print })).status, 400)
  assert.equal((await put({ key, print: 'chat' })).status, 400)
  assert.deepEqual((await put({ key, print: null })).body.choices, {})
  assert.deepEqual((await put({ migrate: { [key]: print } })).body.choices, {})
  assert.deepEqual((await call(marksPath)).body.deviceTrust.choices, {})
  assert.equal((await call('/api/settings')).body.deviceTrust, undefined)

  const dir = path.join(dataRoot, 'workshop')
  const file = 'device-plugin-trust.json'
  await writeFile(path.join(dir, file), '{"revision":')
  const repaired = (await call(marksPath)).body.deviceTrust
  assert.equal(repaired.reset, true)
  assert.ok(repaired.revision > 0)
  const backup = (await readdir(dir)).find(name => name.startsWith(file + '.bad-'))
  assert.equal(await readFile(path.join(dir, backup), 'utf8'), '{"revision":')
  assert.deepEqual((await put({ migrate: { [key]: print } })).body.choices, {})
  assert.deepEqual((await put({ key, print })).body.choices, { [key]: print })
  assert.deepEqual((await put({ key, print: null })).body.choices, {})
})

test('phone: plugin status page, trust, cold start at a different port, transient mark failure and recovery', { skip: !browserPath() && 'no browser' }, async t => {
  const { call, dataRoot, root } = await world(t, 'android')
  await call('/api/workshop/items/someone.writer/install', { method: 'POST', body: {} })
  const [plugin] = (await call('/api/plugins')).body
  const by = 'plugin:' + plugin.id
  const first = '<div id="status">Status</div><script>document.body.dataset.ready="yes"</script>'
  const data = writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: 'Tea', description: 'Test', first_mes: first, extensions: {} } }).toString('base64')
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'tea.png', data } })).body
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  const vars = body => call('/api/chats/' + chat.id + '/frame-vars', { method: 'PUT', body: { ...body, by } })
  await vars({ set: {}, unset: [] })
  assert.equal((await call('/api/chats/' + chat.id)).body.pluginVars, undefined)
  const saved = await call('/api/settings', { method: 'PUT', body: { globalVarsPatch: { set: {}, unset: [] }, by } })
  assert.ok(!saved.body.pluginWriters?.[by]?.globals)
  await vars({ set: { tea: 1 } })
  assert.deepEqual((await call('/api/chats/' + chat.id)).body.pluginVars, [by])
  const held = "!!document.querySelector('iframe[data-scripts-off]')"
  const active = "!!document.querySelector('iframe[data-key][sandbox*=allow-scripts]') && !document.querySelector('.regex-notice')"
  const page = await openPage(root)
  try {
    await page.until(held)
    await page.clickWhen("[...document.querySelectorAll('.regex-notice button')].find(b => b.textContent === '信任这个插件')")
    await page.until(active)
    assert.equal((await call(marksPath)).body.deviceTrust.choices[by], plugin.workshopPrint)
  } finally { await page.close() }

  // A fresh WebView and fresh server. The old socket remains bound to guarantee a different origin.
  const again = createApp({ dataRoot, proxy: 'off', edition: 'android' })
  const listening = await again.listen({ port: 0 })
  try {
    const next = await openPage('http://127.0.0.1:' + listening.address().port)
    try {
      await next.until(active)
      assert.equal(await next.evaluate("localStorage.getItem('agentTavernTrustedRegex')"), null)
      await next.evaluate(`(() => {
        const original = window.fetch
        window.__attempts = 0
        window.fetch = (url, init) => {
          if (url === '/api/workshop/trust-marks' && ++window.__attempts <= 2) return Promise.reject(new Error('resuming'))
          return original(url, init)
        }
        dispatchEvent(new Event('agentTavernWorkshopListed'))
      })()`)
      await next.until(held)
      await next.until('window.__attempts >= 3 && ' + active)
      assert.equal((await call(marksPath)).body.deviceTrust.choices[by], plugin.workshopPrint)
    } finally { await next.close() }
  } finally {
    again.network.stop()
    listening.closeAllConnections?.()
    listening.close()
  }
})

test('run_on_edit written through Tavern Helper is kept; a regex written back unchanged gains nothing', () => {
  const [plain] = [scriptFromTh({ id: 'a', script_name: '一', find_regex: '/x/g', replace_string: 'y' })]
  assert.equal(scriptFromTh({ ...thRegex(plain), run_on_edit: true }, plain).runOnEdit, true)
  assert.equal(scriptFromTh({ ...thRegex(plain), run_on_edit: false }, { ...plain, runOnEdit: true }).runOnEdit, false)
  assert.deepEqual(scriptFromTh(thRegex(plain), plain), plain)
})
