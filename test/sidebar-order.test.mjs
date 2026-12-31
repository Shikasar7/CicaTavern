import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { createApp } from '../server/http.mjs'
import { createChat } from '../server/chats.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { browserPath, openPage } from './browser-page.mjs'

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'cica-sidebar-'))
  const app = createApp({ dataRoot: root, proxy: 'off' })
  const server = await app.listen({ port: 0, listen: 'local' })
  let page
  t.after(async () => {
    await page?.close()
    app.network.stop()
    await new Promise(done => { server.close(done); server.closeAllConnections() })
    await rm(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const cards = {}
  for (const [i, name] of ['A10', 'A2', 'B', 'Empty'].entries()) {
    const card = normalizeCard({ spec: 'chara_card_v2', data: { name, first_mes: 'hello-' + name, description: 'x'.repeat((4 - i) * 4096) } })
    cards[name] = card
    await app.store.saveCard(card)
    if (name === 'Empty') continue
    const chat = await createChat(app.store, card.id)
    chat.title = 'story-' + name
    chat.updatedAt = new Date(Date.UTC(2025, 1, i + 1)).toISOString()
    await app.store.saveChat(chat, { keepTime: true })
  }
  page = await openPage('http://127.0.0.1:' + server.address().port + '/?mute')
  const ready = name => page.until("document.querySelector('#chat-title')?.textContent === 'story-" + name + "'")
  await ready('B')
  const order = () => page.evaluate("[...document.querySelectorAll('#card-list li[data-id] .item-name')].map(n => n.textContent)")
  const choose = async label => {
    await page.click('.card-sort')
    await page.clickWhen("[...document.querySelectorAll('.pop-menu button')].find(n => n.textContent === '" + label + "')")
  }
  const pick = async name => {
    await page.click('#card-list li[data-id="' + cards[name].id + '"]')
    await ready(name)
  }
  return { app, cards, page, pick, choose, order, ready }
}

test('sidebar actions: favorite, filter, search the archive, restore and enter direct chat', { skip: !browserPath() }, async t => {
  const { cards, page, order } = await setup(t)
  const row = '#card-list li[data-id="' + cards.A10.id + '"]'
  async function action(label) {
    await page.click(row + ' .item-more')
    await page.clickWhen(`[...document.querySelectorAll('.pop-menu button')].find(b => b.textContent.trim() === '${label}')`, 5000)
  }
  async function search(value) {
    await page.evaluate(`(() => {
      const input = document.querySelector('.card-search-row input')
      input.value = '${value}'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })()`)
  }
  await action('收藏')
  await page.until(`document.querySelector('${row} .star')`, 5000)
  await page.click('.fav-filter')
  assert.deepEqual(await order(), ['A10'])
  assert.equal(await page.evaluate("!!document.querySelector('.direct-item')"), false)
  await page.click('.fav-filter')
  await action('归档')
  await page.until("document.querySelector('#card-list .group-head.archive')", 5000)
  assert.ok(!(await order()).includes('A10'))
  await search('A10')
  await page.until(`document.querySelector('${row}.archived')`, 5000)
  assert.deepEqual(await order(), ['A10'])
  await action('恢复到列表')
  await page.until(`document.querySelector('${row}:not(.archived)')`, 5000)
  await search('')
  await page.click('#card-list .direct-item')
  await page.until("document.querySelector('#card-list .direct-item.active') && document.querySelector('#input:enabled')", 5000)
  assert.equal(await page.evaluate("!!document.querySelector('#card-list li.active[data-id]')"), false)
})

test('recent visits survive restoring the latest updated story on startup', { skip: !browserPath() }, async t => {
  const { page, pick, choose, order, ready } = await setup(t)
  await choose('最近访问')
  await pick('A10')
  assert.deepEqual(await order(), ['A10', 'B', 'A2', 'Empty'])
  await page.cdp('Page.reload')
  await ready('B')
  assert.deepEqual(await order(), ['A10', 'B', 'A2', 'Empty'])
})

test('only a successful user navigation to a chat records a visit', { skip: !browserPath() }, async t => {
  const { cards, page, pick, ready } = await setup(t)
  const visited = () => page.evaluate("Object.keys(localStorage).filter(k => k.startsWith('cicatavern.cardVisits.')).map(k => k.split('.').at(-1)).sort()")
  assert.deepEqual(await visited(), [])
  await page.click('#card-list li[data-id="' + cards.Empty.id + '"]')
  await page.click('#start-dialog[open] [value=no]')
  assert.deepEqual(await visited(), [])
  await page.click('#new-chat')
  await page.until("document.querySelector('#transcript').textContent.includes('hello-Empty')")
  assert.deepEqual(await visited(), [cards.Empty.id])
  await pick('A10')
  await page.cdp('Page.reload')
  await page.until("document.querySelector('#transcript')?.textContent.includes('hello-Empty')")
  assert.deepEqual(await visited(), [cards.Empty.id, cards.A10.id].sort())
})

test('bad storage is ignored, an old visit does not hide a later chat update and an empty card loses its visit', { skip: !browserPath() }, async t => {
  const { page, cards, app, choose, pick, ready, order } = await setup(t)
  const key = id => 'cicatavern.cardVisits.' + id
  const save = (id, value) => page.evaluate('localStorage.setItem(' + JSON.stringify(key(id)) + ',' + JSON.stringify(value) + ')')
  await save(cards.A10.id, 'not-a-number')
  await save(cards.A2.id, '1000')
  await page.cdp('Page.reload')
  await ready('B')
  await choose('最近访问')
  // A2 was opened here long before its chat was last updated: the update counts.
  assert.deepEqual(await order(), ['B', 'A2', 'A10', 'Empty'])
  await pick('A2')
  await pick('B')
  const [chat] = await app.store.listChats(cards.A2.id)
  await app.store.deleteChat(chat.id)
  await page.until('localStorage.getItem(' + JSON.stringify(key(cards.A2.id)) + ') === null', 10000)
  await page.evaluate("Storage.prototype.setItem = () => { throw Error('offline') }")
  await pick('A10')
  assert.equal((await order())[0], 'A10')
})

test('最近访问 takes the later of the visit here and the chat’s last update', { skip: !browserPath() }, async t => {
  const { page, cards, choose, ready, order } = await setup(t)
  const save = (name, stamp) => page.evaluate('localStorage.setItem(' + JSON.stringify('cicatavern.cardVisits.' + cards[name].id) + ',' + JSON.stringify(String(stamp)) + ')')
  // Chats were updated on Feb 1 (A10), Feb 2 (A2) and Feb 3 (B) of 2025.
  await save('A2', Date.UTC(2024, 0, 1))
  await save('A10', Date.UTC(2025, 1, 1, 12))
  await page.cdp('Page.reload')
  await ready('B')
  await choose('最近访问')
  // A2: visited early, updated later than A10's visit, so it comes first of the two.
  assert.deepEqual(await order(), ['B', 'A2', 'A10', 'Empty'])
  // A10: visited after every update.
  await save('A10', Date.UTC(2025, 1, 4))
  await page.cdp('Page.reload')
  await ready('B')
  assert.deepEqual(await order(), ['A10', 'B', 'A2', 'Empty'])
})

test('recentStamp: the later of the two, the one there is, and nothing for a card with no chat', async () => {
  const { recentStamp } = await import('../web/shared/card-sorting.js')
  assert.equal(recentStamp(5, 9), 9)
  assert.equal(recentStamp(9, 5), 9)
  assert.equal(recentStamp(undefined, 5), 5)
  assert.equal(recentStamp(9, 0), 9)
  assert.equal(recentStamp(9, undefined), 0)
  assert.equal(recentStamp(undefined, undefined), 0)
})

test('sorting is stable within each section; group actions include pinned but not archived members', async () => {
  const { cardSections } = await import('../web/shared/card-edit.js')
  const cards = Object.freeze([
    { id: 'p', group: 'G', pinned: true }, { id: 'z', group: 'G', archived: true, pinned: true },
    { id: 'a', name: 'A10', group: 'G' }, { id: 'b', name: 'A2', group: 'G', favorite: true },
    { id: 'x' }, { id: 'y' },
  ].map(card => Object.freeze({ name: card.id, ...card })))
  const ids = list => list.map(c => c.id)
  for (const mode of ['name', 'recent', 'size', 'manual']) {
    const result = cardSections(cards, { mode, compareNames: new Intl.Collator('zh-CN', { numeric: true }).compare, timeOf: () => 1, bytesOf: id => id === 'b' ? 2 : 1 })
    assert.deepEqual(ids(result.pinned), ['p'])
    assert.deepEqual(ids(result.archived), ['z'])
    assert.deepEqual(ids(result.loose), ['x','y'])
    assert.deepEqual(ids(result.groups.get('G').cards), ['name','size'].includes(mode) ? ['b','a'] : ['a','b'])
    assert.deepEqual(ids(result.groups.get('G').menuCards).sort(), ['a','b','p'])
  }
  assert.equal(cardSections(cards, {include: card => card.favorite}).count, 1)
  assert.deepEqual(ids(cards), ['p','z','a','b','x','y'])
})

test('only manual sort allows moves; desktop export, keyboard and the touch sheet still work', { skip: !browserPath() }, async t => {
  const { page, order, choose, app } = await setup(t)
  const original = await order()
  const saved = await app.store.getCardOrder()
  await page.click('.card-sort')
  assert.match(await page.evaluate("document.querySelector('.pop-menu .current').textContent"), /手动排序/)
  await page.evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowDown',bubbles:true}))")
  assert.equal(await page.evaluate('document.activeElement.textContent'), '最近访问')
  await page.evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape',bubbles:true}))")
  assert.ok(await page.evaluate("document.activeElement.matches('.card-sort') && !document.querySelector('.pop-menu')"))
  const sorting = "document.querySelector('#card-list').classList.contains('sorting')"
  const drag = () => page.evaluate(`(() => {
    const li = document.querySelector('#card-list li[data-id]')
    const dataTransfer = new DataTransfer()
    li.dispatchEvent(new DragEvent('dragstart',{dataTransfer,bubbles:true,cancelable:true}))
    const moves = ${sorting}
    li.dispatchEvent(new DragEvent('dragend',{dataTransfer,bubbles:true}))
    return [moves,Boolean(dataTransfer.getData('DownloadURL'))]
  })()`)
  const hold = () => page.evaluate(`(() => {
    const target = document.querySelector('#card-list li[data-id] .item-name')
    const touch = new Touch({identifier:1,target,clientX:10,clientY:100})
    target.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[touch]}))
  })()`)
  await choose('按名字')
  assert.deepEqual(await order(), ['A2', 'A10', 'B', 'Empty'])
  assert.deepEqual(await drag(), [false,true])
  await hold()
  await page.evaluate('new Promise(resolve=>setTimeout(resolve,450))')
  assert.equal(await page.evaluate(sorting), false)
  await choose('手动排序')
  assert.deepEqual(await order(), original)
  assert.deepEqual(await drag(), [true,true])
  await page.until('!'+sorting)
  await page.cdp('Emulation.setTouchEmulationEnabled', {enabled:true})
  await page.click('.card-sort')
  await page.clickWhen("[...document.querySelectorAll('.action-sheet button')].find(n=>n.textContent==='按名字')", 5000)
  await page.until("document.querySelector('.card-sort').textContent==='按名字'")
  await choose('手动排序')
  await page.until("document.querySelector('.card-sort').textContent==='手动排序'")
  await hold()
  await page.until(sorting, 4000)
  await page.evaluate("document.querySelector('#card-list').dispatchEvent(new TouchEvent('touchend',{bubbles:true,cancelable:true}))")
  await page.until('!'+sorting)
  assert.deepEqual(await order(), original)
  assert.deepEqual(await app.store.getCardOrder(), saved)
})

test('the groups are dragged into an order whatever the cards go by: with a mouse and with a finger, kept, their cards still by name', { skip: !browserPath() }, async t => {
  const { cards, page, choose, order } = await setup(t)
  for (const [name, group] of [['A10', '甲'], ['A2', '甲'], ['B', '乙']]) {
    await page.evaluate(`fetch('/api/cards/${cards[name].id}/organize', { method: 'PUT', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify({ group: '${group}' }) }).then(res => { if (!res.ok) throw new Error(res.status) })`)
  }
  await page.evaluate('location.reload()')
  const groups = () => page.evaluate("[...document.querySelectorAll('#card-list li.group-head[data-group]')].map(n => n.dataset.group)")
  await page.until("document.querySelectorAll('#card-list li.group-head[data-group]').length === 2")
  await choose('按名字')
  const [first, second] = await groups()
  const names = first === '甲' ? ['A2', 'A10'] : ['B']
  assert.deepEqual((await order()).slice(1, 1 + names.length), names)

  // A mouse: the second group let go above the first.
  await page.evaluate(`(() => {
    const [to, from] = document.querySelectorAll('#card-list li.group-head[data-group]')
    const dataTransfer = new DataTransfer(), at = (node, type, y) => node.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true, clientY: y }))
    const box = from.getBoundingClientRect(), top = to.getBoundingClientRect().top - 4
    at(from, 'dragstart', box.top + 5)
    at(to, 'dragover', top)
    at(to, 'drop', top)
    at(from, 'dragend', top)
  })()`)
  await page.until(`document.querySelector('#card-list li.group-head[data-group]').dataset.group === ${JSON.stringify(second)} && !document.querySelector('#card-list.sorting')`, 5000)
  await page.until(`fetch('/api/cards/group-order').then(res => res.json()).then(({ names }) => names.join() === ${JSON.stringify([second, first].join())})`, 5000)

  // A finger: held, then moved back; the cards stay by name, and a card held does not come along.
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
  const slide = async (selector, dy) => {
    const at = await page.evaluate(`(() => { const box = ${selector}.getBoundingClientRect(); return { x: box.left + 40, y: box.top + box.height / 2 } })()`)
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    await new Promise(resolve => setTimeout(resolve, 600))
    const sorting = await page.evaluate("Boolean(document.querySelector('#card-list.sorting'))")
    for (const part of [.3, .6, 1]) await page.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y + dy * part }] })
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    return sorting
  }
  assert.equal(await slide("document.querySelectorAll('#card-list li.group-head[data-group]')[0]", 260), true)
  await page.until(`document.querySelector('#card-list li.group-head[data-group]').dataset.group === ${JSON.stringify(first)} && !document.querySelector('#card-list.sorting')`, 5000)
  assert.equal(await slide("document.querySelector('#card-list li.nested[data-id]')", 60), false)
  assert.deepEqual((await order()).slice(1, 1 + names.length), names)
})

