// @ts-check
// 导出对话 and 导入: a chat out as a story archive, a SillyTavern chat, a text or a package, and back in.
// openMenu: read through a function each time: they change, or are made after this.
import { currentLook } from '/game-look.js'
import { locale, t } from '/i18n.js'
import { chatText } from '/render.js'
import { DIRECT_CARD } from '/shared/basic.js'
import { timeBox } from '/status.js'

export function createStoryFiles({
  android, popMenu, renameChat, deleteChat, openMenu, savedToDownloads, fileName, el, drawingPass, replyDisplay, displayAsked, rules,
  messageBody, groupFor, statusFor, messageParts, guard, api, saveFile, ui, loadRules, loadCardDetail, loadPresetDetail, speakerName,
  pluginById, pluginCompaction, labelOf, runCompaction, downloadStory, openCreatedChat, toast, navigation, selectCard, fillInput,
  fmt, stillOpen, jsonOf, STORY_FORMAT,
}) {
  // The 对话包 (every branch and picture, to import on another device), or the branch on screen as a text file to read
  // or keep: .txt, or .md for a notes app.
  const STORY_ONLY_KEY = 'cicatavern.textExportStoryOnly'
  function textStoryOnly() {
    try {
      return localStorage.getItem(STORY_ONLY_KEY) !== '0'
    } catch {
      return true
    }
  }

  /** What a chat's row does, in one menu (its ⋯). */
  function chatMenu(anchor, chat) {
    const exports = !(document.documentElement.dataset.edition === 'android' && !android?.saveDownload)
    popMenu(anchor, [
      exports ? { label: t`导出对话`, onClick: () => chatExportMenu(anchor, chat) } : null,
      { label: t`重命名`, onClick: () => renameChat(chat) },
      '-',
      { label: t`删除对话`, danger: true, onClick: () => deleteChat(chat) },
    ].filter(Boolean))
  }

  function chatExportMenu(anchor, chat) {
    const storyOnly = textStoryOnly()
    popMenu(anchor, [
      { header: t`导出对话` },
      { label: t`对话包（.tavernchat）`, hint: t`打包整段对话（每一轮、每个分支和配图），在另一台设备上用「导入存档」导入`, onClick: () => downloadPackage(chat) },
      { label: t`SillyTavern 对话记录（.jsonl）`, hint: t`屏幕上这一支对话，回复的其他版本和变量一起带上，在 SillyTavern 里用「管理聊天文件 → 导入聊天」导入就能接着玩`, onClick: () => exportSillyTavernChat(chat) },
      { label: t`文本（.txt）`, hint: t`屏幕上这一支对话，从开场到最新一条，每条写在说话人名字下面`, onClick: () => exportChatText(chat.id, 'txt') },
      { label: t`Markdown（.md）`, hint: t`同文本，带标题和分隔线，适合放进笔记软件`, onClick: () => exportChatText(chat.id, 'md') },
      '-',
      {
        label: t`仅正文`,
        checked: storyOnly,
        hint: t`文本和 Markdown 去掉时间地点、状态栏、行动选项和角色卡画的面板，和「复制 → 仅正文」一样`,
        onClick: () => {
          try {
            localStorage.setItem(STORY_ONLY_KEY, storyOnly ? '0' : '1')
          } catch {}
          chatExportMenu(anchor, chat)
          openMenu()?.querySelector('[role="menuitemcheckbox"]')?.focus()
        },
      },
    ])
  }

  function downloadPackage(chat) {
    const path = `/api/chats/${chat.id}/package`
    // The phone app saves it itself, under the name the server gives it.
    if (android?.saveDownload) return savedToDownloads(android.saveDownload(path, fileName(`${chat.title || chat.id}.tavernchat`), 'application/octet-stream'))
    const link = el('a', { href: path, download: '' })
    document.body.append(link)
    link.click()
    link.remove()
  }

  /** What the text says at a compaction point: before the opening of a chat continued from a story archive, else after the reply. */
  function compactionNote(node) {
    const done = node.compaction
    if (!done) return null
    if (done.imported) return { before: t`从剧情存档「${done.imported.title || done.imported.card || t`导入的故事`}」接着写：存档之前的 ${done.turns} 轮不在这个对话里` }
    return { after: done.kept ? t`这里压缩了上下文` : t`这里压缩了上下文：前 ${done.turns} 轮写成了剧情存档` }
  }

  /**
   * Each message's parts as 复制 sorts them (messageParts), for 导出文本. Every reply is read as the latest one would be,
   * so its options and status come apart from its story; the messages are drawn off screen, a batch at a time, with
   * their card frames left as slots (their text read from their HTML) and the 楼层渲染 they need waited for.
   */
  async function exportParts(chat) {
    const nodes = chat.path.filter(node => !node.hidden && node.id !== 'pending-user')
    const depth = new Map(chat.path.map((node, i) => [node.id, chat.path.length - 1 - i]))
    const displays = () => {
      const pass = drawingPass(chat)
      return nodes.map(node => replyDisplay(chat, node, node.role !== 'user', depth.get(node.id), pass))
    }
    displays()
    while (displayAsked.size) await Promise.all([...displayAsked])
    const shown = displays()
    const rolls = node => [
      node.check ? rules.play?.rollLine(node.check) ?? node.text : null,
      node.battle ? rules.play?.battleLine(node.battle, rules.book) ?? node.text : null,
    ].filter(Boolean).map(text => ({ kind: 'status', text: async () => text }))
    const out = new Map()
    const sheet = document.body.appendChild(el('div', { class: 'export-sheet', 'aria-hidden': 'true' }))
    try {
      for (let at = 0; at < nodes.length; at += 100) {
        const batch = nodes.slice(at, at + 100).map((node, i) => {
          const display = shown[at + i]
          const reply = node.role !== 'user'
          const article = el('article', { class: 'msg' }, [
            reply && display.time ? timeBox(el, display.time) : null,
            node.auto ? null : messageBody(display.shown, null, { lazy: true, group: reply ? groupFor(chat) : null }),
            reply && !display.cardStatus ? statusFor(chat, node) : null,
          ])
          return { node, display, article }
        })
        sheet.replaceChildren(...batch.map(item => item.article))
        // 视觉小说格式: the speaker before a line is drawn by CSS, out of the text: here it is written in.
        if (currentLook().speakers) for (const speaker of sheet.querySelectorAll('.speaker[data-name]')) speaker.textContent = t`${speaker.dataset.name}：`
        for (const { node, display, article } of batch) {
          // 直连对话: the reply's own Markdown, not what it draws.
          const own = node.auto ? [] : chat.cardId === DIRECT_CARD ? [{ kind: 'story', text: async () => display.shown }] : messageParts(article, node, display.choices)
          const parts = [...own, ...rolls(node)]
          out.set(node.id, await Promise.all(parts.map(async part => ({ kind: part.kind, text: await part.text() }))))
        }
      }
    } finally {
      sheet.remove()
    }
    return out
  }

  /** 导出 SillyTavern 对话记录: the branch on screen as SillyTavern's .jsonl (server/chats.mjs exportSillyTavern), and the lorebooks that are this chat's alone beside it. */
  const exportSillyTavernChat = guard(async chat => {
    const { text, filename, worlds = [] } = await api(`/api/chats/${chat.id}/sillytavern`)
    // octet-stream: Android's Downloads would put .txt after a text file's .jsonl.
    await saveFile(filename, text, t`已导出「${fileName(filename)}」。在 SillyTavern 里打开同一张角色卡，用「管理聊天文件 → 导入聊天」选这个文件。`, 'application/octet-stream')
    // Named as they are saved: in the Mac app one may be cancelled in its panel.
    let kept = []
    for (const world of worlds) {
      const names = [...kept, fileName(world.filename)]
      const state = await saveFile(world.filename, world.text, t`对话记录旁边还存了「${names.join(t`、`)}」：卡的脚本给这段对话写的世界书。在 SillyTavern 里先从「世界信息」导入它，再导入聊天。`)
      if (state !== 'cancelled' && state !== 'failed') kept = names
    }
  })

  /** 导出文本: the branch on screen, from the opening to the latest reply, as a .txt or .md file. */
  const exportChatText = guard(async (chatId, format) => {
    const chat = ui.chat?.id === chatId ? ui.chat : await api(`/api/chats/${chatId}`)
    await Promise.all([loadRules(chat), loadCardDetail(chat.cardId), loadPresetDetail(chat.presetId)])
    const parts = await exportParts(chat)
    const text = chatText(chat.path, {
      format,
      storyOnly: textStoryOnly(),
      title: chat.title,
      date: t`导出于 ${new Date().toLocaleString(locale)}`,
      nameOf: node => speakerName(chat, node),
      partsOf: node => parts.get(node.id),
      notesOf: compactionNote,
      marks: { name: name => t`【${name}】`, note: text => t`（${text}）`.trim() },
    })
    const name = `${chat.title || chat.id}.${format}`
    await saveFile(name, text, t`已导出「${fileName(name)}」`, format === 'md' ? 'text/markdown' : 'text/plain')
  })

  /**
   * Export from the latest reply. The summary must cover the story: with two or
   * more turns since the last compaction, compact first (one model call).
   */
  const exportStory = guard(async node => {
    const chat = ui.chat
    if (!node.compaction && chat.compactable) {
      const writer = pluginById(pluginCompaction.preferred())
      const ask =
        t`导出前要先把剧情压缩成存档（上次压缩后新增 ${chat.compactable} 轮）。\n\n` +
        t`会调用一次模型写存档（${writer ? t`插件「${writer.name}」` : labelOf(node.model || chat.model || ui.defaultModel)}，大约花一轮的额度），之后的对话也会接着这份存档写。继续？`
      if (!confirm(ask)) return
      // From the chat compacted, whichever is open by then.
      const compacted = await runCompaction()
      if (!compacted) return
      return downloadStory(compacted.path.findLast(n => n.compaction).id, chat.id)
    }
    const index = chat.path.findIndex(n => n.id === node.id)
    if (!chat.path.slice(0, index + 1).some(n => n.compaction)) throw new Error(t`剧情还不到 2 轮，先多写几轮再导出`)
    await downloadStory(node.id)
  })

  const exportRecap = guard(async () => {
    await downloadStory(ui.recapNode)
  })

  /** Start a chat for the selected card from an archive. Returns a line for the import toast. */
  async function importStory(archive) {
    if (!ui.cardId) throw new Error(t`先在左边选一张角色卡，存档会导入成它的新对话`)
    const card = ui.cards.find(c => c.id === ui.cardId)
    if (archive.card && card && archive.card !== card.name && !confirm(t`这份存档来自「${archive.card}」，要导入到「${card.name}」下接着写吗？`)) {
      return null
    }
    await openCreatedChat(() => api('/api/chats/import', { method: 'POST', body: { cardId: ui.cardId, archive } }))
    return t`剧情存档「${archive.title || archive.card}」（${archive.turns} 轮）`
  }

  const PACKAGE_MAGIC = 'AGENT-TAVERN-CHAT 1\n'

  /**
   * A whole chat from another device (server/transfer.mjs): the header creates the
   * chat under the card of the same name, then each picture is uploaded on its own.
   */
  async function importPackageFile(file) {
    const head = await file.slice(0, 64).text()
    if (!head.startsWith(PACKAGE_MAGIC)) throw new Error(t`「${file.name}」不是酒馆的对话包`)
    const line = head.slice(PACKAGE_MAGIC.length, head.indexOf('\n', PACKAGE_MAGIC.length))
    const start = new TextEncoder().encode(`${PACKAGE_MAGIC}${line}\n`).length
    const end = start + Number(line)
    const header = JSON.parse(await file.slice(start, end).text())
    const { media = [], ...rest } = header
    const result = await api('/api/chats/import-package', { method: 'POST', body: { cardId: ui.cardId, header: rest } })
    let failed = 0
    for (const [index, picture] of media.entries()) {
      toast(t`「${result.chat.title}」：上传配图 ${index + 1}/${media.length}`, 2000)
      const res = await fetch(`/api/chats/${result.chat.id}/media/${picture.file}`, {
        method: 'PUT',
        headers: { 'x-agent-tavern': '1', 'content-type': 'application/octet-stream' },
        body: file.slice(end + picture.offset, end + picture.offset + picture.length),
      }).catch(() => null)
      if (!res?.ok) failed++
    }
    return { ...result, pictures: media.length, failed }
  }

  async function importPackages(files) {
    const before = navigation.version
    const done = []
    for (const file of files) {
      try {
        done.push(await importPackageFile(file))
      } catch (error) {
        toast(error.message, 8000)
      }
    }
    if (!done.length) return
    const last = done.at(-1)
    if (before === navigation.version) await selectCard(last.cardId, { chatId: last.chat.id })
    const notes = done.map(d => t`「${d.chat.title}」→ ${d.cardName}${d.pictures ? t`，配图 ${d.pictures - d.failed}/${d.pictures}` : ''}${d.missingPreset ? t`，没有预设「${d.missingPreset}」，先导入它再到预设里选上` : ''}`)
    toast(t`已导入 ${done.length} 段对话：${notes.join(t`；`)}`, 10000)
  }

  // Past this many characters an imported chat is worth compacting before it continues.
  const LONG_IMPORT = 60000

  /** A card name without its version (沈念念-青峰签到系统-v1.6 → 沈念念-青峰签到系统). */
  const unversioned = name => String(name ?? '').trim().replace(/[\s_-]*v?\d+(?:\.\d+)*$/i, '').trim()

  /**
   * A SillyTavern chat file (.jsonl) as a new chat under the selected card: every
   * turn comes in; a long one is offered a compaction before it continues, and a
   * last line with no reply goes back into the input box.
   */
  const importSillyTavernFile = guard(async file => {
    if (!ui.cardId) throw new Error(t`先在左边选一张角色卡，对话会导入到它下面`)
    const text = await file.text()
    // Who the chat was with: the header's name, or (newer SillyTavern writes "unused" there) the first reply's.
    const head = text.split('\n', 8).map(line => {
      try {
        return JSON.parse(line)
      } catch {
        return null
      }
    })
    let character = String(head[0]?.character_name ?? '')
    if (!character || character === 'unused') character = String(head.find(row => typeof row?.mes === 'string' && !row.is_user && !row.is_system)?.name ?? '')
    const card = ui.cards.find(c => c.id === ui.cardId)
    if (character && card && unversioned(character) !== unversioned(card.name) && !confirm(t`这段对话是和「${character}」的，要导入到「${card.name}」下吗？`)) return
    toast(t`正在导入「${file.name}」……`, 60000)
    const view = await openCreatedChat(() => api('/api/chats/import-sillytavern', { method: 'POST', body: { cardId: ui.cardId, filename: file.name, text } }))
    if (!view) return
    const { turns, chars, pendingInput } = view.imported
    if (pendingInput) fillInput(pendingInput)
    toast(t`已导入「${file.name}」：${turns} 轮、${fmt(chars)} 字${pendingInput ? t`；最后一句还没有回复，放回了输入框` : ''}。`, 7000)
    if (chars > LONG_IMPORT && view.compactable) {
      await pluginCompaction.settled()
      if (!stillOpen(view.id)) return
      const writer = pluginById(pluginCompaction.preferred())
      const ask =
        t`这段对话有 ${turns} 轮、约 ${fmt(chars)} 字。接着写时，每一轮都会把它整个发给模型，又慢又费额度。\n\n` +
        (writer ? t`先压缩成剧情存档吗？存档由插件「${writer.name}」来写，之后每轮只发存档和最近两轮。原文都留着，随时可以往上翻看。`
          : t`先压缩成剧情存档吗？会用 ${labelOf(ui.chat.model || ui.defaultModel)} 把全文读一遍（太长的分几段读），之后每轮只发存档和最近两轮。原文都留着，随时可以往上翻看。`)
      if (confirm(ask)) await runCompaction()
    }
  })

  const importStoryFile = guard(async file => {
    const json = await jsonOf(file)
    if (json?.format !== STORY_FORMAT) throw new Error(t`这不是酒馆导出的剧情存档`)
    const line = await importStory(json)
    toast(line === null ? t`存档没有导入` : t`已导入${line}。下一轮在新的上下文里接着写。`, 6000)
  })

  return { chatMenu, chatExportMenu, importSillyTavernFile, importStory, importPackages, exportStory, importStoryFile, exportRecap }
}
