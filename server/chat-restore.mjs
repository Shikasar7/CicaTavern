// A chat import swaps pictures and the guide *after* all ZIP entries and the
// temporary chat have been written, but before the chat's final rename.
// The JSON at chats/<id>.json is the only commit point. A short-lived receipt
// contains identities only (never a second story or a log of turns).
import { lstat, mkdir, readFile, readdir, rename, rm, rmdir } from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import path from 'node:path'
import { lockFile, renameOver, writeJson } from './store.mjs'
import { msg } from './i18n.mjs'

const folder = root => path.join(root, 'backup-restore')
const kinds = ['media', 'guide']
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id) && !/^(?:tts|codex-work)$/i.test(id)
const companion = (root, id, kind) => kind === 'media' ? path.join(root, 'media', id) : path.join(root, 'guides', id + '.json')
const conflict = () => new Error(msg`对话在恢复期间有变动，请保留原文件并重新确认。`)

async function infoOf(file) {
  try {
    return await lstat(file, { bigint: true })
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw error
  }
}

async function fileDigest(file) {
  const hash = createHash('sha256')
  for await (const part of createReadStream(file)) hash.update(part)
  return hash.digest('hex')
}

// A directory timestamp cannot tell us if an existing image was edited in
// place. Compute the same digest from the ZIP stream on import and from the
// live files only when reconciling an interrupted swap.
export function mediaDigest(files) {
  const sorted = [...files].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex')
}

async function readMediaDigest(dir) {
  const files = []
  async function visit(folder, prefix) {
    for (const entry of await readdir(folder, { withFileTypes: true })) {
      const rel = prefix + entry.name
      const file = path.join(folder, entry.name)
      if (entry.isDirectory()) await visit(file, rel + '/')
      else if (entry.isFile()) files.push([rel, await fileDigest(file)])
      else throw conflict()
    }
  }
  await visit(dir, '')
  return mediaDigest(files)
}

// File identity distinguishes two byte-identical chats with different media.
// The digest also covers edits inside the original file. Never restore from a
// size and timestamp alone.
async function chatIdentity(file) {
  const info = await infoOf(file)
  if (!info) return null
  if (!info.isFile()) throw conflict()
  return [info.dev, info.ino, await fileDigest(file)].join(':')
}

async function identity(file, kind) {
  const info = file && await infoOf(file)
  if (!info) return null
  if (kind === 'guide' ? !info.isFile() : !info.isDirectory()) throw conflict()
  return [info.dev, info.ino, info.mtimeNs, info.size].join(':')
}

async function checkedIdentity(file, item) {
  const current = await identity(file, item.kind)
  if (item.proof && current === item.after) {
    const actual = item.kind === 'guide' ? await fileDigest(file) : await readMediaDigest(file)
    if (actual !== item.proof) throw conflict()
  }
  return current
}

// Capture the whole local unit before streaming the incoming ZIP entries.
// The guide can be saved independently without changing the chat's stamp.
export async function restoreSnapshot(store, id) {
  if (!validId(id)) throw conflict()
  const { root, chats } = store.dirs
  const snapshot = { chat: await chatIdentity(path.join(chats, id + '.json')) }
  for (const kind of kinds) snapshot[kind] = await identity(companion(root, id, kind), kind)
  return snapshot
}

async function retire(dir) {
  // Disarm first. A briefly held receipt on Windows gets the same rename
  // treatment as the chat itself. Cleanup can be interrupted safely.
  await renameOver(path.join(dir, 'plan.json'), path.join(dir, 'settled.json'))
  await rm(dir, { recursive: true, force: true }).catch(() => {})
  await rmdir(path.dirname(dir)).catch(() => {})
}

async function undo(root, dir, plan) {
  const moves = []
  for (const item of [...plan.items].reverse()) {
    const target = companion(root, plan.id, item.kind)
    const saved = path.join(dir, 'before-' + item.kind)
    const current = await checkedIdentity(target, item)
    if (current === item.before) continue
    if (item.before && await identity(saved, item.kind) !== item.before) throw conflict()
    if (current && current !== item.after) throw conflict()
    moves.push({ item, current, target, saved })
  }
  // Check every identity before moving the first file. Retrying a
  // partially completed undo follows the same rules.
  for (const { item, current, target, saved } of moves) {
    if (current) await rename(target, path.join(dir, 'unused-' + item.kind))
    if (item.before) await rename(saved, target)
  }
  await retire(dir)
}

