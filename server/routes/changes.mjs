// @ts-check
// 改动和回收站 (server/changes.mjs): the lists, taking one back, everything of one source, and the bin.
// What took part in it is the caller's (http.mjs): the open chat's prefix, whether a reply is being written.
import { msg } from '../i18n.mjs'
import { httpError } from '../store.mjs'

const refuse = (status, code, message) => Object.assign(httpError(status, message), { apiCode: code })
/** 'plugin:<id>', or a kind alone ('player') → { kind, id }. */
const byOf = text => {
  const [, kind, id = ''] = /^([a-z]+)(?::(.*))?$/s.exec(String(text ?? '')) ?? []
  return kind ? { kind, id } : null
}

/**
 * @param changes - createChanges()
 * @param around - ({ records, chatId, only }, work) → what `work` answered, with the chats it concerns followed; `only`: of
 *   the records these keys alone are concerned
 * @param writer - (owner) → { kind, id, name }: whose frame `owner` is
 * @param fromWorkshop - (keys) → those 工坊 → 已安装 holds
 */
export function changeRoutes({ changes, around, writer, fromWorkshop }) {
  /** A record that a plugin or a card names: its own, or as if there were none. */
  async function own(id, owner) {
    const record = await changes.get(id)
    if (typeof owner !== 'string' || !owner) return record
    const who = await writer(owner)
    // Its own undoing too: that can be taken back in its turn.
    if (!record || (record.by.kind !== who.kind && record.by.kind !== 'undo') || record.by.id !== who.id) throw refuse(404, 'not-found', msg`没有这条改动`)
    return record
  }
  const chatOf = body => (typeof body?.chatId === 'string' ? body.chatId : '')
  return [
    // ?by=plugin:<id> or a kind alone; ?owner= as a frame's owner is named; ?limit=
    ['GET', /^\/api\/changes$/, async (_, __, url) => {
      const owner = url.searchParams.get('owner')
      const by = owner ? await writer(owner) : byOf(url.searchParams.get('by'))
      return changes.list({ by, limit: Number(url.searchParams.get('limit')) || 200 })
    }],
    // { conflicts: 'ask' | 'mine' | 'before', chatId (the open chat), owner (a frame's: its own changes only) }.
    // 409 with code 'changed' and `conflicts` when something was changed again since and nobody said which to keep.
    ['POST', /^\/api\/changes\/([\w-]+)\/undo$/, async ([id], body) => {
      const record = await own(id, body?.owner)
      const conflicts = body?.conflicts ?? 'ask'
      // What the player changed since is theirs to give up, not a plugin's.
      if (body?.owner && conflicts === 'before') throw refuse(400, 'invalid', msg`玩家后来改过的，插件不能盖掉：conflicts 只能是 'ask' 或 'mine'`)
      return around({ records: [record].filter(Boolean), chatId: chatOf(body) }, () => changes.undo(id, { conflicts }))
    }],
    ['POST', /^\/api\/changes\/undo-all$/, async (_, body) => {
      const by = byOf(body?.by)
      if (!by?.id) throw httpError(400, msg`要撤销谁的改动？`)
      return around({ records: await changes.list({ by, limit: 2000 }), chatId: chatOf(body) }, () => changes.undoAll(by))
    }],
    ['GET', /^\/api\/trash$/, async () => {
      const bin = await changes.trash()
      // Deleted in its own window, 已安装 still has it: back, it is the workshop's as before, updates and all.
      const held = new Set(await fromWorkshop(bin.flatMap(entry => entry.items.filter(item => item.workshop).map(item => item.key))))
      return bin.map(entry => ({ ...entry, items: entry.items.map(({ workshop, ...item }) => ({ ...item, ...(workshop && !held.has(item.key) ? { workshop } : {}) })) }))
    }],
    ['POST', /^\/api\/trash\/([\w-]+)\/restore$/, async ([id], body) => {
      const record = await own(id)
      // What else the record did stays (changes.mjs restore).
      const only = record?.items.filter(item => item.op === 'delete').map(item => item.key)
      return around({ records: [record].filter(Boolean), chatId: chatOf(body), only }, () => changes.restore(id))
    }],
    ['DELETE', /^\/api\/trash\/([\w-]+)$/, ([id]) => changes.purge(id)],
    // 清空
    ['DELETE', /^\/api\/trash$/, async () => {
      const bin = await changes.trash()
      for (const { id } of bin) await changes.purge(id)
      return { removed: bin.length }
    }],
  ]
}
