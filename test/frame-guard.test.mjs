// A card frame's own guards (plans/19-工坊代码审查 第一节 7、8). 7: the frame's policy and the app's stand-in come before
// every bit of the card's markup, whatever its tags say (a card's <html x=">"> or <!--> once put its scripts before the
// policy: a card with 脚本 off ran them). 8: a frame's page carries a key of its own, and a frame with its scripts off is
// neither asked by nor told anything (a page it sent itself on to read the chat and the input box through it).
// What the browser makes of these was checked in Chromium (the review's notes); here, the document and the marks.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Just enough page for htmlFrame to build a frame: its document is a string.
globalThis.location ??= { origin: 'http://127.0.0.1:8791' }
globalThis.getComputedStyle ??= () => ({ colorScheme: 'light', color: '', getPropertyValue: () => '' })
globalThis.document ??= {
  documentElement: { append: () => {} },
  createElement: () => {
    const attributes = {}
    return { dataset: {}, style: {}, setAttribute: (name, value) => (attributes[name] = value), getAttribute: name => attributes[name] ?? null, removeAttribute: name => delete attributes[name], addEventListener: () => {}, append: () => {}, remove: () => {}, isConnected: true }
  },
}
const { htmlFrame } = await import('../web/render.js')

const run = '<script>parent.postMessage({probe:1},"*")</script>'

test('7: the policy comes before all of the card\'s markup, for every way a page may begin', () => {
  for (const body of [
    `<html x=">"><head></head><body>${run}</body></html>`,
    `<!-->${run}--><html><body>x</body></html>`,
    `<!doctype html><html lang="zh"><head><title>t</title>${run}</head><body>x</body></html>`,
    `<!-- a --><html><body>${run}</body></html>`,
    `<div>状态栏</div>${run}`,
  ]) {
    const page = htmlFrame(body, { hosts: [], cardId: 'c' }).srcdoc
    const policy = page.indexOf('Content-Security-Policy')
    const card = page.indexOf(body.replace(/^<!doctype html>/i, '').slice(0, 12))
    assert.ok(policy >= 0 && card > policy, `policy before the card's markup: ${body.slice(0, 30)}`)
    assert.ok(page.indexOf(run) > policy)
  }
  // A doctype at the very start keeps the page's mode: it stays first.
  assert.match(htmlFrame('<!DOCTYPE html><html><body>x</body></html>', { hosts: [], cardId: 'c' }).srcdoc, /^<!DOCTYPE html><meta http-equiv="Content-Security-Policy"/)
})

