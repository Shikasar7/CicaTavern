// What the review of the plugin guide found (2026-12-06, 第十二、十三条):
// - a plugin's code is let do only what its plugin declared, checked when it runs; the workshop's scan, which says what
//   a plugin declares, did not know some of the calls checked (formatAsTavernRegexedString, createWorldbook, the audio
//   list, /sendas, /hideold, /setglobalvar…), so a plugin was stopped doing what it said it did. Here every function a
//   frame and the server's sandbox have, every slash command and what a frame can reach of the page are run, and what
//   each asks is checked against what the scan finds in the same code;
// - a script button's name past 30 characters, or with two spaces, was cut or squeezed before its press went out, so
//   getButtonEvent('the whole name') never heard it: the name is kept as written (up to 40), cut only where shown.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { frame, settle } from './frame-vm.mjs'
import { BUTTON_CHARS, SLASH_INPUT, TH_FUNCTIONS, buttonLabel, buttonName, frameNeed, sandboxNeed } from '../web/shared/th-api.js'
import { PLUGIN_FORMAT } from '../server/plugins.mjs'
import { browserPath, openPage } from './browser-page.mjs'
import { PRELUDE, cardScriptsFor } from '../server/card-scripts.mjs'
import { BACKGROUND_NEEDS, PRELUDE as BACKGROUND } from '../server/background.mjs'
import { scanPieces } from '../server/workshop/scan.mjs'
import { cleanHelperList, helperSummary } from '../server/helper-scripts.mjs'
import { createApp } from '../server/http.mjs'

const found = code => scanPieces([{ where: 'script', name: 'x', code }], { plugin: true })?.uses ?? []
/** Whether the scan of `code` finds `need` (one ability, or any of a list). */
const finds = (code, need) => (Array.isArray(need) ? need.some(one => found(code).includes(one)) : found(code).includes(need))

// Arguments enough to reach each function's request: none, a name, a list, a message, a variable's place…
const ARGS = [[], ['x'], ['x', [{ id: 1, uid: 1, content: 'a' }]], [[{ message_id: 1, message: 'a' }]], [[{ id: 'a', content: 'b', position: 'in_chat', depth: 0, role: 'system' }]],
  [{ a: 1 }, { type: 'chat' }], [{ a: 1 }, { type: 'global' }], ['bgm', [{ url: 'https://a.example/a.mp3', title: 'a' }]], ['a', 'x', 'x'], [{ message_id: 1 }], [[{ message_id: 0, swipe_id: 1 }]]]
const call = (name, args) => `${name}(${args.map(arg => JSON.stringify(arg)).join(', ')})`

test('everything a frame does that is checked of a plugin, the scan finds in the same code', async () => {
  const f = frame()
  const { context } = f
  // Every Tavern Helper function the frame has, and CicaTavern's (a plugin's panel, its settings page…). Listening, waiting
  // and reloading ask the page nothing (and a listener that is not a function would only fail later).
  const names = [...new Set(Object.values(TH_FUNCTIONS).flat())].filter(name => typeof context[name] === 'function' && !/^(event|waitGlobal|reloadIframe)/.test(name))
  for (const [key, value] of Object.entries(context.CicaTavern ?? {})) {
    if (typeof value === 'function') names.push(`CicaTavern.${key}`)
    else if (value && typeof value === 'object') for (const [inner, fn] of Object.entries(value)) if (typeof fn === 'function') names.push(`CicaTavern.${key}.${inner}`)
  }
  assert.ok(names.length > 100, String(names.length))
  // What the frame reaches of SillyTavern's page: the input box and its send button.
  const snippets = [...names.flatMap(name => ARGS.map(args => call(name, args))), "parent.$('#send_but').click()", "parent.document.querySelector('#send_but')?.click()", "parent.$('#send_but').get(0).click()", "parent.$('#send_but').first().click()", "parent.$('#send_textarea').first().val('出发')", "parent.document.querySelector('#send_textarea').value = '出发'", "fetch('https://scores.example/x')", "fetch('https://scores.example/x', { method: 'POST', body: '1' })"]
  // SillyTavern's own ways to the player's presets, lorebooks and cards.
  const manager = "SillyTavern.getContext().getPresetManager()"
  snippets.push(...['savePreset("x", { prompts: [] })', 'savePreset("x")', 'getCompletionPresetByName("x")', 'deletePreset("x")', 'renamePreset("x")', 'writePresetExtensionField({ path: "a", value: 1 })'].map(one => `${manager}.${one}`),
    'SillyTavern.loadWorldInfo("x")', 'SillyTavern.saveWorldInfo("x", { entries: {} })', 'SillyTavern.writeExtensionField("x", "a", 1)')
  const missed = []
  const checked = new Set()
  for (const code of snippets) {
    for (const { op, args } of await f.run(code)) {
      const need = frameNeed(op, args)
      if (!need || need === 'card') continue
      checked.add(op)
      if (!finds(code, need)) missed.push(`${code} → ${op} needs ${need}`)
    }
  }
  assert.deepEqual([...new Set(missed)], [])
  // The run reached every kind of request a plugin is held to, so nothing above passed by asking nothing.
  for (const op of ['chatVars', 'editMessage', 'createMessages', 'deleteMessages', 'opening', 'worldbook', 'regex', 'inject', 'audio', 'generate', 'fetchAllow', 'send', 'input', 'pluginPanel', 'pluginSettings']) assert.ok(checked.has(op), op)
})

