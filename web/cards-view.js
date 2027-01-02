// @ts-check
// DOM adapter only: a row dispatches an action, it never selects a chat itself.
import { t } from '/i18n.js'
import { inputQuery } from '/finger.js'
import { DIRECT_CARD } from '/shared/basic.js'

/** --card-row (style.css): how high a row is inside its padding, from the first one, which the list opens on. */
function measureRow(list) {
  const row = list.querySelector('li[data-id]')
  if (!row?.offsetHeight) return
  const { paddingTop, paddingBottom } = getComputedStyle(row)
  list.style.setProperty('--card-row', `${row.offsetHeight - parseFloat(paddingTop) - parseFloat(paddingBottom)}px`)
}

export function renderCardList(list, { rows, count }, {
  activeId, workshopCards, workshopSame, empty, cardQuery, searching, favoritesOnly,
  el, avatarFor, cardSortLabel, selectCard, openCardMenu, openGroupMenu, toggleGroup,
}) {
  // section: the part of the list the card sits in (置顶, ungrouped, a group, the archive), which dragging stays inside.
  // The browser's own drag (拖拽排序 with a mouse, out to a folder) only where a mouse is the pointer: on a phone a long
  // press would start it too, in place of the card following the finger.
  const mouseDrag = () => inputQuery('(pointer: fine)').matches

  function cardItem(card, section, nested = false) {
    // A pinned card out of its group says which one it belongs to.
    const where = section === 'pinned' && card.group ? `${card.group} · ` : ''
    return el('li', { class: [card.id === activeId ? 'active' : '', nested ? 'nested' : '', card.archived ? 'archived' : ''].filter(Boolean).join(' '), 'data-id': card.id, 'data-section': section, draggable: mouseDrag() ? 'true' : null, onclick: () => selectCard(card.id, { byHand: true }) }, [
      avatarFor(card),
      el('div', { class: 'item-main' }, [
        el('div', { class: 'item-title' }, [
          el('span', { class: 'item-name', text: card.name }),
          card.pinned && !card.archived ? el('span', { class: 'card-mark pin', title: t`已置顶`, 'aria-label': t`已置顶`, html: PIN_ICON }) : null,
          card.favorite ? el('span', { class: 'card-mark star', title: t`已收藏`, 'aria-label': t`已收藏`, text: '★' }) : null,
          workshopMark(card),
        ]),
        el('div', { class: 'item-sub', text: cardSortLabel(card.id) + where + t`${card.greetings} 个开场 · ${card.bookEntries} 条内嵌世界书${card.worldbookIds.length ? t` · 挂载 ${card.worldbookIds.length} 本` : ''}` }),
      ]),
      el('button', { type: 'button', class: 'item-del item-edit item-more', title: t`置顶、收藏、修改、导出、分组、归档、删除`, 'aria-label': t`「${card.name}」：置顶、收藏、修改、导出、分组、归档、删除`, text: '⋯', onclick: event => { event.stopPropagation(); openCardMenu(card, event.currentTarget) } }),
    ])
  }

  /** 工坊: a dot on a card with a newer version there, a red one on a card taken down (red and ! when malicious). */
  function workshopMark(card) {
    const from = workshopCards.get(card.id)
    const same = workshopSame.get(card.id)
    if (same) return el('span', { class: 'card-mark ws-same', title: t`和工坊里审核过的 ${same.version} 版相同`, 'aria-label': t`和工坊里审核过的 ${same.version} 版相同`, text: '✓' })
    if (!from) return null
    if (from.revoked) {
      const said = from.revoked === 'malicious' ? t`已从工坊下架：恶意内容` : t`已从工坊下架`
      return el('span', { class: `card-mark ws-mark bad${from.revoked === 'malicious' ? ' malicious' : ''}`, title: said, 'aria-label': said, text: from.revoked === 'malicious' ? '!' : '' })
    }
    if (from.status === 'update') return el('span', { class: 'card-mark ws-mark', title: t`工坊里有新版本`, 'aria-label': t`工坊里有新版本` })
    return null
  }

  const PIN_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.2 2.2 13.8 5.8 11.6 7.1 9.5 11.4 4.6 6.5 8.9 4.4Z" /><path d="M7 9 3 13" /></svg>'

  // cards: the ones listed under it; menuCards: all of the group's (pinned ones too), for its ⋯.
  function groupHead(name, cards, folded, { archive = false, menuCards = cards, draggable = false } = {}) {
    const holdsCurrent = folded && cards.some(card => card.id === activeId)
    return el('li', { class: `group-head${archive ? ' archive' : ''}`, 'data-group': archive ? null : name, draggable: draggable && mouseDrag() ? 'true' : null, role: 'button', tabindex: '0', 'aria-expanded': String(!folded), title: folded ? t`展开` : t`收起`, onclick: () => toggleGroup(name, archive), onkeydown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleGroup(name, archive) } } }, [
      el('span', { class: 'group-chevron', 'aria-hidden': 'true', text: '▸' }),
      el('span', { class: 'group-name', text: name }),
      holdsCurrent ? el('span', { class: 'group-current', title: t`正在用的角色卡在这一组里` }) : null,
      el('span', { class: 'group-count', text: String(cards.length) }),
      archive ? null : el('button', { type: 'button', class: 'item-del item-edit item-more', title: t`重命名、解散或整组归档`, 'aria-label': t`分组「${name}」：重命名、解散或整组归档`, text: '⋯', onclick: event => { event.stopPropagation(); openGroupMenu(name, menuCards, event.currentTarget) } }),
    ])
  }

  function directItem() {
    return el('li', { class: `direct-item${activeId === DIRECT_CARD ? ' active' : ''}`, onclick: () => selectCard(DIRECT_CARD, { byHand: true }) }, [
      avatarFor({ id: DIRECT_CARD, name: t`直连对话`, hasAvatar: false }),
      el('div', { class: 'item-main' }, [
        el('div', { class: 'item-title' }, el('span', { class: 'item-name', text: t`直连对话` })),
        el('div', { class: 'item-sub', text: t`不用角色卡，直接和模型聊` }),
      ]),
    ])
  }

  const focused = list.contains(document.activeElement) ? document.activeElement : null
  const row = focused?.closest('li')
  const scroll = list.scrollTop
  const items = rows.map(item => {
    if (item.kind === 'direct') return directItem()
    if (item.kind === 'group') return groupHead(item.archive ? t`已归档` : item.name, item.cards, item.folded, item)
    return cardItem(item.card, item.section, item.nested)
  })
  // Rows out of view are not laid out: their height is told from one that was, or the list would jump under the reader.
  const drawn = Boolean(list.querySelector('li[data-id]'))
  if (drawn) measureRow(list)
  list.replaceChildren(...items)
  if (!drawn) requestAnimationFrame(() => setTimeout(() => measureRow(list)))
  if (row) {
    const replacement = items.find(item => row.dataset.id ? item.dataset.id === row.dataset.id
      : row.dataset.group ? item.dataset.group === row.dataset.group : item.classList.contains('archive'))
    const target = focused === row ? replacement : replacement?.querySelector('.item-more')
    target?.focus({ preventScroll: true })
  }
  if (list.scrollTop !== scroll) list.scrollTop = scroll
  if (empty) list.append(el('li', { class: 'muted small', text: t`还没有角色卡` }))
  else if (!count && searching) list.append(el('li', { class: 'muted small', text: favoritesOnly ? t`收藏里没有找到「${cardQuery.trim()}」` : t`没有找到「${cardQuery.trim()}」` }))
  else if (!count) list.append(el('li', { class: 'muted small', text: t`还没有收藏的角色卡：在卡片的 ⋯ 里点「收藏」` }))
}
