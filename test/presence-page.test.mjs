// A document kept for Back/Forward can otherwise hold an EventSource
// indefinitely. Using up the origin's connections leaves even a small chat stuck.
import test from 'node:test'
import assert from 'node:assert/strict'
import { openPage, browserPath } from './browser-page.mjs'
import { instance, card, chat, nodes } from './sync-helpers.mjs'

test('navigation releases old presence streams and resume catches up without another writer', { skip:!browserPath(), timeout:60000 }, async t => {
  const a = await instance(t)
  await a.app.store.saveSettings({privacyNotice:1})
  await a.put('cards/c1/card.json',card('c1','Guest',{hasAvatar:false}))
  const story = chat('h1','c1',nodes('hello','original'))
  await a.put('chats/h1.json',story)
  const page = await openPage('about:blank')
  t.after(() => page.close())
  await page.cdp('Page.addScriptToEvaluateOnNewDocument',{source:`{
    const Native = EventSource
    window.streams = []
    window.EventSource = class extends Native {
      constructor(url,...options) {
        super(url,...options)
        if (url === '/api/presence') streams.push(this)
      }
    }
  }`})
  for (let i=0; i<8; i++) {
    const url=a.base+'/?mute&visit='+i
    await page.cdp('Page.navigate',{url})
    await page.until('location.href==='+JSON.stringify(url)+' && streams.length===1 && streams[0].readyState===1 && document.querySelector("#chat-title").textContent==="chat h1" && !!document.querySelector("#input:enabled")',10000)
    if (i!==7) {
      await page.cdp('Page.navigate',{url:'about:blank'})
      await page.until("location.href==='about:blank'")
    }
  }
  // Drive the cached lifecycle as well on browsers that skipped real bfcache.
  await page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
  assert.equal(await page.evaluate('streams[0].readyState'),2)
  await a.app.store.saveChat({...story,title:'while away'})
  await page.evaluate("for(let i=0;i<2;i++)dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))")
  await page.until("streams[1]?.readyState===1 && document.querySelector('#chat-title').textContent==='while away'")
  assert.deepEqual(await page.evaluate('streams.map(stream=>stream.readyState)'),[2,1])
  await a.app.store.saveChat({...story,title:'after resume'})
  await page.until("document.querySelector('#chat-title').textContent==='after resume'")
})
