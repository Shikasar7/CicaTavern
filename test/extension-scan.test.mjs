// What the workshop looks for in an extension's code (server/workshop/extension-scan.mjs, extension-checks.mjs; plans/90 第
// 4.1、7 节 6): every way it has to find, one sample each; ordinary extensions, none of them taken for one that loads
// code from the web; manifest.json's new fields.
import assert from 'node:assert/strict'
import test from 'node:test'
import { readManifest, readPackage } from '../server/extension-format.mjs'
import { checkExtensionFile, withListing } from '../server/workshop/extension-checks.mjs'
import { readScript, scanExtension } from '../server/workshop/extension-scan.mjs'
import { cleanAccess, cleanHosts, hostListed, hostOf, moreAccess, sameAccess } from '../web/shared/extension-access.js'
import { zipEntries } from '../server/update/zip.mjs'
import { BROKEN, SAMPLES, packMade, packOf } from './extension-fixtures.mjs'

const scan = (code, files = {}) => scanExtension({ manifest: { main: 'index.js' }, files: Object.entries({ 'index.js': code, ...files }).map(([name, text]) => ({ name, data: Buffer.from(text) })) })
const zipOf = files => zipEntries(Object.entries(files).map(([name, text]) => ({ name, data: Buffer.from(text) })))
const check = (code, more = {}, files = {}, item = { version: '1.0.0' }) => checkExtensionFile({ name: 'x.cicaext', item, data: zipOf({
  'manifest.json': JSON.stringify({ format: 'cicatavern-extension', version: 1, id: 'one', name: '一个', about: '试', release: '1.0.0', app: { min: '4.0', tested: '4.0' }, access: { look: '样子' }, ...more }),
  'index.js': `export function activate(ctx) {}\n${code}`, ...files,
}) })
const codes = done => done.findings.map(one => one.code)

test('a script read: comments out, strings known, a regular expression no string and no comment', () => {
  const { code, text, strings } = readScript('const a = /["/]\\/\\/x/g; // "no"\nlet b = c / 2 / "d" /* `e` */ + `f${ g("h") }i` \nreturn /k"/')
  assert.deepEqual(strings.map(one => one.value), ['d', 'f\u0001i', 'h'])
  assert.ok(!/no|`e`/.test(text) && !/"no"/.test(code))
  assert.equal(text.length, code.length)
  assert.equal(readScript("'\\x68\\u0074\\u{74}p\\n'").strings[0].value, 'http\n')
  // Cut off anywhere, it ends.
  for (const broken of ['`${', '/*', '"abc', '`a${`b', '/[', "'\\"]) assert.ok(readScript(broken))
})

