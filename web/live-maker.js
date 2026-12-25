// 立绘微动 made in the app (plans/33): the 「微动」 button of each 立绘, 表情, 动作 and outfit in the visual novel's 立绘 page
// and the 换装间, and its dialog. What it makes is what scripts/sprite-live-assets.py makes for a card (plans/32): a
// depth map and a mask of what sways, worked out from the cut-out's outline on this device (web/shared/live-make.js, in
// a worker), and the eyes closed and half closed, the head and shoulders edited by the player's 画图方式
// (server/media.mjs editEyes) and only the eyes pasted back. A run is a job of the pictures' queue (web/vn.js enqueue's
// run), so it waits its turn, shows its steps and can be cancelled; the dialog plays the result with the stage's own
// renderer.
import { t } from '/i18n.js'
import { HEAD_SIDE, liveOp } from '/shared/live-make.js'
import { cutOut } from '/shared/cutout.js'
import { picturesOf } from '/shared/closet.js'
import { liveOf, liveUrls } from '/shared/sprite-live.js'
import { createSpriteLive } from '/sprite-live.js'

// The picture is read at most this high (a 立绘's file is usually 1280–1536).
const WORK_SIDE = 1600
// Depth and sway are smooth: worked out (and kept) at most this high.
const MAP_SIDE = 640

const BACKEND_NAMES = { openai: 'OpenAI', gemini: 'Gemini', comfy: 'ComfyUI', novelai: 'NovelAI', sdwebui: 'SD WebUI', codex: 'Codex' }
const WHY_TEXT = {
  unchanged: t`改出来的图眼睛没变`,
  'too-much': t`改出来的图和原图差太多（像是重画了一张）`,
  'one-eye': t`只找到一只眼睛变了`,
  'not-eyes': t`变的地方不像两只眼睛`,
  'too-big': t`变的地方太大，不像眼睛`,
  'too-small': t`变的地方太小，不像眼睛`,
}
const KIND_TEXT = { sprite: t`立绘`, face: t`表情`, outfit: t`衣服`, dressed: t`表情` }
// 眨眼 or not, as last chosen in the dialog (this device only).
const STILL_KEY = 'cicatavern.liveStill'
function readStill() {
  try {
    return localStorage.getItem(STILL_KEY) === '1'
  } catch {
    return false
  }
}
function writeStill(value) {
  try {
    localStorage.setItem(STILL_KEY, value ? '1' : '0')
  } catch {}
}

// ─── Sums off the page ───────────────────────────────────────────────

let worker = null
let asked = 0
const waiting = new Map()

/** One of live-make.js's sums, in the worker (or here, where a worker cannot start). */
function compute(op, args) {
  if (worker === null) {
    try {
      worker = new Worker('/live-make-worker.js', { type: 'module' })
      worker.onmessage = ({ data }) => {
        const job = waiting.get(data.id)
        if (!job) return
        waiting.delete(data.id)
        if (data.error) job.reject(new Error(data.error))
        else job.resolve(data.result)
      }
      worker.onerror = () => {
        // A worker that cannot load (an old WebView): every sum from now on here instead.
        worker = false
        for (const job of waiting.values()) job.reject(new Error('worker failed'))
        waiting.clear()
      }
    } catch {
      worker = false
    }
  }
  if (!worker) return new Promise(resolve => setTimeout(resolve, 0)).then(() => liveOp(op, args))
  const id = ++asked
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    worker.postMessage({ id, op, args })
  }).catch(error => {
    if (error.message !== 'worker failed') throw error
    return liveOp(op, args)
  })
}

// ─── Pictures in and out ─────────────────────────────────────────────

async function decode(source) {
  const blob = source instanceof Blob ? source : await fetch(source).then(res => (res.ok ? res.blob() : Promise.reject(new Error(t`读不到这张图（${res.status}）`))))
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob)
    } catch {}
  }
  const url = URL.createObjectURL(blob)
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image()
      image.onload = () => resolve(image)
      image.onerror = () => reject(new Error(t`这不是能读的图片`))
      image.src = url
    })
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

/**
 * Which picture a target is, out of the sprites view: { record, base } (shared/closet.js pictureOf's `base`: the picture
 * whose depth and sway it borrows; null for one with an outline of its own: the 立绘, an outfit, a 动作).
 * @param target - { entryId, kind, key }: 'sprite'; 'face' (key: one of the app's, or the id of one the player added);
 *   'outfit' (key: its id); 'dressed' (key: `<outfit's id>:<face>`).
 */
export function targetPicture(view, { entryId, kind, key = '' }) {
  const has = picturesOf(view, entryId)
  if (kind === 'sprite') return { record: has.sprite, base: null }
  if (kind === 'outfit') return { record: has.outfits[key] ?? null, base: null }
  const [outfit, face] = kind === 'dressed' ? key.split(':') : ['', key]
  const pose = has.moods.find(mood => mood.id === face)?.kind === 'pose'
  const record = kind === 'dressed' ? has.dressed[outfit]?.[face] : has.faces[face] ?? has.own[face]
  return { record: record ?? null, base: pose ? null : (kind === 'dressed' ? has.outfits[outfit] : has.sprite) ?? null }
}

