// @ts-check
// 写到一半应用没了 (plans/91): what a reply has so far, on disk while it is written, so that a process gone in the middle
// of it (a phone's system, 退出, the power) does not take it along. In <data>/turns/, two files a chat: <chat>.json, the
// turn as it was sent (written once, before its request), and <chat>.txt, the words. Never in the chat, a sync or a
// backup. Both go as the turn ends, however it ends: what the next start finds is a turn whose process went.
// Nothing here may fail a turn: a write that fails is tried again with the next one, and that is all.
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

// The words go to disk at most this often.
const EVERY_MS = 1000
const RECORD = /^([\w-]{1,64})\.json(\.tried)?$/
const WORDS = /^([\w-]{1,64})\.txt$/

/**
 * A turn as it was sent, on disk while its reply is written (engine.mjs runTurn): what it takes to commit it without its process.
 * @typedef {{ v?: number, at?: string, chatId: string, title?: string, input?: any, [field: string]: any }} TurnRecord
 */

/** @param {string} file */
const textOf = file => readFile(file, 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error
  return ''
})

/**
 * @param {string} root - the data folder.
 * @param {object} [options]
 * @param {number} [options.every] - the words go to disk at most this often, in ms.
 * @param {(kept: { chatId: string, title: string, file: string }) => unknown} [options.onAside] - once words that could not go into their chat are kept in `file`.
 */
export function createTurnKeep(root, { every = EVERY_MS, onAside = () => {} } = {}) {
  const dir = path.join(root, 'turns')
  const at = (/** @type {string} */ chatId, /** @type {string} */ end) => path.join(dir, chatId + end)

  /** The words left for a chat put under a name of their own, its record gone. A rename: a full disk does not lose them. @param {string} chatId @param {string} [title] */
  async function aside(chatId, title = '') {
    const words = await stat(at(chatId, '.txt')).catch(() => null)
    if (words?.size) {
      const file = at(chatId, `.${new Date().toISOString().replace(/\D/g, '').slice(0, 17)}.kept.txt`)
      await rename(at(chatId, '.txt'), file)
      try {
        await onAside({ chatId, title, file })
      } catch {}
    }
    await drop(chatId)
  }

  /** The record first: words without one belong to a turn that ended. @param {string} chatId */
  async function drop(chatId) {
    for (const end of ['.json', '.json.tried', '.txt']) await rm(at(chatId, end), { force: true })
  }

  /** A turn's request is about to go. `record`: plain data, `chatId` in it. → { push(text), restart(), end() }, which never throw. @param {TurnRecord} record */
  function begin(record) {
    const { chatId } = record
    /** @type {string | null} */
    let due = null // the record, till it is written
    try {
      due = JSON.stringify({ v: 1, at: new Date().toISOString(), ...record })
    } catch {
      return null
    }
    let waiting = ''
    let anew = false
    let over = false
    /** @type {import('node:fs/promises').FileHandle | null} */
    let file = null
    let length = 0
    /** @type {NodeJS.Timeout | null} */
    let timer = null

    async function write() {
      if (due) {
        await mkdir(dir, { recursive: true })
        // Left from a turn that could not be put back in at the start (the disk was full): not written over.
        await aside(chatId, record.title)
        await writeFile(at(chatId, '.json'), due)
        due = null
      }
      file ??= await open(at(chatId, '.txt'), 'w')
      if (anew) {
        anew = false
        await file.truncate(0).catch(error => {
          anew = true
          throw error
        })
        length = 0
      }
      // Half a character (an emoji cut between two pieces) waits for the rest of it.
      const cut = /[\uD800-\uDBFF]$/.test(waiting) ? waiting.length - 1 : waiting.length
      const words = waiting.slice(0, cut)
      if (!words) return
      waiting = waiting.slice(cut)
      try {
        // Where it goes is said: a write a full disk stopped halfway is written over by the next one.
        const bytes = Buffer.from(words)
        for (let done = 0; done < bytes.length;) done += (await file.write(bytes, done, bytes.length - done, length + done)).bytesWritten
        length += bytes.length
      } catch (error) {
        if (!anew) waiting = words + waiting
        throw error
      }
    }
    let work = write().catch(() => {})
    const soon = () => {
      if (over || timer) return
      timer = setTimeout(() => {
        work = work.then(write).catch(() => {}).then(() => {
          timer = null
          if (waiting || anew) soon()
        })
      }, every)
      timer.unref?.()
    }
    return {
      /** @param {string} text */
      push(text) {
        waiting += text
        soon()
      },
      /** The reply starts over: what was written of it is no longer it. */
      restart() {
        waiting = ''
        anew = true
        soon()
      },
      async end() {
        over = true
        clearTimeout(/** @type {NodeJS.Timeout} */ (timer))
        await work
        await file?.close().catch(() => {})
        await drop(chatId).catch(() => {})
      },
    }
  }

  /** What turns whose process went left here: [{ chatId, tried }]. `tried`: putting it back was begun before, and did not end. */
  async function left() {
    const names = await readdir(dir).catch(() => /** @type {string[]} */ ([]))
    /** @type {Map<string, { chatId: string, tried: boolean }>} */
    const found = new Map()
    for (const name of names) {
      const [, chatId, tried] = RECORD.exec(name) ?? []
      if (chatId) found.set(chatId, { chatId, tried: Boolean(tried) || Boolean(found.get(chatId)?.tried) })
    }
    for (const name of names) {
      const [, chatId] = WORDS.exec(name) ?? []
      if (chatId && !found.has(chatId)) await rm(path.join(dir, name), { force: true }).catch(() => {})
    }
    return [...found.values()]
  }

  /** → { record, text, ms }: a record that cannot be read is null; `ms`, how long the reply had been written. @param {string} chatId */
  async function read(chatId) {
    const [json, words, info] = await Promise.all([
      textOf(at(chatId, '.json')).then(text => text || textOf(at(chatId, '.json.tried'))),
      textOf(at(chatId, '.txt')),
      stat(at(chatId, '.txt')).catch(() => null),
    ])
    /** @type {TurnRecord | null} */
    let record = null
    try {
      const read = JSON.parse(json)
      if (read?.v === 1 && read.chatId === chatId && read.input?.prepared) record = read
    } catch {
      // Cut off, or damaged as the power went.
    }
    // A last character cut in two, and the zero bytes a computer switched off can leave.
    const text = words.replace(/\0+/g, '').replace(/\uFFFD+$/, '')
    return { record, text, ms: record && info ? Math.max(0, Math.round(info.mtimeMs - Date.parse(/** @type {string} */ (record.at)))) || 0 : 0 }
  }

  return {
    begin, left, read, aside, drop,
    /** Before what the scripts and rules of a card do with it: found so at a start, it is not given to them again. */
    trying: (/** @type {string} */ chatId) => rename(at(chatId, '.json'), at(chatId, '.json.tried')),
    /** Not put back through no fault of its own (a full disk), and nothing saved: the next start tries again. */
    again: (/** @type {string} */ chatId) => rename(at(chatId, '.json.tried'), at(chatId, '.json')),
    /** The chat is deleted: so is what was kept of it. @param {string} chatId */
    async forget(chatId) {
      for (const name of await readdir(dir).catch(() => /** @type {string[]} */ ([]))) if (name.startsWith(chatId + '.')) await rm(path.join(dir, name), { force: true }).catch(() => {})
    },
  }
}
