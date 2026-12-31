// @ts-check
// Usage ledger: one JSON line per finished turn and per subscription rate-limit
// event, in <data>/usage.jsonl. Independent of chats, so deleting a chat keeps
// its history in the statistics.
import { access, appendFile, readFile } from 'node:fs/promises'
import path from 'node:path'
import { estimateCost, modelInfo } from './models.mjs'
import { msg } from './i18n.mjs'
import { DIRECT_CARD } from '../web/shared/basic.js'

/** @import { CallTokens, RateLine, TurnLine, UsageCall, UsageKind, UsageLine, UsageOwner, UsagePicks, UsageSummary, UsageTotals } from '../types/usage.d.ts' */
/** @typedef {ReturnType<typeof createLedger>} Ledger */
/** @typedef {ReturnType<typeof empty>} Sums */

const DAY = 24 * 60 * 60 * 1000

/**
 * What a call was for, as a line's `kind` says: a reply of the story, a plugin or a card's interface, the archive of a
 * compaction, 长期记忆, variables or choices written again, a helper's work (picture prompts, 辅助模型判断, 剧情向导…),
 * 创作, 读小说. `other`: one from before lines said so.
 * @type {UsageKind[]}
 */
const KINDS = ['story', 'plugin', 'compact', 'memory', 'fill', 'helper', 'create', 'novel', 'other']

/**
 * Lines up to 4.0 have no `kind`. A reply always had the time of its first words and a call beside the story never did
 * (nor does a reply from before times were kept have any time at all); of those calls only an archive written in a
 * subscription session was `forked`. 创作 and 读小说 have ids of their own.
 * @param {TurnLine} t
 * @returns {UsageKind}
 */
function kindOf(t) {
  if (t.kind) return KINDS.includes(t.kind) ? t.kind : 'other'
  const id = String(t.chatId ?? '')
  if (id.startsWith('forge-')) return 'create'
  if (id.startsWith('novel-')) return 'novel'
  if (Number.isFinite(t.firstTokenMs) || !Number.isFinite(t.totalMs)) return 'story'
  return t.forked ? 'compact' : 'other'
}

// What the dashboard can be narrowed by → the value a line has for it ('' for none: no card, a model not known).
/** @type {Record<keyof UsagePicks, (t: TurnLine) => string>} */
const FACETS = {
  kind: kindOf,
  model: t => t.model ?? '',
  card: t => t.cardId ?? '',
  chat: t => t.chatId ?? '',
}

