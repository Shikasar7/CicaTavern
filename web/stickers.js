// @ts-check
// 表情包 (plans/27): each cast member's own stickers for the group chat, a picture per mood (server/stickers.mjs). Opened
// from a card's menu, from a face in the group chat, or from a sticker a reply sent that has no picture yet (straight at
// that mood). Pictures are uploaded, drawn from the member's 立绘 with the 生图方案 picked (一键画, queued and drawn one
// at a time in the background), or cut from the 立绘's 表情 (用表情差分做一套: no drawing). web/app.js loads this file
// when the window is first opened.
import { t } from '/i18n.js'
import { headIn } from '/game-look.js'
import { FACE_WORDS } from '/shared/stage.js'

const MAX_BYTES = 8 * 1024 * 1024
const POLL_MS = 2000
// A sticker cut from a 表情: this wide, the head and a little more around it.
const CUT_SIDE = 512
// A sticker is shown at about a hundred pixels: what is uploaded or drawn is kept no bigger than this.
const SMALL_SIDE = 512
const CUT_AROUND = 1.1
const STYLE_TEXT = () => ({ half: t`半身 Q 版`, full: t`全身 Q 版`, head: t`大头贴` })

let dialog = null
let polling = 0

/** A file the player picked, as a data URL; null when it is no picture or too big (said why). */
function readPicture(file, toast) {
  if (!/^image\/(png|jpeg|webp|gif)$/.test(file?.type ?? '')) {
    toast(t`表情要是 PNG、JPG、WebP 或 GIF`)
    return Promise.resolve(null)
  }
  if (file.size > MAX_BYTES) {
    toast(t`表情图太大（最多 8MB）`)
    return Promise.resolve(null)
  }
  return new Promise(done => {
    const reader = new FileReader()
    reader.onload = () => done(String(reader.result))
    reader.onerror = () => done(null)
    reader.readAsDataURL(file)
  }).then(url => (url && file.type !== 'image/gif' ? shrink(url) : url))
}

/** A canvas as WebP (a tenth of the PNG's size), or PNG where the browser cannot write WebP. */
function encoded(canvas) {
  const webp = canvas.toDataURL('image/webp', 0.9)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png')
}

/** A picture at most SMALL_SIDE wide and high (as it was when already that small); null when it will not load. */
async function shrink(src) {
  const image = await new Promise(done => {
    const one = new Image()
    one.onload = () => done(one)
    one.onerror = () => done(null)
    one.src = src
  })
  if (!image) return null
  const scale = Math.min(1, SMALL_SIDE / Math.max(image.naturalWidth, image.naturalHeight))
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.naturalWidth * scale), height: Math.round(image.naturalHeight * scale) })
  const context = canvas.getContext('2d')
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return encoded(canvas)
}

/** A square around the head of a 表情 picture, on white, as a data URL (encoded); null when the picture will not load. */
async function cutHead(src) {
  const image = await new Promise(done => {
    const one = new Image()
    one.onload = () => done(one)
    one.onerror = () => done(null)
    one.src = src
  })
  if (!image) return null
  const width = image.naturalWidth
  const height = image.naturalHeight
  const face = (await headIn(src))?.face
  const side = Math.min(face ? face.side * height * CUT_AROUND : width, width, height)
  const middleX = face ? face.x * width : width / 2
  const middleY = face ? face.y * height : side / 2
  const left = Math.max(0, Math.min(width - side, middleX - side / 2))
  const top = Math.max(0, Math.min(height - side, middleY - side * 0.45))
  const canvas = Object.assign(document.createElement('canvas'), { width: CUT_SIDE, height: CUT_SIDE })
  const context = canvas.getContext('2d')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, CUT_SIDE, CUT_SIDE)
  context.drawImage(image, left, top, side, side, 0, 0, CUT_SIDE, CUT_SIDE)
  return encoded(canvas)
}

/**
 * @param deps - { api, el, toast, guard, pickDraw(options) (web/draw-choice.js: the 生图方案 for drawing),
 *   onChange() after a picture or a pack changed (the chat draws its stickers again) }
 * @param card - { id, name }
 * @param options.entryId - open at this cast member; options.mood - and show this mood (a sticker sent with no picture).
 */
