// A character card as the app keeps it (cards/<id>/card.json), after normalizeCard or importOwnCard in server/cards.mjs,
// and what a card, a preset or the lists beside them hold: regex scripts, presets, 你的角色, 文风.
// A card's file before that (SillyTavern's V1, V2 or V3, the raw card) is unknown JSON: StCard is only its outer shape.
import type { BuiltinEdits, BuiltinOptions } from './settings.d.ts'
import type { Plot } from './plot.d.ts'
import type { WorldBook } from './worldbook.d.ts'

export type { Plot } from './plot.d.ts'

/** JSON a file handed over, known to be an object and no more: any field may be missing or be anything. */
export type FileJson = Record<string, any>

// ─── Regex ──────────────────────────────────────────────────────────────

/** A SillyTavern regex script as normalizeScripts (web/shared/regex.js) keeps it. */
export interface RegexScript {
  /** Unlike any other of its list (withUniqueIds). */
  id: string
  scriptName: string
  /** `/pattern/flags`, or a pattern alone. */
  findRegex: string
  replaceString: string
  /** Taken out of what a match brings in. */
  trimStrings: string[]
  /** What it reads, SillyTavern's numbers: 1 the player's words, 2 the reply, 3 slash commands, 5 world books, 6 the thinking. */
  placement: number[]
  disabled: boolean
  /** With promptOnly, what it changes (effectOf): this one alone the display, the other alone the prompt, else both. */
  markdownOnly: boolean
  promptOnly: boolean
  /** Macros in the pattern: 0 left as they are, 1 filled in, 2 filled in and escaped. */
  substituteRegex: number
  /** How far back it reads, counting from the latest message (0); null: no limit. */
  minDepth: number | null
  maxDepth: number | null
  /** SillyTavern's, unread here; kept for the export. */
  runOnEdit?: boolean
  /** The SHA-256 of the workshop file it came out of. Only the server puts it on, and no file goes out with it. */
  workshopPrint?: string
  /** In a chat's own changes (chat.regexChanges): the plugin that wrote it, `plugin:<id>`. */
  by?: string
}

// ─── Status bar and cover ───────────────────────────────────────────────

export type StatusShow = 'meter' | 'number' | 'rating' | 'text' | 'long' | 'badge' | 'tags' | 'list' | 'stats' | 'table' | 'flag' | 'map' | 'types' | 'forms' | 'bonds' | 'flags' | 'hidden'

export interface StatusField {
  /** Of the variable, from the story's state. */
  path: string
  label: string
  show: StatusShow
  /** Of a meter, a rating (max alone), bonds and flags. */
  min?: number
  max?: number
  /** Of bonds and flags: the member of each entry that holds the number. */
  key?: string
  /** Of bonds and flags: names for how far the number has come. */
  steps?: { name: string; at: number }[]
  /** The card keeps the variable as old MVU cards do, [value, what it means]: the first is shown. */
  pair?: boolean
  page?: string
}

export interface MapPlace {
  name: string
  short?: string
  zone?: string
  /** 0 to 100, both or neither. */
  x?: number
  y?: number
  /** The map editor does not move it. */
  locked?: boolean
  /** Names it had, which a chat's variables may still use. */
  aliases?: string[]
}

export interface StatusMap {
  places: MapPlace[]
  /** The path of the variable that says where the player is. */
  here?: string
  /** The id of the 场景 whose picture it is drawn on. */
  scene?: string
}

/** 定制外观. */
export interface StatusSkin {
  name?: string
  css: string
  /** 画装饰图's prompts, by slot (DECOR_SLOTS). */
  decor?: Record<string, string>
  /** The theme it is worn over; absent: from nothing. */
  base?: string
}

/** A status bar as cleanStatusSpec (web/shared/status.js) keeps it. */
export interface StatusSpec {
  title: string
  fields: StatusField[]
  /** Absent: the plain one. */
  theme?: string
  palette?: { bg: string; ink: string; accent: string }
  skin?: StatusSkin
  portrait?: boolean
  scene?: boolean
  effect?: string
  /** 小手机. */
  phone?: boolean
  layout?: string
  map?: StatusMap
  /** Variables past what a bar holds: how many it leaves out. */
  more?: number
}

