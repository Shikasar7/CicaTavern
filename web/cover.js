// @ts-check
// 开场页: what a card shows above its opening before the story starts (web/shared/cover.js says what it holds). The
// name comes in letter by letter, the lines one after another, and each of the card's openings is a door to pick
// before the first reply is asked for. Pictures and colors are found by the page (web/card-art.js, the bar's three colors).
import { t } from '/i18n.js'
import { paletteColors } from '/shared/status.js'
import { openingStart } from '/shared/cover.js'
import { effectLayer, paint, wear } from '/status.js'

const LETTERS_MAX = 18

/**
 * @param options - { name, by (who made the card), cover (cleaned), palette (the bar's three colors, or null), skin
 *   (the bar's 定制外观, { css }: its rules for the cover dress it too), art
 *   ({ backdrop, soft, portrait, zoom } or null), openings (the card's opening texts), picked (which the chat started
 *   with, -1 unknown), canPick, onPick(index) → a promise, always (a door even for a card's only opening: where the
 *   cover stands in the opening's place, in SillyTavern, it is the way in), foldable (a button folds it to one line:
 *   the name and the line under it), onFold(folded): the button was used, look: the season's colours a 画屏式 page
 *   wears (spring-day…), keepers ([{ id, name, portrait, face }]: whom the player may be at a venue, shared/sim/crew.js), keeper
 *   (the id picked; `moving`: their face that moves, shown before the 立绘), onKeeper(id), doorPicture(title) → the address of an opening's picture or '' (画屏式), small(img) → it, shown well at a small size,
 *   values (开局选择: what the chat's variables say for each of cover.choices, '' for none yet), onChoose(index, option),
 *   choicePictures ([[{ src, moving } or null for each option] for each choice]: a choice with any is a row of faces, as 掌柜 is) }
 * @returns {{ node: HTMLElement, mark(index: number): void, markKeeper(id: string): void, markChoices(values: string[]): void, fold(folded: boolean): void }}
 *   mark(index): show which opening is the chat's; fold(folded): fold it or open it
 */
