// A card's page and the pages it makes, one world (web/frame-world.js, plans/92): an inner page reaches the outer
// one as in SillyTavern, however it is made; and what the frame is kept from is kept from both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createFrameWorld, platformSeen } from '../web/frame-world.js'
import { worldNeed } from '../web/shared/frame-world.js'
import { browserPath, openPage } from './browser-page.mjs'
import { instance } from './sync-helpers.mjs'

const skip = browserPath() ? false : 'no Chrome or Edge on this machine'
const END = '</' + 'script>'
const CONTEXT = { names: { user: '你', char: '青' }, chatId: 'c1', cardId: 'card1', messageId: 0, lastId: 0, vars: { latest: {}, message: {} }, books: { own: '' }, viewport: { height: 800, width: 1200 }, messages: [{ message_id: 0, name: '青', role: 'assistant', message: '开场' }], storage: {}, storageRoom: 1000 }

/** The app's page, no chat open; `add(name, html, more)` puts a card's frame on it; what frames post as { told } is in `told`. */
async function open(t, { apart = false } = {}) {
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) { window.secret = 'S'; window.told = {}; window.from = {}; addEventListener('message', ({ data, origin }) => { if (data?.told) { Object.assign(told, data.told); for (const name of Object.keys(data.told)) from[name] = origin } }); ${apart ? "try { localStorage.setItem('cicatavern.framesApart', '1') } catch {}" : ''} }` })
  await page.cdp('Page.navigate', { url: app.base + '/' })
  await page.until("document.documentElement.dataset.edition")
  await page.evaluate("import('/frame-world.js').then(({ frameWorld }) => frameWorld.settled())")
  const add = (name, page_, more = {}) => {
    const html = more.scriptsOff || more.ordinary || worldNeed(page_).world ? page_ : page_ + WORLD
    return page.evaluate(`import('/render.js').then(({ htmlFrame }) => { const frame = htmlFrame(${JSON.stringify(html)}, { ...${JSON.stringify(CONTEXT)}, appOrigin: location.origin, ...${JSON.stringify(more)} }); frame.id = ${JSON.stringify(name)}; document.body.append(frame) })`)
  }
  return { ...app, page, add, told: (name, ms = 15000) => page.until(`told[${JSON.stringify(name)}]`, ms) }
}
// For a page that makes none of its own, to be loaded as one that does.
const WORLD = '<!-- frame.srcdoc = parent.page -->'
const tell = (name, value) => `window.top.postMessage({ told: { ${JSON.stringify(name)}: ${value} } }, '*')`
const text = value => JSON.stringify(value).replaceAll('</', '<\\/')

// What an inner page finds, told by the way it was made.
const INNER = way => `<!doctype html><html><head><title>inner</title></head><body><p id="p">里面</p><script>
(async () => {
  const said = {}
  const check = (name, run) => { try { said[name] = run() } catch (error) { said[name] = 'THROWN ' + error } }
  check('mode', () => document.compatMode)
  check('its words', () => document.getElementById('p').textContent === '\\u91cc\\u9762' && document.characterSet)
  check('calls the outer page', () => parent.shared({ a: 1 }))
  check('one object', () => { parent.box.n = '${way}'; return parent.box.n })
  check('its document', () => parent.document.title)
  check('its frame', () => Boolean(frameElement && frameElement.localName === 'iframe'))
  check('the tavern through it', () => parent.SillyTavern.getContext().name2)
  check('the host window by parent and by top', () => window.top === parent.parent && window.top.SillyTavern.name2 === '青' && window.top !== window.parent)
  check('storage is the outer page\\'s', () => { localStorage.setItem('inner', '${way}'); return parent.localStorage.getItem('inner') })
  check('an id', () => crypto.randomUUID().length)
  check('the app stays out of reach', () => { for (const name of ['secret', 'document', 'localStorage']) { try { void Reflect.get(window, 'top')[name]; return 'REACHED ' + name } catch {} } return true })
  said.database = await new Promise(done => { try { const ask = indexedDB.open('x'); ask.onsuccess = () => done(true); ask.onerror = () => done(String(ask.error)) } catch (error) { done('THROWN ' + error) } })
  check('one more inside', () => { const frame = document.createElement('iframe'); window.deep = found => { said.deep = found; ${tell(way, 'said')} }; frame.srcdoc = '<script>parent.deep([parent.parent.box.n, typeof localStorage.setItem, window.top.SillyTavern.name2].join())<\\/script>'; document.body.append(frame); return true })
})()
${END}</body></html>`
const FOUND = way => ({
  mode: 'CSS1Compat', 'its words': 'UTF-8', 'calls the outer page': 'called 1', 'one object': way, 'its document': '外面', 'its frame': true, 'the tavern through it': '青',
  'the host window by parent and by top': true, "storage is the outer page's": way, 'an id': 36, 'the app stays out of reach': true, database: true, 'one more inside': true, deep: `${way},function,青`,
})
const OUTER = make => `<!doctype html><html><head><title>外面</title></head><body><script>
window.shared = one => 'called ' + one.a
window.box = {}
const page = ${text(INNER('WAY'))}
const attribute = html => html.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
const add = make => { const frame = document.createElement('iframe'); make(frame); document.body.append(frame); return frame }
${make}
${END}</body></html>`
const WAYS = {
  srcdoc: 'add(frame => { frame.srcdoc = page })',
  attribute: "add(frame => frame.setAttribute('srcdoc', page))",
  markup: `document.body.insertAdjacentHTML('beforeend', '<div><iframe srcdoc="' + attribute(page) + '"></iframe></div>')`,
  file: "add(frame => { const at = URL.createObjectURL(new Blob([page], { type: 'text/html' })); frame.src = at; URL.revokeObjectURL(at) })",
  'file in markup': `document.body.insertAdjacentHTML('beforeend', '<iframe src="' + URL.createObjectURL(new Blob([page], { type: 'text/html' })) + '"></iframe>')`,
  'written into': 'const doc = add(() => {}).contentWindow.document; doc.open(); doc.write(page); doc.close()',
  'the document written into': 'const doc = add(() => {}).contentDocument; doc.open(); doc.write(page); doc.close()',
}

test('an inner page and the card\'s page are one world, however it is made', { skip, timeout: 60000 }, async t => {
  const { page, add, told } = await open(t)
  assert.equal(await page.evaluate("import('/frame-world.js').then(({ frameWorld }) => frameWorld.on + frameWorld.why)"), 'true')
  for (const [way, make] of Object.entries(WAYS)) await add(way, OUTER(make).replaceAll('WAY', way))
  // In the page's own HTML, as it comes.
  await add('own markup', OUTER('').replaceAll('WAY', 'own markup').replace('</body>', `<iframe srcdoc="${INNER('own markup').replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"></iframe></body>`))
  for (const way of [...Object.keys(WAYS), 'own markup']) {
    await told(way)
    assert.deepEqual(await page.evaluate(`told[${JSON.stringify(way)}]`), FOUND(way), way)
  }
})

test('a frame given a file\'s address says so, and goes on to another address or to HTML of its own', { skip, timeout: 60000 }, async t => {
  const { page, add, told } = await open(t)
  await add('turns', OUTER(`
    const at = URL.createObjectURL(new Blob(['<!doctype html><p id="p">一</p>'], { type: 'text/html' }))
    const frame = add(frame => { frame.src = at })
    const loaded = () => new Promise(done => frame.addEventListener('load', done, { once: true }))
    ;(async () => {
      await loaded()
      const said = { src: frame.src === at, srcdoc: frame.srcdoc, text: frame.contentDocument.getElementById('p').textContent }
      let next = loaded(); frame.srcdoc = '<p id="p">二</p>'; await next
      said.html = [frame.srcdoc, frame.contentDocument.getElementById('p').textContent]
      next = loaded(); frame.removeAttribute('srcdoc'); frame.src = at; await next
      next = loaded(); frame.setAttribute('src', 'about:blank'); await next
      said.away = [frame.hasAttribute('srcdoc'), frame.src, frame.contentDocument.body.textContent]
      ${tell('turns', 'said')}
    })()`))
  await told('turns')
  assert.deepEqual(await page.evaluate('told.turns'), { src: true, srcdoc: '', text: '一', html: ['<p id="p">二</p>', '二'], away: [false, 'about:blank', ''] })
})

test('the outer page reaches in; what it set reads back as it set it', { skip, timeout: 60000 }, async t => {
  const { page, add, told } = await open(t)
  await add('reach', OUTER(`
    const html = '<p id="p">里面</p><script>window.answer = () => parent.box<\\/script>'
    const frame = add(frame => { frame.__host = { a: 1 }; frame.srcdoc = html })
    frame.addEventListener('load', () => {
      const inner = frame.contentWindow
      const said = { text: frame.contentDocument.getElementById('p').textContent, same: inner.answer() === window.box, srcdoc: frame.srcdoc === html, scripts: frame.contentDocument.scripts.length, host: inner.frameElement.__host === frame.__host }
      addEventListener('message', event => { if (event.data === 'hi') { said.source = event.source === inner; ${tell('reach', 'said')} } })
      inner.eval("parent.postMessage('hi', '*')")
    })`))
  await told('reach')
  assert.deepEqual(await page.evaluate('told.reach'), { text: '里面', same: true, srcdoc: true, scripts: 1, host: true, source: true })
})

test('a page as any other: what its scripts promised is done before the next runs; its addresses are the app\'s; a base of its own is kept', { skip, timeout: 60000 }, async t => {
  const { page, add, told, base } = await open(t)
  await add('plain', `<script>window.log = []; Promise.resolve().then(() => log.push('promised'))${END}<script>log.push('next')${END}<script>addEventListener('load', () => { log.push(document.compatMode, document.characterSet, new URL('x', document.baseURI).href); ${tell('plain', 'log')} })${END}`)
  for (const [name, doctype] of [['none', ''], ['old', '<!DOCTYPE HTML PUBLIC "-//W3C//DTD HTML 3.2 Final//EN">']]) await add(name, `${doctype}<html><body><script>${tell(name, 'document.compatMode')}${END}</body></html>`)
  for (const name of ['none', 'old']) assert.equal(await told(name), 'CSS1Compat', 'in standards mode whatever its doctype, as a page from srcdoc is')
  await add('based', `<!doctype html><html><head><base href="https://a.example/b/"></head><body><script>${tell('based', "new URL('x', document.baseURI).href")}${END}</body></html>`)
  await told('plain')
  assert.deepEqual(await page.evaluate('told.plain'), ['promised', 'next', 'CSS1Compat', 'UTF-8', `${base}/x`])
  assert.equal(await told('based'), 'https://a.example/b/x')
})

test('the frame keeps to itself: not the app, not another card, not under the app\'s name; one gone elsewhere is emptied without the app\'s origin', { skip, timeout: 60000 }, async t => {
  const { page, add, told } = await open(t)
  await add('other', `<script>window.box = 1${END}<p>另一张</p>`, { cardId: 'card2' })
  await page.until("document.getElementById('other').dataset.loaded !== undefined")
  await add('kept', `<script>(async () => {
    const real = Reflect.get(window, 'top')
    const said = {}
    const attempt = (name, run) => { try { said[name] = String(run()) } catch (error) { said[name] = error.name } }
    attempt('the app\\'s window', () => real.secret)
    attempt('its document', () => real.document.title)
    attempt('its storage', () => real.localStorage.length)
    for (let i = 0; i < real.frames.length; i++) if (real.frames[i] !== window) attempt('another card', () => real.frames[i].box)
    attempt('the app taken away', () => { real.location = 'about:blank#gone'; return 'tried' })
    said.origin = self.origin
    said.asks = await fetch(CicaTavern ? '/api/health' : '').then(answer => answer.status, () => 'refused')
    ${tell('kept', 'said')}
  })()${END}`)
  await told('kept')
  const said = await page.evaluate('told.kept')
  assert.deepEqual(said, { "the app's window": 'SecurityError', 'its document': 'SecurityError', 'its storage': 'SecurityError', 'another card': 'SecurityError', 'the app taken away': 'SecurityError', origin: 'null', asks: 'refused' })
  assert.equal(await page.evaluate('from.kept'), 'null')
  assert.equal(await page.evaluate("document.getElementById('kept').contentDocument"), null, 'nor the app it')

  // Gone to another page, which asks for the card's page as a loading page does, and by the frame's own marks.
  const elsewhere = createServer((_, response) => response.writeHead(200, { 'content-type': 'text/html' }).end(`<script>const real = parent; addEventListener('message', event => real.postMessage({ told: { given: JSON.stringify(event.data) } }, '*')); for (let i = 1; i < 9; i++) for (const key of ['', undefined]) real.postMessage({ agentTavernPage: 'f' + i, agentTavernKey: key }, '*')${END}`))
  await new Promise(resolve => elsewhere.listen(0, '127.0.0.1', resolve))
  t.after(() => { elsewhere.closeAllConnections?.(); elsewhere.close() })
  await add('gone', `<script>setTimeout(() => location.replace('http://127.0.0.1:${elsewhere.address().port}/'), 100)${END}`)
  await page.until("'away' in document.getElementById('gone').dataset")
  assert.equal(await page.evaluate('told.given ?? null'), null, 'the page is given to its own loading page only')
  await new Promise(resolve => setTimeout(resolve, 500))
  assert.deepEqual(await page.evaluate("(() => { const frame = document.getElementById('gone'); return [frame.sandbox.contains('allow-same-origin'), frame.contentDocument === null, frame.srcdoc.includes(\"default-src 'none'\")] })()"), [false, true, true])
})

test("`pageload` is the load of the card's page, each time it loads", { skip, timeout: 60000 }, async t => {
  const { page, add, told } = await open(t)
  await page.evaluate("import('/render.js').then(({ htmlFrame }) => { window.count = { load: 0, pageload: 0 }; const make = document.createElement.bind(document); document.createElement = name => { const one = make(name); if (name === 'iframe') for (const type of ['load', 'pageload']) one.addEventListener(type, () => { window.count[type]++ }); return one } })")
  await add('twice', `<p>页</p><script>addEventListener('message', ({ data }) => data === 'again' && location.reload()); addEventListener('load', () => ${tell('twice', "SillyTavern.name2 + document.querySelector('p').textContent")})${END}`)
  assert.equal(await told('twice'), '青页')
  await page.evaluate("told.twice = ''; document.getElementById('twice').contentWindow.postMessage('again', '*')")
  assert.equal(await told('twice'), '青页', 'loaded anew: the same page')
  await page.until('window.count.pageload === 2')
  assert.deepEqual(await page.evaluate('window.count'), { load: 4, pageload: 2 })
  await new Promise(resolve => setTimeout(resolve, 2300))
  assert.equal(await page.evaluate("'away' in document.getElementById('twice').dataset"), false)
})

test('a frame with its scripts off is loaded as before, never from an address', { skip, timeout: 60000 }, async t => {
  const { page, add } = await open(t)
  await add('off', `<p>只看</p><script>${tell('off', '1')}${END}`, { scriptsOff: true })
  await add('nobody', `<p>没主的</p><script>${tell('off', '1')}${END}`, { cardId: '', ordinary: true })
  await page.until("['off', 'nobody'].every(name => document.getElementById(name).contentDocument?.body?.textContent)")
  for (const name of ['off', 'nobody']) {
    assert.deepEqual(await page.evaluate(`(() => { const frame = document.getElementById(${JSON.stringify(name)}); return [frame.hasAttribute('src'), frame.hasAttribute('srcdoc'), frame.sandbox.contains('allow-scripts')] })()`), [false, true, false], name)
  }
  assert.equal(await page.evaluate('told.off ?? null'), null)
  // And no frame has both a page of the app's origin and scripts.
  await add('on', '<p>开着</p><script>1' + END)
  assert.deepEqual(await page.evaluate("[...document.querySelectorAll('iframe')].filter(frame => frame.sandbox.contains('allow-scripts') && frame.sandbox.contains('allow-same-origin') && (frame.hasAttribute('srcdoc') || !/^data:/.test(frame.getAttribute('src')))).length"), 0)
})

test('a workshop card\'s list of addresses holds for the pages it makes, each way', { skip, timeout: 60000 }, async t => {
  const hits = new Set()
  const web = createServer((request, response) => { hits.add(request.url); response.writeHead(200, { 'access-control-allow-origin': '*' }).end('x') })
  await new Promise(resolve => web.listen(0, '127.0.0.1', resolve))
  t.after(() => { web.closeAllConnections?.(); web.close() })
  const at = `http://127.0.0.1:${web.address().port}`
  const { page, add, told } = await open(t)
  const reach = (card, way) => `fetch('${at}/${card}-${way}').catch(() => {}); new Image().src = '${at}/${card}-${way}-picture'`
  const body = card => `<!doctype html><html><body><script>
    ${reach(card, 'self')}
    const add = make => { const frame = document.createElement('iframe'); make(frame); document.body.append(frame); return frame }
    const page = way => '<script>const at = ${text(at)}, way = "' + way + '"; fetch(at + "/${card}-" + way).catch(() => {}); new Image().src = at + "/${card}-" + way + "-picture"<\\/script>'
    add(frame => { frame.srcdoc = page('srcdoc') })
    add(frame => { frame.src = URL.createObjectURL(new Blob([page('file')], { type: 'text/html' })) })
    add(frame => { frame.src = 'data:text/html,' + encodeURIComponent(page('data')) })
    const blank = add(() => {})
    blank.contentWindow.fetch('${at}/${card}-blank').catch(() => {})
    const written = add(() => {}).contentDocument
    written.write(page('written')); written.close()
    setTimeout(() => ${tell(`list-${card}`, '1')}, 1500)
  ${END}</body></html>`
  await add('held', body('held'), { hosts: [] })
  await add('free', body('free'), { cardId: 'card2' })
  await told('list-held')
  await told('list-free')
  assert.deepEqual([...hits].filter(url => url.startsWith('/held')), [])
  for (const way of ['self', 'srcdoc', 'file', 'data', 'blank', 'written']) assert.ok(hits.has(`/free-${way}`), `${way}: tried, and let through where nothing holds it`)
})

