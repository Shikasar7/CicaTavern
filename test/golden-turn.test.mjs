import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { normalizeCard } from '../server/cards.mjs'
import { activePath, createChat } from '../server/chats.mjs'
import { createEngine } from '../server/engine.mjs'
import { createRulebooks } from '../server/game.mjs'
import { normalizeProvider } from '../server/providers.mjs'
import { createSimbooks, simInn, simTurn } from '../server/sim.mjs'
import { createStore } from '../server/store.mjs'
import crypto from 'node:crypto'
import { syncBuiltinESMExports } from 'node:module'
import { readFileSync } from 'node:fs'
import { withPresetScripts } from '../server/preset-scripts.mjs'

import { initTemplates } from '../server/template.mjs'
await initTemplates()

import { cleanSimBook } from '../web/shared/sim/archetypes.js'
import { startSimState, applySimOps } from '../web/shared/sim/engine.js'

const roster = [{ name: '苏绾' }, { name: '江离' }]
const venue = { level:'on', archetype:'estate', cast:roster, recruits:[{name:'阿福',star:2}], recruit:{token:'江湖帖',start:10}, bindings:{money:'主角.银两'} }
const rules = { level:'full', start:{things:[{name:'盘缠袋',count:2}]}, companions:{苏绾:{attributes:{},skills:{}},阿福:{attributes:{},skills:{}}} }
const observer = name => ({type:'script', id:name, name, enabled:true, info:'', button:{enabled:true,buttons:[]},content:
  ['tavern_events.MESSAGE_SENT','tavern_events.GENERATION_STARTED','tavern_events.GENERATION_AFTER_COMMANDS',
   'Mvu.events.VARIABLE_UPDATE_STARTED','Mvu.events.COMMAND_PARSED','Mvu.events.VARIABLE_UPDATE_ENDED',
   'Mvu.events.BEFORE_MESSAGE_UPDATE','tavern_events.MESSAGE_RECEIVED','tavern_events.GENERATION_ENDED'].map(k=>
    "eventOn("+k+",(...args)=>{const v=getVariables({type:'chat'});(v.trace??=[]).push(['"+name+"',"+k+",args]);replaceVariables(v,{type:'chat'})})"
  ).join('\n') })