const REMOTE = {
  'import from': "import x from 'https://cdn.jsdelivr.net/npm/vue@3/dist/vue.esm-browser.js'",
  'import for its effects': "import '//unpkg.com/jquery'",
  'export from': "export * from \"https://esm.sh/lodash\"",
  'import()': "await import('https://esm.sh/three@0.160')",
  'import() of a template': 'await import(`https://esm.sh/${name}`)',
  'import() of a kept address': "const CDN = 'https://unpkg.com/'\nawait import(CDN + 'jquery')",
  'import() of a kept address in a template': "const CDN = 'https://unpkg.com/'\nawait import(`${CDN}jquery`)",
  'a script element': "const s = document.createElement('script')\ns.src = 'https://code.jquery.com/jquery-3.7.1.min.js'\ndocument.head.append(s)",
  'its src by setAttribute': "let s = document.createElement('script'); s.setAttribute('src', 'https://a.example/x.js')",
  'a script element with its src at once': "document.head.append(Object.assign(document.createElement('script'), { async: true, src: 'https://a.example/x.js' }))",
  'a script in a text': "page.innerHTML = '<script src=\"https://a.example/x.js\"></script>'",
  'a worker': "new Worker('https://a.example/worker.js')",
  importScripts: "importScripts('https://a.example/x.js')",
  'fetched, then eval': "const code = await (await fetch('https://a.example/x.js')).text()\neval(code)",
  'fetched, then new Function, by another name': "const res = await fetch(url)\nconst text = await res.text()\nconst body = text.trim()\nnew Function('ctx', body)(ctx)",
  'fetched and run in one chain': "fetch('https://a.example/x.js').then(r => r.text()).then(source => { log(); (0, eval)(source) })",
  'then(eval)': "fetch('https://a.example/x.js').then(r => r.text()).then(eval)",
  'fetched into a Blob to import': "const js = await fetch('https://a.example/x.js').then(r => r.text())\nawait import(URL.createObjectURL(new Blob([js], { type: 'text/javascript' })))",
  'WASM from the web': "await WebAssembly.instantiateStreaming(fetch('https://a.example/x.wasm'), {})",
  getScript: "$.getScript('https://a.example/x.js')",
}
test('code loaded from the web: every way there is a sample of, never let through', async () => {
  for (const [name, code] of Object.entries(REMOTE)) {
    assert.ok(scan(code).remote.length, name)
    const done = await check(code)
    assert.ok(done.findings.some(one => one.code === 'extension-remote-code' && one.level === 'error'), name)
  }
  assert.ok(scan('', { 'page.html': '<p>\n<script src="https://a.example/x.js"></script>' }).remote.some(one => one.file === 'page.html' && one.line === 2))
  assert.ok(scan('', { 'a.svg': '<svg xmlns="http://www.w3.org/2000/svg"><script href="https://a.example/x.js"/></svg>', 'b.svg': '<svg><script>import("https://a.example/x.js")</script></svg>' }).remote.some(one => one.file === 'b.svg'))
  // In a comment, or only spoken of, it is not.
  assert.deepEqual(scan("// import('https://a.example/x.js')\n/* <script src=\"https://a.example/x.js\"> */\nconst help = '看 https://a.example/x.js'").remote, [])
})

test('to be read: text run as code, addresses not told, scripts and workers made of text', () => {
  const what = (code, files) => [...new Set(scan(code, files).dynamic.map(one => one.what))]
  assert.deepEqual(what('eval(ctx.x)'), ['eval'])
  assert.deepEqual(what("window.eval('1')"), ['eval'])
  assert.deepEqual(what("new Function('a', 'return a')"), ['eval'])
  assert.deepEqual(what("(() => {}).constructor('return this')()"), ['eval'])
  assert.deepEqual(what("setTimeout('go()', 10)"), ['eval'])
  assert.deepEqual(what('const run = eval'), ['eval'])
  assert.deepEqual(what('import(where)'), ['import'])
  assert.deepEqual(what("import('data:text/javascript,1')"), ['import'])
  assert.deepEqual(what("new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))"), ['worker', 'blob'])
  assert.deepEqual(what("const s = document.createElement('script'); s.textContent = code"), ['script'])
  assert.deepEqual(what('WebAssembly.instantiate(bytes)'), ['wasm'])
  // Of the package itself: nothing to look into.
  assert.deepEqual(what("import('./b.js'); import(new URL('./c.js', import.meta.url)); new Worker(new URL('w.js', import.meta.url), { type: 'module' }); setTimeout(() => {}, 1)"), [])
  const { carriers } = scan('', { 'a.svg': '<svg onload="go()"/>', 'plain.svg': '<svg><path/></svg>', 'p.html': '<script>1</script>', 'x.wasm': '' })
  assert.deepEqual(carriers, [{ file: 'a.svg', what: 'svg' }, { file: 'p.html', what: 'html' }, { file: 'x.wasm', what: 'wasm' }])
})

