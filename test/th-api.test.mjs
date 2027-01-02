// What Tavern Helper functions the stand-ins lack (web/shared/th-api.js MISSING), checked against what they define:
// a card frame's (web/compat.js shimMain, run here in a vm with a stand-in window) and the server sandbox's
// (server/card-scripts.mjs, through a card whose script lists what it finds).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import vm from 'node:vm'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { frameShim } from '../web/compat.js'
import { frame } from './frame-vm.mjs'
import { thEntry, withChatChanges, writeChatBook } from '../server/frames.mjs'
import { normalizeBook } from '../server/worldbook.mjs'
import { MISSING, NEW_IN_4, NEW_IN_401, STANDS_FOR, TH_FUNCTIONS, missingCalls, olderLorebooks } from '../web/shared/th-api.js'

const ALL = Object.values(TH_FUNCTIONS).flat()
// A stub that says the function is not here (compat.js `unsupported`, card-scripts.mjs `refuse`).
const STUB = /unsupported|refuse|不支持|不可用|不运行/

/** A window that takes any use: what shimMain touches beyond defining its functions. */
function frameWindow() {
  const anything = () => {
    const proxy = new Proxy(function () {}, {
      get: (_, key) => (key === Symbol.toPrimitive ? () => '' : key === 'then' ? undefined : proxy),
      apply: () => proxy,
      construct: () => proxy,
    })
    return proxy
  }
  const box = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
    // A script frame looks again at what it draws every second (compat.js): here that keeps no test running.
    setTimeout, clearTimeout, setInterval: (fn, ms) => setInterval(fn, ms).unref(), clearInterval, queueMicrotask, Promise, URL, URLSearchParams, structuredClone, TextEncoder, TextDecoder,
    parent: anything(),
    document: anything(),
    addEventListener() {},
    removeEventListener() {},
    postMessage() {},
    location: { href: 'about:srcdoc' },
    navigator: { userAgent: 'node' },
    fetch: async () => ({}),
    Headers: class {},
    Response: class {},
    Request: class {},
    screen: { height: 800, width: 1200 },
    innerHeight: 800,
    innerWidth: 1200,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    MutationObserver: class { observe() {} disconnect() {} },
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: fn => setTimeout(fn, 16),
  }
  box.window = box
  box.self = box
  box.top = box.parent
  return vm.createContext(box)
}

test('a card frame lacks just what th-api says it lacks', () => {
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0 })
  const context = frameWindow()
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const lacking = ALL.filter(name => typeof context[name] !== 'function' || STUB.test(String(context[name])))
  assert.deepEqual(lacking, [...MISSING.page])
  // What the kit marks 「4.0.0 起」 is there.
  for (const where of ['page', 'server']) assert.deepEqual(NEW_IN_4[where].filter(name => MISSING[where].includes(name) || !Object.values(TH_FUNCTIONS).flat().includes(name)), [], where)
  for (const where of ['page', 'server']) assert.deepEqual(NEW_IN_401[where].filter(name => MISSING[where].includes(name) || !Object.values(TH_FUNCTIONS).flat().includes(name)), [], where)
})

