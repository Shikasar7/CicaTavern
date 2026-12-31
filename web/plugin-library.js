// @ts-check
// What a plugin may do across cards and chats (CicaTavern.navigation, .library, .ui.open): read the lists, go somewhere,
// open one of the app's windows, put cards in order. Asked by its overlay (web/plugin-overlays.js) and by its other
// frames (web/app.js pluginReach). Listed when it is installed and on from then; the player turns them off in its 权限.
import { t } from '/i18n.js'
import { pluginRunnable } from '/shared/plugin-state.js'
import { DIRECT_CARD } from '/shared/basic.js'
import { REACH_NEEDS } from '/shared/th-api.js'

export const LIBRARY_CODES = ['navigationRead', 'navigationSwitch', 'appUi', 'libraryEdit']
const GESTURE = new Set(['openCard', 'openChat', 'screen', 'updateCard', 'renameChat', 'dialog'])
export const wantsGesture = method => GESTURE.has(method)
const storage = 'cicatavern.overlay.'
export const keyFor = id => storage + id
/** The plugin as it is now: its overlay is made anew for another version, or when what it may do changes. */
export const stamp = p => JSON.stringify([p.updatedAt, p.installedAt, p.workshopPrint, p.uses])
export const read = (key, fallback) => {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
}
export const textOf = (s, limit) => {
  if (typeof s !== 'string' || !s.trim() || s.length > limit) throw new Error('INVALID_TEXT')
  return s.trim()
}
const ROWS_KEPT = 3000 // ms the list of chats is read once for

// Re-encode pixels; never hand a plugin the card file behind a thumbnail URL.
async function thumbnail(card, url) {
  if (!card?.hasAvatar) return null
  const image = new Image()
  image.src = url(card)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 96
  const side = Math.min(image.naturalWidth, image.naturalHeight)
  canvas.getContext('2d').drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) * .18, side, side, 0, 0, 96, 96)
  return canvas.toDataURL('image/png')
}

