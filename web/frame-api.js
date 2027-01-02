// CicaTavern.model, .chat and the writing half of .memory (plans/84), as the page answers them for a card's or a plugin's
// frame: who may, how many calls at once, and what the page shows after. What they do is the server's
// (server/plugin-api.mjs). A refusal says which it is in `code`.
import { modelQueue, AT_ONCE, A_MINUTE } from '/model-queue.js'
import { t } from '/i18n.js'
import { loadCatalog, watchModels } from '/model-catalog.js'
import { pluginRunnable } from '/shared/plugin-state.js'
import { LIBRARY_READS, LIBRARY_WRITES } from '/shared/th-api.js'

const refuse = (code, message) => Object.assign(new Error(message), { code })
/** A changed thing as a frame is told of it: 'persona:<id>' → { kind, id, name }. */
const itemOf = (key, label) => {
  const [kind, id = ''] = String(key).split(':')
  return { kind, id, name: label }
}
const WHAT = { 'chat.info': 'info', 'chat.messages': 'messages', 'model.list': 'models', 'model.budget': 'budget' }

/**
 * @param host - { api, el, toast, chat() (the open one), plugin(owner) → its record or null, mayCall(owner) → bool (asks the
 *   player the first time), notAllowed(owner) → what to say when not, models() ([{ id, label, group }]), stream(chatId, body, signal, onDelta) → the done event,
 *   writers(context) (whose code asks, kept with what it writes), busy() (a reply being written), reload(chatId, nodeId) (the open chat read again,
 *   at another version of its latest reply),
 *   callFrame(controller, frame) (the call ends with its frame), changed() (the plugins' records, read again),
 *   rewriting(owner) (it is writing the latest archive again: a model is given the story before that one, plugin-compaction.js),
 *   undone(answer) (a change was taken back: the page's lists and the open chat follow), injectsAs(context) (whose the frame's injections are), library(method, args, context)
 *   (the player's presets, personas, cards, lorebooks: web/library-api.js) }
 * @returns { answer(args, context), pick(plugin) → { label }, null or { kept: true }, stopAll(owner?, quiet?) }
 */