test('what it uses: each of access, by the interface or the call', () => {
  const uses = code => Object.entries(scan(code).uses).filter(([, list]) => list.length).map(([name]) => name).sort()
  assert.deepEqual(uses('ctx.onRender(({ element }) => {})'), ['look'])
  assert.deepEqual(uses("document.querySelector('.topbar').append(x)"), ['look'])
  assert.deepEqual(uses('ctx.chat().messages; ctx.card()'), ['chats'])
  assert.deepEqual(uses('await ctx.api(`/api/chats/${id}`)'), ['chats'])
  assert.deepEqual(uses("await ctx.api(`/api/chats/${id}/messages/${node}`, { method: 'PUT', body })"), ['edit'])
  assert.deepEqual(uses("fetch('/api/worldbooks', { method: 'POST' })"), ['edit'])
  assert.deepEqual(uses('ctx.beforeSend(text => text)'), ['send'])
  assert.deepEqual(uses("document.getElementById('send').click()"), ['look', 'send'])
  assert.deepEqual(uses("ctx.api(`/api/chats/${id}/turn`, { method: 'POST', body })"), ['model', 'send'])
  assert.deepEqual(uses("ctx.api(`/api/chats/${id}/frame-generate`, { method: 'POST', body })"), ['model'])
  assert.deepEqual(uses("ctx.api('/api/tts', { method: 'POST', body })"), ['model'])
  assert.deepEqual(uses("ctx.api('/api/settings', { method: 'PUT', body })"), ['settings'])
  assert.deepEqual(uses("ctx.api('/api/providers/export', { method: 'POST' })"), ['keys'])
  assert.deepEqual(uses("ctx.api(`/api/providers/${id}`, { method: 'PUT', body })"), ['keys'])
  assert.deepEqual(uses("ctx.api('/api/providers/models', { method: 'POST', body })"), ['keys'])
  assert.deepEqual(uses("ctx.api('/api/backup/export', { method: 'POST' })"), ['data'])
  assert.deepEqual(uses("ctx.api('/api/frame-fetch', { method: 'POST', body: { url } })"), ['net'])
  // Its own files, its storage, what it says: nothing.
  assert.deepEqual(uses("ctx.storage.set('a', 1); ctx.ui.toast('b'); ctx.command({ name: 'c', run() {} })"), [])
  const { guarded } = scan("ctx.api('/api/extensions', { method: 'POST', body })\nctx.api('/api/workshop/settings', { method: 'PUT' })\ndocument.getElementById('extensions-rescue')?.remove()")
  assert.deepEqual(guarded.map(one => one.line), [1, 2, 3])
})

test('addresses: used, only spoken of, put together; library hosts count too', () => {
  const { hosts, built } = scan([
    "fetch('https://API.example.com/v1')", "img.src = 'https://cdn.jsdelivr.net/gh/a/b.png'", "new WebSocket('wss://live.example.com:8443/x')",
    "a.href = 'https://home.example.com'", "say('说明在 https://doc.example.com/x')", "box.innerHTML = '<img src=\"//pics.example.com/a.png\"><a href=\"https://home.example.com\">'",
    "el.setAttributeNS('http://www.w3.org/1999/xlink', 'x', 1)", 'fetch(address)', 'fetch(`https://${host}/x`)', 'fetch(`https://ok.example.com/${id}`)', "fetch('./list.json')", "x.open('GET', where)", 'dialog.open()',
  ].join('\n'), { 'style.css': '/* https://no.example.com */\n.a{background:url(https://css.example.com/a.png)}' })
  const of = link => [...new Set(hosts.filter(one => one.link === link).map(one => one.host))].sort()
  assert.deepEqual(of(false), ['api.example.com', 'cdn.jsdelivr.net', 'css.example.com', 'live.example.com:8443', 'ok.example.com', 'pics.example.com'])
  assert.deepEqual(of(true), ['doc.example.com', 'home.example.com'])
  assert.deepEqual(built.map(one => one.line), [8, 9, 12])
})

test('not to be read: long lines, long texts, odd names; a library by its name, version and print', () => {
  const { opaque } = scan(`const a = '${'QUJD'.repeat(200)}'\nconst _0x1a2b3 = _0x4c5d6(_0x7e8f9, _0xabcde, _0x12345)\nconst b = [${'1, '.repeat(500)}]\nconst pic = 'data:image/png;base64,${'QUJD'.repeat(200)}'.length`)
  assert.deepEqual([...new Set(opaque.map(one => one.what))].sort(), ['long-line', 'names', 'string'])
  assert.deepEqual(opaque.filter(one => one.what === 'string').map(one => one.line), [1])
  const min = `/*! Sparkle v2.4.1 | (c) someone | MIT */\n!function(){${'var a=1;'.repeat(600)}document.querySelector("a")}()`
  const { libraries, uses, lines } = scan('', { 'lib/sparkle.min.js': min, 'marked-12.0.2.js': 'export const x = 1', 'app.min.js': `${'var a=1;'.repeat(600)}` })
  assert.deepEqual(libraries.map(({ sha256: print, ...one }) => { assert.match(print, /^[0-9a-f]{64}$/); return one }), [
    { file: 'app.min.js', name: 'app', version: '' }, { file: 'lib/sparkle.min.js', name: 'Sparkle', version: '2.4.1' }, { file: 'marked-12.0.2.js', name: 'marked', version: '12.0.2' }])
  assert.equal(uses.look.length, 0, 'what a library does of the page is not the extension\'s to say')
  assert.equal(lines, 0)
})

