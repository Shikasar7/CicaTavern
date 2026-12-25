import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, rm, readdir } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as sleep } from 'node:timers/promises'
import { receive, transferFiles, transferOptions, transferPlan } from '../web/shared/asset-transfer.js'
import { createAssetCache } from '../server/asset-cache.mjs'

const MB=1024**2
const hash=data=>createHash('sha256').update(data).digest('hex')
const origin='https://primary.example'
const mirror='https://mirror.example'
const manifestUrl=origin+'/manifest.json'
const card={id:'inn',assetPack:{manifestUrl}}
const png=n=>Buffer.from([137,80,78,71,13,10,26,10,n])
const file=(data,name)=>({name,format:'png',size:data.length,sha256:hash(data),url:origin+'/'+hash(data)+'.png'})
async function root(t){
  const dir=await mkdtemp(path.join(tmpdir(),'ct-transfer-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  return dir
}
test('bundle selection keeps incremental files, requires approved sites and falls back on damage',async t=>{
  const dir=await root(t)
  const media=[png(1),png(2)]
  const files=media.map((b,i)=>file(b,'pic'+i))
  const blob=Buffer.concat(media)
  const unit={url:origin+'/'+hash(blob)+'.bin',sha256:hash(blob),members:files.map(f=>f.sha256)}
  const doc={version:'1',files,transfer:{version:1,mirrors:[mirror],bundles:[unit]}}
  const options=transferOptions(doc,manifestUrl).transfer
  assert.equal(transferPlan(files,options).length,1)
  assert.deepEqual(transferPlan(files.slice(1),options),files.slice(1))
  for(const host of ['http://example.org','https://other.org/a','https://localhost','https://127.0.0.1','https://u:p@example.org']) {
    assert.throws(()=>transferOptions({transfer:{...options,mirrors:[host]}},manifestUrl))
  }
  assert.throws(()=>transferOptions({transfer:{...options,bundles:[unit,unit]}},manifestUrl))
  const hits=[]
  const seen=[]
  const cache=createAssetCache(dir,async (f,session)=>{
    if(!f.format) {
      seen.push(cache.progress(card.id).phase)
      session.step?.({phase:'reading',received:7})
      seen.push(cache.progress(card.id).received)
      return Buffer.from(JSON.stringify(doc))
    }
    hits.push(f.url)
    if(f.format==='bin')return Buffer.alloc(blob.length)
    return media.find(b=>hash(b)===f.sha256)
  })
  const check=await cache.status(card,manifestUrl)
  assert.deepEqual(check.hosts,['primary.example','mirror.example'])
  // The page can say what a check is doing, and how many downloads it really comes to.
  assert.deepEqual(seen,['connecting',7])
  assert.deepEqual(cache.progress(card.id),{})
  assert.deepEqual([check.count,check.missing,check.requests],[2,2,1])
  doc.transfer.mirrors=[]
  await assert.rejects(cache.update(card,check.revision),{status:409})
  assert.equal(hits.length,0)
  doc.transfer.mirrors=[mirror]
  await cache.update(card,check.revision)
  assert.equal(hits.length,4)
  assert.equal((await cache.status(card,manifestUrl)).missing,0)
  assert.equal((await cache.index(card)).length,2)
})
test('disk checkpoints survive a new cache instance and are removed after successful range recovery',async t=>{
  const dir=await root(t)
  const data=Buffer.concat([png(1),Buffer.alloc(2*MB)])
  const f=file(data,'large'),cut=600000
  const ctrl=new AbortController()
  const get=async(file,opts)=>{
    if(!file.format)return Buffer.from(JSON.stringify({version:'1',files:[f]}))
    if(!opts.prefix) {
      async function* body(){yield data.subarray(0,cut);ctrl.abort();throw ctrl.signal.reason}
      return receive(file,{status:200,body:body()},opts)
    }
    assert.equal(opts.prefix.length,cut)
    return Buffer.from(await receive(file,{status:206,range:'bytes '+cut+'-'+(data.length-1)+'/'+data.length,body:[data.subarray(cut)]},opts))
  }
  const first=createAssetCache(dir,get)
  const status=await first.status(card,manifestUrl)
  await assert.rejects(first.update(card,status.revision,false,{signal:ctrl.signal}),{name:'AbortError'})
  assert.deepEqual(await first.index(card),[])
  const second=createAssetCache(dir,get)
  await second.update(card,status.revision)
  assert.equal((await second.status(card,manifestUrl)).missing,0)
  assert.ok(!(await readdir(path.join(dir,'asset-cache',card.id))).some(s=>s.endsWith('.partial')))
})
test('response length, range and full-body fallback do not mix objects',async()=>{
  const opts={prefix:png(1).subarray(0,2),advance(){}}
  const data=png(2),f=file(data,'image')
  assert.deepEqual(Buffer.from(await receive(f,{status:200,body:[data]},opts)),data)
  await assert.rejects(receive(f,{status:206,range:'bytes 3-8/9',body:[]},opts),{code:'ASSET_RANGE',reset:true})
  await assert.rejects(receive(f,{status:200,body:[data,data]},opts),{code:'ASSET_SIZE'})
  await assert.rejects(receive(f,{status:200,body:[]},opts),{code:'ASSET_SHORT'})
  await assert.rejects(receive(f,{status:416,body:[]},opts),{code:'ASSET_HTTP',httpStatus:416,reset:true})
})
test('adaptive window grows under load, bounds large files and fails over without sending query strings',async()=>{
  const files=Array.from({length:48},(_,i)=>file(png(i),String(i)))
  files[0].size=10*MB
  let live=0,peak=0,other=0,received=0
  const fetchFile=async f=>{
    live++;peak=Math.max(live,peak)
    await sleep(2)
    live--
    if(f.url.startsWith(mirror))other++
    if(f.url===files[1].url)throw Error('offline')
    return {length:f.size}
  }
  const opts={verify:()=>true,store:()=>{},fetchFile,progress:n=>received=n}
  await transferFiles(files,{mirrors:[mirror]},opts)
  assert.ok(peak>4 && peak<=10)
  assert.ok(other)
  assert.equal(received,files.reduce((n,f)=>n+f.size,0))
  const urls=[]
  await assert.rejects(transferFiles([{...files[1],url:files[1].url+'?local=1'}],{mirrors:[mirror]},
    {...opts,fetchFile:f=>{urls.push(f.url);throw Error('no')}}))
  assert.ok(urls.every(u=>u.startsWith(origin)))
})
