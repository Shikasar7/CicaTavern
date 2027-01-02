import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createApp } from '../server/http.mjs'
import { activePath } from '../server/chats.mjs'
import { browserPath, openPage } from './browser-page.mjs'

const script = `
CicaTavern.sendPipeline.register({
  id:'reader',timeoutMs:10000,
  async prepare({messages,input,signal,turnId,reportProgress}) {
    reportProgress({current:1,total:3})
    const choices = await CicaTavern.model.list()
    if (!choices.find(m=>m.id==='helper' && m.ready)) throw Error('model')
    if (!(await CicaTavern.model.quota()).queueSupported) throw Error('queue')
    const reply = await CicaTavern.model.generate({model:'helper',maxTokens:1000,context:'none',queue:true,
      prompt:JSON.stringify({messages,input,turnId}),signal})
    if (!reply.cut) return {context:reply.text}
  }
})
parent.postMessage({ readyReader:true }, '*')
`

test('real script bridge: transient reference, hidden history, two clicks, cancel + skip abort provider, cut', {skip:!browserPath()},async t=>{
  const root = await mkdtemp(path.join(tmpdir(),'pipeline-'))
  const asked = [], closed = []
  let interrupted = false
  const model = createServer(async (req,res)=>{
    let body = ''
    for await (const part of req) body += part
    const { model, messages } = JSON.parse(body)
    const text = JSON.stringify(messages)
    asked.push({model,text})
    if (model === 'writer' && text.includes('first-input') && !interrupted) {
      interrupted = true
      res.writeHead(200,{'content-type':'text/event-stream'})
      res.end('data: [DONE]\n\n')
      return
    }
    if (model === 'reader' && text.includes('slow')) {
      res.on('close',()=>closed.push(model))
      return
    }
    const result = model === 'reader' ? 'REFERENCE_ONLY_321' : '模拟回复\n<choices>\nA. 去公园\nB. 走回家\nC. 去车站\nD. 去学校\n</choices>'
    const reason = model === 'reader' && text.includes('truncate') ? 'length':'stop'
    res.writeHead(200,{'content-type':'text/event-stream'})
    res.end('data: '+JSON.stringify({choices:[{delta:{content:result},finish_reason:reason}]})+'\n\ndata: [DONE]\n\n')
  })
  await new Promise(resolve=>model.listen(0,'127.0.0.1',resolve))
  const app = createApp({dataRoot:root,proxy:'off',edition:'release'})
  const server = await app.listen({port:0})
  const base = 'http://127.0.0.1:'+server.address().port
  let page
  t.after(async()=>{
    await page?.close()
    app.network?.stop()
    for (const s of [server,model]) {
      s.closeAllConnections?.()
      await new Promise(resolve=>s.close(resolve))
    }
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:100})
  })
  const send = async (url,body,method='POST')=>{
    const res = await fetch(base+url,{method,headers:{'content-type':'application/json','x-agent-tavern':'1'},body:JSON.stringify(body)})
    const value = await res.json()
    assert.ok(res.ok,value.error)
    return value
  }
  const upload = (url,source)=>send(url,{filename:'x.json',data:Buffer.from(JSON.stringify(source)).toString('base64')})
  const provider = await send('/api/providers',{name:'local',api:'openai-completions',baseURL:'http://127.0.0.1:'+model.address().port+'/v1',apiKey:'fixture',models:['writer','reader']})
  await app.store.saveSettings({model:provider.id+'/writer',subscription:'off',privacyNotice:1,media:{helperModel:provider.id+'/reader'}})
  const card = await upload('/api/cards/import',{spec:'chara_card_v2',data:{name:'合成茶馆',first_mes:'打个招呼。',extensions:{}}})
  const {id} = await send('/api/chats',{cardId:card.id})
  const chat = await app.store.getChat(id)
  const first = activePath(chat)[0]
  first.sel = 'u'
  chat.nodes.u = {id:'u',role:'user',parent:first.id,sel:'a',text:'hidden-user',prompt:'hidden-user'}
  chat.nodes.a = {id:'a',role:'assistant',parent:'u',text:'hidden-reply',display:'hidden-reply',hidden:true,sel:null}
  await app.store.saveChat(chat)
  const plugin = await upload('/api/plugins/import',{format:'cicatavern-plugin',version:1,name:'读者',scripts:[{name:'reader',content:script}]})
  await send('/api/plugins/'+plugin.id,{on:true},'PUT')
  const retry = await upload('/api/plugins/import',{format:'cicatavern-plugin',version:1,name:'补救',scripts:[{name:'retry',
    content:"CicaTavern.transport.register({onInterrupted(ctx){return ctx.meta.attempt ? null : {action:'retry'}}})"}]})
  await send('/api/plugins/'+retry.id,{on:true},'PUT')
  await send('/api/plugins/'+retry.id+'/transport',{decision:'allow'},'PUT')
  page = await openPage(base+'/?mute')
  await page.evaluate("window.confirm=()=>true;window.readerReady=false;addEventListener('message',e=>{if(e.data?.readyReader) readerReady=true});true")
  await page.clickWhen("document.querySelector('#card-list li[data-id="+JSON.stringify(card.id)+"]')")
  await page.until('readerReady',8000)
  const submit = async value=>page.evaluate(`{
    const input=document.querySelector('#input');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('input',{bubbles:true}));
    const form=document.querySelector('#composer');form.requestSubmit();form.requestSubmit();true
  }`)
  const waitFor = async check=>{
    const end=Date.now()+8000
    while (!check() && Date.now()<end) await new Promise(resolve=>setTimeout(resolve,30))
    assert.ok(check(),JSON.stringify(asked.map(x=>x.model))+' '+await page.evaluate("document.querySelector('#toast')?.textContent"))
  }
  const idle = ()=>page.until("document.querySelector('#stop').hidden && !document.querySelector('.send-preparation') && !document.querySelector('#send').disabled",8000)
  // Hold the first reply's sidebar refresh until the next double-click has
  // reached the model. A sendable composer must not still own the old lock.
  await page.evaluate(`{
    const request = window.fetch
    const pending = new Promise(resolve => {
      window.releaseList = () => { window.fetch = request; resolve() }
    })
    window.fetch = async (url, options) => {
      const response = await request(url, options)
      if (String(url).startsWith('/api/chats?cardId=')) {
        window.listPending = true
        await pending
      }
      return response
    }
  }`)
  await submit('first-input')
  await waitFor(()=>asked.length>=3)
  await idle()
  assert.deepEqual(asked.map(x=>x.model),['reader','writer','writer'])
  const [firstAttempt] = asked.splice(1,1)
  assert.equal(firstAttempt.text.split('REFERENCE_ONLY_321').length,2)
  assert.equal(asked[0].text.split('first-input').length,2)
  assert.match(asked[0].text,/打个招呼/)
  assert.doesNotMatch(asked[0].text,/hidden-/)
  assert.equal(asked[1].text.split('REFERENCE_ONLY_321').length,2)
  assert.doesNotMatch(JSON.stringify(await app.store.getChat(id)),/REFERENCE_ONLY_321/)
  await page.until('window.listPending', 8000)
  await submit('truncate')
  await waitFor(()=>asked.length>=4)
  await page.evaluate('window.releaseList()')
  await idle()
  assert.deepEqual(asked.slice(2).map(x=>x.model), ['reader','writer'])
  assert.match(asked[3].text, /truncate/)
  assert.doesNotMatch(asked[2].text+asked[3].text,/REFERENCE_ONLY_321/)
  await submit('slow cancel')
  await waitFor(()=>asked.length>=5)
  await page.until("document.querySelector('.send-preparation')?.textContent.includes('1 / 3')",3000)
  await page.click('.send-preparation button:last-child')
  await waitFor(()=>closed.length===1)
  await idle()
  assert.equal(await page.evaluate("document.querySelector('#input').value"),'slow cancel')
  assert.equal(asked.length,5)
  await submit('slow skip')
  await waitFor(()=>asked.length>=6)
  await page.click('.send-preparation button')
  await waitFor(()=>closed.length===2 && asked.length>=7)
  await idle()
  assert.deepEqual(asked.slice(4).map(x=>x.model),['reader','reader','writer'])
  assert.doesNotMatch(asked[6].text,/REFERENCE_ONLY_321|slow cancel/)
  await submit('slow edit')
  await waitFor(()=>asked.length>=8)
  await page.evaluate("document.querySelector('#input').value='replacement';document.querySelector('#input').dispatchEvent(new Event('input'));true")
  await waitFor(()=>closed.length===3)
  await idle()
  assert.equal(await page.evaluate("document.querySelector('#input').value"),'replacement')
  assert.equal(asked.length,8)
  const saved = await app.store.getChat(id)
  assert.doesNotMatch(JSON.stringify(saved),/REFERENCE_ONLY_321|slow cancel|slow edit|replacement/)
  // Supply a synthetic earlier archive, then exercise the actual export route.
  // The latest user turn must be present as a positive control.
  saved.nodes.a.compaction={summary:'早期存档'}
  await app.store.saveChat(saved)
  const archive = await (await fetch(base+'/api/chats/'+id+'/archive')).json()
  assert.equal(archive.summary,'早期存档')
  assert.ok(archive.recent.some(entry=>entry.text==='first-input'))
  assert.doesNotMatch(JSON.stringify(archive),/REFERENCE_ONLY_321|slow cancel|slow edit|replacement/)
})

