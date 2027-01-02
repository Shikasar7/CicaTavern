// @ts-check
// One coordinator for native extensions and isolated plugin scripts. Entries live only as
// long as their owner. No results, input or per-turn ids are cached across sends.
export const historyForSend = (chat, parentId, limit = 12) => {
  const end = chat.path.findIndex(node => node.id === parentId)
  // A deleted reply is absent from the view, but the next message still names it.
  const until = end < 0 ? chat.path.findIndex(node => node.parent === parentId) : end + 1
  if (until < 0 && parentId !== chat.replyTip) return null
  const path = until < 0 ? chat.path : chat.path.slice(0, until)
  const messages = []
  for (let i = path.length - 1; i >= 0 && messages.length < limit; i--) {
    const node = path[i]
    if (node.deleted || node.hidden || (node.role === 'user' && path[i+1]?.hidden)) continue
    if (node.role !== 'user' && node.role !== 'assistant') continue
    messages.unshift(Object.freeze({ role: node.role, text: node.text ?? '' }))
  }
  return Object.freeze(messages)
}

export function createSendPipeline({ consent, progress, report, id = () => crypto.getRandomValues(new Uint32Array(4)).join('-') }) {
  const entries = new Set()
  const jobs = new Map()
  const prune = () => {
    for (const row of entries) if (!row.owner.alive()) row.off()
  }
  function register(owner, { id: name, priority = 0, timeoutMs = 30000, historyLimit = 12, prepare }) {
    prune()
    if (typeof name !== 'string' || !name.trim() || name.length > 80 || typeof prepare !== 'function' ||
        !Number.isInteger(historyLimit) || historyLimit < 0 || historyLimit > 50 ||
        !Number.isFinite(priority) || !Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
      throw new TypeError('sendPipeline.register: id / priority / timeoutMs / historyLimit / prepare')
    }
    for (const row of entries) if ((row.owner.namespace ?? row.owner.key) === (owner.namespace ?? owner.key) && row.name === name) throw Error('sendPipeline: duplicate id')
    const row = { owner, name, priority, timeoutMs, historyLimit, prepare, off() {
      entries.delete(row)
      for (const job of jobs.values()) if (job.row === row) job.stop('gone')
    } }
    entries.add(row)
    return row.off
  }
  async function run(data, valid) {
    prune()
    const turnId = id()
    const rows = [...entries].sort((a,b) => a.priority - b.priority)
    const output = []
    let cancelled = false
    let size = 0
    for (const row of rows) {
      if (!valid()) return null
      const { owner, name, prepare, timeoutMs } = row
      if (!entries.has(row) || !owner.alive()) continue
      // Consent is scoped to this registration. An off + re-register with a wider
      // history must never inherit a narrower grant.
      if (row.allowed == null) row.allowed = consent(owner, row.historyLimit, name)
      if (!row.allowed) { report(owner, name, 'denied'); continue }
      if (!valid()) return null
      const controller = new AbortController()
      const { signal } = controller
      const key = id()
      // Older WebViews have no AbortSignal.reason. Keep the first reason even there.
      let reason
      const stop = why => {
        if (signal.aborted) return
        reason = why
        controller.abort(why)
      }
      const job = { row, stop, signal, valid: () => !signal.aborted && valid() && owner.alive() }
      jobs.set(key, job)
      const indicator = progress(owner, name, () => stop('skip'), () => stop('cancel'))
      const reportProgress = (value, total) => {
        const current = typeof value === 'object' ? value?.current : value
        if (typeof value === 'object') total = value?.total
        if (!job.valid() || !Number.isSafeInteger(current) || !Number.isSafeInteger(total) ||
            current < 0 || total < 1 || current > total) return
        indicator.update(current, total)
      }
      const messages = Object.freeze(row.historyLimit ? data.messages.slice(-row.historyLimit) : [])
      const timer = setTimeout(() => stop('timeout'), timeoutMs)
      // A script can ignore the signal. Race the callback, never its eventual result.
      const check = setInterval(() => {
        if (!valid()) stop('cancel')
        else if (!owner.alive()) stop('gone')
      }, 80)
      try {
        const aborted = new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once:true }))
        const result = await Promise.race([aborted, prepare(Object.freeze({ ...data, messages, turnId, signal, reportProgress }), key)])
        if (!valid() || reason === 'cancel') cancelled = true
        else if (signal.aborted || !owner.alive()) report(owner, name, reason || 'gone')
        else if (result != null) {
          if (typeof result.context !== 'string' || result.cut || size + result.context.length > 32000) report(owner, name, 'invalid')
          else if (result.context.trim()) {
            size += result.context.length
            output.push({ row, text:result.context })
          }
        }
      } catch {
        if (reason === 'cancel' || !valid()) cancelled = true
        else report(owner, name, reason || 'failed')
      } finally {
        clearTimeout(timer)
        clearInterval(check)
        jobs.delete(key)
        stop('finished')
        indicator.end()
      }
      if (cancelled) return null
    }
    if (!valid()) return null
    return output.filter(item => entries.has(item.row) && item.row.owner.alive()).map(item => item.text)
  }
  return {
    register, run,
    prune,
    has() { prune(); return entries.size > 0 },
    cancel() { for (const job of jobs.values()) job.stop('cancel') },
    // Only the owner of the live invocation may link a model call to its cancellation.
    signal(key, owner) {
      const job = jobs.get(key)
      if (!job?.valid() || job.row.owner.key !== owner) throw Object.assign(Error('sendPipeline: stopped'), { code:'stopped' })
      return job.signal
    },
  }
}

