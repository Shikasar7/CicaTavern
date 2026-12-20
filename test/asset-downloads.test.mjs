import {test} from 'node:test'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
import {assetDownloads} from '../server/asset-downloads.mjs'
import {taskLine,taskShare} from './workshop-downloads-words.mjs'

const card = id => ({id, name:'Test '+id, assetPack:{manifestUrl:'https://assets.example/m.json'}})
async function waitFor(fn) {
  for(let n=0;n<100;n++) {
    if(fn()) return
    await sleep(5)
  }
  assert.fail('task timeout')
}
test('asset jobs share the download list, pause at the byte count, queue, and recheck access on resume',async()=>{
  const installed=[], starts=[], checks=[]
  let release
  const jobs=assetDownloads({
    authorize:async id=>{checks.push(id);return card(id)},
    installed:id=>installed.push(id),
    cache:{async update(c,revision,video,{signal,onProgress}){
      assert.equal(revision,'r1')
      assert.equal(video,true)
      const second=starts.includes(c.id)
      starts.push(c.id)
      onProgress({phase:'downloading',received:second?10:40,total:second?60:100,done:2,count:4})
      await new Promise((resolve,reject)=>{
        release=resolve
        signal.addEventListener('abort',()=>reject(signal.reason),{once:true})
      })
    }},
  })
  const a=jobs.start(card('a'),'r1',true).ticket
  const b=jobs.start(card('b'),'r1',true).ticket
  const first=()=>jobs.tasks()[0]
  await waitFor(()=>first().state==='downloading')
  assert.equal(jobs.busy(),true)
  assert.equal(jobs.tasks()[1].state,'waiting')
  assert.equal(taskShare(first()),40)
  assert.match(taskLine(first(),{size:String,rate:5}),/5\/s/)
  assert.doesNotMatch(JSON.stringify(jobs.tasks()),/https|manifestUrl|r1/)
  assert.throws(()=>jobs.start(card('a'),'r1',true),{status:409})
  jobs.control(b,'pause')
  jobs.control(a,'pause')
  await waitFor(()=>!jobs.busy())
  jobs.clear()
  assert.deepEqual(jobs.tasks().map(j=>j.state),['paused','paused'])
  jobs.control(a,'resume')
  await waitFor(()=>first().state==='downloading')
  assert.equal(taskShare(first()),50)
  release()
  await waitFor(()=>!jobs.busy())
  assert.deepEqual(installed,['a'])
  assert.deepEqual(checks,['a','a'])
  jobs.clear()
  assert.equal(jobs.tasks()[0].ticket,b)
  jobs.forget('b')
  assert.deepEqual(jobs.tasks(),[])
})

test('a queued job never fetches from a changed host; failed jobs can be retried',async()=>{
  let changed=true, requests=0
  const jobs=assetDownloads({
    authorize:async id=>changed?{...card(id),assetPack:{manifestUrl:'https://other.example/'}}:card(id),
    installed(){},
    cache:{async update(){requests++}},
  })
  const {ticket}=jobs.start(card('c'),'saved',false)
  await waitFor(()=>!jobs.busy())
  assert.equal(jobs.tasks()[0].state,'failed')
  assert.equal(requests,0)
  changed=false
  jobs.control(ticket,'resume')
  await waitFor(()=>!jobs.busy())
  assert.equal(requests,1)
  assert.equal(jobs.tasks()[0].state,'done')
})
