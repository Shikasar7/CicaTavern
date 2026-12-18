import test from 'node:test'
import { openPage, browserPath } from './browser-page.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { instance } from './sync-helpers.mjs'
import { PROTO } from '../server/sync/channel.mjs'

const pair = (b, port, code = '123456') => b.call('/api/sync/pair', { method: 'POST', body: { host: '127.0.0.1', port, code } })

test('sync failure metadata is additive to the original API error and status', async t => {
  const b = await instance(t)
  const a = await instance(t)
  await a.ok('/api/sync/device', {method:'PUT',body:{name:'A',serve:true}})
  const port = a.app.sync.serverPort()
  for (const [result,status,stage,reason] of [
    [await pair(b,port,'x'),400,'input','code'],
    [await pair(b,0),400,'input','address'],
    [await pair(b,port),409,'hello','closed'],
    [await pair(a,port),400,'hello','self'],
  ]) {
    assert.equal(result.status,status)
    assert.ok(result.body.error)
    assert.deepEqual(result.body.syncFailure,{stage,reason,retryable:false})
    assert.ok(!JSON.stringify(result.body).includes('123456'))
  }
})

test('distinguish HTTP, non-JSON, other app, version, closed window and busy pairing without remote text', async t => {
  const b = await instance(t)
  const hello = {app:'cicatavern-sync', proto:PROTO, deviceId:'device-fake-01', pairing:true}
  let reply, start, starts = 0
  const server = createServer((req, res) => {
    req.resume()
    const first = req.url === '/sync/v1/hello'
    if (!first) starts++
    const [status, body] = first ? reply : start
    res.writeHead(status, { connection: 'close' })
    res.end(typeof body === 'string' ? body : JSON.stringify(body))
  })
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  const port = server.address().port
  t.after(()=>{server.closeAllConnections();server.close()})
  for (const [response, next, stage, reason] of [
    [[404,'private-remote'],null,'hello','http'],
    [[200,'<html>private-remote</html>'],null,'hello','invalid-response'],
    [[200,null],null,'hello','invalid-response'],
    [[200,{app:'other'}],null,'hello','wrong-service'],
    [[200,{...hello,proto:PROTO+1}],null,'hello','version'],
    [[200,{...hello,pairing:false}],null,'hello','closed'],
    [[200,hello],[403,{error:'not pairing'}],'start','closed'],
    [[200,hello],[409,{error:'busy'}],'start','busy'],
    [[200,hello],[500,'private-remote'],'start','http'],
    [[200,hello],[200,null],'start','invalid-response'],
  ]) {
    reply=response
    start=next
    const { body } = await pair(b, port)
    assert.equal(body.syncFailure.stage, stage)
    assert.equal(body.syncFailure.reason, reason)
    assert.doesNotMatch(JSON.stringify(body),/123456|private-remote|device-fake|127\.0\.0\.1/)
  }
  assert.equal(starts,4)
  await new Promise(ok=>{server.close(ok);server.closeAllConnections()})
  assert.equal((await pair(b,port)).body.syncFailure.reason, 'refused')
})

test('no response times out; retry is a user action, not an automatic second request', {timeout:20000}, async t => {
  const b = await instance(t)
  let calls=0
  const server=createServer(()=>{calls++})
  await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
  t.after(()=>{server.closeAllConnections();server.close()})
  const {body}=await pair(b,server.address().port)
  assert.deepEqual(body.syncFailure,{stage:'hello',reason:'timeout',retryable:true})
  assert.equal(calls,1)
})

test('sync UI: hand entry after empty discovery, redacted diagnostics, old errors and first sync', {skip: !browserPath()}, async t => {
  const b = await instance(t)
  await b.app.store.saveSettings({privacyNotice:1})
  const page = await openPage('http://127.0.0.1:' + b.app.bound().port + '/?mute', {width:375,height:800})
  t.after(() => page.close())
  await page.evaluate(`{
    const real = window.fetch
    window.attempts = 0
    Object.defineProperty(navigator, 'clipboard', {value:{writeText:async text=>{window.copied=text}}})
    window.fetch = async (url,opts)=>{
      if(url==='/api/sync/find') return Response.json([])
      if(url==='/api/sync/pair'){
        attempts++
        if(attempts===1)return Response.json({error:'old-message'},{status:409})
        if(attempts===2)return Response.json({error:'new-message',syncFailure:{stage:'hello',reason:'timeout',extra:'never-copy-me'}},{status:502})
        return Response.json({name:'not-for-copy',id:'private-peer'})
      }
      if(url==='/api/sync/peers/private-peer/now')return Response.json({errors:[{message:'never-copy-me'}]})
      return real(url,opts)
    }
  }`)
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=more] button')].find(b=>b.textContent.trim().startsWith('多端同步'))",5000)
  const click = text => page.clickWhen("[...document.querySelectorAll('dialog.sync button')].find(b=>b.textContent.startsWith('"+text+"'))",5000)
  await click('添加设备')
  await click('在局域网里找')
  const issue = "document.querySelector('.sync-issue')?.textContent"
  await page.until(issue+".includes('no-results')",5000)
  await page.evaluate("document.querySelector('.sync-address').value='192.168.0.123:8798';document.querySelector('.sync-pin').value='123456'")
  await page.click('.sync-pair-row button')
  await page.until(issue+".includes('old-message')",5000)
  await page.click('.sync-pair-row button')
  await page.until(issue+".includes('timeout')",5000)
  await page.click('.sync-issue summary')
  await click('复制同步诊断')
  const copied=await page.until('window.copied',5000)
  assert.match(copied,/hello · timeout/)
  assert.doesNotMatch(copied,/new-message|never-copy|192\.168|8798|123456|private-peer/)
  // The panel is a block of its own that stays inside a phone-width window, its long line wrapping.
  await page.resize(320,700)
  const fit=await page.evaluate(`(()=>{
    const box=document.querySelector('.sync-issue'), style=getComputedStyle(box)
    const inside=box.getBoundingClientRect(), dialog=document.querySelector('dialog.sync').getBoundingClientRect()
    return [parseFloat(style.paddingLeft)>0, style.borderRadius!=='0px', style.overflowWrap, box.scrollWidth<=box.clientWidth, inside.left>=dialog.left && inside.right<=dialog.right && inside.right<=innerWidth]
  })()`)
  assert.deepEqual(fit,[true,true,'anywhere',true,true])
  await page.resize(1200,900)
  await page.click('.sync-pair-row button')
  await page.until(issue+".includes('首次同步没有完成')",5000)
  assert.equal(await page.evaluate('attempts'),3)
  assert.doesNotMatch(await page.evaluate(issue),/never-copy|private-peer|not-for-copy/)
})

