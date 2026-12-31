// @ts-check
// 插件写剧情存档 (plans/91; CicaTavern.compaction): the plugins' frames that said they write the story archive, and the
// writing asked of one of them. Kept on this page only: a plugin is here as long as the frame that said so, and again
// once that frame has loaded and says so. What it is given, and whether what it wrote goes in, is the server's
// (engine.mjs compactInput, compactChat); this asks, waits, and ends it with the player's stop, the frame or the chat.
import { frameKeys, frameListens } from '/compat.js'
import { t } from '/i18n.js'
import { pluginRunnable } from '/shared/plugin-state.js'

const refuse = (code, message) => Object.assign(new Error(message), { code })
const PLUGIN = /^plugin:(.+)$/

/**
 * @param host - { api, chat() (the open one), busy(), plugins() (their records as they run now), needs(owner, ability)
 *   (throws when it may not), mayCall(owner) (asks the player the first time), notAllowed(owner) → what to say when not,
 *   tooFew(chat) → why there is nothing to compact, stopCalls(owner, quiet) (its model calls; quiet: what ended them is said by who ended it),
 *   compact({ plugin, by, asApp }) → the archive as the page has it, or throws with a `code` (app.js compactOnce),
 *   chosen() → 谁来写剧情存档 in the settings: a plugin's id, '' for the app, null when the player has not said }
 */
