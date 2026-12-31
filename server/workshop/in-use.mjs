// @ts-check
// 批量卸载 (工坊 → 已安装, plans/86): what uses each thing about to go, so the window can say it and leave those without a
// tick. The files say it: a chat keeps which preset, 文风 and lorebooks it began with, a card its lorebooks, a 正则集 its
// cards, the settings the defaults. Read once for all of them.
import { cardSummary } from '../cards.mjs'
import { chatSummary } from '../chats.mjs'
import { pluginRunnable } from '../../web/shared/plugin-state.js'

const NOTHING = Object.freeze({ chats: 0, cards: [], global: false, default: false })

/**
 * @param {{ store: import('../store.mjs').Store, plugins?: { list: () => Promise<any[]> } | null }} options - `store` as store.mjs makes it,
 *   `plugins` as plugins.mjs makes it, or null.
 * @returns (things: [{ type, localId }]) → [{ chats: how many chats of the player's are on it, cards: the names of the
 *   cards it is on, global: it is at work in every chat (a 全局 lorebook, a plugin that is on, the 主题 worn), default:
 *   new chats take it }], in the same order. A kind that is only copied from when it is used (界面配色, 状态栏外观, 题材包)
 *   is used by nothing, nor is an extension: it runs by device, which only its own window says.
 */
export function createInUse({ store, plugins = null }) {
  return async function inUse(things) {
    const types = new Set(things.map(one => one.type))
    const any = (...wanted) => wanted.some(type => types.has(type))
    const [heads, rows, settings, sets, styles, running] = await Promise.all([
      any('card', 'preset', 'worldbook', 'regex', 'style') ? store.chatHeads(null, chatSummary) : [],
      any('card', 'preset', 'worldbook', 'regex', 'style') ? store.listCardSummaries(cardSummary) : [],
      store.getSettings(),
      any('regex') ? store.getRegexSets() : [],
      any('style') ? store.getList('style') : { cards: {}, defaultId: '' },
      any('plugin') && plugins ? plugins.list() : [],
    ])
    // One card that cannot be read (its row says why, with no summary) is left out, and the rest are answered for.
    const cards = /** @type {{ id: string, summary: import('../../types/card.d.ts').CardSummary }[]} */ (rows.filter(row => row.summary))
    // 试聊 chats are not the player's stories.
    const chats = heads.filter(head => !head.trial).map(head => head.summary)
    const names = new Map(cards.map(({ id, summary }) => [id, summary.name]))
    const chatsWhere = test => chats.filter(test).length
    const named = ids => ids.filter(id => names.has(id)).map(id => names.get(id))
    const pickedBy = (picks, id) => named(Object.keys(picks ?? {}).filter(card => picks[card] === id))
    const kinds = {
      card: id => ({ chats: chatsWhere(chat => chat.cardId === id) }),
      preset: id => ({ chats: chatsWhere(chat => chat.presetId === id), cards: pickedBy(settings.cardPresets, id), default: settings.presetId === id }),
      style: id => ({ chats: chatsWhere(chat => chat.styleId === id), cards: pickedBy(styles.cards, id), default: styles.defaultId === id }),
      worldbook(id) {
        const on = cards.filter(({ summary }) => summary.worldbookIds?.includes(id)).map(card => card.id)
        // Begun with it, or begun before it was put on their card: a chat reads what its card has now.
        return { chats: chatsWhere(chat => chat.bookIds?.includes(id) || on.includes(chat.cardId)), cards: named(on), global: settings.globalBookIds.includes(id) }
      },
      regex(id) {
        const on = sets.find(set => set.id === id)?.cardIds ?? []
        return { chats: chatsWhere(chat => on.includes(chat.cardId)), cards: named(on) }
      },
      plugin: id => ({ global: running.some(plugin => plugin.id === id && pluginRunnable(plugin)) }),
      theme: id => ({ global: settings.appearance?.style === 'theme' && settings.appearance.theme?.id === id }),
    }
    return things.map(({ type, localId }) => ({ ...NOTHING, ...(kinds[type]?.(localId) ?? {}) }))
  }
}
