// @ts-check
// The player's presets, personas, cards and lorebooks as frames read and write them (plans/86 第 6 节): CicaTavern.presets,
// .personas, .characters, .books and the Tavern Helper functions that do the same, by the names server/library-writes.mjs
// has. What a write does is the server's. The page's part: a picture made a PNG, one write after another, the notice
// 「某插件 改了人设「阿青」 · 撤销」 (web/changes.js), and the open chat and the frames' names as they are then, before the
// frame has its answer.
import { t } from '/i18n.js'
import { LIBRARY_READS } from '/shared/th-api.js'

const refuse = (code, message) => Object.assign(new Error(message), { code })

/** A file as a data: address. */
const dataUrl = blob => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(refuse('invalid', t`这个文件读不出来`))
  reader.readAsDataURL(blob)
})

/** Any picture a script gives (a Blob, or a data: address) as a PNG's data: address: a card is kept in one. */
async function pngFrom(picture) {
  const address = picture instanceof Blob ? URL.createObjectURL(picture) : picture
  try {
    const { pngOf } = await import('/draw-choice.js')
    return await pngOf(address)
  } catch (error) {
    throw refuse('invalid', error.message)
  } finally {
    if (address !== picture) URL.revokeObjectURL(address)
  }
}

/** A call's argument as the server takes it. */
async function sent(value) {
  if (value instanceof Blob) return dataUrl(value)
  const { avatar } = value ?? {}
  return avatar instanceof Blob || (typeof avatar === 'string' && avatar.startsWith('data:')) ? { ...value, avatar: await pngFrom(avatar) } : value
}

/**
 * @param host - { api, toast, getChat() (the open one), nameOf(owner), presetName(chat), changesUi() (web/changes.js), follow(answer): the
 *   open chat, the lists and what frames know by name are as the write left them }
 * @returns (method, args, { card, chatId }) → what the call resolves to in the frame; `chatId`: the chat open as it was asked
 */
export function initLibraryApi({ api, toast, getChat, nameOf, presetName, changesUi, follow }) {
  // One after another, in the order asked: a script that does not wait for the first (loadPreset) means the second to
  // come after it, a read as well.
  let last = Promise.resolve()
  const inTurn = work => {
    const done = last.then(work)
    last = done.catch(() => {})
    return done
  }

  async function write(method, args, owner, chatId) {
    const body = { owner, chatId, what: method, args: method === 'writeExtensionField' ? args : await Promise.all(args.map(sent)) }
    const answer = await api('/api/library-writes', { method: 'POST', body })
    if (answer.change || answer.chat) await follow(answer)
    say(answer, owner, method)
    return method.includes('.') ? { ...answer.value, changeId: answer.changeId } : answer.value
  }

  /** What the player is told: a recorded change with its 撤销; one of this chat alone in a line. */
  function say({ change, chat: its, rebuilt: anew }, owner, method) {
    // Of a chat the player has left since: the change is still theirs to take back, the rest is not about what they see.
    const chat = its && its.id === getChat()?.id ? its : null
    const rebuilt = Boolean(chat) && anew
    const note = rebuilt ? t`下一轮会重写一次缓存` : ''
    if (change) return void changesUi().then(changes => changes.wrote(change, { note })).catch(() => {})
    const who = nameOf(owner)
    const text = method === 'importRawChat' ? t`「${who}」导入了一段对话，在这张卡的对话列表里`
      : !chat ? ''
        : /preset/i.test(method) ? t`「${who}」让这段对话改用预设「${presetName(chat)}」`
          : /^personas/.test(method) ? t`「${who}」让你在这段对话里改用「${chat.names.user}」` : ''
    if (text) toast(note ? t`${text}。${note}` : text, 6000)
  }

  return (method, args, { card: owner, chatId }) => inTurn(async () => {
    if (!LIBRARY_READS.includes(method)) return write(method, args, owner, chatId)
    const query = new URLSearchParams({ owner, chatId, what: method, args: JSON.stringify(args) })
    return (await api(`/api/library-reads?${query}`)).value
  })
}