export function initPluginCompaction(host) {
  let writers = [] // { plugin, frame, alive }, the newest last
  const jobs = new Map() // run → { plugin, frame, alive, chatId, by, again, over?, resolve?, reject? }
  let last = 0
  let timer = 0
  // As slash-commands.js: a mark for a frame's window, never the window itself.
  const marks = new WeakMap()
  const markOf = window => {
    if (!marks.has(window)) marks.set(window, {})
    return marks.get(window)
  }

  const recordOf = id => host.plugins().find(one => one.id === id && pluginRunnable(one) && one.uses?.includes('compact')) ?? null
  const writerOf = id => (recordOf(id) ? writers.filter(one => one.plugin === id && one.alive()).pop() : null) ?? null

  /**
   * Who writes it when nobody says: what the settings say; else the plugin installed last of those that do. '' for the
   * app, also when the plugin picked is not there now: no other takes its place.
   */
  function preferred() {
    const chosen = host.chosen()
    if (chosen !== null) return chosen && writerOf(chosen) ? chosen : ''
    return host.plugins().filter(one => writerOf(one.id)).pop()?.id ?? ''
  }

  /** A writing is over before its answer: the plugin hears it, and what it asked of a model ends. */
  function end(run, error, quiet = true) {
    const job = jobs.get(run)
    if (!job || job.over) return
    job.over = error
    if (job.alive()) job.frame.contentWindow.postMessage({ agentTavernCompact: { run, cancel: true } }, '*')
    host.stopCalls(`plugin:${job.plugin}`, quiet)
    job.reject?.(error)
  }
  // No time limit, as a command has none: the player has the stop button. Another chat opened: what the plugin asks now
  // (CicaTavern.chat, a model with the story) is of that one, and no archive of this.
  const sweep = () => {
    for (const [run, job] of [...jobs]) {
      // First: its frame is made again with the chat.
      if (host.chat()?.id !== job.chatId) end(run, refuse('chat-changed', t`对话已切换，什么都没改`), job.by !== 'auto')
      else if (!job.alive() || !recordOf(job.plugin)) end(run, refuse('gone', t`它关掉或重新加载了，没有写完`))
    }
  }

  /**
   * The open chat's archive by a plugin: { base, summary, memory } for POST …/compact, or null when it leaves it to the
   * app. Throws with a `code` when it did not manage.
   * @param {string} id
   * @param {object} [options]
   * @param {string} [options.by] - 'player', 'plugin' or 'auto' (a turn waits for it): who asked for the compaction
   * @param {boolean} [options.again] - 重写这份存档
   * @param {string} [options.nodeId] - the reply to compact at, for a turn that waits
   */
  async function write(id, { by = 'player', again = false, nodeId = '' } = {}) {
    const writer = writerOf(id)
    if (!writer) throw refuse('gone', t`它现在没有在接写剧情存档：可能刚关掉，或还没加载好`)
    const run = ++last
    const job = { ...writer, chatId: host.chat().id, by, again }
    jobs.set(run, job)
    if (!timer) timer = setInterval(sweep, 250)
    try {
      const { base, ...task } = await host.api(`/api/chats/${job.chatId}/compact-input`, { method: 'POST', body: { plugin: id, again, ...(nodeId ? { nodeId } : {}) } })
      // Gone or stopped while the story was fetched.
      sweep()
      const given = await new Promise((resolve, reject) => {
        if (job.over) return reject(job.over)
        Object.assign(job, { resolve, reject })
        job.frame.contentWindow.postMessage({ agentTavernCompact: { run, task: { by, ...task } } }, '*')
      })
      return given && { base, ...given }
    } finally {
      jobs.delete(run)
      if (!jobs.size) timer = /** @type {undefined} */ (clearInterval(timer)) ?? 0
    }
  }

  return {
    /** The plugins that write one now, as they are installed: [{ id, name }]. */
    writers: () => host.plugins().filter(one => writerOf(one.id)).map(({ id, name }) => ({ id, name })),
    preferred,
    /**
     * Once a plugin that is to write it is there, or none is coming: its frame starts with the chat, a moment after a new
     * one is opened. One that never says so (it only calls run(), or failed) is waited for no longer than this.
     */
    async settled(ms = 3000) {
      const chosen = host.chosen()
      if (chosen === '' || !host.plugins().some(one => recordOf(one.id) && (chosen === null || one.id === chosen))) return
      for (const until = Date.now() + ms; !preferred() && Date.now() < until;) await new Promise(done => setTimeout(done, 100))
    },
    write,
    /**
     * 自动压缩: a turn under way waits for the archive (its compact_request; engine.mjs compactBeforeTurn).
     * → whether the plugin gave one. With none, or with what went wrong, the server has the app write it.
     */
    async answer(chatId, { id, nodeId, plugin }) {
      let given = null
      try {
        given = await write(plugin, { by: 'auto', nodeId })
      } catch (error) {
        given = { error: error.message || String(error) }
      }
      // Too late, or that turn is over: the server takes it no more.
      await host.api(`/api/chats/${chatId}/page-request`, { method: 'POST', body: { id, answer: given ?? {} } }).catch(() => {})
      return Boolean(given && !given.error)
    },
    /** The player's stop, or a turn that waits no longer → whether a plugin was writing this chat's. `quiet`: said by who asks. */
    cancel(chatId, quiet = true) {
      const own = [...jobs].filter(([, job]) => job.chatId === chatId)
      for (const [run] of own) end(run, refuse('stopped', t`已停止压缩，什么都没改`), quiet)
      return own.length > 0
    },
    /** Whether `owner` is writing an archive again: what it asks a model with the story is of the story before that archive (frame-api.js). */
    rewriting: owner => [...jobs.values()].some(job => job.again && `plugin:${job.plugin}` === owner),
    // What the frames ask (compat.js installFrameBridge).
    handlers: {
      compactSet({ off }, { card, frame: id, window }) {
        const plugin = PLUGIN.exec(card ?? '')?.[1]
        if (!plugin) throw refuse('failed', t`只有插件能用`)
        const frame = /** @type {HTMLIFrameElement | null} */ (document.querySelector(`iframe[data-frame="${CSS.escape(id)}"]`))
        writers = writers.filter(one => one.alive() && one.frame !== frame)
        if (off || !frame) return null
        const key = frameKeys.get(frame)
        const mark = markOf(window)
        writers.push({ plugin, frame, alive: () => frameListens(frame) && frameKeys.get(frame) === key && marks.get(frame.contentWindow) === mark })
        return null
      },
      /** Only from the frame that was asked. */
      compactAnswer({ run, none, error, code, summary, memory }, { window }) {
        const job = jobs.get(run)
        if (!job?.resolve || job.frame.contentWindow !== window) return
        if (none) job.resolve(null)
        // Its model stopped by the player (the notice of a call stops it) is a stop.
        else if (typeof error === 'string') job.reject(refuse(code === 'stopped' ? 'stopped' : 'failed', error.slice(0, 500)))
        else job.resolve({ summary: String(summary ?? ''), memory: memory ?? null })
      },
      async compactRun(_args, { card }) {
        const plugin = PLUGIN.exec(card ?? '')?.[1]
        if (!plugin) throw refuse('failed', t`只有插件能用`)
        const chat = host.chat()
        if (!chat) throw refuse('no-chat', t`没有打开的对话`)
        if (host.busy()) throw refuse('busy', t`正在生成，稍后再试`)
        if (!chat.compactable) throw refuse('too-few', host.tooFew(chat))
        // Written by the app it is a model called for the plugin, on the player's money.
        const asApp = () => {
          host.needs(card, 'model')
          if (!host.mayCall(card)) throw refuse('not-allowed', host.notAllowed(card))
        }
        const own = writerOf(plugin) ? plugin : ''
        if (!own) asApp()
        const { turns, chars, by } = await host.compact({ plugin: own, by: 'plugin', asApp })
        return { turns, chars, by: by ?? null }
      },
    },
  }
}