test('everything a script in the server\'s sandbox does that is checked of a plugin, the scan finds in the same code', async () => {
  const asked = []
  const context = vm.createContext({
    __host: (op, data) => (asked.push({ op, data: JSON.parse(data) }), 'null'),
    __hostAsync: async (op, data) => (asked.push({ op, data: JSON.parse(data) }), 'null'),
  })
  vm.runInContext(PRELUDE, context)
  const missed = []
  const checked = new Set()
  for (const name of [...new Set(Object.values(TH_FUNCTIONS).flat())].filter(name => typeof context[name] === 'function')) {
    for (const args of ARGS) {
      const code = call(name, args)
      asked.length = 0
      try {
        const result = vm.runInContext(code, context, { timeout: 2000 })
        if (result && typeof result.catch === 'function') result.catch(() => {})
      } catch {}
      await settle(2)
      for (const { op, data } of asked) {
        const need = sandboxNeed(op, data)
        if (!need) continue
        checked.add(need)
        if (!finds(code, need)) missed.push(`${code} → ${op} needs ${need}`)
      }
    }
  }
  assert.deepEqual([...new Set(missed)], [])
  assert.deepEqual([...checked].sort(), ['audio', 'book', 'inject', 'model'])
})

test('everything a background task does that is checked of its plugin, the scan finds in the same code', async () => {
  const asked = []
  const context = vm.createContext({ __hostAsync: async op => (asked.push(op), 'null') })
  vm.runInContext(BACKGROUND, context)
  const names = ['fetch']
  for (const [group, members] of Object.entries(context.CicaTavern)) for (const [name, fn] of Object.entries(members)) if (typeof fn === 'function' && group !== 'background') names.push(`CicaTavern.${group}.${name}`)
  const checked = new Set()
  for (const name of names) {
    const code = call(name, name === 'fetch' ? ['https://a.example/x'] : name.endsWith('generate') ? [{ prompt: 'x' }] : ['x'])
    asked.length = 0
    vm.runInContext(code, context).catch(() => {})
    await settle(2)
    assert.equal(asked.length, 1, code)
    const need = BACKGROUND_NEEDS[asked[0]]
    if (!need) continue
    checked.add(asked[0])
    assert.ok(finds(code, need), `${code} needs ${need}`)
  }
  assert.deepEqual([...checked].sort(), Object.keys(BACKGROUND_NEEDS).sort())
})

// What app.js says when it stops a plugin (pluginNeeds: 「插件「…」没有声明「…」，没有执行」), by ability.
const NEED_WORDS = { 改变量: 'vars', 改消息: 'messages', 改设定和正则: 'book', 给模型加指示: 'inject', 播放声音: 'audio', 加按钮: 'buttons', 自己发送: 'send', 调用模型: 'model', 联网: 'net' }
// Every command the page runs for a frame, and some in a closure; dialogs (/popup, /input, /buttons) left out.
const COMMANDS = ['setvar', 'getvar', 'addvar', 'incvar', 'decvar', 'flushvar', 'setglobalvar', 'getglobalvar', 'addglobalvar', 'incglobalvar', 'decglobalvar', 'flushglobalvar',
  'sendas', 'cut', 'del', 'hide', 'unhide', 'hideold', 'gen', 'genraw', 'setentryfield', 'getentryfield', 'findentry', 'trigger', 'regenerate', 'continue',
  'send', 'sys', 'narrator', 'setinput', 'echo', 'messages', 'message', 'getchatname', 'comment', 'stop', 'let', 'add', 'len']
