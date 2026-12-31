// CicaTavern.compaction (plans/91; web/plugin-compaction.js) in the app itself: a plugin's own frame writes the story
// archive with a model call of its own, from the 压缩 window and from run(); and every way it can go wrong leaves the
// chat as it was. What the server takes and refuses is in plugin-compaction.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath } from '../server/chats.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const END = '</' + 'script>'
// A panel that runs what the test sends it, as an author's page would hold it. The abilities it uses are named in it.
const RUNNER = uses => `<body><script>if (0) { ${uses} }
window.addEventListener('message', async event => {
  if (!event.data?.run) return
  const said = {}
  try { said.value = await (new Function('return (async () => {' + event.data.run + '})()'))() } catch (error) { said.code = error.code; said.error = error.message }
  parent.postMessage({ ran: event.data.n, said }, '*')
})
${END}</body>`
const WRITES = 'CicaTavern.compaction.provide(); CicaTavern.model.generate()'
const OWN = '插件写的存档：你在旧邮局遇见了林雪，她把祖母的怀表交给你保管。'.repeat(10)
const APP = `<剧情存档>\n${'应用写的存档：雪下了一整夜，你们约好一起去看海。'.repeat(12)}\n</剧情存档>`
// The guide's own example: the instruction to a model, a text cut short is no archive.
const EXAMPLE = `await CicaTavern.compaction.provide(async task => {
  window.task = task
  const { text, cut } = await CicaTavern.model.generate({ prompt: task.instruction + '【插件】' })
  if (cut) throw new Error('存档没写完')
  return text
})`

const PAGE = "window.asks = []; window.yes = true; window.confirm = text => { asks.push(text); return yes }; window.ran = {}; addEventListener('message', e => { if (e.data?.ran) ran[e.data.ran] = e.data.said }); 0"

async function start(t, { uses = WRITES, scripts = [], models = ['main'], auto = false, compactMs } = {}) {
  const asked = []
  const model = { gate: null, app: APP, own: OWN, cut: false }
  const server_ = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const request = JSON.parse(body)
    const words = request.messages.map(one => (typeof one.content === 'string' ? one.content : one.content.map(part => part.text ?? '').join('')))
    const own = words.at(-1).includes('【插件】')
    const archive = words.at(-1).includes('【暂停扮演：剧情存档】')
    const one = { words, own, archive, gone: false }
    asked.push(one)
    res.on('close', () => { one.gone = !res.writableFinished })
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    const send = content => res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`)
    const text = own ? model.own : archive ? model.app : '她点头。'
    send(text.slice(0, 5))
    if (own && model.gate) await model.gate
    send(text.slice(5))
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: own && model.cut ? 'length' : 'stop' }], usage: { prompt_tokens: auto ? 5000 : 30, completion_tokens: 5 } })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(done => server_.listen(0, '127.0.0.1', done))
  const root = await mkdtemp(path.join(tmpdir(), 'cica-compaction-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', ...(compactMs ? { compactMs } : {}) })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  let page
  t.after(async () => {
    await page?.close()
    server_.closeAllConnections(); server_.close()
    app.network?.stop(); server.closeAllConnections?.()
    await new Promise(done => server.close(done))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const provider = normalizeProvider({ name: '某家', api: 'openai-completions', baseURL: `http://127.0.0.1:${server_.address().port}/v1`, apiKey: 'sk-test', models: models.map(id => ({ id, label: '大模型' })) })
  await app.store.saveProviders([provider])
  await app.store.saveSettings({ privacyNotice: 1, model: `${provider.id}/main`, subscription: 'off', memory: { enabled: false }, autoContinue: false })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })
    const json = await answer.json()
    assert.ok(answer.ok, `${url}: ${json.error}`)
    return json
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。', extensions: {} } })
  const { id: chatId } = await send('/api/chats', { cardId: card.id })
  const read = () => app.store.getChat(chatId)
  const tip = async () => activePath(await read()).at(-1)
  const turn = async input => app.engine.runTurn(chatId, { parentId: (await tip()).id, input }, () => {})
  for (const input of ['收下怀表', '出门散步', '回家睡觉']) await turn(input)
  // 自动压缩: every turn comes to 5000 tokens, past the threshold from here on.
  if (auto) await app.store.saveSettings({ ...await app.store.getSettings(), autoFillChoices: false, compaction: { auto: true, percent: 30, windows: { [`${provider.id}/main`]: 1000 } } })
  let pluginId = null
  if (uses) {
    ({ id: pluginId } = await upload('/api/plugins/import', { format: PLUGIN_FORMAT, version: 1, name: '剧情手记', about: '', scripts: scripts.map((content, i) => ({ type: 'script', enabled: true, name: `s${i}`, id: `s${i}`, content, info: '', button: { enabled: true, buttons: [] }, data: {} })), pages: { panel: { title: '手记', html: RUNNER(uses) } } }))
    await send(`/api/plugins/${pluginId}`, { on: true }, 'PUT')
  }
  asked.length = 0
  page = await openPage(`${base}/?mute`, { width: 1280, height: 850 })
  await page.resize(1280, 850)
  await page.evaluate(PAGE)
  await page.click(`#card-list li[data-id="${card.id}"]`)
  await page.until("document.querySelector('#transcript').textContent.includes('回家睡觉')", 8000)
  const frame = `document.querySelector('iframe[data-card="plugin:${pluginId}"]:not([data-script])')`
  if (pluginId) await page.until(`!!${frame}`, 8000)
  if (pluginId || auto) {
    await new Promise(done => setTimeout(done, 800))
  }
  let n = 0
  const run = async (code, { wait = true } = {}) => {
    const own = ++n
    await page.evaluate(`${frame}.contentWindow.postMessage({ run: ${JSON.stringify(code)}, n: ${own} }, '*'); 0`)
    const done = async () => {
      await page.until(`!!ran[${own}]`, 9000)
      return JSON.parse(await page.evaluate(`JSON.stringify(ran[${own}])`))
    }
    return wait ? done() : { done }
  }
  const idle = () => page.until("!document.querySelector('#compact-chat').disabled", 9000)
  /** 压缩, its window up: who writes it, as listed and as picked. */
  const open = async () => {
    await idle()
    await page.click('#compact-chat')
    await page.until("document.querySelector('#compact-dialog').open", 5000)
    return JSON.parse(await page.evaluate("JSON.stringify((select => ({ value: select.value, plugins: [...select.querySelectorAll('optgroup option')].map(one => one.textContent), note: document.querySelector('#compact-model-note').textContent }))(document.querySelector('#compact-model')))"))
  }
  const go = () => page.click('#compact-dialog button[value=compact]')
  const failed = async () => {
    await page.until("document.querySelector('#compact-fail-dialog').open", 9000)
    return JSON.parse(await page.evaluate("JSON.stringify([document.querySelector('#compact-fail-text').textContent, !document.querySelector('#compact-fail-app').hidden])"))
  }
  const toastSays = text => page.until(`document.querySelector('.toast, #toast')?.textContent.includes(${JSON.stringify(text)})`, 9000)
  /** The model call that is number `at` in `asked`, once it is there: 正在调用模型 is up before it goes out. */
  const arrived = async at => {
    const until = Date.now() + 9000
    while (!asked[at] && Date.now() < until) await new Promise(done => setTimeout(done, 20))
    assert.ok(asked[at], 'the model was never asked')
    return asked[at]
  }
  /** The page opened again, on the same chat. */
  const reload = async words => {
    await page.evaluate('window.old = 1; location.reload(); 0')
    await page.until(`!window.old && document.querySelector('#transcript')?.textContent.includes(${JSON.stringify(words)}) && !!${frame}`, 15000)
    await page.evaluate(PAGE)
    await new Promise(done => setTimeout(done, 800))
  }
  return { app, page, run, asked, arrived, model, send, read, tip, turn, open, go, failed, toastSays, idle, reload, pluginId, cardId: card.id, frame, hold: () => { let free; model.gate = new Promise(done => { free = done }); return () => { model.gate = null; free() } } }
}