export function initFrameApi(host) {
  const { submit, calls, quota, recheck } = modelQueue()
  let picking = null

  const chatOr = () => host.chat() ?? (() => { throw refuse('no-chat', t`没有打开的对话`) })()
  const ask = async (chat, plugin, what, args, more = {}) => host.api(`/api/chats/${chat.id}/frame-api`, { method: 'POST', body: { what, args, ...(plugin ? { plugin: plugin.id } : {}), ...more } })

  function limitError(code) {
    if (code === 'busy') return refuse(code, t`同时最多调用 ${AT_ONCE} 次模型，等一次写完再试`)
    if (code === 'too-many') return refuse(code, t`一分钟最多调用 ${A_MINUTE} 次模型`)
    if (code === 'stopped') return refuse(code, t`已停止`)
    return refuse(code, t`这个 id 正在用`)
  }

  async function generate(args, { card: owner, frame, window: source, preparation, extension, overlay }, plugin) {
    const chat = chatOr()
    const queue = args.queue === true
    if (args.queue !== undefined && typeof args.queue !== 'boolean') throw refuse('invalid', 'queue: boolean')
    if (queue && overlay) throw refuse('unavailable', 'queue: unsupported in overlay')
    if (!String(args.prompt ?? '').trim()) throw refuse('invalid', t`prompt 不能为空`)
    if (preparation?.aborted) throw limitError('stopped')
    if (!(extension && preparation) && !host.mayCall(owner)) throw refuse('not-allowed', host.notAllowed(owner))
    if (host.chat()?.id !== chat.id) throw refuse('chat-changed', t`对话已切换`)
    const id = String(args.id || '').slice(0, 100)
    if (!id) throw limitError('invalid')
    const key = `${owner}\n${id}`
    const controller = new AbortController()
    const cancel = () => controller.abort()
    const tip = chat.replyTip
    const last = chat.path.at(-1)?.id
    const again = host.rewriting(owner)
    function check() {
      const current = host.chat()
      if (current?.id !== chat.id || current.replyTip !== tip || current.path.at(-1)?.id !== last ||
          current.model !== chat.model || again !== host.rewriting(owner)) {
        throw refuse('chat-changed', t`对话或分支已切换，本次模型调用已取消`)
      }
      if (preparation?.aborted || (frame && !host.listens(frame, source))) throw limitError('stopped')
      if (plugin) {
        const live = host.plugin(owner)
        if (!pluginRunnable(live)) throw refuse('unavailable', t`插件不可用，请重新打开`)
        if (!live.uses?.includes('model')) throw refuse('not-allowed', host.notAllowed(owner))
      }
      if (!extension && !host.allowed(owner)) throw refuse('not-allowed', host.notAllowed(owner))
    }
    let selection
    async function capture() {
      const saving = host.savingGrant(owner)
      const { value } = await host.api(`/api/chats/${chat.id}/frame-api`, {
        method:'POST', signal:controller.signal,
        body:{ what:'queueTarget', args:{ model:args.model, maxTokens:args.maxTokens, tip }, ...(plugin ? { plugin:plugin.id } : {}) },
      })
      if (typeof value !== 'string' || !value) throw refuse('failed', t`没有读到排队时的模型，已取消调用`)
      selection = value
      if (saving) await saving
    }
    async function start() {
      let full = ''
      if (!preparation) host.toast(t`${host.nameOf(owner)}正在调用模型，点这条提示可以停止`, 600000)
      const { text, model, cut, usage } = await host.stream(chat.id, {
        ...(plugin ? { plugin: plugin.id } : {}),
        ...(queue ? { queue:true } : {}),
        ...(job.waited ? { waitingFor: { tip, selection } } : {}),
        ...(again ? { again: true } : {}),
        ask: { prompt: args.prompt, system: args.system, context: args.context, model: args.model, maxTokens: args.maxTokens },
      }, controller.signal, delta => {
        full += delta
        if (args.stream === true) source?.postMessage({ agentTavernApiStream: { frame, id:args.ticket || id, text: full } }, '*')
      })
      if (controller.signal.aborted) throw limitError('stopped')
      if (queue) check()
      return { text, model, cut, usage }
    }
    const job = { key, owner, ticket:args.ticket, controller, queue, check, capture, start }
    preparation?.addEventListener('abort', cancel, { once:true })
    host.callFrame(controller, frame)
    try {
      const result = submit(job, limitError)
      if (job.waited && !job.started && !preparation) host.toast(t`${host.nameOf(owner)}正在排队，尚未发送，点这条提示可以停止`, 600000)
      return await result
    } catch (error) {
      if (job.problem) throw job.problem
      if (controller.signal.aborted) throw limitError('stopped')
      throw error.code ? error : refuse('failed', error.message)
    } finally {
      preparation?.removeEventListener('abort', cancel)
      if (!calls.size && !job.quiet && !preparation && (job.started || job.waited)) {
        host.toast(!job.started || controller.signal.aborted ? t`已停止模型调用` : t`模型调用完成`, 2000)
      }
    }
  }

  /**
   * The player gives a plugin a model of its own, or takes it back. → { label }, null with none, { kept: true } with
   * nothing changed. Opened with what it has now read already; only what the player changed is written.
   */
  async function pick(plugin) {
    let saved
    try {
      saved = (await host.api(`/api/plugins/${plugin.id}/model`)).model ?? ''
    } catch {
      host.toast(t`没读到这个插件现在用的模型，稍后再试`)
      return { kept: true }
    }
    picking?.close()
    return new Promise(done => {
      const select = host.el('select', { 'aria-label': t`给插件用的模型` })
      const hint = host.el('p', { class: 'hint' })
      // The page's list may not be there yet (asked at start, slow with a subscription) or have failed: asked again, not waited for.
      const listed = ref => host.models().some(model => model.id === ref)
      let loading = !host.models().length || Boolean(saved && !listed(saved))
      const fill = (ref = select.value) => {
        const models = host.models()
        const groups = new Map()
        for (const model of models) groups.set(model.group ?? '', [...(groups.get(model.group ?? '') ?? []), model])
        select.replaceChildren(
          host.el('option', { value: '', text: t`不单独选` }),
          ...[...groups].map(([group, list]) => host.el('optgroup', { label: group || t`模型` }, list.map(model => host.el('option', { value: model.id, text: model.label })))),
          // One not in the list stays shown and chosen, as in the other choices of a model.
          ...(ref && !listed(ref) ? [host.el('option', { value: ref, disabled: true, text: loading ? ref : t`${ref}（不可用）` })] : []),
        )
        select.value = ref
        hint.textContent = models.length ? t`只在这个插件要用自己的模型时才用，对话用的模型不变。插件只知道模型的名字，看不到供应商和密钥。`
          : loading ? t`正在读取…` : t`还没有供应商的模型：先在「设置 → 模型」里添加。`
      }
      const dialog = host.el('dialog', { class: 'dialog plugin-model', 'aria-label': t`给插件用的模型` })
      let answer = { kept: true }
      const save = async () => {
        const ref = select.value
        if (ref === saved) return dialog.close()
        try {
          await host.api(`/api/plugins/${plugin.id}/model`, { method: 'PUT', body: { model: ref || null } })
        } catch (error) {
          return host.toast(error.message)
        }
        await host.changed()
        answer = ref ? { label: host.models().find(model => model.id === ref)?.label ?? '' } : null
        dialog.close()
      }
      dialog.append(host.el('form', { method: 'dialog', class: 'cp-form' }, [
        host.el('h2', { text: t`插件「${plugin.name}」用哪个模型` }),
        hint,
        select,
        host.el('div', { class: 'row end' }, [
          host.el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: () => dialog.close() }),
          host.el('button', { type: 'button', class: 'btn primary', text: t`保存`, onclick: save }),
        ]),
      ]))
      // Closed without saving: what it had stays.
      dialog.addEventListener('close', () => { if (picking === dialog) picking = null; dialog.remove(); done(answer) })
      fill(saved)
      watchModels(select, () => fill())
      document.body.append(dialog)
      picking = dialog
      dialog.showModal()
      if (loading) loadCatalog(host.api).finally(() => { loading = false; if (picking === dialog) fill() })
    })
  }

  async function answer({ method, args = {} }, context) {
    const owner = context.card
    const plugin = host.plugin(owner)
    if (/^plugin:/.test(owner ?? '') && !pluginRunnable(plugin)) throw refuse('unavailable', t`插件不可用，请重新打开`)
    if (method === 'model.quota') return { ...quota(owner), queueSupported: !context.overlay }
    if (method === 'model.generate') return generate(args, context, plugin)
    if (method === 'model.stop') {
      let stopped = 0
      for (const [key, call] of calls) {
        if (call.owner !== owner || (args.id && key !== `${owner}\n${String(args.id).slice(0, 100)}`)) continue
        // A stale signal from a second frame with a duplicate id must not cancel
        // the first frame's call. Explicit stop(id) still addresses the owner.
        if (args.ticket && args.ticket !== call.ticket) continue
        call.controller.abort()
        stopped++
      }
      return stopped
    }
    if (method === 'model.pick') {
      if (!plugin) throw refuse('failed', t`只有插件能用`)
      if (!context.clicked) throw refuse('need-gesture', t`要玩家在插件里点一下才能打开`)
      const chosen = await pick(plugin)
      if (!chosen?.kept) return chosen
      const chat = host.chat()
      const own = chat ? (await ask(chat, plugin, 'models', {})).value.find(one => one.id === 'own') : null
      return own?.ready ? { label: own.label } : null
    }
    // 改动记录 (server/changes.mjs): what this frame's own plugin, card or preset wrote, by the owner the page keeps for it.
    if (method === 'changes.list') {
      const list = await host.api(`/api/changes?owner=${encodeURIComponent(owner)}`)
      return list.map(({ id, at, undone, items }) => ({ id, at, undone: Boolean(undone), items: items.map(({ key, op, label }) => ({ ...itemOf(key, label), op })) }))
    }
    if (method === 'changes.undo') {
      const answered = await host.api(`/api/changes/${encodeURIComponent(String(args.id ?? ''))}/undo`, { method: 'POST', body: { owner, conflicts: args.conflicts ?? 'ask', chatId: host.chat()?.id ?? '' } })
      await host.undone(answered)
      return { changeId: answered.changeId, left: answered.left.map(({ key, label, part, why }) => ({ ...itemOf(key, label), part, why })) }
    }
    if (LIBRARY_READS.includes(method) || LIBRARY_WRITES.includes(method)) return host.library(method, Array.isArray(args) ? args : [], context)
    const chat = chatOr()
    if (method === 'chat.injections') return (await ask(chat, plugin, 'injections', { from: host.injectsAs(context) })).value
    if (WHAT[method]) return (await ask(chat, plugin, WHAT[method], args)).value
    if (method === 'chat.addVersion' || method === 'chat.showVersion') {
      if (host.busy()) throw refuse('busy', t`正在生成，稍后再试`)
      const { value, settled } = await ask(chat, plugin, method.slice('chat.'.length), args, { by: host.writers(context) })
      await host.reload(chat.id, value.nodeId, settled)
      return value
    }
    if (['memory.add', 'memory.update', 'memory.remove'].includes(method)) {
      if (!plugin) throw refuse('failed', t`只有插件能用`)
      if (host.busy()) throw refuse('busy', t`正在生成，稍后再试`)
      return (await ask(chat, plugin, 'memory', { ...args, op: method.slice('memory.'.length) })).value
    }
    throw refuse('invalid', 'Unknown method')
  }

  return {
    answer: async (args, context) => {
      try {
        return await answer(args, context)
      } catch (error) {
        throw typeof error?.code === 'string' ? error : refuse('failed', error?.message ?? String(error))
      }
    },
    pick, recheck,
    /** The calls under way, for the page to end with the frame they came from. */
    controllers: () => [...calls.values()].map(call => call.controller),
    /** Every call, or one owner's: who stops those says so itself (`quiet`), or leaves it to the notice of the calls. */
    stopAll: (owner, quiet = Boolean(owner)) => {
      for (const call of calls.values()) {
        if (owner && call.owner !== owner) continue
        call.quiet = quiet
        call.controller.abort()
      }
    },
  }
}
