// The app's settings (<data>/settings.json) as the store gives them, cleaned (server/store.mjs settingsFrom, whose
// DEFAULT_SETTINGS says what each is by default), and the API providers (<data>/providers.json), with what a model is
// asked through one of them and what comes back (server/providers.mjs).
import type { RegexScript } from './card.d.ts'
import type { CallTokens } from './usage.d.ts'

// ─── Settings ───────────────────────────────────────────────────────────

/** 努力程度. A model that does not know one is sent the nearest it does (providers.mjs reasoningFields). */
export type Effort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** 思考: asked not to think, or to think as much as it finds right. A chat's own pick goes over it (chatReasoning). */
export type Thinking = 'off' | 'adaptive'

/**
 * settings.json, cleaned. What DEFAULT_SETTINGS has as null for "its defaults" (compaction, memory, basic, appearance…)
 * is filled in by then; what is still null here says what that means.
 */
export interface Settings {
  /**
   * The default model: a subscription model's id or alias ('sonnet'), or `<provider id>/<model id>`. '' where there is
   * no subscription and no provider's model was picked yet.
   */
  model: string
  effort: Effort
  thinking: Thinking
  /** 显示思考过程. */
  showReasoning: boolean
  /** What the model writes the story in, in the player's own words: any text, '' read as 简体中文. */
  language: string
  /** 界面语言; 'auto': the browser's. */
  uiLanguage: 'auto' | 'zh' | 'en' | 'zh-Hant'
  /** How many of the last messages keywords are looked for in; a book's own number goes over it. */
  scanDepth: number
  /** Turns before an entry sent already is sent again. */
  reinjectAfter: number
  /** Every how many turns the whole state is sent again; 0: only when it has to be. */
  stateRefreshEvery: number
  statePresent: boolean
  autoFillUpdate: boolean
  autoFillChoices: boolean
  autoContinue: boolean
  replyToTop: boolean
  dynamicStrip: 'often' | 'rare' | 'off'
  worldRecursion: 'off' | 'keyword' | 'all'
  compaction: Compaction
  memory: MemorySettings
  toolPrompts: ToolPrompts
  /** Characters; 0: nothing asked. A built-in preset's own 正文字数 goes over it. */
  replyLength: number
  /** The preset new chats start with: an imported one's id, 'vn', a 快照's; '' is the basic one. */
  presetId: string
  /** 这张卡的新对话用哪个预设: card id → preset id. A card not here follows presetId. */
  cardPresets: Record<string, string>
  basic: BasicOptions
  vn: VnOptions
  basicEdits: BuiltinEdits
  vnEdits: BuiltinEdits
  /** Whether other devices on the network may connect. Read once, when the server starts. */
  listen: 'local' | 'lan'
  subscription: 'on' | 'off'
  /** An http(s) address, or one of the two words. null: never chosen, the edition's default (server/proxy.mjs). */
  proxy: ProxySetting
  /** 加载酒馆助手脚本库: jQuery, Vue and the like from jsDelivr, for the cards built on them. */
  cdnLibraries: boolean
  /** The version of the 隐私与网络 notice seen last (store.mjs PRIVACY_NOTICE); 0: none. */
  privacyNotice: number
  /**
   * 配图与声音. null: never saved. The store keeps it as it was written, so a field newer than the last save is missing:
   * only what media.mjs cleanMedia gives is a whole MediaSettings. `imageSize` ('WxH'): from before there was imageShape,
   * which cleanMedia reads it into.
   */
  media: (Partial<MediaSettings> & { imageSize?: string }) | null
  appearance: Appearance
  globalBookIds: string[]
  /** Whatever card scripts and templates put there; at most about a megabyte as JSON. */
  globalVars: Record<string, any>
  /**
   * 'plugin:<id>' → the workshop plugin that wrote into chats: `print` is the SHA-256 of its file, `globals` that it
   * wrote globalVars too.
   */
  pluginWriters: Record<string, { print: string; globals: boolean }>
  /** SHA-256 each, the last 2000. */
  workshopRegexSeen: string[]
  /** null: never set up, the page offers its own. */
  quickReplies: QuickReplies | null
  /** `<provider id>/<model id>`, or '' for never picked. */
  readModel: string
  /** 只留最近 N 层, as last used; null: never. */
  hideKeep: number | null
}

/** 'none', 'system', or the proxy's address; null: the edition's default. */
export type ProxySetting = string | null