const CLOSURES = ['times 1 {: /gen 你好 :}', 'times 1 {: /sendas name=甲 你好 :}', 'times 1 {: /setvar key=k 1 :}']

test('every slash command the page stops a plugin for, run for real, the scan finds: at a string\'s start, after a |, in a closure, on a line of its own (in a browser)', { skip: !browserPath() && 'no Chrome or Edge here' }, async t => {
  // A model that answers, for a chat with a reply (/continue and /regenerate need one to get as far as their check).
  const model = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: '她点头。' }, finish_reason: 'stop' }], usage: { prompt_tokens: 10, completion_tokens: 5 } }))
    })
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-slash-needs-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    model.closeAllConnections?.()
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const call = async (p, body, method = 'POST') => (await fetch(base + p, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: body === undefined ? undefined : JSON.stringify(body) })).json()
  await app.store.saveSettings({ privacyNotice: 1 })
  const provider = await call('/api/providers', { name: '本机', api: 'openai-completions', baseURL: `http://127.0.0.1:${model.address().port}/v1`, apiKey: 'sk-test', models: ['writer'] })
  await call('/api/settings', { model: `${provider.id}/writer` }, 'PUT')
  const card = await call('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify({ spec: 'chara_card_v2', data: { name: '卡丙', first_mes: '门开着。', extensions: {} } })).toString('base64') })
  const chat = await call('/api/chats', { cardId: card.id })
  const latest = await call(`/api/chats/${chat.id}`, undefined, 'GET')
  await (await fetch(`${base}/api/chats/${chat.id}/turn`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ parentId: latest.path.at(-1).id, input: '你好' }) })).text()

  // A plugin that declares nothing: its commands are put together as it runs (names written backwards), so the scan finds
  // nothing in it. It tries each and keeps what came back in its own storage.
  const backwards = [...COMMANDS.map(name => `${name} key=k k 1`), ...CLOSURES].map(text => [...text].reverse().join(''))
  const probe = `(async () => {
    await new Promise(r => setTimeout(r, 300))
    const out = {}
    for (const back of ${JSON.stringify(backwards)}) {
      const text = [...back].reverse().join('')
      try { await triggerSlash('/' + text); out[text] = 'ok' } catch (error) { out[text] = String((error && error.message) || error) }
    }
    localStorage.setItem('probe', JSON.stringify(out))
  })()`
  assert.deepEqual(found(probe), [], 'the probe itself declares nothing')
  const plugin = await call('/api/plugins/import', { filename: 'probe.json', data: Buffer.from(JSON.stringify({ format: PLUGIN_FORMAT, version: 1, name: '探针', about: '', scripts: [{ type: 'script', enabled: true, name: 's', id: 's', content: probe, info: '', button: { enabled: true, buttons: [] }, data: {} }], pages: {} })).toString('base64') })
  assert.deepEqual(plugin.uses, [])
  await call(`/api/plugins/${plugin.id}`, { on: true }, 'PUT')

  const page = await openPage(`${base}/?mute`)
  t.after(() => page.close())
  let out = null
  for (let i = 0; i < 60 && !out; i++) {
    await settle(500)
    // What the probe kept, as the server keeps the frames' storage (server/frame-storage.mjs).
    out = (await call(`/api/frame-storage/owner?owner=${encodeURIComponent(`plugin:${plugin.id}`)}`, undefined, 'GET')).data?.probe
    out = out ? JSON.parse(out) : null
  }
  assert.ok(out, 'the probe ran')
  const stopped = {}
  for (const [text, said] of Object.entries(out)) {
    const word = /没有声明「([^」]+)」/.exec(said)?.[1]
    if (word) stopped[text] = NEED_WORDS[word] ?? word
  }
  // The runtime's own answers, read back: each command it stopped, the scan finds in the same command written out.
  const missed = []
  for (const [text, need] of Object.entries(stopped)) {
    const name = text.split(' ')[0]
    const wanted = need === 'messages' && SLASH_INPUT.includes(name) ? ['messages', 'send'] : need
    const forms = [`triggerSlash('/${text}')`, `triggerSlash('/echo 好 | /${text}')`, 'triggerSlash(`/echo 好\n/' + text + '`)', `STscript("/echo 好\\n/${text}")`, `const cmd = '/${text}'; triggerSlash(cmd)`]
    for (const code of forms) if (!finds(code, wanted)) missed.push(`${code} → stopped for ${need}`)
  }
  assert.deepEqual(missed, [])
  // It stopped what the shared table says, and more: every variable write, sending, the input box, reading a book.
  for (const [text, need] of [['setvar key=k k 1', 'vars'], ['setglobalvar key=k k 1', 'vars'], ['flushglobalvar key=k k 1', 'vars'], ['sendas key=k k 1', 'messages'], ['hideold key=k k 1', 'messages'],
    ['gen key=k k 1', 'model'], ['getentryfield key=k k 1', 'book'], ['findentry key=k k 1', 'book'], ['trigger key=k k 1', 'send'], ['regenerate key=k k 1', 'send'], ['continue key=k k 1', 'send'],
    ['setinput key=k k 1', 'messages'], ['times 1 {: /gen 你好 :}', 'model'], ['times 1 {: /sendas name=甲 你好 :}', 'messages'], ['times 1 {: /setvar key=k 1 :}', 'vars']]) {
    assert.equal(stopped[text], need, text)
  }
  for (const text of ['getvar key=k k 1', 'echo key=k k 1', 'messages key=k k 1', 'getchatname key=k k 1']) assert.equal(out[text], 'ok', text)
  // /sendas starts no turn: 改消息 is what it is stopped for and what is found; not 自己发送.
  assert.deepEqual(found("triggerSlash('/sendas name=甲 你好')"), ['messages'])
  assert.deepEqual(found("const where = '/sendmail'"), [])
})
// ─── 第十三条: a script button's name ─────────────────────────────────────

