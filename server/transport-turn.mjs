// One story turn's plugin request hooks (plans/53 第 2、3 节; transport.mjs runs them): what goes in each, what of each
// answer is taken, and the turn's record of it all (its 诊断). Each request of the turn passes `before` (the turn's own,
// 自动续写's, a rescue's); `after` takes the reply before it is kept; `interrupted` asks what to do with a reply cut off.
// What a hook changes is what goes out this once: nothing is written back to the chat, so a regenerate runs them again.
import { cleanRules } from './stream-replace.mjs'
import { RESCUE_CONTEXT_BYTES } from './transport.mjs'
import { MEMORY_DEFAULTS } from './context.mjs'
import { fitRecall, pickedItems, recallKey } from './memory-recall.mjs'
import { memoryOf, recalledSince } from './memory.mjs'
import { lineageOf } from './plugin-reads.mjs'
import { recentNodes, storyPath, storyTurns, withoutHidden } from './recap.mjs'
import { foldReasoning } from '../web/shared/basic.js'
import { msg } from './i18n.mjs'

export const MAX_TRANSPORT_RESCUES = 2
const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']
const ROLES = new Set(['system', 'user', 'assistant', 'tool'])
const TOOL_NAME = /^[A-Za-z0-9_-]{1,64}$/
const MAX_TOOLS = 64
const MAX_MESSAGES = 2000
const isRecord = value => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const sizeOf = messages => JSON.stringify(messages).length

/**
 * What a hook sees of the app's own tools' results (直连对话's files): not what they found. A hook may not read the
 * player's files by way of the model's tool calls; a message given back with this in it gets the result again.
 */
export const HIDDEN_RESULT = '（应用工具的结果，插件看不到）'

/**
 * A message as a hook sees it: role, content, and a call's calls or a tool's results; none of the app's own marks
 * (cache marks, a model's signatures and ids for its calls, thinking blocks), which `restore` puts back. The player's
 * pictures are there by an id of this request alone (`idOf`), never what is in them or where they are kept.
 */
function shown(message, idOf) {
  if (message.role === 'tool') return { role: 'tool', results: (message.results ?? []).map(({ id, ok }) => ({ id, text: HIDDEN_RESULT, ...(ok === false ? { ok } : {}) })) }
  return {
    role: message.role,
    content: message.toolResult ? HIDDEN_RESULT : message.content ?? '',
    ...(message.calls?.length ? { calls: message.calls.map(({ id, name, input }) => ({ id, name, input: input ?? {} })) } : {}),
    ...(message.pictures?.length ? { pictures: message.pictures.map(picture => ({ id: idOf(picture) })) } : {}),
  }
}

/**
 * The messages to send for those a hook gave back: one it left as it was is the app's own again, whole (its marks,
 * signatures, blocks); a changed one is the hook's, with a call it kept as it was given its own signature back and a
 * hidden tool result its text. A hook cannot make these up: checkMessages takes none of them.
 * @param pictures - id → the picture (shown)
 */
function restore(given, originals, views, pictures) {
  const keys = views.map(view => JSON.stringify(view))
  const calls = new Map()
  const results = new Map()
  for (const message of originals) {
    for (const call of message.calls ?? []) calls.set(call.id, call)
    for (const result of message.results ?? []) results.set(result.id, result)
  }
  const same = (a, b) => JSON.stringify(a ?? {}) === JSON.stringify(b ?? {})
  let from = 0
  return given.map(answer => {
    const at = keys.indexOf(JSON.stringify(answer), from)
    if (at >= 0) {
      from = at + 1
      return originals[at]
    }
    const message = answer.pictures ? { ...answer, pictures: answer.pictures.map(({ id }) => pictures.get(id)) } : answer
    if (message.role === 'tool') return { role: 'tool', results: message.results.map(result => (result.text === HIDDEN_RESULT && results.has(result.id) ? results.get(result.id) : result)) }
    if (!message.calls) return message
    return { ...message, calls: message.calls.map(call => {
      const own = calls.get(call.id)
      return own && own.name === call.name && same(own.input, call.input) ? own : call
    }) }
  })
}

const picturesIn = messages => messages.flatMap(message => message.pictures ?? [])