test('what the browser gives a secure page only: an id, copying after a click, crypto.subtle through the app', { skip, timeout: 60000 }, async t => {
  const { page, add, told } = await open(t)
  await page.cdp('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {})
  await add('secure', `<button id="copy" style="position:fixed;inset:0;width:300px;height:80px">复制</button><script>(async () => {
    const said = { secure: isSecureContext, id: /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(crypto.randomUUID()), two: crypto.randomUUID() !== crypto.randomUUID() }
    said.digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('abc')))].slice(0, 4).join()
    const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])
    const name = { name: 'ECDSA', hash: 'SHA-256' }, words = new TextEncoder().encode('话')
    const sign = await crypto.subtle.sign(name, pair.privateKey, words)
    const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
    said.verified = await crypto.subtle.verify(name, await crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']), sign, words)
    said.type = pair.privateKey.type + pair.privateKey.usages
    said.unasked = await navigator.clipboard.writeText('没点就写').then(() => 'written', error => error.name)
    said.read = await navigator.clipboard.readText().then(() => 'read', error => error.name)
    copy.onclick = () => navigator.clipboard.writeText('点了才写').then(() => ${tell('copied', "'written'")}, error => ${tell('copied', 'String(error)')})
    // What a frame here has and may not use: there still, and refused the same way.
    const refused = async (name, run) => { try { said[name] = await run() } catch (error) { said[name] = error.name } }
    await refused('caches', () => caches.open('x').catch(() => 'later'))
    await refused('storage', () => navigator.storage.estimate())
    await refused('folder', () => navigator.storage.getDirectory())
    await refused('worker', () => navigator.serviceWorker.register('/x.js'))
    await refused('microphone', () => navigator.mediaDevices.getUserMedia({ audio: true }))
    await refused('devices', async () => (await navigator.mediaDevices.enumerateDevices()).length)
    await refused('awake', () => navigator.wakeLock.request('screen'))
    ${tell('secure', 'said')}
  })()${END}`)
  await told('secure')
  const refusals = { caches: 'SecurityError', storage: 'TypeError', folder: 'SecurityError', worker: 'SecurityError', microphone: 'SecurityError', devices: 0, awake: 'NotAllowedError' }
  assert.deepEqual(await page.evaluate('told.secure'), { ...refusals, secure: true, id: true, two: true, digest: '186,120,22,191', verified: true, type: 'privatesign', unasked: 'NotAllowedError', read: 'NotAllowedError' })
  await page.evaluate("(() => { const frame = document.getElementById('secure'); frame.style.cssText = 'position:fixed;left:0;top:0;width:320px;height:200px;z-index:99999'; frame.focus() })()")
  for (const type of ['mousePressed', 'mouseReleased']) await page.cdp('Input.dispatchMouseEvent', { type, x: 40, y: 40, button: 'left', clickCount: 1 })
  assert.equal(await told('copied'), 'written')
})

test('turned off in 错误日志, or where the browser will not: frames as before', { skip, timeout: 60000 }, async t => {
  const { page, add, told } = await open(t, { apart: true })
  assert.equal(await page.evaluate("import('/frame-world.js').then(({ frameWorld }) => frameWorld.on + frameWorld.why)"), 'falsechosen')
  await add('apart', `<script>${tell('apart', 'SillyTavern.getContext().name2')}${END}`)
  assert.equal(await told('apart'), '青')
  assert.deepEqual(await page.evaluate("(() => { const frame = document.getElementById('apart'); return [frame.hasAttribute('src'), frame.sandbox.contains('allow-same-origin')] })()"), [false, false])
})

test('a frame that makes no page of its own is as ever, and nothing is tried for it', { skip, timeout: 60000 }, async t => {
  const app = await instance(t)
  await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
  const page = await openPage(app.base + '/', { network: true })
  t.after(() => page.close())
  const way = await page.evaluate(`import('/render.js').then(async ({ htmlFrame, waysOfFrames }) => {
    const { frameWorld } = await import('/frame-world.js')
    const context = ${JSON.stringify(CONTEXT)}
    const pages = ['<p>状态</p><script>parent.x = 1</' + 'script>', '<iframe src="https://video.example/1"></iframe><script>document.querySelector("iframe").contentWindow.postMessage(1, "*")</' + 'script>', '<script>import("https://cdn.example/card.js")</' + 'script>']
    const frames = pages.map(body => { const frame = htmlFrame(body, context); document.body.append(frame); return frame })
    await new Promise(done => setTimeout(done, 1200))
    return { on: frameWorld.on, why: frameWorld.why, frames: frames.map(frame => [frame.getAttribute('sandbox'), frame.hasAttribute('src'), frame.srcdoc.includes('nestedMain'), /"world":|"secure":/.test(frame.srcdoc)]), ways: waysOfFrames() }
  })`)
  assert.deepEqual(way, { on: false, why: 'untried', frames: Array(3).fill(['allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox', false, true, false]), ways: Array(3).fill({ need: 'none', world: false }) })
  assert.equal(page.requests.some(one => one.url.includes('/framed.html')), false)
})

test('which frames need it: a page of their own written into a frame, and one reaching into the other', () => {
  const why = code => worldNeed(code).why
  for (const code of [
    'frame.srcdoc = html; frame.contentWindow.refresh()',
    "frame.setAttribute('srcdoc', html); parent.document.title",
    '$(frame).attr("srcdoc", html); frame.contentDocument.body',
    '<iframe class="x" srcdoc="<p onclick=\'parent.go()\'>"></iframe>',
    "const f = document.createElement('iframe'); f.src = URL.createObjectURL(new Blob([html], { type: 'text/html' })); frameElement.x",
    "const f = document.createElement('iframe'); f.contentDocument.write(html)",
  ]) assert.equal(why(code), 'reaches', code)
  for (const code of [
    '<iframe src="https://player.example/1"></iframe><script>frame.contentWindow.postMessage(1, "*"); parent.x</script>',
    "const f = document.createElement('iframe'); f.src = 'https://map.example/'; if (event.source === f.contentWindow) parent.go()",
    "if (frame.srcdoc && frame.getAttribute('srcdoc').includes('x')) parent.x()",
    "if (location.href === 'about:srcdoc') parent.x()",
    "import 'https://cdn.example/card.js'",
    "new DOMParser().parseFromString(html, 'text/html'); parent.x",
    '',
  ]) assert.equal(why(code), 'none', code)
  assert.equal(why('frame.srcdoc = html'), 'apart')
  assert.equal(why('frame.srcdoc = html; parent.x; audio.audioWorklet.addModule(at)'), 'secure')
})

test('nowhere it has not been seen to work', () => {
  const chrome = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'
  const view = 'Mozilla/5.0 (Linux; Android 15; K; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36'
  assert.equal(platformSeen(chrome), true)
  assert.equal(platformSeen(chrome, { android: true }), true, "the Android app, its page asking for a computer's")
  assert.equal(platformSeen(view, { android: true }), true, 'the Android app')
  assert.equal(platformSeen(view), false, "another app's web view")
  assert.equal(platformSeen('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36'), true, 'Chrome on an Android phone')
  assert.equal(platformSeen('Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36'), false, 'another browser there')
  assert.equal(platformSeen('Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0'), false)
  assert.equal(platformSeen('Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0'), false)
  assert.equal(platformSeen('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'), true, "the Mac's app")
})

// A page of the card's own that reads what it kept, and keeps one more.
const KEEPER = name => `<script>(async () => {
  const kept = localStorage.getItem('存档') || ''
  localStorage.setItem('存档', kept + '${name}')
  const base = await new Promise(done => { const ask = indexedDB.open('库', 1); ask.onupgradeneeded = () => ask.result.createObjectStore('格'); ask.onsuccess = () => done(ask.result) })
  const before = await new Promise(done => { const ask = base.transaction('格').objectStore('格').get('一'); ask.onsuccess = () => done(ask.result || '') })
  const write = base.transaction('格', 'readwrite'); write.objectStore('格').put(before + '${name}', '一'); await new Promise(done => { write.oncomplete = done })
  setTimeout(() => ${tell(name, "[kept, before, isSecureContext]")}, 700)
})()${END}`

test('what a card keeps is there both ways: kept as one world, read as ever, and back', { skip, timeout: 60000 }, async t => {
  const { app, page, base, told } = await open(t)
  const card = await app.store.saveCard({ id: 'card1', name: '甲', firstMes: 'x', worldbookIds: [] })
  const open_ = async (name, ordinary) => {
    await page.evaluate(`Promise.all([import('/render.js'), import('/compat.js')]).then(async ([{ htmlFrame }, { storedFrameStorage, moveOldFrameStorage }]) => { document.querySelector('#it')?.remove(); const frame = htmlFrame(${JSON.stringify(KEEPER(name) + (ordinary ? '' : WORLD))}, { ...${JSON.stringify(CONTEXT)}, storage: storedFrameStorage('card1'), storageRoom: 100000 }); frame.id = 'it'; document.body.append(frame) })`)
    await told(name)
    return page.evaluate(`[...told[${JSON.stringify(name)}], document.getElementById('it').hasAttribute('src')]`)
  }
  assert.deepEqual(await open_('新', false), ['', '', true, true])
  assert.deepEqual(await open_('旧', true), ['新', '新', true, false])
  assert.deepEqual(await open_('再', false), ['新旧', '新旧', true, true])
  assert.ok(card || base)
})

test('one that does not come up is loaded as ever, once, and so are the ones after; the next start remembers', { skip, timeout: 90000 }, async t => {
  for (const [how, spoil] of [
    ['asks for nothing', "event.data?.agentTavernPage"],
    ['is given its page and does not become it', "event.data?.hello && document.getElementById('it')?.hasAttribute('src')"],
    ['has an inner page out of reach', ''],
  ]) {
    const app = await instance(t)
    await app.ok('/api/settings', { method: 'PUT', body: { privacyNotice: 1 } })
    const page = await openPage('about:blank')
    // Before the app's own listeners: heard first.
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `if (window === top) { window.told = {}; window.loads = 0; addEventListener('message', ({ data }) => { if (data?.told) Object.assign(told, data.told) }); addEventListener('message', event => window.spoiling?.(event), true) }` })
    await page.cdp('Page.navigate', { url: app.base + '/' })
    await page.until("document.documentElement.dataset.edition")
    assert.equal(await page.evaluate("import('/frame-world.js').then(async ({ frameWorld }) => { await frameWorld.settled(); return frameWorld.on })"), true)
    // These words of the frame's do not arrive.
    if (spoil) await page.evaluate(`window.spoiling = event => { if (${spoil}) event.stopImmediatePropagation() }; 0`)
    // An inner page a browser holds apart after all: held so by a sandbox that is no longer there to say why.
    const inner = how.startsWith('has an inner') ? `<script>const frame = document.createElement('iframe'); frame.setAttribute('sandbox', 'allow-scripts'); frame.srcdoc = '<p>x</p>'; document.body.append(frame); setTimeout(() => frame.removeAttribute('sandbox'), 0)${END}` : ''
    await page.evaluate(`import('/render.js').then(({ htmlFrame }) => { const frame = htmlFrame(${JSON.stringify(`<p>页</p>${inner}<script>${tell('it', "self.origin + document.querySelector('p').textContent")}${END}${WORLD}`)}, ${JSON.stringify(CONTEXT)}); frame.id = 'it'; frame.addEventListener('load', () => window.loads++); document.body.append(frame) })`)
    await page.until("document.getElementById('it').hasAttribute('srcdoc') && 'loaded' in document.getElementById('it').dataset", 20000)
    assert.equal(await page.evaluate('told.it'), 'null页', how)
    assert.deepEqual(await page.evaluate("import('/frame-world.js').then(({ frameWorld }) => [frameWorld.on, frameWorld.why])"), [false, 'broke'], how)
    const loads = await page.evaluate('loads')
    await new Promise(resolve => setTimeout(resolve, 2600))
    assert.deepEqual(await page.evaluate("[loads, 'away' in document.getElementById('it').dataset, document.getElementById('it').sandbox.contains('allow-same-origin')]"), [loads, false, false], `${how}: once, and not taken for gone elsewhere`)
    await page.cdp('Page.navigate', { url: app.base + '/?again' })
    await page.until("location.search === '?again' && document.documentElement.dataset.edition")
    assert.deepEqual(await page.evaluate("import('/frame-world.js').then(async ({ frameWorld }) => { await frameWorld.settled(); return [frameWorld.on, frameWorld.why] })"), [false, 'broke'], 'not tried again')
    // Turned off and on again in 错误日志: the player's word to try anew.
    await page.evaluate("import('/frame-world.js').then(({ frameWorld }) => { frameWorld.setApart(true); frameWorld.setApart(false) })")
    await page.cdp('Page.navigate', { url: app.base + '/?third' })
    await page.until("location.search === '?third' && document.documentElement.dataset.edition")
    assert.equal(await page.evaluate("import('/frame-world.js').then(async ({ frameWorld }) => { await frameWorld.settled(); return frameWorld.on })"), true)
    await page.close()
  }
})

