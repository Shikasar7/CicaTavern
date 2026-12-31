// @ts-check
// 插件互通 (CicaTavern.plugins, plans/80 第三段): one plugin tells the others something, or asks one of them and gets its
// answer. The page only passes it on and says who it is from: nothing of a plugin's storage or permissions is lent to
// another, and what a plugin asked for is done, or not, by its own code with its own permissions.
import { frameKeys, frameListens } from '/compat.js'
import { t } from '/i18n.js'

export const INTEROP = Object.freeze({
  data: 1_000_000, // characters of JSON in one message or answer
  perMinute: 600, // messages and requests of one plugin
  wait: 10_000, // for an answer, unless the one asking says how long
  waitMost: 600_000,
  handler: 3000, // for the other plugin's code to come up and say it answers
})
const refuse = (message, code) => Object.assign(new Error(message), { code })

/** The item a plugin is known by to others: the workshop's (author.name) where it came from there, else its file's own release.id. */
const itemOf = plugin => plugin.workshopItem || plugin.release?.id || ''
const cardOf = plugin => ({ id: plugin.id, name: plugin.name, item: itemOf(plugin) })
const provides = (plugin, type) => (plugin.provides ?? []).some(one => one.type === type)

/**
 * @param {object} options
 * @param {() => any[]} options.plugins - () the plugins here that are on and may run, as they are listed.
 * @param {(id: string, message: object) => void} options.tellOverlay - (plugin id, message): to its overlay, if it has one open.
 */
