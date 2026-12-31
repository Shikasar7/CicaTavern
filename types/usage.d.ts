// The usage ledger (server/usage.mjs): <data>/usage.jsonl, one JSON line per call, and what 用量 shows of it.

/**
 * What a call was for: a reply of the story, a plugin or a card's interface, the archive of a compaction, 长期记忆,
 * variables or choices written again, a helper's work, 创作, 读小说. `other`: a line from before lines said so.
 */
export type UsageKind = 'story' | 'plugin' | 'compact' | 'memory' | 'fill' | 'helper' | 'create' | 'novel' | 'other'

/** What a provider reported of one call, in the app's own names (server/engine.mjs, the provider protocols). */
export interface CallTokens {
  input?: number
  cacheRead?: number
  cacheWrite?: number
  /** Of cacheWrite, by how long it is kept; without them all of it is priced as five minutes'. */
  cacheWrite1h?: number
  cacheWrite5m?: number
  output?: number
  prompt?: number
  thinking?: number
  /** null: not said; the ledger estimates it. */
  costUsd?: number | null
}

/** The chat a call is written down under: one of the story's, or a 创作 draft or a novel standing in for one. */
export interface UsageOwner {
  id: string
  title: string
  /** null: no card. */
  cardId: string | null
  /** A round 试玩体检 plays. */
  trial?: unknown
}

/** The call: a reply's node, or a record made for a call beside the story. */
export interface UsageCall {
  id?: string
  /** A message of the story has one; the record of a call beside it has `kind` instead. */
  role?: string
  kind?: UsageKind
  model?: string | null
  usage: CallTokens
  /** ISO 8601. */
  createdAt: string
  timing?: { firstTokenMs?: number | null; totalMs?: number | null; forked?: boolean } | null
}

export interface TurnLine {
  type: 'turn'
  /** Absent on lines up to 4.0, and where the id says it (`forge-…`, `novel-…`): read it with kindOf. */
  kind?: UsageKind
  /** Milliseconds. */
  at: number
  chatId: string
  chatTitle: string
  cardId: string | null
  model: string | null
  input: number
  cacheRead: number
  cacheWrite: number
  output: number
  /** null: no price is known for the model. */
  cost: number | null
  /** null: not measured. */
  firstTokenMs: number | null
  totalMs: number | null
  forked: boolean
}

/** Of the subscription's quota, the share used (0 to 1); null: not said. */
export interface RateLine {
  type: 'rate'
  at: number
  five: number | null
  seven: number | null
  status: string | null
}

export type UsageLine = TurnLine | RateLine

export interface UsageTotals {
  turns: number
  input: number
  cacheRead: number
  cacheWrite: number
  output: number
  /** null: none of them has a price. */
  cost: number | null
  /** How many of them have one. */
  priced: number
  /** Share of the prompt served from cache; null: no prompt. */
  hit: number | null
}

/** What the calls are narrowed by. '' is a value (no card, a model not known); null or absent, all. */
export type UsagePicks = { [key in 'kind' | 'model' | 'card' | 'chat']?: string | null }

/** What there is to narrow by, and how many calls each has under the other picks. */
export interface UsageFilters {
  kinds: { id: UsageKind; turns: number }[]
  models: { id: string; turns: number; label: string }[]
  cards: { id: string; turns: number; name: string; deleted: boolean }[]
  chats: { id: string; turns: number; title: string; card: string; deleted: boolean }[]
}

/** GET /api/usage. */
export interface UsageSummary {
  days: number
  filters: UsageFilters
  today: UsageTotals
  period: UsageTotals & { medianFirstTokenMs: number | null }
  /** The last 40, oldest first. */
  turns: (TurnLine & { kind: UsageKind; hit: number | null })[]
  daily: (UsageTotals & { date: string })[]
  byModel: (UsageTotals & { model: string; label: string })[]
  byChat: (UsageTotals & { chatId: string; title: string; deleted: boolean })[]
  rate: { at: number; five: number | null; seven: number | null }[]
  latestRate: RateLine | null
}