test('a plugin writes the archive: picked in the window, its own model call goes through meanwhile, and the chat says who wrote it', { skip, timeout: 90000 }, async t => {
  const { page, run, asked, open, go, tip, toastSays, pluginId, idle, turn, hold } = await start(t)
  // Before it says so, the window is as it always was.
  assert.deepEqual((await open()).plugins, [])
  // Put away and up again at once: that it was closed is told a moment later, and is not about the new one.
  await page.evaluate("document.querySelector('#compact-dialog button[value=cancel]').click(); document.querySelector('#compact-chat').click(); new Promise(done => setTimeout(done, 200))")
  assert.equal(await page.evaluate("document.querySelector('#compact-dialog').open"), true)
  await page.click('#compact-dialog button[value=cancel]')
  await run(EXAMPLE)
  const window_ = await open()
  assert.deepEqual([window_.value, window_.plugins], [`plugin:${pluginId}`, ['剧情手记']])
  assert.match(window_.note, /由插件来写/)
  const free = hold()
  await go()
  await toastSays('正在调用模型')
  // Dismiss the notice, not the call: clicking the message itself would stop it.
  await page.click('#toast .toast-close')
  assert.equal(await page.evaluate("document.querySelector('#toast').hidden"), true)
  assert.equal(await page.evaluate("!document.querySelector('#stop').hidden"), true)
  assert.equal((await tip()).compaction, undefined)
  free()
  await toastSays('已压缩：前 3 轮')
  const { compaction } = await tip()
  assert.deepEqual([compaction.summary, compaction.by, compaction.model], [OWN, { id: pluginId, name: '剧情手记' }, null])
  assert.match(await page.evaluate("document.querySelector('.compaction-note').textContent"), /由插件「剧情手记」写的/)
  assert.equal(asked.length, 1, 'one call, the plugin\'s; asked of the player once')
  assert.equal(await page.evaluate('asks.length'), 1)
  const task = (await run('const { signal, ...rest } = window.task; return { ...rest, aborted: signal.aborted }')).value
  assert.deepEqual([task.by, task.opening, task.archive, task.memory, task.aborted, task.turns.map(one => one.user)], ['player', '雨还在下。', null, null, false, ['收下怀表', '出门散步', '回家睡觉']])
  assert.ok(!('base' in task))
  await page.click('.compaction-note button')
  await page.until("document.querySelector('#recap-dialog').open", 5000)
  assert.match(await page.evaluate("document.querySelector('#recap-meta').textContent"), /插件「剧情手记」写的/)
  await page.evaluate("document.querySelector('#recap-dialog').close(); 0")
  // 重写这份存档: the plugin's model reads the story, not the archive it is to replace.
  asked.length = 0
  await open()
  await go()
  await toastSays('已压缩：前 3 轮')
  await idle()
  const sent = asked[0].words.join('\n')
  assert.ok(sent.includes('收下怀表') && !sent.includes('插件写的存档'), 'the story before the old archive')
  // Not while writing one again, the archive is what the model has of the story.
  await run("await CicaTavern.model.generate({ prompt: '问一句' })")
  assert.ok(asked.at(-1).words.join('\n').includes('插件写的存档') && !asked.at(-1).words.join('\n').includes('<玩家输入>\n收下怀表'))
  // The next turn goes on from it.
  await turn('天亮了')
  assert.match(asked.at(-1).words.at(-1), /<剧情存档>\n插件写的存档/)
})

