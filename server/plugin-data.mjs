// 多端同步 of what plugins store (plans/91 sync3 3.4): as items of server/sync/, read out of and written into the two
// files each plugin has (frame-storage.mjs). Three types of item:
//   pdata:<name>          what it keeps for all chats (scope: 'plugin'): { rows: { key: value }, expanded?: true }
//   pdata:<name>.<chat>   what it keeps for one chat: { rows }. Goes with that chat, and only where the chat is.
//   plocal:<name>         its localStorage: { data }. Only for a plugin from the workshop: that of any other goes as the
//                         frames' (items.mjs 'frame'), whose file is named by the plugin's id.
// `name` stands for the plugin on both devices. One from the workshop has another id on each it was installed on, so it
// goes by its source and item there; and every plugin by its id, which is the same where it came with a sync or a
// backup (a backup does not take what the workshop knows of it). The two devices tell each other all the names of
// theirs, and the one that answers picks one for each plugin both have (agree). Kept by one of them only, it stays
// where it is until the other has the plugin too.
import { createHash } from 'node:crypto'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { pluginsOf } from './plugins.mjs'
import { canonical, sha } from './sync/parts.mjs'
import { isOfficial } from './workshop/format.mjs'

const KEY = /^(?:(pdata):([0-9a-f]{40})(?:\.([a-zA-Z0-9_-]{1,64}))?|(plocal):([0-9a-f]{40}))$/
const NAME = /^[0-9a-f]{40}$/
const ALL_CHATS = '*'
const DOCS_MS = 10_000
const nameOf = (...parts) => createHash('sha256').update(parts.join('\n')).digest('hex').slice(0, 40)

/** A key's plugin and chat: { type, name, chat }, null when it is not one of a plugin's. */
export function dataKey(key) {
  const found = KEY.exec(String(key))
  return found && { type: found[1] ?? found[4], name: found[2] ?? found[5], chat: found[3] ?? '' }
}
export const isPluginData = key => /^(pdata|plocal):/.test(key)
/** The chat what a plugin keeps goes with, as its key; '' for what goes with none. */
export const chatOfData = key => {
  const chat = dataKey(key)?.chat
  return chat ? `chat:${chat}` : ''
}

/**
 * @param options.store - createStore()
 * @param options.frameStorage - createFrameStorage()
 * @param options.workshopIds - async () → the workshop's localIds(): which plugins are its, and which item each is.
 */
