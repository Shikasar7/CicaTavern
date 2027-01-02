// @ts-check
// 卡的文件 (the card's ⋯): what a card's own interface and scripts take by name, for whoever makes the card: 界面图
// (CicaTavern.assetUrl({ image })) and 附带文件 (assetUrl({ file }): a model, a motion, a sound). Put in, called something
// else, taken out, one by one; each change is saved as it is made. The same things come and go with a card pack
// (server/card-pack.mjs). Loaded when first opened.
import { t } from '/i18n.js'
import { sizeText } from '/card-pack.js'
import { MAX_FILE_BYTES, MAX_FILES_BYTES, cleanFileName } from '/shared/card-files.js'
import { MAX_IMAGE_BYTES, cleanImageName, imageList } from '/shared/card-images.js'

const PICTURE = /\.(png|jpe?g|webp)$/i
/** 'maid.final.glb' → ['maid.final', 'glb']; a name without an ending has ''. @param {string} name */
const split = name => {
  const at = name.lastIndexOf('.')
  return at > 0 ? [name.slice(0, at), name.slice(at + 1).toLowerCase()] : [name, '']
}
/** @param {File} file @returns {Promise<string>} */
const dataUrl = file => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(String(reader.result))
  reader.onerror = () => reject(reader.error)
  reader.readAsDataURL(file)
})

/**
 * @param {{ api: any, el: any, toast: any, guard: any, copyText: (text: string) => Promise<void>, changed: () => void }} deps - changed(): called once
 *   the window is closed, when something was changed in it.
 * @param {{ id: string, name: string }} card
 */