test('a throw, a text too short, one cut short and a stop each leave the chat as it was; the app writes it when asked, or when the plugin leaves it', { skip, timeout: 120000 }, async t => {
  const { page, run, asked, arrived, model, read, tip, open, go, failed, toastSays, idle, hold } = await start(t)
  const before = JSON.stringify(await read())
  const same = async why => assert.equal(JSON.stringify(await read()), before, why)
  const fails = async (code, words) => {
    if (code) await run(code)
    await open()
    await go()
    const [text, canApp] = await failed()
    assert.match(text, words)
    assert.equal(canApp, true)
    await same(String(words))
  }
  const cancel = () => page.click('#compact-fail-dialog button[value=cancel]')
  await fails("await CicaTavern.compaction.provide(() => { throw new Error('名册坏了') })", /^插件「剧情手记」没有写成剧情存档：名册坏了$/)
  await cancel()
  await fails('await CicaTavern.compaction.provide(() => 7)', /没有写成剧情存档：.*要返回存档的文字/)
  await cancel()
  await fails("await CicaTavern.compaction.provide(() => '抱歉，我不能写这个。')", /插件写的剧情存档太短：只有 10 字，至少要 200 字/)
  await cancel()
  model.cut = true
  await fails(EXAMPLE, /没有写成剧情存档：存档没写完$/)
  await cancel()
  model.cut = false
  // The player's no to its model calls is the plugin's to tell.
  assert.equal(await page.evaluate('asks.length'), 1)

  // Stopped while its model writes: the call ends, the plugin hears it, nothing is written then or later.
  const free = hold()
  await run(EXAMPLE.replace('window.task = task', "window.task = task; window.heard = false; task.signal.addEventListener('abort', () => { window.heard = true })"))
  await open()
  const first = asked.length
  await go()
  await toastSays('正在调用模型')
  const call = await arrived(first)
  await page.click('#stop')
  await toastSays('已停止压缩，什么都没改')
  await idle()
  assert.equal((await run('return window.heard')).value, true)
  for (let i = 0; i < 100 && !call.gone; i++) await new Promise(done => setTimeout(done, 20))
  assert.equal(call.gone, true, 'the model is no longer billed')
  free()
  await new Promise(done => setTimeout(done, 500))
  assert.equal(await page.evaluate("document.querySelector('#compact-fail-dialog').open"), false)
  await same('stopped')
  // The same by the notice of its model call.
  const again = hold()
  await open()
  const second = asked.length
  await go()
  await toastSays('正在调用模型')
  await arrived(second)
  await page.evaluate("[...document.querySelectorAll('.toast, #toast')].find(one => one.textContent.includes('正在调用模型')).click(); 0")
  await toastSays('已停止压缩，什么都没改')
  again()
  await same('stopped by the notice')

  // 让应用来写.
  await fails("await CicaTavern.compaction.provide(() => { throw new Error('名册坏了') })", /名册坏了/)
  const calls = asked.length
  await page.click('#compact-fail-app')
  await toastSays('已压缩：前 3 轮')
  assert.deepEqual([(await tip()).compaction.by, asked.length - calls, asked.at(-1).archive], [undefined, 1, true])
  assert.match((await tip()).compaction.summary, /^应用写的存档/)
  assert.ok(!(await page.evaluate("document.querySelector('.compaction-note').textContent")).includes('插件'))
  // One that leaves it (null): the app writes it straight on, no window between.
  await run('window.asked = 0; await CicaTavern.compaction.provide(() => { window.asked++; return null })')
  await open()
  await go()
  await toastSays('已压缩：前 3 轮')
  await idle()
  assert.deepEqual([(await run('return window.asked')).value, (await tip()).compaction.by, asked.length - calls], [1, undefined, 2])
})

