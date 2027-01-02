// @ts-check
// CicaTavern.events (plans/76 第一批): what the page tells every card's and plugin's frame as it happens, by kind, each
// with a number of its own frame's (web/compat.js tellFrames). Apart from SillyTavern's events (th-api.js), which stay
// as cards know them: these say what those cannot (how a turn ended, a branch changed, the app gone to the background).
// Ids and places only, but for generation.stream: what changed is read with the functions there are.

/** Each kind → when it comes and what it carries beside { kind, seq, missed, chatId }: words for creators, in Chinese. */
export const FRAME_EVENTS = Object.freeze({
  'generation.start': { when: '这段对话开始写一轮回复：玩家发出、重新生成、继续生成，或别的设备在写。框架载入时已经在写的（比如切回一段正在写的对话），载入后补发一次，这时 `resumed` 是 `true`', args: '`resumed`' }, // i18n-ignore
  'generation.stream': { when: '正在写的回复，约每 0.2 秒一次；`text` 是到目前为止的全文（没经过正则，不是增量）。只有点名订阅才发；别的设备在写时没有', args: '`text`' }, // i18n-ignore
  'generation.end': { when: '这一轮结束。`reason`：`done` 写完了；`cut` 没写完，写好的部分留下了；`stopped` 玩家停了；`error` 出错了。有回复留下时 `nodeId`、`messageId` 是它的，否则是 `null`；这时回复已经在对话里，对应的 `message.added` 或 `chat.branch` 在它之前发', args: '`reason`、`nodeId`、`messageId`' }, // i18n-ignore
  'chat.branch': { when: '楼层从 `from` 起换了内容：左右翻、重新生成、从某处分支，或一次变了很多楼。`from` 之后的都要重读', args: '`from`' }, // i18n-ignore
  'message.added': { when: '对话末尾多了一楼，已经存好。玩家的话和回复各发一次', args: '`nodeId`、`messageId`、`role`（`user` 或 `assistant`）' }, // i18n-ignore
  'message.edited': { when: '一楼的正文改了，不管是玩家、脚本还是别的设备改的', args: '`nodeId`、`messageId`、`role`' }, // i18n-ignore
  'message.removed': { when: '一楼不在当前分支上了：删除或回滚。`messageId` 是它原来的楼层', args: '`nodeId`、`messageId`、`role`' }, // i18n-ignore
  'injection.removed': { when: '玩家在输入框上方点掉了你用 `injectPrompts` 放的、还没发的动作，只发给放它的那张卡或插件的框架。重新读一次 `chat.injections()`，把画面还原', args: '`ids`' }, // i18n-ignore
  'panel.change': { when: '这个插件自己的右栏面板展开或收起了，只发给它自己的框架。`by` 是 `player` 或 `plugin`', args: '`open`、`by`' }, // i18n-ignore
  'page.change': { when: '这个插件自己的整页打开或关上了，只发给它自己的框架（同 `page.onChange`）。`by` 是 `player`、`plugin` 或 `app`（插件被关掉）', args: '`open`、`by`' }, // i18n-ignore
  'app.hidden': { when: '应用切到后台、锁屏或换了标签页。手机上可能来不及收到，或回来以后才收到', args: '' }, // i18n-ignore
  'app.visible': { when: '应用回到前台。离开期间的变化随后才读到，会另发事件', args: '' }, // i18n-ignore
})
export const FRAME_EVENT_KINDS = Object.freeze(Object.keys(FRAME_EVENTS))

/** Past this many floors at once, they are told as one chat.branch. */
const MOST = 20

/**
 * What changed between two paths of one chat ([{ id, role, text, raw }]), as events. Read off the paths, not told by
 * whoever changed them: a script, the server or another device changes a chat too.
 */
export function pathEvents(before, after) {
  const said = (kind, node, messageId) => ({ kind, nodeId: node.id, messageId, role: node.role === 'user' ? 'user' : 'assistant' })
  const now = new Map(after.map((node, i) => [node.id, i]))
  const removed = []
  const kept = []
  before.forEach((node, i) => (now.has(node.id) ? kept.push(node) : removed.push(said('message.removed', node, i))))
  const edited = []
  let at = 0
  // The floors that stayed, in their order, are the start of the path now; what is after them is new.
  while (at < kept.length && after[at]?.id === kept[at].id) {
    if (kept[at].text !== after[at].text || kept[at].raw !== after[at].raw) edited.push(said('message.edited', after[at], at))
    at++
  }
  const added = after.slice(at).map((node, i) => said('message.added', node, at + i))
  const events = [...removed, ...edited, ...added]
  if (at < kept.length || (removed.length && added.length) || events.length > MOST) {
    let from = 0
    while (from < before.length && before[from].id === after[from]?.id && before[from].text === after[from].text && before[from].raw === after[from].raw) from++
    return [{ kind: 'chat.branch', from }]
  }
  return events
}

/**
 * The open chat as the frames were last told of it, and what to tell them now. `tell(kind, detail)` sends one.
 * look({ chat, writing }) after anything that may have changed it; nothing changed, nothing told.
 */
export function createChatEvents(tell) {
  let chatId = null
  let path = []
  let writing = false
  // How the turns being ended ended, by chat, for the one who knows (a turn seen from outside: told by what it left).
  const endings = new Map()
  return {
    /** How the turn of `id` that is about to end does: { reason, nodeId? }; null: not known after all. */
    ending: (id, how) => endings.set(id, how),
    look({ chat, writing: now }) {
      const id = chat?.id ?? null
      const next = (chat?.path ?? []).map(({ id, role, text, raw }) => ({ id, role, text, raw }))
      const switched = id !== chatId
      if (switched) {
        // Every frame is made anew with another chat (web/card-scripts.js, web/plugins.js): none is left to tell, and a
        // turn under way there is told to each new one as it loads (web/compat.js frameLoaded).
        chatId = id
        path = next
        writing = false
      }
      const changed = switched ? [] : pathEvents(path, next)
      path = next
      for (const { kind, ...detail } of changed) tell(kind, { chatId, ...detail })
      if (writing && !now) {
        const known = endings.get(chatId)
        const tip = next.at(-1)
        const wrote = tip?.role === 'assistant' && changed.some(one => one.kind === 'message.added' || one.kind === 'chat.branch' || one.kind === 'message.edited')
        const at = known ? next.findIndex(node => node.id === known.nodeId) : wrote ? next.length - 1 : -1
        writing = false
        tell('generation.end', { chatId, reason: known?.reason ?? (wrote ? 'done' : 'error'), nodeId: next[at]?.id ?? null, messageId: at >= 0 ? at : null })
      } else if (!writing && now) {
        writing = true
        endings.delete(chatId)
        tell('generation.start', { chatId, resumed: false })
      }
      if (!now) endings.delete(chatId)
    },
  }
}
