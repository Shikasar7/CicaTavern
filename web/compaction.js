// @ts-check
// Context compaction (server/recap.mjs): asked for, reminded of, run, and the archive read again and edited.
// subscriptionPage, chatPictures: read through a function each time: they change, or are made after this.
import { t } from '/i18n.js'

export function createCompaction({
  $, pluginById, pluginCompaction, ui, toast, guard, chatPictures, send, renderChat, renderChats, api, fmt, setChat, el, hideToast,
  labelOf, subscriptionPage,
}) {
  /** Switching models with at least this many new turns offers to compact first. */
  const SUGGEST_COMPACT = 6

  /** The value of the button pressed in a small dialog; Esc or any other close is `none`. */
  function dialogAnswer(dialog, none) {
    dialog.showModal()
    // Buttons answer on click (a hidden window may hold back the `close` event).
    return new Promise(resolve => {
      const onClick = event => {
        const button = event.target.closest('button[value]')
        if (button) done(button.value)
      }
      const onClose = () => { if (!dialog.open) done(none) }
      function done(value) {
        dialog.removeEventListener('click', onClick)
        dialog.removeEventListener('close', onClose)
        if (dialog.open) dialog.close()
        resolve(value)
      }
      dialog.addEventListener('click', onClick)
      dialog.addEventListener('close', onClose)
    })
  }

  function askSwitch(turns) {
    const dialog = $('switch-dialog')
    const writer = pluginById(pluginCompaction.preferred())
    $('switch-text').textContent =
      t`缓存按模型区分，换模型后下一轮要把整段历史重新写一遍缓存。先把前面的剧情（上次压缩后新增 ${turns} 轮）压缩成存档，新模型只需读存档和最近两轮原文。` +
      (writer ? t`存档由插件「${writer.name}」来写。` : t`存档由现在这个模型来写，它的缓存还在，大约花一轮的额度。`)
    return dialogAnswer(dialog, 'cancel')
  }

  /** Token counts as the page says them: 8.6万 / 86K. */
  const tokensText = n => new Intl.NumberFormat(document.documentElement.lang || undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(n)

  /** What a reply's turn held in the model's context, thinking left out (server/context.mjs contextUsed). */
  function contextUsed(usage) {
    if (!usage) return 0
    const write = Number(usage.cacheWrite) || (Number(usage.cacheWrite5m) || 0) + (Number(usage.cacheWrite1h) || 0)
    const prompt = usage.prompt != null ? Number(usage.prompt) || 0 : (Number(usage.input) || 0) + (Number(usage.cacheRead) || 0) + write
    return prompt + Math.max(0, (Number(usage.output) || 0) - (Number(usage.thinking) || 0))
  }

  const windowSource = () => ({ set: t`你填的`, learned: t`供应商给的`, table: t`按官方文档`, guess: t`不认识这个模型，按 12.8 万估计` })

  /** Why 压缩 is greyed out (chats.mjs compactBlock). */
  const compactBlockText = () => ({
    none: t`还没有剧情可以压缩：聊满 2 轮之后才能压缩`,
    start: t`这段对话还不到 2 轮，不用压缩`,
    recent: t`上次压缩之后还不到 2 轮新剧情，不用压缩`,
    folded: t`回滚后这里只剩不到 2 轮：先点对话底部的「恢复」放回后面的回合，再压缩`,
    session: t`回滚收起的回合还在后面：先点「恢复」，或从这里接着写一轮再压缩`,
  })

  /** The 压缩 pill's meter: the last turn's context against the chat model's window and threshold (/api/models). */
  function contextMeter(chat) {
    const tip = chat.path.at(-1)
    const info = ui.models.find(m => m.id === (chat.model || ui.defaultModel))?.context
    if (!info || tip?.role !== 'assistant') return null
    if (tip.compaction) return { text: t`已压缩`, near: false, title: t`下一轮从剧情存档和最近两轮原文开始。` }
    const auto = ui.settings?.compaction?.auto !== false
    const limits = t`这个模型上限 ${tokensText(info.window)}（${windowSource()[info.source] ?? ''}），用到 ${tokensText(info.threshold)} 时${auto ? t`自动压缩` : t`提醒压缩`}。`
    // Nothing sent yet: the first turn's count comes with its reply.
    if (tip.id === 'root') return { text: `0/${tokensText(info.window)}`, near: false, title: t`还没有发过：第一轮之后显示实际用了多少（开头就会带上角色卡、预设和常驻世界书）。${limits}` }
    const used = contextUsed(tip.usage)
    // The fixed prefix (card, constant worldbook entries, preset) stays through compaction: when it is half the
    // threshold or more, compacting cannot bring the chat down for long, and the meter says why.
    const prefix = chat.systemPromptTokens ?? 0
    const heavy = prefix >= info.threshold * 0.5
    const fixed = prefix ? t`其中固定前缀（角色卡、常驻世界书、预设）约 ${tokensText(prefix)}，压缩压不掉它。` : ''
    const advice = heavy ? t`这张卡的固定前缀很大，压缩后也会很快再满：可以把大段的常驻世界书条目改成按关键词触发，或者在「上下文压缩」里把百分比调高。` : ''
    // A reply with no count (imported from SillyTavern): the window only.
    if (!used) return { text: `—/${tokensText(info.window)}`, near: false, heavy, title: [t`这条回复没有用量记录，发下一轮之后显示。${limits}`, fixed, advice].filter(Boolean).join('\n') }
    return {
      text: `${tokensText(used)}/${tokensText(info.window)}`,
      near: used >= info.threshold,
      heavy,
      title: [t`上下文已用 ${tokensText(used)} token（上一轮实际计算的，不算思考），${limits}`, fixed, advice].filter(Boolean).join('\n'),
    }
  }

  // Chats already told their fixed prefix is most of the threshold: once each in this page.
  const toldHeavy = new Set()
  // 聊天发图: chats where it was said that the model got none of the earlier pictures; once each.
  const toldPicturesLeft = new Set()

  // Reminders already given (自动压缩 off): once per chat and reply.
  const reminded = new Set()

  /** 自动压缩 off: past the threshold, say so once, with the button. */
  function remindCompaction(chat) {
    if (ui.settings?.compaction?.auto !== false || !chat.compactable) return
    const meter = contextMeter(chat)
    const key = `${chat.id}/${chat.path.at(-1)?.id}`
    if (!meter?.near || reminded.has(key)) return
    reminded.add(key)
    toast(t`上下文快满了（${meter.text}），建议压缩成剧情存档再接着写。`, 15000, { action: { text: t`压缩`, run: () => compactNow() } })
  }

  /** 压缩后重试: the turn was too long for the model; its words are back in the input box. */
  const compactThenSend = guard(async chatId => {
    if (ui.chat?.id !== chatId || ui.generating) return
    if ((await runCompaction()) && ($('input').value.trim() || chatPictures().count())) await send()
  })

  /** A chat just compacted's archive. Not always the last message: with the latest reply deleted it shows on the one before (chats.mjs chatView). */
  const archiveShown = view => view.path.findLast(node => node.compaction).compaction
  const compactStopped = error => error.status === 499 || error.code === 'stopped'
  const compactFailed = error => (compactStopped(error) ? t`已停止压缩，什么都没改` : error.writer && !error.status ? t`插件「${pluginById(error.writer)?.name ?? ''}」没有写成剧情存档：${error.message}` : error.message)

  /**
   * One compaction of the open chat: by the model that wrote the story (or `options.model`, or none: keepRecent), or by
   * `plugin`, which may leave it to the app. A story read in parts shows which part it is at.
   * → the chat compacted (its view); throws with `writer`: the plugin that did not manage it, '' for the app.
   * @param {object} [asked]
   * @param {string} [asked.plugin]
   * @param {string} [asked.by] - 'player' or 'plugin': who asked for it.
   * @param {() => void} [asked.asApp] - called before the app writes what the plugin left to it; throws when it may not.
   * @param {boolean} [asked.again]
   * @param {string} [asked.model]
   * @param {boolean} [asked.keepRecent]
   */
  async function compactOnce({ plugin = '', by = 'player', asApp = () => {}, ...options } = {}) {
    const chatId = ui.chat.id
    const title = ui.chat.title
    let writer = plugin
    let progress = 0
    ui.busy.set(chatId, { kind: 'compact' })
    renderChat()
    renderChats()
    try {
      let body = null
      if (writer) {
        toast(t`插件「${pluginById(writer)?.name ?? ''}」正在写剧情存档……`, 180000)
        const given = await pluginCompaction.write(writer, { by, again: options.again === true })
        if (given) body = { plugin: writer, ...given, ...(options.again ? { again: true } : {}) }
        else {
          writer = ''
          asApp()
        }
      }
      if (!body) {
        body = options
        toast(options.keepRecent ? t`正在保留最近两轮……` : t`正在写剧情存档，长对话大约要半分钟到一分钟……`, 180000)
        let shown = 1
        progress = setInterval(async () => {
          const { parts } = await api(`/api/chats/${chatId}/compact`).catch(() => ({ parts: 0 }))
          if (parts > shown && ui.busy.get(chatId)?.kind === 'compact') {
            shown = parts
            toast(t`正在写剧情存档：故事太长，分段读，第 ${parts} 段……`, 180000)
          }
        }, 2500)
      }
      const view = await api(`/api/chats/${chatId}/compact`, { method: 'POST', body })
      ui.busy.delete(chatId)
      const info = archiveShown(view)
      const done = info.kept
        ? t`已压缩：只保留了最近两轮原文${info.chars > 200 ? t`和之前的存档` : ''}。可以在「查看 / 修改」里补写要记住的内容。`
        : t`已压缩：前 ${info.turns} 轮 → ${fmt(info.chars)} 字剧情存档。下一轮在新的上下文里接着写。`
      if (ui.chat?.id === chatId) {
        setChat(view)
        toast(done, 7000)
      } else {
        toast(t`「${title}」${done}`, 7000)
      }
      return view
    } catch (error) {
      throw Object.assign(error, { writer })
    } finally {
      clearInterval(progress)
      ui.busy.delete(chatId)
      if (ui.chat?.id === chatId) renderChat()
      renderChats()
    }
  }

  /**
   * compactOnce for the player: a plugin that writes archives does it unless `options` say who (`plugin`: '' for the app;
   * a model, or none). A failure offers the ways on (compactFallback). → the chat compacted (its view), or false.
   */
  async function runCompaction(options = {}) {
    // Begun while a window asked about this one: a plugin's own run(), say.
    if (ui.generating) return toast(t`正在生成，稍后再试`), false
    const chatId = ui.chat.id
    const plugin = options.plugin ?? (options.model || options.keepRecent ? '' : pluginCompaction.preferred())
    try {
      return await compactOnce({ ...options, plugin })
    } catch (error) {
      if (compactStopped(error)) toast(compactFailed(error), 6000)
      // Refused for a reason it names (too few turns, a rollback): nothing else to try.
      else if (error.status === 400 || error.status === 409 || ui.chat?.id !== chatId) toast(compactFailed(error), 9000)
      else return compactFallback(error, { ...options, plugin: error.writer })
      return false
    }
  }

  /**
   * A compaction that failed: try again, have another model write it (longer windows first), the app where a plugin did
   * not manage, or keep only the last turns. However long the story, there is always a way on.
   */
  async function compactFallback(error, tried) {
    const dialog = $('compact-fail-dialog')
    const models = ui.models
      .filter(m => !m.subscription && !m.storyOnly && m.context)
      .sort((a, b) => b.context.window - a.context.window)
    // The one that just failed is not the first offered.
    const failed = tried.model || ui.chat.path.at(-1).model
    const offered = models.find(m => m.id !== failed)?.id
    $('compact-fail-text').textContent = compactFailed(error)
    $('compact-fail-app').hidden = !tried.plugin
    $('compact-fail-model').replaceChildren(
      ...models.map(m => el('option', { value: m.id, text: t`${m.group} · ${m.label}（${tokensText(m.context.window)}）`, selected: m.id === offered })),
    )
    $('compact-fail-other').hidden = !models.length
    // The 正在写剧情存档 note would stay up behind the window.
    hideToast()
    dialog.showModal()
    const choice = await new Promise(resolve => {
      const onClick = event => {
        const button = event.target.closest('button[value]')
        if (button) done(button.value)
      }
      const onClose = () => { if (!dialog.open) done('cancel') }
      function done(value) {
        dialog.removeEventListener('click', onClick)
        dialog.removeEventListener('close', onClose)
        if (dialog.open) dialog.close()
        resolve(value)
      }
      dialog.addEventListener('click', onClick)
      dialog.addEventListener('close', onClose)
    })
    if (choice === 'retry') return runCompaction(tried)
    // Asked for all the same (compactNow): so is the way on.
    const again = tried.again ? { again: true } : {}
    if (choice === 'app') return runCompaction({ plugin: '', ...again })
    if (choice === 'model') return runCompaction({ model: $('compact-fail-model').value, ...again })
    if (choice === 'keep') return runCompaction({ keepRecent: true, ...again })
    return false
  }

  /**
   * 压缩: the model that wrote the last turn writes the archive (its cache read), unless another
   * is picked in the window (any provider's model; the server falls back the same way, compactionTarget), or a plugin
   * that writes archives, picked already where one is to (谁来写剧情存档).
   */
  const compactNow = guard(async () => {
    let again = false
    if (!ui.chat.compactable) {
      const path = ui.chat.path
      const tip = path.at(-1)
      const since = path.slice(path.findLastIndex(node => node.compaction) + 1).filter(node => node.role === 'user').length
      // Too few turns to be worth it, by the usual measure; the player may know better (a model with a shorter
      // context next, a compaction that only kept the last turns): asked, not refused.
      if (tip?.compaction && ui.chat.compactBlock === 'recent' && !tip.compaction.imported) {
        if (!confirm(t`这里刚压缩过（${tip.compaction.kept ? t`只保留了最近两轮原文` : t`${fmt(tip.compaction.chars ?? tip.compaction.summary?.length ?? 0)} 字的存档`}），之后还没有新剧情。\n\n重新写这份存档吗？可以换一个模型来写；新的写好之前，旧的不动。`)) return
        again = true
      } else if (since >= 1 && (ui.chat.compactBlock === 'recent' || ui.chat.compactBlock === 'start')) {
        const why = ui.chat.compactBlock === 'recent' ? t`上次压缩之后只有 ${since} 轮新剧情，平时不用压缩。` : t`这段对话只有 ${since} 轮，平时不用压缩。`
        if (!confirm(`${why}\n\n${t`还是要现在压缩吗？比如接下来要换一个上下文更短的模型。`}`)) return
        again = true
      } else {
        toast(compactBlockText()[ui.chat.compactBlock] ?? t`上次压缩之后还不到 2 轮新剧情，不用压缩`, 5000)
        return
      }
    }
    const own = ui.chat.path.at(-1).model || ''
    const select = $('compact-model')
    const others = ui.models.filter(m => !m.subscription && !m.storyOnly && m.id !== own)
    const withWindow = m => (m.context ? t`${m.group} · ${m.label}（${tokensText(m.context.window)}）` : `${m.group} · ${m.label}`)
    const writers = pluginCompaction.writers()
    const PLUGIN = 'plugin:'
    select.replaceChildren(
      el('option', { value: '', text: own ? t`${labelOf(own)}（写最后一轮的模型，能读缓存）` : t`写这段剧情的模型（默认）` }),
      ...others.map(m => el('option', { value: m.id, text: withWindow(m) })),
      ...(writers.length ? [el('optgroup', { label: t`插件` }, writers.map(one => el('option', { value: PLUGIN + one.id, text: one.name })))] : []),
    )
    const preferred = pluginCompaction.preferred()
    if (preferred) select.value = PLUGIN + preferred
    const note = () => {
      $('compact-model-note').textContent = select.value.startsWith(PLUGIN) ? t`由插件来写：它调用模型的话，按它调用的次数计费。写不成可以换回应用来写。` : select.value
        ? t`换了模型读不了这段剧情的缓存，这一次会比平时的一轮贵一些。`
        : t`会调用一次模型写存档，大约花一轮的额度。`
    }
    select.onchange = note
    note()
    const dialog = $('compact-dialog')
    dialog.showModal()
    const choice = await new Promise(resolve => {
      const onClick = event => {
        const button = event.target.closest('button[value]')
        if (button) done(button.value)
      }
      // The one of the time before comes a moment late: up again already, this window is not what it is about.
      const onClose = () => { if (!dialog.open) done('cancel') }
      function done(value) {
        dialog.removeEventListener('click', onClick)
        dialog.removeEventListener('close', onClose)
        if (dialog.open) dialog.close()
        resolve(value)
      }
      dialog.addEventListener('click', onClick)
      dialog.addEventListener('close', onClose)
    })
    const by = select.value.startsWith(PLUGIN) ? { plugin: select.value.slice(PLUGIN.length) } : select.value ? { model: select.value } : { plugin: '' }
    if (choice === 'compact') await runCompaction({ ...by, ...(again ? { again: true } : {}) })
  })

  /**
   * 预设的压缩要求、记忆要求 (plans/57): which a compaction was written by, said where its archive is shown; one that
   * was set aside (what came by it was no archive) is said so.
   */
  function asksLine(asks) {
    if (!asks) return ''
    const said = []
    if (asks.compact) said.push(asks.compact.dropped ? t`预设「${asks.compact.presetName}」的压缩要求这次没用上：照它写出来的不像剧情存档，换回系统说明重写了。` : t`这次用了预设「${asks.compact.presetName}」的压缩要求（${asks.compact.replace ? t`替换` : t`追加`}）。`)
    if (asks.memory) said.push(asks.memory.dropped ? t`预设「${asks.memory.presetName}」的记忆要求这次没用上。` : t`记忆条目用了预设「${asks.memory.presetName}」的记忆要求。`)
    return said.join('')
  }

  function openRecap(node) {
    const info = node.compaction
    ui.recapNode = node.id
    $('recap-text').value = info.summary
    $('recap-text').readOnly = !info.editable
    $('recap-save').hidden = !info.editable
    $('recap-drop').hidden = !info.editable || info.continued || Boolean(info.imported)
    const source = info.imported
      ? t`从「${info.imported.title || info.imported.card || t`剧情存档`}」导入，${info.model ? t`${labelOf(info.model)} 写的，` : ''}`
      : info.by ? t`插件「${info.by}」写的，` : t`${labelOf(info.model)} 写的，`
    $('recap-meta').textContent =
      t`${source}覆盖前 ${info.turns} 轮，${fmt(info.chars)} 字。` + asksLine(info.asks) +
      (!info.editable
        ? t`后面又压缩过，模型现在读的是最后那份存档，所以这份只能查看。`
        : info.continued
          ? t`可以直接修改，从下一轮起模型读改过的版本；已经写出来的回复不变。改完的第一轮要重新写一次缓存，会贵一点。`
          : t`还没接着写，可以直接修改，下一轮会带上改过的版本。`)
    $('recap-dialog').showModal()
  }

  const saveRecap = guard(async () => {
    const view = await api(`/api/chats/${ui.chat.id}/compaction`, { method: 'PUT', body: { nodeId: ui.recapNode, summary: $('recap-text').value } })
    const info = view.path.find(node => node.id === ui.recapNode)?.compaction
    setChat(view)
    $('recap-dialog').close()
    if (view.edit?.missed && subscriptionPage()) return toast(subscriptionPage().ARCHIVE_MISSED, 8000)
    toast(!view.edit?.unchanged && info?.continued ? t`存档已保存，从下一轮起模型读改过的版本` : t`存档已保存`)
  })

  const dropRecap = guard(async () => {
    if (!confirm(t`撤销这次压缩？下一轮会照常接着原来的上下文写。`)) return
    setChat(await api(`/api/chats/${ui.chat.id}/compaction?nodeId=${encodeURIComponent(ui.recapNode)}`, { method: 'DELETE' }))
    $('recap-dialog').close()
    toast(ui.chat.keptMemory ? t`压缩后改过记忆，这次只撤销了剧情存档，记忆保留现在的样子` : t`已撤销压缩`)
  })

  return {
    SUGGEST_COMPACT, askSwitch, runCompaction, dialogAnswer, contextMeter, toldHeavy, tokensText, compactBlockText, asksLine,
    openRecap, archiveShown, compactOnce, compactFailed, compactStopped, remindCompaction, toldPicturesLeft, compactThenSend,
    windowSource, contextUsed, compactNow, saveRecap, dropRecap,
  }
}
