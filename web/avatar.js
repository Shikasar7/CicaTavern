// @ts-check
// 我的头像: the player's picture beside their own messages. A persona has one (你的角色), and a chat may have its own; the
// chat's comes first, then its persona's, then the first letter of the name. Only how the page looks: nothing of it is
// sent to a model, and no prefix is built again. The pictures are the server's (server/avatars.mjs); what is chosen in
// the window is kept with 保存, both places at once where it takes both, and taken back whole with 撤销.
import { t, zh } from '/i18n.js'
import { AVATAR_FILE, DEFAULT_ITEM, NO_AVATAR, pickFor } from '/shared/personas.js'

/** How many of the latest the window offers again before 全部 is pressed. */
const RECENT = 12
/** The picture's side as kept: the window's large one on a screen of three pixels a point. */
const SIDE = 256

const readImage = src => new Promise((resolve, reject) => {
  const image = new Image()
  image.onload = () => resolve(image)
  image.onerror = () => reject(new Error(t`这张图读不了，换一张试试`))
  image.src = src
})

/** Where the frame starts on a picture: around the head where one is found (a 立绘), else near the top of a tall one. */
async function headFrame(src, { naturalWidth: width, naturalHeight: height }) {
  const { headIn } = await import('/game-look.js')
  const head = await headIn(src)
  if (head) {
    const tight = Math.min((width * 100) / head.size, width, height)
    // A little room around it: a circle cuts the corners off.
    const side = Math.min(tight * 1.25, width, height)
    const start = (at, whole) => Math.max(0, Math.min((at / 100) * (whole - tight) - (side - tight) / 2, whole - side))
    return { x: start(head.x, width), y: start(head.y, height), w: side, h: side }
  }
  const side = Math.min(width, height)
  return { x: (width - side) / 2, y: (height - side) * 0.12, w: side, h: side }
}

/**
 * @param host - { api, el, toast, guard, getChat() (the open one), pickPicture(cardId) → { src } or { image: a data URL }
 *   or null (图库), chatChanged(id, view) (its avatar was saved), listChanged(list) (the personas were), redraw() }
 */
