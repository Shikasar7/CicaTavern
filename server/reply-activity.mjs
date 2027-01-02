// @ts-check
// Only the embedded Android runtime supplies a sink. The WebView (and the
// SSE reader in it) can be suspended long before the turn is saved.
import { createWriteStream } from 'node:fs'
import { completeReply } from '../web/shared/reply-completion.js'

// A PC tab can lose its SSE connection between sending the prompt and
// hearing "done". A new last message alone isn't proof: another tab might
// have switched branches or sent the next turn. Only the originating tab
// knows the ticket. Nothing goes into saved chats or into model requests.
export function replyReceipts() {
  const latest = new Map()
  return {
    start(chatId, ticket) {
      latest.delete(chatId)
      if (typeof ticket !== 'string' || !/^[a-f0-9]{24}$/.test(ticket)) return null
      const entry = { ticket, pending: true, node: '' }
      latest.set(chatId, entry)
      return event => {
        if (!entry.pending || latest.get(chatId) !== entry) return
        entry.pending = false
        if (!event || !completeReply(event.chat, event.nodeId, event.cut)) return void latest.delete(chatId)
        entry.node = event.nodeId
        // Keep a short window for the tab to reconnect, with no history.
        setTimeout(() => {
          if (latest.get(chatId) === entry) latest.delete(chatId)
        }, 10 * 60_000).unref()
      }
    },
    forRead(chatId, ticket) {
      const entry = latest.get(chatId)
      return entry && ticket === entry.ticket ? (entry.pending ? { running: true } : { replyReady: entry.node }) : {}
    },
  }
}

// Anonymous pipe shared with NodeRuntime in this process. No endpoint,
// saved copy, polling or second connection to the server.
export function replyPipe(fd, log) {
  if (!Number.isSafeInteger(fd) || fd < 3) return null
  const output = createWriteStream('', { fd }) // The descriptor replaces the path.
  output.on('error', () => log('Reply notification channel closed'))
  return signal => {
    if (output.writable) output.write(JSON.stringify(signal) + '\n')
  }
}

let sequence = 0
const phases = {
  reasoning: 'thinking', delta: 'writing', written: 'saving',
  retrying: 'waiting', restart: 'waiting', continuing: 'waiting', rescuing: 'waiting',
  filling: 'saving', choosing: 'saving', tool_wait: 'confirm', tool: 'waiting',
}

/** One per accepted turn. Only identifiers and a fixed phase name cross the pipe.
 * Don't forward every token, and don't count a retry as another reply. */
export function replyActivity(publish, chatId) {
  const turn = ++sequence
  let last
  function post(phase) {
    if (last === phase || last === 'done' || last === 'end') return
    last = phase
    try { publish({ chatId, turn, phase }) } catch {
      // Notification failures must never turn a committed reply into an error.
      console.warn('Could not report reply activity')
    }
  }
  post('begin')
  return {
    hear(event) {
      if (event.type === 'done') post(completeReply(event.chat, event.nodeId, event.cut) ? 'done' : 'end')
      else if (phases[event.type]) post(phases[event.type])
    },
    close() { post('end') },
  }
}