// Fixed IDs at their origin, not a regexp replacing references with one placeholder.
async function scenario(t, kind, game, sim) {
  const zone = process.env.TZ
  process.env.TZ = 'Asia/Tokyo' // createChat formats the title in local time
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone })
  let serial = 0
  t.mock.method(crypto, 'randomUUID', () => (++serial).toString(16).padStart(16,'0')+'0000000000000000')
  syncBuiltinESMExports()
  t.after(()=>{ t.mock.restoreAll(); syncBuiltinESMExports() })
  t.mock.timers.enable({apis:['Date'],now:1700000000000})
  const scripted = kind === 'scripts'
  const requests = [], replies = [], events = [], writes = []
  const root = await mkdtemp(path.join(tmpdir(), 'tavern-sim-'))
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))
  const store = createStore(root)
  await store.init()


  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    requests.push(JSON.parse(body))
    const reply = replies.shift() ?? { text: '平常的一轮。' }
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: reply.text }, finish_reason: reply.end ?? 'stop' }] })}\n\n`)
    res.end('data: [DONE]\n\n')
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  const provider = normalizeProvider({ name: 'Fake', api: 'openai-completions', baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: 'sk-test', models: [{ id: 'm1' }] })
  await store.saveProviders([provider])
  await store.saveSettings({ model: `${provider.id}/m1`, subscription: 'off' })
  const card = normalizeCard({ spec: 'chara_card_v2', data: { ...(scripted ? { extensions: { tavern_helper: { scripts: [observer('card')] } } } : {}), name: '临川楼记', description: '苏绾是楼里的琴师。', first_mes: '雨打芭蕉。' } })
  card.media = { ...card.media, roster }
  await store.saveCard(card)
  const simbooks = createSimbooks(store)
  const rulebooks = createRulebooks(store)
  if (sim) await simbooks.change(card.id, sim)
  if (game) await rulebooks.change(card.id, game)
  const engine = createEngine(store, { proxy: null }, null, { simbooks, rulebooks })
  const chat = await createChat(store, card.id)

  if (scripted) {
    await engine.cardScripts.remember(card.id,{extensions:{tavern_helper:{scripts:[observer('card')]}}})
    const preset = {id:'fixed', name:'fixed', prompts:[]}
    withPresetScripts(preset,[observer('preset')])
    await store.savePreset(preset)
    await store.savePresetScripts(preset.id,[observer('preset')])
    chat.presetId = preset.id
  }
  chat.nodes.root.state = {主角:{银两:300}}
  await store.saveChat(chat)
  for (const key of ['saveChat','saveCard','saveSettings','saveGlobalScripts','savePreset','saveBook']) {
    if (!store[key]) continue
    const run = store[key].bind(store)
    t.mock.method(store,key,(...args)=>{writes.push(key);return run(...args)})
  }
  const run = async extra => {
    const tip = activePath(await store.getChat(chat.id)).at(-1)
    const result = await engine.runTurn(chat.id,{parentId:tip.id,input:'坐下',...extra},event=>events.push(structuredClone(event)))
    return (await store.getChat(chat.id)).nodes[result.nodeId]
  }
  const preview = await engine.previewTurn(chat.id,{parentId:'root',input:'坐下'})
  replies.push({text:'风来。<UpdateVariable>_.set("主角.银两", 287);</UpdateVariable>'})
  const first = await run({})
  if (kind === 'both') {
    const join = name=>({op:'party',act:'join',name})
    const joined = await run({game:{ops:[join('阿福'),join('苏绾')]}})
    const bag = await run({sim:{ops:[{op:'from_bag',name:'盘缠袋',count:1}]}})
    assert.ok(joined.game && bag.sim)
    const day = await run({sim:{ops:[{op:'dismiss',who:'苏绾'},{op:'open_day'}]}})
    await rulebooks.change(card.id,{difficulty:'hard'})
    await run({userNodeId:day.parent})
  }
  if (kind === 'plain') {
    await run({continueId:first.id})
    replies.push({text:'开门，',end:'length'},{text:'下雨。'})
    await run({})
  }
  if (kind === 'rules') {
    replies.push({text:'她伸手。\n【检定|灵巧|DC12】\n越界。'})
    await run({})
  }
  const saved = await store.getChat(chat.id)
  const result = JSON.parse(JSON.stringify({preview,requests,events,writes,saved}))
  const url = new URL('./golden/'+kind+'.json',import.meta.url)
  assert.deepEqual(result,JSON.parse(readFileSync(url,'utf8')))
}

for (const [kind,game,sim] of [['plain'],['rules',{level:'light'}],['venue',null,venue],['both',rules,venue],['disabled',{level:'off'},{level:'off'}],['scripts']]) {
  test('3.2 turn: '+kind,t=>scenario(t,kind,game,sim))
}

test('a seat offered before battle leads to one hire and a reversible bag move', () => {
  const chat = {id:'inn'}
  const parent = {id:'root',role:'assistant',state:{}}
  const simBook = cleanSimBook({...venue,catalog:[{id:'rice',name:'米',kind:'crop',bag:true}]})
  const seat = simInn(chat,parent,{simBook,gameBook:rules}).housed('狼')
  assert.equal(seat,'狼')
  const plan = simTurn(chat,parent,'收留',null,{simBook,gameBook:rules,battle:{over:'won',tame:{ok:true,name:'狼',housed:seat}}})
  assert.ok(plan.after.staff[seat])
  const game = {away:{},folk:{},things:{米:2}}
  const before = startSimState(simBook,null,{seedBase:chat.id})
  const moved = applySimOps(before,simBook,[{op:'from_bag',name:'米',count:1},{op:'to_bag',itemId:'rice',count:1}],{game,seedBase:chat.id})
  assert.deepEqual(moved.gameOps.map(op=>[op.op,op.name,op.count]),[['lose','米',1],['gain','米',1]])
})
