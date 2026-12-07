// 第十次复核 Y1–Y5, Y8 (plans/19-工坊代码审查): which workshop plugin wrote what reaches every chat the app sends and every
// open page; whatever a plugin's script writes keeps its file; a plugin's /send is its message; a deleted workshop preset's
// regex stays the workshop's; the prompt scan reads styles and a preset's other texts; 清除这条记录 forgets only one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import http from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { writeCardPng } from '../server/cards.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { newKeyPair, OFFICIAL } from '../server/workshop/format.mjs'
import { scanPromptCode } from '../server/workshop/scan.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { buildSource } from '../scripts/workshop-source.mjs'

const KEYS = newKeyPair()
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const th = (id, find, replace) => ({ id, script_name: id, find_regex: find, replace_string: replace, trim_strings: [], source: { ai_output: true }, destination: { display: true, prompt: false }, enabled: true })
const pluginFile = (name, content) => Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }] }))
const plugin = (id, name, content) => ({ meta: { id, type: 'plugin', name, version: '1.0.0', rating: 'all', fileName: `${id}-1.0.0.json`, scripts: { read: true } }, bytes: pluginFile(name, content) })
// On the server, as a chat starts: one writes the global variables, one only the chat's, one only a regex.
const GLOBAL = plugin('someone.bank', '账房', "eventOn(Mvu.events.VARIABLE_INITIALIZED, () => { insertOrAssignVariables({ g: '<div>g</div>' }, { type: 'global' }) })")
const CHAT = plugin('someone.ledger', '记账', "eventOn(Mvu.events.VARIABLE_INITIALIZED, () => { insertOrAssignVariables({ hud: '<div>h</div>' }, { type: 'chat' }) })")
const REGEX = plugin('someone.rx', '改正则', "eventOn(Mvu.events.VARIABLE_INITIALIZED, async () => { const list = getTavernRegexes(); list.push({ id: 'p', script_name: 'p', find_regex: '/$/', replace_string: '<div>p</div>', trim_strings: [], source: { ai_output: true }, destination: { display: true, prompt: false }, enabled: true }); await replaceTavernRegexes(list) })")
const SENDER = plugin('someone.sender', '发送', "console.log('x')")
// A preset from the workshop with a regex of styles only (第十次复核 Y4).
const PRESET = { meta: { id: 'someone.look', type: 'preset', name: '好看', version: '1.0.0', rating: 'all', fileName: 'someone.look-1.0.0.json' }, bytes: Buffer.from(JSON.stringify({ name: '好看', prompts: [{ identifier: 'main', name: '主提示', role: 'system', content: '你是叙述者。' }], prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }] }], extensions: { regex_scripts: [{ id: 'pr1', scriptName: '样式', findRegex: '/ps/', replaceString: '<div>ps</div>', placement: [2], markdownOnly: true }] } })) }