test("a script's frame: its own variables as shipped, the chat's preset, SillyTavern's popup", async () => {
  const posted = []
  const regexes = { global: [], preset: [{ id: 'r1', script_name: '正则 V2.1.6', enabled: true }], character: [] }
  const presets = { names: ['甲', '乙'], loaded: '甲', inUse: { settings: {}, prompts: [{ id: 'main', enabled: true }], prompts_unused: [], extensions: {} }, editable: true, regexes }
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', scriptFrame: '面板', vars: { latest: {}, script: { should_enable: true } }, presets, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0 })
  const context = frameWindow()
  // The page the frame posts to.
  context.parent = new Proxy(context.parent, { get: (target, key) => (key === 'postMessage' ? message => posted.push(message) : target[key]) })
  // Docked small: what it draws by SillyTavern's window has to fit the frame, not the page.
  Object.assign(context, { innerWidth: 360, innerHeight: 320 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  assert.deepEqual(read('[parent.innerWidth, parent.innerHeight]'), [360, 320])
  assert.deepEqual(read("getVariables({ type: 'script' })"), { should_enable: true })
  vm.runInContext("replaceVariables({ should_enable: false }, { type: 'script' })", context)
  assert.deepEqual(JSON.parse(JSON.stringify(posted.filter(m => m.op === 'vars').map(m => m.args))), [{ type: 'script', value: { should_enable: false } }], 'kept by the page, under this script')
  assert.equal(vm.runInContext('getLoadedPresetName()', context), '甲')
  assert.deepEqual(read('getPresetNames()'), ['甲', '乙'])
  assert.equal(vm.runInContext("getPreset('in_use').prompts[0].id", context), 'main')
  assert.throws(() => vm.runInContext("getPreset('乙')", context), /只能读这个对话正在用的预设/)
  // The chat's regex at once, as Tavern Helper hands them (a script checks them without awaiting).
  assert.deepEqual(read("getTavernRegexes({ type: 'preset', name: 'in_use' }).map(r => r.script_name)"), ['正则 V2.1.6'])
  assert.equal(vm.runInContext('typeof SillyTavern.callGenericPopup', context), 'function')
  assert.equal(vm.runInContext('SillyTavern.POPUP_RESULT.AFFIRMATIVE', context), 1)
  // replacePreset goes to the page, the one in use by name as 'in_use'.
  vm.runInContext("replacePreset('甲', getPreset('in_use'))", context)
  assert.deepEqual(posted.filter(m => m.op === 'appApi').map(m => [m.args.method, m.args.args[0]]), [['replacePreset', 'in_use']])
})

test("a card's opening in a script's frame: its variables saved first, its message the next floor until the turn is sent, locks", async () => {
  // The page: answers every call at once, and says what it is told to (agentTavernInput, agentTavernChat).
  const listeners = []
  const posted = []
  const host = {
    postMessage(message) {
      posted.push(message)
      if (message.agentTavernCall) queueMicrotask(() => tell({ agentTavernReply: message.agentTavernCall, id: message.id, ok: true }))
    },
  }
  const tell = data => listeners.forEach(fn => fn({ source: host, data }))
  const context = frameWindow()
  Object.assign(context, {
    parent: host,
    top: host,
    DOMException,
    addEventListener: (type, fn) => type === 'message' && listeners.push(fn),
    // What an opaque-origin frame has: there, and refused.
    navigator: { userAgent: 'node', locks: { request: () => Promise.reject(new Error('Access to the Locks API is denied in this context.')) } },
  })
  const start = { 开局: '未确认' }
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', scriptFrame: '运行与界面', vars: { latest: start }, viewport: { height: 800, width: 1200 }, events: {}, messages: [{ message_id: 0, name: 'x', role: 'assistant', message: '<!-- opening -->', state: start }], lastId: 0 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))

  // As 魂穿古代当神豪 opens: the state on the opening's floor, then the player's message, which it reads back.
  await vm.runInContext(`(async () => {
    await updateVariablesWith(v => ({ ...v, stat_data: { 开局: '已确认' } }), { type: 'message', message_id: 0 })
    await createChatMessages([{ role: 'user', message: '开局资料' }])
  })()`, context)
  assert.deepEqual(posted.filter(m => m.agentTavernCall).map(m => m.op), ['state', 'input'], 'the state saved before the message goes')
  assert.deepEqual(JSON.parse(JSON.stringify(posted.find(m => m.op === 'input').args)), { text: '开局资料', at: 'turn' })
  assert.equal(read('getLastMessageId()'), 1)
  assert.deepEqual(read('getChatMessages(1).map(m => [m.role, m.message])'), [['user', '开局资料']])
  assert.equal(read("getVariables({ type: 'message', message_id: 1 }).stat_data.开局"), '已确认', 'the floor before\'s variables, its own write included')
  assert.equal(read('SillyTavern.getContext().chat[1].is_user'), true)

  // The latest floor written again before the turn: the message is still the floor after it.
  tell({ agentTavernChat: { lastId: 0, messages: [{ message_id: 0, name: 'x', role: 'assistant', message: '<!-- opening -->', state: { 开局: '已确认' } }], latest: { 开局: '已确认' } } })
  assert.equal(read('getLastMessageId()'), 1)
  // Sent (the input box emptied): it stays till the chat has it as its own floor, then it is that floor.
  tell({ agentTavernInput: '' })
  assert.equal(read('getLastMessageId()'), 1)
  tell({ agentTavernChat: { lastId: 1, messages: [{ message_id: 1, name: '你', role: 'user', message: '开局资料', state: { 开局: '已确认' } }], latest: { 开局: '已确认' } } })
  assert.deepEqual(read('[getLastMessageId(), getChatMessages(1)[0].message]'), [1, '开局资料'])

  // Another text a card put in the input box: the message waits all the same. The player's own: theirs goes instead.
  await vm.runInContext("createChatMessages([{ role: 'user', message: '第二句' }])", context)
  assert.equal(read('getLastMessageId()'), 2)
  tell({ agentTavernInput: '卡放进来的' })
  assert.equal(read('getLastMessageId()'), 2)
  tell({ agentTavernInput: '玩家自己改了', agentTavernUnsaid: true })
  assert.equal(read('getLastMessageId()'), 1)

  // navigator.locks, refused in such a frame, works within it.
  const signal = new EventTarget()
  const request = context.navigator.locks.request
  const held = request('busy', () => {})
  const queued = request('busy', { signal }, () => assert.fail())
  signal.aborted = true
  signal.dispatchEvent(new Event('abort'))
  await assert.rejects(queued, { name: 'AbortError' })
  await assert.rejects(request('busy', { signal }, () => assert.fail()), { name: 'AbortError' })
  await held
  const locks = await vm.runInContext(`(async () => {
    let inner
    const name = await navigator.locks.request('首幕', async lock => {
      inner = await navigator.locks.request('首幕', { ifAvailable: true }, other => other)
      return lock.name
    })
    const order = []
    await Promise.all([
      navigator.locks.request('队', async () => { await new Promise(r => setTimeout(r, 20)); order.push(1) }),
      navigator.locks.request('队', async () => { order.push(2) }),
    ])
    return JSON.stringify({ name, inner, order, after: await navigator.locks.query() })
  })()`, context)
  assert.deepEqual(JSON.parse(locks), { name: '首幕', inner: null, order: [1, 2], after: { held: [], pending: [] } })
})

test('the server sandbox lacks just what th-api says it lacks', async t => {
  const model = createServer((req, res) => res.end('{}'))
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-th-api-'))
  const { createApp } = await import('../server/http.mjs')
  const app = createApp({ dataRoot: root, proxy: 'off', edition: 'release' })
  const server = await app.listen({ port: 0 })
  t.after(async () => {
    model.close()
    app.network?.stop()
    server.closeAllConnections?.()
    server.close()
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const send = (p, body) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body) }).then(res => res.json())
  const LIST = `eventOn(Mvu.events.VARIABLE_INITIALIZED, async variables => {
    const stub = ${STUB}
    variables.stat_data.lacking = ${JSON.stringify(ALL)}.filter(name => typeof globalThis[name] !== 'function' || stub.test(String(globalThis[name])))
    // The older lorebook names work on the same books: a new entry comes back with its uid.
    const primary = getCharLorebooks().primary
    variables.stat_data.uid = await createLorebookEntry(primary, { comment: '新', keys: ['雪'], content: '下雪了' })
    variables.stat_data.entries = (await getLorebookEntries(primary)).map(entry => entry.comment)
    // The chat's own book: made and bound on the server too, and read by the chat at once.
    const own = await getOrCreateChatWorldbook('current', '剧情记录')
    await createWorldbookEntries(own, [{ name: '第一章', content: '钟楼失火', strategy: { type: 'constant' } }])
    const made = await createWorldbook('另一本', [{ name: '甲', content: '乙' }])
    variables.stat_data.own = [own, getChatWorldbookName('current'), getChatLorebook(), await getOrCreateChatLorebook('别的'), made, await createWorldbook('另一本'), (await getWorldbook('另一本')).length, getWorldbookNames()]
  })`
  const book = { name: '书', entries: [{ keys: ['雨'], content: '雨', comment: '旧' }] }
  const raw = { spec: 'chara_card_v2', data: { name: 'list', first_mes: '你好\n<initvar>\n回合: 0\n</initvar>', character_book: book, extensions: { tavern_helper: { scripts: [{ type: 'script', enabled: true, name: 'list', id: 'list', content: LIST }] } } } }
  const card = await send('/api/cards/import', { filename: 'c.json', data: Buffer.from(JSON.stringify(raw)).toString('base64') })
  const chat = await send('/api/chats', { cardId: card.id })
  if (process.env.SHOW_LACKING) console.log('LACKING', chat.path[0].state.lacking.join(' '))
  assert.deepEqual(chat.path[0].state.lacking, [...MISSING.server])
  assert.deepEqual([chat.path[0].state.uid, chat.path[0].state.entries], [1, ['旧', '新']])
  assert.deepEqual(chat.path[0].state.own, ['剧情记录', '剧情记录', '剧情记录', '剧情记录', true, false, 1, ['书', '剧情记录', '另一本']])
  const saved = await app.store.getChat(chat.id)
  assert.equal(saved.boundBook, '剧情记录')
  assert.match(saved.systemPrompt, /钟楼失火/)
})

test('the chat\'s own worldbook in a card frame: made once, bound, written to, let go', async () => {
  const { frame } = await import('./frame-vm.mjs')
  const f = frame({ books: { own: '卡书', mounted: [], global: [], chat: [], bound: '' } }, { answer: (op, args) => (args.action === 'chat' ? { name: args.name || 'Chat_Book_x', created: true } : args.action === 'create' ? true : []) })
  const asked = await f.run(`(async () => {
    globalThis.out = [getChatWorldbookName('current'), getChatLorebook()]
    out.push(await getOrCreateChatWorldbook('current', '剧情记录'), getChatWorldbookName('current'), getChatLorebook(), getWorldbookNames().includes('剧情记录'))
    await setChatLorebook(null)
    out.push(getChatLorebook(), await getOrCreateChatLorebook())
    await rebindChatWorldbook('current', '卡书')
    out.push(getChatLorebook(), await rebindChatWorldbook('current', '没有').catch(() => '绑不上'))
  })()`)
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.deepEqual(JSON.parse(JSON.stringify(f.context.out)), [null, null, '剧情记录', '剧情记录', '剧情记录', true, null, 'Chat_Book_x', '卡书', '绑不上'])
  assert.deepEqual(JSON.parse(JSON.stringify(asked[0])), { op: 'worldbook', args: { action: 'chat', name: '剧情记录' } })
})

test('the older lorebook functions: a new entry that says no type goes by keywords, one of the book keeps its own; today\'s make one without keywords 常驻', async () => {
  const kept = { id: 'b1', name: '书', entries: normalizeBook({ entries: [{ uid: 0, comment: '常驻的', content: '设定', constant: true }, { uid: 1, comment: '灯', key: ['灯'], content: '灯会' }] }, '书', { standalone: true }).entries }
  const typesAfter = async work => {
    const chat = {}
    const list = () => withChatChanges([kept], chat)[0].entries.map(thEntry)
    const world = {
      getWorldbook: async () => list(),
      replaceWorldbook: async (_, entries) => writeChatBook(chat, kept, JSON.parse(JSON.stringify(entries))).entries,
      updateWorldbookWith: async (name, updater) => world.replaceWorldbook(name, await updater(list())),
      createWorldbookEntries: async (name, added) => {
        const worldbook = await world.replaceWorldbook(name, [...list(), ...added.map((one, i) => ({ ...one, uid: 10 + i }))])
        return { worldbook, new_entries: worldbook.filter(one => one.uid >= 10) }
      },
    }
    await work(olderLorebooks(world), world)
    return Object.fromEntries(list().map(one => [one.name, one.strategy.type]))
  }
  const book = { 常驻的: 'constant', 灯: 'selective' }
  assert.deepEqual(await typesAfter(old => old.createLorebookEntries('书', [{ comment: '存档', content: '1' }, { comment: '蓝灯', type: 'constant', content: '2' }])), { ...book, 存档: 'selective', 蓝灯: 'constant' })
  assert.deepEqual(await typesAfter(old => old.createLorebookEntry('书', { comment: '存档', keys: [], content: '1' })), { ...book, 存档: 'selective' })
  const without = ({ type: _type, ...one }) => one
  assert.deepEqual(await typesAfter(async old => old.replaceLorebookEntries('书', [...(await old.getLorebookEntries('书')).map(without), { comment: '存档', content: '1' }])), { ...book, 存档: 'selective' })
  assert.deepEqual(await typesAfter(old => old.updateLorebookEntriesWith('书', list => [...list.map(without), { uid: 7, comment: '存档', content: '1' }])), { ...book, 存档: 'selective' })
  assert.deepEqual(await typesAfter((_, world) => world.createWorldbookEntries('书', [{ name: '新的', content: '1' }])), { ...book, 新的: 'constant' })
})

test('the versions stood in for are one, on the page and on the server', async () => {
  const context = frameWindow()
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  assert.deepEqual([context.getTavernVersion(), context.getTavernHelperVersion(), context.getFrontendVersion()], [STANDS_FOR.tavern, STANDS_FOR.helper, STANDS_FOR.helper])
  const server = await readFile(new URL('../server/card-scripts.mjs', import.meta.url), 'utf8')
  assert.ok(server.includes(`g.getTavernHelperVersion = () => '${STANDS_FOR.helper}'`) && server.includes(`g.getTavernVersion = () => '${STANDS_FOR.tavern}'`))
})

test('SillyTavern.chat: an unplayed opening has the card\'s others as its swipes; put on another and saved, it is switched to', async () => {
  const run = message => {
    const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f3', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messageId: 0, lastId: 0, openings: 3, openingTexts: ['甲', '乙', '丙'],
      messages: [{ message_id: 0, name: 'x', role: 'assistant', message }] })
    const context = frameWindow()
    const asked = []
    context.parent = { postMessage: data => { if (data.op === 'opening' || data.op === 'editMessage') asked.push([data.op, data.args]) } }
    vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
    return { chat: context.SillyTavern.chat, save: context.SillyTavern.saveChat, asked }
  }
  const { chat, save, asked } = run('甲（换过名字）')
  assert.deepEqual([chat[0].swipe_id, [...chat[0].swipes]], [0, ['甲（换过名字）', '乙', '丙']])
  save()
  assert.equal(asked.length, 0, 'nothing changed, nothing asked')
  Object.assign(chat[0], { swipe_id: 2, mes: chat[0].swipes[2] })
  save()
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.deepEqual(JSON.parse(JSON.stringify(asked)), [['opening', { index: 2 }]])
  assert.deepEqual([run('丙').chat[0].swipe_id, [...run('丙').chat[0].swipes]], [2, ['甲', '乙', '丙']])
})