/** 自动压缩 (context.mjs cleanCompaction). */
export interface Compaction {
  auto: boolean
  /** Of the model's window, 30 to 95. */
  percent: number
  /** The player's own numbers: model ref → tokens. */
  windows: Record<string, number>
  /** 'turns' does as 'both' does: the share always counts. The page saves 'usage' or 'both'. */
  trigger: 'usage' | 'turns' | 'both'
  /** Turns between two (10 to 200); counts unless `trigger` is 'usage'. */
  every: number
}

/** Where a model's window was heard of: the player's number, the provider's list or an error, the app's table, nowhere. */
export type WindowSource = 'set' | 'learned' | 'table' | 'guess'

/** 长期记忆 (context.mjs cleanMemory). */
export interface MemorySettings {
  enabled: boolean
  /** 边玩边整理. */
  tidy: {
    enabled: boolean
    /** Turns, 5 to 30. */
    every: number
    /** 'helper' (the 辅助模型), 'chat' (the chat's own), or `<provider id>/<model id>`. */
    model: string
  }
  /** Characters recalled into a turn, 300 to 20000. */
  budget: number
}

/** The groups of the app's own model calls a player can add words to (context.mjs TOOL_GROUPS). */
export type ToolGroup = 'memory' | 'check' | 'forge' | 'helper'

/** 内置功能的附加提示词; '' for none. */
export type ToolPrompts = Record<ToolGroup, string>

export interface QuickReplies {
  show: boolean
  items: QuickReply[]
}

export interface QuickReply {
  id: string
  label: string
  /** A command starting with `/`, or words. */
  text: string
  /** Put into the input box rather than sent. */
  fill: boolean
}

// ─── The built-in presets (web/shared/basic.js, server/basic.mjs) ───────

type OnOff = 'off' | 'on'

/** What both built-in presets can be set to. An option newer than the save is at its default. */
export interface StoryOptions {
  /** 'greeting': as the opening is written. */
  person: 'greeting' | 'second' | 'third' | 'first'
  style: 'natural' | 'cinematic' | 'delicate' | 'light' | 'classical' | 'webnovel' | 'literary' | 'diary' | 'realist' | 'earthy' | 'calm'
  /** 去人机感. */
  cliche: OnOff
  pace: 'natural' | 'slow' | 'steady' | 'fast'
  /** 防抢话. */
  impersonation: 'off' | 'standard' | 'strict'
  /** 信息隔离. */
  knowledge: OnOff
  /** 防重复. */
  repetition: OnOff
  /** 结尾不抛选择题. */
  noQuiz: OnOff
  /** 写前自查. */
  selfCheck: OnOff
  themes: 'standard' | 'open'
  jailbreak: 'off' | 'soft' | 'strong'
  intimacy: 'restrained' | 'natural' | 'explicit'
  choices: 'off' | 'four'
  timeBox: OnOff
  statusBar: 'off' | 'auto'
  /** 正文字数, in characters; 0: no bound on that side. */
  lengthMin: number
  lengthMax: number
}

/** 基础预设's options (settings.basic, or a 快照's). */
export interface BasicOptions extends StoryOptions {
  /** Never there: what tells these from 视觉小说预设's. */
  dialogue?: undefined
}

/** 视觉小说预设's (settings.vn): the same, and how a visual novel tells it. */
export interface VnOptions extends StoryOptions {
  dialogue: 'more' | 'most' | 'balanced'
  narration: 'brief' | 'minimal' | 'normal'
  scenery: 'brief' | 'normal'
  paging: 'short' | 'normal'
  flavor: 'auto' | 'galgame' | 'adventure'
}

/** Either preset's: `dialogue` tells which. */
export type BuiltinOptions = BasicOptions | VnOptions

/** Where a player's own entry goes: after the narrator's rules, after the options' paragraphs, with each turn. */
export type AddedPlace = 'top' | 'rules' | 'turn'

export interface AddedEntry {
  id: string
  name: string
  content: string
  enabled: boolean
  place: AddedPlace
}

/** A built-in preset's own edits (settings.basicEdits / vnEdits, a 快照's `edits`). */
export interface BuiltinEdits {
  /**
   * Paragraphs rewritten, by key: the paragraph with the option it was written for (`style:cinematic`), so one kept
   * for another option waits until that is picked again.
   */
  texts: Record<string, string>
  /** Keys of the paragraphs switched off. */
  off: string[]
  added: AddedEntry[]
  /** The player's own, after the ones the preset comes with. */
  regexScripts: RegexScript[]
}