/** @param {number} ms */
function localDate(ms) {
  const d = new Date(ms)
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * Share of the prompt served from cache.
 * @param {Pick<CallTokens, 'input' | 'cacheRead' | 'cacheWrite'>} t
 */
export function hitRate(t) {
  const prompt = (t.input ?? 0) + (t.cacheRead ?? 0) + (t.cacheWrite ?? 0)
  return prompt ? (t.cacheRead ?? 0) / prompt : null
}

function windowsOf(info) {
  const w = info?.unifiedWindows ?? {}
  const five = w.five_hour?.utilization ?? (info?.rateLimitType === 'five_hour' ? info?.utilization : undefined)
  const seven = w.seven_day?.utilization ?? (info?.rateLimitType === 'seven_day' ? info?.utilization : undefined)
  return { five: typeof five === 'number' ? five : null, seven: typeof seven === 'number' ? seven : null }
}

/**
 * The turn's equivalent cost, or null for a model without a price (most models
 * besides Claude): those are left out, not counted as free. Older lines wrote 0 for them.
 * @param {TurnLine} t
 */
const costOf = t => (t.cost == null || (t.cost === 0 && estimateCost(t.model, t) === null) ? null : t.cost)

/** @param {Sums} target @param {TurnLine} t */
function add(target, t) {
  target.turns += 1
  for (const k of /** @type {const} */ (['input', 'cacheRead', 'cacheWrite', 'output'])) target[k] += t[k] ?? 0
  const cost = costOf(t)
  if (cost === null) return
  target.cost += cost
  target.priced += 1
}

// priced: the turns with a cost; with none, cost is null (shown as —).
const empty = () => ({ turns: 0, input: 0, cacheRead: 0, cacheWrite: 0, output: 0, cost: 0, priced: 0 })
/** @template {Sums} T @param {T} s @returns {Omit<T, 'cost'> & UsageTotals} */
const finish = s => ({ ...s, hit: hitRate(s), cost: s.priced ? Math.round(s.cost * 10000) / 10000 : null })

export function createLedger(store) {
  const file = path.join(store.dirs.root, 'usage.jsonl')
  // The ledger file is created once, from existing chats; concurrent callers share that.
  let ready = null
  // Replies found during creation, by chat and node: the first reply is saved before it is recorded,
  // so the backfill has it already, and recordTurn leaves it there (it was counted twice).
  let backfilled = null
  // A backfill that failed (one unreadable chat) is tried again next time, not kept as the answer for good.
  const ensure = committed => (ready ??= access(file).catch(() => backfill(committed)).catch(error => {
    ready = null
    throw error
  }))

  /** @returns {Promise<UsageLine[]>} */
  async function readAll() {
    await ensure()
    const text = await readFile(file, 'utf8').catch(() => '')
    return text.split('\n').filter(Boolean).flatMap(line => {
      try {
        return [JSON.parse(line)]
      } catch {
        return []
      }
    })
  }

  /** First run: rebuild turn records from the chats already on disk. */
  async function backfill(committed) {
    const found = new Map()
    const project = chat => {
      const turns = []
      const ids = new Set()
      for (const node of Object.values(chat.nodes)) {
        if (node.role !== 'assistant' || !node.usage || node.usageOf) continue
        turns.push(turnRecord(chat, node))
        if (node.id) ids.add(node.id)
      }
      if (ids.size) found.set(chat.id, ids)
      return turns
    }
    const lines = (await store.listChats(null, { project, committed })).flat()
    lines.sort((a, b) => a.at - b.at)
    await appendFile(file, lines.map(l => `${JSON.stringify(l)}\n`).join(''), 'utf8')
    backfilled = found
  }

  /** @param {UsageOwner} chat @param {UsageCall} node @returns {TurnLine} */
  function turnRecord(chat, node) {
    const u = node.usage
    return {
      type: 'turn',
      // A message of the story (a round 试玩体检 plays is 创作's), else what the call beside it says it was for.
      kind: node.role === 'assistant' ? (chat.trial ? 'create' : 'story') : node.kind,
      at: Date.parse(node.createdAt),
      chatId: chat.id,
      chatTitle: chat.title,
      cardId: chat.cardId,
      model: node.model ?? null,
      input: u.input ?? 0,
      cacheRead: u.cacheRead ?? 0,
      cacheWrite: u.cacheWrite ?? 0,
      output: u.output ?? 0,
      cost: u.costUsd ?? estimateCost(node.model, u),
      firstTokenMs: node.timing?.firstTokenMs ?? null,
      totalMs: node.timing?.totalMs ?? null,
      forked: node.timing?.forked === true,
    }
  }

  return {
    file,
    /** @param {UsageOwner} chat @param {UsageCall} node */
    async recordTurn(chat, node, { committed = false } = {}) {
      // Side calls, helper models and drafts do not own a saved snapshot.
      await ensure(committed ? chat : null)
      if (node.id && backfilled?.get(chat.id)?.delete(node.id)) return
      await appendFile(file, `${JSON.stringify(turnRecord(chat, node))}\n`, 'utf8')
    },
    async recordRate(info) {
      const { five, seven } = windowsOf(info)
      if (five === null && seven === null) return
      await ensure()
      await appendFile(file, `${JSON.stringify({ type: 'rate', at: Date.now(), five, seven, status: info.status ?? null })}\n`, 'utf8')
    },

    /**
     * Everything the usage dashboard shows, for the last `days` days.
     * @param {object} [asked]
     * @param {number} [asked.days]
     * @param {{ id: string, title: string }[]} [asked.chats]
     * @param {{ id: string, name: string }[]} [asked.cards] - for the names of `filters.cards`.
     * @param {UsagePicks} [asked.only] - the calls with that value alone ('' is a value: none); null or absent, all.
     * @returns {Promise<UsageSummary>}
     * `filters`: what there is to narrow by, each list counted under the other picks
     * (the cards not under the chat's).
     */
    async summary({ days = 7, chats = [], cards = [], only = {} } = {}) {
      const entries = await readAll()
      const since = Date.now() - days * DAY
      const today = localDate(Date.now())
      const titles = new Map(chats.map(c => [c.id, c.title]))
      const names = new Map([[DIRECT_CARD, msg`直连对话`], ...cards.map(c => /** @type {const} */ ([c.id, c.name]))])
      const wanted = Object.keys(FACETS).filter(key => typeof only[key] === 'string')
      const found = Object.fromEntries(Object.keys(FACETS).map(key => [key, new Map()]))
      const turns = []
      for (const t of entries) {
        if (t.type !== 'turn' || !(t.at >= since)) continue
        const missed = wanted.filter(key => FACETS[key](t) !== only[key])
        if (!missed.length) turns.push(t)
        for (const key of Object.keys(FACETS)) {
          // A chat has one card: under a chat picked, the other cards would be out of reach.
          if (missed.some(other => other !== key && !(key === 'card' && other === 'chat'))) continue
          const id = FACETS[key](t)
          const row = found[key].get(id) ?? { id, turns: 0 }
          found[key].set(id, { ...row, turns: row.turns + 1, last: t })
        }
      }
      // One picked and with nothing left in these days stays in its list, at 0.
      for (const key of wanted) {
        if (found[key].has(only[key])) continue
        const last = entries.findLast(t => t.type === 'turn' && FACETS[key](t) === only[key])
        found[key].set(only[key], { id: only[key], turns: 0, last: last ?? { at: 0, chatId: key === 'chat' ? only[key] : '' } })
      }
      const most = (a, b) => b.turns - a.turns
      const latest = (a, b) => b.last.at - a.last.at
      const titleOf = t => titles.get(t.chatId) ?? t.chatTitle ?? t.chatId
      const filters = {
        kinds: KINDS.flatMap(id => (found.kind.has(id) ? [{ id, turns: found.kind.get(id).turns }] : [])),
        models: [...found.model.values()].sort(most).map(({ id, turns: n }) => ({ id, turns: n, label: modelInfo(id)?.label ?? id })),
        // A card no longer here goes by the last chat it was played in.
        cards: [...found.card.values()].sort(latest).map(({ id, turns: n, last }) => ({ id, turns: n, name: id ? names.get(id) ?? titleOf(last) : '', deleted: Boolean(id) && !names.has(id) })),
        chats: [...found.chat.values()].sort(latest).map(({ id, turns: n, last }) => ({ id, turns: n, title: titleOf(last), card: last.cardId ?? '', deleted: kindOf(last) !== 'create' && kindOf(last) !== 'novel' && !titles.has(id) })),
      }

      const todayTotals = empty()
      const periodTotals = empty()
      /** @type {Map<string, Sums & { date: string }>} */
      const daily = new Map()
      /** @type {Map<string, Sums & { model: string, label: string }>} */
      const byModel = new Map()
      /** @type {Map<string, Sums & { chatId: string, title: string, deleted: boolean }>} */
      const byChat = new Map()
      for (const t of turns) {
        add(periodTotals, t)
        const date = localDate(t.at)
        if (date === today) add(todayTotals, t)
        if (!daily.has(date)) daily.set(date, { date, ...empty() })
        add(/** @type {Sums} */ (daily.get(date)), t)
        const model = t.model ?? msg`未知`
        if (!byModel.has(model)) byModel.set(model, { model, label: modelInfo(model)?.label ?? model, ...empty() })
        add(/** @type {Sums} */ (byModel.get(model)), t)
        if (!byChat.has(t.chatId)) byChat.set(t.chatId, { chatId: t.chatId, title: titles.get(t.chatId) ?? t.chatTitle ?? t.chatId, deleted: !titles.has(t.chatId), ...empty() })
        add(/** @type {Sums} */ (byChat.get(t.chatId)), t)
      }
      const firstTokens = /** @type {number[]} */ (turns.map(t => t.firstTokenMs).filter(Number.isFinite)).sort((a, b) => a - b)
      const rates = entries.filter(/** @returns {e is RateLine} */ e => e.type === 'rate' && e.at >= since)
      return {
        days,
        filters,
        today: finish(todayTotals),
        period: { ...finish(periodTotals), medianFirstTokenMs: firstTokens.length ? firstTokens[Math.floor(firstTokens.length / 2)] : null },
        turns: turns.slice(-40).map(t => ({ ...t, kind: kindOf(t), cost: costOf(t), chatTitle: titles.get(t.chatId) ?? t.chatTitle, hit: hitRate(t) })),
        daily: [...daily.values()].map(finish),
        byModel: [...byModel.values()].map(finish).sort((a, b) => b.turns - a.turns),
        byChat: [...byChat.values()].map(finish).sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0)).slice(0, 12),
        rate: rates.map(r => ({ at: r.at, five: r.five, seven: r.seven })),
        latestRate: rates.at(-1) ?? null,
      }
    },
  }
}