test('a script\'s calls the stand-in lacks, by where it runs', () => {
  const code = 'rotateChatMessages(1, 2, 3); await loadPreset("x"); getVariables({ type: "chat" }); TavernHelper.installExtension("y")'
  assert.deepEqual(missingCalls(code, 'page'), ['rotateChatMessages', 'installExtension'])
  assert.deepEqual(missingCalls(code, 'server'), ['loadPreset', 'installExtension'])
  assert.deepEqual(missingCalls('getVariables()', 'page'), [])
})

test('a frame that outlives a turn hears the chat move on: the new latest floor, its variables, MVU\'s update event', async () => {
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f2', vars: { latest: { 好感: 1 }, message: { 好感: 1 } }, viewport: { height: 800, width: 1200 }, events: {}, messageId: 2, lastId: 2,
    messages: [{ message_id: 1, name: '你', role: 'user', message: '你好', state: {} }, { message_id: 2, name: 'x', role: 'assistant', message: '嗯', state: { 好感: 1 } }] })
  const context = frameWindow()
  const listeners = []
  context.addEventListener = (type, fn) => { if (type === 'message') listeners.push(fn) }
  // The page, as the frame knows it before the shim puts its own stand-in `parent` in its place.
  const page = context.parent
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const heard = []
  context.eventOn('mag_variable_update_ended', variables => heard.push(variables?.stat_data?.好感))
  assert.equal(context.getLastMessageId(), 2)
  const send = data => listeners.forEach(fn => fn({ source: page, data }))
  send({ agentTavernChat: { lastId: 4, latest: { 好感: 3 }, changed: true, messages: [{ message_id: 3, name: '你', role: 'user', message: '再见', state: {} }, { message_id: 4, name: 'x', role: 'assistant', message: '好', state: { 好感: 3 } }] } })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(context.getLastMessageId(), 4)
  assert.equal(context.getVariables({ type: 'message', message_id: 'latest' }).stat_data.好感, 3)
  assert.equal(context.getVariables({ type: 'message', message_id: 2 }).stat_data.好感, 1, 'the floor it stood on keeps its own')
  assert.deepEqual(heard, [3])
  // Rolled back to an earlier floor, nothing changed in the variables: no event, and the later floors are gone.
  send({ agentTavernChat: { lastId: 2, latest: { 好感: 1 }, changed: false, messages: [{ message_id: 2, name: 'x', role: 'assistant', message: '嗯', state: { 好感: 1 } }] } })
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(context.getLastMessageId(), 2)
  assert.deepEqual(heard, [3])
})