test('with only the favourites shown, or a search, the groups are dragged still: those not shown keep their places', { skip: !browserPath() }, async t => {
  const { cards, page } = await setup(t)
  const send = (method, url, body) => page.evaluate(`fetch(${JSON.stringify(url)}, { method: '${method}', headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: ${JSON.stringify(JSON.stringify(body))} }).then(res => { if (!res.ok) throw new Error(res.status) })`)
  // 甲 [乙] 丙 丁: 乙 has no favourite.
  for (const [name, group, favorite] of [['A10', '甲', true], ['A2', '乙', false], ['B', '丙', true], ['Empty', '丁', true]]) await send('PUT', `/api/cards/${cards[name].id}/organize`, { group, favorite })
  await send('PUT', '/api/cards/group-order', { names: ['甲', '乙', '丙', '丁'] })
  await page.evaluate("localStorage.setItem('cicatavern.favoritesOnly', '1'); location.reload()")
  const shown = "[...document.querySelectorAll('#card-list li.group-head[data-group]')].map(n => n.dataset.group).join('')"
  const kept = names => page.until(`!document.querySelector('#card-list.sorting') && fetch('/api/cards/group-order').then(res => res.json()).then(order => order.names.join('') === '${names}')`, 8000)
  await page.until(`${shown} === '甲丙丁'`)

  // A finger: 甲 held and moved past 丙.
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
  const at = await page.evaluate(`(() => { const [a, , c] = [...document.querySelectorAll('#card-list li.group-head[data-group]')].map(n => n.getBoundingClientRect()), y = a.top + a.height / 2; return { x: a.left + 40, y, to: y + (c.top - a.top) / 2 + 8 } })()`)
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: at.x, y: at.y }] })
  await page.until("document.querySelector('#card-list.sorting')", 3000)
  for (const part of [.4, .8, 1]) await page.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x, y: at.y + (at.to - at.y) * part }] })
  await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await kept('丙乙甲丁')
  assert.equal(await page.evaluate(shown), '丙甲丁')

  // Found by a search, with a mouse: 甲 above 乙, 丙 and 丁 not shown.
  await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: false })
  await page.click('.fav-filter')
  await page.until(`${shown} === '丙乙甲丁'`)
  await page.evaluate("(() => { const box = document.querySelector('.card-search-row input'); box.value = 'A'; box.dispatchEvent(new Event('input', { bubbles: true })) })()")
  await page.until(`${shown} === '乙甲'`)
  await page.evaluate(`(() => {
    const [to, from] = document.querySelectorAll('#card-list li.group-head[data-group]')
    const dataTransfer = new DataTransfer(), top = to.getBoundingClientRect().top - 4
    const at = (node, type, y) => node.dispatchEvent(new DragEvent(type, { dataTransfer, bubbles: true, cancelable: true, clientY: y }))
    if (!from.draggable) throw new Error('not to be dragged')
    at(from, 'dragstart', from.getBoundingClientRect().top + 5)
    at(to, 'dragover', top)
    at(to, 'drop', top)
    at(from, 'dragend', top)
  })()`)
  await kept('丙甲乙丁')
})

