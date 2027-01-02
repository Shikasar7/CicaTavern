// A chat and its floors (server/chats.mjs): <data>/chats/<id>.json, as the app holds it once server/chat-form.mjs has
// read it (the second form keeps changes between floors; nothing past that file knows of it).
//
// A chat is a tree. Every floor hangs from its `parent`, a floor's other versions beside it, and `sel` says which child
// is shown: the path on screen follows it from the root (activePath). A floor is one of three, told apart by `role` and
// the root's id: the opening, what the player sent, what the model replied. What only the other kind has reads as
// undefined, so a path can be gone through without asking which one a floor is.
//
// Nothing here is migrated on reading: a chat from an older version lacks what came later. `(since N)`: a chat, or a
// floor, made before that version has no such field.

import type { Persona, RegexScript, Style } from './card.d.ts'
import type { Plot, PlotProgress, PlotSent, PlotSet, Spoiler, Tightness } from './plot.d.ts'
import type { CallTokens } from './usage.d.ts'
import type { WorldBook, WorldEntry } from './worldbook.d.ts'

/** The story's variables: whatever the card, its scripts and the model made them. Old MVU values are [value, "description"]. */
export type StateTree = Record<string, any>

/** A change to variables, played back by server/state.mjs applyWrites. */
export interface VariableWrite {
  op: 'replace' | 'remove'
  /** A JSON pointer; '' the whole. */
  path: string
  value?: any
}

/** What {{char}} and {{user}} are in a chat. */
export interface ChatNames {
  char: string
  user: string
}

// ─── What stands on a floor ──────────────────────────────────────────────────

/** A picture drawn, or chosen, for a reply. The file is in media/<chat>/. */
export interface DrawnPicture {
  file: string
  prompt: string
  /** What drew it, in words. */
  backend: string
  /** ISO 8601; '' on old ones. */
  at: string
  /** Where it was chosen from; absent: it was drawn. */
  source?: 'upload' | 'gallery'
  width?: number
  height?: number
  /** Words of the reply it stands by; absent: at its end. */
  anchor?: string
  note?: string
  /** 抽图历史: those it was drawn again over, newest first. */
  history?: DrawnPicture[]
}

/** 聊天发图: a picture the player sent (server/chat-pictures.mjs). The file is in media/<chat>/ too. */
export interface SentPicture {
  file: string
  w: number
  h: number
  bytes: number
  /** 以后不发给模型. */
  off?: boolean
}

/** 直连对话: a file that came with a message, its text with it. */
export interface SentFile {
  id: string
  name: string
  kind: string
  text: string
  chars: number
  /** How long it was before it was cut. */
  total: number
}

/** 【检定】 a reply stopped on. */
export interface CheckGate {
  kind: 'check'
  stat: string
  dc: number
  /** What helps, and what it cannot do without. */
  item?: string
  needs?: string
}

/** 【战斗】 a reply stopped on. */
export interface BattleGate {
  kind: 'battle'
  foes: { name: string; count: number; tier: string; power?: string }[]
  /** 先手, a foe hurt already…: how it opens. */
  opening?: any
  /** 切磋. */
  spar?: boolean
}

/** The mark a reply stopped on, for the player to roll or fight (web/shared/game/marks.js). */
export type Gate = CheckGate | BattleGate

/** A roll, as rollCheck gives it (web/shared/game/sheet.js). */
export interface CheckResult {
  stat: string
  roll: number
  modifier: number
  total: number
  dc: number
  tier: 'crit' | 'success' | 'close' | 'fail'
  /** The thing it needed and the player has not. */
  lacks?: string
  ails?: { name: string; by: number }[]
  aid?: { name: string; by: number }
}

/** A fight, as fightResult tells it (web/shared/game/encounter.js), the rest of it for the story and the page. */
export interface BattleResult {
  /** `story`: 交给剧情, never played. */
  over: 'won' | 'lost' | 'fled' | 'story'
  foes: string
  [detail: string]: any
}

/** 游戏规则's sheet of the player and the party (web/shared/game/sheet.js sheetOf), kept whole on each reply. */
export interface GameSheet {
  /** 按角色定开局: what the start was read as, and how often it was rolled again. */
  startPick?: any
  [field: string]: any
}

/** 模拟经营's board (web/shared/sim/engine.js), kept whole on each reply. A damaged one is mended as it is read. */
export type SimBoard = Record<string, any>

