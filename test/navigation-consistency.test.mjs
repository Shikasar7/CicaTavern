// A delayed result must not navigate on behalf of an earlier click.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { openPage, browserPath } from './browser-page.mjs'

async function setup(t, { paired = false, grouped = false } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-navigation-'))
  const app = createApp({ dataRoot: root, proxy: 'off' })
  const server = await app.listen({ port: 0, listen: 'local' })
  let page
  t.after(async () => {
    await page?.close()
    await new Promise(done => { server.close(done); server.closeAllConnections() })
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 })
  })
  const base = 'http://127.0.0.1:' + server.address().port
  async function post(endpoint, body) {
    const response = await fetch(base + '/api/' + endpoint, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body),
    })
    assert.ok(response.ok, endpoint)
    return response.json()
  }
  const cards = {}
  for (const name of ['Empty', 'A10', 'A2', 'B']) {
    const data = Buffer.from(JSON.stringify({ name, description: 'demo', first_mes: 'hello-' + name })).toString('base64')
    const { id } = await post('cards/import', { data, filename: 'demo.json' })
    if (grouped && name === 'B') await app.store.saveCard({ ...await app.store.getCard(id), group: 'G' })
    const chats = []
    cards[name] = { id, chats }
    if (name !== 'Empty') {
      for (let i = 0; i < 2; i++) {
        const view = await post('chats', { cardId: id, greetingIndex: 0 })
        const chat = await app.store.getChat(view.id)
        chat.title = name + '-' + i
        chat.updatedAt = new Date(Date.UTC(2026, 0, Object.keys(cards).length, i)).toISOString()
        await app.store.saveChat(chat, { keepTime: true })
        chats.push(chat.id)
      }
    }
  }
  page = await openPage('about:blank')
  // Capture the real listener's promise so that "the old response finished" is a barrier, not a sleep.
  await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{
    const listen = HTMLLIElement.prototype.addEventListener
    HTMLLIElement.prototype.addEventListener = function(type, fn, options) {
      if (type !== 'click') return listen.call(this, type, fn, options)
      return listen.call(this, type, function(event) {
        const result = fn.call(this, event)
        if (this.matches('[data-id]') || result?.then) window.lastClick = result
        return result
      }, options)
    }
    const request = window.fetch
    window.fetch = async (url, options) => {
      if (${paired} && url === '/api/sync') return Response.json({peers:[{serves:true, auto:true}]})
      const response = await request(url, options)
      if (url === window.holdPath) {
        window.holdPath = null
        await new Promise(resolve => { window.releaseOld = resolve })
        if (window.failOld) return Response.json({error:'stale-navigation-error'}, {status:409})
      }
      return response
    }
  }` })
  await page.cdp('Page.navigate', { url: base + '/' })
  await page.until("document.querySelector('#chat-title')?.textContent === 'B-1'")
  const pick = name => page.click('#card-list li[data-id="' + cards[name].id + '"]')
  const ready = name => page.until("document.querySelector('#chat-title')?.textContent === " + JSON.stringify(name))
  async function delay(url, action, fail = false) {
    await page.evaluate('window.releaseOld = null; window.failOld = ' + fail + '; window.holdPath = ' + JSON.stringify(url))
    await action()
    await page.until('!!window.releaseOld')
    assert.ok(await page.evaluate('window.oldClick = window.lastClick; !!window.oldClick?.then'))
    return () => page.evaluate('window.releaseOld(); window.oldClick')
  }
  async function check(name, i = 1) {
    const state = await page.evaluate(`[
      document.querySelector('#card-list .active .item-name')?.textContent,
      document.querySelector('#chat-title')?.textContent,
      document.querySelector('#chat-list .active .item-title')?.textContent,
      document.querySelector('#transcript').textContent.includes('hello-${name}')
    ]`)
    assert.deepEqual(state, [name, name + '-' + i, name + '-' + i, true])
  }
  return { page, pick, ready, delay, check, cards, post }
}

const detail = id => '/api/chats/' + id + '?frameInfo=1'
test('the last card wins even if an earlier chat detail arrives last', { skip: !browserPath() }, async t => {
  const { page, pick, ready, delay, check, cards } = await setup(t)
  await page.evaluate("window.__previousCard = document.querySelector('#card-list li.active')")
  const finish = await delay(detail(cards.A10.chats[1]), () => pick('A10'))
  await pick('A2')
  await ready('A2-1')
  await finish()
  await check('A2')
  assert.equal(await page.evaluate("window.__previousCard.isConnected && !window.__previousCard.classList.contains('active')"), true)
})

test('stale lists, card details, rules and failed reads cannot replace a newer selection', { skip: !browserPath() }, async t => {
  const { page, pick, ready, delay, check, cards } = await setup(t)
  const { id, chats } = cards.A10
  for (const path of ['/api/chats?cardId=' + id, '/api/cards/' + id, '/api/cards/' + id + '/game', detail(chats[1])]) {
    const finish = await delay(path, () => pick('A10'), path === detail(chats[1]))
    await check('B')
    await pick('A2')
    await ready('A2-1')
    await finish()
    await check('A2')
    assert.equal(await page.evaluate("document.body.textContent.includes('stale-navigation-error')"), false)
    await pick('B')
    await ready('B-1')
  }
})

test('same card, two chats; A → B → A; an empty card has no previous transcript', { skip: !browserPath() }, async t => {
  const { page, pick, ready, delay, check, cards } = await setup(t)
  const byTitle = name => page.clickWhen("[...document.querySelectorAll('#chat-list .item-title')].find(n => n.textContent === '" + name + "')")
  const oldChat = await delay(detail(cards.B.chats[0]), () => byTitle('B-0'))
  await byTitle('B-1')
  await page.evaluate('window.lastClick')
  await oldChat()
  await check('B')
  const first = await delay(detail(cards.A10.chats[1]), () => pick('A10'))
  await pick('A2')
  await ready('A2-1')
  await pick('A10')
  await ready('A10-1')
  await byTitle('A10-0')
  await ready('A10-0')
  await first()
  await check('A10', 0)
  const later = await delay(detail(cards.A2.chats[1]), () => pick('A2'))
  await pick('Empty')
  await page.click('#start-dialog[open] [value=no]')
  await later()
  assert.equal(await page.evaluate("document.querySelector('#card-list .active .item-name').textContent"), 'Empty')
  assert.equal(await page.evaluate("document.querySelector('#transcript').textContent.includes('hello-')"), false)
  assert.equal(await page.evaluate("document.querySelectorAll('#chat-list .active').length"), 0)
})

test('a failed current read keeps the previous chat together and offers a retry', { skip: !browserPath() }, async t => {
  const { page, pick, ready, delay, check, cards } = await setup(t)
  const fail = await delay(detail(cards.A10.chats[1]), () => pick('A10'), true)
  await fail()
  await check('B')
  await page.clickWhen("[...document.querySelectorAll('.toast-link')].find(n => n.textContent === '重试')")
  await ready('A10-1')
  await check('A10')
})

test('pending navigation preserves the draft; it stays with its own chat, and only the committed chat receives the turn', { skip: !browserPath() }, async t => {
  const { page, pick, ready, delay, check, cards } = await setup(t)
  const type = text => page.evaluate(`{ const input = document.querySelector('#input'); input.value = ${JSON.stringify(text)}; input.dispatchEvent(new Event('input')) }`)
  const target = cards.A2.chats[1]
  await page.evaluate(`{
    const request = window.fetch
    window.turns = []
    window.fetch = async (url, options) => {
      if (url.endsWith('/turn')) {
        turns.push([url, JSON.parse(options.body)])
        return new Response('data: {"type":"error","status":409,"message":"mock"}\\n\\n', {headers:{'content-type':'text/event-stream'}})
      }
      return request(url, options)
    }
  }`)
  await type('draft')
  const finish = await delay(detail(target), () => pick('A2'))
  const submit = () => page.evaluate("document.querySelector('#composer').requestSubmit()")
  await submit()
  assert.deepEqual(await page.evaluate("[document.querySelector('#send').disabled, document.querySelector('#transcript').inert, turns.length, document.querySelector('#input').value]"), [true, true, 0, 'draft'])
  await finish()
  await ready('A2-1')
  await check('A2')
  assert.deepEqual(await page.evaluate("[document.querySelector('#send').disabled, document.querySelector('#transcript').inert, document.querySelector('#input').value]"), [false, false, ''])
  // Kept by the browser under the chat it was typed in (web/device-reading.js, test/turn-keep-page.test.mjs goes back to one).
  assert.deepEqual(await page.evaluate("Object.keys(localStorage).filter(name => name.startsWith('cicatavern.device.draft-')).map(name => [name.endsWith('"+target+"'), localStorage.getItem(name).includes('draft')])"), [[false, true]])
  await type('draft two')
  const tip = await page.evaluate(`fetch('/api/chats/${target}').then(r => r.json()).then(chat => chat.replyTip ?? chat.path.at(-1).id)`)
  await submit()
  await page.until('turns.length')
  const turns = await page.evaluate('turns')
  assert.equal(turns.length, 1)
  assert.equal(turns[0][0], '/api/chats/' + target + '/turn')
  assert.equal(turns[0][1].parentId, tip)
  assert.equal(turns[0][1].input, 'draft two')
})

test('phone drawer: a late sync cannot navigate or close the drawer the reader reopened', { skip: !browserPath() }, async t => {
  const { page, pick, ready, delay, check } = await setup(t, { paired: true })
  await page.resize(375, 800)
  await page.until("getComputedStyle(document.querySelector('#left')).position === 'fixed'")
  const drawer = "document.querySelector('.app').classList.contains('show-left')"
  await page.click('#toggle-left')
  await page.until(drawer)
  const finish = await delay('/api/sync/chat-opened', () => pick('A10'))
  await pick('A2')
  await ready('A2-1')
  assert.equal(await page.evaluate(drawer), false)
  await page.click('#toggle-left')
  await finish()
  await check('A2')
  assert.equal(await page.evaluate(drawer), true)
})

test('deleting the requested chat while its response waits does not bring it back', { skip: !browserPath() }, async t => {
  const { page, delay, check, cards } = await setup(t)
  const finish = await delay(detail(cards.B.chats[0]), () => page.click('#chat-list li:last-child .item-title'))
  await page.evaluate('window.confirm = () => true')
  await page.click('#chat-list li:last-child button:last-child')
  await page.until("document.querySelectorAll('#chat-list li').length === 1")
  await finish()
  await check('B')
  assert.equal(await page.evaluate("document.querySelector('#send').disabled"), false)
})

test('a stream can finish in the background without switching the visible chat back', { skip: !browserPath() }, async t => {
  const { page, pick, ready, check, cards } = await setup(t)
  await page.evaluate(`{
    const request = window.fetch
    window.fetch = async (url, options) => {
      if (!url.endsWith('/turn')) return request(url, options)
      const chat = await (await request('/api/chats/${cards.B.chats[1]}')).json()
      const body = new ReadableStream({
        start(controller) {
          const frame = event => controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\\n\\n'))
          frame({type:'start'})
          window.finishStream = () => {
            frame({type:'delta',text:'old-chat-only'})
            frame({type:'done',chat,nodeId:chat.path.at(-1).id})
            controller.close()
          }
        }
      })
      return new Response(body,{headers:{'content-type':'text/event-stream'}})
    }
    document.querySelector('#input').value = 'test'
    document.querySelector('#composer').requestSubmit()
  }`)
  await page.until("!!window.finishStream && !!document.querySelector('#chat-list .busy-dot')")
  await pick('A2')
  await ready('A2-1')
  await page.evaluate('window.finishStream()')
  await page.until("!document.querySelector('#transcript').textContent.includes('old-chat-only')")
  await check('A2')
  await pick('B')
  await ready('B-1')
  await page.until("!document.querySelector('#chat-list .busy-dot')")
  await check('B')
})

test('the target row is pending until its navigation commits, fails or is replaced; active moves only on commit', { skip: !browserPath() }, async t => {
  const { page, pick, ready, delay, check, cards } = await setup(t)
  const byTitle = name => page.clickWhen("[...document.querySelectorAll('#chat-list .item-title')].find(n => n.textContent === '" + name + "')")
  const marks = () => page.evaluate("[...document.querySelectorAll('#card-list li.pending .item-name, #chat-list li.pending .item-title')].map(n => n.textContent)")
  const look = () => page.evaluate(`(() => {
    const row = document.querySelector('#card-list li.pending')
    return [getComputedStyle(row, '::after').animationName, getComputedStyle(row, '::after').width, document.querySelector('#transcript').getAttribute('aria-busy')]
  })()`)
  await delay(detail(cards.A10.chats[1]), () => pick('A10'))
  assert.deepEqual(await marks(), ['A10'])
  await check('B')
  assert.deepEqual(await look(), ['pulse', '2px', 'true'])
  await page.until("getComputedStyle(document.querySelector('#transcript')).opacity === '0.6'", 5000)
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  assert.deepEqual(await look(), ['none', '2px', 'true'])
  await page.media([])
  // The list is drawn again while the target loads.
  await page.evaluate(`for (const value of ['A', '']) {
    const input = document.querySelector('.card-search-row input')
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
  }`)
  assert.deepEqual(await marks(), ['A10'])
  await page.evaluate('window.firstRelease = window.releaseOld')
  const second = await delay(detail(cards.A2.chats[1]), () => pick('A2'))
  assert.deepEqual(await marks(), ['A2'])
  await check('B')
  await page.evaluate('window.firstRelease()')
  assert.deepEqual(await marks(), ['A2'])
  await second()
  await ready('A2-1')
  await check('A2')
  assert.deepEqual(await marks(), [])
  assert.deepEqual(await page.evaluate("[document.querySelector('#transcript').getAttribute('aria-busy'), getComputedStyle(document.querySelector('#transcript')).opacity]"), ['false', '1'])

  const chat = await delay(detail(cards.A2.chats[0]), () => byTitle('A2-0'))
  assert.deepEqual(await marks(), ['A2-0'])
  await check('A2')
  await chat()
  await ready('A2-0')
  await check('A2', 0)
  assert.deepEqual(await marks(), [])

  const fail = await delay(detail(cards.B.chats[1]), () => pick('B'), true)
  assert.deepEqual(await marks(), ['B'])
  await fail()
  await check('A2', 0)
  assert.deepEqual(await marks(), [])
})

test('a chat asked for by id that the card no longer has opens the card’s latest chat instead', { skip: !browserPath() }, async t => {
  const { page, pick, ready, delay, check, cards } = await setup(t)
  const retry = "[...document.querySelectorAll('#toast:not([hidden]) .toast-link')].find(n => n.textContent === '重试')"
  const fail = await delay(detail(cards.B.chats[0]), () => page.clickWhen("[...document.querySelectorAll('#chat-list .item-title')].find(n => n.textContent === 'B-0')"), true)
  await fail()
  await page.until('!!' + retry)
  await pick('A2')
  await ready('A2-1')
  assert.equal(await page.evaluate(`fetch('/api/chats/${cards.B.chats[0]}', { method: 'DELETE', headers: { 'x-agent-tavern': '1' } }).then(r => r.ok)`), true)
  // The retry still names the deleted chat.
  await page.clickWhen(retry)
  await ready('B-1')
  await check('B')
  assert.equal(await page.evaluate("document.querySelector('#toast').hidden"), true)
  assert.equal(await page.evaluate("document.querySelectorAll('#chat-list li').length"), 1)
})

test('a card deleted elsewhere takes its own open chat with it; another card’s deletion leaves the open chat alone', { skip: !browserPath() }, async t => {
  const { page, check, cards } = await setup(t)
  const remove = name => page.evaluate(`fetch('/api/cards/${cards[name].id}', { method: 'DELETE', headers: { 'x-agent-tavern': '1' } }).then(r => r.ok)`)
  const listed = name => `!!document.querySelector('#card-list li[data-id="${cards[name].id}"]')`
  assert.equal(await remove('A2'), true)
  await page.until('!' + listed('A2'), 10000)
  await check('B')
  assert.equal(await remove('B'), true)
  await page.until('!' + listed('B'), 10000)
  await page.until("!document.querySelector('#transcript').textContent.includes('hello-B')", 10000)
  assert.deepEqual(await page.evaluate("[document.querySelectorAll('#card-list .active').length, document.querySelectorAll('#chat-list .active').length, document.querySelector('#new-chat').disabled]"), [0, 0, true])
})

test('reopening the current chat cannot undo a rename committed while its detail waited', { skip: !browserPath() }, async t => {
  const { page, cards, delay } = await setup(t)
  const finish = await delay(detail(cards.B.chats[1]), () => page.click('#chat-list li.active .item-title'))
  await page.evaluate("window.prompt = ()=>'renamed'; document.querySelector('#chat-title').click()")
  await page.until("document.querySelector('#chat-title').textContent==='renamed' && document.querySelector('#chat-list li.active .item-title').textContent==='renamed'")
  await finish()
  assert.equal(await page.evaluate("document.querySelector('#chat-title').textContent"), 'renamed')
})

test('a turn overtaken by a settings write publishes the saved floors before its three end events', { skip: !browserPath() }, async t => {
  const { page, cards } = await setup(t)
  const url = '/api/chats/' + cards.B.chats[1]
  await page.evaluate(`(async () => {
    const url = ${JSON.stringify(url)}
    const request = window.fetch
    const chat = await (await request(url)).json()
    const last = chat.path.at(-1)
    const reply = { ...last, id:'reply', text:'ready', raw:'ready', state:{n:1} }
    chat.path.push({id:'user', role:'user', text:'hi', raw:'hi', state:{}},reply)
    chat.state = reply.state
    const frame = document.createElement('iframe')
    frame.hidden = true
    frame.className = 'card-frame'
    frame.dataset.loaded = 'true'
    document.body.append(frame)
    window.seen = []
    let latest = -1
    frame.contentWindow.addEventListener('message', ({data}) => {
      if (data.agentTavernChat) latest = data.agentTavernChat.lastId
      const event = data.agentTavernEvent
      if (event && ['generation_ended','message_received','character_message_rendered'].includes(event.type)) {
        seen.push([event.type,event.args[0],latest])
      }
    })
    window.fetch = async (path, options={}) => {
      if (path === url+'/turn') {
        const body = new ReadableStream({start(controller) {
          const send = event => controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\\n\\n'))
          send({type:'start'})
          window.complete = () => {
            send({type:'delta',text:'ready'})
            send({type:'done',chat,nodeId:reply.id})
            controller.close()
            window.reconcile = true
          }
        }})
        return new Response(body, {headers:{'content-type':'text/event-stream'}})
      }
      if (path===url && options.method==='PUT') {
        return Response.json({ ...chat, title:'confirmed', updatedAt:'2030-01-01T00:00:00Z' })
      }
      if (path===url && window.reconcile) {
        await new Promise(resolve=>{ window.releaseRead=resolve })
        return Response.json({ ...chat, title:'confirmed', updatedAt:'2030-01-01T00:00:00Z' })
      }
      return request(path,options)
    }
    document.querySelector('#input').value='hi'
    document.querySelector('#composer').requestSubmit()
  })()`)
  await page.until('!!window.complete')
  await page.evaluate("window.prompt=()=> 'confirmed';document.querySelector('#chat-title').click()")
  await page.until("document.querySelector('#chat-title').textContent==='confirmed'")
  await page.evaluate('window.complete()')
  await page.until('!!window.releaseRead')
  await page.evaluate('window.releaseRead()')
  await page.until('seen.length>=3')
  assert.deepEqual(await page.evaluate('seen'), ['generation_ended','message_received','character_message_rendered'].map(name => [name,2,2]))
})

test('leaving a collapsed group clears its current marker', { skip: !browserPath() }, async t => {
  const { page, pick, ready, check } = await setup(t, { grouped: true })
  await page.click('#card-list li[data-group="G"]')
  assert.equal(await page.evaluate("!!document.querySelector('.group-current')"), true)
  await pick('A2')
  await ready('A2-1')
  await check('A2')
  assert.equal(await page.evaluate("!!document.querySelector('.group-current')"), false)
})

test('optional overlay: SUMMARY only, retry a failed read, user switches chat, edge tray and uninstall', { skip: !browserPath() }, async t => {
  const { page, ready, check, post, cards } = await setup(t)
  assert.equal(await page.evaluate("document.querySelectorAll('.plugin-orb').length"), 0)
  const html = `<body style="margin:0"><button style="position:fixed;inset:100px 10px auto;height:55px">Open</button>
    <script>
    CicaTavern.overlay.onOpen(async () => {
      const known = await CicaTavern.navigation.cards()
      let failed = false
      try { await CicaTavern.navigation.chats() } catch { failed = true }
      const rows = await CicaTavern.navigation.recent({limit: 20})
      parent.postMessage({ summaryTest: { failed, known, rows } }, '*')
      document.querySelector('button').onpointermove = () => parent.postMessage({ listHover: true }, '*')
      document.querySelector('button').onclick = () => CicaTavern.navigation.openChat(rows.find(row => row.title === 'A2-0').id)
    })
    </script>`
  const json = { format: 'cicatavern-plugin', version: 1, name: 'My list', scripts: [], pages: { overlay: { html } } }
  const plugin = await post('plugins/import', { filename: 'list.json', data: Buffer.from(JSON.stringify(json)).toString('base64') })
  const endpoint = '/api/plugins/' + plugin.id
  assert.equal(plugin.on, false)
  assert.equal(await page.evaluate(`fetch('` + endpoint + `',{method:'PUT',headers:{'x-agent-tavern':'1','content-type':'application/json'},body:'{"on":true}'}).then(r=>r.ok)`), true)
  // Wait for a fresh page so the test doesn't rely on SSE subscription timing.
  await page.evaluate('window.__before = true; location.reload()')
  await page.until("!window.__before && !!document.querySelector('.plugin-orb') && document.querySelector('#chat-title').textContent === 'B-1'")
  await page.evaluate(`{
    addEventListener('message', e => {
      if (e.source !== document.querySelector('.plugin-overlay iframe')?.contentWindow) return
      if (e.data?.summaryTest) window.summary = e.data.summaryTest
      if (e.data?.listHover) window.listHover = true
    })
    const real = window.fetch
    let once = true
    window.fetch = (url, opts) => {
      if (url === '/api/chats' && once && document.querySelector('.plugin-overlay[open]')) {
        once = false
        return Promise.reject(new Error('resuming'))
      }
      return real(url,opts)
    }
  }`)
  await page.click('.plugin-orb')
  const sample = await page.until('window.summary')
  assert.equal(sample.failed, true)
  assert.equal(sample.rows.length, 6)
  assert.ok(sample.known.some(one => one.id === cards.A2.id))
  assert.deepEqual(Object.keys(sample.rows[0]).sort(), ['cardId', 'id', 'title', 'turns', 'updatedAt'])
  assert.doesNotMatch(JSON.stringify(sample), /hello-|description/)
  await page.evaluate("window.previousOverlay = document.querySelector('.plugin-overlay iframe')")
  // The outer page can see a frame before its compositor is accepting input.
  // Confirm a real move reached the inner button, then send exactly one click.
  for (let n = 0, end = Date.now() + 15000; ; n++) {
    await page.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 120 + n % 2, y: 121 })
    if (await page.evaluate('new Promise(done => requestAnimationFrame(() => done(!!window.listHover)))')) break
    assert.ok(Date.now() < end, 'the overlay received no pointer movement')
  }
  for (const type of ['mousePressed', 'mouseReleased']) {
    await page.cdp('Input.dispatchMouseEvent', { type, x: 120, y: 121, button: 'left', clickCount: 1 })
  }
  await ready('A2-0')
  await check('A2', 0)
  await page.click('.plugin-orb')
  await page.until("!!document.querySelector('.plugin-overlay[open]')")
  assert.equal(await page.evaluate("previousOverlay === document.querySelector('.plugin-overlay iframe')"), true)
  await page.click('.overlay-minimize')
  await page.until("!!document.querySelector('.script-chips:not([hidden]) .overlay-chip')")
  await page.click('.script-chips-tab')
  await page.click('.overlay-chip')
  await page.until("!!document.querySelector('.plugin-overlay[open]')")
  assert.equal(await page.evaluate(`fetch('` + endpoint + `',{method:'DELETE',headers:{'x-agent-tavern':'1'}}).then(r=>r.ok)`), true)
  await page.until("!document.querySelector('.plugin-orb,.plugin-overlay,.overlay-chip')")
})

test('bad v2 done followed by a duplicate performs one plain GET and no second turn', { skip: !browserPath() }, async t => {
  const { page, cards } = await setup(t)
  await page.evaluate(`(async () => {
    const request = window.fetch
    const id = ${JSON.stringify(cards.B.chats[1])}
    const url = '/api/chats/' + id
    const chat = await (await request(url)).json()
    chat.path.push({id:'user',role:'user',text:'hi',raw:'hi',state:{}},
      {...chat.path.at(-1),id:'newReply',text:'saved answer',raw:'saved answer'})
    chat.replyTip = 'newReply'
    window.requests = []
    window.fetch = async (path, options={}) => {
      if (path === url+'/turn') {
        requests.push(['write', options.headers['x-shared-states']])
        const done = {type:'done',nodeId:'newReply',sharedStates:2,chat:{$cicaView:2,value:{id},refs:[]}}
        return new Response([{type:'start'},done,done].map(e=>'data: '+JSON.stringify(e)+'\\n\\n').join(''),{headers:{'content-type':'text/event-stream'}})
      }
      if (path === url) {
        requests.push(['read', options.headers?.['x-shared-states'] ?? 'plain'])
        return Response.json(chat)
      }
      return request(path,options)
    }
    document.querySelector('#input').value='hi'
    document.querySelector('#composer').requestSubmit()
  })()`)
  await page.until("document.querySelector('#transcript').textContent.includes('saved answer') && !document.querySelector('#input').disabled")
  assert.deepEqual(await page.evaluate('requests'), [['write','2'],['read','plain']])
})

test('a bad detail is replaced whole, including frame info and the absence of read-only flags', { skip: !browserPath() }, async t => {
  const { page, pick, ready, check, cards } = await setup(t)
  await page.evaluate(`(() => {
    const request = window.fetch
    const id = ${JSON.stringify(cards.A2.chats[1])}
    const url = '/api/chats/' + id
    window.loads = []
    window.fetch = async (path, options={}) => {
      if (path === url || path === url + '?frameInfo=1' || path === url + '/frame-info') {
        loads.push([path.slice(url.length), options.headers?.['x-shared-states'] ?? 'plain'])
        if (loads.length === 1) {
          const bad = { $cicaView:2, value:{id, path:[], noticeEdited:true, book:true}, count:1, refs:[] }
          return Response.json(bad, {headers:{'x-shared-states':'2'}})
        }
      }
      return request(path,options)
    }
  })()`)
  await pick('A2')
  await ready('A2-1')
  await check('A2')
  assert.equal(await page.evaluate("document.querySelector('#input').disabled"),false)
  assert.deepEqual(await page.evaluate('loads'), [['?frameInfo=1','2'], ['?frameInfo=1','plain']])
})

test('a committed turn with an unavailable read-back never puts the sent draft back in the composer', { skip: !browserPath() }, async t => {
  const { page, cards } = await setup(t)
  await page.evaluate(`(() => {
    const request = window.fetch
    const id = ${JSON.stringify(cards.B.chats[1])}
    const url = '/api/chats/' + id
    window.records = []
    window.fetch = async (path, options={}) => {
      if (path === url+'/turn') {
        records.push('turn')
        const done = {type:'done',nodeId:'confirmed',sharedStates:2,chat:{$cicaView:2,value:{id},refs:[]}}
        return new Response('data: '+JSON.stringify(done)+'\\n\\n',{headers:{'content-type':'text/event-stream'}})
      }
      if (path === url) {
        records.push(options.headers?.['x-shared-states'] ?? 'plain')
        return new Response('', {status:503})
      }
      return request(path,options)
    }
    document.querySelector('#input').value='only once'
    document.querySelector('#composer').requestSubmit()
  })()`)
  await page.until("records.length >= 2 && document.querySelector('#stop').hidden")
  assert.equal(await page.evaluate("document.querySelector('#input').value"),'')
  assert.equal(await page.evaluate("document.querySelector('#send').disabled"),true)
  assert.match(await page.evaluate("document.querySelector('#toast').textContent"), /已保存.*不要重复发送/)
  await page.evaluate("document.querySelector('#composer').requestSubmit()")
  await page.clickWhen("[...document.querySelectorAll('#toast .toast-link')].find(n => n.textContent === '重新打开对话')")
  await page.until("!document.querySelector('#input').disabled")
  assert.deepEqual(await page.evaluate('records'),['turn','plain'])
})

// Let the test choose exactly when the terminal event and the HTTP end arrive.
// The real UI still owns submission, selection, read-back, and rendering.
async function stagedTurn(page, id, mode) {
  await page.evaluate(`(async () => {
    const url = '/api/chats/' + ${JSON.stringify(id)}
    const mode = ${JSON.stringify(mode)}
    const request = window.fetch
    const saved = await (await request(url + '?frameInfo=1')).json()
    saved.path.push({ id:'u', role:'user', text:'sent', raw:'sent', state:{} },
      { ...saved.path.at(-1), id:'a', text:'confirmed story', raw:'confirmed story' })
    saved.replyTip = 'a'
    window.trace = []
    window.fetch = async (path, options = {}) => {
      if (path === url + '/turn') {
        trace.push('turn')
        const body = new ReadableStream({
          start(controller) {
            const send = event => controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify(event) + '\\n\\n'))
            send({ type:'start' })
            window.commit = () => {
              trace.push('commit')
              if (mode === 'unreadable') send({ type:'done', nodeId:'a', sharedStates:2, chat:{$cicaView:2,value:{id:saved.id},refs:[]} })
              else send({ type:'done', nodeId:'a', chat:saved })
              if (mode !== 'open') controller.close()
            }
          },
          cancel() { window.released = true },
        })
        return new Response(body, { headers:{'content-type':'text/event-stream'} })
      }
      if (path === url && options.method === 'PUT') return Response.json({ ...saved, title:'renamed', updatedAt:'2030-02-20T00:00:00Z' })
      if (path === url) {
        trace.push('failed read')
        return new Response('', { status:503 })
      }
      if (path === url + '?frameInfo=1' && trace.includes('commit')) {
        trace.push('fresh')
        return Response.json(saved)
      }
      return request(path, options)
    }
    document.querySelector('#input').value = 'sent'
    document.querySelector('#composer').requestSubmit()
  })()`)
  await page.until('!!window.commit')
}

test('a complete done unlocks the next turn without waiting for the HTTP connection to close', { skip: !browserPath() }, async t => {
  const { page, cards } = await setup(t)
  await stagedTurn(page, cards.B.chats[1], 'open')
  await page.evaluate('commit()')
  await page.until("document.querySelector('#transcript').textContent.includes('confirmed story') && !document.querySelector('#send').disabled", 5000)
  assert.deepEqual(await page.evaluate('trace'), ['turn', 'commit'])
  assert.equal(await page.evaluate('window.released'), true)
})

test('a selection read before an unshown confirmation cannot unlock a stale branch', { skip: !browserPath() }, async t => {
  const { page, cards, delay } = await setup(t)
  const id = cards.B.chats[1]
  await stagedTurn(page, id, 'unreadable')
  const finishOld = await delay(detail(id), () => page.click('#chat-list li.active .item-title'))
  await page.evaluate('commit()')
  await page.until("document.querySelector('#toast').textContent.includes('不要重复发送')", 5000)
  await finishOld()
  assert.deepEqual(await page.evaluate('trace'), ['turn', 'commit', 'failed read', 'fresh'])
  assert.equal(await page.evaluate("document.querySelector('#transcript').textContent.includes('confirmed story')"), true)
  assert.equal(await page.evaluate("document.querySelector('#input').disabled"), false)
})

test('failure to reconcile an overtaken confirmation offers only a fresh read and never a new turn', { skip: !browserPath() }, async t => {
  const { page, cards } = await setup(t)
  await stagedTurn(page, cards.B.chats[1], 'conflict')
  await page.evaluate("window.prompt=()=> 'renamed';document.querySelector('#chat-title').click()")
  await page.until("document.querySelector('#chat-title').textContent==='renamed'")
  await page.evaluate('commit()')
  await page.until("trace.includes('failed read') && document.querySelector('#toast').textContent.includes('不要重复发送')", 5000)
  assert.equal(await page.evaluate("document.querySelector('#input').value"), '')
  assert.equal(await page.evaluate("document.querySelector('#send').disabled"), true)
  await page.clickWhen("[...document.querySelectorAll('#toast .toast-link')].find(n => n.textContent === '重新打开对话')")
  await page.until("document.querySelector('#transcript').textContent.includes('confirmed story') && !document.querySelector('#send').disabled", 5000)
  assert.deepEqual(await page.evaluate('trace'), ['turn', 'commit', 'failed read', 'fresh'])
})

test('a background save invalidates the old detail already in flight on the way back', { skip: !browserPath() }, async t => {
  const { page, cards, delay, pick, ready } = await setup(t)
  const id = cards.B.chats[1]
  await stagedTurn(page, id, 'background')
  await pick('A2')
  await ready('A2-1')
  const finishOld = await delay(detail(id), () => pick('B'))
  await page.evaluate('commit()')
  await page.until("document.querySelector('#toast').textContent.includes('写好了')", 5000)
  await finishOld()
  assert.deepEqual(await page.evaluate('trace'), ['turn', 'commit', 'fresh'])
  assert.equal(await page.evaluate("document.querySelector('#transcript').textContent.includes('confirmed story')"), true)
})

// Since 3.2.1 the wheel is an external overlay. Keep its host-side touch,
// tray and keyboard regressions here without bundling a second install of
// the official plugin. Its own dial layout is tested with that package.
async function wheel(t, narrow) {
  const { page, post, ready, check } = await setup(t)
  const width = narrow ? 320 : 390
  await page.cdp('Emulation.setDeviceMetricsOverride', { width, height: narrow ? 568 : 844, deviceScaleFactor: 2, mobile: true })
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await page.media([{ name: 'prefers-reduced-motion', value: 'reduce' }])
  assert.equal(await page.evaluate("!!document.querySelector('.orbit-orb,.plugin-orb')"), false)
  const html = `<style>body{margin:0;touch-action:none}button{width:100%;height:150px;touch-action:none}</style><body>
    <button>Open</button><script>
    const btn = document.querySelector('button'), nav = CicaTavern.navigation
    const tell = info => parent.postMessage({ wheelTest: info }, '*')
    let opened = 0
    CicaTavern.overlay.onOpen(async () => {
      const current = await nav.current()
      const rows = await CicaTavern.navigation.recent({limit:20})
      const same = await CicaTavern.navigation.chats({cardId:current.cardId})
      const next = rows.find(row => row.title === (opened ? 'A10-0' : 'A10-1'))
      btn.onpointermove = e => { if(e.pointerType==='mouse') tell({hover:opened}) }
      btn.onpointerup = e => {
        if(e.clientX < 95) tell({cancel:true})
        else CicaTavern.navigation.openChat(next.id)
      }
      addEventListener('keydown', e => {
        if (e.key === 'PageDown') tell({ titles: rows.slice(4).map(row=>row.title) })
      },{once:true})
      btn.focus()
      requestAnimationFrame(()=>requestAnimationFrame(()=>tell({
        opened: ++opened, count:rows.length, local:same.map(row=>row.title),
        width:document.documentElement.scrollWidth, viewport:innerWidth
      })))
    })
    </script>`
  const file = {format:'cicatavern-plugin',version:1,name:'Wheel',scripts:[],pages:{overlay:{html}}}
  const plugin = await post('plugins/import', {filename:'wheel.json',data:Buffer.from(JSON.stringify(file)).toString('base64')})
  const endpoint = JSON.stringify('/api/plugins/' + plugin.id)
  const enable = on => page.evaluate(`fetch(${endpoint},{method:'PUT',headers:{'x-agent-tavern':'1','content-type':'application/json'},body:JSON.stringify({on:${on}})}).then(r=>r.ok)`)
  assert.equal(await enable(true), true)
  const reload = async target => {
    await page.evaluate('window.__before=true; location.reload()')
    await page.until('!window.__before && !!document.querySelector('+JSON.stringify(target)+') && !!document.querySelector("#input:enabled")')
  }
  await reload('.plugin-orb')
  await page.evaluate(`{
    window.wheelTest={}
    addEventListener('message',e=>{
      if(e.source===document.querySelector('.plugin-overlay iframe')?.contentWindow && e.data?.wheelTest)
        Object.assign(window.wheelTest,e.data.wheelTest)
    })
  }`)
  const touch = (type, point) => page.cdp('Input.dispatchTouchEvent', {type, touchPoints:point?[point]:[]})
  const tap = async () => {
    const at = await page.evaluate(`(() => {
      const r=document.querySelector('.plugin-orb').getBoundingClientRect()
      return {x:r.left+r.width/2,y:r.top+r.height/2}
    })()`)
    await touch('touchStart', at)
    await touch('touchEnd')
  }
  await tap()
  await page.until('wheelTest.opened===1')
  const first = await page.evaluate('wheelTest')
  assert.equal(first.count, 6)
  assert.deepEqual(first.local.sort(), ['B-0','B-1'])
  assert.ok(first.width <= first.viewport && first.viewport <= width)
  return { page, tap, ready, check, reload, enable, touch }
}

test('chat wheel: optional overlay, touch across cards, same card, cancel, edge tray, reload and turn off', {skip:!browserPath()}, async t => {
  const {page, tap, ready, check, reload, enable, touch} = await wheel(t, false)
  const swipe = async x => {
    const at = await page.evaluate(`(() => {
      const r=document.querySelector('.plugin-overlay iframe').getBoundingClientRect()
      return {x:r.left,y:r.top+111}
    })()`)
    // The frame's DOM may be ready before the compositor accepts input.
    // Wait for actual hit testing; never retry an action or send it twice.
    for (let i=0,end=Date.now()+12000;;i++) {
      await page.cdp('Input.dispatchMouseEvent',{type:'mouseMoved',x:at.x+140+i%2,y:at.y})
      if(await page.evaluate('new Promise(done=>requestAnimationFrame(()=>done(wheelTest.hover===wheelTest.opened)))')) break
      assert.ok(Date.now()<end, 'overlay has no hit-test target')
    }
    await touch('touchStart',{...at,x:at.x+140})
    await touch('touchMove',{...at,x:at.x+x})
    // Held still before it lifts: a finger that leaves while moving starts a fling, and the next tap only stops that.
    await new Promise(done => setTimeout(done, 200))
    await touch('touchMove',{...at,x:at.x+x})
    await touch('touchEnd')
  }
  await swipe(55)
  await page.until('wheelTest.cancel',10000)
  await check('B')
  await page.evaluate("window.__previousCard=document.querySelector('#card-list li.active')")
  await swipe(215)
  await ready('A10-1')
  await check('A10')
  assert.equal(await page.evaluate("window.__previousCard.isConnected && !window.__previousCard.classList.contains('active')"),true)
  await tap()
  await page.until('wheelTest.opened===2', 10000)
  assert.deepEqual(await page.evaluate('wheelTest.local.sort()'),['A10-0','A10-1'])
  await swipe(205)
  await ready('A10-0')
  await check('A10',0)
  await tap()
  await page.until('wheelTest.opened===3', 10000)
  await page.click('.overlay-minimize')
  const chip = '.script-chips:not([hidden]) .overlay-chip'
  await page.until('!!document.querySelector('+JSON.stringify(chip)+')')
  await reload(chip)
  await page.click('.script-chips-tab')
  await page.click('.overlay-chip')
  await page.until("!!document.querySelector('.plugin-overlay[open]')")
  await page.click('.overlay-close')
  assert.equal(await enable(false),true)
  await page.until("!document.querySelector('.plugin-orb,.plugin-overlay,.overlay-chip')")
})

test('chat wheel: narrow screen paging retains keyboard control and the overlay cannot scroll sideways', {skip:!browserPath()}, async t => {
  const { page } = await wheel(t, true)
  for (const type of ['keyDown','keyUp']) await page.cdp('Input.dispatchKeyEvent', {type,key:'PageDown'})
  const rows = await page.until('wheelTest.titles',10000)
  assert.equal(rows.length,2)
  for (const type of ['keyDown','keyUp']) await page.cdp('Input.dispatchKeyEvent', {type,key:'Escape',windowsVirtualKeyCode:27})
  await page.until("!document.querySelector('.plugin-overlay[open]')")
})