/** 开局选择: a variable of the chat the player sets on the cover before the story starts. */
export interface CoverChoice {
  label: string
  path: string
  /** The first is the card's own. */
  options: string[]
  /** The one of the cast it says the sex of. */
  who?: string
}

/** 开场页 as cleanCover (web/shared/cover.js) keeps it. */
export interface CardCover {
  tagline: string
  lines: string[]
  /** What to call each opening, in the card's order; '' for one without. */
  openings?: { title: string; brief: string }[]
  choices?: CoverChoice[]
  effect?: string
  /** false: no one stands at its side. */
  figure?: false
  /** Absent: the first one. */
  layout?: 'book' | 'scroll' | 'gallery'
  /** false: it stays here, and the card goes to SillyTavern with its own openings. */
  st?: false
}

// ─── Cast and pictures ──────────────────────────────────────────────────

/** 衣柜: something a cast member can wear besides the usual outfit. */
export interface Outfit {
  id: string
  name: string
  /** English tags for the picture. */
  tags: string
  /** When it is worn, in the author's words. */
  when: string
  /** The names it had, newest last, which older marks of the story still say. */
  was?: string[]
}

/** Someone of 角色名册 (server/roster.mjs cleanRoster). Whether they have a reference picture is only on disk. */
export interface RosterEntry {
  id: string
  name: string
  /** Other names, with commas or 、 between. */
  aliases: string
  kind: 'girl' | 'boy' | 'other'
  /** The player character; one at most. */
  player: boolean
  looks: string
  /** The usual outfit. */
  outfit: string
  wardrobe?: Outfit[]
  /** 新对话默认穿: an outfit's id; absent: the usual one. */
  wearStart?: string
  /** A variable of the card's own that says what they wear. */
  wearPath?: string
  lora: string
  loraTrigger: string
  loraStrength: number
  /** '': the card's dialogue voice. */
  voice: string
  /** Percent; absent: 100. */
  volume?: number
  /** 默认语气. */
  tone?: string
  /** Drawn whole, not to the waist: a 形态. */
  whole?: boolean
}

export interface StyleLora {
  lora: string
  trigger: string
  strength: number
}

/** 配图与声音 of one card (server/media.mjs cleanCardMedia). */
export interface CardMedia {
  /** '': the settings' voice. */
  voice: string
  narratorVoice: string
  /** 名册外的人: '' the dialogue voice, '-' not read. */
  otherVoice: string
  /** 这张卡本身是谁: '' decided by itself, 'name', 'none', or a cast entry's id. */
  cardSelf: string
  style: string
  styleNegative: string
  promptRules: string
  /** 画风 LoRA. The first is also in the three fields after it, where builds before the list kept their one. */
  loras: StyleLora[]
  lora: string
  loraTrigger: string
  loraStrength: number
  roster: RosterEntry[]
}

export interface CgPicture {
  /** Under cards/<id>/cgs/, a picture or a short video. */
  file: string
  /** ISO 8601; absent on one a card's own list brought (native-assets.mjs). */
  at?: string
}

/** A named group of the card's CG (cards/<id>/cgs.json, server/card-cgs.mjs). */
export interface CgGroup {
  id: string
  name: string
  aliases: string[]
  note: string
  /** 假动态; absent: still. */
  motion?: string
  /** 出现条件 (web/shared/vn.js cleanCgWhen); absent: always. */
  when?: any
  keys?: string[]
  pictures: CgPicture[]
  /** 卡的画风: the same moment in the card's other styles, by the style's id. */
  styles?: Record<string, CgPicture[]>
  at?: string
}

// ─── The card's scripts ─────────────────────────────────────────────────