/** One thing the player did on the sheet or the board with a message. */
export interface GameOp {
  op: string
  [detail: string]: any
}

/** Where a reply ended in a Claude subscription session: the next turn resumes or forks there. */
export interface SessionPoint {
  sessionId: string
  uuid: string
}

/**
 * Why a reply is not whole. true: the output limit. From upstream: 'paused' mid-search, 'filtered' by the content check,
 * 'dropped' with no word that it was over, 'halfway' in the middle of a sentence. Here: 'stopped' by the player, 'broken'
 * by an error, 'timeout'.
 */
export type Truncated = true | 'paused' | 'filtered' | 'dropped' | 'halfway' | 'stopped' | 'broken' | 'timeout'

/** How a provider's API answered. */
export interface ReplyApi {
  /** The provider's id. */
  provider: string
  /** The name the service answered with, which a relay may have changed. */
  model: string
  truncated?: Truncated
  /** The output limit it ran into, in tokens, and who set it. */
  cap?: number
  capFrom?: 'provider' | 'model' | 'default'
  /** The reason the service gave for ending. */
  stop?: string
  /** The app itself went in the middle of it (since 4.1). */
  closed?: boolean
  /** 只有思考: thinking and no text, at its own end or at the limit. Counts only while the text is empty (awaitsBody). */
  thoughtOnly?: 'end' | 'cap'
  /** The text was at the end of the thinking. */
  fromThought?: boolean
  /** 自动续写: how many times it was written on. */
  more?: number
  /** Which round of a plugin's rescue it is from. */
  rescued?: number
  /** Pictures of the history the model did not get. */
  picturesLeft?: number
  /** 联网 gave way to the app's tools. */
  searchDropped?: boolean
  /** What plugins changed of the request and the reply (server/transport-turn.mjs summary). */
  transport?: any
  /** What scripts on the page changed of the request: whose, and which part. */
  pageRequest?: { by: string[]; system?: boolean; history?: boolean }
  /** The place in a conversation the provider keeps itself, with a print of the chat up to here (server/story-session.mjs). */
  session?: { id: string; print?: string; [detail: string]: any }
}

/** 联网: what a reply searched for and drew on. */
export interface SearchResult {
  count: number
  queries: string[]
  sources: { url: string; title: string }[]
}

/** 直连对话's tools: one call, as a reply keeps it (server/tools/calls.mjs keptStep). */
export interface ToolStep {
  id: string
  name: string
  /** What the model wrote before the call. */
  said?: string
  /** The call as written, when it could not be read. */
  raw?: string
  input?: any
  /** Each argument, cut short, for the page. */
  args: Record<string, string>
  /** What the tool answered, as later turns are given it. */
  kept: string
  ok: boolean
  summary?: any
  ms: number
  /** Of a call in the API's own format: the model, the answer it was in, and what the API wants back with it. */
  by?: string
  reply?: string
  extra?: any
  thought?: any
}

/** 这轮变量没更新上 (server/turn-vars.mjs): one thing of a reply's update that did not take. */
export interface VarIssue {
  /** Could not be read; changed nothing; a variable the card does not have; against the card's rules. */
  kind: 'unread' | 'idle' | 'unknown' | 'rule'
  /** Absent: `unread`, or a rule and no telling which command broke it. */
  path?: string
  /** Of `idle` one of 'missing', 'notNumber', 'noFrom', 'nothing'; of `rule` the rules' own words. */
  why?: string
  /** A name the card has that is close to it. */
  near?: string
  /** The command as written, cut short. */
  text?: string
  /** The variables broke the rules before this reply already. */
  earlier?: boolean
}

/** A value 修好 changed, as short text; '' for none. */
export interface StateDifference {
  path: string
  from: string
  to: string
}

/** 修好这轮变量. */
export interface VarFix {
  at: string
  model: string | null
  /** The reply as it was left: edited since, the fix can no longer be taken back. */
  text: string
  /** The first six of `count`. */
  changed?: StateDifference[]
  count?: number
  /** The reply before it, for 撤销修复; gone once the story goes on. */
  before?: Partial<Pick<ReplyNode, 'text' | 'state' | 'stateChanges' | 'varIssues' | 'schemaProblem' | 'updateUnread' | 'varFix'>> & { text: string }
}