const sizeOf = picture => ({ width: picture.naturalWidth ?? picture.width, height: picture.naturalHeight ?? picture.height })

/** A picture's pixels at width × height. */
function pixelsOf(picture, width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.drawImage(picture, 0, 0, width, height)
  return context.getImageData(0, 0, width, height)
}

/**
 * A 立绘 file as the sums take it: at most WORK_SIDE high, its plain background cut away as the stage does (a file
 * already cut out stays as it is). → { rgba, width, height } or an error the player can read.
 */
const read = new Map()
function readSprite(url) {
  if (!read.has(url)) {
    read.set(url, (async () => {
      const picture = await decode(url)
      const size = sizeOf(picture)
      const k = Math.min(1, WORK_SIDE / size.height)
      const width = Math.max(1, Math.round(size.width * k))
      const height = Math.max(1, Math.round(size.height * k))
      const image = pixelsOf(picture, width, height)
      picture.close?.()
      const cut = cutOut(image)
      if (!cut.ok) throw new Error(t`这张图的背景不是纯色，抠不出人物，做不了微动`)
      return { rgba: image.data, width, height }
    })().catch(error => {
      read.delete(url)
      throw error
    }))
    // Only the last few: they are big.
    while (read.size > 3) read.delete(read.keys().next().value)
  }
  return read.get(url)
}

function canvasOf(rgba, width, height) {
  const canvas = Object.assign(document.createElement('canvas'), { width, height })
  const data = rgba instanceof Uint8ClampedArray ? rgba : new Uint8ClampedArray(rgba.buffer ?? rgba)
  canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0)
  return canvas
}

/** A byte a pixel as a PNG data URL: grey (depth) or red only (the sway mask's R). */
function bytesToPng(bytes, width, height, red = false) {
  const rgba = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < bytes.length; i++) {
    rgba[i * 4] = bytes[i]
    rgba[i * 4 + 1] = red ? 0 : bytes[i]
    rgba[i * 4 + 2] = red ? 0 : bytes[i]
    rgba[i * 4 + 3] = 255
  }
  return canvasOf(rgba, width, height).toDataURL('image/png')
}

/**
 * A blink frame as a WebP (a PNG where WebP cannot be written: Safari), with the 立绘's own transparency: the stage
 * finds the eyes by where the two differ, and a frame flattened on white would differ all round the outline once
 * shrunk (its edge mixed with white, the 立绘's with nothing), so it would never blink.
 */
function frameToData(rgba, width, height) {
  const canvas = canvasOf(rgba, width, height)
  const webp = canvas.toDataURL('image/webp', 0.92)
  return webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png')
}