/** What one of the Tavern Helper scripts is, read from its text when it came in (server/helper-scripts.mjs). */
export interface HelperItem {
  name: string
  /** As its author left it; in a preset, or of the player's own scripts, as the player switched it. */
  on: boolean
  /** 'hooks' runs on the server, the ones for the page are web/card-scripts.js's (runsOnPage). */
  kind: 'mvu' | 'schema' | 'schema-remote' | 'upkeep' | 'updater' | 'hooks' | 'transport' | 'recall' | 'background' | 'custom'
  /** It only loads itself from an address. */
  remote: boolean
  hosts: string[]
  buttons: string[]
  /** What it uses, told from its code (USES). */
  uses: string[]
  /** Tavern Helper's functions it calls that are not here. */
  missing: string[]
  /** It works on SillyTavern's own page, or its server. */
  stPage: boolean
  stRequest: boolean
  about: string
  /** What is lost of it here; 'lost' only on lists from before the kinds that run here. */
  effect: 'none' | 'some' | 'lost'
}

/** A Tavern Helper script with its text (server/preset-scripts.mjs keptScripts); a card's own stay in its file, as they came. */
export interface HelperScript {
  id: string
  name: string
  content: string
  enabled: boolean
  button?: { enabled: boolean; buttons: { name: string; visible: boolean }[] }
  info: string
  /** Its own variables, as its author shipped them. */
  data?: Record<string, any>
  /** The plugin it came with, by id (server/plugins.mjs). */
  plugin?: string
  /** The name its plugin's storage began under, where that was another. */
  keptAs?: string
}

/** What the workshop's scan said a card's code does; `code` false: it found none. */
export interface WorkshopScripts {
  uses: string[]
  /** The hosts its frames may reach. */
  hosts: string[]
  /** '' where there was no code to read. */
  sha256: string
  code?: false
}

// ─── 素材包 ──────────────────────────────────────────────────────────────

export interface AssetFile {
  name: string
  url: string
  format: string
  size: number
  sha256: string
}

/** Either the files, or the address of a list of them that its author may change. */
export type AssetPack = { manifestUrl: string; version?: undefined; files?: undefined } | { manifestUrl?: undefined; version: string; files: AssetFile[] }

/**
 * Which file of the 素材包 is what of the card. As the card's author wrote it, only `version` looked at: each part is
 * checked where it is read (server/native-assets.mjs).
 */
export interface AssetBindings {
  version: 1
  roster?: any
  sprites?: any
  expressions?: any
  outfits?: any
  scenes?: any
  cgs?: any
  images?: any
  foes?: any
  skills?: any
  cover?: any
  /** Hashes of the files older versions of the card came with: one of those on disk may be replaced. */
  originals?: any
}

// ─── The card ───────────────────────────────────────────────────────────

export interface Card {
  id: string
  name: string
  description: string
  personality: string
  scenario: string
  firstMes: string
  alternateGreetings: string[]
  mesExample: string
  systemPrompt: string
  postHistoryInstructions: string
  creatorNotes: string
  creator: string
  tags: string[]
  /** The kind of file it came in: 'v1', 'chara_card_v2'… */
  spec?: string
  /** The lorebook in the card itself; null: none. */
  book: WorldBook | null
  regexScripts: RegexScript[]
  /** SillyTavern's Character's Note: the tail of each turn. */
  depthPrompt: string
  /** How many Tavern Helper scripts its file has. */
  helperScripts: number
  /** What they are; null or absent: imported before that was kept. */
  helperList?: HelperItem[] | null
  /** The schema script among them, '' for none. Absent: not looked for yet (engine.mjs cardWithSchema fills it in). */
  mvuSchema?: string
  /** The six from here on: absent on a card brought in before the version named, which nothing fills in. Since 1.6. */
  statusBar?: StatusSpec | null
  /** 开场页. Since 2.5. */
  cover?: CardCover | null
  /** The player's name on this card; '' the one in the settings. Since 1.6.2. */
  userName?: string
  /** 只读变量, by path. Since 2.5. */
  readOnly?: string[]
  /** 剧本. Since 2.7. */
  plots?: Plot[]
  /** The one a new chat starts on, by id; '' none. Since 2.7. */
  defaultPlot?: string
  /** The library's books mounted on it. */
  worldbookIds: string[]
  /** avatar.png is there, the card's file in it. */
  hasAvatar: boolean
  /** ISO 8601. */
  importedAt: string