/** One paragraph a built-in preset is made of, its macros not yet expanded. */
export interface BuiltinPart {
  key: string
  slot: string
  text: string
}

// ─── Appearance (web/shared/appearance.js) ──────────────────────────────

/** The twelve colours a style sets, by their CSS custom property's name. */
export type PaletteKey = 'bg' | 'pane' | 'surface' | 'raised' | 'line' | 'line-soft' | 'ink' | 'muted' | 'faint' | 'accent' | 'accent-ink' | 'lamp'

/** Each `#rrggbb`, lower case. */
export type Palette = Record<PaletteKey, string>

/** 外观 (settings.appearance). Light or dark is each browser's own, not here. */
export interface Appearance {
  /** 'custom' only with `custom`, 'theme' only with `theme`. */
  style: 'lamp' | 'sakura' | 'bamboo' | 'paper' | 'night' | 'glass' | 'custom' | 'theme'
  /** The picture's file in the data folder's ui/; '' for none. */
  backdrop: string
  /** 0.05 to 1. */
  backdropOpacity: number
  /** 自定义配色, kept while another style is worn; null: never made. */
  custom: CustomPalette | null
  /** The 主题 worn; absent when none is. Since 3.2.0. */
  theme?: WornTheme
  /** 琉璃's choices; absent until it has been used once. Since 3.2.0. */
  glass?: GlassChoices
}

export interface CustomPalette {
  light: Palette
  dark: Palette
}

export interface GlassChoices {
  accent: 'blue' | 'ink' | 'violet' | 'rose' | 'amber' | 'green'
  /** 'scene' and 'image' without a picture are 'plain'. */
  wall: 'plain' | 'soft' | 'flow' | 'scene' | 'image'
  /** 柔光, percent. */
  glow: number
  /** 液态感, percent; 0 is thick and plain. */
  liquid: number
  /** Dialogue tinted. */
  quotes: boolean
}

export interface WornTheme {
  id: string
  name: string
  ui: ThemeUi
}

/** A 主题's 界面. The numbers are percent but for blur and line (pixels): UI_NUMBERS has their bounds. */
export interface ThemeUi extends CustomPalette {
  float: boolean
  solid: number
  blur: number
  round: number
  line: number
  shadow: number
  gloss: number
  /** The app's font and the story's; '' as the player has it. */
  font: '' | 'song' | 'hei' | 'kai' | 'fang'
  story: '' | 'song' | 'hei' | 'kai' | 'fang'
  /** The pictures behind the page, by their files' names; '' for none. */
  wall: { light: string; dark: string; opacity: number }
}

/** 字体与字号: kept by each browser (localStorage 'reading'), not in the settings. */
export interface Reading {
  font: 'song' | 'hei' | 'kai' | 'fang' | 'custom'
  /** The font's name when `font` is 'custom'; '' for none typed yet. */
  custom: string
  scale: number
  leading: number
  ui: number
  /** Pixels; 0: the page's own. */
  width: number
  /** 出字效果. */
  reveal: 'fade' | 'ink' | 'type' | 'sentence' | 'none' | 'whole'
}

// ─── 配图与声音 (server/media.mjs) ───────────────────────────────────────

export type ImageShape = 'square' | 'portrait' | 'landscape'

/** A voice listed for a 朗读来源; `name` may be ''. */
export interface ListedVoice {
  id: string
  name: string
}