// The same decision applies after an exception and after a restart.
// An exception is not proof that the final rename didn't happen.
async function reconcile(store, dir, plan) {
  const actual = await chatIdentity(path.join(store.dirs.chats, plan.id + '.json'))
  if (actual === plan.before) {
    await undo(store.dirs.root, dir, plan)
    return false
  }
  if (actual !== plan.after) throw conflict()
  for (const item of plan.items) {
    if (await checkedIdentity(companion(store.dirs.root, plan.id, item.kind), item) !== item.after) throw conflict()
  }
  await retire(dir)
  return true
}

function validReceipt(plan) {
  const chat = /^\d+:\d+:[0-9a-f]{64}$/
  const asset = /^\d+:\d+:-?\d+:\d+$/
  if (plan?.version !== 1 || !validId(plan.id) || !Number.isSafeInteger(plan.pid) || plan.pid <= 0 ||
      !(plan.before === null || chat.test(plan.before)) || !chat.test(plan.after) ||
      !Array.isArray(plan.items) || !plan.items.length || plan.items.length > kinds.length) return false
  return plan.items.every(item => kinds.includes(item?.kind) &&
    (item.before === null || asset.test(item.before)) && (item.after === null || asset.test(item.after)) &&
    (item.proof === undefined || (item.after !== null && typeof item.proof === 'string' && /^[0-9a-f]{64}$/.test(item.proof)))) &&
    new Set(plan.items.map(item => item.kind)).size === plan.items.length
}

/** Only at startup, before serving requests. Stop rather than guess if
 * somebody else still owns the restore or the story changed in the meantime. */
export async function recoverChatRestores(store) {
  const root = store.dirs.root
  let entries
  try { entries = await readdir(folder(root), { withFileTypes: true }) }
  catch (error) { if (error.code === 'ENOENT') return; throw error }
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^[a-f0-9]{24}$/.test(entry.name)) continue
    const dir = path.join(folder(root), entry.name)
    const receipt = path.join(dir, 'plan.json')
    if (!(await infoOf(receipt))) continue
    let plan
    try { plan = JSON.parse(await readFile(receipt, 'utf8')) }
    catch (error) { throw error instanceof SyntaxError ? conflict() : error }
    if (!validReceipt(plan)) throw conflict()
    let gone = false
    try { process.kill(plan.pid, 0) } catch (error) { gone = error.code === 'ESRCH' }
    if (!gone) throw new Error(msg`另一进程可能仍在恢复对话，请关闭它后再打开。`)
    await reconcile(store, dir, plan)
  }
}

/** Files are already checked and staged on this volume. The lock order is
 * withChat -> guide file -> chat file. Never hold it waiting on a model. */
export async function restoreChat(store, chat, { snapshot, media, guide, replace, busy }) {
  const { id } = chat
  const before = snapshot.chat
  const root = store.dirs.root
  const target = path.join(store.dirs.chats, id + '.json')
  const staged = { media, guide }
  // Absence in the backup means remove on replacement. A staged item
  // disappearing after extraction is an error, never that instruction.
  const checks = []
  for (const kind of kinds) {
    const next = staged[kind]
    if (!replace && !next) continue
    const after = await identity(next?.file, kind)
    if (next && !after) throw conflict()
    checks.push({ kind, before: snapshot[kind], after, proof: next?.proof })
  }
  await store.withChat(id, () => lockFile(companion(root, id, 'guide'), async () => {
    if (busy(id)) throw new Error(msg`这段对话正在生成，请等生成结束再恢复。`)
    if (before) await store.getChat(id) // unreadable or edited originals stay put
    for (const { kind, before, after } of checks) {
      if (await identity(companion(root, id, kind), kind) !== before ||
          await identity(staged[kind]?.file, kind) !== after) throw conflict()
    }
    const dir = path.join(folder(root), randomBytes(12).toString('hex'))
    let armed = false
    const items = checks.filter(item => item.before || item.after)
    const plan = { version: 1, id, pid: process.pid, before, after: null, items }
    try {
      await store.saveChat(chat, { keepTime: true, notify: false, beforeReplace: async tmp => {
        if (busy(id) || await chatIdentity(target) !== before) throw conflict()
        if (!items.length) return
        plan.after = await chatIdentity(tmp)
        if (!plan.after) throw conflict()
        await writeJson(path.join(dir, 'plan.json'), plan)
        armed = true
        for (const item of items) {
          const live = companion(root, id, item.kind)
          if (await identity(live, item.kind) !== item.before) throw conflict()
          if (item.before) await rename(live, path.join(dir, 'before-' + item.kind))
          if (item.after) {
            await mkdir(path.dirname(live), { recursive: true })
            await rename(staged[item.kind].file, live)
          }
        }
      } })
    } catch (error) {
      if (armed && await reconcile(store, dir, plan)) return
      throw error
    }
    if (armed) await retire(dir)
  }), { restore: true })
}
