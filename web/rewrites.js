// @ts-check
// 补写: a reply's variables or choices written again when it came without them or against the card's rules, and what is said of it under the reply.
import { t } from '/i18n.js'
import { ACTION_ICONS } from '/menu.js'
import { choicesOf } from '/shared/basic.js'
import { hasUpdateBlock } from '/shared/vars.js'

export function createRewrites({ ui, renderChat, renderChats, toast, api, setChat, busyOff, el }) {
  /** An MVU card's reply that came without its <UpdateVariable> block. */
  function missingUpdate(chat, node) {
    const card = ui.cards.find(c => c.id === chat.cardId)
    return Boolean(card?.mvu) && (Boolean(node.updateUnread) || !hasUpdateBlock(node.raw ?? node.text))
  }

  /** Whether a reply of an MVU card has an update block that could be read (what 核对这轮变量 rewrites). */
  function hasUpdate(chat, node) {
    const card = ui.cards.find(c => c.id === chat.cardId)
    return Boolean(card?.mvu) && !node.updateUnread && hasUpdateBlock(node.raw ?? node.text)
  }

  // The type names of the card's variable rules (server/schema-z.mjs 「要是 number」), as a player reads them.
  const RULE_TYPES = () => ({ number: t`数字`, string: t`文字`, boolean: t`是或否`, object: t`一组变量`, array: t`列表` })
  const ruleWords = why => String(why ?? '').replace(/要是 (number|string|boolean|object|array)\b/g, (_, type) => t`要是${RULE_TYPES()[type]}`)

  /** One thing wrong with a reply's variables (server/turn-vars.mjs), as a line under it. */
  function varIssueLine(item) {
    const path = item.path ?? ''
    if (item.kind === 'unread') return item.text ? t`有一条更新格式写错了，读不出来：${item.text}` : t`有一条更新格式写错了，读不出来`
    if (item.kind === 'idle') {
      if (item.why === 'missing') return t`「${path}」本来就没有，删不了`
      if (item.why === 'notNumber') return t`「${path}」原来不是数字，加减不了`
      if (item.why === 'noFrom') return t`「${path}」要搬的那一项不存在`
      return t`「${path}」这条没改动任何变量`
    }
    if (item.kind === 'unknown') return item.near ? t`卡里没有「${path}」，应该是「${item.near}」` : t`卡里没有「${path}」这个变量，这条没记上`
    // The rules name the variable before their reason (「金钱: 要是 number」): said once is enough.
    if (item.kind === 'rule') return path ? t`「${path}」不符合卡的规则：${ruleWords(String(item.why ?? '').replace(`${path}: `, ''))}` : item.earlier ? t`这一轮之前的变量就不符合卡的规则，规则整轮没生效：${ruleWords(item.why)}` : t`这轮的变量不符合卡的规则，规则整轮没生效：${ruleWords(item.why)}`
    return ''
  }

  /** 修好这轮变量 / 核对这轮变量: the model writes the latest reply's update block again; it takes the old one's place. */
  async function fixVars(nodeId) {
    const chatId = ui.chat?.id
    if (!chatId || ui.generating || ui.busy.has(chatId)) return
    ui.busy.set(chatId, { kind: 'fixVars' })
    renderChat()
    renderChats()
    toast(t`正在重写这一轮的变量更新……`, 120000)
    try {
      const view = await api(`/api/chats/${chatId}/nodes/${nodeId}/fix-update`, { method: 'POST', body: {} })
      ui.busy.delete(chatId)
      if (ui.chat?.id === chatId) setChat(view)
      const node = view.path.at(-1)
      const left = node.varIssues?.length ?? 0
      const count = node.varFix?.count ?? 0
      toast(left ? t`改过了，还有 ${left} 处没更新上，可以再点一次「修好」或「撤销」` : count ? t`已修好这轮变量，${count} 项变了` : t`已重写这轮的变量更新，变量没有变化`, 6000)
    } catch (error) {
      toast(error.status === 499 ? t`已停止修复，什么都没改` : error.message, 8000)
    } finally {
      ui.busy.delete(chatId)
      if (ui.chat?.id === chatId) renderChat()
      renderChats()
    }
  }

  /** 撤销修复: the latest reply's update block and variables as they were before 修好. */
  async function undoFix(nodeId) {
    const chatId = ui.chat?.id
    if (!chatId || ui.generating || ui.busy.has(chatId)) return
    try {
      const view = await api(`/api/chats/${chatId}/nodes/${nodeId}/undo-fix`, { method: 'POST', body: {} })
      if (ui.chat?.id === chatId) setChat(view)
      toast(t`已撤销修复，变量换回了修之前的样子`, 4000)
    } catch (error) {
      toast(error.message, 8000)
    }
  }

  /**
   * 重写选项 on the latest reply of a chat whose preset asks for <choices>: 换一组 when it has them, 补写 (with a
   * warning) when it has none; a card's own options (🩶探索选项🩶…) are its format, left alone.
   */
  function choicesRewrite(chat, node, raw, choices) {
    const own = choicesOf(raw).length > 0
    if (!own && choices.length) return null
    const rewriting = ui.busy.get(chat.id)?.kind === 'choices'
    return {
      missing: !own,
      label: rewriting ? t`重写中…` : own ? t`换一组选项` : t`补写选项`,
      hint: t`只重写这一轮结尾的四个行动选项，正文不动。用写这条回复的模型，读的是和下一轮一样的上下文（命中缓存）`,
      attrs: busyOff(),
      onClick: () => rewriteChoices(node.id),
    }
  }

  /** The options with 换一组选项 at their foot. */
  function withRewrite(list, rewrite) {
    if (rewrite && !rewrite.missing) {
      list.append(el('button', { type: 'button', class: 'choices-again', title: rewrite.hint, ...rewrite.attrs, onclick: rewrite.onClick }, [el('span', { class: 'act-icon', html: ACTION_ICONS.redo }), el('span', { text: rewrite.label })]))
    }
    return list
  }

  /** 重写选项: the model writes the latest reply's four choices again; they replace its own (or are added). */
  async function rewriteChoices(nodeId) {
    const chatId = ui.chat?.id
    if (!chatId || ui.generating) return
    ui.busy.set(chatId, { kind: 'choices' })
    renderChat()
    renderChats()
    toast(t`正在重写选项……`, 120000)
    try {
      const view = await api(`/api/chats/${chatId}/nodes/${nodeId}/rewrite-choices`, { method: 'POST', body: {} })
      ui.busy.delete(chatId)
      if (ui.chat?.id === chatId) setChat(view)
      toast(t`已换上新的选项`, 4000)
    } catch (error) {
      toast(error.status === 499 ? t`已停止重写，选项没有变` : error.message, 8000)
    } finally {
      ui.busy.delete(chatId)
      if (ui.chat?.id === chatId) renderChat()
      renderChats()
    }
  }

  /** 补写变量: the model writes the latest reply's missing update block; it is appended and the state follows. */
  async function fillUpdate(nodeId) {
    const chatId = ui.chat?.id
    if (!chatId || ui.generating) return
    ui.busy.set(chatId, { kind: 'fill' })
    renderChat()
    renderChats()
    toast(t`正在补写变量更新……`, 120000)
    try {
      const view = await api(`/api/chats/${chatId}/nodes/${nodeId}/fill-update`, { method: 'POST', body: {} })
      ui.busy.delete(chatId)
      if (ui.chat?.id === chatId) setChat(view)
      const changes = view.path.at(-1).stateChanges?.length ?? 0
      toast(changes ? t`已补写变量更新，${changes} 项变了` : t`已补写变量更新（模型认为这一轮没有变量变化）`, 6000)
    } catch (error) {
      toast(error.status === 499 ? t`已停止补写，什么都没改` : error.message, 8000)
    } finally {
      ui.busy.delete(chatId)
      if (ui.chat?.id === chatId) renderChat()
      renderChats()
    }
  }

  return { missingUpdate, fillUpdate, varIssueLine, fixVars, undoFix, choicesRewrite, hasUpdate, withRewrite, rewriteChoices }
}