/**
 * The player's pictures (聊天发图) in the messages a hook gave back. One that says nothing of them (no `pictures`) has
 * those it had: by its place when the messages are as many and of the same roles, else by its words. Those of the message
 * being sent (`own`: their ids) go with the player's last message when the hook put the messages together anew and
 * nothing else has them, unless that says `[]`; others with no message left are out. Each picture goes once.
 * @param before - the messages the hook was given
 */
function keepPictures(messages, before, own) {
  if (!picturesIn(before).length) return messages.map(({ pictures, ...message }) => message)
  const used = new Set()
  const take = pictures => pictures.filter(({ id }) => !used.has(id) && used.add(id))
  const out = messages.map(message => (message.pictures ? { ...message, pictures: take(message.pictures) } : message))
  const sameShape = out.length === before.length && out.every((message, i) => message.role === before[i].role)
  let from = 0
  out.forEach((message, i) => {
    if (message.pictures) return
    const at = sameShape ? i : before.findIndex((one, k) => k >= from && one.role === message.role && JSON.stringify(one.content) === JSON.stringify(message.content))
    if (at < 0) return
    from = at + 1
    if (before[at].pictures) out[i] = { ...message, pictures: take(before[at].pictures) }
  })
  const last = out.findLastIndex(message => message.role === 'user')
  if (!sameShape && last >= 0 && !(messages[last].pictures && !messages[last].pictures.length)) {
    const left = take(picturesIn(before).filter(({ id }) => own.has(id)))
    if (left.length) out[last] = { ...out[last], pictures: [...(out[last].pictures ?? []), ...left] }
  }
  return out.map(({ pictures, ...message }) => (pictures?.length ? { ...message, pictures } : message))
}

/**
 * A content as it may go out: text, or a list of parts: text parts, and those of other kinds only as the app gave
 * them (an image of the chat's): a hook does not make parts of kinds of its own.
 */
const contentOk = (content, parts) => typeof content === 'string' || (Array.isArray(content) && content.length <= 200 && content.every(part => isRecord(part) && (part.type === 'text' ? typeof part.text === 'string' : parts.has(JSON.stringify(part)))))

/**
 * Messages a hook gave back, as they may go out, or null: not one of the shapes taken, or too long. A message has its
 * content (an assistant's with calls may have none); a tool's results answer calls made before them. `pictures` are the
 * player's, by the ids the hook was given, on a message of the player; `[]` stays, for keepPictures.
 */
export function checkMessages(value, original) {
  if (!Array.isArray(value) || !value.length || value.length > MAX_MESSAGES) return null
  const parts = new Set(original.flatMap(m => (Array.isArray(m.content) ? m.content.filter(part => part?.type !== 'text').map(part => JSON.stringify(part)) : [])))
  const pictures = new Set(picturesIn(original).map(({ id }) => id))
  const called = new Set()
  const out = []
  for (const m of value) {
    if (!isRecord(m) || !ROLES.has(m.role)) return null
    if (m.role === 'tool') {
      if (!Array.isArray(m.results) || !m.results.length || !m.results.every(result => isRecord(result) && typeof result.id === 'string' && called.has(result.id) && typeof result.text === 'string')) return null
      out.push({ role: 'tool', results: m.results.map(({ id, text, ok }) => ({ id, text, ...(ok === false ? { ok: false } : {}) })) })
      continue
    }
    const hasCalls = m.calls !== undefined && !(Array.isArray(m.calls) && !m.calls.length)
    if (hasCalls && !(m.role === 'assistant' && Array.isArray(m.calls) && m.calls.every(call => isRecord(call) && typeof call.id === 'string' && typeof call.name === 'string' && isRecord(call.input ?? {})))) return null
    if (m.content === undefined ? !hasCalls : !contentOk(m.content, parts)) return null
    if (m.pictures !== undefined && !(Array.isArray(m.pictures) && m.pictures.every(picture => m.role === 'user' && pictures.has(picture?.id)))) return null
    if (hasCalls) for (const call of m.calls) called.add(call.id)
    out.push({ role: m.role, content: m.content ?? '', ...(hasCalls ? { calls: m.calls.map(({ id, name, input }) => ({ id, name, input: input ?? {} })) } : {}), ...(m.pictures ? { pictures: m.pictures.map(({ id }) => ({ id })) } : {}) })
  }
  return sizeOf(out) <= sizeOf(original) * 2 + 200_000 ? out : null
}