/** @param options.chosen - (plugin id) → whether the player has turned anything of it off or on in its 权限 (kept by the server). */
export function initLibrary({ api, plugins, chosen, cards, current, pending, select, avatarThumb, screens, editCard, rename }) {
  const recentKey = storage + 'visits'
  const history = read(recentKey, [])
  let visits = Array.isArray(history) ? history.filter(id => typeof id === 'string').slice(0, 64) : []

  // ─── what the player lets it do ───
  // On as it was installed; turned off in the plugin's 权限 (web/plugin-permissions.js), it is not in `uses`.
  /**
   * Before this version each browser asked for these four by itself and kept the ticks (`grants`, given to the plugin as
   * `version` says it was). One left without a tick is turned off, once, for every page of this server; until the server
   * has it, it counts as off here. Where the player has chosen in the plugin's 权限 since, that is the newer word.
   */
  function unticked(plugin) {
    const saved = read(keyFor(plugin.id), {})
    if (typeof saved.version !== 'string' || !Array.isArray(saved.grants)) return []
    try {
      const asked = JSON.parse(saved.version)[3]
      return LIBRARY_CODES.filter(code => asked.includes(code) && !saved.grants.includes(code))
    } catch {
      return []
    }
  }
  const carrying = new Set()
  async function carry(plugin) {
    if (carrying.has(plugin.id) || !Array.isArray(read(keyFor(plugin.id), {}).grants)) return
    carrying.add(plugin.id)
    try {
      const saved = read(keyFor(plugin.id), {})
      const codes = chosen(plugin.id) && saved.carrying !== true ? [] : unticked(plugin)
      // Said before the first is told: cut off between two of them, the rest go the next time, though the server has some.
      if (codes.length) localStorage.setItem(keyFor(plugin.id), JSON.stringify({ ...saved, carrying: true }))
      for (const code of codes) {
        if (plugin.uses?.includes(code)) await api(`/api/plugins/${plugin.id}/abilities`, { method: 'PUT', body: { code, on: false } })
      }
      const { version: _version, grants: _grants, carrying: _carrying, ...place } = read(keyFor(plugin.id), {})
      localStorage.setItem(keyFor(plugin.id), JSON.stringify(place))
    } catch {
      // Not told the server: tried again the next time the plugins are read.
    }
    carrying.delete(plugin.id)
  }
  const can = (plugin, code) => Boolean(plugin.uses?.includes(code)) && !unticked(plugin).includes(code)
  /** What browsers kept of all of them (a plugin switched off too) told to the server. */
  const refresh = () => { for (const plugin of plugins()) carry(plugin) }
  refresh()

  // ─── the lists ───
  let rows = null
  let rowsAt = 0
  function cardIndex() {
    const result = new Map(cards().filter(c => !c.archived || c.id === current().cardId).map(c => [c.id, c]))
    result.set(DIRECT_CARD, { id: DIRECT_CARD, name: t`直连对话` })
    return result
  }
  async function summaries() {
    if (!rows || Date.now() - rowsAt > ROWS_KEPT) {
      const request = api('/api/chats').then(list => list.map(({ id, cardId, title, updatedAt, turns }) =>
        ({ id, cardId, title, updatedAt, turns })))
      rows = request
      rowsAt = Date.now()
      request.catch(() => { if (rows === request) rows = null })
    }
    const found = await rows
    const known = cardIndex()
    return found.filter(row => known.has(row.cardId)).map(row => ({ ...row }))
  }

  /**
   * One of REACH_NEEDS' methods, its ability already seen to. → its value; `{ after }` for one that leaves this place,
   * run once the plugin has its answer. Refusals are codes (NOT_FOUND, STALE, BUSY…).
   * @param valid - whether who asked is still there.
   */
  async function execute(plugin, method, args, valid) {
    const { name } = plugin
    const [value, change] = args
    if (method === 'current') return current()
    if (method === 'cards') return [...cardIndex().values()].map(({ id, name, group = '', favorite, pinned }) =>
      ({ id, name, group, favorite: Boolean(favorite), pinned: Boolean(pinned) }))
    if (method === 'avatar') return thumbnail(cardIndex().get(value), avatarThumb).catch(() => null)
    if (method === 'chats' || method === 'recent') {
      const found = await summaries()
      if (method === 'chats') return value?.cardId == null ? found : found.filter(row => row.cardId === value.cardId)
      const rank = new Map(visits.map((id, i) => [id, i]))
      const limit = Number.isInteger(value?.limit) ? Math.max(0, Math.min(512, value.limit)) : 64
      return found.sort((a, b) => (rank.get(a.id) ?? 99) - (rank.get(b.id) ?? 99)).slice(0, limit)
    }
    if (method === 'screen') {
      if (typeof value !== 'string' || !Object.prototype.hasOwnProperty.call(screens, value)) throw new Error('UNKNOWN_SCREEN')
      if (value === 'memory' && !current().chatId) throw new Error('NO_CHAT')
      return { after: screens[value] }
    }

    if (pending()) throw new Error('BUSY')
    const row = method === 'openChat' || method === 'renameChat' ? (await summaries()).find(c => c.id === value) : null
    if (!valid() || pending()) throw new Error('STALE')
    const card = cardIndex().get(row?.cardId ?? value)
    if (!card || ((method === 'openChat' || method === 'renameChat') && !row)) throw new Error('NOT_FOUND')
    if (method === 'openCard' || method === 'openChat') return { after: () => select(card.id, row?.id ?? '') }
    if (method === 'renameChat') {
      const title = textOf(change, 80)
      if (!confirm(t`插件「${name}」要将「${card.name}」的对话「${row.title}」改名为「${title}」。允许吗？`)) return false
      if (!valid()) throw new Error('STALE')
      await rename(row.id, title)
      rows = null
      return true
    }
    if (method === 'updateCard') {
      if (card.id === DIRECT_CARD || !change || typeof change !== 'object') throw new Error('INVALID_CARD')
      const patch = {}, lines = []
      for (const [key, setting] of Object.entries(change)) {
        if (key === 'group' && typeof setting === 'string' && setting.length <= 40) {
          // As the server keeps it (server/cards.mjs cleanGroup): the player is asked about the name the group will have.
          patch.group = setting.replace(/\s+/g, ' ').trim().slice(0, 30)
          lines.push(patch.group ? t`移到分组「${patch.group}」` : t`移出分组`)
        } else if (key === 'favorite' && typeof setting === 'boolean') {
          patch.favorite = setting
          lines.push(setting ? t`收藏` : t`取消收藏`)
        } else if (key === 'pinned' && typeof setting === 'boolean') {
          patch.pinned = setting
          lines.push(setting ? t`置顶` : t`取消置顶`)
        } else throw new Error('INVALID_CHANGE')
      }
      if (!lines.length) throw new Error('INVALID_CHANGE')
      if (!confirm(t`插件「${name}」要调整角色卡「${card.name}」：${lines.join(t`、`)}。允许吗？`)) return false
      if (!valid()) throw new Error('STALE')
      await editCard(card.id, patch)
      return true
    }
    throw new Error('UNKNOWN_METHOD')
  }

  /** A plugin's frame (not its overlay) asks for one of them. */
  async function reach(plugin, method, args, { clicked, valid }) {
    const need = REACH_NEEDS[method]
    if (!need || !Array.isArray(args)) throw new Error('UNKNOWN_METHOD')
    if (!valid()) throw new Error('STALE')
    if (!can(plugin, need)) throw new Error('NOT_ALLOWED')
    if (wantsGesture(method) && !clicked) throw new Error('NEED_GESTURE')
    return execute(plugin, method, args, valid)
  }

  return {
    can, execute, reach, refresh,
    /** Read the chats anew the next time. */
    forget: () => { rows = null },
    visit(id) {
      rows = null
      if (!id || visits[0] === id || !plugins().some(plugin => pluginRunnable(plugin) && can(plugin, 'navigationRead'))) return
      visits = [id, ...visits.filter(other => other !== id)].slice(0, 64)
      try { localStorage.setItem(recentKey, JSON.stringify(visits)) } catch {}
    },
  }
}