test('played on elsewhere while the plugin wrote: the late archive is refused; its frame gone, or another chat opened, ends the wait', { skip, timeout: 90000 }, async t => {
  const { page, run, read, tip, turn, open, go, failed, toastSays, idle, hold, frame, send, cardId, asked, arrived, reload } = await start(t)
  await send('/api/chats', { cardId })
  await run(EXAMPLE)
  const free = hold()
  await open()
  await go()
  await toastSays('正在调用模型')
  await turn('另一台设备上又写了一轮')
  const played = JSON.stringify(await read())
  free()
  await toastSays('插件写存档时剧情变了，这次没有写入')
  await idle()
  assert.equal(JSON.stringify(await read()), played)
  assert.equal(await page.evaluate("document.querySelector('#compact-fail-dialog').open"), false)

  // Half way its page is loaded again.
  await run('await CicaTavern.compaction.provide(() => new Promise(() => {}))')
  await open()
  await go()
  await toastSays('正在写剧情存档')
  await page.evaluate(`${frame}.remove(); 0`)
  const [text] = await failed()
  assert.match(text, /没有写成剧情存档：它关掉或重新加载了/)
  await page.click('#compact-fail-dialog button[value=cancel]')
  assert.equal((await tip()).compaction, undefined)
  assert.equal(JSON.stringify(await read()), played)

  // Another chat opened: what the plugin asks from then on would be of that one.
  await reload('另一台设备上又写了一轮')
  await run(EXAMPLE)
  const free2 = hold()
  await open()
  const before = asked.length
  await go()
  await toastSays('正在调用模型')
  const call = await arrived(before)
  await page.click('#chat-list li:not(.active) .item-main')
  await toastSays('插件「剧情手记」没有写成剧情存档：对话已切换，什么都没改')
  for (let i = 0; i < 100 && !call.gone; i++) await new Promise(done => setTimeout(done, 20))
  assert.equal(call.gone, true)
  free2()
  await new Promise(done => setTimeout(done, 300))
  assert.equal(await page.evaluate("document.querySelector('#compact-fail-dialog').open"), false)
  assert.equal(JSON.stringify(await read()), played)
})

test('run(): by the plugin itself, or by the app on the player\'s word; what it refuses says why', { skip, timeout: 90000 }, async t => {
  const { page, run, asked, tip, toastSays, idle, send, pluginId, turn, reload } = await start(t)
  // Nothing of its own: the app's model, asked of the player first.
  await page.evaluate('yes = false; 0')
  assert.equal((await run('return CicaTavern.compaction.run()')).code, 'not-allowed')
  assert.deepEqual([asked.length, (await tip()).compaction], [0, undefined])
  await send('/api/global-scripts/permissions', { plugin: pluginId, kind: 'generate', decision: 'allow' }, 'PUT')
  await reload('回家睡觉')
  const byApp = await run('return CicaTavern.compaction.run()')
  assert.deepEqual([byApp.value?.turns, byApp.value?.by, byApp.value?.chars], [3, null, (await tip()).compaction.summary.length], byApp.error)
  assert.equal((await run('return CicaTavern.compaction.run()')).code, 'too-few')
  await turn('天亮了')
  await turn('雨停了')
  await reload('雨停了')
  // Its own failing is told to it, and no window comes up.
  await run("window.remove = await CicaTavern.compaction.provide(() => '太短')")
  assert.equal((await run('return CicaTavern.compaction.run()')).code, 'too-short')
  assert.equal(await page.evaluate("document.querySelector('#compact-fail-dialog').open"), false)
  await idle()
  await run(`await CicaTavern.compaction.provide(task => { window.by = task.by; return ${JSON.stringify(OWN)} })`)
  const calls = asked.length
  const own = await run('return CicaTavern.compaction.run()')
  assert.deepEqual(own.value, { turns: 5, chars: OWN.length, by: '剧情手记' }, own.error)
  assert.deepEqual([(await run('return window.by')).value, asked.length], ['plugin', calls])
  await toastSays('已压缩：前 5 轮')
  // Taken back: the one put in its place since stays, then its own goes.
  await run('window.remove()')
  assert.deepEqual(await page.evaluate("document.querySelector('#compact-chat').disabled"), false)
  assert.equal((await run('await window.remove(); return 1')).value, 1)
})

test('run() left to the app takes the ability to call a model', { skip, timeout: 60000 }, async t => {
  const { run, asked, tip } = await start(t, { uses: 'CicaTavern.compaction.run()' })
  assert.equal((await run('return CicaTavern.compaction.run()')).code, 'undeclared')
  // Left to it by the plugin's own is the same: no way round the question.
  await run('await CicaTavern.compaction.provide(() => null)')
  assert.equal((await run('return CicaTavern.compaction.run()')).code, 'undeclared')
  assert.deepEqual([asked.length, (await tip()).compaction], [0, undefined])
})