test('sidebar, book actions and long references fit in three languages and both themes', { skip: !browserPath() }, async t => {
  const { page } = await setup(t)
  for (const lang of ['zh', 'zh-Hant', 'en']) {
    if (lang !== 'zh') {
      const ok = await page.evaluate(`fetch('/api/settings',{method:'PUT',headers:{'content-type':'application/json','x-agent-tavern':'1'},body:JSON.stringify({uiLanguage:'${lang}'})}).then(r=>r.ok)`)
      assert.ok(ok)
      await page.cdp('Page.reload')
      await page.until("document.documentElement.dataset.uiLang === '" + lang + "' && !!document.querySelector('.card-sort')", 8000)
    }
    await page.resize(1300, 900)
    const failures = await page.evaluate(`(async () => {
      await document.fonts.ready
      const failures = []
      const box = s => document.querySelector(s).getBoundingClientRect()
      for(const theme of ['light','dark']){
        document.documentElement.dataset.theme = theme
        for(const width of [200,220,253,272,320,480]){
          document.querySelector('.app').style.setProperty('--left-w',width+'px')
          const pane = box('#left')
          const rects = ['.card-heading .row-actions > span','#open-books','#open-gallery','.card-sort'].map(box)
          if(rects.some(r=>r.left<pane.left-1 || r.right>pane.right+1 || !r.width) ||
             rects.some((r,i)=>i && r.top < rects[i-1].bottom - 1 && r.left < rects[i-1].right - 1) ||
             Math.abs(rects[3].right-box('.card-search-row').right)>1 ||
             (document.documentElement.dataset.uiLang !== 'en' && rects.some(r=>Math.abs(r.top-rects[0].top)>8))) failures.push([theme,width,rects.map(r=>[r.x,r.y,r.width])])
        }
      }
      return failures
    })()`)
    assert.deepEqual(failures, [], lang + JSON.stringify(failures))
    for(const width of [1300,375,320]) {
      await page.resize(width, 800)
      const result = await page.evaluate(`(async () => {
        const book = document.querySelector('#book-dialog')
        book.showModal()
        const nav = book.querySelector('.preset-nav')
        const rect = nav.getBoundingClientRect()
        const actions = [...nav.querySelectorAll('.preset-nav-head .btn')]
        const fits = actions.every(el=>el.getBoundingClientRect().right <= rect.right+1 && el.getBoundingClientRect().left>=rect.left-1)
        book.close()
        const d = document.createElement('dialog')
        d.className = 'dialog forge-dialog'
        d.innerHTML = '<div class="forge ce"><header></header><div></div><div class="ce-body" data-pane="assist"><div class="ce-main"></div><aside class="ce-assist"><header></header><div></div><div class="ce-thread"></div><div class="ce-compose"><div class="ce-refs"></div><textarea></textarea></div></aside></div></div>'
        document.body.append(d)
        d.showModal()
        const {referenceChips} = await import('/talk.js')
        const el = (tag, attrs, children=[])=>{
          const node = document.createElement(tag)
          for(const [key,value] of Object.entries(attrs)) {
            if(key==='text') node.textContent = value
            else if(key==='onclick') node.onclick = value
            else if(value) node.setAttribute(key,value)
          }
          node.append(...children)
          return node
        }
        let removed=false
        d.querySelector('.ce-refs').append(...referenceChips(el,[{kind:'chat', name:'long'.repeat(400), chars:38000, rounds:69, total:69}],{open(){},drop(){removed=true}}))
        // It slides up on a phone: measured once it stands.
        await Promise.all(d.getAnimations().map(one=>one.finished))
        const off=d.querySelector('.ce-ref-off')
        const r=off.getBoundingClientRect()
        const visible = document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)===off
        const noOverflow=[...d.querySelectorAll('.ce-assist,.ce-compose,.ce-ref,.ce-refs')].every(e=>e.clientWidth && e.scrollWidth<=e.clientWidth+1)
        off.click()
        d.remove()
        return {fits,visible,removed,noOverflow}
      })()`)
      assert.deepEqual(result, {fits:true,visible:true,removed:true,noOverflow:true}, lang + ' ' + width + JSON.stringify(result))
    }
  }
})

