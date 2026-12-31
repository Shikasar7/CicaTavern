// @ts-check
// 换画风… (plans/37): which of the card's styles the whole card shows, and anyone shown in one of their own, from the
// newest message on (server/art-styles.mjs changeArtStyle keeps it on that message, so a branch or a step back has its
// own). Only what is shown changes: nothing of it goes to the model. Loaded when first opened (app.js).
import { t } from '/i18n.js'

/**
 * @param deps - { api, el, toast, guard, images ([{ name, file }]: the card's 界面图, for the styles' 例图), saved(chatId) }
 */
export async function openArtStyle(deps, chat) {
  const { api, el, toast, guard } = deps
  const view = await api(`/api/chats/${chat.id}/art-style`)
  if ((view.styles?.length ?? 0) < 2) return toast(t`这张卡只有一种画风`)
  const nameOf = id => view.styles.find(style => style.id === id)?.name ?? id
  const sampleUrl = name => {
    const found = (deps.images ?? []).find(item => item.name === name)
    return found ? `/api/images/${encodeURIComponent(chat.cardId)}/${encodeURIComponent(found.file)}` : ''
  }
  let whole = view.base
  const people = new Map()

  // The whole card: a card per style, with its 例图.
  const choices = el('div', { class: 'art-style-choices', role: 'radiogroup', 'aria-label': t`整张卡的画风` })
  const drawChoices = () => choices.replaceChildren(...view.styles.map(style => {
    const samples = style.samples.map(sampleUrl).filter(Boolean).slice(0, 4)
    const button = el('button', { type: 'button', class: `art-style-choice${style.id === whole ? ' on' : ''}`, role: 'radio', 'aria-checked': String(style.id === whole) }, [
      samples.length ? el('span', { class: 'art-style-samples' }, samples.map(src => el('img', { src, alt: '', loading: 'lazy' }))) : null,
      el('b', { text: style.name }),
      style.note ? el('span', { class: 'hint', text: style.note }) : null,
    ].filter(Boolean))
    button.addEventListener('click', () => {
      whole = style.id
      drawChoices()
      drawPeople()
    })
    return button
  }))

  // Each one with a 立绘: following the whole card, or a style of their own.
  const rows = el('div', { class: 'wear-rows' })
  const drawPeople = () => rows.replaceChildren(...view.people.map(person => {
    const now = people.has(person.id) ? people.get(person.id) : person.own ? person.style : ''
    const select = el('select', { 'aria-label': t`${person.name} 的画风` }, [
      el('option', { value: '', text: t`跟着整张卡（${nameOf(whole)}）`, selected: now === '' }),
      ...view.styles.map(style => el('option', { value: style.id, text: style.name, selected: now === style.id })),
    ])
    select.addEventListener('change', () => {
      const before = person.own ? person.style : ''
      if (select.value === before) people.delete(person.id)
      else people.set(person.id, select.value)
    })
    return el('div', { class: 'wear-row' }, [el('b', { text: person.player ? t`${person.name}（你）` : person.name }), select])
  }))
  drawChoices()
  drawPeople()

  const dialog = el('dialog', { class: 'dialog wear art-style', 'aria-label': t`换画风` }, [
    el('form', { method: 'dialog' }, [
      el('h3', { text: t`换画风` }),
      el('p', { class: 'hint', text: t`整张卡用哪种画风：立绘和 CG 都跟着换；某种画风没有的图，用默认那种的。` }),
      choices,
      view.people.length ? el('details', { class: 'art-style-people', open: view.people.some(person => person.own) }, [
        el('summary', { text: t`单独给某个人换` }),
        rows,
      ]) : null,
      el('p', { class: 'hint', text: view.var
        ? t`从最新这一条起生效。卡的变量「${view.var}」改了画风时，整张卡会跟着变量换；单独换的人不变。只改显示，不影响剧情。`
        : t`从最新这一条起生效。只改显示，不影响剧情。` }),
      el('div', { class: 'row end' }, [
        el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: () => shut() }),
        el('button', { type: 'button', class: 'btn primary', text: t`换上`, onclick: guard(async () => {
          const body = { ...(whole !== view.base ? { whole } : {}), ...(people.size ? { people: Object.fromEntries(people) } : {}) }
          if (!Object.keys(body).length) return shut()
          await api(`/api/chats/${chat.id}/art-style`, { method: 'PUT', body })
          shut()
          await deps.saved?.(chat.id)
          toast(t`换好了`)
        }) }),
      ]),
    ]),
  ])
  const shut = () => {
    dialog.close()
    dialog.remove()
  }
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  dialog.showModal()
}