test('a script that listens for `compacted` writes archives on the page; the ability turned off, the app writes them again', { skip, timeout: 90000 }, async t => {
  const listens = `eventOn('compacted', () => {}); CicaTavern.compaction.provide(task => task.turns.length + '轮。' + ${JSON.stringify(OWN)})`
  const { page, run, open, go, toastSays, tip, asked, send, pluginId, reload } = await start(t, { uses: 'CicaTavern.compaction.run()', scripts: [listens] })
  // Its frame starts by itself, later on a busy computer.
  let window_ = await open()
  for (let i = 0; i < 20 && !window_.plugins.length; i++) {
    await page.click('#compact-dialog button[value=cancel]')
    await new Promise(done => setTimeout(done, 200))
    window_ = await open()
  }
  assert.deepEqual(window_.plugins, ['剧情手记'], 'the script runs here as well')
  await go()
  await toastSays('已压缩：前 3 轮')
  assert.deepEqual([(await tip()).compaction.summary, asked.length], [`3轮。${OWN}`, 0])
  await send(`/api/plugins/${pluginId}/abilities`, { code: 'compact', on: false }, 'PUT')
  await reload('回家睡觉')
  assert.equal((await run('return CicaTavern.compaction.run()')).code, 'not-allowed')
  assert.deepEqual((await open()).plugins, [])
})

test('the plugin asks for one itself while the 压缩 window is open: it writes once, the button there says to wait', { skip, timeout: 60000 }, async t => {
  const { page, run, open, go, tip, toastSays } = await start(t)
  await run(`window.asked = 0; await CicaTavern.compaction.provide(() => { window.asked++; return new Promise(done => { window.finish = () => done(${JSON.stringify(OWN)}) }) })`)
  await open()
  const own = await run('return CicaTavern.compaction.run()', { wait: false })
  await toastSays('正在写剧情存档')
  await go()
  await toastSays('正在生成，稍后再试')
  // The notice is up before the story has come from the server, and the plugin is asked with it.
  assert.equal((await run('for (let i = 0; i < 100 && !window.finish; i++) await new Promise(done => setTimeout(done, 20)); return window.asked')).value, 1)
  assert.equal(await page.evaluate("!document.querySelector('#stop').hidden"), true, 'the one under way can still be stopped')
  await run('window.finish()')
  assert.deepEqual((await own.done()).value, { turns: 3, chars: OWN.length, by: '剧情手记' })
  assert.equal((await tip()).compaction.summary, OWN)
})

test('changing the model: what is said before the compaction names the plugin that will write it', { skip, timeout: 60000 }, async t => {
  const { page, run, turn, reload } = await start(t, { models: ['main', 'two'] })
  for (const input of ['四', '五', '六']) await turn(input)
  await reload('六')
  const change = async () => {
    await page.evaluate("(select => { select.value = [...select.options].find(one => one.value.endsWith('/two')).value; select.dispatchEvent(new Event('change')) })(document.querySelector('#chat-model')); 0")
    await page.until("document.querySelector('#switch-dialog').open", 5000)
    const text = await page.evaluate("document.querySelector('#switch-text').textContent")
    await page.click('#switch-dialog button[value=cancel]')
    return text
  }
  assert.match(await change(), /存档由现在这个模型来写/)
  await run('await CicaTavern.compaction.provide(() => null)')
  const text = await change()
  assert.ok(text.includes('存档由插件「剧情手记」来写') && !text.includes('现在这个模型'), text)
})

test('no plugin that writes archives: compacted as before, by the same one request', { skip, timeout: 60000 }, async t => {
  const { page, open, go, toastSays, tip, asked } = await start(t, { uses: null })
  await page.evaluate("window.sent = []; const old = window.fetch; window.fetch = (url, init) => { if (/\\/compact/.test(url) && init?.method === 'POST') sent.push([url.split('/').pop(), init.body]); return old(url, init) }; 0")
  const window_ = await open()
  assert.deepEqual([window_.value, window_.plugins], ['', []])
  await go()
  await toastSays('已压缩：前 3 轮')
  const { compaction } = await tip()
  assert.match(compaction.summary, /^应用写的存档/)
  assert.ok(!('by' in compaction))
  assert.deepEqual([asked.length, JSON.parse(await page.evaluate('JSON.stringify(sent)'))], [1, [['compact', '{}']]])
})

