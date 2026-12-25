// A retained message bar used to hold an entire old chat.path from *each*
// reply. Exercise it with the actual JSON/SSE reader, renderer and a local model.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { instance, card, chat, nodes, PNG } from './sync-helpers.mjs'
import { openPage, browserPath } from './browser-page.mjs'
import { normalizeProvider } from '../server/providers.mjs'

test('reused floor actions follow the visible chat without pinning superseded paths', { skip: !browserPath(), timeout: 90000 }, async t => {
  let turns = 0
  const model = createServer((req, res) => {
    req.resume()
    const content = '城门钟响' + ++turns
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }))
  })
  await new Promise(resolve => model.listen(0, '127.0.0.1', resolve))
  t.after(() => { model.closeAllConnections(); model.close() })
  const a = await instance(t)
  const fake = normalizeProvider({ name:'Fake', api:'openai-completions',
    baseURL:'http://127.0.0.1:' + model.address().port + '/v1', apiKey:'test-only', models:[{ id:'m1' }] })
  await a.app.store.saveProviders([fake])
  await a.app.store.saveSettings({ privacyNotice:1, model:fake.id+'/m1', subscription:'off', autoFillChoices:false, autoFillUpdate:false })
  await a.put('cards/c1/card.json', card('c1','Lin',{ hasAvatar:false }))
  const tree = nodes('one', 'first', 'two', 'second', 'three', 'third')
  Object.assign(tree.root,{ role:'assistant', text:'opening' })
  for (const node of Object.values(tree)) if (node.role === 'assistant') {
    node.display = node.text
    node.state = { coins: 45, large: '数据'.repeat(1000) }
  }
  const image = '0123456789abcdef.png'
  tree.n3.media = { images:[{file:image, prompt:'lamp', backend:'test', at:'2026-01-01'}] }
  await a.put('media/h1/'+image,PNG)
  await a.put('chats/h1.json',chat('h1','c1',tree))
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument',{ source:`{
    const parse = JSON.parse
    window.generations = []
    JSON.parse = function(...args) {
      const value = parse.apply(this,args)
      if (value?.type === 'done' && value.chat) {
        const view = value.sharedStates === 2 ? value.chat.value : value.chat
        generations.push(new WeakRef(view.path))
      }
      return value
    }
  }` })
  await page.cdp('Page.navigate',{url:a.base + '/?mute'})
  const floor = '#transcript .msg[data-id="n3"]'
  await page.until(`!!document.querySelector('${floor} .msg-more') && !!document.querySelector('#input:enabled')`)
  for (let i = 1; i <= 6; i++) {
    await page.evaluate(`document.querySelector('#input').value='继续${i}'; document.querySelector('#composer').requestSubmit()`)
    await page.until(`generations.length === ${i} && document.querySelector('#transcript').textContent.includes('城门钟响${i}') && !!document.querySelector('#input:enabled')`)
    // Startup can invalidate every article as it installs the app version.
    // Compare the same middle floor across subsequent committed turns.
    if (i === 1) await page.evaluate(`window.oldArticle = document.querySelector('${floor}'); true`)
  }
  assert.equal(turns,6)
  assert.ok(await page.evaluate(`oldArticle === document.querySelector('${floor}')`), 'same article, not a redraw')
  await page.cdp('HeapProfiler.collectGarbage')
  await page.cdp('HeapProfiler.collectGarbage')
  const live = await page.evaluate('generations.map((ref,i) => ref.deref() ? i : -1).filter(i => i >= 0)')
  assert.ok(live.includes(5) && live.length <= 2, 'surviving generations: ' + live.join(','))
  await page.click(floor+' .act[aria-label="从这里分支"]')
  assert.ok(await page.evaluate("document.querySelector('#branch-note:not([hidden])').textContent.includes('second')"))
  await page.click('#branch-note button')
  await page.click(floor+' .reply-image .reply-act[aria-haspopup="menu"]')
  await page.until("document.querySelector('.pop-menu')?.textContent.includes('改提示词')")
  await page.evaluate("document.querySelector('#chat-title').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))")
  const choose = async label => {
    await page.click(floor+' .msg-more')
    await page.clickWhen(`[...document.querySelectorAll('.pop-menu button')].find(b => b.textContent.includes('${label}'))`)
  }
  await choose('隐藏这之前')
  await page.until("!!document.querySelector('.hide-floors[open] .hf-number')")
  // The second round begins at index 3. Six more turns were added since this button was drawn.
  assert.equal(await page.evaluate("document.querySelector('.hide-floors[open] .hf-number').value"), '16')
  await page.evaluate("document.querySelector('.hide-floors[open]').close()")
  await choose('这一轮的状态')
  await page.until("!!document.querySelector('.floor-state[open]')")
  assert.ok(await page.evaluate("document.querySelector('.floor-state h2').textContent.includes('第 2 轮')"))
  await page.evaluate("document.querySelector('.floor-state[open]').close()")
  await page.click(floor+' .act.edit')
  assert.equal(await page.evaluate(`document.querySelector('${floor} .edit-text').value`),'second')
})

test('a previously drawn variable macro changes even when the two JSON texts have the same short hash', { skip:!browserPath() }, async t => {
  const a = await instance(t)
  await a.app.store.saveSettings({privacyNotice:1})
  await a.put('cards/c1/card.json',card('c1','Lin',{hasAvatar:false}))
  const tree = nodes('one','value: {{getvar::stat_data.sample}}','two','end')
  for (const node of Object.values(tree)) node.display = node.text
  tree.n1.state = {sample:'Aa'}
  const story = chat('h1','c1',tree)
  await a.put('chats/h1.json',story)
  const page = await openPage(a.base+'/?mute')
  t.after(() => page.close())
  const shown = "document.querySelector('#transcript .msg[data-id=n1] .msg-body')?.textContent"
  await page.until(shown + "?.includes('Aa')")
  // Establish a stable drawing after startup. Both names give the same
  // polynomial hash used by the old length/hash signature.
  const change = async (title, sample) => {
    tree.n1.state = { sample }
    await a.app.store.saveChat({...story,title})
    await page.until("document.querySelector('#chat-title').textContent==="+JSON.stringify(title),10000)
  }
  await change('same','Aa')
  assert.match(await page.evaluate(shown),/Aa/)
  await change('new','BB')
  assert.match(await page.evaluate(shown),/BB/)
})

test('display templates do not reuse a colliding state or re-evaluate for an unchanged one', { skip:!browserPath() }, async t => {
  const a = await instance(t)
  await a.app.store.saveSettings({privacyNotice:1})
  await a.put('cards/c1/card.json',card('c1','Lin',{hasAvatar:false}))
  const tree = nodes('first','word: <%= getvar("sample") %>','next','end')
  for (const node of Object.values(tree)) node.display = node.text
  tree.n1.state = {sample:'Aa'}
  const story = chat('h1','c1',tree)
  await a.put('chats/h1.json',story)
  const page = await openPage(a.base+'/?mute',{network:true})
  t.after(() => page.close())
  const shown = "document.querySelector('#transcript .msg[data-id=n1] .msg-body')?.textContent"
  const renders = () => page.requests.filter(r=>r.url.endsWith('/display-render')).length
  await page.until(shown + "?.includes('Aa')",10000)
  const prior = renders()
  await a.app.store.saveChat({...story,title:'unchanged'})
  await page.until("document.querySelector('#chat-title').textContent==='unchanged'")
  assert.equal(renders(),prior)
  tree.n1.state = {sample:'BB'}
  await a.app.store.saveChat({...story,title:'updated'})
  await page.until("document.querySelector('#chat-title').textContent==='updated'")
  await page.until(shown + "?.includes('BB')",4000)
  assert.equal(renders(),prior+1)
})

test('returning to a cached article recovers a late template result without mixing chats', { skip:!browserPath() }, async t => {
  const a = await instance(t)
  await a.app.store.saveSettings({privacyNotice:1})
  await a.put('cards/c1/card.json',card('c1','Lin',{hasAvatar:false}))
  for (const id of ['h1','h2']) {
    const tree = nodes('first','word: <%= getvar("sample") %>','next','end')
    for (const node of Object.values(tree)) node.display = node.text
    tree.n1.state = {sample:id}
    await a.put('chats/'+id+'.json',chat(id,'c1',tree,{updatedAt:'2026-12-0'+(id==='h1'?'1':'2')}))
  }
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument',{ source:`{
    const request = window.fetch
    window.fetch = async (path,opts) => {
      const response = await request(path,opts)
      if (path === '/api/chats/h1/display-render' && !window.releaseFirst) {
        await new Promise(ok => { window.releaseFirst=ok })
        const data = await response.json()
        window.delivered = true
        return Response.json(data)
      }
      return response
    }
  }` })
  await page.cdp('Page.navigate',{url:a.base+'/?mute'})
  const switchTo = async id => {
    await page.clickWhen(`[...document.querySelectorAll('#chat-list .item-title')].find(title => title.textContent==='chat ${id}')`)
    await page.until(`document.querySelector('#chat-title').textContent==='chat ${id}'`)
  }
  const shown = "document.querySelector('#transcript .msg[data-id=n1] .msg-body')?.textContent"
  await page.until(shown + "?.includes('h2')")
  await switchTo('h1')
  await page.until("!!window.releaseFirst")
  await switchTo('h2')
  await page.until(shown + "?.includes('h2')")
  await page.evaluate('window.releaseFirst()')
  await page.until('window.delivered===true')
  assert.match(await page.evaluate(shown),/h2/)
  await switchTo('h1')
  await page.until(shown + "?.includes('h1')",5000)
})