/**
 * Tools a hook gave: [{ name, description, parameters }], or null for a list not taken. `room`: how long all of them may
 * be, for a script of the page's, which may put what it takes out of the messages there: whole, or not taken.
 */
function checkTools(value, room = 0) {
  if (!Array.isArray(value) || value.length > MAX_TOOLS) return null
  if (room && JSON.stringify(value).length > room) return null
  const out = []
  for (const tool of value) {
    if (!isRecord(tool) || !TOOL_NAME.test(String(tool.name ?? '')) || (tool.parameters !== undefined && !isRecord(tool.parameters))) return null
    out.push({ name: tool.name, description: room ? String(tool.description ?? '') : String(tool.description ?? '').slice(0, 2000), parameters: tool.parameters ?? { type: 'object', properties: {} } })
  }
  return out
}

const checkChoice = value => (['auto', 'none', 'required'].includes(value) ? value : isRecord(value) && TOOL_NAME.test(String(value.name ?? '')) ? { name: value.name } : undefined)

/**
 * What a hook is told of a failure: its kind (`errorType`: 'empty', 'timeout', 'server', 'network') and the app's own
 * words for it, never the provider's (they may name an address, a header or a key); the provider's go to the error log.
 */
export function failureOf(failure) {
  if (!failure) return { errorType: null, errorMessage: '' }
  if (failure.empty) return { errorType: 'empty', errorMessage: msg`模型没有返回正文` }
  if (failure.gaveUp) return { errorType: 'timeout', errorMessage: msg`上游太久没有回应，这次请求放弃了` }
  if (failure.providerStatus >= 500) return { errorType: 'server', errorMessage: msg`供应商那边出错了（${failure.providerStatus}）` }
  return { errorType: 'network', errorMessage: msg`连接断开了，或者上游出错` }
}

const userText = message => message?.role !== 'user' ? '' : typeof message.content === 'string' ? message.content :
  Array.isArray(message.content) ? message.content.filter(part => part.type === 'text').map(part => part.text).join('\n') : ''

// A report counts only a single insertion by this hook on the player's current floor. Matching words
// elsewhere in the history, system, tool results or the reply cannot make it pass.
function addedText(previous, changed) {
  const before = userText(previous)
  const after = userText(changed)
  if (!before || after.length <= before.length) return null
  let i = 0
  while (i < before.length && before[i] === after[i]) i++
  const end = i + after.length - before.length
  return after.slice(end) === before.slice(i) ? after.slice(i, end) : null
}

/** The messages whose own words the model still reads on `path`: since the last compaction, and the few turns kept with its archive. */
function stillRead(path) {
  const at = path.findLastIndex(node => node.compaction)
  return at < 0 ? withoutHidden(path) : [...recentNodes(storyPath(path.slice(0, at + 1))), ...withoutHidden(path.slice(at + 1))]
}
const ENTRY_FIELDS = ['id', 'kind', 'title', 'keys', 'text', 'story', 'from', 'to', 'pinned', 'edited', 'source']

/**
 * 插件挑记忆 (plans/91): the plugins' provideRecall along the chain, before the turn's message is put together. Each gets
 * the list as the one before left it (the first the app's own) and gives one back: ids of the 记忆簿's entries and
 * { title, text } of its own, or { entries, viewers }; nothing leaves the list as it was.
 * @param hooks - transport.forTurn's
 * @param turn - { chatId, path, input, settings, newSession, picked: the entries the app itself chose }
 * @returns { items, viewers, folded, by: the plugins that changed it }, or null: the app's own stays
 */