export function initInterop({ plugins, tellOverlay }) {
  const ownerOf = plugin => `plugin:${plugin.id}`
  const open = () => plugins().filter(plugin => plugin.uses?.includes('plugins'))
  const self = card => plugins().find(plugin => ownerOf(plugin) === card)
  // `alive`: said by a plugin's overlay for itself, which is no frame of these.
  const alive = one => one.alive ? one.alive() : frameListens(one.frame) && frameKeys.has(one.frame) && one.frame.contentWindow === one.window
  const framesOf = plugin => [.../** @type {NodeListOf<HTMLIFrameElement>} */ (document.querySelectorAll(`iframe[data-card="${CSS.escape(ownerOf(plugin))}"]`))].filter(frame => frameListens(frame) && frameKeys.has(frame))
  const said = data => {
    let text
    try {
      text = JSON.stringify(data ?? null) ?? 'null'
    } catch {
      throw refuse(t`发给别的插件的数据要能转成 JSON`, 'invalid')
    }
    if (text.length > INTEROP.data) throw refuse(t`发给别的插件的数据太大了，一次最多 ${INTEROP.data} 个字符`, 'too-big')
    return JSON.parse(text)
  }

  // A plugin's messages in the last minute: two that answer each other's news with news of their own stop here.
  const sent = new Map()
  function count(card) {
    const now = Date.now()
    const times = (sent.get(card) ?? []).filter(at => now - at < 60_000)
    sent.set(card, times)
    if (times.length >= INTEROP.perMinute) throw refuse(t`这个插件给别的插件发得太快了，每分钟最多 ${INTEROP.perMinute} 次`, 'too-many')
    times.push(now)
  }

  // owner → type → { frame, window }: the frame that answers, the last one to say so.
  const handlers = new Map()
  const handlerOf = (plugin, type) => {
    const own = handlers.get(ownerOf(plugin))
    const one = own?.get(type)
    if (one && !alive(one)) own.delete(type)
    return one && alive(one) ? one : null
  }

  // What was asked and is not answered yet: id → { by, to, type, data, from, until, handler?, settle }.
  const asked = new Map()
  let last = 0
  let timer = 0
  const settle = (id, error, value) => {
    const one = asked.get(id)
    if (!one) return
    asked.delete(id)
    if (!asked.size) timer = /** @type {undefined} */ (clearInterval(timer)) ?? 0
    error ? one.reject(error) : one.resolve(value)
  }
  function deliver(id, one) {
    const handler = handlerOf(one.to, one.type)
    if (!handler) return
    one.handler = handler
    handler.window.postMessage({ agentTavernPlugins: { ask: id, type: one.type, data: one.data, from: one.from } }, '*')
  }
  function sweep() {
    const now = Date.now()
    for (const [id, one] of [...asked]) {
      if (!alive(one.by)) settle(id, refuse('gone', 'gone'))
      else if (!open().some(plugin => plugin.id === one.to.id)) settle(id, refuse(t`插件「${one.to.name}」关掉了，没有回应`, 'unavailable'))
      else if (now >= one.until) settle(id, refuse(t`插件「${one.to.name}」没有在时限内回应`, 'timeout'))
      else if (one.handler ? !alive(one.handler) : now >= one.handlerUntil) settle(id, refuse(t`插件「${one.to.name}」现在没有代码能回应「${one.type}」`, 'no-handler'))
    }
  }

  /** The one meant by `to`: its id, the item it is (with its author or without). */
  function find(to, type, card) {
    const others = open().filter(plugin => ownerOf(plugin) !== card)
    const named = [plugin => plugin.id === to, plugin => itemOf(plugin) === to, plugin => Boolean(plugin.workshopItem) && plugin.workshopItem.split('.').slice(1).join('.') === to]
    const found = to ? named.map(test => others.filter(test)).find(list => list.length) ?? [] : []
    if (!found.length) throw refuse(t`没有开着这个插件：${to}`, 'unavailable')
    const able = found.filter(plugin => provides(plugin, type))
    if (!able.length) throw refuse(t`插件「${found[0].name}」没有提供「${type}」`, 'not-provided')
    if (able.length > 1) throw refuse(t`有几个开着的插件都叫 ${to}，用 plugins.list() 里的 id 指明是哪一个`, 'ambiguous')
    return able[0]
  }

  return {
    pluginsList: (_args, { card }) => open().filter(plugin => ownerOf(plugin) !== card).map(plugin => ({
      ...cardOf(plugin),
      version: plugin.release?.version ?? plugin.fileVersion ?? '',
      provides: (plugin.provides ?? []).map(({ type, about }) => ({ type, about })),
    })),
    pluginsEmit({ type, data }, { card }) {
      const plugin = self(card)
      const name = String(type ?? '')
      if (!plugin || !provides(plugin, name)) throw refuse(t`插件文件的 provides 里没有写「${name}」，没有发出`, 'not-provided')
      const body = said(data)
      count(card)
      for (const other of open()) {
        if (other.id === plugin.id) continue
        const news = { type: name, data: body, from: cardOf(plugin) }
        for (const frame of framesOf(other)) frame.contentWindow.postMessage({ agentTavernPlugins: news }, '*')
        tellOverlay(other.id, news)
      }
    },
    pluginsHandle({ type, on }, { card, frame, window }) {
      const plugin = self(card)
      const name = String(type ?? '')
      const own = handlers.get(card) ?? new Map()
      const by = { frame: document.querySelector(`iframe[data-frame="${CSS.escape(frame)}"]`), window }
      if (!on) {
        if (own.get(name)?.frame === by.frame) own.delete(name)
        return
      }
      if (!plugin || !provides(plugin, name)) throw refuse(t`插件文件的 provides 里没有写「${name}」，别的插件问不到`, 'not-provided')
      handlers.set(card, own.set(name, by))
      // Those that asked before this code was up.
      for (const [id, one] of asked) if (!one.handler && one.to.id === plugin.id && one.type === name) deliver(id, one)
    },
    pluginsAsk({ to, type, data, timeout }, { card, frame, window, alive: own }) {
      const plugin = self(card)
      const name = String(type ?? '')
      if (!plugin) throw refuse(t`只有插件能用这个`, 'unavailable')
      const target = find(String(to ?? ''), name, card)
      const body = said(data)
      count(card)
      const now = Date.now()
      const wait = Number.isFinite(timeout) && timeout > 0 ? Math.min(timeout, INTEROP.waitMost) : INTEROP.wait
      return new Promise((resolve, reject) => {
        const id = ++last
        const by = { frame: document.querySelector(`iframe[data-frame="${CSS.escape(frame)}"]`), window, alive: own }
        const one = { by, to: target, type: name, data: body, from: cardOf(plugin), until: now + wait, handlerUntil: now + INTEROP.handler, resolve, reject }
        asked.set(id, one)
        if (!timer) timer = setInterval(sweep, 250)
        deliver(id, one)
      })
    },
    /** What the other plugin's code answered; only from the frame that was asked. */
    pluginsAnswer({ ask, none, error, value }, { window }) {
      const one = asked.get(ask)
      if (!one || one.handler?.window !== window) return
      if (none) {
        // Its listener is gone (that page loaded again): the one that comes up next is asked, while there is time.
        handlers.get(ownerOf(one.to))?.delete(one.type)
        one.handler = null
      } else if (typeof error === 'string') settle(ask, refuse(error.slice(0, 500) || t`插件「${one.to.name}」没有做成`, 'failed'))
      else {
        try {
          settle(ask, null, said(value))
        } catch (problem) {
          settle(ask, problem)
        }
      }
    },
  }
}