const LONG = '向东走过石桥' + '再'.repeat(25) // 31
const LONGEST = '把名字写到最长' + '长'.repeat(BUTTON_CHARS - 7) // 40
const SPACED = '攻击  前排的敌人'
const SPACED_LONG = '查看  背包：' + '药'.repeat(28) // 35, two spaces

test('a button\'s name of 31 to 40 characters, or with two spaces, is kept as written; only what the bar shows is cut', () => {
  assert.equal([...LONG].length, 31)
  assert.equal([...LONGEST].length, 40)
  const [info] = helperSummary([{
    name: '按钮',
    content: `replaceScriptButtons([{ name: '${LONG}', visible: true }, { name: '${LONGEST}', visible: true }, { name: '${SPACED}', visible: true }])`,
    button: { buttons: [{ name: SPACED_LONG, visible: true }] },
  }])
  assert.deepEqual(info.buttons, [SPACED_LONG, LONG, LONGEST, SPACED])
  assert.deepEqual(cleanHelperList([info])[0].buttons, info.buttons, 'kept so in the saved list too')
  // Past 40: cut there. Spaces only: none.
  assert.equal(buttonName(LONGEST + '多'), LONGEST)
  assert.equal(buttonName('   '), '')
  // Shown: spaces as one, cut at 30 with an ellipsis.
  assert.equal(buttonLabel(SPACED), '攻击 前排的敌人')
  assert.equal(buttonLabel(LONG), `${[...LONG].slice(0, 29).join('')}…`)
  assert.equal(buttonLabel(LONG, Infinity), LONG)
})

test('pressed on the page: getButtonEvent(\'the whole name\') hears a 31–40 character name and one with two spaces', async () => {
  // A script's own frame (web/card-scripts.js), where its buttons' presses arrive.
  const f = frame({ scriptFrame: '按钮' })
  const [info] = helperSummary([{ name: '按钮', content: `replaceScriptButtons([{ name: '${LONG}' }, { name: '${LONGEST}' }, { name: '${SPACED}' }, { name: '${SPACED_LONG}' }])` }])
  await f.run(`globalThis.heard = []; for (const name of ${JSON.stringify([LONG, LONGEST, SPACED, SPACED_LONG])}) eventOn(getButtonEvent(name), () => heard.push(name))`)
  // The bar presses each with the name the list gives it (web/card-scripts.js barButtons → pressOnPage).
  for (const name of info.buttons) f.press(name)
  await settle(40)
  assert.deepEqual([...f.context.heard].sort(), [LONG, LONGEST, SPACED, SPACED_LONG].sort())
})

