// A server process of its own for test/turn-keep*.test.mjs to kill: node test/turn-keep-server.mjs <data folder> [how] [port]
// `how`, for what a start does with the turn left there: 'before' stops for good as its chat is about to be saved,
// 'after' once it is, 'full' has no room for it. Prints { port } once it listens, { at } once it has stopped there.
import { createApp } from '../server/http.mjs'

const [dataRoot, how = '', port = '0'] = process.argv.slice(2)
const app = createApp({ dataRoot, proxy: 'off', edition: 'release' })
const save = app.store.saveChat.bind(app.store)
const stay = at => new Promise(() => process.stdout.write(JSON.stringify({ at }) + '\n'))
app.store.saveChat = async (...given) => {
  if (how === 'before') await stay('before')
  if (how === 'full') throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' })
  const saved = await save(...given)
  if (how === 'after') await stay('after')
  return saved
}
const server = await app.listen({ port: Number(port) })
process.stdout.write(JSON.stringify({ port: server.address().port }) + '\n')
