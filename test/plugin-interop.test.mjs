// CicaTavern.plugins (web/plugin-interop.js, plans/80 第三段): two plugins from files, one telling the other something and
// asking it for something, in the app itself; and a file's `provides`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { cleanPluginFile, PLUGIN_FORMAT, pluginNeedsApp, providesOf, scanPlugin } from '../server/plugins.mjs'
import { readPluginBytes } from '../server/workshop/checks.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const plugin = (name, content, more = {}) => ({
  format: PLUGIN_FORMAT, version: 1, name, about: '', pages: {},
  scripts: [{ type: 'script', enabled: true, name: '主程序', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }], ...more,
})
const TELL = "const tell = (...said) => parent.postMessage({ tell: said }, '*');"

async function start(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-interop-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    await page?.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  await app.store.saveSettings({ privacyNotice: 1 })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const install = async (json, on = true) => {
    const { id } = await upload('/api/plugins/import', json)
    if (on) await send(`/api/plugins/${id}`, { on: true }, 'PUT')
    return id
  }
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。', extensions: {} } })
  await send('/api/chats', { cardId: card.id })
  const open = async () => {
    page = await openPage('about:blank')
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: "window.told = {}; addEventListener('message', e => { if (e.data?.tell) told[e.data.tell[0]] = e.data.tell[1] })" })
    await page.cdp('Page.navigate', { url: base + '/?mute' })
    await page.until('document.documentElement.dataset.edition')
    await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
    return page
  }
  return { send, install, open }
}

test('two plugins: found, told, asked; each refusal by its code; from is the app\'s word', { skip, timeout: 90000 }, async t => {
  const { send, install, open } = await start(t)
  // It comes up after the other has asked (the first request waits for it).
  const contacts = await install(plugin('通讯器', `${TELL}
    setTimeout(() => {
      CicaTavern.plugins.handle('contacts.list', async ({ data, from, type }) => ({ people: ['掌柜', '小二'].slice(0, data.most), asked: from, type }))
      CicaTavern.plugins.handle('contacts.wrong', () => { throw new Error('通讯录是空的') })
      CicaTavern.plugins.handle('contacts.slow', () => new Promise(() => {}))
    }, 600)
    CicaTavern.plugins.on('forge.saved', event => { tell('heard', event); CicaTavern.plugins.emit('contacts.changed', { n: event.data.n + 1 }) })
    CicaTavern.plugins.on('contacts.changed', event => tell('own', event))
  `, { release: { id: 'pocket-comm', version: '1.2.0' }, provides: [
    { type: 'contacts.list', about: '联系人' }, { type: 'contacts.wrong' }, { type: 'contacts.slow' }, { type: 'contacts.quiet' }, { type: 'contacts.changed', about: '联系人变了' },
  ] }))
  await install(plugin('没开的', "CicaTavern.plugins.on('x', () => {})", { release: { id: 'off' }, provides: [{ type: 'x' }] }), false)
  const forge = await install(plugin('工坊', `${TELL}
    const code = promise => promise.then(value => ({ value }), error => ({ code: error.code, message: error.message }))
    const ask = (...args) => code(CicaTavern.plugins.request(...args))
    CicaTavern.plugins.on('contacts.changed', event => tell('back', event))
    ;(async () => {
      tell('first', await ask('pocket-comm', 'contacts.list', { most: 1 }))
      const [other] = await CicaTavern.plugins.list()
      tell('list', await CicaTavern.plugins.list())
      tell('byId', await ask(other.id, 'contacts.list', { most: 2 }))
      tell('undeclared', await ask('pocket-comm', 'contacts.delete'))
      tell('off', await ask('off', 'x'))
      tell('failed', await ask('pocket-comm', 'contacts.wrong'))
      tell('emit', await code(CicaTavern.plugins.emit('forge.saved', { n: 1 })))
      tell('emitUndeclared', await code(CicaTavern.plugins.emit('forge.other')))
      tell('big', await ask('pocket-comm', 'contacts.list', 'x'.repeat(1000001)))
      tell('timeout', await ask('pocket-comm', 'contacts.slow', null, { timeout: 500 }))
      tell('quiet', await ask('pocket-comm', 'contacts.quiet'))
      tell('end', true)
      tell('gone', await ask('pocket-comm', 'contacts.slow', null, { timeout: 60000 }))
    })().catch(error => tell('end', String(error)))
  `, { provides: [{ type: 'forge.saved', about: '新存了一个角色' }] }))
  const page = await open()
  await page.until('told.end', 30000)
  const told = await page.evaluate('told')
  assert.equal(told.end, true)
  const from = { id: forge, name: '工坊', item: '' }
  assert.deepEqual(told.first, { value: { people: ['掌柜'], asked: from, type: 'contacts.list' } })
  assert.deepEqual(told.list, [{ id: contacts, name: '通讯器', item: 'pocket-comm', version: '1.2.0', provides: [
    { type: 'contacts.list', about: '联系人' }, { type: 'contacts.wrong', about: '' }, { type: 'contacts.slow', about: '' }, { type: 'contacts.quiet', about: '' }, { type: 'contacts.changed', about: '联系人变了' },
  ] }])
  assert.deepEqual(told.byId.value.people, ['掌柜', '小二'])
  assert.deepEqual(['undeclared', 'off', 'failed', 'emitUndeclared', 'big', 'timeout', 'quiet'].map(name => told[name].code), ['not-provided', 'unavailable', 'failed', 'not-provided', 'too-big', 'timeout', 'no-handler'])
  assert.equal(told.failed.message, '通讯录是空的')
  assert.deepEqual(told.heard, { type: 'forge.saved', data: { n: 1 }, from })
  assert.deepEqual(told.back, { type: 'contacts.changed', data: { n: 2 }, from: { id: contacts, name: '通讯器', item: 'pocket-comm' } })
  assert.equal(told.own, undefined, 'its own news is not told to itself')
  // Switched off while it is asked: said at once, not at the end of the wait.
  await page.clickWhen("document.querySelector('#open-settings')")
  await page.clickWhen("[...document.querySelectorAll('[data-panel=\"more\"] button')].find(one => one.textContent.trim().startsWith('插件'))")
  const row = "[...document.querySelectorAll('.plugins-dialog li.plugin')].find(one => one.textContent.includes('通讯器'))"
  await page.clickWhen(`${row}?.querySelector('.plugin-head .switch')`)
  await page.until('told.gone', 15000)
  assert.equal(await page.evaluate('told.gone.code'), 'unavailable')
  // What it gives the others is said where the player reads what it can do.
  await page.until(`${row}?.textContent.includes('给别的插件用：联系人、contacts.wrong')`)
  const { plugins } = await send('/api/global-scripts', undefined, 'GET')
  assert.deepEqual(plugins.find(one => one.id === forge).uses, ['plugins'])
})

