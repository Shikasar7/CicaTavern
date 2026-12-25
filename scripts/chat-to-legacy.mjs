// Offline, one explicitly named chat at a time. Stop all writers before running.
// Never replace an edited notice automatically. --recover-copy writes only a new file.
import { readFile, statfs, copyFile, constants, open, link, unlink } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { resolve, basename, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isPacked, unpackChat } from '../server/chat-form.mjs'
import { writeJson } from '../server/store.mjs'

// An exclusive open of the final name would expose a partial JSON on a crash.
// Stage on the destination volume. Link, unlike rename, cannot replace a file
// that appeared while we were writing or checking the copy.
async function recoverTo(dest, text) {
  const tmp = resolve(dirname(dest), 'cica-recovery-' + randomBytes(12).toString('hex') + '.part')
  const handle = await open(tmp, 'wx')
  let keep = false
  try {
    try {
      await handle.writeFile(text)
      await handle.sync()
    } finally { await handle.close() }
    if (await readFile(tmp, 'utf8') !== text) throw Error('Recovery copy verification failed')
    try {
      await link(tmp, dest)
    } catch (error) {
      // Removable drives such as exFAT may not support hard links. Make
      // the complete copy available, but never claim we published dest.
      if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS'].includes(error.code)) throw error
      keep = true
      throw Object.assign(new Error('Could not create the requested filename. Verified copy: ' + tmp +
        '. Copy it to a new name without overwriting another file.', { cause: error }), { code: error.code, recoveryFile: tmp })
    }
  } finally {
    if (!keep) await unlink(tmp).catch(error => console.warn('Could not remove staging name:', tmp, error.code))
  }
}

export async function toLegacy(file, { recoverCopy } = {}) {
  const source = await readFile(file, 'utf8')
  const raw = JSON.parse(source)
  if (!isPacked(raw)) return 'already plain'
  const chat = unpackChat(raw, { preview: Boolean(recoverCopy) })
  if (chat.id + '.json' !== basename(file)) throw Error('Chat id does not match filename')
  delete chat.noticeEdited
  const text = JSON.stringify(chat)
  const space = await statfs(dirname(resolve(recoverCopy || file)), { bigint: true })
  const needed = Buffer.byteLength(text) + (recoverCopy ? 0 : Buffer.byteLength(source))
  const short = BigInt(needed) - space.bavail * space.bsize
  if (short > 0n) throw Error('Not enough room: need ' + short + (short === 1n ? ' more byte' : ' more bytes'))
  if (recoverCopy) {
    await recoverTo(resolve(recoverCopy), text)
    return 'recovered a copy; source untouched'
  }
  const backup = file + '.before-legacy-' + Date.now()
  await copyFile(file, backup, constants.COPYFILE_EXCL)
  if (await readFile(backup, 'utf8') !== source) throw Error('Source changed before backup')
  const ok = await writeJson(file, chat, {
    compact: true,
    verify: async tmp => {
      if (await readFile(tmp,'utf8') !== text) throw Error('Temporary copy verification failed')
    },
    still: async () => await readFile(file,'utf8') === source,
  })
  if (!ok) throw Error('Source changed: conversion cancelled')
  return 'converted; original: ' + backup
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [file, flag, dest, extra] = process.argv.slice(2)
  if (!file || basename(dirname(resolve(file))) !== 'chats' || !/^[\w-]{1,64}\.json$/.test(basename(file)) ||
      (flag !== '--offline' && flag !== '--recover-copy') || (flag === '--recover-copy') !== Boolean(dest) || extra)
    throw Error('Stop the app. Usage: node scripts/chat-to-legacy.mjs <chats/id.json> --offline | --recover-copy <new file>')
  console.log(await toLegacy(resolve(file), { recoverCopy: dest }))
}
