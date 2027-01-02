// Pictures and sound for a reply, on demand. Nothing here enters the model's
// context, so prompt caching is unaffected.
// - Image prompt: a helper model (a provider model, never the subscription)
//   describes the scene from the reply, the card's looks and the scene variables.
// - Image: an OpenAI-compatible images endpoint of a provider (e.g. a local
//   grok2api), optionally with the card's avatar as reference, or a ComfyUI
//   workflow with {{prompt}} / {{negative}} / {{seed}} / {{width}} / {{height}}
//   / {{reference}} placeholders (imported as SillyTavern's %prompt% and so
//   on, see checkWorkflow), or NovelAI's image API (its persistent
//   token kept server-side in novelai.json, never sent to the page).
// - Voice: the sources in voice/: a provider's /audio/speech or Bailian's
//   Qwen-Audio-TTS, Fish Audio and MiniMax and MOSS with the user's own key, or a voice service speaking the xiaoya
//   bridge's protocol (the local bridge on this machine's own install, nothing
//   by default elsewhere); proxied so a phone on the LAN can play it, cached
//   by source + model + voice + text. Browser voices (Web Speech) never reach
//   the server.
// - Voice input (语音输入): a recording turned into text for the input box
//   (voice/listen.mjs); the audio is never kept.
import { createHash, randomInt } from 'node:crypto'
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'
import path from 'node:path'
import { DIRECT_HOSTS, complete, fetchBytes, geminiSafety, googleRequest, isProviderRef, postJson, providerError, providerRequest, refLabel, resolveRef, unreadReply, withCode } from './providers.mjs'
import { placeDraftRequest, parsePlaceDraft, placesInBooks } from './places.mjs'
import { chatMaterial, cleanFrame, cleanLora, cleanRoster, cleanStrength, countTags, draftMaterial, mergeDrafts, rosterBatches, flattenFrame, frameFormat, isFramePrompt, isRosterId, keptBeside, leadOf, lookWordsRequest, naiCharacters, parseFrame, parseLookWords, parseRosterChat, parseRosterDraft, parseWardrobeDraft, rosterBrief, rosterChatRequest, rosterDraftRequest, withSomeone, wardrobeDraftRequest } from './roster.mjs'
import { forStoriesOnly } from './story-session.mjs'
import { httpError, newId } from './store.mjs'
import { naiReference } from './nai-reference.mjs'
import { imageKind } from './appearance.mjs'
import { blockRequest } from './blockwords.mjs'
import { toolNote, withToolNote } from './context.mjs'
import { FISH_MODELS, GEMINI_TTS_GONE, GEMINI_TTS_MODELS, isMediaModel, isSpeechModel, plainAddress, plainModel, plainText } from '../web/shared/voice-models.js'
import { KEYED, cleanVoiceKey, cleanVoiceList, createVoices } from './voice/index.mjs'
import { DEFAULT_LISTEN, cleanListen, createListen, readAudio } from './voice/listen.mjs'
import { msg } from './i18n.mjs'
import { HISTORY_DEFAULT, cleanKeep, madeAt } from './draw-history.mjs'
import { EXPRESSION_LOOK, MOOD_ID, expressionRequest, parseExpressionLabels } from '../web/shared/stage.js'
import { MOODS_MAX, MOOD_TAGS_MAX, cleanMoodName } from '../web/shared/closet.js'
import { GEMINI_IMAGE_MODELS, IMAGE_PRESET_KEYS, IMAGE_URL_PROVIDER, MAX_ANCHOR, drawsWithWorkflow, imagePresetOf, liveGeminiImageModel } from '../web/shared/draw.js'
import { dress, keepClothes, pathToNode, takeClothes, wearOn } from './wear.mjs'
import { DECOR_SLOTS } from '../web/shared/status.js'
import { EYE_PROMPTS } from '../web/shared/live-make.js'

// 画装饰图: what each slot asks for around the look's own words. The clear ones on plain white, which the page cuts away.
const DECOR_FRAMES = {
  texture: 'A seamless, tileable background texture that fills the whole square evenly: no objects, no figures, no text, no border, nothing in the middle that stands out.',
  corner: 'A single decorative corner ornament filling the top-left corner, isolated on a flat, clean, pure white background with nothing else on it: no text, no figures.',
  divider: 'A single thin horizontal ornamental divider running across the middle from edge to edge, isolated on a flat, clean, pure white background with nothing else on it: no text, no figures.',
  emblem: 'A single small emblem or crest in the middle, isolated on a flat, clean, pure white background with nothing else on it: no text, no letters, no figures.',
}

/** 画装饰图's prompt: the slot's frame and the look's own words (what it is made of, its colors and motif). */
export function decorPrompt(slot, words = '') {
  const own = String(words ?? '').replace(/\s+/g, ' ').trim().slice(0, 600)
  return [DECOR_FRAMES[slot] ?? DECOR_FRAMES.emblem, own || 'Elegant, finely drawn, in muted colors.'].join(' ')
}

export const DEFAULT_MEDIA = Object.freeze({
  helperModel: '', // provider ref that writes image prompts; empty = the chat's model when it is a provider
  promptSource: 'helper', // 'helper': a short standalone request; 'chat': asked at the end of the conversation (cache hits)
  imageBackend: 'openai', // 'openai' | 'gemini' | 'comfy' | 'sdwebui' | 'novelai'
  imageProvider: '', // provider id whose base URL serves /images/generations; IMAGE_URL_PROVIDER: imageUrl instead
  imageUrl: '', // 手动填地址: an images API that is no provider (written to /v1); its key in image-keys.json, by address
  imageModel: '',
  imageShape: 'square', // 'square' | 'portrait' | 'landscape'; pixel size per backend (imageSize)
  // 尺寸: 'auto' each 画图方式's usual size (PIXELS), 'onemp' every one within about a megapixel (paid relays charge
  // for more), 'custom' the sizes in imageSizes. Every picture of a shape is drawn at it: 立绘 portrait, 背景 landscape.
  imageSizeMode: 'auto',
  imageSizes: Object.freeze({ square: '1024x1024', portrait: '832x1216', landscape: '1216x832' }),
  imageReference: false, // send the card avatar through /images/edits
  imageEditModel: '', // model for /images/edits; empty = imageModel (some gateways split generate and edit models)
  promptStyle: 'natural', // 'natural' sentences or comma-separated 'tags' (SD-style workflows)
  imageCount: 1, // 一次画几张: how many pictures a reply gets at once, 1-4 (IMAGE_COUNT_MAX), each of its own moment
  promptDetail: 'standard', // 提示词详细程度: how long the helper writes it, 'brief' | 'standard' | 'detailed' | 'full' (PROMPT_LENGTH)
  promptRules: '', // 写提示词的额外要求, every card's (a card adds its own, DEFAULT_CARD_MEDIA): told to whoever writes a picture's prompt
  comfyUrl: 'http://127.0.0.1:8188',
  // ComfyUI's 简单模式: no workflow imported, one built from the model picked (simpleWorkflow).
  comfyMode: 'workflow', // 'workflow' (the imported one) | 'simple'
  comfyTemplate: 'checkpoint', // 'checkpoint' (SD 1.5, SDXL…) | 'unet' (a diffusion model with its text encoder and VAE apart: Flux, Krea 2, Qwen-Image…)
  comfyModel: '', // a file in ComfyUI's checkpoints, or in diffusion_models for 'unet'
  comfyClip: '', // 'unet': the text encoder, and a second one (Flux's clip_l) or ''
  comfyClip2: '',
  comfyClipType: '', // 'unet': CLIPLoader's type; '' = told from the model's name (clipTypeOf)
  comfyVae: '', // '' = the checkpoint's own (needed for 'unet')
  comfySteps: 24,
  comfyCfg: 6,
  // ComfyUI's 负面提示词, either mode: into %negative_prompt% where the workflow has it, else after the text of its own negative.
  comfyNegative: '',
  comfySampler: 'euler',
  comfyScheduler: 'normal',
  // The imported workflow's tag (workflowTag): set by the server when one is imported. A 生图方案 keeps it, and
  // switching to the plan brings that workflow back from comfy-workflows/ (http.mjs PUT /api/media/settings).
  comfyWorkflowTag: '',
  geminiImageProvider: '', // a provider with Google's key: Gemini's own image models (generateContent)
  geminiImageModel: GEMINI_IMAGE_MODELS[0],
  geminiReference: true, // cast members in the frame with a reference picture: sent along, so the faces stay
  sdUrl: 'http://127.0.0.1:7860', // Stable Diffusion WebUI / Forge, started with --api
  sdSteps: 28,
  sdCfg: 6,
  sdSampler: 'Euler a',
  sdNegative: 'lowres, bad anatomy, bad hands, text, error, missing fingers, worst quality, low quality, jpeg artifacts, signature, watermark, blurry',
  naiModel: 'nai-diffusion-5-full',
  naiQuality: 'very aesthetic, masterpiece, no text', // appended to every NovelAI prompt
  naiReference: true, // a frame with one cast member who has a reference picture: drawn by it (+5 Anlas)
  naiRefFidelity: 0.8, // V4.5 only
  naiRefStrength: 1, // V5 only: 0 to 5
  naiRefStyle: false, // also take the reference picture's drawing style
  naiV5Empty: 'v45', // V5 allowance used up: 'v45' draws with V4.5 (free on Opus), 'anlas' spends Anlas on V5
  naiNegative: 'lowres, artistic error, scan artifacts, worst quality, bad quality, jpeg artifacts, multiple views, very displeasing, too many watermarks, negative space, blank page',
  ttsUrl: 'http://127.0.0.1:8765', // external voice service (voice/bridge.mjs)
  ttsProvider: '', // provider id whose /audio/speech reads (voices openai:<id>:<voice>)
  ttsModel: 'gpt-4o-mini-tts',
  ttsVoices: Object.freeze([]), // [{ id, name }]; none listed = the model's usual voices
  fishModel: 's3-pro',
  fishVoices: Object.freeze([]), // reference_id + name (voices fish:<id>)
  minimaxModel: 'speech-2.8-hd',
  minimaxRegion: 'cn', // 'cn' 国内站 | 'intl' 国际站
  minimaxVoices: Object.freeze([]), // none listed = MiniMax's system voices
  mossModel: 'moss-tts-1.5-flash',
  mossVoices: Object.freeze([]), // none listed = some voices of the MOSS Create library
  qwenTtsProvider: '', // a provider on Alibaba Cloud Bailian (the 通义千问 template): Qwen-Audio-TTS (voices qwen:<id>)
  qwenTtsModel: 'qwen-audio-3.1-tts-plus',
  qwenTtsVoices: Object.freeze([]), // none listed = the qwen-audio-3.1 system voices
  geminiTtsProvider: '', // a provider with Google's key: Gemini's speech models (voices gemini:<name>)
  geminiTtsModel: GEMINI_TTS_MODELS[0],
  geminiTtsVoices: Object.freeze([]), // none listed = Gemini's prebuilt voices
  defaultVoice: '', // 默认对白音色: read with for a card that has no dialogue voice of its own; '' = the bridge's current one, else the browser's
  defaultVoiceAsked: Object.freeze([]), // the sources already asked about it (the page's offer after 朗读来源 is set up): each is asked once
  localModels: Object.freeze({}), // the model picked for each of this install's own image backends (createMedia ownBackends), by id
  ...DEFAULT_LISTEN, // 语音输入: where a recording is turned into text (voice/listen.mjs)
  autoRead: false,
  autoImage: false,
  picturePlace: 'inline', // 配图放在: under the sentence it pictures, or ('end') under the reply
  drawHistory: HISTORY_DEFAULT, // 抽图历史: old pictures each place keeps when drawn again (draw-history.mjs), 0 = none
  imagePresets: Object.freeze([]), // 生图方案: [{ id, name, settings }], how pictures are drawn saved under a name (IMAGE_PRESET_KEYS)
  imagePresetUsed: '', // the plan last switched to: of two that read the same, it is the one 正在用 (currentImagePreset)
  // 我的画风: [{ id, name, style, negative }], 画师串 and the like kept once for every card (a card's 画风 picks one);
  // defaultStyle: the id of the one a card with no 画风 of its own is drawn with, '' = none.
  styleLibrary: Object.freeze([]),
  defaultStyle: '',
})

// 我的画风: at most this many, each its words at most as long as a card's 画风 (cleanCardMedia).
const MAX_STYLES = 50

/** 我的画风 as kept: a name and words each, ids unique. */
export function cleanStyleLibrary(list) {
  const seen = new Set()
  const out = []
  for (const item of (Array.isArray(list) ? list : []).slice(0, MAX_STYLES * 2)) {
    if (!item || typeof item !== 'object') continue
    const name = String(item.name ?? '').trim().slice(0, 40)
    const style = String(item.style ?? '').trim().slice(0, 1200)
    const negative = String(item.negative ?? '').trim().slice(0, 600)
    if (!name || (!style && !negative)) continue
    let id = typeof item.id === 'string' && /^[a-z0-9]{4,16}$/.test(item.id) ? item.id : ''
    while (!id || seen.has(id)) id = Math.random().toString(36).slice(2, 10)
    seen.add(id)
    out.push({ id, name, style, negative })
    if (out.length >= MAX_STYLES) break
  }
  return out
}

// 生图方案 (web/shared/draw.js IMAGE_PRESET_KEYS): at most this many.
const MAX_IMAGE_PRESETS = 20
export { IMAGE_PRESET_KEYS, imagePresetOf }

// loras: the card's 画风 LoRA, up to four (files in ComfyUI's models/loras, or the WebUI's), each with its trigger word and
// strength, on every picture of people (lorasFor). The first is also lora / loraTrigger / loraStrength, as builds before
// the list kept it. roster: the cast for pictures (roster.mjs); a lone member with a LoRA of their own has theirs on top.
// style / styleNegative: the card's look; NovelAI puts them on every picture of the card, ComfyUI and SD WebUI
// the style (styleFirst) and the negative after their own, the others get the style in the prompt (portraits and 立绘 too).
// promptRules: this card's 写提示词的额外要求, after every card's (media.promptRules).
export const DEFAULT_CARD_MEDIA = Object.freeze({ voice: '', narratorVoice: '', otherVoice: '', cardSelf: '', style: '', styleNegative: '', promptRules: '', lora: '', loraTrigger: '', loraStrength: 0.8, loras: [], roster: [] })
// 画风 LoRA a card may stack. More bleed into each other: each needs a lower strength.
export const MAX_STYLE_LORAS = 4
export const IMAGE_COUNT_MAX = 4
export const PROMPT_DETAILS = ['brief', 'standard', 'detailed', 'full']
const RULES_MAX = { media: 4000, card: 2000 }

const SIZE = /^(\d{3,4})x(\d{3,4})$/
const SHAPES = ['square', 'portrait', 'landscape']
// Images APIs (OpenAI gpt-image, grok2api) take only these three sizes; SDXL
// workflows want about one megapixel at its trained ratios.
// The pictures that may have a ComfyUI workflow of their own: 背景 and 立绘 (server createMedia drawingWorkflow).
export const WORKFLOW_PURPOSES = ['scene', 'sprite']

const PIXELS = {
  openai: { square: '1024x1024', portrait: '1024x1536', landscape: '1536x1024' },
  comfy: { square: '1024x1024', portrait: '832x1216', landscape: '1216x832' },
  sdwebui: { square: '1024x1024', portrait: '832x1216', landscape: '1216x832' },
  // All within Opus's free size (at most 1024×1024 pixels).
  novelai: { square: '1024x1024', portrait: '832x1216', landscape: '1216x832' },
}
export const IMAGE_BACKENDS = ['openai', 'gemini', 'comfy', 'sdwebui', 'novelai']
export const NAI_MODELS = ['nai-diffusion-5-full', 'nai-diffusion-5-curated', 'nai-diffusion-4-5-full', 'nai-diffusion-4-5-curated']

/**
 * The settings for one drawing with the 画图方式 and model picked for it
 * (web/draw-choice.js), nothing saved: `backend` one of IMAGE_BACKENDS ('' =
 * the saved one), `model` that method's model ('' = its saved one). ComfyUI and
 * SD WebUI draw with what they have loaded. A string is a NovelAI model, as
 * pages before the picker sent it. `backends`: the ones there are, this
 * install's own included (their model goes into localModels).
 */
