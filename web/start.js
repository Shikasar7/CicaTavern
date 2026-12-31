// @ts-check
// 三步开始: what the empty page says until a first story is under way: a model, a card, a chat. Each step is ticked by
// what there is, not by what was clicked; with all three there it goes for good (web/app.js shows its own words then).
import { t } from '/i18n.js'

/**
 * @param has - { model, card, chat }: which steps are done.
 * @param go - { model, workshop, importCard, chat, guide(chapter) }.
 * @returns the page, or null once all are done.
 */
export function startSteps(el, has, go) {
  if (has.model && has.card && has.chat) return null
  const step = (number, done, title, actions, note, help) => el('li', { class: done ? 'done' : '' }, [
    el('span', { class: 'start-mark', text: done ? '✓' : String(number), 'aria-label': done ? t`做好了` : null }),
    el('div', { class: 'start-words' }, [el('b', { text: title }), done ? null : el('p', {}, [note, ' ', help])]),
    done ? null : el('div', { class: 'start-do' }, actions),
  ])
  const button = (text, run, options = {}) => el('button', { type: 'button', class: 'btn', text, onclick: run, ...options })
  const guide = (text, chapter) => el('button', { type: 'button', class: 'manual-link', text, onclick: () => go.guide(chapter) })
  // The step to take now stands out.
  const now = !has.model ? 'model' : !has.card ? 'card' : 'chat'
  const main = name => (now === name ? { class: 'btn primary' } : {})
  return el('div', { class: 'start' }, [
    el('h2', { text: t`三步开始` }),
    el('ol', {}, [
      step(1, has.model, t`接上模型`, [button(t`添加供应商`, go.model, main('model'))], t`用你自己的 API Key。`, guide(t`不知道选哪家？`, 'model')),
      step(2, has.card, t`找一张角色卡`, [button(t`去创意工坊`, go.workshop, main('card')), button(t`导入`, go.importCard)], t`SillyTavern 的卡也能直接用。`, guide(t`从 SillyTavern 搬过来`, 'from-sillytavern')),
      step(3, has.chat, t`开始第一段故事`, [button(t`新对话`, go.chat, { ...main('chat'), disabled: !has.card })], t`选好开场白就能玩。`, guide(t`怎么玩？`, 'first-story')),
    ]),
  ])
}
