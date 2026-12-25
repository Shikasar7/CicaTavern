// 最近运行 (plans/74 第 6 节): how long a plugin's request hooks took in the last turn they ran in, stage by stage, and
// what came of each; shown in the plugin's fold and copied for its author without names, chat or a script's own words.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createServer } from 'node:http'
import { createApp } from '../server/http.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { createRunTimes } from '../server/transport-times.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const pluginFile = (name, content, extra = {}) => ({ format: PLUGIN_FORMAT, version: 1, name, about: '', ...extra, scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })

test('a run keeps the last turn of each plugin; calls past the most kept are counted', () => {
  const times = createRunTimes({ hookMs: 1500, turnMs: 3000 })
  const budget = { spent: 0 }
  assert.equal(times.of('p'), null)
  const run = times.begin('p', { round: 3, budget, plugins: 2, load: null })
  run.read(1.234, { chat: new Map([['a', '一二三'], ['b', '四']]) })
  for (let i = 0; i < 26; i++) run.call('beforeRequest', 1500)
  budget.spent = 40
  const kept = times.of('p')
  assert.deepEqual([kept.round, kept.spent, kept.calls.length, kept.left, kept.load], [3, 40, 24, 2, null])
  assert.deepEqual(kept.read, { ms: 1.2, rows: 2, chars: 4 })
  times.begin('p', { round: 4, budget: { spent: 0 }, plugins: 1, load: null }).read(2, null)
  assert.deepEqual([times.of('p').round, times.of('p').calls, times.of('p').read], [4, [], { ms: 2, failed: true }])
})

async function setup(t) {
  const model = createServer(async (req, res) => {
    for await (const _ of req);
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content: '雨落。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const dataRoot = await mkdtemp(path.join(tmpdir(), 'tavern-times-'))
  const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
  const listening = await app.listen({ port: 0 })
  t.after(async () => {
    model.closeAllConnections()
    model.close()
    app.network.stop()
    listening.closeAllConnections?.()
    listening.close()
    await rm(dataRoot, { recursive: true, force: true, maxRetries: 5 })
  })
  const root = `http://127.0.0.1:${listening.address().port}`
  const send = (p, body, method = 'POST') => fetch(root + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })
  const json = async (...args) => (await send(...args)).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  const provider = await json('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await send('/api/settings', { model: `${provider.id}/writer`, autoFillChoices: false }, 'PUT')
  const install = async (name, content, extra) => {
    const plugin = await json('/api/plugins/import', { filename: 'p.json', data: Buffer.from(JSON.stringify(pluginFile(name, content, extra))).toString('base64') })
    await send(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')
    await send(`/api/plugins/${plugin.id}/transport`, { decision: 'allow' }, 'PUT')
    return plugin.id
  }
  const { id: cardId } = await json('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v3', spec_version: '3.0', data: { name: '雨夜', description: '夜里', first_mes: '你好。', extensions: {} } })).toString('base64') })
  let chat = await json('/api/chats', { cardId })
  const turn = async input => {
    assert.match(await (await send(`/api/chats/${chat.id}/turn`, { parentId: chat.path.at(-1).id, input })).text(), /"type":"done"/)
    chat = await json(`/api/chats/${chat.id}`, undefined, 'GET')
  }
  const last = async id => (await json(`/api/plugins/${id}/last-run`, undefined, 'GET')).run
  return { root, install, turn, last, send }
}

const register = hooks => `CicaTavern.transport.register({ ${hooks} })`

