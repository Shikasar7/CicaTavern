// @ts-check
// The scripts on this page that change a turn's request as SillyTavern lets them: they listen for its events around the
// request (CHAT_COMPLETION_PROMPT_READY, GENERATE_AFTER_DATA, CHAT_COMPLETION_SETTINGS_READY) and change what they are
// given. The server asks this page once a request is put together (server/page-request.mjs); the frames that listen get
// it one after another (web/compat.js answerRequest), each what the one before made of it, and the last one's goes back.
// The player is asked first, once for each card, preset or global script: it reads all that goes to the model.
import { t } from '/i18n.js'

const FRAME_MS = 4000 // one frame's scripts
const ALL_MS = 10_000 // all of them; the server waits a little longer

/**
 * @param deps - { el, api, frameListens, decision(owner), decide(owner, answer), nameOf(owner) → what the player calls it,
 *   mayChange(owner) (false for a plugin's: those have CicaTavern.transport) }
 */
export function createRequestScripts({ el, api, frameListens, decision, decide, nameOf, mayChange }) {
  const hearing = new Set() // the frames that listen now
  const waiting = new Map() // request id → { frame, settle }
  let count = 0

  const live = () => {
    for (const frame of hearing) if (!frame.isConnected) hearing.delete(frame)
    // In the order they stand on the page: a reply's own pages, then the scripts' windows.
    return [...hearing].filter(frame => frameListens(frame) && mayChange(frame.dataset.card))
      .sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
  }

  function question(name) {
    return new Promise(resolve => {
      const box = el('dialog', { class: 'dialog ws-choice request-ask' })
      const pick = value => () => {
        resolve(value)
        box.close()
      }
      box.append(
        el('h2', { text: t`脚本要改写请求` }),
        el('p', { text: t`${name}的脚本想在每次发送前改写发给模型的请求。它看得到这一次发给模型的全部内容：预设、角色卡、人设、世界书和聊天记录，也能改、能删、能加。` }),
        el('p', { class: 'small', text: t`它碰不到你的 API Key。改过的请求只用于这一次，不写回聊天记录；可能让提示词缓存失效，花费会变多。不允许也能照常聊，只是它的这部分功能不起作用。以后可以在它的脚本权限里改。` }),
        el('div', { class: 'row ws-actions' }, [
          el('button', { type: 'button', class: 'btn primary', text: t`允许`, onclick: pick('allow') }),
          el('button', { type: 'button', class: 'btn ghost', text: t`不允许`, onclick: pick('deny') }),
        ]),
      )
      box.addEventListener('close', () => {
        resolve(null)
        box.remove()
      })
      document.body.append(box)
      box.showModal()
    })
  }

  /** One frame's scripts → { request, errors }, or null for no answer in time. */
  function through(frame, request, canUseTools, ms) {
    return new Promise(resolve => {
      const id = `r${++count}`
      const settle = value => {
        clearTimeout(timer)
        waiting.delete(id)
        resolve(value)
      }
      const timer = setTimeout(() => settle(null), ms)
      waiting.set(id, { frame, settle })
      frame.contentWindow?.postMessage({ agentTavernRequest: { id, request, canUseTools } }, '*')
    })
  }

  return {
    /** A frame's scripts began or stopped listening for the request's events. */
    listens(frame, on) {
      if (on) hearing.add(frame)
      else hearing.delete(frame)
    },
    /**
     * A frame's answer: only for the request it was given.
     * @param {HTMLIFrameElement} frame
     * @param {{ id?: string, request?: unknown, errors?: string[], ignored?: string[] }} [answer]
     */
    answered(frame, { id, request = null, errors = [], ignored = [] } = {}) {
      const one = waiting.get(id)
      if (one?.frame === frame) one.settle({ request, errors, ignored })
    },
    /** Before a turn: those not answered for yet are asked about. → whether any may change this turn's request. */
    async ask() {
      const owners = [...new Set(live().map(frame => frame.dataset.card))]
      for (const owner of owners) {
        if (decision(owner)) continue
        const answer = await question(nameOf(owner))
        if (answer) await decide(owner, answer)
      }
      return owners.some(owner => decision(owner) === 'allow')
    },
    /** The names of those that will change the next request (查看提示词). */
    names: () => [...new Set(live().map(frame => frame.dataset.card))].filter(owner => decision(owner) === 'allow').map(nameOf),
    /** The server asks (the turn's `page_request`): through each frame that may, and back. */
    async answer(chatId, { id, request, canUseTools }) {
      const until = Date.now() + ALL_MS
      const by = []
      const notes = []
      let now = request
      for (const frame of live().filter(one => decision(one.dataset.card) === 'allow')) {
        const name = nameOf(frame.dataset.card)
        const left = Math.min(FRAME_MS, until - Date.now())
        const done = left > 0 ? await through(frame, now, canUseTools === true, left) : null
        if (!done) {
          notes.push({ name, text: t`改写请求超时，这一次跳过它` })
          continue
        }
        for (const text of done.errors) notes.push({ name, text: t`改写请求时出错：${text}` })
        if (done.ignored.length) notes.push({ name, text: t`它改的这些参数这里不用：${done.ignored.join(t`、`)}` })
        if (!done.request) continue
        now = done.request
        by.push(name)
      }
      await api(`/api/chats/${chatId}/page-request`, { method: 'POST', body: { id, answer: { request: by.length ? now : null, by: [...new Set(by)], notes } } }).catch(() => {})
    },
  }
}