export async function openCardFiles({ api, el, toast, guard, copyText, changed }, card) {
  const at = `/api/cards/${card.id}`
  const [read, seen] = await Promise.all([api(`${at}/files`), api(`${at}/images`)])
  /** @type {{ name: string, file: string, size: number, type: string }[]} */
  let files = read.files
  /** @type {{ name: string, file: string }[]} */
  let pictures = imageList(seen.images)
  let touched = false
  const fileRows = el('div', { class: 'card-files-rows' })
  const pictureRows = el('div', { class: 'card-files-pictures' })
  const room = el('span', { class: 'muted small' })
  const busy = el('p', { class: 'hint', role: 'status', hidden: true })

  /** Its name, to be written over: saved when left; put back when it cannot be one. */
  const nameBox = (/** @type {string} */ name, /** @type {(value: unknown) => string} */ clean, /** @type {(to: string) => Promise<void>} */ save) => {
    const box = el('input', { type: 'text', class: 'card-files-name', value: name, 'aria-label': t`「${name}」的名字`, title: t`卡里的代码按这个名字取它` })
    box.addEventListener('change', guard(async () => {
      const to = clean(box.value)
      if (!to || to === name) {
        box.value = name
        return
      }
      try {
        await save(to)
      } catch (error) {
        box.value = name
        throw error
      }
    }))
    box.addEventListener('keydown', (/** @type {KeyboardEvent} */ event) => {
      if (event.key !== 'Enter') return
      event.preventDefault()
      box.blur()
    })
    return box
  }
  const copyButton = (/** @type {string} */ code) => el('button', { type: 'button', class: 'btn small ghost', text: t`复制写法`, title: code, onclick: guard(async () => {
    await copyText(code)
    toast(t`已复制：${code}`)
  }) })
  const gone = (/** @type {string} */ name, /** @type {() => Promise<void>} */ run) => el('button', { type: 'button', class: 'btn small ghost', text: '×', title: t`删掉`, 'aria-label': t`删掉「${name}」`, onclick: guard(async () => {
    if (!confirm(t`删掉「${name}」？卡里用到它的地方会取不到。`)) return
    await run()
  }) })

  function draw() {
    const used = [...new Map(files.map(one => [one.file, one.size])).values()].reduce((sum, size) => sum + size, 0)
    room.textContent = files.length ? t`${files.length} 个，${sizeText(used)}（最多 ${sizeText(MAX_FILES_BYTES)}）` : ''
    fileRows.replaceChildren(...(files.length ? files.map(one => el('div', { class: 'card-files-row' }, [
      nameBox(one.name, cleanFileName, async to => took(await api(`${at}/files/rename`, { method: 'POST', body: { from: one.name, to } }))),
      el('span', { class: 'card-files-kind', text: `.${split(one.file)[1]}` }),
      el('span', { class: 'card-pack-size', text: sizeText(one.size) }),
      copyButton(`CicaTavern.assetUrl({ file: ${quoted(one.name)} })`),
      gone(one.name, async () => took(await api(`${at}/files/${encodeURIComponent(one.name)}`, { method: 'DELETE' }))),
    ])) : [el('p', { class: 'hint', text: t`还没有。模型、动作、声音、字体、表格都行，每个最多 ${sizeText(MAX_FILE_BYTES)}。` })]))
    pictureRows.replaceChildren(...(pictures.length ? pictures.map(one => el('div', { class: 'card-files-row' }, [
      el('img', { class: 'card-files-thumb', src: `/api/images/${card.id}/${one.file}`, alt: '', loading: 'lazy' }),
      nameBox(one.name, cleanImageName, async to => saw(await api(`${at}/images/rename`, { method: 'POST', body: { from: one.name, to } }))),
      copyButton(`CicaTavern.assetUrl({ image: ${quoted(one.name)} })`),
      gone(one.name, async () => saw(await api(`${at}/images/${encodeURIComponent(one.name)}`, { method: 'DELETE' }))),
    ])) : [el('p', { class: 'hint', text: t`还没有。物品图标、横幅、三维贴图放这里，PNG、JPG、WebP，每张最多 ${sizeText(MAX_IMAGE_BYTES)}。` })]))
  }
  const quoted = (/** @type {string} */ name) => `'${name.replace(/'/g, "\\'")}'`
  const took = (/** @type {{ files: typeof files }} */ answer) => {
    files = answer.files
    touched = true
    draw()
  }
  const saw = (/** @type {{ images: Record<string, string> }} */ answer) => {
    pictures = imageList(answer.images)
    touched = true
    draw()
  }

  /**
   * Files picked or dropped, one after another: a picture is 界面图 (`as`: what the button pressed says), anything else
   * 附带文件. One of a name that is there takes its place. What did not go in is said with why, the rest is in.
   */
  async function add(/** @type {File[]} */ list, as = '') {
    /** @type {string[]} */
    const failed = []
    let done = 0
    for (const file of list) {
      busy.hidden = false
      busy.textContent = t`正在添加「${file.name}」（${done + 1}/${list.length}）…`
      try {
        const [base, ext] = split(file.name)
        if (as ? as === 'image' : PICTURE.test(file.name)) {
          if (file.size > MAX_IMAGE_BYTES) throw new Error(t`图片太大了（12 MB 以内）`)
          saw(await api(`${at}/images`, { method: 'PUT', body: { name: cleanImageName(base), image: await dataUrl(file) } }))
        } else {
          if (file.size > MAX_FILE_BYTES) throw new Error(t`太大了，每个最多 ${sizeText(MAX_FILE_BYTES)}`)
          const res = await fetch(`${at}/files?name=${encodeURIComponent(cleanFileName(base))}&ext=${encodeURIComponent(ext)}`, { method: 'PUT', headers: { 'content-type': 'application/octet-stream', 'x-agent-tavern': '1' }, body: file })
          const answer = await res.json().catch(() => ({}))
          if (!res.ok) throw new Error(answer.error || t`请求失败（${res.status}）`)
          took(answer)
        }
        done++
      } catch (error) {
        failed.push(t`${file.name}：${/** @type {Error} */ (error).message}`)
      }
    }
    busy.hidden = true
    if (failed.length) toast(t`有 ${failed.length} 个没加上。${failed.slice(0, 3).join(t`；`)}`, 9000)
    else if (done) toast(t`加好了 ${done} 个`)
  }
  const picker = (/** @type {string} */ as, /** @type {string} */ accept) => {
    const input = el('input', { type: 'file', multiple: true, hidden: true, ...(accept ? { accept } : {}) })
    input.addEventListener('change', guard(async () => {
      const list = [...input.files]
      input.value = ''
      await add(list, as)
    }))
    return input
  }
  const [fileInput, pictureInput] = [picker('file', ''), picker('image', 'image/png,image/jpeg,image/webp')]

  const dialog = el('dialog', { class: 'dialog card-files', 'aria-label': t`卡的文件` }, [
    el('form', { method: 'dialog' }, [
      el('h2', { text: t`「${card.name}」的文件` }),
      el('p', { class: 'muted small', text: t`给自己做卡的人用：卡的界面和脚本按名字取这里的文件。选文件，或者直接拖进来；同名的会换掉旧的。改动马上保存，重新打开对话后生效。` }),
      busy,
      el('div', { class: 'row between' }, [el('h3', { text: t`附带文件` }), el('span', { class: 'row' }, [room, el('button', { type: 'button', class: 'btn small', text: t`添加文件…`, onclick: () => fileInput.click() })])]),
      fileRows,
      el('div', { class: 'row between' }, [el('h3', { text: t`界面图` }), el('button', { type: 'button', class: 'btn small', text: t`添加图片…`, onclick: () => pictureInput.click() })]),
      pictureRows,
      el('div', { class: 'row end' }, [el('button', { class: 'btn primary', text: t`完成` })]),
      fileInput, pictureInput,
    ]),
  ])
  const carries = (/** @type {DragEvent} */ event) => [...(event.dataTransfer?.types ?? [])].includes('Files')
  dialog.addEventListener('dragover', (/** @type {DragEvent} */ event) => {
    if (!carries(event)) return
    event.preventDefault()
    dialog.classList.add('dropping')
  })
  dialog.addEventListener('dragleave', (/** @type {DragEvent} */ event) => {
    if (!dialog.contains(/** @type {Node | null} */ (event.relatedTarget))) dialog.classList.remove('dropping')
  })
  dialog.addEventListener('drop', guard(async (/** @type {DragEvent} */ event) => {
    dialog.classList.remove('dropping')
    if (!carries(event)) return
    event.preventDefault()
    event.stopPropagation()
    await add([...(event.dataTransfer?.files ?? [])])
  }))
  dialog.addEventListener('close', () => {
    dialog.remove()
    if (touched) changed()
  })
  draw()
  document.body.append(dialog)
  dialog.showModal()
}