const source = name => readFile(new URL('../web/' + name + '.js', import.meta.url), 'utf8').then(text => text.replaceAll('\r\n', '\n'))

test('changing pictures or direct files during either preparation keeps the edited draft', async () => {
  const app = await source('app')
  const submit = app.slice(app.indexOf('async function submitDraft('), app.indexOf('  // Sent: who wrote it'))
  const run = new Function('ui', 'input', 'chatPictures', 'extensionsUi', 'preparations', `
    let nextSendBy
    const navigation = {}, $ = () => input, draftWritersNow = () => [], simRunning = () => false
    const CONTINUE_COMMAND = /^never$/, playerCommand = simRunning, slashCommands = { forget() {} }
    let heldCommand
    const DIRECT_CARD = 'direct', canDirect = () => true, tipId = () => 'root', choiceWords = text => text
    const historyForSend = () => [], fightOfChoice = simRunning, t = String.raw, toast = text => text
    ${submit}
      return 'sent'
    }
    return submitDraft(false)
  `)
  for (const legacy of [false, true]) {
    for (const change of ['add', 'remove', 'replace', 'attach', 'drop', 'none']) {
      const input = { value: 'draft' }
      const ui = { chat: { id:'c', path:[], cardId:'direct', model:'local/m' }, cardId:'direct', models:[], directFiles:['a'] }
      let pictures = ['a']
      const edit = () => {
        if (change === 'add') pictures = ['a', 'b']
        if (change === 'remove') pictures = undefined
        if (change === 'replace') pictures = ['b']
        if (change === 'attach') ui.directFiles.push('b')
        if (change === 'drop') ui.directFiles = []
      }
      const result = await run(ui, input, { making: () => false, draft: () => pictures },
        { asksBeforeSend: legacy, beforeSend: async text => { edit(); return text } },
        { has: () => !legacy, run: async () => { edit(); return [] } })
      assert.equal(result, change === 'none' ? 'sent' : '已取消发送，请核对草稿', change)
      assert.equal(input.value, 'draft')
      assert.deepEqual(pictures ?? [], ({ add:['a','b'], remove:[], replace:['b'] })[change] ?? ['a'], change)
      assert.deepEqual(ui.directFiles, ({ attach:['a','b'], drop:[] })[change] ?? ['a'], change)
    }
  }
})

