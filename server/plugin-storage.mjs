// @ts-check
// Private part of a plugin's frame-storage snapshot. Never included in the localStorage bridge.
// Rows are [chatId, key, value] tuples; no user key is treated as a property path.
// `at`: chatId → [began, changed] in ms, for 多端同步 (plugin-data.mjs): since when the plugin keeps something for that chat
// here, and when it last changed. It stays when the plugin deletes the last row, and goes with the chat, or with the file:
// a chat without it was never written here, which is not the same as emptied. A file from before 4.0.1 has none
// (frame-storage.mjs withTimes).
import { randomUUID } from 'node:crypto'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

// What one plugin keeps in all, its localStorage (which has a limit of its own, frame-storage.mjs) and its batches
// together: as it comes, and once the player gave it more room.
export const PLUGIN_CHARS = 5_000_000
export const PLUGIN_CHARS_EXPANDED = 10_000_000
const BATCH = 64_000
const COUNT = 100
const validKey = key => typeof key === 'string' && key.length > 0 && key.length <= 128
const size = value => JSON.stringify(value).length
// Each refusal says which it is in `storageCode`, a word that stays the same in every language (the answer's `code`,
// http.mjs; the plugin's error.code, web/compat.js): the plugin tells them apart by it, not by the words.
const coded = (status, message, storageCode) => Object.assign(httpError(status, message), { storageCode })
const invalid = () => coded(400, msg`插件存储：每批最多 100 条、64000 个 UTF-16 单位，键长 1 到 128，值必须是字符串`, 'invalid')

export function checkedStorage(value) {
  if (value === undefined) return { expanded: false, revision: '0', rows: [] }
  if (!value || typeof value.expanded !== 'boolean' || typeof value.revision !== 'string' ||
      !Array.isArray(value.rows) || !value.rows.every(row => Array.isArray(row) && row.length === 3 &&
        typeof row[0] === 'string' && validKey(row[1]) && typeof row[2] === 'string' && size([row.slice(1)]) <= BATCH)) {
    throw coded(503, msg`插件存储损坏，未改动原文件`, 'damaged')
  }
  return value
}

export function usage(state, local) {
  const batch = state.rows.length ? size(state.rows) : 0
  const limit = state.expanded ? PLUGIN_CHARS_EXPANDED : PLUGIN_CHARS
  const used = local + batch
  return { revision: state.revision, expanded: state.expanded, local, batch, used, limit, remaining: Math.max(0, limit - used), readOnly: used > limit }
}

/** `at` with these chats changed now. */
export const touched = (at, chats, now = Date.now(), changed = now) => ({ ...at, ...Object.fromEntries([...chats].map(chat => [chat, [at?.[chat]?.[0] ?? now, changed]])) })

// Only the host supplies admin. No operation in a frame can choose a different plugin/chat or grant space.
export function operate(state, local, chat, request, admin) {
  const info = usage(state, local)
  const { op, revision, entries, keys, after = '', prefix = '' } = request ?? {}
  if (revision !== undefined && revision !== info.revision) throw coded(409, msg`插件数据已变，请重新读取后再试`, 'conflict')
  if (op === 'usage') return { result: info }
  let rows = state.rows
  let expanded = state.expanded
  let at = state.at ?? {}
  if (admin) {
    if (op === 'export') return { result: { ...info, rows } }
    if (op === 'clear') {
      at = touched(at, new Set(rows.map(([id]) => id)))
      rows = []
    } else if (op === 'grant' && typeof request.expanded === 'boolean') {
      expanded = request.expanded
      at = touched(at, ['*'])
    } else if (op === 'forgetChat') {
      rows = rows.filter(([id]) => id !== chat)
      at = Object.fromEntries(Object.entries(at).filter(([id]) => id !== chat))
    } else throw invalid()
  } else {
    if (!chat) throw invalid()
    if (op === 'read') {
      if (typeof after !== 'string' || after.length > 128 || typeof prefix !== 'string' || prefix.length > 128) throw invalid()
      const list = rows.filter(([id, key]) => id === chat && key > after && key.startsWith(prefix))
      list.sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0)
      const page = []
      let chars = 2
      for (const [, key, value] of list) {
        const pair = [key, value]
        chars += size(pair) + (page.length ? 1 : 0)
        if (chars > BATCH || page.length === COUNT) break
        page.push(pair)
      }
      return { result: { revision: info.revision, entries: page, next: list.length > page.length ? /** @type {string[]} */ (page.at(-1))[0] : null } }
    }
    if (op === 'write') {
      if (!Array.isArray(entries) || !entries.length || entries.length > COUNT || size(entries) > BATCH ||
          !entries.every(pair => Array.isArray(pair) && pair.length === 2 && validKey(pair[0]) && typeof pair[1] === 'string')) throw invalid()
      const updates = new Map(entries)
      if (updates.size !== entries.length) throw invalid()
      rows = rows.filter(([id, key]) => id !== chat || !updates.has(key))
      for (const [key, value] of updates) rows.push([chat, key, value])
    } else if (op === 'delete') {
      if (!Array.isArray(keys) || !keys.length || keys.length > COUNT || !keys.every(validKey)) throw invalid()
      const remove = new Set(keys)
      rows = rows.filter(([id, key]) => id !== chat || !remove.has(key))
    } else throw invalid()
    at = touched(at, [chat])
  }
  if (op === 'forgetChat' && rows.length === state.rows.length && !state.at?.[chat]) return { result: info }
  const next = { expanded, rows, revision: randomUUID(), at }
  const result = usage(next, local)
  if (op === 'write' && (info.readOnly || result.readOnly)) throw coded(409, msg`插件存储已超限：需要 ${result.used}，上限 ${result.limit}。请先删除数据或在插件管理里扩容`, 'quota')
  return { next, result }
}