/** Which of a preset's entries asked for an archive or for memories (plans/57). */
export interface AskRecord {
  presetId: string
  presetName: string
  ids: string[]
  replace: boolean
  truncated?: boolean
  /** Tried and set aside: it was written by the app's own words. */
  dropped?: boolean
}

/**
 * 压缩: the archive made at this floor. What comes after goes on from it; the floors before are for the player only.
 */
export interface CompactionRecord {
  summary: string
  /** The player's turns up to here, those before an import counted in. */
  turns: number
  model: string | null
  usage: CallTokens | null
  /** ISO 8601. Absent on the oldest. */
  at?: string
  /** 只保留最近两轮: no model read the story, and this many turns are only counted. */
  kept?: number
  /** The plugin that wrote it (no model then). */
  by?: { id: string; name: string }
  asks?: { compact?: AskRecord | null; memory?: AskRecord | null }
  /** The 记忆簿 written with it; absent: none was. Newer than the floor's own by `ver` (memoryOf). */
  memory?: MemorySnapshot
  /** The `ver` of the floor's own 记忆簿 as it was made: a newer one is an edit to keep (since 3.2.1). */
  memoryBase?: number
  /** Turns were folded behind a rollback, so the 记忆簿 was left as it was. */
  memorySkipped?: boolean
  /** Only on the root: the story came in as an archive, from this one. */
  imported?: { card: string; title: string; exportedAt: string | null }
  /** Only with `imported`: the turns before the root's reply, oldest first. */
  recent?: { role: 'user' | 'assistant'; text: string }[]
}

// ─── 长期记忆 ────────────────────────────────────────────────────────────────

export type MemoryKind = 'person' | 'event' | 'thing' | 'promise'

/** What is said of a memory besides its text (server/memory-story.mjs). */
export interface MemoryStory {
  /** Story time, in words. */
  when?: string
  people?: string[]
  /** 知情: only they know. Absent: no limit; empty: nobody. */
  knownBy?: string[]
  basis?: 'fact' | 'rumor' | 'guess'
  state?: 'open' | 'done' | 'cancelled' | 'past'
  /** 仅留档: never sent. */
  muted?: boolean
}

/** What tells versions of one thing in the book apart (stampMemory). Books from before 3.2.1 have none of it. */
export interface MemoryStamp {
  rev?: number
  /** ISO 8601. */
  at?: string
  /** The operation that left it so. */
  lastOp?: string
  /** The versions it took the place of, the latest first. */
  previous?: string
  prior?: string[]
}

export interface MemoryEntry extends MemoryStamp {
  id: string
  kind: MemoryKind
  title: string
  keys?: string[]
  text: string
  story?: MemoryStory
  /** The first and last turns it is of; absent: not known. */
  from?: number
  to?: number
  pinned?: boolean
  /** The player wrote or changed it: the model's notes leave it be. */
  edited?: boolean
  source?: MemoryActor
  /** The operation that changed what it says: brought back to the model though it was sent before. */
  correction?: string
}

/** Who changed the book. `import`: it came with a story archive; `sync`: two devices' put together. */
export type MemoryActor = 'edit' | 'plugin' | 'tidy' | 'merge' | 'compaction' | 'sync' | 'import'

/** The 记忆簿, whole, as it stood at a floor (server/memory.mjs snapshotOf). The one in force is the latest on the path. */
export interface MemorySnapshot {
  entries: MemoryEntry[]
  /** The turns read into it so far. */
  turns: number
  /** ISO 8601. */
  at: string
  model?: string | null
  by?: MemoryActor
  /** Counts the changes; before 3.2.1 there was none, and `at` decides. */
  ver?: number
  lastOp?: string
  /** Titles the player took out: not noted again till allowed. */
  blocked?: (MemoryStamp & { id: string; title: string })[]
  /** Ids gone, so that another device's older copy does not bring them back. */
  removed?: (MemoryStamp & { id: string })[]
  /** New ones there was no room for, and whether one was too long to write. */
  skipped?: number
  shortened?: boolean
  /** The preset's 记忆要求 its last note was written by. */
  ask?: AskRecord | null
}

/** A snapshot with where it was found (memoryOf). */
export interface MemoryInForce extends MemorySnapshot {
  nodeId: string
  /** It is the archive's (compaction.memory), not the floor's own. */
  onCompaction: boolean
}