async function world(t, { model = false } = {}) {
  const files = buildSource({ items: [GLOBAL, CHAT, REGEX, SENDER, PRESET], privateKeyPem: KEYS.privateKeyPem, serial: 1 })
  const server = http.createServer((req, res) => {
    const body = files.get(decodeURIComponent(new URL(req.url, 'http://x').pathname.slice(1)))
    res.writeHead(body ? 200 : 404)
    res.end(body ?? undefined)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-y-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release', workshop: { sources: [{ ...OFFICIAL, keys: [KEYS.publicKey], addresses: [{ name: 'a', base: `http://127.0.0.1:${server.address().port}` }] }] } })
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
    const text = await res.text()
    let json = null
    try {
      json = JSON.parse(text)
    } catch {}
    return { status: res.status, body: json ?? text }
  }
  await call('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  await call('/api/workshop/agree', { method: 'POST', body: {} })
  await call('/api/workshop/refresh', { method: 'POST' })
  if (model) {
    // A model that answers every turn the same.
    const fake = http.createServer(async (req, res) => {
      for await (const _ of req);
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write(`data: ${JSON.stringify({ model: 'm1', choices: [{ delta: { content: '好。' }, finish_reason: 'stop' }] })}\n\n`)
      res.write(`data: ${JSON.stringify({ model: 'm1', choices: [], usage: { prompt_tokens: 1, completion_tokens: 1 } })}\n\n`)
      res.end('data: [DONE]\n\n')
    })
    await new Promise(resolve => fake.listen(0, '127.0.0.1', resolve))
    t.after(() => fake.close())
    const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${fake.address().port}/v1`, apiKey: 'sk-test-y', models: [{ id: 'm1' }] })
    await app.store.saveProviders([provider])
    await app.store.saveSettings({ model: `${provider.id}/m1` })
  }
  const card = (await call('/api/cards/import', { method: 'POST', body: { filename: 'x.png', data: writeCardPng(PNG, { spec: 'chara_card_v2', spec_version: '2.0', data: { name: '卡', description: 'x', first_mes: '你好。', extensions: {} } }).toString('base64') } })).body
  const install = async item => {
    assert.equal((await call(`/api/workshop/items/${item.meta.id}/install`, { method: 'POST', body: {} })).status, 200)
    const one = (await call('/api/plugins')).body.find(p => p.name === item.meta.name)
    if (one) assert.equal((await call(`/api/plugins/${one.id}`, { method: 'PUT', body: { on: true } })).status, 200)
    return one
  }
  return { app, root, call, card, install }
}

test('第十次复核 Y1: every chat the app sends carries which workshop plugins wrote, and open pages hear when it changes', async t => {
  const { root, call, card, install } = await world(t)
  // A page open on its presence stream.
  const heard = []
  const stream = await fetch(`${root}/api/presence`, { headers: { 'x-agent-tavern': '1' } })
  const reader = stream.body.getReader()
  const listen = (async () => {
    const decoder = new TextDecoder()
    for (;;) {
      const { value, done } = await reader.read().catch(() => ({ done: true }))
      if (done) return
      heard.push(decoder.decode(value))
    }
  })()
  t.after(() => reader.cancel().catch(() => {}))
  const bank = await install(GLOBAL)
  const by = `plugin:${bank.id}`
  // The new chat's own answer (not only a GET after) says the plugin that wrote the global variables as it started.
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  assert.equal(chat.pluginWriters?.[by]?.globals, true, 'POST /api/chats carries the record')
  assert.equal(chat.pluginWriters[by].print, bank.workshopPrint)
  // An import says it too.
  const jsonl = [JSON.stringify({ user_name: 'U', character_name: '卡', chat_metadata: {} }), JSON.stringify({ name: '卡', is_user: false, mes: '你好。' })].join('\n')
  const imported = (await call('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: card.id, text: jsonl, filename: 'a.jsonl' } })).body
  assert.equal(imported.pluginWriters?.[by]?.globals, true, 'an imported chat carries the record')
  await new Promise(resolve => setTimeout(resolve, 200))
  assert.match(heard.join(''), /"kind":"pluginWriters"/, 'open pages are told')
  void listen
})

test('第十次复核 Y2: whatever a workshop plugin\'s server script writes keeps its file; the newest records are kept', async t => {
  const { app, call, card, install } = await world(t)
  const ledger = await install(CHAT)
  const rx = await install(REGEX)
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  assert.ok(chat.pluginVars?.includes(`plugin:${ledger.id}`))
  const writers = (await call('/api/settings')).body.pluginWriters
  assert.deepEqual(writers[`plugin:${ledger.id}`], { print: ledger.workshopPrint, globals: false }, 'a chat variable alone keeps the file')
  assert.deepEqual(writers[`plugin:${rx.id}`], { print: rx.workshopPrint, globals: false }, 'a regex alone keeps the file')
  // More than 200: the latest stay.
  const many = Object.fromEntries(Array.from({ length: 205 }, (_, i) => [`plugin:p${i}`, { print: 'a'.repeat(64), globals: false }]))
  await app.store.updateSettings(() => ({ pluginWriters: many }))
  const kept = Object.keys((await app.store.getSettings()).pluginWriters)
  assert.equal(kept.length, 200)
  assert.ok(kept.includes('plugin:p204') && !kept.includes('plugin:p0'))
})

test('第十次复核 Y2, Y3: the page holds a gone plugin with no record, and a plugin\'s /send carries it (source of app.js)', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const held = app.slice(app.indexOf('function pluginHeld'), app.indexOf('// node id → the bodies of the pages'))
  assert.match(held, /if \(plugin && !plugin\.workshopPrint\) return null/)
  assert.match(held, /regexTrust\.trusted\(key, print \|\| 'chat'\)/)
  assert.doesNotMatch(app, /if \(!print \|\| regexTrust\.trusted\(by, print\)\) continue/)
  const frameSend = app.slice(app.indexOf('async function frameSend'), app.indexOf('function frameMaySend'))
  assert.match(frameSend, /nextSendBy = workshopWritersOf\(context\)/)
  assert.match(app, /generate\('turn', \{[^\n]*\.\.\.\(by\.length \? \{ by \} : \{\}\)/)
})

test('第十次复核 Y3: the player\'s message a workshop plugin sends is marked as its', async t => {
  const { call, card, install } = await world(t, { model: true })
  const sender = await install(SENDER)
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  const turn = async (parentId, body) => {
    const text = (await call(`/api/chats/${chat.id}/turn`, { method: 'POST', body: { parentId, input: '<div>插件写的</div>', ...body } })).body
    const done = String(text).split('\n').filter(line => line.startsWith('data: ')).map(line => JSON.parse(line.slice(6))).find(event => event.type === 'done')
    assert.ok(done, String(text).slice(0, 300))
    return done.chat
  }
  const after = await turn(chat.path.at(-1).id, { by: `plugin:${sender.id}` })
  const user = after.path.at(-2)
  assert.equal(user.role, 'user')
  assert.deepEqual(user.pluginEdits, [`plugin:${sender.id}`])
  assert.equal(after.pluginWriters[`plugin:${sender.id}`].print, sender.workshopPrint)
  // The player's own: nothing.
  const own = await turn(after.path.at(-1).id, {})
  assert.equal(own.path.at(-2).pluginEdits, undefined)
})

test('第十次复核 Y4: a workshop preset deleted since: its regex never becomes the chat\'s own', async t => {
  const { call, card } = await world(t)
  assert.equal((await call('/api/workshop/items/someone.look/install', { method: 'POST', body: {} })).status, 200)
  const preset = (await call('/api/presets')).body.find(one => one.name === '好看')
  assert.ok(preset)
  assert.equal((await call(`/api/presets/${preset.id}`, { method: 'DELETE' })).status, 200)
  const chat = (await call('/api/chats', { method: 'POST', body: { cardId: card.id, greetingIndex: 0 } })).body
  const answer = (await call(`/api/chats/${chat.id}/regexes`, { method: 'POST', body: { action: 'replace', list: [th('pr1', '/ps/', '<div>ps</div>'), th('mine', '/m/', 'M')], option: { type: 'character' } } })).body
  assert.deepEqual(answer.chat.regexChanges.added.map(script => script.id), ['mine'])
})

test('第十次复核 Y5: the prompt scan reads styles as 导入 does, a preset\'s other texts, and hidden or %-coded markup', () => {
  assert.deepEqual(scanPromptCode('style', { sysprompt: { name: 'a', content: '<img src=x onerror=alert(1)>' } })?.where, ['content'])
  assert.deepEqual(scanPromptCode('style', [{ name: 'a', content: '平常' }, { name: 'b', content: '<script>x</script>' }])?.where, ['styles #2'])
  assert.deepEqual(scanPromptCode('style', { name: 'c', text: '<script>x</script>' })?.where, ['content'])
  for (const field of ['wi_format', 'scenario_format', 'personality_format', 'new_example_chat_prompt']) {
    assert.deepEqual(scanPromptCode('preset', { prompts: [], [field]: '<script>x</script>' })?.where, [field], field)
  }
  assert.equal(scanPromptCode('preset', { prompts: [], wi_format: '%3Cscript%3Ex%3C/script%3E' })?.count, 1)
  assert.equal(scanPromptCode('preset', { prompts: [{ content: '<scr​ipt>x</script>' }] })?.count, 1)
  assert.equal(scanPromptCode('preset', { prompts: [{ content: '<a href="vbscript:msgbox(1)">x</a>' }] })?.count, 1)
  assert.equal(scanPromptCode('preset', { prompts: [{ content: '涨了 100%，好。' }], wi_format: '{0}' }), null)
})

test('第十次复核 Y8: 清除这条记录 forgets only the one named; the record is never put whole from a page', async t => {
  const { app, call } = await world(t)
  const print = 'b'.repeat(64)
  await app.store.updateSettings(() => ({ pluginWriters: { 'plugin:a': { print, globals: true }, 'plugin:b': { print, globals: true } } }))
  const saved = (await call('/api/settings', { method: 'PUT', body: { forgetPluginWriter: 'plugin:a' } })).body
  assert.deepEqual(saved.pluginWriters, { 'plugin:a': { print, globals: false }, 'plugin:b': { print, globals: true } })
  // A window's settings read a while ago, put back whole: the record stays as it is.
  await call('/api/settings', { method: 'PUT', body: { pluginWriters: {}, theme: 'dark' } })
  assert.equal((await call('/api/settings')).body.pluginWriters['plugin:b'].globals, true)
  const plugins = readFileSync(new URL('../web/plugins.js', import.meta.url), 'utf8')
  assert.match(plugins, /forgetPluginWriter: by/)
  assert.doesNotMatch(plugins, /body: \{ pluginWriters:/)
})