test('a frame\'s own variable write comes back without MVU\'s update event: a card that writes on the event does not go round for ever', async () => {
  // 星纹录's rules script (ST 版) answers mag_variable_update_ended by settling the reply and stamping it with a new
  // id each time: every write was a change, saved, told to every frame as MVU's update event, the writer's too, and
  // written again — 150 saves a minute after each reply, until the chat was closed (plans/66 第三节第 4 条).
  const { broadcastState } = await import('../web/compat.js')
  const listeners = []
  const saved = []
  const other = []
  const host = {
    postMessage(data) {
      if (data?.op !== 'state') return
      saved.push(data.args.state)
      // The page (app.js frameHandlers.state): saved, every frame told, the writer as its own.
      setTimeout(() => {
        broadcastState(data.args.state, writer.contentWindow)
        writer.contentWindow.postMessage({ agentTavernReply: data.agentTavernCall, id: data.id, ok: true })
      }, 5)
    },
  }
  const writer = { contentWindow: { postMessage: data => listeners.forEach(fn => fn({ source: host, data })) } }
  const statusBar = { contentWindow: { postMessage: data => other.push(data) } }
  const document = globalThis.document
  globalThis.document = { querySelectorAll: () => [writer, statusBar] }
  try {
    const context = frameWindow()
    Object.assign(context, { parent: host, top: host, addEventListener: (type, fn) => type === 'message' && listeners.push(fn) })
    const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f8', scriptFrame: '规则', vars: { latest: { 好感: 1 } }, viewport: { height: 800, width: 1200 }, events: {}, messageId: 2, lastId: 2,
      messages: [{ message_id: 2, name: 'x', role: 'assistant', message: '回复', state: { 好感: 1 } }] })
    vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
    vm.runInContext(`var heard = 0
      eventOn('mag_variable_update_ended', () => { heard += 1; setTimeout(() => updateVariablesWith(v => ({ ...v, ctg: { id: Math.random().toString(36) } }), { type: 'message', message_id: 'latest' }), 5) })`, context)
    // 编辑状态 (not this frame's): its listeners hear it and write once.
    writer.contentWindow.postMessage({ agentTavernState: { state: { 好感: 2 } } })
    await new Promise(resolve => setTimeout(resolve, 1200))
    assert.equal(vm.runInContext('heard', context), 1, 'its own write is not told back to it as MVU\'s update')
    assert.equal(saved.length, 1, 'saved once, not over and over')
    assert.equal(saved[0].好感, 2)
    assert.equal(vm.runInContext("getVariables({ type: 'message', message_id: 'latest' }).stat_data.好感", context), 2, 'the saved state is still taken')
    // Another frame (a status bar) hears the write as before, not marked as its own.
    assert.deepEqual(other.map(data => [data.agentTavernState?.state?.好感, data.agentTavernState?.own]), [[2, undefined]])
    // The same state told again (not its own): nothing new, no event.
    writer.contentWindow.postMessage({ agentTavernState: { state: saved[0] } })
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(vm.runInContext('heard', context), 1)
  } finally {
    if (document === undefined) delete globalThis.document
    else globalThis.document = document
  }
})

