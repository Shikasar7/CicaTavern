// @ts-check
import { msg } from './i18n.mjs'

// Once a guide belongs to a local chat, the containing filename is the
// authority. Older "save a copy" versions moved the file but left the old
// chatId inside. This also binds the destination of a newly requested copy.
// A foreign backup must still pass its own ownership check before import.
export function guideFor(id, session) {
  if (!Array.isArray(session?.turns)) throw Object.assign(new Error(msg`剧情向导记录不完整，请保留原文件后检查。`), { status: 409 })
  return session.chatId === id ? session : { ...session, chatId: id }
}
