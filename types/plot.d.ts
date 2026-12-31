// 剧本 (web/shared/plot.js, plans/22): a card's route for a story, as cleanPlot keeps it, and how far a chat is on it.
// In code a 剧本 is a plot and a 幕 a scene.

export type EndingKind = 'good' | 'normal' | 'sad' | 'hidden'
export type Tightness = 'loose' | 'steady' | 'tight'
/** What a reader may see of what is ahead: nothing, the names, all. */
export type Spoiler = 'blind' | 'outline' | 'all'

export interface PlotPoint {
  id: string
  text: string
}

/** A variable of the story compared. */
export interface VarCondition {
  path: string
  op: '>=' | '>' | '<=' | '<' | '=' | '!='
  value: number | string
}

/** What must hold for an exit to be open, all of it. */
export interface ExitNeeds {
  /** A scene walked, by id. */
  seen?: string
  unseen?: string
  vars?: VarCondition[]
  /** How the scene's latest roll came out. */
  check?: 'pass' | 'fail'
  battle?: 'won' | 'lost'
}

export interface PlotExit {
  /** The scene it leads to, always on the same line. */
  to: string
  /** When it is taken, in words for the model; '' for simply after the scene. */
  when: string
  /** What the player sees of it. */
  hint: string
  needs?: ExitNeeds
  /** 满足就走: taken by itself once `needs` holds. Absent: no. */
  auto?: boolean
}

export interface PlotScene {
  id: string
  title: string
  chapter: string
  /** What is to happen. */
  what: string
  points: PlotPoint[]
  /** 演到什么算完. */
  done: string
  /** 写法. */
  style: string
  minTurns: number
  /** null: no limit. */
  maxTurns: number | null
  /** None for an ending. */
  exits: PlotExit[]
  /** null: not an ending. */
  ending: { kind: EndingKind; text: string } | null
  /** The 支线 it is on, by id; absent: the main line. */
  side?: string
  /** The 卷 it is in, by id; absent in a plot never split. */
  volume?: string
}

export interface PlotVolume {
  id: string
  name: string
  summary: string
}

export interface PlotSide {
  id: string
  name: string
  /** Its first scene. */
  start: string
  /** The scene of the main line that opens it; '': open from the first. */
  opens: string
}

export interface Plot {
  id: string
  name: string
  intro: string
  summary: string
  tightness: Tightness
  /** The opening it goes with, by its place among the card's; null: any. */
  greeting: number | null
  start: string
  /** 'imported': it came with a card from elsewhere, and is played blind unless the player says otherwise. */
  source: 'imported' | 'own'
  scenes: PlotScene[]
  /** Absent: never split into 卷. */
  volumes?: PlotVolume[]
  /** Absent: no 支线. */
  sides?: PlotSide[]
  /** ISO 8601, '' when not known. */
  updatedAt: string
}

/** How far one 支线 is. */
export interface SideProgress {
  at: string
  ticks: string[]
  turns: number
  seen: string[]
  ended?: boolean
  /** The scene it came in from, only on the reply that came in. */
  from?: string
}

/** Where a story is on its plot, kept on each reply (node.plot). */
export interface PlotProgress {
  /** The plot copy it belongs to (chat.plot.copy.id). */
  of: string
  /** The scene now. */
  at: string
  /** The points played, by id. */
  ticks: string[]
  /** Replies in this scene. */
  turns: number
  /** The scenes walked, latest last, without the one now. */
  seen: string[]
  /** Replies in a row the model said the player left the plot. */
  astray: number
  /** The ending is played out. */
  ended?: boolean
  /** The scene it came in from, only on the reply that came in. */
  from?: string
  /** No more 故事岔开了 in this scene. */
  quiet?: boolean
  /** Replies in a row without the mark the model was asked for. */
  silent?: number
  /** 辅助模型判断: replies since the helper last looked. */
  wait?: number
  /** The helper judged this reply. */
  judged?: boolean
  /** An ending reached for the first time on this device. */
  first?: boolean
  /** This scene's latest roll and fight. */
  check?: 'pass' | 'fail'
  battle?: 'won' | 'lost'
  /** By the 支线's id; one not there is not open yet. */
  sides?: Record<string, SideProgress>
}

/** The player's own change to the progress, kept on their message (node.plotSet). */
export interface PlotSet {
  of?: string
  /** A jump, or an exit picked. */
  at?: string
  ticks?: string[]
  ended?: boolean
  quiet?: boolean
  /** 拉回来: only for the turn's own block. */
  pull?: boolean
  /** 主动推进: this turn plays one step of the scene, or the rest of it. */
  push?: PlotPush
  side?: { id: string; to?: string; ended?: boolean }
}

export interface PlotPush {
  how: 'step' | 'scene'
  /** The point to play, by id; absent: the first not played yet. */
  point?: string
}

/** What a turn told the model of the plot, kept on the player's message: the reply's mark is read against it. */
export interface PlotSent {
  /** The plot copy, put on as the message is saved (engine.mjs). */
  of?: string
  at: string
  points: string[]
  /** The scenes the ways listed lead to, in their order. */
  exits: string[]
  /** false: no mark was asked for (辅助模型判断). Absent: it was. */
  mark?: false
  /** 推进速度; absent: the plot's own. */
  pace?: number
  /** 推到收尾. */
  push?: 'scene'
  sides?: { id: string; at: string; points: string[]; exits: string[] }[]
}

/** What a reply's 剧本进度 mark says of one line; the numbers count from 1, as the turn listed them. */
export interface PlotMarkLine {
  points: number[]
  done: boolean
  /** The way taken, its number or its name; '' for none. */
  exit: string
}

export interface PlotMark extends PlotMarkLine {
  astray: boolean
  /** By the number the turn gave each 支线. */
  sides?: Record<number, PlotMarkLine>
}

/** What the program knows after a reply. */
export interface PlotFacts {
  /** The story's variables. */
  state?: any
  check?: string | null
  battle?: string | null
}

/** Why an exit is not open yet. */
export type ExitLack =
  | { kind: 'seen' | 'unseen'; scene: string }
  | ({ kind: 'var' } & VarCondition)
  | { kind: 'check' | 'battle'; want: string }

/** Something wrong with a plot's shape; `text` is in Chinese, `kind` and `title` for the page to say it in its own language. */
export interface PlotProblem {
  kind: string
  scene?: string
  title?: string
  text: string
}

/** One thing the guide changed (plotChanges), taken or left by the player. */
export interface PlotChange {
  id: string
  kind: 'info' | 'add' | 'change' | 'remove'
  scene?: string
  title: string
  was?: string
}