test("a message's frame: SillyTavern's window is the page's, the frame grows with what is in it", () => {
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f2', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0 })
  const context = frameWindow()
  Object.assign(context, { innerWidth: 360, innerHeight: 2000 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  assert.equal(vm.runInContext('JSON.stringify([parent.innerWidth, parent.innerHeight])', context), '[1200,800]')
})

test("a frame's floors: their variables read as before, a floor sent without them reads empty, a card's write stays", () => {
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f3', vars: { latest: { 好感: 5 }, message: { 好感: 5 } }, viewport: { height: 800, width: 1200 }, events: {}, messageId: 4, lastId: 4,
    messages: [
      { message_id: 1, name: 'x', role: 'assistant', message: '很早的一楼' },
      { message_id: 2, name: 'x', role: 'assistant', message: '前一楼', state: { 好感: 3 } },
      { message_id: 3, name: '你', role: 'user', message: '嗯', state: { 好感: 3 } },
      { message_id: 4, name: 'x', role: 'assistant', message: '最新', state: { 好感: 5 } },
    ] })
  const context = frameWindow()
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  assert.equal(read("getVariables({ type: 'message', message_id: 2 }).stat_data.好感"), 3)
  assert.equal(read("getVariables({ type: 'message', message_id: 2 }).好感"), 3, 'both ways, as MVU and plain cards read it')
  assert.equal(read("getVariables({ type: 'message', message_id: 'latest' }).stat_data.好感"), 5)
  assert.deepEqual(read("getVariables({ type: 'message', message_id: 1 }).stat_data"), {})
  assert.deepEqual(read("getChatMessages('1-4').map(m => [m.message_id, m.data.stat_data.好感 ?? null])"), [[1, null], [2, 3], [3, 3], [4, 5]])
  vm.runInContext("insertOrAssignVariables({ 记号: '甲' }, { type: 'message', message_id: 2 })", context)
  assert.equal(read("getVariables({ type: 'message', message_id: 2 }).记号"), '甲')
  assert.equal(read("getVariables({ type: 'message', message_id: 2 }).好感"), 3)
})

test("a frame told of the chat again: a floor sent without its variables (over the budget) keeps the ones it had", () => {
  const listeners = []
  const host = { postMessage() {} }
  const tell = data => listeners.forEach(fn => fn({ source: host, data }))
  const context = frameWindow()
  Object.assign(context, { parent: host, top: host, addEventListener: (type, fn) => type === 'message' && listeners.push(fn) })
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f9', scriptFrame: '面板', vars: { latest: { 好感: 5 } }, viewport: { height: 800, width: 1200 }, events: {}, messageId: 2, lastId: 2,
    messages: [{ message_id: 2, name: 'x', role: 'assistant', message: '这一楼', state: { 好感: 5 } }] })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  assert.equal(read("getVariables({ type: 'message', message_id: 2 }).stat_data.好感"), 5)
  // A turn on: floor 2 comes again among the last ones, without its variables; the new floors with theirs.
  tell({ agentTavernChat: { lastId: 4, messages: [
    { message_id: 2, name: 'x', role: 'assistant', message: '这一楼' },
    { message_id: 3, name: '你', role: 'user', message: '嗯', state: { 好感: 6 } },
    { message_id: 4, name: 'x', role: 'assistant', message: '最新', state: { 好感: 6 } },
  ], latest: { 好感: 6 } } })
  assert.equal(read("getVariables({ type: 'message', message_id: 2 }).stat_data.好感"), 5, 'its own variables, not emptied')
  assert.equal(read("getVariables({ type: 'message', message_id: 4 }).stat_data.好感"), 6)
})

