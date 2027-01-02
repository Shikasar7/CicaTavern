// @ts-check
// 聊天发图 (plans/73 第二版 §2, §4), the page's part: the pictures chosen for the next message, above the input box, the
// ones a message was sent with, and one of them looked at large.
//
// A picture is drawn again here as a JPEG of the size models look at (the server has no image library), so what is
// sent, kept and shown is the same one, without where it was taken or a card's data in it.
import { t } from '/i18n.js'
import { MAX_PICTURES, picturesOn, pictureSize, sentPictures } from '/shared/chat-pictures.js'
import { withoutHidden } from '/shared/hide-floors.js'
import { zoomView } from '/zoom-view.js'

const $ = id => document.getElementById(id)
const QUALITY = 0.85
/** The server's most bytes for one (server/chat-pictures.mjs MAX_PICTURE_BYTES). */
const MOST = 3 * 1024 * 1024
const NAMES = /\.(?:jpe?g|png|webp|gif|bmp|avif|heic|heif)$/i
/** A HEIC from some file managers has no type: known by its name. */
const isPicture = file => file.type.startsWith('image/') || (!file.type && NAMES.test(file.name))

/** What a message of the player's says where only words can stand: with none, how many pictures it had. */
export const wordsOrPictures = node => (node.text?.trim() || !picturesOn(node).length ? node.text ?? '' : t`（发了 ${picturesOn(node).length} 张图片）`)

/** A picture file → { url (a JPEG data URL), w, h }. An <img> turns a photo the right way up, and gives a GIF's first frame. */
async function jpegOf(file) {
  const address = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = address
    await image.decode()
    const { w, h } = pictureSize(image.naturalWidth, image.naturalHeight)
    const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
    const context = canvas.getContext('2d')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, w, h)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, w, h)
    let url = canvas.toDataURL('image/jpeg', QUALITY)
    if (url.length * 0.75 > MOST) url = canvas.toDataURL('image/jpeg', 0.6)
    canvas.width = canvas.height = 0
    if (!url.startsWith('data:image/jpeg')) throw new Error('no jpeg')
    return { url, w, h }
  } finally {
    URL.revokeObjectURL(address)
  }
}

/**
 * @param getChat - the chat open now, or null (直连对话 before its first message: its pictures wait under '').
 * @param canWrite - whether the box writes somewhere now.
 * @param isBusy - a reply is being written.
 * @param isBlind - the chat's model is known not to look at pictures.
 * @param sayBlind - says so, with a way on.
 * @param onSwitch(nodeId, file, off) - 以后不发给模型, or sent again.
 */
