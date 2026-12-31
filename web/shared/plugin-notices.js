// @ts-check
// 通知 (plans/56 第三节): what the server says once something a plugin with `system` reads has been saved, and what the
// visual novel says when its state moved: a short line, no content: { chatId, nodeId, revision, eventId, kind }. The
// page passes it on only to the frames that should hear it (this chat, its branch, the plugin on, with `system`); they
// read what changed themselves (CicaTavern.context / memory / vn). Not kept: one sent while the page was closed, asleep
// or elsewhere is not sent again (a plugin reads again when it is back).

/** Each kind, and who hears it: CicaTavern.context.onCompaction, memory.onChange, vn.onChange ('reload': all three). */
export const NOTICE_KINDS = Object.freeze({
  compaction: ['context'],
  compactionStarted: ['context'],
  compactionFailed: ['context'],
  compactionEdited: ['context'],
  compactionDropped: ['context'],
  memory: ['memory'],
  reload: ['context', 'memory', 'vn'],
  vn: ['vn'],
  // The app's own reading aloud starting and ending (CicaTavern.voice.onSpeak).
  speakStart: ['voice'],
  speakEnd: ['voice'],
})

const text = (value, max) => (typeof value === 'string' && value.length <= max ? value : '')

/** A notice as it may be passed on (only these five, short), or null for one that is none. */
export function cleanNotice(value) {
  if (!value || typeof value !== 'object') return null
  const kind = text(value.kind, 40)
  const chatId = text(value.chatId, 64)
  const eventId = text(value.eventId, 80)
  if (!Object.hasOwn(NOTICE_KINDS, kind) || !chatId || !eventId) return null
  return { chatId, nodeId: text(value.nodeId, 64) || null, revision: text(value.revision, 40) || null, eventId, kind }
}

/**
 * Whether a frame of `plugin` hears `notice` on a page showing `chat` ({ id, path }): the plugin on (`runnable`) with
 * `system`, this chat, and, but for 'reload', a floor of the branch it shows.
 */
export function hearsNotice(notice, { plugin, runnable, chat }) {
  const clean = cleanNotice(notice)
  if (!clean || !plugin || !runnable || !Array.isArray(plugin.uses) || !plugin.uses.includes('system')) return false
  if (!chat || clean.chatId !== chat.id) return false
  if (clean.kind === 'reload' || !clean.nodeId) return true
  return Array.isArray(chat.path) && chat.path.some(node => node && node.id === clean.nodeId)
}
