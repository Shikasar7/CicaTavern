import test from 'node:test'
import assert from 'node:assert/strict'
import { turnFrames } from '../web/turn-stream.js'

test('turn frames dispatch once, only on a blank line, across every byte split', () => {
  const events = [{type:'start'}, {type:'delta',text:'江边\n🍵'}, {type:'restart'}, {type:'delta',text:'另一版'}, {type:'written'}, {type:'done',nodeId:'a'}]
  for (const newline of ['\n','\r\n']) {
    const raw = events.map(e => ': heartbeat'+newline+'data: '+JSON.stringify(e)+newline.repeat(2)).join('')
    const bytes = Buffer.from(raw)
    for (let i=0;i<=bytes.length;i++) {
      const decoder = new TextDecoder()
      const feed = turnFrames()
      const first = [...feed(decoder.decode(bytes.subarray(0,i),{stream:true}))]
      const rest = [...feed(decoder.decode(bytes.subarray(i)))]
      assert.deepEqual([...first,...rest],events)
    }
  }
})

test('a big done, a partial frame at EOF, and an invalid complete frame', () => {
  const feed = turnFrames()
  const payload = {type:'done',chat:{path:[{text:'甲'.repeat(200000)}]}}
  const line = 'data: '+JSON.stringify(payload)+'\n'
  for (let i = 0; i < line.length; i += 37) assert.deepEqual([...feed(line.slice(i,i+37))], [])
  assert.deepEqual([...feed('\n')],[payload])
  assert.deepEqual([...feed('data: {"type":"broken"\n')],[])
  assert.throws(() => [...feed('\n')], SyntaxError)
})
