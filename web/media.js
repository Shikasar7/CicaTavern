// Pictures and voice for replies: the 配图 / 朗读 buttons, the picture strip
// under a reply, the reading bar above the input box and the settings window.
// Nothing here changes what the model sees.
import { applyGain, levelGain, loudnessDb, readyVoiceSources, sourcesToAsk, speechChunks, wavBytes } from '/shared/speech.js'
import { hasMarks, speakerNames, splitLines } from '/shared/vn.js'
import { ACTION_ICONS, comboBox, createMenu, MENU_ICONS, whoLine } from '/menu.js'
import { locale, t, zh } from '/i18n.js'
import { NAI_MODELS, historyStrip, keptItems } from '/draw-choice.js'
import { GEMINI_IMAGE_MODELS, IMAGE_MODEL, IMAGE_URL_PROVIDER, STYLE_PRESETS, hostOf, findAnchor, currentImagePreset, imagePresetChange, imagePresetOf, stylePresetOf } from '/shared/draw.js'
import { matchesTerms, searchBox, searchTerms } from '/books.js'
import { blackBars } from '/shared/cutout.js'
import { zoomedQuery } from '/theme.js'

// How loud reading aloud is on this device (声音 in the visual novel mode).
const VOICE_VOLUME_KEY = 'cicatavern.voiceVolume'

function voiceVolume() {
  try {
    const kept = Number(localStorage.getItem(VOICE_VOLUME_KEY) ?? 1)
    return Number.isFinite(kept) ? Math.min(1, Math.max(0, kept)) : 1
  } catch {
    return 1
  }
}

/**
 * A voice's audio brought to the loudness every voice is played at (shared/speech.js), times a cast member's
 * 音量 (1 = as levelled), as an object URL: a WAV, or the audio as it came where it cannot be decoded here.
 */
async function levelledUrl(blob, volume = 1) {
  try {
    if (typeof OfflineAudioContext === 'undefined') throw new Error('no Web Audio')
    const decoded = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await blob.arrayBuffer())
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i))
    const gain = levelGain(loudnessDb(channels, decoded.sampleRate), volume)
    return URL.createObjectURL(new Blob([wavBytes(channels.map(data => applyGain(data, gain)), decoded.sampleRate)], { type: 'audio/wav' }))
  } catch {
    return URL.createObjectURL(blob)
  }
}

// The only canvases NovelAI takes a reference picture on.
const REFERENCE_SIZES = [[1024, 1536], [1536, 1024], [1472, 1472]]

/**
 * A reference picture on the closest of those canvases, as a data URL. What is left over takes on the picture's own
 * edges: padded in black, the band shows in the 人设图 and gets drawn back into what is made from it.
 * @param source - a Blob, or an ImageBitmap.
 */
export async function padForReference(source) {
  const bitmap = source instanceof Blob ? await createImageBitmap(source) : source
  const { width, height } = bitmap
  const aspect = width / height
  const [w, h] = REFERENCE_SIZES.reduce((best, size) => (Math.abs(size[0] / size[1] - aspect) < Math.abs(best[0] / best[1] - aspect) ? size : best))
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
  const ctx = canvas.getContext('2d')
  const scale = Math.min(w / width, h / height)
  const dw = Math.round(width * scale)
  const dh = Math.round(height * scale)
  const x = Math.round((w - dw) / 2)
  const y = Math.round((h - dh) / 2)
  ctx.imageSmoothingQuality = 'high'
  if (y) {
    ctx.drawImage(bitmap, 0, 0, width, 1, x, 0, dw, y)
    ctx.drawImage(bitmap, 0, height - 1, width, 1, x, y + dh, dw, h - y - dh)
  }
  if (x) {
    ctx.drawImage(bitmap, 0, 0, 1, height, 0, y, x, dh)
    ctx.drawImage(bitmap, width - 1, 0, 1, height, x + dw, y, w - x - dw, dh)
  }
  ctx.drawImage(bitmap, x, y, dw, dh)
  return canvas.toDataURL('image/png')
}

/** A reference picture with the black bands an earlier version gave it, padded again; null for one that has none. */
export async function mendReference(blob) {
  const bitmap = await createImageBitmap(blob)
  if (!REFERENCE_SIZES.some(([w, h]) => w === bitmap.width && h === bitmap.height)) return null
  const canvas = Object.assign(document.createElement('canvas'), { width: bitmap.width, height: bitmap.height })
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  ctx.drawImage(bitmap, 0, 0)
  const bars = blackBars(ctx.getImageData(0, 0, bitmap.width, bitmap.height))
  if (!bars) return null
  return padForReference(await createImageBitmap(bitmap, bars.left, bars.top, bitmap.width - bars.left - bars.right, bitmap.height - bars.top - bars.bottom))
}

const SHAPES = [['square', t`方图`], ['portrait', t`竖图`], ['landscape', t`横图`]]
const SIZE_MODES = [['auto', t`按画图方式（默认）`], ['onemp', t`都在 1MP 以内`], ['custom', t`自定义`]]
const SIZE_PLACEHOLDER = { square: '1024x1024', portrait: '832x1216', landscape: '1216x832' }
const IMAGE_BACKEND_TEXT = { openai: t`图片接口`, gemini: 'Gemini', comfy: 'ComfyUI', sdwebui: 'SD WebUI', novelai: 'NovelAI' }

/** A 生图方案 in a few words: how it draws, with which provider and model. */
function presetLabel(settings, providers = [], own = []) {
  const providerName = id => providers.find(p => p.id === id)?.name ?? ''
  const imageProviderName = settings => (settings.imageProvider === IMAGE_URL_PROVIDER ? hostOf(settings.imageUrl) : providerName(settings.imageProvider))
  const backend = settings.imageBackend
  const ownOne = own.find(o => o.id === backend)
  const model = {
    openai: [imageProviderName(settings), settings.imageModel],
    gemini: [providerName(settings.geminiImageProvider), settings.geminiImageModel],
    novelai: [String(settings.naiModel ?? '').replace(/^nai-diffusion-(\d)-(\d)-/, 'V$1.$2 ').replace(/^nai-diffusion-(\d)-/, 'V$1 ')],
    comfy: [settings.comfyMode === 'simple' ? settings.comfyModel : t`导入的工作流`, settings.comfyUrl],
    sdwebui: [settings.sdUrl],
  }[backend] ?? [settings.localModels?.[backend]]
  return [IMAGE_BACKEND_TEXT[backend] ?? ownOne?.name ?? backend, ...model].filter(Boolean).join(' · ')
}
// The 画风预设 by id (web/shared/draw.js STYLE_PRESETS has their words).
const STYLE_PRESET_NAMES = { anime: t`日系动画`, galgame: t`精致 CG（galgame）`, impasto: t`厚涂`, watercolor: t`水彩`, ink: t`国风水墨`, semireal: t`半写实`, photo: t`写实照片`, retro: t`90 年代复古动画`, render3d: t`3D 渲染` }
// 写提示词的额外要求: as long as the server keeps them (server/media.mjs RULES_MAX).
const RULES_MAX = { media: 4000, card: 2000 }
// The image backends as offered, the usual first.
const imageBackends = () => [
  ['openai', t`OpenAI 兼容图片接口（gpt-image 等）`],
  ['gemini', t`Gemini 原生生图（Nano Banana，能照人设图画，需科学上网）`],
  ['novelai', t`NovelAI（二次元推荐，需科学上网）`],
  ['comfy', t`ComfyUI 工作流（本地）`],
  ['sdwebui', t`SD WebUI / Forge（本地）`],
]
const GEMINI_TTS_MODELS = ['gemini-2.5-flash-preview-tts', 'gemini-2.5-pro-preview-tts']
const QWEN_TTS_MODELS = ['qwen-audio-3.1-tts-plus', 'qwen-audio-3.1-tts-flash']
// Where to sign up for a picture or voice service (keys: where its key is made;
// a local tool is downloaded), and how it is reached from mainland China.
const NET_TEXT = { direct: t`国内直连`, proxy: t`需科学上网`, local: t`本机运行` }
const GOOGLE_SITE = { name: 'Google AI Studio', site: 'https://aistudio.google.com', keys: 'https://aistudio.google.com/apikey', net: 'proxy' }
const OPENAI_SITE = { name: 'OpenAI', site: 'https://platform.openai.com', keys: 'https://platform.openai.com/api-keys', net: 'proxy' }
const SERVICE_SITES = {
  // Only the services drawn with here for sure (MOSS-Image is fetched its own way, OpenRouter draws through chat).
  openai: [
    { ...OPENAI_SITE, name: t`OpenAI（gpt-image）` },
    { name: t`MOSS 开放平台（moss-image，地址 api.mosi.cn/v1）`, site: 'https://platform.moss.cn', keys: 'https://platform.moss.cn/app/api-keys', net: 'direct' },
    { name: t`xAI（grok-imagine）`, site: 'https://x.ai/api', keys: 'https://console.x.ai', net: 'proxy' },
    { name: t`OpenRouter（Gemini、GPT 的出图模型）`, site: 'https://openrouter.ai', keys: 'https://openrouter.ai/settings/keys', net: 'proxy' },
  ],
  gemini: [GOOGLE_SITE],
  novelai: [{ name: 'NovelAI', site: 'https://novelai.net', net: 'proxy' }],
  comfy: [{ name: 'ComfyUI', site: 'https://www.comfy.org/download', net: 'local', download: true }],
  sdwebui: [
    { name: 'Forge', site: 'https://github.com/lllyasviel/stable-diffusion-webui-forge', net: 'local', download: true },
    { name: 'AUTOMATIC1111', site: 'https://github.com/AUTOMATIC1111/stable-diffusion-webui', net: 'local', download: true },
  ],
  'voice:openai': [{ name: t`硅基流动（CosyVoice）`, site: 'https://cloud.siliconflow.cn', keys: 'https://cloud.siliconflow.cn/account/ak', net: 'direct' }, OPENAI_SITE],
  'voice:fish': [{ name: 'Fish Audio', site: 'https://fish.audio', keys: 'https://fish.audio/app/api-keys/', net: 'proxy' }],
  'voice:minimax': [
    { name: t`MiniMax 国内站`, site: 'https://platform.minimaxi.com', keys: 'https://platform.minimaxi.com/user-center/basic-information/interface-key', net: 'direct' },
    { name: t`MiniMax 国际站`, site: 'https://platform.minimax.io', keys: 'https://platform.minimax.io/user-center/basic-information/interface-key', net: 'proxy' },
  ],
  'voice:moss': [{ name: t`MOSS 开放平台`, site: 'https://platform.moss.cn', keys: 'https://platform.moss.cn/app/api-keys', net: 'direct' }],
  'voice:qwen': [{ name: t`阿里云百炼`, site: 'https://www.aliyun.com/product/bailian', keys: 'https://bailian.console.aliyun.com', net: 'direct' }],
  'voice:gemini': [GOOGLE_SITE],
  'stt:provider': [
    { name: t`硅基流动（SenseVoice，免费）`, site: 'https://cloud.siliconflow.cn', keys: 'https://cloud.siliconflow.cn/account/ak', net: 'direct' },
    { name: t`Groq（whisper，很快）`, site: 'https://console.groq.com', keys: 'https://console.groq.com/keys', net: 'proxy' },
    OPENAI_SITE,
  ],
  'stt:local': [
    { name: t`speaches（faster-whisper）`, site: 'https://github.com/speaches-ai/speaches', net: 'local', download: true },
    { name: 'whisper.cpp', site: 'https://github.com/ggml-org/whisper.cpp', net: 'local', download: true },
  ],
}
const SD_SAMPLERS = ['Euler a', 'Euler', 'DPM++ 2M', 'DPM++ 2M Karras', 'DPM++ SDE Karras', 'DPM++ 2M SDE', 'DDIM', 'UniPC']
/** A provider holding Google's key (the Gemini template), offered first for Gemini's own models. */
const isGoogle = p => p?.api === 'google-generative' || /generativelanguage\.googleapis\.com|aiplatform\.googleapis\.com|\/v1beta\/openai\/?$/i.test(p?.baseURL ?? '')
/** A provider on Alibaba Cloud Bailian (the 通义千问 template), offered first for Qwen-Audio-TTS. */
const isDashscope = p => p?.api !== 'anthropic-messages' && /^https?:\/\/[^/]*\.aliyuncs\.com(\/|$)/i.test(p?.baseURL ?? '')
// Gemini's own API has no OpenAI-style images, speech or transcription endpoints: its images and speech go through Google's.
const openaiStyle = p => p.api !== 'anthropic-messages' && p.api !== 'google-generative'
// A voice service on this machine or the LAN (a local voice bridge, or the tavern on a PC):
// local TTS models, as against the cloud services.
const BRIDGE_NAME = t`本地语音桥接`

// Browser voices (Web Speech API): spoken by the page itself, free, nothing
// goes to the server. A card names one as `browser:<voice name>`; a device
// without that voice reads with its first Chinese voice instead. With no voice
// service set up, a card without a voice reads with the browser too.
const BROWSER = 'browser:'
const DELIVERY_TAG = /\[[^\]\n]{1,40}\]\s*/g
const speech = typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined' ? speechSynthesis : null
speech?.getVoices()

// Voice sources on the server (server/voice/): a card names a voice as `<source>:<id>`.
const VOICE_SOURCES = ['openai', 'fish', 'minimax', 'moss', 'qwen', 'gemini']
// The sources with an account to read voices from (从账户读取音色).
const ACCOUNT_SOURCES = ['fish', 'minimax', 'moss']
const VOICE_FIELDS = ['ttsProvider', 'ttsModel', 'ttsVoices', 'fishModel', 'fishVoices', 'minimaxModel', 'minimaxRegion', 'minimaxVoices', 'mossModel', 'mossVoices', 'qwenTtsProvider', 'qwenTtsModel', 'qwenTtsVoices', 'geminiTtsProvider', 'geminiTtsModel', 'geminiTtsVoices']
const TTS_MODELS = ['gpt-4o-mini-tts', 'tts-1', 'tts-1-hd', 'FunAudioLLM/CosyVoice2-0.5B']
const FISH_MODELS = [['drama-3', t`drama-3（情绪最足，按用量计费）`], ['s2.1-pro', 's2.1-pro'], ['s2.1-pro-free', t`s2.1-pro-free（免费，合理使用）`], ['s2-pro', 's2-pro']]
const MINIMAX_MODELS = ['speech-2.8-hd', 'speech-2.8-turbo', 'speech-2.6-hd']
const MOSS_MODELS = [['moss-tts-1.5-flash', t`moss-tts-1.5-flash（快，能写 [pause 0.8s] 停顿）`], ['moss-tts-1.0-pro', 'moss-tts-1.0-pro']]
/** MOSS's models, with one the settings name that is not among them (a snapshot ID) kept. */
const mossModels = current => (MOSS_MODELS.some(([id]) => id === current) || !current ? MOSS_MODELS : [...MOSS_MODELS, [current, current]])
// Read in the story's language, which the voices are for.
const PREVIEW_LINE = zh`你好呀，很高兴见到你。今天想听我讲点什么呢？`
// Characters per chunk: the bridge's Qwen3 voices keep their intonation over ~100;
// cloud voices bill per request, so longer; Chrome stops a long utterance after ~15 s.
const CHUNK_MAX = { bridge: 100, browser: 150, openai: 250, fish: 250, minimax: 300, moss: 300, qwen: 300, gemini: 300 }
// 语音输入 (server/voice/listen.mjs): where a recording is written out.
const STT_FIELDS = ['sttSource', 'sttProvider', 'sttModel', 'sttUrl', 'sttLocalModel', 'sttLanguage']
const STT_MODELS = ['FunAudioLLM/SenseVoiceSmall', 'TeleAI/TeleSpeechASR', 'whisper-large-v3-turbo', 'whisper-large-v3', 'gpt-4o-mini-transcribe', 'gpt-4o-transcribe', 'whisper-1', 'voxtral-mini-latest']
/** The browser's own speech recognition, where it works (not in the phone app's WebView, not on a page on plain http). */
const canHear = () => Boolean(globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition) && document.documentElement.dataset.edition !== 'android' && globalThis.isSecureContext !== false

const browserVoiceList = () => (speech ? speech.getVoices() : [])

/** The voices once the browser has them (Chrome's list starts empty). */
async function loadBrowserVoices() {
  if (!speech || browserVoiceList().length) return browserVoiceList()
  await new Promise(resolve => {
    speech.addEventListener('voiceschanged', resolve, { once: true })
    setTimeout(resolve, 1500)
  })
  return browserVoiceList()
}

/** The voice a `browser:` reference names, else the first Chinese one. */
function browserVoice(ref) {
  const name = String(ref ?? '').startsWith(BROWSER) ? ref.slice(BROWSER.length) : ''
  const list = browserVoiceList()
  return list.find(v => v.name === name) ?? list.find(v => /^zh/i.test(v.lang)) ?? null
}

/**
 * @param deps - { api, el, toast, guard, getChat, getModels, openProviders, saveFile,
 *   pickDraw(options) (web/draw-choice.js: the 画图方式 and model for one picture) }
 */
// 常用服装 for a 衣柜: a name to call it by and the tags it is drawn with, to pick and change.
const OUTFITS = [
  [t`校服`, 'white sailor shirt, navy pleated skirt, red neckerchief, black knee socks, loafers'],
  [t`西式校服`, 'navy blazer, white dress shirt, striped necktie, grey pleated skirt, black thighhighs'],
  [t`男生制服`, 'black gakuran, stand collar, black trousers'],
  [t`运动服`, 'white gym shirt, navy track jacket, navy track pants, sneakers'],
  [t`睡衣`, 'light blue pajamas, button-up pajama shirt, long pajama pants'],
  [t`睡裙`, 'white nightgown, lace trim, bare feet'],
  [t`浴衣`, 'floral yukata, obi, geta'],
  [t`和服`, 'kimono, wide sleeves, embroidered obi, zori'],
  [t`旗袍`, 'china dress, high collar, side slit, floral embroidery'],
  [t`汉服`, 'hanfu, wide sleeves, flowing long skirt, sash'],
  [t`礼服`, 'evening gown, long dress, bare shoulders, earrings, high heels'],
  [t`婚纱`, 'white wedding dress, bridal veil, white gloves, bouquet'],
  [t`西装`, 'black suit, white dress shirt, black necktie, dress shoes'],
  [t`职业装`, 'white blouse, black pencil skirt, black jacket, pantyhose, high heels'],
  [t`白大褂`, 'white lab coat, shirt, trousers'],
  [t`护士服`, 'white nurse uniform, nurse cap'],
  [t`警服`, 'police uniform, police hat, necktie, belt'],
  [t`军装`, 'military uniform, epaulettes, belt, boots'],
  [t`女仆装`, 'black maid dress, white frilled apron, maid headdress'],
  [t`围裙`, 'casual shirt, apron, rolled up sleeves'],
  [t`便装`, 'hoodie, jeans, sneakers'],
  [t`毛衣`, 'oversized knit sweater, long skirt'],
  [t`大衣`, 'long wool coat, scarf, turtleneck sweater, boots'],
  [t`羽绒服`, 'puffer jacket, scarf, beanie, mittens'],
  [t`雨衣`, 'yellow raincoat, hood up, rubber boots'],
  [t`夏装`, 'white sundress, straw hat, sandals'],
  [t`泳装`, 'one-piece swimsuit'],
  [t`斗篷`, 'hooded cloak, travel clothes, leather boots'],
  [t`铠甲`, 'plate armor, gauntlets, cape'],
  [t`法袍`, 'wizard robe, long sleeves, ornate trim, pendant'],
]
const WARDROBE_MAX = 7 // besides the usual outfit (server/roster.mjs)

