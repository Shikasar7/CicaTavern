import test from 'node:test'
import assert from 'node:assert/strict'
import { createSendPipeline, historyForSend } from '../web/send-pipeline.js'
import { scanPlugin, pluginNeedsApp } from '../server/plugins.mjs'

const data = { chatId:'a', input:'hello', messages:Object.freeze([]) }
const owner = key => ({ key, name:key, alive:()=>true })
function setup() {
  const log = [], seen = []
  let skip, cancel
  const pipeline = createSendPipeline({
    consent: one => one.key !== 'deny',
    progress(one,name,pass,stop) { skip = pass; cancel = stop; return { end:()=>seen.push(one.key), update(){} } },
    report: (one,name,reason) => log.push(reason),
  })
  return { ...pipeline, log, seen, cancelNow:()=>cancel(), skip:()=>skip() }
}

test('scanner requires the new plugin capability and app; history stops at parent, omits hidden pairs and is immutable', () => {
  const plugin = { pages:{}, scripts:[{ name:'x', content:"CicaTavern?.sendPipeline?.register({id:'x',prepare(){}})" }] }
  assert.ok(scanPlugin(plugin).uses.includes('prepare'))
  assert.equal(pluginNeedsApp(plugin).app,'4.1.0')
  const path = Array.from({ length:20 }, (_,i)=>({ id:i+1, role:i%2?'assistant':'user', text:String(i+1), prompt:'private' }))
  path[15].hidden = true
  const messages = historyForSend({ path },18)
  assert.deepEqual(messages.map(m=>m.text),['5','6','7','8','9','10','11','12','13','14','17','18'])
  assert.deepEqual(Object.keys(messages[0]),['role','text'])
  assert.throws(()=>{ messages[0].text = 'changed' })
  assert.throws(()=>messages.push({}))
  assert.equal(historyForSend({ path },42),null)
})

test('one invocation per owner, stable priority, isolation, timeouts, failures, denial, and fresh turn ids', async () => {
  const p = setup()
  const ids = []
  for (const [key,priority] of [['a',1],['b',-1],['c',-1]]) p.register(owner(key), {
    id:'same',priority,prepare:({turnId})=>{ ids.push(turnId); return { context:key } },
  })
  p.register(owner('deny'),{ id:'same', prepare:()=>assert.fail() })
  p.register(owner('timeout'),{ id:'same', timeoutMs:10, prepare:()=>new Promise(()=>{}) })
  p.register(owner('fail'),{ id:'same', prepare:()=>{ throw Error('secret') } })
  p.register(owner('cut'),{ id:'same', prepare:()=>({context:'unsafe',cut:true}) })
  for (let i=0;i<2;i++) assert.deepEqual(await p.run(data,()=>true),['b','c','a'])
  assert.equal(new Set(ids).size,2)
  assert.deepEqual(p.log.slice(0,4),['denied','timeout','failed','invalid'])
})

test('history windows, reauthorization and numeric progress are per invocation, with no late update', async () => {
  const limits = [], lengths = [], numbers = []
  const p = createSendPipeline({
    consent: (_,limit)=>{ limits.push(limit);return true },
    progress: ()=>({end(){},update:(n,total)=>numbers.push([n,total])}),
    report: ()=>assert.fail(),
  })
  const who = owner('one')
  const send = () => p.run({...data,messages:Array.from({length:50},(_,i)=>({text:String(i)}))},()=>true)
  let late
  const add = (id,historyLimit)=>p.register(who,{id,historyLimit,prepare({messages,reportProgress}) {
    lengths.push(messages.length)
    if (messages.length) assert.equal(messages.at(-1).text,'49')
    reportProgress(1,2)
    reportProgress({current:2,total:2})
    reportProgress('<b>1</b>',2)
    reportProgress(5,2)
    late=reportProgress
  }})
  const off = add('a')
  add('b',0)
  await send()
  off()
  late(0,3)
  add('a',50)
  await send()
  late(0,3)
  assert.deepEqual(limits,[12,0,50])
  assert.deepEqual(lengths,[12,0,0,50])
  assert.deepEqual(numbers,Array.from({length:4},()=>[[1,2],[2,2]]).flat())
  for (const n of [-1,51,1.5]) assert.throws(()=>add('wrong',n))
})

test('unregister, skip, cancel and invalidation stop only the right invocation and discard late completions', async () => {
  for (const action of ['off','skip','cancelNow','change']) {
    const p = setup()
    let signal, key, late, valid = true
    const off = p.register(owner('x'),{ id:'one',prepare:(args,k)=> {
      signal = args.signal; key = k
      return new Promise(resolve=>{late=resolve})
    } })
    const done = p.run(data,()=>valid)
    assert.equal(p.signal(key,'x'),signal)
    assert.throws(()=>p.signal(key,'y'))
    if (action === 'off') off()
    else if (action === 'change') valid = false
    else p[action]()
    assert.deepEqual(await done,['cancelNow','change'].includes(action)?null:[])
    assert.ok(signal.aborted)
    late({ context:'late' })
    assert.throws(()=>p.signal(key,'x'))
    off()
    assert.ok(!p.has())
  }
})

test('cancel and skip stay distinct on WebViews without AbortSignal.reason', async () => {
  const p = setup()
  p.register(owner('old'), { id:'old', prepare({ signal }) {
    Object.defineProperty(signal, 'reason', { value:undefined })
    return new Promise(() => {})
  } })
  const cancelled = p.run(data, () => true)
  p.cancelNow()
  p.skip() // A second stop must not overwrite the first reason.
  assert.equal(await cancelled, null)
  const skipped = p.run(data, () => true)
  p.skip()
  assert.deepEqual(await skipped, [])
  assert.deepEqual(p.log, ['skip'])
})

test('when two replies were deleted, an edit reads only up to its missing parent', () => {
  const path = [{ id:'a', role:'user', text:'first' }, { id:'b', role:'user', text:'second', parent:'gone' }]
  const chat = { path, replyTip:'last' }
  assert.deepEqual(historyForSend(chat, 'gone'), [{ role:'user', text:'first' }])
  assert.equal(historyForSend(chat, 'last').length, 2)
  assert.equal(historyForSend(chat, 'elsewhere'), null)
})