/** Fetch JSON from the app, cancelled with `signal`. */
async function post(url, body, signal, method = 'POST') {
  const res = await fetch(url, { method, headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' }, body: JSON.stringify(body), signal })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(data.error || t`请求失败（${res.status}）`)
  return data
}

// ─── Making them ─────────────────────────────────────────────────────

/**
 * Make a picture's extra pictures and save them. What to make: `outline` (depth and sway), `eyes` (closed and half
 * closed, by the 画图方式 `choice`), `still` (no blinking: what blinked goes). → { view (the sprites view), made,
 * failed: { closed?, half? } why each eye edit gave nothing }.
 * @param target - { cardId, entryId, kind, key, file }
 */
export async function makeLive(target, { outline = true, eyes = true, still = false, box = null, choice = {} } = {}, signal, report = () => {}) {
  const { cardId, entryId, kind, key, file } = target
  report(t`读图`)
  const sprite = await readSprite(`/api/sprites/${cardId}/${file}`)
  const { rgba, width, height } = sprite
  // `file`: the picture these were made from; the server refuses them if the slot holds another one by now.
  const body = { kind, key, file }
  const made = []
  const failed = {}
  if (outline) {
    report(t`算深度和摆动`)
    const k = Math.min(1, MAP_SIDE / height)
    const w = Math.max(1, Math.round(width * k))
    const h = Math.max(1, Math.round(height * k))
    const small = k < 1 ? scaled(rgba, width, height, w, h) : rgba
    const { depth, sway } = await compute('outline', { rgba: small, width: w, height: h })
    body.depth = bytesToPng(depth, w, h)
    body.mask = bytesToPng(sway, w, h, true)
    made.push('depth', 'mask')
  }
  if (still) {
    body.blink = null
    body.half = null
  } else if (eyes) {
    const head = box ?? (await compute('headBox', { rgba, width, height }))
    report(t`截头和肩`)
    const { image: crop } = await compute('crop', { rgba, width, height, box: head, side: HEAD_SIDE })
    const cropUrl = canvasOf(crop, HEAD_SIDE, HEAD_SIDE).toDataURL('image/png')
    for (const [state, part, label] of [['closed', 'blink', t`改闭眼`], ['half', 'half', t`改半闭眼`]]) {
      if (signal?.aborted) throw new Error(t`已取消`)
      // Without new shut eyes no new half-shut ones are asked for: the pair made before (if any) stays as it was.
      if (state === 'half' && !body.blink) break
      report(label)
      try {
        const answer = await post(`/api/cards/${cardId}/sprites/${entryId}/live/eyes`, { kind, key, state, crop: cropUrl, choice }, signal)
        const picture = await decode(answer.image)
        const size = sizeOf(picture)
        const edited = pixelsOf(picture, size.width, size.height).data
        picture.close?.()
        report(t`贴回眼睛`)
        const result = await compute('eyes', { rgba, width, height, box: head, edited, ew: size.width, eh: size.height })
        // An edit that gave nothing leaves the part out of the request (missing = kept): a frame that worked
        // before is not lost to a timeout or a bad edit now. Only 不眨眼 (still) or 删除微动 clears them.
        if (!result.ok) {
          failed[state] = WHY_TEXT[result.why] ?? result.why
          continue
        }
        body[part] = frameToData(result.image, width, height)
        made.push(part)
      } catch (error) {
        if (signal?.aborted) throw error
        failed[state] = error.message
      }
    }
  }
  if (signal?.aborted) throw new Error(t`已取消`)
  report(t`保存`)
  const view = await post(`/api/cards/${cardId}/sprites/${entryId}/live`, body, signal, 'PUT')
  return { view, made, failed }
}

/** RGBA scaled down on a canvas (quick; the sums need no more). */
function scaled(rgba, width, height, w, h) {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const context = canvas.getContext('2d', { willReadFrequently: true })
  context.imageSmoothingQuality = 'high'
  context.drawImage(canvasOf(rgba, width, height), 0, 0, w, h)
  return context.getImageData(0, 0, w, h).data
}

// ─── The button and the dialog ───────────────────────────────────────

/**
 * @param deps - { api, el, toast, guard, enqueue(cardId, job) (the pictures' queue), jobOf(cardId) (the one running,
 *   { key, step, started, controller }), queued(cardId, key), pickDraw (the 画图方式 picker), cut(url) (the stage's
 *   cut-out: an object URL), frameOf(src) (how it was cut), sprites(cardId) (the current sprites view), saved(cardId,
 *   view) (a new view to take), viewPicture }
 */
export function initLiveMaker(deps) {
  const { api, el, toast, guard } = deps
  // The player's own head box for a picture this time the page is open: file → box.
  const boxes = new Map()
  // The last run of each: key → { ok, message, failed }.
  const results = new Map()
  let player = null
  const renderer = () => {
    if (!player) player = createSpriteLive({ setting: () => true, paused: () => !open?.dialog.open, parts: () => deps.parts?.() })
    return player
  }
  let open = null

  const keyOf = target => `live:${target.entryId}:${target.kind}:${target.key || '-'}`

  /** What a record has: { depth, mask, blink, half } true/false (a 表情 counts what it borrows). */
  function has(target) {
    const { record, base } = targetPicture(deps.sprites(target.cardId) ?? {}, target)
    const live = liveOf(target.kind, record, base) ?? {}
    const own = record?.live ?? {}
    return { depth: Boolean(live.depth), mask: Boolean(live.mask), blink: Boolean(own.blink), half: Boolean(own.half), borrowed: Boolean(base) && !own.depth && Boolean(live.depth) }
  }

  const recordOf = (view, target) => targetPicture(view, target).record
  /** A 表情 only changes the face: it is made from the picture it was drawn on, in the usual clothes or in an outfit. A 动作 stands on its own. */
  const isExpression = target => (target.kind === 'face' || target.kind === 'dressed') && picturesOf(deps.sprites(target.cardId) ?? {}, target.entryId).moods.find(mood => mood.id === target.key.split(':').pop())?.kind !== 'pose'

  /** The 「微动」 button: dots for what there is (depth, sway, blink). */
  function button(target, { small = false } = {}) {
    const there = has(target)
    const dots = [there.depth, there.mask, there.blink].map(on => (on ? '●' : '○')).join('')
    const busy = deps.jobOf(target.cardId)?.key === keyOf(target) || deps.queued(target.cardId, keyOf(target))
    const b = el('button', { type: 'button', class: `btn small live-btn${small ? ' tiny' : ''}`, title: t`立绘微动：呼吸、眨眼、发丝衣带轻摆。点开生成或预览（三个点：深度、摆动、眨眼）` }, [
      el('span', { text: busy ? t`微动…` : t`微动` }),
      small ? null : el('span', { class: 'live-dots', 'aria-hidden': 'true', text: dots }),
    ])
    b.addEventListener('click', guard(() => openDialog(target)))
    return b
  }

  /** Queue a run (the dialog's buttons). */
  function start(target, options, label) {
    const key = keyOf(target)
    results.delete(key)
    const queuedNow = deps.enqueue(target.cardId, {
      key,
      label,
      run: async (signal, report) => {
        try {
          // The picture as it is when its turn comes (it may have been drawn again meanwhile).
          const record = recordOf(deps.sprites(target.cardId) ?? {}, target)
          if (!record) throw new Error(t`这张图不在了`)
          const out = await makeLive({ ...target, file: record.file }, options, signal, report)
          results.set(key, { ok: true, ...out })
          return out
        } catch (error) {
          results.set(key, { ok: false, message: signal?.aborted ? t`取消了` : error.message })
          throw error
        }
      },
      done: out => {
        deps.saved(target.cardId, out.view)
        const fails = Object.entries(out.failed)
        if (fails.length) toast(t`${label}：${fails.map(([state, why]) => t`${state === 'half' ? t`半闭眼` : t`闭眼`}没做成（${why}）`).join(t`；`)}`, 8000)
        open?.refresh()
      },
    })
    if (!queuedNow) toast(t`已经在做了`)
    open?.refresh()
  }

  // ─── The dialog ──────────────────────────────────────────────────

  async function openDialog(target) {
    open?.dialog.close()
    const fileUrl = () => {
      const record = recordOf(deps.sprites(target.cardId) ?? {}, target)
      return record ? `/api/sprites/${target.cardId}/${record.file}` : ''
    }
    const title = [target.name, target.kind === 'sprite' ? '' : target.label || KIND_TEXT[target.kind]].filter(Boolean).join(' · ')
    const dialog = el('dialog', { class: 'dialog live-maker', 'aria-label': t`立绘微动` })
    const stage = el('div', { class: 'lm-stage' }, [el('span', { class: 'muted small', text: t`读图…` })])
    const hasLine = el('p', { class: 'lm-has small' })
    const eyesRow = el('div', { class: 'lm-eyes' })
    const pickBox = el('div', { class: 'lm-pick' })
    const boxHint = el('p', { class: 'hint small' })
    const backendLine = el('p', { class: 'lm-backend small' })
    // 做眨眼 with a 画图方式 that cannot edit a picture: why there will be no blinking, and the two ways to have it.
    const editNote = el('div', { class: 'lm-edit-note small', role: 'note', hidden: true })
    const costLine = el('p', { class: 'lm-cost hint small' })
    const statusLine = el('div', { class: 'lm-status small', 'aria-live': 'polite' })
    // 眨眼 or not: blinking costs two edits of the picture; without it the 立绘 still breathes, sways and has depth.
    // The choice is remembered for the next one (this device).
    const still = { checked: readStill() }
    const blinkSeg = el('div', { class: 'seg lm-blink-seg', role: 'group', 'aria-label': t`眨眼` })
    const blinkPart = el('div', { class: 'lm-blink-part' })
    const buttons = el('div', { class: 'row lm-actions' })
    const isFace = isExpression(target)
    let choice = {}
    let choiceLabel = ''
    let edits = null
    let sprite = null
    let box = null
    let shownLive = ''
    let canvasOnStage = null

    dialog.append(
      el('h2', { text: t`${title} · 立绘微动` }),
      el('div', { class: 'lm-body' }, [
        stage,
        el('div', { class: 'lm-side' }, [
          hasLine,
          isFace
            ? el('p', { class: 'hint small', text: target.kind === 'dressed' ? t`这个表情和这一套的立绘是同一个姿势，深度和摆动借那张的；表情自己的眨眼下一版再做（笑眯眼、哭的眼睛不一样）。` : t`表情和立绘是同一个姿势，深度和摆动借立绘的；表情自己的眨眼下一版再做（笑眯眼、哭的眼睛不一样）。` })
            : el('div', { class: 'lm-eyes-wrap' }, [
              el('div', { class: 'lm-blink-row' }, [el('span', { class: 'small', text: t`眨眼` }), blinkSeg]),
              editNote,
              el('h3', { text: t`眼睛：睁开 · 半闭 · 闭上` }),
              eyesRow,
              blinkPart,
            ]),
          costLine,
          statusLine,
        ]),
      ]),
      buttons,
    )
    document.body.append(dialog)

    const close = () => dialog.close()
    dialog.addEventListener('close', () => {
      clearInterval(timer)
      if (canvasOnStage) player?.release(canvasOnStage)
      dialog.remove()
      if (open?.dialog === dialog) open = null
    })

    // ─── What there is, played ─────────────────────────────────────
    async function drawStage() {
      const { record, base } = targetPicture(deps.sprites(target.cardId) ?? {}, target)
      if (!record) return stage.replaceChildren(el('p', { class: 'muted small', text: t`这张图不在了` }))
      const live = liveOf(target.kind, record, base)
      const signature = JSON.stringify([record.file, live])
      if (signature === shownLive) return
      shownLive = signature
      // Closed meanwhile, or a newer drawing asked for: this one is not shown (a live canvas gives its WebGL context back).
      const stale = () => !dialog.isConnected || shownLive !== signature
      const src = await deps.cut(`/api/sprites/${target.cardId}/${record.file}`)
      if (stale()) return
      if (!src) return stage.replaceChildren(el('p', { class: 'muted small', text: t`这张图抠不出人物，做不了微动` }))
      const urls = liveUrls(target.cardId, live)
      const live2 = urls ? await renderer().picture(src, urls, deps.frameOf(src)) : null
      if (stale()) {
        if (live2) player.release(live2)
        return
      }
      if (canvasOnStage) player.release(canvasOnStage)
      canvasOnStage = live2
      const shown = live2 ?? el('img', { src, alt: '', class: 'breathing' })
      const note = live2 ? null : el('p', { class: 'hint small', text: !urls ? t`还没有微动：舞台上只有整张轻轻呼吸。` : renderer().mode() === 'off' ? t`系统开了「减弱动态效果」，这里不动。` : t`这台设备不用 WebGL 播放，舞台上只有整张轻轻呼吸。` })
      stage.replaceChildren(shown, note ?? '')
      drawEyes(record)
    }

    // ─── Open, half and shut eyes, side by side ────────────────────
    async function drawEyes(record) {
      if (isFace) return
      const live = record.live ?? {}
      // Round the eyes: the head sits 40% down the box (headBox), the eyes about there.
      const region = box && sprite ? { x: box.x + box.side * 0.22, y: box.y + box.side * 0.4 - box.side * 0.56 * 135 / 192 / 2, w: box.side * 0.56, h: box.side * 0.56 * 135 / 192 } : null
      const cell = async (file, label, state = '') => {
        const canvas = el('canvas', { class: 'lm-eye', width: 192, height: 135 })
        // 半闭 and 闭上 can come from the player too: the same 立绘 with only the eyes changed (drawn elsewhere).
        const upload = state ? el('button', { type: 'button', class: 'btn small ghost lm-eye-up', text: file ? t`换一张` : t`上传`, title: state === 'half' ? t`上传这张立绘半闭眼的样子：同一张图，只有眼睛不一样` : t`上传这张立绘闭上眼的样子：同一张图，只有眼睛不一样` }) : null
        upload?.addEventListener('click', guard(() => uploadEyes(state)))
        const figure = el('div', { class: 'lm-eye-cell' }, [canvas, el('span', { class: 'small', text: label }), upload ?? ''])
        if (!file || !region) {
          canvas.classList.add('lm-none')
          return figure
        }
        try {
          const picture = await decode(`/api/sprites/${target.cardId}/${file}`)
          const size = sizeOf(picture)
          const k = size.width / sprite.width
          const context = canvas.getContext('2d')
          context.fillStyle = '#fff'
          context.fillRect(0, 0, canvas.width, canvas.height)
          // The whole picture scaled and moved, so a region past its edge shows white there rather than stretching.
          const scale = canvas.width / (region.w * k)
          context.drawImage(picture, -region.x * k * scale, -region.y * k * scale, size.width * scale, size.height * scale)
          picture.close?.()
        } catch {
          canvas.classList.add('lm-none')
        }
        return figure
      }
      eyesRow.replaceChildren(...(await Promise.all([cell(record.file, t`睁开`), cell(live.half, live.half ? t`半闭` : t`半闭（没有）`, 'half'), cell(live.blink, live.blink ? t`闭上` : t`闭上（没有）`, 'closed')])))
    }

    /**
     * 半闭 or 闭上 from the player's own picture: the same 立绘 with the eyes changed (drawn in another app, or by a
     * 画图方式 elsewhere). Only the eyes are taken from it, as from an edit: the head box cut from both, the two eyes
     * found where they differ and pasted onto the 立绘; a picture of another size or pose is turned down with why.
     */
    async function uploadEyes(state) {
      if (!sprite || !box) throw new Error(t`还在读图，等一下再传`)
      const file = await new Promise(resolve => {
        const input = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp' })
        input.addEventListener('change', () => resolve(input.files[0] ?? null))
        input.click()
      })
      if (!file) return
      const record = recordOf(deps.sprites(target.cardId) ?? {}, target)
      if (!record) throw new Error(t`这张图不在了`)
      const picture = await decode(file)
      const size = sizeOf(picture)
      if (Math.abs(size.width / size.height - sprite.width / sprite.height) > 0.02) {
        picture.close?.()
        throw new Error(t`这张图和立绘的长宽比例不一样：要上传同一张立绘、只改了眼睛的图`)
      }
      const whole = pixelsOf(picture, sprite.width, sprite.height)
      picture.close?.()
      // As the 立绘 was read: its plain background cut away (one already cut out stays as it is).
      cutOut(whole)
      const { image: edited } = await compute('crop', { rgba: whole.data, width: sprite.width, height: sprite.height, box, side: HEAD_SIDE })
      const result = await compute('eyes', { rgba: sprite.rgba, width: sprite.width, height: sprite.height, box, edited, ew: HEAD_SIDE, eh: HEAD_SIDE })
      if (!result.ok) throw new Error(t`没用上这张图：${WHY_TEXT[result.why] ?? result.why}。要同一张立绘，只有眼睛不一样；眼睛不在框里的话先挪一下框`)
      const part = state === 'half' ? 'half' : 'blink'
      const view = await api(`/api/cards/${target.cardId}/sprites/${target.entryId}/live`, { method: 'PUT', body: { kind: target.kind, key: target.key, file: record.file, [part]: frameToData(result.image, sprite.width, sprite.height) } })
      deps.saved(target.cardId, view)
      shownLive = ''
      toast(state === 'half' ? t`半闭眼用上了` : t`闭眼用上了`)
      refresh()
    }

    // ─── The head box: drawn over a small copy of the picture, dragged and resized ─────
    function drawPick() {
      if (isFace || !sprite) return
      const height = 200
      const k = height / sprite.height
      const width = Math.round(sprite.width * k)
      const thumb = el('canvas', { width, height, class: 'lm-thumb' })
      thumb.getContext('2d').drawImage(canvasOf(sprite.rgba, sprite.width, sprite.height), 0, 0, width, height)
      const frame = el('div', { class: 'lm-frame', title: t`拖动挪位置，拖右下角改大小` })
      const grip = el('span', { class: 'lm-grip', 'aria-hidden': 'true' })
      frame.append(grip)
      const place = () => {
        frame.style.left = `${box.x * k}px`
        frame.style.top = `${box.y * k}px`
        frame.style.width = frame.style.height = `${box.side * k}px`
      }
      let drag = null
      frame.addEventListener('pointerdown', event => {
        event.preventDefault()
        frame.setPointerCapture(event.pointerId)
        drag = { x: event.clientX, y: event.clientY, box: { ...box }, resize: event.target === grip }
      })
      frame.addEventListener('pointermove', event => {
        if (!drag) return
        const dx = (event.clientX - drag.x) / k
        const dy = (event.clientY - drag.y) / k
        const limit = Math.min(sprite.width, sprite.height)
        box = drag.resize
          ? { ...drag.box, side: Math.round(Math.min(limit, Math.max(limit * 0.15, drag.box.side + Math.max(dx, dy)))) }
          : { ...drag.box, x: Math.round(Math.min(sprite.width - drag.box.side * 0.3, Math.max(-drag.box.side * 0.7, drag.box.x + dx))), y: Math.round(Math.min(sprite.height - drag.box.side * 0.3, Math.max(-drag.box.side * 0.3, drag.box.y + dy))) }
        place()
      })
      const drop = () => {
        if (!drag) return
        drag = null
        boxes.set(fileUrl(), box)
        boxHint.textContent = t`框是你挪过的；只重做眨眼时按这个框截。`
        drawEyes(recordOf(deps.sprites(target.cardId) ?? {}, target) ?? {})
      }
      frame.addEventListener('pointerup', drop)
      frame.addEventListener('pointercancel', drop)
      place()
      const reset = el('button', { type: 'button', class: 'btn small ghost', text: t`自动找`, title: t`按脸的位置重新找` })
      reset.addEventListener('click', guard(async () => {
        boxes.delete(fileUrl())
        box = await compute('headBox', { rgba: sprite.rgba, width: sprite.width, height: sprite.height })
        boxHint.textContent = boxNote(box)
        place()
        drawEyes(recordOf(deps.sprites(target.cardId) ?? {}, target) ?? {})
      }))
      pickBox.replaceChildren(el('div', { class: 'lm-thumb-wrap', style: `width:${width}px;height:${height}px` }, [thumb, frame]), reset)
    }

    const boxNote = found => (found.head?.sure === false ? t`没认出脸，框是按身形估的：看一下眼睛在不在框里，不在就拖过去。` : t`按脸找的；眼睛要在框的中上部，不对就拖动。`)

    // ─── How the eyes are edited, and what it costs ────────────────
    const pickEditor = guard(async () => {
      const picked = await deps.pickDraw({ title: t`用什么改眼睛`, action: t`用这个`, note: t`要能照着图改的：OpenAI 兼容（含 Grok）、Gemini、工作流里有参考图的 ComfyUI、本机 Codex。` })
      if (!picked) return
      choice = picked.body ?? {}
      choiceLabel = picked.label ?? ''
      await readBackend()
    })

    async function readBackend() {
      try {
        edits = await api('/api/media/draws-from-picture', { method: 'POST', body: choice })
      } catch {
        edits = { editsPicture: false, backend: '' }
      }
      const name = choiceLabel || [BACKEND_NAMES[edits.backend] || edits.backend || t`（没有设置）`, edits.model].filter(Boolean).join(' · ')
      backendLine.replaceChildren(
        el('span', { text: choiceLabel ? t`改眼睛用：${name}（只这一次）` : t`改眼睛用：${name}（设置里的生图方案）` }),
        deps.pickDraw ? (() => {
          const b = el('button', { type: 'button', class: 'btn small ghost', text: t`换…` })
          b.addEventListener('click', pickEditor)
          return b
        })() : '',
      )
      drawBlinkSeg()
      drawButtons()
    }

    function cost(eyes) {
      const outlineNote = t`深度和摆动在这台设备上按轮廓算，几秒，不花钱。`
      if (isFace) return outlineNote
      if (still.checked || !eyes) return has(target).blink && still.checked ? t`不眨眼：${outlineNote}现在的闭眼图会删掉。` : t`不眨眼：${outlineNote}`
      if (!edits?.editsPicture) return t`这次只做呼吸、轻摆和立体感（眨眼见上面）。${outlineNote}`
      const name = choiceLabel || BACKEND_NAMES[edits.backend] || edits.backend
      return t`眨眼要用 ${name} 改 2 次图（闭眼、半闭眼各一次），每次最多 3 分钟，没回来重试一次。${outlineNote}`
    }

    function drawButtons() {
      const there = has(target)
      const running = deps.jobOf(target.cardId)
      const mine = running?.key === keyOf(target)
      const queued = deps.queued(target.cardId, keyOf(target))
      const canEdit = Boolean(edits?.editsPicture) && !isFace
      const blinking = canEdit && !still.checked
      const make = el('button', { type: 'button', class: 'btn primary', text: isFace ? (there.depth && !there.borrowed ? t`重新生成` : t`生成`) : blinking ? (there.depth ? t`重新生成（带眨眼）` : t`生成（带眨眼）`) : there.depth ? t`重新生成（不眨眼）` : t`生成（不眨眼）`, disabled: mine || queued || !sprite })
      // 不眨眼 asked for: closed eyes made before go too (they would still blink). Not asked, only the edit unavailable: kept.
      make.addEventListener('click', guard(() => start(target, { outline: true, eyes: blinking, still: !isFace && still.checked, box, choice }, t`${title}的微动`)))
      const eyesOnly = isFace || still.checked ? null : el('button', { type: 'button', class: 'btn', text: t`只重做眨眼`, disabled: mine || queued || !sprite || !canEdit, title: canEdit ? t`深度和摆动不动，只用框里的头和肩重新改闭眼、半闭眼` : t`现在的画图方式不能照着图改` })
      eyesOnly?.addEventListener('click', guard(() => start(target, { outline: false, eyes: true, box, choice }, t`${title}的眨眼`)))
      const any = Object.values(recordOf(deps.sprites(target.cardId) ?? {}, target)?.live ?? {}).length > 0
      const remove = el('button', { type: 'button', class: 'btn danger', text: t`删除微动`, disabled: !any || mine })
      remove.addEventListener('click', guard(async () => {
        if (!confirm(t`删除这张图的微动附加图（深度、摆动、闭眼、半闭眼）？立绘本身不受影响。`)) return
        const view = await api(`/api/cards/${target.cardId}/sprites/${target.entryId}/live`, { method: 'PUT', body: { kind: target.kind, key: target.key, depth: null, blink: null, half: null, mask: null, mouth: null } })
        deps.saved(target.cardId, view)
        shownLive = ''
        refresh()
      }))
      buttons.replaceChildren(make, eyesOnly ?? '', remove, el('span', { class: 'grow' }), el('button', { type: 'button', class: 'btn ghost', text: t`关闭`, onclick: close }))
      costLine.textContent = cost(true)
    }

    let shownStatus = ''
    let clock = null
    function drawStatus() {
      const key = keyOf(target)
      const running = deps.jobOf(target.cardId)
      const mine = running?.key === key ? running : null
      const queued = deps.queued(target.cardId, key)
      const result = results.get(key)
      const seconds = mine ? Math.round((Date.now() - mine.started) / 1000) : 0
      // Built again only when something changed (the seconds are written in place), so 取消 stays clickable.
      const signature = JSON.stringify([Boolean(mine), mine?.step, queued, result?.ok, result?.message])
      if (signature === shownStatus) {
        if (clock) clock.textContent = t`${seconds} 秒`
        return
      }
      shownStatus = signature
      clock = null
      let parts = []
      if (mine) {
        clock = el('span', { class: 'hint', text: t`${seconds} 秒` })
        const stop = el('button', { type: 'button', class: 'btn small ghost', text: t`取消` })
        stop.addEventListener('click', () => mine.controller.abort())
        parts = [el('span', { class: 'vn-library-spin', 'aria-hidden': 'true' }), el('span', { text: t`正在做：${mine.step || t`准备`}` }), clock, stop]
      } else if (queued) {
        parts = [el('span', { text: t`排着队，前面的图画完就做` })]
      } else if (result && !result.ok) {
        parts = [el('span', { class: 'bad', text: t`没做成：${result.message}` })]
      } else if (result) {
        const fails = Object.entries(result.failed ?? {})
        parts = [el('span', { class: fails.length ? 'warn' : 'ok', text: fails.length ? t`做好了，但${fails.map(([state, why]) => t`${state === 'half' ? t`半闭眼` : t`闭眼`}没做成（${why}）`).join(t`；`)}。可以挪一下框，或换一种画图方式再「只重做眨眼」。` : t`做好了。` })]
      }
      statusLine.replaceChildren(...parts)
      drawButtons()
    }

    function refresh() {
      const there = has(target)
      const words = [there.depth && (there.borrowed ? t`深度（借立绘的）` : t`深度`), there.mask && (there.borrowed ? t`摆动（借立绘的）` : t`摆动`), there.blink && t`闭眼`, there.half && t`半闭眼`].filter(Boolean)
      hasLine.textContent = words.length ? t`已有：${words.join(t`、`)}` : t`还没有微动附加图。`
      drawButtons()
      drawStatus()
      drawStage().catch(error => console.warn('live preview', error))
    }

    const timer = setInterval(() => {
      if (!dialog.open) return
      const before = shownLive
      drawStatus()
      // A run finished while the dialog was open: what it made, played.
      if (before === shownLive) drawStage().catch(() => {})
    }, 1000)
    blinkPart.append(el('h3', { text: t`改眼睛时截的「头和肩」` }), pickBox, boxHint, backendLine)
    function drawBlinkSeg() {
      const canEdit = Boolean(edits?.editsPicture)
      const options = [
        [false, t`做眨眼`, canEdit ? t`用画图方式把头和肩改 2 次（闭眼、半闭眼）` : t`现在的画图方式不能照着图改`],
        [true, t`不眨眼`, t`只做呼吸、轻摆和立体感，不改图、不花钱；眼睛被面具、面纱、刘海挡着的人也选这个`],
      ]
      // 做眨眼 stays pressable with a 画图方式 that cannot edit (a phone shows no tooltip; a greyed button looked broken):
      // pressed, it says why and offers the other 画图方式 and the upload.
      const off = still.checked
      blinkSeg.replaceChildren(...options.map(([value, text, title]) => {
        const b = el('button', { type: 'button', text, title, 'aria-pressed': String(off === value) })
        b.addEventListener('click', () => {
          still.checked = value
          writeStill(value)
          drawBlinkSeg()
          drawButtons()
        })
        return b
      }))
      // Not blinking: what only blinking needs is out of the way.
      blinkPart.hidden = off
      const cannot = !off && edits && !canEdit
      editNote.hidden = !cannot
      if (cannot) {
        // An images API is named with its model: the same API may edit with another one.
        const name = choiceLabel || [BACKEND_NAMES[edits.backend] || edits.backend || t`（没有设置）`, edits.model].filter(Boolean).join(' · ')
        editNote.replaceChildren(
          el('p', { text: t`现在的画图方式（${name}）不能照着图改眼睛，所以「生成」只做呼吸、轻摆和立体感。要眨眼，二选一：` }),
          el('ul', {}, [
            el('li', { text: t`换一种能照着图改的画图方式（OpenAI 兼容含 Grok、Gemini、工作流里有参考图的 ComfyUI、本机 Codex），只这次用，不改设置；` }),
            el('li', { text: t`或者自己上传：在别的软件里把这张立绘改成半闭眼、闭眼，点下面「半闭」「闭上」的「上传」。` }),
          ]),
          deps.pickDraw ? (() => {
            const b = el('button', { type: 'button', class: 'btn small primary', text: t`换一种画图方式…` })
            b.addEventListener('click', pickEditor)
            return b
          })() : '',
        )
      }
    }
    drawBlinkSeg()

    open = { dialog, refresh: () => refresh() }
    dialog.showModal()
    refresh()
    readBackend()
    try {
      sprite = await readSprite(fileUrl())
      box = boxes.get(fileUrl()) ?? (await compute('headBox', { rgba: sprite.rgba, width: sprite.width, height: sprite.height }))
      boxHint.textContent = boxes.has(fileUrl()) ? t`框是你挪过的；只重做眨眼时按这个框截。` : boxNote(box)
      drawPick()
      drawButtons()
      drawEyes(recordOf(deps.sprites(target.cardId) ?? {}, target) ?? {})
    } catch (error) {
      statusLine.replaceChildren(el('span', { class: 'bad', text: error.message }))
    }
  }

  return { button, open: openDialog, make: makeLive }
}