export function initAvatars({ api, el, toast, guard, getChat, pickPicture, chatChanged, listChanged, redraw }) {
  let list = null
  // Files that did not load (deleted, or not come over with a sync yet): the letter shows.
  const broken = new Set()

  const srcOf = file => (AVATAR_FILE.test(file ?? '') && !broken.has(file) ? `/api/avatars/${file}` : '')
  const personaOf = chat => (list && chat ? pickFor(list, chat.cardId, chat.personaId ?? DEFAULT_ITEM) : null)
  const labelOf = item => [item.name === zh`你` ? t`你` : item.name, item.title].filter(Boolean).join(' · ')
  /** The address of the player's picture in a chat; '' with none. */
  const of = chat => (chat?.avatar === NO_AVATAR ? '' : srcOf(chat?.avatar) || srcOf(personaOf(chat)?.avatar))

  function picture(src, name, cls, onBroken = () => {}) {
    const letter = () => el('span', { class: cls, 'aria-hidden': 'true', text: [...(name || '?')][0] })
    if (!src) return letter()
    const image = el('img', { class: `${cls} pic`, src, alt: '', decoding: 'async', draggable: 'false' })
    image.addEventListener('error', () => { broken.add(src.split('/').pop()); image.replaceWith(letter()); onBroken() }, { once: true })
    return image
  }

  /** The list read again. → whether the open chat's picture is another now. */
  async function load() {
    const before = of(getChat())
    list = await api('/api/personas').catch(() => list)
    broken.clear()
    return of(getChat()) !== before
  }

  /** Writes a persona's and a chat's (each left out: stays). → what puts both back. */
  async function write({ persona, chat }) {
    const back = {}
    if (persona) {
      back.persona = { id: persona.id, avatar: list.items.find(item => item.id === persona.id)?.avatar ?? '' }
      list = (await api(`/api/personas/${persona.id}`, { method: 'PUT', body: { avatar: persona.avatar } })).list
      listChanged(list)
    }
    if (chat) {
      back.chat = { id: chat.id, avatar: chat.was ?? '' }
      chatChanged(chat.id, await api(`/api/chats/${chat.id}`, { method: 'PUT', body: { avatar: chat.avatar } }))
    }
    redraw()
    return back
  }
  async function save(change, said) {
    const back = await write(change)
    const undone = { ...back, ...(back.chat ? { chat: { ...back.chat, was: change.chat.avatar } } : {}) }
    toast(said, 6000, { action: { text: t`撤销`, run: guard(async () => { await write(undone); toast(t`头像已换回来`) }) } })
  }

  /** A square cut out of a picture → a data URL, or null when not wanted after all. */
  async function cut(source) {
    const { cropImage } = await import('/crop.js')
    const src = typeof source === 'string' ? source : URL.createObjectURL(source)
    try {
      const image = await readImage(src)
      const rect = await cropImage(src, { aspect: 1, round: true, start: await headFrame(src, image), title: t`裁切头像` })
      if (!rect) return null
      const side = Math.min(SIDE, Math.max(64, Math.round(rect.w)))
      const canvas = Object.assign(document.createElement('canvas'), { width: side, height: side })
      const context = canvas.getContext('2d')
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, rect.x, rect.y, rect.w, rect.h, 0, 0, side, side)
      // A browser that cannot write WebP gives a PNG.
      return canvas.toDataURL('image/webp', 0.9)
    } finally {
      if (src !== source) URL.revokeObjectURL(src)
    }
  }

  const pickFile = () => new Promise(resolve => {
    const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp,image/gif' })
    input.addEventListener('change', () => resolve(input.files[0] ?? null))
    input.addEventListener('cancel', () => resolve(null))
    input.click()
  })

  /**
   * The window: for a chat (`chat`: every chat of its persona, or this one alone), or for a persona by its id
   * (`personaId`, 你的角色), which has no choice of where.
   */
  async function open({ chat = null, personaId = '' } = {}) {
    if (!list) await load()
    const persona = personaId ? list?.items.find(item => item.id === personaId) : personaOf(chat)
    if (!persona) throw new Error(t`你的角色和文风要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`)
    let recent = (await api('/api/avatars')).pictures
    const name = chat?.names?.user || labelOf(persona)
    const own = chat?.avatar ?? ''
    const saved = own ? (own === NO_AVATAR ? '' : own) : persona.avatar ?? ''
    const first = own ? 'chat' : 'persona'
    let file = saved
    let scope = first
    let all = false
    const everyChat = list.items.length > 1 ? t`用在「${labelOf(persona)}」的所有对话` : t`用在所有对话`

    const dialog = el('dialog', { class: 'dialog avatar-dialog', 'aria-label': t`我的头像` })
    const face = el('div', { class: 'avatar-now' })
    const where = el('p', { class: 'muted small' })
    const again = el('div', { class: 'avatar-recent' })
    const letterButton = el('button', { type: 'button', class: 'btn small ghost', text: t`不用图片`, onclick: () => choose('') })

    const choose = next => { file = next; draw() }
    function draw() {
      face.replaceChildren(picture(srcOf(file), name, 'face avatar-big', draw))
      where.textContent = file !== saved ? t`还没保存`
        : file && !srcOf(file) ? t`这张图不在这台设备上了，重新选一张`
        : own ? t`现在用的是这个对话单独设的`
          : file ? (chat && list.items.length > 1 ? t`现在用的是「${labelOf(persona)}」的头像` : t`现在用的就是这张`)
            : t`还没有图片，显示名字的第一个字`
      letterButton.hidden = !file
      const offered = all ? recent : recent.slice(0, RECENT)
      again.replaceChildren(...(recent.length ? [
        el('p', { class: 'muted small', text: t`最近用过` }),
        el('div', { class: 'avatar-row' }, offered.map((one, i) => el('button', {
          type: 'button', class: 'avatar-pick', 'aria-pressed': String(one === file), 'aria-label': t`最近用过的第 ${i + 1} 张`, onclick: () => choose(one),
        }, [picture(srcOf(one), name, 'face')]))),
        offered.length < recent.length ? el('button', { type: 'button', class: 'btn small ghost', text: t`全部 ${recent.length} 张`, onclick: () => { all = true; draw() } }) : null,
        recent.includes(file) ? el('button', { type: 'button', class: 'btn small ghost', text: t`删掉选中的这张`, onclick: guard(forget) }) : null,
      ].filter(Boolean) : []))
    }

    /** One of the recent ones gone from this device; its bytes kept until 撤销 is past. */
    async function forget() {
      const gone = file
      const data = await fetch(`/api/avatars/${gone}`).then(answer => (answer.ok ? answer.blob() : null)).catch(() => null)
      const address = data && await new Promise(done => { const reader = new FileReader(); reader.onload = () => done(reader.result); reader.onerror = () => done(null); reader.readAsDataURL(data) })
      await api(`/api/avatars/${gone}`, { method: 'DELETE' })
      recent = recent.filter(one => one !== gone)
      broken.add(gone)
      choose(gone === saved ? '' : saved)
      redraw()
      toast(t`已删掉这张图，用着它的地方改显示名字的第一个字`, 6000, address ? { action: { text: t`撤销`, run: guard(async () => {
        await api('/api/avatars', { method: 'POST', body: { image: address } })
        broken.delete(gone)
        recent = (await api('/api/avatars')).pictures
        choose(gone)
        redraw()
      }) } } : {})
    }

    async function take(source) {
      const image = source && await cut(source)
      if (!image || !dialog.open) return
      const made = (await api('/api/avatars', { method: 'POST', body: { image } })).file
      broken.delete(made)
      recent = [made, ...recent.filter(one => one !== made)]
      choose(made)
    }
    async function fromGallery() {
      const chosen = await pickPicture(chat?.cardId ?? '')
      await take(chosen?.src ?? chosen?.image)
    }

    const keep = guard(async () => {
      if (file === saved && scope === first) return dialog.close()
      if (scope === 'chat') await save({ chat: { id: chat.id, avatar: file || NO_AVATAR, was: own } }, t`这个对话的头像已换好`)
      // The chat it is chosen in shows it too: its own, if it had one, gives way.
      else await save({ persona: { id: persona.id, avatar: file }, ...(own ? { chat: { id: chat.id, avatar: '', was: own } } : {}) }, t`头像已换好`)
      dialog.close()
    })
    const follow = guard(async () => {
      await save({ chat: { id: chat.id, avatar: '', was: own } }, t`这个对话不再单独设头像`)
      dialog.close()
    })

    const radio = (value, text, hint) => el('label', { class: 'check-row avatar-scope' }, [
      el('input', { type: 'radio', name: 'avatar-scope', value, checked: scope === value, onchange: () => { scope = value } }),
      el('span', {}, [text, hint ? el('span', { class: 'muted small', text: hint }) : null].filter(Boolean)),
    ])
    dialog.append(el('form', { method: 'dialog', class: 'avatar-form' }, [
      el('h2', { text: chat ? t`我的头像` : t`「${labelOf(persona)}」的头像` }),
      el('div', { class: 'avatar-top' }, [face, el('div', { class: 'avatar-ways' }, [
        where,
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'btn small', text: t`上传图片…`, onclick: guard(async () => take(await pickFile())) }),
          el('button', { type: 'button', class: 'btn small', text: t`从图库选…`, onclick: guard(fromGallery) }),
          letterButton,
        ]),
      ])]),
      again,
      chat ? el('div', { class: 'avatar-scopes', role: 'radiogroup', 'aria-label': t`用在哪里` }, [
        radio('persona', everyChat, t`单独设过的对话不变`),
        radio('chat', t`只用在这个对话`),
        own ? el('button', { type: 'button', class: 'btn small ghost', text: t`不再单独设，和其他对话一样`, onclick: follow }) : null,
      ].filter(Boolean)) : null,
      el('p', { class: 'muted small', text: t`只显示在你的消息旁边，不发给模型，不多花钱。` }),
      el('div', { class: 'row end' }, [
        el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: () => dialog.close() }),
        el('button', { type: 'button', class: 'btn primary', text: t`保存`, onclick: keep }),
      ]),
    ].filter(Boolean)))
    dialog.addEventListener('close', () => dialog.remove())
    draw()
    document.body.append(dialog)
    dialog.showModal()
  }

  return {
    load, of, open: guard(open),
    /** The personas saved elsewhere on this page (你的角色). */
    setList: next => { list = next },
    /** A persona's picture or letter, for 你的角色. */
    faceOf: (item, cls) => picture(srcOf(item.avatar), labelOf(item), cls),
    hasPicture: item => Boolean(srcOf(item.avatar)),
    /** The player's face at the head of a message, a click on it opening the window; null for a one-character name with no picture. */
    messageFace(chat) {
      const src = of(chat)
      const name = chat.names.user ?? ''
      if (!src && [...name].length < 2) return null
      return el('button', { type: 'button', class: 'face-button', title: t`换我的头像`, 'aria-label': t`换我的头像`, onclick: () => guard(open)({ chat: getChat() }) }, [picture(src, name, 'face user')])
    },
  }
}