test('a file\'s provides: kept, exported, declared as plugins, needs 4.0.0; written wrong, said and passed over', async () => {
  const provides = [{ type: 'contacts.list', about: ' 联系人 ' }]
  const file = cleanPluginFile(plugin('通讯器', 'console.log(1)', { provides }))
  assert.deepEqual(file.provides, [{ type: 'contacts.list', about: '联系人' }])
  assert.deepEqual(scanPlugin(file).uses, ['plugins'])
  assert.equal(pluginNeedsApp(file, scanPlugin(file).uses).app, '4.0.0')
  assert.deepEqual(scanPlugin(cleanPluginFile(plugin('问的', "CicaTavern?.plugins.request('a', 'b')"))).uses, ['plugins'])
  assert.deepEqual(scanPlugin(cleanPluginFile(plugin('自己的', "CicaTavern.plugin.post(1)"))).uses, [])
  assert.equal(cleanPluginFile(plugin('没有', 'console.log(1)')).provides, undefined)
  const wrong = providesOf({ provides: [{ type: '联系人' }, { type: 'a.b' }, { type: 'a.b', about: '重复' }, 'x', null] })
  assert.deepEqual(wrong.provides, [{ type: 'a.b', about: '' }])
  assert.equal(wrong.problems.length, 3)
  assert.equal(providesOf({ provides: {} }).problems.length, 1)
  assert.equal(providesOf({ provides: Array.from({ length: 40 }, (_, i) => ({ type: `a${i}` })) }).provides.length, 32)
  const report = {}
  readPluginBytes(Buffer.from(JSON.stringify(plugin('错的', '1', { provides: [{}] }))), report)
  assert.equal(report.providesProblems.length, 1)
})
