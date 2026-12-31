// @ts-check
// A provider that keeps a conversation of its own (`storyOnly`: one this install adds, addApi) writes a chat's turns and
// nothing else, and is told only what is new. What it gave a reply for a place in that conversation is kept with the
// reply (node.api.session: { id, at, base, held }), beside a print of the chat up to there: the next turn goes on from
// that place only while the chat still reads as it did.
import { createHash } from 'node:crypto'
import { isProviderRef } from './providers.mjs'

export const isStoryOnly = target => target?.provider?.storyOnly === true

/** Whether `ref` is a provider's model that any work may go to: the provider is there, and is not one for stories alone. */
export const forAnyWork = (ref, providers) => isProviderRef(ref) && providers.some(p => p.id === ref.slice(0, ref.indexOf('/')) && !p.storyOnly)

/** Whether `ref` is a model of a provider for stories alone. */
export const forStoriesOnly = (ref, providers) => isProviderRef(ref) && providers.some(p => p.id === ref.slice(0, ref.indexOf('/')) && p.storyOnly === true)

/** The default model for work that is not a story: the player's, or the 辅助模型 where theirs writes stories alone; '' for none. */
export async function workModel(store) {
  const [settings, providers] = await Promise.all([store.getSettings(), store.getProviders()])
  if (!forStoriesOnly(settings.model, providers)) return settings.model || ''
  return forAnyWork(settings.media?.helperModel, providers) ? settings.media.helperModel : ''
}

/**
 * The chat as its messages were written, from the start or the latest archive before the last of `path`: another print
 * once one of them is changed, hidden, deleted or archived. What is only worked out again at every turn (the card's
 * prompt-side regex, a turn's lore taken out of the older messages) is not in it.
 */
export function storyPrint(chat, path) {
  const start = Math.max(0, path.slice(0, -1).findLastIndex(node => node.compaction))
  const rows = path.slice(start).map((node, index) => (index === 0 && start > 0
    ? [node.id, node.compaction.summary]
    : [node.id, (node.role === 'user' ? node.prompt : null) ?? node.text ?? '', node.hidden ? 1 : 0, node.deleted ? 1 : 0]))
  return createHash('sha256').update(JSON.stringify([chat.presetLead ?? [], rows])).digest('hex').slice(0, 32)
}

/** Where the turn after the last of `path` can go on, or null: no place kept, an archive made there, the chat changed. */
export function sessionAt(chat, path) {
  const node = path.at(-1)
  const kept = node?.api?.session
  if (!kept?.id || node.compaction || kept.print !== storyPrint(chat, path)) return null
  const { print: _print, ...session } = kept
  return session
}

/** `node` just saved as the last of `path`: its place, with the print; none when what is kept is not what was written there. */
export function keepSession(chat, path, same) {
  const node = path.at(-1)
  if (!node.api?.session) return
  const { session, ...api } = node.api
  node.api = same ? { ...api, session: { ...session, print: storyPrint(chat, path) } } : api
}