export function initChatPictures({ el, toast, guard, getChat, canWrite, isBusy, isBlind, sayBlind, onSwitch }) {
  const drafts = new Map() // chat id → [{ name, src, w, h, data? (base64), file? (one this chat has) }], src '' while it is made ready
  const here = () => getChat()?.id ?? ''
  const listOf = chatId => drafts.get(chatId) ?? []
  const keep = (chatId, list) => (list.length ? drafts.set(chatId, list) : drafts.delete(chatId))
  const address = (chatId, file) => `/api/media/${chatId}/${file}`

  // ─── Above the input box ─────────────────────────────────────────
  function render() {
    const button = /** @type {HTMLButtonElement} */ ($('picture-add'))
    const blind = isBlind()
    button.hidden = !canWrite()
    button.disabled = isBusy()
    button.classList.toggle('unavailable', blind)
    button.title = blind ? t`发图片：这个模型看不了图片，换一个能看图的模型` : t`发图片给模型看：一条消息最多 ${MAX_PICTURES} 张，也可以粘贴，或者拖进输入框`
    const chatId = here()
    const list = canWrite() ? listOf(chatId) : []
    const tray = $('picture-tray')
    tray.hidden = !list.length
    tray.replaceChildren(...list.map((item, i) => el('div', { class: `picture-draft${item.src ? '' : ' making'}` }, [
      el('button', { type: 'button', class: 'picture-draft-open', disabled: !item.src, title: t`点开看大图`, 'aria-label': t`第 ${i + 1} 张图片，点开看大图`, onclick: () => look(listOf(chatId).filter(one => one.src), item) },
        item.src ? [el('img', { src: item.src, alt: '', draggable: 'false' })] : []),
      el('button', { type: 'button', class: 'picture-draft-remove', title: t`去掉这张图`, 'aria-label': t`去掉第 ${i + 1} 张图片`, text: '×', onclick: () => {
        keep(chatId, listOf(chatId).filter(one => one !== item))
        render()
        $('input').focus({ preventScroll: true })
      } }),
    ])), ...(list.length && blind ? [el('p', { class: 'picture-tray-note', text: t`当前模型看不了图片：换一个模型，或者去掉图片再发。` })] : []))
  }

  const add = guard(async files => {
    if (!files.length || !canWrite()) return
    if (isBlind()) return sayBlind()
    const chatId = here()
    const room = MAX_PICTURES - listOf(chatId).length
    const items = files.slice(0, Math.max(0, room)).map(file => ({ name: file.name, src: '', from: file }))
    if (files.length > items.length) toast(t`一条消息最多带 ${MAX_PICTURES} 张图片，多出来的 ${files.length - items.length} 张没有加上`, 6000)
    if (!items.length) return
    keep(chatId, [...listOf(chatId), ...items])
    render()
    // One after another: four photos of a phone's camera decoded at once take a lot of memory.
    for (const item of items) {
      const { from } = item
      delete item.from
      const made = await jpegOf(from).catch(() => null)
      if (made) Object.assign(item, { src: made.url, w: made.w, h: made.h, data: made.url.slice(made.url.indexOf(',') + 1) })
      else {
        keep(chatId, listOf(chatId).filter(one => one !== item))
        toast(t`这台设备读不出「${from.name || t`这张图片`}」，换成 JPG 或 PNG 再试`, 8000)
      }
      render()
    }
  })

  // ─── One looked at large ─────────────────────────────────────────
  /** `list`: [{ src, … }], `now` first. `about(item)`: { text, action: { text, run } } under a message's picture. */
  function look(list, now, about = null) {
    let at = Math.max(0, list.indexOf(now))
    const frame = el('div', { class: 'picture-view-frame' })
    const count = el('span', { 'aria-live': 'polite' })
    const foot = el('footer', { class: 'picture-view-foot' })
    const step = by => { if (list[at + by]) show(at + by) }
    const view = zoomView(frame, { onStep: step, canStep: /** @type {() => any} */ (by => Boolean(list[at + by])), onTap: ({ onPicture }) => { if (!onPicture) dialog.close() } })
    const turn = (by, mark, text, cls) => el('button', { type: 'button', class: `picture-view-turn ${cls}`, title: text, 'aria-label': text, text: mark, onclick: () => step(by) })
    const sides = [turn(-1, '‹', t`上一张`, 'prev'), turn(1, '›', t`下一张`, 'next')]
    const dialog = el('dialog', { class: 'picture-view', 'aria-label': t`看图片` }, [
      el('header', { class: 'picture-view-head' }, [count, el('button', { type: 'button', class: 'picture-view-close', title: t`关闭`, 'aria-label': t`关闭`, text: '×', onclick: () => dialog.close() })]),
      el('div', { class: 'picture-view-stage' }, [frame, ...(list.length > 1 ? sides : [])]),
      foot,
    ])
    function show(to) {
      at = to
      const image = el('img', { src: list[at].src, alt: t`第 ${at + 1} 张图片`, draggable: 'false' })
      image.addEventListener('error', () => { foot.replaceChildren(el('span', { text: t`这张图片的文件不在这台设备上` })) })
      view.show(image)
      count.textContent = list.length > 1 ? `${at + 1} / ${list.length}` : ''
      sides[0].disabled = at === 0
      sides[1].disabled = at === list.length - 1
      const said = about?.(list[at])
      foot.hidden = !said
      foot.replaceChildren(...(said ? [
        el('span', { text: said.text }),
        el('button', { type: 'button', class: 'btn small', disabled: isBusy(), text: said.action.text, onclick: () => { dialog.close(); said.action.run() } }),
      ] : []))
    }
    dialog.addEventListener('keydown', event => {
      const by = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
      if (!by) return
      event.preventDefault()
      event.stopPropagation()
      step(by)
    })
    dialog.addEventListener('close', () => { view.destroy(); dialog.remove() })
    document.body.append(dialog)
    dialog.showModal()
    show(at)
  }

  // ─── On a message ────────────────────────────────────────────────
  /** The pictures the model gets with the next message, as the server works it out: message id → files. */
  const goings = new WeakMap() // a view's path → that: asked by each message drawn with pictures
  const goingOf = ({ path }) => {
    if (!goings.has(path)) goings.set(path, sentPictures(withoutHidden(path.slice(path.findLastIndex(node => node.compaction) + 1))))
    return goings.get(path)
  }
  const pictureNow = (chat, nodeId, file) => picturesOn(chat.path.find(node => node.id === nodeId)).find(picture => picture.file === file)

  /** How large one is on its message: its place is there before the file is, so the page does not jump. */
  const thumb = ({ w, h }, count) => {
    const [wide, high] = count > 1 ? [170, 170] : [260, 220]
    const scale = Math.min(1, wide / (w || wide), high / (h || high))
    return `width:${Math.max(48, Math.round((w || wide) * scale))}px;aspect-ratio:${w || 1}/${h || 1}`
  }

  /** The pictures of a message, above its words. `sending`: those of the one being sent, still the box's. */
  function row(chat, node) {
    if (node.sending) {
      return node.sending.length ? el('div', { class: 'msg-pictures' }, node.sending.map(item => el('span', { class: 'msg-picture', style: thumb(item, node.sending.length) }, [el('img', { src: item.src, alt: '' })]))) : null
    }
    const pictures = picturesOn(node)
    if (!pictures.length) return null
    const list = pictures.map(picture => ({ ...picture, src: address(chat.id, picture.file) }))
    const box = el('div', { class: 'msg-pictures', 'data-node': node.id }, list.map((picture, i) => {
      const image = el('img', { src: picture.src, loading: 'lazy', decoding: 'async', alt: '', draggable: 'false' })
      const button = el('button', { type: 'button', class: 'msg-picture', style: thumb(picture, list.length), 'data-file': picture.file, 'aria-label': t`第 ${i + 1} 张图片，点开看大图`, onclick: () => look(list, picture, about(node.id)) }, [image, el('span', { class: 'msg-picture-unseen', hidden: true })])
      image.addEventListener('error', () => button.classList.add('missing'))
      return button
    }))
    markRow(chat, box)
    return box
  }

  const about = nodeId => picture => {
    const chat = getChat()
    if (!chat) return null
    const goes = goingOf(chat).get(nodeId)?.includes(picture.file)
    const off = pictureNow(chat, nodeId, picture.file)?.off
    return {
      text: off ? t`这张图不再发给模型。` : goes ? t`接着聊的时候，模型还看得到这张图。` : t`模型已经看不到这张图：只带最近的 ${MAX_PICTURES} 张，压缩过和隐藏了的剧情里的图也不带。`,
      action: { text: off ? t`重新发给模型` : t`以后不发给模型`, run: () => onSwitch(nodeId, picture.file, !off) },
    }
  }

  function markRow(chat, box) {
    const files = goingOf(chat).get(box.dataset.node) ?? []
    for (const button of box.children) {
      const { file } = button.dataset
      const unseen = !files.includes(file)
      const tag = button.querySelector('.msg-picture-unseen')
      button.classList.toggle('unseen', unseen)
      tag.hidden = !unseen
      tag.textContent = !unseen ? '' : pictureNow(chat, box.dataset.node, file)?.off ? t`不发给模型` : t`模型已看不到`
    }
  }

  /**
   * Which of the pictures drawn the model no longer sees. Done after the whole chat is drawn: a later message changes it
   * for earlier ones, which are kept as they were drawn.
   */
  function mark(chat) {
    for (const box of document.querySelectorAll('.msg-pictures[data-node]')) markRow(chat, box)
  }

  // ─── Choosing, pasting, dropping ─────────────────────────────────
  const pick = /** @type {HTMLInputElement} */ ($('picture-file'))
  $('picture-add').addEventListener('click', () => (isBlind() ? sayBlind() : pick.click()))
  pick.addEventListener('change', () => {
    const files = [...pick.files]
    pick.value = ''
    add(files)
  })
  $('input').addEventListener('paste', event => {
    const files = [...(event.clipboardData?.files ?? [])].filter(isPicture)
    if (!files.length) return
    // Cells of a table come with a picture of them: the words are what is pasted. A file's own name beside it is not words.
    const words = event.clipboardData.getData('text/plain').trim()
    if (words && !files.some(file => file.name === words)) return
    event.preventDefault()
    add(files)
  })
  // Pictures dropped on the composer go with the message; anywhere else, or with other files, they are imported (app.js).
  const composer = $('composer')
  const carriesPictures = event => {
    const items = [...(event.dataTransfer?.items ?? [])].filter(item => item.kind === 'file')
    return items.length > 0 && items.every(item => item.type.startsWith('image/'))
  }
  const over = on => document.querySelector('.app').classList.toggle('dropping-pictures', on)
  composer.addEventListener('dragover', event => { if (canWrite() && !isBusy()) over(carriesPictures(event)) })
  composer.addEventListener('dragleave', event => { if (!composer.contains(/** @type {Node | null} */ (event.relatedTarget))) over(false) })
  composer.addEventListener('drop', event => {
    over(false)
    const files = [...(event.dataTransfer?.files ?? [])]
    if (!files.length || !files.every(isPicture) || !canWrite() || isBusy()) return
    event.preventDefault()
    add(files)
  })

  return {
    render,
    row,
    mark,
    // Adding or removing a picture replaces the list, even before decoding finishes.
    draft: () => drafts.get(here()),
    count: () => listOf(here()).length,
    /** Whether one is still being made ready: the message waits for it. */
    making: () => listOf(here()).some(item => !item.src),
    /** The box's pictures, taken for the message being sent: → [{ src, w, h, data | file }]. */
    take() {
      const list = listOf(here())
      drafts.delete(here())
      render()
      return list
    },
    /** Back in the box of the chat they were for: the message was not sent. */
    putBack(chatId, list) {
      keep(chatId, [...list, ...listOf(chatId)].slice(0, MAX_PICTURES))
      render()
    },
    /** 编辑重发: the message's pictures in the box again, but for those not to be sent any more. */
    bring(chatId, node) {
      const list = picturesOn(node).filter(picture => !picture.off)
      if (!list.length) return
      keep(chatId, list.map(({ file, w, h }) => ({ name: '', file, w, h, src: address(chatId, file) })))
      render()
    },
    /** 直连对话's first message has made its chat: what was chosen before is that chat's. */
    moveTo(chatId) {
      const list = listOf('')
      drafts.delete('')
      if (list.length) keep(chatId, list)
    },
  }
}

/** As POST /turn takes them. */
export const turnPictures = list => list.map(({ file, data }) => (file ? { file } : { data }))