export async function openStickers({ api, el, toast, guard, pickDraw, onChange }, card, { entryId = '', mood = '' } = {}) {
  dialog = dialog ?? document.body.appendChild(el('dialog', { class: 'dialog stickers-dialog', 'aria-label': t`表情包` }))
  const [media, drawn] = await Promise.all([api(`/api/cards/${card.id}/media`), api(`/api/cards/${card.id}/sprites`).catch(() => ({ sprites: {}, expressions: {} }))])
  let view = await api(`/api/cards/${card.id}/stickers`)
  const cast = (media.roster ?? []).filter(entry => !entry.player)
  let current = cast.find(entry => entry.id === entryId)?.id ?? cast[0]?.id ?? ''
  let wanted = mood
  const busy = { on: false }
  const mine = ++polling

  // What the chat shows of the stickers: told again when a picture comes or goes.
  const files = () => JSON.stringify(Object.values(view.packs ?? {}).map(pack => pack.items.map(item => item.file ?? '')))
  const take = next => {
    const before = files()
    view = next
    if (files() !== before) onChange?.()
  }

  // Every change answers with the whole view.
  const act = guard(async (path, options) => {
    if (busy.on) return null
    busy.on = true
    try {
      const next = await api(`/api/cards/${card.id}/stickers${path}`, options)
      take(next)
      return next
    } finally {
      busy.on = false
      draw()
    }
  })

  const drawing = pack => (pack?.items ?? []).some(item => item.state === 'queued' || item.state === 'drawing')

  // A drawn picture comes as big as the backend draws it (Codex: 1254 square, about 2MB): made small here and put back.
  let shrinking = false
  async function shrinkDrawn() {
    if (shrinking) return
    shrinking = true
    try {
      for (;;) {
        const found = Object.entries(view.packs ?? {}).flatMap(([id, pack]) => pack.items.filter(item => item.file && item.source === 'drawn' && !item.small && !item.state).map(item => [id, item]))[0]
        if (!found || mine !== polling) return
        const [id, item] = found
        const image = await shrink(`/api/stickers/${card.id}/${item.file}`)
        const body = image ? { image, source: 'drawn', backend: item.backend ?? '', small: true } : null
        const next = body ? await api(`/api/cards/${card.id}/stickers/${id}/items/${item.id}/image`, { method: 'PUT', body }).catch(() => null) : null
        if (!next) return
        take(next)
      }
    } finally {
      shrinking = false
    }
  }
  const anyDrawing = () => Object.values(view.packs ?? {}).some(drawing)
  // While anything is being drawn and the window is open, it is asked again every couple of seconds.
  async function poll() {
    while (mine === polling && dialog.open && anyDrawing()) {
      await new Promise(done => setTimeout(done, POLL_MS))
      if (mine !== polling || !dialog.open) return
      const next = await api(`/api/cards/${card.id}/stickers`).catch(() => null)
      if (!next || JSON.stringify(next.packs) === JSON.stringify(view.packs)) continue
      take(next)
      shrinkDrawn()
      // Drawn again only when something changed, and not under the player's typing (the 额外要求 box).
      if (dialog.contains(document.activeElement) && document.activeElement.matches('input[type=text]')) document.activeElement.addEventListener('blur', () => draw(), { once: true })
      else draw()
    }
  }

  const pictureOf = entry => {
    const file = drawn.sprites?.[entry.id]?.file
    return file ? `/api/sprites/${card.id}/${file}` : entry.ref ? `/api/cards/${card.id}/roster/${entry.id}/ref` : ''
  }
  const faceOf = entry => {
    const src = pictureOf(entry)
    return src ? el('span', { class: 'sticker-who-face', style: `background-image:url("${src}")`, 'aria-hidden': 'true' }) : el('span', { class: 'sticker-who-face', 'aria-hidden': 'true', text: [...entry.name][0] ?? '?' })
  }

  /** 一键画: the 生图方案 asked, then how many and about how long, then queued. */
  async function startDrawing(entry, which, count) {
    if (!pictureOf(entry)) return toast(t`先给${entry.name}画或上传立绘（或人设图），再画表情包`)
    const picked = await pickDraw({ title: t`用什么画${entry.name}的表情包`, action: t`下一步`, note: t`照${entry.name}的立绘画，Q 版、白底、方形。一张一张排队画，画的时候可以关掉这个窗口。` })
    if (!picked) return
    const how = picked.label ? t`用「${picked.label}」` : t`用设置里的画图方式`
    // How long a picture took last with that 画法 ('' the settings'), else a minute and a half.
    const each = view.took?.[picked.body?.backend ?? ''] ?? 90 * 1000
    const minutes = Math.max(1, Math.round((count * each) / 60000))
    if (!confirm(t`${how}画 ${count} 张${entry.name}的表情包，一张一张来，大约 ${minutes} 分钟。用付费接口或订阅额度时每张都算一次。开始？`)) return
    await act(`/${entry.id}/draw`, { method: 'POST', body: { which, choice: picked.body ?? {} } })
    poll()
  }

  /** 用表情差分做一套: the 立绘 and its 表情 cut to the head, into the moods of the same name (made where missing). */
  const fromExpressions = guard(async entry => {
    const sprite = drawn.sprites?.[entry.id]?.file
    const faces = [['neutral', sprite], ...Object.entries(drawn.expressions?.[entry.id] ?? {}).map(([face, value]) => [face, value?.file])].filter(([, file]) => file)
    if (!faces.length) return toast(t`${entry.name}还没有立绘和表情：先在视觉小说的立绘里画好，再来做`)
    if (!confirm(t`把${entry.name}的 ${faces.length} 张立绘和表情裁成大头，放进同名的格子（没有的格子会新建，已经有图的不动）？不用生图。`)) return
    busy.on = true
    let made = 0
    try {
      if (!view.packs?.[entry.id]) view = await api(`/api/cards/${card.id}/stickers/${entry.id}`, { method: 'POST' })
      for (const [face, file] of faces) {
        const name = FACE_WORDS[face]
        let item = view.packs[entry.id].items.find(one => one.mood === name)
        if (item?.file) continue
        if (!item) {
          view = await api(`/api/cards/${card.id}/stickers/${entry.id}/items`, { method: 'POST', body: { mood: name } })
          item = view.packs[entry.id].items.find(one => one.mood === name)
        }
        const image = await cutHead(`/api/sprites/${card.id}/${file}`)
        if (!image || !item) continue
        view = await api(`/api/cards/${card.id}/stickers/${entry.id}/items/${item.id}/image`, { method: 'PUT', body: { image, source: 'sprite', small: true } })
        made++
      }
    } finally {
      busy.on = false
      onChange?.()
      draw()
    }
    toast(made ? t`做好了 ${made} 张` : t`同名的格子都已经有图了，没有动`)
  })

  function cell(item) {
    const upload = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif', hidden: true })
    upload.addEventListener('change', async () => {
      const image = await readPicture(upload.files?.[0], toast)
      upload.value = ''
      if (image) act(`/${current}/items/${item.id}/image`, { method: 'PUT', body: { image, small: true } })
    })
    const state = item.state === 'queued' ? t`排队中` : item.state === 'drawing' ? t`正在画…` : ''
    const picture = item.file && !state
      ? el('img', { src: `/api/stickers/${card.id}/${item.file}`, alt: item.mood, loading: 'lazy' })
      : el('span', { class: `sticker-empty${item.state === 'failed' ? ' failed' : ''}`, text: state || (item.state === 'failed' ? item.error || t`没画成` : t`还没有图`) })
    const entry = cast.find(one => one.id === current)
    return el('div', { class: `sticker-cell${item.mood === wanted ? ' wanted' : ''}${state ? ' busy' : ''}` }, [
      el('div', { class: 'sticker-cell-head' }, [
        el('button', {
          type: 'button', class: 'sticker-mood', text: item.mood, title: t`改名`,
          onclick: () => {
            const name = prompt(t`这一格的情绪叫什么？`, item.mood)
            if (name && name.trim() && name.trim() !== item.mood) act(`/${current}/items/${item.id}`, { method: 'PUT', body: { mood: name } })
          },
        }),
        el('button', {
          type: 'button', class: `sticker-lock${item.locked ? ' on' : ''}`, text: item.locked ? '🔒' : '🔓', 'aria-pressed': String(Boolean(item.locked)),
          title: item.locked ? t`锁住了：「全部重画」不动它。点一下放开` : t`锁住：「全部重画」时不动这一张`,
          onclick: () => act(`/${current}/items/${item.id}`, { method: 'PUT', body: { locked: !item.locked } }),
        }),
        el('button', {
          type: 'button', class: 'sticker-x', text: '×', title: t`删掉这一格`, 'aria-label': t`删掉「${item.mood}」`, disabled: Boolean(state),
          onclick: () => confirm(t`删掉「${item.mood}」这一格${item.file ? t`和它的图` : ''}？`) && act(`/${current}/items/${item.id}`, { method: 'DELETE' }),
        }),
      ]),
      el('button', { type: 'button', class: 'sticker-pic', title: item.file ? t`换一张图` : t`上传一张图`, disabled: Boolean(state), onclick: () => upload.click() }, [picture]),
      item.note ? el('p', { class: 'sticker-note', text: item.note }) : null,
      el('div', { class: 'sticker-cell-tools' }, [
        el('button', { type: 'button', class: 'btn small ghost', text: item.file ? t`换图` : t`上传`, disabled: Boolean(state), onclick: () => upload.click() }),
        el('button', { type: 'button', class: 'btn small ghost', text: item.file || item.state === 'failed' ? t`重画` : t`画`, disabled: Boolean(state), onclick: () => entry && startDrawing(entry, [item.id], 1) }),
        item.file && !state ? el('button', { type: 'button', class: 'btn small ghost', text: t`去掉图`, onclick: () => act(`/${current}/items/${item.id}/image`, { method: 'DELETE' }) }) : null,
      ]),
      upload,
    ])
  }

  function draw() {
    const pack = view.packs?.[current]
    const entry = cast.find(one => one.id === current)
    const done = pack ? pack.items.filter(item => item.file).length : 0
    const missing = pack ? pack.items.filter(item => !item.file && !item.state) : []
    const redraw = pack ? pack.items.filter(item => !item.locked && item.state !== 'queued' && item.state !== 'drawing') : []
    const waiting = pack ? pack.items.filter(item => item.state === 'queued' || item.state === 'drawing').length : 0
    const adding = el('input', { type: 'text', maxlength: '12', placeholder: t`新的情绪，比如「才不是」`, 'aria-label': t`新的情绪` })
    const add = () => adding.value.trim() && act(`/${current}/items`, { method: 'POST', body: { mood: adding.value } })
    adding.addEventListener('keydown', event => event.key === 'Enter' && add())
    const style = el('select', { class: 'sticker-style', 'aria-label': t`画风` }, Object.entries(STYLE_TEXT()).map(([value, label]) => el('option', { value, text: label, selected: pack?.style === value })))
    style.addEventListener('change', () => act(`/${current}`, { method: 'PUT', body: { style: style.value } }))
    const extra = el('input', { type: 'text', class: 'sticker-extra', maxlength: '200', value: pack?.extra ?? '', placeholder: t`额外要求（可空），比如「水彩风」「带猫耳」`, 'aria-label': t`额外要求` })
    extra.addEventListener('change', () => act(`/${current}`, { method: 'PUT', body: { extra: extra.value } }))
    const hasFaces = entry && (drawn.sprites?.[entry.id]?.file || Object.keys(drawn.expressions?.[entry.id] ?? {}).length)
    const orphans = view.orphans ?? []
    // replaceChildren writes a null as the word: the parts left out go first.
    dialog.replaceChildren(...[
      el('h2', { text: t`表情包 · ${card.name}` }),
      el('p', { class: 'hint', text: t`群聊显示里，角色可以发自己的表情包：每个情绪一张图。只有放了图的情绪会告诉模型；没有图的人不会发。可以上传自己的图（PNG、JPG、WebP、GIF，最多 8MB），也可以照立绘一键画。` }),
      cast.length
        ? el('div', { class: 'sticker-who', role: 'tablist' }, cast.map(one => {
          const count = (view.packs?.[one.id]?.items ?? []).filter(item => item.file).length
          return el('button', { type: 'button', role: 'tab', class: 'sticker-who-btn', 'aria-selected': String(one.id === current), onclick: () => { current = one.id; wanted = ''; draw() } }, [
            faceOf(one), el('span', { text: one.name }), count ? el('small', { text: String(count) }) : null,
            drawing(view.packs?.[one.id]) ? el('small', { class: 'sticker-busy', text: '…' }) : null,
          ])
        }))
        : el('p', { class: 'hint', text: t`这张卡的角色名册里还没有人：先在卡的「⋯ → 角色名册」里列出角色。` }),
      !entry ? null : pack
        ? el('div', { class: 'sticker-pack' }, [
          el('div', { class: 'row sticker-bar' }, [
            style,
            extra,
            missing.length ? el('button', { type: 'button', class: 'btn small primary', text: t`画没图的（${missing.length} 张）`, disabled: busy.on, onclick: () => startDrawing(entry, 'missing', missing.length) }) : null,
            redraw.length ? el('button', { type: 'button', class: 'btn small ghost', text: t`全部重画`, disabled: busy.on, onclick: () => startDrawing(entry, 'all', redraw.length) }) : null,
            waiting ? el('button', { type: 'button', class: 'btn small ghost', text: t`停下（还有 ${waiting} 张）`, onclick: () => act(`/${current}/stop`, { method: 'POST' }) }) : null,
            hasFaces ? el('button', { type: 'button', class: 'btn small ghost', text: t`用表情差分做一套`, title: t`把立绘和表情裁成大头放进同名的格子，不用生图`, disabled: busy.on, onclick: () => fromExpressions(entry) }) : null,
          ]),
          el('p', { class: 'hint', text: t`${entry.name}：${pack.items.length} 种情绪，${done} 张有图。点情绪的名字可以改名；🔒 锁住的「全部重画」不动。` }),
          el('div', { class: 'sticker-grid' }, pack.items.map(cell)),
          el('div', { class: 'row sticker-add' }, [adding, el('button', { type: 'button', class: 'btn small', text: t`加一格`, onclick: add })]),
          el('div', { class: 'row end' }, [
            el('button', { type: 'button', class: 'btn small ghost danger', text: t`删除${entry.name}的整套表情包`, disabled: Boolean(waiting), onclick: () => confirm(t`删除${entry.name}的整套表情包和所有图？删了不能恢复。`) && act(`/${current}`, { method: 'DELETE' }) }),
          ]),
        ])
        : el('div', { class: 'sticker-pack empty' }, [
          el('p', { text: t`${entry.name}还没有表情包。` }),
          el('button', { type: 'button', class: 'btn primary', text: t`建一套（15 种常用情绪）`, onclick: () => act(`/${current}`, { method: 'POST' }) }),
        ]),
      orphans.length
        ? el('p', { class: 'hint warn' }, [
          el('span', { text: t`有 ${orphans.length} 套表情包的主人已经不在角色名册里了。` }),
          el('button', { type: 'button', class: 'btn small ghost', text: t`删掉它们`, onclick: guard(async () => {
            if (!confirm(t`删掉这 ${orphans.length} 套没有主人的表情包和图？`)) return
            for (const id of orphans) take(await api(`/api/cards/${card.id}/stickers/${id}`, { method: 'DELETE' }))
            draw()
          }) }),
        ])
        : null,
      el('div', { class: 'row end' }, [el('button', { type: 'button', class: 'btn primary', text: t`关闭`, onclick: () => dialog.close() })]),
    ].filter(Boolean))
    dialog.querySelector('.sticker-cell.wanted')?.scrollIntoView({ block: 'nearest' })
  }

  draw()
  if (!dialog.open) dialog.showModal()
  poll()
  shrinkDrawn()
}