  /** 配图与声音; absent: never set. Read it with cleanCardMedia: one kept by an older version lacks what came since. */
  media?: CardMedia
  /** 开场页的图 picked for the card: when, in milliseconds. Absent: none. */
  coverArt?: number
  assetPack?: AssetPack
  assetBindings?: AssetBindings

  /** Where it sits in the list; all absent on a card never moved. */
  group?: string
  archived?: boolean
  /** ISO 8601, while it is archived. */
  archivedAt?: string
  pinned?: boolean
  favorite?: boolean

  /** 脚本 off: none of its code runs. */
  scriptsOff?: boolean
  /** Why the app turned them off ('malicious'); the player may still turn them on, which takes it away. */
  scriptsLock?: string
  /** It came from the workshop, and this is what its code may do. null or absent: held to nothing. */
  workshopScripts?: WorkshopScripts | null
  /** Its install from the workshop stopped part-way: held till it is finished. */
  workshopPending?: boolean
  /** Raised by versions up to 4.0 to have its permissions asked again. */
  grantsEpoch?: number
  /** The SHA-256 of the file it came in, and what its content was then (cardPrint): absent for one out of a zip. */
  fileSha256?: string
  filePrint?: string
  /** The name a script brought it in by, where that is not its own (importRawCharacter). */
  fileName?: string

  /** The hidden card 直连对话's chats are on. */
  direct?: boolean
  /** 读小说: a book's card. */
  novel?: boolean
}

/** A card about to leave the app: with its rule books, which are files of their own beside it (server/game.mjs, sim.mjs). */
export type CardToSend = Card & { game?: any; sim?: any; lookPictures?: any }

/** A card as SillyTavern's V3 file. */
export interface StCard {
  spec: string
  spec_version: string
  data: FileJson
}

/** A card in the list (cardSummary); GET /api/cards adds avatarVersion and what the workshop says of it. */
export interface CardSummary {
  id: string
  name: string
  creator: string
  tags: string[]
  hasAvatar: boolean
  /** 0: none. */
  coverArt: number
  /** How many openings are not empty. */
  greetings: number
  hasAssetPack?: boolean
  /** 动态 CG among its 素材包. */
  assetVideo?: boolean
  bookEntries: number
  bookEnabled: number
  bookConstant: number
  worldbookIds: string[]
  creatorNotes: string
  regexScripts: number
  helperScripts: number
  pageScripts: boolean
  hasSchema: boolean
  mvu: boolean
  importedAt: string
  group: string
  scriptsOff: boolean
  scriptsLock: string | null
  /** null: no limit. */
  workshopHosts: string[] | null
  grantsEpoch: number
  archived: boolean
  pinned: boolean
  favorite: boolean
  wardrobe: boolean
  cast: boolean
  novel?: boolean
  avatarVersion?: string | null
  workshop?: boolean
  /** Why the workshop holds its scripts for now: 'abyss', 'adult', 'unknown'. */
  workshopHeld?: string
}

// ─── Presets ────────────────────────────────────────────────────────────

export interface PresetPrompt {
  /** SillyTavern's identifier. */
  id: string
  name: string
  role: 'system' | 'user' | 'assistant'
  /** '' for a marker. */
  content: string
  /** A place the app fills in (the card, a world book, the chat history). */
  marker: boolean
  /** In the chat, `depth` messages from its end. */
  absolute: boolean
  depth: number
  enabled: boolean
  /** 阻止覆盖: the card's own prompt does not take its place. */
  forbidOverrides?: boolean
  /** What a script keeps on it (Tavern Helper's). */
  extra?: any
}

