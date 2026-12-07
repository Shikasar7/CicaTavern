// Preset manager: SillyTavern Chat Completion presets with their prompt toggles.
// Prompts marked 前缀 are rendered into a chat's frozen system prompt when it
// starts (or when the preset is applied to it again); 每轮 prompts are rendered
// into every turn, so toggling those takes effect on the next message.
import { t } from '/i18n.js'
import { BASIC_ID, VN_ID, builtinKey } from '/shared/basic.js'
import { buttonLabels, runsOnPage } from '/shared/th-api.js'
import { workshopTrustRow } from '/regex.js'
import { basicField, fieldsOf, ownEntryName } from '/basic-options.js'

// The built-in preset is '' in this list (the default setting); chats name it BASIC_ID. The visual novel
// preset is VN_ID in both.
// Chats from before it existed have none (null): they show here too, as not yet applied.
const listId = chat => (chat?.presetId === BASIC_ID ? '' : chat?.presetId ?? '')

// What each placement of the prompts after the chat history means for the player.
const POST_MODE_NOTES = {
  prefix: t`「放进前缀」：这些条目只在开局写一次，放在系统提示的最后，之后每轮只附一句提醒（骰子、引用你输入这类每轮会变的段落除外）。最省钱，但它们离模型正要写的回复最远，模型容易不当回事：破限的效果、选项和状态栏这类格式要求最容易打折扣。`,
  latest: t`「同酒馆」（新导入的预设默认用这个）：和 SillyTavern 一样，每轮把这些条目重新发在你这条消息的后面，紧挨着模型要写的回复，效果最接近在酒馆里用；上一轮发的会拿掉，不在历史里越攒越多。用 Claude 格式的接口（Anthropic 官方或 Claude 中转）时，它们作为单独的消息跟在后面，历史一字不改，缓存和「放进前缀」一样省；其他接口附在你这条消息里，每轮多一点缓存写入，很便宜。少数低价 Claude 中转对这种方式处理不好（多算 token、缓存时有时无），遇到这种情况换「每轮都留」。`,
  turn: t`「每轮都留」：也是每轮附在你这条消息的最后，效果和「同酒馆」差不多。区别是发过的会留在历史里不拿掉：历史从来不改，各家中转都能稳定命中缓存；但条目每轮都多存一份，上下文涨得快，条目越长越明显。`,
}
// Which to pick, under the three.
const POST_MODE_ADVICE = t`怎么选：导入的 SillyTavern 预设想要和在酒馆里一样的效果（破限、输出格式），选「同酒馆」；最在意省钱选「放进前缀」；用的中转缓存不稳时选「每轮都留」。`

// Only where the subscription exists (the personal edition): what 同酒馆 does there.
const SUBSCRIPTION_NOTE = t`只对自定义供应商生效，Claude 订阅下同「每轮都留」。`
const modeNote = mode => {
  const note = POST_MODE_NOTES[mode] ?? POST_MODE_NOTES.prefix
  return mode === 'latest' && document.documentElement.dataset.featureSubscription === 'true' ? `${note}${SUBSCRIPTION_NOTE}` : note
}

/** What one Tavern Helper script does here, in a line (a preset's, and the global ones: web/global-scripts.js). */
export function scriptWhere(item) {
  const parts = []
  if (item.kind === 'hooks') parts.push(t`跟着变量更新，在服务器的沙盒里运行（手机上也一样）`)
  else if (item.kind === 'custom' && item.remote) parts.push(t`从网址加载（${item.hosts.join(t`、`)}），打开「加载酒馆助手脚本库」后在页面上运行`)
  else if (runsOnPage(item)) parts.push(item.kind === 'schema' ? t`变量规则，也是整套程序：打开对话时在页面上运行` : t`打开对话时在页面上运行`)
  else if (item.kind === 'mvu') parts.push(t`MVU 框架，这个应用已内置，不用运行`)
  else if (item.kind === 'upkeep') parts.push(t`管 SillyTavern 设置的小工具，这里用不上`)
  else if (item.kind === 'updater') parts.push(t`检查作者更新的工具，这里不运行`)
  else parts.push(t`变量规则，这里以角色卡的为准，不运行`)
  if (item.buttons?.length) parts.push(t`按钮：${buttonLabels(item.buttons).join(t`、`)}`)
  if (item.uses?.includes('model')) parts.push(t`自己调用模型要你允许`)
  if (item.stPage) parts.push(t`改 SillyTavern 自己页面（消息列表、菜单）的部分不起作用`)
  if (item.stRequest) parts.push(t`改 SillyTavern 组装和发出请求的部分（当前预设的设置、工具调用、拦截请求）不起作用：这里的请求由程序在后台发。它因此每次都弹提示的话，可以关掉它，预设的提示词照常用`)
  if (item.missing?.length) parts.push(t`这些函数这里没有：${item.missing.join(t`、`)}`)
  return parts.join(t`；`)
}

const MARKER_LABEL = {
  chatHistory: t`聊天记录`,
  charDescription: t`角色描述`,
  charPersonality: t`角色性格`,
  scenario: t`场景`,
  personaDescription: t`你的角色设定`,
  worldInfoBefore: t`世界书（角色之前）`,
  worldInfoAfter: t`世界书（角色之后）`,
  dialogueExamples: t`对话示例`,
}
const ROLE_LABEL = { user: t`用户`, assistant: 'AI' }
const ROLE_OPTIONS = [['system', t`系统`], ['user', t`用户`], ['assistant', t`AI 助手`]]
const PLACEMENT = {
  prefix: [t`前缀`, t`写进对话开局时的固定前缀：缓存友好，改动后要对当前对话点「应用」才生效`],
  turn: [t`每轮`, t`每轮随玩家消息发送（含每轮变化的宏，如 {{lastUserMessage}}、骰子）：改动下一轮就生效。发过的会留在历史里`],
  split: [t`部分每轮`, t`含每轮变化的宏的段落随玩家消息发送，其余段落写进固定前缀`],
}

/**
 * @param deps - { api, el, toast, guard, getChat, isGenerating, onChatChanged(chatView), onPresetEdited(id), onBasicChanged(settings) }
 */
/**
 * @param deps - { …, openTalk(options) (talk-dialog.js: 对话修改 on the preset shown), openScriptPermissions(preset)
 *   (card-permissions.js: what the preset's scripts may do) }
 */
