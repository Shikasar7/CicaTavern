// 插件的后台任务 on the page (web/plugin-background.js, plans/91): whether a plugin with tasks may call a model is asked
// once, before a turn goes out; its fold says how each task went and runs or stops one; what a task posts reaches the
// plugin's open frames, in its own chat only. The tasks themselves: background.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath } from '../server/chats.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import en from '../web/i18n/en.js'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const DIGEST = `CicaTavern.background.register({
  id: 'digest', title: '整理摘要', everyTurns: 1,
  async run(ctx) {
    const { text } = await CicaTavern.model.generate({ prompt: '总结' })
    await CicaTavern.plugin.post({ turn: ctx.turn, text })
  },
})
CicaTavern.background.register({
  id: 'news', title: '查今天的天气', everyTurns: 100, idleMinutes: 3,
  async run() {
    await fetch('https://api.example.com/weather')
  },
})`
const WAITS = `CicaTavern.background.register({ id: 'wait', everyTurns: 100, async run() { await new Promise(done => setTimeout(done, 60000)) } })
CicaTavern.background.register({ id: 'model', everyTurns: 100, async run() { await CicaTavern.model.generate({ prompt: '总结' }) } })`
const PANEL = '<p>面板</p><script>CicaTavern.plugin.onMessage(({ turn, text }) => CicaTavern.panel.setTitle(`第 ${turn} 轮：${text}`))</script>'

async function start(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-background-page-'))
  const asked = []
  const model = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    const { content } = JSON.parse(body).messages.at(-1)
    const digest = (typeof content === 'string' ? content : content.map(part => part.text ?? '').join('')) === '总结'
    asked.push(digest ? 'digest' : 'turn')
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: digest ? '下雨了' : '雪停了。' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`)
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  // The API a task asks for is answered by nobody: its lookups are this test's.
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release', background: { net: { resolve: async () => { throw new Error('nowhere') }, publicResolve: async () => [] } } })
  const server = await app.listen({ port: 0 })
  const base = `http://127.0.0.1:${server.address().port}`
  const pages = []
  t.after(async () => {
    for (const page of pages) await page.close()
    app.network?.stop()
    for (const one of [server, model]) {
      one.closeAllConnections?.()
      await new Promise(done => one.close(done))
    }
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const send = async (url, body, method = 'POST') => {
    const answer = await fetch(base + url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body && JSON.stringify(body) })
    const text = await answer.text()
    assert.ok(answer.ok, `${url}: ${text}`)
    return text.startsWith('{') ? JSON.parse(text) : text
  }
  const upload = (url, json) => send(url, { filename: 'x.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const provider = await send('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await send('/api/settings', { model: `${provider.id}/writer`, privacyNotice: 1, webFonts: false, autoFillChoices: false }, 'PUT')
  const card = await upload('/api/cards/import', { spec: 'chara_card_v2', data: { name: '茶馆', first_mes: '雨还在下。', extensions: {} } })
  const install = async (name, code, pages = {}, on = true) => {
    const { id } = await upload('/api/plugins/import', { format: 'cicatavern-plugin', version: 1, name, scripts: [{ name: '后台', content: code }], pages })
    if (on) await send(`/api/plugins/${id}`, { on: true }, 'PUT')
    return id
  }
  const it = {
    app, asked, send, install, cardId: card.id,
    chat: async () => (await send('/api/chats', { cardId: card.id })).id,
    turn: async chatId => send(`/api/chats/${chatId}/turn`, { parentId: activePath(await app.store.getChat(chatId)).at(-1).id, input: '走吧' }),
    tasks: async (id, chatId) => (await send(`/api/plugins/${id}/background?chat=${chatId}`, undefined, 'GET')).tasks,
    /** The page, with what it asked by confirm() in __asked, answered by __say. */
    async page(size, open = true) {
      const page = await openPage(base + '/?mute', size)
      pages.push(page)
      if (size) await page.resize(size.width, size.height)
      await page.evaluate("window.__asked = []; window.__say = true; window.confirm = text => { window.__asked.push(text); return window.__say }; window.__looked = 0; const get = window.fetch; window.fetch = (url, ...rest) => { if (String(url) === '/api/plugins/background') window.__looked++; return get(url, ...rest) }; true")
      if (open) await it.open(page)
      return page
    },
    async open(page) {
      await page.clickWhen("[...document.querySelectorAll('#card-list li')].find(li => li.textContent.includes('茶馆'))")
      await page.until("document.querySelector('#transcript .msg') && document.querySelector('#input:enabled')")
    },
  }
  return it
}
const say = async (page, text) => {
  const before = await page.evaluate("document.querySelectorAll('#transcript .msg').length")
  await page.until("document.querySelector('#input:enabled')")
  await page.evaluate(`(() => { const input = document.getElementById('input'); input.value = ${JSON.stringify(text)}; input.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  // Pressed while the page is still at opening the chat, nothing is sent and the words stay in the box: again, then.
  await page.until("(() => { const input = document.getElementById('input'); if (input.value) document.getElementById('send').click(); return !input.value })()")
  await page.until(`document.querySelectorAll('#transcript .msg').length === ${before + 2} && !document.querySelector('#transcript .msg.streaming')`)
}
/** The plugins' window with `name`'s row and its 后台任务 open. */
const openTasks = async (page, name) => {
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(one => one.close())")
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=\"more\"] button')].find(b => b.textContent.trim().startsWith('插件'))")
  const row = `[...document.querySelectorAll('.plugins-dialog[open] li.plugin')].find(li => li.querySelector('.pscript-name').textContent === ${JSON.stringify(name)})`
  await page.until(row)
  if (!(await page.evaluate(`${row}.classList.contains('open')`))) await page.clickWhen(`${row}?.querySelector('.plugin-fold-toggle')`)
  await page.clickWhen(`${row}?.querySelector('.plugin-tasks > summary')`)
  await page.until(`${row}.querySelector('.plugin-tasks-body').textContent`)
  return row
}

test('in English, one connection is one time', () => {
  assert.deepEqual([1, 2].map(n => en['{0}（{1} 次）']('api.example.com', n)), ['api.example.com (1 time)', 'api.example.com (2 times)'])
})

test('调用模型 is asked once before the turn, in the question it always had; what a task posts reaches the panel; its fold says how it went', { skip, timeout: 180000 }, async t => {
  const it = await start(t)
  const plugin = await it.install('摘要', DIGEST, { panel: { title: '摘要', html: PANEL } })
  await it.install('没开的', DIGEST, {}, false)
  await it.chat()
  const page = await it.page()
  await say(page, '走吧')
  const [question, ...more] = await page.evaluate('window.__asked')
  assert.match(question, /^插件「摘要」想自己调用模型，每次都按一次对话计费。[\s\S]*它在服务器上运行的部分也照这个来[\s\S]*这个插件之后都不再问/)
  assert.deepEqual(more, [], 'the one that is off is not asked about')
  assert.equal(await page.until("document.querySelector('.plugin-panel')?.textContent.includes('第 1 轮：下雨了')"), true)
  await say(page, '再走')
  await page.until("document.querySelector('.plugin-panel')?.textContent.includes('第 2 轮：下雨了')")
  assert.equal(await page.evaluate('window.__asked.length'), 1)
  assert.equal(await page.evaluate('window.__looked'), 1, 'answered: a turn does not wait for the server to say so')
  assert.deepEqual(it.asked, ['turn', 'digest', 'turn', 'digest'])

  // Another chat's task is not this one's.
  const other = await it.chat()
  for (let i = 0; i < 3; i++) await it.turn(other)
  for (const end = Date.now() + 20000; (await it.tasks(plugin, other))[0].turn !== 3 || (await it.tasks(plugin, other))[0].running;) {
    assert.ok(Date.now() < end, 'it ran there')
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  assert.match(await page.evaluate("document.querySelector('.plugin-panel').textContent"), /第 2 轮/)

  const row = await openTasks(page, '摘要')
  await page.until(`${row}.querySelectorAll('.plugin-task-list li').length === 2`)
  const lines = n => page.evaluate(`[...${row}.querySelectorAll('.plugin-task-list li')][${n}].querySelector('.plugin-task-text').innerText.trim().split('\\n')`)
  const first = await lines(0)
  assert.deepEqual(first.slice(0, 2), ['整理摘要', '每条回复写完后'])
  assert.match(first[2], /^上次 .+ · 第 2 轮 · 做完了 · 用时 \d+\.\d 秒 · 调用模型 1 次$/)
  assert.deepEqual(await lines(1), ['查今天的天气', '每 100 轮一次 · 停下来 3 分钟后', '在这段对话里还没有跑过'])
  // 现在跑一次, with an address that is not there: what went wrong is in the row.
  await page.clickWhen(`${row}.querySelectorAll('.plugin-task-list button')[1]`)
  await page.until(`${row}.querySelectorAll('.plugin-task-list li')[1].querySelector('.hint.bad')`)
  const failed = await lines(1)
  assert.match(failed[2], /第 2 轮 · 没有做完/)
  assert.match(failed[3], /api\.example\.com/)
  assert.equal(failed[4], '连接：api.example.com（成功 0 次，失败 1 次）')
  assert.equal(await page.evaluate('window.__asked.length'), 1)
  assert.ok((await it.app.diagnostics.list()).some(one => one.what === '插件「摘要」的后台任务「news」'))
  if (process.env.SCREENSHOTS) await shoot(page, row, 'desktop')

  // Off: nothing to run.
  const off = await openTasks(page, '没开的')
  assert.equal(await page.evaluate(`${off}.querySelector('.plugin-tasks-body').textContent`), '插件关着，任务都不跑。')
})

test('on a phone: a task run now and stopped, 不允许 kept and said in the row; no chat, nothing to press', { skip, timeout: 180000 }, async t => {
  const it = await start(t)
  const plugin = await it.install('慢慢来', WAITS)
  const page = await it.page({ width: 390, height: 844 }, false)
  await page.until("document.querySelector('#card-list li')")
  const none = await openTasks(page, '慢慢来')
  await page.until(`${none}.querySelectorAll('.plugin-task-list button').length === 2`)
  assert.deepEqual(await page.evaluate(`[...${none}.querySelectorAll('.plugin-task-list button')].map(one => [one.textContent, one.disabled, one.title])`), [['现在跑一次', true, '先打开一段对话'], ['现在跑一次', true, '先打开一段对话']])
  assert.match(await page.evaluate(`${none}.querySelector('.plugin-tasks-body').textContent`), /打开一段对话，这里就有上次跑的情况/)
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(one => one.close()); true")
  const chatId = await it.chat()
  await it.open(page)
  const row = await openTasks(page, '慢慢来')
  const words = n => `${row}.querySelectorAll('.plugin-task-list li')[${n}]`
  await page.until(words(1))
  await page.evaluate('window.__say = false; true')
  // Asked here as well, the player being here: once, and a no is kept.
  await page.evaluate(`${words(1)}.querySelector('button').focus()`)
  await page.clickWhen(`${words(1)}.querySelector('button')`)
  await page.until(`${words(1)}.textContent.includes('玩家没有允许插件「慢慢来」调用模型')`)
  assert.equal(await page.evaluate('window.__asked.length'), 1)
  assert.deepEqual((await it.app.diagnostics.list()).filter(one => /后台任务/.test(one.what)), [], 'as the player had it: no error')
  assert.equal(await page.evaluate(`document.activeElement === ${words(1)}.querySelector('button')`), true, 'drawn again, the button pressed is still the one it is on')

  await page.clickWhen(`${words(0)}.querySelector('button')`)
  await page.until(`${words(0)}.textContent.includes('正在跑…') && ${words(0)}.querySelector('button').textContent === '停下'`)
  assert.equal(await page.evaluate(`${words(1)}.querySelector('button').textContent`), '现在跑一次')
  if (process.env.SCREENSHOTS) await shoot(page, row, 'phone')
  assert.equal(await page.evaluate("(() => { const box = document.querySelector('.plugins-dialog'); return box.scrollWidth <= box.clientWidth })()"), true, 'nothing wider than the phone')
  await page.clickWhen(`${words(0)}.querySelector('button')`)
  await page.until(`${words(0)}.textContent.includes('已停下') && ${words(0)}.querySelector('button').textContent === '现在跑一次'`)
  assert.equal((await it.tasks(plugin, chatId))[0].running, false)
  await page.evaluate("document.querySelectorAll('dialog[open]').forEach(one => one.close()); true")
  await say(page, '走吧')
  assert.equal(await page.evaluate('window.__asked.length'), 1, 'answered: the turn goes without a word')

  // The ability turned off: said so.
  await it.send(`/api/plugins/${plugin}/abilities`, { code: 'background', on: false }, 'PUT')
  const again = await openTasks(page, '慢慢来')
  assert.equal(await page.evaluate(`${again}.querySelector('.plugin-tasks-body').textContent`), '你在「权限…」里关掉了这一项，任务都不跑。')
})

test('the kit\'s sample: its panel lists what is noted, told when one more is; on another branch, only what is of it', { skip, timeout: 180000 }, async t => {
  const it = await start(t)
  const dir = new URL('../creator-kit/templates/plugin-background/', import.meta.url)
  const { pages } = JSON.parse(await readFile(new URL('plugin.json', dir), 'utf8'))
  const [code, html] = await Promise.all(['src/background.js', 'src/panel.html'].map(file => readFile(new URL(file, dir), 'utf8')))
  // What it shows is told to the page around it when asked.
  const plugin = await it.install('剧情速记', code, { panel: { ...pages.panel, html: html.replace('</body>', "<script>addEventListener('message', ({ data }) => { if (data?.ask) parent.postMessage({ told: [document.getElementById('empty').hidden, [...document.querySelectorAll('#notes li')].map(one => one.innerText)] }, '*') })</" + 'script></body>') } })
  await it.send('/api/global-scripts/permissions', { plugin, kind: 'generate', decision: 'allow' }, 'PUT')
  const chatId = await it.chat()
  await it.turn(chatId)
  const page = await it.page()
  await page.evaluate("window.__told = null; addEventListener('message', event => { if (event.data?.told) window.__told = JSON.stringify(event.data.told) }); true")
  const shown = async (wanted, ms = 20000) => {
    for (const end = Date.now() + ms; ;) {
      await page.evaluate("document.querySelector('.plugin-panel iframe')?.contentWindow.postMessage({ ask: true }, '*'); true")
      const told = JSON.parse(await page.evaluate('window.__told') ?? 'null')
      if (JSON.stringify(told) === JSON.stringify(wanted)) return
      assert.ok(Date.now() < end, `the panel shows ${JSON.stringify(told)}`)
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }
  await shown([false, []])
  const first = activePath(await it.app.store.getChat(chatId)).at(-1).id
  await it.send(`/api/plugins/${plugin}/background`, { chat: chatId, task: 'digest' })
  await shown([true, ['到第 1 轮\n\n雪停了。']])
  await say(page, '再走')
  await it.send(`/api/plugins/${plugin}/background`, { chat: chatId, task: 'digest' })
  // More notes than one read gives: these are still there.
  await it.send(`/api/plugins/${plugin}/storage`, { chat: chatId, op: 'write', entries: Array.from({ length: 100 }, (_, i) => [`note:!${i}`, '{"turn":0,"text":""}']) })
  await say(page, '还走')
  await it.send(`/api/plugins/${plugin}/background`, { chat: chatId, task: 'digest' })
  await shown([true, ['到第 3 轮\n\n雪停了。', '到第 2 轮\n\n雪停了。', '到第 1 轮\n\n雪停了。']])
  // Back to the first turn and on another way: the second note is not of it.
  await it.send(`/api/chats/${chatId}/turn`, { parentId: first, input: '不走了' })
  await page.evaluate('location.reload()')
  await page.until("document.querySelector('.plugin-panel iframe')")
  await page.evaluate("window.__told = null; addEventListener('message', event => { if (event.data?.told) window.__told = JSON.stringify(event.data.told) }); true")
  await shown([true, ['到第 1 轮\n\n雪停了。']])
})

/** The fold in light, dark and 琉璃, into the folder SCREENSHOTS names, to be looked at. */
async function shoot(page, row, name) {
  const root = 'document.documentElement'
  const was = await page.evaluate(`JSON.stringify([${root}.dataset.theme ?? null, ${root}.dataset.style ?? null])`)
  for (const [look, theme, style] of [['light', 'light', ''], ['dark', 'dark', ''], ['glass', 'light', 'glass'], ['glass-dark', 'dark', 'glass']]) {
    await page.evaluate(`(() => { ${root}.dataset.theme = '${theme}'; if ('${style}') { ${root}.dataset.style = '${style}'; ${root}.dataset.glassWall = 'soft' } else { delete ${root}.dataset.style; delete ${root}.dataset.glassWall } ${row}.querySelector('.plugin-tasks').scrollIntoView({ block: 'center' }) })()`)
    await new Promise(resolve => setTimeout(resolve, 400))
    await writeFile(path.join(process.env.SCREENSHOTS, `plugin-background-${name}-${look}.png`), await page.screenshot())
  }
  const [theme, style] = JSON.parse(was)
  await page.evaluate(`(() => { ${theme ? `${root}.dataset.theme = '${theme}'` : `delete ${root}.dataset.theme`}; ${style ? `${root}.dataset.style = '${style}'` : `delete ${root}.dataset.style`} })()`)
}