/** One entry's part in a change. */
export interface MemoryChange {
  id: string
  /** Absent: it was not there. */
  before?: MemoryEntry
  /** The banned title it had. */
  block?: MemoryStamp & { id: string; title: string }
  removed?: boolean
  index?: number
  rev?: number
  /** The operation the entry is left at, where that is not this one (sync). */
  expected?: string
}

/** 最近修改与撤销: one change to the 记忆簿. */
export interface MemoryRecord {
  opId: string
  at: string
  actor: MemoryActor
  ver?: number
  count: number
  /** Absent: too large to keep, only `ids` are, and it cannot be undone. */
  changes?: MemoryChange[]
  ids?: string[]
  plugin?: string
}

/** What the page or a plugin asks to do to the book, checked as it is run (applyMemoryOps). */
export interface MemoryOp {
  type: 'add' | 'edit' | 'pin' | 'delete' | 'allow' | 'undo'
  id?: string
  /** `delete`: several at once. */
  ids?: string[]
  entry?: any
  pinned?: boolean
  /** `undo`: the operation. */
  opId?: string
}

/** What a model wrote of memories (server/memory.mjs parseEntries), or a plugin with an archive. */
export interface MemoryNotes {
  entries?: { kind: string; title: string; keys?: any; text: string; story?: MemoryStory; merges?: number[] }[]
  /** Titles. */
  removed?: string[]
  /** The ids by the numbers the request showed them under. */
  refs?: string[]
}

// ─── Floors ──────────────────────────────────────────────────────────────────

interface NodeBase {
  /** Its key in chat.nodes. */
  id: string
  /** As kept: a reply with its update blocks and marks in it. Read `display` to show one. */
  text: string
  /** The child shown; null, or one that is gone: the newest. */
  sel: string | null
  /** ISO 8601. */
  createdAt: string
  /** Rolled back to here: what follows is kept, folded. */
  cut?: boolean
  /** 删除: out of the story and out of what the model reads. It keeps its place in the tree. */
  deleted?: boolean
  /** Deleted, and a turn went on since: its words are gone for good. */
  forgotten?: boolean
  /** 修改: when last, and how often. */
  edited?: { at: string; count: number }
  /** Not written here: from SillyTavern (on the root 'sillytavern'), or a chapter of a book (读小说). */
  imported?: true | 'sillytavern'
  /** The plugins that wrote or changed it, `plugin:<id>`: its pages are theirs until trusted (since 3.0). */
  pluginEdits?: string[]
  /** What went wrong in its templates, in words. */
  templateErrors?: string[]
  /** 换衣服: the player's own change here, by the cast member's id. On the root also what the opening put people in. */
  wear?: Record<string, { id: string; name: string }>
  /** 换画风: the player's choice here: a style by the cast member's id, '*' the whole card; '' follows the card again. */
  artStyle?: Record<string, string>
}

/** What only a player's message has. */
interface SentFields {
  /** What went to the model: the message with the turn's lore and preset text around it. '' once forgotten. */
  prompt: string
  /**
   * 同酒馆: the preset's entries after the message, one per role, as they went. Turns from before 3.2 have
   * { user, system } (engine.mjs tailMessagesOf reads both).
   */
  presetTail?: { messages?: { role: string; content: string }[]; user?: string; system?: string }
  /** 预填: what the reply was begun with. */
  prefill?: string
  /** The worldbook entries that went with it (FoundEntry.ref), and their titles. */
  injected?: string[]
  injectedTitles?: string[]
  /** The scripts' injections that were part of it (since 4.1): 编辑重发 sends them with its new version. */
  sentWith?: ScriptInjection[]
  /** 长期记忆: the entries it brought back (recallKey), and their titles, a plugin's own words among them. */
  recalled?: string[]
  recalledTitles?: string[]
  /** The plugins that chose them, by name. Absent: the app did. */
  recalledBy?: string[]
  /** 应用帮助: the sections it carried. */
  helpIds?: string[]
  files?: SentFile[]
  pictures?: SentPicture[]
  /** How many of `templateWrites`, from the first, the card's scripts made as the turn began (since 4.1). */
  startWritten?: number
  /** Which of the chat's prefixes it went with (chat.prefixEpoch). Absent: the first (since 4.1). */
  prefixEpoch?: number
  /** The variable list it carried (server/dynamic.mjs). `compacted`: the older copies were taken out of the history then. */
  dynamic?: { mode: 'omit' | 'diff' | 'full'; rendered: string; compacted?: boolean }
  /** 只发在场角色的变量: who was still left out after it; empty: nobody any more. */
  stateLeft?: string[]
  /** 游戏规则: the roll or the fight this turn was settled by, what was done on the sheet, and what that wrote. */
  check?: CheckResult
  battle?: BattleResult
  /** It says what a roll or a fight came to, in the app's words. */
  auto?: boolean
  /** 切磋 asked for with this one of the bestiary. */
  spar?: string
  gameOps?: GameOp[]
  gameWrites?: VariableWrite[]
  /** 模拟经营: the same of the board, and what of the sheet the turn went by. */
  simOps?: GameOp[]
  simWrites?: VariableWrite[]
  simSeen?: any
  /** 剧本: the player's own change to the progress, and what the turn told the model. */
  plotSet?: PlotSet
  plotSent?: PlotSent & { of: string }
  /** 读小说: put in ahead of its being opened, so not on the path yet. */
  ahead?: boolean
}