test('pressed for a script run on the server: its listener of the whole name hears it', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-button-names-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })).json()
  const get = async p => (await fetch(base + p, { headers: { 'x-agent-tavern': '1' } })).json()
  const rules = `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, () => {})
replaceScriptButtons([{ name: '${LONGEST}', visible: true }, { name: '${SPACED}', visible: true }])
for (const [key, name] of [['长', '${LONGEST}'], ['空格', '${SPACED}']]) eventOn(getButtonEvent(name), () => {
  const data = Mvu.getMvuData({ type: 'message', message_id: 'latest' })
  data.stat_data[key] = '按过'
  Mvu.replaceMvuData(data, { type: 'message', message_id: 'latest' })
})`
  const card = { spec: 'chara_card_v2', data: { name: '按钮卡', first_mes: '门开着。\n<initvar>\n回合: 0\n</initvar>', extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '规则', id: '规则', content: rules, info: '', button: { enabled: true, buttons: [] } }] } } } }
  const imported = await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify(card)).toString('base64') })
  const listed = (await get(`/api/cards/${imported.id}/script-buttons`)).server.map(button => button.name)
  assert.deepEqual(listed, [LONGEST, SPACED])
  const chat = await send('/api/chats', { cardId: imported.id })
  let state = null
  for (const name of listed) {
    const answer = await send(`/api/chats/${chat.id}/script-event`, { type: name, args: [], owner: 'card' })
    assert.equal(answer.handled, true, name)
    state = answer.chat.path.at(-1).state
  }
  assert.equal(state.长, '按过')
  assert.equal(state.空格, '按过')
})

test('the reviewer\'s 第 3 条 on 5233e11: commands in a closure and calls by a name in brackets are found', () => {
  assert.deepEqual(found("triggerSlash('/times 2 {: /gen 你好 :}')"), ['model'])
  assert.deepEqual(found("triggerSlash('/if left=1 right=1 {: /sendas name=甲 到了 :}')"), ['messages'])
  assert.deepEqual(found("TavernHelper['generate']({ user_input: 'x' })"), ['model'])
  assert.deepEqual(found('window["injectPrompts"]([])'), ['inject'])
  assert.deepEqual(found("triggerSlash('/set' + 'var key=a 1')"), ['vars'], 'pieces of one command put together')
  // Still not found (帮助 says so): a command put together from a name while it runs; fetch kept under another name.
  assert.deepEqual(found("const name = 'gen'; triggerSlash('/' + name + ' 你好')"), [])
  assert.deepEqual(found("const get = fetch; get('https://a.example/x')"), [])
})

test('CicaTavern\'s groups taken out of it are found, however it is reached', () => {
  for (const code of ['const { presets, books } = CicaTavern', 'const { presets: P, books: { list } = {} } = window.CicaTavern', 'let {books,presets}=globalThis.CicaTavern', 'const { presets = null, books = {} } = (window?.CicaTavern || {})']) {
    const uses = found(code)
    assert.ok(uses.includes('presets'), code)
    if (!code.includes('list')) assert.ok(uses.includes('books'), code)
  }
  assert.deepEqual(found('const { presets } = settings; const { books } = window.shop'), [])
  const start = performance.now()
  found('{ '.repeat(20_000) + 'presets = { ' + ' '.repeat(50_000) + '} = (' + ' '.repeat(50_000))
  assert.ok(performance.now() - start < 2000)
})