test('size sorting requests only summaries and ignores a late response after a mode change', { skip: !browserPath() }, async t => {
  const { page, cards, choose, order } = await setup(t)
  const data = [ {id: cards.A10.id, own:0}, {id: cards.A2.id, own:null}, {id: cards.B.id, own:4096} ]
  await page.evaluate(`{
    const request = window.fetch
    window.sizeCalls = []
    window.fetch = async (url, options) => {
      if (url.startsWith('/api/storage')) {
        sizeCalls.push(url)
        if (sizeCalls.length === 1) await new Promise(done=>{window.allow=done})
        if (sizeCalls.length === 2) return Response.json({}, {status:503})
        return Response.json({cards:${JSON.stringify(data)}})
      }
      return request(url,options)
    }
  }`)
  await choose('按名字')
  await choose('按大小')
  await page.until('!!window.allow')
  await choose('按名字')
  await page.evaluate('window.allow()')
  assert.deepEqual(await order(), ['A2','A10','B','Empty'])
  await choose('按大小')
  await page.until("document.querySelector('#card-list').textContent.includes('大小读取失败')",5000)
  await page.click('#toast .toast-link')
  await page.until("document.querySelector('#card-list').textContent.includes('大小未知')",5000)
  assert.deepEqual((await order()).slice(0,2), ['B','A10'])
  assert.ok(await page.evaluate("document.querySelectorAll('#card-list li[data-id] .item-sub')[1].textContent.startsWith('0 ·')"))
  assert.deepEqual(await page.evaluate('sizeCalls'),Array(3).fill('/api/storage/card-sizes'))
})