/** What a reply has, and the opening, which is the first of them. */
interface ReplyFields {
  /** `text` as it is shown when the card has no display regex. */
  display: string
  /** The variables after it. */
  state?: StateTree
  /** The card's variable rules rejected them: in their words. On the opening too, once the player has changed them by hand. */
  schemaProblem?: string
  /** The archive made here, and the 记忆簿 as it stood after this floor. */
  compaction?: CompactionRecord
  memory?: MemorySnapshot
  memoryLog?: MemoryRecord[]
  /** null: no session wrote it (a provider's, the opening's, imported). */
  sdk?: SessionPoint | null
  media?: { images?: DrawnPicture[]; [other: string]: any }
  game?: GameSheet
  sim?: SimBoard
  plot?: PlotProgress
  /** How much shorter it is in the session than here (the card's 仅发送 regex); `skipped` says why it could not be. */
  historyTrim?: { removedChars: number; skipped?: string }
}

/** What only a reply of the model has. */
interface RepliedFields {
  /** Which variables the turn set, as dotted paths. */
  stateChanges?: string[]
  /** It has an update block and nothing in it could be read. */
  updateUnread?: boolean
  varIssues?: VarIssue[]
  varFix?: VarFix
  /** 补写变量. */
  filledUpdate?: { at: string; model: string | null }
  /** 重写选项. */
  rewroteChoices?: { at: string; model: string | null; auto?: boolean }
  /** What the card's scripts said with it (their toastr). */
  scriptNotes?: any[]
  /** How it was asked for; null: as written (a subscription's). Absent: not known, or from before 3.2. */
  sentAs?: { api?: string; system?: boolean; prefill?: boolean } | null
  /** Absent: a subscription wrote it, or nobody here did. */
  api?: ReplyApi
  /** The chat's model then: 'provider/model', or a subscription's own name. null: not known. */
  model?: string | null
  /** null: not told (cut off, imported). */
  usage?: CallTokens | null
  /** 补正文: the version without its text, which `usage` was counted with already. */
  usageOf?: string
  timing?: { totalMs: number; firstTokenMs: number | null; forked: boolean; api?: boolean; gapMs?: number }
  /** 显示思考过程. Never sent back. */
  reasoning?: string
  /** The preset's own thinking tags when it was written: it folds by them for good. */
  reasoningTags?: string[]
  /** The thinking a service wants back with every reply while there are tools; not shown. */
  thought?: { key: string; text: string; by: string }
  search?: SearchResult
  /** 应用帮助: what the assistant looked up first. */
  lookups?: { op: string; target: string }[]
  steps?: ToolStep[]
  /** The turn's file changes (server/tools/history.mjs), and that they were taken back. */
  fileRun?: string
  fileUndone?: boolean
  gate?: Gate
  /** The 剧本进度 mark as written. */
  plotMark?: string
  /** 隐藏这一轮: this reply and the message before it are not sent. */
  hidden?: boolean
  /** Its app-wide variables could not be saved. */
  globalWriteFailed?: boolean
  /** What plugins' hooks heard back, with the point of the story it goes with (server/plugin-reads.mjs lineageOf). */
  pluginFeedback?: { marker: string | undefined; rows: any[] }
  /** 读小说: which chapter, from 0. */
  chapter?: number
}

/** What a turn's templates, and the rules after them, wrote to the variables: a regenerate plays it back. */
interface TurnWrites {
  templateWrites?: VariableWrite[]
}