/** How pictures are drawn, as a 生图方案 keeps it too (web/shared/draw.js IMAGE_PRESET_KEYS). */
export interface DrawSettings {
  /** 'openai', 'gemini', 'comfy', 'sdwebui', 'novelai', or an image backend of this install's own. */
  imageBackend: string
  /** A provider's id, or '@url' (手动填地址) for the address in imageUrl. */
  imageProvider: string
  imageUrl: string
  imageModel: string
  /** For /images/edits; '': imageModel. */
  imageEditModel: string
  imageShape: ImageShape
  imageSizeMode: 'auto' | 'onemp' | 'custom'
  /** 'WxH' each. */
  imageSizes: Record<ImageShape, string>
  /** The card's avatar goes along through /images/edits. */
  imageReference: boolean
  promptStyle: 'natural' | 'tags'
  promptDetail: 'brief' | 'standard' | 'detailed' | 'full'
  comfyUrl: string
  /** The imported workflow, or 简单模式: one the app builds. */
  comfyMode: 'workflow' | 'simple'
  comfyTemplate: 'checkpoint' | 'unet'
  comfyModel: string
  comfyClip: string
  comfyClip2: string
  /** '': told from the model's name. */
  comfyClipType: string
  /** '': the checkpoint's own. */
  comfyVae: string
  comfySteps: number
  comfyCfg: number
  comfyNegative: string
  comfySampler: string
  comfyScheduler: string
  /** Twelve hex digits of the workflow; '' for none, and in a plan that does not draw with one. */
  comfyWorkflowTag: string
  geminiImageProvider: string
  geminiImageModel: string
  geminiReference: boolean
  sdUrl: string
  sdSteps: number
  sdCfg: number
  sdSampler: string
  sdNegative: string
  naiModel: string
  naiQuality: string
  naiReference: boolean
  naiRefFidelity: number
  naiRefStrength: number
  naiRefStyle: boolean
  /** V5's allowance used up: draw with V4.5, or spend Anlas. */
  naiV5Empty: 'v45' | 'anlas'
  naiNegative: string
  /** Own image backend's id → the model picked for it. */
  localModels: Record<string, string>
}

/**
 * 配图与声音 whole, as media.mjs cleanMedia gives it. No key is here: NovelAI's, the speech services' and 手动填地址's
 * are in files of their own.
 */
export interface MediaSettings extends DrawSettings {
  /** 辅助模型 (`<provider id>/<model id>`): writes image prompts and does the small work beside the story; '' for none. */
  helperModel: string
  promptSource: 'helper' | 'chat'
  /** 1 to 4. */
  imageCount: number
  promptRules: string
  ttsUrl: string
  ttsProvider: string
  ttsModel: string
  /** Empty, as every list of voices here: the service's usual ones. */
  ttsVoices: readonly ListedVoice[]
  fishModel: string
  fishVoices: readonly ListedVoice[]
  minimaxModel: string
  minimaxRegion: 'cn' | 'intl'
  minimaxVoices: readonly ListedVoice[]
  mossModel: string
  mossVoices: readonly ListedVoice[]
  qwenTtsProvider: string
  qwenTtsModel: string
  qwenTtsVoices: readonly ListedVoice[]
  geminiTtsProvider: string
  geminiTtsModel: string
  geminiTtsVoices: readonly ListedVoice[]
  defaultVoice: string
  /** Sources already asked about it, each once. */
  defaultVoiceAsked: readonly string[]
  /** 语音输入. '': not chosen yet, the button asks first. */
  sttSource: '' | 'provider' | 'local' | 'browser' | 'off'
  sttProvider: string
  sttModel: string
  sttUrl: string
  sttLocalModel: string
  /** Two or three letters; '': told by the service. */
  sttLanguage: string
  autoRead: boolean
  autoImage: boolean
  picturePlace: 'inline' | 'end'
  /** 抽图历史: old pictures each place keeps, 0 to 20. */
  drawHistory: number
  imagePresets: readonly ImagePreset[]
  /** The id of the plan last switched to; '' for none. The settings may have changed since (currentImagePreset). */
  imagePresetUsed: string
  /** 我的画风. */
  styleLibrary: readonly { id: string; name: string; style: string; negative: string }[]
  /** An id in styleLibrary; '' for none. */
  defaultStyle: string
}

/** 生图方案. */
export interface ImagePreset {
  id: string
  name: string
  settings: ImagePlan
}

export interface ImagePlan extends DrawSettings {
  /** Only in a plan for NovelAI: '' its own address, else a relay's. Absent in one saved before plans kept it: any fits. */
  naiUrl?: string
}

/** The media settings as the page reads them (GET /api/media/settings): with NovelAI's address, which has a file of its own. */
export interface MediaView extends MediaSettings {
  naiUrl?: string
}

// ─── API providers (server/providers.mjs) ───────────────────────────────

/** The API types the player can pick (providers.mjs APIS). */
export type ProviderApi = 'openai-completions' | 'openai-responses' | 'anthropic-messages' | 'google-generative'

/**
 * A provider as providers.json keeps it (normalizeProvider), its key included: it never leaves the server
 * (PublicProvider is what the page gets). It is read as it was saved, so what is optional here is missing from one
 * saved before the version named, until the player saves it again.
 */
