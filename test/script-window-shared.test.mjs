// A card's scripts in one window (web/compat.js, web/card-scripts.js): each a module of its own in a sandboxed frame, as
// they share SillyTavern's page there. What they share (globals, events, the window), what stays each one's own (its id,
// its variables, its buttons' listeners, what eventClearAll clears), one failing leaving the rest, and what the window
// hears from the page for them (another frame's event, storage, an event on "SillyTavern's window"). Run in a real
// browser, in a frame sandboxed as the app makes it; skipped where there is no Chrome or Edge.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { frameShim } from '../web/compat.js'
import { browserPath, openPage } from './browser-page.mjs'

const END = '</' + 'script>'
const SCRIPTS = [
  { key: 'c/甲', id: 'id-a', name: '甲', code: `
    window.log = []
    log.push('A-top:' + getScriptId())
    setTimeout(() => log.push('A-timer:' + getScriptId()), 50)
    eventOn('ping', () => log.push('A-ping:' + getScriptId()))
    eventOnButton('同名', () => log.push('A-button'))
    addEventListener('storage', event => log.push('storage:' + event.key + '=' + event.newValue))
    addEventListener('kaguya:gal-open', event => log.push('open:' + JSON.stringify(event.detail)))
    initializeGlobal('Shared', { from: 'A' })
    replaceVariables({ a: 1 }, { type: 'script' })
    window.emitA = () => eventEmit('ping')
    window.clearA = () => eventClearAll()
    window.fireA = () => parent.dispatchEvent(new CustomEvent('hello', { detail: 2 }))
    window.nameA = () => getIframeName()
    window.reloadA = () => reloadIframe()
    window.bound = getScriptId.bind(null)
  ` },
  { key: 'c/乙', id: 'id-b', name: '乙', code: `
    log.push('B-top:' + getScriptId())
    eventOn('ping', () => log.push('B-ping:' + getScriptId()))
    eventOnButton('同名', () => log.push('B-button'))
    eventOn('stay', () => log.push('B-stay'))
    waitGlobalInitialized('Shared').then(() => log.push('B-global:' + (window.Shared && window.Shared.from)))
    log.push('B-vars:' + JSON.stringify(getVariables({ type: 'script' })) + '/' + JSON.stringify(getVariables({ type: 'script', script_id: 'id-a' })))
    updateVariablesWith(async vars => { await new Promise(resolve => setTimeout(resolve, 200)); return { ...vars, late: 1 } }, { type: 'script' })
    const idB = () => getScriptId()
    setTimeout(() => window.emitA && log.push('B-last:' + idB()), 400)
  ` },
  { key: 'c/丙', id: 'id-c', name: '丙', code: `// 丙：第三行出错

throw new Error('丙坏了')` },
  { key: 'c/丁', id: 'id-d', name: '丁', code: `await new Promise(resolve => setTimeout(resolve, 1500)); log.push('D-done')` },
  { key: 'c/戊', id: 'id-e', name: '戊', code: `import { v } from 'https://example.invalid/mapped.js'; log.push('E-map:' + v)` },
  // One that has a function of its own by a name of the stand-in's, and one that takes such a name in a way not seen
  // beforehand (it is loaded again as it is): both run.
  { key: 'c/己', id: 'id-f', name: '己', code: `const getScriptName = () => 'my own'; log.push('F-own:' + getScriptName() + '/' + getScriptId())` },
  { key: 'c/庚', id: 'id-g', name: '庚', code: `const { ...getVariables } = {}; log.push('G-again:' + getScriptId() + '/' + Object.keys(getVariables).length)` },
  // One that puts its own function in place of one of those names, and later fails on something that is not a
  // program (JSON.parse): it has begun, so it is not loaded a second time.
  { key: 'c/辛', id: 'id-h', name: '辛', code: `eventMakeLast = eventMakeLast; log.push('H-start:' + getScriptId()); setTimeout(() => JSON.parse('{broken'), 100)` },
]
const contextOf = scripts => ({ names: { user: '你', char: '青' }, frame: 'f1', messageId: 0, lastId: 0, viewport: { height: 800, width: 1200 }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }], storage: { k: 'v' }, scriptFrame: '这张卡的脚本', scripts: scripts.map(({ key, id, name }) => ({ key, id, name })), vars: { latest: {}, message: {}, scripts: { 'c/乙': { b: 0 } } } })
const MAP = `<script type="importmap">${JSON.stringify({ imports: { 'https://example.invalid/mapped.js': 'data:text/javascript,export const v = 42' } })}${END}`
const dataOf = scripts => `<script type="application/json" id="agent-tavern-scripts">${JSON.stringify(scripts.map(s => s.code)).replace(/</g, '\\u003c')}${END}<script>window.__agentTavernRunScripts && window.__agentTavernRunScripts()${END}`
// The frame answers what the test asks of it (the page cannot reach into it); the page keeps what it asks of the app.
const ANSWER = `<script>addEventListener('message', async e => { if (e.data && e.data.ask) { let value; try { value = await (0, eval)(e.data.ask) } catch (error) { value = 'error: ' + error } parent.postMessage({ answer: e.data.seq, value }, '*') } }); parent.postMessage({ frameReady: true }, '*')${END}`
const frameOf = (scripts, map = '') => `<!doctype html><html><head><meta charset="utf-8">${map}${frameShim(contextOf(scripts))}</head><body>${ANSWER}${dataOf(scripts)}</body></html>`
const attribute = text => text.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const pageOf = frame => `<!doctype html><html><head><meta charset="utf-8"></head><body><iframe id="f" sandbox="allow-scripts" srcdoc="${attribute(frame)}"></iframe><script>
window.calls = []
addEventListener('message', e => { if (e.data && e.data.agentTavernCall) calls.push({ op: e.data.op, args: e.data.args }) })
window.ask = code => new Promise(resolve => {
  const seq = Math.random()
  const timer = setTimeout(() => { removeEventListener('message', on); resolve(null) }, 5000)
  function on(e) { if (e.data && e.data.answer === seq) { clearTimeout(timer); removeEventListener('message', on); resolve(e.data.value) } }
  addEventListener('message', on)
  document.getElementById('f').contentWindow.postMessage({ ask: code, seq }, '*')
})
window.tell = message => document.getElementById('f').contentWindow.postMessage(message, '*')
addEventListener('message', e => { if (e.data && e.data.frameReady) window.ready = true })
${END}</body></html>`