export function createPluginData({ store, frameStorage, workshopIds }) {
  const ownerOf = plugin => `plugin:${plugin.id}`

  /**
   * The plugins here: [{ id, label, names, workshop, since }]. `names`: the one it has from the workshop first. None while
   * the list of them cannot be read (the sync says so of 'globals'): what they keep stays, and the rest goes as ever.
   */
  async function here() {
    const { items, sources } = await workshopIds()
    return pluginsOf(await store.getGlobalScripts().catch(() => ({}))).map(plugin => {
      const item = items.get(`plugin|${plugin.id}`)
      const source = sources.get(`plugin|${plugin.id}`)
      return {
        id: plugin.id,
        label: plugin.name,
        workshop: Boolean(item),
        // An item goes from the one official source to the other with its rating.
        names: [...(item ? [nameOf('ws', isOfficial(source) ? 'official' : source, item)] : []), nameOf('file', plugin.id)],
        since: Date.parse(plugin.installedAt) || 0,
      }
    })
  }
  const named = async (name, plugins = null) => (plugins ?? (await here())).find(plugin => plugin.names.includes(name)) ?? null
  const chatHere = chat => stat(path.join(store.dirs.chats, `${chat}.json`)).then(info => info.isFile(), () => false)

  /** What the other device is told of the plugins here: the names of each. */
  const names = async () => (await here()).map(plugin => plugin.names)
  /**
   * The plugins both devices have, `theirs` being the other's `names`: Map(the name each goes by → { local }), `local`
   * when its localStorage goes as plocal. Asked on one device of the two, or they might pick differently.
   */
  async function agree(theirs) {
    const left = (Array.isArray(theirs) ? theirs : []).filter(list => Array.isArray(list) && list.every(name => NAME.test(name)))
    const mine = await here()
    const out = new Map()
    // By the workshop's names first: a plugin put in again here from the workshop is not the one its old copy is there.
    for (const which of [plugin => plugin.workshop && plugin.names[0], plugin => plugin.names.at(-1)]) {
      for (const plugin of [...mine]) {
        const name = which(plugin)
        const at = name ? left.findIndex(list => list.includes(name)) : -1
        if (at < 0) continue
        out.set(name, { local: plugin.workshop || left[at].length > 1 })
        left.splice(at, 1)
        mine.splice(mine.indexOf(plugin), 1)
      }
    }
    return out
  }
  /** All of them, as if the other device had the same: what changed here (index.mjs digest). */
  const all = async () => agree(await names())

  // A plugin's batches by chat: id → { stamp, chats: Map(chat → { hash, began, at, doc }) }. A file of megabytes is not
  // read again for each of its chats. An empty chat has `hash` null. `doc`: only for a while, or they would stay in memory.
  const cache = new Map()
  const none = error => {
    if (error.code === 'ENOENT') return null
    throw error
  }
  async function chatsOf(plugin, { docs = false } = {}) {
    const info = await stat(frameStorage.filesOf(ownerOf(plugin)).batch).catch(none)
    if (!info) return new Map()
    const stamp = [info.size, info.mtimeMs, info.ctimeMs, info.ino].join('|')
    const known = cache.get(plugin.id)
    if (known?.stamp === stamp && (known.docs || !docs)) return known.chats
    const batch = await frameStorage.batches(ownerOf(plugin))
    const byChat = new Map(Object.keys(batch?.at ?? {}).map(chat => [chat, []]))
    for (const [chat, key, value] of batch?.rows ?? []) byChat.get(chat).push([key, value])
    const chats = new Map([...byChat].map(([chat, rows]) => {
      const expanded = chat === ALL_CHATS && batch.expanded
      const doc = rows.length || expanded ? { rows: Object.fromEntries(rows), ...(expanded ? { expanded: true } : {}) } : null
      return [chat, { hash: doc && sha(canonical(doc)), began: batch.at[chat][0], at: batch.at[chat][1], doc }]
    }))
    clearTimeout(known?.timer)
    const entry = { stamp, chats, docs: true }
    entry.timer = setTimeout(() => {
      entry.docs = false
      for (const one of chats.values()) delete one.doc
    }, DOCS_MS)
    entry.timer.unref?.()
    cache.set(plugin.id, entry)
    return chats
  }

  async function localOf(plugin) {
    const info = await stat(frameStorage.filesOf(ownerOf(plugin)).local).catch(none)
    return info && { data: Object.fromEntries(await frameStorage.local(ownerOf(plugin))), at: Math.round(info.mtimeMs) }
  }

  /**
   * What there is of the plugins `agreed` on: { keys, damaged: [key], plugins }. `damaged`: the ones whose batches cannot
   * be read, all of whose data stays out. `plugins`: here(), to give `look` with each of the keys, or it asks anew.
   */
  async function keys(agreed) {
    const plugins = await here()
    const out = { keys: [], damaged: [], plugins }
    for (const plugin of plugins) {
      const name = plugin.names.find(one => agreed.has(one))
      if (!name) continue
      try {
        for (const [chat, { hash }] of await chatsOf(plugin)) if (hash) out.keys.push(chat === ALL_CHATS ? `pdata:${name}` : `pdata:${name}.${chat}`)
      } catch {
        out.damaged.push(`pdata:${name}`)
        continue
      }
      if (agreed.get(name).local) out.keys.push(`plocal:${name}`)
    }
    return out
  }
  /** The ids of those among `agreed` whose localStorage goes as plocal: it does not go as the frames' too. */
  const localIds = async agreed => (await here()).filter(plugin => plugin.names.some(name => agreed.get(name)?.local)).map(plugin => plugin.id)

  /** One item as it is here: { hash, at, label, chat }, null for none. */
  async function look(key, plugins = null) {
    const { type, name, chat } = dataKey(key)
    const plugin = await named(name, plugins)
    if (!plugin) return null
    if (type === 'plocal') {
      const kept = await localOf(plugin)
      return kept && { hash: sha(canonical({ data: kept.data })), at: kept.at, label: plugin.label, chat }
    }
    const kept = (await chatsOf(plugin)).get(chat || ALL_CHATS)
    return kept?.hash ? { hash: kept.hash, at: kept.at, label: plugin.label, chat } : null
  }
  /**
   * Since when the plugin keeps this here, null when it never did. Something agreed on with another device before that
   * was not deleted: the plugin was uninstalled and put in again, its damaged file set aside, the chat deleted and back.
   */
  async function began(key, plugins = null) {
    const { type, name, chat } = dataKey(key)
    const plugin = await named(name, plugins)
    if (!plugin) return null
    if (type === 'plocal') return (await localOf(plugin)) ? plugin.since : null
    return (await chatsOf(plugin)).get(chat || ALL_CHATS)?.began ?? null
  }
  /** An item's document, null for none. */
  async function read(key) {
    const { type, name, chat } = dataKey(key)
    const plugin = await named(name)
    if (!plugin) return null
    if (type === 'plocal') {
      const kept = await localOf(plugin)
      return kept && { data: kept.data }
    }
    return (await chatsOf(plugin, { docs: true })).get(chat || ALL_CHATS)?.doc ?? null
  }
  /**
   * `doc` in the place of what is here, in the plugin's own turn: what it saves meanwhile waits, and finds a new revision.
   * `still()`: asked last. → false when that says no, or the plugin or the chat is not here any more.
   */
  async function write(key, doc, { still, when = 0 }) {
    const { type, name, chat } = dataKey(key)
    const plugin = await named(name)
    if (!plugin) return false
    const check = async () => (!chat || (await chatHere(chat))) && still()
    if (type === 'plocal') return frameStorage.takeLocal(ownerOf(plugin), doc.data, { when, check })
    return frameStorage.takeRows(ownerOf(plugin), chat || ALL_CHATS, { rows: doc.rows ?? {}, ...(chat ? {} : { expanded: doc.expanded === true }) }, { when, check })
  }
  /** Whether a key's plugin (and its chat) is here to be written to. */
  const canTake = async key => {
    const { name, chat } = dataKey(key)
    return Boolean(await named(name)) && (!chat || (await chatHere(chat)))
  }

  return { here, names, agree, all, keys, localIds, look, began, read, write, canTake }
}