/** 预设条目的用途: entries, by id, that ask something of the app's own tasks and go with no turn. */
export interface PresetUses {
  compact: string[]
  memory: string[]
  /** true: in place of the app's own words. */
  replace: { compact?: true; memory?: true }
}

export type PresetEffort = 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** Where the entries after the chat history go (presets.mjs POST_MODES). */
export type PostMode = 'prefix' | 'latest' | 'turn'

export interface PresetFormats {
  wi: string
  scenario: string
  personality: string
  exampleChat: string
}

/** null: the file does not say. */
export interface PresetParams {
  temperature?: number | null
  topP?: number | null
  maxTokens?: number | null
  maxContext?: number | null
}

/** A SillyTavern preset as the app keeps it (presets/<id>.json, server/presets.mjs normalizePreset). */
export interface ImportedPreset {
  builtin?: undefined
  base?: undefined
  options?: undefined
  edits?: undefined
  id: string
  name: string
  prompts: PresetPrompt[]
  formats: PresetFormats
  regexScripts: RegexScript[]
  params: PresetParams
  /** Absent on ones imported before there was a choice: 'prefix'. */
  postMode?: PostMode
  importedAt: string
  uses?: PresetUses
  /** Entries pinned to the chat's 快捷开关, by id. */
  quick?: string[]
  /** 自定义思考标签: names of tags. */
  reasoningTags?: string[]
  choiceNames?: string[]
  hideChoiceButtons?: boolean
  /** It asks for 显示思考. */
  showThoughts?: boolean
  /** It asks for a 努力程度; absent: the settings'. */
  effort?: PresetEffort
  /** Extensions of SillyTavern's it was made for that do something to a request here undone (presetCompatibility). */
  externalSteps?: ('request' | 'tools' | 'response')[]
  /** What scripts keep in its extensions, but for the regex and the scripts themselves. */
  extensions?: Record<string, any>

  /** How many Tavern Helper scripts it has. */
  helperScripts: number
  helperList?: HelperItem[]
  /** Their text is kept beside it, so they run. */
  helperSaved?: boolean
  /** ISO 8601. */
  helperReadAt?: string
  /** What the player lets them do (web/shared/frame-permissions.js). */
  scriptPermissions?: Record<string, any>
}

/** 预设快照 of a built-in preset, as kept: a set of its options and edits; the prompts are the app's own. */
export interface PresetCopy {
  id: string
  builtin: true
  /** The built-in preset it copies, by id. */
  base: string
  name: string
  options: BuiltinOptions
  edits: BuiltinEdits
  /** Empty, for what reads any preset's file. */
  prompts: PresetPrompt[]
  regexScripts: RegexScript[]
  importedAt: string
}

/** A built-in preset, or a 快照 of one, as a chat is told with it (server/basic.mjs). Never saved. */
export interface BuiltinPreset extends PresetCopy {
  formats: PresetFormats
  helperScripts: number
  params: PresetParams
  postMode: PostMode
  /** It is a 快照. */
  copy?: boolean
}

/** A preset's file. */
export type KeptPreset = ImportedPreset | PresetCopy
/** The preset a chat uses: tell the two apart by `builtin`. */
export type Preset = ImportedPreset | BuiltinPreset

// ─── 你的角色 and 文风 (server/personas.mjs, web/shared/personas.js) ───────

export interface Persona {
  id: string
  /** The player's name in the story. */
  name: string
  /** A note in the list, never sent. */
  title: string
  description: string
  /** 我的头像: a file of server/avatars.mjs, never sent; '' once taken off. Absent: none, or not said (keepAvatars). */
  avatar?: string
}

export interface Style {
  id: string
  /** Only for the list. */
  name: string
  text: string
}

export type PickKind = 'persona' | 'style'

/** Either list as saved: never empty. */
export interface PickList<Item extends Persona | Style = Persona | Style> {
  /** What a card that picked none uses. */
  defaultId: string
  items: Item[]
  /** What each card picked for its new chats: the card's id → the item's. */
  cards: Record<string, string>
}
