// Child of chat-restore.test.mjs only. Stop at an *observed* file operation,
// never a guessed timeout. The parent owns this process and its scratch directory.
import fs from 'node:fs/promises'
import { syncBuiltinESMExports } from 'node:module'
import { join, dirname, resolve, basename } from 'node:path'
import { tmpdir } from 'node:os'

const [root, stage] = process.argv.slice(2)
if (!process.send || dirname(resolve(root)) !== resolve(tmpdir()) || !basename(root).startsWith('restore-unit-')) throw Error('scratch only')
const chat = join(root,'chats','h1.json')
const media = join(root,'media','h1')
const guide = join(root,'guides','h1.json')
const wait = name => {
  if (name !== stage) return
  process.send({ stage })
  return new Promise(() => setInterval(() => {},1000))
}
const rename = fs.rename
fs.rename = async (from,to) => {
  if (to === chat) {
    if (stage === 'rename-error') throw Object.assign(Error('rename failed'),{code:'EIO'})
    await wait('before-chat')
  }
  await rename(from,to)
  if (from === media) await wait('old-media')
  if (to === media) await wait('new-media')
  if (from === guide) await wait('old-guide')
  if (to === guide) await wait('new-guide')
  if (to === chat) await wait('after-chat')
}
const open = fs.open
fs.open = async (file,...args) => {
  const handle = await open(file,...args)
  if (String(file).startsWith(chat+'.') && file.endsWith('.tmp')) {
    if (stage === 'space-error') handle.writeFile = async () => {
      await handle.write('{"partial":')
      throw Object.assign(Error('no room'),{code:'ENOSPC'})
    }
    if (stage === 'flush-error') handle.sync = async () => { throw Object.assign(Error('flush failed'),{code:'EIO'}) }
    if (stage === 'flushed') {
      const sync = handle.sync.bind(handle)
      handle.sync = async () => { await sync(); await wait('flushed') }
    }
  }
  return handle
}
syncBuiltinESMExports()
const { createStore } = await import('../../server/store.mjs')
const { createBackup } = await import('../../server/backup.mjs')
const store = createStore(root,{chatForm:2})
await store.init()
const backup = createBackup(store)
backup.startImport(join(root,'unit.zip'),{include:['chats'],conflict:'replace'})
while (backup.status().state === 'running') await new Promise(done => setTimeout(done,5))
await wait('confirmed')
process.send({ report:backup.status().report })
