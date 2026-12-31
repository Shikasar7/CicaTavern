// @ts-check
// 查看当前对话的提示词: what is sent to the model, part by part.
import { t } from '/i18n.js'

export function createPromptViewer({ guard, api, ui, $, fmt, el, requestScripts, tokensText, contextUsed }) {
  const showPrompt = guard(async () => {
    const data = await api(`/api/chats/${ui.chat.id}/prompt`)
    $('prompt-system').textContent = data.systemPrompt
    $('prompt-chars').textContent = fmt(data.systemPrompt.length)
    // The messages between the two (http.mjs `lead`), in order, each with whose it is.
    const lead = data.lead ?? []
    $('prompt-lead-box').hidden = !lead.length
    $('prompt-lead-title').textContent = lead.length ? t`排在聊天记录前面的消息（${lead.length} 条，${fmt(lead.reduce((sum, m) => sum + m.content.length, 0))} 字）` : ''
    $('prompt-lead').replaceChildren(...lead.flatMap(m => [el('p', { class: 'muted small', text: m.role === 'assistant' ? t`AI 助手` : t`用户` }), el('pre', { class: 'prompt', text: m.content })]))
    $('prompt-turn').textContent = data.lastTurnPrompt || t`（还没有发送过）`
    // Constant entries that go with each turn's message and are in neither text above yet (engine.loreToCome).
    const toCome = data.toCome ?? []
    const listed = toCome.slice(0, 30).join(t`、`)
    $('prompt-to-come').hidden = !toCome.length
    $('prompt-to-come').textContent = !toCome.length ? '' : data.lastTurnPrompt
      ? t`有 ${toCome.length} 条常驻条目改为随每轮消息发送。上面这一轮是重建前缀之前发的，里面还没有；下一轮或重新生成时会带上：${listed}`
      : t`有 ${toCome.length} 条常驻条目不在固定前缀里，会随每轮消息发送：${listed}`
    // 插件请求钩子 (plans/53): not run here; what will change the request as it goes out is named.
    const hooks = data.transportPlugins ?? []
    const scripts = requestScripts.names()
    $('prompt-transport').hidden = !hooks.length && !scripts.length
    $('prompt-transport').textContent = hooks.length ? t`插件「${hooks.join(t`」「`)}」会在发送时改写这份请求，这里显示的是改写之前的样子。` : scripts.length ? t`${scripts.join(t`、`)}的脚本会在发送时改写这份请求，这里显示的是改写之前的样子。` : ''
    showPromptParts(data.parts)
    $('prompt-dialog').showModal()
  })

  // 上下文分项: the blocks of the players' messages by what they hold (prompt.mjs buildTurnPrompt); others by their tag.
  const PART_NAMES = {
    system: () => t`固定前缀（角色卡、预设、常驻世界书）`,
    lead: () => t`预设里排在聊天记录前面的消息`,
    replies: () => t`AI 回复`,
    other: () => t`消息里标签以外的文字`,
    pictures: () => t`你发的图片`,
  }
  const BLOCK_NAMES = {
    开场: () => t`开场白`,
    前情提要: () => t`剧情存档和最近原文`,
    世界书: () => t`关键词触发的世界书`,
    '世界书·紧挨回复': () => t`紧挨回复的世界书`, // i18n-ignore (the tag as prompt.mjs NEAR_TAG writes it)
    动态设定: () => t`动态条目`,
    当前状态: () => t`状态快照`,
    往事: () => t`长期记忆`,
    角色备注: () => t`角色备注`,
    玩家输入: () => t`你的输入`,
    预设指令: () => t`预设里排在聊天记录后面的条目`,
    本轮提醒: () => t`本轮提醒`,
    卡脚本提示: () => t`卡脚本注入的提示`,
  }

  /** What the next turn carries, part by part (engine.promptBreakdown), biggest first, beside the last turn's real count. */
  function showPromptParts(info) {
    const box = $('prompt-parts-box')
    box.hidden = !info?.parts?.length
    if (box.hidden) return
    const most = Math.max(1, ...info.parts.map(part => part.tokens))
    $('prompt-parts').replaceChildren(...info.parts.map(part => {
      const name = part.tag ? (BLOCK_NAMES[part.tag] ? `${BLOCK_NAMES[part.tag]()} <${part.tag}>` : `<${part.tag}>`) : PART_NAMES[part.key]?.() ?? part.key
      const times = part.key === 'system' ? '' : part.key === 'replies' ? t`${part.count} 条` : part.key === 'lead' ? t`${part.count} 条` : part.key === 'pictures' ? t`${part.count} 张图` : t`${part.count} 轮里有`
      const share = Math.round((part.tokens / Math.max(1, info.tokens)) * 100)
      return el('div', { class: 'prompt-part' }, [
        el('div', { class: 'prompt-part-head' }, [
          el('span', { class: 'prompt-part-name', text: name }),
          el('span', { class: 'prompt-part-size', text: [t`约 ${tokensText(part.tokens)} token`, part.key === 'pictures' ? '' : t`${fmt(part.chars)} 字`, times, `${share}%`].filter(Boolean).join(' · ') }),
        ]),
        el('div', { class: 'prompt-part-bar' }, [el('span', { style: `width:${Math.max(1, Math.round((part.tokens / most) * 100))}%` })]),
      ])
    }))
    const last = [...(ui.chat?.path ?? [])].reverse().find(node => node.role === 'assistant' && node.usage)
    const used = last ? contextUsed(last.usage) : 0
    $('prompt-parts-note').textContent = [
      t`下一轮发送时带着的（还没算它自己的新消息），按对话记录估算：约 ${tokensText(info.tokens)} token，${info.turns} 轮。`,
      used ? t`上一轮供应商实际算的是 ${tokensText(used)} token。` : '',
      t`token 按字数估算，和供应商的算法会有出入；大的那几项就是上下文花在哪里。`,
    ].filter(Boolean).join('')
  }

  return { showPrompt }
}