/** The fields of T, not there. */
type Absent<T> = { [K in keyof T]?: undefined }

/** The opening. */
export interface RootNode extends NodeBase, ReplyFields, Absent<SentFields>, Absent<RepliedFields>, Absent<TurnWrites> {
  id: 'root'
  parent: null
  role: 'assistant'
  /** 换开场白: names of variables the last opening wrote that were changed since, and so left (since 3.2). */
  openingKept?: string[]
}

/** What the player sent. */
export interface UserNode extends NodeBase, SentFields, TurnWrites, Absent<ReplyFields>, Absent<RepliedFields> {
  parent: string
  role: 'user'
  openingKept?: undefined
}

/** What the model replied. */
export interface ReplyNode extends NodeBase, ReplyFields, RepliedFields, TurnWrites, Absent<SentFields> {
  parent: string
  role: 'assistant'
  openingKept?: undefined
}

export type StoryNode = RootNode | UserNode | ReplyNode

// ─── The chat ────────────────────────────────────────────────────────────────

/** What an opening's variable macros wrote, for another opening to take back. */
export interface OpeningWrite {
  /** The chat's variables, or the app's. */
  scope: 'local' | 'global'
  name: string
  /** false: it was not there, and `before` is null. */
  had: boolean
  before: any
  after: any
  /** `global`: the variable's write count it was left at (store.mjs GLOBAL_VARS_REV); absent: not counted. */
  rev?: number
}

/** A prompt a script injects (server/injections.mjs). */
export interface ScriptInjection {
  /** Whose: `plugin:<id>`, `card:<id>`, `preset:<id>` or `global:<name>`. Absent: from before that was kept. */
  from?: string
  id: string
  /** 'none': only looked through for keywords. */
  position: 'in_chat' | 'none'
  depth: number
  role: 'system' | 'assistant' | 'user'
  content: string
  scan: boolean
  /** Goes with one turn. */
  once?: boolean
  /** A `once` one that is part of the player's message (what they did in the card's picture): kept with it, `sentWith`. */
  withMessage?: boolean
  /** What the player is told of it, over the input box and on the message. Absent: the beginning of `content`. */
  label?: string
  /** The reply it was done at, while it waits: it goes with a message after that one, or after another version of it. */
  at?: string
  /** The same `once` prompt made again while a reply was being written: how many times. */
  again?: number
}

/** A macro a script on the page declared (server/macros.mjs declaredMacro): `text`, or the variable at `path`. */
export interface DeclaredMacro {
  owner: string
  script: string
  name: string
  text?: string
  path?: string
}

/** 剧情向导's plan. */
export interface GuidePlan {
  goal: string
  start: string[]
  notes: string[]
}

export type GuideStrength = 'hint' | 'steady' | 'soon'

export interface ChatGuide {
  /** The one being followed. */
  active?: {
    plan: GuidePlan
    strength: GuideStrength
    /** The floor it was taken at: it rests on a branch without it. */
    anchor: string
    sinceTurn: number
    at: string
    /** The guidance in the player's own words. */
    edited?: string
  }
  /** The last ones ended. */
  done: { goal: string; how: 'done' | 'stop'; at: string }[]
}

/** 剧本 on a chat (server/plot.mjs). */
export interface ChatPlot {
  /** The chat's own: changed here, the card's stays. */
  copy: Plot
  /** The scene the chat began at. */
  start: string
  tightness: Tightness
  /** 推进速度, −3 to 3. Absent: the plot's own. */
  pace?: number
  spoiler: Spoiler
  askAtFork: boolean
  paused: boolean
  /** The player's change for the turn sent from the reply `after`. */
  pending: { after: string; set: PlotSet } | null
  /** Counts the changes to `copy`. */
  version: number
  /** The `updatedAt` of the card's plot the player said to leave be, or took. */
  seenUpdate?: string
  /** Who tells the progress: the model's own mark, or the 辅助模型 every so many replies. Absent: the model. */
  judge?: { by: 'model' | 'helper'; every: number }
  /** 模型没写进度 is not said again. */
  hushSilent?: boolean
}

/** The chat's own changes to the regex it runs (web/shared/regex.js). `by`: the plugin that made one. */
export interface RegexChanges {
  /** By the script's id: only the fields that differ. */
  changed: Record<string, Partial<RegexScript> & { by?: string }>
  added: (RegexScript & { by?: string })[]
}

