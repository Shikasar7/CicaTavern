// @ts-check
import { t } from '/i18n.js'
import { loadCutIn } from '/game-look.js'
import { lessonBlock, resonanceFor } from '/shared/game/resonance.js'

// The original image remains uncropped on narrow screens, both here and in the album.
const seen = new Set()
export async function resonanceArt(el, host, { pair, picture, still, speed = 1, gallery = false }) {
  if (!picture) return false
  const loaded = await Promise.race([loadCutIn(picture), new Promise(resolve => setTimeout(resolve, 1500, null))])
  if (!loaded || !host.isConnected) return false
  const duration = (still || seen.has(picture) ? 450 : 1200) / speed
  const frame = el('button', { type: 'button', class: 'resonance-art ' + (gallery ? 'album' : pair.effect), 'aria-label': gallery ? t`关闭插画` : t`跳过共鸣演出`, style: '--duration:' + duration + 'ms' }, [
    el('span', {}, [el('img', { src: picture, alt: pair.name }), gallery ? null : el('i')]),
    gallery ? null : el('strong', { text: pair.name }),
  ])
  host.append(frame)
  if (!gallery) seen.add(picture)
  await new Promise(resolve => {
    frame.onclick = resolve
    if (!gallery) setTimeout(resolve, duration)
    else frame.focus()
  })
  frame.remove()
  return true
}

export function resonancePanel({ el, context, member, ask, closeAsk, button, act, toast, host }) {
  const { sheet, book, skillPicture } = context
  const pair = resonanceFor(book, member.name)
  if (!pair) return null
  const block = lessonBlock(sheet, book, member)
  const learned = member.resonance === pair.effect
  const collected = sheet.resonanceAlbum?.includes(pair.name)
  const unknown = sheet.partners?.[member.name] === 'unknown'
  const paragraph = text => el('p', { text })
  const exit = () => button(t`退出练习`, closeAsk)
  const preview = async gallery => {
    const shown = await resonanceArt(el, gallery ? document.body : host, { pair, picture: skillPicture(pair.name), still: matchMedia('(prefers-reduced-motion: reduce)').matches, gallery })
    if (!shown && gallery) toast(t`插画暂时无法加载`)
  }
  function lesson(answers = []) {
    const stage = pair.lesson[answers.length]
    function answer(i) {
      if (i !== stage.answer) return ask([paragraph(stage.miss), button(t`再试一次`, () => lesson(answers), 'primary'), exit()])
      const next = [...answers, i]
      if (next.length < pair.lesson.length) return ask([paragraph(stage.success), button(t`继续`, () => lesson(next), 'primary'), exit()])
      if (!learned && !act({ op: 'resonance', name: member.name, answers: next })) return closeAsk()
      ask([paragraph(stage.success), button(learned ? t`完成练习` : t`习得「${pair.name}」`, closeAsk, 'primary')])
      preview(false)
    }
    ask([el('strong', { text: pair.name }), paragraph(stage.prompt),
      el('div', { class: 'resonance-choices' }, stage.choices.map((label, i) => button(label, () => answer(i)))), exit()])
  }
  return el('section', { class: 'resonance-panel' }, [
    el('strong', { text: t`共鸣 · ${pair.name}` }),
    paragraph(pair.detail),
    block ? el('small', { text: block }) : null,
    el('div', { class: 'resonance-choices' }, [
      unknown && sheet.party.includes(member) ? button(t`确认${pair.partner}正在同行`, () => act({ op: 'partner', name: member.name })) : null,
      !block ? button(learned ? t`重温练习` : pair.partner ? t`复健与试飞` : t`开始练习`, () => lesson(), 'primary') : null,
      collected ? button(t`查看插画`, () => preview(true)) : learned ? el('small', { text: t`羁绊二档可收藏插画` }) : null,
    ]),
  ])
}

export function linkStrike(el, dialog, from, to) {
  const box = dialog.getBoundingClientRect()
  const a = from.getBoundingClientRect()
  const b = to.getBoundingClientRect()
  const scale = dialog.offsetWidth / box.width
  const x = a.left + a.width / 2
  const y = a.top + a.height / 2
  const dx = b.left + b.width / 2 - x
  const dy = b.top + b.height / 2 - y
  const line = el('i', { class: 'resonance-link' })
  Object.assign(line.style, { left: (x - box.left) * scale + 'px', top: (y - box.top) * scale + 'px', width: Math.hypot(dx, dy) * scale + 'px', transform: 'rotate(' + Math.atan2(dy, dx) + 'rad)' })
  dialog.append(line)
  setTimeout(() => line.remove(), 430)
}
