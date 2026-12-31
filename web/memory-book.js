// @ts-check
// 长期记忆（Beta）: the 记忆簿 (server/memory.mjs): its window, entries edited, ticked, merged, put in order and exported.
import { t } from '/i18n.js'
import { pluginRunnable } from '/shared/plugin-state.js'

export function createMemoryBook({
  ui, $, el, toast, guard, api, pluginsList, loadPlugins, hasTidyPlugin, memoryModelOptions, vnUi, ensureShown, unfold, settleScroll,
  saveFile,
}) {
  const MEMORY_KINDS = () => ({ person: t`人物`, event: t`事件`, thing: t`物品与地点`, promise: t`约定与伏笔` })
  // `picked`: the ids ticked while 多选 is on, or null.
  const memoryUi = { view: null, editing: null, picked: null, request: 0 }

  // A dialog close event is queued: a new open may already be fetching by the
  // time the previous close fires. Check visibility on receipt instead.
  function currentMemory(request, opening = false) {
    return memoryUi.request === request && ui.chat?.id === memoryUi.chatId && (opening || $('memory-dialog').open)
  }

  function memoryFilters() {
    const search = el('input', { type: 'search', placeholder: t`搜索标题、关键词或正文`, oninput: renderMemory })
    const kind = el('select', { onchange: renderMemory }, Object.entries({ '': t`全部类别`, ...MEMORY_KINDS() }).map(([value, text]) => el('option', { value, text })))
    const pin = el('input', { type: 'checkbox', onchange: renderMemory })
    const pick = el('button', { type: 'button', class: 'btn small ghost', text: t`多选`, title: t`勾选多条，一次删除`, onclick: () => pickMemory(memoryUi.picked ? null : new Set()) })
    Object.assign(memoryUi, { search, kind, pin, pick })
    return el('div', { id: 'memory-filters', class: 'row' }, [search, kind, el('label', { class: 'check-row' }, [pin, t`只看固定`]), pick])
  }

  // ── 多选: entries ticked, across what the filters show one after another, and deleted in one go ──

  /** Turns 多选 on with these ids ticked, or off (null). */
  function pickMemory(picked) {
    memoryUi.picked = picked
    $('memory-condense-box').hidden = true
    renderMemory()
  }

  /** The entries the search and the filters leave, in the book's order. */
  function shownMemory() {
    const query = memoryUi.search.value.trim().toLowerCase()
    return memoryUi.view.entries.filter(entry => entry.id === memoryUi.editing ||
      ((!memoryUi.kind.value || memoryUi.kind.value === entry.kind) && (!memoryUi.pin.checked || entry.pinned) &&
        [entry.title, entry.text, ...entry.keys, memoryStorySummary(entry.story), ...(entry.story?.people ?? [])].some(v => v.toLowerCase().includes(query))))
  }

  /** The line above the list while 多选 is on. Ticking a box redraws only this, not a thousand entries. */
  function renderPickBar() {
    const { picked, view } = memoryUi
    const bar = $('memory-pick-box')
    bar.hidden = !picked
    memoryUi.pick.setAttribute('aria-pressed', String(Boolean(picked)))
    memoryUi.pick.disabled = !picked && (!view.entries.length || view.folded || !!memoryUi.editing)
    if (!picked) return
    const shown = shownMemory()
    const visible = shown.filter(entry => picked.has(entry.id)).length
    const all = shown.length > 0 && visible === shown.length
    $('memory-picked').textContent = picked.size > visible
      ? t`已选 ${picked.size} 条，其中 ${picked.size - visible} 条不在下面的筛选结果里`
      : t`已选 ${picked.size} 条`
    $('memory-pick-all').textContent = all ? t`取消全选` : t`全选下面 ${shown.length} 条`
    $('memory-pick-all').disabled = !shown.length
    $('memory-pick-delete').disabled = !picked.size || view.folded
  }

  function pickAllMemory() {
    const shown = shownMemory()
    const { picked } = memoryUi
    const all = shown.every(entry => picked.has(entry.id))
    for (const { id } of shown) all ? picked.delete(id) : picked.add(id)
    for (const box of $('memory-list').querySelectorAll('.memory-pick')) box.checked = !all
    renderPickBar()
  }

  async function deletePickedMemory() {
    const entries = memoryUi.view.entries.filter(entry => memoryUi.picked?.has(entry.id))
    if (!entries.length) return
    const pinned = entries.filter(entry => entry.pinned).length
    const edited = entries.filter(entry => entry.edited).length
    const kept = [pinned && t`${pinned} 条是固定的`, edited && t`${edited} 条是你改过的`].filter(Boolean).join(t`，`)
    if (!confirm([t`从当前分支删除选中的 ${entries.length} 条？`, kept && t`其中${kept}。`, t`同名记忆不再自动记回。原文、剧情存档和其他分支不变。`].filter(Boolean).join('\n'))) return
    await saveMemoryEntries({ type: 'delete', ids: entries.map(entry => entry.id) }, view => toast(view.history[0]?.available ? t`已删除 ${entries.length} 条，可以在「最近修改与撤销」里撤回` : t`已删除 ${entries.length} 条`))
  }

  function memoryHistory(view) {
    const button = (text, op) => el('button', { type: 'button', class: 'btn small ghost', text, disabled: view.folded, onclick: () => {
      if (op.type !== 'undo' || confirm(t`撤销这次修改？只影响当前分支的记忆簿。`)) saveMemoryEntries(op)
    } })
    return el('details', {}, [
      el('summary', { text: t`最近修改与撤销 · 不再自动记录 ${view.blocked.length} 条` }),
      ...view.blocked.map(e => el('div', { class: 'row' }, [e.title, button(t`允许再次记录`, { type: 'allow', id: e.id })])),
      ...view.history.filter(r => r.oversized).map(() => el('p', { text: t`改动太大，无法撤销` })),
      ...view.history.filter(r => r.available).map(r => el('div', { class: 'row' }, [
        r.actor === 'sync' ? t`同步冲突` : r.actor === 'plugin' ? (r.plugin ? t`插件「${r.plugin}」` : t`插件`) : r.actor === 'merge' ? t`合并条目` : r.actor === 'compaction' && r.plugin ? t`插件「${r.plugin}」压缩时` : r.actor !== 'edit' ? t`自动整理` :
          ({ add: t`新增条目`, delete: t`删除`, pin: t`固定`, unpin: t`取消固定` })[r.action] ?? t`修改`, r.title, button(t`撤销这次修改（${r.count} 条）`, { type: 'undo', opId: r.opId }),
      ])),
    ])
  }

  /**
   * The topbar's 记忆 pill: how many entries the open chat's book has, and a tidy under way. With 长期记忆 off it is
   * there too, dashed: its window is where it can be turned on.
   */
  function renderMemoryPill() {
    const pill = $('memory-book')
    const chat = ui.chat
    pill.hidden = !chat
    if (pill.hidden) return
    const on = Boolean(ui.settings?.memory?.enabled)
    pill.classList.toggle('unset', !on)
    pill.classList.toggle('busy', on && Boolean(chat.tidying))
    $('memory-count').hidden = !on || !chat.memoryEntries
    $('memory-count').textContent = String(chat.memoryEntries ?? '')
    pill.title = !on ? t`长期记忆（Beta）没开：点开可以打开` : chat.tidying ? t`长期记忆（Beta）：正在整理记忆簿` : t`长期记忆（Beta）：记忆簿里有 ${chat.memoryEntries ?? 0} 条`
  }

  /** 打开长期记忆 in the 记忆簿 window: the same setting as 设置 → 模型 → 长期记忆, its other options kept. */
  const switchMemory = guard(async () => {
    const box = $('memory-on')
    const enabled = box.checked
    try {
      ui.settings = await api('/api/settings', { method: 'PUT', body: { memory: { ...(ui.settings?.memory ?? {}), enabled } } })
    } catch (error) {
      box.checked = !enabled
      throw error
    }
    // An open settings window shows it too, so that saving it does not put the old value back.
    const form = $('settings-form')
    if (form?.memoryOn) {
      form.memoryOn.checked = enabled
      form.memoryOn.onchange?.()
    }
    if (memoryUi.view) memoryUi.view = { ...memoryUi.view, settings: ui.settings.memory }
    renderMemory()
    renderMemoryPill()
    toast(enabled ? t`已打开长期记忆：压缩上下文时会记下记忆簿，之后提到时想起来` : t`已关闭长期记忆：记忆簿留着，不再记下，也不再附上`)
  })

  const openMemory = guard(async () => {
    if (!ui.chat) return
    const request = ++memoryUi.request
    memoryUi.chatId = ui.chat.id
    const view = await api(`/api/chats/${ui.chat.id}/memory`)
    if (!currentMemory(request, true)) return
    Object.assign(memoryUi, { view, editing: null, editor: null, picked: null, busy: false })
    $('memory-filters')?.remove()
    $('memory-meta').after(memoryFilters())
    // The plugin opens its own dialog; closing it brings the player back here, with any draft intact.
    for (const button of $('memory-form').querySelectorAll('[data-memory-plugin]')) button.remove()
    for (const plugin of pluginsList()) {
      if (!pluginRunnable(plugin) || !plugin.pages?.settings || !['system', 'transport', 'messages'].every(need => plugin.uses?.includes(need))) continue
      const button = el('button', { type: 'button', class: 'btn small', text: plugin.name, onclick: guard(async () => (await loadPlugins()).openPage(plugin.id)) })
      button.dataset.memoryPlugin = plugin.id
      $('memory-settings').after(button)
    }
    $('memory-condense-box').hidden = true
    renderMemory()
    if (!$('memory-dialog').open) $('memory-dialog').showModal()
    if (view.condensing) watchCondense(request)
  })

  const memoryTurns = entry => (entry.from === undefined ? '' : entry.to > entry.from ? t`第 ${entry.from}–${entry.to} 轮` : t`第 ${entry.from} 轮`)

  function renderMemory() {
    const view = memoryUi.view
    const by = { compaction: t`压缩时`, tidy: t`边玩边整理`, edit: t`手动`, import: t`导入的存档`, plugin: t`插件`, merge: t`合并条目后` }
    const meta = []
    const on = Boolean(ui.settings?.memory?.enabled ?? view.settings?.enabled)
    $('memory-on').checked = on
    if (!on) meta.push(hasTidyPlugin() ? t`内置长期记忆已关。下方“整理用”仍可为记忆插件指定模型，插件不会自动换用其他模型` : t`长期记忆没开：勾上面的「打开长期记忆」后，压缩上下文时会记下记忆簿，之后提到时想起来`)
    if (!view.entries.length) meta.push(t`还没有条目`)
    if (view.turns) meta.push(t`${by[view.by] ?? ''}记到第 ${view.turns} 轮`)
    // 预设的记忆要求 (plans/57): the last note was written by it, or it was set aside.
    if (view.ask) meta.push(view.ask.dropped ? t`预设「${view.ask.presetName}」的记忆要求上次没用上` : t`用了预设「${view.ask.presetName}」的记忆要求`)
    meta.push(view.compactedTurns ? t`最近一次压缩到第 ${view.compactedTurns} 轮：那之前的条目，提到时会想起来` : t`还没压缩过：原文都在上下文里，条目先只记不发`)
    meta.unshift(`${view.entries.length} / ${view.max}`)
    if (view.folded) meta.unshift(t`请先恢复后面的回合，或接着写一轮再改记忆`)
    if (view.shortened && view.by !== 'edit') meta.unshift(t`有条目过长，未自动写入，请核对`)
    if (view.skipped) meta.unshift(t`记忆簿已满，这次有 ${view.skipped} 条没记`)
    else if (view.entries.length >= view.max * 0.9) meta.unshift(t`快满了，可以点「合并条目」腾出位置`)
    $('memory-meta').textContent = meta.join(' · ')
    $('memory-add').disabled = !!memoryUi.editing || !!memoryUi.picked || view.folded
    const status = $('memory-status')
    status.hidden = !view.tidying && !view.memoryError
    status.className = `small${view.memoryError && !view.tidying ? ' warn' : ''}`
    status.textContent = view.condensing ? condensingText(view.condensing) : view.tidying ? t`正在整理记忆…` : view.memoryError ? t`上次整理没成功：${view.memoryError}` : ''
    $('memory-tidy').disabled = Boolean(view.tidying) || !on || view.folded || !!memoryUi.editing || !!memoryUi.picked
    if (view.tidying) status.append(' ', el('button', { type: 'button', class: 'btn small ghost', text: t`停止整理`, onclick: () => cancelTidy() }))
    $('memory-condense').disabled = $('memory-tidy').disabled || view.entries.length < 2 || view.least >= view.entries.length
    if ($('memory-condense').disabled) $('memory-condense-box').hidden = true
    $('memory-model').replaceChildren(...memoryModelOptions(ui.settings?.memory?.tidy?.model ?? view.settings?.tidy?.model ?? 'helper'))
    const hasPlugin = hasTidyPlugin()
    $('memory-model').disabled = !on && !hasPlugin
    $('memory-model').title = hasPlugin ? t`选择记忆整理模型。插件只使用所选模型，不会自动换用其他模型。` : t`「现在整理」和边玩边整理用哪个模型：和「设置 → 长期记忆」里的是同一个`
    $('memory-export').disabled = !view.entries.length
    // Gone meanwhile (a tidy, another window): no longer ticked.
    if (memoryUi.picked) memoryUi.picked = new Set(view.entries.filter(entry => memoryUi.picked.has(entry.id)).map(entry => entry.id))
    renderPickBar()
    const shown = shownMemory()
    const kinds = MEMORY_KINDS()
    const groups = Object.keys(kinds).map(kind => {
      const entries = shown.filter(entry => entry.kind === kind)
      const adding = memoryUi.editing === 'new' && kind === 'person' ? [memoryEditor({ id: 'new', kind: 'person', title: '', keys: [], text: '' })] : []
      if (!entries.length && !adding.length) return null
      return el('section', { class: 'memory-group' }, [el('h3', { text: `${kinds[kind]} · ${entries.length}` }), ...adding, ...entries.map(memoryCard)])
    })
    const empty = !groups.some(Boolean) && view.entries.length ? el('p', { text: t`没有符合条件的记忆` }) : !view.entries.length && memoryUi.editing !== 'new' ? el('p', { class: 'muted small', text: t`压缩上下文之后，这里会列出模型记下的人物、事件、物品与地点、约定与伏笔。也可以自己新增。` }) : null
    $('memory-list').replaceChildren(...[!memoryUi.editing && !memoryUi.picked && memoryHistory(view), empty, ...groups].filter(Boolean))
  }

  const storyBasis = () => ({ fact: t`事实`, rumor: t`传闻`, guess: t`推测` })
  const storyState = () => ({ open: t`待办`, done: t`已履行`, cancelled: t`已取消`, past: t`过往` })

  function memoryStorySummary(story) {
    if (!story) return ''
    const audience = story.knownBy?.length ? t`仅 ${story.knownBy.join(', ')} 知情` : story.knownBy ? t`知情人待核实` : ''
    return [story.when, storyBasis()[story.basis], storyState()[story.state], audience, story.muted && t`仅留档`].filter(Boolean).join(' · ')
  }

  function memoryField(label, control, wide = false) {
    return el('label', { class: wide ? 'memory-field wide-field' : 'memory-field' }, [label, control])
  }

  function memoryStoryEditor(story = {}) {
    const flag = (label, control) => el('label', { class: 'check-row' }, [control, label])
    const input = (value = '') => el('input', { value })
    const select = (options, selected) => el('select', {}, Object.entries({ '': '—', ...options }).map(([value, text]) => el('option', { value, text, selected: value === selected })))
    const when = input(story.when)
    const people = input(story.people?.join(', '))
    const known = input(story.knownBy?.join(', '))
    const basis = select(storyBasis(), story.basis)
    const state = select(storyState(), story.state)
    const muted = el('input', { type: 'checkbox', checked: story.muted })
    const clear = el('input', { type: 'checkbox', onchange: () => { known.disabled = clear.checked } })
    const names = box => box.value.split(/[,，、]/).map(x => x.trim()).filter(Boolean)
    const node = el('details', { class: 'memory-story' }, [
      el('summary', { text: t`剧情标注` }),
      el('div', { class: 'memory-story-grid' }, [
        memoryField(t`剧情时间`, when, true), memoryField(t`依据`, basis), memoryField(t`进度`, state),
        memoryField(t`涉及人物（用逗号隔开）`, people, true),
        memoryField(t`仅谁知情（用逗号隔开）`, known, true),
      ]),
      el('div', { class: 'memory-story-flags' }, [
        story.knownBy ? flag(t`解除知情限制`, clear) : null,
        flag(t`仅留档`, muted),
      ]),
      el('p', { class: 'small muted', text: t`限定知情人或仅留档的条目不会自动发给模型。标注不隐藏原文或剧情存档。` }),
    ])
    function read() {
      const data = {}
      const involved = names(people)
      const audience = clear.checked ? [] : names(known)
      if (when.value.trim().length > 40 || involved.length > 12 || audience.length > 12 ||
          [...involved, ...audience].some(n => n.length > 32) || /[〔〕<>]/.test(when.value + people.value + known.value)) {
        node.open = true
        throw new Error(t`时间最多 40 字，人物每栏最多 12 人，每人最多 32 字。请去掉尖括号和六角括号。`)
      }
      if (when.value.trim()) data.when = when.value.trim()
      if (involved.length) data.people = involved
      if (!clear.checked && (story.knownBy || audience.length)) data.knownBy = audience
      if (basis.value) data.basis = basis.value
      if (state.value) data.state = state.value
      if (muted.checked) data.muted = true
      return Object.keys(data).length ? data : null
    }
    return { node, read }
  }

  function memoryCard(entry) {
    const summary = memoryStorySummary(entry.story)
    if (memoryUi.editing === entry.id) return memoryEditor(entry)
    const small = (text, title, onclick, extra = {}) => el('button', { type: 'button', class: 'btn small ghost', text, title, onclick, disabled: !!memoryUi.editing || memoryUi.view.folded, ...extra })
    const picked = memoryUi.picked
    const box = picked && el('input', { type: 'checkbox', class: 'memory-pick', checked: picked.has(entry.id), onchange: () => {
      if (box.checked) memoryUi.picked.add(entry.id)
      else memoryUi.picked.delete(entry.id)
      renderPickBar()
    } })
    return el('article', { class: `memory-entry${entry.pinned ? ' pinned' : ''}` }, [
      el('div', { class: 'memory-head' }, [
        picked ? el('label', { class: 'check-row' }, [box, el('strong', { text: entry.title })]) : el('strong', { text: entry.title }),
        !entry.edited && entry.source ? el('span', { class: 'muted small', text: ({ tidy: t`边玩边整理`, compaction: t`压缩时`, import: t`导入的存档`, plugin: t`插件写的`, merge: t`合并来的` })[entry.source] ?? '' }) : null,
        entry.pinned ? el('span', { class: 'chip', text: t`固定` }) : null,
        entry.edited ? el('span', { class: 'chip quiet', title: t`你改过或新增的条目：之后模型整理时不会覆盖它`, text: t`你改过` }) : null,
        el('span', { class: 'spacer' }),
        entry.from !== undefined ? small(memoryTurns(entry), t`跳到这一轮的原文`, () => jumpToTurn(entry.sourceId), { disabled: !entry.sourceId }) : null,
        picked ? null : el('div', { class: 'memory-actions' }, [
          small(entry.pinned ? t`取消固定` : t`固定`, t`固定优先想起，仍受字数和知情限制；未手改的内容可随剧情更新`, () => saveMemoryEntries({ type: 'pin', id: entry.id, pinned: !entry.pinned })),
          small(t`修改`, '', () => editMemory(entry.id)),
          small(t`删除`, '', () => { if (confirm(t`从当前分支删除「${entry.title}」？同名记忆不再自动记回。原文、剧情存档和其他分支不变。`)) saveMemoryEntries({ type: 'delete', id: entry.id }) }),
        ]),
      ]),
      // {{user}} and {{char}} as the names; the entry keeps them, so an edit shows what is stored.
      el('p', { class: 'memory-text', text: entry.text.replace(/\{\{user\}\}/gi, ui.chat?.names.user ?? '{{user}}').replace(/\{\{char\}\}/gi, ui.chat?.names.char ?? '{{char}}') }),
      summary ? el('div', { class: 'memory-label small', text: summary }) : null,
      entry.keys.length ? el('div', { class: 'chips' }, entry.keys.map(key => el('span', { class: 'chip quiet', text: key }))) : null,
    ])
  }

  function editMemory(id) {
    memoryUi.editing = id
    renderMemory()
    memoryUi.editor?.scrollIntoView({ block: 'start' })
  }

  function memoryEditor(entry) {
    if (memoryUi.editor) return memoryUi.editor
    const kinds = MEMORY_KINDS()
    const kind = el('select', {}, Object.entries(kinds).map(([value, label]) => el('option', { value, text: label })))
    kind.value = entry.kind
    const title = el('input', { value: entry.title, maxlength: '40', placeholder: t`标题，比如人名或一件事的名字` })
    const keys = el('input', { value: entry.keys.join(', '), placeholder: t`关键词，用逗号隔开：人名、别名、称呼、地名、物品名` })
    const text = el('textarea', { rows: '4', maxlength: '600', placeholder: t`具体的事实：发生了什么、说过的话、约定、物品去向…` })
    text.value = entry.text
    const annotations = memoryStoryEditor(entry.story)
    const save = () => {
      let story
      try { story = annotations.read() } catch (error) { return showMemoryFailure(error.message) }
      const changed = { ...entry, story, kind: kind.value, title: title.value.trim(), keys: keys.value.split(/[,，、;；]/).map(key => key.trim()).filter(Boolean), text: text.value.trim(), edited: true }
      if (!changed.title || !changed.text) return showMemoryFailure(t`标题和正文都要写`)
      saveMemoryEntries({ type: entry.id === 'new' ? 'add' : 'edit', id: entry.id, entry: changed })
    }
    return memoryUi.editor = el('article', { class: 'memory-entry editing' }, [
      el('div', { class: 'memory-edit-title' }, [memoryField(t`类型`, kind), memoryField(t`标题`, title)]),
      memoryField(t`关键词`, keys),
      memoryField(t`内容`, text),
      annotations.node,
      el('div', { class: 'row end' }, [
        el('button', { type: 'button', class: 'btn small ghost', text: t`取消`, onclick: () => { if (!memoryUi.busy) { memoryUi.editor = null; memoryUi.editing = null; renderMemory() } } }),
        el('button', { type: 'button', class: 'btn small primary', text: t`保存`, onclick: save }),
      ]),
    ])
  }

  function showMemoryFailure(message) {
    const status = $('memory-status')
    status.hidden = false
    status.className = 'small warn'
    status.textContent = message
  }

  // A second reader changed some other item. Re-apply only a single independent
  // edit to a fresh version, never the whole old book or a different story.
  function independentNote(before, after, op) {
    if (!before.storyRevision || before.storyRevision !== after.storyRevision || before.nodeId !== after.nodeId ||
        before.baseRevision === after.baseRevision || after.folded) return false
    if (op.type === 'add') {
      const key = title => title.replace(/\s+/g, '').toLowerCase()
      const same = e => key(e.title) === key(op.entry.title)
      return ![before, after].some(view => view.entries.some(same) || view.blocked.some(same))
    }
    if (!['edit', 'pin', 'delete'].includes(op.type)) return false
    const find = (view, id) => view.entries.find(e => e.id === id)
    return (op.ids ?? [op.id]).every(id => {
      const old = find(before, id)
      return !!old && JSON.stringify(old) === JSON.stringify(find(after, id))
    })
  }

  async function saveNote(chatId, before, op, request) {
    const path = `/api/chats/${chatId}/memory`
    const put = ({ nodeId, baseRevision }) => api(path, { method: 'PUT', body: { nodeId, baseRevision, ops: [op] } })
    try {
      return await put(before)
    } catch (error) {
      if (error.code !== 'memory-conflict' || !currentMemory(request) || !['add', 'edit', 'pin', 'delete'].includes(op.type)) throw error
      const latest = await api(path).catch(() => null)
      if (!latest || !currentMemory(request) || !independentNote(before, latest, op)) throw error
      return put(latest)
    }
  }

  const saveMemoryEntries = guard(async (op, done) => {
    if (memoryUi.busy || ui.chat?.id !== memoryUi.chatId) return
    const request = ++memoryUi.request
    memoryUi.busy = true
    try {
      const view = await saveNote(memoryUi.chatId, memoryUi.view, op, request)
      if (!currentMemory(request)) return
      Object.assign(memoryUi, { view, editing: null, editor: null, picked: null })
      if (view.shortened) toast(t`部分内容过长或重复，已精简，请核对`)
      ui.chat.memoryEntries = view.entries.length
      ui.chat.memoryFull = view.skipped
      renderMemory()
      renderMemoryPill()
      done?.(view)
    } catch (error) {
      if (currentMemory(request)) showMemoryFailure(error.message)
    } finally {
      if (currentMemory(request)) memoryUi.busy = false
    }
  })

  /** 记忆簿 → 第 N 轮: the window closes on the player message of that turn. */
  function jumpToTurn(nodeId) {
    // Opened from the visual novel's own 记忆: the text it would show is behind the picture.
    if (vnUi.isOn(ui.chat?.cardId)) return toast(t`退出视觉小说模式后才能跳到这一轮的原文`)
    if (!showMessage(nodeId, () => $('memory-dialog').close())) toast(t`这一轮不在当前显示的对话里`)
  }
  /** The transcript at a message, which lights up a moment. → false when it is not there. `first`: what to do before. */
  function showMessage(nodeId, first = () => {}) {
    if (nodeId) ensureShown(nodeId)
    const locate = () => nodeId && $('transcript').querySelector(`.msg[data-id="${CSS.escape(nodeId)}"]`)
    let article = locate()
    if (article?.classList.contains('fold-away')) {
      unfold(article)
      article = locate()
    }
    if (!article) return false
    first()
    // Once the window has given the focus back (that scrolls to where it was), in one go: usually far up the story.
    requestAnimationFrame(() => {
      if (!article.isConnected) return
      settleScroll(() => $('transcript').scrollTo({ top: Math.max(0, article.offsetTop - 12), behavior: 'instant' }))
      article.classList.remove('found')
      void article.offsetWidth
      article.classList.add('found')
    })
    return true
  }

  const tidyMemoryNow = guard(async () => {
    if (memoryUi.busy) return
    const request = ++memoryUi.request
    memoryUi.view = { ...memoryUi.view, tidying: true, memoryError: null }
    renderMemory()
    try {
      const view = await api(`/api/chats/${ui.chat.id}/memory/tidy`, { method: 'POST', body: {} })
      if (!currentMemory(request) || memoryUi.editing) return
      memoryUi.view = view
      toast(view.wrote ? t`记忆簿已更新` : t`本次没有更新记忆，请检查剧情或记忆是否有变化`)
    } finally {
      const latest = currentMemory(request) && await api(`/api/chats/${memoryUi.chatId}/memory`).catch(() => null)
      if (!latest && currentMemory(request)) {
        memoryUi.view.tidying = false
        renderMemory()
      }
      if (latest && currentMemory(request)) {
        if (memoryUi.editing) memoryUi.view.tidying = false
        else memoryUi.view = latest
        ui.chat.memoryEntries = memoryUi.view.entries.length
        ui.chat.memoryFull = memoryUi.view.skipped
        renderMemory()
        renderMemoryPill()
      }
    }
  })

  // ── 合并条目: the book brought to about as many entries as the player says (engine.condenseMemory) ──

  const condensingText = ({ done, total, pass }) => (pass ? t`正在合并条目，第 ${pass + 1} 遍：${done} / ${total}` : t`正在合并条目：${done} / ${total}`)

  /** How far it is, asked for every so often while it runs (also for a window opened meanwhile). */
  async function watchCondense(request) {
    while (currentMemory(request)) {
      await new Promise(resolve => setTimeout(resolve, 1500))
      if (!currentMemory(request)) return
      const view = await api(`/api/chats/${memoryUi.chatId}/memory`).catch(() => null)
      if (!view || !currentMemory(request)) continue
      if (memoryUi.editing) return
      memoryUi.view = view
      renderMemory()
      if (!view.condensing) return
    }
  }

  function openCondense() {
    const { entries, least } = memoryUi.view
    const box = $('memory-condense-target')
    box.min = String(least)
    box.max = String(entries.length - 1)
    box.value = String(Math.min(entries.length - 1, Math.max(least, Math.round(entries.length / 2))))
    $('memory-condense-box').hidden = false
    noteCondense()
    box.focus()
    box.select()
  }

  /** What the number typed comes to: how many calls, or why it cannot be. */
  function noteCondense() {
    const { entries, least } = memoryUi.view
    const target = Number($('memory-condense-target').value)
    const ok = Number.isInteger(target) && target >= least && target < entries.length
    $('memory-condense-go').disabled = !ok
    const kinds = Object.keys(MEMORY_KINDS()).map(kind => entries.filter(entry => entry.kind === kind).length)
    const calls = kinds.reduce((sum, count) => sum + Math.ceil(count / 50), 0)
    $('memory-condense-note').textContent = ok
      ? t`现在 ${entries.length} 条。大约调用模型 ${calls} 次，一遍不够会再来一两遍；用下面「整理用」的模型。固定的、你改过的和限定知情人的条目不动。合并后可以在「最近修改与撤销」里撤销。`
      : t`可以填 ${least} 到 ${entries.length - 1}：固定的、你改过的和限定知情人的条目不会动`
  }

  const condenseMemoryNow = guard(async () => {
    if (memoryUi.busy || memoryUi.editing) return
    const target = Number($('memory-condense-target').value)
    const chatId = memoryUi.chatId
    const request = ++memoryUi.request
    $('memory-condense-box').hidden = true
    memoryUi.view = { ...memoryUi.view, tidying: true, memoryError: null }
    renderMemory()
    watchCondense(request)
    let view = null
    try {
      view = await api(`/api/chats/${chatId}/memory/condense`, { method: 'POST', body: { target } })
      const { before, after, failed } = view.condensed ?? {}
      if (view.condensed) toast(failed ? t`记忆簿从 ${before} 条合并到 ${after} 条；有 ${failed} 批没成功，那些条目没动` : t`记忆簿从 ${before} 条合并到 ${after} 条`)
    } finally {
      view = view ?? await api(`/api/chats/${chatId}/memory`).catch(() => null)
      if (view && ui.chat?.id === chatId) {
        ui.chat.memoryEntries = view.entries.length
        renderMemoryPill()
      }
      if (currentMemory(request)) {
        if (view && !memoryUi.editing) memoryUi.view = view
        else memoryUi.view.tidying = false
        renderMemory()
      }
    }
  })

  const cancelTidy = guard(async () => {
    const id = ui.chat.id
    await api(`/api/chats/${id}/memory/cancel`, { method: 'POST', body: {} })
    if (ui.chat?.id !== id) return
    toast(t`已停止整理`)
  })

  const exportMemory = guard(async () => {
    const request = memoryUi.request
    const book = await api(`/api/chats/${ui.chat.id}/memory/worldbook`)
    if (!currentMemory(request)) return
    if (Object.values(book.entries).some(e => e.disable) && !confirm(t`导出文件包含限定知情人或仅留档的正文。这些条目在世界书里默认禁用，仍要导出吗？`)) return
    saveFile(`${book.name}.json`, JSON.stringify(book, null, 2), t`已导出记忆簿：可以在世界书里导入，或导入 SillyTavern`)
  })

  return {
    memoryUi, openMemory, renderMemoryPill, renderMemory, cancelTidy, showMessage, editMemory, tidyMemoryNow, openCondense,
    noteCondense, condenseMemoryNow, pickAllMemory, deletePickedMemory, pickMemory, switchMemory, exportMemory,
  }
}
