import assert from 'node:assert/strict'
import test from 'node:test'
import { packChat } from './chat-form-pack.mjs'
import { unpackChat } from '../server/chat-form.mjs'
import { applyChange } from '../web/shared/chat-delta.js'

const root = { id: 'root', parent: null, state: { x: 1 } }
const file = () => packChat({ id: 'c', nodes: { root, a: { ...root, id: 'a', parent: 'root' }, b: { ...root, id: 'b', parent: 'root' } } })
const broken = { code: 'CHAT_BROKEN' }
test('actual depth, not enumeration order, bounds decoding', () => {
  for (const reverse of [false, true]) for (const n of [63,64,65,66]) {
    const f = file()
    const entries = [['root', root]]
    for (let i = 1; i <= n; i++) {
      const parent = entries.at(-1)[0]
      entries.push(['n'+i, { id:'n'+i, parent, state:{ $from:parent, $c:0 } }])
    }
    f.packed.nodes = Object.fromEntries(reverse ? entries.reverse() : entries)
    if (n > 64) assert.throws(() => unpackChat(f), broken)
    else {
      const chat = unpackChat(f)
      assert.deepEqual(Object.keys(chat.nodes), Object.keys(f.packed.nodes))
      assert.equal(chat.nodes['n'+n].state, chat.nodes.root.state)
    }
  }
})
test('no cross-branch, missing value, missing source, hidden reference or detached tree', () => {
  for (const mutate of [
    n => { n.b.state.$from = 'a' }, n => { n.b.state.$c = ['='] },
    n => { n.a.display = 0 }, n => { delete n.root },
    n => { n.a.parent = 'b'; n.b.parent = 'a' }, n => { n.b.id = 'a' },
    (_,p) => { p.fields = [] }, (_,p) => { p.fields.push('state') },
    (_,p) => { p.fields.push('parent') }, (_,p) => { p.same.display = 'prompt' },
  ]) {
    const f = file()
    mutate(f.packed.nodes, f.packed)
    assert.throws(() => unpackChat(f), broken)
  }
  const f = file()
  f.packed.context = { id: 'c', names: { user:'original' } }
  f.names = { user:'changed' }
  assert.throws(() => unpackChat(f), { code: 'CHAT_EDITED' })
  assert.equal(unpackChat(f, { preview:true }).names.user, 'original')
})
test('only exact operations; splice bounds apply to the preceding result', () => {
  for (const op of [['a',[9,1,[3]]],['a',[1,2,[]]],['e',{ length:['=',0] }],['e',{'01':['=',0]}],['a',[-1,0,[]]],['a'],['=',null,1]])
    assert.throws(() => applyChange([1,2], op), broken)
  assert.deepEqual(applyChange([1,2], ['a',[0,0,[0]],[2,1,[3]]]), [0,1,3])
})