export interface Chat {
  id: string
  /** The card may be gone since. */
  cardId: string
  title: string
  /** ISO 8601. */
  createdAt: string
  updatedAt: string
  names: ChatNames
  nodes: { root: RootNode; [id: string]: StoryNode }

  /** The frozen prefix: the card, its always-on lore and the preset as they were when it was last built. */
  systemPrompt: string
  /** The preset's entries before the history that go as messages; absent: none. */
  presetLead?: { role: string; content: string }[]
  /** What the preset's macros set as the prefix was built: every turn starts from it. */
  presetVars?: Record<string, any>
  /** How many times the prefix has changed. Absent: never, or not counted yet (since 4.1). */
  prefixEpoch?: number
  /** '' the default; null: from before there was a built-in one, or none on this device. */
  presetId: string | null
  presetName: string | null
  /** The books the prefix was built of. Absent: from before that was kept. */
  bookIds?: string[]
  /** `<book>/<uid>` → a print of each entry in it (since 4.1). */
  loreStamp?: Record<string, string>
  /** The always-on @深度 entries go each turn at their depth. Absent: they are in the prefix (since 2.7). */
  loreAtDepth?: boolean
  /** The rules its macros go by, 2 now. Absent: the old ones, until the player rebuilds it (since 3.2). */
  macroPolicy?: number
  /** Null or absent: from before these were lists, on their first item (since 2.0). */
  personaId?: Persona['id'] | null
  styleId?: Style['id'] | null

  /** Its own model; null or absent: the default. */
  model?: string | null
  /** Its own 思考: 'off' or an effort; null or absent: the provider's and the settings'. */
  thinking?: string | null
  webSearch?: boolean
  /** 直连对话's 应用帮助. Absent: on. */
  appHelp?: boolean
  /** 群聊显示. */
  group?: { on: boolean } | null
  /** 我的头像 of this chat alone: a file of server/avatars.mjs, or 'none' for no picture. Absent or null: its persona's. */
  avatar?: string | null
  /** 隐藏楼层: the 只留最近 N 层 used last. */
  hideKeep?: number | null

  /** The chat's variables: Tavern Helper's chat scope, the templates' local scope. Absent: none. */
  frameVars?: Record<string, any>
  /** The plugins that wrote them, `plugin:<id>`. */
  pluginVars?: string[]
  /** What the opening's macros wrote, while another can still be chosen. */
  openingWrites?: OpeningWrite[]
  /** The next turn sends the variables whole: something changed that the model has not seen. */
  stateDirty: boolean
  /** The same after a rebuild on the new macro rules. */
  dynamicFull?: boolean
  /** From which reply on the <choices> stay in the history, by its createdAt; '' all. Absent: from before they did (since 2.1.1). */
  choicesKept?: string

  scriptInjections?: ScriptInjection[]
  scriptMacros?: DeclaredMacro[]
  /** What the card's scripts keep here, by owner and script (server/card-scripts.mjs). */
  scriptStorage?: Record<string, { local?: any; vars?: any }>
  regexChanges?: RegexChanges
  /** The books the card's scripts made here, each empty: what is in one is in bookOverlay. */
  chatBooks?: WorldBook[]
  /** The name of the one bound as the chat's own. */
  boundBook?: string
  /** What the scripts changed in the books this chat reads: book id → uid → the entry, null for one taken out. */
  bookOverlay?: Record<string, Record<string, WorldEntry | null>>
  /** Clothes the story put someone in that no wardrobe has: cast member's id → the last ones. */
  wardrobe?: Record<string, { name: string; tags?: string }[]>

  guide?: ChatGuide
  plot?: ChatPlot
  /** 按角色定开局 turned back to the card's own. */
  startBy?: 'card'

  /** The last uuid of each Claude session written here: only a floor that is one goes on in it, others fork. */
  tips: Record<string, string>
  /** A round 试玩体检 plays: in no list. */
  trial?: boolean
  /** 读小说: a chat a book is read in, and the reply being read. No turns are written in it. */
  book?: { cardId: string; at?: string }
  forkedFrom?: { chatId: string; nodeId: string; at: string }
  /** It came as a chat package. */
  importedFrom?: { chatId: string; exportedAt: string | null; at: string }
  /** Never saved: an older app wrote on the notice that stands for this chat, so it is only to be read. */
  noticeEdited?: boolean
}