test('the reviewer\'s 第 4 条 on 5233e11: a path, a URL, a regex or a style is no command and no write', () => {
  assert.deepEqual(found("img.src = '/audio/x.mp3'"), [])
  assert.deepEqual(found("const list = '/messages/list'"), [])
  assert.deepEqual(found("$.post('/send', data)"), ['net'], 'a request, not 自己发送')
  assert.deepEqual(found('if (/send/.test(s)) go()'), [])
  assert.deepEqual(found("const css = '#send_textarea { color: red }'"), [])
  assert.deepEqual(found("$('#send_textarea').css('height', '3em')"), [])
  assert.deepEqual(found("const typed = $('#send_textarea').val()"), [], 'reading the box')
  assert.deepEqual(found("$('#send_but').css('opacity', 0.5)"), [])
  // The writes and clicks themselves still are.
  assert.deepEqual(found("$('#send_textarea').val('出发')"), ['messages'])
  assert.deepEqual(found("document.getElementById('send_textarea').value = '出发'"), ['messages'])
  assert.deepEqual(found("$('#send_but').click()"), ['send'])
  assert.deepEqual(found("$('#send_but').trigger('click')"), ['send'])
  // A command kept in a variable before it runs, with its arguments: found.
  assert.deepEqual(found("const cmd = '/hideold 10'; triggerSlash(cmd)"), ['messages'])
})

test('the reviewer\'s 第 6 条 on 5233e11: a JSON card imported before keeps its buttons whole once read again; its settings\' names stay as they were kept', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-json-buttons-'))
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    app.network?.stop()
    server.closeAllConnections?.()
    await new Promise(resolve => server.close(resolve))
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = async (p, body) => (await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) })).json()
  const get = async p => (await fetch(base + p, { headers: { 'x-agent-tavern': '1' } })).json()
  const content = `$(() => replaceScriptButtons([{ name: '${LONG}', visible: true }]))\neventOn('${LONG}', () => {})`
  const card = { spec: 'chara_card_v2', data: { name: '旧卡', first_mes: '门开着。', extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '面板', id: '面板', content, info: '', button: { enabled: true, buttons: [{ name: SPACED, visible: true }] } }] } } } }
  const imported = await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify(card)).toString('base64') })
  // Imported now: whole, settings' first.
  assert.deepEqual((await get(`/api/cards/${imported.id}/script-buttons`)).page.map(script => script.buttons), [[SPACED, LONG]])
  // As a version before kept it: the names cut and squeezed, no scripts of its own kept. Read again (a restart).
  const shown = name => name.replace(/\s+/g, ' ').trim().slice(0, 30)
  const file = path.join(app.store.dirs.cards, imported.id, 'hook-scripts.json')
  await writeFile(file, JSON.stringify({ sign: '', imported: true, scripts: [], buttons: { page: [{ name: '面板', content, remote: false, buttons: [shown(SPACED), shown(LONG)], events: [LONG], data: {} }], server: [] } }))
  const again = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const listening = await again.listen({ port: 0 })
  t.after(async () => {
    again.network?.stop()
    listening.closeAllConnections?.()
    await new Promise(resolve => listening.close(resolve))
  })
  const read = await (await fetch(`http://127.0.0.1:${listening.address().port}/api/cards/${imported.id}/script-buttons`, { headers: { 'x-agent-tavern': '1' } })).json()
  // The name its code writes comes back whole (a press reaches eventOn of it); the one only in its settings was kept cut.
  assert.deepEqual(read.page.map(script => script.buttons), [[shown(SPACED), LONG]])
  assert.ok(Array.isArray(JSON.parse(await readFile(file, 'utf8')).helpers), 'read once, kept so')
})

test('the reviewer\'s 第 5 条 on 838d06d: a selector naming the box or the button among others, and a runner called by its name in brackets, are found as the page finds them', () => {
  assert.deepEqual(found("parent.$('#send_form #send_but').click()"), ['send'])
  assert.deepEqual(found("parent.document.querySelector('form > #send_but').click()"), ['send'])
  assert.deepEqual(found("$('textarea#send_textarea').val('出发')"), ['messages'])
  assert.deepEqual(found("$('#send_form #send_textarea')[0].value = '出发'"), ['messages'])
  assert.deepEqual(found("TavernHelper['triggerSlash']('/continue')"), ['send'])
  assert.deepEqual(found('window["STscript"]("/hideold 3")'), ['messages'])
  // A command with its arguments handed to a function of the card's own: found by its text.
  assert.deepEqual(found("const run = c => triggerSlash(c); run('/hideold 3')"), ['messages'])
  // Still not found (帮助 says so): a command name alone kept in a constant first.
  assert.deepEqual(found("const REGEN = '/regenerate'; triggerSlash(REGEN)"), [])
  // A style of either, still nothing.
  assert.deepEqual(found("$('#send_form #send_but').css('opacity', 0.5)"), [])
})