export function initPresets({ api, el, toast, guard, saveFile, getChat, isGenerating, onChatChanged, onPresetEdited, onBasicChanged, openTalk, openScriptPermissions }) {
  // 拖动调整顺序 (web/sort-rows.js): a grip on each row that moves; ↑ 上移 / ↓ 下移 stay for the keyboard and a phone.
  const grip = () => el('span', { class: 'drag-handle', title: t`拖动调整顺序`, 'aria-hidden': 'true', text: '⋮⋮' })
  function sortable(list, rows, onMove) {
    import('/sort-rows.js')
      .then(({ sortRows }) => sortRows(list, {
        rows,
        handle: '.drag-handle',
        key: 'id',
        // Not saved: drawn again from what is.
        onMove: guard(async keys => {
          try {
            await onMove(keys)
          } catch (error) {
            renderMain()
            throw error
          }
        }),
      }))
      .catch(() => {})
    return list
  }

  const $ = id => document.getElementById(id)
  const state = {
    list: [],
    defaultId: '',
    selected: null, // preset id, or '' for the built-in preset
    detail: null,
    query: '',
    open: new Set(), // expanded prompt ids
    stale: new Set(), // preset ids whose prefix changed since the current chat applied them
  }

  async function open(selectId) {
    const [list, settings] = await Promise.all([api('/api/presets'), api('/api/settings')])
    state.list = list
    state.defaultId = settings.presetId || ''
    const chat = getChat()
    const wanted = selectId ?? (chat ? listId(chat) : state.defaultId)
    await select(wanted === VN_ID || list.some(p => p.id === wanted) ? wanted : '')
    if (!$('preset-dialog').open) $('preset-dialog').showModal()
  }

  async function select(id) {
    state.selected = id
    state.query = ''
    state.open.clear()
    state.detail = await api(`/api/presets/${id || BASIC_ID}`)
    renderNav()
    renderMain()
  }

  async function refreshList() {
    state.list = await api('/api/presets')
    renderNav()
  }

  function renderNav() {
    const chat = getChat()
    const item = (id, name, sub) => {
      const tags = []
      if (state.defaultId === id) tags.push(el('span', { class: 'tag', text: t`默认` }))
      if (chat && listId(chat) === id) tags.push(el('span', { class: 'tag', text: t`当前对话` }))
      return el('li', { class: state.selected === id ? 'active' : '', onclick: () => guard(select)(id) }, [
        el('div', { class: 'item-title' }, [el('span', { class: 'item-main', text: name }), ...tags]),
        el('div', { class: 'item-sub', text: sub }),
      ])
    }
    $('preset-list').replaceChildren(
      item('', t`基础预设`, t`应用自带，轻量，选项和条目可改`),
      item(VN_ID, t`视觉小说预设`, t`应用自带，对白多、旁白短，适合视觉小说模式`),
      ...state.list.map(p => item(p.id, p.name, t`启用 ${p.enabled}/${p.prompts} 条${p.regexScripts ? t`　正则 ${p.regexScripts}` : ''}`)),
    )
  }

  // ─── Main column ──────────────────────────────────────────────────────
  /** Title, meta line, actions and the apply bar: everything a toggle can change above the list. */
  function headParts() {
    const chat = getChat()
    const id = state.selected
    const detail = state.detail
    const isDefault = state.defaultId === (id ?? '')
    const inChat = chat && listId(chat) === (id ?? '')
    // A chat from before the built-in preset still has the plain built-in rules in its prefix.
    const stale = inChat && (state.stale.has(id) || (detail.builtin && !chat.presetId))

    const actions = el('div', { class: 'preset-actions' }, [
      el('button', { class: 'btn small', type: 'button', disabled: isDefault, text: isDefault ? t`已是新对话默认` : t`设为新对话默认`, onclick: guard(setDefault) }),
      chat ? el('button', {
        class: `btn small${stale ? ' primary' : ''}`, type: 'button', disabled: (inChat && !stale) || isGenerating(),
        text: inChat && !stale ? t`当前对话正在用` : t`用于当前对话`, onclick: guard(applyToChat),
      }) : null,
      detail.builtin ? null : el('button', { class: 'btn small', type: 'button', text: t`对话修改`, title: t`说说想怎么改，或者问问某一条在做什么：向导把要改的条目整条写出来，勾上的才会改进预设`, onclick: () => talkAbout() }),
      detail.builtin ? null : el('button', { class: 'btn small', type: 'button', text: t`导出`, title: t`连同在这里做的修改存成文件，用来搬到另一台设备（手机版）`, onclick: guard(exportPreset) }),
      detail.builtin ? null : el('button', { class: 'btn small danger', type: 'button', text: t`删除`, onclick: guard(remove) }),
      detail.builtin ? el('button', { class: 'btn small', type: 'button', text: t`恢复默认`, title: t`选项、改过的文字、自己加的条目和正则都回到应用自带的样子`, onclick: guard(resetBasic) }) : null,
    ])
    const applyBar = stale ? el('div', { class: 'preset-apply' }, [
      el('span', { text: detail.builtin && !chat.presetId ? t`当前对话开始时还没有基础预设，用的是旧的内置规则。应用后改用基础预设，下一轮会重新写入一次缓存。` : t`当前对话的固定前缀还是改动前的版本。应用后，下一轮会重新写入一次缓存。` }),
      el('button', { class: 'btn small primary', type: 'button', disabled: isGenerating(), text: t`应用到当前对话`, onclick: guard(applyToChat) }),
    ]) : null

    if (detail.builtin) {
      return [
        el('header', { class: 'preset-head' }, [
          el('h3', { class: 'preset-title', text: id === VN_ID ? t`视觉小说预设` : t`基础预设` }),
          el('div', { class: 'preset-meta', text: id === VN_ID
            ? t`应用自带，按视觉小说、galgame 的写法讲故事：对白为主，旁白和场景描写简明，段落短，适合在文字框里一句一句读。基础预设的选项这里也都有，另存一份，互不影响。固定前缀里约 ${detail.rules.length.toLocaleString()} 字。改了选项对新对话生效，正在进行的对话点「应用到当前对话」。`
            : t`应用自带的轻量预设：叙述规则加上下面这些选项，固定前缀里约 ${detail.rules.length.toLocaleString()} 字。改了选项对新对话生效，正在进行的对话点「应用到当前对话」。你在设置里写的文风要求照常生效。` }),
          actions,
        ]),
        applyBar,
      ]
    }

    const prefixChars = sumChars(detail, 'prefix')
    const turnChars = sumChars(detail, 'turn')
    const ignored = [
      detail.params?.temperature != null ? t`温度 ${detail.params.temperature}` : '',
    ].filter(Boolean)
    const meta = [
      t`启用 ${detail.enabled}/${detail.prompts.filter(p => !p.marker).length} 条：前缀约 ${prefixChars.toLocaleString()} 字，每轮约 ${turnChars.toLocaleString()} 字`,
      detail.regexScripts ? t`${detail.regexScripts} 条正则随预设生效` : '',
      detail.helperScripts ? helperMeta(detail) : '',
      detail.params?.maxTokens ? t`最大回复长度 ${detail.params.maxTokens} token：只告诉模型，超过也不截断` : '',
      ignored.length ? t`${ignored.join(t`、`)} 不使用（用模型自己的默认值）` : '',
    ].filter(Boolean)
    return [
      el('header', { class: 'preset-head' }, [
        el('h3', { class: 'preset-title', text: detail.name }),
        el('div', { class: 'preset-meta', text: meta.join(t`。`) + t`。` }),
        actions,
        // From the workshop: whether what its regex builds runs (第五次复核 Q2).
        detail.workshop && detail.regexScripts ? workshopTrustRow(el, `preset:${detail.id}`, detail.workshopPrint, undefined, { unreviewed: detail.workshopUnreviewed === true, name: detail.name }) : null,
      ]),
      applyBar,
    ]
  }

  /** The built-in preset's page: its options, then its entries (its own paragraphs and the player's), editable. */
  function renderBasic(main, head) {
    const detail = state.detail
    // Every pick so far: each save sends all of them (the server keeps the options whole), or a second pick
    // sent the page's first options again and undid the one before.
    let options = { ...detail.options }
    const fields = fieldsOf(detail.id)
    const pick = guard(async (key, value) => {
      options = { ...options, [key]: value }
      const settings = await api('/api/settings', { method: 'PUT', body: { [builtinKey(detail.id)]: options } })
      state.detail = await api(`/api/presets/${detail.id}`)
      onBasicChanged?.(settings)
      const field = fields.find(f => f.key === key || f.keys?.includes(key))
      if (field?.prompt !== false && !field?.perTurn) markStale()
      renderHead()
      rules.textContent = state.detail.rules
      // An option picks which of its paragraphs is in the list.
      $('prompt-list')?.replaceChildren(...state.detail.prompts.map(basicRow))
    })
    const rules = el('pre', { class: 'basic-rules', text: detail.rules })
    main.replaceChildren(...[
      head,
      el('div', { class: 'basic-body' }, [
        el('div', { class: 'basic-options' }, fields.map(field => basicField(el, field, field.kind === 'range' ? detail.options : detail.options[field.key], { onPick: pick }))),
        el('div', { class: 'preset-tools' }, [
          el('span', { class: 'basic-section', text: t`条目` }),
          el('button', { type: 'button', class: 'btn small', text: t`＋ 新增条目`, onclick: guard(addBasicPrompt) }),
          el('p', { class: 'seg-note', text: t`上面的选项决定用哪几段，每段的文字都可以点开改，改过的会标「已改」，点「恢复默认」回到原文。改的是这个选项值下的那一段：比如改了「文风 · 电影感」，换成别的文风时用那种文风的原文，换回来还是你改的。角色卡、你的角色设定和世界书由卡决定，不在这里改。` }),
        ]),
        // Only the player's own entries move, among themselves.
        sortable(el('ul', { class: 'prompt-list', id: 'prompt-list' }, detail.prompts.map(basicRow)), '.prow.movable', keys => saveBasic({ order: keys })),
        el('details', { class: 'basic-preview' }, [el('summary', { text: t`选项和条目加进「每轮回复都要遵守」一节的内容` }), rules]),
        state.list.length ? null : el('p', { class: 'basic-import', text: t`想用 SillyTavern 的预设：在它的「AI 响应配置」里导出预设 JSON（或用 SillyTavern/data/default-user/OpenAI Settings 里的文件），点左上角「导入」或拖进窗口。` }),
      ]),
    ].filter(Boolean))
  }

  // A built-in preset's entries the card fills in.
  const BASIC_MARKER = {
    card: t`状态说明、文风、你的角色、角色卡、作者的指示、常驻设定`,
    everyTurn: t`「每轮回复都要遵守」一节从这里开始`,
    cardLate: t`角色卡的每轮指示、放在后面的常驻设定`,
    chatHistory: t`聊天记录`,
  }
  const BASIC_PLACE = [['top', t`开头（基本规则后）`], ['rules', t`每轮回复都要遵守`], ['turn', t`每轮随消息发送`]]
  const placeBadge = place => (place === 'turn' ? [t`每轮`, 'turn', PLACEMENT.turn[1]] : [t`前缀`, 'prefix', PLACEMENT.prefix[1]])

  /** An own entry's name: the option it comes from and the value picked (文风 · 电影感). */
  const basicName = p => ownEntryName(state.detail.id, p)

  function basicRow(p) {
    if (p.kind === 'marker') return el('li', { class: `prow marker${p.slot === 'chatHistory' ? ' chatlog' : ''}`, 'data-id': p.id, text: BASIC_MARKER[p.slot] ?? p.slot })
    const name = p.kind === 'own' ? basicName(p) : p.name
    let row = null
    const toggle = el('input', { type: 'checkbox', class: 'switch', checked: p.enabled, 'aria-label': t`启用「${name}」` })
    toggle.addEventListener('change', guard(async () => {
      const enabled = toggle.checked
      row.classList.toggle('off', !enabled)
      try {
        await saveBasic({ prompts: [{ id: p.id, enabled }] }, false)
        p.enabled = enabled
        if (p.place !== 'turn') markStale()
        renderHead()
      } catch (error) {
        toggle.checked = !enabled
        row.classList.toggle('off', enabled)
        throw error
      }
    }))
    const [label, kind, tip] = placeBadge(p.place)
    const open = state.open.has(p.id)
    const title = el('button', { type: 'button', class: 'prow-name', text: name, title: t`展开编辑`, 'aria-expanded': String(open) })
    const pencil = el('button', { type: 'button', class: 'prow-edit', title: t`编辑内容`, 'aria-label': t`编辑「${name}」`, text: '✎' })
    const more = el('div', { class: 'prow-more' }, el('div'))
    row = el('li', { class: `prow${p.enabled ? '' : ' off'}${open ? ' open' : ''}${p.kind === 'added' ? ' movable' : ''}`, 'data-id': p.id }, [
      el('div', { class: 'prow-line' }, [
        p.kind === 'added' ? grip() : null,
        toggle,
        title,
        p.kind === 'added' ? el('span', { class: 'badge role', text: t`自己加的` }) : null,
        p.edited ? el('span', { class: 'badge role edited', text: t`已改` }) : null,
        el('span', { class: `badge place ${kind}`, title: tip, text: label }),
        el('span', { class: 'prow-size', text: t`${p.content.length.toLocaleString()} 字` }),
        pencil,
      ]),
      more,
    ])
    if (open) fillBasicEditor(more, p)
    const expand = () => {
      const opening = !row.classList.contains('open')
      if (opening) {
        fillBasicEditor(more, p)
        state.open.add(p.id)
        requestAnimationFrame(() => row.classList.add('open'))
      } else {
        state.open.delete(p.id)
        row.classList.remove('open')
      }
      title.setAttribute('aria-expanded', String(opening))
    }
    title.addEventListener('click', expand)
    pencil.addEventListener('click', expand)
    return row
  }

  function fillBasicEditor(more, p) {
    const holder = more.firstChild
    if (holder.firstChild) return
    const area = el('textarea', { spellcheck: 'false' })
    area.value = p.content
    area.addEventListener('change', guard(async () => {
      if (area.value === p.content) return
      await saveBasic({ prompts: [{ id: p.id, content: area.value }] })
      if (p.place !== 'turn') markStale()
      toast(t`已保存这条内容`)
    }))
    const notes = []
    if (p.slot === 'format') notes.push(t`这段告诉模型回复里要写哪些块。<time_box>、<choices>、<self_check> 这些标签名和格式是页面认的：改了名字或格式，时间框、行动选项就显示不出来，写前自查也藏不住。只想改措辞时别动标签；改坏了点「恢复默认」。`)
    if (p.kind === 'own') notes.push(t`{{user}} 是你的角色名，{{char}} 是角色卡名，发送时换成名字。`)
    const actions = []
    let fields = null
    if (p.kind === 'own') {
      actions.push(el('button', {
        type: 'button', class: 'btn small ghost', text: t`恢复默认`, disabled: !p.edited && p.enabled,
        onclick: guard(async () => {
          await saveBasic({ reset: p.id })
          if (p.place !== 'turn') markStale()
          toast(t`「${basicName(p)}」已恢复默认`)
        }),
      }))
    } else {
      const title = el('input', { value: p.name, maxlength: '80', 'aria-label': t`名称` })
      title.addEventListener('change', guard(async () => {
        if (!title.value.trim() || title.value.trim() === p.name) {
          title.value = p.name
          return
        }
        await saveBasic({ prompts: [{ id: p.id, title: title.value }] })
      }))
      const place = el('select', { 'aria-label': t`位置` }, BASIC_PLACE.map(([value, text]) => el('option', { value, text, selected: p.place === value })))
      place.addEventListener('change', guard(async () => {
        await saveBasic({ prompts: [{ id: p.id, place: place.value }] })
        markStale()
      }))
      fields = el('div', { class: 'prompt-fields' }, [editorField(t`名称`, title), editorField(t`位置`, place)])
      notes.push(t`位置：「开头」写在基本规则后面；「每轮回复都要遵守」写在选项那几段后面，和它们一样每轮提醒模型；这两种开局写进固定前缀，改了要对当前对话点「应用」。「每轮随消息发送」附在你每条消息的后面，下一轮就生效，发过的留在历史里。`)
      const mine = state.detail.prompts.filter(x => x.kind === 'added')
      const index = mine.findIndex(x => x.id === p.id)
      actions.push(
        el('button', { type: 'button', class: 'btn small ghost', text: t`↑ 上移`, disabled: index <= 0, onclick: guard(() => moveBasic(p.id, -1)) }),
        el('button', { type: 'button', class: 'btn small ghost', text: t`↓ 下移`, disabled: index >= mine.length - 1, onclick: guard(() => moveBasic(p.id, 1)) }),
        el('button', {
          type: 'button', class: 'btn small danger', text: t`删除条目`,
          onclick: guard(async () => {
            if (!confirm(t`删除条目「${p.name}」？`)) return
            state.open.delete(p.id)
            await saveBasic({ remove: [p.id] })
            if (p.place !== 'turn') markStale()
            toast(t`已删除「${p.name}」`)
          }),
        }),
      )
    }
    holder.append(el('div', { class: 'prompt-editor' }, [fields, ...notes.map(text => el('p', { class: 'prompt-note', text })), area, el('div', { class: 'prompt-actions' }, actions)]))
  }

  /** Save an edit to the built-in preset shown; with `redraw`, its list again where it was. */
  async function saveBasic(patch, redraw = true) {
    const fresh = await api(`/api/presets/${state.detail.id}`, { method: 'PUT', body: patch })
    onPresetEdited?.(state.detail.id)
    if (!redraw) {
      state.detail.rules = fresh.rules
      state.detail.edited = fresh.edited
      const rules = document.querySelector('#preset-main .basic-rules')
      if (rules) rules.textContent = fresh.rules
      return
    }
    state.detail = fresh
    const list = $('prompt-list')
    const scroll = document.querySelector('#preset-main .basic-body')?.scrollTop ?? 0
    list?.replaceChildren(...fresh.prompts.map(basicRow))
    const rules = document.querySelector('#preset-main .basic-rules')
    if (rules) rules.textContent = fresh.rules
    renderHead()
    const body = document.querySelector('#preset-main .basic-body')
    if (body) body.scrollTop = scroll
  }

  async function addBasicPrompt() {
    const before = new Set(state.detail.prompts.map(p => p.id))
    await saveBasic({ add: { name: t`新条目`, content: '', place: 'rules' } })
    const added = state.detail.prompts.find(p => !before.has(p.id))
    if (!added) return
    state.open.add(added.id)
    $('prompt-list')?.replaceChildren(...state.detail.prompts.map(basicRow))
    const row = document.querySelector(`#prompt-list .prow[data-id="${CSS.escape(added.id)}"]`)
    row?.classList.add('open')
    row?.scrollIntoView({ block: 'center' })
    row?.querySelector('.prompt-field input')?.select()
  }

  async function moveBasic(id, step) {
    const order = state.detail.prompts.filter(p => p.kind === 'added').map(p => p.id)
    const from = order.indexOf(id)
    const to = from + step
    if (from < 0 || to < 0 || to >= order.length) return
    order.splice(to, 0, order.splice(from, 1)[0])
    await saveBasic({ order })
  }

  /** 恢复默认: the options, the texts, the player's entries and regex as the app comes. */
  async function resetBasic() {
    const name = state.detail.id === VN_ID ? t`视觉小说预设` : t`基础预设`
    if (!confirm(t`把「${name}」恢复成应用自带的样子？选项回到默认，改过的文字、自己加的条目和正则都会删掉，不能撤销。`)) return
    const fresh = await api(`/api/presets/${state.detail.id}`, { method: 'PUT', body: { reset: 'all' } })
    state.detail = fresh
    state.open.clear()
    onPresetEdited?.(fresh.id)
    onBasicChanged?.(await api('/api/settings'))
    markStale()
    renderMain()
    toast(t`「${name}」已恢复默认`)
  }

  function renderMain() {
    const main = $('preset-main')
    const detail = state.detail
    const head = el('div', { id: 'preset-headwrap' }, headParts())
    if (detail.builtin) return renderBasic(main, head)
    const search = el('input', { type: 'search', placeholder: t`搜索条目名称或内容`, value: state.query })
    search.addEventListener('input', () => { state.query = search.value.trim().toLowerCase(); filterRows() })
    const mode = el('div', { class: 'seg', role: 'group', 'aria-label': t`聊天记录之后的条目` }, [
      modeButton('prefix', t`放进前缀`),
      modeButton('latest', t`同酒馆`),
      modeButton('turn', t`每轮都留`),
    ])

    main.replaceChildren(...[
      head,
      detail.helperScripts ? scriptsSection(detail) : null,
      choiceSection(detail),
      el('div', { class: 'preset-tools' }, [
        search,
        el('button', { type: 'button', class: 'btn small', text: t`＋ 新增条目`, onclick: guard(addPrompt) }),
        el('span', { class: 'seg-label', text: t`聊天记录之后的条目` }),
        mode,
        el('p', { class: 'seg-note', text: modeNote(detail.postMode) }),
        el('p', { class: 'seg-note', text: POST_MODE_ADVICE }),
      ]),
      sortable(el('ul', { class: 'prompt-list', id: 'prompt-list' }, detail.prompts.map(promptRow)), '.prow[data-id]', keys => restructure({ order: keys })),
    ].filter(Boolean))
    filterRows()
  }

  // ─── 酒馆助手脚本 (server/preset-scripts.mjs) ───────────────────────────
  /** The meta line's word on the preset's scripts: how many run, or that they cannot until read in. */
  function helperMeta(detail) {
    if (!detail.helperSaved) return t`${detail.helperScripts} 个酒馆助手脚本还没有运行：导入时没有保存脚本内容，在下面「酒馆助手脚本」里读入一次`
    const on = detail.helperList.filter(item => item.on && (item.kind === 'hooks' || runsOnPage(item))).length
    return t`${detail.helperScripts} 个酒馆助手脚本，开着的 ${on} 个在用这个预设的对话里运行`
  }

  /** The preset's scripts, each with its switch; its permissions; reading them in from the file. */
  function scriptsSection(detail) {
    const picker = el('input', { type: 'file', accept: '.json,application/json', hidden: true })
    picker.addEventListener('change', guard(async () => {
      const file = picker.files?.[0]
      picker.value = ''
      if (!file) return
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      state.detail = await api(`/api/presets/${state.selected}/helper-scripts`, { method: 'POST', body: { filename: file.name, data } })
      onPresetEdited?.(state.selected)
      renderMain()
      toast(t`已读入 ${state.detail.helperScripts} 个酒馆助手脚本`)
    }))
    const rows = detail.helperList.map((item, index) => {
      const runs = item.kind === 'hooks' || runsOnPage(item)
      const box = el('input', { type: 'checkbox', class: 'switch', checked: item.on, disabled: !detail.helperSaved || !runs, 'aria-label': item.name })
      box.addEventListener('change', guard(async () => {
        item.on = box.checked
        await save({ helpers: [{ index, on: box.checked }] }, false)
        renderHead()
      }))
      return el('li', { class: 'pscript' }, [
        el('label', { class: 'pscript-head' }, [box, el('span', { class: 'pscript-name', text: item.name || t`（没有名字）` })]),
        el('div', { class: 'hint', text: scriptWhere(item) }),
      ])
    })
    return el('details', { class: 'preset-scripts', open: state.scriptsOpen === true || !detail.helperSaved, ontoggle: event => { state.scriptsOpen = event.target.open } }, [
      el('summary', { text: t`酒馆助手脚本（${detail.helperScripts}）` }),
      el('p', { class: 'hint', text: detail.helperSaved
        ? t`用这个预设的对话里，开着的脚本和角色卡自己的脚本一起运行：预设的先、卡的后，按钮都在输入框上方（同名的按钮各管各的）。换了别的预设，或者在这里关掉，就停下。`
        : t`这个预设是在能运行脚本之前导入的，当时只记了个数。选一次原来的预设文件，读入里面的脚本（条目和你在这里做的修改不变）。` }),
      el('div', { class: 'row' }, [
        el('button', { type: 'button', class: `btn small${detail.helperSaved ? '' : ' primary'}`, text: detail.helperSaved ? t`从文件重新读入…` : t`读入脚本…`, onclick: () => picker.click() }),
        el('button', { type: 'button', class: 'btn small', text: t`脚本权限…`, title: t`自己发送、调用模型、经 CicaTavern 联网：每个预设问一次，在这里改`, onclick: () => openScriptPermissions?.({ id: state.selected, name: detail.name }) }),
        picker,
      ]),
      el('ul', { class: 'pscript-list' }, rows),
    ])
  }

  // ─── 选项的写法 (web/shared/basic.js otherChoices) ───────────────────────
  /**
   * Tags the preset's entries name near words about choices (<抉择>, <next_step>…): what to offer as 选项的标签名.
   * A tag the page reads as choices already, and HTML, are left out.
   */
  function choiceTagsIn(detail) {
    const known = /^(?:choices|options|w2g|选项|user|char|bot|updatevariable|initvar|think\w*|thinking|content|maintext|main_text|正文|analysis|status\w*|time_box|self_check)$/i // i18n-ignore: tag names
    const html = /^(?:a|b|i|u|p|s|br|hr|em|div|span|font|img|ul|ol|li|table|tr|td|th|h[1-6]|details|summary|style|script|code|pre|strong|small|center|button|input|label|section)$/i // i18n-ignore: tag names
    const near = /选项|选择|选择肢|分支|行动|option|choice|branch/i // i18n-ignore: words a preset uses
    // Named like choices (<opt_sel>, <opt_list>): first, and wherever they are; else only beside such words.
    const named = /sel|opt|choice|choose|action|branch|menu|选|行动|分支|抉择/i // i18n-ignore: tag names
    const found = new Map()
    for (const prompt of detail.prompts) {
      const text = String(prompt.content ?? '')
      for (const match of text.matchAll(/<([A-Za-z_㐀-鿿][\w㐀-鿿.:-]{0,39})(?:\s[^<>]*)?>/g)) {
        const name = match[1]
        if (known.test(name) || html.test(name)) continue
        const around = text.slice(Math.max(0, match.index - 40), match.index + match[0].length + 40)
        const weight = named.test(name) ? 100 : near.test(around) ? 1 : 0
        if (weight) found.set(name, (found.get(name) ?? 0) + weight)
      }
    }
    return [...found.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name).slice(0, 6)
  }

  /** 选项的标签名或类名: the preset writes its choices its own way; these make them the buttons under the reply. */
  function choiceSection(detail) {
    const names = detail.choiceNames ?? []
    const input = el('input', { type: 'text', value: names.join(t`、`), placeholder: t`比如 抉择、next_step、choice-item`, spellcheck: 'false', autocomplete: 'off', 'aria-label': t`选项的标签名或类名` })
    const saveNames = guard(async () => {
      await save({ choiceNames: input.value })
      state.choicesOpen = true
      renderMain()
      toast(state.detail.choiceNames.length ? t`回复里的「${state.detail.choiceNames.join(t`、`)}」会当作选项按钮` : t`不再另外认选项的标签`)
    })
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter') {
        event.preventDefault()
        saveNames()
      }
    })
    const offered = choiceTagsIn(detail).filter(name => !names.includes(name))
    return el('details', { class: 'preset-scripts preset-choices', open: state.choicesOpen === true || names.length > 0, ontoggle: event => { state.choicesOpen = event.target.open } }, [
      el('summary', { text: names.length ? t`选项的写法：${names.join(t`、`)}` : t`选项的写法` }),
      el('p', { class: 'hint', text: t`页面认得 <choices>、<options>、<选项> 这类标签和「A. …」「请选择…：」这类写法，认出来的选项显示成回复下面的按钮。这个预设用自己的标签或样式写选项、显示不成按钮时，把它的标签名（<抉择> 就填 抉择）或者 HTML 的类名（class="choice-item" 就填 choice-item）填在这里，几个用顿号或空格隔开。标签里一行一个选项；类名是每个这样的元素一个选项。不用改预设本身。` }),
      el('div', { class: 'row preset-choice-row' }, [
        input,
        el('button', { type: 'button', class: 'btn small primary', text: t`保存`, onclick: saveNames }),
      ]),
      offered.length ? el('div', { class: 'row preset-choice-offer' }, [
        el('span', { class: 'hint', text: t`条目里提到的标签：` }),
        ...offered.map(name => el('button', { type: 'button', class: 'btn small ghost', text: `<${name}>`, title: t`加进上面`, onclick: () => {
          const now = input.value.split(/[\s,，、;；|]+/).filter(Boolean)
          if (!now.includes(name)) input.value = [...now, name].join(t`、`)
          input.focus()
        } })),
      ]) : null,
    ])
  }

  function modeButton(value, label) {
    return el('button', {
      type: 'button', 'aria-pressed': String(state.detail.postMode === value), text: label,
      onclick: guard(async () => {
        if (state.detail.postMode === value) return
        await save({ postMode: value })
        markStale()
        renderMain()
      }),
    })
  }

  function sumChars(detail, placement) {
    // A split prompt counts toward the prefix: its per-turn paragraphs are usually a few lines.
    const side = p => (p.placement === 'split' ? 'prefix' : p.placement)
    return detail.prompts.filter(p => p.enabled && side(p) === placement).reduce((n, p) => n + p.content.length, 0)
  }

  /** Pin an entry to the quick-switch panel beside the chat input. */
  function pinButton(p) {
    const pinned = () => (state.detail.quick ?? []).includes(p.id)
    const button = el('button', { type: 'button', class: `pin${pinned() ? ' on' : ''}`, text: t`快捷` })
    const label = () => button.setAttribute('title', pinned() ? t`已放进输入框旁的快捷开关，点击取消` : t`放进输入框旁的快捷开关，聊天时一键开关`)
    label()
    button.addEventListener('click', guard(async () => {
      const quick = pinned() ? state.detail.quick.filter(id => id !== p.id) : [...(state.detail.quick ?? []), p.id]
      await save({ quick }, false)
      state.detail.quick = quick
      button.classList.toggle('on', pinned())
      label()
    }))
    return button
  }

  function promptRow(p) {
    // Not "history": that class is the chat's 回看历史 panel, positioned over the top-right corner.
    if (p.id === 'chatHistory') return el('li', { class: 'prow marker chatlog', 'data-id': p.id }, [grip(), el('span', { text: t`聊天记录` })])
    let row = null
    const toggle = el('input', { type: 'checkbox', class: 'switch', checked: p.enabled, 'aria-label': t`启用「${p.name}」` })
    toggle.addEventListener('change', guard(async () => {
      const enabled = toggle.checked
      row.classList.toggle('off', !enabled)
      try {
        await save({ prompts: [{ id: p.id, enabled }] }, false)
        p.enabled = enabled
        if (p.placement !== 'turn') markStale()
        renderHead()
      } catch (error) {
        toggle.checked = !enabled
        row.classList.toggle('off', enabled)
        throw error
      }
    }))
    if (p.marker) {
      row = el('li', { class: `prow${p.enabled ? '' : ' off'}`, 'data-id': p.id }, [
        el('div', { class: 'prow-line' }, [
          grip(),
          toggle,
          el('span', { class: 'prow-name', text: MARKER_LABEL[p.id] ?? p.name }),
          el('span', { class: 'badge role', text: t`角色卡数据` }),
        ]),
      ])
      return row
    }
    const [label, tip] = PLACEMENT[p.placement] ?? PLACEMENT.prefix
    const name = el('button', { type: 'button', class: 'prow-name', text: p.name, title: t`展开编辑`, 'aria-expanded': String(state.open.has(p.id)) })
    const pencil = el('button', { type: 'button', class: 'prow-edit', title: t`编辑名称、角色、位置和内容`, 'aria-label': t`编辑「${p.name}」`, text: '✎' })
    const more = el('div', { class: 'prow-more' }, el('div'))
    row = el('li', { class: `prow${p.enabled ? '' : ' off'}${state.open.has(p.id) ? ' open' : ''}`, 'data-id': p.id }, [
      el('div', { class: 'prow-line' }, [
        grip(),
        toggle,
        name,
        ROLE_LABEL[p.role] ? el('span', { class: 'badge role', text: ROLE_LABEL[p.role] }) : null,
        p.absolute ? el('span', { class: 'badge role', title: t`聊天中，按深度排序`, text: `@${p.depth}` }) : null,
        el('span', { class: `badge place ${p.placement}`, title: tip, text: label }),
        el('span', { class: 'prow-size', text: t`${p.content.length.toLocaleString()} 字` }),
        pinButton(p),
        pencil,
      ]),
      more,
    ])
    if (state.open.has(p.id)) fillEditor(more, p)
    const expand = () => {
      const opening = !row.classList.contains('open')
      if (opening) {
        fillEditor(more, p)
        state.open.add(p.id)
        // Next frame, so the grid-row transition runs from 0fr.
        requestAnimationFrame(() => row.classList.add('open'))
      } else {
        state.open.delete(p.id)
        row.classList.remove('open')
      }
      name.setAttribute('aria-expanded', String(opening))
    }
    name.addEventListener('click', expand)
    pencil.addEventListener('click', expand)
    return row
  }

  /** SillyTavern's prompt editor: name, role, position (relative / in-chat at a depth), content, order. */
  function fillEditor(more, p) {
    const holder = more.firstChild
    if (holder.firstChild) return
    const title = el('input', { value: p.name, maxlength: '80', 'aria-label': t`名称` })
    const role = el('select', { 'aria-label': t`角色` }, ROLE_OPTIONS.map(([value, text]) => el('option', { value, text, selected: p.role === value })))
    const position = el('select', { 'aria-label': t`位置` }, [
      el('option', { value: 'relative', text: t`相对`, selected: !p.absolute }),
      el('option', { value: 'absolute', text: t`聊天中 @深度`, selected: p.absolute }),
    ])
    const depth = el('input', { type: 'number', min: '0', max: '999', step: '1', value: String(p.depth), 'aria-label': t`深度` })
    const depthField = editorField(t`深度`, depth)
    depthField.hidden = !p.absolute
    const area = el('textarea', { spellcheck: 'false' })
    area.value = p.content

    title.addEventListener('change', guard(async () => {
      if (!title.value.trim() || title.value.trim() === p.name) {
        title.value = p.name
        return
      }
      await restructure({ prompts: [{ id: p.id, title: title.value }] })
    }))
    role.addEventListener('change', guard(() => restructure({ prompts: [{ id: p.id, role: role.value }] })))
    position.addEventListener('change', guard(() => restructure({ prompts: [{ id: p.id, absolute: position.value === 'absolute' }] })))
    depth.addEventListener('change', guard(() => restructure({ prompts: [{ id: p.id, depth: Number(depth.value) }] })))
    area.addEventListener('change', guard(async () => {
      if (area.value === p.content) return
      await save({ prompts: [{ id: p.id, content: area.value }] }, false)
      p.content = area.value
      if (p.placement !== 'turn') markStale()
      const size = more.parentElement.querySelector('.prow-size')
      if (size) size.textContent = t`${p.content.length.toLocaleString()} 字`
      renderHead()
      toast(t`已保存这条内容`)
    }))

    const index = state.detail.prompts.findIndex(x => x.id === p.id)
    holder.append(
      el('div', { class: 'prompt-editor' }, [
        el('div', { class: 'prompt-fields' }, [
          editorField(t`名称`, title),
          editorField(t`角色`, role),
          editorField(t`位置`, position),
          depthField,
        ]),
        el('p', { class: 'prompt-note', text: t`角色：这条以谁的身份发给模型。「聊天记录」上面的：「系统」写进系统提示；「用户」「AI 助手」和 SillyTavern 一样，作为单独的消息排在聊天记录前面（开局写好，缓存照样命中），对话要点「应用到当前对话」才用上。「聊天记录」下面的（选「同酒馆」时）：用 Anthropic 官方接口的较新 Claude 模型，「系统」条目作为单独的系统消息跟在你这条消息后面；其他情况都附在你这条消息后面。现在的 Claude 模型不接受以「AI 助手」结尾的请求（预填），所以末尾的「AI 助手」条目也按文字附上。` }),
        el('p', { class: 'prompt-note', text: t`位置：「相对」按列表里的顺序摆：在「聊天记录」上面的，开局写进固定前缀；在下面的，按上方「聊天记录之后的条目」的选法发送。「聊天中 @深度」插进聊天记录、离最新一条消息 N 条的地方（0 就是紧挨着最新一条），你说的话和 AI 的回复各算一条：选「同酒馆」时和 SillyTavern 一样，每轮插在那里、旧的拿掉；选「放进前缀」或「每轮都留」时，都当作聊天记录之后的条目，深度大的排在前面。` }),
        area,
        el('div', { class: 'prompt-actions' }, [
          el('button', { type: 'button', class: 'btn small ghost', text: t`↑ 上移`, disabled: index <= 0, onclick: guard(() => move(p.id, -1)) }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`↓ 下移`, disabled: index >= state.detail.prompts.length - 1, onclick: guard(() => move(p.id, 1)) }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`按意见改`, title: t`在「对话修改」里说说这一条想怎么改，或者问它在做什么`, onclick: () => talkAbout({ id: `prompt:${p.id}`, label: p.name }) }),
          el('button', { type: 'button', class: 'btn small danger', text: t`删除条目`, onclick: guard(() => removePrompt(p)) }),
        ]),
      ]),
    )
  }

  function editorField(label, control) {
    return el('label', { class: 'prompt-field' }, [el('span', { text: label }), control])
  }

  /** Save a change that moves badges or rows, then redraw the list where it was. */
  async function restructure(patch) {
    const scroll = $('prompt-list')?.scrollTop ?? 0
    await save(patch)
    markStale()
    renderMain()
    const list = $('prompt-list')
    if (list) list.scrollTop = scroll
  }

  async function addPrompt() {
    const before = new Set(state.detail.prompts.map(p => p.id))
    await restructure({ add: { name: t`新条目`, role: 'system', content: '' } })
    const added = state.detail.prompts.find(p => !before.has(p.id))
    if (!added) return
    state.open.add(added.id)
    renderMain()
    const row = document.querySelector(`#prompt-list .prow[data-id="${CSS.escape(added.id)}"]`)
    row?.classList.add('open')
    row?.scrollIntoView({ block: 'center' })
    row?.querySelector('.prompt-field input')?.select()
  }

  async function move(id, step) {
    const order = state.detail.prompts.map(p => p.id)
    const from = order.indexOf(id)
    const to = from + step
    if (from < 0 || to < 0 || to >= order.length) return
    order.splice(to, 0, order.splice(from, 1)[0])
    await restructure({ order })
  }

  async function removePrompt(p) {
    if (!confirm(t`删除条目「${p.name}」？`)) return
    state.open.delete(p.id)
    await restructure({ remove: [p.id] })
    toast(t`已删除「${p.name}」`)
  }

  function filterRows() {
    const q = state.query
    for (const row of document.querySelectorAll('#prompt-list .prow')) {
      const p = state.detail.prompts.find(x => x.id === row.dataset.id)
      const text = `${p?.name ?? ''}\n${p?.content ?? ''}`.toLowerCase()
      row.hidden = Boolean(q) && (p?.marker || !text.includes(q))
    }
  }

  /** Refresh the header and apply bar only, so the list keeps its scroll, open rows and switch animations. */
  function renderHead() {
    $('preset-headwrap')?.replaceChildren(...headParts().filter(Boolean))
  }

  async function save(patch, rerender = true) {
    const detail = await api(`/api/presets/${state.selected}`, { method: 'PUT', body: patch })
    if (rerender) state.detail = detail
    else {
      state.detail.enabled = detail.enabled
      state.detail.postMode = detail.postMode
      syncPlacements(detail)
    }
    onPresetEdited?.(state.selected)
    await refreshList()
  }

  /** A toggle can move later prompts between 前缀 and 每轮; update their badges in place. */
  function syncPlacements(detail) {
    let moved = false
    for (const fresh of detail.prompts) {
      const local = state.detail.prompts.find(p => p.id === fresh.id)
      if (!local || local.placement === fresh.placement) continue
      local.placement = fresh.placement
      moved = true
      const badge = document.querySelector(`#prompt-list .prow[data-id="${CSS.escape(fresh.id)}"] .badge.place`)
      if (!badge) continue
      const [label, tip] = PLACEMENT[fresh.placement] ?? PLACEMENT.prefix
      badge.className = `badge place ${fresh.placement}`
      badge.textContent = label
      badge.title = tip
      badge.animate?.([{ opacity: 0.2 }, { opacity: 1 }], { duration: 320, easing: 'ease-out' })
    }
    // Moving a prompt in or out of the prefix changes the prefix.
    if (moved) markStale()
  }

  function markStale() {
    const chat = getChat()
    if (chat && listId(chat) === state.selected) state.stale.add(state.selected)
  }

  // ─── 对话修改 (talk-dialog.js) ─────────────────────────────────────────
  /** The talk on the preset shown; `aim` keeps the first request to one prompt. */
  function talkAbout(aim = null) {
    const id = state.selected
    const nameOf = pid => MARKER_LABEL[pid] ?? state.detail?.prompts.find(p => p.id === pid)?.name ?? pid
    const where = place => {
      const [label, tip] = PLACEMENT[place] ?? PLACEMENT.prefix
      return [label, place === 'prefix' ? 'on' : 'key', tip]
    }
    openTalk?.({
      url: `/api/talk/preset/${id}`,
      title: t`对话修改预设`,
      name: state.detail.name,
      aim,
      intro: () => t`说说想怎么改这个预设，或者问问某一条在做什么：向导把要改的条目整条写出来，改前改后对照着给你看，勾上的才会改进预设。`,
      ideas: () => [t`这个预设大概在做什么？`, t`文风改得口语一些`, t`加一条：每轮回复不超过 600 字`],
      placeholder: target => (target ? t`「${target.label}」想怎么改，或者问它在做什么` : t`说说想怎么改，比如：结尾别再写总结`),
      busy: job => (job.step === 'pick' ? t`预设比较长，先看条目列表挑要读的…` : job.chars ? t`正在写，已经写了 ${job.chars.toLocaleString()} 字…` : t`正在读这个预设…`),
      changeTitle: change => {
        if (change.kind === 'newPrompt') return t`新条目 · ${change.name}`
        if (change.kind === 'removePrompt') return t`删除条目 · ${change.title}`
        return change.marker ? nameOf(change.pid) : change.title
      },
      changeWhere: change => {
        if (change.kind === 'newPrompt' || change.marker) return ['', '', '']
        if (change.enabled === false) return [t`停用`, 'off', t`不再发给模型`]
        return where(change.place)
      },
      changeNotes: change => {
        const notes = []
        if (change.name) notes.push(t`名称：${change.title} → ${change.name}`)
        if (change.role) notes.push(t`角色：${ROLE_LABEL[change.role] ?? t`系统`}`)
        if (change.enabled !== undefined) notes.push(change.enabled ? t`改为启用` : t`改为停用`)
        if (change.kind === 'newPrompt') {
          notes.push(change.afterId ? t`放在「${nameOf(change.afterId)}」后面` : t`放在聊天记录之前`)
          if (change.role !== 'system') notes.push(t`角色：${ROLE_LABEL[change.role]}`)
        }
        return notes
      },
      targetLabel: target => nameOf(target.slice(7)),
      onApplied: result => talked(id, result, t`已改进预设：${result.applied} 处`),
      onUndone: result => talked(id, result, t`已撤销这次修改`),
    })
  }

  /** What the talk applied or undid: the preset drawn again, the apply bar if a chat uses it. */
  async function talked(id, result, said) {
    if (state.selected === id) state.detail = result.preset
    if (result.prefix) markStale()
    onPresetEdited?.(id)
    await refreshList()
    if (state.selected === id) renderMain()
    const chat = getChat()
    const behind = result.prefix && chat && listId(chat) === id
    toast(behind ? [said, t`当前对话的固定前缀还是改动前的版本，要「应用到当前对话」才会跟着变。`].join(t`。`) : said, behind ? 6000 : 3000)
  }

  async function setDefault() {
    await api('/api/settings', { method: 'PUT', body: { presetId: state.selected || '' } })
    state.defaultId = state.selected || ''
    renderNav()
    renderMain()
    toast(state.selected ? t`新对话默认使用「${state.selected === VN_ID ? t`视觉小说预设` : state.detail.name}」` : t`新对话默认使用基础预设`)
  }

  async function applyToChat() {
    const chat = getChat()
    if (!chat) return
    const view = await api(`/api/chats/${chat.id}/preset`, { method: 'POST', body: { presetId: state.selected || BASIC_ID } })
    state.stale.delete(state.selected)
    onChatChanged(view)
    renderNav()
    renderMain()
    toast(t`这个对话改用「${view.presetId === BASIC_ID ? t`基础预设` : view.presetId === VN_ID ? t`视觉小说预设` : view.presetName}」。下一轮会重新写入一次缓存。`)
  }

  async function exportPreset() {
    const archive = await api(`/api/presets/${state.selected}/export`)
    saveFile(t`预设-${archive.preset.name}.json`, JSON.stringify(archive), t`预设已导出：在另一台设备的「预设」里点「导入」选这个文件`)
  }

  async function remove() {
    if (!confirm(t`删除预设「${state.detail.name}」？用它的对话会改用基础预设（下次应用时）。`)) return
    await api(`/api/presets/${state.selected}`, { method: 'DELETE' })
    onPresetEdited?.(state.selected)
    const [list, settings] = await Promise.all([api('/api/presets'), api('/api/settings')])
    state.list = list
    state.defaultId = settings.presetId || ''
    await select('')
  }

  $('preset-import').addEventListener('change', guard(async event => {
    const files = [...event.target.files]
    event.target.value = ''
    let last = null
    for (const file of files) {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
        reader.onerror = () => reject(reader.error)
        reader.readAsDataURL(file)
      })
      last = await api('/api/presets/import', { method: 'POST', body: { filename: file.name, data } })
    }
    if (!last) return
    await refreshList()
    await select(last.id)
    toast(t`已导入预设「${last.name}」`)
  }))

  return { open: guard(open) }
}
