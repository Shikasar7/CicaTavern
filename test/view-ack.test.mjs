// Exercise the actual app continuations in isolation: HTTP and rendering are test doubles.
// A committed mutation is not just a snapshot: its author and pending draft still matter.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createViewOrder } from '../web/navigation.js'

const source = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8').replaceAll('\r', '')
function body(marker, end) {
  const at = source.indexOf(marker)
  const stop = source.indexOf(end, at)
  assert.ok(at >= 0 && stop > at, marker)
  return source.slice(at, stop)
}

function fixture() {
  const snapshot = n => ({ id:'a', path:[{role:'assistant',id:'tip',text:'first'}], state:{n}, updatedAt:new Date(n).toISOString() })
  const ui = { chat:snapshot(0) }
  const viewOrder = createViewOrder()
  viewOrder.decide(ui.chat, null, true)
  const calls = []
  const writes = []
  let release
  const api = (url, options = {}) => {
    const ticket = viewOrder.begin(url, options.method ?? 'GET', ui.chat)
    if (options.method === 'PUT') {
      writes.push(url)
      return new Promise(done => { release = () => done(viewOrder.tag(ticket, snapshot(1))) })
    }
    assert.equal(url, '/api/chats/a')
    return Promise.resolve(viewOrder.tag(ticket, snapshot(2)))
  }
  const nothing = () => {}
  const handlers = runInNewContext([
    body('function publishView(', 'function setChat('),
    body('function publishMessage(', 'function messageEvent('),
    body('function messageEvent(', '\n}').concat('\n}'),
    '({',
    body('  async editMessage({ messageId, text }', '\n  },') + '\n  },',
    body('  async state({ state },', '\n  },') + '\n  },',
    body('  async createMessages({ messages },', '\n  },') + '\n  },',
    '})',
  ].join('\n'), {
    viewOrder, ui, api, stillOpen:id=>id===ui.chat.id, writersBody:nothing, frameApi:{recheck:nothing},
    TAVERN_EVENTS:{MESSAGE_EDITED:'edited'},
    displayChat:chat=>{ui.chat=chat;calls.push(['display', chat.state.n])},
    broadcastEvent:(type,at)=>calls.push([type,at,ui.chat.state.n]),
    framesHeardState:nothing, lookAtChat:nothing, tellFramesRegexes:nothing, gameStateChanged:nothing, renderSide:nothing,
    reportError:(_,error)=>{ throw error }, vnUi:{isOn:()=>false},
    redrawMessage:id=>calls.push(['redraw',id]),
    broadcastState:(state,writer)=>calls.push(['state',state.n,writer]),
    putDraft:text=>calls.push(['draft',text]),
  })
  return { handlers, calls, writes, ui, finish() {
    ui.chat = {...ui.chat, thinking:'high',updatedAt:snapshot(2).updatedAt}
    viewOrder.touch()
    release()
  }}
}

test('late frame state keeps its own writer across the read-back', async () => {
  const f = fixture()
  const writer = {}
  const pending = f.handlers.state({state:{n:1}},{window:writer})
  f.finish()
  assert.equal(await pending, undefined, 'state returns no chat to the writer')
  assert.deepEqual(f.calls,[['state',2,writer]])
  assert.equal(f.calls[0][2],writer)
  assert.equal(f.writes.length,1)
})

test('the user draft of a mixed createMessages survives a later acknowledgement', async () => {
  const f = fixture()
  const pending = f.handlers.createMessages({messages:[{role:'assistant',text:'second'},{role:'user',text:'hello'}]})
  f.finish()
  await pending
  assert.deepEqual(f.calls,[['redraw','tip'],['draft','hello']])
  assert.equal(f.writes.length,1)
})

test('the frame edit is acknowledged only after the revised floor is available to listeners', async () => {
  const f = fixture()
  const pending = f.handlers.editMessage({messageId:0,text:'edited'}).then(()=>f.calls.push(['ack']))
  f.finish()
  await pending
  assert.deepEqual(f.calls,[['display',2],['edited',0,2],['ack']])
})

test('a message confirmation cannot notify another conversation', async () => {
  const f = fixture()
  const pending = f.handlers.editMessage({messageId:0,text:'edited'})
  f.finish()
  f.ui.chat = {...f.ui.chat,id:'elsewhere'}
  await pending
  assert.deepEqual(f.calls,[])
})