test('隐藏楼层: a hidden floor is is_hidden to getChatMessages and is_system in SillyTavern\'s chat, as there', () => {
  const host = { postMessage() {} }
  const context = frameWindow()
  Object.assign(context, { parent: host, top: host, addEventListener() {} })
  const messages = [
    { message_id: 0, name: 'x', role: 'assistant', message: '开场' },
    { message_id: 1, name: '你', role: 'user', message: '藏起来的话', hidden: true },
    { message_id: 2, name: 'x', role: 'assistant', message: '藏起来的回复', hidden: true },
    { message_id: 3, name: '你', role: 'user', message: '留着的话' },
  ]
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages, lastId: 3 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  assert.deepEqual(read("getChatMessages('0-3').map(m => m.is_hidden)"), [false, true, true, false])
  assert.deepEqual(read('SillyTavern.getContext().chat.map(m => m.is_system)'), [false, true, true, false])
})

test('显示思考过程: a reply’s thinking is its extra.reasoning to getChatMessages and in SillyTavern’s chat, so a preset’s script can take the story back out of it', async () => {
  const posted = []
  const host = { postMessage: data => posted.push(data) }
  const context = frameWindow()
  Object.assign(context, { parent: host, top: host, addEventListener() {} })
  // The model wrote all of it as thinking: the reply itself came out empty.
  const messages = [
    { message_id: 0, name: '你', role: 'user', message: '走' },
    { message_id: 1, name: 'x', role: 'assistant', message: '', reasoning: '想了想。\n<content>她推门进来。</content>' },
  ]
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages, lastId: 1 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  assert.deepEqual(read('getChatMessages(0).map(m => m.extra)'), [{}], 'none where there was none')
  assert.equal(read('getChatMessages(1)[0].extra.reasoning'), messages[1].reasoning)
  assert.equal(read('SillyTavern.chat[1].extra.reasoning'), messages[1].reasoning)
  assert.deepEqual(read('SillyTavern.getContext().chat[0].extra'), {})
  // What such a script does with it: the story written back as the reply.
  vm.runInContext(`(() => {
    const m = getChatMessages(1)[0]
    if (!m.message.trim()) setChatMessages([{ message_id: 1, message: m.extra.reasoning.match(/<content>([\\s\\S]*)<\\/content>/)[1] }])
  })()`, context)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.match(JSON.stringify(posted), /她推门进来。/, 'the story goes to the page to be kept')
})

test('推理格式: SillyTavern’s reasoning settings say what the app does (<think> taken by itself); a template of its own is taken when its tags are of those, refused when not', async () => {
  const host = { postMessage() {} }
  const context = frameWindow()
  Object.assign(context, { parent: host, top: host, addEventListener() {} })
  const tag = frameShim({ names: { user: '你', char: 'x' }, frame: 'f1', vars: { latest: {} }, viewport: { height: 800, width: 1200 }, events: {}, messages: [], lastId: 0 })
  vm.runInContext(tag.replace(/^<script>/, '').replace(/<\\?\/script>$/, ''), context, { timeout: 5000 })
  const read = code => JSON.parse(vm.runInContext(`JSON.stringify(${code})`, context))
  const run = code => vm.runInContext(`(async () => { ${code} })()`, context)
  // A preset helper's checks: supported when the settings are there and the manager saves; set when <think> is parsed.
  vm.runInContext(`
    var bare = text => (typeof text === 'string' ? text.replace(/^[\\r\\n]+|[\\r\\n]+$/g, '') : '')
    var check = () => {
      const st = SillyTavern.getContext()
      const r = st.powerUserSettings?.reasoning
      const manager = st.getPresetManager?.('reasoning')
      return { supported: Boolean(r) && typeof manager?.savePreset === 'function', satisfied: r?.auto_parse === true && bare(r.prefix) === '<think>' && bare(r.suffix) === '</think>' }
    }`, context)
  assert.deepEqual(read('check()'), { supported: true, satisfied: true })
  assert.equal(read("SillyTavern.powerUserSettings.reasoning.add_to_prompts"), true, 'a <think> in the text goes back with the history unless a regex takes it out')
  // Its one-click setup, step by step: saved, switched on, the box that is not here ticked, the settings saved.
  await run(`
    const st = SillyTavern.getContext()
    await st.getPresetManager('reasoning').savePreset('思考格式', { name: '思考格式', prefix: '<think>\\n', suffix: '\\n</think>', separator: '' })
    st.powerUserSettings.reasoning.auto_parse = true
    await Promise.resolve(st.saveSettingsDebounced())
  `)
  assert.deepEqual(read('check()'), { supported: true, satisfied: true })
  assert.equal(read("SillyTavern.getPresetManager('reasoning').getSelectedPresetName()"), '思考格式')
  // A tag the app takes as thinking too.
  await run("await SillyTavern.getPresetManager('reasoning').savePreset('t', { prefix: '<thinking>', suffix: '</thinking>' })")
  assert.equal(read('SillyTavern.powerUserSettings.reasoning.prefix'), '<thinking>')
  // One it cannot keep (a pair of its own goes to the chat's preset, plans/58; not a name of letters, digits, _ and -):
  // refused, said so, nothing changed.
  await assert.rejects(run("await SillyTavern.getPresetManager('reasoning').savePreset('d', { prefix: '<梦>', suffix: '</梦>' })"), /不支持这种推理格式 <梦>…<\/梦>/)
  await assert.rejects(run("await SillyTavern.getPresetManager('reasoning').savePreset('m', { prefix: '<think>', suffix: '</thinking>' })"), /不支持/)
  assert.equal(read('SillyTavern.powerUserSettings.reasoning.prefix'), '<thinking>')
  for (const api of ['kobold', 'textgenerationwebui', 'instruct', 'context', '没有的']) assert.equal(read(`SillyTavern.getPresetManager('${api}')`), null, api)
})