export interface Provider {
  id: string
  name: string
  /** A ProviderApi, or that of a backend the app adds itself (addApi). */
  api: ProviderApi | (string & {})
  baseURL: string
  /** '' for none. A Google JSON credential is kept whole, on one line. */
  apiKey: string
  /** An environment variable the key is read from when apiKey is ''. */
  apiKeyEnv: string
  /** 'global': through the app's proxy. */
  proxy: 'global' | 'direct'
  /** Sent with every request, over the app's own. */
  headers: Record<string, string>
  models: ProviderModel[]
  /** Output cap; 0: none set. */
  maxTokens: number
  /** Seconds without a byte before a request is given up; 0: the app's ten minutes. Since 2.6.0. */
  timeout?: number
  /** null, as the three below: not sent, the service's own default. */
  temperature: number | null
  /** The three since 3.2.0. */
  topP?: number | null
  frequencyPenalty?: number | null
  presencePenalty?: number | null
  /** 额外请求参数, put into the body last. */
  extraBody: Record<string, any> | null
  /** 'off': asked not to think. '': by 设置's 思考. Since 2.4.0. */
  thinking?: '' | 'off'
  /** How long Anthropic keeps the prompt cache. */
  cacheTtl: '5m' | '1h'
  /** 传输方式: only there when off, the whole answer asked for at once. Since 2.8.0. */
  stream?: false
  /** ISO 8601. Absent from one the app adds itself. */
  createdAt?: string
  /** One the app adds itself (store.mjs localProviders): never saved, not on the providers page. */
  local?: true
  /** Of those, one that keeps the conversation itself: it writes stories and no other work goes to it. */
  storyOnly?: boolean
  /** What such a one says of itself in the model list, short and long. */
  note?: string
  noteMore?: string
}

export interface ProviderModel {
  id: string
  /** Absent: shown by its id. */
  label?: string
  /** 能看图, in the player's own word. Absent: not said, what was learned counts (seesPictures). Since 4.0.0. */
  pictures?: boolean
}

/**
 * Enough of a provider to send one request to: a saved one, a form not saved yet (draftProvider), or one made up for a
 * service that is none (NovelAI, a local whisper server).
 */
export type ProviderTarget = Partial<Provider> & Pick<Provider, 'baseURL'>

/** What the page gets of a provider. */
export type PublicProvider = Omit<Provider, 'apiKey'> & {
  hasKey: boolean
  /** The key's last four characters, or whose Google credential it is; '' without a key. */
  keyHint: string
  /** The environment variable named has something in it. */
  envKeySet: boolean
}

/** What this device has learned of models (model-traits.json): `<provider id>/<model id>` → … */
export type ModelTraits = Record<string, {
  /** It turned a picture away once. */
  refused?: boolean
  /** Whether the provider's model list says it takes pictures. */
  listed?: boolean
}>

/** The file 导出 writes. Its `sealed` (since 4.0.1): the same archive with its keys, locked; then the rest has none. */
export interface ProvidersArchive {
  format: string
  version: number
  /** ISO 8601. */
  exportedAt: string
  /** '' when the default model's provider is not in the file. */
  defaultModel: string
  providers: Provider[]
  sealed?: unknown
}

/** A provider's model list. */
export interface RemoteModels {
  models: string[]
  /** Model id → tokens, for those whose entry says. */
  contexts: Record<string, number>
  /** Model id → whether it takes pictures, for those whose entry says; absent where the list never does. */
  pictures?: Record<string, boolean>
}

// ─── What a model is asked, and its answer (providers.mjs complete) ─────

/** 思考 and 努力程度 for one request. */
export interface Reasoning {
  thinking?: Thinking
  /** '' or none: the service's own. */
  effort?: Effort | ''
}

export interface ToolCall {
  id: string
  name: string
  input: any
  /** What the API wants back with it (Gemini's thought signature). */
  extra?: Record<string, any>
}

/** A picture of the player's, read: `data` is base64. */
export interface PictureData {
  type: string
  data: string
}