/**
 * The waits on a page of pageOf, each till what it waits on holds (`holds`: a function's source, run in the page), then
 * what was read with it; if it never does, read once more, for the assertion to show.
 * - `log(holds)`: the frame's window.log.
 * - `calls(holds)`: what the frame asked of the app.
 */
const waitsOf = view => ({
  log: (holds, ms = 20000) => view.until(`window.ask('JSON.stringify(window.log)').then(text => { const log = JSON.parse(text ?? 'null'); return log && (${holds})(log) ? text : null })`, ms)
    .catch(() => view.evaluate(`window.ask('JSON.stringify(window.log)')`)).then(text => JSON.parse(text ?? 'null')),
  calls: (holds, ms = 20000) => view.until(`(${holds})(window.calls) && JSON.stringify(window.calls)`, ms)
    .catch(() => view.evaluate('JSON.stringify(window.calls)')).then(text => JSON.parse(text)),
})

test("a card's scripts in one window: shared globals and events, each its own id, variables and buttons, one failing alone (drawn in a browser)", { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async () => {
  const server = createServer((request, response) => response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(pageOf(frameOf(SCRIPTS, MAP))))
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const view = await openPage(`http://127.0.0.1:${server.address().port}/`)
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms))
  try {
    await view.until('window.ready === true', 30000)
    const ask = async code => JSON.parse((await view.evaluate(`window.ask(${JSON.stringify(`JSON.stringify(${code})`)})`)) ?? 'null')
    const tell = message => view.evaluate(`window.tell(${JSON.stringify(message)})`)
    const calls = async () => JSON.parse(await view.evaluate('JSON.stringify(window.calls)'))
    const log = () => ask('window.log')
    const until = waitsOf(view)
    // E runs while D still waits on its own (1.5 s): a script's await holds back no other. Read as soon as E is in.
    const early = await until.log("log => log.includes('E-map:42')")
    assert.ok(early.includes('E-map:42'), `the next script ran, and the import map reached its module: ${early}`)
    assert.ok(!early.includes('D-done'))
    // Each in once D is done (its 1.5 s: past where 辛 failed, 100 ms after it began, and would have been loaded again).
    const LINES = ['A-top:id-a', 'B-top:id-b', 'A-timer:id-a', 'B-vars:{"b":0}/{"a":1}', 'B-global:A', 'D-done', 'F-own:my own/id-f', 'G-again:id-g/0', 'B-last:id-b', 'H-start:id-h']
    const started = await until.log(`log => ${JSON.stringify(LINES)}.every(line => log.includes(line))`)
    for (const line of LINES) assert.ok(started.includes(line), `${line} in ${started}`)
    assert.equal(started.filter(line => line.startsWith('H-start')).length, 1, 'a script that fails after it began is not loaded again')
    // B's variables saved after its own wait of 200 ms: waited for.
    let made = await until.calls("calls => calls.some(call => call.op === 'vars' && call.args.script === 'c/乙' && call.args.value.late === 1)")
    assert.ok(made.some(call => call.op === 'vars' && call.args.script === 'c/甲' && call.args.value.a === 1), 'A saved its variables as its own')
    assert.ok(made.some(call => call.op === 'vars' && call.args.script === 'c/乙' && call.args.value.late === 1 && call.args.value.b === 0), 'B saved its own after a wait, though others ran meanwhile')
    assert.ok(made.some(call => call.op === 'scriptError' && call.args.script === '丙' && /丙坏了/.test(call.args.message)), 'the one that failed is named')
    // With the line of its own code (the line put before it shares its first line) and its stack, for 错误日志.
    const failure = made.find(call => call.op === 'scriptError' && call.args.script === '丙')
    assert.equal(failure.args.line, 3)
    assert.match(failure.args.stack, /丙坏了/)
    assert.equal(await ask('nameA()'), 'TH-script--甲--id-a')
    assert.equal(typeof (await ask('bound()')), 'string', 'a bound function goes by the last script told, and does not throw')
    // An event one emits reaches the other here, and the page once (for other windows and the server).
    await ask('emitA()')
    const pinged = await until.log("log => log.includes('A-ping:id-a') && log.includes('B-ping:id-b')")
    assert.ok(pinged.includes('A-ping:id-a') && pinged.includes('B-ping:id-b'), `${pinged}`)
    made = await until.calls("calls => calls.some(call => call.op === 'scriptEvent' && call.args.type === 'ping')")
    assert.equal(made.filter(call => call.op === 'scriptEvent' && call.args.type === 'ping').length, 1)
    // A button of the same name of each: a press of B's reaches B only, and goes no further.
    await tell({ agentTavernButton: '同名', args: [], script: 'c/乙' })
    const pressed = await until.log("log => log.includes('B-button')")
    assert.ok(pressed.includes('B-button') && !pressed.includes('A-button'), `${pressed}`)
    // The page's event (another window's, delivered): heard, not passed back.
    const before = (await calls()).filter(call => call.op === 'scriptEvent').length
    const pings = (await log()).filter(line => /-ping:/.test(line)).length
    await tell({ agentTavernEvent: { type: 'ping', args: [] } })
    // Heard; then a while for what would be sent back to come.
    await until.log(`log => log.filter(line => /-ping:/.test(line)).length > ${pings}`)
    await wait(200)
    assert.equal((await calls()).filter(call => call.op === 'scriptEvent').length, before, 'not sent back to the page')
    // A clears all its listeners: B's stay.
    await ask('clearA()')
    const cleared = (await log()).length
    await tell({ agentTavernEvent: { type: 'ping', args: [] } })
    await tell({ agentTavernEvent: { type: 'stay', args: [] } })
    // Told in order: once stay is heard, ping has been too.
    const after = (await until.log(`log => log.slice(${cleared}).includes('B-stay')`)).slice(cleared)
    assert.deepEqual(after.sort(), ['B-ping:id-b', 'B-stay'].sort(), `${after}`)
    // Another frame of the card wrote its storage; an event on "SillyTavern's window" from a message frame.
    await tell({ agentTavernStorage: { key: 'k2', value: 'v2' } })
    await tell({ agentTavernParentEvent: { type: 'kaguya:gal-open', detail: { x: 1 } } })
    await until.log(`log => log.includes('storage:k2=v2') && log.includes('open:{"x":1}')`)
    assert.equal(await ask('localStorage.getItem("k2")'), 'v2')
    assert.equal(await ask('localStorage.getItem("k")'), 'v', 'what it was made with stays')
    assert.equal(await ask('Object.keys(localStorage).includes("receive")'), false)
    const heard = await log()
    assert.ok(heard.includes('storage:k2=v2') && heard.includes('open:{"x":1}'), `${heard}`)
    // What a script dispatches on "SillyTavern's window" goes to the page, for the other windows; a reload is asked of it.
    await ask('fireA()')
    await ask('reloadA()')
    made = await until.calls("calls => calls.some(call => call.op === 'parentEvent' && call.args.type === 'hello') && calls.some(call => call.op === 'reload')")
    assert.ok(made.some(call => call.op === 'parentEvent' && call.args.type === 'hello' && call.args.detail === 2))
    assert.ok(made.some(call => call.op === 'reload'))
  } finally {
    await view.close()
    server.close()
  }
})