test("the reviewer's 第 9 条 on 1328aa4: the button or the box reached by ?., .get(0), .first() or .eq(0) is found as well", () => {
  assert.deepEqual(found("document.querySelector('#send_but')?.click()"), ['send'])
  assert.deepEqual(found("parent.$('#send_but').get(0).click()"), ['send'])
  assert.deepEqual(found("$('#send_but').first().click()"), ['send'])
  assert.deepEqual(found("$('#send_but').eq(0).trigger('click')"), ['send'])
  assert.deepEqual(found("document.getElementById('send_but')?.click()"), ['send'])
  assert.deepEqual(found("$('#send_but')?.[0]?.click()"), ['send'])
  assert.deepEqual(found("$('#send_textarea').first().val('出发')"), ['messages'])
  assert.deepEqual(found("$('#send_textarea').get(0).value = '出发'"), ['messages'])
  // Reading or styling them that way is still nothing.
  assert.deepEqual(found("const typed = $('#send_textarea').first().val()"), [])
  assert.deepEqual(found("$('#send_but').first().css('opacity', 0.5)"), [])
  assert.deepEqual(found("const on = document.querySelector('#send_but')?.disabled"), [])
})

test("the reviewer's 第 10 条 on 1328aa4: buttons read while the card is imported again are not kept over the new ones", async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-buttons-turn-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const store = { dirs: { root, cards: root }, avatarPath: id => path.join(root, id, 'avatar.png') }
  const scripts = cardScriptsFor(store)
  const rawWith = name => ({ data: { extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: '面板', id: '面板', content: '', info: '', button: { enabled: true, buttons: [{ name, visible: true }] } }] } } } })
  const card = { id: 'json-card', helperScripts: 1, hasAvatar: false }
  const { mkdir } = await import('node:fs/promises')
  await mkdir(path.join(root, card.id), { recursive: true })
  // Read, and imported again at each point of the read (a few turns of the event loop in): whichever list the read
  // gave, the one kept after is the new one.
  for (let turns = 0; turns < 12; turns++) {
    await scripts.remember(card.id, rawWith(`旧${turns}`))
    const reading = scripts.buttonsOf(card)
    for (let i = 0; i < turns; i++) await new Promise(resolve => setImmediate(resolve))
    const importing = scripts.remember(card.id, rawWith(`新${turns}`))
    await Promise.all([reading, importing])
    assert.deepEqual((await scripts.buttonsOf(card)).page.map(one => one.buttons), [[`新${turns}`]], `imported again ${turns} turns into the read`)
  }
})

test("the reviewer's 第 2 条 on 9473618: a long run of spaces after the button or the box is read at once", () => {
  for (const head of ["$('#send_but')", "document.getElementById('send_textarea')", "$('#send_textarea')", "document.getElementById('send_but')"]) {
    const code = `${head}${' '.repeat(1_000_000)}x`
    assert.deepEqual(found(code), [])
    const [ok, said] = readAtOnce(code)
    assert.ok(ok, `${head}: ${said}`)
  }
  // Spaces anywhere in the steps still read.
  assert.deepEqual(found("$('#send_but') . first ( ) . click ( )"), ['send'])
  assert.deepEqual(found("$('#send_but') [ 0 ] ?. click()"), ['send'])
})

test("the reviewer's M1 on 153d2cf: a long run of spaces inside get(, [ or eq( is read at once", () => {
  for (const head of ["$('#send_textarea').get(", "$('#send_but')[", "$('#send_but').eq(", "document.getElementById('send_but').get(", "$('#send_but')?.["]) {
    for (const tail of ['', ')', '0', 'x']) {
      const code = `${head}${' '.repeat(1_000_000)}${tail}`
      const [ok, said] = readAtOnce(code)
      assert.ok(ok, `${head}…${tail}: ${said}`)
    }
  }
  assert.deepEqual(found("$('#send_textarea').get( ).value = '出发'"), ['messages'])
  assert.deepEqual(found("$('#send_but').get( 0 ).click()"), ['send'])
})