// Five ordinary ones, each doing what such an extension does.
const ORDINARY = {
  weather: ["import { draw } from './draw.js'\nconst SITE = 'https://weather.example.com'\nexport async function activate(ctx) {\n  const res = await fetch(`${SITE}/v1/now?city=${encodeURIComponent('x')}`)\n  const data = await res.json()\n  ctx.ui.style(`.w{color:${data.color}}`)\n  draw(data)\n}", { 'draw.js': "export const draw = data => { document.querySelector('.topbar').textContent = data.text }" }],
  template: ["export function activate(ctx) {\n  const make = new Function('data', 'return `' + ctx.release + '`')\n  fetch('./words.json').then(res => res.json()).then(words => { document.body.title = make(words) })\n}", { 'words.json': '{}' }],
  charts: ["import './vendor/chart.min.js'\nexport function activate(ctx) {\n  ctx.ui.menu({ label: '图', run: () => new window.Chart(document.createElement('canvas')) })\n}", { 'vendor/chart.min.js': `/*! Chart.js v4.4.0 | https://www.chartjs.org */\n!function(e){var t=document.createElement("script");fetch(e).then(function(a){return a.text()}).then(function(a){new Function(a)});${'var a=1;'.repeat(500)}}()` }],
  summary: ["export function activate(ctx) {\n  ctx.command({ name: '总结', async run() {\n    const chat = ctx.chat()\n    const answer = await ctx.api(`/api/chats/${chat.id}/frame-generate`, { method: 'POST', body: { prompt: chat.messages.map(one => one.text).join('\\n') } })\n    await ctx.ui.dialog({ title: '总结', body: answer.text })\n  } })\n}"],
  music: ["export function activate(ctx) {\n  const audio = new Audio('https://music.example.com/a.mp3')\n  const worker = new Worker(new URL('./beat.js', import.meta.url))\n  worker.onmessage = event => { audio.volume = event.data }\n  const page = document.createElement('iframe')\n  page.src = 'https://music.example.com/player'\n  return () => worker.terminate()\n}", { 'beat.js': 'importScripts("./math.js"); postMessage(1)', 'math.js': 'self.x = 1' }],
}
test('ordinary extensions, and the kit\'s own: none taken for one that loads code from the web', async () => {
  for (const [name, [code, files]] of Object.entries(ORDINARY)) {
    assert.deepEqual(scan(code, files).remote, [], name)
    const done = await check(code, {}, files)
    assert.deepEqual(done.findings.filter(one => one.level === 'error'), [], name)
  }
  for (const folder of Object.values(SAMPLES)) {
    const done = await checkExtensionFile({ name: 'x.cicaext', data: Buffer.from(await packOf(folder), 'base64'), item: { version: '1.0.0' } })
    assert.deepEqual(done.findings.filter(one => one.level !== 'info'), [], folder)
    assert.deepEqual(done.findings.map(one => one.code), ['extension-code'], folder)
  }
  for (const folder of Object.values(BROKEN)) assert.deepEqual((await checkExtensionFile({ data: Buffer.from(await packOf(folder), 'base64') })).scan.remote, [])
})