export function withDrawChoice(media, choice = {}, backends = IMAGE_BACKENDS) {
  const { backend = '', model = '' } = typeof choice === 'string' ? { model: choice } : choice ?? {}
  const using = backends.includes(backend) ? backend : media.imageBackend
  const next = { ...media, imageBackend: using }
  const name = String(model ?? '').trim()
  if (!name) return next
  if (using === 'novelai') {
    if (!/^nai-diffusion-[a-z0-9-]{1,40}$/.test(name)) throw httpError(400, msg`NovelAI 模型名不对`)
    return { ...next, naiModel: name, naiModelPicked: true }
  }
  if (!isMediaModel(name)) throw httpError(400, msg`模型名不对：${name.slice(0, 60)}`)
  if (using === 'gemini') return { ...next, geminiImageModel: name.replace(/^models\//, '') }
  if (using === 'openai') return { ...next, imageModel: name }
  if (!IMAGE_BACKENDS.includes(using)) return { ...next, localModels: { ...media.localModels, [using]: name } }
  return next
}

/** A draw request's { backend, model } (or the old lone `model`), as withDrawChoice takes it. */
export function drawChoiceOf(body) {
  const pick = key => (typeof body?.[key] === 'string' ? body[key].trim().slice(0, 200) : '')
  return { backend: pick('backend'), model: pick('model') }
}

// MOSS-Image on the MOSI platform (api.mosi.cn): generations only, no edits.
const MOSS_IMAGE = /^moss-image/i

/**
 * The images API's answer format: gpt-image models always answer in base64 and
 * refuse to be asked, and take OpenAI's looser check (moderation: low, "less
 * restrictive filtering"; a relay that refuses the field is asked without it,
 * moderationRefused); MOSS-Image answers only with a link (b64_json is refused)
 * and puts a visible watermark on unless told not to.
 */
export const imageFormat = model => {
  const name = String(model ?? '')
  if (/^(openai\/)?(gpt-image|chatgpt-image)/i.test(name)) return { moderation: 'low' }
  if (MOSS_IMAGE.test(name)) return { response_format: 'url', output_watermark: { enabled: false } }
  return { response_format: 'b64_json' }
}

// A relay that does not know gpt-image's `moderation` field and says so; not a refusal by the check itself, which
// names moderation too ("moderation_blocked").
const MODERATION_FIELD = /(unknown|unrecognized|unsupported|unexpected|invalid|extra|not (supported|allowed|permitted)).{0,60}\bmoderation\b|\bmoderation\b.{0,60}(unknown|unrecognized|unsupported|unexpected|not (supported|allowed|permitted))/i
export const moderationRefused = error => [400, 422].includes(error?.providerStatus) && MODERATION_FIELD.test(error?.message ?? '')

/** Whether an images API model can take a reference picture (/images/edits). */
export const editsImages = model => !MOSS_IMAGE.test(String(model ?? ''))

export const SIZE_MODES = ['auto', 'onemp', 'custom']
// 自定义尺寸: each side in this range.
export const SIDE_MIN = 256
export const SIDE_MAX = 4096

/**
 * Pixel size for a backend and shape, as `media` says (imageSizeMode): the backend's usual one, about a megapixel,
 * or the size set for that shape.
 */
export function imageSize(backend, shape, media = null) {
  const at = SHAPES.includes(shape) ? shape : 'square'
  const mode = media?.imageSizeMode
  if (mode === 'custom' && SIZE.test(media.imageSizes?.[at] ?? '')) return media.imageSizes[at]
  if (mode === 'onemp') return PIXELS.comfy[at]
  return (PIXELS[backend] ?? PIXELS.openai)[at]
}

// Gemini's image models take an aspect ratio, not a size: these.
const GEMINI_RATIOS = ['1:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9']

/** Gemini's aspect ratio nearest the size `media` draws its shape at. */
export function aspectRatio(media) {
  const [width, height] = imageSize('openai', media?.imageShape, media).split('x').map(Number)
  const off = ratio => {
    const [w, h] = ratio.split(':').map(Number)
    return Math.abs(Math.log(w / h) - Math.log(width / height))
  }
  return GEMINI_RATIOS.reduce((best, ratio) => (off(ratio) < off(best) ? ratio : best))
}

/** 自定义尺寸 as kept: 'WxH' for each shape, a side SIDE_MIN–SIDE_MAX ('×', '*' and spaces taken too); a blank one the usual. */
export function cleanImageSizes(source, previous = DEFAULT_MEDIA.imageSizes) {
  const out = { ...DEFAULT_MEDIA.imageSizes, ...previous }
  for (const shape of SHAPES) {
    if (typeof source?.[shape] !== 'string') continue
    const text = source[shape].trim().toLowerCase().replace(/\s+/g, '').replace(/[×*]/g, 'x')
    if (!text) {
      out[shape] = DEFAULT_MEDIA.imageSizes[shape]
      continue
    }
    const match = SIZE.exec(text)
    const sides = match ? [Number(match[1]), Number(match[2])] : []
    if (!match || sides.some(n => n < SIDE_MIN || n > SIDE_MAX)) throw httpError(400, msg`尺寸要写成「宽x高」，比如 832x1216，每边 ${SIDE_MIN} 到 ${SIDE_MAX}：${source[shape].slice(0, 20)}`)
    out[shape] = `${sides[0]}x${sides[1]}`
  }
  return out
}

const shapeOfRatio = ratio => (ratio > 1.15 ? 'landscape' : ratio < 0.87 ? 'portrait' : 'square')

function shapeOf(size) {
  const match = SIZE.exec(String(size ?? '').trim())
  return match ? shapeOfRatio(Number(match[1]) / Number(match[2])) : null
}
const FILE = /^[\w-]{1,64}\.(png|jpg|jpeg|webp)$/

/** Defaults for an edition: only this machine's own install assumes the xiaoya bridge on 8765. */
export function mediaDefaults(features) {
  return features && !features.xiaoya ? Object.freeze({ ...DEFAULT_MEDIA, ttsUrl: '' }) : DEFAULT_MEDIA
}

/**
 * @param defaults - mediaDefaults() of the edition; an emptied address goes
 *   back to its default ('' = no voice service where none is assumed).
 * @param options.backends - the image backends there are: IMAGE_BACKENDS and this install's own.
 */
export function cleanMedia(input, previous = DEFAULT_MEDIA, defaults = DEFAULT_MEDIA, { backends = IMAGE_BACKENDS, refused = null } = {}) {
  const value = { ...defaults, ...previous }
  const source = input && typeof input === 'object' ? input : {}
  // One setting read: what is wrong with it is thrown, or with `refused` noted there, that one setting left as it was.
  const read = (field, run) => {
    try {
      run()
    } catch (error) {
      if (!refused || !error.status) throw error
      refused.push({ field, error: error.message })
    }
  }
  const text = (key, max = 200) => {
    if (typeof source[key] === 'string') value[key] = source[key].trim().slice(0, max)
  }
  text('helperModel')
  text('imageProvider', 40)
  if (typeof source.imageUrl === 'string') read('imageUrl', () => { value.imageUrl = cleanImageUrl(source.imageUrl) })
  text('imageModel')
  text('imageEditModel')
  if (backends.includes(source.imageBackend)) value.imageBackend = source.imageBackend
  // A backend this install no longer has (a saved setting read by another build): the default.
  if (!backends.includes(value.imageBackend)) value.imageBackend = DEFAULT_MEDIA.imageBackend
  if (source.localModels && typeof source.localModels === 'object' && !Array.isArray(source.localModels)) {
    value.localModels = { ...value.localModels }
    for (const [id, model] of Object.entries(source.localModels)) {
      if (!/^[a-z][\w-]{0,30}$/.test(id) || typeof model !== 'string') continue
      read(`localModel:${id}`, () => {
        const name = plainText(model)
        if (name && !isMediaModel(name)) throw httpError(400, msg`模型名不对：${name.slice(0, 60)}`)
        value.localModels[id] = name
      })
    }
  }
  text('geminiImageProvider', 40)
  text('geminiTtsProvider', 40)
  text('qwenTtsProvider', 40)
  // A 朗读来源's model, typed or picked; blank is the one offered first.
  const speechModel = (key, service, wrong) => {
    if (typeof source[key] !== 'string') return
    read(key, () => {
      const model = plainModel(source[key])
      if (model && !isSpeechModel(service, model)) throw httpError(400, wrong())
      value[key] = model || DEFAULT_MEDIA[key]
    })
  }
  speechModel('qwenTtsModel', 'qwen', () => msg`通义千问朗读模型名不对（例如 qwen-audio-3.1-tts-plus）`)
  for (const key of ['geminiImageModel', 'geminiTtsModel']) {
    if (typeof source[key] !== 'string') continue
    read(key, () => {
      const model = plainText(source[key]).replace(/^models\//, '')
      if (model && !isMediaModel(model)) throw httpError(400, msg`Gemini 模型名不对（例如 ${DEFAULT_MEDIA[key]}）`)
      value[key] = model || DEFAULT_MEDIA[key]
    })
  }
  // Turned off by Google: the model it names in their place.
  if (GEMINI_TTS_GONE.includes(value.geminiTtsModel)) value.geminiTtsModel = GEMINI_TTS_MODELS[0]
  if (value.geminiImageModel) value.geminiImageModel = liveGeminiImageModel(value.geminiImageModel)
  if (source.sdSteps !== undefined && Number.isFinite(Number(source.sdSteps))) value.sdSteps = Math.min(80, Math.max(1, Math.round(Number(source.sdSteps))))
  if (source.sdCfg !== undefined && Number.isFinite(Number(source.sdCfg))) value.sdCfg = Math.min(20, Math.max(1, Math.round(Number(source.sdCfg) * 10) / 10))
  if (typeof source.sdSampler === 'string') value.sdSampler = source.sdSampler.trim().slice(0, 60) || DEFAULT_MEDIA.sdSampler
  if (typeof source.sdNegative === 'string') value.sdNegative = source.sdNegative.trim().slice(0, 1500)
  if (typeof source.naiModel === 'string') {
    read('naiModel', () => {
      const model = source.naiModel.trim()
      if (!/^nai-diffusion-[a-z0-9-]{1,40}$/.test(model)) throw httpError(400, msg`NovelAI 模型名不对（例如 nai-diffusion-5-full）`)
      value.naiModel = model
    })
  }
  if (typeof source.naiRefFidelity === 'number' || typeof source.naiRefFidelity === 'string') {
    const fidelity = Number(source.naiRefFidelity)
    if (Number.isFinite(fidelity)) value.naiRefFidelity = Math.min(1, Math.max(0, Math.round(fidelity * 100) / 100))
  }
  if (typeof source.naiRefStrength === 'number' || typeof source.naiRefStrength === 'string') {
    const strength = Number(source.naiRefStrength)
    if (Number.isFinite(strength)) value.naiRefStrength = Math.min(5, Math.max(0, Math.round(strength * 100) / 100))
  }
  if (typeof source.naiQuality === 'string') value.naiQuality = source.naiQuality.trim().slice(0, 400)
  if (typeof source.naiNegative === 'string') value.naiNegative = source.naiNegative.trim().slice(0, 1500)
  // Settings saved before shapes existed carried a pixel size.
  if (previous?.imageSize && !SHAPES.includes(previous.imageShape)) value.imageShape = shapeOf(previous.imageSize) ?? 'square'
  if (!SHAPES.includes(value.imageShape)) value.imageShape = 'square'
  delete value.imageSize
  if (SHAPES.includes(source.imageShape)) value.imageShape = source.imageShape
  else if (shapeOf(source.imageSize)) value.imageShape = shapeOf(source.imageSize)
  if (SIZE_MODES.includes(source.imageSizeMode)) value.imageSizeMode = source.imageSizeMode
  if (!SIZE_MODES.includes(value.imageSizeMode)) value.imageSizeMode = DEFAULT_MEDIA.imageSizeMode
  if (source.imageSizes && typeof source.imageSizes === 'object' && !Array.isArray(source.imageSizes)) {
    for (const shape of SHAPES) read(`imageSize:${shape}`, () => { value.imageSizes = cleanImageSizes({ [shape]: source.imageSizes[shape] }, value.imageSizes) })
  }
  if (source.promptStyle === 'natural' || source.promptStyle === 'tags') value.promptStyle = source.promptStyle
  if (Number.isInteger(Number(source.imageCount)) && source.imageCount >= 1 && source.imageCount <= IMAGE_COUNT_MAX) value.imageCount = Number(source.imageCount)
  if (PROMPT_DETAILS.includes(source.promptDetail)) value.promptDetail = source.promptDetail
  if (typeof source.promptRules === 'string') value.promptRules = cleanRules(source.promptRules, RULES_MAX.media)
  if (source.promptSource === 'helper' || source.promptSource === 'chat') value.promptSource = source.promptSource
  for (const key of ['comfyUrl', 'sdUrl', 'ttsUrl']) {
    if (typeof source[key] !== 'string') continue
    read(key, () => {
      const url = plainAddress(source[key]).replace(/\/+$/, '')
      if (url && !/^https?:\/\/[^\s/]+(\/\S*)?$/.test(url)) throw httpError(400, msg`${{ comfyUrl: 'ComfyUI', sdUrl: 'SD WebUI' }[key] ?? msg`本地语音桥接`}地址不对`)
      value[key] = url || defaults[key]
    })
  }
  if (source.naiV5Empty === 'v45' || source.naiV5Empty === 'anlas') value.naiV5Empty = source.naiV5Empty
  if (source.comfyMode === 'workflow' || source.comfyMode === 'simple') value.comfyMode = source.comfyMode
  if (source.comfyTemplate === 'checkpoint' || source.comfyTemplate === 'unet') value.comfyTemplate = source.comfyTemplate
  for (const key of ['comfyModel', 'comfyClip', 'comfyClip2', 'comfyVae']) {
    if (typeof source[key] !== 'string') continue
    // ComfyUI's own file names, a subfolder in front at most.
    read(key, () => {
      const name = source[key].trim()
      if (name && (name.length > 300 || /\.\.|^[\\/]|[<>"|?*\u0000-\u001f]/.test(name))) throw httpError(400, msg`模型文件名不对：${name.slice(0, 60)}`)
      value[key] = name
    })
  }
  for (const key of ['comfyClipType', 'comfySampler', 'comfyScheduler']) {
    if (typeof source[key] !== 'string') continue
    read(key, () => {
      const name = source[key].trim()
      if (name && !/^[\w.+-]{1,60}$/.test(name)) throw httpError(400, msg`ComfyUI 的选项名不对：${name.slice(0, 60)}`)
      value[key] = name || (key === 'comfyClipType' ? '' : DEFAULT_MEDIA[key])
    })
  }
  if (source.comfySteps !== undefined && Number.isFinite(Number(source.comfySteps))) value.comfySteps = Math.min(150, Math.max(1, Math.round(Number(source.comfySteps))))
  if (source.comfyCfg !== undefined && Number.isFinite(Number(source.comfyCfg))) value.comfyCfg = Math.min(30, Math.max(0, Math.round(Number(source.comfyCfg) * 10) / 10))
  if (typeof source.comfyNegative === 'string') value.comfyNegative = source.comfyNegative.trim().slice(0, 1500)
  if (typeof source.comfyWorkflowTag === 'string' && /^(?:[0-9a-f]{12})?$/.test(source.comfyWorkflowTag)) value.comfyWorkflowTag = source.comfyWorkflowTag
  text('ttsProvider', 40)
  if (typeof source.ttsModel === 'string') {
    read('ttsModel', () => {
      const model = plainText(source.ttsModel)
      if (model && !isMediaModel(model)) throw httpError(400, msg`朗读模型名不对（例如 gpt-4o-mini-tts）`)
      value.ttsModel = model || DEFAULT_MEDIA.ttsModel
    })
  }
  speechModel('fishModel', 'fish', () => msg`Fish 模型名不对（例如 ${FISH_MODELS[0]}）`)
  speechModel('minimaxModel', 'minimax', () => msg`MiniMax 模型名不对（例如 speech-2.8-hd）`)
  if (source.minimaxRegion === 'cn' || source.minimaxRegion === 'intl') value.minimaxRegion = source.minimaxRegion
  speechModel('mossModel', 'moss', () => msg`MOSS 朗读模型名不对（例如 moss-tts-1.5-flash）`)
  if (source.picturePlace === 'inline' || source.picturePlace === 'end') value.picturePlace = source.picturePlace
  if (typeof source.imagePresetUsed === 'string') value.imagePresetUsed = /^[a-z0-9]{4,16}$/.test(source.imagePresetUsed) ? source.imagePresetUsed : ''
  value.drawHistory = cleanKeep(source.drawHistory, cleanKeep(value.drawHistory))
  text('defaultVoice', 250)
  if (Array.isArray(source.defaultVoiceAsked)) value.defaultVoiceAsked = [...new Set(source.defaultVoiceAsked.filter(id => typeof id === 'string').map(id => id.slice(0, 20)))].slice(0, 12)
  for (const key of ['ttsVoices', 'fishVoices', 'minimaxVoices', 'mossVoices', 'qwenTtsVoices', 'geminiTtsVoices']) {
    if (typeof source[key] === 'string' || Array.isArray(source[key])) {
      // With `refused` the lines that do name a voice are kept all the same; the first that does not is what is said.
      let wrong = null
      value[key] = cleanVoiceList(source[key], { fish: key === 'fishVoices', refused: refused ? error => { wrong ??= error } : null })
      if (wrong) read(key, () => { throw wrong })
    }
  }
  for (const key of ['imageReference', 'autoRead', 'autoImage', 'naiReference', 'naiRefStyle', 'geminiReference']) if (typeof source[key] === 'boolean') value[key] = source[key]
  if (Array.isArray(source.imagePresets)) value.imagePresets = cleanImagePresets(source.imagePresets, defaults, backends)
  else value.imagePresets = cleanImagePresets(Array.isArray(value.imagePresets) ? value.imagePresets : [], defaults, backends)
  value.styleLibrary = cleanStyleLibrary(Array.isArray(source.styleLibrary) ? source.styleLibrary : value.styleLibrary)
  if (typeof source.defaultStyle === 'string') value.defaultStyle = source.defaultStyle
  if (!value.styleLibrary.some(item => item.id === value.defaultStyle)) value.defaultStyle = ''
  return cleanListen(source, value, read)
}

/**
 * 生图方案 as saved: each a name and the image settings, cleaned as the settings themselves are. One that no longer
 * reads (a backend this install lost, a name written by hand) is dropped rather than block every other setting.
 */
function cleanImagePresets(list, defaults, backends) {
  const seen = new Set()
  const out = []
  for (const preset of list.slice(0, MAX_IMAGE_PRESETS * 2)) {
    if (!preset || typeof preset !== 'object' || !preset.settings || typeof preset.settings !== 'object') continue
    const name = String(preset.name ?? '').trim().slice(0, 40)
    let id = typeof preset.id === 'string' && /^[a-z0-9]{4,16}$/.test(preset.id) ? preset.id : ''
    if (!name) continue
    while (!id || seen.has(id)) id = Math.random().toString(36).slice(2, 10)
    let settings
    try {
      const picked = Object.fromEntries(IMAGE_PRESET_KEYS.filter(key => preset.settings[key] !== undefined).map(key => [key, preset.settings[key]]))
      settings = imagePresetOf(cleanMedia(picked, defaults, defaults, { backends }))
      // NovelAI's own or a relay (its address; the key stays in novelai.json, kept by address): a plan for NovelAI
      // saved before it named one leaves the address as it is.
      if (settings.imageBackend === 'novelai' && typeof preset.settings.naiUrl === 'string') settings.naiUrl = cleanNaiUrl(preset.settings.naiUrl)
    } catch {
      continue
    }
    seen.add(id)
    out.push({ id, name, settings })
    if (out.length >= MAX_IMAGE_PRESETS) break
  }
  return out
}

export function cleanCardMedia(input, previous = DEFAULT_CARD_MEDIA) {
  const value = { ...DEFAULT_CARD_MEDIA, ...previous }
  // openai:<provider id>:<voice> runs long: SiliconFlow's CosyVoice voices carry their model.
  // otherVoice: 名册外的人, '' = the dialogue voice, '-' = not read.
  for (const key of ['voice', 'narratorVoice', 'otherVoice']) if (typeof input?.[key] === 'string') value[key] = input[key].trim().slice(0, 250)
  // 这张卡本身是谁 (web/shared/vn.js cardSelf): '' decides by itself, 'name', 'none', or a cast entry's id.
  if (typeof input?.cardSelf === 'string') value.cardSelf = /^(|name|none|[a-z0-9]{1,40})$/.test(input.cardSelf.trim()) ? input.cardSelf.trim() : ''
  if (typeof input?.style === 'string') value.style = input.style.trim().slice(0, 600)
  if (typeof input?.styleNegative === 'string') value.styleNegative = input.styleNegative.trim().slice(0, 600)
  if (typeof input?.promptRules === 'string') value.promptRules = cleanRules(input.promptRules, RULES_MAX.card)
  // Saved before the list: its one LoRA is the first.
  const before = Array.isArray(value.loras) && value.loras.length ? value.loras : value.lora ? [{ lora: value.lora, trigger: value.loraTrigger, strength: value.loraStrength }] : []
  let loras = Array.isArray(input?.loras) ? input.loras : before
  // A page from before the list changes the first one through lora / loraTrigger / loraStrength: when it sends no
  // list, or sends back the list as it was (the view read and returned) with those changed. A changed list wins.
  const untouched = !Array.isArray(input?.loras) || JSON.stringify(cleanStyleLoras(input.loras)) === JSON.stringify(cleanStyleLoras(before))
  const old = typeof input?.lora === 'string' || typeof input?.loraTrigger === 'string' || input?.loraStrength !== undefined
  if (old && untouched) {
    const first = loras[0] ?? { lora: '', trigger: '', strength: 0.8 }
    loras = [{ lora: input.lora ?? first.lora, trigger: input.loraTrigger ?? first.trigger, strength: input.loraStrength ?? first.strength }, ...loras.slice(1)]
  }
  value.loras = cleanStyleLoras(loras)
  const [first] = value.loras
  Object.assign(value, { lora: first?.lora ?? '', loraTrigger: first?.trigger ?? '', loraStrength: first?.strength ?? DEFAULT_CARD_MEDIA.loraStrength })
  value.roster = cleanRoster(Array.isArray(input?.roster) ? input.roster : value.roster)
  return value
}

/**
 * The workflow with a LoraLoader after its checkpoint loader: everything that
 * took the checkpoint's MODEL and CLIP now takes them from the LoRA. A workflow
 * that loads the diffusion model on its own (Load Diffusion Model, GGUF: Flux and
 * the like, the text encoders apart) gets a LoraLoaderModelOnly after that loader
 * instead. Works on any imported workflow, so one workflow serves every card.
 */
export function withLora(workflow, { name, strength = 0.8 }) {
  const find = test => Object.keys(workflow).find(id => test(workflow[id]))
  const checkpoint = find(node => node?.class_type === 'CheckpointLoaderSimple' || typeof node?.inputs?.ckpt_name === 'string')
  const loaderId = checkpoint ?? find(node => typeof node?.inputs?.unet_name === 'string')
  const loraId = String(Math.max(0, ...Object.keys(workflow).map(Number).filter(Number.isFinite)) + 1)
  if (!loaderId) return withSamplerLora(workflow, { name, strength, loraId })
  // The outputs the LoRA stands in for: MODEL and CLIP of a checkpoint, MODEL of a diffusion model.
  const taken = checkpoint ? [0, 1] : [0]
  const out = {}
  for (const [id, node] of Object.entries(workflow)) {
    const inputs = Object.fromEntries(
      Object.entries(node.inputs ?? {}).map(([key, value]) => [
        key,
        Array.isArray(value) && String(value[0]) === loaderId && taken.includes(value[1]) ? [loraId, value[1]] : value,
      ]),
    )
    out[id] = { ...node, inputs }
  }
  out[loraId] = checkpoint
    ? { class_type: 'LoraLoader', _meta: { title: 'Card LoRA' }, inputs: { lora_name: name, strength_model: strength, strength_clip: strength, model: [loaderId, 0], clip: [loaderId, 1] } }
    : { class_type: 'LoraLoaderModelOnly', _meta: { title: 'Card LoRA' }, inputs: { lora_name: name, strength_model: strength, model: [loaderId, 0] } }
  return out
}

/**
 * A loader the tavern doesn't know (a custom node pack's, which may load the
 * model, text encoder and VAE in one): a LoraLoaderModelOnly goes on the model
 * each sampler (or guider) takes, whatever came before it.
 */
function withSamplerLora(workflow, { name, strength, loraId }) {
  const takesModel = node => Array.isArray(node?.inputs?.model) && ['positive', 'negative', 'conditioning'].some(key => Array.isArray(node.inputs[key]))
  if (!Object.values(workflow).some(takesModel)) throw httpError(400, msg`工作流里找不到采样器用的模型，加不了 LoRA`)
  const loras = new Map()
  let next = Number(loraId)
  const out = {}
  for (const [id, node] of Object.entries(workflow)) {
    if (!takesModel(node)) {
      out[id] = node
      continue
    }
    // Two samplers on one model (a second pass) share one LoRA.
    const from = node.inputs.model.join(':')
    if (!loras.has(from)) {
      const lora = String(next++)
      loras.set(from, lora)
      out[lora] = { class_type: 'LoraLoaderModelOnly', _meta: { title: 'Card LoRA' }, inputs: { lora_name: name, strength_model: strength, model: node.inputs.model } }
    }
    out[id] = { ...node, inputs: { ...node.inputs, model: [loras.get(from), 0] } }
  }
  return out
}

/** The card's 画风 LoRA as kept: a file name each, its trigger word and strength; each file once, at most MAX_STYLE_LORAS. */
function cleanStyleLoras(list) {
  const out = []
  for (const item of list) {
    if (!item || typeof item !== 'object') continue
    const lora = cleanLora(typeof item.lora === 'string' ? item.lora : '')
    if (!lora || out.some(kept => kept.lora === lora)) continue
    out.push({ lora, trigger: String(item.trigger ?? '').trim().slice(0, 80), strength: cleanStrength(item.strength, DEFAULT_CARD_MEDIA.loraStrength) })
    if (out.length >= MAX_STYLE_LORAS) break
  }
  return out
}

/**
 * The LoRA a picture is drawn with (ComfyUI, SD WebUI), each { lora, loraTrigger, loraStrength }, in the order they
 * go on: the card's 画风 ones in every picture of people (人设图 and 立绘 too), except one that is a cast member's
 * own (a character LoRA: their face would go on everyone); then a lone cast member's own. With two or more people
 * in the frame, no one's own: character LoRA in one picture bleed into each other, faces and clothes mixed.
 * A background has none.
 */
export function lorasFor(cardMedia, cast, { scenery = false } = {}) {
  if (scenery) return []
  const owned = new Set((cardMedia.roster ?? []).map(entry => entry.lora).filter(Boolean))
  const solo = cast?.solo?.lora ? cast.solo : null
  const style = (cardMedia.loras ?? [])
    .filter(item => !(cast && owned.has(item.lora)) && item.lora !== solo?.lora)
    .map(item => ({ lora: item.lora, loraTrigger: item.trigger, loraStrength: item.strength }))
  return solo ? [...style, { lora: solo.lora, loraTrigger: solo.loraTrigger, loraStrength: solo.loraStrength }] : style
}

/** The trigger word first, unless the prompt already starts with it. */
export function withTrigger(prompt, trigger) {
  if (!trigger) return prompt
  return prompt.toLowerCase().startsWith(trigger.toLowerCase()) ? prompt : `${trigger}, ${prompt}`
}

// ─── Image prompt ───────────────────────────────────────────────────────

const clip = (text, max) => {
  const value = String(text ?? '').trim()
  return value.length > max ? `${value.slice(0, max)}…` : value
}

// The helper only describes one frame; a short cap keeps it fast and stops it
// from drifting into continuing the story. 详细 gets room for its longer answer.
export const PROMPT_MAX_TOKENS = 400
// No thinking for it: a model that thinks first spent the short cap on that, and the prompt came back a few words.
const NO_THINKING = { thinking: 'off', effort: 'low' }
// A cast-format prompt has a line per person.
const CAST_MAX_TOKENS = 700
// 锚点: one more line after the prompt.
const ANCHOR_TOKENS = 60
// How much of the reply the one who writes the prompt reads: most replies whole, so a moment late in one is seen too.
const PASSAGE_MAX = 4000

/**
 * What the prompt's writer adds after it, for the page to put the picture under (web/shared/draw.js findAnchor): words
 * copied from the passage. → { text: the answer without that line, anchor: '' when it has none }.
 */
export function takeAnchor(answer) {
  let anchor = ''
  const text = String(answer ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .split(/\r?\n/)
    .filter(line => {
      const match = ANCHOR_LINE.exec(line)
      if (!match) return true
      anchor = cleanAnchor(match[1]) || anchor
      return false
    })
    .join('\n')
    .trim()
  return { text, anchor }
}
const ANCHOR_LINE = /^\s*(?:[-*•>#]+\s*)?\**\s*(?:锚点|anchor)\s*\**\s*[:：]\s*(.*)$/i

/** An anchor as kept on a picture: one line, without the quotes or bold it was written in. */
export const cleanAnchor = text => String(text ?? '').replace(/\s+/g, ' ').replace(/^[\s*"'“”‘’「」『』《》【】[\]]+|[\s*"'“”‘’「」『』《》【】[\]]+$/g, '').trim().slice(0, MAX_ANCHOR)
const MAX_TOKENS = { brief: 1, standard: 1, detailed: 1.6, full: 3 }
const promptDetailOf = detail => (PROMPT_DETAILS.includes(detail) ? detail : 'standard')

// What the helper is asked for at each 提示词详细程度, and where cleanPrompt cuts a rambling answer.
const PROMPT_LENGTH = {
  brief: { tags: '15-30', words: '25-45', maxTags: 40, maxWords: 60 },
  standard: { tags: '30-50', words: '60-100', maxTags: 70, maxWords: 120 },
  detailed: { tags: '50-80', words: '120-180', maxTags: 100, maxWords: 220 },
  // 详细（不截断）: kept whole, for models that read sentences: what is cut off is where the hands and the places are.
  full: { tags: '60-100', words: '180-280', maxTags: Infinity, maxWords: Infinity },
}
const DETAIL_HINT = {
  brief: 'Keep it short: only who, what they do, where, and the framing.',
  standard: '',
  detailed: 'Be thorough: clothing details and accessories, hands and what they hold, background objects, the direction and colour of the light, atmosphere, depth of field.',
  full: 'Be thorough: clothing details and accessories, hands and what they hold, background objects, the direction and colour of the light, atmosphere, depth of field. Finish every sentence. Clothes: the main garment first, then its colour, its cut, then how it is worn at this moment (buttoned, open, off one shoulder). Contact between people as a noun phrase ("both hands flat on his chest"), not a string of verbs. Say where each hand is and on which side everyone stands.',
}

/** The format line for a plain (no cast) prompt. */
function plainFormat(promptStyle, detail) {
  const length = PROMPT_LENGTH[promptDetailOf(detail)]
  return promptStyle === 'tags'
    ? `Format: ${length.tags} comma-separated English tags, no sentences.`
    : `Format: one English paragraph of ${length.words} words.`
}

/**
 * How a good prompt is put together, for the format asked: what anime models
 * know as tags, what sentence models need first. Image models know nobody by
 * name, and the words that come first weigh the most.
 */
function promptCraft({ promptStyle, cast, style }) {
  const tags = promptStyle === 'tags'
  return [
    cast
      ? ''
      : tags
        ? 'Use Danbooru-style tags as anime models know them, lowercase, one idea per tag (e.g. 1girl, solo, long hair, blue eyes, school uniform, smile, looking at viewer, cowboy shot, from below, indoors, sunset, depth of field). Order: head count (1girl, 2girls, 1boy…), then each person\'s hair, eyes, outfit, expression, pose and action, then the place and its objects, time of day, lighting, framing and camera angle.'
        : 'Write what a camera sees, most important first: the framing (close-up, upper body, full body or wide shot) and camera angle, then each person (apparent age, hair, eyes, what they wear right now), their pose, action, hands and expression, then the setting and its objects, time of day, the light and the mood. Plain concrete words; no sounds, thoughts, backstory or metaphors.',
    'Choose a framing that fits the moment: close for emotion, wider for action and places.',
    cast ? '' : 'Never use character names: the image model does not know who they are. Describe them instead.',
    style ? (tags ? 'Leave out the art style in <art_style>: it is added on its own.' : `Start the ${cast ? '场景 line' : 'prompt'} with the art style in <art_style>, word for word.`) : '',
  ].filter(Boolean)
}

/**
 * The user's own rules for writing the prompt (every card's, then this card's),
 * last so they win over the defaults; the reply still has to be a prompt.
 */
export function promptRulesOf(media, cardMedia) {
  return [media?.promptRules, cardMedia?.promptRules].map(rules => String(rules ?? '').trim()).filter(Boolean).join('\n\n')
}

/** 写提示词的额外要求 as typed or read from a file: line breaks kept, at most `max` characters. */
export function cleanRules(text, max) {
  return String(text ?? '').replace(/\r\n?/g, '\n').replace(/\u0000/g, '').trim().slice(0, max)
}

/**
 * The request to the helper model. `reply` is the text as displayed (status
 * bars removed). The task is stated in the system prompt and again after the
 * material: some gateways drop the system part, and a model that sees only a
 * story passage tends to continue it.
 * @param detail - 提示词详细程度 (PROMPT_DETAILS). @param rules - the user's own rules (promptRulesOf).
 */
export function imagePromptRequest({ card, names, reply, input, state, style, promptStyle, roster = [], detail = 'standard', rules = '', anchored = true, worn = null, count = 1 }) {
  detail = promptDetailOf(detail)
  const cast = roster.length > 0
  const format = cast ? frameFormat(promptStyle, detail, { dressed: Boolean(worn?.size) }) : plainFormat(promptStyle, detail)
  const task = [
    `TASK: write ${count > 1 ? `${count} image-generation prompts, each for ONE frame` : 'an image-generation prompt for ONE frame'} of the scene above. Do not continue or summarise the story, no dialogue, no narration, ${cast ? 'in English except the names in [ ]' : 'no Chinese'}.`,
    cast
      ? `Pick the most vivid ${count > 1 ? 'moments' : 'moment'} of <latest_passage>. No text, captions or speech bubbles in the picture.`
      : `Pick the most vivid ${count > 1 ? 'moments' : 'moment'} of <latest_passage>. Keep the character's looks consistent with <character> and with what the story changed (clothes, wounds, where they are). No text, captions or speech bubbles in the picture.`,
    cast
      ? `Somebody is always in the picture: the people <latest_passage> shows at that moment, rather than the player alone where the moment allows. A cast member who is not there stays out, even ${names.char}. If only people off the cast list are there, they go in the 场景 line and there is no [Name] line. Never an empty room or a close-up of objects only.`
      : `Somebody is always in the picture, normally ${names.char}. Never an empty room or a close-up of objects only.`,
    ...promptCraft({ promptStyle, cast, style }),
    DETAIL_HINT[detail],
    format,
    rules ? `The user's own rules for these prompts (they win where they differ from the above, but the reply is still the prompt only):\n<user_rules>\n${rules}\n</user_rules>` : '',
    count > 1 ? shotsRule(count) : '',
    count > 1 ? 'Reply with the prompts only.' : 'Reply with the prompt only.',
    anchored ? `${count > 1 ? 'After each prompt, as its last line' : 'After it, as the last line'}, write 锚点: followed by 8 to 24 characters copied exactly from <latest_passage>, the words this frame shows, in their own language.` : '',
  ]
    .filter(Boolean)
    .join('\n')
  const scene = state && Object.keys(state).length ? clip(JSON.stringify(state), 800) : ''
  const content = [
    `<character name="${names.char}">\n${clip(card.description, 1500)}\n</character>`,
    `The player character is called ${names.user}.`,
    cast ? `<cast>\n${rosterBrief(roster, names.user, worn)}\n</cast>` : '',
    scene ? `<variables>\n${scene}\n</variables>` : '',
    style ? `<art_style>${style}</art_style>` : '',
    input ? `<player_action>\n${clip(input, 300)}\n</player_action>` : '',
    `<latest_passage>\n${clip(reply, PASSAGE_MAX)}\n</latest_passage>`,
    task,
  ]
    .filter(Boolean)
    .join('\n\n')
  return {
    system: `You write prompts for an image generator. You never write story text.\n${format}`,
    messages: [{ role: 'user', content }],
    maxTokens: promptMaxTokens(cast, detail, count),
    reasoning: NO_THINKING,
  }
}

export const promptMaxTokens = (cast, detail, count = 1) => count * (Math.round((cast ? CAST_MAX_TOKENS : PROMPT_MAX_TOKENS) * MAX_TOKENS[promptDetailOf(detail)]) + ANCHOR_TOKENS)

/** 一次画几张: how several prompts are asked for at once. */
const shotsRule = count => [
  `${count} frames, in the order they happen in <latest_passage>. Put a line of just === between two prompts; each is complete on its own, in the format above.`,
  'They are the same scene: the same place, time, weather, light and clothes, unless the passage itself moves on. No two alike: each differs from every other in at least two of the moment, the framing, the camera angle and who is shown.',
  `Fewer than ${count} when the passage has not that much to show.`,
].join(' ')

/** The prompts of one answer: split at the === lines, or after each 锚点 where a model left those out. */
export function splitShots(answer, count) {
  const text = String(answer ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '')
  const label = part => part.replace(/^\s*(?:\**\s*)?(?:(?:image|picture|frame|shot|prompt|图|第)\s*)*#?\d+\s*(?:张)?\s*\**\s*(?:[:：.、)]|\n)\s*\**/i, '').trim()
  let parts = text.split(/^[ \t]*[=\-*_]{3,}[ \t]*$/m)
  if (parts.filter(part => part.trim()).length < 2) {
    parts = ['']
    for (const line of text.split(/\r?\n/)) {
      parts[parts.length - 1] += `${line}\n`
      if (ANCHOR_LINE.test(line)) parts.push('')
    }
  }
  return parts.map(label).filter(Boolean).slice(0, count)
}

/** A prompt without the card's style written into it. */
export function unstyled(prompt, style) {
  if (!style) return prompt
  return String(prompt ?? '').split(style).join('').replace(/^[,，\s]+/, '').replace(/([,，]\s*){2,}/g, ', ')
}

/**
 * The card's style first in the prompt a backend gets, whatever the prompt
 * style: for ComfyUI and SD WebUI, which take the words as written (a sentence
 * prompt only had the style as far as the helper model wrote it in, and a prompt
 * typed by hand not at all). Taken out where it was written in, so it isn't there twice.
 */
export function styleFirst(prompt, style) {
  if (!style) return prompt
  const rest = unstyled(prompt, style).replace(/^[.。,，\s]+/, '').trim()
  return rest ? `${style}, ${rest}` : style
}

/** The card's style tags first (tag prompts only); in a cast-format prompt, first in its 场景 line. */
export function withStyle(prompt, style, promptStyle) {
  if (!style || promptStyle !== 'tags') return prompt
  if (!isFramePrompt(prompt)) return `${style}, ${prompt}`
  const lines = prompt.split('\n')
  const scene = lines.findIndex(line => /^\s*(?:场景|画面|scene|setting)\s*[:：]/i.test(line))
  if (scene < 0) return [`场景: ${style}`, ...lines].join('\n')
  lines[scene] = lines[scene].replace(/^(\s*(?:场景|画面|scene|setting)\s*[:：]\s*)/i, `$1${style}, `)
  return lines.join('\n')
}

// ─── Scenery (视觉小说模式 backgrounds, server/scenes.mjs) ────────────────

export const SCENERY_NEGATIVE = 'people, person, 1girl, 1boy, character, crowd, multiple views, split screen, collage, border, white border, letterboxed, pillarboxed, simple background, white background, text, watermark'

// Tags that ask for a person (who, how many, how framed, what they look like): a background leaves them out, else the
// picture gets someone in it (a 画风 copied from a 立绘's prompt often starts with 1girl, solo, and has detailed eyes).
const PERSON_TAG = /^(?:\d+\+?\s*(?:girls?|boys?|others?|people)|solo(?:\s+focus)?|multiple\s+(?:girls|boys|others)|(?:[a-z-]+\s+){0,3}(?:girls?|boys?|wom[ae]n|m[ae]n|eyes?|pupils|eyelashes|hair|hair\s+strands|bangs|anatomy|poses?|face|facial features|skin|lips|breasts?|smile|blush|hands?|fingers|expressions?)|female|male|person|people|characters?|couple|portrait|upper\s+body|lower\s+body|cowboy\s+shot|full\s+body|close-?up|looking\s+at\s+viewer|facing\s+viewer|pov)$/i
// And those that ask for nothing behind a person: the place came out cut out on white, or between white bars.
const EMPTY_BACKGROUND = /^(?:(?:clean|simple|plain|blank|empty|white|gr[ae]y|black|transparent|solid|gradient|two-tone|monochrome)\s+)+background$/i
// How a tag is weighted: ( [ { or NovelAI's 1.5:: before it, ) ] } :: or :1.2) after it.
const WEIGHT_OPENS = /^(?:[([{\s]|-?\d*\.?\d+::)+/
const WEIGHT_CLOSES = /(?::\s*[\d.]+(?=\s*[)\]}]))?(?:[)\]}\s]|::)+$/

/**
 * A 画风 (or a background's prompt in tags) without the tags that ask for a person or an empty background; the rest as it is, sentences too. A
 * weight over several tags stays on the ones left: {{1girl, watercolor}} → {{watercolor}}.
 */
export function sceneryStyle(style) {
  const text = String(style ?? '').trim()
  // looking_at_viewer, as booru tags are often written.
  const asks = tag => {
    const bare = tag.replace(WEIGHT_OPENS, '').replace(WEIGHT_CLOSES, '').replace(/:\s*[\d.]+$/, '').replace(/_/g, ' ').trim()
    return PERSON_TAG.test(bare) || EMPTY_BACKGROUND.test(bare)
  }
  const tags = text.split(/\s*[,，\n]\s*/).filter(Boolean)
  if (!tags.some(asks)) return text
  const kept = []
  let opened = ''
  for (const tag of tags) {
    if (!asks(tag)) {
      kept.push(opened + tag)
      opened = ''
      continue
    }
    const opens = WEIGHT_OPENS.exec(tag)?.[0].trim() ?? ''
    const closes = WEIGHT_CLOSES.exec(tag)?.[0].trim() ?? ''
    if (opens && !closes) opened += opens
    else if (closes && !opens) {
      if (opened) opened = ''
      else if (kept.length) kept[kept.length - 1] += closes
    }
  }
  return kept.join(', ')
}

/**
 * The helper's request for a place's background: the place, what the card's
 * worldbook says about it, the card's setting and art style. Empty of people;
 * soft even light, no sunbeams or telling sky (the page lays the time of day and the weather over it).
 */
/**
 * @param passage - 画这一轮的场景: the reply the background is for. The place is
 *   then where it happens, as it looks in it (light, weather, objects), and the
 *   answer starts with a PLACE: line naming it (readSceneryAnswer).
 */
export function sceneryPromptRequest({ place, lore = '', setting = '', style = '', promptStyle = 'natural', passage = '', shape = 'landscape' }) {
  const tags = promptStyle === 'tags'
  // An upright picture asked for as a wide shot came out as two wide ones, one above the other.
  const upright = shape === 'portrait'
  const view = upright ? 'A tall upright picture for a phone screen, at eye level: one single continuous view of the place, the foreground at the bottom and the ceiling or sky at the top. Not a wide shot. It fills the whole frame, no borders.' : 'A wide establishing shot at eye level that fills the whole frame, no borders.'
  const format = tags
    ? 'Format: 25-50 comma-separated English tags starting with "scenery, no humans": the place, its architecture and objects, era and culture, lighting, camera. No sentences.'
    : `Format: one English paragraph of 30-70 words describing the empty place: architecture, objects, era and culture, lighting, ${upright ? 'one tall vertical eye-level view' : 'a wide eye-level view'}. End with "No people."`
  const task = passage
    ? [
        'TASK: write an image-generation prompt for a visual novel background of where the story in <passage> takes place, as it looks there and then. Do not write story text.',
        'The place is empty: leave out every person and animal in the passage, and any text or writing on signs. Keep the objects, light, time of day and weather it describes.',
        view,
        'Match the era and culture of <setting>.',
        format,
        `First line: PLACE: the place's short name in the passage's language (at most 12 characters${place ? `; "${String(place).replace(/"/g, '')}" if it fits` : ''}). Then the prompt on the next line, in English. Nothing else.`,
      ].join('\n')
    : [
        'TASK: write an image-generation prompt for a visual novel background of the place in <place>. Do not write story text, no Chinese.',
        'The place is empty: no people, no animals, no text or writing on signs.',
        // The page lays a night or a dusk over it: sunbeams and a blue sky would show through as day.
        view,
        'Soft, even, neutral light with no particular weather: no sunbeams, no sun or moon, no sky that tells the time (time of day and weather are added separately).',
        'Match the era and culture of <setting>.',
        format,
        'Reply with the prompt only.',
      ].join('\n')
  const name = String(place ?? '').replace(/"/g, '')
  const content = [
    name || lore ? `<place name="${name}">${lore ? `\n${clip(lore, 1200)}\n` : ''}</place>` : '',
    passage ? `<passage>\n${clip(passage, 3000)}\n</passage>` : '',
    setting ? `<setting>\n${clip(setting, 500)}\n</setting>` : '',
    style ? `<art_style>${style}</art_style>` : '',
    task,
  ].filter(Boolean).join('\n\n')
  return { system: `You write prompts for an image generator. You never write story text.\n${format}`, messages: [{ role: 'user', content }], maxTokens: PROMPT_MAX_TOKENS + 40, reasoning: NO_THINKING }
}

/**
 * 画技能图: the helper's question for a 技能特写, the picture cut in full screen when a skill is used: the moment it
 * goes off, by whoever has it (their looks are added apart, with their 人设图 as the picture to keep).
 */
export function skillPromptRequest({ name, note = '', who = '', setting = '', style = '', promptStyle = 'natural' }) {
  const tags = promptStyle === 'tags'
  const format = tags
    ? 'Format: 25-50 comma-separated English tags: the action, what the skill looks like as it goes off (its energy, light, element, motion), a dynamic camera angle, dramatic lighting. No sentences.'
    : 'Format: one English paragraph of 30-70 words: the instant the skill goes off, what it looks like (its energy, light, element, motion), a dynamic cinematic angle, dramatic lighting.'
  const task = [
    'TASK: write an image-generation prompt for the full-screen special-move cut-in of a game: the instant the skill in <skill> is used. Do not write story text, no Chinese.',
    who ? 'It is used by <caster>: show them doing it, by what they do, not by their looks (those are added separately).' : 'It is used by the hero of the story, seen in the act from behind or in shadow: the skill is what the picture is about.',
    'A wide landscape picture, intense and full of motion. No text, letters, numbers or game interface in it.',
    'Match the era and culture of <setting>.',
    format,
    'Reply with the prompt only.',
  ].join('\n')
  const content = [
    `<skill name="${String(name).replace(/"/g, '')}">${note ? `\n${clip(note, 300)}\n` : ''}</skill>`,
    who ? `<caster>${String(who).replace(/[<>]/g, '')}</caster>` : '',
    setting ? `<setting>\n${clip(setting, 500)}\n</setting>` : '',
    style ? `<art_style>${style}</art_style>` : '',
    task,
  ].filter(Boolean).join('\n\n')
  return { system: `You write prompts for an image generator. You never write story text.\n${format}`, messages: [{ role: 'user', content }], maxTokens: PROMPT_MAX_TOKENS + 40, reasoning: NO_THINKING }
}

/** A passage scenery answer → { place, prompt }: the PLACE: line, then the prompt. */
export function readSceneryAnswer(text) {
  const value = String(text ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '')
  const line = /^\s*\**\s*(?:PLACE|地点)\s*\**\s*[:：]\s*(.+)$/im.exec(value)
  const place = line ? line[1].replace(/[*"「」“”]/g, '').trim().slice(0, 40) : ''
  return { place, prompt: line ? value.slice(0, line.index) + value.slice(line.index + line[0].length) : value }
}

/** A scenery prompt that says, in its own style, that nobody is in the picture. */
export function ensureScenery(prompt, promptStyle = 'natural') {
  const text = String(prompt ?? '').trim()
  if (promptStyle === 'tags') return ['scenery', 'no humans', ...text.split(/\s*,\s*/).filter(tag => tag && !/^(scenery|no humans)$/i.test(tag))].join(', ')
  return /no (people|humans|one)/i.test(text) ? text : `${text} No people.`.trim()
}

/**
 * Strip quotes, labels, code fences and thinking a model may wrap the prompt
 * in, keep the first paragraph, and cut a rambling answer at a word limit.
 */
export function cleanPrompt(text, promptStyle = 'natural', detail = 'standard') {
  let value = String(text ?? '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .replace(/```\w*/g, '')
    .trim()
    .replace(/^\s*(?:here is|here's)[^:\n]*:\s*/i, '')
    .replace(/^\s*(?:image prompt|positive prompt|prompt|tags)\s*[:：]\s*/i, '')
  if (detail !== 'full') value = value.split(/\n\s*\n/)[0]
  value = value.replace(/\s*\n\s*/g, ' ').replace(/^["“'\s]+|["”'\s]+$/g, '').trim()
  const length = PROMPT_LENGTH[promptDetailOf(detail)]
  const limit = promptStyle === 'tags' ? length.maxTags : length.maxWords
  if (promptStyle === 'tags') {
    const parts = value.split(/\s*,\s*/).filter(Boolean)
    return parts.slice(0, limit).join(', ')
  }
  const words = value.split(/\s+/)
  if (words.length <= limit) return value
  const cut = words.slice(0, limit).join(' ')
  const sentence = cut.lastIndexOf('.')
  return sentence > cut.length * 0.6 ? cut.slice(0, sentence + 1) : `${cut.replace(/[,;:]$/, '')}.`
}

/**
 * The same task asked inside the conversation: the model already has the
 * card, the world and the whole story, so this only says what to write.
 * `passage` is given when the reply is not in the history (the opening).
 */
export function contextImageInstruction({ promptStyle, style, passage, roster = [], userName = '', detail = 'standard', rules = '', anchored = true, worn = null, count = 1 }) {
  detail = promptDetailOf(detail)
  const cast = roster.length > 0
  const tags = promptStyle === 'tags'
  const length = PROMPT_LENGTH[detail]
  const format = cast
    ? `出场人物（只用这些名字，方括号原样写）：\n${rosterBrief(roster, userName, worn)}\n${frameFormat(promptStyle, detail, { dressed: Boolean(worn?.size) })}`
    : tags
      ? `格式：${length.tags} 个英文标签，用逗号分隔，不写句子。用动漫模型认得的 Danbooru 标签，小写，一个标签一件事（如 1girl, solo, long hair, school uniform, looking at viewer, cowboy shot, from below, sunset）。顺序：人数（1girl、2girls、1boy…），每个人的发型发色、眼睛、服装、表情、姿势动作，然后地点和物件、时间、光线、景别和镜头角度。`
      : `格式：一段 ${length.words} 个英文单词的描述，按镜头看到的写，重要的在前：景别（特写、半身、全身、远景）和镜头角度，每个人的大致年龄、发型发色、眼睛、现在穿的衣服，姿势、动作、手上拿着什么、表情，然后场景和物件、时间、光线、氛围。用具体的词，不写声音、心理、来历和比喻。`
  const craft = [
    '景别跟着瞬间选：情绪用近景，动作和场面用远一点的镜头。',
    cast ? '' : '不要写角色的名字（生图模型不认识他们），写出长相来代替。',
    style ? (tags ? `画风会自动加上，不要写进去：${style}` : `${cast ? '场景行' : '提示词'}以这段画风开头，原样照抄：${style}`) : '',
    { brief: '写短一点：只写谁、在做什么、在哪、景别。', standard: '', detailed: '写细一点：衣服的细节和饰品、手和手里的东西、背景里的物件、光从哪来是什么颜色、氛围、景深。', full: '写细：衣服的细节和饰品、手和手里的东西、背景里的物件、光从哪来是什么颜色、氛围、景深。每一句都写完。衣服先写主件，再写颜色、剪裁，最后写这一刻是怎么穿着的（扣好、敞开、滑下一边肩膀）。人和人的接触写成名词短语（both hands flat on his chest），不要写成一串动词。写清每只手在哪、每个人站在哪一边。' }[detail],
  ]
  return [
    '（暂停扮演。这一条不是剧情，不要回应剧情，也不要续写。）',
    passage ? `<latest_passage>\n${clip(passage, PASSAGE_MAX)}\n</latest_passage>\n` : '',
    cast
      ? `为${passage ? '上面这段' : '你上一条回复里'}最有画面感的${count > 1 ? '几个瞬间' : '一个瞬间'}，写给生图模型用的英文提示词。人物长相会自动补上，你只写谁在画面里、现在穿什么（换过的衣服、受的伤都要对）、在做什么、什么表情、站在哪。画面里不要出现文字、字幕或对话气泡。`
      : `为${passage ? '上面这段' : '你上一条回复里'}最有画面感的${count > 1 ? '几个瞬间' : '一个瞬间'}，写一段给生图模型用的英文提示词。人物外貌以角色设定和剧情里的最新状态为准（换过的衣服、受的伤、所在的地方都要对）。画面里不要出现文字、字幕或对话气泡。`,
    cast ? '画面里一定要有人：画这一刻真的在场的人，能选的话不要只有玩家。这一刻不在场的出场人物不要加，角色本人也一样。在场的只有名单外的人时，写进场景行，不写方括号行。不要画空场景，也不要只画物品特写。' : '画面里一定要有人，通常是角色本人。不要画空场景，也不要只画物品特写。',
    ...craft,
    format,
    rules ? `用户自己定的写法（和上面不一样的地方以这里为准，但仍然只输出提示词）：\n<user_rules>\n${rules}\n</user_rules>` : '',
    count > 1 ? `一共写 ${count} 张，按剧情先后。两张之间单独一行写 ===，每一张都按上面的格式写完整。它们是同一场戏：地点、时间、天气、光线、衣服都一样，剧情自己换了才换。互相不能雷同：任意两张，在「哪个瞬间、景别、机位、画谁」里至少有两样不同。这段没那么多可画的，就少写几张。` : '',
    count > 1 ? '只输出这几段提示词，不要标题、编号、解释或思考过程。' : '只输出提示词本身，不要标题、解释或思考过程。',
    anchored ? `${count > 1 ? '每一张' : ''}提示词写完，最后另起一行写「锚点: 」，后面照抄${passage ? '上面这段' : '你上一条回复'}里 8 到 24 个字的原文，就是这张图画的那一句，一个字都不改。` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/** Refusals read as auth errors otherwise; say what usually causes them. */
// grok2api relays a Grok Web refusal as 503 "Grok Web 媒体上游返回 403"; others say policy/moderation.
const REFUSAL = /上游返回 403|content[ _-]?policy|moderation|safety system|nsfw|flagged/i

// An Images API that has no edits for this model, by what it answers (grok2api, relays with no channel for it).
const NO_EDITS = /模型不存在|无可用渠道|no available channel|not support|unsupported|model[ _]not[ _]found|does not exist/i

function imageError(provider, error) {
  const text = String(error?.message ?? '')
  if (REFUSAL.test(text)) {
    return msg`${provider.name} 拒绝画这张：多半是提示词或参考图没过它的内容审核。改掉敏感的描述再画，或者在「配图与声音」里关掉参考图试试。（${text.slice(0, 160)}）`
  }
  return providerError(provider, error)
}

// ─── ComfyUI ────────────────────────────────────────────────────────────

const NUMERIC = new Set(['{{seed}}', '{{width}}', '{{height}}'])
// SillyTavern's placeholders, taken in as this app's own. Only these come through ComfyUI's
// "Export (API)": its dynamic prompts read braces as a random pick ({a|b}), so {{prompt}} goes out as "prompt".
const PERCENT = { prompt: 'prompt', negative_prompt: 'negative', seed: 'seed', width: 'width', height: 'height', char_avatar: 'reference' }

// A plain white 64×64 PNG: the reference picture for a workflow that needs one ({{reference}})
// when the picture is to copy nobody (a 人设图 drawn from the looks, a page's background).
const BLANK_REFERENCE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAIAAAAlC+aJAAAATUlEQVR42u3PQQ0AAAgEILV/5zOFDzdoQCepz6aeExAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQELi3cqoDfaKuZM4AAAAASUVORK5CYII=', 'base64')

/** Every string in a workflow through `change` (which may give a number for a whole value). */
function mapStrings(node, change) {
  if (typeof node === 'string') return change(node)
  if (Array.isArray(node)) return node.map(item => mapStrings(item, change))
  if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, mapStrings(v, change)]))
  return node
}

/** Fill placeholders in an API-format workflow; whole-value numeric ones become numbers. */
export function fillWorkflow(workflow, values) {
  const filled = mapStrings(workflow, text => {
    if (NUMERIC.has(text.trim())) return Number(values[text.trim().slice(2, -2)])
    return text.replace(/\{\{(prompt|negative|seed|width|height|reference)\}\}/g, (_, key) => String(values[key] ?? ''))
  })
  // One picture is all that's used: a workflow exported to draw four at a time draws one.
  for (const node of Object.values(filled)) if (typeof node?.inputs?.batch_size === 'number') node.inputs.batch_size = 1
  // ComfyUI's number fields take no placeholder: without {{seed}} the samplers' own seeds are
  // replaced, or every redraw of a picture would be the same one.
  if (values.seed == null || JSON.stringify(workflow).includes('{{seed}}')) return filled
  for (const node of Object.values(filled)) {
    for (const key of ['seed', 'noise_seed']) if (typeof node?.inputs?.[key] === 'number') node.inputs[key] = values.seed
  }
  return filled
}

// Nodes that set the picture's size: empty latents (SD1.5/SDXL, SD3, Flux…) and
// latent upscales after them; the Efficient Loader keeps it in its own fields.
const LATENT_SIZE = [['width', 'height'], ['empty_latent_width', 'empty_latent_height']]

/**
 * The [width, height] a Resolution Selector (ComfyUI's own: an aspect ratio
 * like "16:9 (Widescreen)" and megapixels) works out, as it does, or null.
 */
function pickedSize(node) {
  const inputs = node?.inputs ?? {}
  const ratio = /^\s*(\d+)\s*:\s*(\d+)/.exec(typeof inputs.aspect_ratio === 'string' ? inputs.aspect_ratio : '')
  if (!ratio || typeof inputs.megapixels !== 'number') return null
  const [w, h] = [Number(ratio[1]), Number(ratio[2])]
  const multiple = typeof inputs.multiple === 'number' && inputs.multiple > 0 ? inputs.multiple : 8
  const scale = Math.sqrt((inputs.megapixels * 1024 * 1024) / (w * h))
  return [Math.round((w * scale) / multiple) * multiple, Math.round((h * scale) / multiple) * multiple]
}

/**
 * A number an input stands for: the number, or one linked from a node that
 * holds just that number (an Int or Primitive constant) or works it out from a
 * ratio (a Resolution Selector).
 */
function numberAt(workflow, value) {
  if (typeof value === 'number') return value
  if (!Array.isArray(value)) return null
  const node = workflow[String(value[0])]
  const picked = pickedSize(node)
  if (picked) return picked[value[1]] ?? null
  const numbers = Object.values(node?.inputs ?? {}).filter(item => typeof item === 'number')
  return numbers.length === 1 ? numbers[0] : null
}

const PLACED = /\{\{(width|height)\}\}/

/** The [width, height] input names of a node that sets the latent's size as the tavern can change it, or null. */
function latentSize(workflow, node) {
  const inputs = node?.inputs ?? {}
  for (const [w, h] of LATENT_SIZE) {
    if (w === 'width' && !/latent/i.test(node?.class_type ?? '')) continue
    if (numberAt(workflow, inputs[w]) > 0 && numberAt(workflow, inputs[h]) > 0) return [w, h]
  }
  return null
}

/**
 * Where a workflow's size is set: `set`, the nodes the tavern sizes (latents
 * with numbers or {{width}}/{{height}}); `other`, the nodes with a size of
 * their own it leaves alone (a resize after the decode, an aspect-ratio
 * picker, a size written as text), each as "class id".
 */
export function sizeNodes(workflow) {
  const set = []
  const other = []
  // A Resolution Selector feeding a latent the tavern sizes: the latent takes numbers instead, so it no longer decides.
  const feeding = new Set()
  for (const node of Object.values(workflow ?? {})) {
    for (const key of latentSize(workflow, node) ?? []) if (Array.isArray(node.inputs[key])) feeding.add(String(node.inputs[key][0]))
  }
  for (const [id, node] of Object.entries(workflow ?? {})) {
    const inputs = node?.inputs ?? {}
    const label = `${node?.class_type} ${id}`
    if (latentSize(workflow, node) || LATENT_SIZE.some(pair => pair.some(key => PLACED.test(String(inputs[key] ?? ''))))) {
      set.push(label)
      continue
    }
    if (feeding.has(id)) continue
    // SDXL's text encoder takes sizes too, for its conditioning only.
    if (/CLIPTextEncode/i.test(node?.class_type ?? '')) continue
    const sized = (numberAt(workflow, inputs.width) > 0 && numberAt(workflow, inputs.height) > 0) || ['dimensions', 'resolution', 'aspect_ratio'].some(key => typeof inputs[key] === 'string')
    if (sized) other.push(label)
  }
  return { set, other }
}

/**
 * A workflow drawn at the shape of `width`×`height`: each latent size written in
 * as a number (the usual export, or an Int node linked to it) that is already
 * that shape is kept, one the other way round is turned, and between square and
 * not it takes that ratio at its own number of pixels (an SD 1.5 workflow stays
 * small), in steps of 64. Ones written as {{width}} / {{height}} are filled with
 * the size as it is (fillWorkflow). `exact`: every one drawn at `width`×`height` as it is (自定义尺寸).
 */
export function fitSize(workflow, width, height, exact = false) {
  const ratio = width / height
  const shape = shapeOfRatio(ratio)
  const step = n => Math.max(64, Math.round(n / 64) * 64)
  const out = {}
  for (const [id, node] of Object.entries(workflow)) {
    const pair = latentSize(workflow, node)
    if (!pair) {
      out[id] = node
      continue
    }
    const [w, h] = pair
    const inputs = { ...node.inputs, [w]: numberAt(workflow, node.inputs[w]), [h]: numberAt(workflow, node.inputs[h]) }
    const own = shapeOfRatio(inputs[w] / inputs[h])
    if (exact) {
      inputs[w] = width
      inputs[h] = height
    } else if (own !== shape && own !== 'square' && shape !== 'square') {
      ;[inputs[w], inputs[h]] = [inputs[h], inputs[w]]
    } else if (own !== shape) {
      const pixels = inputs[w] * inputs[h]
      inputs[w] = step(Math.sqrt(pixels * ratio))
      inputs[h] = step(Math.sqrt(pixels / ratio))
    }
    out[id] = { ...node, inputs }
  }
  return out
}

/** A WebP's [width, height]: lossy (VP8), lossless (VP8L) or with extras (VP8X); null when it says none. */
function webpSize(buffer) {
  const kind = buffer.subarray(12, 16).toString('latin1')
  if (kind === 'VP8X' && buffer.length >= 30) return [buffer.readUIntLE(24, 3) + 1, buffer.readUIntLE(27, 3) + 1]
  if (kind === 'VP8 ' && buffer.length >= 30) return [buffer.readUInt16LE(26) & 0x3fff, buffer.readUInt16LE(28) & 0x3fff]
  if (kind === 'VP8L' && buffer.length >= 25) {
    const bits = buffer.readUInt32LE(21)
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1]
  }
  return null
}

/** A picture's [width, height] from its PNG, JPEG or WebP header, or null. */
export function pictureSize(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 24) return null
  if (buffer.readUInt32BE(0) === 0x89504e47) return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)]
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return webpSize(buffer)
  if (buffer[0] !== 0xff || buffer[1] !== 0xd8) return null
  for (let at = 2; at + 9 < buffer.length;) {
    if (buffer[at] !== 0xff) return null
    const marker = buffer[at + 1]
    // A start-of-frame (not DHT, JPG or DAC) holds the size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return [buffer.readUInt16BE(at + 7), buffer.readUInt16BE(at + 5)]
    at += 2 + buffer.readUInt16BE(at + 2)
  }
  return null
}

/**
 * A negative prompt for a workflow without {{negative}}: added after the text
 * of each text encoder a sampler takes as its negative (a 立绘's "detailed
 * background", a background's "people"): its text, both of SDXL's (text_g, text_l),
 * or the negative of a loader that writes the prompts itself.
 */
export function withNegative(workflow, negative) {
  if (!negative || JSON.stringify(workflow).includes('{{negative}}')) return workflow
  // One text for both: the negative would go into the prompt too.
  const positive = new Set(promptTargets(workflow, 'positive').map(({ id, key }) => `${id}:${key}`))
  const out = { ...workflow }
  for (const { id, key } of promptTargets(workflow, 'negative')) {
    if (positive.has(`${id}:${key}`)) continue
    const inputs = { ...out[id].inputs }
    inputs[key] = [inputs[key].replace(/[,，\s]+$/, ''), negative].filter(Boolean).join(', ')
    out[id] = { ...out[id], inputs }
  }
  return out
}

// Where nodes hold a prompt's words: CLIP encoders (SD's text, SDXL's text_g and text_l,
// SD3's and Flux's clip_l and t5xxl), and text, string and primitive nodes feeding them.
const TEXT_KEYS = ['text', 'text_g', 'text_l', 'clip_g', 'clip_l', 't5xxl', 'string', 'prompt', 'value']
const TEXT_NODE = /text|prompt|string|primitive/i

/**
 * Where the prompt the samplers take as `role` ('positive' or 'negative') is
 * written, as [{ id, key }] of literal texts: followed back from each sampler
 * (or guider) through links, past text nodes feeding the encoder and the
 * ControlNets or conditioning nodes in between, at most 8 nodes deep. A zeroed
 * conditioning has none. (DSH Tavern's image plugin reads workflows this way.)
 */
function promptTargets(workflow, role) {
  const found = new Map()
  for (const node of Object.values(workflow)) {
    const link = node?.inputs?.[role]
    if (!Array.isArray(link)) continue
    const seen = new Set()
    const queue = [[String(link[0]), 0]]
    while (queue.length) {
      const [id, hop] = queue.shift()
      const at = workflow[id]
      if (!at || seen.has(id) || hop > 8) continue
      seen.add(id)
      const type = String(at.class_type ?? '')
      if (/ConditioningZeroOut/i.test(type)) continue
      const inputs = at.inputs ?? {}
      const follow = value => Array.isArray(value) && queue.push([String(value[0]), hop + 1])
      // A loader that encodes the prompts itself (the Efficient Loader) holds them as its own positive and negative.
      if (typeof inputs[role] === 'string') {
        found.set(`${id}:${role}`, { id, key: role })
        continue
      }
      // A concatenation's first part is usually the separator.
      const keys = TEXT_NODE.test(type) ? (/StringConcatenate/i.test(type) ? ['string_b'] : TEXT_KEYS).filter(key => key in inputs) : []
      if (keys.length) {
        for (const key of keys) typeof inputs[key] === 'string' ? found.set(`${id}:${key}`, { id, key }) : follow(inputs[key])
        continue
      }
      // A ControlNet takes both and passes each on its own way; other conditioning nodes pass on theirs.
      if (Array.isArray(inputs.positive) && Array.isArray(inputs.negative)) follow(inputs[role])
      else for (const [key, value] of Object.entries(inputs)) if (/conditioning/i.test(key)) follow(value)
    }
  }
  return [...found.values()]
}

// What the families are called to the player.
const FAMILY_NAME = { sd1: 'SD 1.5', sd2: 'SD 2', sdxl: 'SDXL', flux: 'Flux' }

/**
 * A model's family: 'sd1', 'sd2', 'sdxl', 'flux', or '' when it can't be told.
 * From what the file says of itself (ComfyUI's /view_metadata: kohya's ss_* and
 * modelspec fields), else from its name (waiIllustriousSDXL, a "…flux…" file).
 * ComfyUI loads a LoRA of another family without complaint and leaves it out.
 */
export function modelFamily(meta, name = '') {
  const by = text => {
    const value = String(text ?? '')
    if (/flux/i.test(value)) return 'flux'
    if (/sdxl|(^|[^a-z])xl([^a-z]|$)|illustrious|pony|noob|animagine/i.test(value)) return 'sdxl'
    if (/sd_v2|stable-diffusion-v2/i.test(value)) return 'sd2'
    if (/sd_v1|stable-diffusion-v1|v1-5|v1\.5|sd-?1\.?5|sd15/i.test(value)) return 'sd1'
    return ''
  }
  return by(meta?.['modelspec.architecture']) || by(meta?.ss_base_model_version) || (meta?.ss_v2 === 'True' ? 'sd2' : '') || by(meta?.ss_sd_model_name) || by(name)
}

/**
 * Why ComfyUI refused a workflow (POST /prompt answered 400 with node_errors), for
 * the player: a file it does not have named, else the first node's error. '' when
 * the answer says nothing usable.
 */
export function comfyRefusal(text, { simple = false } = {}) {
  let json
  try {
    json = JSON.parse(String(text ?? ''))
  } catch {
    return ''
  }
  const [id, node] = Object.entries(json?.node_errors ?? {}).find(([, value]) => value?.errors?.length) ?? []
  const first = node?.errors?.[0]
  if (!first) {
    const error = json?.error
    return error?.message ? msg`ComfyUI 不接受这个工作流：${[error.message, error.details].filter(Boolean).join('：').slice(0, 200)}` : ''
  }
  const { input_name: input, received_value: value } = first.extra_info ?? {}
  if (first.type === 'value_not_in_list' && input === 'lora_name') return msg`ComfyUI 里没有 LoRA「${value}」：到「画风与 LoRA」或角色名册里重新选一个（选的时候 ComfyUI 要开着）`
  // 简单模式: the file was picked in the settings, not written in a workflow.
  if (first.type === 'value_not_in_list' && input && simple) return msg`ComfyUI 里没有「${value}」（${input}）：在「配图与声音」的简单模式里点「读取模型」重新选`
  if (first.type === 'value_not_in_list' && input) return msg`ComfyUI 里没有「${value}」（${node.class_type} 节点 ${id} 的 ${input}）：把工作流里的文件名改成 ComfyUI 里有的，再导入`
  const details = String(first.details ?? '').slice(0, 160)
  return msg`ComfyUI 不接受这个工作流：${node.class_type} 节点 ${id}：${first.message}${details ? msg`（${details}）` : ''}`
}

/** Why a prompt ComfyUI took failed while it ran (its history's execution_error). */
export function comfyFailure(entry) {
  const failed = (entry?.status?.messages ?? []).find(message => Array.isArray(message) && message[0] === 'execution_error')?.[1]
  if (!failed) return msg`ComfyUI 执行出错，去 ComfyUI 界面看看是哪个节点`
  const said = String(failed.exception_message ?? '').trim().slice(0, 200)
  const memory = /out of memory|OutOfMemory|allocat/i.test(said) ? msg`（显存不够：画幅小一点，或者先关掉别的占显存的程序）` : ''
  return msg`ComfyUI 执行出错：${failed.node_type} 节点 ${failed.node_id}：${said}${memory}`
}

// CLIPLoader's type for a diffusion model, by its name: the families whose files say what they are.
const CLIP_TYPES = [
  [/flux/i, 'flux'],
  [/krea/i, 'krea2'],
  [/qwen/i, 'qwen_image'],
  [/anima/i, 'stable_diffusion'],
  [/sd3|stable.?diffusion.?3/i, 'sd3'],
  [/hidream/i, 'hidream'],
  [/chroma/i, 'chroma'],
  [/lumina|neta|z.?image/i, 'lumina2'],
]

/** The text encoder type a diffusion model takes, told from its file name, or ''. */
export function clipTypeOf(model) {
  return CLIP_TYPES.find(([name]) => name.test(String(model ?? '')))?.[1] ?? ''
}

/**
 * ComfyUI's 简单模式: the workflow for the model picked in the settings, with
 * the tavern's placeholders in it, or null when no model is picked. A
 * checkpoint: its own text encoder and VAE. A diffusion model: its text
 * encoder (two for Flux: DualCLIPLoader) and VAE loaded apart. One empty
 * latent serves both: ComfyUI gives it the channels the model takes.
 */
export function simpleWorkflow(media) {
  const model = String(media?.comfyModel ?? '').trim()
  if (!model) return null
  const unet = media.comfyTemplate === 'unet'
  const workflow = {}
  let modelOut
  let clipOut
  let vaeOut
  if (unet) {
    if (!media.comfyClip) throw httpError(400, msg`ComfyUI 简单模式还没选文本编码器：在「配图与声音」里点「读取模型」选一个`)
    if (!media.comfyVae) throw httpError(400, msg`ComfyUI 简单模式还没选 VAE：在「配图与声音」里点「读取模型」选一个`)
    const type = media.comfyClipType || clipTypeOf(model)
    if (!type) throw httpError(400, msg`认不出「${model}」要哪种文本编码器：在简单模式里选一下编码器类型`)
    workflow[1] = { class_type: 'UNETLoader', inputs: { unet_name: model, weight_dtype: 'default' } }
    workflow[2] = media.comfyClip2
      ? { class_type: 'DualCLIPLoader', inputs: { clip_name1: media.comfyClip, clip_name2: media.comfyClip2, type } }
      : { class_type: 'CLIPLoader', inputs: { clip_name: media.comfyClip, type } }
    ;[modelOut, clipOut] = [['1', 0], ['2', 0]]
  } else {
    workflow[1] = { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: model } }
    ;[modelOut, clipOut, vaeOut] = [['1', 0], ['1', 1], ['1', 2]]
  }
  if (media.comfyVae) {
    workflow[3] = { class_type: 'VAELoader', inputs: { vae_name: media.comfyVae } }
    vaeOut = ['3', 0]
  }
  workflow[4] = { class_type: 'CLIPTextEncode', _meta: { title: 'Positive' }, inputs: { text: '{{prompt}}', clip: clipOut } }
  workflow[5] = { class_type: 'CLIPTextEncode', _meta: { title: 'Negative' }, inputs: { text: '{{negative}}', clip: clipOut } }
  workflow[6] = { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}', batch_size: 1 } }
  workflow[7] = {
    class_type: 'KSampler',
    inputs: {
      seed: '{{seed}}', steps: media.comfySteps ?? DEFAULT_MEDIA.comfySteps, cfg: media.comfyCfg ?? DEFAULT_MEDIA.comfyCfg,
      sampler_name: media.comfySampler || DEFAULT_MEDIA.comfySampler, scheduler: media.comfyScheduler || DEFAULT_MEDIA.comfyScheduler, denoise: 1,
      model: modelOut, positive: ['4', 0], negative: ['5', 0], latent_image: ['6', 0],
    },
  }
  workflow[8] = { class_type: 'VAEDecode', inputs: { samples: ['7', 0], vae: vaeOut } }
  workflow[9] = { class_type: 'SaveImage', inputs: { filename_prefix: 'cicatavern', images: ['8', 0] } }
  return workflow
}

/** An imported workflow as kept: API format, SillyTavern's placeholders written as this app's. */
export function checkWorkflow(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw httpError(400, msg`工作流必须是 ComfyUI「导出（API）」的 JSON`)
  const nodes = Object.values(json)
  if (!nodes.length || !nodes.every(n => n && typeof n === 'object' && n.class_type)) throw httpError(400, msg`这不是 API 格式的工作流：在 ComfyUI 里用「导出（API）」`)
  const workflow = mapStrings(json, text => text.replace(/%(prompt|negative_prompt|seed|width|height|char_avatar)%/g, (_, key) => `{{${PERCENT[key]}}}`))
  // No %prompt%: the prompt goes where the samplers' positive is written, in place of the words exported with it.
  if (!JSON.stringify(workflow).includes('{{prompt}}')) {
    for (const { id, key } of promptTargets(workflow, 'positive')) workflow[id].inputs[key] = '{{prompt}}'
  }
  const text = JSON.stringify(workflow)
  if (!text.includes('{{prompt}}')) throw httpError(400, msg`工作流里没有 %prompt% 占位符：在 ComfyUI 里把正向提示词改成 %prompt% 再导出。不要写 {{prompt}}，ComfyUI 导出时会把花括号去掉，只剩 prompt。`)
  // SillyTavern's others (%model%, %steps%…): ComfyUI would refuse the words as values.
  const unfilled = [...new Set([...text.matchAll(/"(%[a-z_]+%)"/g)].map(m => m[1]))]
  if (unfilled.length) throw httpError(400, msg`工作流里有酒馆不会填的占位符 ${unfilled.join(' ')}：在 JSON 里改成具体的值（模型文件名、步数等）再导入`)
  return workflow
}

// What pulls a picture off its plain background: a card LoRA trained on close-ups by a window
// drew 立绘 and 人设图 that way on the real ComfyUI until these were in the negative.
const OFF_PLAIN = 'detailed background, gradient background, indoors, window, wall, light rays, close-up, head out of frame'
// A cast member's reference picture: one person, nothing else to copy from it (the visual novel cuts it out too).
const PORTRAIT_SCENE = 'solo, upper body, looking at viewer, simple background, white background'
const PORTRAIT_NEGATIVE = 'nsfw, multiple views, text'
const SKILL_NEGATIVE = 'text, letters, watermark, signature, user interface, multiple views, nsfw'
const REFERENCE_NEGATIVE = `${PORTRAIT_NEGATIVE}, ${OFF_PLAIN}`
// A card's avatar (修改角色卡 → 生成头像): square, the face and shoulders filling it.
const AVATAR_SCENE = 'solo, portrait, face and shoulders, close-up, looking at viewer, simple background'
const AVATAR_NEGATIVE = 'nsfw, multiple views, text, full body, lower body'
// 立绘 for the visual novel mode: the page cuts the white out, so nothing may touch the edges but the body.
const SPRITE_SCENE = 'solo, upper body, cowboy shot, looking at viewer, standing, simple background, white background, full color'
// The same for models that read sentences (Krea 2, Flux, Qwen-Image): they take the tags loosely and paint splashes
// on the white, and a workflow at CFG 1 has no negative prompt to stop them.
// The framing first: read in order, it went unheeded at the end (whole figures, small on the stage).
const SPRITE_SCENE_NATURAL = `A half-body character sprite framed from the mid-thighs up, the legs cut off by the bottom edge and the feet out of frame, ${SPRITE_SCENE.replace(', standing', '')}, isolated on a flat, clean, pure white background with nothing else on it`
// A 动作 of the player's own (plans/85) says itself how they hold themselves and where they look: the rest of the framing.
const POSED = scene => scene.replace(', looking at viewer', '').replace(', standing', '')
// One of the cast drawn whole (a 形态: a creature, a beast's stage): nothing cut off by the edges.
const WHOLE_SCENE = 'solo, full body, simple background, white background, full color'
const WHOLE_SCENE_NATURAL = `The whole figure in frame from head to feet or tail, nothing cut off by the edges, ${WHOLE_SCENE}, isolated on a flat, clean, pure white background with nothing else on it`
const SPRITE_NEGATIVE = `multiple views, text, scenery, ${OFF_PLAIN}, frame, border, nsfw`
// A 立绘 ends at the thighs: shoes and socks in the outfit (and "standing" to a model reading sentences) draw the whole figure.
const FOOTWEAR = /\b(boots?|shoes?|sneakers?|heels?|sandals?|loafers?|slippers?|socks?|footwear|barefoot)\b|靴|鞋|袜|赤脚|光脚/i
// 表情包 (drawSticker): how much of the character a sticker shows, as tags and in words.
const STICKER_FRAMES = {
  half: { tags: 'upper body, big head, small body', words: 'half-body chibi drawn to the chest, big head and small body, big eyes' },
  full: { tags: 'full body, chibi, two-head-tall', words: 'full-body chibi two heads tall, a lively exaggerated pose' },
  head: { tags: 'portrait, face focus, big head', words: 'just a big head, the face filling the picture' },
}
/** What someone wears, as their picture shows it: all of it in a whole figure (取景), no shoes and socks above the thighs. */
const clothesShown = (entry, outfit) => (entry.whole ? String(outfit ?? '').trim() : spriteOutfit(outfit))
/** The scene of someone's 立绘, by their 取景: as tags or in words; `pose`: a 动作, which says itself how they stand. */
function spriteScene(entry, { tags, pose = false }) {
  if (entry.whole) return tags ? WHOLE_SCENE : WHOLE_SCENE_NATURAL
  const scene = tags ? SPRITE_SCENE : SPRITE_SCENE_NATURAL
  return pose ? POSED(scene) : scene
}
export const spriteOutfit = outfit => String(outfit ?? '').split(/[,，、;；]/).map(part => part.trim()).filter(part => part && !FOOTWEAR.test(part)).join(', ')

// ─── NovelAI ────────────────────────────────────────────────────────────

// 23 steps is the site's default and inside Opus's free generations (≤28).
const NAI_STEPS = 23

/** The generate-image body the NovelAI site sends for a V4-style model (V4, V4.5, V5). */
export function naiRequest({ model, prompt, negative, width, height, seed, characters = [], reference = null }) {
  const centers = c => [{ x: c.x, y: c.y }]
  const coords = characters.some(c => c.positioned)
  const body = {
    input: prompt,
    model,
    action: 'generate',
    parameters: {
      params_version: 3,
      width,
      height,
      scale: 5,
      sampler: 'k_euler_ancestral',
      steps: NAI_STEPS,
      n_samples: 1,
      ucPreset: 3, // "none": the negative prompt below is the whole of it
      qualityToggle: false,
      seed,
      noise_schedule: 'karras',
      cfg_rescale: 0,
      sm: false,
      sm_dyn: false,
      dynamic_thresholding: false,
      legacy: false,
      legacy_v3_extend: false,
      deliberate_euler_ancestral_bug: false,
      prefer_brownian: true,
      negative_prompt: negative,
      characterPrompts: characters.map(c => ({ prompt: c.prompt, uc: '', center: { x: c.x, y: c.y }, enabled: true })),
      v4_prompt: { caption: { base_caption: prompt, char_captions: characters.map(c => ({ char_caption: c.prompt, centers: centers(c) })) }, use_coords: coords, use_order: true },
      v4_negative_prompt: { caption: { base_caption: negative, char_captions: characters.map(c => ({ char_caption: '', centers: centers(c) })) }, legacy_uc: false },
    },
  }
  // 精准参考, as the site sends it. V4.5: strength 1, secondary 1 − fidelity. V5 (since 2026-11-24): a strength and no
  // fidelity, and a word for whether the clothes in the picture come along (V4.5 has none for it).
  if (reference) {
    const v5 = isV5(model)
    const what = reference.style
      ? v5 && !reference.keepOutfit ? 'character&style_anyoutfit' : 'character&style'
      : v5 && reference.keepOutfit ? 'character_mainoutfit' : 'character'
    Object.assign(body.parameters, {
      director_reference_images: [reference.image],
      director_reference_descriptions: [{ caption: { base_caption: what, char_captions: [] }, legacy_uc: false }],
      director_reference_strength_values: [v5 ? reference.strength : 1],
      director_reference_secondary_strength_values: [v5 ? 0 : Math.round((1 - reference.fidelity) * 100) / 100],
      director_reference_information_extracted: [1],
    })
  }
  return body
}

/** Whether a model can draw by a reference picture: V4.5 and V5, not the older ones. */
export const takesReference = model => /^nai-diffusion-(4-5|5)-/.test(model)

/** The V4.5 model in place of one that takes no reference picture, or of V5 with its allowance used up. */
export function v45Model(model) {
  return /curated/.test(model) ? 'nai-diffusion-4-5-curated' : 'nai-diffusion-4-5-full'
}

const isV5 = model => /^nai-diffusion-5-/.test(model)
const V5_LOW = 10 // percent of the V5 allowance at which pictures get a note

/** "2.2 小时" / "40 分钟". */
function waitText(minutes) {
  return minutes >= 60 ? msg`${Math.round(minutes / 6) / 10} 小时` : msg`${Math.max(1, Math.round(minutes))} 分钟`
}

/**
 * NovelAI's /user/subscription in the app's terms. `usage` is the V5 allowance
 * (percent left, plus any bought; seconds until the next percent comes back).
 */
export function naiAccount(json) {
  const steps = json?.trainingStepsLeft ?? {}
  const anlas = (Number(steps.fixedTrainingStepsLeft) || 0) + (Number(steps.purchasedTrainingSteps) || 0)
  const tier = [msg`免费`, 'Tablet', 'Scroll', 'Opus'][json?.tier] ?? `tier ${json?.tier}`
  const usage = json?.usage
  const v5 = usage && Number.isFinite(Number(usage.percent))
    ? (() => {
        const percent = Math.max(0, Math.round(Number(usage.percent)))
        const bought = Math.max(0, Math.round(Number(usage.purchasedPercent) || 0))
        const seconds = Number(usage.timeUntilNextPercent)
        return {
          percent,
          purchasedPercent: bought,
          empty: usage.isNegative === true || percent + bought <= 0,
          nextPercentMinutes: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds / 60) : null,
        }
      })()
    : null
  const renewsAt = Number(json?.expiresAt) > 0 ? new Date(Number(json.expiresAt) * 1000).toISOString() : null
  return { tier, active: json?.active !== false, anlas, v5, renewsAt }
}

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex')

/** The first file of a zip (NovelAI answers with one); a bare image passes through. */
export function unzipFirst(buffer) {
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE) || (buffer[0] === 0xff && buffer[1] === 0xd8)) return buffer
  const end = buffer.lastIndexOf(Buffer.from('504b0506', 'hex'))
  if (buffer.length < 30 || buffer.readUInt32LE(0) !== 0x04034b50 || end < 0) throw new Error(msg`返回的既不是图片也不是 zip`)
  const entry = buffer.readUInt32LE(end + 16)
  if (buffer.readUInt32LE(entry) !== 0x02014b50) throw new Error(msg`zip 目录损坏`)
  const method = buffer.readUInt16LE(entry + 10)
  const size = buffer.readUInt32LE(entry + 20)
  const local = buffer.readUInt32LE(entry + 42)
  const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28)
  const data = buffer.subarray(start, start + size)
  if (method === 0) return Buffer.from(data)
  if (method === 8) return inflateRawSync(data)
  throw new Error(msg`zip 压缩方式 ${method} 不认识`)
}

/** A pasted persistent token (pst-…): printable, no spaces. */
/**
 * Another address for NovelAI's image API (a relay that takes NovelAI's own requests): http(s), without the path the
 * app adds itself; '' (or the official one) for NovelAI's own.
 */
export function cleanNaiUrl(value) {
  const url = plainAddress(value).replace(/\/+(ai\/generate-image(-stream)?|user\/subscription)\/?$/i, '').replace(/\/+$/, '')
  if (!url || /^https:\/\/image\.novelai\.net$/i.test(url)) return ''
  if (!/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(url)) throw httpError(400, msg`NovelAI 接口地址要写成 http:// 或 https:// 开头的网址`)
  return url
}

/** 手动填地址 (imageUrl): written to /v1, as a provider's Base URL; '' for none. One pasted with its path loses it. */
export function cleanImageUrl(value) {
  const url = plainAddress(String(value ?? '').replace(/\s+/g, '')).replace(/\/+images\/(generations|edits)\/?$/i, '').replace(/\/+$/, '')
  if (!url) return ''
  let parsed
  try {
    parsed = new URL(url)
  } catch {
    parsed = null
  }
  if (!parsed || !/^https?:$/.test(parsed.protocol) || url.length > 300) throw httpError(400, msg`生图接口地址要写成 http:// 或 https:// 开头的网址，写到 /v1 为止`)
  if (parsed.username || parsed.password) throw httpError(400, msg`生图接口地址里不要带账号密码，密钥填在 API Key 里`)
  return url
}

export function cleanImageKey(value) {
  const key = plainText(value).replace(/^Bearer\s+/i, '')
  if (!/^[!-~]{8,4000}$/.test(key)) throw httpError(400, msg`生图接口的 API Key 格式不对：只能是一串不带空格的字母、数字和符号`)
  return key
}

export function cleanNaiToken(value) {
  const token = plainText(value).replace(/^Bearer\s+/i, '')
  if (!/^[!-~]{16,1000}$/.test(token)) throw httpError(400, msg`NovelAI 令牌格式不对：在 NovelAI 网页「设置 → Account → Get Persistent API Token」复制（pst- 开头）`)
  return token
}

function multipart(fields) {
  const boundary = `----agent-tavern-${newId()}`
  const parts = []
  for (const [name, value] of Object.entries(fields)) {
    if (value === undefined || value === null) continue
    if (value && Buffer.isBuffer(value.buffer)) {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"; filename="${value.filename}"\r\nContent-Type: ${value.type}\r\n\r\n`))
      parts.push(value.buffer, Buffer.from('\r\n'))
    } else {
      parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`))
    }
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`))
  return { contentType: `multipart/form-data; boundary=${boundary}`, buffer: Buffer.concat(parts) }
}

function extOf(contentType, buffer) {
  if (/jpe?g/.test(contentType) || (buffer[0] === 0xff && buffer[1] === 0xd8)) return 'jpg'
  if (/webp/.test(contentType) || buffer.subarray(8, 12).toString() === 'WEBP') return 'webp'
  return 'png'
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * @param store - for settings, providers and file locations.
 * @param proxy - the app's proxy for providers set to follow it: a URL, or a
 *   function read on every request (the setting can change while running).
 * @param askInContext - engine.askInContext, for prompts written inside the conversation.
 * @param novelai - NovelAI base URLs (tests point them at a fake server).
 * @param voiceUrls - cloud speech addresses, the same way: { fish, minimax: { cn, intl }, moss }.
 * @param features - the edition's capabilities (edition.mjs); without the
 *   xiaoya bridge assumed, no voice service is configured by default.
 * @param ownBackends - this install's own image backends, beside IMAGE_BACKENDS:
 *   { id, status({ model: the one saved }) → { id, name, ready, need, hint, models: [{ id, label }], model, fields, guide },
 *   draw({ prompt, negative, shape, size, references: [Buffer], model, signal }) → { buffer, label, note },
 *   save(name, value) }. `pictures: false`: it cannot draw from one, and gets no references. `literal`: it takes the
 *   words as written, as SD WebUI does, so the card's 画风 goes in first and `negative` has all there is to keep out.
 *   `fields` ([{ name, label, hint, value, secret, number }]): settings of its own, which it keeps itself (save), apart
 *   from the media settings: what is this device's alone, or a key.
 * @param history - createDrawHistory() (抽图历史): a reference picture drawn or
 *   uploaded again keeps the one before, and an avatar drawn is kept until taken.
 */
export function createMedia(store, { proxy = null, askInContext = null, novelai = {}, voiceUrls = {}, features = null, ownBackends = [], history = null, naiRetry = 4000, comfyTimes = {}, eyeTimes = {} } = {}) {
  // 立绘微动's eye edits (plans/33): how long one may take before it is given up and tried once more.
  const eyeWait = { edit: 3 * 60 * 1000, ...eyeTimes }
  // ComfyUI: how often a picture is looked for, how long it may run, and how long it may wait its turn behind others.
  const comfyWait = { poll: 1500, run: 10 * 60 * 1000, queue: 60 * 60 * 1000, ...comfyTimes }
  // ComfyUI address, LoRA and model → what the picture's note says when they are not of one family ('' when they are).
  const families = new Map()
  const proxyNow = typeof proxy === 'function' ? proxy : () => proxy
  const defaults = mediaDefaults(features)
  const backends = [...IMAGE_BACKENDS, ...ownBackends.map(own => own.id)]
  // Since 2026-09-21 api.novelai.net refuses third-party tools ("update to the
  // image URL"); generation and the subscription lookup both live on the image host.
  const naiImageUrl = novelai.imageUrl ?? 'https://image.novelai.net'
  const mediaDir = chatId => path.join(store.dirs.root, 'media', chatId)

  async function settings() {
    // One saved setting this build would refuse is its default, not every setting unreadable.
    return cleanMedia((await store.getSettings()).media ?? {}, defaults, defaults, { backends, refused: [] })
  }

  /** The player's 附加提示词 for the helper calls here (角色名册, 判断表情, 场景背景): context.mjs toolNote. */
  const helperNote = async () => toolNote(await store.getSettings(), 'helper')

  /** A settings form or patch over the saved settings (PUT /api/media/settings). */
  const cleanSettings = (input, previous, refused = null) => cleanMedia(input, previous, defaults, { backends, refused })

  /** This install's own image backends as the page offers them, each with the model it draws with. */
  async function ownBackendViews() {
    const media = await settings()
    return Promise.all(ownBackends.map(async own => {
      const view = await own.status({ model: media.localModels?.[own.id] ?? '' })
      return { ...view, model: media.localModels?.[own.id] || view.model }
    }))
  }

  /** One setting of an own backend's (its status fields), kept by it. */
  const saveOwn = (id, name, value) => ownBackends.find(own => own.id === id)?.save?.(name, value)

  const voices = createVoices({ root: store.dirs.root, settings, providers: () => store.getProviders(), proxy: proxyNow, features, urls: voiceUrls })
  const listen = createListen({ providers: () => store.getProviders(), proxy: proxyNow })

  // The imported workflow, and the ones for 背景 (a place's background, the page's) and for 立绘 (表情, a foe's picture)
  // when the player imported their own for those: tuned apart (a landscape model; a white background and a character LoRA).
  const workflowFile = purpose => path.join(store.dirs.root, purpose ? `comfy-workflow-${purpose}.json` : 'comfy-workflow.json')

  async function loadWorkflow(purpose = '') {
    try {
      return JSON.parse(await readFile(workflowFile(purpose), 'utf8'))
    } catch {
      return null
    }
  }

  /**
   * The workflow pictures are drawn with: for a background or a 立绘 (media.comfyPurpose) the one imported for it,
   * whatever the mode; else the imported one, or in 简单模式 the one built from the model picked.
   */
  async function drawingWorkflow(media) {
    const now = media ?? (await settings())
    const own = WORKFLOW_PURPOSES.includes(now.comfyPurpose) ? await loadWorkflow(now.comfyPurpose) : null
    if (own) return own
    return now.comfyMode === 'simple' ? simpleWorkflow(now) : loadWorkflow()
  }

  /** What the page shows of the workflows for 背景 and 立绘: { scene, sprite }, null where none is imported. */
  async function purposeWorkflows() {
    return Object.fromEntries(await Promise.all(WORKFLOW_PURPOSES.map(async purpose => [purpose, describeWorkflow(await loadWorkflow(purpose))])))
  }

  /**
   * What the connected ComfyUI has for 简单模式 to pick from (its /object_info):
   * the files for each loader, the text encoder types, samplers and schedulers.
   * @param url - the address typed in the form, or the saved one.
   */
  async function comfyModels(url) {
    const media = await settings()
    const base = typeof url === 'string' && url.trim() ? cleanMedia({ comfyUrl: url }, media).comfyUrl : media.comfyUrl
    const nodes = ['CheckpointLoaderSimple', 'UNETLoader', 'CLIPLoader', 'DualCLIPLoader', 'VAELoader', 'KSampler']
    let info
    try {
      info = Object.assign({}, ...(await Promise.all(nodes.map(async node => JSON.parse((await fetchBytes(`${base}/object_info/${node}`, { signal: AbortSignal.timeout(8000) })).buffer.toString('utf8'))))))
    } catch (error) {
      throw httpError(502, msg`连不上 ComfyUI（${base}）：先把它开起来，地址对了再读取。（${String(error?.message ?? error).slice(0, 120)}）`)
    }
    // An input's choices: [[...names], {...}] in the classic form, ['COMBO', { options }] in the newer one.
    const choices = (node, input) => {
      const entry = info[node]?.input?.required?.[input] ?? info[node]?.input?.optional?.[input]
      const list = Array.isArray(entry?.[0]) ? entry[0] : entry?.[1]?.options
      return Array.isArray(list) ? list.map(String) : []
    }
    return {
      checkpoints: choices('CheckpointLoaderSimple', 'ckpt_name'),
      unets: choices('UNETLoader', 'unet_name'),
      clips: [...new Set([...choices('CLIPLoader', 'clip_name'), ...choices('DualCLIPLoader', 'clip_name1')])],
      clipTypes: [...new Set([...choices('CLIPLoader', 'type'), ...choices('DualCLIPLoader', 'type')])],
      vaes: choices('VAELoader', 'vae_name'),
      samplers: choices('KSampler', 'sampler_name'),
      schedulers: choices('KSampler', 'scheduler'),
    }
  }

  /** @param purpose - '' (the one for everything), or 'scene' / 'sprite'; for those null takes it away (drawn with the other again). */
  async function saveWorkflow(json, purpose = '') {
    if (purpose && !WORKFLOW_PURPOSES.includes(purpose)) throw httpError(400, msg`没有这种用途的工作流`)
    if (purpose && json === null) {
      await rm(workflowFile(purpose), { force: true })
      return null
    }
    const workflow = checkWorkflow(json)
    await writeFile(workflowFile(purpose), JSON.stringify(workflow, null, 1), 'utf8')
    // The one for everything is kept by its tag too, for the 生图方案 saved with it.
    if (!purpose) {
      const media = await settings()
      await store.saveSettings({ media: { ...media, comfyWorkflowTag: await keepWorkflow(workflow) } })
      await pruneWorkflows(await settings())
    }
    return describeWorkflow(workflow)
  }

  // 生图方案 with their own workflow: every imported one is kept in comfy-workflows/ under its tag (a short hash of
  // it), as long as the settings or a plan name it; switching to a plan copies its one back over comfy-workflow.json.
  const workflowStore = path.join(store.dirs.root, 'comfy-workflows')
  const workflowTag = workflow => createHash('sha1').update(JSON.stringify(workflow)).digest('hex').slice(0, 12)

  async function keepWorkflow(workflow) {
    const tag = workflowTag(workflow)
    await mkdir(workflowStore, { recursive: true })
    await writeFile(path.join(workflowStore, `${tag}.json`), JSON.stringify(workflow, null, 1), 'utf8')
    return tag
  }

  /**
   * `media` with the imported workflow's tag, kept: one imported before plans kept workflows gets it here, once,
   * and so do the plans saved then that draw with the workflow (they drew with whichever was imported: this one).
   */
  async function tagWorkflow(media) {
    if (media.comfyWorkflowTag) return media
    const workflow = await loadWorkflow()
    if (!workflow) return media
    const tag = await keepWorkflow(workflow)
    const imagePresets = (media.imagePresets ?? []).map(p => (drawsWithWorkflow(p.settings) && !p.settings.comfyWorkflowTag ? { ...p, settings: { ...p.settings, comfyWorkflowTag: tag } } : p))
    const tagged = { ...media, comfyWorkflowTag: tag, imagePresets }
    await store.saveSettings({ media: tagged })
    return tagged
  }

  /** Makes the workflow kept under `tag` the imported one. False when there is none ('' or gone): nothing changes. */
  async function useWorkflowTag(tag) {
    if (!tag) return false
    let workflow
    try {
      workflow = JSON.parse(await readFile(path.join(workflowStore, `${tag}.json`), 'utf8'))
    } catch {
      return false
    }
    await writeFile(workflowFile(''), JSON.stringify(workflow, null, 1), 'utf8')
    return true
  }

  /**
   * Plans as saved over `previous`: one new, or whose settings changed (用现在的覆盖), and drawing with the workflow,
   * names the workflow imported now. The page may hold an older tag (imported in another window); the server knows.
   */
  function stampPresets(list, previous) {
    const before = new Map((previous.imagePresets ?? []).map(p => [p.id, JSON.stringify(p.settings)]))
    return list.map(preset => {
      const changed = before.get(preset.id) !== JSON.stringify(preset.settings)
      if (!changed || !drawsWithWorkflow(preset.settings) || preset.settings.comfyWorkflowTag === previous.comfyWorkflowTag) return preset
      return { ...preset, settings: { ...preset.settings, comfyWorkflowTag: previous.comfyWorkflowTag } }
    })
  }

  /** Drops the kept workflows neither `media` nor any of its plans names. */
  async function pruneWorkflows(media) {
    const named = new Set([media.comfyWorkflowTag, ...(media.imagePresets ?? []).map(p => p.settings.comfyWorkflowTag)].filter(Boolean))
    let files
    try {
      files = await readdir(workflowStore)
    } catch {
      return
    }
    await Promise.all(files.filter(file => /^[0-9a-f]{12}\.json$/.test(file) && !named.has(file.slice(0, 12))).map(file => rm(path.join(workflowStore, file), { force: true })))
  }

  function describeWorkflow(json) {
    if (!json) return null
    const text = JSON.stringify(json)
    let lora = ''
    try {
      lora = withLora(json, { name: 'x.safetensors' }) && Object.values(json).some(node => typeof node?.inputs?.ckpt_name === 'string') ? 'checkpoint' : 'model'
    } catch {
      // nothing to put a LoRA after
    }
    // At CFG 1 (turbo and distilled models) the sampler leaves the negative out altogether.
    const cfgs = Object.values(json).map(node => node?.inputs?.cfg).filter(cfg => typeof cfg === 'number')
    return {
      nodes: Object.keys(json).length,
      placeholders: ['prompt', 'negative', 'seed', 'width', 'height', 'reference'].filter(key => text.includes(`{{${key}}}`)),
      // What the tavern changes in it: the size (sizeNodes), the negative of a 立绘 or background, a LoRA.
      size: sizeNodes(json),
      negative: text.includes('{{negative}}') || JSON.stringify(withNegative(json, 'x')) !== text,
      unguided: cfgs.length > 0 && cfgs.every(cfg => cfg <= 1),
      lora,
    }
  }

  /** Helper model: the configured one, else the chat's own model when that is a provider. */
  async function helperTarget(chat, media) {
    const fallback = (await store.getSettings()).model
    const providers = await store.getProviders()
    const ref = [media.helperModel, chat.model, fallback].find((one, i) => one && (i === 0 || isProviderRef(one)) && !forStoriesOnly(one, providers))
    if (!ref) throw httpError(400, msg`还没选写画面提示词的辅助模型：在「配图与声音」里选一个供应商的模型`)
    return resolveRef(ref, providers)
  }

  /** @param moment - `reply` is the part to picture (画 CG), so a prompt written in the chat's own context is told it too. */
  async function writeImagePrompt(chat, node, { reply, input, moment = false }, signal) {
    const media = await settings()
    const card = await store.getCard(chat.cardId)
    const cardMedia = await looksOf(cleanCardMedia(card.media))
    const roster = cardMedia.roster
    const detail = media.promptDetail
    const rules = promptRulesOf(media, cardMedia)
    const worn = wearOn(chat, pathToNode(chat, node.id), roster)
    const count = moment ? 1 : media.imageCount ?? 1
    // A cast answers in its own format; an answer that ignored it is still usable as a plain prompt.
    // Either way somebody from the cast is in it when the answer left everyone out.
    const clean = answer => {
      const { text: told, anchor } = takeAnchor(answer)
      const { text, clothes } = worn.size ? takeClothes(told) : { text: told, clothes: [] }
      const prompt = (roster.length && cleanFrame(text, detail, { roster, userName: chat.names.user, passage: reply })) || cleanPrompt(text, media.promptStyle, detail)
      return { prompt: withSomeone(prompt, roster, chat.names.user, card.name, reply), anchor: moment ? '' : anchor, clothes }
    }
    // 一次画几张: the same, one by one; `shots` only where more than one came.
    const cleanAll = answer => {
      const all = (count > 1 ? splitShots(answer, count) : [answer]).map(clean).filter(shot => shot.prompt)
      const shots = all.map(shot => ({ prompt: withStyle(shot.prompt, cardMedia.style, media.promptStyle), anchor: shot.anchor }))
      return { prompt: shots[0]?.prompt ?? '', anchor: shots[0]?.anchor ?? '', clothes: all.flatMap(shot => shot.clothes), ...(shots.length > 1 ? { shots } : {}) }
    }
    let note = ''
    if (media.promptSource === 'chat' && askInContext) {
      const providers = await store.getProviders()
      const instruction = contextImageInstruction({ promptStyle: media.promptStyle, style: cardMedia.style, passage: node.parent && !moment ? '' : reply, roster, userName: chat.names.user, detail, rules, anchored: !moment, worn, count })
      const answer = await askInContext(chat.id, node.id, instruction, { maxTokens: promptMaxTokens(roster.length > 0, detail, count), signal })
      if (answer) {
        const { prompt, anchor, clothes, shots } = cleanAll(answer.text)
        if (!prompt) throw httpError(502, msg`对话模型没有写出提示词，可以「重写」，或改用辅助模型`)
        await saveClothes(chat.id, roster, worn, clothes)
        const u = answer.usage
        const total = u.input + u.cacheRead + u.cacheWrite
        return {
          prompt,
          ...(shots ? { shots } : {}),
          model: refLabel(answer.model, providers) ?? answer.model,
          cache: total ? Math.round((u.cacheRead / total) * 100) : null,
          inContext: true,
          anchor,
        }
      }
      note = ![node.model, chat.model || (await store.getSettings()).model].some(ref => forStoriesOnly(ref, providers)) ? msg`这段剧情是 Claude 订阅写的，借不了它的上下文，这次用辅助模型写。` : msg`写这段剧情的模型只写正文，借不了它的上下文，这次用辅助模型写。`
    }
    const { provider, modelId } = await helperTarget(chat, media)
    // The card and the story go to a model here too: with the 屏蔽词, as a turn sends them.
    const request = blockRequest(imagePromptRequest({ card, names: chat.names, reply, input, state: node.state, style: cardMedia.style, promptStyle: media.promptStyle, roster, detail, rules, anchored: !moment, worn, count }), await store.getBlockWords())
    let result
    try {
      result = await complete(provider, modelId, { ...request, signal }, { proxy: proxyNow() })
    } catch (error) {
      if (error.status) throw error
      throw httpError(502, providerError(provider, error))
    }
    const { prompt, anchor, clothes, shots } = cleanAll(result.text)
    if (!prompt) throw httpError(502, unreadReply(provider, result) ?? msg`${provider.name} · ${modelId} 没有写出提示词${result.stopReason ? msg`（${result.stopReason}）` : ''}：推理型模型可能把输出额度花在了思考上，辅助模型换个不带推理的快模型`)
    await saveClothes(chat.id, roster, worn, clothes)
    return { prompt, ...(shots ? { shots } : {}), model: `${provider.name} · ${modelId}`, note, anchor }
  }

  /** The tags of an outfit the story put someone in and nobody had described: the chat's from here on. */
  async function saveClothes(chatId, roster, worn, clothes) {
    if (!clothes.length) return
    await store.withChat(chatId, async () => {
      const fresh = await store.getChat(chatId)
      if (keepClothes(fresh, roster, worn, clothes)) await store.saveChat(fresh)
    })
  }

  async function avatarOf(cardId) {
    try {
      return await readFile(store.avatarPath(cardId))
    } catch {
      return null
    }
  }

  /** Whether the card's avatar is a face for `cast`: nobody is named, or someone in it (not the player) is the card's own character. */
  async function avatarFits(cardId, cast) {
    const members = cast?.characters ?? []
    if (!members.length) return true
    const card = await store.getCard(cardId).catch(() => null)
    if (!card?.name) return false
    return members.some(({ entry }) => !entry.player && [entry.name, ...String(entry.aliases ?? '').split(/[,，、]/)].map(name => name.trim()).some(name => name && card.name.includes(name)))
  }

  async function openaiImage(media, prompt, cardId, signal, cast = null) {
    const provider = media.imageProvider === IMAGE_URL_PROVIDER ? await urlProvider(media) : (await store.getProviders()).find(p => p.id === media.imageProvider)
    if (!provider) throw httpError(400, msg`还没选生图的供应商：在「配图与声音」里选`)
    if (provider.api === 'anthropic-messages') throw httpError(400, msg`${provider.name} 是 Anthropic 接口，没有生图接口`)
    if (!media.imageModel) throw httpError(400, msg`还没填生图模型`)
    // Someone else in the picture is never drawn from the card's avatar. A model with no edits endpoint draws without one.
    const reference = media.imageReference && editsImages(media.imageEditModel || media.imageModel) ? (cast?.lead && (await refFor(cardId, cast.lead))) || ((await avatarFits(cardId, cast)) ? await avatarOf(cardId) : null) : null
    // OpenRouter draws through chat (Gemini and GPT image models answer with a picture).
    if (/openrouter\.ai/i.test(provider.baseURL)) return { buffer: await chatImage(provider, media, prompt, reference, signal), note: '' }
    const wanted = imageSize('openai', media.imageShape, media)
    const sizeKey = `${provider.id}|${media.imageModel}|${wanted}`
    const size = squareOnly.has(sizeKey) ? PIXELS.openai.square : wanted
    let note = ''
    // A 背景 or a 立绘 asks for 1536×1024 or 1024×1536; a relay whose model takes only a square
    // answers 400 or 422. Drawn square then (and from then on, for that model), not refused.
    const generate = async () => {
      try {
        return await lessModeration(provider, media.imageModel, () =>
          providerRequest(provider, '/images/generations', {
            body: { model: media.imageModel, prompt, n: 1, size, ...formatFor(provider, media.imageModel) },
            signal,
            proxy: proxyNow(),
          }),
        )
      } catch (error) {
        if (size === PIXELS.openai.square || signal?.aborted || ![400, 422].includes(error.providerStatus) || REFUSAL.test(error.message ?? '')) throw error
        const square = await providerRequest(provider, '/images/generations', {
          body: { model: media.imageModel, prompt, n: 1, size: PIXELS.openai.square, ...formatFor(provider, media.imageModel) },
          signal,
          proxy: proxyNow(),
        }).catch(() => {
          throw error
        })
        squareOnly.add(sizeKey)
        note = [note, msg`${media.imageModel} 不接受 ${size} 这个尺寸，改画了方图。`].filter(Boolean).join(' ')
        return square
      }
    }
    let response
    try {
      const editModel = media.imageEditModel || media.imageModel
      const editKey = `${provider.id}|${editModel}`
      // An edit that is nothing without its picture (立绘微动's eyes): never drawn anew instead.
      if (media.mustEdit && (!reference || cannotEdit.has(editKey))) throw httpError(400, msg`${editModel} 不能照着图改，换一个能改图的模型或画图方式`)
      if (reference && cannotEdit.has(editKey)) {
        response = await generate()
        note = [msg`${editModel} 用不了参考图，这张没带参考图。可以在「配图与声音」里给参考图单独选一个能改图的模型。`, note].filter(Boolean).join(' ')
      } else if (reference) {
        try {
          response = await editWithReference(provider, { model: editModel, prompt, size, reference }, signal)
        } catch (error) {
          // The model cannot edit: grok2api's Web 2.0 route only generates (404 "模型不存在"), and a
          // relay with no edits route answers anything from 400 to 503 ("无可用渠道"). Drawn without
          // the reference instead of failing, and the next ones skip the edit. Not a moderation
          // refusal (the prompt is the trouble there), nor the network.
          if (signal?.aborted || !error.providerStatus || REFUSAL.test(error.message ?? '')) throw error
          // Remembered only where the answer says there is no such route or model; a busy or rate-limited relay
          // (429, a 5xx of the moment), or a size it turned away, is tried with the reference again next time.
          const noEdits = [404, 405, 501].includes(error.providerStatus) || NO_EDITS.test(error.message ?? '')
          if (noEdits) cannotEdit.add(editKey)
          if (media.mustEdit) throw noEdits ? httpError(400, msg`${editModel} 不能照着图改，换一个能改图的模型或画图方式`) : error
          response = await generate()
          note = [msg`${editModel} 用不了参考图（${String(error.message).slice(0, 80)}），这张没带参考图。可以在「配图与声音」里给参考图单独选一个能改图的模型（grok2api 的 Web 账号是 grok-imagine-image-edit）。`, note].filter(Boolean).join(' ')
        }
      } else {
        response = await generate()
      }
    } catch (error) {
      if (error.status || signal?.aborted) throw error
      throw httpError(502, imageError(provider, error))
    }
    let json
    try {
      json = JSON.parse(response.buffer.toString('utf8'))
    } catch {
      throw httpError(502, msg`${provider.name} 返回的不是图片结果`)
    }
    const item = json.data?.[0]
    if (item?.b64_json) return { buffer: Buffer.from(item.b64_json, 'base64'), note }
    if (item?.url) return { buffer: await linkedImage(provider, new URL(item.url, provider.baseURL).href, signal), note }
    throw httpError(502, msg`${provider.name} 没有返回图片${json.error?.message ? msg`：${json.error.message}` : ''}`)
  }

  /** The picture an image answer links to: a data: URL as it is, an http(s) one downloaded; a failure is the provider's. */
  async function linkedImage(provider, url, signal) {
    const data = /^data:image\/[\w.+-]+;base64,(.+)$/s.exec(url)?.[1]
    if (data) return Buffer.from(data, 'base64')
    try {
      if (!/^https?:/.test(url)) throw new Error(msg`图片地址不是 http(s)：${url.slice(0, 80)}`)
      return (await fetchBytes(url, { signal, proxy: provider.proxy === 'direct' ? null : proxyNow() })).buffer
    } catch (error) {
      if (signal?.aborted) throw error
      throw httpError(502, imageError(provider, error))
    }
  }

  // Images API models found this run to take no reference picture (provider|model), or only a square (provider|model|size).
  const cannotEdit = new Set()
  const squareOnly = new Set()
  // …or to refuse gpt-image's `moderation` field (a relay that does not pass it on): asked without it from then on.
  const noModeration = new Set()
  const formatFor = (provider, model) => {
    const { moderation, ...rest } = imageFormat(model)
    return moderation && !noModeration.has(`${provider.id}|${model}`) ? { ...rest, moderation } : rest
  }
  /** `ask()` again without the moderation field when the answer was that the field is unknown. */
  const lessModeration = async (provider, model, ask) => {
    try {
      return await ask()
    } catch (error) {
      const key = `${provider.id}|${model}`
      if (!imageFormat(model).moderation || noModeration.has(key) || !moderationRefused(error)) throw error
      noModeration.add(key)
      return ask()
    }
  }

  /**
   * /images/edits with the avatar as reference. JSON with a data URL first
   * (grok2api accepts nothing else); a server that wants the classic
   * multipart form gets it on the second try.
   */
  async function editWithReference(provider, { model, prompt, size, reference }, signal) {
    const dataUrl = `data:${reference[0] === 0xff ? 'image/jpeg' : 'image/png'};base64,${reference.toString('base64')}`
    try {
      return await lessModeration(provider, model, () =>
        providerRequest(provider, '/images/edits', {
          body: { model, prompt, n: 1, size, ...formatFor(provider, model), image: { url: dataUrl } },
          signal,
          proxy: proxyNow(),
        }),
      )
    } catch (error) {
      const wantsForm = error.providerStatus === 415 || /multipart|form-data|image.+file|must be a file/i.test(error.message)
      if (!wantsForm || signal?.aborted) throw error
      return providerRequest(provider, '/images/edits', {
        body: multipart({ model, prompt, n: '1', size, ...formatFor(provider, model), image: { buffer: reference, filename: 'reference.png', type: 'image/png' } }),
        signal,
        proxy: proxyNow(),
      })
    }
  }

  /**
   * An image model behind chat completions (OpenRouter: google/gemini-…-image,
   * openai/gpt-…-image): asked for an image answer, the reference picture in the
   * message when there is one.
   */
  async function chatImage(provider, media, prompt, reference, signal) {
    const content = reference
      ? [{ type: 'image_url', image_url: { url: `data:image/${extOf('', reference) === 'jpg' ? 'jpeg' : extOf('', reference)};base64,${reference.toString('base64')}` } }, { type: 'text', text: `${prompt}\n\nKeep the character's face, hair and body from the picture above.` }]
      : prompt
    let response
    try {
      response = await providerRequest(provider, '/chat/completions', {
        body: { model: media.imageModel, messages: [{ role: 'user', content }], modalities: ['image', 'text'], image_config: { aspect_ratio: aspectRatio(media) } },
        signal,
        proxy: proxyNow(),
      })
    } catch (error) {
      if (error.status || signal?.aborted) throw error
      throw httpError(502, imageError(provider, error))
    }
    let json
    try {
      json = JSON.parse(response.buffer.toString('utf8'))
    } catch {
      throw httpError(502, msg`${provider.name} 返回的不是图片结果`)
    }
    const message = json.choices?.[0]?.message
    const url = message?.images?.[0]?.image_url?.url ?? ''
    if (/^(data:image\/|https?:)/.test(url)) return linkedImage(provider, url, signal)
    const said = typeof message?.content === 'string' ? message.content.trim().slice(0, 160) : ''
    throw httpError(502, msg`${provider.name} · ${media.imageModel} 没有返回图片${said ? msg`：${said}` : msg`：选一个能出图的模型（名字里带 image 的）`}`)
  }

  /**
   * Gemini's own image models (Nano Banana: generateContent answering with an
   * image). Cast members in the frame who have a reference picture go along
   * first (up to three), each named, so their faces stay the same.
   */
  async function geminiImage(media, prompt, cardId, signal, cast = null, { scenery = false } = {}) {
    const provider = (await store.getProviders()).find(p => p.id === media.geminiImageProvider)
    if (!provider) throw httpError(400, msg`还没选 Gemini 生图用的供应商：在「配图与声音 → 画图方式」里选用「Gemini API」或「Gemini Agent Platform」模板建的那个`)
    if (provider.api === 'anthropic-messages') throw httpError(400, msg`${provider.name} 是 Anthropic 接口，没有生图接口`)
    // A turned-off preview picked for one drawing (or kept in a card's choice) draws with the model in its place.
    const model = liveGeminiImageModel(media.geminiImageModel || DEFAULT_MEDIA.geminiImageModel)
    const parts = []
    if (media.geminiReference && !scenery && cardId) {
      for (const { entry } of cast?.characters ?? []) {
        if (parts.length >= 6) break
        const ref = await refFor(cardId, entry)
        if (!ref) continue
        const type = extOf('', ref) === 'jpg' ? 'jpeg' : extOf('', ref)
        parts.push({ text: `Reference picture of ${entry.name}: keep this face, hair and body in the new picture.` }, { inlineData: { mimeType: `image/${type}`, data: ref.toString('base64') } })
      }
    }
    parts.push({ text: prompt })
    const ask = config => googleRequest(provider, `/models/${model}:generateContent`, {
      body: { contents: [{ role: 'user', parts }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'], ...config }, safetySettings: geminiSafety(provider) },
      signal,
      proxy: proxyNow(),
    })
    let json
    try {
      try {
        json = await ask({ imageConfig: { aspectRatio: aspectRatio(media) } })
      } catch (error) {
        // An older model without aspect ratios: draw it square.
        if (error.providerStatus !== 400 || !/image_?config|aspect/i.test(error.message) || signal?.aborted) throw error
        json = await ask({})
      }
    } catch (error) {
      if (error.status || signal?.aborted) throw error
      const hint = error.providerStatus === 404 ? msg`（模型名不对，或者这个供应商不是 Google 的地址）` : ''
      throw httpError(502, `${imageError(provider, error)}${hint}`)
    }
    const candidate = json?.candidates?.[0]
    const image = candidate?.content?.parts?.find(part => part.inlineData?.data || part.inline_data?.data)
    if (image) return Buffer.from((image.inlineData ?? image.inline_data).data, 'base64')
    const said = (candidate?.content?.parts ?? []).map(part => part.text).filter(Boolean).join(' ').trim().slice(0, 160)
    const why = json?.promptFeedback?.blockReason || candidate?.finishReason || ''
    throw httpError(502, msg`${provider.name} · ${model} 没有画出图${why ? msg`（${why}）` : ''}${said ? msg`：${said}` : ''}`)
  }

  /**
   * Stable Diffusion WebUI or Forge (txt2img over its --api). The model is the
   * one loaded in the WebUI; the card's LoRA and a lone cast member's go in the
   * prompt as <lora:name:strength>, each with its trigger word.
   */
  async function sdwebuiImage(media, prompt, cardId, signal, cast = null, { scenery = false } = {}) {
    const cardMedia = cardId ? await looksOf(cleanCardMedia((await store.getCard(cardId)).media)) : DEFAULT_CARD_MEDIA
    const loras = lorasFor(cardMedia, cast, { scenery })
    prompt = styleFirst(prompt, scenery ? sceneryStyle(cardMedia.style) : cardMedia.style)
    // The trigger words first, the last LoRA's at the very front; the tags at the end, in order.
    for (const owner of loras) prompt = withTrigger(prompt, owner.loraTrigger)
    if (loras.length) prompt = `${prompt}, ${loras.map(owner => `<lora:${owner.lora.replace(/^.*[\\/]/, '').replace(/\.(safetensors|pt|ckpt)$/i, '')}:${owner.loraStrength}>`).join(', ')}`
    const [width, height] = imageSize('sdwebui', media.imageShape, media).split('x').map(Number)
    const body = {
      prompt,
      negative_prompt: [media.sdNegative, cardMedia.styleNegative, scenery ? SCENERY_NEGATIVE : ''].filter(Boolean).join(', '),
      steps: media.sdSteps,
      cfg_scale: media.sdCfg,
      sampler_name: media.sdSampler,
      width,
      height,
      seed: -1,
      batch_size: 1,
      n_iter: 1,
    }
    let result
    try {
      result = await postJson(`${media.sdUrl}/sdapi/v1/txt2img`, body, { signal })
    } catch (error) {
      if (signal?.aborted) {
        // Dropping the request doesn't stop the WebUI drawing: the next picture would wait behind this one.
        postJson(`${media.sdUrl}/sdapi/v1/interrupt`, {}, { signal: AbortSignal.timeout(5000) }).catch(() => {})
        throw error
      }
      if (/ECONNREFUSED/.test(String(error.message ?? error.code))) throw httpError(502, withCode(msg`连不上 SD WebUI：先打开 WebUI（启动参数加 --api），再确认地址（默认 http://127.0.0.1:7860）`, error))
      const hint = error.providerStatus === 404 ? msg`（WebUI 启动参数要加 --api）` : ''
      throw httpError(502, withCode(msg`SD WebUI：${String(error.message).slice(0, 200)}${hint}`, error))
    }
    let json
    try {
      json = JSON.parse(result.buffer.toString('utf8'))
    } catch {
      throw httpError(502, msg`SD WebUI 返回的不是图片结果`)
    }
    const first = json.images?.[0]
    if (typeof first !== 'string' || !first) throw httpError(502, msg`SD WebUI 没有返回图片`)
    return Buffer.from(first.replace(/^data:image\/[\w.+-]+;base64,/, ''), 'base64')
  }

  /**
   * @param options.scenery - a background (scenes.mjs): no LoRA, no trigger word, a negative prompt that keeps people out.
   * @param options.negative - more for the negative prompt (a 立绘: no background).
   * @param options.references - as render takes it: with 'none' (or no card) a
   *   workflow that needs a reference picture gets a white one, never the old 人设图.
   * @returns { buffer, note }
   */
  async function comfyImage(media, prompt, cardId, signal, cast = null, { scenery = false, negative = '', references = 'all' } = {}) {
    const simple = media.comfyMode === 'simple'
    const imported = await drawingWorkflow(media)
    if (!imported && simple) throw httpError(400, msg`ComfyUI 简单模式还没选模型：在「配图与声音」里点「读取模型」选一个`)
    if (!imported) throw httpError(400, msg`还没导入 ComfyUI 工作流：在「配图与声音」里导入「导出（API）」的 JSON`)
    // No card yet (a card being created): no card LoRA.
    const cardMedia = cardId ? await looksOf(cleanCardMedia((await store.getCard(cardId)).media)) : DEFAULT_CARD_MEDIA
    let loras = lorasFor(cardMedia, cast, { scenery })
    const notes = []
    let withOwner = imported
    // Each put on right after the model's loader, so the first ends up nearest the sampler: a chain, in any order the same.
    try {
      for (const owner of loras) withOwner = withLora(withOwner, { name: owner.lora, strength: owner.loraStrength })
    } catch (error) {
      // A workflow with no model loader to put it after: drawn as it is rather than not at all.
      if (error.status !== 400) throw error
      notes.push(msg`${error.message}，这张没带 LoRA「${loras.map(owner => owner.lora).join('、')}」。`)
      withOwner = imported
      loras = []
    }
    const [width, height] = imageSize('comfy', media.imageShape, media).split('x').map(Number)
    const negatives = [media.comfyNegative, cardMedia.styleNegative, scenery ? SCENERY_NEGATIVE : '', negative].filter(Boolean).join(', ')
    // 自定义尺寸 is drawn as set, the workflow's own size given up; otherwise the workflow keeps its number of pixels.
    const sized = withNegative(fitSize(withOwner, width, height, media.imageSizeMode === 'custom'), negatives)
    // The workflow's own words beside {{prompt}} (masterpiece, 1girl, {{prompt}}): a background leaves out the same tags.
    const workflow = scenery ? mapStrings(sized, text => (text.includes('{{prompt}}') ? sceneryStyle(text) : text)) : sized
    prompt = styleFirst(prompt, scenery ? sceneryStyle(cardMedia.style) : cardMedia.style)
    for (const owner of loras) prompt = withTrigger(prompt, owner.loraTrigger)
    const base = media.comfyUrl
    for (const owner of loras) {
      const clash = await familyClash(base, owner.lora, imported)
      if (clash) notes.push(clash)
    }
    let reference = ''
    const needsReference = JSON.stringify(workflow).includes('{{reference}}')
    if (needsReference) {
      // A background copies nobody: given the card's picture, the workflow would put its character in the place.
      const own = cardId && references !== 'none' && !scenery
      let picture = own ? (cast?.lead && (await refFor(cardId, cast.lead))) || (await avatarOf(cardId)) : null
      if (own && !picture) throw httpError(400, msg`工作流要参考图（{{reference}}），这张卡没有头像`)
      if (!picture) {
        picture = BLANK_REFERENCE
        if (!scenery) notes.push(msg`这个 ComfyUI 工作流要参考图；这张不照着谁画，给它的是一张白图。`)
      }
      // Named by the picture: two draws at once never swap each other's reference.
      const name = `tavern-${cardId || 'blank'}-${createHash('sha256').update(picture).digest('hex').slice(0, 16)}.png`
      const upload = await postMultipart(`${base}/upload/image`, multipart({ image: { buffer: picture, filename: name, type: 'image/png' }, overwrite: 'true' }), signal)
      reference = JSON.parse(upload.toString('utf8')).name
    }
    const filled = fillWorkflow(workflow, { prompt, negative: negatives, seed: randomInt(1, 2 ** 31), width, height, reference })
    let queued
    try {
      queued = await submitComfy(base, { prompt: filled, client_id: 'agent-tavern' }, signal)
    } catch (error) {
      if (signal?.aborted) throw error
      throw httpError(502, (error.providerStatus === 400 && comfyRefusal(error.body, { simple })) || comfyError(error))
    }
    const id = queued.prompt_id
    if (!id) throw httpError(502, comfyRefusal(JSON.stringify(queued), { simple }) || msg`ComfyUI 没接受这个工作流：${JSON.stringify(queued.node_errors ?? queued.error ?? queued).slice(0, 200)}`)
    // Ten minutes to draw it, not counting the time it waits behind others in ComfyUI's queue (an hour at most).
    const started = Date.now()
    let deadline = started + comfyWait.run
    let waiting = false
    let polls = 0
    try {
      while (Date.now() < deadline) {
        if (signal?.aborted) throw new Error('aborted')
        await sleep(comfyWait.poll)
        const history = JSON.parse((await fetchBytes(`${base}/history/${id}`, { signal })).buffer.toString('utf8'))
        const entry = history[id]
        if (!entry) {
          if (++polls % 4 === 0) {
            waiting = await comfyPending(base, id, signal)
            if (waiting) deadline = Math.min(started + comfyWait.queue, Date.now() + comfyWait.run)
          }
          continue
        }
        if (entry.status?.status_str === 'error') throw httpError(502, comfyFailure(entry))
        const image = Object.values(entry.outputs ?? {}).flatMap(out => out.images ?? []).find(img => img.type === 'output') ?? Object.values(entry.outputs ?? {}).flatMap(out => out.images ?? [])[0]
        if (image) {
          const query = new URLSearchParams({ filename: image.filename, subfolder: image.subfolder ?? '', type: image.type ?? 'output' })
          const buffer = (await fetchBytes(`${base}/view?${query}`, { signal })).buffer
          const drawn = pictureSize(buffer)
          if (drawn && shapeOfRatio(drawn[0] / drawn[1]) !== shapeOfRatio(width / height)) notes.push(wrongShape(drawn, width / height, withOwner))
          return { buffer, note: notes.join(' ') }
        }
        if (entry.status?.completed) throw httpError(502, msg`ComfyUI 跑完了，但工作流没有输出图片（要有 SaveImage 或 PreviewImage 节点）`)
      }
    } catch (error) {
      if (signal?.aborted) dropComfyPrompt(base, id).catch(() => {})
      throw error
    }
    dropComfyPrompt(base, id).catch(() => {})
    throw httpError(504, waiting ? msg`ComfyUI 一小时还没轮到这张：前面排着别的任务，等它们跑完再画` : msg`ComfyUI 十分钟还没出图`)
  }

  /** Why a picture came out wide when an upright one was asked for (or the other way round): which nodes the tavern did not size. */
  function wrongShape([w, h], ratio, workflow) {
    const name = { square: msg`方图`, portrait: msg`竖图`, landscape: msg`横图` }[shapeOfRatio(ratio)]
    const { set, other } = sizeNodes(workflow)
    if (other.length) return msg`ComfyUI 画出来是 ${w}×${h}，不是${name}：工作流里 ${other.slice(0, 3).join(msg`、`)} 也定了尺寸，酒馆不改它。在 ComfyUI 里去掉它，或把它的宽高改成 %width% 和 %height%，再导出（API）导入。`
    if (!set.length) return msg`ComfyUI 画出来是 ${w}×${h}，不是${name}：工作流里找不到酒馆能改的宽高。在 ComfyUI 里把 Empty Latent Image 的宽高改成 %width% 和 %height%，再导出（API）导入。`
    return msg`ComfyUI 画出来是 ${w}×${h}，不是${name}：酒馆改了 ${set.join(msg`、`)} 的宽高，画出来的尺寸却是别处定的。把工作流（导出 API 的 JSON）发给开发者看看。`
  }

  /** Whether a prompt is still waiting its turn in ComfyUI's queue (not when the queue can't be read). */
  async function comfyPending(base, id, signal) {
    try {
      const queue = JSON.parse((await fetchBytes(`${base}/queue`, { signal })).buffer.toString('utf8'))
      return (Array.isArray(queue.queue_pending) ? queue.queue_pending : []).some(item => Array.isArray(item) && item[1] === id)
    } catch (error) {
      if (signal?.aborted) throw error
      return false
    }
  }

  /**
   * The note for a LoRA of another family than the workflow's model (an SD 1.5
   * LoRA on an SDXL checkpoint), which ComfyUI would leave out without a word.
   * '' when they match or either can't be told; asked of ComfyUI once per pair.
   */
  async function familyClash(base, lora, workflow) {
    const model = Object.values(workflow).map(node => node?.inputs).find(inputs => typeof inputs?.ckpt_name === 'string' || typeof inputs?.unet_name === 'string')
    const file = model?.ckpt_name ?? model?.unet_name
    if (!file) return ''
    const key = `${base}|${lora}|${file}`
    if (!families.has(key)) {
      const metadata = async (folder, name) => {
        try {
          return JSON.parse((await fetchBytes(`${base}/view_metadata/${folder}?${new URLSearchParams({ filename: name })}`, { signal: AbortSignal.timeout(5000) })).buffer.toString('utf8')) ?? {}
        } catch {
          return {}
        }
      }
      const [ownLora, ownModel] = [modelFamily(await metadata('loras', lora), lora), modelFamily(await metadata(model.ckpt_name ? 'checkpoints' : 'diffusion_models', file), file)]
      families.set(key, ownLora && ownModel && ownLora !== ownModel ? msg`LoRA「${lora}」是 ${FAMILY_NAME[ownLora]} 的，工作流的底模「${file}」是 ${FAMILY_NAME[ownModel]}：ComfyUI 用不上这个 LoRA，画风不会变。换一个 ${FAMILY_NAME[ownModel]} 的 LoRA。` : '')
    }
    return families.get(key)
  }

  /**
   * Hands a prompt to ComfyUI. Stopped meanwhile, the request is let through all the same: ComfyUI may have the prompt
   * already, and only its answer says which one to take back.
   */
  async function submitComfy(base, body, signal) {
    if (signal?.aborted) throw new Error('aborted')
    const late = new AbortController()
    const sent = postJson(`${base}/prompt`, body, { signal: late.signal }).then(({ buffer }) => JSON.parse(buffer.toString('utf8')))
    let stop
    const stopped = new Promise((_, reject) => { stop = () => reject(new Error('aborted')) })
    signal?.addEventListener('abort', stop, { once: true })
    try {
      return await Promise.race([sent, stopped])
    } catch (error) {
      if (signal?.aborted) {
        const timer = setTimeout(() => late.abort(), 30_000)
        timer.unref?.()
        sent.then(queued => queued.prompt_id && dropComfyPrompt(base, queued.prompt_id)).catch(() => {}).finally(() => clearTimeout(timer))
      }
      throw error
    } finally {
      signal?.removeEventListener('abort', stop)
    }
  }

  /**
   * A prompt given up on (stopped, or too slow): out of ComfyUI's queue while it
   * waits, stopped while it runs, so the next picture isn't stuck behind it.
   * Only this prompt: one running from ComfyUI's own page is left alone.
   */
  async function dropComfyPrompt(base, id) {
    const signal = AbortSignal.timeout(5000)
    const queue = JSON.parse((await fetchBytes(`${base}/queue`, { signal })).buffer.toString('utf8'))
    const has = list => (Array.isArray(list) ? list : []).some(item => Array.isArray(item) && item[1] === id)
    if (has(queue.queue_pending)) await postJson(`${base}/queue`, { delete: [id] }, { signal })
    else if (has(queue.queue_running)) await postJson(`${base}/interrupt`, { prompt_id: id }, { signal })
  }

  async function postMultipart(url, form, signal) {
    const { buffer } = await postRaw(url, form, signal)
    return buffer
  }

  async function postRaw(url, form, signal) {
    try {
      return await providerRequest({ baseURL: url, api: 'openai-completions', apiKey: '', headers: {}, proxy: 'direct' }, '', { body: form, signal })
    } catch (error) {
      throw httpError(502, comfyError(error))
    }
  }

  function comfyError(error) {
    const text = String(error?.message ?? error)
    if (/ECONNREFUSED/.test(text)) return withCode(msg`连不上 ComfyUI：先打开 ComfyUI，再确认地址（默认 http://127.0.0.1:8188）`, error)
    return withCode(msg`ComfyUI：${text.slice(0, 200)}`, error)
  }

  // The persistent token lives in its own file, so /api/settings never carries it.
  const naiFile = path.join(store.dirs.root, 'novelai.json')

  // With the token, the address it is for: '' for NovelAI's own (a relay's key and its address go together).
  // keys: the keys of the other addresses used before ('' for NovelAI's own token), back when that address is
  // again (a 生图方案 switched to, or the form).
  async function naiSaved() {
    try {
      const saved = JSON.parse(await readFile(naiFile, 'utf8'))
      const keys = saved.keys && typeof saved.keys === 'object' && !Array.isArray(saved.keys) ? Object.fromEntries(Object.entries(saved.keys).filter(([, key]) => typeof key === 'string' && key)) : {}
      return { token: String(saved.token ?? ''), url: String(saved.url ?? ''), keys }
    } catch {
      return { token: '', url: '', keys: {} }
    }
  }
  const naiToken = async () => (await naiSaved()).token
  const naiBase = async () => (await naiSaved()).url || naiImageUrl

  async function writeNai({ token, url, keys = {} }) {
    const kept = Object.entries(keys).filter(([at, key]) => key && at !== url).slice(-NAI_KEYS_MAX)
    if (!token && !url && !kept.length) await rm(naiFile, { force: true })
    else await writeFile(naiFile, JSON.stringify({ ...(token ? { token } : {}), ...(url ? { url } : {}), ...(kept.length ? { keys: Object.fromEntries(kept) } : {}) }), 'utf8')
  }

  // Addresses whose keys are kept aside (NovelAI's own counts as one): the most recent this many.
  const NAI_KEYS_MAX = 12

  /** What the page may know about the token, and the address it goes to ('' for NovelAI's own). */
  async function naiStatus() {
    const { token, url, keys } = await naiSaved()
    // keyed: the other addresses with a key put aside ('' for NovelAI's own), which come back with it.
    return { hasToken: Boolean(token), tokenHint: token ? `…${token.slice(-4)}` : '', url, keyed: Object.keys(keys) }
  }

  /** Save a pasted token; '' removes it. */
  async function setNaiToken(value) {
    const saved = await naiSaved()
    await writeNai({ ...saved, token: value === '' ? '' : cleanNaiToken(value) })
    return naiStatus()
  }

  /** Where NovelAI's requests go: another address (a relay that takes NovelAI's own requests), or '' for NovelAI's own. */
  async function setNaiUrl(value) {
    const saved = await naiSaved()
    const url = cleanNaiUrl(value)
    if (url === saved.url) return naiStatus()
    // A key belongs to the address it was given for: another address puts it aside and takes back its own, if it had
    // one (the save that changes it may bring a new one).
    const keys = { ...saved.keys }
    delete keys[saved.url]
    if (saved.token) keys[saved.url] = saved.token
    await writeNai({ token: keys[url] ?? '', url, keys })
    return naiStatus()
  }

  // 手动填地址 (imageUrl): each address's key, in its own file like the NovelAI token, so the page never carries it;
  // kept by address, so a 生图方案 that names another address brings that one's key with it.
  const imageKeyFile = path.join(store.dirs.root, 'image-keys.json')
  const IMAGE_KEYS_MAX = 12

  async function imageKeys() {
    try {
      const saved = JSON.parse(await readFile(imageKeyFile, 'utf8'))
      return Object.fromEntries(Object.entries(saved?.keys ?? {}).filter(([url, key]) => url && typeof key === 'string' && key))
    } catch {
      return {}
    }
  }

  /** What the page may know about the key for `url`: whether there is one, and its last four characters. */
  async function imageKeyStatus(url) {
    const key = url ? (await imageKeys())[url] : ''
    return { hasKey: Boolean(key), keyHint: key ? `…${key.slice(-4)}` : '' }
  }

  /** Save a pasted key for `url`; '' removes it. */
  async function setImageKey(url, value) {
    if (!url) throw httpError(400, msg`先填生图接口的地址，再填它的 API Key`)
    const keys = await imageKeys()
    delete keys[url]
    if (value !== '') keys[url] = cleanImageKey(value)
    const kept = Object.entries(keys).slice(-IMAGE_KEYS_MAX)
    if (kept.length) await writeFile(imageKeyFile, JSON.stringify({ keys: Object.fromEntries(kept) }), 'utf8')
    else await rm(imageKeyFile, { force: true })
    return imageKeyStatus(url)
  }

  /** The images API written in by hand, as a provider the requests take; `typedKey` is one not saved yet (获取). */
  async function urlProvider(media, typedKey = '') {
    const baseURL = cleanImageUrl(media?.imageUrl)
    if (!baseURL) throw httpError(400, msg`还没填生图接口的地址：在「配图与声音」里填`)
    const host = new URL(baseURL).hostname
    const apiKey = typedKey ? cleanImageKey(typedKey) : (await imageKeys())[baseURL] ?? ''
    return { id: IMAGE_URL_PROVIDER, name: host, api: 'openai-completions', baseURL, apiKey, apiKeyEnv: '', proxy: DIRECT_HOSTS.test(host) ? 'direct' : 'global', headers: {}, models: [] }
  }

  const naiProvider = (baseURL, token) => ({ name: 'NovelAI', baseURL, api: 'openai-completions', apiKey: token, headers: {} })

  /** A failed NovelAI request in words; `relay`: sent to another address (a 第三方中转), whose own answer is what counts. */
  function naiError(error, model, relay = false) {
    const status = error?.providerStatus
    const text = String(error?.message ?? error).slice(0, 200)
    if (relay && status === 401) return msg`中转站不认这个 Key：检查「配图与声音 → 画图方式」里填的 Key 和接口地址。（${text}）`
    if (relay && status === 402) return msg`中转站要求付费：${text}`
    if (status === 401) return msg`NovelAI 不认这个令牌：在 NovelAI 网页重新生成持久令牌，再到「配图与声音」里粘贴。（${text}）`
    if (status === 402) return msg`NovelAI 要求付费：订阅没生效，或者这张超出了 Opus 的免费范围而 Anlas 不够。（${text}）`
    if (status === 429) return msg`NovelAI 一个账号同时只画一张，上一张还没画完，稍等再画。`
    if (/director reference/i.test(text)) return msg`NovelAI 读不了一起发去的人设图或立绘：把那张图重新上传一次（会存成 PNG）再画。（${text}）`
    if ((status === 400 || status === 404 || status >= 500) && /model/i.test(text)) return msg`NovelAI 不认模型 ${model}：在「配图与声音」里换成 V4.5 试试。（${text}）`
    return providerError({ name: 'NovelAI' }, error)
  }

  async function naiSubscription(token, timeout = 20000, base = null) {
    const { buffer } = await providerRequest(naiProvider(base ?? (await naiBase()), token), '/user/subscription', { method: 'GET', proxy: proxyNow(), signal: AbortSignal.timeout(timeout) })
    return naiAccount(JSON.parse(buffer.toString('utf8')))
  }

  /**
   * Subscription tier, Anlas and the V5 allowance, to check a token without drawing anything. `typedUrl`: the address
   * in the box, not yet saved (undefined: the saved one).
   */
  async function naiCheck(typed, typedUrl) {
    const saved = await naiSaved()
    const own = typeof typedUrl === 'string' ? cleanNaiUrl(typedUrl) : saved.url
    // A key goes only to the address it was given for: another address in the form takes its own kept key, or none.
    const token = typed ? cleanNaiToken(typed) : own === saved.url ? saved.token : saved.keys[own] ?? ''
    if (!token) throw httpError(400, msg`还没填 NovelAI 令牌`)
    try {
      return await naiSubscription(token, 20000, own || naiImageUrl)
    } catch (error) {
      // Another address: many relays draw but have no account to look up.
      const status = error?.providerStatus
      if (own && (status === 404 || status === 405 || status === 501)) throw httpError(502, msg`这个地址查不了订阅和额度（不少中转没有这个接口），画图不受影响：直接画一张试试。`)
      throw httpError(502, naiError(error, '', Boolean(own)))
    }
  }

  /**
   * V5 on Opus draws from an allowance that refills a little every hour; once
   * it is empty NovelAI takes Anlas instead. Read it before each V5 picture:
   * empty → V4.5 (free on Opus) unless the settings say to spend Anlas; low →
   * a note under the picture. When the lookup fails, draw as asked.
   * `referred`: a reference picture goes along, which costs its Anlas on either.
   * → { model, note, empty }: `empty` whether the allowance is used up, undefined when not known.
   */
  async function v5Plan(media, model, token, base = null, referred = false) {
    if (!isV5(model)) return { model, note: '' }
    const account = await naiSubscription(token, 8000, base).catch(() => null)
    const v5 = account?.v5
    if (!v5) return { model, note: '' }
    const next = v5.nextPercentMinutes ? msg`，${waitText(v5.nextPercentMinutes)}后回 1%` : ''
    if (v5.empty) {
      if (media.naiV5Empty === 'anlas' && account.anlas > 0) return { model, empty: true, note: msg`V5 额度用完了${next}，这张扣 Anlas 画（还剩 ${account.anlas}）。` }
      const why = media.naiV5Empty === 'anlas' ? msg`，Anlas 也没了` : ''
      if (referred) return { model: v45Model(model), empty: true, note: msg`V5 额度用完了${next}${why}，这张改用 V4.5 画。` }
      return { model: v45Model(model), empty: true, note: msg`V5 额度用完了${next}${why}，这张改用 V4.5 画（Opus 不扣 Anlas）。` }
    }
    if (v5.percent <= V5_LOW) return { model, empty: false, note: msg`V5 额度只剩 ${v5.percent}%${next}。用完后${media.naiV5Empty === 'anlas' ? msg`扣 Anlas 画` : msg`自动改用 V4.5`}。` }
    return { model, empty: false, note: '' }
  }

  async function naiImage(media, prompt, signal, cast = null, cardId = '', { scenery = false } = {}) {
    // The token and the address it is for, read once: a 生图方案 switched meanwhile cannot pair one with the other.
    const nai = await naiSaved()
    const token = nai.token
    const naiAt = nai.url || naiImageUrl
    if (!token) throw httpError(400, msg`还没填 NovelAI 令牌：在「配图与声音」里把画图用改成 NovelAI，粘贴持久令牌`)
    // NovelAI takes sides in steps of 64.
    const [width, height] = imageSize('novelai', media.imageShape, media).split('x').map(n => Math.max(64, Math.round(Number(n) / 64) * 64))
    // The card's look first on every picture, weighted up ({{ }}) so a long scene doesn't drown it;
    // taken out of the prompt where it was written in, so it isn't there twice.
    const looks = cardId ? await looksOf(cleanCardMedia((await store.getCard(cardId).catch(() => ({}))).media ?? {})) : DEFAULT_CARD_MEDIA
    // A background: without the tags that ask for a person, as the other ways of drawing have it.
    const card = scenery ? { ...looks, style: sceneryStyle(looks.style) } : looks
    const scene = cast ? { ...cast, scene: unstyled(cast.scene, card.style) } : null
    const base = scene ? [countTags(scene.characters), scene.scene].filter(Boolean).join(', ') : unstyled(prompt, card.style)
    const positive = [card.style ? `{{${card.style}}}` : '', base.replace(/[,，\s]+$/, ''), media.naiQuality].filter(Boolean).join(', ')
    const negative = [media.naiNegative, card.styleNegative].filter(Boolean).join(', ')
    // A model picked for this one picture is used as picked: a reference picture only goes along when it can take one.
    const canRefer = !media.naiModelPicked || takesReference(media.naiModel)
    const picture = media.naiReference && canRefer && cast?.lead ? await refFor(cardId, cast.lead) : null
    let reference = picture ? { strength: media.naiRefStrength, fidelity: media.naiRefFidelity, style: media.naiRefStyle, keepOutfit: Boolean(media.naiKeepOutfit) } : null
    let model = picture && !takesReference(media.naiModel) ? v45Model(media.naiModel) : media.naiModel
    const characters = cast ? naiCharacters(cast) : []
    const seed = randomInt(1, 2 ** 32 - 1)
    const plan = await v5Plan(media, model, token, naiAt, Boolean(reference))
    model = plan.model
    let note = plan.note
    for (let attempt = 0; ; attempt++) {
      if (reference) reference.image = await naiReference(picture, isV5(model))
      const body = naiRequest({ model, prompt: positive, negative, width, height, seed, characters, reference })
      const label = `NovelAI · ${model}${reference ? msg` · 人设图：${cast.lead.name}` : ''}`
      try {
        const { buffer } = await providerRequest(naiProvider(naiAt, token), '/ai/generate-image', { body, signal, proxy: proxyNow() })
        return { buffer: unzipFirst(buffer), label, note }
      } catch (error) {
        if (signal?.aborted || error.status) throw error
        // One generation at a time per account: wait for the one in flight.
        if (error.providerStatus === 429 && attempt < 2) {
          await sleep(naiRetry)
          continue
        }
        // A reference picture costs Anlas even on Opus. V5 past its allowance costs more than that: V4.5 with the
        // picture first, which asks for the picture's 5 only.
        if (error.providerStatus === 402 && reference && isV5(model) && plan.empty !== false) {
          note = msg`V5 额度用完、Anlas 也不够，这张改用 V4.5 画。`
          model = v45Model(model)
          await sleep(naiRetry)
          continue
        }
        // Not even those: drawn plain rather than not at all, by V5 again where its allowance may have some left.
        if (error.providerStatus === 402 && reference) {
          reference = null
          if (!takesReference(media.naiModel)) model = media.naiModel
          else if (plan.empty === undefined) model = plan.model
          const switched = isV5(media.naiModel) && !isV5(model) ? note : ''
          note = [switched, msg`NovelAI 的 Anlas 不够（带人设图每张 5 Anlas），这张没带「${cast.lead.name}」的人设图。`].filter(Boolean).join(' ')
          await sleep(naiRetry)
          continue
        }
        // V5 past its allowance with no Anlas left (or the lookup missed it): V4.5 is free on Opus.
        if (error.providerStatus === 402 && isV5(model)) {
          note = [picture ? note : '', msg`V5 额度用完、Anlas 也不够，这张改用 V4.5 画。`].filter(Boolean).join(' ')
          model = v45Model(model)
          await sleep(naiRetry)
          continue
        }
        throw httpError(502, error.providerStatus ? naiError(error, model, Boolean(nai.url)) : msg`NovelAI：${String(error.message).slice(0, 200)}`)
      }
    }
  }

  // ─── Cast ───────────────────────────────────────────────────────────
  // Reference pictures live next to the card: cards/<id>/roster/<entry id>.png.

  const rosterDir = cardId => path.join(path.dirname(store.avatarPath(cardId)), 'roster')
  function refFile(cardId, entryId) {
    if (!isRosterId(entryId)) throw httpError(400, msg`角色编号不对`)
    return path.join(rosterDir(cardId), `${entryId}.png`)
  }

  async function rosterRef(cardId, entryId) {
    try {
      return await readFile(refFile(cardId, entryId))
    } catch {
      return null
    }
  }

  /** The picture that keeps someone's looks: one riding along with them (a 立绘 for its expressions), else their roster picture. */
  async function refFor(cardId, entry) {
    if (Buffer.isBuffer(entry?.picture)) return entry.picture
    return entry?.id ? rosterRef(cardId, entry.id) : null
  }

  async function readRosterRef(cardId, entryId) {
    const data = await rosterRef(cardId, entryId)
    if (!data) throw httpError(404, msg`这个角色还没有人设图`)
    return data
  }

  /** A picture from the page as a data URL, padded there to one of V4.5's canvases (nai-reference.mjs fits it to V5's). */
  async function saveRosterRef(cardId, entryId, dataUrl) {
    await store.getCard(cardId)
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''))
    if (!match) throw httpError(400, msg`人设图要是 PNG、JPG 或 WebP`)
    const buffer = Buffer.from(match[2], 'base64')
    if (buffer.length > 15 * 1024 * 1024) throw httpError(400, msg`人设图太大（最多 15MB）`)
    await mkdir(rosterDir(cardId), { recursive: true })
    // The one it replaces stays in 抽图历史.
    const file = refFile(cardId, entryId)
    if (history && (await rosterRef(cardId, entryId))) await history.push(cardId, `roster:${entryId}`, { from: file, at: await madeAt(file) })
    await writeFile(file, buffer)
    return { ref: true }
  }

  async function removeRosterRef(cardId, entryId) {
    await rm(refFile(cardId, entryId), { force: true })
    return { ref: false }
  }

  /** The card's media settings with which cast members have a reference picture. */
  async function cardMediaView(cardId) {
    const value = cleanCardMedia((await store.getCard(cardId)).media)
    const roster = await Promise.all(value.roster.map(async entry => ({ ...entry, ref: Boolean(await rosterRef(cardId, entry.id)) })))
    return { ...value, roster }
  }

  /** Save the form; pictures of members no longer on the roster go too. */
  async function saveCardMedia(cardId, body) {
    const card = await store.getCard(cardId)
    // What the 换装间 keeps on someone, which a form that sends its list back says nothing of, stays (roster.mjs keptBeside).
    const before = new Map((card.media?.roster ?? []).filter(entry => entry?.id).map(entry => [entry.id, entry]))
    const sent = Array.isArray(body?.roster) ? { ...body, roster: body.roster.map(entry => keptBeside(entry, before.get(entry?.id))) } : body
    card.media = cleanCardMedia(sent, card.media)
    await store.saveCard(card)
    const keep = new Set(card.media.roster.map(entry => `${entry.id}.png`))
    let files = []
    try {
      files = await readdir(rosterDir(cardId))
    } catch {
      // no pictures yet
    }
    await Promise.all(files.filter(file => !keep.has(file)).map(file => rm(path.join(rosterDir(cardId), file), { force: true })))
    // Their old pictures, 立绘 and expressions too.
    const ids = new Set(card.media.roster.map(entry => entry.id))
    await history?.drop(cardId, slot => {
      const [, kind, member, outfit] = /^(roster|sprite|face|outfit|dressed):([\w-]+)(?::([\w-]+))?/.exec(slot) ?? []
      if (!member) return false
      return !ids.has(member) || ((kind === 'outfit' || kind === 'dressed') && !card.media.roster.find(entry => entry.id === member)?.wardrobe?.some(item => item.id === outfit))
    })
    return cardMediaView(cardId)
  }

  /** Copy a card's picture and voice settings, cast and reference pictures onto another card (a new version of it). */
  async function inheritCardMedia(fromId, toId) {
    const [from, to] = await Promise.all([store.getCard(fromId), store.getCard(toId)])
    to.media = cleanCardMedia(from.media ?? {})
    await store.saveCard(to)
    let files = []
    try {
      files = await readdir(rosterDir(fromId))
    } catch {
      // no pictures
    }
    if (files.length) await mkdir(rosterDir(toId), { recursive: true })
    await Promise.all(files.map(file => copyFile(path.join(rosterDir(fromId), file), path.join(rosterDir(toId), file))))
    return to.media
  }

  /** A first roster from the card and its lore, written by the helper model; not saved. */
  async function draftRoster(cardId, signal) {
    const media = await settings()
    const card = await store.getCard(cardId)
    const books = await Promise.all((card.worldbookIds ?? []).map(id => store.getBook(id).catch(() => null)))
    const { provider, modelId } = await helperTarget({ model: '' }, media)
    const { batches, truncated } = rosterBatches(card, books)
    const note = await helperNote()
    const groups = []
    let partial = books.includes(null), stopReason
    for (const [index, material] of batches.entries()) {
      try {
        signal?.throwIfAborted()
        const request = rosterDraftRequest(material, index)
        const result = await complete(provider, modelId, withToolNote({ ...request, signal }, note), { proxy: proxyNow() })
        stopReason = result.stopReason
        const entries = parseRosterDraft(result.text)
        if ((!entries.length && !/^\s*\[\s*\]\s*$/.test(result.text)) || /length|max_tokens/i.test(stopReason)) partial = true
        if (entries.length) groups.push(entries)
      } catch (error) {
        if (groups.length) {
          partial = true
          break
        }
        if (error.status) throw error
        throw httpError(502, providerError(provider, error))
      }
    }
    const { roster, truncated: full } = mergeDrafts(groups)
    if (!roster.length) throw httpError(502, msg`${provider.name} · ${modelId} 没有列出角色${stopReason ? msg`（${stopReason}）` : ''}，可以再试一次，或者手动添加`)
    // The card LoRA most likely belongs to the character the card is named after.
    const current = cleanCardMedia(card.media)
    if (current.lora) {
      const owner = roster.find(entry => !entry.player && card.name.includes(entry.name))
      if (owner) Object.assign(owner, { lora: current.lora, loraTrigger: current.loraTrigger, loraStrength: current.loraStrength })
    }
    return { roster, partial: partial || truncated || full, model: `${provider.name} · ${modelId}` }
  }

  /** 从卡里找衣服: outfits for the cast as listed (on the page, saved or not), by the helper model; not saved. */
  async function draftWardrobe(cardId, cast, signal) {
    const media = await settings()
    const card = await store.getCard(cardId)
    const roster = cleanRoster(Array.isArray(cast) ? cast : cleanCardMedia(card.media).roster)
    if (!roster.length) throw httpError(400, msg`名册还是空的，先列出角色`)
    const books = await Promise.all((card.worldbookIds ?? []).map(id => store.getBook(id).catch(() => null)))
    const { provider, modelId } = await helperTarget({ model: '' }, media)
    let result
    try {
      result = await complete(provider, modelId, withToolNote({ ...wardrobeDraftRequest(draftMaterial(card, books.filter(Boolean)), roster), signal }, await helperNote()), { proxy: proxyNow() })
    } catch (error) {
      if (error.status) throw error
      throw httpError(502, providerError(provider, error))
    }
    return { found: parseWardrobeDraft(result.text, roster), model: `${provider.name} · ${modelId}` }
  }

  /**
   * 换装间 (plans/85): an outfit, a 表情 or a 动作 in the player's own words written as English tags by the helper model;
   * not saved. With nothing but a name, from the name.
   * @param look - { entry (whose: a cast member's id), kind: 'outfit' | 'face' | 'pose', name, text }.
   * @param options.unset - what to say when there is no helper model to ask (a picture is being drawn: scenes.mjs).
   * → { tags, model }
   */
  async function lookWords(cardId, { entry: entryId = '', kind, name = '', text = '', tags: now = '' } = {}, signal, { unset = '' } = {}) {
    if (!['outfit', 'face', 'pose'].includes(kind)) throw httpError(400, msg`没有这种图`)
    const look = { kind, name: String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 40), text: String(text ?? '').trim().slice(0, 1000), tags: String(now ?? '').replace(/\s+/g, ' ').trim().slice(0, MOOD_TAGS_MAX) }
    if (!look.name && !look.text) throw httpError(400, msg`先写上名字，或者写几句想画成什么样`)
    const { roster } = cleanCardMedia((await store.getCard(cardId)).media)
    const entry = roster.find(item => item.id === entryId)
    if (entryId && !entry) throw httpError(404, msg`名单里没有这个角色`)
    const { provider, modelId } = await helperTarget({ model: '' }, await settings()).catch(error => {
      throw unset && error.status === 400 ? httpError(400, unset) : error
    })
    let result
    try {
      result = await complete(provider, modelId, withToolNote({ ...lookWordsRequest(look, entry), signal }, await helperNote()), { proxy: proxyNow() })
    } catch (error) {
      if (error.status) throw error
      throw httpError(502, providerError(provider, error))
    }
    const tags = parseLookWords(result.text, MOOD_TAGS_MAX)
    if (!tags) throw httpError(502, unreadReply(provider, result) ?? msg`${provider.name} · ${modelId} 没有写出英文 tag${result.stopReason ? msg`（${result.stopReason}）` : ''}，可以再试一次，或者自己写`)
    return { tags, model: `${provider.name} · ${modelId}` }
  }

  /**
   * 从对话里补充: what a chat's recent turns show that the 角色名册 lacks, by
   * the helper model, not saved: the characters it does not have yet, and for
   * those it has, the names the story calls them by now and a name it got wrong
   * (parseRosterChat).
   * @param chat - { path (activePath), user (the player's name) }.
   * @param cast - the list on the page, saved or not: { id, name, aliases, player }; the saved one when not given.
   */
  async function draftRosterFromChat(cardId, chat, cast = null, signal) {
    const media = await settings()
    const card = await store.getCard(cardId)
    const list = (Array.isArray(cast) ? cast : cleanCardMedia(card.media).roster)
      .filter(entry => entry && typeof entry === 'object')
      .slice(0, 40)
      .map(entry => ({ id: String(entry.id ?? ''), name: String(entry.name ?? '').trim().slice(0, 40), aliases: String(entry.aliases ?? '').trim().slice(0, 120), player: entry.player === true }))
      .filter(entry => entry.name || entry.player)
      .map(entry => ({ ...entry, name: entry.name || '主角' }))
    const material = chatMaterial(chat.path)
    if (!material) throw httpError(400, msg`这个对话还没有内容可读`)
    const { provider, modelId } = await helperTarget({ model: '' }, media)
    let result
    try {
      result = await complete(provider, modelId, withToolNote({ ...rosterChatRequest(material, { cast: list, userName: chat.user, setting: card.scenario || card.description || '' }), signal }, await helperNote()), { proxy: proxyNow() })
    } catch (error) {
      if (error.status) throw error
      throw httpError(502, providerError(provider, error))
    }
    // Nobody new and nothing to fix is an answer too.
    return { ...parseRosterChat(result.text, list, chat.user), model: `${provider.name} · ${modelId}` }
  }

  /**
   * 一键画地点: the places of a card's story, not saved. The worldbooks' <place name="…"> entries as written, then the
   * helper's list from the card, its lore and the chat's recent turns (`chat`: { path } or null). A helper that fails
   * leaves the worldbook's (`error` says why); with none of those either, the failure is thrown.
   * → { places: [{ name, note, source }], error, model } (pictured places are left out by the caller)
   */
  async function draftPlaces(cardId, chat = null, signal) {
    const media = await settings()
    const card = await store.getCard(cardId)
    const books = (await Promise.all((card.worldbookIds ?? []).map(id => store.getBook(id).catch(() => null)))).filter(Boolean)
    const fromBooks = placesInBooks([card.book, ...books].filter(Boolean))
    const turns = chat?.path ? chatMaterial(chat.path, { turns: 20, budget: 16000 }) : ''
    const { provider, modelId } = await helperTarget({ model: '' }, media)
    try {
      const result = await complete(provider, modelId, withToolNote({ ...placeDraftRequest(draftMaterial(card, books, 24000), turns, fromBooks.map(item => item.name)), signal }, await helperNote()), { proxy: proxyNow() })
      const drafted = parsePlaceDraft(result.text)
      if (!drafted.length && !fromBooks.length) throw httpError(502, msg`${provider.name} · ${modelId} 没有列出地点${result.stopReason ? msg`（${result.stopReason}）` : ''}，可以再试一次，或者手动添加`)
      return { places: [...fromBooks, ...drafted], error: '', model: `${provider.name} · ${modelId}` }
    } catch (error) {
      if (!fromBooks.length) throw error.status ? error : httpError(502, providerError(provider, error))
      return { places: fromBooks, error: error.status ? error.message : providerError(provider, error), model: `${provider.name} · ${modelId}` }
    }
  }

  /** The settings with the 画图方式 and model picked for one picture, if any (withDrawChoice). */
  /** A card's picture settings as drawn: its own 画风, else the 默认画风 of 我的画风 when one is set. */
  async function looksOf(cardMedia) {
    if (cardMedia.style || cardMedia.styleNegative) return cardMedia
    const media = await settings()
    const fallback = media.styleLibrary?.find(item => item.id === media.defaultStyle)
    return fallback ? { ...cardMedia, style: fallback.style, styleNegative: fallback.negative } : cardMedia
  }

  async function settingsFor(choice) {
    return withDrawChoice(await settings(), choice, backends)
  }

  /** A picture's size as the reply records it, for the page to give it room before it loads. */
  const sizeFields = buffer => {
    const [width, height] = pictureSize(buffer) ?? []
    return width > 0 && height > 0 ? { width, height } : {}
  }

  /** Generate one image for a reply and record it on the node; `backend` and `model` for this one only. */
  async function generateImage(chat, nodeId, prompt, signal, { model = '', backend: method = '', anchor = '' } = {}) {
    const text = String(prompt ?? '').trim()
    if (!text) throw httpError(400, msg`提示词是空的`)
    const media = await settingsFor({ backend: method, model })
    const { roster } = cleanCardMedia((await store.getCard(chat.cardId)).media)
    const frame = roster.length && isFramePrompt(text) ? parseFrame(text, roster, chat.names?.user) : null
    const worn = frame ? wearOn(chat, pathToNode(chat, nodeId), roster, { anchor: cleanAnchor(anchor) }) : null
    const dressed = frame ? dress(frame, worn) : null
    const cast = dressed?.characters.length ? { ...dressed, solo: dressed.characters.length === 1 ? dressed.characters[0].entry : null, lead: leadOf(dressed.characters) } : null
    const { buffer, note, backend } = await render(media, chat.cardId, frame, cast, text, signal)
    const file = `${newId()}.${extOf('', buffer)}`
    await mkdir(mediaDir(chat.id), { recursive: true })
    await writeFile(path.join(mediaDir(chat.id), file), buffer)
    const words = cleanAnchor(anchor)
    return { file, prompt: text, backend, at: new Date().toISOString(), ...sizeFields(buffer), ...(words ? { anchor: words } : {}), ...(note ? { note } : {}) }
  }

  /**
   * A picture for a reply that is not drawn (选图: from 图库, or the player's own file), kept as a drawn one is.
   * → the image as the reply records it ({ file, prompt, backend, source, at }).
   */
  async function putImage(chat, buffer, { prompt = '', source = 'upload' } = {}) {
    const kind = imageKind(buffer)
    if (!['png', 'jpg', 'webp'].includes(kind)) throw httpError(400, msg`配图要是 PNG、JPG 或 WebP`)
    if (buffer.length > 15 * 1024 * 1024) throw httpError(400, msg`图片太大了（15 MB 以内）`)
    const file = `${newId()}.${kind}`
    await mkdir(mediaDir(chat.id), { recursive: true })
    await writeFile(path.join(mediaDir(chat.id), file), buffer)
    return { file, prompt: String(prompt ?? '').slice(0, 4000), backend: source === 'gallery' ? msg`从图库选` : msg`本地上传`, source, at: new Date().toISOString(), ...sizeFields(buffer) }
  }

  /**
   * One picture from whichever backend is chosen.
   * @param options.scenery - a background with nobody in it (comfyImage).
   */
  // NovelAI draws one picture at a time per account: a second request while one runs is refused.
  let naiTail = Promise.resolve()
  function naiAlone(fn) {
    const run = naiTail.then(fn, fn)
    naiTail = run.catch(() => {})
    return run
  }

  /**
   * @param options.references - what this install's own backends get to keep faces
   *   the same: 'all' (the cast's reference pictures, else the card's avatar
   *   when the picture is of the card's own character), 'cast' (only theirs), 'none'.
   * @param options.negative - what this picture must not have, for ComfyUI (NovelAI
   *   and SD WebUI take theirs in naiNegative and sdNegative).
   */
  async function render(media, cardId, frame, cast, text, signal, { scenery = false, references = 'all', negative = '' } = {}) {
    // Backends without per-character prompts get the cast written out in one prompt; an edit asked in words of its
    // own (media.exactPrompt: 立绘微动's eyes) is sent as it is, the cast there only for its picture.
    const flat = media.exactPrompt ? text : cast ? flattenFrame(cast, media.promptStyle) : frame ? frame.scene : text
    const own = ownBackends.find(item => item.id === media.imageBackend)
    if (own) {
      const pictures = own.pictures === false || scenery || references === 'none' ? [] : await castPictures(cardId, cast, { avatar: references === 'all' })
      const words = own.literal ? await literalWords(flat, cardId, { scenery, negative }) : { prompt: flat, negative }
      const { buffer, label, note = '' } = await own.draw({ ...words, shape: media.imageShape, size: imageSize('comfy', media.imageShape, media), references: pictures, model: media.localModels?.[own.id] ?? '', signal })
      return { buffer, note, backend: label }
    }
    if (media.imageBackend === 'comfy') {
      const { buffer, note } = await comfyImage(media, flat, cardId, signal, cast, { scenery, negative, references })
      return { buffer, note, backend: 'ComfyUI' }
    }
    if (media.imageBackend === 'novelai') {
      const { buffer, label, note } = await naiAlone(() => {
        if (signal?.aborted) throw new Error('aborted')
        return naiImage(media, flat, signal, cast, cardId, { scenery })
      })
      return { buffer, note, backend: label }
    }
    if (media.imageBackend === 'gemini') return { buffer: await geminiImage(media, flat, cardId, signal, cast, { scenery }), note: '', backend: media.geminiImageModel }
    if (media.imageBackend === 'sdwebui') return { buffer: await sdwebuiImage(media, flat, cardId, signal, cast, { scenery }), note: '', backend: 'SD WebUI' }
    const { buffer, note } = await openaiImage(media, flat, cardId, signal, cast)
    return { buffer, note, backend: media.imageReference && !note ? media.imageEditModel || media.imageModel : media.imageModel }
  }

  /** For an own backend that takes the words as written: the card's 画风 first, and all there is to keep out. */
  async function literalWords(prompt, cardId, { scenery, negative }) {
    const cardMedia = cardId ? await looksOf(cleanCardMedia((await store.getCard(cardId)).media)) : DEFAULT_CARD_MEDIA
    return {
      prompt: styleFirst(prompt, scenery ? sceneryStyle(cardMedia.style) : cardMedia.style),
      negative: [cardMedia.styleNegative, scenery ? SCENERY_NEGATIVE : '', negative].filter(Boolean).join(', '),
    }
  }

  /**
   * Reference pictures for a picture of `cast`: its members' (four at most), else
   * with `avatar` the card's avatar, when no cast is named or the card's own
   * character is in it (avatarFits).
   */
  async function castPictures(cardId, cast, { avatar = true } = {}) {
    if (!cardId) return []
    const pictures = []
    for (const { entry } of cast?.characters ?? []) {
      if (pictures.length >= 4) break
      const ref = await refFor(cardId, entry)
      if (ref) pictures.push(ref)
    }
    if (pictures.length || !avatar) return pictures
    const picture = (await avatarFits(cardId, cast)) ? await avatarOf(cardId) : null
    return picture ? [picture] : []
  }

  /**
   * A reference picture for a cast member drawn from their looks and usual
   * outfit: one person, upper body, plain background, no reference of its
   * own. Returned to the page, which pads it like an upload.
   */
  async function drawPortrait(cardId, input, signal, { model = '', backend: method = '' } = {}) {
    const { style } = await looksOf(cleanCardMedia((await store.getCard(cardId)).media))
    const [entry] = cleanRoster([input])
    if (!entry?.looks) throw httpError(400, msg`先写这个角色的长相，再画人设图`)
    const media = await settingsFor({ backend: method, model })
    const cast = { scene: [style, PORTRAIT_SCENE].filter(Boolean).join(', '), characters: [{ entry, action: [entry.outfit, 'standing'].filter(Boolean).join(', '), position: '' }], solo: entry, lead: entry }
    const plain = { ...media, imageShape: 'portrait', naiReference: false, imageReference: false, geminiReference: false, naiNegative: [media.naiNegative, REFERENCE_NEGATIVE].filter(Boolean).join(', '), sdNegative: [media.sdNegative, REFERENCE_NEGATIVE].filter(Boolean).join(', ') }
    const { buffer, backend, note } = await render(plain, cardId, cast, cast, '', signal, { references: 'none', negative: REFERENCE_NEGATIVE })
    const type = extOf('', buffer) === 'jpg' ? 'jpeg' : extOf('', buffer)
    return { image: `data:image/${type};base64,${buffer.toString('base64')}`, backend, ...(note ? { note } : {}) }
  }

  /**
   * A 立绘 for the visual novel mode: one cast member, half-body, on white,
   * with their reference picture as configured (so it stays the same face).
   * → { buffer, backend, note }
   */
  /** @param choice - { backend, model } for this one (做成视觉小说 asks first), else as the settings say. */
  async function drawSprite(cardId, entryId, signal, choice = {}) {
    const { roster, style } = await looksOf(cleanCardMedia((await store.getCard(cardId)).media))
    const entry = roster.find(item => item.id === entryId)
    if (!entry) throw httpError(404, msg`名单里没有这个角色`)
    if (!entry.looks) throw httpError(400, msg`先在「配图与声音 → 角色名册」里写${entry.name}的长相，再画立绘`)
    const media = await settingsFor(choice)
    const tags = media.promptStyle === 'tags'
    const cast = { scene: [style, spriteScene(entry, { tags })].filter(Boolean).join(', '), characters: [{ entry, action: [clothesShown(entry, entry.outfit), tags && !entry.whole ? 'standing' : ''].filter(Boolean).join(', '), position: '' }], solo: entry, lead: entry }
    const plain = { ...media, comfyPurpose: 'sprite', imageShape: 'portrait', naiNegative: [media.naiNegative, SPRITE_NEGATIVE].filter(Boolean).join(', '), sdNegative: [media.sdNegative, SPRITE_NEGATIVE].filter(Boolean).join(', ') }
    return render(plain, cardId, cast, cast, '', signal, { negative: SPRITE_NEGATIVE })
  }

  /** A foe for a fight (敌人图鉴): as a 立绘, on white, from what the helper said of it. No one to look like: no references. */
  async function drawFoe(cardId, foe, signal, choice = {}) {
    if (!foe.looks) throw httpError(400, msg`还不知道${foe.name}长什么样，等遭遇时辅助模型写好再画`)
    const { style } = await looksOf(cleanCardMedia((await store.getCard(cardId)).media))
    const media = await settingsFor(choice)
    const tags = media.promptStyle === 'tags'
    const entry = { id: 'foe', name: foe.name, looks: foe.looks, outfit: '' }
    const cast = { scene: [style, tags ? SPRITE_SCENE : SPRITE_SCENE_NATURAL].filter(Boolean).join(', '), characters: [{ entry, action: tags ? 'standing' : '', position: '' }], solo: entry, lead: entry }
    const plain = { ...media, comfyPurpose: 'sprite', imageShape: 'portrait', imageReference: false, geminiReference: false, naiReference: false, naiNegative: [media.naiNegative, SPRITE_NEGATIVE].filter(Boolean).join(', '), sdNegative: [media.sdNegative, SPRITE_NEGATIVE].filter(Boolean).join(', ') }
    return render(plain, cardId, cast, cast, '', signal, { references: 'none', negative: SPRITE_NEGATIVE })
  }

  /**
   * 画技能图 (技能特写): a skill going off, landscape, from its name and what it does. Whoever uses it is in it with
   * their looks, their 人设图 the picture to keep when they have one; `caster` is the names a companion goes by, or
   * null for the player. → { buffer, backend, note, prompt }
   */
  async function drawSkill(cardId, { name, note = '', caster = null }, signal, choice = {}) {
    const media = await settingsFor(choice)
    const card = await store.getCard(cardId)
    const cardMedia = await looksOf(cleanCardMedia(card.media))
    const names = entry => [entry.name, ...String(entry.aliases ?? '').split(/[,，、]/)].map(one => one.trim()).filter(Boolean)
    const entry = (caster ? cardMedia.roster.find(item => !item.player && names(item).some(one => caster.includes(one))) : cardMedia.roster.find(item => item.player)) ?? null
    const who = entry ? (entry.player ? caster?.[0] || '' : entry.name) : caster?.[0] ?? ''
    let text = ''
    let target = null
    try {
      target = await helperTarget({ model: '' }, media)
    } catch (error) {
      if (media.promptStyle === 'tags') throw error
    }
    if (target) {
      const { provider, modelId } = target
      const request = skillPromptRequest({ name, note, who: who || (entry ? 'the hero' : ''), setting: card.scenario, style: cardMedia.style, promptStyle: media.promptStyle })
      let result
      try {
        result = await complete(provider, modelId, withToolNote({ ...request, signal }, await helperNote()), { proxy: proxyNow() })
      } catch (error) {
        if (error.status) throw error
        throw httpError(502, providerError(provider, error))
      }
      text = cleanPrompt(result.text, media.promptStyle)
      if (!text) throw httpError(502, unreadReply(provider, result) ?? msg`${provider.name} · ${modelId} 没有写出技能图的提示词`)
    } else {
      text = `The instant a special move called "${name}" goes off${note ? ` (${note})` : ''}: a dynamic cinematic angle, bursting energy and light, dramatic lighting, full of motion, no text.`
    }
    const scene = withStyle(text, cardMedia.style, media.promptStyle)
    const ref = entry ? await refFor(cardId, entry) : null
    const cast = entry?.looks ? { scene, characters: [{ entry, action: '', position: '' }], solo: entry, lead: entry } : null
    const plain = { ...media, naiKeepOutfit: true, imageShape: 'landscape', ...(ref ? {} : { imageReference: false, naiReference: false, geminiReference: false }), naiNegative: [media.naiNegative, SKILL_NEGATIVE].filter(Boolean).join(', '), sdNegative: [media.sdNegative, SKILL_NEGATIVE].filter(Boolean).join(', ') }
    const drawn = await render(plain, cardId, cast, cast, scene, signal, { references: ref ? 'cast' : 'none', negative: SKILL_NEGATIVE })
    return { ...drawn, prompt: scene }
  }

  /**
   * A 立绘 in another outfit of the 衣柜: the 立绘 itself, else the reference picture, as the picture to keep, only the
   * clothes to change. A way of drawing that cannot edit draws it anew from the looks, as the 立绘 was.
   * → { buffer, backend, note }
   */
  async function drawOutfit(cardId, entryId, outfit, base, signal, choice = {}) {
    const { roster, style } = await looksOf(cleanCardMedia((await store.getCard(cardId)).media))
    const entry = roster.find(item => item.id === entryId)
    if (!entry) throw httpError(404, msg`名单里没有这个角色`)
    const picture = base ?? (await rosterRef(cardId, entryId))
    const media = await settingsFor(choice)
    const tags = media.promptStyle === 'tags'
    const fresh = !picture || !(await drawsFromPicture(media))
    if (fresh && !entry.looks) throw httpError(400, msg`先给${entry.name}画或上传立绘，或者写上长相`)
    const clothes = clothesShown(entry, outfit.tags)
    const edit = tags
      ? `${spriteScene(entry, { tags })}, same character, same face, same pose`
      : fresh
        ? spriteScene(entry, { tags })
        : `Edit the reference picture of ${entry.name}: keep the same character, face, hair, pose, framing, art style and the plain white background; change only the clothes, to: ${clothes}`
    const scene = [style, edit].filter(Boolean).join(', ')
    const lead = { ...entry, ...(picture ? { picture } : {}) }
    const cast = { scene, characters: [{ entry: lead, action: tags || fresh ? clothes : `wearing ${clothes}`, position: '' }], solo: lead, lead }
    const plain = { ...media, comfyPurpose: 'sprite', imageShape: 'portrait', imageReference: Boolean(picture), geminiReference: Boolean(picture), naiReference: Boolean(picture), naiNegative: [media.naiNegative, SPRITE_NEGATIVE].filter(Boolean).join(', '), sdNegative: [media.sdNegative, SPRITE_NEGATIVE].filter(Boolean).join(', ') }
    const result = await render(plain, cardId, cast, cast, '', signal, { references: picture ? 'cast' : 'none', negative: SPRITE_NEGATIVE })
    const note = fresh && picture ? msg`这种画图方式不能照着立绘改，这一套是按长相重新画的，可能和立绘不太一样。` : ''
    return { ...result, note: [result.note, note].filter(Boolean).join(' ') }
  }

  /**
   * One expression of a 立绘 (视觉小说 表情差分): the 立绘 itself, else the cast
   * member's reference picture, goes along as the picture to keep, and only the
   * face is to change. SD WebUI and a ComfyUI workflow without a reference
   * picture draw it anew from the looks. → { buffer, backend, note }
   * @param expression - one of the app's, or a mood of the player's own ({ name, kind, tags }, plans/85): a 'face' is
   *   drawn as the app's are, a 'pose' changes the pose along with the face.
   * @param outfit - in this outfit of the 衣柜 ({ name, tags }) instead of the usual one; `base` is that outfit's picture.
   */
  async function drawExpression(cardId, entryId, expression, base, signal, choice = {}, outfit = null) {
    const mood = expression && typeof expression === 'object' ? expression : null
    const pose = mood?.kind === 'pose'
    const look = mood ? { tags: mood.tags, words: mood.tags } : EXPRESSION_LOOK[expression]
    if (!look) throw httpError(404, msg`没有这种表情`)
    const { roster, style } = await looksOf(cleanCardMedia((await store.getCard(cardId)).media))
    const entry = roster.find(item => item.id === entryId)
    if (!entry) throw httpError(404, msg`名单里没有这个角色`)
    const picture = base ?? (await rosterRef(cardId, entryId))
    if (!picture) throw httpError(400, msg`先给${entry.name}画或上传立绘，再画表情`)
    const media = await settingsFor(choice)
    const tags = media.promptStyle === 'tags'
    // Drawn anew (no editing from the 立绘): as the 立绘 was, its outfit and framing, the face changed.
    // Asked to edit a picture it never got, Krea 2 drew close-ups in outfits of its own.
    const fresh = !(await drawsFromPicture(media))
    const framing = spriteScene(entry, { tags, pose })
    const edit = tags
      ? `${framing}, same character, same outfit${pose ? '' : ', same pose'}`
      : fresh
        ? framing
        : pose
          ? `Edit the reference picture of ${entry.name}: keep the same character, face, hair, outfit, framing, art style and the plain white background; change the pose and the facial expression, to: ${look.words}`
          : `Edit the reference picture of ${entry.name}: keep the same character, face, hair, outfit, pose, framing, art style and the plain white background; change only the facial expression, to ${look.words}`
    const scene = [style, edit].filter(Boolean).join(', ')
    const lead = { ...entry, picture }
    const clothes = clothesShown(entry, outfit ? outfit.tags : entry.outfit)
    const shown = pose ? look.words : `with ${look.words}`
    // An edit is told the clothes only where they are not the ones the cast list says: the picture has them already.
    const action = tags ? [clothes, look.tags].filter(Boolean).join(', ') : fresh ? [clothes, shown].filter(Boolean).join(', ') : [outfit && clothes ? `wearing ${clothes}` : '', shown].filter(Boolean).join(', ')
    const cast = { scene, characters: [{ entry: lead, action, position: '' }], solo: lead, lead }
    const plain = { ...media, comfyPurpose: 'sprite', imageShape: 'portrait', imageReference: true, geminiReference: true, naiReference: true, naiKeepOutfit: true, naiNegative: [media.naiNegative, SPRITE_NEGATIVE].filter(Boolean).join(', '), sdNegative: [media.sdNegative, SPRITE_NEGATIVE].filter(Boolean).join(', ') }
    const result = await render(plain, cardId, cast, cast, '', signal, { references: 'cast', negative: SPRITE_NEGATIVE })
    const note = !fresh ? '' : pose ? msg`这种画图方式不能照着立绘改，动作是按长相重新画的，可能和立绘不太一样。` : msg`这种画图方式不能照着立绘改，表情是按长相重新画的，可能和立绘不太一样。`
    return { ...result, note: [result.note, note].filter(Boolean).join(' ') }
  }

  /**
   * 表情包 (plans/27, server/stickers.mjs): one sticker of a cast member, drawn from their 立绘 (`base`) or 人设图 as
   * the same character, chibi on plain white, square. `mood`: { mood, hint, tags } (web/shared/stickers.js MOODS, or
   * a mood the player added: its name alone); `style`: 'half' | 'full' | 'head'; `extra`: the pack's own words.
   * A ComfyUI install draws it with the 立绘's workflow (it takes the reference picture).
   */
  async function drawSticker(cardId, entryId, { mood, hint = '', tags = '' }, { style = 'half', extra = '' } = {}, base, signal, choice = {}) {
    const { roster, style: cardStyle } = await looksOf(cleanCardMedia((await store.getCard(cardId)).media))
    const entry = roster.find(item => item.id === entryId)
    if (!entry) throw httpError(404, msg`名单里没有这个角色`)
    const picture = base ?? (await rosterRef(cardId, entryId))
    if (!picture) throw httpError(400, msg`先给${entry.name}画或上传立绘（或人设图），再画表情包`)
    const media = await settingsFor(choice)
    const frame = STICKER_FRAMES[style] ?? STICKER_FRAMES.half
    const fresh = !(await drawsFromPicture(media))
    const feeling = tags || mood
    // In words for models that read sentences, the mood's Chinese too (a mood the player named has nothing else).
    const said = [`the "${mood}" expression`, hint ? `(${hint})` : '', tags ? `: ${tags}` : ''].filter(Boolean).join(' ')
    const scene = media.promptStyle === 'tags'
      ? [cardStyle, `chibi, sticker, ${frame.tags}, solo, looking at viewer, simple background, white background, full color`].filter(Boolean).join(', ')
      : [cardStyle, `A chat sticker of ${entry.name}, ${fresh ? '' : 'the same character as in the reference picture (same face, hair and outfit), '}${frame.words}, exaggerated and easy to read at a glance, clean lines, centered and filling a square frame, isolated on a flat pure white background, no border, no watermark, no text`].filter(Boolean).join(', ')
    const lead = { ...entry, picture }
    const action = media.promptStyle === 'tags'
      ? [spriteOutfit(entry.outfit), feeling, extra].filter(Boolean).join(', ')
      : [fresh ? spriteOutfit(entry.outfit) : '', `with ${said}`, extra].filter(Boolean).join(', ')
    const cast = { scene, characters: [{ entry: lead, action, position: '' }], solo: lead, lead }
    const negative = `${SPRITE_NEGATIVE}, realistic, photo`
    const plain = { ...media, comfyPurpose: 'sprite', imageShape: 'square', imageReference: true, geminiReference: true, naiReference: true, naiKeepOutfit: true, naiNegative: [media.naiNegative, negative].filter(Boolean).join(', '), sdNegative: [media.sdNegative, negative].filter(Boolean).join(', ') }
    const result = await render(plain, cardId, cast, cast, '', signal, { references: 'cast', negative })
    const note = fresh ? msg`这种画图方式不能照着立绘画，表情包是按长相重新画的，可能不太像。` : ''
    return { ...result, note: [result.note, note].filter(Boolean).join(' ') }
  }

  /**
   * Whether the 画图方式 set up can draw from a picture (a 表情 edited from the 立绘):
   * not SD WebUI, nor an own backend that takes none, nor a ComfyUI workflow without a %reference% (the simple mode has none).
   */
  async function drawsFromPicture(media) {
    if (media.imageBackend === 'sdwebui' || ownBackends.find(own => own.id === media.imageBackend)?.pictures === false) return false
    if (media.imageBackend !== 'comfy') return true
    return Boolean(describeWorkflow(await drawingWorkflow({ ...media, comfyPurpose: 'sprite' }).catch(() => null))?.placeholders.includes('reference'))
  }

  /**
   * Whether a picture to draw from is really sent, so that it shows what the words leave out: drawsFromPicture less the
   * models that get none (openaiImage, naiImage): an images API's with no edits, a NovelAI one picked for this drawing
   * that takes no reference.
   */
  async function sendsPicture(media) {
    if (media.imageBackend === 'novelai' && media.naiModelPicked && !takesReference(media.naiModel)) return false
    if (media.imageBackend === 'openai' && !editsImages(media.imageEditModel || media.imageModel)) return false
    return drawsFromPicture(media)
  }

  /**
   * Whether the 画图方式 can edit a picture closely enough for 立绘微动's eyes (plans/33): one that draws from a picture
   * (drawsFromPicture) and keeps it, not NovelAI (its reference is a likeness, not the picture), nor an images API
   * model with no edits.
   */
  async function editsPicture(media) {
    if (media.imageBackend === 'novelai') return false
    if (media.imageBackend === 'openai' && !editsImages(media.imageEditModel || media.imageModel)) return false
    return drawsFromPicture(media)
  }

  /**
   * 立绘微动 (plans/33): the eyes of a 立绘's head and shoulders (`crop`, a data URL the page cut and padded on white)
   * closed or half closed, by the 画图方式 (or `choice`), the crop the picture to keep. Each try has eyeWait.edit;
   * one that runs out or fails on the way (not a refusal, not a setting missing) is tried once more.
   * → { image: data URL, backend, note }
   */
  async function editEyes(cardId, entryId, { state, crop }, signal, choice = {}) {
    const prompt = EYE_PROMPTS[state]
    if (!prompt) throw httpError(400, msg`没有这种眼睛`)
    const { roster } = cleanCardMedia((await store.getCard(cardId)).media)
    const entry = roster.find(item => item.id === entryId)
    if (!entry) throw httpError(404, msg`名单里没有这个角色`)
    const match = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(crop ?? ''))
    if (!match) throw httpError(400, msg`头像要是 PNG、JPG 或 WebP`)
    const picture = Buffer.from(match[2], 'base64')
    if (picture.length > 12 * 1024 * 1024) throw httpError(400, msg`图片太大了（12 MB 以内）`)
    const media = await settingsFor(choice)
    if (!(await editsPicture(media))) throw httpError(400, msg`这种画图方式不能照着图改，做不了眨眼；在「配图与声音」里换一个能改图的（OpenAI 兼容、Gemini、带参考图的 ComfyUI 工作流）`)
    const lead = { ...entry, looks: '', picture }
    const cast = { scene: prompt, characters: [{ entry: lead, action: '', position: '' }], solo: lead, lead }
    const plain = { ...media, exactPrompt: true, mustEdit: true, comfyPurpose: 'sprite', imageShape: 'square', imageReference: true, geminiReference: true, naiReference: true }
    let lastError = null
    for (let attempt = 0; attempt < 2; attempt++) {
      if (signal?.aborted) throw new Error('aborted')
      const timer = new AbortController()
      const stop = () => timer.abort()
      signal?.addEventListener('abort', stop, { once: true })
      const clock = setTimeout(stop, eyeWait.edit)
      try {
        const { buffer, backend, note } = await render(plain, cardId, cast, cast, prompt, timer.signal, { references: 'cast' })
        const kind = imageKind(buffer)
        if (!['png', 'jpg', 'webp'].includes(kind)) throw httpError(502, msg`${backend} 返回的不是图片`)
        return { image: `data:image/${kind === 'jpg' ? 'jpeg' : kind};base64,${buffer.toString('base64')}`, backend, ...(note ? { note } : {}), ...(attempt ? { tries: 2 } : {}) }
      } catch (error) {
        if (signal?.aborted) throw error
        const timedOut = timer.signal.aborted
        // A setting missing, a refusal, a picture it will not take: the same again would say the same.
        if (!timedOut && error.status && error.status < 500) throw error
        lastError = timedOut ? httpError(504, msg`改眼睛超过 ${Math.round(eyeWait.edit / 1000)} 秒没有回来`) : error
      } finally {
        clearTimeout(clock)
        signal?.removeEventListener('abort', stop)
      }
    }
    throw lastError
  }

  /**
   * 用辅助模型判断表情: the helper labels each spoken line of a reply with its
   * speaker's expression. `lines`: { speaker, text } or null per step;
   * `moods`: { speaker: [{ id, name }] }, those of their own (plans/85) they have a picture for.
   * → { labels: expression, a mood's id or null per step }
   */
  async function labelExpressions(lines, signal, moods = null) {
    const list = (Array.isArray(lines) ? lines : []).slice(0, 400).map(line => (line && typeof line.text === 'string' && typeof line.speaker === 'string' ? { speaker: line.speaker, text: line.text } : null))
    if (!list.some(Boolean)) return { labels: list.map(() => null) }
    const speakers = new Set(list.filter(Boolean).map(line => line.speaker))
    const own = {}
    for (const [speaker, given] of Object.entries(moods && typeof moods === 'object' ? moods : {})) {
      if (!speakers.has(speaker) || !Array.isArray(given)) continue
      const named = given.map(mood => ({ id: String(mood?.id ?? ''), name: cleanMoodName(mood?.name) })).filter(mood => MOOD_ID.test(mood.id) && mood.name).slice(0, MOODS_MAX)
      if (named.length) own[speaker] = named
    }
    const media = await settings()
    const { provider, modelId } = await helperTarget({ model: '' }, media)
    let result
    try {
      result = await complete(provider, modelId, withToolNote({ ...expressionRequest(list, own), signal }, await helperNote()), { proxy: proxyNow() })
    } catch (error) {
      if (error.status) throw error
      throw httpError(502, providerError(provider, error))
    }
    return { labels: parseExpressionLabels(result.text, list.length, own) }
  }

  /**
   * A picture of one character for a card that does not exist yet (创作角色卡):
   * looks and outfit as a cast member, the scene as given (else a plain upper
   * body). No references, no card LoRA. Returns { buffer, backend }.
   */
  async function drawCardArt(input, signal, choice = {}) {
    const [entry] = cleanRoster([{ name: input?.name || '角色', kind: input?.kind, looks: input?.looks, outfit: input?.outfit }])
    if (!entry?.looks) throw httpError(400, msg`还没有这个角色的长相描述`)
    const media = await settingsFor(choice)
    const scene = typeof input.scene === 'string' && input.scene.trim() ? input.scene.trim().slice(0, 400) : PORTRAIT_SCENE
    const cast = { scene, characters: [{ entry, action: [entry.outfit, 'looking at viewer'].filter(Boolean).join(', '), position: '' }], solo: entry, lead: entry }
    const plain = { ...media, imageShape: 'portrait', naiReference: false, imageReference: false, geminiReference: false, naiNegative: [media.naiNegative, PORTRAIT_NEGATIVE].filter(Boolean).join(', '), sdNegative: [media.sdNegative, PORTRAIT_NEGATIVE].filter(Boolean).join(', ') }
    return render(plain, null, cast, cast, '', signal, { references: 'none', negative: PORTRAIT_NEGATIVE })
  }

  /**
   * Who a saved card's avatar shows, and how they look: the card's own character
   * in its cast (looks and outfit), else one the helper model reads from the
   * card and its lore (as 草拟名册 does), else the description as it is.
   * → { entry, from: 'roster' | 'draft' | 'description', model? }
   */
  async function avatarSubject(card, media, signal) {
    const names = entry => [entry.name, ...String(entry.aliases ?? '').split(/[,，、]/)].map(name => name.trim()).filter(Boolean)
    const own = list => list.find(entry => !entry.player && entry.looks && names(entry).some(name => card.name.includes(name) || name.includes(card.name)))
    const drawable = list => list.filter(entry => !entry.player && entry.looks)
    const cast = cleanCardMedia(card.media).roster
    // The card's own character, or the only one the cast has.
    const listed = own(cast) ?? (drawable(cast).length === 1 ? drawable(cast)[0] : null)
    if (listed) return { entry: listed, from: 'roster' }
    let target = null
    try {
      target = await helperTarget({ model: '' }, media)
    } catch {
      // No helper model: the description it is.
    }
    if (target) {
      const books = await Promise.all((card.worldbookIds ?? []).map(id => store.getBook(id).catch(() => null)))
      try {
        const result = await complete(target.provider, target.modelId, withToolNote({ ...rosterDraftRequest(draftMaterial(card, books.filter(Boolean))), signal }, await helperNote()), { proxy: proxyNow() })
        const drafted = parseRosterDraft(result.text)
        const entry = own(drafted) ?? drawable(drafted)[0]
        if (entry) return { entry, from: 'draft', model: `${target.provider.name} · ${target.modelId}` }
      } catch (error) {
        if (signal?.aborted) throw error
      }
    }
    const looks = String(card.description ?? '').replace(/\{\{char\}\}/gi, card.name).replace(/\s+/g, ' ').trim().slice(0, 400)
    if (!looks) throw httpError(400, msg`这张卡没有描述，名册里也没有长相：先在「配图与声音 → 角色名册」里写长相`)
    return { entry: cleanRoster([{ name: card.name, kind: 'other', looks }])[0], from: 'description' }
  }

  /**
   * An avatar for a saved card (修改角色卡 → 生成头像): its own character, face
   * and shoulders, square, in the card's style. Not saved: the page shows it to
   * take or draw again. → { image (data URL), backend, from, note }
   */
  async function drawAvatar(cardId, signal, choice = {}) {
    const card = await store.getCard(cardId)
    const media = await settingsFor(choice)
    const { entry, from, model } = await avatarSubject(card, media, signal)
    const { style } = await looksOf(cleanCardMedia(card.media))
    const cast = { scene: [style, AVATAR_SCENE].filter(Boolean).join(', '), characters: [{ entry, action: [entry.outfit, 'looking at viewer'].filter(Boolean).join(', '), position: '' }], solo: entry, lead: entry }
    const plain = { ...media, imageShape: 'square', naiReference: false, imageReference: false, geminiReference: false, naiNegative: [media.naiNegative, AVATAR_NEGATIVE].filter(Boolean).join(', '), sdNegative: [media.sdNegative, AVATAR_NEGATIVE].filter(Boolean).join(', ') }
    const { buffer, backend, note } = await render(plain, cardId, cast, cast, '', signal, { references: 'cast', negative: AVATAR_NEGATIVE })
    const type = extOf('', buffer) === 'jpg' ? 'jpeg' : extOf('', buffer)
    const how = from === 'draft' ? msg`名册里没有${card.name}的长相，这次由 ${model} 从卡里读出来画。` : from === 'description' ? msg`名册里没有${card.name}的长相，这次照着描述画；在「角色名册」里写好长相会更准。` : ''
    // Kept in 抽图历史 until taken (PUT /api/cards/:id/avatar with `history`), so drawing again loses nothing.
    const kept = await history?.push(cardId, 'avatar', { buffer, backend, source: 'drawn' })
    return { image: `data:image/${type};base64,${buffer.toString('base64')}`, backend, from, note: [note, how].filter(Boolean).join(' '), ...(kept ? { history: kept.file } : {}) }
  }

  /**
   * A background for a place (scenes.mjs): the helper writes the prompt from the
   * place, its worldbook text, the card's setting and style; in the `shape` asked for, no
   * reference pictures, no LoRA. Without a helper, a plain prompt for sentence
   * style; tag style needs one. → { buffer, prompt, backend, note }
   */
  async function drawScenery({ cardId, place, lore = '', prompt = '', passage = '', choice = {}, shape = 'landscape' }, signal) {
    const media = await settingsFor(choice)
    const card = await store.getCard(cardId)
    const looks = await looksOf(cleanCardMedia(card.media))
    // The 画风 without the tags that ask for a person (1girl, solo, upper body…): they put someone in the place.
    const cardMedia = { ...looks, style: sceneryStyle(looks.style) }
    // 重画 draws from the prompt kept with the picture: one written before 3.1.0 has the 画风's 1girl, solo in it.
    const unpeopled = value => (media.promptStyle === 'tags' ? sceneryStyle(value) : value)
    let text = unpeopled(String(prompt ?? '').trim())
    let named = ''
    if (!text) {
      let target = null
      try {
        target = await helperTarget({ model: '' }, media)
      } catch (error) {
        if (media.promptStyle === 'tags') throw error
      }
      if (target) {
        const { provider, modelId } = target
        const request = sceneryPromptRequest({ place, lore, passage, setting: card.scenario, style: cardMedia.style, promptStyle: media.promptStyle, shape })
        let result
        try {
          result = await complete(provider, modelId, withToolNote({ ...request, signal }, await helperNote()), { proxy: proxyNow() })
        } catch (error) {
          if (error.status) throw error
          throw httpError(502, providerError(provider, error))
        }
        const answer = passage ? readSceneryAnswer(result.text) : { place: '', prompt: result.text }
        named = answer.place
        text = unpeopled(cleanPrompt(answer.prompt, media.promptStyle))
        if (!text) throw httpError(502, unreadReply(provider, result) ?? msg`${provider.name} · ${modelId} 没有写出场景提示词`)
      } else if (passage && !place) {
        throw httpError(400, msg`按这一轮画场景要辅助模型读回复：在「配图与声音」里选一个辅助模型`)
      } else {
        text = `A visual novel background of ${place}: the empty place, ${shape === 'portrait' ? 'one tall vertical eye-level view' : 'a wide eye-level view'}, soft natural light.`
      }
      text = withStyle(ensureScenery(text, media.promptStyle), cardMedia.style, media.promptStyle)
    }
    const plain = { ...media, comfyPurpose: 'scene', imageShape: shape === 'portrait' ? 'portrait' : 'landscape', imageReference: false, naiReference: false, geminiReference: false, naiNegative: [media.naiNegative, SCENERY_NEGATIVE].filter(Boolean).join(', ') }
    const { buffer, note, backend } = await render(plain, cardId, null, null, text, signal, { scenery: true })
    return { buffer, prompt: text, backend, note, place: named }
  }

  /** 主题 → 对话修改: a picture behind the page from the talk's prompt, landscape, nobody in it, no card's look. */
  async function drawBackdrop(prompt, signal) {
    const media = await settings()
    const text = ensureScenery(String(prompt ?? '').trim(), media.promptStyle)
    const plain = { ...media, comfyPurpose: 'scene', imageShape: 'landscape', imageReference: false, naiReference: false, geminiReference: false, naiNegative: [media.naiNegative, SCENERY_NEGATIVE].filter(Boolean).join(', ') }
    const { buffer, backend } = await render(plain, null, null, null, text, signal, { scenery: true, references: 'none' })
    return { buffer, backend }
  }

  /**
   * 画装饰图: a decoration for a card's 定制外观 (look-pictures.mjs) from the look's own prompt, in the shape its slot
   * takes; no card look and no references (it is an ornament, not a scene of the story). The page cuts the white away
   * from the clear ones and makes it small before it is kept. → { buffer, backend, prompt }
   */
  async function drawDecor({ slot, prompt = '' }, signal, choice = {}) {
    if (!DECOR_SLOTS[slot]) throw httpError(400, msg`外观里没有这种装饰图`)
    const media = await settingsFor(choice)
    const text = decorPrompt(slot, prompt)
    const plain = { ...media, comfyPurpose: 'scene', imageShape: DECOR_SLOTS[slot].shape, imageReference: false, naiReference: false, geminiReference: false }
    const { buffer, backend } = await render(plain, null, null, null, text, signal, { scenery: true, references: 'none' })
    return { buffer, backend, prompt: text }
  }

  /**
   * 建角页的图: a picture of one of a 建角页's options (a pet, a keepsake), in the card's 画风, from the plan's own words
   * for it (or the option's name). Handed back, not kept: the page makes it small and puts it on the form.
   */
  async function drawOptionPicture(cardId, prompt, signal, choice = {}) {
    const media = await settingsFor(choice)
    const card = await store.getCard(cardId)
    const cardMedia = await looksOf(cleanCardMedia(card.media))
    const own = String(prompt ?? '').replace(/\s+/g, ' ').trim().slice(0, 600)
    if (!own) throw httpError(400, msg`这个选项没有可画的描述`)
    const base = `${own}, a single subject in the middle, simple plain background, no text, no letters`
    // The card's 画风: in tags as the other pictures take it, in a sentence otherwise.
    const text = media.promptStyle === 'tags' ? withStyle(base, cardMedia.style, 'tags') : cardMedia.style ? `${base}. Art style: ${cardMedia.style}` : base
    const plain = { ...media, imageShape: 'square', imageReference: false, naiReference: false, geminiReference: false }
    const { buffer, backend } = await render(plain, null, null, null, text, signal, { references: 'none' })
    return { buffer, backend, prompt: text }
  }

  async function readImage(chatId, file) {
    if (!FILE.test(file)) throw httpError(400, msg`文件名不对`)
    return readFile(path.join(mediaDir(chatId), file))
  }

  async function removeImage(chatId, file) {
    if (!FILE.test(file)) throw httpError(400, msg`文件名不对`)
    await rm(path.join(mediaDir(chatId), file), { force: true })
  }

  async function removeChatMedia(chatId) {
    await rm(mediaDir(chatId), { recursive: true, force: true })
  }

  /** Copy the images a forked chat keeps; a missing file is skipped. */
  async function copyChatMedia(fromId, toId, files) {
    const wanted = files.filter(file => FILE.test(file))
    if (!wanted.length) return
    await mkdir(mediaDir(toId), { recursive: true })
    await Promise.all(wanted.map(file => copyFile(path.join(mediaDir(fromId), file), path.join(mediaDir(toId), file)).catch(() => {})))
  }

  /** LoRA files ComfyUI can load (for the per-card picker); empty when it is not running. */
  async function loras() {
    const media = await settings()
    try {
      const list = JSON.parse((await fetchBytes(`${media.comfyUrl}/models/loras`, { signal: AbortSignal.timeout(4000) })).buffer.toString('utf8'))
      return { ok: true, loras: Array.isArray(list) ? list.filter(name => typeof name === 'string') : [] }
    } catch {
      return { ok: false, loras: [] }
    }
  }

  // ─── Voice ──────────────────────────────────────────────────────────
  // The sources live in voice/; media keeps the settings they read.

  /**
   * One chunk of speech as { buffer, mime }, cached by source + model + voice
   * + text; fresh synthesises again and replaces the cached take.
   */
  const speak = (request, signal) => voices.speak(request, signal)

  /** The voice settings as the form shows them: its fields over the saved ones, typed keys over the saved keys. */
  async function voiceDraft(draft, keys) {
    const typed = {}
    for (const [id, value] of Object.entries(keys && typeof keys === 'object' ? keys : {})) {
      if (KEYED.includes(id) && typeof value === 'string' && value.trim()) typed[id] = cleanVoiceKey(value)
    }
    const media = draft && typeof draft === 'object' ? cleanMedia(draft, await settings(), defaults) : await settings()
    return { media, keys: typed }
  }

  /** 试听 with the settings as the form shows them. */
  async function previewVoice({ voice, source, text, media: draft, keys = {} }, signal) {
    return voices.preview({ voice, source, text, draft: await voiceDraft(draft, keys) }, signal)
  }

  /** 从账户读取音色 with the form's list and key; nothing is saved. */
  async function accountVoices({ source, media: draft, keys = {} }, signal) {
    return voices.accountVoices({ source, draft: await voiceDraft(draft, keys) }, signal)
  }

  /** 获取 beside a 朗读来源's model, with the form's key; nothing is saved. */
  async function speechModels({ source, keys = {} }, signal) {
    return voices.speechModels({ source, draft: await voiceDraft(null, keys) }, signal)
  }

  /** 语音输入: one recording as text, with the saved settings or the form's (试一试). Nothing is kept. */
  async function transcribe({ audio, type, names, media: draft }, signal) {
    const media = draft && typeof draft === 'object' ? cleanSettings(draft, await settings()) : await settings()
    return listen.transcribe({ media, audio: readAudio(audio, type), names: Array.isArray(names) ? names : [] }, signal)
  }

  return { drawOutfit, draftWardrobe, lookWords, sendsPicture, cardMediaOf: card => cleanCardMedia(card?.media), drawDecor, drawOptionPicture, drawFoe, drawSkill, defaults, settings, cleanSettings, ownBackends: ownBackendViews, saveOwn, naiStatus, setNaiToken, setNaiUrl, naiCheck, imageKeyStatus, setImageKey, urlProvider, cardMediaView, saveCardMedia, inheritCardMedia, draftRoster, draftRosterFromChat, draftPlaces, drawPortrait, drawCardArt, drawAvatar, drawScenery, drawBackdrop, drawSprite, drawExpression, drawSticker, drawsFromPicture, editsPicture, editEyes, settingsFor, labelExpressions, readRosterRef, saveRosterRef, removeRosterRef, writeImagePrompt, generateImage, putImage, readImage, removeImage, removeChatMedia, copyChatMedia, loras, voices: voices.list, personaList: voices.personaList, ttsKeyStatus: voices.ttsKeyStatus, setTtsKey: voices.setTtsKey, voiceKeys: voices.keyStatus, setVoiceKey: voices.setKey, speak, previewVoice, accountVoices, speechModels, transcribe, loadWorkflow, saveWorkflow, describeWorkflow, purposeWorkflows, comfyModels, tagWorkflow, useWorkflowTag, stampPresets, pruneWorkflows }
}
