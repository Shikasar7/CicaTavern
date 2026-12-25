import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { instance } from './sync-helpers.mjs'
import { openPage, browserPath } from './browser-page.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { normalizeCard } from '../server/cards.mjs'
import { createChat, activePath } from '../server/chats.mjs'

for (const [mode, fail] of [['sentence',false],['whole',false],['fade',true]]) {
  test('written is visual only: '+mode+(fail?' followed by save failure':''), { skip:!browserPath(), timeout:45000 }, async t => {
    let calls = 0
    const model = createServer((req,res) => {
      req.resume()
      calls++
      res.writeHead(200,{'content-type':'text/event-stream'})
      res.end('data: '+JSON.stringify({choices:[{delta:{ content:'在等保存的最后几个字' },finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n')
    })
    await new Promise(ok => model.listen(0,'127.0.0.1',ok))
    t.after(() => {model.closeAllConnections();model.close()})
    const {app,base} = await instance(t)
    const provider = normalizeProvider({name:'Fake',api:'openai-completions',baseURL:'http://127.0.0.1:'+model.address().port+'/v1',apiKey:'test-only',models:[{id:'m1'}]})
    await app.store.saveProviders([provider])
    await app.store.saveSettings({privacyNotice:1,model:provider.id+'/m1',subscription:'off',autoFillUpdate:false,autoFillChoices:false})
    const card = normalizeCard({name:'test',first_mes:'welcome'})
    await app.store.saveCard(card)
    const chat = await createChat(app.store,card.id)
    const page = await openPage(base+'/?mute')
    t.after(() => page.close())
    await page.until("!!document.querySelector('#input:enabled') && document.querySelector('#transcript').textContent.includes('welcome')")
    let release
    const gate = new Promise(ok => { release=ok })
    const save = app.store.saveChat.bind(app.store)
    app.store.saveChat = async (...args) => {
      await gate
      if (fail) throw Object.assign(Error('test: no space'),{code:'ENOSPC'})
      return save(...args)
    }
    try {
      await page.evaluate(`{
        localStorage.setItem('reading',JSON.stringify({reveal:'${mode}'}))
        const parse = JSON.parse
        window.heard = []
        JSON.parse = (...args) => {
          const e = parse(...args)
          if(['written','done','error'].includes(e?.type)) heard.push(e.type)
          return e
        }
        document.querySelector('#input').value='hello'
        document.querySelector('#composer').requestSubmit()
      }`)
      await page.until("heard.includes('written')")
      const preview = "document.querySelector('.streaming .msg-body')?.textContent.includes('最后几个字')"
      if (mode === 'whole') {
        await page.until("!!document.querySelector('.streaming .rv-wait')")
        assert.equal(await page.evaluate(preview),false)
      } else await page.until(preview)
      assert.deepEqual(await page.evaluate('[heard,document.querySelector("#input").disabled,document.querySelector("#send").disabled]'),[['written'],true,true])
      assert.equal(activePath(await app.store.getChat(chat.id)).length,1)
    } finally { release() }
    await page.until("heard.length >= 2 && !document.querySelector('.msg.streaming') && !!document.querySelector('#input:enabled')")
    assert.deepEqual(await page.evaluate('heard'),['written',fail?'error':'done'])
    assert.equal(activePath(await app.store.getChat(chat.id)).length,fail?1:3)
    assert.equal(await page.evaluate("document.querySelector('#transcript').textContent.includes('最后几个字')"),!fail)
    assert.equal(calls,1)
  })
}

// Drive only the reveal's clock, not a real network race. In the app the
// confirmed view renders its own markup; it never adopts a streaming node.
test('an accepted, legible fade can finish on identical saved prose without changing the story', { skip: !browserPath(), timeout: 45000 }, async t => {
  const { base } = await instance(t)
  const page = await openPage(base+'/?mute')
  t.after(() => page.close())
  await page.media([{ name: 'prefers-reduced-motion', value: 'no-preference' }])
  const result = await page.evaluate(`(async()=>{
    const {createReveal} = await import('/stream-reveal.js')
    const live = document.createElement('div')
    const body = document.createElement('div')
    live.className = body.className = 'msg-body'
    document.body.append(live,body)
    const old = [window.requestAnimationFrame,window.cancelAnimationFrame]
    let frame, now = 100, resumed = false
    const tick = () => { const next = frame; frame = null; now += 16; next?.(now) }
    let carry
    try {
      Object.defineProperty(performance,'now',{value:()=>now,configurable:true})
      window.requestAnimationFrame = f => { frame=f; return 1 }
      window.cancelAnimationFrame = () => { frame=null }
      const reveal = createReveal({target:()=>live,html:s=>'<p>'+s+'</p>',source:s=>s,mode:'fade',following:()=>false,scroller:document.body})
      reveal.begin('')
      tick()
      reveal.push('一盏灯。')
      reveal.written()
      for (let n=0; n<30 && live.textContent!=='一盏灯。'; n++) tick()
      const at = now
      const pending = reveal.finish({carryFade:true}).then(value=>{resumed=true;return value})
      for(let n=0; n<6; n++)tick()
      await Promise.resolve()
      if(resumed)throw new Error('last characters not yet clear')
      for(let n=0; n<18 && frame; n++)tick()
      carry=await pending
      if(typeof carry !== 'function')return {carried:false}
      body.innerHTML='<div class="story"><p>另一盏灯。</p></div>'
      carry(body)
      const unchanged=body.innerHTML==='<div class="story"><p>另一盏灯。</p></div>'
      const canonical='<div class="story"><p>一盏灯。</p></div>'
      body.innerHTML=canonical
      carry(body)
      const marks=[...body.querySelectorAll('.rv')]
      const answer={carried:marks.length>0,at:now-at,unchanged,own:marks.every(span=>!live.contains(span)),text:body.textContent,
        delay:Math.max(...marks.map(span=>parseFloat(span.style.animationDelay)))}
      window.qaSavedFade=body
      window.qaSavedMarkup=canonical
      return answer
    } finally {
      [window.requestAnimationFrame,window.cancelAnimationFrame]=old
      delete performance.now
      live.remove()
    }
  })()`)
  assert.equal(result.carried, true)
  assert.equal(result.unchanged, true)
  assert.equal(result.own, true)
  assert.equal(result.text, '一盏灯。')
  assert.ok(result.at >= 100 && result.at < 250)
  assert.ok(result.delay < 0, 'the animation continues from its earlier start, not from transparent')
  await page.until('qaSavedFade.innerHTML === qaSavedMarkup')
})