// A script that is only a line loading its program from the web runs none of its own code: what is each script's own is
// told by the address its program came from (and the files beside it), and a listener of no telling is no script's own.
const PROGRAMS = {
  '/mods/one/index.js': `
    log.push('one:' + getScriptId())
    eventOnButton('开', () => log.push('one-button:' + getScriptId()))
    replaceVariables({ from: 'one' }, { type: 'script' })
    import('./part.js')
  `,
  '/mods/one/part.js': `setTimeout(() => log.push('one-part:' + getScriptName()), 30)`,
  '/mods/two/index.js': `
    log.push('two:' + getScriptId())
    eventOnButton('开', () => log.push('two-button:' + getScriptId()))
    replaceVariables({ from: 'two' }, { type: 'script' })
  `,
}

test("scripts that load their programs from the web are each told by where it came from: its id, its variables, its button (drawn in a browser)", { skip: browserPath() ? false : 'no Chrome or Edge on this machine', timeout: 120000 }, async () => {
  let page = ''
  const server = createServer((request, response) => {
    const program = PROGRAMS[new URL(request.url, 'http://x').pathname]
    if (program) return response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'access-control-allow-origin': '*' }).end(program)
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(page)
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const origin = `http://127.0.0.1:${server.address().port}`
  page = pageOf(frameOf([
    { key: 'c/甲', id: 'id-a', name: '甲', code: `window.log = []; log.push('A:' + getScriptId())` },
    { key: 'c/乙', id: 'id-b', name: '乙', code: `import '${origin}/mods/one/index.js'` },
    { key: 'c/丙', id: 'id-c', name: '丙', code: `import "${origin}/mods/two/index.js"` },
  ]))
  const view = await openPage(`${origin}/`)
  try {
    await view.until('window.ready === true', 30000)
    const ask = async code => JSON.parse((await view.evaluate(`window.ask(${JSON.stringify(`JSON.stringify(${code})`)})`)) ?? 'null')
    const tell = message => view.evaluate(`window.tell(${JSON.stringify(message)})`)
    const until = waitsOf(view)
    const LINES = ['A:id-a', 'one:id-b', 'two:id-c', 'one-part:乙']
    const started = await until.log(`log => ${JSON.stringify(LINES)}.every(line => log.includes(line))`)
    for (const line of LINES) assert.ok(started.includes(line), `${line} in ${started}`)
    const saved = (await until.calls("calls => calls.filter(call => call.op === 'vars').length >= 2")).filter(call => call.op === 'vars').map(call => [call.args.script, call.args.value.from])
    assert.deepEqual(saved, [['c/乙', 'one'], ['c/丙', 'two']], 'each saved its variables as its own')
    // A listener put there with no script in the call's stack (here: by the test itself) is no script's own.
    await ask(`void eventOnButton('开', () => log.push('nobody-button'))`)
    await tell({ agentTavernButton: '开', args: [], script: 'c/丙' })
    // Its listeners all called in the one press: once these two are in, any other would be too.
    const pressed = (await until.log("log => log.includes('two-button:id-c') && log.includes('nobody-button')")).filter(line => /button/.test(line))
    assert.deepEqual(pressed.sort(), ['nobody-button', 'two-button:id-c'], "丙's press reaches 丙's listener and the one of no telling, not 乙's")
  } finally {
    await view.close()
    server.close()
  }
})