test('a quick reply and a staged /trigger leave the locked box alone; after release the command sends', async () => {
  const bar = await source('quick-replies-bar')
  const app = await source('app')
  const quick = bar.slice(bar.indexOf('  const ASKS_HIDEOLD'), bar.indexOf('  return { renderQuickReplies'))
  const trigger = app.match(/case 'trigger':[^]*?return ''/)[0]
  const ui = { chat: { id:'c' } }, submitting = new Map([['c', true]])
  const writes = []
  const { quickReply, fire } = new Function('ui', 'submitting', 'writes', `
    const guard = fn => fn, t = String.raw, toast = text => text, draftWriters = new Set()
    const setDraft = text => writes.push(text), putDraft = setDraft, context = {}, frameSend = () => writes.push('sent')
    ${quick}
    return { quickReply, async fire(staged) { switch ('trigger') { ${trigger} } } }
  `)(ui, submitting, writes)
  assert.equal(await quickReply({ text:'quick', fill:true }), '正在生成，稍后再试')
  await assert.rejects(fire('frame'), /正在生成，稍后再试/)
  assert.deepEqual(writes, [])
  submitting.delete('c')
  await fire('typed')
  assert.deepEqual(writes, ['typed', 'sent'])
})

test('an unanswered message blocks /continue but its deleted parent still accepts an edit', async () => {
  const app = await source('app')
  const ui = { chat: { cardId:'c', path:[{ id:'u', role:'user', parent:'deleted' }, { id:'v', role:'user', parent:'later' }] }, cardId:'c' }
  const latest = app.match(/function continueLatest\(\) \{[^]*?\n}/)[0]
  const parent = app.match(/const parentOnPath = .*/)[0]
  const generate = app.match(/async function generate\(endpoint[^]*?\n}/)[0]
  const { continueLatest, send } = new Function('ui', `
    const navigation = {}, toast = text => text, t = String.raw
    const askTransport = () => { throw Error('reached transport') }
    ${latest}
    ${parent}
    ${generate}
    return { continueLatest, send: generate }
  `)(ui)
  assert.equal(continueLatest(), '没有可以继续生成的回复')
  await assert.rejects(send('turn', { parentId:'deleted' }), /reached transport/)
  assert.equal(await send('turn', { parentId:'another-branch' }), false)
  assert.equal(await send('continue', { nodeId:'deleted' }), false)
})
