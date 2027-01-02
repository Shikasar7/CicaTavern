// @ts-check
// How 设置 is laid out: its pages, their rows and search, what each row's summary says.
// settingsMenu, personas, syncWaiting, presence: read through a function each time: they change, or are made after this.
import { fieldsOf } from '/basic-options.js'
import { forgetFrameData } from '/frame-idb.js'
import { t } from '/i18n.js'
import { MENU_ICONS, whoLine } from '/menu.js'
import { createPromptViewer } from '/prompt-viewer.js'
import { perf, perfReport } from '/render.js'
import { byGroup, findSettings, markedParts, markPlace, markWords, pageItems, snippetOf } from '/settings-search.js'
import { BASIC_ID, VN_ID } from '/shared/basic.js'
import { settingsPlace } from '/shared/manual.js'
import { pageZoom } from '/theme.js'

export function createSettingsLayout({
  guard, api, el, toast, ui, selectCard, openChat, saveFile, downloadPath, android, globalScriptsChanged, settingsMenu,
  cardPermissions, GLOBAL_OWNER, showBlockWords, renderChat, renderChats, $, openSettings, pickLabel, personas, presetsUi, mediaUi,
  openGallery, openCardRules, openUsage, providersUi, openPersonas, regexUi, openToolPrompts, openQuickReplies, openBookManager,
  updateUi, onPhone, replyAlerts, OTHER_LANGUAGE_NAME, workshopUi, openManual, loadPlugins, pluginsList, loadExtensionsWindow, loadAddonsWindow, openChanges,
  openSync, openSound, syncWaiting, openErrorLog, saveSettings, setChat, presence, fmt, requestScripts, tokensText, contextUsed,
}) {
  /** 设置 → 更多 → 使用空间 (web/storage.js, loaded when first opened): what each card and chat takes on disk. */
  const openStorage = guard(async () => {
    const { openStorage: open } = await import('/storage.js').catch(() => {
      throw Object.assign(new Error(t`使用空间要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
    })
    await open({ api, el, guard, toast, openChat: async (cardId, chatId) => {
      if (ui.cardId !== cardId) await selectCard(cardId, { chatId })
      else await openChat(chatId)
    } })
  })

  /** 设置 → 更多 → 性能记录 (web/perf-panel.js, loaded when first opened; the timing itself is render.js perf). */
  const openPerfLog = guard(async () => {
    const { openPerf } = await import('/perf-panel.js').catch(() => {
      throw Object.assign(new Error(t`性能记录要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
    })
    openPerf({ el, toast, perf, perfReport, saveFile, about: () => ({ version: ui.appVersion ?? '', edition: document.documentElement.dataset.edition ?? '', zoom: pageZoom(), messages: ui.chat?.path.length ?? 0 }) })
  })

  const backupModule = () => import('/backup.js').catch(() => {
    throw Object.assign(new Error(t`备份与换设备要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
  })
  /** 设置 → 更多 → 备份与换设备 (web/backup.js). An old phone app that cannot save a file can still import. */
  const openBackup = guard(async () => (await backupModule()).openBackup({ api, el, toast, guard, download: downloadPath, canSave: document.documentElement.dataset.edition !== 'android' || Boolean(android?.saveDownload) }))

  /** 设置 → 酒馆助手脚本: the global scripts (web/global-scripts.js, loaded when first opened). */
  const openGlobalScripts = guard(async () => {
    const { openGlobalScripts: open } = await import('/global-scripts.js').catch(() => {
      throw Object.assign(new Error(t`酒馆助手脚本要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
    })
    await open({
      api, el, toast, guard,
      onChanged: view => {
        globalScriptsChanged(view)
        settingsMenu()?.refresh()
      },
      openPermissions: name => cardPermissions.open({ id: `${GLOBAL_OWNER}:${name}`, name, preset: true, global: true }),
      forgetData: forgetFrameData,
    })
  })

  /** 设置 → 屏蔽词 (web/blockwords.js, loaded when first opened). */
  const openBlockWords = guard(async () => {
    const { openBlockWords: open } = await import('/blockwords.js').catch(() => {
      throw Object.assign(new Error(t`屏蔽词要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`), { status: 404 })
    })
    await open({
      api, el, toast, guard,
      getChat: () => ui.chat,
      subscription: Boolean(ui.features.subscription),
      onChanged: async words => {
        await showBlockWords(words)
        settingsMenu()?.refresh()
        if (ui.chat) renderChat()
        renderChats()
      },
    })
  })
  let settingsPages = null
  // The rows as last laid out, for a path in 使用指南: [{ panel, title, section }].
  let settingsRows = []

  /** 设置 → 连接 → 网络代理, as 使用指南 writes it: the settings opened there, what the path names on that page marked. */
  async function goSetting(path) {
    const dialog = $('settings-dialog')
    // Open already (the guide was opened from there): what is typed in it stays. Under another window, it comes to the top.
    if (!dialog.open) await openSettings()
    else if ([...document.querySelectorAll('dialog[open]')].some(other => other !== dialog)) {
      dialog.close()
      dialog.showModal()
    }
    if (!dialog.open) return
    const place = settingsPlace(path, settingsRows, name => t(name))
    const { section } = place?.row ?? {}
    if (!section || (typeof section.hidden === 'function' ? section.hidden() : section.hidden)) return toast(t`这台设备上现在没有这一项：${path}`)
    const words = t(place.rest[0] ?? '')
    if (section.action) {
      section.action()
      if (words) markWords(words)
      return
    }
    settingsMenu().show(section.id, 'forward')
    const found = words && pageItems(section.pane).find(item => !item.hint && item.title.startsWith(words))
    if (found) markPlace(found.node)
  }

  /** 你的角色 / 文风 in the settings menu: the default, how many, and how many cards picked one. */
  function listSummary(kind, list) {
    if (!list) return t`重启后台服务后才能用`
    const picked = Object.keys(list.cards).length
    return [t`默认：${pickLabel(kind, personas().defaultOf(list))}`, t`共 ${list.items.length} 个`, picked ? t`${picked} 张卡指定了` : t`可以给每张卡指定`].join(' · ')
  }

  /** Other words for what is behind a row of the settings, for the search. */
  const settingWords = () => ({
    providers: t`API 密钥 接口 中转`,
    persona: t`玩家 人设 名字`,
    blockwords: t`敏感词 替换`,
    errors: t`日志 诊断`,
    reminders: t`通知 提醒 后台 灵动岛 进度 锁屏 弹窗`,
    network: t`proxy 翻墙`,
    access: t`局域网 Tailscale 手机`,
    memory: t`记忆簿`,
    manual: t`帮助 教程 说明书`,
    // The category's name before 4.1.0, as older guides write it.
    'media-image': t`配图与朗读`,
    'media-voice': t`配图与朗读 TTS 配音`,
    'media-sound': t`配图与朗读 声音 BGM 歌单 雨声 静音`,
  })

  /** What sits in the windows the settings open, which are not drawn until then. */
  function windowItems(card) {
    const basic = fieldsOf(BASIC_ID)
    const preset = (fields, id, name) => fields.map(field => ({
      title: field.label,
      group: t`写作`,
      place: t`预设 · ${name}`,
      text: `${field.hint} ${field.values.map(([, label]) => label).join(' ')}`,
      go: () => {
        presetsUi.open(id)
        markWords(field.label)
      },
    }))
    const media = (title, section, text) => ({ title, group: t`配图与声音`, place: '', text, go: () => mediaUi.openSettings(section) })
    return [
      ...preset(basic, '', t`基础预设`),
      ...preset(fieldsOf(VN_ID), VN_ID, t`视觉小说预设`),
      media(t`画图方式`, 'image', t`NovelAI ComfyUI SD WebUI Gemini 出图 生图 中转 接口地址`),
      media(t`配图提示词`, 'prompt', t`辅助模型 提示词`),
      media(t`我的画风`, 'style-library', t`画师串 画风 默认画风 所有卡`),
      { title: t`图库`, group: t`配图与声音`, place: '', text: t`所有图片 CG 立绘 背景 配图 批量导出 打包下载`, go: () => openGallery() },
      media(t`朗读来源`, 'voice', t`TTS 音色 Fish MiniMax 配音`),
      ...(card ? [media(t`这张卡的画风`, 'card-style', t`画风 LoRA`), media(t`角色名册`, 'roster', t`立绘 人设图`), media(t`这张卡的音色`, 'card-voice', t`对白音色 旁白音色`)] : []),
      ...(card ? [{ title: t`游戏规则`, group: card.name, place: '', text: t`检定 骰子 战斗 难度 频率 属性 技能 敌人 图鉴`, go: () => openCardRules(card) }] : []),
      { title: t`主题`, group: t`左下角`, place: '', text: t`配色 深色 浅色 字体 字号 界面大小 背景图`, go: () => $('toggle-theme').click() },
      { title: t`用量`, group: t`左下角`, place: '', text: t`花费 token 费用`, go: () => openUsage() },
    ]
  }

  /** All the search goes through: the menu's rows, what is on their pages, what is in the windows they open. */
  function settingsItems(sections, panels, card) {
    const words = settingWords()
    const items = []
    for (const section of sections) {
      if (typeof section.hidden === 'function' ? section.hidden() : section.hidden) continue
      const group = panels.find(panel => panel.rows.includes(section.id))?.title ?? ''
      const open = () => (section.action ? section.action() : settingsMenu().show(section.id, 'forward'))
      items.push({ title: section.title, group, place: '', text: `${section.summary?.() ?? ''} ${words[section.id] ?? ''}`, go: open })
      if (!section.pane) continue
      for (const { title, text, node, hint } of pageItems(section.pane)) {
        items.push({ title: hint ? section.title : title, group, place: hint ? '' : section.title, text, go: () => {
          open()
          markPlace(node)
        } })
      }
    }
    return [...items, ...windowItems(card)]
  }

  /** The menu: 模型, 写作, 世界书与状态, 连接, 更多, each row with what it is set to now. */
  function layOutSettings({ form, card, providers, presets }) {
    settingsPages = settingsPages ?? (Object.fromEntries([...form.querySelectorAll('[data-section]')].map(page => [page.dataset.section, page])))
    const value = name => form.elements[name]?.value ?? ''
    const modelName = id => {
      const model = ui.models.find(m => m.id === id)
      return model ? `${model.subscription ? '' : `${model.group} · `}${model.label}` : ''
    }
    const STRIP = { rare: t`动态设定少清`, often: t`动态设定勤清`, off: t`动态设定不清` }
    const RECURSION = { keyword: t`递归开`, all: t`递归开（含常驻）`, off: t`递归关` }
    const noChat = () => (ui.chat ? '' : t`先打开一个对话`)
    const sections = [
      {
        id: 'model', title: t`默认模型`, pane: settingsPages.model,
        summary: () => [modelName(value('model')) || t`还没选`, value('thinking') === 'off' ? t`不思考` : t`自适应思考`, t`努力 ${value('effort')}`].join(' · '),
        status: () => (value('model') ? null : ['warn', t`没选模型`]),
      },
      {
        id: 'providers', title: t`模型供应商`, look: 'shared', action: () => providersUi.open(),
        summary: () => (providers.length ? t`${providers.length} 个：${providers.slice(0, 3).map(p => p.name).join(t`、`)}${providers.length > 3 ? '…' : ''}` : t`还没添加：接入 DeepSeek、OpenRouter、Anthropic 等`),
        status: () => (providers.length ? null : ['warn', t`先添加一个`]),
      },
      {
        id: 'persona', title: t`你的角色`, action: () => openPersonas('persona'),
        summary: () => listSummary('persona', ui.personas),
      },
      {
        id: 'styles', title: t`文风`, action: () => openPersonas('style'),
        summary: () => listSummary('style', ui.styles),
      },
      {
        id: 'style', title: t`语言与字数`, pane: settingsPages.style,
        summary: () => [value('language').trim() || t`简体中文`, Number(value('replyLength')) > 0 ? t`每轮约 ${value('replyLength')} 字` : t`字数不限`].join(' · '),
      },
      // Like 挂载的世界书: the row hides without a card, its page stays mounted (#card-picks is filled by id).
      {
        id: 'picks', title: t`这张卡用的角色和文风`, pane: settingsPages.picks, crumb: card ? t`写作 · ${card.name}` : undefined, hidden: () => !card,
        summary: () => {
          if (!card || !form.pickPersona || !ui.personas) return ''
          const named = (kind, list, id) => (id ? pickLabel(kind, personas().itemOf(list, id) ?? personas().defaultOf(list)) : t`默认`)
          return t`角色：${named('persona', ui.personas, value('pickPersona'))} · 文风：${named('style', ui.styles, value('pickStyle'))}`
        },
      },
      {
        id: 'presets', title: t`预设`, look: 'shared', action: () => presetsUi.open(),
        summary: () => {
          const preferred = presets.find(p => p.id === ui.settings?.presetId)
          return presets.length ? t`${presets.length} 个 · 新对话默认：${preferred?.name ?? t`基础预设`}` : t`新对话默认：基础预设 · 也可以导入 SillyTavern 的预设`
        },
      },
      {
        id: 'regex', title: t`正则`, look: 'shared', action: () => regexUi.open(),
        summary: () => [
          ui.globalRegex.length ? t`全局 ${ui.globalRegex.length} 条` : t`导入或新建全局正则`,
          ui.regexSets.length ? t`正则集 ${ui.regexSets.length} 个` : t`可以建正则集挂到指定的卡上`,
          t`卡和预设自带的也在这里开关`,
        ].join(' · '),
      },
      {
        id: 'helper-scripts', title: t`酒馆助手脚本`, look: 'shared', tag: t`所有对话`, action: () => openGlobalScripts(),
        summary: () => {
          const list = ui.globalScripts?.helperList ?? []
          return list.length ? t`全局脚本 ${list.length} 个，开着 ${list.filter(item => item.on).length} 个` : t`导入酒馆助手导出的全局脚本，所有对话都运行`
        },
      },
      {
        id: 'tool-prompts', title: t`内置功能的附加提示词`, look: 'shared', tag: t`所有对话`, action: () => openToolPrompts(),
        summary: () => {
          const names = { memory: t`压缩与记忆`, check: t`检查这张卡`, forge: t`创作向导`, helper: t`其他辅助` }
          const set = Object.entries(ui.settings?.toolPrompts ?? {}).filter(([, text]) => text.trim()).map(([group]) => names[group])
          return set.length ? t`写了：${set.join(t`、`)}` : t`压缩、长期记忆、检查这张卡、创作向导用的提示词里加你自己的要求（比如破限）`
        },
      },
      {
        id: 'quick-replies', title: t`快捷回复`, look: 'shared', tag: t`所有对话`, action: () => openQuickReplies(),
        summary: () => {
          const set = ui.settings?.quickReplies
          if (!set?.items.length) return t`输入框上方的一排按钮：常用的话、隐藏旧楼层这类命令，一点就做`
          return `${set.show ? t`显示中` : t`没显示`} · ${set.items.slice(0, 4).map(item => item.label).join(t`、`)}${set.items.length > 4 ? '…' : ''}`
        },
      },
      {
        id: 'blockwords', title: t`屏蔽词`, look: 'shared', tag: t`所有对话`, action: () => openBlockWords(),
        summary: () => {
          const on = ui.blockWords.filter(word => !word.disabled)
          if (!ui.blockWords.length) return t`把某些词去掉、遮住或换成别的词：发给模型的和显示出来的都管`
          const count = t`${ui.blockWords.length} 个，开着 ${on.length} 个`
          return on.length ? `${count} · ${on.slice(0, 4).map(word => word.word).join(t`、`)}${on.length > 4 ? '…' : ''}` : count
        },
      },
      {
        id: 'scan', title: t`扫描与状态`, look: 'shared', tag: t`所有对话`, pane: settingsPages.scan,
        summary: () => t`扫描最近 ${value('scanDepth')} 条 · 隔 ${value('reinjectAfter')} 轮再注入 · 每 ${value('stateRefreshEvery')} 轮重发状态 · ${STRIP[value('dynamicStrip')] ?? ''}` + ` · ${RECURSION[value('worldRecursion')] ?? ''}`,
      },
      {
        id: 'compaction', title: t`上下文压缩`, look: 'shared', tag: t`所有对话`, pane: settingsPages.compaction,
        summary: () => (form.compactAuto.checked ? t`上下文用到 ${value('compactPercent')}% 时自动压缩` : t`上下文用到 ${value('compactPercent')}% 时提醒`),
      },
      {
        id: 'memory', title: t`长期记忆（Beta）`, look: 'shared', tag: t`所有对话`, pane: settingsPages.memory,
        summary: () => (!form.memoryOn.checked ? t`关：压缩后丢掉的细节，提到时想不起来` : form.memoryTidy.checked ? t`开 · 压缩时记下，每 ${value('memoryEvery')} 轮再整理一次` : t`开 · 压缩时记下记忆簿`),
      },
      // The 世界书 window, as beside the card list's heading: every imported book, whatever card is picked.
      {
        id: 'manage-books', title: t`管理世界书`, look: 'shared', action: () => openBookManager(),
        summary: () => (ui.books.length ? t`导入的 ${ui.books.length} 本：改名、导出、挂到哪些卡上，成批编辑条目` : t`还没导入：在这里导入 SillyTavern 的世界书，或新建一本`),
      },
      // Without a card the row hides but the page stays mounted: a page left out of
      // the layout leaves the document, and openSettings fills #book-options by id.
      {
        id: 'books', title: t`挂载的世界书`, pane: settingsPages.books, crumb: card ? t`世界书与状态 · ${card.name}` : undefined, hidden: () => !card,
        summary: () => {
          if (!card) return ''
          // Counted again after edits in the entries window.
          const entries = (ui.cards.find(c => c.id === card.id) ?? card).bookEntries
          const own = entries ? t`卡里自带 ${entries} 条` : t`卡里没带世界书`
          // The global ones count on their own, mounted or not.
          const globals = ui.books.filter(b => b.global).length
          const names = [...form.querySelectorAll('input[name="book"]:checked')].map(input => ui.books.find(b => b.id === input.value && !b.global)?.name).filter(Boolean)
          const mounted = !ui.books.length ? t`还没导入独立世界书` : names.length ? t`挂了 ${names.length} 本：${names.join(t`、`)}` : t`没挂独立世界书`
          return [own, mounted, globals ? t`全局 ${globals} 本` : ''].filter(Boolean).join(' · ')
        },
      },
      {
        id: 'network', title: t`网络代理`, pane: settingsPages.network, hidden: () => document.documentElement.dataset.featureProxy === 'false',
        summary: () => {
          const mode = value('proxyMode')
          if (mode === 'none') return t`不用代理（国内服务直连）`
          if (mode === 'manual') return t`走 ${value('proxyUrl').trim() || t`（还没填地址）`}`
          return ui.network?.mode === 'system' && ui.network.effective ? t`跟随系统代理：${ui.network.effective}` : t`跟随系统代理`
        },
        status: () => (ui.network?.locked ? ['', t`启动参数指定`] : value('proxyMode') === 'system' && ui.network?.mode === 'system' && !ui.network.effective ? ['warn', t`系统代理没开`] : null),
      },
      {
        id: 'access', title: t`手机访问`, look: 'shared', pane: settingsPages.access, hidden: () => document.documentElement.dataset.featureLan === 'false',
        summary: () => {
          if (value('listen') !== 'lan') return t`仅这台电脑`
          return ui.access?.running === 'lan' ? t`同一 WiFi 或 Tailscale · ${ui.access.links?.length ?? 0} 个链接` : t`同一 WiFi 或 Tailscale（重启服务后生效）`
        },
      },
      {
        id: 'media-image', title: t`配图`, action: () => mediaUi.openSettings(null, { panel: 'image' }),
        summary: () => t`画图方式和提示词，每张卡的画风、LoRA 和角色名册`,
      },
      {
        id: 'media-voice', title: t`朗读`, action: () => mediaUi.openSettings(null, { panel: 'voice' }),
        summary: () => t`朗读来源和默认对白音色，每张卡的音色`,
      },
      {
        id: 'media-sound', title: t`音乐与音效`, action: () => openSound(),
        summary: () => t`背景音乐的上传、切歌和循环，音乐、环境音和战斗音效的音量`,
      },
      {
        id: 'dictation', title: t`语音输入`, action: () => mediaUi.openSettings('stt'),
        summary: () => t`点输入框旁的麦克风说话，转成文字填进输入框：录音交给谁转写`,
      },
      {
        id: 'update', title: t`更新`, look: 'shared', pane: settingsPages.update, hidden: () => !updateUi.enabled(),
        summary: () => updateUi.summary(),
        status: () => updateUi.status(),
      },
      {
        id: 'reading', title: t`阅读`, look: 'shared', pane: settingsPages.reading,
        summary: () => (form.replyToTop.checked ? t`回复写完后回到它的开头` : t`回复写完后停在末尾`),
      },
      {
        id: 'reminders', title: t`写完提醒`, look: 'shared', pane: settingsPages.reminders,
        hidden: () => !replyAlerts.available(), summary: () => replyAlerts.summary(),
      },
      {
        id: 'background', title: t`后台运行`, look: 'shared', pane: settingsPages.background, hidden: () => !onPhone(),
        summary: () => t`切到后台时回复被掐断，看这里`,
      },
      {
        id: 'interface', title: t`界面语言`, look: 'shared', pane: settingsPages.interface,
        summary: () => `${form.uiLanguage.selectedOptions[0]?.text ?? ''} · ${OTHER_LANGUAGE_NAME}`,
      },
      {
        id: 'privacy', title: t`隐私与网络`, look: 'shared', pane: settingsPages.privacy,
        summary: () => t`不用配置也会连：${[form.cdnLibraries.checked && t`酒馆助手脚本库`, ui.workshopSettings?.agreed && form.workshopCheckAtStart.checked && t`工坊的下架检查`].filter(Boolean).join(t`、`) || t`都关了`}`,
      },
      // 创意工坊 (the player's choice, 2026-12-06): a group of its own, between 连接 and 更多.
      {
        id: 'workshop-open', title: t`打开创意工坊`, look: 'shared', action: () => { $('settings-dialog').close(); workshopUi.open() },
        summary: () => t`浏览、安装、发布别人分享的角色卡、插件和内容包`,
      },
      {
        id: 'workshop', title: t`工坊的开关`, look: 'shared', pane: settingsPages.workshop,
        summary: () => [form.workshopShow15.checked ? t`显示 15+` : t`不显示 15+`, form.workshopReport.checked ? t`匿名报装的次数` : null, form.workshopCheckAtStart.checked ? t`启动时查下架` : null].filter(Boolean).join(t`、`),
      },
      {
        id: 'manual', title: t`使用指南`, look: 'shared', action: () => settingsMenu().close() && openManual(),
        summary: () => t`每个功能怎么用、报错怎么办，不联网也能搜`,
      },
      {
        // 插件 (web/plugins.js): what is installed, its switch, what it may do, its settings page.
        id: 'plugins', title: t`插件`, look: 'shared', action: guard(async () => (await loadPlugins()).open()),
        summary: () => {
          const list = pluginsList()
          return list.length ? t`装了 ${list.length} 个，开着 ${list.filter(plugin => plugin.on).length} 个` : t`别人写的小程序：在所有对话里运行，能加按钮、右栏面板和自己的设置页`
        },
      },
      {
        // 扩展 (web/extensions-window.js): code that runs in the app's own page; not in every edition (server/edition.mjs).
        id: 'extensions', title: t`扩展`, look: 'shared', hidden: () => !ui.features?.extensions, action: guard(async () => (await loadExtensionsWindow()).open()),
        summary: () => t`直接在应用页面里运行，能换界面、接管发送，从工坊或本地文件安装`,
      }, {
        // 官方附加包 (web/addons-window.js): model backends given out on their own; on a computer only (server/edition.mjs).
        id: 'addons', title: t`官方附加包`, look: 'shared', hidden: () => !ui.features?.addons, action: guard(async () => (await loadAddonsWindow()).open()),
        summary: () => t`官方另外发布的功能，不是每个人都用得上，从文件安装`,
      }, {
        id: 'changes', title: t`改动和回收站`, look: 'shared', action: () => openChanges(),
        summary: () => t`插件和脚本改过什么，能撤销；删掉的角色卡、预设、世界书和人设留 30 天，能还原`,
      },
      {
        id: 'sync', title: t`多端同步`, look: 'shared', action: () => openSync(),
        summary: () => (syncWaiting() ? t`有 ${syncWaiting()} 处两边不一样，等你决定` : t`同一个局域网里的电脑、Mac、手机自动保持一致，可以勾选同步什么`),
      },
      {
        id: 'backup', title: t`备份与换设备`, look: 'shared', action: () => openBackup(),
        summary: () => t`把角色卡、对话、配图和设置打包成一个文件，换设备时导入。可以只勾一部分`,
      },
      {
        id: 'storage', title: t`使用空间`, look: 'shared', action: () => openStorage(),
        summary: () => t`每张卡、每段对话各占多少地方，配图、立绘、存档分开算`,
      },
      {
        id: 'errors', title: t`错误日志`, look: 'shared', action: () => openErrorLog(),
        summary: () => t`出了问题时导出来发给开发者：版本、设置概要和最近的出错记录`,
      },
      {
        id: 'perf', title: t`性能记录`, look: 'shared', action: () => openPerfLog(),
        summary: () => (perf.on ? t`正在记录：切换角色卡、打开对话、回复各花了多久` : t`对话很长后变卡时，记下切换角色卡、打开对话、回复各花了多久，导出来发给开发者`),
      },
      {
        id: 'shortcut', title: t`桌面快捷方式`, look: 'shared', action: () => makeShortcut(), hidden: () => !ui.launcher,
        summary: () => t`在桌面放一个 CicaTavern 图标，指向这个文件夹里的 CicaTavern.exe`,
      },
      {
        id: 'start-menu', title: t`开始菜单快捷方式`, look: 'shared', action: () => makeShortcut(true), hidden: () => !ui.launcher,
        summary: () => t`放进 Windows 的开始菜单，在开始菜单里能看到，搜「CicaTavern」也能找到`,
      },
      {
        id: 'show-prompt', title: t`查看当前对话的提示词`, look: 'shared',
        action: () => (ui.chat ? showPrompt() : toast(t`先打开一个对话`)),
        summary: () => noChat() || t`固定前缀和最近一轮发出去的内容`,
      },
      {
        id: 'rebuild-prompt', title: t`重建当前对话的前缀`, look: 'shared',
        action: () => (!ui.chat ? toast(t`先打开一个对话`) : ui.generating ? toast(t`正在生成，先停止`) : rebuildPrompt()),
        summary: () => noChat() || t`按现在的卡、设置和预设重写固定前缀，下一轮多写一次缓存`,
      },
      {
        id: 'stop-server', title: t`退出应用并停止后台服务`, look: 'shared', action: () => stopServer(), hidden: () => document.documentElement.dataset.edition === 'android',
        summary: () => t`电脑和手机上的页面都会断开，下次从桌面图标打开`,
      },
    ].filter(Boolean)
    const cardRow = card
      ? whoLine(el, { cardId: card.hasAvatar ? card.id : '', name: card.name, note: t`这张卡挂的` })
      : el('p', { class: 'menu-who none', text: t`选一张角色卡后，可以给它挂独立世界书。` })
    const cardPicksRow = card
      ? whoLine(el, { cardId: card.hasAvatar ? card.id : '', name: card.name, note: t`这张卡指定的` })
      : el('p', { class: 'menu-who none', text: t`选一张角色卡后，可以给它指定你的角色和文风。` })
    const panels = [
      { id: 'model', title: t`模型`, icon: MENU_ICONS.model, rows: ['model', 'providers', 'compaction', 'memory'] },
      { id: 'write', title: t`写作`, icon: MENU_ICONS.write, rows: ['persona', 'styles', 'style', 'presets', 'regex', 'helper-scripts', 'blockwords', 'quick-replies', 'tool-prompts', cardPicksRow, 'picks'] },
      { id: 'media', title: t`配图与声音`, icon: MENU_ICONS.picture, rows: ['media-image', 'media-voice', 'media-sound', 'dictation'] },
      { id: 'books', title: t`世界书与状态`, icon: MENU_ICONS.book, rows: ['scan', 'manage-books', cardRow, 'books'] },
      { id: 'link', title: t`连接`, icon: MENU_ICONS.link, rows: ['network', 'access'] },
      { id: 'workshop', title: t`创意工坊`, icon: MENU_ICONS.workshop, rows: ['workshop-open', 'workshop'] },
      { id: 'more', title: t`更多`, icon: MENU_ICONS.tools, rows: ['manual', 'plugins', 'extensions', 'addons', 'changes', 'sync', 'backup', 'storage', 'reading', 'reminders', 'background', 'interface', 'update', 'privacy', 'errors', 'perf', 'shortcut', 'start-menu', 'show-prompt', 'rebuild-prompt', 'stop-server'] },
    ]
    // The ? on a page of its own; the rows that open another window have it there.
    const chapters = { model: 'model', network: 'model', style: 'writing', picks: 'writing', compaction: 'memory', memory: 'memory', scan: 'books', books: 'books', access: 'devices', reminders: 'devices', background: 'devices', reading: 'looks', interface: 'looks', update: 'data', privacy: 'data' }
    for (const section of sections) section.guide = chapters[section.id]
    settingsRows = panels.flatMap(panel => panel.rows.flatMap(id => sections.filter(section => section.id === id).map(section => ({ panel: panel.title, title: section.title, section }))))
    settingsMenu().mount({
      panels,
      search: { find: query => byGroup(findSettings(settingsItems(sections, panels, card), query)), snippet: snippetOf, parts: markedParts },
      sections,
      note: t`你的角色、文风和写作语言写进对话开局时的固定前缀，只对之后新开的对话生效（已有的对话在各自的窗口里点「用于当前对话」换）；模型、思考、字数和世界书扫描随时生效。`,
      save: { text: t`保存`, onClick: () => saveSettings() },
    })
  }

  const rebuildPrompt = guard(async () => {
    if (!ui.chat) return
    if (!confirm(t`按现在的角色卡、设置和预设重新生成这个对话的固定前缀？历史不变；下一轮会重新写入一次缓存（大卡约占一轮的额度）。`)) return
    setChat(await api(`/api/chats/${ui.chat.id}/preset`, { method: 'POST', body: {} }))
    toast(t`已重建固定前缀，下一轮生效`)
  })

  // CicaTavern.exe makes the shortcut itself (IShellLink); the server only asks it to.
  const makeShortcut = guard(async (startMenu = false) => {
    const { file } = await api('/api/shortcut', { method: 'POST', body: { startMenu: startMenu === true } })
    toast(t`已创建：${file}`, 6000)
  })

  const stopServer = guard(async () => {
    if (ui.generating) throw new Error(t`正在生成，先停止`)
    if (!confirm(t`退出应用并停止后台服务？这个窗口和手机上的页面都会断开，下次从桌面图标打开。`)) return
    await api('/api/shutdown', { method: 'POST', body: {} })
    presence()?.close()
    $('settings-dialog').close()
    // The app goes: the Mac app when asked, an app window by itself. A browser tab may refuse, and a Mac app updated
    // in place keeps its older shell, which can't close, so those two keep the words.
    const native = window.cicatavernNative
    if (native?.quit) window.webkit?.messageHandlers?.quit?.postMessage(true)
    else if (!native) window.close()
    toast(t`服务已停止，可以关掉这个窗口了`)
  })

  const { showPrompt } = createPromptViewer({ guard, api, ui, $, fmt, el, requestScripts, tokensText, contextUsed })

  return { goSetting, layOutSettings }
}
