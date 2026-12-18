// Private part of a plugin's frame-storage snapshot. Never included in the localStorage bridge.
// Rows are [chatId, key, value] tuples; no user key is treated as a property path.
import { randomUUID } from 'node:crypto'
import { httpError } from './store.mjs'
import { msg } from './i18n.mjs'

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

export function usage(state, local, base) {
  const batch = state.rows.length ? size(state.rows) : 0
  const limit = state.expanded ? 5_000_000 : base
  const used = local + batch
  return { revision: state.revision, expanded: state.expanded, local, batch, used, limit, remaining: Math.max(0, limit - used), readOnly: used > limit }
}

// Only the host supplies admin. No operation in a frame can choose a different plugin/chat or grant space.
export function operate(state, local, base, chat, request, admin) {
  const info = usage(state, local, base)
  const { op, revision, entries, keys, after = '', prefix = '' } = request ?? {}
  if (revision !== undefined && revision !== info.revision) throw coded(409, msg`插件数据已变，请重新读取后再试`, 'conflict')
  if (op === 'usage') return { result: info }
  let rows = state.rows
  let expanded = state.expanded
  if (admin) {
    if (op === 'export') return { result: { ...info, rows } }
    if (op === 'clear') rows = []
    else if (op === 'grant' && typeof request.expanded === 'boolean') expanded = request.expanded
    else if (op === 'forgetChat') rows = rows.filter(([id]) => id !== chat)
    else throw invalid()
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
      return { result: { revision: info.revision, entries: page, next: list.length > page.length ? page.at(-1)[0] : null } }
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
  }
  if (op === 'forgetChat' && rows.length === state.rows.length) return { result: info }
  const next = { expanded, rows, revision: randomUUID() }
  const result = usage(next, local, base)
  if (op === 'write' && (info.readOnly || result.readOnly)) throw coded(409, msg`插件存储已超限：需要 ${result.used}，上限 ${result.limit}。请先删除数据或在插件管理里扩容`, 'quota')
  return { next, result }
}