export function pickRecall(hooks, { chatId, path, input, settings, newSession, picked }) {
  if (!hooks?.has('provideRecall')) return null
  const enabled = settings.memory?.enabled === true
  const budget = settings.memory?.budget ?? MEMORY_DEFAULTS.budget
  const book = enabled ? memoryOf(path)?.entries ?? [] : []
  const compactedTurns = Number(path.findLast(node => node.compaction)?.compaction.turns) || 0
  const named = items => items.map(item => (item.own ? { title: item.title, text: item.text } : item.id))
  const inputOf = current => ({ chatId, turn: storyTurns(path) + 1, compactedTurns, enabled, budget, input, picked: current.picked })
  const check = (value, current) => {
    if (value === null || value === undefined) return current
    const list = isRecord(value) ? value.entries : value
    const viewers = isRecord(value) ? value.viewers ?? current.viewers : current.viewers
    if (!Array.isArray(list) || !Array.isArray(viewers) || !viewers.every(name => typeof name === 'string')) return null
    const next = { picked: named(pickedItems(book, list)), viewers }
    return JSON.stringify(next) === JSON.stringify(current) ? current : next
  }
  // What ctx's get… functions answer, each worked out only when a plugin asks.
  let entries
  let lineage
  const reads = {
    entries: () => entries ??= (sent => book.filter(entry => entry.story?.muted !== true).map(entry => ({
      ...Object.fromEntries(ENTRY_FIELDS.filter(key => entry[key] !== undefined).map(key => [key, entry[key]])),
      ...(sent.has(recallKey(entry)) ? { sent: true } : {}),
      ...((entry.from ?? 0) > compactedTurns ? { inContext: true } : {}),
    })))(newSession ? new Set() : recalledSince(path)),
    messages: limit => {
      const count = Math.trunc(Number(limit))
      return count > 0 ? stillRead(path).slice(-count).map(node => ({ role: node.role, text: foldReasoning(node.display ?? node.text, node.reasoningTags, () => '', { open: true }) })) : []
    },
    lineage: () => lineage ??= lineageOf(path, settings),
  }
  const start = { picked: named(picked), viewers: [] }
  const { value, by } = hooks.chain('provideRecall', start, inputOf, check, undefined, reads)
  if (!by.length) return null
  return { ...fitRecall(book, value.picked, { budget, viewers: value.viewers, compactedTurns }), viewers: value.viewers, by }
}

/**
 * The hooks of one turn, or null when none run (transport.forTurn gave none).
 * @param base - { chatId, providerApi, modelId, stream, hasExternalTools, nativeTools, thinkingOff, effort }; `wholeTools`:
 *   the page's scripts (page-request.mjs), whose tools are taken whole
 * @param onNote - (pluginName or '', text): the error log.
 */