export interface ModelMessage {
  /** 'tool': the answers to the calls of the one before it, in `results`. */
  role: 'user' | 'assistant' | 'tool' | 'system'
  /** A list: content blocks in the API's own form, a paused reply sent back as it came. Absent from a 'tool' one. */
  content?: any
  pictures?: PictureData[]
  /** Ends what the next requests will start with: a cache breakpoint where the API takes them. */
  cache?: boolean
  /** The same for its first characters: how many. */
  cacheHead?: number
  /** Sent for this turn only. */
  tail?: boolean
  calls?: ToolCall[]
  results?: { id: string; text: string; ok?: boolean }[]
  /** The thinking that goes back with the calls, under the field's name it came in. */
  thought?: { key: string; text: string; by?: string }
  /** `<provider id>/<model id>` that wrote the calls. */
  by?: string
  /** The message as the model wrote it, in Anthropic's blocks. */
  blocks?: any[]
}

export interface ModelTool {
  name: string
  description: string
  /** JSON Schema. */
  parameters: any
}

export interface ModelRequest {
  system?: string
  messages: ModelMessage[]
  /** Its own output cap; absent or 0: the provider's. */
  maxTokens?: number
  /** The cap is only wished for: given up when the model turns it down. */
  softCap?: boolean
  /** A short call: whatever cap the provider's extra fields name counts too. */
  boundedOutput?: boolean
  reasoning?: Reasoning | null
  /** 联网. */
  webSearch?: boolean
  /** Only where nativeTools says so. */
  tools?: ModelTool[]
  toolChoice?: 'auto' | 'none' | 'required' | { name: string }
  /** The tools are a plugin's: refused, they are not held against the model. */
  toolsFromPlugin?: boolean
  /** Anthropic: the fewest input tokens that show the system prompt arrived. */
  expectPrompt?: number
  /** For a `storyOnly` provider: where in its own conversation the turn goes. */
  story?: {
    /** The chat's id. */
    chat: string
    /** The place of the reply before this turn, as it was given (ModelResult.session); null: none to go on from. */
    from: unknown
    /** Which of `messages` is the turn's first. */
    at: number
    /** Nothing goes on from this one. */
    throwaway?: boolean
    /** The 屏蔽词 as they are. */
    words?: unknown
  }
  signal?: AbortSignal
  onDelta?: (text: string) => void
  /** 显示思考过程: there only when it is on, and then the thinking is asked for. */
  onReasoning?: (text: string) => void
  /** Anything of the answer came. */
  onData?: () => void
  /** What was shown so far is taken back: the answer starts over. */
  onRestart?: () => void
  /** The service was busy: asked again (`attempt` of `of`) after `wait` milliseconds. */
  onRetry?: (info: { attempt: number; of: number; wait: number }) => void
  /** Whether the answer may end here: the rest is not read. */
  enough?: () => boolean
}

export interface ModelResult {
  text: string
  /** The text with what was written before the last search (afterSearch), and where that ended. Anthropic only. */
  raw?: string
  cut?: number
  /** Anthropic's content blocks. */
  content?: any[]
  calls?: ToolCall[]
  thought?: { key: string; text: string; by?: string }
  /** null: the service reported none. */
  usage: CallTokens | null
  model: string | null
  /** In the API's own word; null: none given. */
  stopReason: string | null
  /** Absent for an answer that came whole; false: the stream broke off without an end. */
  ended?: boolean
  /** It thought before answering, whether or not the thinking came along. */
  reasoned?: boolean
  /** The thinking as the API gave it, '' for none. */
  reasoning?: string
  search?: { count: number; queries: string[]; sources: { url: string; title: string }[] } | null
  /** Cut off at the output limit. */
  truncated: boolean
  /** The text was found in the thinking, after its closing tag (splitThinking): put on by server/engine.mjs. */
  fromThought?: boolean
  /** The output cap it went out with in the end; 0: the service's own. */
  cap?: number
  /** Gemini: the functions took the place of its search this time. */
  searchDropped?: boolean
  /** A relay dropped the system prompt, found out only when the text was out. */
  systemDropped?: boolean
  /** Where a `storyOnly` provider's conversation stands after it. */
  session?: unknown
}

/** An error of a request to a provider, as providerError reads it. */
export interface ProviderFailure extends Error {
  /** The HTTP status the provider answered with; absent when it never answered. */
  providerStatus?: number
  /** Its whole answer, where the message has the start of it. */
  body?: string
  /** What the player can do about it: shown after the provider's words. */
  hint?: string
  /** Node's code (ECONNRESET…). */
  code?: string
  /** The provider itself was reached before it failed. */
  reached?: boolean
  /** This app ended it, after this many milliseconds of silence. */
  gaveUp?: number
  toolsRefused?: boolean
  systemDropped?: boolean
}