test('returning from discovery ignores late results and the next attempt still pairs', {skip: !browserPath()}, async t => {
  const a = await instance(t)
  const b = await instance(t)
  await a.ok('/api/sync/device', { method:'PUT', body:{serve:true,name:'PC'} })
  const { code } = await a.ok('/api/sync/pairing', { method:'POST' })
  await b.app.store.saveSettings({privacyNotice:1})
  const page = await openPage('http://127.0.0.1:' + b.app.bound().port + '/?mute')
  t.after(() => page.close())
  await page.evaluate(`{
    const real = window.fetch
    window.fetch = async (url,opts)=>{
      if(url==='/api/sync/find') {
        await new Promise(ok=>{window.releaseFind=ok})
        return Response.json([])
      }
      return real(url,opts)
    }
  }`)
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=more] button')].find(b=>b.textContent.trim().startsWith('多端同步'))",5000)
  const click = text => page.clickWhen("[...document.querySelectorAll('dialog.sync button')].find(b=>b.textContent.startsWith('"+text+"'))",5000)
  await click('添加设备')
  await click('在局域网里找')
  await page.until('!!window.releaseFind')
  await click('返回')
  await click('添加设备')
  await page.until("!!document.querySelector('.sync-address')")
  await page.evaluate("window.releaseFind()")
  await page.evaluate("document.querySelector('.sync-address').value='127.0.0.1:" + a.app.sync.serverPort() + "';document.querySelector('.sync-pin').value=" + JSON.stringify(code))
  assert.equal(await page.evaluate("!!document.querySelector('.sync-issue')"),false)
  await page.click('.sync-pair-row button')
  await page.until("document.querySelector('dialog.sync').textContent.includes('立即同步')",10000)
  assert.equal((await b.ok('/api/sync')).peers.length,1)
})

test('a pairing typed in by hand that fails leaves the search button as it was: 再找一次 only after a search', {skip: !browserPath()}, async t => {
  const b = await instance(t)
  await b.app.store.saveSettings({privacyNotice:1})
  const page = await openPage('http://127.0.0.1:' + b.app.bound().port + '/?mute')
  t.after(() => page.close())
  await page.evaluate(`{
    const real = window.fetch
    window.fetch = async (url,opts)=>{
      if(url==='/api/sync/find') return Response.json([])
      if(url==='/api/sync/pair') return Response.json({error:'refused',syncFailure:{stage:'hello',reason:'closed'}},{status:409})
      return real(url,opts)
    }
  }`)
  await page.click('#open-settings')
  await page.clickWhen("[...document.querySelectorAll('[data-panel=more] button')].find(b=>b.textContent.trim().startsWith('多端同步'))",5000)
  const click = text => page.clickWhen("[...document.querySelectorAll('dialog.sync button')].find(b=>b.textContent.startsWith('"+text+"'))",5000)
  await click('添加设备')
  await page.until("!!document.querySelector('.sync-address')",5000)
  await page.evaluate("document.querySelector('.sync-address').value='192.168.0.123:8798';document.querySelector('.sync-pin').value='123456'")
  const searchText = "document.querySelector('dialog.sync .backup-actions button').textContent"
  const issue = "document.querySelector('.sync-issue')?.textContent"
  await page.click('.sync-pair-row button')
  await page.until(issue+".includes('refused')",5000)
  await page.until("!document.querySelector('.sync-pair-row button').disabled",5000)
  assert.equal(await page.evaluate(searchText), '在局域网里找')
  await click('在局域网里找')
  await page.until(searchText+"==='再找一次'",5000)
  await page.click('.sync-pair-row button')
  await page.until("!document.querySelector('.sync-pair-row button').disabled",5000)
  assert.equal(await page.evaluate(searchText), '再找一次')
})
