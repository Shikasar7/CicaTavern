// @ts-check
// The record of file prints known to be malicious (the reviewer's 第 2 条 on 5233e11, then 第 2 条 on 838d06d): only added
// to, kept through an uninstall and a cache cleared. Written whole to a file of its own and renamed over (store.mjs
// writeJson), the version before kept beside it; read from that one when the file does not read; every change one after
// another, so two at once lose nothing. When neither reads, the record is `broken`: the page holds everything from the
// workshop until the player has it rebuilt from what can be worked out now.
import { copyFile, readFile } from 'node:fs/promises'
import { writeJson } from '../store.mjs'
import { msg } from '../i18n.mjs'

const PRINT = /^[a-f0-9]{64}$/

const pause = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * A file's prints, or null when it is there and does not parse as a record; `exists` false when it is not there. A file
 * that cannot be read just now (held by a virus scanner: EBUSY, EPERM) is tried again; still not, it throws: not known
 * is not broken (the reviewer's 第 10 条 on 9473618), and the marks fail closed until it reads.
 */
async function readBook(file) {
  let text
  for (let tries = 0; ; tries++) {
    try {
      text = await readFile(file, 'utf8')
      break
    } catch (error) {
      if (error.code === 'ENOENT') return { exists: false, prints: null }
      if (tries >= 4) throw Object.assign(new Error(msg`恶意文件的记录现在读不了（${error.code ?? error.message}），稍后再试`), { status: 503 })
      await pause(50 * (tries + 1))
    }
  }
  try {
    const json = JSON.parse(text.replace(/^﻿/, ''))
    const ok = json && typeof json === 'object' && Array.isArray(json.prints) && json.prints.every(print => typeof print === 'string' && PRINT.test(print))
    return { exists: true, prints: ok ? new Set(json.prints) : null }
  } catch {
    return { exists: true, prints: null }
  }
}

/** → { read(), remember(prints), rebuild(prints) }: each → the prints kept now, or null while the record is broken (rebuild: when it is not). */
export function createPrintBook(file) {
  const before = `${file}.prev`
  let queue = Promise.resolve()
  const inTurn = job => {
    const run = queue.then(job)
    queue = run.catch(() => {})
    return run
  }
  // The record as kept: the file, else the version before it; none at all (a first run) is an empty one.
  async function current() {
    const main = await readBook(file)
    if (main.prints) return { prints: main.prints, whole: true }
    const prev = await readBook(before)
    if (prev.prints) return { prints: prev.prints, whole: false }
    return main.exists || prev.exists ? null : { prints: new Set(), whole: true }
  }
  async function write(prints, was) {
    const list = [...prints].filter(print => PRINT.test(print)).sort()
    await writeJson(before, { prints: [...was].sort() })
    await writeJson(file, { prints: list })
  }
  return {
    read: () => inTurn(async () => (await current())?.prints ?? null),
    /**
     * `prints` added, `drop` taken out (what an official source lists now: written down by mistake before); the file
     * written again when anything changed or it was read from the version before.
     */
    remember: (prints, { drop = [] } = {}) => inTurn(async () => {
      const kept = await current()
      if (!kept) return null
      const next = new Set(kept.prints)
      let changed = !kept.whole
      for (const print of drop ?? []) if (next.delete(print)) changed = true
      for (const print of prints ?? []) {
        if (typeof print === 'string' && PRINT.test(print) && !next.has(print)) {
          next.add(print)
          changed = true
        }
      }
      if (changed) await write(next, kept.prints)
      return next
    }),
    /**
     * Made again from `prints` alone (the player's 重新整理), only while the record is broken: one that reads keeps what
     * can no longer be worked out (files since removed or no longer listed), so it is never made again (the reviewer's
     * 第 4 条 on 1328aa4) → null, nothing done. The file and the version before are first copied aside, named by `stamp`,
     * so what they held can still be looked at.
     */
    rebuild: (prints, stamp = Date.now()) => inTurn(async () => {
      if (await current()) return null
      // Not made again unless both are kept aside first (one not there needs nothing kept): a copy that fails stops it.
      for (const one of [file, before]) {
        await copyFile(one, `${one}.broken-${stamp}`).catch(error => {
          if (error.code !== 'ENOENT') throw Object.assign(new Error(msg`坏掉的记录没能另存一份（${error.code ?? error.message}），没有重新整理`), { status: 500 })
        })
      }
      const next = new Set([...(prints ?? [])].filter(print => typeof print === 'string' && PRINT.test(print)))
      await write(next, next)
      return next
    }),
  }
}