/** What a frame asked of the library, as plain values: [the method, ...its arguments]. */
const calls = asked => JSON.parse(JSON.stringify(asked.filter(({ op }) => op === 'appApi').map(({ args }) => [args.method, ...args.args])))

test('SillyTavern\'s preset manager: the preset in use at once in a script\'s window, another awaited; what is not done says so', async () => {
  // As server/http.mjs thPresetInfo hands it over: the texts and the scripts once, in `inUse`.
  const st = {
    temperature: 0.8, prompts: [{ identifier: 'main', name: '主提示', role: 'system', marker: false }, { identifier: 'chatHistory', name: 'Chat History', marker: true }],
    prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }, { identifier: 'chatHistory', enabled: true }] }], extensions: { mine: { a: 1 }, regex_scripts: [], tavern_helper: null },
  }
  const presets = {
    names: ['细写', '另一份'], loaded: '细写', editable: true, st,
    inUse: { settings: {}, prompts: [{ id: 'main', content: '你是叙述者。' }, { id: 'chat_history' }], extensions: { regex_scripts: [], tavern_helper: { scripts: [], variables: { 数: 1 } } } },
  }
  const other = { ...st, prompts: [{ identifier: 'main', content: '别的' }], extensions: { mine: { b: 2 } } }
  const f = frame({ presets, cardId: 'c1' }, { answer: (op, { method, args: [name] = [] }) => (method === 'getCompletionPresetByName' ? (name === 'in_use' ? { ...st, prompts: [{ identifier: 'main', content: '你是叙述者。' }] } : other) : method === 'renamePreset' ? false : true) })
  const read = code => JSON.parse(f.eval(`JSON.stringify(${code})`))
  f.eval('var pm = SillyTavern.getContext().getPresetManager(); var said = code => { try { return code() } catch (error) { return error.message } }')
  assert.equal(f.eval("SillyTavern.getPresetManager('openai') === pm && SillyTavern.getPresetManager('') === pm"), true)
  assert.deepEqual(read('[pm.getAllPresets(), pm.getSelectedPresetName(), pm.findPreset("另一份"), pm.findPreset("没有"), pm.getPresetList().preset_names]'), [['细写', '另一份'], '细写', '另一份', null, { 细写: 0, 另一份: 1 }])
  const now = { ...st, prompts: [{ ...st.prompts[0], content: '你是叙述者。' }, st.prompts[1]], extensions: { ...st.extensions, tavern_helper: presets.inUse.extensions.tavern_helper } }
  assert.deepEqual(read('[pm.getCompletionPresetByName("细写"), pm.getPresetList().presets[0], pm.getPresetList().settings, pm.getPresetSettings("x")]'), [now, now, now, now])
  assert.deepEqual(read('[pm.readPresetExtensionField({ path: "mine.a" }), pm.readPresetExtensionField({ path: "没有" }), pm.getCompletionPresetByName("没有") ?? "undefined"]'), [1, null, 'undefined'])
  // The live settings of SillyTavern are not here: a change to them is not let through as if it were kept.
  assert.match(f.eval("said(() => { 'use strict'; pm.getPresetList().settings.prompts[0].content = 'x' })"), /read only/)
  // Another preset: awaited it is read; taken for the preset itself, it says what to do.
  assert.deepEqual(JSON.parse(await f.eval('(async () => JSON.stringify([await pm.getCompletionPresetByName("另一份"), await pm.readPresetExtensionField({ name: "另一份", path: "mine.b" }), (await pm.getPresetList().presets[1]).prompts.length]))()')), [other, 2, 1])
  for (const code of ['pm.getCompletionPresetByName("另一份").prompts', '({ ...pm.getCompletionPresetByName("另一份") })', 'JSON.stringify(pm.getCompletionPresetByName("另一份"))', '"prompts" in pm.getPresetList().presets[1]', 'pm.getCompletionPresetByName("另一份").prompts = []']) assert.match(f.eval(`said(() => ${code})`), /「另一份」.*await/, code)

  const asked = async code => calls(await f.run(code))
  assert.deepEqual(await asked('pm.savePreset("细写", { prompts: [] })'), [['savePreset', '细写', { prompts: [] }, { select: true }]])
  assert.deepEqual(await asked('pm.savePreset("副本", undefined, { skipUpdate: true })'), [['savePreset', '副本', now, { select: false }]], 'without settings: what is set now')
  assert.deepEqual(await asked('pm.savePreset("副本", pm.getCompletionPresetByName("另一份"))'), [['getCompletionPresetByName', '另一份'], ['savePreset', '副本', other, { select: true }]])
  const [, [, name, written]] = await asked('pm.writePresetExtensionField({ path: "mine.c.d", value: 5 })')
  assert.deepEqual([name, written.extensions.mine], ['细写', { a: 1, c: { d: 5 } }])
  assert.deepEqual(await asked('pm.deletePreset()'), [['deletePreset', '细写']])
  assert.match(await f.eval('pm.renamePreset("另一份").catch(error => error.message)'), /没有改名/)
  for (const value of ["'另一份'", '1', "'1'"]) {
    const g = frame({ presets, cardId: 'c1' })
    assert.deepEqual(calls(await g.run(`SillyTavern.getPresetManager().selectPreset(${value})`)), [['loadPreset', '另一份']], value)
  }
  assert.match(f.eval('said(() => pm.selectPreset("没有"))'), /没有叫「没有」的预设/)

  // Every function of SillyTavern's is there (preset-manager.js, 1.18); one not done throws, in words.
  for (const own of ['getAllPresets', 'findPreset', 'getSelectedPreset', 'getSelectedPresetName', 'selectPreset', 'updatePreset', 'savePresetAs', 'savePreset', 'renamePreset', 'getPresetList', 'isKeyedApi', 'isAdvancedFormatting', 'updateList', 'getPresetSettings', 'getCompletionPresetByName', 'deletePreset', 'getDefaultPreset', 'readPresetExtensionField', 'writePresetExtensionField']) assert.equal(f.eval(`typeof pm.${own}`), 'function', own)
  for (const code of ['pm.updatePreset()', 'pm.savePresetAs()', 'pm.getDefaultPreset("x")', 'pm.updateList("x", {})', 'pm.select', 'SillyTavern.createCharacterData', 'SillyTavern.powerUserSettings.personas = {}']) assert.match(f.eval(`said(() => ${code})`), /^CicaTavern 没有 /, code)
  assert.equal(f.eval('Object.keys({ ...SillyTavern }).length > 20 && SillyTavern.powerUserSettings.personas === undefined'), true, 'looking through it all still works')
})

