import test from 'node:test'
import assert from 'node:assert/strict'
import { instance, card, chat, nodes } from './sync-helpers.mjs'
import { createDisplayQueue } from '../web/display-queue.js'
import { openPage, browserPath } from './browser-page.mjs'

const limits = { count: 3, total: 12, each: 8 }

test('display queue keeps order, respects limits, isolates owners and supports older servers', async () => {
  const starts = [], busy = new Set()
  const request = async (id, body) => {
    starts.push([id,body])
    assert.ok(!busy.has(id))
    busy.add(id)
    await new Promise(resolve => setImmediate(resolve))
    busy.delete(id)
    if (body.batch) return { results:body.batch.map(({text}) => ({ texts:[id+text] })) }
    return {texts:[id+body.texts[0]]}
  }
  const ask = createDisplayQueue(request, () => limits)
  const inputs = ['one','two','three','four','five','01234567','six']
  const pending = inputs.map(text=>ask('a','n',text))
  const other = ask('b','n','other')
  assert.deepEqual((await Promise.all(pending)).map(r=>r.texts[0]),inputs.map(t=>'a'+t))
  assert.equal((await other).texts[0],'bother')
  assert.deepEqual(starts.filter(([id])=>id==='a').map(([,body])=>body.batch?.length??1),[3,2,2])
  const legacy = createDisplayQueue(request, () => undefined)
  await legacy('c','x','legacy')
  assert.deepEqual(starts.at(-1),['c',{nodeId:'x',texts:['legacy']}])
})

test('incomplete or failed batch does not hang an export or shift results to another floor', async () => {
  for (const broken of [async()=>({results:[{texts:['unassigned']}]}),async()=>{throw Error('offline')}]){
    const send = createDisplayQueue(broken,()=>limits)
    const settled = await Promise.allSettled([send('a','x','hi'),send('a','y','ok')])
    assert.deepEqual(settled.map(r=>r.status),['rejected','rejected'])
  }
})

async function setup(t) {
  const a = await instance(t)
  await a.app.store.saveSettings({privacyNotice:1})
  await a.put('cards/c1/card.json',card('c1','Lin',{hasAvatar:false}))
  const tree = nodes('hello','first','hello2','second')
  tree.root.state = { coins:0 }
  tree.n1.state = { coins:1 }
  tree.n3.state = { coins:2 }
  tree.branch = { ...tree.n3, id:'branch', state:{coins:3}, text:'branch',createdAt:'2026-01-01' }
  for (const node of Object.values(tree)) node.display = node.text
  await a.put('chats/h1.json',chat('h1','c1',tree))
  return a
}

test('batch reads once; independent template sessions preserve branch, position, error and variable semantics', async t => {
  const a = await setup(t)
  const post = body => a.ok('/api/chats/h1/display-render',{method:'POST',body})
  const report = '<%= getvar("coins") %>|<%= message_id %>|<%= swipe_id %>|<%= is_last %>'
  const batch = [
    {nodeId:'n1',text:'<% setvar("stat_data.coins", 99) %><%= getvar("coins") %>'},
    {nodeId:'n1',text:report},
    {nodeId:'missing',text:report},
    {nodeId:'n3',text:'<% throw Error("within one floor") %>kept'},
    {nodeId:'n3',text:report},
    {nodeId:'branch',text:report},
    {nodeId:'n2',text:report},
  ]
  const before = await a.read('chats/h1.json')
  const expected=[]
  for(const {nodeId,text} of batch)expected.push(nodeId==='missing'?null:await post({nodeId,texts:[text]}))
  const reads=t.mock.method(a.app.store,'getChat')
  const got = await post({batch})
  assert.equal(reads.mock.callCount(),1)
  assert.deepEqual(got.results,expected)
  assert.equal(got.results[0].texts[0],'99')
  assert.equal(got.results[1].texts[0],'1|2|0|false')
  assert.equal(got.results[3].texts[0],'kept')
  assert.equal(got.results[4].texts[0],'2|4|1|true')
  assert.equal(got.results[5].texts[0],'3|4|0|false')
  assert.deepEqual(await a.read('chats/h1.json'),before)
  // A pre-existing single-floor client can intentionally carry a write through its list.
  const together=await post({nodeId:'n1',texts:[batch[0].text,'<%= getvar("coins") %>']})
  assert.deepEqual(together.texts,['99','99'])
})

test('invalid display batches are rejected before opening a chat', async t => {
  const a = await setup(t)
  const limits=(await a.ok('/api/status')).displayBatch
  const reads=t.mock.method(a.app.store,'getChat')
  for(const batch of [null, [], [null], [{nodeId:'x',text:null}],
    Array(limits.count+1).fill({nodeId:'n1',text:'hi'}),
    [{nodeId:'n1',text:'a'.repeat(limits.each+1)}],
    Array(5).fill({nodeId:'n1',text:'a'.repeat(limits.each)})]){
    assert.equal((await a.call('/api/chats/h1/display-render',{method:'POST',body:{batch}})).status,400)
  }
  assert.equal(reads.mock.callCount(),0)
})

test('one browser drawing resolves several independent floors in one request', {skip:!browserPath()}, async t => {
  const a = await setup(t)
  const story=await a.read('chats/h1.json')
  for (const id of ['n1','n3']) {
    const node=story.nodes[id]
    node.text=node.display='money=<%= getvar("coins") %>'
  }
  await a.put('chats/h1.json',story)
  const page=await openPage(a.base+'/?mute',{network:true})
  t.after(()=>page.close())
  for(const [id, score] of [['n1',1],['n3',2]])await page.until(`document.querySelector('#transcript .msg[data-id=${id}] .msg-body')?.textContent.includes('money=${score}')`,10000)
  assert.equal(page.requests.filter(r=>r.url.endsWith('/display-render')).length,1)
  assert.equal(page.requests.filter(r=>r.url.endsWith('/macro-policy')).length,0)
})
