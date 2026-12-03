// 设置 → 更多 → 使用空间 (server/storage.mjs): how much room the data folder takes, by card (its own pictures and
// music) and by chat (the chat and its 配图), biggest first, then what belongs to no card. Only shows: deleting goes
// where each thing is (the chat list, 图库). web/app.js loads this file when the window is first opened.
import { t } from '/i18n.js'

let dialog = null

/** 1.8 GB, 340 KB, 0: a size as a person reads it. */
export function sizeText(bytes) {
  if (!bytes) return '0'
  if (bytes >= 1024 ** 3) return t`${(bytes / 1024 ** 3).toFixed(1)} GB`
  if (bytes >= 1024 * 1024) return t`${(bytes / 1024 / 1024).toFixed(bytes >= 100 * 1024 * 1024 ? 0 : 1)} MB`
  return t`${Math.max(1, Math.round(bytes / 1024))} KB`
}

const PART_NAMES = () => ({
  scenes: t`背景`, sprites: t`立绘和表情`, cgs: t`卡的 CG`, foes: t`敌人图鉴`, skills: t`技能特写`, look: t`定制外观`, images: t`界面图`,
  music: t`配乐`, saves: t`存档`, history: t`抽图历史（重画前的旧图）`, novel: t`读小说`,
})
const OTHER_NAMES = () => ({
  presets: t`预设和酒馆助手脚本`, books: t`世界书`, logs: t`日志和用量记录`, forge: t`创作中的卡和剧情草稿`, prompts: t`提示词库`,
  workspace: t`工作文件夹`, settings: t`设置和供应商`, backups: t`导入备份时的临时文件`, update: t`更新包`, voice: t`朗读缓存`,
  orphanMedia: t`已删除的对话留下的配图`, drawing: t`画图的临时文件`, other: t`其他`,
})

/**
 * @param deps - { api, el, guard, openChat(cardId, chatId): shows that chat (the window closes first) }
 */
export async function openStorage({ api, el, guard, openChat }) {
  dialog = dialog ?? document.body.appendChild(el('dialog', { class: 'dialog wide storage', 'aria-label': t`使用空间` }))
  const body = el('div', { class: 'storage-body' }, [el('p', { class: 'muted', text: t`正在统计…` })])
  dialog.replaceChildren(el('form', { method: 'dialog' }, [
    el('div', { class: 'library-head' }, [
      el('h2', { text: t`使用空间` }),
      el('p', { class: 'muted small', text: t`数据文件夹里每张卡、每段对话各占多少地方，大的在前。要腾地方：对话在对话列表里删，图片在「图库」里删，重画前的旧图在画图处「旧图」一栏里点 × 删。` }),
    ]),
    body,
    el('div', { class: 'row end' }, [el('button', { class: 'btn', value: 'cancel', text: t`关闭` })]),
  ]))
  if (!dialog.open) dialog.showModal()

  const { root, total, cards, others } = await api('/api/storage')
  const biggest = Math.max(1, ...cards.map(card => card.bytes), ...others.map(item => item.bytes))
  const parts = PART_NAMES()
  const otherNames = OTHER_NAMES()
  /** A row: name, a bar as long as its share of the biggest, its size. */
  const bar = (bytes, of = biggest) => el('span', { class: 'storage-bar', 'aria-hidden': 'true' }, [el('i', { style: `width: ${Math.max(1, Math.round((bytes / of) * 100))}%` })])
  const line = (name, bytes, of, extra = []) => el('div', { class: 'storage-line' }, [el('span', { class: 'storage-name', text: name }), bar(bytes, of), el('span', { class: 'storage-size', text: sizeText(bytes) }), ...extra])

  const cardName = card => (card.direct ? t`直连对话` : card.gone ? t`（已删除的卡）` : card.name || card.id)
  const cardRows = cards.map(card => {
    const chatBytes = card.chats.reduce((sum, chat) => sum + chat.bytes, 0)
    const own = [[t`卡本身（设定、头像、世界书）`, card.own], ...Object.entries(card.parts).map(([part, bytes]) => [parts[part] ?? part, bytes])]
      .filter(([, bytes]) => bytes)
      .sort((a, b) => b[1] - a[1])
    const chats = card.chats.map(chat => {
      const open = card.gone ? null : el('button', { type: 'button', class: 'btn ghost small', text: t`打开`, 'aria-label': t`打开「${chat.title || t`未命名对话`}」`, onclick: guard(async () => {
        dialog.close()
        await openChat(card.id, chat.id)
      }) })
      const detail = chat.media ? t`对话 ${sizeText(chat.file)} · 配图和语音 ${sizeText(chat.media)}` : ''
      return el('div', { class: 'storage-chat' }, [
        line(chat.title || t`未命名对话`, chat.bytes, card.bytes, [open]),
        el('span', { class: 'muted small storage-note', text: [chat.trial ? t`试玩` : '', chat.turns ? t`${chat.turns} 轮` : '', detail].filter(Boolean).join(' · ') }),
      ])
    })
    return el('details', { class: 'storage-card' }, [
      el('summary', {}, [line(cardName(card), card.bytes), el('span', { class: 'muted small storage-note', text: card.chats.length ? t`${card.chats.length} 段对话，共 ${sizeText(chatBytes)}` : t`没有对话` })]),
      el('div', { class: 'storage-inner' }, [
        own.length ? el('div', { class: 'storage-group' }, [el('h4', { text: t`卡的文件` }), ...own.map(([name, bytes]) => line(name, bytes, card.bytes))]) : null,
        chats.length ? el('div', { class: 'storage-group' }, [el('h4', { text: t`对话（大的在前）` }), ...chats]) : null,
      ]),
    ])
  })

  body.replaceChildren(...[
    el('p', { class: 'storage-total' }, [el('b', { text: t`一共 ${sizeText(total)}` }), el('span', { class: 'muted small', text: root })]),
    el('h3', { text: t`角色卡和对话` }),
    ...(cardRows.length ? cardRows : [el('p', { class: 'muted', text: t`还没有角色卡` })]),
    others.length ? el('h3', { text: t`不属于哪张卡的` }) : null,
    ...others.map(item => line(otherNames[item.part] ?? item.part, item.bytes)),
  ].filter(Boolean))
}