/** The page's own turns, and what the server told of them (the `type` of each event about a compaction, its words). */
async function turns(app) {
  const { page, asked, tip } = app
  await page.evaluate(`window.heard = []; window.bodies = []
    const parse = JSON.parse; JSON.parse = (...args) => { const e = parse(...args); if (/^compact/.test(e?.type ?? '') && String(args[0]).startsWith('{"type":')) heard.push(e); return e }
    const old = window.fetch; window.fetch = (url, init) => { if (String(url).endsWith('/turn')) bodies.push(parse(init.body)); return old(url, init) }; 0`)
  const begin = input => page.evaluate(`document.querySelector('#input').value = ${JSON.stringify(input)}; document.querySelector('#composer').requestSubmit(); 0`)
  const say = async input => {
    const before = (await tip()).id
    await page.evaluate('heard.length = 0; 0')
    await begin(input)
    await page.until(`document.querySelector('#stop').hidden && document.querySelector('#transcript').textContent.includes(${JSON.stringify(input)})`, 30000)
    assert.notEqual((await tip()).id, before, input)
  }
  // Each notice as it came: the next one takes its place at once with a model as quick as this.
  await page.evaluate("window.toasts = []; new MutationObserver(() => { const said = document.querySelector('#toast').textContent; if (said && toasts.at(-1) !== said) toasts.push(said) }).observe(document.querySelector('#toast'), { childList: true, subtree: true, characterData: true }); 0")
  const told = words => page.until(`toasts.some(one => one.includes(${JSON.stringify(words)}))`, 9000)
  /** Whether 正在调用模型 is still up. */
  const notice = () => page.evaluate("!document.querySelector('#toast').hidden && document.querySelector('#toast').textContent.includes('正在调用模型')")
  let n = 0
  /** A turn that is compacted first: one before it, so that there are two since the last time. */
  const over = async (doing = async () => {}) => {
    if (n++) await say(`闲聊${n}`)
    asked.length = 0
    const at = (await tip()).id
    const input = `动身${n}`
    await page.evaluate('heard.length = 0; 0')
    await begin(input)
    await doing()
    await app.idle()
    await page.until(`document.querySelector('#transcript').textContent.includes(${JSON.stringify(input)})`, 9000)
    const chat = await app.read()
    return {
      written: chat.nodes[at].compaction,
      asked: asked.map(one => (one.own ? 'plugin' : one.archive ? 'app' : 'story')),
      heard: JSON.parse(await page.evaluate("JSON.stringify(heard.map(e => [e.type, e.message ?? '']))")),
      words: asked.map(one => one.words.at(-1).slice(-300)),
      sent: Object.values(chat.nodes).filter(node => node.role === 'user' && node.text === input).length,
      replies: Object.values(chat.nodes).filter(node => node.role === 'assistant' && chat.nodes[node.parent]?.text === input).length,
    }
  }
  return { begin, say, over, told, notice }
}
const WAITS = "await CicaTavern.compaction.provide(task => new Promise((done, fail) => { window.task = task; window.finish = done; window.over = false; task.signal.addEventListener('abort', () => { window.over = true }) }))"

test('自动压缩: the turn waits for the plugin, whose archive goes in before it, and goes on from it; asked once, billed once', { skip, timeout: 90000 }, async t => {
  const app = await start(t, { auto: true })
  const { page, run, hold, toastSays, asked, pluginId, tip } = app
  const { over, told } = await turns(app)
  await run(EXAMPLE)
  const free = hold()
  const done = await over(async () => {
    await page.until("document.querySelector('.live-note')?.textContent.includes('插件「剧情手记」正在写剧情存档')", 9000)
    await toastSays('正在调用模型')
    free()
    await told('由插件「剧情手记」写的')
  })
  assert.deepEqual([done.written.summary, done.written.by, done.written.model], [OWN, { id: pluginId, name: '剧情手记' }, null])
  assert.deepEqual([done.asked, done.sent, done.replies], [['plugin', 'story'], 1, 1], JSON.stringify(done.words))
  assert.deepEqual(done.heard.map(([type]) => type), ['compacting', 'compact_request', 'compacted'])
  assert.match(asked.at(-1).words.at(-1), /<剧情存档>\n插件写的存档/)
  assert.deepEqual((await run('const { by, turns, archive } = window.task; return [by, turns.length, archive]')).value, ['auto', 3, null])
  assert.equal((await page.evaluate('bodies[0].compactor')), pluginId)
  assert.ok(await tip())
})

