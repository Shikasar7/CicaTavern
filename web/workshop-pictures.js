// @ts-check
// The workshop's preview pictures (the user, 2026-12-19: 「我希望工坊里的东西能上传更多的预览图在详情界面看到」): looked at
// large, one after another, from an item's page and from 发布; and a picture over the upload limit made to fit it.
import { t } from '/i18n.js'

/** As many as a 投稿 takes (server/workshop/format.mjs MAX_PREVIEWS). */
export const MAX_PREVIEWS = 12
/** A picture's most bytes (server/workshop/format.mjs MAX_PICTURE). */
export const MAX_PICTURE = 2 * 1024 * 1024

const within = (at, count) => ((at % count) + count) % count

/**
 * The pictures over the page, `at` first. ← → and the buttons go round, a swipe too; Escape, × or a click beside the
 * picture closes, and the focus goes back where it was.
 * @param el - the page's element maker.
 * @param sources - addresses (or data URLs).
 */
export function openPictures({ el, sources, at = 0, title = '' }) {
  if (!sources.length) return null
  const many = sources.length > 1
  let now = within(at, sources.length)
  const image = el('img', { alt: '', draggable: false })
  const count = el('span', { class: 'ws-pictures-count', 'aria-live': 'polite' })
  const failed = el('p', { class: 'ws-pictures-failed', hidden: true, text: t`这张图没取到` })
  const show = to => {
    now = within(to, sources.length)
    failed.hidden = true
    image.hidden = false
    image.src = sources[now]
    image.alt = t`${title}的预览图，第 ${now + 1} 张，共 ${sources.length} 张`
    count.textContent = many ? `${now + 1} / ${sources.length}` : ''
    // The next one read ahead.
    if (many) new Image().src = sources[within(now + 1, sources.length)]
  }
  image.addEventListener('error', () => { image.hidden = true; failed.hidden = false })
  const turn = (step, text, mark, cls) => el('button', { type: 'button', class: `ws-pictures-turn ${cls}`, title: text, 'aria-label': text, text: mark, onclick: () => show(now + step) })
  const stage = el('div', { class: 'ws-pictures-stage' }, [image, failed])
  const dialog = el('dialog', { class: 'ws-pictures', 'aria-label': t`${title}的预览图` }, [
    el('header', { class: 'ws-pictures-head' }, [count, el('button', { type: 'button', class: 'ws-pictures-close', title: t`关闭`, 'aria-label': t`关闭`, text: '×', onclick: () => dialog.close() })]),
    stage,
    many ? turn(-1, t`上一张`, '‹', 'prev') : null,
    many ? turn(1, t`下一张`, '›', 'next') : null,
  ])
  dialog.addEventListener('keydown', event => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
    if (!step || !many) return
    event.preventDefault()
    event.stopPropagation()
    show(now + step)
  })
  let from = null
  let swiped = false
  stage.addEventListener('pointerdown', event => { from = event.isPrimary ? { x: event.clientX, y: event.clientY } : null; swiped = false })
  stage.addEventListener('pointercancel', () => { from = null })
  stage.addEventListener('pointerup', event => {
    const x = from ? event.clientX - from.x : 0
    const y = from ? event.clientY - from.y : 0
    from = null
    if (!many || Math.abs(x) < 40 || Math.abs(x) < Math.abs(y)) return
    swiped = true
    show(now + (x < 0 ? 1 : -1))
  })
  stage.addEventListener('click', event => { if (event.target === stage && !swiped) dialog.close() })
  dialog.addEventListener('close', () => dialog.remove())
  document.body.append(dialog)
  show(now)
  dialog.showModal()
  return dialog
}

/**
 * A picture over `max` bytes → one that fits: webp, a little less quality and then a little smaller each time. One that
 * fits already comes back as it is. → a Blob, or null when none of them fits.
 */
export async function fitPicture(file, max = MAX_PICTURE) {
  if (file.size <= max) return file
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    let side = Math.min(2560, Math.max(image.naturalWidth, image.naturalHeight))
    for (; side >= 640; side = Math.round(side * 0.75)) {
      const scale = side / Math.max(image.naturalWidth, image.naturalHeight)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
      for (const quality of [0.9, 0.8]) {
        // A browser that makes no webp hands back png: jpeg then.
        let made = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', quality))
        if (made?.type !== 'image/webp') made = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
        if (made && made.size <= max) return made
      }
    }
    return null
  } finally {
    URL.revokeObjectURL(url)
  }
}