test('late sizes keep keyboard focus and scroll; changing the mode during a hold cannot reorder', {skip: !browserPath()}, async t => {
  const { page, cards, app, choose, order } = await setup(t)
  const original = await order()
  const saved = await app.store.getCardOrder()
  await page.evaluate(`{
    const request = window.fetch
    window.fetch = async (url, options) => {
      if (url.endsWith('/card-sizes')) await new Promise(done=>{window.allow=done})
      return request(url,options)
    }
    const target=document.querySelector('#card-list li[data-id] .item-name')
    const touch=new Touch({identifier:1,target,clientX:10,clientY:100})
    target.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[touch]}))
  }`)
  await choose('按大小')
  await page.until('!!window.allow')
  const id = cards.A10.id
  const scroll = await page.evaluate(`(() => {
    const list = document.querySelector('#card-list')
    list.style.maxHeight = '78px'
    list.querySelector('li[data-id="${id}"] .item-more').focus()
    list.scrollTop = 44
    window.allow()
    return list.scrollTop
  })()`)
  await page.until("document.querySelector('#card-list').textContent.includes('KB')", 6000)
  assert.deepEqual(await page.evaluate("[document.activeElement.closest('li')?.dataset.id,document.querySelector('#card-list').scrollTop]"), [id, scroll])
  assert.deepEqual(await order(), ['A10','A2','B','Empty'])
  await choose('手动排序')
  assert.deepEqual(await order(), original)
  assert.deepEqual(await app.store.getCardOrder(), saved)
})
