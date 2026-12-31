// @ts-check
// 批量卸载 (工坊 → 已安装 → 多选, plans/86): the picked ones in one window, each with what uses it. What a chat, a card or
// the app is on starts without a tick; the player may tick it all the same. One request takes them out, and what could
// not go is said with why.
import { t } from '/i18n.js'

/** Whether anything uses it now (POST /api/workshop/installed/check, `uses`). */
export const isUsed = ({ uses }) => uses.chats > 0 || uses.cards.length > 0 || uses.global || uses.default

/** The kinds that go to the bin (改动和回收站) whole; the rest are deleted. */
export const BINNED = ['card', 'worldbook', 'preset', 'style']

const NAMED = 3 // names said before 「等 N 张卡」
const cardWords = names => (names.length > NAMED ? t`${names.slice(0, NAMED).join(t`、`)} 等 ${names.length} 张卡` : names.join(t`、`))

/** What uses it, in a line each; [] for one nothing does. */
function usedBy({ type, uses, cardLabel }) {
  const chats = uses.chats
  if (type === 'card') return chats ? [t`有 ${chats} 段对话：先收起来，卡还原了就回来`] : []
  if (type === 'mod') return chats ? [t`装在「${cardLabel}」上，那张卡有 ${chats} 段对话`] : []
  if (type === 'plugin') return uses.global ? [t`开着，在所有对话里运行`] : []
  if (type === 'theme') return uses.global ? [t`正在用的界面，卸载后换回自带的`] : []
  const attached = type === 'worldbook' || type === 'regex'
  return [
    uses.global ? t`全局世界书，所有对话都在读` : '',
    chats && !uses.global ? t`${chats} 段对话在用` : '',
    uses.cards.length ? (attached ? t`挂在：${cardWords(uses.cards)}` : t`这些卡选了它：${cardWords(uses.cards)}`) : '',
    uses.default ? (type === 'style' ? t`是默认文风：先把另一个设为默认，才能卸载` : t`新对话默认用它`) : '',
  ].filter(Boolean)
}

/** What else is worth knowing before it goes. */
function besides({ type, adopted, missing, modified, mods }) {
  if (adopted) return [t`和你原来就有的一项相同，只去掉工坊的记录，不删它`]
  if (missing) return [t`本机已经删掉，只清掉记录`]
  return [
    modified && !BINNED.includes(type) ? t`在本机改过，改动一起没了` : '',
    mods.length ? t`装在它上面的 mod 一起去掉：${mods.join(t`、`)}` : '',
    type === 'plugin' ? t`它存的数据一起删掉` : '',
    type === 'extension' ? t`下次启动应用之前，还能在 设置 → 更多 → 扩展 里撤销` : '',
  ].filter(Boolean)
}

/**
 * @param deps - { api, el, guard, typeName(type), done({ removed, failed }, items): after some went (the lists are read
 *   again there), showRow(id): its row in 已安装 }
 * @returns open(ids): the window, for these installed items. → once it is closed, whether anything was uninstalled.
 */
export function initUninstall({ api, el, guard, typeName, done, showRow }) {
  return async function open(ids) {
    const { items } = await api('/api/workshop/installed/check', { method: 'POST', body: { ids } })
    if (!items.length) return false
    const picked = new Set(items.filter(item => !isUsed(item)).map(item => item.id))
    let went = false
    const box = el('dialog', { class: 'dialog ws-choice ws-uninstall', 'aria-labelledby': 'ws-uninstall-title' })
    const go = el('button', { type: 'button', class: 'btn danger' })
    const cancel = el('button', { type: 'button', class: 'btn', text: t`取消`, autofocus: true, onclick: () => box.close() })
    const count = () => {
      go.textContent = picked.size ? t`卸载 ${picked.size} 项` : t`没有勾选`
      go.disabled = !picked.size
    }
    const row = item => el('li', {}, [el('label', { class: 'ws-uninstall-row' }, [
      el('input', { type: 'checkbox', checked: picked.has(item.id), onchange: event => {
        if (event.target.checked) picked.add(item.id)
        else picked.delete(item.id)
        count()
      } }),
      el('span', {}, [
        el('span', { class: 'ws-uninstall-name' }, [el('strong', { text: item.name }), el('span', { class: 'muted small', text: typeName(item.type) })]),
        ...usedBy(item).map(text => el('span', { class: 'ws-uninstall-note warn', text })),
        ...besides(item).map(text => el('span', { class: 'ws-uninstall-note', text })),
      ]),
    ])])
    const list = wanted => el('ul', { class: 'ws-uninstall-list' }, wanted.map(row))
    const free = items.filter(item => !isUsed(item))
    const used = items.filter(isUsed)
    const draw = (...parts) => box.replaceChildren(...parts.filter(Boolean))

    go.addEventListener('click', guard(async () => {
      const ticks = [...box.querySelectorAll('input')]
      for (const one of [go, cancel, ...ticks]) one.disabled = true
      go.textContent = t`正在卸载…`
      let result
      try {
        result = await api('/api/workshop/installed/remove', { method: 'POST', body: { ids: [...picked] } })
      } catch (error) {
        for (const one of [cancel, ...ticks]) one.disabled = false
        count()
        throw error
      }
      went = result.removed.length > 0
      if (went) await done(result, items)
      if (!result.failed.length) return box.close()
      // Some stayed: which and why, each a way to its row.
      draw(
        el('h2', { id: 'ws-uninstall-title', text: t`${result.failed.length} 项没有卸载` }),
        result.removed.length ? el('p', { class: 'muted small', text: t`另外 ${result.removed.length} 项已经卸载。` }) : null,
        el('ul', { class: 'ws-updated-list' }, result.failed.map(one => el('li', {}, [el('button', {
          type: 'button', class: 'ws-updated-row bad', title: t`到它那一行`,
          onclick: () => {
            box.close()
            showRow(one.id)
          },
        }, [el('strong', { text: one.name }), el('span', { text: one.needsChoice ? t`它的卡在本机改过，到它那一行单独卸载` : one.error })])]))),
        el('div', { class: 'row ws-actions' }, [el('button', { type: 'button', class: 'btn primary', text: t`知道了`, onclick: () => box.close() })]),
      )
    }))
    count()
    draw(
      el('h2', { id: 'ws-uninstall-title', text: t`卸载选中的 ${items.length} 项` }),
      el('p', { class: 'hint', text: used.length ? t`卡、世界书、预设和文风会放进回收站，30 天内能还原；别的直接删掉。正在用的没有替你勾上，要一起卸载就自己勾。` : t`卡、世界书、预设和文风会放进回收站，30 天内能还原；别的直接删掉。` }),
      el('div', { class: 'ws-uninstall-scroll' }, [
        free.length ? list(free) : null,
        used.length ? el('h3', { text: t`正在用（${used.length}）` }) : null,
        used.length ? list(used) : null,
      ].filter(Boolean)),
      el('div', { class: 'row ws-actions' }, [cancel, go]),
    )
    document.body.append(box)
    box.showModal()
    return new Promise(resolve => box.addEventListener('close', () => {
      box.remove()
      resolve(went)
    }))
  }
}