test('自动压缩: it throws, leaves it, writes too little, is cut short or never answers: the app\'s archive goes in, and the turn goes on once', { skip, timeout: 150000 }, async t => {
  const app = await start(t, { auto: true, compactMs: 2500 })
  const { page, run, model } = app
  const { over, told } = await turns(app)
  const byApp = (done, plugin = []) => {
    assert.deepEqual([done.written?.by, done.asked, done.sent, done.replies], [undefined, [...plugin, 'app', 'story'], 1, 1])
    assert.match(done.written.summary, /^应用写的存档/)
  }
  for (const [code, words, plugin] of [
    ["await CicaTavern.compaction.provide(() => { throw new Error('名册坏了') })", '名册坏了'],
    ["await CicaTavern.compaction.provide(() => '抱歉，我不能写这个。')", '插件写的剧情存档太短：只有 10 字'],
    [EXAMPLE, '存档没写完', ['plugin']],
  ]) {
    model.cut = true
    await run(code)
    const done = await over(() => told(`插件「剧情手记」这次没写成剧情存档，改由应用写：${words}`))
    byApp(done, plugin)
    assert.deepEqual(done.heard.map(([type]) => type), ['compacting', 'compact_request', 'compact_plugin_failed', 'compacted'])
  }
  model.cut = false
  await run('await CicaTavern.compaction.provide(() => null)')
  const left = await over()
  byApp(left)
  assert.deepEqual(left.heard.map(([type]) => type), ['compacting', 'compact_request', 'compacted'], 'left to the app: nothing failed')
  // Never: it is told to stop once the wait is over, and what it gives then goes nowhere.
  await run(WAITS)
  const late = await over(() => told('改由应用写：等了 3 秒还没写完'))
  byApp(late)
  assert.equal((await run('return window.over')).value, true)
  const kept = JSON.stringify(await app.read())
  await run(`window.finish(${JSON.stringify(OWN)})`)
  await new Promise(done => setTimeout(done, 300))
  assert.equal(JSON.stringify(await app.read()), kept)
  assert.equal(await page.evaluate("document.querySelector('#compact-fail-dialog').open"), false, 'no window comes up in a turn')
})

test('自动压缩: its frame gone, another chat opened, or the page closed while it writes: the app writes it and the turn goes on', { skip, timeout: 120000 }, async t => {
  const app = await start(t, { auto: true })
  const { page, run, frame, send, cardId, asked, read, tip, reload } = app
  await send('/api/chats', { cardId })
  let { begin, over, told, notice } = await turns(app)
  const waiting = () => page.until("document.querySelector('.live-note')?.textContent.includes('正在写剧情存档')", 9000)
  await run(WAITS)
  const gone = await over(async () => {
    await waiting()
    await page.evaluate(`${frame}.remove(); 0`)
    await told('改由应用写：它关掉或重新加载了')
  })
  assert.deepEqual([gone.written.by, gone.asked, gone.replies], [undefined, ['app', 'story'], 1])

  const ends = async (doing, input) => {
    const at = (await tip()).id
    asked.length = 0
    await begin(input)
    await waiting()
    await doing()
    for (let i = 0; i < 200 && (await tip()).id === at; i++) await new Promise(done => setTimeout(done, 50))
    const chat = await read()
    assert.notEqual((await tip()).id, at, input)
    assert.deepEqual([chat.nodes[at].compaction?.by, asked.map(one => (one.archive ? 'app' : 'story')), Object.values(chat.nodes).filter(node => node.text === input).length], [undefined, ['app', 'story'], 1], input)
    assert.match(chat.nodes[at].compaction.summary, /^应用写的存档/)
  }
  await reload('动身1')
  ;({ begin } = await turns(app))
  await app.turn('走走')
  await reload('走走')
  ;({ begin } = await turns(app))
  // Its model call ends there too, and the notice of it.
  await run(EXAMPLE)
  const free = app.hold()
  await ends(async () => {
    await told('正在调用模型')
    const call = await app.arrived(0)
    asked.shift()
    await page.click('#chat-list li:not(.active) .item-main')
    for (let i = 0; i < 100 && !call.gone; i++) await new Promise(done => setTimeout(done, 20))
    assert.deepEqual([call.own, call.gone], [true, true])
  }, '换个对话')
  free()
  assert.equal(await notice(), false)
  await app.turn('再走走')
  await page.click('#chat-list li:not(.active) .item-main')
  await page.until("document.querySelector('#transcript').textContent.includes('再走走')", 9000)
  await page.until(`!!${frame}`, 9000)
  await new Promise(done => setTimeout(done, 800))
  await run(WAITS)
  await ends(() => page.close(), '关掉页面')
})

test('自动压缩: 停止 stops the turn and the plugin both: nothing written, no other model asked, the words back in the box', { skip, timeout: 60000 }, async t => {
  const app = await start(t, { auto: true })
  const { page, run, hold, toastSays, asked, read, idle } = app
  const { begin, notice } = await turns(app)
  await run(EXAMPLE.replace('window.task = task', "window.task = task; window.heard = false; task.signal.addEventListener('abort', () => { window.heard = true })"))
  const before = JSON.stringify(await read())
  asked.length = 0
  const free = hold()
  await begin('动身')
  await toastSays('正在调用模型')
  const call = await app.arrived(0)
  await page.click('#stop')
  await idle()
  for (let i = 0; i < 100 && !call.gone; i++) await new Promise(done => setTimeout(done, 20))
  assert.equal(call.gone, true, 'the model is no longer billed')
  free()
  await new Promise(done => setTimeout(done, 500))
  assert.deepEqual([asked.length, (await run('return window.heard')).value], [1, true])
  assert.equal(await notice(), false, 'the notice of its model call goes with it')
  assert.equal(JSON.stringify(await read()), before)
  assert.equal(await page.evaluate("document.querySelector('#input').value"), '动身')
})

