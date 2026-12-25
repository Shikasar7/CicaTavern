import test from 'node:test'
import assert from 'node:assert/strict'
import { createViewOrder } from '../web/navigation.js'

const view = (ms,id='a') => ({id,path:[],updatedAt:new Date(ms).toISOString()})
test('views: same-operation reads, unrelated writes, equal timestamps, navigation', () => {
  const {begin,tag,decide}=createViewOrder()
  const read=()=>begin('/api/chats/a','GET')
  const write=op=>begin('/api/chats/a/'+op,'PUT')
  assert.equal(decide(view(0),null,true),'apply')
  const slow=read(), fast=read(), state=write('state'), edit=write('messages/1')
  assert.equal(decide(tag(fast,view(1)),view(0)),'apply')
  assert.equal(decide(tag(slow,view(0)),view(1)),'ignore')
  assert.equal(decide(tag(edit,view(2)),view(1)),'apply')
  assert.equal(decide(tag(state,view(3)),view(2)),'apply')
  const earlier=write('state'), later=write('script-event')
  assert.equal(decide(tag(later,view(4)),view(3)),'apply')
  assert.equal(decide(tag(earlier,view(4)),view(4)),'refresh')
  const older=begin('/api/chats/a','GET',view(4))
  assert.equal(decide(tag(older,view(4)),view(5)),'ignore')
  const old=read(), turn=write('turn')
  assert.equal(decide(view(1,'b'),view(4),true),'apply')
  assert.equal(decide(tag(turn,view(5)),view(1,'b')),'ignore')
  assert.equal(decide(view(6),view(1,'b'),true),'apply')
  assert.equal(decide(tag(old,view(4)),view(6)),'ignore')
})

test('a third confirmation while reading back an equal timestamp requires another read', async () => {
  const order = createViewOrder()
  let current = view(1)
  order.decide(current, null, true)
  const writes = [1,2,3].map(n => order.tag(order.begin('/api/chats/a/state','PUT',current),{...view(2),n}))
  const published = []
  const reads = []
  const fetch = () => new Promise(resolve => reads.push(resolve))
  const publish = (snapshot, i) => order.publish(snapshot, () => current, fetch, fresh => {
    current = fresh
    published.push([i, fresh.n])
  })
  await publish(writes[0],1)
  const second = publish(writes[1],2)
  const third = publish(writes[2],3)
  reads.shift()({...view(2),n:2})
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(reads.length,1)
  reads.shift()({...view(2),n:3})
  await Promise.all([second,third])
  assert.deepEqual(published,[[1,1],[2,3],[3,3]])
})

test('a missed confirmation rejects earlier reads even with a later clock, without discarding pending writes', () => {
  const order = createViewOrder()
  const current = view(1)
  order.decide(current, null, true)
  const read = order.tag(order.begin('/api/chats/a', 'GET', current), view(4))
  const select = order.tag(order.begin('/api/chats/a?frameInfo=1', 'GET', view(1,'b')), view(4))
  const write = order.tag(order.begin('/api/chats/a/state', 'PUT', current), view(4))
  const other = order.tag(order.begin('/api/chats/b?frameInfo=1', 'GET', current), view(1, 'b'))
  order.invalidate('a')
  assert.ok(order.changed(select, view(1,'b')))
  assert.ok(!order.changed(other, current))
  assert.equal(order.decide(read, current), 'ignore')
  assert.equal(order.decide(write, current), 'refresh')
  const latest = order.tag(order.begin('/api/chats/a', 'GET', current), view(3))
  assert.equal(order.decide(latest, current), 'apply')
  assert.equal(order.decide(read, latest), 'ignore')
})