export function coverPage(el, { name, by = '', cover, palette = null, skin = null, art = null, openings = [], picked = -1, canPick = true, onPick, always = false, foldable = false, onFold = null, look = '', doorPicture = null, keepers = [], keeper = '', onKeeper = null, small = image => image, values = [], onChoose = null, choicePictures = [] }) {
  const gallery = cover.layout === 'gallery'
  const letters = [...String(name ?? '')]
  const title = el('h2', { class: 'cover-title', 'aria-label': name }, letters.length <= LETTERS_MAX
    ? letters.map((letter, i) => el('span', { style: `--i:${i}`, 'aria-hidden': 'true', text: letter === ' ' ? ' ' : letter }))
    : [el('span', { style: '--i:0', text: name })])
  const doors = openings.length > (always ? 0 : 1)
    ? openings.map((text, index) => {
        const named = cover.openings?.[index]
        const picture = gallery && named?.title ? doorPicture?.(named.title) : ''
        const door = el('button', { type: 'button', class: 'cover-door', disabled: !canPick, title: canPick ? t`从这个开场开始` : t`故事已经开始，开场不能再换`, onclick: async () => {
          if (door.classList.contains('picked') || box.classList.contains('switching')) return
          box.classList.add('switching')
          door.classList.add('opening')
          try {
            await onPick(index)
          } finally {
            box.classList.remove('switching')
            door.classList.remove('opening')
          }
        } }, [
          picture ? el('img', { class: 'cover-door-picture', src: picture, alt: '', draggable: 'false' }) : null,
          el('span', { class: 'cover-door-no', text: String(index + 1).padStart(2, '0') }),
          el('span', { class: 'cover-door-title', text: named?.title || t`开场 ${index + 1}` }),
          el('span', { class: 'cover-door-brief', text: named?.brief || openingStart(text) }),
          gallery && canPick ? el('span', { class: 'cover-door-go', 'aria-hidden': 'true', text: t`从这里开始` }) : null,
        ].filter(Boolean))
        return door
      })
    : []
  const mark = index => doors.forEach((door, i) => {
    door.classList.toggle('picked', i === index)
    door.setAttribute('aria-pressed', String(i === index))
  })
  mark(picked)
  // A face to pick by: one that moves as it is (made small, it would stand still), else the 立绘 or the still face.
  const faceCard = (src, moving, still, name) => [
    moving ? el('img', { class: 'face', src: moving, alt: '', draggable: 'false' }) : src ? small(el('img', { class: still ? 'face' : '', src, alt: '', draggable: 'false' })) : el('i', { 'aria-hidden': 'true', text: name.slice(0, 1) }),
    el('span', { text: name }),
  ]
  const selves = keepers.length > 1 ? keepers.map(one => el('button', { type: 'button', class: 'cover-self', disabled: !canPick, 'data-id': one.id, onclick: () => onKeeper?.(one.id) }, faceCard(one.portrait || one.face, one.moving, !one.portrait, one.name))) : []
  const markKeeper = id => selves.forEach(one => one.setAttribute('aria-pressed', String(one.dataset.id === id)))
  markKeeper(keeper)
  // 开局选择: a row for each, its options side by side; the card's own (the first) stands picked till another is.
  // One with faces (江离 drawn both ways) is a row of them, as 掌柜 is; one without, its options side by side.
  const choices = (cover.choices ?? []).map((choice, index) => {
    const faces = choicePictures[index] ?? []
    if (faces.some(face => face?.src || face?.moving)) {
      return el('div', { class: 'cover-selves cover-choice-faces', role: 'group', 'aria-label': choice.label }, [
        el('b', { text: choice.label }),
        ...choice.options.map((option, i) => el('button', { type: 'button', class: 'cover-self', disabled: !canPick, 'data-option': option, onclick: () => onChoose?.(index, option) }, faceCard(faces[i]?.src ?? '', faces[i]?.moving ?? '', true, option))),
      ])
    }
    return el('div', { class: 'cover-choice', role: 'group', 'aria-label': choice.label }, [
      el('b', { text: choice.label }),
      el('span', { class: 'cover-choice-options' }, choice.options.map(option => el('button', { type: 'button', disabled: !canPick, 'data-option': option, text: option, onclick: () => onChoose?.(index, option) }))),
    ])
  })
  const markChoices = picked => choices.forEach((row, index) => {
    const choice = cover.choices[index]
    const value = choice.options.includes(picked?.[index]) ? picked[index] : choice.options[0]
    for (const button of row.querySelectorAll('button')) button.setAttribute('aria-pressed', String(button.dataset.option === value))
  })
  markChoices(values)
  // With no picture, the name's first letter stands large and faint where one would be.
  const box = el('section', { class: `cover${art?.backdrop ? '' : ' plain'}${art?.portrait ? ' has-figure' : ''}${cover.layout ? ` cover-${cover.layout}` : ''}${gallery ? ' sim-look' : ''}`, ...(gallery && look ? { 'data-look': look } : {}), 'aria-label': t`开场页`, 'data-initial': art?.backdrop ? undefined : letters[0] ?? '' }, [
    art?.backdrop ? el('div', { class: `cover-back${art.soft ? ' soft' : ''}` }, el('img', { src: art.backdrop, alt: '', draggable: 'false' })) : null,
    el('div', { class: 'cover-veil' }),
    cover.effect ? effectLayer(el, cover.effect, 1.6) : null,
    el('div', { class: 'cover-main' }, [
      by ? el('p', { class: 'cover-kicker', text: by }) : null,
      title,
      el('i', { class: 'cover-rule', 'aria-hidden': 'true' }),
      cover.tagline ? el('p', { class: 'cover-tagline', text: cover.tagline }) : null,
      cover.lines.length ? el('ul', { class: 'cover-lines' }, cover.lines.map((line, i) => el('li', { style: `--i:${i}`, text: line }))) : null,
    ]),
    art?.portrait ? el('figure', { class: `cover-figure${art.zoom ? ' zoom' : ''}` }, el('img', { src: art.portrait, alt: '', draggable: 'false' })) : null,
    doors.length ? el('div', { class: 'cover-doors', role: 'group', 'aria-label': t`选一个开场` }, doors) : null,
    selves.length ? el('div', { class: 'cover-selves', role: 'group', 'aria-label': t`掌柜（主角）形象` }, [el('b', { text: t`掌柜（主角）形象` }), ...selves]) : null,
    ...choices.filter(row => row.classList.contains('cover-choice-faces')),
    choices.some(row => row.classList.contains('cover-choice')) ? el('div', { class: 'cover-choices' }, choices.filter(row => row.classList.contains('cover-choice'))) : null,
    el('p', { class: 'cover-hint', text: doors.length && canPick ? t`选一个开场，再在下面写第一句。故事开始以后开场不能再换。` : t`故事从下面开始。` }),
  ])
  const fold = folded => {
    box.classList.toggle('folded', folded)
    toggle.textContent = folded ? t`展开` : t`收起`
    toggle.setAttribute('aria-expanded', String(!folded))
  }
  const toggle = el('button', { type: 'button', class: 'cover-fold', onclick: () => {
    const folded = !box.classList.contains('folded')
    fold(folded)
    onFold?.(folded)
  } })
  if (foldable) {
    box.append(toggle)
    fold(false)
  }
  const wrap = el('div', { class: 'cover-wrap' }, box)
  if (palette) paint(wrap, paletteColors(palette))
  if (skin?.css) wear(wrap, skin, art?.lookPictures)
  return { node: wrap, mark, markKeeper, markChoices, fold }
}