// The fastest of three scans (one slowed by other tests running alongside is not the scan's own time; one that reads a
// string again from each of its characters takes minutes, not a few times 100 ms).
function fastest(code) {
  let best = Infinity
  for (let run = 0; run < 3 && best >= 100; run++) {
    const started = performance.now()
    found(code)
    best = Math.min(best, performance.now() - started)
  }
  return best
}

/**
 * Whether the scan read `code` in one pass: within 100 ms, or, on a machine busy with other tests (the release check's
 * full runs missed 100 ms now and then), within twenty times what the same scan takes at that moment on plain text of
 * the same length. Reading a long run again and again, what these tests guard against, takes thousands of times as
 * long as a plain read, not twenty. → [ok, what to say].
 */
function readAtOnce(code) {
  const took = fastest(code)
  if (took < 100) return [true, `${Math.round(took)} ms`]
  let plain = Infinity
  const text = 'x '.repeat(Math.ceil(code.length / 2))
  for (let run = 0; run < 3; run++) {
    const started = performance.now()
    found(text)
    plain = Math.min(plain, performance.now() - started)
  }
  return [took < plain * 20, `${Math.round(took)} ms, plain text of that length ${Math.round(plain)} ms`]
}

test("the reviewer's M-b on b730d1a: a long quoted string repeating the box's or the button's selector is read at once", () => {
  for (const id of ['send_textarea', 'send_but']) {
    for (const quote of ["'", '"', '`']) {
      // Opened and never closed, closed and not called, and closed then used (each about 1 MB).
      const body = `#${id} `.repeat(Math.ceil(1_000_000 / (id.length + 2)))
      // Two strings of half each, about 1 MB together.
      const half = body.slice(0, Math.floor(body.length / 2))
      for (const code of [`$(${quote}${body}`, `$(${quote}${body}${quote}`, `$(${quote}${body}${quote}).css('x', 1)`, `${quote}${half}${quote}${quote}${half}${quote}`]) {
        const [ok, said] = readAtOnce(code)
        assert.ok(ok, `${id} ${quote} (${code.length} chars, ends ${JSON.stringify(code.slice(-12))}): ${said}`)
      }
    }
  }
  // Still found where it is written so, whatever comes before it in quotes.
  assert.deepEqual(found("const a = 'x'; $('#send_but').click()"), ['send'])
  assert.deepEqual(found("$(\"form #send_textarea\").val('出发')"), ['messages'])
  assert.deepEqual(found("const s = `#send_but`; $(`#send_but`)[0].click()"), ['send'])
  assert.deepEqual(found("$('#send_but')\n.click()"), ['send'])
  assert.deepEqual(found("$('#send_button').click()"), [])
  assert.deepEqual(found("'#send_but' + x; foo().click()"), [])
  // A line of escaped quotes (each one read on to the line's end before) is read at once too.
  for (const code of [`triggerSlash('${"\\'".repeat(300_000)}`, `const a = "${'\\"'.repeat(300_000)}`, `x = \`${'\\`'.repeat(300_000)}`]) {
    const [ok, said] = readAtOnce(code)
    assert.ok(ok, `${code.slice(0, 16)}…: ${said}`)
  }
})

test("the reviewer's M-b on b730d1a: the strings read in one pass are the ones the pattern finds", async () => {
  const { LITERAL, literalsOf } = await import('../server/workshop/scan.mjs')
  const byPattern = text => [...text.matchAll(LITERAL)].map(m => m[1] ?? m[2] ?? m[3])
  const parts = ['a', ' ', "'", '"', '`', '\\', '\n', '\r', ' ', '/set']
  let seed = 7
  const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648
  for (let n = 0; n < 20000; n++) {
    let text = ''
    const length = 1 + Math.floor(next() * 14)
    for (let i = 0; i < length; i++) text += parts[Math.floor(next() * parts.length)]
    assert.deepEqual(literalsOf(text), byPattern(text), JSON.stringify(text))
  }
  for (const text of ["'a\\'b' \"c\"", "'\\\n'", '`a\nb`', "'x", "\\''y'", "'\\'\\''"]) assert.deepEqual(literalsOf(text), byPattern(text), JSON.stringify(text))
})