test('谁来写剧情存档 in the settings: the app, by the player\'s choice; the plugin again; none for a page without such a plugin', { skip, timeout: 120000 }, async t => {
  const app = await start(t, { auto: true })
  const { page, run, open, pluginId, asked, reload } = app
  let { over } = await turns(app)
  await run(EXAMPLE)
  const pick = async value => {
    await page.click('#open-settings')
    await page.until("document.querySelector('#settings-dialog').open && !!document.querySelector('[name=compactWriter]')", 9000)
    const was = JSON.parse(await page.evaluate("JSON.stringify((select => [select.value, [...select.options].map(one => one.textContent)])(document.querySelector('[name=compactWriter]')))"))
    await page.evaluate(`(select => { select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', { bubbles: true })) })(document.querySelector('[name=compactWriter]')); document.querySelector('#settings-form').requestSubmit?.(); 0`)
    return was
  }
  const saved = async id => {
    for (let i = 0; i < 100 && ((await app.app.store.getGlobalScripts()).compactor ?? null) !== id; i++) await new Promise(done => setTimeout(done, 50))
    assert.equal((await app.app.store.getGlobalScripts()).compactor ?? null, id)
    await page.evaluate("[...document.querySelectorAll('dialog[open]')].forEach(one => one.close()); 0")
  }
  assert.deepEqual(await pick('app'), ['any', ['由插件写（几个里用最后装的）', '应用自己', '插件「剧情手记」']])
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog button')].find(one => one.textContent === '保存')")
  await saved('')
  // Kept after the page is opened again; the plugin is still in the window, not picked.
  await reload('回家睡觉')
  await run(EXAMPLE)
  const window_ = await open()
  assert.deepEqual([window_.value, window_.plugins], ['', ['剧情手记']])
  await page.click('#compact-dialog button[value=cancel]')
  ;({ over } = await turns(app))
  const byApp = await over()
  assert.deepEqual([byApp.written.by, byApp.asked, byApp.heard.map(([type]) => type)], [undefined, ['app', 'story'], ['compacting', 'compacted']])
  assert.ok(!(await page.evaluate("bodies.some(one => 'compactor' in one)")))
  assert.deepEqual((await pick(`plugin:${pluginId}`))[0], 'app')
  await page.clickWhen("[...document.querySelectorAll('#settings-dialog button')].find(one => one.textContent === '保存')")
  await saved(pluginId)
  await reload('动身1')
  await run(EXAMPLE)
  ;({ over } = await turns(app))
  await app.turn('走走')
  await reload('走走')
  await run(EXAMPLE)
  ;({ over } = await turns(app))
  const byPlugin = await over()
  assert.deepEqual([byPlugin.written.by?.id, byPlugin.asked], [pluginId, ['plugin', 'story']])
  asked.length = 0
})

test('no plugin that writes archives: a turn compacted before it goes out as it always did', { skip, timeout: 60000 }, async t => {
  const app = await start(t, { auto: true, uses: null })
  const { over } = await turns(app)
  const done = await over()
  assert.deepEqual([done.written.by, done.asked, done.heard.map(([type]) => type)], [undefined, ['app', 'story'], ['compacting', 'compacted']])
  assert.deepEqual(JSON.parse(await app.page.evaluate("JSON.stringify(bodies.map(one => 'compactor' in one))")), [false])
  await app.page.click('#open-settings')
  await app.page.until("document.querySelector('#settings-dialog').open && !!document.querySelector('[name=compactPercent]')", 9000)
  assert.equal(await app.page.evaluate("Boolean(document.querySelector('[name=compactWriter]'))"), false)
})

test('a long SillyTavern chat brought in: the question names the plugin that will write the archive, and it does', { skip, timeout: 60000 }, async t => {
  const provides = `CicaTavern.compaction.provide(() => ${JSON.stringify(OWN)})`
  const app = await start(t, { uses: 'CicaTavern.compaction.run()', scripts: [provides] })
  const { page, asked, toastSays } = app
  const rows = [{ user_name: '我', character_name: '茶馆' }, { name: '茶馆', is_user: false, mes: '雨还在下。' }]
  for (let i = 0; i < 4; i++) rows.push({ name: '我', is_user: true, mes: `第${i}句` }, { name: '茶馆', is_user: false, mes: '长'.repeat(20000) })
  await page.evaluate(`(input => {
    const files = new DataTransfer()
    files.items.add(new File([${JSON.stringify(rows.map(row => JSON.stringify(row)).join('\n'))}], 'x.jsonl'))
    input.files = files.files
    input.dispatchEvent(new Event('change'))
  })(document.querySelector('#import-story')); 0`)
  await toastSays('已压缩：前 4 轮')
  const question = await page.evaluate("asks.find(one => one.includes('先压缩成剧情存档吗'))")
  assert.match(question, /存档由插件「剧情手记」来写/)
  assert.ok(!question.includes('大模型'))
  assert.equal(asked.length, 0, 'no model of the app\'s')
})