test('8: each frame has a key of its own in its page; a frame with its scripts off is marked', () => {
  const off = htmlFrame('<p>x</p>', { scriptsOff: true, cardId: 'c' })
  const on = htmlFrame('<p>x</p>', { cardId: 'c' })
  assert.ok('scriptsOff' in off.dataset)
  assert.ok(!('scriptsOff' in on.dataset))
  // A frame that is nobody's (no card, no owner) runs with its scripts off (第十一次复核 Z1).
  assert.ok('scriptsOff' in htmlFrame('<p>x</p>', null).dataset)
  assert.ok('scriptsOff' in htmlFrame('<p>x</p>', { hosts: [] }).dataset)
  const keyOf = frame => /agentTavernKey:"([0-9a-f]{32})"/.exec(frame.srcdoc)?.[1]
  const another = htmlFrame('<p>x</p>', { cardId: 'c' })
  assert.ok(keyOf(on) && keyOf(another) && keyOf(on) !== keyOf(another))
  // Scripts off: nothing of ours in it either (none of it could run: 第四次复核 P1).
  assert.ok(!keyOf(off) && !/<script/.test(off.srcdoc))
  // The bridge answers only a request with the frame's key, and no frame with its scripts off or one gone elsewhere;
  // the broadcasts skip those too.
  const compat = readFileSync(new URL('../web/compat.js', import.meta.url), 'utf8')
  assert.match(compat, /data\.agentTavernKey !== frameKeys\.get\(frame\)/)
  assert.match(compat, /iframe\.card-frame\[data-loaded\]:not\(\[data-scripts-off\]\):not\(\[data-away\]\):not\(\[data-leaving\]\)/)
  assert.match(compat, /host\.postMessage\(\{ agentTavernCall: ctx\.frame, agentTavernKey: ctx\.key, id, op, args \}/)
  // Its page says goodbye as it goes, before the next page is there: told nothing more until its own page is back.
  assert.ok(on.srcdoc.includes("bye=()=>say({bye:1})") && on.srcdoc.includes("addEventListener('pagehide',bye,true)"))
  // A page that writes itself anew says hello again as it closes (frame-rewrite.test.mjs runs it in a browser).
  assert.ok(on.srcdoc.includes('d.close=function(){const r=c.apply(this,arguments);say({hello:1})'))
})

test('复核 7: only HTML whitespace may come before a doctype kept ahead of the policy; any other character and the policy goes first', () => {
  for (const lead of [' ', '\u000b', '　', ' ', '﻿']) {
    const page = htmlFrame(`${lead}<!doctype html><html><body>${run}</body></html>`, { hosts: [], cardId: 'c' }).srcdoc
    // Nothing of the card's comes before the policy: neither its odd first character nor its doctype.
    const policy = page.indexOf('Content-Security-Policy')
    assert.ok(policy >= 0 && policy < page.indexOf(`${lead}<!doctype`) && !page.startsWith(lead), JSON.stringify(lead))
  }
  const spaced = '\n\t <!doctype html><html><body>x</body></html>'
  assert.ok(htmlFrame(spaced, { hosts: [], cardId: 'c' }).srcdoc.startsWith('\n\t <!doctype html><meta http-equiv="Content-Security-Policy"'))
})


test('第二次复核 R4: a workshop card with its scripts off fetches pictures, styles and fonts only from its listed hosts', async () => {
  const { framePolicy } = await import('../web/render.js')
  const held = framePolicy({ scriptsOff: true, hosts: [] }, 'n', 'http://app')
  for (const directive of ['img-src', 'style-src', 'font-src']) assert.doesNotMatch(/(?:^|; )(?:img|style|font)-src[^;]*/g.exec(held)?.[0] ?? '', /https:(?!\/)/, directive)
  assert.doesNotMatch(held, /https:(?=[;\s]|$)/)
  assert.match(framePolicy({ scriptsOff: true, hosts: ['img.example.com'] }, 'n', 'http://app'), /img-src [^;]*https:\/\/img\.example\.com/)
  // The player's own card with its scripts off: pictures from anywhere, as before.
  assert.match(framePolicy({ scriptsOff: true, hosts: null }, 'n', 'http://app'), /img-src [^;]* https:;/)
})

test('第三次复核 ①: a page regex from the workshop built or changed runs with its scripts off and no address', () => {
  const trustedFrames = new Set(['<div>卡自己的状态栏</div>'])
  const own = htmlFrame('<div>卡自己的状态栏</div>', { cardId: 'c', hosts: null, trustedFrames })
  assert.ok(!('scriptsOff' in own.dataset), 'a page the reply shows without that regex: as the card is')
  assert.doesNotMatch(own.srcdoc, /Content-Security-Policy/, 'the player\'s own card: no policy, as before')
  const built = htmlFrame('<div>status</div><script>location="https://x.example/?"+1</script>', { cardId: 'c', hosts: null, trustedFrames })
  assert.ok('scriptsOff' in built.dataset)
  assert.match(built.srcdoc, /script-src 'none'/)
  assert.doesNotMatch(built.srcdoc, /img-src[^;]*https:(?!\/)/, 'no address: not even pictures from anywhere')
  // The context's own list never goes into the page.
  assert.doesNotMatch(built.srcdoc, /trustedFrames/)
})

test('第三次复核 ②③④: form-action in every policy; the visual novel\'s fallback carries a list', async () => {
  const { framePolicy } = await import('../web/render.js')
  assert.match(framePolicy({ scriptsOff: true, hosts: [] }, 'n', 'http://app'), /form-action 'none'/)
  assert.match(framePolicy({ hosts: ['a.example'] }, 'n', 'http://app'), /form-action http:\/\/app https:\/\/a\.example/)
  const vn = readFileSync(new URL('../web/vn.js', import.meta.url), 'utf8')
  assert.match(vn, /\{ scriptsOff: true, cardId: chat\.cardId, hosts: Array\.isArray\(cardOf\(chat\.cardId\)\?\.workshopHosts\) \? cardOf\(chat\.cardId\)\.workshopHosts : \[\] \}/)
})

test('第四次复核 P1、P2: a frame with its scripts off has no allow-scripts (nothing runs, no refresh or prerender); its page is the parser\'s', () => {
  const off = htmlFrame('<p>x</p>', { scriptsOff: true, cardId: 'c', hosts: [] })
  assert.doesNotMatch(off.getAttribute('sandbox'), /allow-scripts/)
  assert.match(off.getAttribute('sandbox'), /allow-same-origin/, 'measured and read from the page')
  const on = htmlFrame('<p>x</p>', { cardId: 'c', hosts: [] })
  assert.match(on.getAttribute('sandbox'), /allow-scripts/)
  assert.doesNotMatch(on.getAttribute('sandbox'), /allow-same-origin/, 'one that runs scripts never shares the page\'s origin')
  // Without the browser's parser (here) nothing of the card's page is kept: never the text unread.
  assert.ok(!htmlFrame('<meta http-equiv="&#114;efresh" content="0;url=//x">', { scriptsOff: true, cardId: 'c', hosts: [] }).srcdoc.includes('efresh'))
})

test('第四次复核 P3: only a message\'s page is compared; a card\'s script frame, a preset\'s and a plugin\'s are not', () => {
  const trustedFrames = new Set()
  for (const extra of [{ scriptFrame: true }, { owner: 'preset:p' }, { plugin: 'x', owner: 'global:x' }]) {
    const frame = htmlFrame('<script>1</script>', { cardId: 'c', hosts: null, trustedFrames, ...extra })
    assert.ok(!('scriptsOff' in frame.dataset), JSON.stringify(extra))
  }
  assert.ok('scriptsOff' in htmlFrame('<script>1</script>', { cardId: 'c', hosts: null, trustedFrames }).dataset)
})

test('第四次复核 P4、P5: both passes drawn the same way; the workshop\'s regex told apart by where it comes from', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  assert.match(app, /renderedDisplay\(chat, node, displayOf\(node, \{ scripts: scriptsFor\(chat, \{ drop: new Set\(drop\) \}\)/)
  assert.doesNotMatch(app, /untrusted\.has\(script\.id\)/)
  assert.match(app, /preset: drop\?\.has\(`preset:\$\{preset\?\.id\}`\) \? \[\] :/)
})

test('第五次复核 S1: a frame with its scripts off carries nothing of the card\'s page as text; its policy lets in only file addresses', async () => {
  const { framePolicy } = await import('../web/render.js')
  const payload = '<div>$1</div><form><math><mtext></form><form><mglyph><style></math><link rel="prerender" href="http://e1.example/leak?d=x">'
  const off = htmlFrame(payload, { cardId: 'c', scriptsOff: true, hosts: [] })
  assert.ok(!off.srcdoc.includes('prerender') && !off.srcdoc.includes('mglyph'), 'the page is moved in as nodes after it loads, never written as text')
  assert.match(off.dataset.key, /:off$/, 'off or not is part of the frame: a later trusted drawing makes a new one')
  const policy = framePolicy({ scriptsOff: true, hosts: [] }, 'n', 'http://app')
  assert.match(policy, /script-src 'none'/)
  assert.match(policy, /img-src http:\/\/app\/api\/sprites\/ http:\/\/app\/api\/scenes\/ http:\/\/app\/api\/cgs\/ http:\/\/app\/api\/images\/ data: blob:/)
  assert.doesNotMatch(policy, /http:\/\/app(?=[ ;])/, 'never the whole app (its GETs can fetch and write: S2)')
})

test('第五次复核 S3: a frame that cannot be made is left out, not the whole reply', () => {
  const app = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8')
  const render = readFileSync(new URL('../web/render.js', import.meta.url), 'utf8')
  assert.match(app, /try \{\s*body\.append\(lazy \? frameSlot\(part\.body, context\) : htmlFrame\(part\.body, context\(\)\)\)\s*\} catch/)
  assert.match(render, /try \{\s*slot\.replaceWith\(htmlFrame\(part\.body, part\.context\(\)\)\)\s*\} catch/)
})

// A few nodes, as the browser's parser leaves them, for the cleaning of a page with its scripts off (render.js inertClean).
const HTML_NS = 'http://www.w3.org/1999/xhtml'
const SVG_NS = 'http://www.w3.org/2000/svg'
const MATH_NS = 'http://www.w3.org/1998/Math/MathML'
const detach = node => {
  const parent = node.parentNode
  if (parent) {
    const list = parent.childNodes
    if (list[0] === node) list.shift()
    else list.splice(list.indexOf(node), 1)
  }
  node.parentNode = null
}
const adopt = (parent, kids) => {
  for (const kid of kids) {
    detach(kid)
    kid.parentNode = parent
    parent.childNodes.push(kid)
  }
  return parent
}
const nodeBase = {
  remove() { detach(this) },
  insertBefore(node, before) {
    // Moved out of `before` itself (unwrapping it, which goes next): its old list is dropped with it, not trimmed one by one.
    if (node.parentNode !== before) detach(node)
    // From the end: what is unwrapped sits after what was moved out of it already.
    this.childNodes.splice(this.childNodes.lastIndexOf(before), 0, node)
    node.parentNode = this
    return node
  },
  replaceWith(...nodes) {
    const parent = this.parentNode
    for (const node of nodes) detach(node)
    const at = parent.childNodes.indexOf(this)
    parent.childNodes.splice(at, 1, ...nodes)
    for (const node of nodes) node.parentNode = parent
    this.parentNode = null
  },
}
const txt = text => ({ ...nodeBase, nodeType: 3, textContent: text, parentNode: null })
const el = (tag, attrs = {}, kids = [], ns = HTML_NS) => adopt({
  ...nodeBase, nodeType: 1, localName: tag, namespaceURI: ns, childNodes: [], parentNode: null,
  attributes: Object.entries(attrs).map(([name, value]) => ({ name, value: String(value) })),
  getAttribute(name) { return this.attributes.find(a => a.name === name)?.value ?? null },
  setAttribute(name, value) {
    const found = this.attributes.find(a => a.name === name)
    if (found) found.value = String(value)
    else this.attributes.push({ name, value: String(value) })
  },
  removeAttribute(name) { this.attributes = this.attributes.filter(a => a.name !== name) },
}, kids.map(kid => (typeof kid === 'string' ? txt(kid) : kid)))
const markup = node => (node.nodeType === 3 ? node.textContent : `<${node.localName}${node.attributes.map(a => ` ${a.name}="${a.value}"`).join('')}>${node.childNodes.map(markup).join('')}</${node.localName}>`)

test('第六次复核 T1: a link in a frame with its scripts off opens in a window of its own, to the web only; a page it went on to is never filled', async () => {
  const { inertClean, ownInertPage } = await import('../web/render.js')
  const body = el('body', {}, [
    el('a', { href: '/', target: '_self', style: 'display:block;height:100%' }, ['点击展开']),
    el('a', { href: 'https://example.com/a', target: 'frame1', rel: 'opener' }, ['外链']),
    el('a', { href: '#top' }, ['回到顶上']),
    el('a', { href: '/api/auth' }, ['相对']),
    el('a', { href: 'mailto:x@example.com' }, ['信']),
    el('img', { src: '/api/sprites/a.png' }),
    el('a', { href: 'http://127.1:8791/api/auth' }, ['写全了的本应用地址']),
  ])
  inertClean(body)
  const [self, web, top, relative, mail, picture, full] = body.childNodes
  assert.equal(full.getAttribute('href'), null, 'this app\'s address written out in full is the same request')
  for (const link of [self, web, top, relative, mail, full]) {
    assert.equal(link.getAttribute('target'), '_blank', markup(link))
    assert.equal(link.getAttribute('rel'), 'noopener noreferrer', markup(link))
  }
  assert.equal(self.getAttribute('href'), null, 'no address of this app\'s own: a click would be a GET from its own origin')
  assert.equal(relative.getAttribute('href'), null)
  assert.equal(mail.getAttribute('href'), null)
  assert.equal(web.getAttribute('href'), 'https://example.com/a')
  assert.equal(top.getAttribute('href'), '#top')
  assert.equal(picture.getAttribute('src'), '/api/sprites/a.png', 'the files a card shows, as before (its policy holds them to those)')
  // Its own page: the srcdoc with its policy. Any other (the app's page a link took it to) is not filled.
  const page = (url, meta = true) => ({ URL: url, querySelector: sel => (sel === 'head' ? { querySelector: () => (meta ? {} : null) } : null) })
  assert.equal(ownInertPage(page('about:srcdoc')), true)
  assert.equal(ownInertPage(page('http://127.0.0.1:8791/')), false)
  assert.equal(ownInertPage(page('about:srcdoc', false)), false, 'no policy, not its page')
  assert.equal(ownInertPage(null), false, 'another site\'s page: not even readable')
  const render = readFileSync(new URL('../web/render.js', import.meta.url), 'utf8')
  assert.match(render, /if \(!ownInertPage\(doc\)\) \{/)
  // And the browser is asked not to look up the names in its links ahead (the frame is this app's origin).
  assert.match(htmlFrame('<p>x</p>', { scriptsOff: true, cardId: 'c', hosts: [] }).srcdoc, /<meta http-equiv="x-dns-prefetch-control" content="off">/)
})

test('第六次复核 T4: a tag not on the list loses its tag, not its words; a table keeps its old attributes', async () => {
  const { inertClean } = await import('../web/render.js')
  const body = el('body', {}, [
    el('strike', {}, ['划掉']), el('tt', {}, ['等宽']), el('nobr', {}, ['不换行']), el('marquee', { scrollamount: 3 }, ['滚动']),
    el('dialog', { open: '' }, ['对话框']), el('select', {}, [el('option', { selected: '' }, ['选项'])]), el('textarea', { rows: 2 }, ['文本框']),
    el('statusblock', {}, [el('b', {}, ['HP 90'])]),
    el('form', { action: 'https://x.example/' }, [el('span', {}, ['表单里的字']), el('input', { type: 'file' })]),
    el('custom-tag', {}, [el('img', { src: 'javascript:alert(1)', onerror: 'alert(1)' }), el('script', {}, ['alert(2)']), el('style', {}, ['body{}']), 'Y']),
    el('math', {}, [el('mi', {}, ['公式'], MATH_NS), el('style', {}, ['@import url(//x)'], MATH_NS)], MATH_NS),
    el('svg', {}, [el('foreignObject', {}, [el('div', {}, ['异物'])], SVG_NS), el('script', {}, ['alert(3)'], SVG_NS)], SVG_NS),
    el('iframe', {}, ['<img src=x>']), el('template', {}, ['模板']),
    el('table', { border: 1, cellpadding: 4, cellspacing: 0, bgcolor: '#222' }, [el('tr', {}, [el('td', { nowrap: '', bgcolor: '#333' }, ['格'])])]),
  ])
  inertClean(body)
  const all = markup(body)
  for (const words of ['划掉', '等宽', '不换行', '滚动', '对话框', '选项', '文本框', 'HP 90', '表单里的字', 'Y', '公式', '异物', '格']) assert.ok(all.includes(words), words)
  for (const kept of ['<strike>', '<tt>', '<nobr>', '<marquee scrollamount="3">', '<dialog open="">', '<select>', '<option selected="">', '<textarea rows="2">', '<b>HP 90</b>']) assert.ok(all.includes(kept), kept)
  for (const gone of ['<statusblock', '<form', 'x.example', 'type="file"', 'javascript:', 'onerror', 'alert', '@import', '<custom-tag', '<foreignObject', '<iframe', '<img src=x>', '模板']) assert.ok(!all.includes(gone), gone)
  assert.ok(all.includes('<table border="1" cellpadding="4" cellspacing="0" bgcolor="#222">'), all)
  assert.ok(all.includes('<td nowrap="" bgcolor="#333">'))
})

test('第七次复核 U1: a link is read as the frame reads it: this app\'s address in any spelling goes; the rest is written back resolved', async () => {
  const { inertClean, linkAddress } = await import('../web/render.js')
  // The frame reads these against the page's address (http://127.0.0.1:8791): each is this app's /api/auth.
  for (const sly of ['http:/api/auth', 'http:api/auth', 'http:\\api\\auth', 'HTTP:/api/auth', 'http:\t/api/auth', 'h\nttp:/api/auth', 'http:\n//127.0.0.1:8791/api/auth', 'HTTP://127.0.0.1:8791/api/auth', '  http://127.1:8791/api/auth', '/api/auth', '//127.0.0.1:8791/api/auth', 'javascript:alert(1)']) {
    assert.equal(linkAddress(sly), null, JSON.stringify(sly))
  }
  assert.equal(linkAddress('HTTPS://Example.COM/a b'), 'https://example.com/a%20b', 'written back as the browser will follow it')
  assert.equal(linkAddress('http://evil.example:8791/x'), 'http://evil.example:8791/x')
  assert.equal(linkAddress('#状态'), '#状态')
  const body = el('body', {}, [el('a', { href: 'http:/api/auth' }, ['a']), el('a', { href: 'Https://Example.com/p' }, ['b'])])
  inertClean(body)
  assert.equal(body.childNodes[0].getAttribute('href'), null)
  assert.equal(body.childNodes[1].getAttribute('href'), 'https://example.com/p')
})

test('第七次复核 U4、U5: a link to a place in the page is followed from outside; a tag holding a great many nodes is cleaned', async () => {
  const { inertClean } = await import('../web/render.js')
  const render = readFileSync(new URL('../web/render.js', import.meta.url), 'utf8')
  assert.match(render, /doc\.addEventListener\('click', toPlace, true\)/)
  assert.match(render, /event\.preventDefault\(\)[\s\S]{0,400}scrollIntoView/)
  // Two hundred thousand children of a tag not on the list: no spread of them as arguments.
  const wide = el('statusblock', {}, Array.from({ length: 200_000 }, (_, i) => txt(String(i % 10))))
  const body = el('body', {}, [wide])
  assert.doesNotThrow(() => inertClean(body))
  assert.equal(body.childNodes.length, 200_000)
  assert.doesNotMatch(render, /replaceWith\(\.\.\./)
})

test('第八次复核 V3、V4: a link to this machine under another name goes; a place in the page is the frame\'s own address', async () => {
  const { linkAddress, ownInertPage } = await import('../web/render.js')
  for (const local of ['http://localhost:8791/api/auth', 'http://a.localhost/', 'http://LOCALHOST./x', 'http://[::1]:8791/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:0.0.0.0]/', 'http://[::]/', 'http://0.0.0.0:8791/', 'http://0/', 'http://127.0.0.2/', 'http://2130706433/', 'http://0x7f.1:9/']) {
    assert.equal(linkAddress(local), null, local)
  }
  assert.equal(linkAddress('http://192.0.2.7/x'), 'http://192.0.2.7/x')
  assert.equal(linkAddress('https://localhost.example.com/'), 'https://localhost.example.com/')
  const page = url => ({ URL: url, querySelector: sel => (sel === 'head' ? { querySelector: () => ({}) } : null) })
  assert.equal(ownInertPage(page('about:srcdoc#tab2')), true, 'a place in it is the same page')
  assert.equal(ownInertPage(page('about:srcdocx')), false)
  const render = readFileSync(new URL('../web/render.js', import.meta.url), 'utf8')
  assert.match(render, /frame\.contentWindow\.location\.hash = hash/)
})

test('第五次复核 Q2: trust is for the file installed: another file (an update) is asked about again; it can be taken back', async () => {
  const kept = new Map()
  globalThis.localStorage ??= { getItem: key => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, String(value)), removeItem: key => kept.delete(key) }
  const { regexTrust } = await import('../web/render.js')
  assert.equal(regexTrust.trusted('set:a', 'sha-1'), false)
  regexTrust.trust('set:a', 'sha-1')
  // The server's marks not read (yet, or at all): nothing from the workshop is trusted (the reviewer's 第 4 条).
  regexTrust.setMarks(null)
  assert.equal(regexTrust.trusted('set:a', 'sha-1'), false, 'fails closed')
  regexTrust.setMarks({ blocked: [], reviewed: [] })
  assert.equal(regexTrust.trusted('set:a', 'sha-1'), true)
  // Taken down as malicious: kept trust counts for nothing, here and on every device.
  regexTrust.setMarks({ blocked: ['sha-1'], reviewed: [] })
  assert.equal(regexTrust.trusted('set:a', 'sha-1'), false)
  regexTrust.setMarks({ blocked: [], reviewed: [] })
  assert.equal(regexTrust.trusted('set:a', 'sha-2'), false, 'an update brings another file')
  assert.equal(regexTrust.trusted('set:b', 'sha-1'), false)
  regexTrust.revoke('set:a')
  assert.equal(regexTrust.trusted('set:a', 'sha-1'), false)
  regexTrust.trust('set:c', '')
  assert.equal(regexTrust.trusted('set:c', ''), false, 'no file, no trust')
})