export function initMedia({ popMenu, api, el, toast, guard, getChat, getModels, openProviders, saveFile, pickDraw, pickPicture = null, openGallery = null, onPictures = () => {}, onCgs = () => {}, getCards = null, onWear = () => {} }) {
  const $ = id => document.getElementById(id)
  // The settings window (配图与朗读) as a menu of parts (web/menu.js).
  const settingsMenu = createMenu({ dialog: $('media-dialog'), form: $('media-form'), el, title: t`配图与朗读`, onPage: (_, left) => left === 'voice' && settleVoiceKeys() })
  const state = {
    settings: null,
    cardId: null,
    cardMedia: { voice: '', narratorVoice: '', style: '', styleNegative: '', promptRules: '', lora: '', loraTrigger: '', loraStrength: 0.8 },
    formCard: null, // { id, name }: the card the settings window is about, when it was opened for one (a card's ⋯)
    keySaved: false, // a voice key was saved on its own since 朗读来源 last offered 默认对白音色
    jobs: new Map(), // nodeId → { stage, chatId, controller, started, backend } of a picture in the works
    failures: new Map(), // nodeId → { stage, chatId, prompt, message } shown in place of the picture
    fresh: new Set(), // files just drawn: they come into focus once loaded
    openOld: new Set(), // pictures whose old ones (抽图历史) are shown under them
    // This install's own image backends, as /api/media/settings describes them ({ id, name, ready, need, hint, models, model }).
    ownBackends: [],
  }
  const ownBackend = id => state.ownBackends.find(own => own.id === id) ?? null

  async function loadSettings() {
    try {
      const view = await api('/api/media/settings')
      state.settings = view.media
      state.ownBackends = view.ownBackends ?? []
    } catch {
      state.settings = null
    }
    announceSettings()
    // How long a piece each voice takes; until it arrives, the voice's prefix says.
    api('/api/media/voices').then(info => { state.voiceInfo = info }, () => {})
  }

  /** The settings loaded or saved: the microphone beside the input box (app.js) follows 语音输入. */
  const announceSettings = () => document.dispatchEvent(new CustomEvent('cicatavern:media-settings'))

  /** The card's settings just saved: the visual novel mode's cast (web/vn.js) follows its 角色名册. */
  function announceCardMedia() {
    document.dispatchEvent(new CustomEvent('cicatavern:card-media', { detail: { cardId: state.cardId, media: state.cardMedia } }))
  }

  /** A 人设图 put in, taken back or removed (kept at once, before 保存): the saved cast again, with who has one now. */
  async function refChanged(cardId) {
    const media = await api(`/api/cards/${cardId}/media`).catch(() => null)
    if (!media || state.cardId !== cardId) return
    state.cardMedia = media
    announceCardMedia()
  }

  async function setCard(cardId) {
    state.cardId = cardId
    state.cardMedia = cardId ? await api(`/api/cards/${cardId}/media`).catch(() => state.cardMedia) : { voice: '', narratorVoice: '', style: '', styleNegative: '', promptRules: '', lora: '', loraTrigger: '', loraStrength: 0.8 }
  }

  const article = nodeId => document.querySelector(`.msg[data-id="${CSS.escape(nodeId)}"]`)

  /** The prose as shown (status bars and card HTML are in iframes, not in .story). */
  function shownText(node) {
    const box = article(node.id)
    // A line's emotion (from its 小白X voice tag) goes back after it as a voice tag for
    // speechChunks, just while the text is read off the page.
    // 群聊显示: what is drawn beside a line (its face's letter, the name above it, a sticker's label) is not read.
    box?.classList.add('reading-aloud')
    const marks = box ? [...box.querySelectorAll('.msg-body .story .q[data-emotion]')].map(q => {
      const mark = document.createTextNode(voiceTagFor(q))
      q.after(mark)
      return mark
    }) : []
    try {
      // Folded reasoning is not part of the story.
      // Nor is a picture standing in it (its buttons have words).
      const storyText = s => [...s.children].filter(c => !c.matches('details.fold, .reply-images')).map(c => c.innerText.trim()).filter(Boolean).join('\n\n')
      const stories = box ? [...box.querySelectorAll('.msg-body .story')].map(storyText).filter(Boolean) : []
      return stories.length ? stories.join('\n\n') : node.text ?? ''
    } finally {
      for (const mark of marks) mark.remove()
      box?.classList.remove('reading-aloud')
    }
  }

  const voiceTagFor = q => (q.dataset.emotion ? `[voice:${q.dataset.emotion.replace(/[\]:]/g, ' ')}:]` : '')

  // ─── Reply tools ──────────────────────────────────────────────────────

  const jobLabel = job => (job?.stage === 'prompt' ? t`写提示词…` : job ? t`配图中…` : '')
  const actIcon = name => el('span', { class: 'act-icon', html: ACTION_ICONS[name] })
  const DRAW_HINT = t`辅助模型在后台描述这一幕，写好了弹出来让你确认，再交给生图模型`

  /** 配图 (its other ways behind the small arrow) and 朗读, for a message's bar. */
  function toolsFor(node) {
    const reading = player.nodeId === node.id
    const busy = jobLabel(state.jobs.get(node.id))
    return [
      el('span', { class: 'act-split' }, [
        el('button', { type: 'button', class: 'act', disabled: Boolean(busy), title: busy || t`配图：${DRAW_HINT}`, 'aria-label': t`配图`, onclick: () => writePrompt(node) }, [actIcon('picture'), busy ? el('span', { class: 'act-text', text: busy }) : null]),
        busy ? null : el('button', { type: 'button', class: 'act act-caret', title: t`配图的其他办法`, 'aria-label': t`配图的其他办法`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: event => popMenu(event.currentTarget, menuFor(node).filter(entry => entry.id !== 'read'), { left: true }) }, [actIcon('down')]),
      ]),
      el('button', { type: 'button', class: `act${reading ? ' on' : ''}`, title: reading ? t`停止朗读` : t`朗读：对白用角色音色，旁白用旁白音色。只想听某一句：直接点那句对白`, 'aria-label': reading ? t`停止朗读` : t`朗读`, onclick: () => (reading ? player.stop() : readNode(node)) }, [actIcon(reading ? 'stop' : 'voice')]),
    ]
  }

  /** The same as menu entries (app.js popMenu), each with its id: draw, library, pick, read. Those of a picture wait for the one in the works. */
  function menuFor(node) {
    const job = state.jobs.get(node.id)
    const reading = player.nodeId === node.id
    const wait = run => () => (state.jobs.has(node.id) ? toast(jobLabel(state.jobs.get(node.id))) : run())
    return [
      { id: 'draw', icon: 'picture', label: job ? jobLabel(job) : t`配图`, sub: t`先写提示词，给你看过再画`, hint: DRAW_HINT, onClick: wait(() => writePrompt(node)) },
      { id: 'library', icon: 'library', label: t`提示词库`, sub: t`用以前画过或存下的提示词`, hint: t`用以前画过或存下的提示词给这段配图，可以先改再画`, onClick: wait(() => openLibrary({ node, chatId: getChat()?.id })) },
      { id: 'pick', icon: 'upload', label: t`选图`, sub: t`从图库选一张，或上传本地图片`, hint: t`从图库（画过的配图、背景、立绘、卡的 CG）选一张，或上传本地图片，当这段的配图`, onClick: wait(() => choosePicture(node)) },
      hasWardrobe() ? { id: 'wear', icon: 'wear', label: t`换衣服…`, sub: t`谁现在穿哪一套，从这里起生效`, onClick: () => openWear() } : null,
      { id: 'read', icon: reading ? 'stop' : 'voice', label: reading ? t`停止朗读` : t`朗读`, onClick: () => (reading ? player.stop() : readNode(node)) },
    ].filter(Boolean)
  }

  // ─── Pictures ─────────────────────────────────────────────────────────
  // Both steps run in the background: the prompt is written while you keep
  // reading or typing, a dialog asks once it is ready, the picture is drawn
  // under the reply. Jobs remember their chat, so switching chats is fine.

  // A picture's place by its shape: a wide one takes the column, a square one less, a tall one the width it always had.
  const shapes = new Map() // file → shape, for pictures recorded without their size, as they were when loaded
  const shapeClass = (width, height) => (width / height >= 1.2 ? ' wide' : width / height > 0.85 ? ' square' : '')
  const pendingShape = () => ({ landscape: ' wide', square: ' square' })[state.settings?.imageShape ?? 'square'] ?? ''

  // 图片大小: the width in % of the column, kept on this device. A picture's own (the slider on it) comes before the one
  // for all (the slider in its ⋯); without either its shape decides. A picture drawn over another keeps that one's.
  const SIZE_KEY = 'cicatavern.pictureSize'
  const SIZE_RANGE = [25, 100]
  const OWN_SIZES = 500
  const sizes = { all: 0, own: {} }
  try {
    const kept = JSON.parse(localStorage.getItem(SIZE_KEY)) ?? {}
    Object.assign(sizes, { all: Number(kept.all) || 0, own: kept.own && typeof kept.own === 'object' ? kept.own : {} })
  } catch {
    // Private mode, or nothing kept.
  }
  function keepSizes() {
    const own = Object.entries(sizes.own)
    if (own.length > OWN_SIZES) sizes.own = Object.fromEntries(own.slice(-OWN_SIZES))
    try {
      localStorage.setItem(SIZE_KEY, JSON.stringify(sizes))
    } catch {
      // Gone with the page.
    }
  }
  const filesOf = image => [image?.file, ...(image?.history ?? []).map(old => old.file)].filter(Boolean)
  const ownSize = image => filesOf(image).map(file => sizes.own[file]).find(Boolean) ?? 0
  function sized(figure, image) {
    const size = ownSize(image) || sizes.all
    figure.classList.toggle('sized', size > 0)
    if (size) figure.style.setProperty('--pic-size', size)
    else figure.style.removeProperty('--pic-size')
    return figure
  }
  /** Every picture of the chat on the page, as the sizes are now. */
  function resizeAll(chat) {
    for (const node of chat.path) {
      const images = new Map((node.media?.images ?? []).map(image => [image.file, image]))
      for (const figure of document.querySelectorAll(`[data-node-pictures="${CSS.escape(node.id)}"]`)) sized(figure, images.get(figure.dataset.file))
    }
  }

  const ownSet = (image, size) => {
    for (const file of filesOf(image)) delete sizes.own[file]
    if (size) sizes.own[image.file] = size
  }
  const sizeNow = figure => Math.min(SIZE_RANGE[1], Math.max(SIZE_RANGE[0], Math.round((figure.offsetWidth / (figure.parentElement?.clientWidth || 1)) * 100)))

  const sizeRange = label => el('input', { type: 'range', min: SIZE_RANGE[0], max: SIZE_RANGE[1], step: 1, 'aria-label': label })

  /**
   * A picture's own slider, at its top left corner, the one that stays where it is as the picture grows and shrinks: the
   * picture follows as it is dragged. Not on a phone, where they all take the column (style.css).
   */
  function sizeBar(image) {
    const value = el('span', { class: 'pic-size-value' })
    const range = sizeRange(t`这张图的大小`)
    const reset = el('button', { type: 'button', class: 'pic-size-reset', title: t`跟着所有图的大小`, 'aria-label': t`跟着所有图的大小` }, [actIcon('back')])
    const bar = el('div', { class: 'pic-size', title: t`只改这张图的大小；所有图的大小在「⋯」里` }, [range, value, reset])
    // As wide as the picture is now: not known till it is on the page.
    bar.read = () => {
      const figure = bar.closest('.reply-image')
      if (!figure?.offsetWidth || bar.classList.contains('held')) return
      range.value = ownSize(image) || sizes.all || sizeNow(figure)
      value.textContent = `${range.value}%`
      reset.hidden = !ownSize(image)
    }
    bar.addEventListener('focusin', bar.read)
    range.addEventListener('input', () => {
      ownSet(image, Number(range.value))
      sized(bar.closest('.reply-image'), image)
      value.textContent = `${range.value}%`
      reset.hidden = false
    })
    range.addEventListener('change', keepSizes)
    range.addEventListener('pointerdown', () => bar.classList.add('held'))
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture', 'change', 'blur']) range.addEventListener(type, () => bar.classList.remove('held'))
    reset.addEventListener('click', () => {
      ownSet(image, 0)
      keepSizes()
      sized(bar.closest('.reply-image'), image)
      bar.read()
    })
    return bar
  }

  /** The slider in ⋯, for every picture without a size of its own. → menu entries, none on a phone. */
  function sizeEntries(chat, image) {
    const figure = document.querySelector(`.reply-image[data-file="${CSS.escape(image.file)}"]`)
    if (!figure || matchMedia(zoomedQuery('(max-width: 560px)')).matches) return []
    const value = el('span', { class: 'pic-size-value' })
    const range = sizeRange(t`所有图的大小`)
    const reset = el('button', { type: 'button', class: 'pic-size-default', text: t`恢复默认`, title: t`按图的横竖来` })
    const show = () => {
      range.value = sizes.all || sizeNow(figure)
      value.textContent = sizes.all ? `${sizes.all}%` : t`按横竖`
      reset.disabled = !sizes.all
    }
    // The pictures above change too: this one stays where it is.
    const resized = () => {
      const top = figure.getBoundingClientRect().top
      resizeAll(chat)
      const moved = figure.getBoundingClientRect().top - top
      const page = figure.closest('#transcript')
      if (moved && page) page.scrollTop += moved
    }
    range.addEventListener('input', () => {
      sizes.all = Number(range.value)
      resized()
      value.textContent = `${sizes.all}%`
      reset.disabled = false
    })
    range.addEventListener('change', keepSizes)
    reset.addEventListener('click', () => {
      sizes.all = 0
      keepSizes()
      resized()
      show()
    })
    show()
    return [
      { node: el('div', { class: 'pic-sizes' }, [
        el('div', { class: 'pic-sizes-head' }, [el('span', { text: t`所有图的大小` }), value, reset]),
        range,
        el('small', { text: t`单独调过的图不变；只记在这台设备上` }),
      ]) },
      '-',
    ]
  }

  function gallery(chat, node) {
    const images = node.media?.images ?? []
    const job = state.jobs.get(node.id)
    const failure = state.failures.get(node.id)
    const failed = failure?.chatId === chat.id ? failure : null
    if (!images.length && !job && !failed) return el('div', { class: 'reply-images', 'data-gallery': node.id, hidden: true })
    // 重画 in the works: its frame stands where the picture is.
    const inPlace = job?.replace && images.some(image => image.file === job.replace)
    return el('div', { class: 'reply-images', 'data-gallery': node.id }, [
      ...images.map(image => {
        if (inPlace && image.file === job.replace) return sized(pendingFigure(job, image.anchor), image)
        const fresh = state.fresh.delete(image.file)
        const img = el('img', { src: `/api/media/${chat.id}/${image.file}`, alt: image.prompt, loading: fresh ? 'eager' : 'lazy', width: image.width, height: image.height, class: fresh ? 'fresh' : null, style: fresh ? `--ratio: ${ratioOf()}` : null, onclick: () => viewImage(chat, node, image) })
        // A new picture develops out of the blurred frame it replaced.
        if (fresh) {
          // Timers, not animation frames: those pause while the window is in the background.
          img.addEventListener('load', () => {
            setTimeout(() => img.classList.add('loaded'), 30)
            setTimeout(() => img.classList.remove('fresh', 'loaded'), 1400)
          }, { once: true })
        }
        const old = image.history?.length ?? 0
        const open = old > 0 && state.openOld.has(image.file)
        const figure = el('figure', { 'data-anchor': image.anchor, 'data-file': image.file, 'data-node-pictures': node.id, class: `reply-image${image.width > 0 && image.height > 0 ? shapeClass(image.width, image.height) : shapes.get(image.file) ?? ''}` }, [
          el('div', { class: 'reply-art', onpointerenter: event => event.currentTarget.querySelector('.pic-size')?.read() }, [
            img,
            sizeBar(image),
            // Its buttons lie on it: 重画, and the rest behind ⋯.
            el('div', { class: 'reply-acts' }, [
              image.prompt ? el('button', { type: 'button', class: 'reply-act', title: t`同一段提示词再画一张换掉这张，可以先选画图方式和模型；这张留在旧图里`, disabled: Boolean(job), onclick: () => redraw(node, image, chat.id) }, [actIcon('redo'), el('span', { text: t`重画` })]) : null,
              el('button', { type: 'button', class: 'reply-act', title: t`更多`, 'aria-label': t`这张图：更多`, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: event => popMenu(event.currentTarget, pictureMenu(chat, node, image), { sheet: true }) }, [actIcon('more')]),
            ]),
          ]),
          open ? oldPictures(chat, node, image) : null,
        ])
        if (!(image.width > 0) && !shapes.has(image.file)) {
          img.addEventListener('load', () => {
            shapes.set(image.file, shapeClass(img.naturalWidth, img.naturalHeight))
            figure.className = `reply-image${shapes.get(image.file)}`
            sized(figure, image)
          }, { once: true })
        }
        return sized(figure, image)
      }),
      job && !inPlace ? sized(pendingFigure(job, job.anchor)) : failed ? failedFigure(node, failed) : null,
    ].filter(Boolean))
  }

  // ─── 衣柜: who wears what in this chat (server/wear.mjs) ─────────────────

  /** Whether the open chat's card has somebody with more than the usual outfit. */
  const hasWardrobe = () => Boolean(getCards?.().find(card => card.id === getChat()?.cardId)?.wardrobe)

  /** 换衣服: a choice per person, from the newest message on; an outfit of this chat's alone can go into the card's 衣柜. */
  const openWear = guard(async () => {
    const chat = getChat()
    if (!chat) return
    let { people } = await api(`/api/chats/${chat.id}/wear`)
    const usualOr = outfit => (outfit.id === 'usual' ? t`平时` : outfit.name)
    const picks = new Map()
    const rows = el('div', { class: 'wear-rows' })
    const drawRows = () => rows.replaceChildren(...people.map(person => {
      const key = outfit => outfit.id || `:${outfit.name}`
      const select = el('select', { 'aria-label': t`${person.name} 穿` }, person.outfits.map(outfit => el('option', { value: key(outfit), text: outfit.when ? t`${usualOr(outfit)}（${outfit.when}）` : usualOr(outfit), selected: key(outfit) === key(person.now) })))
      const now = person.outfits.find(outfit => key(outfit) === key(person.now))
      const note = el('div', { class: 'wear-note hint' })
      const say = () => {
        const outfit = person.outfits.find(item => key(item) === select.value)
        note.replaceChildren(...[
          el('span', { text: outfit.tags || (outfit.temp ? t`剧情里提到的，第一次画图时写出样子` : t`还没写衣着`) }),
          outfit.temp && outfit.tags ? el('button', { type: 'button', class: 'btn small ghost', text: t`收进衣柜`, onclick: guard(async () => {
            people = (await api(`/api/chats/${chat.id}/wear/keep`, { method: 'POST', body: { id: person.id, name: outfit.name } })).people
            drawRows()
            toast(t`「${outfit.name}」收进了 ${person.name} 的衣柜`)
          }) }) : null,
        ].filter(Boolean))
      }
      select.addEventListener('change', () => {
        const outfit = person.outfits.find(item => key(item) === select.value)
        if (key(outfit) === key(now)) picks.delete(person.id)
        else picks.set(person.id, outfit.id ? { id: outfit.id } : { name: outfit.name })
        say()
      })
      say()
      return el('div', { class: 'wear-row' }, [el('b', { text: person.name }), select, note])
    }))
    drawRows()
    const dialog = el('dialog', { class: 'dialog wear', 'aria-label': t`换衣服` }, [
      el('form', { method: 'dialog' }, [
        el('h3', { text: t`换衣服` }),
        rows,
        el('p', { class: 'hint', text: t`从最新这一条起生效：之后的配图和剧情都按这一套。剧情里写到换衣服时会自己改。衣柜在「配图与朗读 → 角色名册」里加。` }),
        el('div', { class: 'row end' }, [
          el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: () => shut() }),
          el('button', { type: 'button', class: 'btn primary', text: t`换上`, onclick: guard(async () => {
            if (!picks.size) return shut()
            await api(`/api/chats/${chat.id}/wear`, { method: 'PUT', body: { wear: Object.fromEntries(picks) } })
            shut()
            onWear(chat.id)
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
  })

  const canKeepCg = chat => Boolean(chat?.cardId) && chat.cardId !== 'direct'

  /** 存为 CG: the picture copied into the card's CG (server/card-cgs.mjs), into a group it has or a new one. */
  const keepCg = guard(async (chat, node, image) => {
    const { groups } = await api(`/api/cards/${chat.cardId}/cgs`)
    const pick = el('select', {}, [el('option', { value: '', text: t`新建一组…` }), ...groups.map(group => el('option', { value: group.id, text: t`${group.name}（${group.pictures?.length ?? 0} 张）` }))])
    const name = el('input', { maxlength: '40', value: String(image.anchor ?? '').replace(/[\s「」“”"'，。！？…—【】|｜]/g, '').slice(0, 12), placeholder: t`谁、哪一幕，比如：林青禾-雨夜告白` })
    const note = el('input', { maxlength: '80', placeholder: t`可以不写，比如：两人第一次说开的那晚` })
    const fresh = el('div', { class: 'stack' }, [
      el('label', {}, [t`组名`, name]),
      el('label', {}, [t`什么时候放`, note, el('span', { class: 'hint', text: t`模型只看得到组名和说明：写到这一幕时会标上这一组，画面换成它。` })]),
    ])
    pick.addEventListener('change', () => (fresh.hidden = Boolean(pick.value)))
    const dialog = el('dialog', { class: 'dialog cg-keep', 'aria-label': t`存为 CG` }, [
      el('form', { method: 'dialog' }, [
        el('h3', { text: t`存为 CG` }),
        el('img', { src: `/api/media/${chat.id}/${image.file}`, alt: '' }),
        el('label', {}, [t`放进哪一组`, pick]),
        fresh,
        el('div', { class: 'row end' }, [
          el('button', { type: 'button', class: 'btn', text: t`取消`, onclick: () => shut() }),
          el('button', { type: 'button', class: 'btn primary', text: t`存下来`, onclick: guard(async () => {
            if (!pick.value && !name.value.trim()) {
              name.focus()
              throw new Error(t`CG 组要有名字`)
            }
            const view = await api(`/api/chats/${chat.id}/nodes/${node.id}/image/cg`, { method: 'POST', body: { file: image.file, ...(pick.value ? { groupId: pick.value } : { name: name.value, note: note.value }) } })
            shut()
            onCgs(chat.cardId, view.groups, view.artStyles)
            toast(t`已存进 CG「${view.group.name}」，视觉小说的素材库里能改`)
          }) }),
        ]),
      ]),
    ])
    // Taken out on the click: the close event does not come while the page is hidden.
    const shut = () => {
      dialog.close()
      dialog.remove()
    }
    dialog.addEventListener('close', () => dialog.remove())
    document.body.append(dialog)
    dialog.showModal()
    if (!groups.length) name.focus()
  })

  /**
   * 配图放在画的那一句下面: a reply's pictures with an anchor taken from under it (gallery) to under the paragraph they are of.
   * One whose words are not found (copied wrong, changed by a regex, the reply edited or a card's page) stays at the end.
   * What reads the story off the page leaves .reply-images out (shownText here and in app.js, history.js).
   */
  function placePictures(box, node) {
    for (const old of box.querySelectorAll('.reply-images.inline')) old.remove()
    const end = box.querySelector(`[data-gallery="${CSS.escape(node.id)}"]`)
    if (!end || (state.settings?.picturePlace ?? 'inline') !== 'inline') return
    const figures = [...end.querySelectorAll('figure[data-anchor]')]
    if (!figures.length) return
    const paragraphs = [...box.querySelectorAll('.msg-body > .story > p')]
    const texts = paragraphs.map(p => p.textContent)
    const after = new Map() // paragraph → its box of pictures
    for (const figure of figures) {
      const p = paragraphs[findAnchor(texts, figure.dataset.anchor)]
      if (!p) continue
      if (!after.has(p)) {
        after.set(p, el('div', { class: 'reply-images inline' }))
        p.after(after.get(p))
      }
      after.get(p).append(figure)
    }
    if (!end.children.length) end.hidden = true
  }

  /** ⋯ on a picture. */
  function pictureMenu(chat, node, image) {
    const old = image.history?.length ?? 0
    const wait = run => () => (state.jobs.has(node.id) ? toast(jobLabel(state.jobs.get(node.id))) : run())
    return [
      ...sizeEntries(chat, image),
      { icon: 'edit', label: t`改提示词`, sub: image.prompt ? t`改完再画，换掉这张` : t`这张没有提示词：写一段再画，换掉这张`, onClick: wait(() => editPrompt(chat.id, node, image)) },
      { icon: 'swap', label: t`换一张`, sub: t`从图库选或上传，这张留在旧图里`, hint: t`从图库选一张或上传本地图片换掉这张；这张留在旧图里`, onClick: wait(() => choosePicture(node, image.file)) },
      canKeepCg(chat) ? { icon: 'star', label: t`存为 CG…`, sub: t`视觉小说里剧情再写到这一幕时全屏放`, onClick: () => keepCg(chat, node, image) } : null,
      old ? { icon: 'old', label: t`旧图 ${old}`, sub: t`重画之前的几张，点一张换回来`, onClick: () => toggleOld(node, image) } : null,
      '-',
      { icon: 'remove', label: t`删除这张图`, danger: true, onClick: () => removeImage(node, image) },
    ].filter(Boolean)
  }

  // ─── 抽图历史: the pictures one was drawn over (server/draw-history.mjs) ──

  function toggleOld(node, image) {
    if (!state.openOld.delete(image.file)) state.openOld.add(image.file)
    refreshNode(node.id)
  }

  /** The old ones under a picture: one taken back takes its place (that one becomes an old one), × deletes one. */
  function oldPictures(chat, node, image) {
    return historyStrip(el, image.history.map(old => ({ ...old, src: `/api/media/${chat.id}/${old.file}` })), {
      onPick: guard(async old => {
        const view = await api(`/api/chats/${chat.id}/nodes/${node.id}/image/use`, { method: 'POST', body: { file: image.file, old: old.file } })
        state.openOld.add(old.file)
        adopt(view, node.id)
        refreshNode(node.id)
      }),
      onRemove: guard(async old => {
        adopt(await api(`/api/chats/${chat.id}/nodes/${node.id}/image?file=${encodeURIComponent(image.file)}&old=${encodeURIComponent(old.file)}`, { method: 'DELETE' }), node.id)
        refreshNode(node.id)
      }),
    })
  }

  const SHAPE_RATIO = { square: '1 / 1', portrait: '832 / 1216', landscape: '1216 / 832' }
  const ratioOf = () => SHAPE_RATIO[state.settings?.imageShape] ?? SHAPE_RATIO.square

  function backendName() {
    const media = state.settings
    if (!media) return ''
    const own = ownBackend(media.imageBackend)
    if (own) return `${own.name} · ${own.models.find(m => m.id === own.model)?.label ?? own.model}`
    if (media.imageBackend === 'novelai') return `NovelAI ${media.naiModel.replace(/^nai-diffusion-(\d)-(\d)-/, 'V$1.$2 ').replace(/^nai-diffusion-(\d)-/, 'V$1 ')}`
    if (media.imageBackend === 'comfy') return 'ComfyUI'
    if (media.imageBackend === 'sdwebui') return 'SD WebUI'
    if (media.imageBackend === 'gemini') return media.geminiImageModel
    return media.imageModel
  }

  const elapsed = started => t`${Math.max(0, Math.round((Date.now() - started) / 1000))} 秒`

  /** A blurred frame the size of the picture to come, with what is happening and for how long. */
  function pendingFigure(job, anchor = '') {
    const drawing = job.stage === 'draw'
    return el('figure', { 'data-anchor': anchor || null, class: `reply-image pending${pendingShape()}${drawing ? ' drawing' : ''}`, style: `--ratio: ${ratioOf()}`, 'aria-busy': 'true' }, [
      el('div', { class: 'pending-art' }, [
        el('div', { class: 'pending-mist' }),
        el('div', { class: 'pending-label', role: 'status' }, [
          el('span', { class: 'pending-dot' }),
          el('strong', { text: drawing ? t`正在画` : t`正在构思画面` }),
          el('span', { class: 'pending-meta' }, [
            job.part ? `${job.part} · ` : '',
            drawing ? (job.backend ? `${job.backend} · ` : '') : t`写提示词 · `,
            el('span', { class: 'pending-time', 'data-started': String(job.started), text: elapsed(job.started) }),
          ]),
        ]),
      ]),
      el('figcaption', {}, [el('button', { type: 'button', text: t`取消`, onclick: () => job.controller.abort() })]),
    ])
  }

  /** Why the picture did not come, where it would have been, with the ways forward. */
  function failedFigure(node, failure) {
    const dismiss = () => {
      state.failures.delete(node.id)
      refreshNode(node.id)
    }
    const drawing = failure.stage === 'draw'
    return el('figure', { class: 'reply-image failed', role: 'alert' }, [
      el('div', { class: 'failed-art' }, [
        el('strong', { text: drawing ? t`没画出来` : t`画面提示词没写出来` }),
        el('p', { text: failure.message }),
        el('div', { class: 'failed-actions' }, [
          el('button', { type: 'button', class: 'btn small', text: t`重试`, onclick: () => retry(node, failure) }),
          drawing ? el('button', { type: 'button', class: 'btn small ghost', text: t`改提示词`, onclick: () => openImageDialog(node, failure.prompt, { chatId: failure.chatId, shots: failure.shots?.length > 1 ? failure.shots : null, note: t`没画出来：${failure.message}`, error: true, replace: failure.replace, anchor: failure.anchor }) }) : null,
          el('button', { type: 'button', class: 'btn small ghost', text: t`关掉`, onclick: dismiss }),
        ]),
      ]),
    ])
  }

  const retry = (node, failure) => (failure.shots ? drawShots(node, failure.shots, failure.chatId) : failure.stage === 'draw' ? draw(node, failure.prompt, failure.chatId, null, failure.replace, failure.anchor) : writePrompt(node, failure.again ?? {}))

  /**
   * The chat's pictures in the works and the ones that did not come, for where the replies are out of sight
   * (the visual novel's corner): what each is at, since when, and the ways forward.
   */
  function pictureWork(chatId) {
    const nodeOf = nodeId => getChat()?.path.find(n => n.id === nodeId)
    const jobs = [...state.jobs].filter(([, job]) => job.chatId === chatId)
      .map(([nodeId, job]) => ({ nodeId, drawing: job.stage === 'draw', started: job.started, backend: job.backend, cancel: () => job.controller.abort() }))
    const failures = [...state.failures].filter(([nodeId, failure]) => failure.chatId === chatId && nodeOf(nodeId))
      .map(([nodeId, failure]) => ({
        nodeId,
        drawing: failure.stage === 'draw',
        message: failure.message,
        retry: () => retry(nodeOf(nodeId), failure),
        dismiss: () => {
          state.failures.delete(nodeId)
          refreshNode(nodeId)
        },
      }))
    return { jobs, failures }
  }

  // One clock for every frame in the works.
  setInterval(() => {
    if (!state.jobs.size) return
    for (const span of document.querySelectorAll('.pending-time[data-started]')) span.textContent = elapsed(Number(span.dataset.started))
  }, 1000)

  function refreshNode(nodeId) {
    onPictures()
    const chat = getChat()
    const node = chat?.path.find(n => n.id === nodeId)
    const box = article(nodeId)
    if (!node || !box) return
    box.querySelector(`[data-gallery="${CSS.escape(nodeId)}"]`)?.replaceWith(gallery(chat, node))
    placePictures(box, node)
    box.querySelector('.msg-tools [data-media]')?.replaceWith(mediaTools(node))
  }

  function mediaTools(node) {
    return el('span', { class: 'media-tools', 'data-media': '' }, toolsFor(node))
  }

  /** Copy a node's pictures from a fresh chat view into the one on screen. */
  function adopt(view, nodeId) {
    const chat = getChat()
    if (!chat || chat.id !== view.id) return
    const fresh = view.path.find(n => n.id === nodeId)
    const local = chat.path.find(n => n.id === nodeId)
    if (local) local.media = fresh?.media
  }

  async function postJson(url, body, signal) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
      body: JSON.stringify(body),
      signal,
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || t`请求失败（${res.status}）`)
    return data
  }

  /**
   * Run one background step for a reply; the frame and button follow it. A
   * failure stays where the picture would have been, with its reason
   * (`prompt` is what a retry draws; `replace`, the picture it draws over).
   */
  async function runJob(node, chatId, stage, work, { prompt = '', reveal = false, backend = '', replace = '', anchor = '', again = null, part = '' } = {}) {
    if (state.jobs.has(node.id)) return null
    const job = { stage, chatId, controller: new AbortController(), started: Date.now(), backend: backend || backendName(), replace, anchor, part }
    state.jobs.set(node.id, job)
    state.failures.delete(node.id)
    refreshNode(node.id)
    // Bring the frame into view when it was asked for, without yanking the page otherwise.
    if (reveal) article(node.id)?.querySelector('.reply-image.pending')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    try {
      return await work(job.controller.signal)
    } catch (error) {
      if (error.name !== 'AbortError') state.failures.set(node.id, { stage, chatId, prompt, replace, anchor, again, message: error.message })
      return null
    } finally {
      state.jobs.delete(node.id)
      refreshNode(node.id)
    }
  }

  /**
   * 配图: the helper writes the prompt in the background; when it is done the
   * dialog opens (after any dialog already open closes). `auto` draws at once.
   * `moment`: the lines to picture, in place of the whole reply.
   */
  async function writePrompt(node, { auto = false, moment = '', at = '' } = {}) {
    const chat = getChat()
    if (!chat) return
    const chatId = chat.id
    const body = moment ? { reply: moment, moment: true } : { reply: shownText(node) }
    const data = await runJob(node, chatId, 'prompt', signal => postJson(`/api/chats/${chatId}/nodes/${node.id}/image-prompt`, body, signal), { reveal: !auto, again: moment ? { auto, moment, at } : null })
    if (!data) return
    // `at`: the line 画 CG was asked at. Else what the one who wrote the prompt copied.
    const anchor = at || data.anchor || ''
    if (auto) return data.shots ? drawShots(node, data.shots, chatId) : draw(node, data.prompt, chatId, null, '', anchor)
    const how = data.inContext ? t`${data.model} 接着对话写的${data.cache !== null ? t`（缓存命中 ${data.cache}%）` : ''}` : t`${data.model} 写的`
    whenNoDialog(() => openImageDialog(node, data.prompt, { chatId, anchor, shots: data.shots ?? null, note: t`${data.note ? `${data.note}` : ''}${how}，可以改，也可以「重写」。` }))
  }

  /**
   * @param picked - { body, label } from pickDraw: the 画图方式 and model for this one; none = the settings'.
   * @param replace - the picture this one is drawn over (重画): it takes that one's place, which becomes an old one.
   */
  async function draw(node, prompt, chatId = getChat()?.id, picked = null, replace = '', anchor = '', part = '') {
    if (!chatId) return null
    // The picture joins the reply before the frame is taken down, so it takes the frame's place.
    const work = async signal => {
      const data = await postJson(`/api/chats/${chatId}/nodes/${node.id}/image`, { prompt, ...(replace ? { replace } : {}), ...(anchor ? { anchor } : {}), ...(picked?.body ?? {}) }, signal)
      if (data.image?.file) state.fresh.add(data.image.file)
      // The one drawn over is right there to take back.
      if (replace && data.image?.file) state.openOld.add(data.image.file)
      adopt(data.chat, node.id)
      return data
    }
    const data = await runJob(node, chatId, 'draw', work, { prompt, reveal: !part || part.startsWith('1/'), backend: picked?.label, replace, anchor, part })
    if (data?.image?.note) toast(data.image.note, 12000)
    return data
  }

  /**
   * 一次画几张: one after another, each under its own line. One that fails is left out and told of at the end, to try
   * again; 取消 stops them all.
   * @param shots - [{ prompt, anchor }]
   */
  async function drawShots(node, shots, chatId = getChat()?.id, picked = null) {
    const failed = []
    let why = null
    for (const [i, shot] of shots.entries()) {
      const data = await draw(node, shot.prompt, chatId, picked, '', shot.anchor, shots.length > 1 ? `${i + 1}/${shots.length}` : '')
      if (data) continue
      why = state.failures.get(node.id)
      if (!why) break
      failed.push(shot)
    }
    if (!failed.length || state.jobs.has(node.id)) return
    const last = state.failures.get(node.id) ?? why
    state.failures.set(node.id, { stage: 'draw', chatId, prompt: failed[0].prompt, anchor: failed[0].anchor, replace: '', shots: failed, message: failed.length > 1 ? t`${failed.length} 张没画成：${last.message}` : last.message })
    refreshNode(node.id)
  }

  /**
   * 选图 / 换一张: a picture from 图库 or the player's own file as the reply's picture, added or (`replace`) in that
   * picture's place, which becomes an old one as when it is drawn again.
   */
  const choosePicture = guard(async (node, replace = '') => {
    const chat = getChat()
    if (!chat || !pickPicture) return
    const chosen = await pickPicture({ cardId: chat.cardId })
    if (!chosen) return
    const data = await api(`/api/chats/${chat.id}/nodes/${node.id}/image/put`, { method: 'POST', body: { ...chosen, ...(replace ? { replace } : {}) } })
    if (data.image?.file) state.fresh.add(data.image.file)
    if (replace && data.image?.file) state.openOld.add(data.image.file)
    adopt(data.chat, node.id)
    refreshNode(node.id)
  })

  /** 重画: the same prompt again, with the 画图方式 and model picked for it, in this picture's place. */
  const redraw = guard(async (node, image, chatId) => {
    const kept = state.settings?.drawHistory ?? 5
    const picked = await pickDraw({ title: t`重画这张图`, note: kept ? t`同一段提示词再画一张，换掉这张；这张留在旧图里，随时换回来。` : t`同一段提示词再画一张，换掉这张（设置里旧图留 0 张，这张不留）。` })
    if (picked) await draw(node, image.prompt, chatId, picked, image.file)
  })

  /** 改提示词: this picture's prompt in the 配图 window; what is drawn from it takes this one's place. */
  const editPrompt = (chatId, node, image) => openImageDialog(node, image.prompt, { chatId, note: t`这张图的提示词，改完点「画」：新画的换掉这张，这张留在旧图里。`, replace: image.file })

  /** 画 CG (the visual novel): the moment drawn at once, its picture joining the reply. False while that reply has one in the works. */
  function drawMoment(node, moment, at = '') {
    if (state.jobs.has(node.id)) return false
    writePrompt(node, { auto: true, moment, at })
    return true
  }

  /** Show `open` once no other dialog is up, so a finished prompt never covers one. */
  function whenNoDialog(open) {
    // Polled rather than waiting for `close`: that event is not always delivered (hidden windows).
    if (!document.querySelector('dialog[open]')) return open()
    setTimeout(() => whenNoDialog(open), 400)
  }

  const removeImage = guard(async (node, image) => {
    const old = image.history?.length ?? 0
    if (!confirm(old ? t`删除这张图？它的 ${old} 张旧图也一起删除。` : t`删除这张图？`)) return
    const chat = getChat()
    adopt(await api(`/api/chats/${chat.id}/nodes/${node.id}/image?file=${encodeURIComponent(image.file)}`, { method: 'DELETE' }), node.id)
    refreshNode(node.id)
  })

  function viewImage(chat, node, image) {
    viewPicture(`/api/media/${chat.id}/${image.file}`, image.prompt, `${image.backend ?? ''} · ${new Date(image.at).toLocaleString()}`)
  }

  /**
   * @param src - a picture, or a card's video CG (动态 CG: .mp4, .webm), which plays here muted and looping, with its controls.
   * @param options.cutout - a cut-out picture (立绘, 表情): shown on a checkerboard.
   */
  function viewPicture(src, caption, meta, { cutout = false } = {}) {
    const dialog = $('image-view')
    dialog.classList.toggle('cutout', cutout)
    const picture = dialog.querySelector('img')
    const isVideo = /\.(mp4|webm)(?:[?#]|$)/i.test(src)
    let video = dialog.querySelector('video')
    if (isVideo && !video) {
      video = el('video', { muted: true, loop: true, playsinline: true, controls: true })
      picture.after(video)
      // Stopped and let go when the window closes, so it does not go on downloading or playing behind.
      dialog.addEventListener('close', () => {
        video.pause()
        video.removeAttribute('src')
        video.load()
      })
    }
    picture.hidden = isVideo
    if (video) video.hidden = !isVideo
    if (isVideo) {
      video.src = src
      video.muted = true
      video.play?.()?.catch?.(() => {})
    } else picture.src = src
    dialog.querySelector('.image-view-prompt').textContent = caption
    dialog.querySelector('.image-view-meta').textContent = meta
    dialog.showModal()
  }

  /**
   * The prompt is ready: draw it as is, edit it, or have it rewritten (in the background again).
   * @param options.replace - the picture it is drawn over (改提示词 under a picture).
   */
  function openImageDialog(node, prompt, { chatId, note, error = false, replace = '', anchor = '', shots = null }) {
    const dialog = $('image-dialog')
    const box = $('image-prompt')
    const drawButton = $('image-draw')
    $('image-status').textContent = note
    $('image-status').classList.toggle('error', error)
    box.value = prompt
    box.scrollTop = 0
    const pickButton = $('image-pick')
    // 一次画几张: a block for each, with its own box to leave it out; the library is for one at a time.
    const blocks = (shots ?? []).map((shot, i) => {
      const text = el('textarea', { rows: 5, spellcheck: false, 'aria-label': t`第 ${i + 1} 张的提示词` })
      text.value = shot.prompt
      const on = el('input', { type: 'checkbox', checked: true })
      const where = shot.anchor ? el('span', { class: 'shot-line', text: shot.anchor, title: shot.anchor }) : null
      return { on, text, anchor: shot.anchor, view: el('details', { class: 'image-shot', open: i === 0 }, [el('summary', {}, [el('label', { class: 'check' }, [on, el('b', { text: t`第 ${i + 1} 张` })]), where].filter(Boolean)), text]) }
    })
    const wanted = () => (blocks.length ? blocks.filter(block => block.on.checked).map(block => ({ prompt: block.text.value.trim(), anchor: block.anchor })).filter(shot => shot.prompt) : [box.value.trim()].filter(Boolean).map(text => ({ prompt: text, anchor })))
    const ready = () => { drawButton.disabled = pickButton.disabled = !wanted().length }
    const list = $('image-shots')
    list.replaceChildren(...blocks.map(block => block.view))
    list.oninput = ready
    list.hidden = !blocks.length
    for (const id of ['image-prompt', 'image-library', 'image-keep']) $(id).hidden = blocks.length > 0
    const go = picked => {
      const all = wanted()
      if (!all.length) return
      dialog.close()
      if (blocks.length) drawShots(node, all, chatId, picked)
      else draw(node, all[0].prompt, chatId, picked, replace, anchor)
    }
    ready()
    box.oninput = ready
    drawButton.onclick = () => go(null)
    // This one with another 画图方式 or model; the picker opens over this window.
    pickButton.onclick = guard(async () => {
      if (!wanted().length) return
      const picked = await pickDraw({ title: t`这张图用什么画` })
      if (picked) go(picked)
    })
    // The library and the settings open on top of this window: closing them comes back here.
    $('image-library').onclick = () => openLibrary({ node, chatId })
    $('image-keep').onclick = guard(async () => {
      const text = box.value.trim()
      if (!text) return
      await api('/api/prompts', { method: 'POST', body: { cardId: getChat()?.cardId, prompt: text } })
      toast(t`已存进提示词库（收藏在最前面）`)
    })
    $('image-rewrite').onclick = () => {
      dialog.close()
      writePrompt(node)
    }
    $('image-settings').onclick = () => openSettings('image')
    if (!dialog.open) dialog.showModal()
  }

  // ─── Prompt library (server/prompts.mjs) ──────────────────────────────
  // Every drawn picture leaves its prompt here; pick one to draw on another
  // reply (it opens in the 配图 dialog first, to edit), star, delete, export.

  const library = { entries: [], scope: 'card', target: null }

  const openLibrary = guard(async (target = null) => {
    library.target = target?.node ? target : null
    if (!getChat()) return
    library.entries = await api('/api/prompts')
    $('library-note').textContent = library.target
      ? t`选一条给这段剧情配图：会先放进配图框，可以改了再画。`
      : t`画过的图都会把提示词留在这里，删了对话也还在。`
    $('library-query').value = ''
    renderLibrary()
    $('library-dialog').showModal()
    $('library-query').focus()
  })

  function libraryShown() {
    const cardId = getChat()?.cardId
    const terms = $('library-query').value.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return library.entries.filter(entry => {
      if (library.scope === 'card' && entry.cardId !== cardId) return false
      const hay = `${entry.title} ${entry.prompt} ${entry.chatTitle} ${entry.cardName}`.toLowerCase()
      return terms.every(term => hay.includes(term))
    })
  }

  function renderLibrary() {
    const shown = libraryShown()
    const total = library.entries.filter(e => library.scope === 'all' || e.cardId === getChat()?.cardId).length
    $('library-count').textContent = shown.length === total ? t`${total} 条` : t`${shown.length} / ${total} 条`
    for (const b of document.querySelectorAll('#library-dialog .seg button')) b.setAttribute('aria-pressed', String(b.dataset.scope === library.scope))
    const list = $('library-list')
    if (!shown.length) {
      list.replaceChildren(el('li', { class: 'library-empty', text: total ? t`没有找到，换个词试试` : t`还没有提示词。给剧情配过图之后，提示词会自动留在这里。` }))
      return
    }
    list.replaceChildren(...shown.map(entry => libraryRow(entry)))
  }

  function libraryRow(entry) {
    const when = entry.at ? new Date(entry.at).toLocaleDateString(locale, { month: 'numeric', day: 'numeric' }) : ''
    const meta = [
      library.scope === 'all' ? entry.cardName : '',
      entry.chatTitle,
      when,
      entry.drawn > 1 ? t`画过 ${entry.drawn} 次` : entry.drawn === 0 ? t`手动存的` : '',
    ].filter(Boolean)
    const text = el('p', { class: 'library-prompt', text: entry.prompt, title: t`点开看全文` })
    text.addEventListener('click', () => text.classList.toggle('open'))
    const star = el('button', {
      type: 'button',
      class: `library-star${entry.starred ? ' on' : ''}`,
      'aria-pressed': String(entry.starred),
      'aria-label': t`收藏`,
      title: entry.starred ? t`取消收藏` : t`收藏（排在最前面）`,
      text: entry.starred ? '★' : '☆',
      onclick: guard(async () => {
        Object.assign(entry, await api(`/api/prompts/${entry.id}`, { method: 'PUT', body: { starred: !entry.starred } }))
        renderLibrary()
      }),
    })
    return el('li', { class: 'library-row' }, [
      entry.hasImage
        ? el('img', { class: 'library-thumb', src: `/api/prompts/${entry.id}/image`, alt: '', loading: 'lazy', decoding: 'async' })
        : el('span', { class: 'library-thumb none', 'aria-hidden': 'true', text: t`无图` }),
      el('div', { class: 'library-main' }, [
        text,
        el('p', { class: 'library-meta', text: meta.join(t`　`) }),
      ]),
      el('div', { class: 'library-actions' }, [
        star,
        library.target
          ? el('button', { type: 'button', class: 'btn small primary', text: t`用这条`, onclick: () => useEntry(entry) })
          : el('button', { type: 'button', class: 'btn small', text: t`复制`, onclick: () => copyEntry(entry) }),
        el('button', {
          type: 'button',
          class: 'btn small ghost danger',
          text: t`删除`,
          title: t`从提示词库删掉（对话里的图不受影响）`,
          onclick: guard(async () => {
            if (!confirm(t`从提示词库删掉这条？对话里的图不受影响。`)) return
            await api(`/api/prompts/${entry.id}`, { method: 'DELETE' })
            library.entries = library.entries.filter(e => e.id !== entry.id)
            renderLibrary()
          }),
        }),
      ]),
    ])
  }

  function useEntry(entry) {
    const { node, chatId } = library.target
    $('library-dialog').close()
    openImageDialog(node, entry.prompt, { chatId, note: t`来自提示词库${entry.chatTitle ? t`（${entry.chatTitle}）` : ''}，可以改了再画。` })
  }

  async function copyEntry(entry) {
    try {
      await navigator.clipboard.writeText(entry.prompt)
      toast(t`已复制`)
    } catch {
      toast(t`复制不了，点开全文手动选中复制`)
    }
  }

  $('library-query').addEventListener('input', renderLibrary)
  $('library-dialog').querySelector('.seg').addEventListener('click', event => {
    const button = event.target.closest('button[data-scope]')
    if (!button) return
    library.scope = button.dataset.scope
    renderLibrary()
  })
  $('library-export').addEventListener('click', () => {
    const shown = libraryShown()
    if (!shown.length) return toast(t`没有可导出的提示词`)
    const text = shown.map(e => `## ${e.title || e.chatTitle || e.cardName}${e.at ? t`（${new Date(e.at).toLocaleString(locale)}）` : ''}\n${e.prompt}`).join('\n\n')
    const name = library.scope === 'card' ? shown[0].cardName : t`全部`
    saveFile(t`提示词库-${name}.txt`, `${text}\n`, t`导出了 ${shown.length} 条`)
  })

  // ─── Voice ────────────────────────────────────────────────────────────

  /** Read in the page: a browser voice, or no voice on a tavern without a voice service. */
  const spokenHere = chunk => Boolean(chunk?.voice?.startsWith(BROWSER) || (chunk && !chunk.voice && !state.settings?.ttsUrl))

  /** Characters per chunk for a voice: as its source says (the voice service may say per voice), else by its prefix. */
  function chunkMaxFor(value) {
    const voice = String(value ?? '')
    if (spokenHere({ voice })) return CHUNK_MAX.browser
    const [external, ...own] = state.voiceInfo?.sources ?? []
    // The voice service's names win, as on the server.
    const listed = external?.cloud?.find(v => v.name === voice)?.chunkMax ?? (external?.voices?.includes(voice) ? external.chunkMax : null)
    if (listed) return listed
    const source = own.find(s => s.voices?.some(v => v.ref === voice))
    if (source) return source.chunkMax
    const prefix = voice.includes(':') ? voice.slice(0, voice.indexOf(':')) : 'bridge'
    return CHUNK_MAX[prefix] ?? CHUNK_MAX.bridge
  }

  const player = {
    nodeId: null,
    queue: [],
    index: 0,
    audio: null,
    utterance: null, // the browser voice's current block
    mode: null, // 'audio' (from the server) or 'browser' for the current block
    controller: null,
    paused: false,
    fetched: new Map(), // index → Promise<objectURL>
    line: null, // the dialogue span being read on its own
    fresh: false, // skip the server's cached audio (after 重新合成)
    onDone: null, // called once the whole queue has been read (not when stopped or replaced)
    onStop: null, // called when it ends without being read to the end: failed, refused, stopped or replaced

    start(nodeId, queue, line = null, onDone = null, onStop = null) {
      this.stop()
      this.nodeId = nodeId
      this.onDone = onDone
      this.onStop = onStop
      this.line = line
      this.fresh = false
      line?.classList.add('reading')
      this.queue = queue
      this.index = 0
      this.paused = false
      this.controller = new AbortController()
      article(nodeId)?.classList.add('speaking')
      refreshNode(nodeId)
      this.play()
    },

    fetchChunk(i) {
      if (!this.fetched.has(i)) {
        const chunk = this.queue[i]
        const promise = fetch('/api/tts', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
          body: JSON.stringify({ text: chunk.text, voice: chunk.voice, stable: chunk.stable, fresh: this.fresh }),
          signal: this.controller.signal,
        }).then(async res => {
          if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || t`朗读失败（${res.status}）`)
          return levelledUrl(await res.blob(), chunk.gain ?? 1)
        })
        promise.catch(() => {})
        this.fetched.set(i, promise)
      }
      return this.fetched.get(i)
    },

    async play() {
      const i = this.index
      if (i >= this.queue.length) {
        const done = this.onDone
        this.onDone = null
        this.onStop = null
        this.stop()
        return done?.()
      }
      const signal = this.controller.signal
      if (spokenHere(this.queue[i])) return this.speakHere(i, signal)
      this.mode = 'audio'
      this.render(true)
      let url
      try {
        url = await this.fetchChunk(i)
      } catch (error) {
        // Given up for a newer reading (start, redo): that one is the player's now, so it is left playing.
        if (signal.aborted) return
        if (error.name !== 'AbortError') toast(error.message, 8000)
        return this.stop()
      }
      if (signal.aborted || i !== this.index) return
      // Synthesise the next block while this one plays.
      if (i + 1 < this.queue.length && !spokenHere(this.queue[i + 1])) this.fetchChunk(i + 1)
      this.audio = new Audio(url)
      this.audio.volume = voiceVolume()
      this.audio.onended = () => {
        URL.revokeObjectURL(url)
        this.fetched.delete(i)
        if (signal.aborted) return
        this.index += 1
        this.play()
      }
      this.render(false)
      const audio = this.audio
      if (!this.paused) audio.play().catch(error => {
        // A play cut short because another reading took over is not this reading failing.
        if (signal.aborted || this.audio !== audio) return
        toast(t`浏览器没让播放：${error.message}`)
        this.stop()
      })
    },

    /** One block in a browser voice; the next one starts when it ends. */
    speakHere(i, signal) {
      this.mode = 'browser'
      if (!speech) {
        toast(t`这个浏览器不能朗读：换 Edge 或 Chrome 打开，或者在「配图与朗读 → 朗读来源」里设一个本地语音桥接或云端服务`, 8000)
        return this.stop()
      }
      const chunk = this.queue[i]
      // Bracketed delivery tags are for voices that act on them; a browser would read them out.
      const utterance = new SpeechSynthesisUtterance(chunk.text.replace(DELIVERY_TAG, ''))
      utterance.volume = voiceVolume()
      const voice = browserVoice(chunk.voice)
      utterance.lang = voice?.lang ?? 'zh-CN'
      if (voice) utterance.voice = voice
      utterance.onend = () => {
        // A paused, stopped or replaced block ends too: only the current one moves on.
        if (this.utterance !== utterance) return
        this.utterance = null
        if (signal.aborted) return
        this.index += 1
        this.play()
      }
      utterance.onerror = event => {
        if (this.utterance !== utterance || event.error === 'interrupted' || event.error === 'canceled') return
        toast(t`浏览器朗读出错：${event.error}`)
        this.stop()
      }
      this.utterance = utterance
      this.render(false)
      if (!this.paused) speech.speak(utterance)
    },

    /** Synthesise the current block again (and the rest of this reading), replacing the cached takes. */
    redo() {
      if (!this.nodeId) return
      if (this.mode === 'browser') {
        this.utterance = null
        speech?.cancel()
      }
      this.controller.abort()
      this.audio?.pause()
      this.audio = null
      for (const promise of this.fetched.values()) promise.then(url => URL.revokeObjectURL(url), () => {})
      this.fetched.clear()
      this.controller = new AbortController()
      this.fresh = true
      this.paused = false
      this.play()
    },

    toggle() {
      if (this.mode === 'browser') {
        // Pausing speech mid-sentence is unreliable across browsers: stop, and resume from the block's start.
        this.paused = !this.paused
        if (this.paused) {
          this.utterance = null
          speech?.cancel()
        } else this.play()
        return this.render(false)
      }
      if (!this.audio) return
      this.paused = !this.paused
      if (this.paused) this.audio.pause()
      else this.audio.play().catch(() => {})
      this.render(false)
    },

    stop() {
      this.onDone = null
      const stopped = this.onStop
      this.onStop = null
      this.controller?.abort()
      this.audio?.pause()
      if (this.mode === 'browser') {
        this.utterance = null
        speech?.cancel()
      }
      this.mode = null
      for (const promise of this.fetched.values()) promise.then(url => URL.revokeObjectURL(url), () => {})
      this.fetched.clear()
      const was = this.nodeId
      this.line?.classList.remove('reading')
      this.line = null
      this.audio = null
      this.nodeId = null
      this.queue = []
      if (was) {
        article(was)?.classList.remove('speaking')
        refreshNode(was)
      }
      this.render(false)
      stopped?.()
    },

    render(loading) {
      const bar = $('player')
      // The visual novel mode shows its own small sign for the line being read.
      const announce = state => document.dispatchEvent(new CustomEvent('cicatavern:reading', { detail: { state, nodeId: this.nodeId } }))
      if (!this.nodeId) {
        bar.hidden = true
        bar.dataset.state = ''
        return announce('')
      }
      bar.hidden = false
      bar.dataset.state = loading ? 'loading' : this.paused ? 'paused' : 'playing'
      announce(bar.dataset.state)
      const chunk = this.queue[this.index]
      $('player-toggle').textContent = this.paused ? '▶' : '❚❚'
      $('player-toggle').title = this.paused ? t`继续` : t`暂停`
      $('player-toggle').disabled = loading
      $('player-redo').disabled = loading
      $('player-count').textContent = `${Math.min(this.index + 1, this.queue.length)}/${this.queue.length}`
      $('player-text').textContent = loading ? t`合成中…` : chunk ? t`${chunk.kind === 'dialogue' ? t`对白` : t`旁白`}：${chunk.text}` : ''
    },
  }

  // ─── Who speaks: a cast member's lines in their own voice ───────────────
  // The speaker of a line is the visual novel mode's guess (web/shared/vn.js);
  // one it cannot tell, or nobody in the cast, takes the card's dialogue voice.

  const cast = () => state.cardMedia?.roster ?? []
  /** Anyone in the cast with a voice, 音量 or 默认语气 of their own: only then are speakers told apart. */
  const castVoiced = () => cast().some(entry => entry.voice || entry.volume || entry.tone)

  function castNames() {
    const chat = getChat()
    return speakerNames({ char: chat?.names?.char, user: chat?.names?.user, roster: cast() })
  }

  /** The card's dialogue voice, else 默认对白音色; '' reads with the bridge's current voice, else the browser's. */
  const dialogueVoice = () => state.cardMedia?.voice || state.settings?.defaultVoice || ''

  /** A speaker's cast entry, or null for nobody in the cast. */
  function castEntryOf(speaker, names = castNames()) {
    const id = speaker ? names.find(entry => entry.name === speaker)?.id : null
    return (id && cast().find(entry => entry.id === id)) || null
  }

  /** A speaker's voice: their cast entry's own, else the dialogue voice. */
  const voiceOf = (speaker, names = castNames()) => castEntryOf(speaker, names)?.voice || dialogueVoice()

  /** A speaker's 音量 as a gain on the levelled audio: their cast entry's, else 1. */
  const gainOf = (speaker, names = castNames()) => (castEntryOf(speaker, names)?.volume ?? 100) / 100

  /** A speaker's 默认语气: how their lines are said when the reply gives no emotion of its own ('' = none). */
  const toneOf = (speaker, names = castNames()) => castEntryOf(speaker, names)?.tone ?? ''

  /** Characters per dialogue chunk: the shortest any voice in use takes. */
  const dialogueMax = () => Math.min(chunkMaxFor(dialogueVoice()), ...cast().filter(entry => entry.voice).map(entry => chunkMaxFor(entry.voice)))

  /**
   * (quote text) → who says it, for a reply's quotes in reading order: found in
   * the beats the visual novel mode cuts the same text into.
   */
  function quoteSpeakers(text, names) {
    const key = s => String(s ?? '').replace(/[\s“”「」『』"]/g, '')
    const beats = splitLines(String(text ?? '').replace(/\[voice:[^\]\n]*\]/gi, ''), { names }).map(beat => ({ plain: key(beat.plain), speaker: beat.speaker }))
    let at = 0
    return quote => {
      const want = key(quote).slice(0, 12)
      if (!want) return null
      const found = beats.findIndex((beat, i) => i >= at && beat.plain.includes(want))
      if (found < 0) return null
      at = found
      return beats[found].speaker
    }
  }

  function readNode(node) {
    const { narratorVoice } = state.cardMedia
    const text = shownText(node)
    const names = castNames()
    // A reply in the 视觉小说格式 says who speaks each line (【名字|表情】), which the page no longer shows as text.
    const speakerOf = castVoiced() ? quoteSpeakers(hasMarks(node.text) ? (node.display ?? node.text) : text, names) : null
    // Emotions go before their lines as [tags]; the server keeps them only for voices that act on them (Fish).
    const chunks = speechChunks(text, { narration: Boolean(narratorVoice), tags: true, speakerOf, tone: speaker => toneOf(speaker, names), max: { dialogue: dialogueMax(), narration: chunkMaxFor(narratorVoice) } })
    if (!chunks.length) return toast(t`这一段没有能读的文字`)
    if (!narratorVoice && !state.warnedNarrator) {
      state.warnedNarrator = true
      toast(t`旁白还没选音色，这次只读对白。在「配图与朗读」里给这张卡选旁白音色。`, 6000)
    }
    player.start(node.id, chunks.map(chunk => ({
      ...chunk,
      voice: chunk.kind === 'dialogue' ? voiceOf(chunk.speaker, names) : narratorVoice,
      gain: chunk.kind === 'dialogue' ? gainOf(chunk.speaker, names) : 1,
      // Narration is long and even: the bridge's steady mode keeps one voice across blocks.
      stable: chunk.kind === 'narration',
    })))
  }

  /**
   * One line of the visual novel's text box (web/vn.js), read as it shows: the
   * quotes in the speaker's voice, the rest in the narrator's. done() once it
   * has been read; a line with nothing to read is done at once.
   * @param speaker - who says it, as the text box's name plate has it.
   */
  function readBeat(nodeId, text, done, speaker = null) {
    const { narratorVoice } = state.cardMedia ?? {}
    const plain = String(text ?? '').replace(/<[^<>]*>/g, '')
    const voice = voiceOf(speaker)
    const gain = gainOf(speaker)
    const chunks = speechChunks(plain, { narration: Boolean(narratorVoice), tags: true, tone: toneOf(speaker), max: { dialogue: chunkMaxFor(voice), narration: chunkMaxFor(narratorVoice) } })
    if (!chunks.length) return done?.()
    // done() as well when the voice gives up (it failed, the browser would not play it, 停止): the visual novel's
    // 自动 waits for it, and would otherwise wait on that line for good.
    player.start(nodeId, chunks.map(chunk => ({
      ...chunk,
      voice: chunk.kind === 'dialogue' ? voice : narratorVoice,
      gain: chunk.kind === 'dialogue' ? gain : 1,
      stable: chunk.kind === 'narration',
    })), null, done, done)
  }

  /** One line of dialogue, clicked in the reply: read on its own in its speaker's voice. */
  function readLine(span) {
    const nodeId = span.closest('.msg[data-id]')?.dataset.id
    if (!nodeId) return
    if (player.line === span) return player.stop()
    const node = getChat()?.path.find(n => n.id === nodeId)
    const names = castNames()
    // 群聊显示: a bubble says whose line it is.
    const said = span.closest('.say[data-name]')?.dataset.name
    const speaker = castVoiced() && node ? said ?? quoteSpeakers(shownText(node), names)(span.innerText) : null
    const voice = voiceOf(speaker, names)
    const gain = gainOf(speaker, names)
    const chunks = speechChunks(span.innerText + voiceTagFor(span), { narration: false, tags: true, tone: toneOf(speaker, names), max: chunkMaxFor(voice) })
    if (!chunks.length) return toast(t`这句没有能读的文字`)
    player.start(nodeId, chunks.map(chunk => ({ ...chunk, voice, gain, stable: false })), span)
  }

  // A tap that clears a selection (on a phone, tapping away after selecting) is not one either.
  let selectedAtPress = false
  document.addEventListener('pointerdown', () => {
    selectedAtPress = Boolean(String(getSelection?.() ?? '').trim())
  }, true)
  document.addEventListener('click', event => {
    const span = event.target.closest?.('#transcript .msg[data-id] .story .q')
    // Selecting text or picking an option is not a request to hear it.
    if (!span || span.closest('.choice') || selectedAtPress || String(getSelection?.() ?? '').trim()) return
    readLine(span)
  })

  /**
   * After a new reply: read it and/or draw it, if switched on.
   * @param override - { read, image } in place of the settings (the visual novel mode keeps its own).
   */
  async function afterTurn(nodeId, override = null) {
    const node = getChat()?.path.find(n => n.id === nodeId)
    if (!node || !state.settings) return
    if (override ? override.read : state.settings.autoRead) readNode(node)
    if (override ? override.image : state.settings.autoImage) writePrompt(node, { auto: true })
  }

  /** 新回复自动朗读 / 自动配图 as set, or null before the settings load. */
  const flags = () => (state.settings ? { read: Boolean(state.settings.autoRead), image: Boolean(state.settings.autoImage) } : null)

  // ─── Settings ─────────────────────────────────────────────────────────

  /**
   * @param section - open straight into one part ('image', 'voice', 'card-style',
   *   'card-voice', 'roster'); without it a fresh opening shows the menu, and a
   *   re-render (after 保存) stays where it was.
   * @param options.panel - a fresh opening's menu is this panel alone: 'image' (配图) or 'voice' (朗读).
   * @param options.card - { id, name }: that card's settings, open or not (its ⋯ in the list).
   */
  const openSettings = guard(async (section, { panel = null, card: forCard = null } = {}) => {
    if (!$('media-dialog').open || typeof section === 'string') {
      settingsMenu.start(typeof section === 'string' ? section : null, panel)
      state.formCard = forCard
    }
    const [{ media, workflow, workflows = {}, novelai, voiceKey, voiceKeys, imageKey, ownBackends = [] }, providers, voiceInfo, loraInfo, browserVoices] = await Promise.all([
      api('/api/media/settings'),
      api('/api/providers'),
      api('/api/media/voices'),
      api('/api/media/loras'),
      loadBrowserVoices(),
    ])
    state.settings = media
    state.ownBackends = ownBackends
    state.voiceInfo = voiceInfo
    const cardId = formCardId()
    const card = cardId ? await api(`/api/cards/${cardId}/media`) : null
    renderSettings({ media, workflow, workflows, novelai, voiceKey, voiceKeys, imageKey, providers: providers.providers, voiceInfo, loraInfo, card, browserVoices })
    if (!$('media-dialog').open) $('media-dialog').showModal()
  })

  /** The card the settings window is about. */
  const formCardId = () => state.formCard?.id ?? state.cardId

  function renderSettings({ media, workflow, workflows = {}, novelai, voiceKey, voiceKeys, imageKey = null, providers, voiceInfo, loraInfo, card, browserVoices = [] }) {
    const form = $('media-form')
    const option = (value, text, selected) => el('option', { value, text, selected: value === selected })
    const field = (label, control, hint) => el('label', {}, [label, control, hint ? el('span', { class: 'hint', text: hint }) : null])
    // 写提示词的额外要求: typed, or read from a .md / .txt (a shared prompt skill: its front matter left out).
    function rulesField(name, value, max, placeholder) {
      const box = el('textarea', { name, rows: 4, maxlength: String(max), text: value, placeholder, spellcheck: 'false' })
      const input = el('input', { type: 'file', accept: '.md,.txt,.markdown,text/plain,text/markdown', hidden: true })
      input.onchange = guard(async () => {
        const file = input.files[0]
        input.value = ''
        if (!file) return
        const text = (await file.text()).replace(/^﻿/, '').replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, '').trim()
        if (!text) throw new Error(t`「${file.name}」是空的`)
        box.value = text.slice(0, max)
        box.dispatchEvent(new Event('input', { bubbles: true }))
        toast(text.length > max ? t`文件太长，只读入了前 ${max} 个字，保存后生效` : t`已读入「${file.name}」，保存后生效`)
      })
      const read = el('button', { type: 'button', class: 'btn small', text: t`从文件读入`, onclick: () => input.click() })
      return { box, tools: el('div', { class: 'row', style: 'margin: -4px 0 14px' }, [read, input]) }
    }

    // Pictures
    const backend = el('select', { name: 'imageBackend' }, [...imageBackends(), ...state.ownBackends.map(own => [own.id, own.name])].map(([value, text]) => option(value, text, media.imageBackend)))
    const imageProviders = providers.filter(p => p.api !== 'anthropic-messages')
    const provider = el('select', { name: 'imageProvider' }, [
      option('', t`选一个供应商`, media.imageProvider),
      ...imageProviders.filter(openaiStyle).map(p => option(p.id, p.name, media.imageProvider)),
      option(IMAGE_URL_PROVIDER, t`手动填地址和 Key`, media.imageProvider),
    ])
    // 手动填地址: an images API that is no provider; the key is kept on the server by address (image-keys.json).
    const imageUrl = el('input', { name: 'imageUrl', value: media.imageUrl ?? '', placeholder: 'https://api.mosi.cn/v1', spellcheck: 'false', autocomplete: 'off' })
    const imageKeyInput = el('input', { name: 'imageKey', type: 'password', autocomplete: 'off', spellcheck: 'false' })
    const imageKeyHint = el('span', { class: 'hint' })
    // The address saved and whether it has a key: updated by each save (save, below), so the hint follows.
    let keyFor = { url: media.imageUrl ?? '', status: imageKey }
    const showImageKey = () => {
      const saved = keyFor.status?.hasKey && imageUrl.value.trim().replace(/\/+$/, '') === keyFor.url
      imageKeyInput.placeholder = saved ? t`留空不改` : t`这个接口的 API Key`
      imageKeyHint.textContent = saved ? t`已保存（${keyFor.status.keyHint}）。只存在本机服务端，留空就不改。` : t`保存设置时一起存下，只存在本机服务端。每个地址各记各的 Key。`
    }
    imageUrl.addEventListener('input', showImageKey)
    imageUrl.addEventListener('agent-key-saved', event => {
      keyFor = event.detail
      showImageKey()
    })
    showImageKey()
    const urlBox = el('div', { class: 'grid' }, [
      field(t`接口地址`, imageUrl, t`写到 /v1 为止，请求发到 …/images/generations`),
      el('label', {}, ['API Key', imageKeyInput, imageKeyHint]),
    ])
    const syncImageUrl = () => {
      urlBox.hidden = provider.value !== IMAGE_URL_PROVIDER
    }
    provider.addEventListener('change', syncImageUrl)
    syncImageUrl()
    let imageModels = []
    const listImageModels = input => comboBox(el, { input, options: () => imageModels, empty: t`点「获取」列出模型，也可以直接填写` })
    const model = el('input', { name: 'imageModel', value: media.imageModel, placeholder: t`例如 grok-imagine-image-2.0`, spellcheck: 'false' })
    const modelPick = listImageModels(model)
    const fetchModels = el('button', { type: 'button', class: 'btn small', text: t`获取` })
    fetchModels.onclick = guard(async () => {
      if (!provider.value) throw new Error(t`先选供应商`)
      const byUrl = provider.value === IMAGE_URL_PROVIDER
      if (byUrl && !imageUrl.value.trim()) throw new Error(t`先填接口地址`)
      const { models } = await api('/api/providers/models', { method: 'POST', body: byUrl ? { id: IMAGE_URL_PROVIDER, imageUrl: imageUrl.value, imageKey: imageKeyInput.value } : { id: provider.value } })
      const images = models.filter(id => IMAGE_MODEL.test(id))
      imageModels = images.length ? images : models
      toast(images.length ? t`找到 ${images.length} 个生图模型，在列表里选` : t`没认出生图模型，列出了全部 ${models.length} 个`)
      modelPick.open()
    })
    const size = el('select', { name: 'imageShape' }, SHAPES.map(([value, text]) => option(value, text, media.imageShape)))
    // 尺寸 (server/media.mjs imageSize): each 画图方式's usual, all within 1MP, or one per shape.
    const sizeMode = el('select', { name: 'imageSizeMode' }, SIZE_MODES.map(([value, text]) => option(value, text, media.imageSizeMode ?? 'auto')))
    const customSizes = el('div', {}, [
      el('div', { class: 'grid' }, SHAPES.map(([shape, text]) =>
        field(text, el('input', { name: `imageSize:${shape}`, value: media.imageSizes?.[shape] ?? '', placeholder: SIZE_PLACEHOLDER[shape], spellcheck: 'false', autocomplete: 'off' })),
      )),
      el('p', { class: 'hint', text: t`三种形状各填「宽x高」，每边 256 到 4096。图片接口有的模型只收自己那几种尺寸，不收时改画方图；Gemini 只收比例，取最接近的；NovelAI 取 64 的倍数，超过 1024×1024 像素要扣 Anlas；导入的 ComfyUI 工作流也改画这个尺寸。` }),
    ])
    const syncSizeMode = () => {
      customSizes.hidden = sizeMode.value !== 'custom'
    }
    sizeMode.addEventListener('change', syncSizeMode)
    syncSizeMode()
    const reference = el('input', { type: 'checkbox', name: 'imageReference', checked: media.imageReference })
    const editModel = el('input', { name: 'imageEditModel', value: media.imageEditModel, placeholder: t`同上（和生图模型一样）`, spellcheck: 'false' })
    const comfyUrl = el('input', { name: 'comfyUrl', value: media.comfyUrl, spellcheck: 'false' })
    const workflowInfo = el('span', { class: 'hint', style: 'white-space: pre-line', text: workflowText(workflow), 'data-imported': workflow ? '1' : undefined })
    const workflowInput = el('input', { type: 'file', accept: '.json,application/json', hidden: true })
    workflowInput.onchange = guard(async () => {
      const file = workflowInput.files[0]
      workflowInput.value = ''
      if (!file) return
      let json
      try {
        json = JSON.parse(await file.text())
      } catch {
        throw new Error(t`工作流文件不是 JSON`)
      }
      const { workflow: info, media: after } = await api('/api/media/workflow', { method: 'PUT', body: { workflow: json } })
      workflowInfo.textContent = workflowText(info)
      workflowInfo.dataset.imported = info ? '1' : ''
      // A new workflow: the plan saved with the old one is no longer the one in use (生图方案 keep their workflow).
      if (after) {
        state.settings = { ...state.settings, comfyWorkflowTag: after.comfyWorkflowTag, imagePresets: after.imagePresets }
        renderPresets()
        settingsMenu.refresh()
      }
      toast(t`工作流已导入`)
    })
    const helperChoices = getModels().filter(m => m.id.includes('/'))
    // A picked model since gone from its provider's list (the list fetched again, the model taken out) stays picked,
    // said so: shown as 跟随对话的模型, the next 保存 would have quietly put the chat's model in its place.
    const helperGone = Boolean(media.helperModel) && !helperChoices.some(m => m.id === media.helperModel)
    const helper = el('select', { name: 'helperModel' }, [
      option('', t`跟随对话的模型（要是供应商的模型）`, media.helperModel),
      ...helperChoices.map(m => option(m.id, `${m.group} · ${m.label}`, media.helperModel)),
      helperGone ? option(media.helperModel, t`${media.helperModel}（已不在模型列表里）`, media.helperModel) : null,
    ].filter(Boolean))
    const promptSource = el('select', { name: 'promptSource' }, [
      option('helper', t`辅助模型单独写（快、便宜）`, media.promptSource),
      option('chat', t`接着对话写（同一个模型，命中缓存，更贴合剧情）`, media.promptSource),
    ])
    const promptStyle = el('select', { name: 'promptStyle' }, [option('natural', t`自然语言（grok、gpt-image、Flux、NovelAI V5）`, media.promptStyle), option('tags', t`标签（SD / SDXL 工作流、NovelAI）`, media.promptStyle)])
    const imageCount = el('select', { name: 'imageCount' }, [1, 2, 3, 4].map(n => option(String(n), n === 1 ? t`1 张` : t`${n} 张`, String(media.imageCount ?? 1))))
    const promptDetail = el('select', { name: 'promptDetail' }, [option('brief', t`简洁`, media.promptDetail), option('standard', t`标准`, media.promptDetail), option('detailed', t`详细`, media.promptDetail), option('full', t`详细（不截断）`, media.promptDetail)])
    const promptRules = rulesField('promptRules', media.promptRules ?? '', RULES_MAX.media, t`例如：\n- 开头加上 masterpiece, best quality\n- 多写光影和镜头，少写表情\n- 不要出现血和伤口`)
    const autoImage = el('input', { type: 'checkbox', name: 'autoImage', checked: media.autoImage })
    const picturePlace = el('select', { name: 'picturePlace' }, [option('inline', t`画的那一句下面`, media.picturePlace ?? 'inline'), option('end', t`回复末尾`, media.picturePlace ?? 'inline')])
    // 抽图历史: how many old pictures each place keeps (server/draw-history.mjs).
    const keepNow = String(media.drawHistory ?? 5)
    const drawHistory = el('select', { name: 'drawHistory' }, [...new Set(['0', '1', '2', '3', '5', '8', '10', '20', keepNow])].sort((a, b) => a - b).map(n => option(n, n === '0' ? t`不留旧图` : t`留 ${n} 张旧图`, keepNow)))

    const openaiBox = el('div', {}, [
      serviceLinks('openai', t`常用的图片接口，在「管理供应商」里添加后在这里选，或者选「手动填地址和 Key」：`),
      el('div', { class: 'grid' }, [
        field(t`供应商`, provider),
        el('label', {}, [t`生图模型`, el('span', { class: 'select-with-action' }, [modelPick.box, fetchModels])]),
      ]),
      urlBox,
    ])
    // 简单模式 (server/media.mjs simpleWorkflow): no workflow to import, the model picked from what ComfyUI has.
    const comfyMode = el('select', { name: 'comfyMode' }, [
      option('workflow', t`导入的工作流`, media.comfyMode),
      option('simple', t`简单模式：选个模型就能画，不用导入`, media.comfyMode),
    ])
    const comfyTemplate = el('select', { name: 'comfyTemplate' }, [
      option('checkpoint', t`Checkpoint（SD 1.5、SDXL、Illustrious、Pony）`, media.comfyTemplate),
      option('unet', t`扩散模型 + 文本编码器（Flux、Krea 2、Qwen-Image、Anima…）`, media.comfyTemplate),
    ])
    const comfyLists = { checkpoints: [], unets: [], clips: [], clipTypes: [], vaes: [], samplers: [], schedulers: [] }
    const comfyText = (name, placeholder = '') => el('input', { name, value: media[name] ?? '', placeholder, spellcheck: 'false' })
    const listComfy = (input, options) => comboBox(el, { input, options, empty: t`点「读取模型」列出 ComfyUI 里有的，也可以直接填写` })
    const comfyModel = comfyText('comfyModel', t`点「读取模型」从 ComfyUI 里选`)
    const comfyModelPick = listComfy(comfyModel, () => (comfyTemplate.value === 'unet' ? comfyLists.unets : comfyLists.checkpoints))
    const comfyClipType = el('select', { name: 'comfyClipType' })
    const fillComfyClipTypes = () => {
      const now = comfyClipType.value || media.comfyClipType || ''
      const types = [...new Set([...comfyLists.clipTypes, now].filter(Boolean))]
      comfyClipType.replaceChildren(option('', t`自动（按模型文件名认）`, now), ...types.map(type => option(type, type, now)))
    }
    fillComfyClipTypes()
    const comfyVae = comfyText('comfyVae')
    const comfySteps = el('input', { name: 'comfySteps', type: 'number', min: '1', max: '150', step: '1', value: String(media.comfySteps ?? 24) })
    const comfyCfg = el('input', { name: 'comfyCfg', type: 'number', min: '0', max: '30', step: '0.5', value: String(media.comfyCfg ?? 6) })
    const comfySampler = comfyText('comfySampler')
    const comfyScheduler = comfyText('comfyScheduler')
    const readComfyModels = el('button', { type: 'button', class: 'btn small', text: t`读取模型` })
    readComfyModels.onclick = guard(async () => {
      Object.assign(comfyLists, await api('/api/media/comfy/models', { method: 'POST', body: { url: comfyUrl.value.trim() } }))
      fillComfyClipTypes()
      toast(t`ComfyUI 里有 ${comfyLists.checkpoints.length} 个 Checkpoint、${comfyLists.unets.length} 个扩散模型，在列表里选`)
      comfyModelPick.open()
    })
    const comfyUnetFields = el('div', { class: 'grid' }, [
      field(t`文本编码器`, listComfy(comfyText('comfyClip'), () => comfyLists.clips).box),
      field(t`第二个文本编码器`, listComfy(comfyText('comfyClip2', t`只有 Flux 要（clip_l），别的留空`), () => comfyLists.clips).box),
      field(t`编码器类型`, comfyClipType),
    ])
    const comfySimpleBox = el('div', {}, [
      field(t`模型类型`, comfyTemplate),
      el('label', {}, [t`模型`, el('span', { class: 'select-with-action' }, [comfyModelPick.box, readComfyModels])]),
      comfyUnetFields,
      field('VAE', listComfy(comfyVae, () => comfyLists.vaes).box),
      el('div', { class: 'grid' }, [
        field(t`步数`, comfySteps),
        field('CFG', comfyCfg),
        el('label', {}, [t`采样器`, listComfy(comfySampler, () => comfyLists.samplers).box]),
        el('label', {}, [t`调度器`, listComfy(comfyScheduler, () => comfyLists.schedulers).box]),
      ]),
      el('p', { class: 'hint', text: t`列出的是 ComfyUI 现在装着的模型。加速版（Turbo、Lightning、LCM）一般 4–8 步、CFG 1；Flux 和 Krea 2 的 CFG 也是 1。卡和名册角色的 LoRA 照样加，提示词写法 SD 系选「标签」，Flux、Krea 2、Qwen 选「自然语言」。` }),
    ])
    // A diffusion model is drawn the way its kind usually is: CFG 1, the simple comfyScheduler.
    const syncComfyTemplate = () => {
      const unet = comfyTemplate.value === 'unet'
      comfyUnetFields.hidden = !unet
      comfyVae.placeholder = unet ? t`扩散模型要单独选 VAE` : t`留空用模型自带的`
    }
    comfyTemplate.onchange = () => {
      const unet = comfyTemplate.value === 'unet'
      if (comfyCfg.value === (unet ? '6' : '1')) comfyCfg.value = unet ? '1' : '6'
      if (comfyScheduler.value === (unet ? 'normal' : 'simple')) comfyScheduler.value = unet ? 'simple' : 'normal'
      syncComfyTemplate()
    }
    syncComfyTemplate()
    const workflowBox = el('div', {}, [
      el('div', { class: 'workflow-row' }, [
        el('button', { type: 'button', class: 'btn small', text: t`导入工作流`, onclick: () => workflowInput.click() }),
        workflowInput,
        workflowInfo,
      ]),
      el('p', { class: 'hint', text: t`在 ComfyUI 里「导出（API）」再导入就行：酒馆顺着采样器找到正向和负面提示词、宽高，种子每次自动随机。要指定写在哪，把正向提示词写成 %prompt%（不要写 {{prompt}}，导出时花括号会被 ComfyUI 去掉）、负面写 %negative_prompt%；要用参考图，LoadImage 写 "%char_avatar%"（会上传这张卡的头像）。SillyTavern 的 ComfyUI 工作流可以直接导入。` }),
    ])
    // 背景 and 立绘 with workflows of their own (server/media.mjs drawingWorkflow): tuned apart; not imported, drawn as above.
    const purposeRow = (purpose, label) => {
      const info = el('span', { class: 'hint', style: 'white-space: pre-line' })
      const clear = el('button', { type: 'button', class: 'btn small ghost', text: t`不单独用` })
      const show = described => {
        info.textContent = described ? workflowText(described) : t`没单独导入，和上面一样`
        clear.hidden = !described
      }
      show(workflows[purpose] ?? null)
      const input = el('input', { type: 'file', accept: '.json,application/json', hidden: true })
      input.onchange = guard(async () => {
        const file = input.files[0]
        input.value = ''
        if (!file) return
        let json
        try {
          json = JSON.parse(await file.text())
        } catch {
          throw new Error(t`工作流文件不是 JSON`)
        }
        const { workflow: info } = await api('/api/media/workflow', { method: 'PUT', body: { workflow: json, purpose } })
        show(info)
        toast(t`${label}的工作流已导入`)
      })
      clear.onclick = guard(async () => {
        await api('/api/media/workflow', { method: 'PUT', body: { workflow: null, purpose } })
        show(null)
        toast(t`${label}改回和上面一样画`)
      })
      return el('div', { class: 'workflow-row' }, [
        el('button', { type: 'button', class: 'btn small', text: t`导入${label}工作流`, onclick: () => input.click() }),
        input,
        clear,
        info,
      ])
    }
    const purposeBox = el('details', { class: 'workflow-purposes', open: Boolean(workflows.scene || workflows.sprite) || undefined }, [
      el('summary', { text: t`背景和立绘单独用的工作流（可选）` }),
      purposeRow('scene', t`背景`),
      purposeRow('sprite', t`立绘`),
      el('p', { class: 'hint', text: t`背景要横图和风景模型，立绘要竖图、白底和人物 LoRA，一份工作流难两头顾。视觉小说的背景和页面背景用「背景」这份；立绘、表情差分和敌人图用「立绘」这份（要照着立绘改表情，它得有 %char_avatar%）。没导入的照上面画；每轮的配图和 CG 也照上面画。导入了就用它，简单模式下也是。` }),
    ])
    const syncComfyMode = () => {
      comfySimpleBox.hidden = comfyMode.value !== 'simple'
      workflowBox.hidden = comfyMode.value === 'simple'
    }
    comfyMode.onchange = syncComfyMode
    syncComfyMode()
    const comfyBox = el('div', {}, [
      serviceLinks('comfy'),
      field(t`ComfyUI 地址`, comfyUrl),
      field(t`工作流`, comfyMode),
      workflowBox,
      comfySimpleBox,
      purposeBox,
      field(
        t`负面提示词`,
        el('textarea', { name: 'comfyNegative', rows: 2, spellcheck: 'false', text: media.comfyNegative ?? '', placeholder: t`例如 lowres, bad anatomy, bad hands, worst quality, watermark` }),
        t`两种方式都用。导入的工作流里自己写的负面提示词照样保留，这里的加在后面；写了 %negative_prompt% 的就填在那里。CFG 是 1 时负面提示词不起作用。`,
      ),
    ])
    const naiTokenHint = el('span', { class: 'hint nai-token-hint' })
    const showNaiToken = info => naiTokenText(naiTokenHint, info)
    showNaiToken(novelai)
    const naiToken = el('input', { name: 'naiToken', type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: novelai?.hasToken ? t`留空不改` : 'pst-…' })
    const checkNai = el('button', { type: 'button', class: 'btn small', text: t`检查` })
    const naiAllowance = el('span', { class: 'hint nai-allowance' })
    const showAllowance = info => {
      const text = naiAccountText(info)
      naiAllowance.textContent = text
      naiAllowance.classList.toggle('warn', Boolean(info?.v5 && (info.v5.empty || info.v5.percent <= 10)))
      return text
    }
    // NovelAI's own address, or a relay's that takes NovelAI's own requests (server/media.mjs cleanNaiUrl).
    const naiUrl = el('input', { name: 'naiUrl', type: 'url', autocomplete: 'off', spellcheck: 'false', value: novelai?.url ?? '', placeholder: 'https://…', 'data-saved': novelai?.url ?? '' })
    // 连到: NovelAI's own, or a 第三方中转 that takes NovelAI's own requests at its address. A key goes with its address:
    // the server puts the saved one aside when the address changes, and takes back the one kept for the new address
    // (saved: where the saved key is for; novelai.keyed: the addresses with one put aside).
    const naiWhere = el('select', { name: 'naiWhere', 'data-saved': novelai?.url ? 'relay' : 'official' }, [
      option('official', t`NovelAI 官方`, novelai?.url ? 'relay' : 'official'),
      option('relay', t`第三方中转（NovelAI 格式）`, novelai?.url ? 'relay' : 'official'),
    ])
    const naiRelay = () => naiWhere.value === 'relay'
    // A key saved for where the form now points: the one in use, or one put aside for that address.
    // An address as the server keeps it (server/media.mjs cleanNaiUrl): '' for NovelAI's own.
    const naiAddress = () => {
      if (!naiRelay()) return ''
      const url = naiUrl.value.trim().replace(/\/+(ai\/generate-image(-stream)?|user\/subscription)\/?$/i, '').replace(/\/+$/, '')
      return /^https:\/\/image\.novelai\.net$/i.test(url) ? '' : url
    }
    const naiKeyKept = () =>
      (Boolean(naiTokenHint.dataset.has) && naiAddress() === naiUrl.dataset.saved) || (novelai?.keyed ?? []).includes(naiAddress())
    checkNai.onclick = guard(async () => {
      const info = await api('/api/media/novelai/check', { method: 'POST', body: { token: naiToken.value.trim(), url: naiRelay() ? naiUrl.value.trim() : '' } })
      toast(showAllowance(info), 8000)
    })
    // The V5 allowance changes by the hour: read it whenever this section is shown.
    let allowanceRead = false
    const readAllowance = () => {
      if (allowanceRead || !novelai?.hasToken || naiBox.hidden) return
      allowanceRead = true
      naiAllowance.textContent = t`正在查 V5 额度…`
      api('/api/media/novelai/check', { method: 'POST', body: { token: '' } }).then(showAllowance, error => { naiAllowance.textContent = t`查不到额度：${error.message}` })
    }
    const clearNai = el('button', { type: 'button', class: 'btn small ghost', text: t`删除令牌` })
    clearNai.onclick = guard(async () => {
      const { novelai: info } = await api('/api/media/settings', { method: 'PUT', body: { naiClearToken: true } })
      showNaiToken(info)
      syncNaiWhere()
      toast(t`已删除 NovelAI 令牌`)
    })
    const naiModel = el('select', { name: 'naiModel' }, [
      ...NAI_MODELS.map(([value, text]) => option(value, text, media.naiModel)),
      NAI_MODELS.some(([value]) => value === media.naiModel) ? null : option(media.naiModel, media.naiModel, media.naiModel),
    ].filter(Boolean))
    const naiUrlField = field(t`中转站地址`, naiUrl, t`中转站给的地址，下面填它给的 Key：Key 和提示词都会发到这里，只填信得过的。只支持照搬 NovelAI 官方接口的中转；按 OpenAI 图片接口提供的，画图用选「图片接口」。`)
    const naiTokenLabel = el('span', {})
    const naiTokenHelp = el('p', { class: 'hint', text: t`在 NovelAI 网页点左下角齿轮 →「Account」→「Get Persistent API Token」，复制后粘贴到这里再保存。「检查」只查订阅、V5 额度和 Anlas，不画图。` })
    const naiFreeHint = el('p', { class: 'hint', text: t`尺寸和步数都在 Opus 的免费范围内（不超过 1024×1024 像素、23 步）：V4.5 不限量，V5 用上面那份额度，都不扣 Anlas。走「设置」里的代理。` })
    const syncNaiWhere = () => {
      const relay = naiRelay()
      naiUrlField.hidden = !relay
      naiTokenHelp.hidden = relay
      naiFreeHint.hidden = relay
      naiTokenLabel.textContent = relay ? t`中转站的 Key` : t`NovelAI 持久令牌`
      // Switched from where the saved key is for: that key is not sent there, a new one is needed (unless one was
      // kept for there).
      const kept = naiKeyKept()
      naiToken.placeholder = kept ? t`留空不改` : relay ? t`中转站给的 Key` : 'pst-…'
      naiTokenHint.hidden = !kept && naiWhere.dataset.saved !== naiWhere.value
    }
    naiWhere.addEventListener('change', syncNaiWhere)
    naiUrl.addEventListener('input', syncNaiWhere)
    syncNaiWhere()
    const naiBox = el('div', {}, [
      serviceLinks('novelai'),
      field(t`连到`, naiWhere),
      naiUrlField,
      el('label', {}, [naiTokenLabel, el('span', { class: 'select-with-action' }, [naiToken, checkNai, clearNai]), naiTokenHint]),
      naiTokenHelp,
      el('label', {}, [t`模型`, naiModel, naiAllowance]),
      field(t`V5 额度用完时`, el('select', { name: 'naiV5Empty' }, [
        option('v45', t`改用 V4.5 画（Opus 不扣 Anlas）`, media.naiV5Empty ?? 'v45'),
        option('anlas', t`继续用 V5，扣 Anlas`, media.naiV5Empty ?? 'v45'),
      ]), t`Opus 的 V5 有一份额度，每小时回一点，用完后 NovelAI 改扣 Anlas。每次画 V5 前先查一下：剩 10% 以下时图下面会提醒，用完时按这里处理。`),
      el('label', { class: 'check-row' }, [
        el('input', { type: 'checkbox', name: 'naiReference', checked: media.naiReference }),
        el('span', { text: t`画面里只有一个名册角色（或者除了主角只有一个）、而且她有人设图时，照人设图画（自动改用 V4.5，每张多扣 5 Anlas，不够时这张不带；V5 还不支持人设图）` }),
      ]),
      el('div', { class: 'grid' }, [
        field(t`人设图还原度`, el('input', { name: 'naiRefFidelity', type: 'range', min: '0', max: '1', step: '0.05', value: String(media.naiRefFidelity) }), t`越高越像人设图，越低越听提示词`),
        el('label', { class: 'check-row' }, [el('input', { type: 'checkbox', name: 'naiRefStyle', checked: media.naiRefStyle }), el('span', { text: t`连画风一起参考` })]),
      ]),
      field(t`质量词（加在每张提示词后面）`, el('input', { name: 'naiQuality', value: media.naiQuality, spellcheck: 'false' })),
      field(t`负面提示词`, el('textarea', { name: 'naiNegative', rows: 3, spellcheck: 'false', text: media.naiNegative })),
      naiFreeHint,
    ])
    // Gemini's own image models: a provider with Google's key, the first such one until another is picked.
    const googleProviders = imageProviders.filter(isGoogle)
    const geminiPick = media.geminiImageProvider || googleProviders[0]?.id || ''
    const geminiProvider = el('select', { name: 'geminiImageProvider' }, [
      option('', imageProviders.length ? t`选一个供应商` : t`先在「供应商」里添加`, geminiPick),
      ...[...googleProviders, ...imageProviders.filter(p => !isGoogle(p))].map(p => option(p.id, p.name, geminiPick)),
    ])
    let geminiModels = GEMINI_IMAGE_MODELS
    const geminiModel = el('input', { name: 'geminiImageModel', value: media.geminiImageModel, spellcheck: 'false' })
    const geminiImagePick = comboBox(el, { input: geminiModel, options: () => geminiModels })
    const fetchGemini = el('button', { type: 'button', class: 'btn small', text: t`获取` })
    fetchGemini.onclick = guard(async () => {
      if (!geminiProvider.value) throw new Error(t`先选供应商`)
      const { models } = await api('/api/providers/models', { method: 'POST', body: { id: geminiProvider.value } })
      const images = models.filter(id => /image/i.test(id) && !/imagen/i.test(id))
      geminiModels = images.length ? images : GEMINI_IMAGE_MODELS
      toast(images.length ? t`找到 ${images.length} 个生图模型，在列表里选` : t`这个供应商没列出 Gemini 生图模型，列的是常用的`)
      geminiImagePick.open()
    })
    const geminiBox = el('div', {}, [
      serviceLinks('gemini'),
      el('div', { class: 'grid' }, [
        field(t`供应商`, geminiProvider, googleProviders.length ? '' : t`先用「Gemini API」或「Gemini Agent Platform」模板建一个供应商（Gemini API 的密钥在 aistudio.google.com 创建）`),
        el('label', {}, [t`生图模型`, el('span', { class: 'select-with-action' }, [geminiImagePick.box, fetchGemini])]),
      ]),
      el('label', { class: 'check-row' }, [
        el('input', { type: 'checkbox', name: 'geminiReference', checked: media.geminiReference }),
        el('span', { text: t`画面里的名册角色有人设图时，一起发过去照着画（最多三个人，长相更稳）` }),
      ]),
      el('p', { class: 'hint', text: t`走 Google 自己的接口，和对话共用这个 Google 供应商的密钥和代理。gemini-2.5-flash-image 快、便宜；gemini-3-pro-image-preview 画得更细。提示词写法选「自然语言」。` }),
    ])
    // Stable Diffusion WebUI / Forge: the model loaded there draws.
    const sdBox = el('div', {}, [
      serviceLinks('sdwebui'),
      field(t`WebUI 地址`, el('input', { name: 'sdUrl', value: media.sdUrl, spellcheck: 'false' }), t`AUTOMATIC1111、Forge、reForge 都行，启动参数要加 --api。用 WebUI 里当前加载的模型画。`),
      el('div', { class: 'grid three' }, [
        el('label', {}, [t`采样器`, comboBox(el, { input: el('input', { name: 'sdSampler', value: media.sdSampler, spellcheck: 'false' }), options: () => SD_SAMPLERS }).box]),
        field(t`步数`, el('input', { name: 'sdSteps', type: 'number', min: '1', max: '80', step: '1', value: String(media.sdSteps) })),
        field('CFG', el('input', { name: 'sdCfg', type: 'number', min: '1', max: '20', step: '0.5', value: String(media.sdCfg) })),
      ]),
      field(t`负面提示词`, el('textarea', { name: 'sdNegative', rows: 2, spellcheck: 'false', text: media.sdNegative })),
      el('p', { class: 'hint', text: t`名册角色或这张卡设了 LoRA 时，写成 <lora:文件名:强度> 加进提示词（文件要在 WebUI 的 Lora 文件夹里）。提示词写法选「标签」。` }),
    ])
    // This install's own backends: the model to draw with, and what the server says about them.
    const ownParts = own => [
      own.models.length ? field(t`模型`, el('select', { name: `localModel:${own.id}` }, own.models.map(m => option(m.id, m.label, own.model)))) : null,
      own.ready ? null : el('p', { class: 'hint warn', text: own.need }),
      own.hint ? el('p', { class: 'hint', text: own.hint }) : null,
      own.guide ? ownGuide(own) : null,
    ].filter(Boolean)
    const ownBoxes = state.ownBackends.map(own => el('div', { 'data-own': own.id }, ownParts(own)))
    /** How to set one up: open until it can draw, folded after. 重新检查 asks the server again, the rest of the form as it is. */
    function ownGuide(own) {
      const recheck = el('button', { type: 'button', class: 'btn small', text: t`重新检查`, onclick: guard(async () => {
        recheck.disabled = true
        try {
          const view = await api('/api/media/settings')
          state.ownBackends = view.ownBackends ?? state.ownBackends
          const fresh = ownBackend(own.id)
          const box = ownBoxes.find(item => item.dataset.own === own.id)
          if (fresh && box) box.replaceChildren(...ownParts(fresh))
          syncBackend()
          toast(fresh?.ready ? t`可以用了` : fresh?.need || t`还不能用`)
        } finally {
          recheck.disabled = false
        }
      }) })
      const steps = el('ol', { class: 'own-guide' }, own.guide.steps.map(step => el('li', {}, [
        el('span', { text: step.text }),
        step.command ? el('div', { class: 'own-command' }, [
          el('code', { text: step.command }),
          el('button', { type: 'button', class: 'btn ghost small', text: t`复制`, onclick: () => copyCommand(step.command) }),
        ]) : null,
      ].filter(Boolean))))
      const link = own.guide.link ? el('a', { href: own.guide.link.url, target: '_blank', rel: 'noopener noreferrer', text: own.guide.link.label }) : null
      const body = [steps, el('div', { class: 'own-guide-foot' }, [recheck, link].filter(Boolean))]
      return own.ready
        ? el('details', { class: 'own-guide-box' }, [el('summary', { text: t`使用说明` }), ...body])
        : el('div', { class: 'own-guide-box' }, [el('p', { class: 'own-guide-title', text: t`使用说明` }), ...body])
    }
    const syncBackend = () => {
      for (const box of ownBoxes) box.hidden = backend.value !== box.dataset.own
      openaiBox.hidden = backend.value !== 'openai'
      referenceRow.hidden = backend.value !== 'openai'
      geminiBox.hidden = backend.value !== 'gemini'
      comfyBox.hidden = backend.value !== 'comfy'
      sdBox.hidden = backend.value !== 'sdwebui'
      naiBox.hidden = backend.value !== 'novelai'
      readAllowance()
    }
    /** What keeps pictures from being drawn as the form stands, or ''. */
    const imageNeed = () => {
      if (backend.value === 'openai' && !provider.value) return t`没选供应商`
      if (backend.value === 'openai' && !model.value.trim()) return t`没填生图模型`
      if (backend.value === 'gemini' && !geminiProvider.value) return t`没选供应商`
      if (backend.value === 'novelai' && naiRelay() && !naiUrl.value.trim()) return t`没填中转站地址`
      if (backend.value === 'novelai' && !naiKeyKept() && !naiToken.value.trim()) return naiRelay() ? t`没填中转站的 Key` : t`没填令牌`
      if (backend.value === 'comfy' && comfyMode.value === 'simple' && !comfyModel.value.trim()) return t`没选模型`
      if (backend.value === 'comfy' && comfyMode.value !== 'simple' && !workflowInfo.dataset.imported) return t`没导入工作流`
      const own = ownBackend(backend.value)
      if (own && !own.ready) return own.need
      return ''
    }
    backend.onchange = syncBackend
    const referenceRow = el('div', {}, [
      el('label', { class: 'check-row' }, [reference, el('span', { text: t`用这张卡的头像当参考图（走 /images/edits，长相更稳定）` })]),
      field(t`参考图用的模型`, listImageModels(editModel).box, t`有的网关生图和改图是两个模型：grok2api 只有 Web 账号时，2.0 只能生图，改图要用 grok-imagine-image-edit。改图失败时这张会自动不带参考图再画。`),
    ])
    const syncReference = () => { editModel.closest('label').hidden = !reference.checked }
    reference.onchange = syncReference

    // Voice. Three kinds of source, kept apart in every label: the browser's own
    // voices (this device, free), a local voice bridge (TTS models on this
    // machine or the LAN, such as a local voice bridge, or the tavern on a PC), and cloud
    // services (keys, billed per character).
    // Only this machine's own install assumes the xiaoya bridge; elsewhere the browser reads unless a source is set up.
    const xiaoya = document.documentElement.dataset.featureXiaoya !== 'false'
    const choices = voiceChoices({ voiceInfo, browserVoices, media, providers })
    const { sources, external, service, voices, cloud, chinese, groups, known, unset, dialogueDefault } = choices
    const ttsUrl = el('input', { name: 'ttsUrl', value: media.ttsUrl, spellcheck: 'false', placeholder: xiaoya ? '' : t`不用就留空` })
    const ttsStatus = el('span', {
      class: external.ok ? 'hint' : 'hint warn',
      hidden: !service,
      text: external.ok ? t`已连上${external.remote ? t`（经电脑上的酒馆）` : ''}，${voices.length + (external.cloud?.length ?? 0)} 个音色` : external.error,
    })
    const ttsKeyHint = el('span', { class: 'hint tts-key-hint' })
    voiceKeyText(ttsKeyHint, voiceKey)
    const autoRead = el('input', { type: 'checkbox', name: 'autoRead', checked: media.autoRead })
    const voicePicker = (name, value, empty, fallback = '') => voicePickerFrom(choices, { name, value, empty, form, silent: name === 'narratorVoice', fallback })
    const anyCloud = cloud.length || VOICE_SOURCES.some(id => sources[id]?.voices?.length)
    const narratorHint = anyCloud
      ? xiaoya && cloud.length
        ? t`经语音桥接转发的云端音色，用桥接自己「云端 API 设置」里的密钥和模型。云端音色都按字数计费，旁白字多，用本地模型或浏览器音色更省`
        : t`云端音色按字数计费；旁白字多，用本地模型或浏览器音色更省`
      : chinese.length ? t`浏览器音色是这台设备自带的，免费；换一台设备可能没有同一个，会改用它的默认中文音色。` : undefined
    const tagHint = cloud.some(v => v.tags) || sources.fish?.voices?.length || sources.openai?.emotion === 'instruction'
      ? t`回复里 [voice:情绪:台词] 的情绪：Fish 放在台词前当语气标签，gpt-4o-mini-tts 当语气说明，其余音色不读`
      : undefined
    const ttsHint = xiaoya
      ? t`本机填语音桥接的地址（比如 http://127.0.0.1:8765），用它跑的本地 TTS 模型，或它转发的云端音色。手机上没有语音桥接：把电脑上酒馆「设置 → 手机访问」里的链接整条粘贴进来，同一个 Wi-Fi 下借电脑朗读（电脑上的云端密钥留在电脑上）。`
      : t`本机或局域网里跑 TTS 模型的服务（兼容 POST /api/tts 和 GET /api/persona/list）。也可以把另一台电脑上酒馆「设置 → 手机访问」里的链接整条粘贴进来，借那台电脑设好的音色（密钥留在那台电脑上）。`
    const sourceBoxes = voiceSourceBoxes({ media, voiceKeys, providers, sources, form })
    const externalBox = el('details', { class: 'voice-source', open: xiaoya || service }, [
      el('summary', {}, [el('span', { text: xiaoya ? t`${BRIDGE_NAME}（本机 / 电脑上的酒馆）` : t`${BRIDGE_NAME}（高级）` }), sourceState(service ? (external.ok ? 'ok' : 'warn') : 'off', service ? (external.ok ? t`已连上` : t`连不上`) : t`没填`)]),
      field(t`桥接地址`, ttsUrl, ttsHint),
      ttsStatus,
      ttsKeyHint,
    ])
    const browserLine = el('p', {
      class: 'hint',
      text: speech
        ? t`免费、不用设置：这台设备有 ${chinese.length} 个中文音色。`
        : t`这个浏览器不能朗读：设一个云端服务或本地语音桥接，或者换 Edge / Chrome 打开。`,
    })
    // The 朗读来源 page: cloud services first (the most natural voices), this device's own, then a local bridge.
    const sourceGroup = (title, note, boxes) =>
      el('section', { class: 'voice-group' }, [el('h4', { class: 'voice-group-title' }, [title, el('span', { text: note })]), ...boxes])
    const voiceSourceSections = [
      sourceGroup(t`云端服务`, t`要密钥，按字数计费`, sourceBoxes),
      sourceGroup(t`浏览器`, t`这台设备自带，免费`, [browserLine]),
      sourceGroup(BRIDGE_NAME, t`本机或局域网里的 TTS 模型，不经过云端`, [externalBox]),
    ]
    /** Nothing but the browser to read with, as saved: the 朗读来源 row asks to be opened. */
    const voiceNeed = () => {
      const bridgeSet = Boolean(form.elements.ttsUrl?.value.trim())
      if (VOICE_SOURCES.some(id => sources[id]?.configured) || (bridgeSet && external.ok)) return ''
      return bridgeSet ? t`${BRIDGE_NAME}没开` : t`还没设朗读服务`
    }
    const dictation = dictationParts({ media, providers, form })

    // The dialog as a menu (web/menu.js): 配图 and 朗读, each with what every card
    // shares first (how pictures are drawn, where voices come from), then this
    // card's own settings.
    const openChat = getChat()?.cardId === formCardId() ? getChat() : null
    const charName = state.formCard?.name ?? openChat?.names?.char ?? ''
    const voiceText = new Map(groups.flatMap(([, list]) => list))
    const voiceName = (value, empty) => (value ? voiceText.get(value) ?? value.replace(BROWSER, '') : empty)
    const roster = card ? rosterEditor(card, loraInfo, openChat?.names?.user ?? '') : null
    if (roster) roster.open = true
    // The card's 画风, a 画风预设 to fill it with, and its own 写提示词的额外要求.
    const styleBox = el('textarea', { name: 'style', rows: 2, text: card?.style ?? '', placeholder: t`例如 anime style, delicate lineart, soft cel shading, soft lighting` })
    // 我的画风 (all cards share them) after the built-in ones: `my:<id>`.
    const myStyles = () => state.settings?.styleLibrary ?? []
    const myStyleOf = (words, negative) => myStyles().find(item => item.style === words.trim() && (!negative || item.negative === negative.trim())) ?? null
    const pickNow = (words, negative) => {
      const mine = myStyleOf(words, negative)
      return mine ? `my:${mine.id}` : stylePresetOf(words)?.id ?? ''
    }
    const stylePick = el('select')
    // At first from the card; after 我的画风 changed, from the form as it is now.
    const fillStylePick = (words = styleBox.value, negative = form.elements.styleNegative?.value ?? '') => {
      const now = pickNow(words, negative)
      stylePick.replaceChildren(...[
        option('', t`自己写`, now),
        el('optgroup', { label: t`内置画风` }, STYLE_PRESETS.map(preset => option(preset.id, STYLE_PRESET_NAMES[preset.id], now))),
        myStyles().length ? el('optgroup', { label: t`我的画风` }, myStyles().map(item => option(`my:${item.id}`, item.name, now))) : null,
      ].filter(Boolean))
    }
    fillStylePick(card?.style ?? '', card?.styleNegative ?? '')
    const cardRules = rulesField('cardPromptRules', card?.promptRules ?? '', RULES_MAX.card, t`例如：她总戴着红色发带；故事在下雨的江南小镇，画面多用青灰色`)
    const presetWords = preset => (promptStyle.value === 'tags' ? preset.tags : preset.natural)
    const setStyle = words => {
      styleBox.value = words
      styleBox.dispatchEvent(new Event('input', { bubbles: true }))
    }
    stylePick.onchange = () => {
      const mine = myStyles().find(item => `my:${item.id}` === stylePick.value)
      if (mine) {
        // Its negative comes along, or clears what a 画风预设 or another of mine put there.
        const negative = form.elements.styleNegative
        const known = value => STYLE_PRESETS.some(item => item.negative === value) || myStyles().some(item => item.negative === value)
        if (negative && (mine.negative || !negative.value.trim() || known(negative.value.trim()))) negative.value = mine.negative
        setStyle(mine.style)
        return
      }
      const preset = STYLE_PRESETS.find(item => item.id === stylePick.value)
      if (!preset) return
      // A 画风负面 the user wrote stays; an empty one or another preset's takes this one's.
      const negative = form.elements.styleNegative
      if (negative && (!negative.value.trim() || STYLE_PRESETS.some(item => item.negative === negative.value.trim()))) negative.value = preset.negative
      setStyle(presetWords(preset))
    }
    styleBox.addEventListener('input', () => {
      stylePick.value = pickNow(styleBox.value, form.elements.styleNegative?.value ?? '')
    })
    // This card's 画风 into 我的画风, for the other cards to pick.
    const keepStyle = guard(async () => {
      const style = styleBox.value.trim()
      const negative = form.elements.styleNegative?.value.trim() ?? ''
      if (!style && !negative) throw new Error(t`先写好画风再存`)
      const name = prompt(t`给这个画风起个名字`, charName ? t`${charName}的画风` : '')?.trim()
      if (!name) return
      await putStyles({ styleLibrary: [...myStyles(), { name, style, negative }] }, t`已存进「我的画风」：${name}`)
      stylePick.value = pickNow(style, negative)
    })
    // A preset's words follow the 提示词写法: tags for tag prompts, a phrase for sentences.
    promptStyle.addEventListener('change', () => {
      const preset = stylePresetOf(styleBox.value)
      if (preset && styleBox.value.trim() !== presetWords(preset)) setStyle(presetWords(preset))
    })
    const shared = (feature, rest) => ({ look: 'shared', tag: t`所有卡通用`, crumb: t`${feature} · 所有卡通用`, ...rest })
    const own = (feature, rest) => ({ look: 'own', crumb: `${feature} · ${charName || t`这张卡`}`, ...rest })

    // 生图方案: ways of drawing saved under a name (a provider, its model and the options), one tap to switch.
    const presetBox = el('div', { class: 'image-presets' })
    const putPresets = async (list, note) => {
      const view = await api('/api/media/settings', { method: 'PUT', body: { imagePresets: list } })
      state.settings = view.media
      announceSettings()
      toast(note, 2000)
      renderPresets()
      settingsMenu.refresh()
    }
    const usePreset = guard(async preset => {
      if (settingsMenu.dirty && !confirm(t`有改动还没保存。换方案会丢掉这些改动，继续吗？`)) return
      const view = await api('/api/media/settings', { method: 'PUT', body: imagePresetChange(preset) })
      state.settings = view.media
      announceSettings()
      toast(t`已换成「${preset.name}」`, 2000)
      settingsMenu.markClean()
      // 正在用 moves at once: the whole form is drawn again only once its lists are read (the LoRA list asks
      // ComfyUI, which can take seconds to give up on an address that is off; a phone waits for its voices).
      renderPresets()
      settingsMenu.refresh()
      await openSettings()
    })
    const saveCurrent = guard(async () => {
      // What the form shows is what goes in: saved first.
      if (settingsMenu.dirty) {
        await save(form, Boolean(card))
        if (settingsMenu.dirty) return
      }
      const media = state.settings ?? {}
      const name = prompt(t`给这个方案起个名字`, presetLabel(media, providers, state.ownBackends).slice(0, 40))?.trim()
      if (!name) return
      await putPresets([...(media.imagePresets ?? []), { name, settings: imagePresetOf(media) }], t`已存成方案「${name}」`)
    })
    const renamePreset = guard(async preset => {
      const name = prompt(t`方案的新名字`, preset.name)?.trim()
      if (!name || name === preset.name) return
      await putPresets(state.settings.imagePresets.map(p => (p.id === preset.id ? { ...p, name } : p)), t`已改名`)
    })
    const dropPreset = guard(async preset => {
      if (!confirm(t`删掉方案「${preset.name}」？现在的设置不变。`)) return
      await putPresets(state.settings.imagePresets.filter(p => p.id !== preset.id), t`已删掉`)
    })
    const updatePreset = guard(async preset => {
      if (settingsMenu.dirty) {
        await save(form, Boolean(card))
        if (settingsMenu.dirty) return
      }
      await putPresets(state.settings.imagePresets.map(p => (p.id === preset.id ? { ...p, settings: imagePresetOf(state.settings) } : p)), t`已用现在的设置更新「${preset.name}」`)
    })
    function renderPresets() {
      const media = state.settings ?? {}
      const list = media.imagePresets ?? []
      const now = currentImagePreset(media)
      const small = (text, onclick, title = '') => el('button', { type: 'button', class: 'btn small ghost', text, title, onclick })
      presetBox.replaceChildren(
        ...(list.length
          ? list.map(preset => el('div', { class: `image-preset${preset.id === now?.id ? ' on' : ''}` }, [
              el('div', { class: 'image-preset-text' }, [el('b', { text: preset.name }), el('span', { class: 'hint', text: presetLabel(preset.settings, providers, state.ownBackends) })]),
              el('div', { class: 'image-preset-tools' }, [
                preset.id === now?.id ? el('span', { class: 'chip', text: t`正在用` }) : el('button', { type: 'button', class: 'btn small', text: t`换成这个`, onclick: () => usePreset(preset) }),
                preset.id === now?.id ? null : small(t`用现在的覆盖`, () => updatePreset(preset), t`把现在的画图设置存进这个方案，替换它原来的`),
                small(t`改名`, () => renamePreset(preset)),
                small(t`删除`, () => dropPreset(preset)),
              ].filter(Boolean)),
            ]))
          : [el('p', { class: 'hint', text: t`还没有方案。在「画图方式」里设好一种（供应商、模型、画幅这些），回来点「把现在的设置存成方案」；设好另一种再存一个，以后一点就换过去，不用重新填。` })]),
        el('div', { class: 'row' }, [el('button', { type: 'button', class: 'btn small', text: t`把现在的设置存成方案`, onclick: saveCurrent })]),
        el('p', { class: 'hint', text: t`方案记的是画图方式、供应商、模型、画幅和各家的选项；用导入的 ComfyUI 工作流画的方案连工作流一起记，换方案时工作流跟着换。NovelAI 的方案也记连官方还是哪个中转站，每个地址的令牌或 Key 各存一份，换方案时跟着换。供应商的密钥只有一份，各方案共用。视觉小说里的「配图 ▾」也能换。` }),
      )
    }
    renderPresets()

    // 我的画风: 画师串 and the like kept once for all cards. A card picks one in 画风与 LoRA; a card with no 画风 of its
    // own is drawn with the 默认 one. Saved as soon as changed (the list), like the 生图方案.
    const styleLibraryBox = el('div', { class: 'image-presets style-library' })
    const putStyles = async (changes, note) => {
      const view = await api('/api/media/settings', { method: 'PUT', body: changes })
      state.settings = view.media
      announceSettings()
      if (note) toast(note, 2000)
      renderStyles()
      fillStylePick()
      settingsMenu.refresh()
    }
    const styleDraft = {
      name: el('input', { placeholder: t`名字，例如 厚涂画师串`, maxlength: '40' }),
      style: el('textarea', { rows: 2, spellcheck: 'false', placeholder: t`画师串或画风词，例如 artist:xxx, artist:yyy, masterpiece` }),
      negative: el('input', { spellcheck: 'false', placeholder: t`画风负面，可不填，例如 realistic, 3d` }),
    }
    const addStyle = guard(async () => {
      const [name, style, negative] = ['name', 'style', 'negative'].map(key => styleDraft[key].value.trim())
      if (!name) throw new Error(t`先给画风起个名字`)
      if (!style && !negative) throw new Error(t`画风和画风负面至少写一个`)
      await putStyles({ styleLibrary: [...myStyles(), { name, style, negative }] }, t`已加进「我的画风」：${name}`)
      for (const box of Object.values(styleDraft)) box.value = ''
    })
    const editStyle = guard(async item => {
      const name = prompt(t`名字`, item.name)?.trim()
      if (!name) return
      const style = prompt(t`画风（画师串）`, item.style)
      if (style === null) return
      const negative = prompt(t`画风负面`, item.negative)
      if (negative === null) return
      // Both empty, it would be dropped from the list on saving.
      if (!style.trim() && !negative.trim()) throw new Error(t`画风和画风负面至少写一个`)
      await putStyles({ styleLibrary: myStyles().map(other => (other.id === item.id ? { ...other, name, style, negative } : other)) }, t`已改好「${name}」`)
    })
    const dropStyle = guard(async item => {
      if (!confirm(t`从「我的画风」里删掉「${item.name}」？已经用了它的卡不受影响。`)) return
      await putStyles({ styleLibrary: myStyles().filter(other => other.id !== item.id) }, t`已删掉`)
    })
    const setDefaultStyle = guard(async id => putStyles({ defaultStyle: id }, id ? t`没写画风的卡都用「${myStyles().find(item => item.id === id)?.name}」` : t`没写画风的卡不再加画风`))
    function renderStyles() {
      const list = myStyles()
      const now = state.settings?.defaultStyle ?? ''
      const small = (text, onclick, title = '') => el('button', { type: 'button', class: 'btn small ghost', text, title, onclick })
      styleLibraryBox.replaceChildren(
        ...(list.length
          ? list.map(item => el('div', { class: `image-preset${item.id === now ? ' on' : ''}` }, [
              el('div', { class: 'image-preset-text' }, [el('b', { text: item.name }), el('span', { class: 'hint', text: [item.style, item.negative && t`负面：${item.negative}`].filter(Boolean).join(' · ').slice(0, 160) })]),
              el('div', { class: 'image-preset-tools' }, [
                item.id === now ? el('span', { class: 'chip', text: t`默认` }) : small(t`设为默认`, () => setDefaultStyle(item.id), t`没写画风的卡都用这个`),
                item.id === now ? small(t`取消默认`, () => setDefaultStyle('')) : null,
                small(t`修改`, () => editStyle(item)),
                small(t`删除`, () => dropStyle(item)),
              ].filter(Boolean)),
            ]))
          : [el('p', { class: 'hint', text: t`还没有。常用的画师串在这里存一次，每张卡的「画风与 LoRA」里就能直接选，不用每张卡再填一遍。` })]),
        el('div', { class: 'style-draft' }, [styleDraft.name, styleDraft.style, styleDraft.negative, el('div', { class: 'row' }, [el('button', { type: 'button', class: 'btn small', text: t`加进我的画风`, onclick: addStyle })])]),
        el('p', { class: 'hint', text: t`设成「默认」的，用在自己没写画风的卡上（画风和画风负面都空着的卡）；卡里写了画风就用卡自己的。也可以在一张卡的「画风与 LoRA」里点「存进我的画风」。` }),
      )
    }
    renderStyles()

    const sections = [
      // 图库 (角色卡 → 图库), from here too: another window.
      openGallery ? shared(t`配图`, { id: 'gallery', title: t`图库`, summary: () => t`所有卡和对话里的图：配图、CG、背景、立绘，选好后批量导出或删除`, action: () => openGallery() }) : null,
      shared(t`配图`, {
        id: 'image-presets',
        title: t`生图方案`,
        summary: () => {
          const list = state.settings?.imagePresets ?? []
          if (!list.length) return t`先在上面设好画图方式，再把它存成方案，几种之间一点就换`
          const now = currentImagePreset(state.settings)
          return now ? t`正在用「${now.name}」 · 共 ${list.length} 个` : t`现在的设置没存成方案 · 共 ${list.length} 个`
        },
        body: [presetBox],
      }),
      shared(t`配图`, {
        id: 'image',
        title: t`画图方式`,
        // First set up, then saved as 生图方案 (the row under it): this is the one to open first.
        lead: true,
        summary: () => {
          if (imageNeed()) return t`还没设好，现在画不了图：点这里选画图方式，填好供应商或令牌`
          const ownModel = form.elements[`localModel:${backend.value}`]?.selectedOptions[0]?.text
          const modelText = { novelai: naiModel.selectedOptions[0]?.text.split(t`（`)[0], openai: model.value, gemini: geminiModel.value }[backend.value] ?? ownModel
          const sizeText = sizeMode.value === 'auto' ? '' : sizeMode.selectedOptions[0]?.text
          const method = backend.value === 'novelai' && naiRelay() ? t`NovelAI（第三方中转）` : (IMAGE_BACKEND_TEXT[backend.value] ?? ownBackend(backend.value)?.name)
          return [method, modelText, SHAPES.find(([value]) => value === size.value)?.[1], sizeText].filter(Boolean).join(' · ')
        },
        status: () => {
          const need = imageNeed()
          return need ? ['need', need] : null
        },
        body: [
          el('div', { class: 'grid' }, [
            field(t`画图用`, backend),
            field(t`画幅`, size, t`每轮配图画成的形状。立绘和人设图总是竖图，背景总是横图，头像是方图。`),
            field(t`尺寸`, sizeMode, t`按画图方式：图片接口 1024×1024 / 1024×1536 / 1536×1024，Gemini 1:1 / 2:3 / 3:2，ComfyUI、SD WebUI 和 NovelAI 1024×1024 / 832×1216 / 1216×832。都在 1MP 以内：哪种方式都画后面这三种，按像素收费的中转更省。`),
          ]),
          customSizes,
          openaiBox,
          referenceRow,
          geminiBox,
          comfyBox,
          sdBox,
          naiBox,
          ...ownBoxes,
          field(t`配图放在`, picturePlace, t`画的那一句下面：写提示词的模型照抄一句原文，图就插在那一段后面；找不到那句话的（照抄错了、卡的界面里）和以前画的仍放在末尾。`),
          field(t`重画后留几张旧图`, drawHistory, t`配图、人设图、立绘和表情、场景、头像重画或换图后，每处留最近这么多张旧图，点一张就能换回来；再多的从最旧的删。调小了，每处下次重画时删到这个数。旧图不随对话包和角色卡导出。`),
        ],
      }),
      shared(t`配图`, {
        id: 'prompt',
        title: t`画面提示词`,
        summary: () =>
          [
            promptSource.value === 'chat' ? t`接着对话写` : helper.selectedOptions[0]?.text.split(' · ').at(-1),
            promptStyle.selectedOptions[0]?.text.split(t`（`)[0],
            promptDetail.selectedOptions[0]?.text,
            Number(imageCount.value) > 1 ? t`一次 ${imageCount.value} 张` : '',
            promptRules.box.value.trim() ? t`有额外要求` : '',
          ]
            .filter(Boolean)
            .join(' · '),
        body: [
          field(t`画面提示词怎么写`, promptSource, t`「接着对话写」把固定前缀和这段对话原样发给写这段剧情的模型，再追加一句要提示词：几乎全部命中缓存，人物现在穿什么、在哪都对得上，但用的是对话模型的价格和速度。` + (document.documentElement.dataset.edition === 'personal' ? t`订阅模型写的剧情借不了，会自动改用辅助模型。` : '')),
          el('div', { class: 'grid' }, [
            field(t`辅助模型`, helper, helperChoices.length ? '' : t`还没有供应商的模型`),
            field(t`提示词写法`, promptStyle),
            field(t`详细程度`, promptDetail),
            field(t`一次画几张`, imageCount),
          ]),
          el('p', { class: 'hint', text: t`详细程度：简洁几十个词，只写人、动作、地点和景别；标准六十到一百词；详细一百多词，写满衣服细节、手、背景物件和光线；「不截断」更长，模型写多少用多少，这两档适合 Flux、Krea 2、gpt-image 这类读句子的模型。标签太多 SD 系反而容易乱，一般用标准。` }),
          el('p', { class: 'hint', text: t`一次画几张：一条回复一次写几段提示词，画不同的瞬间或机位，一张一张地画，每张放在自己那一句下面；自动配图也按这个数。每张都算一次生图，视觉小说里的「画 CG」始终一张。` }),
          field(t`写提示词的额外要求（所有卡通用）`, promptRules.box, t`写给写提示词的模型看：用什么词、先写什么、什么不要写，和默认写法不一样的地方以这里为准。也可以从 .md / .txt 读入，比如别人分享的生图提示词 skill。只用于对话配图；每张卡还能在「画风与 LoRA」里再加。`),
          promptRules.tools,
        ],
      }),
      shared(t`配图`, {
        id: 'style-library',
        title: t`我的画风`,
        summary: () => {
          const list = myStyles()
          if (!list.length) return t`常用的画师串存一次，每张卡直接选`
          const fallback = list.find(item => item.id === state.settings?.defaultStyle)
          return [t`${list.length} 个`, fallback ? t`默认「${fallback.name}」` : ''].filter(Boolean).join(' · ')
        },
        body: [styleLibraryBox],
      }),
      card && own(t`配图`, {
        id: 'card-style',
        title: t`画风与 LoRA`,
        summary: () => {
          const style = form.elements.style?.value.trim() ?? ''
          const loras = readLoras(form).map(item => item.lora.replace(/^.*[\\/]/, '').replace(/\.(safetensors|pt|ckpt)$/i, ''))
          const preset = stylePresetOf(style)
          const mine = myStyleOf(style, form.elements.styleNegative?.value ?? '')
          const styleText = mine ? mine.name : preset ? STYLE_PRESET_NAMES[preset.id] : style.length > 28 ? `${style.slice(0, 28)}…` : style
          const fallback = myStyles().find(item => item.id === state.settings?.defaultStyle)
          return [style ? t`画风：${styleText}` : fallback && !form.elements.styleNegative?.value.trim() ? t`用默认画风「${fallback.name}」` : t`还没写画风`, loras.length ? t`LoRA：${loras.join(t`、`)}` : '', cardRules.box.value.trim() ? t`有额外要求` : ''].filter(Boolean).join(' · ')
        },
        body: [
          field(t`画风预设`, stylePick, t`选一个就把下面的画风换成它的词（内置的照「提示词写法」用标签或句子），画风负面空着时也填上；换完还能改，自己写的画风照样用。「我的画风」在所有卡通用的「我的画风」里管理。`),
          field(t`画风（写进画面提示词；人设图、立绘也加，NovelAI、ComfyUI、SD WebUI 每张都加）`, styleBox),
          el('div', { class: 'row', style: 'margin: -4px 0 14px' }, [el('button', { type: 'button', class: 'btn small', text: t`存进我的画风`, title: t`把这张卡的画风和画风负面存成一条，别的卡也能选`, onclick: keepStyle })]),
          field(t`画风负面（加在负面提示词后面：NovelAI、ComfyUI、SD WebUI）`, el('input', { name: 'styleNegative', value: card.styleNegative ?? '', placeholder: t`例如 realistic, 3d, chibi` })),
          field(t`这张卡写提示词的额外要求（加在所有卡通用的后面）`, cardRules.box),
          cardRules.tools,
          loraList(card, loraInfo),
        ],
      }),
      card && own(t`配图`, {
        id: 'roster',
        title: t`角色名册`,
        summary: () => {
          const names = [...form.querySelectorAll('.roster-entry [data-field="name"]')].map(input => input.value.trim()).filter(Boolean)
          if (!names.length) return t`还没建：多角色卡画图时，每个人的长相固定、不串脸`
          return t`${names.length} 人：${names.slice(0, 4).join(t`、`)}${names.length > 4 ? '…' : ''}`
        },
        body: [roster],
      }),
      shared(t`朗读`, {
        id: 'voice',
        title: t`朗读来源`,
        summary: () => {
          if (voiceNeed()) return speech ? t`现在只能用浏览器音色：设一个云端服务（Fish Audio、MiniMax、MOSS、通义千问、Gemini 或供应商的朗读接口），声音自然得多` : t`还没有能用的音色：点这里设一个云端服务`
          const parts = []
          for (const id of VOICE_SOURCES) if (sources[id]?.configured) parts.push(t`${sources[id].label} ${sources[id].voices.length} 个音色`)
          if (speech) parts.push(t`浏览器 ${chinese.length} 个音色`)
          if (form.elements.ttsUrl?.value.trim() && external.ok) parts.push(t`${BRIDGE_NAME} ${voices.length + cloud.length} 个音色`)
          return parts.join(' · ')
        },
        status: () => {
          const need = voiceNeed()
          if (need) return ['need', need]
          return form.elements.ttsUrl?.value.trim() && !external.ok ? ['warn', t`${BRIDGE_NAME}没开`] : null
        },
        body: voiceSourceSections,
      }),
      // A server from before it keeps no default: no row until it restarts.
      'defaultVoice' in media && shared(t`朗读`, {
        id: 'default-voice',
        title: t`默认对白音色`,
        summary: () => {
          const voice = form.elements.defaultVoice?.value
          return voice ? voiceName(voice, '') : t`还没选：没选对白音色的卡用${unset}读`
        },
        status: () => {
          const voice = form.elements.defaultVoice?.value
          return voice && !known.has(voice) ? ['warn', t`音色不在了`] : null
        },
        body: [
          field(t`默认对白音色`, voicePicker('defaultVoice', media.defaultVoice, unset), t`没选对白音色的卡都用它读；卡和角色自己选的音色不受影响。`),
          el('div', { class: 'row voice-actions' }, [
            el('button', {
              type: 'button', class: 'btn small', text: t`拉取音色并选择…`, title: t`读一次各个来源的音色，包括账户里自己克隆或设计的，再选一个`,
              onclick: guard(async () => {
                if (settingsMenu.dirty) throw new Error(t`有改动还没保存：先点「保存」，再拉取音色`)
                await chooseDefaultVoice({ asking: false })
              }),
            }),
          ]),
        ],
      }),
      card && own(t`朗读`, {
        id: 'card-voice',
        title: t`音色`,
        summary: () => {
          const own = card.roster.filter(entry => form.elements[`castVoice:${entry.id}`]?.value).length
          return t`对白：${voiceName(form.elements.voice?.value, dialogueDefault)} · 旁白：${voiceName(form.elements.narratorVoice?.value, t`不读`)}${own ? t` · ${own} 个角色有自己的音色` : ''}`
        },
        status: () => {
          const voice = form.elements.voice?.value ?? ''
          // A card without a voice reads with the local bridge's current one.
          if (!voice && !media.defaultVoice && service && !external.ok) return ['warn', t`默认走${BRIDGE_NAME}，没开`]
          if (voice && !known.has(voice)) return ['warn', t`音色不在了`]
          return null
        },
        body: [
          el('div', { class: 'grid' }, [
            field(t`对白音色`, voicePicker('voice', card.voice, dialogueDefault, media.defaultVoice), tagHint),
            field(t`旁白音色`, voicePicker('narratorVoice', card.narratorVoice, t`不读旁白`), narratorHint),
          ]),
          el('p', { class: 'hint', text: t`没选对白音色时，用${media.defaultVoice ? t`默认对白音色` : service ? t`${BRIDGE_NAME}当前的音色` : t`浏览器默认的中文音色`}读。选了哪个来源的音色，就只用那个来源，别的来源开没开都不影响。` }),
          ...castVoiceBlock(card.roster, choices, form, () => settingsMenu.show('roster', 'forward'), null, () => form.elements.voice?.value || media.defaultVoice),
        ],
      }),
      shared(t`语音输入`, { id: 'stt', title: t`录音交给谁转写`, summary: dictation.summary, status: dictation.status, body: dictation.body }),
    ].filter(Boolean)

    const who = () => (card ? whoLine(el, { cardId: formCardId(), name: charName, note: t`这张卡自己的` }) : el('p', { class: 'menu-who none', text: t`选一张角色卡后，这里可以给它单独设置。` }))
    const switchRow = (input, text, hint) => {
      input.classList.add('switch')
      return el('label', { class: 'menu-switch', title: hint }, [el('span', { text }), input])
    }
    settingsMenu.mount({
      panels: [
        { id: 'image', title: t`配图`, icon: MENU_ICONS.picture, aside: switchRow(autoImage, t`新回复自动配图`, t`每轮多一次辅助模型调用和一次生图`), rows: ['image', 'image-presets', 'prompt', 'style-library', openGallery ? 'gallery' : null, who(), 'card-style', 'roster'].filter(Boolean) },
        { id: 'voice', title: t`朗读`, icon: MENU_ICONS.voice, aside: switchRow(autoRead, t`新回复自动朗读`), rows: ['voice', 'default-voice', who(), 'card-voice'] },
        { id: 'stt', title: t`语音输入`, icon: MENU_ICONS.mic, rows: ['stt'] },
      ],
      sections,
      note: t`配图和朗读都是点了才做，不进模型的上下文，也不影响缓存。`,
      footStart: [el('button', { type: 'button', class: 'btn ghost', text: t`管理供应商`, onclick: () => openProviders() })],
      save: { text: t`保存`, onClick: () => save(form, Boolean(card)) },
    })
    syncBackend()
    syncReference()
  }

  // ─── Voice choices: what a card or a cast member can be read in ────────

  /**
   * The voices to pick from, grouped: the local bridge's model voices, cloud
   * voices it relays by name, this tavern's own cloud services, then this
   * device's browser voices.
   */
  function voiceChoices({ voiceInfo, browserVoices = [], media, providers = [] }) {
    const sources = Object.fromEntries((voiceInfo?.sources ?? []).map(s => [s.id, s]))
    const external = sources.bridge ?? { ok: true, configured: false, voices: [], cloud: [], current: null }
    const service = Boolean(media?.ttsUrl)
    const voices = external.voices ?? []
    const cloud = external.cloud ?? []
    const chinese = browserVoices.filter(v => /^zh/i.test(v.lang))
    const browserLabel = v => `${v.name.replace(/^Microsoft /, '')}${v.localService ? '' : t`（在线）`}`
    const ownGroup = id => {
      const source = sources[id]
      if (!source?.voices?.length) return null
      const provider = id === 'openai' ? providers.find(p => p.id === media?.ttsProvider)?.name ?? '' : ''
      return [t`云端服务 · ${provider || source.label} · ${source.model}（按字数计费）`, source.voices.map(v => [v.ref, v.label])]
    }
    // As 朗读来源 lists them: cloud services, this device's browser voices, then the local bridge.
    const groups = [
      ...VOICE_SOURCES.map(ownGroup),
      chinese.length ? [t`浏览器 · 这台设备自带的音色（免费）`, chinese.map(v => [`${BROWSER}${v.name}`, browserLabel(v)])] : null,
      voices.length ? [t`${BRIDGE_NAME} · 本地模型音色`, voices.map(v => [v, v])] : null,
      cloud.length ? [t`${BRIDGE_NAME} · 经它转发的云端音色（按字数计费）`, cloud.map(v => [v.name, t`${v.label}（${v.provider.replace(/ · 云端$/, '')} · ${v.model}）`])] : null,
    ].filter(Boolean)
    const known = new Set(groups.flatMap(([, list]) => list.map(([value]) => value)))
    // What reads with nothing chosen at all, and with no dialogue voice on the card.
    const unset = service ? t`${BRIDGE_NAME}当前的音色${external.current ? t`（${external.current}）` : ''}` : t`浏览器默认中文音色`
    const labels = new Map(groups.flatMap(([, list]) => list))
    const defaultVoice = media?.defaultVoice ?? ''
    const dialogueDefault = defaultVoice ? t`默认对白音色（${labels.get(defaultVoice) ?? defaultVoice.replace(BROWSER, '')}）` : unset
    return { sources, external, service, voices, cloud, chinese, groups, known, unset, dialogueDefault }
  }

  function voiceSelectFrom({ groups, known }, { name, value, empty }) {
    const option = (v, text) => el('option', { value: v, text, selected: v === value })
    const missing = v => (v.startsWith(BROWSER) ? t`${v.slice(BROWSER.length)}（这台设备没有，用默认中文音色）` : t`${v}（现在没有）`)
    return el('select', { name }, [
      option('', empty),
      ...(groups.length > 1
        ? groups.map(([label, list]) => el('optgroup', { label }, list.map(([v, text]) => option(v, text))))
        : groups.flatMap(([, list]) => list.map(([v, text]) => option(v, text)))),
      value && !known.has(value) ? option(value, missing(value)) : null,
    ].filter(Boolean))
  }

  /**
   * A voice picker with its own 试听; onChange(value) once one is picked.
   * @param fallback - what 试听 reads with while nothing is picked: a voice, or a function that gives one.
   */
  function voicePickerFrom(choices, { name, value, empty, form, silent = false, onChange = null, fallback = '', gain = null }) {
    const select = voiceSelectFrom(choices, { name, value, empty })
    if (onChange) select.addEventListener('change', () => onChange(select.value))
    const listen = el('button', { type: 'button', class: 'btn small', text: t`试听`, title: t`用这个音色读一句示例（没保存的设置也算）` })
    listen.onclick = () => previewVoice(listen, { voice: select.value || (typeof fallback === 'function' ? fallback() : fallback) || '', form, silent, gain: gain?.() ?? 1 })
    return el('span', { class: 'select-with-action' }, [select, listen])
  }

  /**
   * 角色各自的音色: a picker for each one in the cast ('' = the card's dialogue voice).
   * @param toRoster - opens 角色名册, for a card without a cast.
   * @param onChange - (entry, voice) once one is picked.
   * @param fallback - the dialogue voice, for 试听 with no voice of their own.
   * @param onVolume - (entry, 音量 in percent) once the slider is let go.
   * @param onTone - (entry, 默认语气) once it has been typed.
   */
  function castVoiceBlock(roster, choices, form, toRoster, onChange = null, fallback = '', onVolume = null, onTone = null) {
    const rows = roster.map(entry => {
      const volume = el('input', { type: 'range', name: `castVolume:${entry.id}`, min: 25, max: 200, step: 5, value: entry.volume ?? 100, 'aria-label': t`${entry.name}的音量` })
      const shown = el('span', { class: 'cast-volume-value', text: `${volume.value}%` })
      volume.addEventListener('input', () => { shown.textContent = `${volume.value}%` })
      if (onVolume) volume.addEventListener('change', () => onVolume(entry, Number(volume.value)))
      const tone = el('input', { type: 'text', name: `castTone:${entry.id}`, value: entry.tone ?? '', maxlength: 40, placeholder: t`默认语气，比如：拖长尾音，像在逗弄猎物`, 'aria-label': t`${entry.name}的默认语气` })
      if (onTone) tone.addEventListener('change', () => onTone(entry, tone.value.trim()))
      return el('label', { class: 'cast-voice' }, [
        el('span', { class: 'cast-voice-name', text: entry.player ? t`${entry.name}（主角）` : entry.name }),
        voicePickerFrom(choices, { name: `castVoice:${entry.id}`, value: entry.voice ?? '', empty: t`同对白音色`, form, fallback, onChange: onChange && (value => onChange(entry, value)), gain: () => Number(volume.value) / 100 }),
        el('span', { class: 'cast-volume', title: t`这个人的音量：各个音色先自动拉到差不多响，再按这里调` }, [el('span', { class: 'cast-volume-label', text: t`音量` }), volume, shown]),
        el('span', { class: 'cast-tone', title: t`回复里这句没写语气（[voice:语气:台词]）时，就照这里说；写了的照回复。Fish 当语气标签，gpt-4o-mini-tts 当语气说明，其余音色不读` }, [el('span', { class: 'cast-volume-label', text: t`语气` }), tone]),
      ])
    })
    return [
      el('h4', { class: 'cast-voice-title', text: t`角色各自的音色` }),
      ...(rows.length
        ? [el('div', { class: 'cast-voices' }, rows), el('p', { class: 'hint', text: t`说话的人在角色名册里，就用自己的音色；没选的、猜不出是谁的，用对白音色。视觉小说模式按每句的说话人读，普通模式点「朗读」或点一句对白也一样。` }), el('p', { class: 'hint', text: t`各个音色读出来会先自动拉到差不多响；谁还嫌大声或小声，拖名字下面的音量。「语气」写这个人平常怎么说话，回复里没标语气的台词就照它念。` })]
        : [el('p', { class: 'hint', text: t`先在角色名册里添加角色（「让辅助模型起草」最快），保存后就能给每个人选音色。` }), toRoster ? el('button', { type: 'button', class: 'btn small', 'data-settings': '', text: t`去角色名册`, onclick: toRoster }) : null]),
    ].filter(Boolean)
  }

  // ─── Quick settings (the visual novel mode's 朗读 / 配图 menus) ─────────

  /**
   * The few settings that matter while playing, into `box`: saved as soon as
   * one changes. 更多 opens the settings window on that page.
   * @param kind - 'voice' (this card's voices, the cast's, the voice models) or
   *   'image' (how pictures are drawn, the model, the shape).
   */
  async function fillQuick(box, kind) {
    const option = (value, text, selected) => el('option', { value, text, selected: value === selected })
    const row = (label, control, hint) => el('label', { class: 'quick-row' }, [el('span', { class: 'quick-label', text: label }), control, hint ? el('span', { class: 'hint', text: hint }) : null])
    // data-settings: the menu it sits in closes as the window opens.
    const more = (text, section) => el('button', { type: 'button', class: 'btn small ghost', 'data-settings': '', text, onclick: () => openSettings(section) })
    const redraw = () => fillQuick(box, kind)
    // A model changes what there is to pick: draw the menu again.
    const saveMedia = (patch, again = false) => guard(async () => {
      const view = await api('/api/media/settings', { method: 'PUT', body: patch })
      state.settings = view.media
      state.ownBackends = view.ownBackends ?? state.ownBackends
      toast(t`已保存`, 1500)
      if (again) redraw()
    })()
    box.replaceChildren(el('p', { class: 'hint', text: t`读取中…` }))
    if (!state.settings) await loadSettings()
    const media = state.settings ?? {}

    if (kind === 'image') {
      const backend = el('select', { onchange: () => saveMedia({ imageBackend: backend.value }, true) }, [...imageBackends(), ...state.ownBackends.map(own => [own.id, own.name])].map(([id, text]) => option(id, text, media.imageBackend)))
      const own = ownBackend(media.imageBackend)
      const ownModel = own?.models.length ? el('select', { onchange: () => saveMedia({ localModels: { [own.id]: ownModel.value } }) }, own.models.map(m => option(m.id, m.label, own.model))) : null
      const geminiModel = el('input', { value: media.geminiImageModel ?? '', spellcheck: 'false', onchange: () => saveMedia({ geminiImageModel: geminiModel.value.trim() }) })
      const nai = el('select', { onchange: () => saveMedia({ naiModel: nai.value }) }, [
        ...NAI_MODELS.map(([value, text]) => option(value, text, media.naiModel)),
        NAI_MODELS.some(([value]) => value === media.naiModel) ? null : option(media.naiModel, media.naiModel, media.naiModel),
      ].filter(Boolean))
      const model = el('input', { value: media.imageModel ?? '', spellcheck: 'false', placeholder: t`例如 grok-imagine-image-2.0`, onchange: () => saveMedia({ imageModel: model.value.trim() }) })
      const unset = text => el('p', { class: 'hint warn', text })
      const modelRow = {
        openai: media.imageProvider ? row(t`生图模型`, model) : unset(t`还没选供应商：在「更多配图设置」里选`),
        gemini: media.geminiImageProvider
          ? row(t`Gemini 生图模型`, comboBox(el, { input: geminiModel, options: () => GEMINI_IMAGE_MODELS }).box)
          : unset(t`还没选 Gemini 的供应商：在「更多配图设置」里选`),
        novelai: row(t`NovelAI 模型`, nai),
        comfy: el('p', { class: 'hint', text: t`用导入的 ComfyUI 工作流画，在「更多配图设置」里换。` }),
        sdwebui: el('p', { class: 'hint', text: t`用 SD WebUI 里当前加载的模型画（${media.sdUrl}）。` }),
      }[media.imageBackend] ?? (own ? (own.ready ? (ownModel ? row(t`模型`, ownModel) : null) : unset(own.need)) : null)
      const shape = el('select', { onchange: () => saveMedia({ imageShape: shape.value }) }, SHAPES.map(([value, text]) => option(value, text, media.imageShape)))
      const presets = media.imagePresets ?? []
      const nowPreset = currentImagePreset(media)
      const plan = presets.length
        ? el('select', { onchange: () => plan.value && saveMedia(imagePresetChange(presets.find(p => p.id === plan.value)), true) }, [
            nowPreset ? null : option('', t`（现在的设置没存成方案）`, ''),
            ...presets.map(p => option(p.id, p.name, nowPreset?.id ?? '')),
          ].filter(Boolean))
        : null
      // replaceChildren prints a null as text: leave the empty ones out.
      box.replaceChildren(...[
        plan ? row(t`生图方案`, plan) : null,
        row(t`画图用`, backend),
        modelRow,
        row(t`画幅`, shape),
        el('div', { class: 'quick-more' }, [more(t`更多配图设置…`, 'image'), state.cardId ? more(t`角色名册…`, 'roster') : null].filter(Boolean)),
      ].filter(Boolean))
      return
    }

    const [voiceInfo, browserVoices, providers] = await Promise.all([
      api('/api/media/voices'),
      loadBrowserVoices(),
      api('/api/providers').then(info => info.providers, () => []),
    ])
    state.voiceInfo = voiceInfo
    const choices = voiceChoices({ voiceInfo, browserVoices, media, providers })
    // 试听 reads with the saved settings: a form holding only the bridge's address.
    const form = el('form', {}, [el('input', { type: 'hidden', name: 'ttsUrl', value: media.ttsUrl ?? '' })])
    const saveCard = guard(async patch => {
      if (!state.cardId) return
      state.cardMedia = await api(`/api/cards/${state.cardId}/media`, { method: 'PUT', body: patch })
      announceCardMedia()
      toast(t`已保存`, 1500)
    })
    const card = state.cardMedia ?? {}
    const { sources } = choices
    const models = []
    if (sources.openai?.configured) {
      const input = el('input', { value: media.ttsModel ?? '', spellcheck: 'false', onchange: () => saveMedia({ ttsModel: input.value.trim() }, true) })
      models.push(row(t`朗读模型（供应商）`, comboBox(el, { input, options: () => TTS_MODELS }).box))
    }
    if (sources.fish?.configured) {
      const select = el('select', { onchange: () => saveMedia({ fishModel: select.value }, true) }, FISH_MODELS.map(([value, text]) => option(value, text, media.fishModel)))
      models.push(row(t`朗读模型（Fish Audio）`, select))
    }
    if (sources.minimax?.configured) {
      const list = MINIMAX_MODELS.includes(media.minimaxModel) ? MINIMAX_MODELS : [...MINIMAX_MODELS, media.minimaxModel]
      const select = el('select', { onchange: () => saveMedia({ minimaxModel: select.value }, true) }, list.map(id => option(id, id, media.minimaxModel)))
      models.push(row(t`朗读模型（MiniMax）`, select))
    }
    if (sources.moss?.configured) {
      const select = el('select', { onchange: () => saveMedia({ mossModel: select.value }, true) }, mossModels(media.mossModel).map(([value, text]) => option(value, text, media.mossModel)))
      models.push(row(t`朗读模型（MOSS）`, select))
    }
    if (sources.qwen?.configured) {
      const list = QWEN_TTS_MODELS.includes(media.qwenTtsModel) ? QWEN_TTS_MODELS : [...QWEN_TTS_MODELS, media.qwenTtsModel]
      const select = el('select', { onchange: () => saveMedia({ qwenTtsModel: select.value }, true) }, list.map(id => option(id, id, media.qwenTtsModel)))
      models.push(row(t`朗读模型（通义千问）`, select))
    }
    if (sources.gemini?.configured) {
      const input = el('input', { value: media.geminiTtsModel ?? '', spellcheck: 'false', onchange: () => saveMedia({ geminiTtsModel: input.value.trim() }, true) })
      models.push(row(t`朗读模型（Gemini）`, comboBox(el, { input, options: () => GEMINI_TTS_MODELS }).box))
    }
    box.replaceChildren(...[
      ...(state.cardId
        ? [
            row(t`对白音色`, voicePickerFrom(choices, { name: 'voice', value: card.voice ?? '', empty: choices.dialogueDefault, form, fallback: media.defaultVoice, onChange: value => saveCard({ voice: value }) })),
            row(t`旁白音色`, voicePickerFrom(choices, { name: 'narratorVoice', value: card.narratorVoice ?? '', empty: t`不读旁白`, form, silent: true, onChange: value => saveCard({ narratorVoice: value }) })),
            ...castVoiceBlock(cast(), choices, form, () => openSettings('roster'), (entry, value) => saveCard({ roster: cast().map(e => (e.id === entry.id ? { ...e, voice: value } : e)) }), dialogueVoice, (entry, value) => saveCard({ roster: cast().map(e => (e.id === entry.id ? { ...e, volume: value } : e)) }), (entry, value) => saveCard({ roster: cast().map(e => (e.id === entry.id ? { ...e, tone: value } : e)) })),
          ]
        : [el('p', { class: 'hint', text: t`选一张角色卡后，这里可以给它选音色。` })]),
      choices.service && !choices.external.ok ? el('p', { class: 'hint warn', text: t`${BRIDGE_NAME}连不上：${choices.external.error ?? ''}` }) : null,
      ...models,
      el('div', { class: 'quick-more' }, [more(t`更多朗读设置…`, state.cardId ? 'card-voice' : 'voice')]),
    ].filter(Boolean))
  }

  // ─── Cast (角色名册) ────────────────────────────────────────────────
  // Who can appear in this card's pictures: fixed looks, an optional reference
  // picture each, one entry may be the player. Saved with the card settings;
  // reference pictures upload at once.

  const KIND_TEXT = [['girl', t`女`], ['boy', t`男`], ['other', t`其他`]]
  // As many as the server keeps (server/roster.mjs ROSTER_MAX).
  const ROSTER_MAX = 48
  /** 念念, 小师妹 → the names one by one, as the server splits them. */
  const splitNames = value => String(value ?? '').split(/[,，、/|]+/).map(name => name.trim()).filter(Boolean)
  const newEntryId = () => Array.from(crypto.getRandomValues(new Uint8Array(5)), b => b.toString(16).padStart(2, '0')).join('')
  const refUrl = (cardId, id) => `/api/cards/${cardId}/roster/${id}/ref?v=${Date.now()}`

  // Each 人设图 looked at once on this page for a black band of old.
  const refsLooked = new Set()

  /** A 人设图 padded in black by an earlier version, put right. The old one stays in 抽图历史. → whether it changed. */
  async function mendRef(cardId, entryId) {
    const key = `${cardId}:${entryId}`
    if (refsLooked.has(key)) return false
    refsLooked.add(key)
    const blob = await fetch(`/api/cards/${cardId}/roster/${entryId}/ref`).then(res => (res.ok ? res.blob() : null), () => null)
    const image = blob ? await mendReference(blob) : null
    if (!image) return false
    await api(`/api/cards/${cardId}/roster/${entryId}/ref`, { method: 'PUT', body: { image } })
    return true
  }

  // 画风 LoRA (画风与 LoRA): up to this many on every picture of people (server/media.mjs MAX_STYLE_LORAS).
  const MAX_STYLE_LORAS = 4

  /**
   * The card's 画风 LoRA as rows to fill: a file, its trigger word and strength each; one more can be added up to four.
   * A lone cast member with a LoRA of their own has it on top of these.
   */
  function loraList(card, loraInfo) {
    const option = (value, text, selected) => el('option', { value, text, selected: value === selected })
    const rows = el('div', { class: 'lora-rows' })
    const more = el('button', { type: 'button', class: 'btn small', text: t`＋ 再加一个 LoRA` })
    const changed = () => {
      more.hidden = rows.children.length >= MAX_STYLE_LORAS
      rows.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const row = (item = { lora: '', trigger: '', strength: 0.8 }) => {
      const pick = el('select', { 'data-lora': 'lora', 'aria-label': t`LoRA 文件` }, [
        option('', t`不用`, item.lora),
        ...loraInfo.loras.map(name => option(name, name, item.lora)),
        item.lora && !loraInfo.loras.includes(item.lora) ? option(item.lora, t`${item.lora}（ComfyUI 里现在没有）`, item.lora) : null,
      ].filter(Boolean))
      const line = el('div', { class: 'lora-row' }, [
        pick,
        el('input', { 'data-lora': 'trigger', value: item.trigger ?? '', placeholder: t`触发词，例如 linxue`, 'aria-label': t`触发词`, spellcheck: 'false' }),
        el('input', { 'data-lora': 'strength', type: 'number', min: '0', max: '2', step: '0.05', value: String(item.strength ?? 0.8), 'aria-label': t`强度`, title: t`强度` }),
        el('button', { type: 'button', class: 'btn small ghost', text: t`去掉`, onclick: () => { line.remove(); if (!rows.children.length) rows.append(row()); changed() } }),
      ])
      return line
    }
    const start = card.loras?.length ? card.loras : card.lora ? [{ lora: card.lora, trigger: card.loraTrigger, strength: card.loraStrength }] : []
    rows.append(...(start.length ? start : [{ lora: '', trigger: '', strength: 0.8 }]).map(row))
    more.onclick = () => { rows.append(row()); changed() }
    more.hidden = rows.children.length >= MAX_STYLE_LORAS
    return el('div', { class: 'field lora-list' }, [
      el('span', { text: t`画风 LoRA（ComfyUI 和 SD WebUI 用；人设图、立绘也用，最多 ${MAX_STYLE_LORAS} 个叠在一起）` }),
      rows,
      more,
      el('span', { class: 'hint', text: loraInfo.ok
        ? t`画这张卡时一个接一个接在工作流的模型后面（SD WebUI 写进提示词），触发词放在提示词最前面。叠得越多，每个的强度要越低（比如画风 0.6、细节 0.4），不然画面会糊。名册里自带 LoRA 的角色单独出镜时，她自己的再叠在上面；画面里有两个人以上时只用这里的。`
        : t`ComfyUI 没开，列不出 LoRA 文件；开着 ComfyUI 再打开这里。` }),
    ])
  }

  /** The 画风 LoRA rows as the form shows them now, the empty ones left out. */
  function readLoras(form) {
    return [...form.querySelectorAll('.lora-row')]
      .map(line => ({ lora: line.querySelector('[data-lora="lora"]').value, trigger: line.querySelector('[data-lora="trigger"]').value.trim(), strength: Number(line.querySelector('[data-lora="strength"]').value || 0.8) }))
      .filter(item => item.lora)
  }

  /** The roster as the form shows it now; each one's voice and 音量 from 朗读 → 音色 (one added since has none yet). */
  function collectRoster(form) {
    return [...form.querySelectorAll('.roster-entry')].map(box => ({
      ...readEntry(box),
      voice: form.elements[`castVoice:${box.dataset.id}`]?.value ?? box.dataset.voice ?? '',
      volume: Number(form.elements[`castVolume:${box.dataset.id}`]?.value ?? box.dataset.volume ?? 100),
      tone: form.elements[`castTone:${box.dataset.id}`]?.value ?? box.dataset.tone ?? '',
    }))
  }

  /** One roster entry as its box shows it now. */
  function readEntry(box) {
    const get = name => box.querySelector(`[data-field="${name}"]`)
    return {
      id: box.dataset.id,
      name: get('name').value,
      aliases: get('aliases').value,
      kind: get('kind').value,
      player: get('player').checked,
      looks: get('looks').value,
      outfit: get('outfit').value,
      wearPath: get('wearPath').value.trim(),
      wardrobe: [...box.querySelectorAll('.outfit-row')].map(row => ({ id: row.dataset.id, name: row.querySelector('[data-outfit="name"]').value, tags: row.querySelector('[data-outfit="tags"]').value, when: row.querySelector('[data-outfit="when"]').value })).filter(item => item.name.trim()),
      lora: get('lora').value,
      loraTrigger: get('loraTrigger').value,
      loraStrength: Number(get('loraStrength').value || 0.8),
      ref: box.dataset.ref === '1',
      // A 形态 from 创作角色卡: drawn whole (no field for it here; it stays as it was).
      ...(box.dataset.whole === '1' ? { whole: true } : {}),
    }
  }

  /**
   * 角色名册 in the settings: the ways to fill it first, then everyone as a line
   * (face, name, the names they go by, what is set) that opens to their sheet,
   * a search once the list is long. What the helper drafts or fills in from the
   * chat is marked new or changed until saved; a change can be taken back.
   */
  function rosterEditor(card, loraInfo, userName) {
    const cardId = formCardId()
    const list = el('div', { class: 'roster-list' })
    const summary = el('summary')
    const status = el('span', { class: 'hint roster-status' })
    const box = el('details', { class: 'roster', open: card.roster.length > 0 }, [summary])
    const option = (value, text, selected) => el('option', { value, text, selected: value === selected })
    // How an entry takes a change the helper found in the chat (fromChat).
    const fixers = new WeakMap()
    // Adds an outfit to an entry's 衣柜 (从卡里找衣服).
    const outfitAdders = new WeakMap()
    const boxes = () => [...list.querySelectorAll('.roster-entry')]
    // Every name someone on the page goes by, lower-cased.
    const takenNames = () => new Set(collectRoster($('media-form')).flatMap(e => [e.name, ...splitNames(e.aliases)]).map(name => name.trim().toLowerCase()).filter(Boolean))
    // 抽图历史: everyone's old 人设图 (server/draw-history.mjs), read again after each change; each box draws its own row.
    const kept = { slots: {} }
    const oldRows = new Map() // entry id → redraws its row
    const loadKept = () => cardId && api(`/api/cards/${cardId}/history`).then(view => {
      kept.slots = view.slots ?? {}
      for (const sync of oldRows.values()) sync()
    }, () => {})
    loadKept()

    function entryBox(entry, { open = false, flag = '' } = {}) {
      const thumb = el('div', { class: 'roster-thumb', title: t`点击放大` }, entry.ref ? [el('img', { src: refUrl(cardId, entry.id), alt: '' })] : [el('span', { text: t`没有人设图` })])
      thumb.onclick = () => {
        const img = thumb.querySelector('img')
        if (!img) return
        const current = readEntry(node)
        viewPicture(img.src, t`${current.name}：${current.looks}${current.outfit ? t`；${current.outfit}` : ''}`, t`人设图`)
      }
      const node = el('details', { class: 'roster-entry', 'data-id': entry.id, 'data-ref': entry.ref ? '1' : '', 'data-voice': entry.voice ?? '', 'data-volume': entry.volume ?? 100, 'data-tone': entry.tone ?? '', 'data-flag': flag, 'data-whole': entry.whole ? '1' : '' })
      node.open = open
      // The line it shows closed: a face, the name and the names it goes by, what is set.
      const face = el('span', { class: 'roster-face', 'aria-hidden': 'true' })
      const lineName = el('span', { class: 'roster-line-name' })
      const lineSub = el('span', { class: 'roster-line-sub' })
      const lineTags = el('span', { class: 'roster-line-tags' })
      const tag = (text, kind = '') => el('span', { class: `roster-tag${kind ? ` ${kind}` : ''}`, text })
      const syncLine = () => {
        const now = readEntry(node)
        const shown = now.name.trim() || (now.player ? t`主角` : t`未命名`)
        lineName.textContent = shown
        const others = splitNames(now.aliases)
        lineSub.textContent = others.length ? t`也叫 ${others.join(t`、`)}` : now.looks.trim() ? now.looks.trim() : t`还没写长相`
        lineSub.classList.toggle('blank', !others.length && !now.looks.trim())
        const img = thumb.querySelector('img')
        face.replaceChildren(img ? el('img', { src: img.src, alt: '' }) : el('span', { text: Array.from(shown)[0] ?? '?' }))
        lineTags.replaceChildren(...[
          node.dataset.flag === 'new' ? tag(t`新`, 'new') : null,
          node.dataset.flag === 'changed' ? tag(t`名字有更新`, 'new') : null,
          now.player ? tag(t`主角`, 'player') : null,
          tag(KIND_TEXT.find(([value]) => value === now.kind)?.[1] ?? ''),
          now.wardrobe.length ? tag(t`${now.wardrobe.length + 1} 套衣服`) : null,
          now.lora ? tag('LoRA') : null,
        ].filter(Boolean))
      }
      const line = el('summary', { class: 'roster-line' }, [face, el('span', { class: 'roster-line-who' }, [lineName, lineSub]), lineTags])
      const setRef = has => {
        node.dataset.ref = has ? '1' : ''
        thumb.replaceChildren(has ? el('img', { src: refUrl(cardId, entry.id), alt: '' }) : el('span', { text: t`没有人设图` }))
        removeRef.hidden = !has
        syncLine()
      }
      const upload = guard(async blob => {
        thumb.replaceChildren(el('span', { text: t`处理中…` }))
        try {
          await api(`/api/cards/${cardId}/roster/${entry.id}/ref`, { method: 'PUT', body: { image: await padForReference(blob) } })
        } catch (error) {
          setRef(node.dataset.ref === '1')
          throw error
        }
        setRef(true)
        toast(t`人设图已上传，保存后生效`)
        // The one it replaced joins the old ones.
        loadKept()
        refChanged(cardId)
      })
      if (entry.ref) {
        mendRef(cardId, entry.id).then(changed => {
          if (!changed) return
          setRef(true)
          loadKept()
          refChanged(cardId)
        }).catch(() => {})
      }
      const oldBox = el('div', { class: 'roster-old' })
      const syncOld = () => oldBox.replaceChildren(...[historyStrip(el, keptItems(cardId, kept.slots[`roster:${entry.id}`]), {
        title: t`旧人设图`,
        onPick: guard(async item => {
          const view = await api(`/api/cards/${cardId}/history/${item.file}/use`, { method: 'POST' })
          kept.slots = view.history?.slots ?? kept.slots
          setRef(true)
          syncOld()
          refChanged(cardId)
        }),
        onRemove: guard(async item => {
          kept.slots = (await api(`/api/cards/${cardId}/history/${item.file}`, { method: 'DELETE' })).slots ?? {}
          syncOld()
        }),
      })].filter(Boolean))
      oldRows.set(entry.id, syncOld)
      syncOld()
      const file = el('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', hidden: true })
      file.onchange = () => {
        const chosen = file.files[0]
        file.value = ''
        if (chosen) upload(chosen)
      }
      const fromAvatar = guard(async () => {
        const res = await fetch(`/api/cards/${cardId}/avatar`)
        if (!res.ok) throw new Error(t`这张卡没有头像`)
        await upload(await res.blob())
      })
      const portrait = el('button', { type: 'button', class: 'btn small ghost', text: t`画一张`, title: t`按长相和平时衣着画一张半身像当人设图，可以先选画图方式和模型（NovelAI 在 Opus 免费范围内）` })
      portrait.onclick = () => drawPortrait()
      const drawPortrait = guard(async () => {
        const current = readEntry(node)
        const picked = await pickDraw({ title: t`画「${current.name || t`这个角色`}」的人设图`, note: t`按长相和平时衣着画一张半身像。` })
        if (!picked) return
        portrait.disabled = true
        thumb.replaceChildren(el('span', { text: t`正在画…` }))
        try {
          const { image, note } = await api(`/api/cards/${cardId}/roster/portrait`, { method: 'POST', body: { entry: current, ...picked.body } })
          await upload(await (await fetch(image)).blob())
          if (note) toast(note, 6000)
        } catch (error) {
          setRef(node.dataset.ref === '1')
          throw error
        } finally {
          portrait.disabled = false
        }
      })
      const removeRef = el('button', { type: 'button', class: 'btn small ghost', text: t`删人设图`, hidden: !entry.ref })
      removeRef.onclick = guard(async () => {
        await api(`/api/cards/${cardId}/roster/${entry.id}/ref`, { method: 'DELETE' })
        setRef(false)
        refChanged(cardId)
      })
      const player = el('input', { type: 'checkbox', 'data-field': 'player', checked: entry.player })
      player.onchange = () => {
        // Only one player entry.
        if (player.checked) {
          for (const other of list.querySelectorAll('[data-field="player"]')) {
            if (other === player || !other.checked) continue
            other.checked = false
            other.dispatchEvent(new Event('input', { bubbles: true }))
          }
        }
        syncSummary()
        syncPlayerHint()
      }
      const name = el('input', { 'data-field': 'name', value: entry.name, placeholder: entry.player ? t`主角` : t`名字`, maxlength: '40' })
      // 主角 (or the player's own name, which makes one of the same; web/shared/vn.js speakerNames): off the visual
      // novel's stage unless chosen as one of its 常驻角色. Said here, where it is set.
      const playerHint = el('p', { class: 'hint roster-player-hint' })
      const sameName = () => {
        const typed = name.value.trim()
        const short = full => full.split(/[-－·|｜_ ]/)[0].trim() || full
        // As speakerNames: a player name of one character (the default 你) is no name to find them by.
        const own = short(String(userName ?? '').trim())
        return Boolean(typed && own.length >= 2 && short(typed) === own)
      }
      const syncPlayerHint = () => {
        const said = player.checked
          ? t`主角是你自己：视觉小说里平时不上台。想看到自己的立绘，在视觉小说「配图 ▾」的「常驻角色」里选上。`
          : sameName()
            ? t`这个名字和你的角色名「${userName}」一样，会被当成主角（你自己）：视觉小说里平时不上台，可以在「配图 ▾」的「常驻角色」里选上。`
            : ''
        playerHint.textContent = said
        playerHint.hidden = !said
      }
      name.addEventListener('input', syncPlayerHint)
      syncPlayerHint()
      const aliases = el('input', { 'data-field': 'aliases', value: entry.aliases, placeholder: t`别称，用逗号分开（例如 念念, 小师妹）` })
      // What 从对话里补充 changed here, with a way back.
      const note = el('div', { class: 'roster-note', hidden: true })
      const mark = (said, before) => {
        node.dataset.flag = 'changed'
        note.replaceChildren(
          el('span', { text: said }),
          el('button', {
            type: 'button', class: 'btn small ghost', text: t`撤销`,
            onclick: () => {
              name.value = before.name
              aliases.value = before.aliases
              node.dataset.flag = before.flag
              note.hidden = true
              syncLine()
              syncSummary()
            },
          }),
        )
        note.hidden = false
      }
      /** A change the helper found: { rename, aliases } (parseRosterChat); false when it adds nothing. */
      fixers.set(node, fix => {
        const before = { name: name.value, aliases: aliases.value, flag: node.dataset.flag }
        const rename = String(fix.rename ?? '').trim()
        const have = new Set([rename || name.value, ...splitNames(aliases.value)].map(n => n.trim().toLowerCase()))
        const adding = (fix.aliases ?? []).map(n => String(n).trim()).filter(n => n && !have.has(n.toLowerCase()) && have.add(n.toLowerCase()))
        if (!rename && !adding.length) return false
        if (rename) name.value = rename
        if (adding.length) aliases.value = [...splitNames(aliases.value), ...adding].join(', ')
        const kept = adding.filter(n => n !== before.name)
        mark([
          rename ? t`名字从「${before.name}」改成「${rename}」，原来的名字留作别称` : '',
          kept.length ? t`别称加了 ${kept.join(t`、`)}` : '',
        ].filter(Boolean).join(t`；`) + t`。`, before)
        syncLine()
        return true
      })
      // 衣柜: what they can wear besides the usual outfit (server/wear.mjs).
      const outfitList = el('div', { class: 'outfit-list' })
      const addOutfit = (item = {}, { fresh = false } = {}) => {
        const names = [...outfitList.querySelectorAll('[data-outfit="name"]')].map(input => input.value.trim())
        if (names.length >= WARDROBE_MAX) return toast(t`除平时外最多 ${WARDROBE_MAX} 套`)
        if (item.name && (names.includes(item.name) || item.name === t`平时`)) return false
        const row = el('div', { class: `outfit-row${fresh ? ' fresh' : ''}`, 'data-id': item.id ?? newEntryId() }, [
          el('input', { 'data-outfit': 'name', value: item.name ?? '', maxlength: '20', placeholder: t`叫什么（校服）`, 'aria-label': t`这套的名字` }),
          el('input', { 'data-outfit': 'when', value: item.when ?? '', maxlength: '40', placeholder: t`什么时候穿（可空）`, 'aria-label': t`什么时候穿` }),
          el('button', { type: 'button', class: 'btn small ghost danger', text: '×', title: t`去掉这套`, 'aria-label': t`去掉这套`, onclick: () => { row.remove(); syncLine() } }),
          el('input', { 'data-outfit': 'tags', class: 'outfit-tags', value: item.tags ?? '', maxlength: '400', spellcheck: 'false', placeholder: 'white sailor shirt, navy pleated skirt, red neckerchief', 'aria-label': t`衣服的英文 tag` }),
        ])
        outfitList.append(row)
        syncLine()
        return row
      }
      const common = el('select', { 'aria-label': t`从常用服装里挑` }, [el('option', { value: '', text: t`从常用服装里挑…` }), ...OUTFITS.map(([label], i) => el('option', { value: String(i), text: label }))])
      common.addEventListener('change', () => {
        const pick = OUTFITS[Number(common.value)]
        if (common.value && pick && addOutfit({ name: pick[0], tags: pick[1] }) === false) toast(t`已经有「${pick[0]}」了`)
        common.value = ''
      })
      const wardrobe = el('div', { class: 'outfits' }, [
        el('div', { class: 'outfits-head' }, [
          el('span', { text: t`衣柜（平时之外的衣服）` }),
          common,
          el('button', { type: 'button', class: 'btn small ghost', text: t`＋ 新增一套`, onclick: () => addOutfit()?.querySelector?.('input').focus() }),
        ]),
        outfitList,
        el('label', { class: 'outfit-path' }, [t`衣服跟着变量走（可空）`, el('input', { 'data-field': 'wearPath', value: entry.wearPath ?? '', maxlength: '120', spellcheck: 'false', placeholder: t`卡里记衣着的变量，例如 沈岚.衣着`, title: t`卡自己有记衣着的变量（状态栏里的「服装」）时填它的路径：变量一改，衣服就跟着换。写的是衣柜里的名字就用那一套，写别的就当一套临时的。自己换的保持到变量再改。` })]),
        el('p', { class: 'hint', text: t`有了别的衣服，画图时这一套的 tag 由程序原样拼进去，每张都一样；剧情里换了衣服，图跟着换，也可以在对话里自己换。一套都没有就照旧由模型写。` }),
      ])
      outfitAdders.set(node, addOutfit)
      const loras = loraInfo.loras ?? []
      node.append(
        line,
        el('div', { class: 'roster-body' }, [
          note,
          el('div', { class: 'roster-head' }, [
            thumb,
            el('div', { class: 'roster-main' }, [
              el('div', { class: 'roster-row' }, [
                name,
                el('select', { 'data-field': 'kind' }, KIND_TEXT.map(([value, text]) => option(value, text, entry.kind))),
                el('label', { class: 'check-row', title: t`玩家扮演的角色；剧情里叫「${userName || t`玩家`}」时也认得` }, [player, el('span', { text: t`主角` })]),
                el('button', { type: 'button', class: 'btn small ghost danger', text: t`移除`, onclick: () => { node.remove(); syncSummary() } }),
              ]),
              playerHint,
              aliases,
              el('div', { class: 'roster-row' }, [
                el('button', { type: 'button', class: 'btn small', text: t`上传人设图`, onclick: () => file.click() }),
                el('button', { type: 'button', class: 'btn small ghost', text: t`用卡头像`, onclick: fromAvatar }),
                portrait,
                removeRef,
                file,
              ]),
              oldBox,
            ]),
          ]),
          el('label', {}, [t`长相（固定不变的：发型发色、眼睛、身形、记号）`, el('textarea', { 'data-field': 'looks', rows: 2, spellcheck: 'false', placeholder: 'black hair, hair bun, white ribbon, dark eyes, dimples, petite', text: entry.looks })]),
          el('label', {}, [t`平时的衣着（辅助模型据此写当下穿什么）`, el('input', { 'data-field': 'outfit', value: entry.outfit, spellcheck: 'false', placeholder: 'white and pale blue wudang robe, wide sleeves' })]),
          wardrobe,
          el('div', { class: 'grid three' }, [
            el('label', {}, [
              t`LoRA（ComfyUI，单人画面用）`,
              el('select', { 'data-field': 'lora' }, [
                option('', t`不用`, entry.lora),
                ...loras.map(n => option(n, n, entry.lora)),
                entry.lora && !loras.includes(entry.lora) ? option(entry.lora, t`${entry.lora}（现在没有）`, entry.lora) : null,
              ].filter(Boolean)),
            ]),
            el('label', {}, [t`触发词`, el('input', { 'data-field': 'loraTrigger', value: entry.loraTrigger, spellcheck: 'false' })]),
            el('label', {}, [t`强度`, el('input', { 'data-field': 'loraStrength', type: 'number', min: '0', max: '2', step: '0.05', value: String(entry.loraStrength ?? 0.8) })]),
          ]),
        ]),
      )
      // The line follows the sheet as it is typed in.
      node.addEventListener('input', syncLine)
      node.addEventListener('change', syncLine)
      for (const item of entry.wardrobe ?? []) addOutfit(item)
      syncLine()
      return node
    }

    // Past a handful of people: a search, and opening or closing them all.
    const finder = searchBox(el, { placeholder: t`找角色：名字、别称或长相`, label: t`搜索角色名册`, onInput: () => filter() })
    const toggleAll = el('button', { type: 'button', class: 'btn small ghost', onclick: () => {
      const open = !boxes().some(node => node.open)
      for (const node of boxes()) if (!node.hidden) node.open = open
      syncSummary()
    } })
    const tools = el('div', { class: 'roster-tools' }, [finder.box, toggleAll])
    const empty = el('p', { class: 'hint roster-empty' })
    list.addEventListener('toggle', () => syncSummary(), true)

    function filter() {
      const terms = searchTerms(finder.input.value)
      let shown = 0
      for (const node of boxes()) {
        const e = readEntry(node)
        node.hidden = terms.length > 0 && !matchesTerms(`${e.name}\n${e.aliases}\n${e.looks}\n${e.outfit}`, terms)
        if (!node.hidden) shown++
      }
      empty.hidden = !terms.length || shown > 0
      empty.textContent = t`没有找到「${finder.input.value.trim()}」`
    }

    function syncSummary() {
      const entries = boxes()
      const hasPlayer = [...list.querySelectorAll('[data-field="player"]')].some(input => input.checked)
      summary.textContent = t`角色名册（${entries.length} 人${entries.length && !hasPlayer ? t`，还没有主角` : ''}）`
      finder.box.hidden = entries.length < 6
      toggleAll.hidden = entries.length < 2
      toggleAll.textContent = entries.some(node => node.open) ? t`全部收起` : t`全部展开`
      if (finder.box.hidden && finder.input.value) {
        finder.input.value = ''
        filter()
      }
    }

    const blank = extra => ({ id: newEntryId(), name: '', aliases: '', kind: 'girl', player: false, looks: '', outfit: '', lora: '', loraTrigger: '', loraStrength: 0.8, ref: false, ...extra })
    /** One more on the list; false when it is full (ROSTER_MAX on the server). */
    const add = (entry, options) => {
      if (boxes().length >= ROSTER_MAX) return false
      const node = entryBox(entry, options)
      list.append(node)
      syncSummary()
      return node
    }
    /** A blank sheet to fill in, open and in view. */
    const addBlank = extra => {
      const node = add(blank(extra), { open: true })
      if (!node) return toast(t`名册最多 ${ROSTER_MAX} 人`)
      if (finder.input.value) {
        finder.input.value = ''
        filter()
      }
      node.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      node.querySelector('[data-field="name"]').select()
    }
    /** Drafted entries that nobody on the page goes by yet, marked new; how many there were room for. */
    const addDrafted = entries => {
      const taken = takenNames()
      const fresh = entries.filter(e => ![e.name, ...splitNames(e.aliases)].some(name => taken.has(name.trim().toLowerCase())))
      let added = 0
      for (const entry of fresh) if (add(entry, { flag: 'new' })) added++
      return { added, full: added < fresh.length }
    }
    const draft = guard(async () => {
      draftButton.disabled = true
      status.textContent = t`辅助模型在读卡和世界书，可能要一两分钟…`
      try {
        const { roster, model } = await api(`/api/cards/${cardId}/roster/draft`, { method: 'POST', body: {} })
        const hasPlayer = collectRoster($('media-form')).some(e => e.player)
        const { added, full } = addDrafted(roster.map(e => ({ ...e, player: e.player && !hasPlayer, ref: false })))
        box.open = true
        status.textContent = (added ? t`${model} 起草了 ${added} 个角色（标着「新」），看过、改好再保存。` : t`${model} 列出的角色名册里都有了。`) + (full ? t`名册最多 ${ROSTER_MAX} 人，其余的没加。` : '')
      } catch (error) {
        status.textContent = ''
        throw error
      } finally {
        draftButton.disabled = false
      }
    })
    const draftButton = el('button', { type: 'button', class: 'btn small', text: t`让辅助模型起草`, title: t`读这张卡的描述和世界书，列出主要角色和主角的长相、衣着`, onclick: draft })
    // 从对话里补充: whoever joined the story in the open chat's recent turns and is
    // not in the list yet, and the names the story calls those it has by now.
    const chat = getChat()
    const ownChat = chat?.cardId === cardId ? chat : null
    const fromChat = guard(async () => {
      chatButton.disabled = true
      status.textContent = t`辅助模型在读最近几轮对话，可能要一两分钟…`
      try {
        const cast = collectRoster($('media-form')).map(({ id, name, aliases, player }) => ({ id, name, aliases, player }))
        const { roster, fixes = [], model } = await api(`/api/cards/${cardId}/roster/draft-chat`, { method: 'POST', body: { chatId: ownChat.id, cast } })
        let fixed = 0
        for (const fix of fixes) {
          const node = boxes().find(item => item.dataset.id === fix.id)
          if (node && fixers.get(node)?.(fix)) fixed++
        }
        const { added, full } = addDrafted(roster.map(e => ({ ...e, player: false, ref: false })))
        box.open = true
        if (finder.input.value) {
          finder.input.value = ''
          filter()
        }
        list.querySelector('.roster-entry[data-flag]:not([data-flag=""])')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
        const found = [added ? t`${added} 个新角色` : '', fixed ? t`${fixed} 个角色的新名字（别称或改名）` : ''].filter(Boolean).join(t`，`)
        status.textContent = (found ? t`${model} 从对话里找到 ${found}，都标出来了，看过、改好再保存。` : t`${model} 没在最近几轮里找到名册之外的角色，也没有要补的名字。`) + (full ? t`名册最多 ${ROSTER_MAX} 人，其余的没加。` : '')
      } catch (error) {
        status.textContent = ''
        throw error
      } finally {
        chatButton.disabled = !ownChat
      }
    })
    const chatButton = el('button', {
      type: 'button', class: 'btn small', text: t`从对话里补充`, disabled: !ownChat, onclick: fromChat,
      title: ownChat ? t`读正在打开的对话最近几轮：列出后来出场、名册里还没有的角色，给已有的角色补上剧情里的外号、改正写错的名字` : t`先打开这张卡的一个对话`,
    })
    const findClothes = guard(async () => {
      clothesButton.disabled = true
      status.textContent = t`辅助模型在读卡和世界书，可能要一两分钟…`
      try {
        const cast = collectRoster($('media-form'))
        const { found, model } = await api(`/api/cards/${cardId}/wardrobe/draft`, { method: 'POST', body: { cast } })
        let added = 0
        for (const item of found) {
          const node = boxes().find(one => one.dataset.id === item.id)
          if (!node) continue
          for (const outfit of item.wardrobe) if (outfitAdders.get(node)?.(outfit, { fresh: true })) added++
          node.open = true
        }
        box.open = true
        status.textContent = added ? t`${model} 找到 ${added} 套衣服，加进各人的衣柜了（标了颜色），看过、改好再保存。` : t`${model} 没在卡里找到别的衣服。`
        list.querySelector('.outfit-row.fresh')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      } catch (error) {
        status.textContent = ''
        throw error
      } finally {
        clothesButton.disabled = false
      }
    })
    const clothesButton = el('button', { type: 'button', class: 'btn small', text: t`从卡里找衣服`, title: t`读这张卡的描述和世界书，列出每个人除平时之外穿的衣服`, onclick: findClothes })
    box.append(
      el('div', { class: 'roster-actions' }, [
        el('button', { type: 'button', class: 'btn small', text: t`添加角色`, onclick: () => addBlank() }),
        el('button', { type: 'button', class: 'btn small', text: t`添加主角`, onclick: () => addBlank({ player: !collectRoster($('media-form')).some(e => e.player), name: t`主角`, kind: 'boy' }) }),
        draftButton,
        chatButton,
        clothesButton,
      ]),
      status,
      el('p', { class: 'hint', text: t`名册里的人，长相按这里写的固定 tag 画，辅助模型只写谁在画面里、穿什么、在做什么。多人同框时每人单独成段，不会串。外貌和衣着用英文 tag。点一个人展开编辑。` }),
      tools,
      list,
      empty,
    )
    for (const entry of card.roster) list.append(entryBox(entry, { open: card.roster.length === 1 }))
    syncSummary()
    filter()
    return box
  }

/** "Opus · V5 额度 53%（2.2 小时后回 1%）· 0 Anlas · 10月22日续期". */
  function naiAccountText(info) {
    if (!info) return ''
    const parts = [`${info.tier}${info.active ? '' : t`（已过期）`}`]
    if (info.v5) {
      const v5 = info.v5
      const next = v5.nextPercentMinutes ? t`，${v5.nextPercentMinutes >= 60 ? t`${Math.round(v5.nextPercentMinutes / 6) / 10} 小时` : t`${v5.nextPercentMinutes} 分钟`}后回 1%` : ''
      parts.push(v5.empty ? t`V5 额度用完了${next}` : t`V5 额度 ${v5.percent}%${v5.purchasedPercent ? t` + 买的 ${v5.purchasedPercent}%` : ''}${next}`)
    }
    parts.push(`${info.anlas} Anlas`)
    if (info.renewsAt) {
      const at = new Date(info.renewsAt)
      parts.push(t`${at.getMonth() + 1}月${at.getDate()}日 ${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')} 续期（Anlas 补满）`)
    }
    if (info.tier !== 'Opus') parts.push(t`不是 Opus，每张都扣 Anlas`)
    return parts.join(' · ')
  }

  // ─── Voice sources (配图与朗读 → 朗读) ─────────────────────────────────
  // Each server-side source is set up once here; cards only pick voices.
  // Keys go to the server's voice-keys.json and come back as their last four characters.

  const voiceListText = list => (list ?? []).map(v => (v.name ? `${v.id} ${v.name}` : v.id)).join('\n')

  function sourceState(kind, text) {
    return el('span', { class: `source-state ${kind}`, text })
  }

  /** A command to paste into a terminal; a page that is not a secure one (a phone on the local network) copies the old way. */
  async function copyCommand(text) {
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const area = Object.assign(document.createElement('textarea'), { value: text })
      area.style.cssText = 'position:fixed;opacity:0'
      document.body.append(area)
      area.select()
      document.execCommand('copy')
      area.remove()
    }
    toast(t`已复制`)
  }

  /** 国内直连 / 需科学上网 / 本机运行 beside a service's name. */
  const netTag = net => el('span', { class: `net-tag ${net}`, text: NET_TEXT[net] })

  /** A service's sign-up and key pages (SERVICE_SITES), one line per site; `lead` before them. */
  function serviceLinks(key, lead = '') {
    const link = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text })
    return el('div', { class: 'service-links' }, [
      lead ? el('span', { class: 'service-lead', text: lead }) : null,
      ...SERVICE_SITES[key].map(site => el('span', { class: 'service-site' }, [
        el('span', { class: 'service-name', text: site.name }),
        netTag(site.net),
        link(site.site, site.download ? t`下载 ↗` : t`注册账号 ↗`),
        site.keys ? link(site.keys, t`创建 API Key ↗`) : null,
      ].filter(Boolean))),
    ].filter(Boolean))
  }

  /**
   * A key field. A pasted key is saved as soon as you leave the field or press
   * Enter (not only with the dialog's 保存 at the bottom); 删除密钥 removes it at once.
   * @param onChange - called with the saved key's status, to update the source's badge.
   */
  function keyField(id, label, status, placeholder, onChange = () => {}) {
    const input = el('input', { name: `${id}Key`, type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: status?.hasKey ? t`留空不改` : placeholder })
    const hint = el('span', { class: 'hint' })
    const clear = el('button', { type: 'button', class: 'btn small ghost', text: t`删除密钥` })
    let saved = status
    const show = info => {
      saved = info
      hint.classList.toggle('warn', !info?.hasKey)
      hint.textContent = info?.hasKey ? t`已保存（${info.keyHint}）。只存在本机服务端，留空就不改。` : t`还没填密钥`
      input.placeholder = info?.hasKey ? t`留空不改` : placeholder
      clear.hidden = !info?.hasKey
      onChange(info)
    }
    show(status)
    const store = async body => (await api('/api/media/settings', { method: 'PUT', body })).voiceKeys?.[id]
    const saveKey = guard(async () => {
      const key = input.value.trim()
      if (!key) return show(saved)
      hint.classList.remove('warn')
      hint.textContent = t`保存中…`
      try {
        show(await store({ [`${id}Key`]: key }))
        input.value = ''
        state.keySaved = true
        toast(t`密钥已保存`)
      } catch (error) {
        show(saved)
        throw error
      }
    })
    input.addEventListener('change', saveKey)
    input.addEventListener('keydown', event => {
      // Enter would submit the dialog's form and close it.
      if (event.key !== 'Enter') return
      event.preventDefault()
      saveKey()
    })
    input.addEventListener('input', () => {
      if (!input.value.trim()) return show(saved)
      hint.classList.add('warn')
      hint.textContent = t`离开这一栏或按回车就保存`
    })
    clear.onclick = guard(async () => {
      show(await store({ [`${id}ClearKey`]: true }))
      toast(t`已删除密钥`)
    })
    return el('label', {}, [label, el('span', { class: 'select-with-action' }, [input, clear]), hint])
  }

  function voiceSourceBoxes({ media, voiceKeys = {}, providers, sources, form }) {
    const option = (value, text, selected) => el('option', { value, text, selected: value === selected })
    const field = (label, control, hint) => el('label', {}, [label, control, hint ? el('span', { class: 'hint', text: hint }) : null])
    const listen = source => {
      const button = el('button', { type: 'button', class: 'btn small', text: t`试听`, title: t`用这一栏现在填的设置读一句示例（不用先保存）` })
      button.onclick = () => previewVoice(button, { source, form })
      return button
    }
    // The account's own voices join the list below the ones written; their names stay.
    const fromAccount = source => {
      const button = el('button', { type: 'button', class: 'btn small', text: t`从账户读取音色`, title: t`把账户里自己克隆或设计的音色加进音色框（已写的名字不改），保存后生效` })
      button.onclick = guard(async () => {
        button.disabled = true
        button.textContent = t`读取中…`
        try {
          const { voices, found, added, changed, full } = await api('/api/media/voices/account', { method: 'POST', body: { source, ...voiceDraft(form) } })
          if (changed) form.elements[`${source}Voices`].value = voiceListText(voices)
          if (!found) toast(t`账户里还没有自己克隆或设计的音色`, 6000)
          else if (added) toast(t`账户里有 ${found} 个音色，新加了 ${added} 个${full ? t`（最多列 100 个，多的没加）` : ''}，保存后生效`, 6000)
          else if (full) toast(t`音色框已满 100 个，账户里的音色加不进去：先删掉不用的`, 6000)
          else toast(t`账户里的 ${found} 个音色都已在列表里${changed ? t`，补上了名字，保存后生效` : ''}`, 6000)
        } finally {
          button.disabled = false
          button.textContent = t`从账户读取音色`
        }
      })
      return button
    }
    const state = id => {
      const source = sources[id]
      return source?.configured ? sourceState('ok', t`${source.voices.length} 个音色`) : sourceState('off', t`没设置`)
    }
    // A keyed source's badge follows its key as it is saved or removed.
    const keyBadge = id => {
      const badge = sourceState('off', t`没设置`)
      const update = info => {
        const count = sources[id]?.voices?.length ?? 0
        badge.className = `source-state ${info?.hasKey ? 'ok' : 'off'}`
        badge.textContent = info?.hasKey ? (count ? t`${count} 个音色` : t`密钥已保存`) : t`没设置`
      }
      return { badge, update }
    }
    const fishBadge = keyBadge('fish')
    const minimaxBadge = keyBadge('minimax')
    const mossBadge = keyBadge('moss')

    const speakers = providers.filter(p => p.api !== 'anthropic-messages')
    const openai = el('details', { class: 'voice-source', open: Boolean(media.ttsProvider) }, [
      el('summary', {}, [el('span', { text: t`供应商的朗读接口（OpenAI 兼容 /audio/speech）` }), state('openai')]),
      serviceLinks('voice:openai', t`常用的朗读接口，在「管理供应商」里添加后在这里选：`),
      el('div', { class: 'grid' }, [
        field(t`供应商`, el('select', { name: 'ttsProvider' }, [option('', speakers.length ? t`不用` : t`先在「供应商」里添加`, media.ttsProvider), ...speakers.filter(openaiStyle).map(p => option(p.id, p.name, media.ttsProvider))])),
        field(t`模型`, comboBox(el, { input: el('input', { name: 'ttsModel', value: media.ttsModel, spellcheck: 'false', placeholder: 'gpt-4o-mini-tts' }), options: () => TTS_MODELS }).box),
      ]),
      field(t`音色（每行一个：ID，后面可以空一格写名字）`, el('textarea', { name: 'ttsVoices', rows: 3, spellcheck: 'false', placeholder: t`coral 温柔\nnova`, text: voiceListText(media.ttsVoices) }),
        t`留空就用模型常见的音色：OpenAI 的 alloy、coral、nova…；硅基流动 FunAudioLLM/CosyVoice2-0.5B 的 8 个预置音色。用供应商自己的地址、密钥和代理设置；gpt-4o-mini-tts 会把回复里的情绪当语气说明。`),
      el('div', { class: 'row voice-actions' }, [listen('openai')]),
    ])

    const fish = el('details', { class: 'voice-source', open: Boolean(voiceKeys.fish?.hasKey) }, [
      el('summary', {}, [el('span', { class: 'voice-source-name' }, ['Fish Audio', netTag('proxy')]), fishBadge.badge]),
      serviceLinks('voice:fish'),
      keyField('fish', 'API Key', voiceKeys.fish, t`fish.audio → API Keys 里创建`, fishBadge.update),
      field(t`模型`, el('select', { name: 'fishModel' }, FISH_MODELS.map(([value, text]) => option(value, text, media.fishModel)))),
      field(t`音色（每行一个：音色页链接或 32 位 ID，后面可以空一格写名字）`, el('textarea', { name: 'fishVoices', rows: 3, spellcheck: 'false', placeholder: t`https://fish.audio/m/0123456789abcdef0123456789abcdef 南晚`, text: voiceListText(media.fishVoices) }),
        t`自己克隆的音色点「从账户读取音色」；别人的音色在 fish.audio 打开，复制地址栏的链接粘贴进来。回复里的情绪放在台词前当语气标签。除 s2.1-pro-free 外按字数计费，账户没余额时换成它；走「设置」里的代理。`),
      el('div', { class: 'row voice-actions' }, [listen('fish'), fromAccount('fish')]),
    ])

    const minimax = el('details', { class: 'voice-source', open: Boolean(voiceKeys.minimax?.hasKey) }, [
      el('summary', {}, [el('span', { class: 'voice-source-name' }, ['MiniMax', netTag('direct')]), minimaxBadge.badge]),
      serviceLinks('voice:minimax'),
      keyField('minimax', 'API Key', voiceKeys.minimax, t`开放平台 → 接口密钥`, minimaxBadge.update),
      el('div', { class: 'grid' }, [
        field(t`站点`, el('select', { name: 'minimaxRegion' }, [option('cn', t`国内站（api.minimaxi.com，直连）`, media.minimaxRegion), option('intl', t`国际站（api.minimax.io，走代理）`, media.minimaxRegion)]), t`密钥只在创建它的站点能用`),
        field(t`模型`, el('select', { name: 'minimaxModel' }, [
          ...MINIMAX_MODELS.map(id => option(id, id, media.minimaxModel)),
          MINIMAX_MODELS.includes(media.minimaxModel) ? null : option(media.minimaxModel, media.minimaxModel, media.minimaxModel),
        ].filter(Boolean))),
      ]),
      field(t`音色（每行一个：voice_id，后面可以空一格写名字）`, el('textarea', { name: 'minimaxVoices', rows: 3, spellcheck: 'false', placeholder: t`留空用系统音色（少女、御姐、精英青年…）`, text: voiceListText(media.minimaxVoices) }),
        t`复刻或设计的音色点「从账户读取音色」，或者把 voice_id 写在这里。按字数计费。`),
      el('div', { class: 'row voice-actions' }, [listen('minimax'), fromAccount('minimax')]),
    ])

    const moss = el('details', { class: 'voice-source', open: Boolean(voiceKeys.moss?.hasKey) }, [
      el('summary', {}, [el('span', { class: 'voice-source-name' }, ['MOSS', netTag('direct')]), mossBadge.badge]),
      serviceLinks('voice:moss'),
      keyField('moss', 'API Key', voiceKeys.moss, t`开放平台 → API Keys`, mossBadge.update),
      field(t`模型`, el('select', { name: 'mossModel' }, mossModels(media.mossModel).map(([value, text]) => option(value, text, media.mossModel)))),
      field(t`音色（每行一个：voice_id，后面可以空一格写名字）`, el('textarea', { name: 'mossVoices', rows: 3, spellcheck: 'false', placeholder: t`留空用音色库里的几个音色（周周、温柔女友声、潇洒仙侠男主…）`, text: voiceListText(media.mossVoices) }),
        t`更多音色在 MOSS Create 的音色库（create.moss.cn/voice/library）：在音色卡片上点复制图标，把 ID 贴在这里；自己克隆或设计的音色点「从账户读取音色」。按用量扣积分。`),
      el('div', { class: 'row voice-actions' }, [listen('moss'), fromAccount('moss')]),
    ])

    // Qwen-Audio-TTS through a provider on Bailian (the 通义千问 template, the one chat uses).
    const bailianSpeakers = speakers.filter(isDashscope)
    const qwen = el('details', { class: 'voice-source', open: Boolean(media.qwenTtsProvider) }, [
      el('summary', {}, [el('span', { class: 'voice-source-name' }, [t`通义千问（阿里云百炼）`, netTag('direct')]), state('qwen')]),
      serviceLinks('voice:qwen'),
      el('div', { class: 'grid' }, [
        field(t`供应商`, el('select', { name: 'qwenTtsProvider' }, [
          option('', speakers.length ? t`不用` : t`先在「供应商」里添加`, media.qwenTtsProvider),
          ...[...bailianSpeakers, ...speakers.filter(p => !isDashscope(p))].map(p => option(p.id, p.name, media.qwenTtsProvider)),
        ]), bailianSpeakers.length ? t`选用「通义千问」模板建的供应商，和对话共用密钥` : t`先用「通义千问」模板建一个供应商（密钥在 bailian.console.aliyun.com 创建）`),
        field(t`模型`, el('select', { name: 'qwenTtsModel' }, [
          option('qwen-audio-3.1-tts-plus', t`qwen-audio-3.1-tts-plus（音质最好）`, media.qwenTtsModel),
          option('qwen-audio-3.1-tts-flash', t`qwen-audio-3.1-tts-flash（更快更便宜，音色多）`, media.qwenTtsModel),
          QWEN_TTS_MODELS.includes(media.qwenTtsModel) ? null : option(media.qwenTtsModel, media.qwenTtsModel, media.qwenTtsModel),
        ].filter(Boolean))),
      ]),
      field(t`音色（每行一个：voice 参数，后面可以空一格写名字）`, el('textarea', { name: 'qwenTtsVoices', rows: 3, spellcheck: 'false', placeholder: t`留空用 4 个系统音色（龙安欢、龙安灵心、龙安风悦、许南川）`, text: voiceListText(media.qwenTtsVoices) }),
        t`flash 模型还有几十个音色（含方言），在百炼文档的 Qwen-Audio-TTS 音色列表里查 voice 参数贴在这里；复刻或设计的音色也贴 voice 参数。音色只能配它所属的模型。回复里的情绪会变成语气指令。按字数计费，国内直连。`),
      el('div', { class: 'row voice-actions' }, [listen('qwen')]),
    ])

    // Gemini's speech models through a provider holding Google's key (the one chat uses).
    const googleSpeakers = speakers.filter(isGoogle)
    let geminiTtsModels = GEMINI_TTS_MODELS
    const geminiProvider = el('select', { name: 'geminiTtsProvider' }, [
      option('', speakers.length ? t`不用` : t`先在「供应商」里添加`, media.geminiTtsProvider),
      ...[...googleSpeakers, ...speakers.filter(p => !isGoogle(p))].map(p => option(p.id, p.name, media.geminiTtsProvider)),
    ])
    const geminiModelPick = comboBox(el, { input: el('input', { name: 'geminiTtsModel', value: media.geminiTtsModel, spellcheck: 'false' }), options: () => geminiTtsModels })
    const fetchModels = el('button', { type: 'button', class: 'btn small', text: t`获取` })
    fetchModels.onclick = guard(async () => {
      if (!geminiProvider.value) throw new Error(t`先选供应商`)
      const { models } = await api('/api/providers/models', { method: 'POST', body: { id: geminiProvider.value } })
      const found = models.filter(id => /tts/i.test(id))
      geminiTtsModels = found.length ? found : GEMINI_TTS_MODELS
      toast(found.length ? t`找到 ${found.length} 个朗读模型，在列表里选` : t`这个供应商没列出朗读模型，列的是常用的`)
      geminiModelPick.open()
    })
    const gemini = el('details', { class: 'voice-source', open: Boolean(media.geminiTtsProvider) }, [
      el('summary', {}, [el('span', { class: 'voice-source-name' }, [t`Gemini 朗读（Google）`, netTag('proxy')]), state('gemini')]),
      serviceLinks('voice:gemini'),
      el('div', { class: 'grid' }, [
        field(t`供应商`, geminiProvider, googleSpeakers.length ? t`选用「Gemini API」或「Gemini Agent Platform」模板建的供应商，和对话共用密钥和代理` : t`先用「Gemini API」或「Gemini Agent Platform」模板建一个供应商（Gemini API 的密钥在 aistudio.google.com 创建）`),
        el('label', {}, [t`模型`, el('span', { class: 'select-with-action' }, [geminiModelPick.box, fetchModels])]),
      ]),
      field(t`音色（每行一个：音色名，后面可以空一格写说明）`, el('textarea', { name: 'geminiTtsVoices', rows: 3, spellcheck: 'false', placeholder: t`留空列出全部 30 个预置音色，例如\nKore 女主\nPuck 男主`, text: voiceListText(media.geminiTtsVoices) }),
        t`预置音色有 Kore、Leda、Aoede（女声）、Puck、Charon、Fenrir（男声）等 30 个，中文也能读。回复里的情绪会变成「用…的语气说」放在台词前。按用量计费，走「设置」里的代理。`),
      el('div', { class: 'row voice-actions' }, [listen('gemini')]),
    ])
    return [openai, fish, minimax, moss, qwen, gemini]
  }

  // ─── 默认对白音色: what a card with no dialogue voice reads in ─────────
  // Offered once a source is set up (sourcesToAsk says when), and picked from what the sources have now.

  /**
   * A key saved on its own is a source set up, with nothing left to 保存: its voices show, and the
   * offer comes when you leave 朗读来源 or close the window. With other changes waiting, 保存 takes it from there.
   */
  const settleVoiceKeys = guard(async () => {
    if (!state.keySaved || settingsMenu.dirty) return
    state.keySaved = false
    if ($('media-dialog').open) await openSettings()
    await offerDefaultVoice()
  })

  async function offerDefaultVoice() {
    const media = state.settings
    if (!media || !('defaultVoice' in media) || media.defaultVoice) return
    const info = await api('/api/media/voices').catch(() => null)
    if (info && sourcesToAsk(info.sources, media).length) await chooseDefaultVoice({ asking: true, info })
  }

  let defaultVoiceDialog = null

  /** Every account's own voices into its list (kept: the pickers only know listed voices). → what went wrong, one line each. */
  async function pullAccounts(sources, stillWanted) {
    const problems = []
    const lists = {}
    await Promise.all(sources.filter(source => ACCOUNT_SOURCES.includes(source.id) && source.configured).map(async source => {
      try {
        const { voices, changed } = await api('/api/media/voices/account', { method: 'POST', body: { source: source.id } })
        if (changed) lists[`${source.id}Voices`] = voiceListText(voices)
      } catch (error) {
        problems.push(t`${source.label} 的账户音色没读到：${error.message}`)
      }
    }))
    if (!Object.keys(lists).length || !stillWanted()) return { problems, changed: false }
    state.settings = (await api('/api/media/settings', { method: 'PUT', body: lists })).media
    return { problems, changed: true }
  }

  /**
   * The window for 默认对白音色. Every way out of it closes it: 否, 取消 or Esc mean no (those sources
   * aren't asked about again), while a source with nothing to pick from yet leaves the question for next time.
   * @param asking - starts on the question, with info (/api/media/voices); else straight on 拉取音色.
   */
  function chooseDefaultVoice({ asking, info = null }) {
    const dialog = (defaultVoiceDialog = defaultVoiceDialog ?? (document.body.appendChild(el('dialog', { class: 'dialog default-voice', 'aria-label': t`默认对白音色` }))))
    if (dialog.open) return Promise.resolve()
    const box = el('form', { class: 'dc-form' })
    const heard = el('form', {}, [el('input', { type: 'hidden', name: 'ttsUrl', value: state.settings?.ttsUrl ?? '' })])
    const ready = () => readyVoiceSources(state.voiceInfo?.sources)
    const asked = () => [...new Set([...(state.settings?.defaultVoiceAsked ?? []), ...ready()])]
    const fresh = () => sourcesToAsk(state.voiceInfo?.sources, { defaultVoice: '', defaultVoiceAsked: state.settings?.defaultVoiceAsked })
    if (info) state.voiceInfo = info
    let answer = 'no' // what closing now means: 'no', 'later' (nothing was refused) or 'set'
    let listsChanged = false
    let pulling = 0 // the pull under way; one cancelled or overtaken comes to nothing
    const button = (text, onclick, cls = 'btn ghost') => el('button', { type: 'button', class: cls, text, onclick })
    const stage = (title, lines, buttons) => box.replaceChildren(...[
      el('h3', { text: title }),
      ...lines,
      el('div', { class: 'row end' }, [el('span', { class: 'grow' }), ...buttons]),
    ].filter(Boolean))
    const say = text => el('p', { class: 'hint', text })
    const warn = text => el('p', { class: 'hint warn', text })

    function question() {
      const { unset } = voiceChoices({ voiceInfo: state.voiceInfo, media: state.settings })
      stage(t`把一个音色设为默认对白音色吗？`, [
        say(t`朗读来源设好了。没选对白音色的卡现在用${unset}读；设了默认音色，这些卡都改用它，卡和角色自己选的音色不受影响。`),
      ], [
        button(t`否`, () => dialog.close()),
        button(t`是，选一个音色`, pull, 'btn primary'),
      ])
    }

    async function pull() {
      const mine = ++pulling
      answer = 'later'
      stage(t`正在拉取音色…`, [say(t`读各个来源的音色，要几秒钟。`)], [button(t`取消`, () => dialog.close())])
      try {
        const sources = (state.voiceInfo ?? await api('/api/media/voices')).sources ?? []
        const { problems, changed } = await pullAccounts(sources, () => mine === pulling && dialog.open)
        listsChanged = listsChanged || (changed)
        const [voiceInfo, browserVoices, providers] = await Promise.all([
          api('/api/media/voices'),
          loadBrowserVoices(),
          api('/api/providers').then(view => view.providers, () => []),
        ])
        if (mine !== pulling || !dialog.open) return
        state.voiceInfo = voiceInfo
        pick(voiceChoices({ voiceInfo, browserVoices, media: state.settings, providers }), problems)
      } catch (error) {
        if (mine !== pulling || !dialog.open) return
        stage(t`音色没拉取到`, [warn(error.message)], [button(t`以后再说`, () => dialog.close()), button(t`重试`, pull, 'btn primary')])
      }
    }

    function pick(choices, problems) {
      const notes = problems.map(warn)
      const first = groups => groups[0]?.[1][0]?.[0] ?? ''
      // The source just set up comes first; what is chosen already, when opened to change it.
      const newest = fresh().map(id => (id === 'bridge' ? choices.voices[0] : choices.sources[id]?.voices?.[0]?.ref)).find(Boolean)
      if (!choices.groups.length) {
        return stage(t`还没有能选的音色`, [
          ...notes,
          say(t`朗读来源里读不到音色：在来源的音色框里写上音色，或者点「从账户读取音色」，保存后再选。`),
        ], [button(t`知道了`, () => dialog.close(), 'btn primary')])
      }
      answer = 'no'
      const picker = voicePickerFrom(choices, { name: 'pick', value: state.settings?.defaultVoice || newest || first(choices.groups), empty: t`选一个音色`, form: heard })
      const select = picker.querySelector('select')
      const go = button(t`设为默认`, null, 'btn primary')
      const follow = () => { go.disabled = !select.value }
      select.addEventListener('change', follow)
      go.onclick = guard(async () => {
        go.disabled = true
        try {
          const { media } = await api('/api/media/settings', { method: 'PUT', body: { defaultVoice: select.value, defaultVoiceAsked: asked() } })
          if (media.defaultVoice !== select.value) throw new Error(t`默认对白音色要重启后台服务后才能保存：关掉所有窗口等一分钟，再从桌面图标打开。`)
          state.settings = media
          answer = 'set'
          dialog.close()
          toast(t`默认对白音色：${select.selectedOptions[0]?.text ?? ''}`)
        } finally {
          follow()
        }
      })
      follow()
      stage(t`选默认对白音色`, [
        ...notes,
        el('label', { class: 'dc-field' }, [el('span', { text: t`音色` }), picker]),
        say(t`没选对白音色的卡都用它读，云端音色按字数计费。之后在「设置 → 配图与朗读 → 朗读 → 默认对白音色」里改。`),
      ], [button(t`取消`, () => dialog.close()), go])
    }

    return new Promise(resolve => {
      dialog.replaceChildren(box)
      dialog.addEventListener('close', async () => {
        pulling++
        stopPreview()
        if (answer === 'no' && asking) {
          await api('/api/media/settings', { method: 'PUT', body: { defaultVoiceAsked: asked() } }).then(view => { state.settings = view.media }, () => {})
        }
        announceSettings()
        // The lists or the default in the settings window are out of date.
        if ((listsChanged || answer === 'set') && $('media-dialog').open) await openSettings()
        resolve()
      }, { once: true })
      box.addEventListener('submit', event => event.preventDefault())
      if (asking) question()
      else pull()
      dialog.showModal()
    })
  }

  /** The voice settings and typed keys as the form shows them, for 试听 and saving. */
  function voiceDraft(form) {
    const value = name => form.elements[name]?.value ?? ''
    const media = Object.fromEntries(VOICE_FIELDS.filter(name => form.elements[name]).map(name => [name, value(name)]))
    const keys = Object.fromEntries(VOICE_SOURCES.filter(id => value(`${id}Key`).trim()).map(id => [id, value(`${id}Key`).trim()]))
    return { media, keys }
  }

  // ─── Voice input (配图与朗读 → 语音输入) ─────────────────────────────
  // Where a recording goes to be written out (web/dictation.js records it). Each
  // choice says where the audio is sent; nothing is recorded before one is picked.

  /** The 语音输入 fields as the form shows them, for 试一试 and saving. */
  function sttDraft(form) {
    return Object.fromEntries(STT_FIELDS.filter(name => form.elements[name]).map(name => [name, form.elements[name].value]))
  }

  let sttTest = null // a 试一试 take, while it listens or is written out: { cancel() }

  /** The 语音输入 page: its body, and its summary and status for the menu row. */
  function dictationParts({ media, providers, form }) {
    const option = (value, text, selected) => el('option', { value, text, selected: value === selected })
    const field = (label, control, hint) => el('label', {}, [label, control, hint ? el('span', { class: 'hint', text: hint }) : null])
    const value = name => form.elements[name]?.value ?? ''
    const writers = providers.filter(openaiStyle)
    const source = el('select', { name: 'sttSource' }, [
      media.sttSource ? null : option('', t`还没选`, media.sttSource),
      option('provider', t`供应商的语音转写接口（云端，不用安装）`, media.sttSource),
      option('browser', t`浏览器自带的语音识别（不用安装）`, media.sttSource),
      option('local', t`自己装的 whisper 服务（本机或局域网）`, media.sttSource),
      option('off', t`不用（不显示麦克风按钮）`, media.sttSource),
    ].filter(Boolean))
    const provider = el('select', { name: 'sttProvider' }, [option('', writers.length ? t`选一个供应商` : t`先在「供应商」里添加`, media.sttProvider), ...writers.map(p => option(p.id, p.name, media.sttProvider))])
    const host = p => {
      try {
        return new URL(p.baseURL).host
      } catch {
        return p.baseURL
      }
    }
    const providerWhere = el('p', { class: 'hint' })
    const providerBox = el('div', {}, [
      serviceLinks('stt:provider', t`有语音转写接口的供应商，在「管理供应商」里添加后在这里选：`),
      el('div', { class: 'grid' }, [
        field(t`供应商`, provider),
        field(t`模型`, comboBox(el, { input: el('input', { name: 'sttModel', value: media.sttModel, spellcheck: 'false', placeholder: t`留空自动选` }), options: () => STT_MODELS }).box),
      ]),
      el('p', { class: 'hint', text: t`模型留空时按供应商选：硅基流动 FunAudioLLM/SenseVoiceSmall（免费），Groq whisper-large-v3-turbo，OpenAI gpt-4o-mini-transcribe，其余 whisper-1。只有对话接口的供应商（DeepSeek、Anthropic 等）转不了。` }),
      providerWhere,
    ])
    const localBox = el('div', {}, [
      serviceLinks('stt:local', t`在这台电脑或局域网里跑 whisper，不用密钥：`),
      el('div', { class: 'grid' }, [
        field(t`服务地址`, el('input', { name: 'sttUrl', value: media.sttUrl, spellcheck: 'false', placeholder: 'http://127.0.0.1:8000/v1' })),
        field(t`模型`, el('input', { name: 'sttLocalModel', value: media.sttLocalModel, spellcheck: 'false', placeholder: t`服务要求时才填` })),
      ]),
      el('p', { class: 'hint', text: t`OpenAI 兼容的服务（speaches、LocalAI 等）填到 /v1，speaches 要填模型，例如 Systran/faster-whisper-small；whisper.cpp 的 server 填到 /inference。录音只发到这个地址，不经过云端；在手机上用时填电脑的局域网地址。` }),
    ])
    const browserBox = el('div', {}, [
      el('p', {
        class: canHear() ? 'hint' : 'hint warn',
        text: canHear()
          ? t`这个浏览器能用：免费、不用设置，边说边出字。`
          : document.documentElement.dataset.edition === 'android' ? t`手机应用里没有浏览器识别：下面选的供应商会替它转写。` : t`这里用不了浏览器识别（要 Edge、Chrome 或 Safari，用 https 或本机地址打开）：下面选的供应商会替它转写。`,
      }),
      el('p', { class: 'hint', text: t`录音不经过酒馆的服务端，由浏览器直接发给它自己的识别服务：Chrome 发给 Google，Edge 发给微软，Safari 发给苹果。` }),
      el('p', { class: 'hint', text: t`用不了浏览器识别的地方（手机应用、用 http 链接打开的手机浏览器）改用下面选的供应商转写；不选的话，那里点麦克风会先请你选。` }),
    ])
    const language = field(t`说的语言`, el('select', { name: 'sttLanguage' }, [
      option('', t`自动识别`, media.sttLanguage),
      option('zh', t`中文`, media.sttLanguage),
      option('en', 'English', media.sttLanguage),
      option('ja', '日本語', media.sttLanguage), // i18n-ignore: each language by its own name
      option('ko', '한국어', media.sttLanguage),
    ]), t`选了语言转得更准、更快；whisper 自动识别时有时会把中文写成繁体。`)

    // 试一试: one take with the form as it is (not saved yet), its text shown here.
    const heard = el('span', { class: 'hint stt-heard' })
    const test = el('button', { type: 'button', class: 'btn small', text: t`试一试` })
    const say = (text, warn = false) => {
      heard.textContent = text
      heard.classList.toggle('warn', warn)
    }
    const idle = () => {
      sttTest = null
      test.textContent = t`试一试`
      test.disabled = false
    }
    test.onclick = async () => {
      if (sttTest?.stop) return sttTest.stop()
      let lib
      try {
        lib = await import('/dictation.js')
      } catch {
        return say(t`语音输入要重启后台服务后才能用：关掉所有窗口等一分钟，再从桌面图标打开。`, true)
      }
      let draft = sttDraft(form)
      // Where the browser has none, the provider beside it is tried, as the microphone button would.
      if (draft.sttSource === 'browser' && !lib.browserRecognition()) {
        if (!draft.sttProvider) return say(t`这里用不了浏览器识别：在下面选一个供应商替它转写`, true)
        draft = { ...draft, sttSource: 'provider' }
      }
      if (draft.sttSource === 'browser') {
        say(t`在听…`)
        test.textContent = t`说完了`
        const take = lib.browserTake({
          language: draft.sttLanguage,
          onText: text => say(text),
          finished(text, failure) {
            idle()
            say(failure || (text ? t`听到：「${text}」` : t`没听清，再说一次`), Boolean(failure) || !text)
          },
        })
        sttTest = { stop: () => take.stop(), cancel: () => take.cancel() }
        return
      }
      if (!lib.canRecord()) return say(t`这个地址的网页不能用麦克风（要 https 或本机地址），试不了；输入框旁的麦克风会改用手机的录音机`, true)
      const mic = lib.microphoneTake({ onTick: seconds => say(t`在听… ${Math.floor(seconds)} 秒，说完点「说完了」`), onLimit: () => sttTest?.stop?.() })
      const controller = new AbortController()
      sttTest = {
        stop: async () => {
          sttTest = { cancel: () => controller.abort() }
          test.disabled = true
          test.textContent = t`转写中…`
          say(t`正在转成文字…`)
          try {
            const blob = await mic.stop()
            if (!blob) return say('')
            const audio = await lib.prepareAudio(blob)
            const { text, by } = await lib.transcribe(audio.blob, { media: draft, names: [getChat()?.names?.char].filter(Boolean), signal: controller.signal })
            say(text ? t`听到：「${text}」（${by}）` : t`没听清，再说一次`, !text)
          } catch (error) {
            if (!controller.signal.aborted) say(error.message, true)
          } finally {
            idle()
          }
        },
        cancel: () => mic.cancel(),
      }
      test.textContent = t`说完了`
      say(t`正在打开麦克风…`)
      try {
        await mic.start()
      } catch (error) {
        idle()
        say(error.message, true)
      }
    }
    const testRow = el('div', { class: 'row voice-actions' }, [test, heard])

    const sync = () => {
      const picked = source.value
      // With the browser's recognition, the provider is for where there is none.
      providerBox.hidden = picked !== 'provider' && picked !== 'browser'
      localBox.hidden = picked !== 'local'
      browserBox.hidden = picked !== 'browser'
      language.hidden = !picked || picked === 'off'
      testRow.hidden = !picked || picked === 'off'
      const chosen = writers.find(p => p.id === provider.value)
      providerWhere.textContent = !chosen
        ? ''
        : picked === 'browser'
          ? t`用不了浏览器识别的地方，录音发给 ${chosen.name}（${host(chosen)}）转成文字。`
          : t`录音发给 ${chosen.name}（${host(chosen)}）转成文字，用这个供应商的密钥和代理设置。`
    }
    source.addEventListener('change', sync)
    provider.addEventListener('change', sync)
    sync()

    const need = () => {
      const picked = value('sttSource')
      if (!picked) return t`还没选`
      if (picked === 'provider' && !value('sttProvider')) return t`没选供应商`
      if (picked === 'local' && !value('sttUrl').trim()) return t`没填地址`
      return ''
    }
    return {
      body: [
        field(t`语音输入用`, source, t`供应商和浏览器识别都不用安装任何东西。whisper 服务要你自己装好、开着，CicaTavern 不会替你下载模型。`),
        browserBox,
        providerBox,
        localBox,
        language,
        testRow,
        el('p', { class: 'hint', text: t`点输入框旁的麦克风开始录音，说完再点一下；转出来的文字填进输入框，看过再发，不会自动发送。酒馆不保存录音。` }),
      ],
      summary: () => {
        const picked = value('sttSource')
        if (!picked) return t`还没选：点这里选录音交给谁转成文字`
        if (picked === 'off') return t`不用（不显示麦克风按钮）`
        const chosen = writers.find(p => p.id === value('sttProvider'))
        if (picked === 'browser') return chosen ? t`浏览器自带的语音识别 · 用不了时改用 ${chosen.name}` : t`浏览器自带的语音识别`
        if (picked === 'local') return value('sttUrl').trim() ? t`本地 whisper · ${value('sttUrl').trim()}` : t`本地 whisper 服务：还没填地址`
        return chosen ? `${chosen.name} · ${value('sttModel').trim() || t`自动选模型`}` : t`供应商：还没选`
      },
      status: () => {
        const missing = need()
        if (missing) return ['need', missing]
        return value('sttSource') === 'browser' && !canHear() && !value('sttProvider') ? ['warn', t`这里用不了`] : null
      },
    }
  }

  let previewing = null // { audio, url } or 'browser'
  function stopPreview() {
    if (previewing === 'browser') speech?.cancel()
    else if (previewing) {
      previewing.audio.pause()
      URL.revokeObjectURL(previewing.url)
    }
    previewing = null
  }

  /**
   * 试听: one sample sentence in a voice (a card's pick) or a source's first
   * voice, with the form's unsaved settings. Browser voices are spoken here.
   */
  const previewVoice = guard(async (button, { voice = '', source = '', form, silent = false, gain = 1 }) => {
    stopPreview()
    const draft = voiceDraft(form)
    const hereVoice = voice.startsWith(BROWSER) || (!voice && !source && !form.elements.ttsUrl?.value.trim())
    if (!voice && !source && silent) throw new Error(t`旁白没选音色：不读旁白`)
    if (hereVoice) {
      if (!speech) throw new Error(t`这个浏览器不能朗读`)
      await loadBrowserVoices()
      const utterance = new SpeechSynthesisUtterance(PREVIEW_LINE)
      const picked = browserVoice(voice)
      utterance.lang = picked?.lang ?? 'zh-CN'
      if (picked) utterance.voice = picked
      previewing = 'browser'
      speech.speak(utterance)
      return
    }
    const label = button.textContent
    button.disabled = true
    button.textContent = t`合成中…`
    try {
      const res = await fetch('/api/media/voices/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-agent-tavern': '1' },
        body: JSON.stringify({ voice, source, text: PREVIEW_LINE, ...draft }),
      })
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || t`试听失败（${res.status}）`)
      const url = await levelledUrl(await res.blob(), gain)
      const audio = new Audio(url)
      previewing = { audio, url }
      audio.onended = () => {
        if (previewing?.audio === audio) stopPreview()
      }
      await audio.play()
    } finally {
      button.disabled = false
      button.textContent = label
    }
  })

  function voiceKeyText(hint, info) {
    hint.hidden = !info?.hasKey
    hint.textContent = info?.hasKey ? t`已保存电脑上酒馆的访问口令（${info.keyHint}），只存在本机服务端；换地址时一起清掉。` : ''
  }

  function naiTokenText(hint, info) {
    hint.classList.toggle('warn', !info?.hasToken)
    hint.dataset.has = info?.hasToken ? '1' : ''
    hint.textContent = info?.hasToken ? t`已保存（${info.tokenHint}）。只存在本机服务端，留空就不改。` : t`还没填令牌`
  }

  function workflowText(info) {
    if (!info) return t`还没导入工作流`
    // Shown as written for import (server/media.mjs keeps them as {{prompt}} and so on).
    const written = { prompt: 'prompt', negative: 'negative_prompt', seed: 'seed', width: 'width', height: 'height', reference: 'char_avatar' }
    const lines = [t`已导入：${info.nodes} 个节点，占位符 ${info.placeholders.map(p => `%${written[p] ?? p}%`).join(' ')}`]
    // What the tavern can change in it (server/media.mjs sizeNodes, withNegative): a server before these says nothing.
    if (info.size && !info.size.set.length) lines.push(t`找不到酒馆能改的宽高，选的画幅不会生效：把 Empty Latent Image 的宽高改成 %width% 和 %height%，再导出（API）导入`)
    if (info.size?.other.length) lines.push(t`${info.size.other.slice(0, 3).join(t`、`)} 也定了尺寸，酒馆不改它，画出来可能不是选的画幅`)
    if (info.unguided) lines.push(t`CFG 是 1（加速版模型常这样），负面提示词不起作用：立绘的「不要背景」只靠正面提示词，抠不干净时可以多画几张`)
    else if (info.negative === false) lines.push(t`负面提示词加不进去，立绘的「不要背景」用不上：把负面提示词改成 %negative_prompt%，再导出（API）导入`)
    return lines.join('\n')
  }

  const save = guard(async (form, hasCard) => {
    const value = name => form.elements[name]?.value ?? ''
    const checked = name => Boolean(form.elements[name]?.checked)
    if (value('imageBackend') === 'novelai' && value('naiWhere') === 'relay' && !value('naiUrl').trim()) throw new Error(t`选了第三方中转，还没填中转站地址`)
    if (value('imageBackend') === 'openai' && value('imageProvider') === IMAGE_URL_PROVIDER && !value('imageUrl').trim()) throw new Error(t`选了手动填地址，还没填接口地址`)
    const before = state.settings?.ttsUrl
    const pastedKey = /#k=/.test(value('ttsUrl'))
    // A source set up or changed has other voices to pick from: show them.
    const voiceSettings = media => JSON.stringify(VOICE_FIELDS.map(name => media?.[name]))
    const voicesBefore = voiceSettings(state.settings)
    const defaultBefore = state.settings?.defaultVoice
    const { media: draftVoices, keys } = voiceDraft(form)
    const { media, novelai, voiceKey, imageKey, ownBackends } = await api('/api/media/settings', {
      method: 'PUT',
      body: {
        imageBackend: value('imageBackend'),
        imageProvider: value('imageProvider'),
        imageUrl: value('imageUrl'),
        ...(value('imageProvider') === IMAGE_URL_PROVIDER && value('imageKey').trim() ? { imageKey: value('imageKey') } : {}),
        imageModel: value('imageModel'),
        imageShape: value('imageShape'),
        imageSizeMode: value('imageSizeMode'),
        imageSizes: Object.fromEntries(SHAPES.map(([shape]) => [shape, value(`imageSize:${shape}`)])),
        imageReference: checked('imageReference'),
        imageEditModel: value('imageEditModel'),
        comfyUrl: value('comfyUrl'),
        ...(form.elements.comfyMode ? Object.fromEntries(['comfyMode', 'comfyTemplate', 'comfyModel', 'comfyClip', 'comfyClip2', 'comfyClipType', 'comfyVae', 'comfySampler', 'comfyScheduler'].map(name => [name, value(name)])) : {}),
        ...(form.elements.comfySteps ? { comfySteps: Number(value('comfySteps') || 24), comfyCfg: Number(value('comfyCfg') || 0) } : {}),
        ...(form.elements.comfyNegative ? { comfyNegative: value('comfyNegative') } : {}),
        geminiImageProvider: value('geminiImageProvider'),
        geminiImageModel: value('geminiImageModel'),
        geminiReference: checked('geminiReference'),
        sdUrl: value('sdUrl'),
        sdSampler: value('sdSampler'),
        sdSteps: Number(value('sdSteps') || 28),
        sdCfg: Number(value('sdCfg') || 6),
        sdNegative: value('sdNegative'),
        naiModel: value('naiModel'),
        naiQuality: value('naiQuality'),
        naiReference: checked('naiReference'),
        naiRefFidelity: Number(value('naiRefFidelity') || 0.8),
        naiRefStyle: checked('naiRefStyle'),
        naiV5Empty: value('naiV5Empty'),
        naiNegative: value('naiNegative'),
        naiToken: value('naiToken').trim(),
        // 第三方中转 with no address yet: the saved one (and its key) left as they are.
        ...(value('naiWhere') !== 'relay' ? { naiUrl: '' } : value('naiUrl').trim() ? { naiUrl: value('naiUrl').trim() } : {}),
        ...(state.ownBackends.length ? { localModels: Object.fromEntries(state.ownBackends.filter(own => form.elements[`localModel:${own.id}`]).map(own => [own.id, value(`localModel:${own.id}`)])) } : {}),
        helperModel: value('helperModel'),
        promptStyle: value('promptStyle'),
        promptDetail: value('promptDetail'),
        imageCount: Number(value('imageCount')) || 1,
        promptRules: value('promptRules'),
        promptSource: value('promptSource'),
        autoImage: checked('autoImage'),
        ...(form.elements.picturePlace ? { picturePlace: value('picturePlace') } : {}),
        ...(form.elements.drawHistory ? { drawHistory: Number(value('drawHistory')) } : {}),
        ttsUrl: value('ttsUrl'),
        ...draftVoices,
        ...(form.elements.defaultVoice ? { defaultVoice: value('defaultVoice') } : {}),
        ...Object.fromEntries(Object.entries(keys).map(([id, key]) => [`${id}Key`, key])),
        autoRead: checked('autoRead'),
        ...sttDraft(form),
      },
    })
    for (const id of VOICE_SOURCES) if (form.elements[`${id}Key`]) form.elements[`${id}Key`].value = ''
    state.settings = media
    announceSettings()
    state.ownBackends = ownBackends ?? state.ownBackends
    const keyHint = form.querySelector('.tts-key-hint')
    if (keyHint) voiceKeyText(keyHint, voiceKey)
    if (form.elements.ttsUrl) form.elements.ttsUrl.value = media.ttsUrl
    for (const [shape] of SHAPES) if (form.elements[`imageSize:${shape}`]) form.elements[`imageSize:${shape}`].value = media.imageSizes?.[shape] ?? ''
    if (form.elements.naiToken) form.elements.naiToken.value = ''
    // A typed image key was saved for the address saved with it: never sent again with another address.
    if (form.elements.imageKey) form.elements.imageKey.value = ''
    form.elements.imageUrl?.dispatchEvent(new CustomEvent('agent-key-saved', { detail: { url: media.imageUrl ?? '', status: imageKey } }))
    if (novelai?.hasToken && form.elements.naiToken) form.elements.naiToken.placeholder = t`留空不改`
    const hint = form.querySelector('.nai-token-hint')
    if (hint) naiTokenText(hint, novelai)
    // Where the saved key is for now: the NovelAI box shows it again (web: syncNaiWhere).
    if (form.elements.naiWhere) {
      form.elements.naiWhere.dataset.saved = novelai?.url ? 'relay' : 'official'
      if (form.elements.naiUrl) form.elements.naiUrl.dataset.saved = novelai?.url ?? ''
      form.elements.naiWhere.dispatchEvent(new Event('change'))
    }
    const cardId = formCardId()
    if (hasCard && cardId) {
      const saved = await api(`/api/cards/${cardId}/media`, {
        method: 'PUT',
        body: { voice: value('voice'), narratorVoice: value('narratorVoice'), style: value('style'), styleNegative: value('styleNegative'), promptRules: value('cardPromptRules'), loras: readLoras(form), roster: collectRoster(form) },
      })
      // Another card's settings (its ⋯) change nothing in the chat that is open.
      if (cardId === state.cardId) {
        state.cardMedia = saved
        announceCardMedia()
      }
    }
    settingsMenu.markClean()
    toast(t`已保存`)
    // A new voice service or source has its own voices: show them, and offer one as the default.
    const sourcesSet = media.ttsUrl !== before || pastedKey || voiceSettings(media) !== voicesBefore || Object.keys(keys).length || state.keySaved
    state.keySaved = false
    if (sourcesSet || media.defaultVoice !== defaultBefore) await openSettings()
    if (sourcesSet) await offerDefaultVoice()
  })

  $('media-dialog').addEventListener('close', stopPreview)
  $('media-dialog').addEventListener('close', settleVoiceKeys)
  $('media-dialog').addEventListener('close', () => {
    sttTest?.cancel()
    sttTest = null
  })
  $('player-redo').addEventListener('click', () => player.redo())
  $('player-toggle').addEventListener('click', () => player.toggle())
  $('player-stop').addEventListener('click', () => player.stop())
  loadSettings()

  /** How loud reading aloud is from now on, the line being read included. */
  function setVoiceVolume(value) {
    try {
      localStorage.setItem(VOICE_VOLUME_KEY, String(value))
    } catch {
      // Private mode: the line being read at least.
    }
    if (player.audio) player.audio.volume = value
  }

  return { voiceVolume, setVoiceVolume, settings: () => state.settings, pictureWork, pictureFailure: nodeId => state.failures.get(nodeId)?.message ?? '', drawMoment, redraw, editPrompt, keepCg, openLibrary, toolsFor: mediaTools, menuFor, hasWardrobe, openWear, gallery, placePictures, openSettings, viewPicture, setCard, afterTurn, flags, readBeat, fillQuick, stopReading: () => player.stop(), toggleReading: () => player.toggle() }
}