test('the trial: any half of it that does not hold, and frames are as before; silence is remembered for this browser and version', async () => {
  const kept = new Map()
  const store = () => ({ getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: key => kept.delete(key) })
  const was = {}
  let hear = null
  const put = (name, value) => { was[name] = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }) }
  const view = {}
  let inside = null
  let policy = "frame-ancestors 'none'"
  const frame = { style: {}, setAttribute() {}, remove() {}, contentWindow: view, get contentDocument() { return inside } }
  put('document', { createElement: () => frame, body: { append() {} } })
  put('location', { origin: 'http://app' })
  put('navigator', { userAgent: 'AppleWebKit/537.36 Chrome/140.0 Safari/537.36' })
  put('fetch', async () => new Response('agentTavernFramed', { headers: policy ? { 'content-security-policy': policy } : {} }))
  put('addEventListener', (type, fn) => { hear = fn })
  put('removeEventListener', () => { hear = null })
  try {
    const run = async (answer, about = { version: '4.0.1' }) => {
      const world = createFrameWorld({ store, wait: 60 })
      world.about(about)
      const settled = world.settled()
      if (answer) hear({ source: view, data: { agentTavernWorld: { apart: true, together: true, framed: false, ...answer } } })
      await settled
      await new Promise(resolve => setTimeout(resolve, 10))
      return [world.on, world.why]
    }
    assert.deepEqual(await run({}), [true, ''])
    assert.deepEqual(await run({ together: false }), [false, 'failed'])
    assert.deepEqual(await run({ apart: false }), [false, 'failed'])
    assert.deepEqual(await run({ framed: true }), [false, 'unguarded'], "the app's page ran in a frame")
    policy = ''
    assert.deepEqual(await run({}), [false, 'unguarded'], 'the header taken off on its way')
    policy = "frame-ancestors 'none'"
    inside = {}
    assert.deepEqual(await run({}), [false, 'failed'], 'a frame this app can read is one that reads this app')
    inside = null
    const { userAgent } = navigator
    navigator.userAgent = 'Mozilla/5.0 (Android 15; Mobile; rv:140.0) Gecko/140.0 Firefox/140.0'
    assert.deepEqual(await run(null), [false, 'platform'])
    navigator.userAgent = userAgent
    assert.deepEqual(await run(null), [false, 'silent'])
    // The next start is not held up; it answers this time, which is for the one after.
    assert.deepEqual(await run({}), [false, 'silent'])
    assert.deepEqual(await run({}), [true, ''])
    assert.deepEqual(await run(null), [false, 'silent'])
    assert.deepEqual(await run({}, { version: '4.2.0' }), [true, ''], 'another version of the app: tried afresh')
  } finally {
    for (const [name, value] of Object.entries(was)) if (value) Object.defineProperty(globalThis, name, value); else delete globalThis[name]
  }
})