test('each stage and what came of it, for every plugin of the turn', async t => {
  const { install, turn, last, send } = await setup(t)
  const adds = await install('加一句', register("beforeRequest: ctx => ({ system: ctx.system + '！' }), afterResponse: () => null"))
  const wrong = await install('格式不对', register('beforeRequest: () => ({ system: 5 })'))
  const throws = await install('抛错', register("beforeRequest: () => { throw new Error('秘密的报错') }"))
  assert.equal(await last(adds), null, 'nothing yet')
  assert.equal((await send('/api/plugins/none/last-run', undefined, 'GET')).status, 404)
  await turn('走吧')
  const run = await last(adds)
  assert.deepEqual([run.round, run.engine, run.plugins, run.limits, run.load.scripts, run.load.failed, run.load.short], [1, 'wasm', 3, { hook: 1500, turn: 3000 }, 1, 0, false])
  assert.deepEqual(run.calls.map(row => [row.hook, row.status]), [['beforeRequest', 'changed'], ['afterResponse', 'same']])
  assert.ok(run.calls.every(row => [row.in, row.run, row.out].every(ms => typeof ms === 'number' && ms >= 0)))
  assert.deepEqual([run.read.rows, run.read.chars], [0, 0])
  assert.equal((await last(wrong)).calls[0].status, 'refused')
  const failed = await last(throws)
  assert.equal(failed.calls[0].status, 'failed')
  assert.doesNotMatch(JSON.stringify(failed), /秘密|抛错/)
  await turn('再走')
  assert.deepEqual([(await last(adds)).round, (await last(adds)).load], [2, null], 'its sandbox was there already')
})

test('a hook cut off, and one never called for want of time', async t => {
  const { install, turn, last } = await setup(t)
  const loop = register('priority: 1, beforeRequest: () => { for (;;); }')
  const slow = [await install('死循环一', loop), await install('死循环二', loop)]
  const late = await install('排在后面', register('priority: 2, beforeRequest: () => null'))
  await turn('走吧')
  assert.deepEqual([(await last(slow[0])).calls[0].status, (await last(slow[1])).calls[0].status], ['timeout', 'timeout'])
  const run = await last(late)
  assert.equal(run.calls[0].status, 'spent')
  assert.equal(run.calls[0].run, null, 'not measured: it did not run')
  assert.ok(run.spent >= 3000 && run.calls[0].before >= 3000, JSON.stringify(run))
})

test('最近运行 in the plugin\'s fold, and what is copied (in a browser, a phone)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  const { root, install, turn } = await setup(t)
  await install('记忆小本', register("beforeRequest: ctx => ({ system: ctx.system + '！' })"), { release: { id: 'xiaoben', version: '1.2.0' } })
  const page = await openPage(`${root}/?mute`, { width: 390, height: 844 })
  t.after(() => page.close())
  await page.evaluate("window.__copied = []; navigator.clipboard.writeText = async text => { window.__copied.push(text) }; true")
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=\"more\"] button')].find(b => b.textContent.trim().startsWith('插件'))")
  await page.clickWhen("document.querySelector('.plugins-dialog[open] li.plugin .plugin-fold-toggle')")
  await page.clickWhen("document.querySelector('.plugins-dialog li.plugin.open .plugin-run > summary')")
  await page.until("document.querySelector('.plugin-run-body')?.textContent.includes('还没有改写过请求')")
  await turn('走吧')
  await page.clickWhen("[...document.querySelectorAll('.plugin-run button')].find(b => b.textContent === '刷新')")
  await page.until("document.querySelector('.plugin-run dl')?.textContent.includes('发出请求前')")
  const shown = await page.evaluate("document.querySelector('.plugin-run dl').textContent")
  assert.match(shown, /第 1 轮[\s\S]*WebAssembly 沙盒[\s\S]*\/ 3000 毫秒，1 个插件共用[\s\S]*改了内容/)
  assert.equal(await page.evaluate("(() => { const box = document.querySelector('.plugins-dialog'); return box.scrollWidth <= box.clientWidth })()"), true, 'nothing wider than the phone')
  if (process.env.SCREENSHOTS) {
    await page.evaluate("document.querySelector('.plugin-run').scrollIntoView({ block: 'center' }); true")
    await writeFile(path.join(process.env.SCREENSHOTS, 'plugin-times.png'), await page.screenshot())
  }
  await page.clickWhen("[...document.querySelectorAll('.plugin-run button')].find(b => b.textContent === '复制诊断')")
  const copied = await page.until('window.__copied[0]')
  assert.match(copied, /^CicaTavern 4\.[\s\S]*插件版本：1\.2\.0[\s\S]*发出请求前：/)
  assert.doesNotMatch(copied, /记忆小本|雨夜|走吧/)
})