test('SillyTavern\'s preset manager in a frame with no presets of its own: every read is awaited', async () => {
  const f = frame({ cardId: 'c1', presetNames: { names: ['细写'], loaded: '基础预设' } }, { answer: () => ({ prompts: [], extensions: {} }) })
  f.eval('var pm = SillyTavern.getPresetManager()')
  assert.deepEqual(JSON.parse(f.eval('JSON.stringify([pm.getAllPresets(), pm.getSelectedPresetName()])')), [['细写', '基础预设'], '基础预设'])
  // Taken out with the names, as scripts do: only the one read needs the wait.
  assert.equal(f.eval('var { presets, preset_names, settings } = pm.getPresetList(); preset_names["细写"]'), 0)
  assert.deepEqual(calls(await f.run('settings.then(() => pm.getCompletionPresetByName("细写"))')).map(([, ...args]) => args), [['细写']])
})

test('SillyTavern\'s lorebook files and a card\'s extension fields', async () => {
  const f = frame({ cardId: 'c1', cardData: { extensions: { had: 1 } }, books: { own: '卡书', library: ['江湖', '卡书'] } }, { answer: (op, { method, args: [name] = [] }) => (method === 'loadWorldInfo' && name === '江湖' ? { name, entries: { 0: { uid: 0, content: '灯' } } } : null) })
  f.eval('var st = SillyTavern.getContext()')
  assert.deepEqual(JSON.parse(f.eval('JSON.stringify(st.getWorldInfoNames())')), ['卡书', '江湖'])
  const told = async code => JSON.parse(await f.eval(`(async () => JSON.stringify((await ${code}) ?? 'undefined'))()`))
  assert.deepEqual([await told('st.loadWorldInfo("江湖")'), await told('st.loadWorldInfo("没有的")'), await told('st.loadWorldInfo("")')], [{ name: '江湖', entries: { 0: { uid: 0, content: '灯' } } }, { entries: {} }, 'undefined'])
  assert.deepEqual(calls(await f.run('st.saveWorldInfo("江湖", { entries: {} }, true)')), [['saveWorldInfo', '江湖', { entries: {} }]])
  assert.deepEqual([await f.run('st.saveWorldInfo("江湖")'), await f.run('st.saveWorldInfo("", {})'), await told('st.updateWorldInfoList()'), f.eval('st.reloadWorldInfoEditor("江湖")')], [[], [], 'undefined', undefined])

  assert.deepEqual(calls(await f.run('st.writeExtensionField(st.characterId, "tool", { 开: true })')), [['writeExtensionField', 'current', 'tool', { 开: true }, false]])
  assert.deepEqual(JSON.parse(f.eval('JSON.stringify([st.characters[st.characterId].data.extensions, st.characters[0].data.extensions, getCharData().data.extensions])')), Array(3).fill({ had: 1, tool: { 开: true } }), 'read back at once')
  assert.deepEqual(calls(await f.run('st.writeExtensionField(0, "had", st.constants.unset)')).map(([, ...args]) => args), [['current', 'had', null, true]])
  assert.equal(f.eval('"had" in st.characters[0].data.extensions'), false)
  assert.deepEqual(calls(await f.run('st.writeExtensionField("c2", "x", 1)')).map(([, ...args]) => args), [['c2', 'x', 1, false]])
  assert.match(await f.eval('st.writeExtensionField(undefined, "x", 1).catch(error => error.message)'), /哪张卡/)
  assert.match(await f.eval('st.writeExtensionFieldBulk([], "x", 1).catch(error => error.message)'), /^CicaTavern 没有 writeExtensionFieldBulk/)
})