test('against what is written: what is missing, wrong, unsaid or not found', async () => {
  const words = async (...args) => (await check(...args)).findings.filter(one => one.code !== 'extension-code').map(one => `${one.code}: ${one.message}`)
  assert.deepEqual(await words('ctx.onRender(x)'), [])
  assert.match((await words('', { access: undefined }))[0], /^extension-access: 没写 access/)
  assert.match((await words('', { access: { look: '', fly: 'x' } })).join('\n'), /认不出的项：fly[\s\S]*access 的 look（改界面和消息的样子）没写原因/)
  assert.match((await words("fetch('https://a.example/x')", { access: { net: '取图' } })).join('\n'), /写了 net，hosts 里没写[\s\S]*代码里有 a\.example，hosts 里没写：index\.js:2/)
  assert.match((await words('ctx.onRender(x)', { hosts: ['a.example'] })).join('\n'), /写了 hosts，access 里没写 net/)
  assert.match((await words('', { hosts: ['a b'], access: { net: 'x' } })).join('\n'), /写得不对的地址：a b/)
  assert.match((await words('', { release: '1.0' })).join('\n'), /release 要写成 1\.0\.0[\s\S]*两个要一样/)
  assert.match((await words("ctx.api('/api/providers/export', { method: 'POST' })")).join('\n'), /用到了「用到你的 API 密钥」，access 里没写 keys：index\.js:2/)
  assert.match((await words('', { access: { look: 'x', keys: 'y' } })).join('\n'), /^extension-unseen: 写了但代码里没找到：keys、look$/)
  assert.deepEqual(await words("ctx.onRender(x); fetch('https://b.a.example/x')", { access: { look: 'x', net: 'x' }, hosts: ['*.a.example'] }), [])
  // Handed from person to person, nothing has to be said: told, not refused.
  const local = await check('', { access: undefined, release: 'v2' }, {}, null)
  assert.deepEqual([...new Set(codes(local))], ['extension-access-local'])
  assert.ok(local.findings.every(one => one.level === 'warn'))
  assert.ok(codes(await check('x()\n'.repeat(5001))).includes('extension-long'))
  assert.deepEqual(codes(await checkExtensionFile({ name: 'x', data: Buffer.from('no') })), ['extension-unreadable'])
})

test('manifest.json: access, hosts and source read, wrong ones left out; none written is told apart; written in for the workshop', async () => {
  const read = more => readManifest({ format: 'cicatavern-extension', version: 1, id: 'one', name: '一', ...more })
  assert.deepEqual([read({}).access, read({}).hosts, read({}).source], [null, [], ''])
  assert.deepEqual(read({ access: { net: ' 取图 ', look: 'a', other: 'x', keys: 5 }, hosts: ['https://A.example/x', 'a.example', '*.b.example', 'no good', 7], source: 'https://github.com/a/b' }),
    { ...read({}), access: { net: '取图', look: 'a' }, hosts: ['*.b.example', 'a.example'], source: 'https://github.com/a/b' })
  for (const source of ['http://a.example', 'javascript:alert(1)', 'https://a b', 5]) assert.equal(read({ source }).source, '')
  // As a record keeps it, read again: the same.
  const once = read({ access: { look: 'a' }, hosts: ['a.example'], source: 'https://a.example' })
  assert.deepEqual(readManifest({ ...once, format: 'cicatavern-extension', version: 1 }), once)
  assert.deepEqual([hostOf('HTTPS://A.b/c'), hostOf('localhost:80'), hostOf('a..b'), hostOf('')], ['a.b', 'localhost:80', '', ''])
  assert.deepEqual([cleanAccess([]), cleanAccess({}), cleanHosts('x')], [null, {}, []])
  assert.ok(hostListed('x.b.example', ['*.b.example']) && !hostListed('b.example', ['*.b.example']))
  assert.equal(moreAccess({ access: { look: 'a' }, hosts: ['*.a.example'] }, { access: { look: 'b' }, hosts: ['x.a.example'] }), null)
  assert.deepEqual(moreAccess({ access: { look: 'a' }, hosts: [] }, { access: { look: 'a', keys: 'k' }, hosts: ['a.example'] }), { access: ['keys'], hosts: ['a.example'] })
  assert.ok(sameAccess({ access: { look: 'a' } }, { access: { look: 'a' }, hosts: [] }) && !sameAccess({ access: { look: 'a' } }, { access: { look: 'b' } }))
  const { files } = await readPackage(Buffer.from(packMade('one', 'export function activate() {}'), 'base64'))
  const again = await readPackage(zipEntries(withListing(files, { access: { net: 'x' }, hosts: ['a.example'], release: '2.0.0' })))
  assert.deepEqual([again.manifest.access, again.manifest.hosts, again.manifest.release, again.manifest.id], [{ net: 'x' }, ['a.example'], '2.0.0', 'one'])
})