export function turnHooks(hooks, base, { onNote = () => {} } = {}) {
  let receipts = []
  if (!hooks) return null
  let attempt = 0
  let rescueContext = null
  const record = { plugins: hooks.names, changed: [], system: false, history: false, replace: 0, after: [], rescues: [], notes: [] }
  const note = (plugin, text) => {
    record.notes.push(plugin ? `${plugin}：${text}` : text)
    onNote(plugin, text)
  }
  const meta = extra => ({ chatId: base.chatId, turnKind: extra.turnKind ?? 'story', attempt, providerApi: base.providerApi, modelId: base.modelId, stream: extra.stream ?? base.stream, hasExternalTools: base.hasExternalTools, isContinue: Boolean(extra.isContinue), rescueContext })

  return {
    record,
    receipts: () => receipts,
    get attempt() {
      return attempt
    },
    has: name => hooks.has(name),
    /** The turn is over: its sandboxes let go of (transport.mjs forTurn's release). */
    release: () => hooks.release?.(),
    /**
     * A request through beforeRequest: { request (what goes to generateApi), replace (rules for the reply, or null),
     * options ({ stream?, thinkingOff?, effort? }) }.
     */
    before(request, { turnKind = 'story', isContinue = false, userIndex = -1 } = {}) {
      if (!hooks.has('beforeRequest')) return { request, replace: null, options: {} }
      const pictures = new Map()
      const original = request.messages.map(message => shown(message, picture => {
        const id = `p${pictures.size + 1}`
        pictures.set(id, picture)
        return id
      }))
      const own = new Set((original[userIndex]?.pictures ?? []).map(({ id }) => id))
      const start = { system: String(request.system ?? ''), messages: original, tools: [], toolChoice: undefined, options: {}, rules: [], tags: [] }
      const options = { stream: base.stream, maxTokens: request.maxTokens ?? null, thinkingOff: base.thinkingOff, effort: base.effort }
      const memory = new Map()
      const report = (plugin, status, count = 0, insertion = null) => {
        if (base.memoryLineage && plugin?.uses?.includes('system')) memory.set(plugin.id, {
          id: plugin.id, installedAt: plugin.installedAt, status, count, insertion,
        })
      }
      const inputOf = (current, plugin) => {
        const input = { meta: meta({ turnKind, isContinue }), system: current.system, messages: current.messages, options: { ...options, ...current.options } }
        if (base.memoryLineage && plugin?.uses?.includes('system')) {
          const turn = current.messages[userIndex]
          const unchanged = turn?.role === 'user' && original[userIndex]?.role === 'user' && turn.content === original[userIndex].content
          input.memoryLineage = { ...base.memoryLineage(), userIndex: unchanged ? userIndex : -1 }
        }
        return input
      }
      const { value: end, by } = hooks.chain('beforeRequest', start, inputOf, (value, current, plugin) => {
        if (value === null || value === undefined) return current
        if (!isRecord(value)) return null
        const next = { ...current }
        if (value.system !== undefined) {
          if (typeof value.system !== 'string') return null
          next.system = value.system
        }
        if (value.messages !== undefined) {
          const messages = checkMessages(value.messages, original)
          if (!messages) return null
          next.messages = keepPictures(messages, current.messages, own)
        }
        if (value.tools !== undefined) {
          const tools = checkTools(value.tools, base.wholeTools ? sizeOf(original) * 2 + start.system.length * 2 + 200_000 : 0)
          if (!tools) return null
          if (base.hasExternalTools || !base.nativeTools) note(plugin.name, base.hasExternalTools ? msg`这一轮有应用自带的工具，插件给的工具没有用上` : msg`这个接口不支持模型自己的工具调用，插件给的工具没有用上`)
          else next.tools = [...next.tools.filter(tool => !tools.some(one => one.name === tool.name)), ...tools]
        }
        if (value.toolChoice !== undefined) next.toolChoice = checkChoice(value.toolChoice)
        if (isRecord(value.options)) {
          const asked = {}
          if (typeof value.options.stream === 'boolean') asked.stream = value.options.stream
          if (typeof value.options.thinkingOff === 'boolean') asked.thinkingOff = value.options.thinkingOff
          if (EFFORTS.includes(value.options.effort)) asked.effort = value.options.effort
          next.options = { ...next.options, ...asked }
        }
        if (value.streamReplaceRules !== undefined) {
          if (!Array.isArray(value.streamReplaceRules)) return null
          next.rules = [...next.rules, ...value.streamReplaceRules]
        }
        if (value.preserveTags !== undefined) {
          if (!Array.isArray(value.preserveTags)) return null
          next.tags = [...next.tags, ...value.preserveTags]
        }
        if (value.memoryCount === 0) {
          report(plugin, 'none')
          if (Object.keys(value).length === 1) return current
        } else if (Number.isSafeInteger(value.memoryCount) && value.memoryCount > 0) {
          const insertion = addedText(current.messages[userIndex], next.messages[userIndex])
          if (insertion) report(plugin, 'included', value.memoryCount, insertion)
          else report(plugin, 'failed')
        }
        const lost = picturesIn(current.messages).length - picturesIn(next.messages).length
        if (lost > 0) note(plugin.name, msg`改过消息以后，有 ${lost} 张图片这一次没有发出去`)
        return next
      }, report)
      // A retry replaces the previous attempt. A continuation is not a fresh story request.
      // Keep only per-plugin counters; never include plugin/other request text in the persisted receipt.
      if (!isContinue && turnKind === 'story') {
        const final = userText(end.messages[userIndex])
        receipts = Array.from(memory.values(), ({ insertion, ...row }) => {
          if (insertion && !final.includes(insertion)) return { ...row, status: 'failed', count: 0 }
          return row
        })
      }
      if (end === start) return { request, replace: null, options: {} }
      record.changed = [...new Set([...record.changed, ...by])]
      const systemChanged = end.system !== start.system
      const historyChanged = JSON.stringify(end.messages) !== JSON.stringify(original)
      if (systemChanged) record.system = true
      if (historyChanged) record.history = true
      const set = end.rules.length ? cleanRules(end.rules, end.tags) : null
      if (set?.cut.length) note('', msg`流式替换规则超过上限，截掉了一部分（${set.cut.join('、')}）`)
      if (set?.rules.length) record.replace = set.rules.length
      const tools = end.tools.length ? end.tools : null
      return {
        request: {
          ...request,
          ...(systemChanged ? { system: end.system } : {}),
          // Unchanged, the messages go as they were, with the app's cache marks.
          // Changed, those the hook left alone go as they were all the same (restore).
          ...(historyChanged ? { messages: restore(end.messages, request.messages, original, pictures) } : {}),
          ...(tools ? { tools, ...(end.toolChoice ? { toolChoice: end.toolChoice } : {}) } : {}),
        },
        replace: set?.rules.length ? set : null,
        options: end.options,
        pluginTools: Boolean(tools),
      }
    },
    /** afterResponse along the chain: the reply to keep (a string), or null when none changed it. */
    after({ text, calls = null, reasoning = '', stopReason = null, isContinue = false }) {
      if (!hooks.has('afterResponse')) return null
      const start = String(text ?? '')
      const input = current => ({ meta: meta({ isContinue }), text: current, calls: calls ?? [], reasoning: String(reasoning ?? ''), stopReason })
      const { value, by } = hooks.chain('afterResponse', start, input, (answer, current) => (answer === null || answer === undefined ? current : typeof answer === 'string' ? answer : null))
      record.after = by
      return value === start ? null : value
    },
    /**
     * onInterrupted (`failure`: the error the reply failed with, or null): what the first plugin with a decision wants (`action` 'continue' or 'retry', `nudge`, with the
     * plugin's name), or null (none, or the rescues used up). The attempt counts on, and its rescueContext goes on.
     */
    interrupted({ kind, stopReason = null, partialText = '', failure = null }) {
      if (!hooks.has('onInterrupted') || record.rescues.length >= MAX_TRANSPORT_RESCUES) return null
      const input = { meta: meta({}), kind, stopReason, partialText: String(partialText ?? ''), ...failureOf(failure), providerStatus: failure?.providerStatus ?? null }
      const found = hooks.first('onInterrupted', input, answer => {
        if (answer === null || answer === undefined) return false
        if (!isRecord(answer) || !['none', 'continue', 'retry'].includes(answer.action)) return null
        if (answer.action === 'none') return false
        let context = null
        if (answer.rescueContext !== undefined) {
          const text = JSON.stringify(answer.rescueContext)
          // 16 KB as UTF-8 bytes: a character of Chinese is three.
          if (text === undefined || Buffer.byteLength(text, 'utf8') > RESCUE_CONTEXT_BYTES) return null
          context = JSON.parse(text)
        }
        return { action: answer.action, nudge: typeof answer.nudge === 'string' && answer.nudge.trim() ? answer.nudge.slice(0, 4000) : '', context }
      })
      if (!found) return null
      attempt += 1
      rescueContext = found.value.context
      record.rescues.push({ plugin: found.plugin, kind, action: found.value.action, round: record.rescues.length + 1 })
      return { ...found.value, plugin: found.plugin, round: record.rescues.length }
    },
    /** A continue of the turn's own (自动续写) counts as another request of it. */
    next() {
      attempt += 1
    },
    /** What the turn's details keep of it, or null when the hooks did nothing to it. */
    summary() {
      const did = record.changed.length || record.replace || record.after.length || record.rescues.length || record.notes.length
      return did ? { plugins: record.plugins, changed: record.changed, ...(record.system ? { system: true } : {}), ...(record.history ? { history: true } : {}), ...(record.replace ? { replace: record.replace } : {}), ...(record.after.length ? { after: record.after } : {}), ...(record.rescues.length ? { rescues: record.rescues } : {}), ...(record.notes.length ? { notes: record.notes.slice(0, 10) } : {}) } : null
    },
  }
}
