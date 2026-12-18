// 更新发布更方便, the first part (plans/44): a file dropped on the window is taken for what it is (a plugin was made into an
// empty card by its name alone); a new version of a plugin is known by its name without the version and put in its place
// when the player says so, with the file's name; what it had kept stays (its frames' storage and batches, its switch, its
// permissions, its scripts' storage on chats and their variables in the browser, all of them once kept by a key with its
// name in it); and 撤销 brings the old one back.
process.env.CARD_SCRIPTS_FIRE_MS = '400'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileKind, pluginBase, versionIn } from '../web/shared/file-kind.js'
import { browserPath, openPage } from './browser-page.mjs'

const { createApp } = await import('../server/http.mjs')
const { PLUGIN_FORMAT } = await import('../server/plugins.mjs')

const scriptOf = (name, content, data = {}) => ({ type: 'script', enabled: true, name, id: name, content, info: '', button: { enabled: true, buttons: [] }, data })
const pluginOf = (name, scripts = [scriptOf('s', 'let n = 0')], pages = {}) => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', scripts, pages })
const b64 = json => Buffer.from(typeof json === 'string' ? json : JSON.stringify(json)).toString('base64')

async function tavern(t, { model = false } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-plugin-replace-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  let modelServer = null
  t.after(async () => {
    modelServer?.closeAllConnections()
    modelServer?.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (pathname, method = 'GET', body) => {
    const res = await fetch(base + pathname, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const text = await res.text()
    return { status: res.status, body: text.startsWith('{') || text.startsWith('[') ? JSON.parse(text) : text }
  }
  const ok = async (...args) => {
    const answer = await call(...args)
    assert.ok(answer.status < 300, `${args[0]} → ${answer.status} ${JSON.stringify(answer.body)}`)
    return answer.body
  }
  await app.store.saveSettings({ privacyNotice: 1 })
  if (model) {
    modelServer = createServer(async (req, res) => {
      for await (const _ of req);
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: '她点头。\n<UpdateVariable><JSONPatch>[{"op":"replace","path":"/心情","value":"好"}]</JSONPatch></UpdateVariable>' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
    })
    await new Promise(resolve => modelServer.listen(0, '127.0.0.1', resolve))
    const provider = await ok('/api/providers', 'POST', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${modelServer.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
    await ok('/api/settings', 'PUT', { model: `${provider.id}/writer` })
  }
  const upload = (json, more = {}) => call('/api/plugins/import', 'POST', { filename: 'p.json', data: b64(json), ...more })
  const card = async (name = '卡甲') => ok('/api/cards/import', 'POST', { filename: 'c.json', data: b64({ spec: 'chara_card_v2', data: { name, first_mes: '蝉鸣。\n<initvar>\n心情: 平\n</initvar>', extensions: {} } }) })
  const turn = async chat => {
    const latest = await ok(`/api/chats/${chat.id}`)
    const { body } = await call(`/api/chats/${chat.id}/turn`, 'POST', { parentId: latest.path.at(-1).id, input: '你好' })
    assert.match(String(body), /"type":"done"/)
    return ok(`/api/chats/${chat.id}`)
  }
  return { app, base, root, call, ok, upload, card, turn }
}

test('a plugin\'s name without its version, and the version in a name', () => {
  for (const name of ['背包面板 0.40', '背包面板0.41', '背包面板 v0.41', '背包面板-V1.2.0', '背包面板 (2)', '背包面板（新版）', '背包面板 v0.41（新版）', '背包面板_0.41.0', ' 背包面板 ']) assert.equal(pluginBase(name), '背包面板', name)
  // An English name with its version right after it (a v and a dot): the same plugin.
  for (const name of ['BagV1.2.0', 'BagV1.3.0', 'Bagv1.3', 'Bag v1.3.0', 'Bag-1.3.0']) assert.equal(pluginBase(name), 'bag', name)
  // A number that is the name's own stays; a name that is all version goes by nothing.
  for (const [name, base] of [['骰子 20', '骰子 20'], ['D20', 'd20'], ['Web3', 'web3'], ['Dev3', 'dev3'], ['DevV3', 'devv3'], ['', '']]) assert.equal(pluginBase(name), base, name)
  for (const [name, version] of [['背包面板 0.41', '0.41.0'], ['bag-v1.2.3.cicaplugin.json', '1.2.3'], ['观测v3', '3.0.0'], ['背包面板 (2)', ''], ['骰子 20', ''], ['2026-12-16', ''], ['背包面板（v2.1 五维版）', '2.1.0']]) assert.equal(versionIn(name), version, name)
})

test('what a file is: by its format, then by its shape; anything with one field of a card is a card', () => {
  const kinds = {
    plugin: pluginOf('甲'), palette: { format: 'cicatavern-palette', name: 'a' }, look: { format: 'cicatavern-look', name: 'a' }, genre: { format: 'cicatavern-genre', name: 'a' },
    'author-key': { format: 'cicatavern-author-key', name: 'a', description: 'x' }, providers: { format: 'agent-tavern-providers' }, 'plugin-storage': { format: 'cicatavern-plugin-storage' },
    newer: { format: 'cicatavern-something-new', name: 'a', description: 'x' }, scripts: scriptOf('脚本', 'x'), style: { name: '文风', content: '白描' },
    worldbook: { name: 'b', entries: {} }, regex: { scriptName: 'r', findRegex: '/a/g', replaceString: '' }, preset: { prompts: [] }, unknown: { name: '什么' },
  }
  for (const [kind, json] of Object.entries(kinds)) assert.equal(fileKind(json), kind, kind)
  // A 文风 with a description of itself is still a 文风; with a card's own field beside, a card.
  assert.equal(fileKind({ name: 'Writer', content: '实际文风内容', description: '文风说明' }), 'style')
  assert.equal(fileKind({ name: 'Writer', text: '实际文风内容', description: '文风说明' }), 'style')
  assert.equal(fileKind({ name: 'Writer', content: '实际文风内容', description: '一个人。', first_mes: '你好' }), 'card')
  for (const json of [null, 1, 'x', [], {}, [1], { name: 'x', version: 2, values: [] }]) assert.equal(fileKind(json), 'unknown', JSON.stringify(json))
  for (const json of [{ spec: 'chara_card_v3', data: {} }, { data: { name: 'a' } }, { name: 'a', description: '' }, { name: 'a', first_mes: '你好' }, { name: 'a', personality: 'x', entries: {} , first_mes: '' }, { char_name: 'a' }, { name: 'a', scenario: 's' }]) assert.equal(fileKind(json), 'card', JSON.stringify(json))
})

test('no file that is not a card becomes an empty card; the old cards come in as before', async t => {
  const { call, ok } = await tavern(t)
  const key = { format: 'cicatavern-author-key', version: 1, name: '钥匙', data: 'SECRET-PART-OF-THE-KEY' }
  for (const [name, json, says] of [['背包.json', pluginOf('背包面板 0.41'), /插件/], ['色.json', { format: 'cicatavern-palette', name: '配色' }, /界面配色/], ['观.json', { format: 'cicatavern-look', name: '外观' }, /状态栏外观/], ['题.json', { format: 'cicatavern-genre', name: '题材' }, /题材包/], ['钥匙.json', key, /作者钥匙/], ['别的.json', { name: '什么都不是', version: 3 }, /没有角色卡的内容/]]) {
    for (const route of ['inspect', 'import']) {
      const answer = await call(`/api/cards/${route}`, 'POST', { filename: name, data: b64(json) })
      assert.equal(answer.status, 400, `${name} ${route}`)
      assert.match(answer.body.error, says)
      assert.ok(!answer.body.error.includes('SECRET'), 'nothing of the key is said')
    }
  }
  assert.equal((await ok('/api/cards')).filter(card => !card.direct).length, 0, 'no card made')
  const imported = async json => ok('/api/cards/import', 'POST', { filename: 'c.json', data: b64(json) })
  assert.equal((await imported({ name: '老卡', first_mes: '你好。' })).name, '老卡')
  assert.equal((await imported({ name: '只有简介', description: '一个人。' })).name, '只有简介')
  assert.equal((await imported({ kind: 'card', raw: { name: '工作区', personality: '静' } })).name, '工作区')
  const old = await imported({ char_name: '更老的卡', char_persona: '话不多。', char_greeting: '……', world_scenario: '雨夜', example_dialogue: 'A' })
  const detail = await ok(`/api/cards/${old.id}`)
  assert.equal(old.name, '更老的卡')
  assert.match(JSON.stringify(detail), /话不多/)
})

test('a new version under a new name: found without its version, what it can do more said as the scan finds it; never replaced by itself', async t => {
  const { ok, upload } = await tavern(t)
  const first = (await upload(pluginOf('背包面板 0.40'))).body
  const other = (await upload(pluginOf('背包面板 (2)'))).body
  await upload(pluginOf('骰子'))
  const next = pluginOf('背包面板 0.41', [scriptOf('s', "fetch('https://bag.example/x')")], { panel: { title: '', html: '<p>面板</p>' } })
  const check = (await upload(next, { check: true })).body
  assert.equal(check.same, null)
  assert.equal(check.name, '背包面板 0.41')
  assert.deepEqual(check.matches.map(one => [one.id, one.name, one.by]), [[first.id, '背包面板 0.40', 'version'], [other.id, '背包面板 (2)', 'version']], 'both offered, neither chosen')
  assert.equal((await ok('/api/plugins')).length, 3, 'nothing put in')
  // The same name comes first, and alone.
  assert.deepEqual((await upload(pluginOf('背包面板 0.40'), { check: true })).body.matches.map(one => [one.id, one.by]), [[first.id, 'name']])
  const replaced = (await upload(next, { replace: first.id })).body
  const found = (await ok('/api/plugins')).find(one => one.id === first.id)
  assert.deepEqual(check.matches[0].more, { uses: found.uses, hosts: found.hosts }, 'what was listed is what the scan found')
  assert.deepEqual([replaced.name, replaced.was, replaced.on], ['背包面板 0.41', '背包面板 0.40', false])
  // Picked (从文件更新…): that one, whatever it is called.
  assert.deepEqual((await upload(pluginOf('完全不同'), { check: true, replace: other.id })).body.matches.map(one => [one.id, one.by]), [[other.id, 'picked']])
  assert.equal((await upload(pluginOf('完全不同'), { replace: other.id })).body.name, '完全不同')
  // A name someone else has: a free one is found.
  assert.equal((await upload(pluginOf('骰子'), { replace: other.id })).body.name, '骰子 (2)')
})

test('replaced and renamed: the frames\' storage, the batches, the switch, the permissions and the scripts\' storage on a chat are all still its own; 撤销 brings name, code, switch and permissions back', async t => {
  const { app, ok, call, upload, card, turn, root } = await tavern(t, { model: true })
  const counting = by => scriptOf('计数', `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { const n = Number(localStorage.getItem('n') || 0) + ${by}; localStorage.setItem('n', String(n)); variables.stat_data.计数 = n })`)
  const chat = await ok('/api/chats', 'POST', { cardId: (await card()).id })
  const plugin = (await upload(pluginOf('计数器 0.40', [counting(1)], { settings: { title: '', html: '<p>设置</p>' } }))).body
  await ok(`/api/plugins/${plugin.id}`, 'PUT', { on: true })
  const owner = `plugin:${plugin.id}`
  await ok('/api/frame-storage/change', 'POST', { owner, changes: [{ op: 'set', key: '设置', value: '深色' }] })
  await ok(`/api/plugins/${plugin.id}/storage`, 'POST', { op: 'write', chat: chat.id, entries: [['格子1', '铁剑']] })
  await ok('/api/global-scripts/permissions', 'PUT', { plugin: plugin.id, kind: 'generate', decision: 'allow' })
  assert.equal((await turn(chat)).path.at(-1).state.计数, 1)

  const kept = async () => {
    const store = await ok(`/api/frame-storage/owner?owner=${encodeURIComponent(owner)}`)
    const batch = await ok(`/api/plugins/${plugin.id}/storage`, 'POST', { op: 'read', chat: chat.id })
    return { local: store.data, batch: batch.entries, generate: await generate() }
  }
  const generate = async () => (await app.store.getGlobalScripts()).scriptPermissions?.byPlugin?.[plugin.id]?.generate
  const before = await kept()
  assert.deepEqual(before, { local: { 设置: '深色' }, batch: [['格子1', '铁剑']], generate: 'allow' })
  const replaced = (await upload(pluginOf('计数器 0.41', [counting(10)], { settings: { title: '', html: '<p>新设置</p>' } }), { replace: plugin.id })).body
  assert.deepEqual([replaced.name, replaced.on, replaced.turnedOff ?? false], ['计数器 0.41', true, false])
  assert.deepEqual(await kept(), before)
  assert.equal((await turn(chat)).path.at(-1).state.计数, 11, 'what its script had counted on the chat is still there')
  assert.deepEqual((await ok('/api/global-scripts')).helperList.map(one => one.name), ['计数器 0.41/计数'])
  // Renamed once more, its script too (by its version): still.
  const named = (script, name) => ({ ...script, name })
  const again = (await upload(pluginOf('行囊', [named(counting(100), '计数 v2'), scriptOf('别的', 'let b = 1')]), { replace: plugin.id })).body
  assert.equal((await turn(chat)).path.at(-1).state.计数, 111)
  // Its first name is nobody else's while it is here: neither a plugin's nor a script of the player's (what is under it is its own).
  assert.equal((await upload(pluginOf('计数器 0.40'))).body.name, '计数器 0.40 (2)')
  const script = await ok('/api/global-scripts', 'POST', { filename: 's.json', data: b64(scriptOf('计数器 0.40/计数', 'x')) })
  assert.equal(script.renamed.length, 1)
  // Its file as it was made: none of what is only kept here.
  assert.ok(!JSON.stringify(await ok(`/api/plugins/${plugin.id}/file`)).includes('keptAs'))
  // Its backup is a plugin file: read in by hand, the version before comes in as one.
  const copy = JSON.parse(await readFile(path.join(root, 'plugin-backups', plugin.id, again.backup), 'utf8'))
  assert.equal((await upload(copy, { check: true })).body.name, '计数器 0.41')

  // One that can do more: off, asked again. 撤销: as it was before that.
  const more = (await upload(pluginOf('行囊 2.0', [scriptOf('计数', "fetch('https://bag.example/x')")]), { replace: plugin.id })).body
  assert.deepEqual([more.name, more.on, more.turnedOff, await generate()], ['行囊 2.0', false, true, undefined])
  assert.equal((await call(`/api/plugins/${plugin.id}/undo`, 'POST', { backup: again.backup })).status, 409, 'only the last replacement')
  const back = await ok(`/api/plugins/${plugin.id}/undo`, 'POST', { backup: more.backup })
  assert.deepEqual([back.name, back.on], ['行囊', true])
  assert.equal(await generate(), 'allow')
  assert.equal((await turn(chat)).path.at(-1).state.计数, 211)
  assert.equal((await call(`/api/plugins/${plugin.id}/undo`, 'POST', { backup: more.backup })).status, 404)

  // Refused since: 撤销 does not turn it into a yes; nor one the player switched off since on again.
  const last = (await upload(pluginOf('行囊 3.0', [counting(1)]), { replace: plugin.id })).body
  await ok(`/api/plugins/${plugin.id}`, 'PUT', { on: false })
  await ok('/api/global-scripts/permissions', 'PUT', { plugin: plugin.id, kind: 'generate', decision: 'deny' })
  const off = await ok(`/api/plugins/${plugin.id}/undo`, 'POST', { backup: last.backup })
  assert.deepEqual([off.name, off.on, await generate()], ['行囊', false, 'deny'])

  // At most three kept; gone with the plugin, and what it kept on the chat too.
  for (let i = 0; i < 5; i++) await upload(pluginOf(`行囊 4.${i}`, [counting(1)]), { replace: plugin.id })
  assert.equal((await readdir(path.join(root, 'plugin-backups', plugin.id))).length, 3)
  await ok(`/api/plugins/${plugin.id}`, 'DELETE')
  assert.deepEqual(await readdir(path.join(root, 'plugin-backups')), [])
})

test('variables the author shipped with a script: two of one name each start from their own; under a new plugin name what the chat has goes before what the new version ships', async t => {
  const { ok, upload, card, turn } = await tavern(t, { model: true })
  const adding = (name, as, from) => scriptOf(name, `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, variables => { const own = getVariables({ type: 'script' }); own.n = (own.n ?? 0) + 1; replaceVariables(own, { type: 'script' }); variables.stat_data.${as} = own.n })`, { n: from })
  const chat = await ok('/api/chats', 'POST', { cardId: (await card()).id })
  const twins = (await upload(pluginOf('双计数', [adding('计数', '甲', 10), adding('计数', '乙', 20)]))).body
  const plugin = (await upload(pluginOf('单计数 0.1', [adding('计数', '丙', 30)]))).body
  for (const { id } of [twins, plugin]) await ok(`/api/plugins/${id}`, 'PUT', { on: true })
  const counted = async () => {
    const { 甲, 乙, 丙 } = (await turn(chat)).path.at(-1).state
    return [甲, 乙, 丙]
  }
  assert.deepEqual(await counted(), [11, 21, 31])
  await upload(pluginOf('单计数 0.2', [adding('计数', '丙', 300)]), { replace: plugin.id })
  assert.deepEqual(await counted(), [12, 22, 32])
  // Two of one name do not change places, however often the plugin is replaced.
  for (const n of [1, 2]) {
    await upload(pluginOf(`双计数 0.${n}`, [adding('计数', '甲', 100), adding('计数', '乙', 200)]), { replace: twins.id })
    assert.deepEqual(await counted(), [12 + n, 22 + n, 32 + n])
  }
})

test('the scripts of a new version keep what the ones they follow had: by name, else by the name without its version when only one fits; never two under one', async () => {
  const { keptScriptNames } = await import('../server/plugins.mjs')
  const names = (next, old) => keptScriptNames(next.map(name => ({ name })), old.map(([own, kept = own]) => ({ own, kept })))
  assert.deepEqual(names(['甲', '乙'], [['乙'], ['甲']]), ['甲', '乙'])
  assert.deepEqual(names(['主程序 0.41', '样式'], [['主程序 0.40'], ['样式']]), ['主程序 0.40', '样式'])
  assert.deepEqual(names(['主程序 0.42'], [['主程序 0.41', '主程序 0.40']]), ['主程序 0.40'], 'from its first on')
  assert.deepEqual(names(['主程序 0.41'], [['主程序 0.40'], ['主程序 0.39']]), ['主程序 0.41'], 'two fit: neither guessed at')
  assert.deepEqual(names(['主程序 0.41', '主程序 0.42'], [['主程序 0.40']]), ['主程序 0.41', '主程序 0.42'])
  assert.deepEqual(names(['甲 0.2', '甲 0.1'], [['甲 0.2', '甲 0.1']]), ['甲 0.1', '甲 0.1 (2)'])
  assert.deepEqual(names(['新的'], []), ['新的'])
  assert.deepEqual(names(['甲', '甲'], [['甲', '甲'], ['甲', '甲 (2)']]), ['甲', '甲 (2)'], 'two of one name: in their order')
  assert.deepEqual(names(['甲'], [['甲', '甲'], ['甲', '甲 (2)']]), ['甲'])
})

test('another device with an older app passes on only what it knows: the first name is read back off the scripts', async t => {
  const { keptNameOf } = await import('../server/plugins.mjs')
  const { app, upload } = await tavern(t)
  const plugin = (await upload(pluginOf('甲 0.1'))).body
  await upload(pluginOf('甲 0.2'), { replace: plugin.id })
  const meta = await app.store.getGlobalScripts()
  const [{ keyName, ...record }] = meta.plugins
  assert.equal(keyName, '甲 0.1')
  assert.equal(keptNameOf(record, await app.store.getGlobalScriptTexts()), '甲 0.1')
})

// ─── in a browser ───
const drop = (selector, files) => `(() => {
  const transfer = new DataTransfer()
  for (const [name, text] of ${JSON.stringify(files)}) transfer.items.add(new File([text], name, { type: 'application/json' }))
  const at = document.querySelector(${JSON.stringify(selector)})
  for (const type of ['dragenter', 'dragover', 'drop']) at.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }))
  return true
})()`
const pressed = text => `[...document.querySelectorAll('dialog[open] button, #toast button')].find(b => (b.querySelector('b') ?? b).textContent === ${JSON.stringify(text)})`
const toast = "(document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent)"

test('dropped on the window: a plugin goes in as a plugin, its new version asks, replaces and can be undone; several at once are all told (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { base, ok, upload, card } = await tavern(t)
  const first = (await upload(pluginOf('背包面板 0.40', [scriptOf('s', "localStorage.setItem('ran', '1')")]))).body
  await ok(`/api/plugins/${first.id}`, 'PUT', { on: true })
  await ok('/api/chats', 'POST', { cardId: (await card()).id })
  const page = await openPage(`${base}/?mute`)
  t.after(() => page.close())
  // Its script's variables in this browser, under the name it had first.
  const VARS = 'agent-tavern:th-vars'
  const key = `plugin/${first.id}/背包面板 0.40/s`
  await page.evaluate(`localStorage.setItem(${JSON.stringify(VARS)}, JSON.stringify({ script: { ${JSON.stringify(key)}: { 格: 8 } } }))`)

  await page.until(drop('.app', [['背包面板 0.41.json', JSON.stringify(pluginOf('背包面板 0.41', [scriptOf('s', "localStorage.setItem('ran', '2')")]))]]))
  await page.until("document.querySelector('.plugin-replace[open] h2')?.textContent === '用「背包面板 0.41」换掉「背包面板 0.40」？'")
  assert.equal((await ok('/api/plugins'))[0].name, '背包面板 0.40', 'asked, nothing done yet')
  await page.clickWhen(pressed('替换，名字改成「背包面板 0.41」'))
  await page.until(`${toast}.includes('「背包面板 0.40」换成了「背包面板 0.41」')`)
  assert.deepEqual((await ok('/api/plugins')).map(one => [one.id, one.name, one.on]), [[first.id, '背包面板 0.41', true]])
  assert.deepEqual((await ok('/api/cards')).filter(one => !one.direct).map(one => one.name), ['卡甲'], 'no empty card')
  // Its window made again under the new name, the variables where they were.
  await page.until(`document.querySelector('iframe.script-frame[data-script=${JSON.stringify(key)}]') !== null`)
  assert.deepEqual(await page.evaluate(`JSON.parse(localStorage.getItem(${JSON.stringify(VARS)})).script`), { [key]: { 格: 8 } })
  await page.clickWhen(pressed('撤销'))
  await page.until(`${toast}.includes('已换回「背包面板 0.40」，开着')`)

  // Three at once: one unknown, one key, one palette: each told, the palette in.
  await page.until(drop('.app', [['谜.json', '{"name":"谜"}'], ['钥匙.json', JSON.stringify({ format: 'cicatavern-author-key', name: 'k', data: 'SECRET' })], ['坏的.json', '{'], ['书.json', JSON.stringify({ name: '江湖', entries: {} })]]))
  const said = await page.once(`${toast}.includes('已导入')`, toast)
  assert.match(said, /世界书「江湖」/)
  assert.match(said, /认不出「谜\.json」/)
  assert.match(said, /「钥匙\.json」是作者钥匙.*导入钥匙/)
  assert.match(said, /认不出「坏的\.json」/)
  assert.ok(!said.includes('SECRET'))
  assert.equal((await ok('/api/cards')).filter(one => !one.direct).length, 1)

  // 从文件更新…: dropped on the plugin's own row. Another kind of file: said, nothing touched. Another name: asked, then done.
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=\"more\"] button')].find(b => b.textContent.trim().startsWith('插件'))")
  await page.until("document.querySelector('.plugins-dialog[open] li.plugin') !== null")
  await page.clickWhen("document.querySelector('.plugins-dialog[open] .plugin-fold-toggle')")
  await page.until("[...document.querySelectorAll('.plugins-dialog[open] .plugin-tools button')].some(b => b.textContent === '从文件更新…')")
  await page.until(drop('.plugins-dialog li.plugin', [['卡.json', JSON.stringify({ name: '某人', description: 'x' })]]))
  await page.until(`${toast}.includes('「卡.json」是角色卡，不是插件。「背包面板 0.40」没有动')`)
  assert.equal((await ok('/api/cards')).filter(one => !one.direct).length, 1, 'the row took it, not the window')
  await page.until(drop('.plugins-dialog li.plugin', [['甲.json', JSON.stringify(pluginOf('行囊', [scriptOf('s', "fetch('https://bag.example/x')")]))]]))
  await page.until("document.querySelector('.plugin-replace[open] h2')?.textContent === '用「行囊」换掉「背包面板 0.40」？'")
  assert.match(await page.evaluate("document.querySelector('.plugin-replace[open] .ask-replace-more').textContent"), /连接网络.*bag\.example/)
  assert.equal(await page.evaluate(`Boolean(${pressed('另装一份')})`), false, 'the one to replace was picked')
  await page.clickWhen(pressed('取消'))
  await page.until("!document.querySelector('.plugin-replace[open]')")
  assert.equal((await ok('/api/plugins'))[0].name, '背包面板 0.40', 'closed: nothing done')
})