export function connectPreparations({ t, el, $, toast, frameListens, pluginOfOwner, pluginRunnable, api, canSend }) {
  const pipeline = createSendPipeline({
    consent(owner, limit, name) {
      const access = limit ? t`本次输入和最近 ${limit} 条可见消息` : t`本次输入，不含历史消息`
      return confirm(t`允许「${owner.name} · ${name}」在本页每次发送前读取${access}，并给正文模型补充临时参考资料吗？它可能自动另调模型，每次都可能计费。跳过或取消不能退回已产生的费用。拒绝仍可正常发送。`)
    },
    progress(owner, name, skip, cancel) {
      const box = el('div', { class:'send-preparation row', role:'status' }, [
        el('span', { text:t`${owner.name} · ${name} 正在准备…` }),
        el('button', { type:'button', class:'btn', text:t`跳过`, onclick:skip }),
        el('button', { type:'button', class:'btn', text:t`取消发送`, onclick:cancel }),
      ])
      $('composer').prepend(box)
      $('send').disabled = true
      const label = box.firstElementChild
      const title = label.textContent
      return {
        update(current,total) { label.textContent = title + ' ' + current + ' / ' + total },
        end() {
          box.remove()
          $('send').disabled = !canSend()
        },
      }
    },
    report(owner, name, why) {
      const reason = { skip:t`已跳过`, denied:t`没有允许`, timeout:t`等待超时`, gone:t`已停用`, invalid:t`资料不完整或超过上限` }[why] || t`准备失败`
      toast(t`${owner.name} · ${name}：${reason}，本轮不带这份资料`, 6000)
    },
  })
  const frames = new WeakMap()
  function answer(request, context) {
    const { method, args } = request
    if (method === 'sendPipeline.register') {
      const plugin = pluginOfOwner(context.card)
      const frame = document.querySelector(`iframe[data-frame="${CSS.escape(context.frame)}"]`)
      if (!pluginRunnable(plugin) || !frameListens(frame)) throw Error(t`只有运行中的插件能登记发送前准备`)
      if (!frames.has(frame)) frames.set(frame, framePipeline(pipeline, frame, {
        name:plugin.name, key:context.frame, namespace:context.card, alive:() => {
          const current = pluginOfOwner(context.card)
          return frameListens(frame) && pluginRunnable(current) && current.uses?.includes('prepare')
        },
      }))
      return frames.get(frame)(args)
    }
    if (method === 'model.generate' && args?.prepareKey) {
      context.preparation = pipeline.signal(args.prepareKey, context.frame)
    }
    return api.answer(request, context)
  }
  let modelCalls = 0
  const signals = new WeakMap(), owners = new WeakMap()
  const extension = {
    register(one, alive, options) {
      if (!owners.has(one)) owners.set(one, { name:one.name, key:one, alive })
      const { prepare } = options
      if (typeof prepare !== 'function') throw TypeError('ctx.sendPipeline: prepare')
      return pipeline.register(owners.get(one), { ...options, prepare(data,key) {
        signals.set(data.signal, key)
        return prepare(data)
      } })
    },
    quota: one => api.answer({ method:'model.quota' }, { card:'ext:' + one.id }),
    budget: (one, args) => api.answer({ method:'model.budget', args }, { card:'ext:' + one.id }),
    list: one => api.answer({ method:'model.list' }, { card:'ext:' + one.id }),
    async generate(one, { signal, prompt, system, maxTokens, model, context, queue }) {
      const key = signals.get(signal)
      const preparation = pipeline.signal(key, one)
      return api.answer({ method:'model.generate', args:{ id:'prepare-' + ++modelCalls, prompt, system, maxTokens, model, context, queue } },
        { card:'ext:' + one.id, preparation, extension:true })
    },
  }
  return { ...pipeline, answer, extension }
}

// Only the host passes a verified script iframe. Never accept an owner from a message.
export function framePipeline(pipeline, frame, owner) {
  const registrations = new Map()
  const pending = new Map()
  function invoke(token, { signal, reportProgress, ...data }, key) {
    return new Promise((resolve, reject) => {
      pending.set(key, { resolve, reject, reportProgress })
      signal.addEventListener('abort', () => {
        if (pending.delete(key) && owner.alive()) frame.contentWindow.postMessage({ agentTavernPrepare:{ stop:key } }, '*')
      }, { once:true })
      frame.contentWindow.postMessage({ agentTavernPrepare:{ token, data, key } }, '*')
    })
  }
  return args => {
    if (args.action === 'register') {
      const { token, id, priority, timeoutMs, historyLimit } = args
      if (registrations.has(token)) throw Error('sendPipeline: duplicate token')
      const off = pipeline.register(owner, { id, priority, timeoutMs, historyLimit, prepare:(data,key) => invoke(token,data,key) })
      registrations.set(token, off)
    } else if (args.action === 'off') {
      registrations.get(args.token)?.()
      registrations.delete(args.token)
    } else if (args.action === 'progress') {
      pending.get(args.key)?.reportProgress(args.current, args.total)
    } else if (args.action === 'answer') {
      const job = pending.get(args.key)
      if (!job) return
      pending.delete(args.key)
      if (args.failed) job.reject(Error('prepare'))
      else job.resolve(args.result)
    }
  }
}
