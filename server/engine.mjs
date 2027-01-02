import { turnWritesOf } from './gameplay-record.mjs'
import { createGameplay } from './gameplay.mjs'
// One RP turn through a model provider's API (model `<provider>/<model>`, see
// providers.mjs). The history is rebuilt from the chat tree on every turn
// (apiMessages), byte-identical to what was sent before, so the provider's
// prefix cache hits.
// Other model references go to an optional backend passed in as `subscription`
// (this machine's own install: server/subscription/); without one they are refused.
import { emitTurn } from './turn-events.mjs'
import { activePath, bodyDue, booksForCard, chatPicks, childIndex, childrenOf, compactBlock, editCompaction, editMessage as editChatMessage, mountedInitWrites, pathTo, playerOf, prefixEpochOf, presetFor, scriptsOf } from './chats.mjs'
import { PRESET_EFFORTS, cleanReasoningTags, hasPrefixRules, renderPresetTailParts } from './presets.mjs'
import { asksChoices, asksNoNotes, asksSelfCheck, choicesInstruction, continueLead, choicesRequest, extractChoices, lengthRule, replyScripts, withChoices } from './basic.mjs'
import { DIRECT_CARD, VN_ID, BASIC_ID, foldReasoning, openReasoning, splitThinking, builtinBase, builtinOptions, choicesOf, isBuiltinCopy, otherChoices } from '../web/shared/basic.js'
import { cleanReferences, referenceBlock } from './forge/references.mjs'
import { activePictures, joinedPictures, loadPictures, pictureMessage, picturesHere, picturesOn, sentPictures, takePictures } from './chat-pictures.mjs'
import { appHelp, helpSystem, lookupLabel, lookupLine, lookupMark, lookupOf, MAX_LOOKUPS, retrieve, runLookup } from './help.mjs'
import { ASK_TOKENS, callGate, callId, callKey, callMarks, keptStep, MAX_STEPS, nativeCall, nativeResult, resultBlock, SAME_CALL, toolCall, withSteps } from './tools/calls.mjs'
import { GUIDE_BLOCK, guideBlock } from './guide-text.mjs'
import { WEAR_BLOCK, wearBlock, wearOn } from './wear.mjs'
import { readCloset } from './closet.mjs'
import { sendableMoods } from '../web/shared/closet.js'
import { OWN_MOODS_LINE } from '../web/shared/stage.js'
import { saidSex } from '../web/shared/vn.js'
import { applyMark, applySet, PLOT_BLOCK, plotBlock, progressOn, sceneOf } from '../web/shared/plot.js'
import { isNewEnding, noteEnding } from './plot-endings.mjs'
import { judgeRequest, readJudge } from './plot.mjs'
import { chatMaterial, nameFor } from './roster.mjs'
import { buildTurnPrompt, chatTemplates, drawnEntries, everyTurnReminder, openingBlock, placeDeep, renderEntry, replaceMacros, takeDeep, templateText, webSearchNote, withStanding, notIn } from './prompt.mjs'
import { applyStateUpdates, applyWrites, displayText, keepReadOnly, stateWrites, withoutOpenEnd, writeLabels } from './state.mjs'
import { cgList, readCgs, usedCgs } from './card-cgs.mjs'
import { sendableStickers } from './stickers.mjs'
import { rulesOn, startSheet } from '../web/shared/game/sheet.js'
import { startPickSheet, rebased } from '../web/shared/game/start.js'
import { foesRequest, startRequest, parseFoes, parseStart, parseSuggestion, parseThings, suggestRequest, thingsRequest } from './game.mjs'
import { parseSimSuggestion, simCardText, suggestSimRequest } from './sim.mjs'
import { SIM_BATCHES, readSimBatch, simBatchRequest, withSeasons } from './sim-write.mjs'
import { variablePaths } from '../web/shared/game/bindings.js'
import { httpError, readJsonFile } from './store.mjs'
import { deepConstantEntries, depthOf, dynamicEntries, initialState, inPrefix, isConstant, isInitvar, isPreprocessing, triggeredEntries } from './worldbook.mjs'
import { depthWindow, PLACEMENT } from '../web/shared/regex.js'
import { applyScripts } from './regex-guard.mjs'
import { hasWriteMacros, replaceVariableMacros } from '../web/shared/vars.js'
import { askRecord, presetAsk } from './task-asks.mjs'
import { MACRO_POLICY, macroPolicyOf, withMacroContext } from './macros.mjs'
import { decoratorsOf, diffWrites, hasEjs, hasTemplate, stripTemplates } from './template.mjs'
import { macroJournal } from './turn-globals.mjs'
import { createTurnCommitter } from './turn-commit.mjs'
import { accumulatedDynamic, compactThreshold, dynamicMemory, planDynamic, stripDynamicText } from './dynamic.mjs'
import { backNote, castNames, leftNote, presentState, returnedState } from './present.mjs'
import { forAnyWork, forStoriesOnly, isStoryOnly, sessionAt } from './story-session.mjs'
import { boundHelperOutput, chatReasoning, memoryReasoning, complete, CONTEXT_FULL, isProviderRef, nativeTools, picturesRefused, providerError, refLabel, resolveRef, seesPictures, streams, unreadReply, wantsCap, webSearchKind } from './providers.mjs'
import { canonicalModel } from './models.mjs'
import { currentOrigin, runWithOrigin } from './origin.mjs'
import { completeWhole, goesRound, joinContinued, joinedStream } from './whole.mjs'
import { createReplacer, replaceAll } from './stream-replace.mjs'
import { checkedTidy, isMemoryRequest } from './plugin-memory-model.mjs'
import { createHash } from 'node:crypto'
import { pluginPermissionOf } from './global-scripts.mjs'
import { MODEL_MAX_TOKENS, MODEL_USES, modelPlaces, pluginModels, refusal } from './plugin-api.mjs'
import { lineageOf } from './plugin-reads.mjs'
import { pickRecall, turnHooks } from './transport-turn.mjs'
import { throughPage } from './page-request.mjs'
import { sideChanges } from './turn-side.mjs'
import { directSummaryInstruction, extractSummary, keptArchive, looksLikeArchive, MIN_TURNS, recapBlock, recentExchanges, RECENT_TURNS, storyPath, storyTurns, summaryInstruction, turnsSinceCompaction, withoutHidden } from './recap.mjs'
import { contextUsed, limitFromError, thresholdFor, toolNote, windowOf, withToolNote } from './context.mjs'
import { promptParts } from './prompt-parts.mjs'

/** An instruction asked inside the story with the player's 附加提示词 after it ({{user}} / {{char}} named). */
const withNote = (text, note, names) => (note ? `${text}\n\n${replaceMacros(note, names)}` : text)
import { msg } from './i18n.mjs'
import { moderationIn, moderationOf, upstreamCut } from './reply-end.mjs'
import { extractUpdate, fillInstruction, fillRequest, fixInstruction, fixRequest, hasUpdateBlock, isVariableRule, updateBlocks, usesMvu, withoutUpdateBlocks } from './mvu.mjs'
import { issueLines, stateDiff, turnVarIssues } from './turn-vars.mjs'
import { cardRaw } from './cards.mjs'
import { keepToSchema, schemaScript } from './schema.mjs'
import { rawRequest } from './frames.mjs'
import { blockRequest, blockSent } from './blockwords.mjs'
import { blockText } from '../web/shared/blockwords.js'
import { applyMemoryOps, condensed, revision, installLog, storyRevision, thinSnapshots } from './memory-write.mjs'
import { retainEditedBook } from './memory-snapshot.mjs'
import { bookFor, cleanNotes, condensePlan, condenseRequest, mergeEntries, mergesWithin, recallKey, memoryOf, memoryOnlyInstruction, memoryRequest, memoryText, parseEntries, placeEntries, recallEntries, recalledSince, TIDY_FIRST_MAX, tidyInContext, tidyRequest, turnTexts } from './memory.mjs'
import { span } from './perf.mjs'
import { cardScriptsFor } from './card-scripts.mjs'
import { bringBack, onceOf, turnInjections } from './injections.mjs'

// The preset's per-turn block in a turn's message (buildTurnPrompt).
const PRESET_BLOCK = /\n*<预设指令>\n[\s\S]*?\n<\/预设指令>/
// Lore sent 紧挨着回复 (prompt.mjs NEAR_TAG): only on the newest message, as the preset's 同酒馆.
const NEAR_LORE = /\n*<世界书·紧挨回复>\n[\s\S]*?\n<\/世界书·紧挨回复>/

// Output tokens a story turn asks for when the provider sets no limit: enough for any reply with its thinking and status
// blocks. A model that takes less is asked for what it takes (providers.mjs complete).
const MAX_REPLY_TOKENS = 64000
// A preset's max response length from here on is not said to the model (presets often say 65535).
const LONG_REPLY_TOKENS = 32000
// What a plugin or a card's frame gets when it asks for no number of its own.
const PLUGIN_REPLY_TOKENS = 32000
// 卡的 CG 关键词 (shared/vn.js cgList) are looked for in this many last messages (two rounds) and the player's words.
const CG_KEY_DEPTH = 4

/** What to tell the player when the model's content check kept the reply back, or null when it was not that. */
function filteredReply(name, reason) {
  const kind = moderationOf(reason)
  if (kind === 'prohibited') return msg`${name} 的内容审查拦下了这次请求（${reason}）。这是 Gemini 服务端的审查，设置里关不掉，换 API Key 或中转也一样。可以换用别的模型；或者回滚最近几轮、改掉角色卡和预设里可能触发它的内容再试（最常见的是露骨内容里出现了年龄小或看起来年幼的角色）。`
  if (kind === 'recitation') return msg`${name} 认为回复和已有的受版权保护的文字太像，没有给出（${reason}）。重试一次，或者换个说法。`
  if (kind === 'filtered') return msg`${name} 的安全过滤拦下了这次回复（${reason}）。可以重试、改写最近的输入，或者换用别的模型。`
  if (kind === 'refusal') return msg`${name} 的模型拒绝了这次请求（${reason}）。可以重试、改写最近的输入，或者换用别的模型。`
  return null
}
/** A preset's max response length, as the turn's message says it; 0 for none, or one so long that no reply comes near it. */
const softLength = preset => {
  const tokens = Math.floor(Number(preset?.params?.maxTokens) || 0)
  return tokens > 0 && tokens < LONG_REPLY_TOKENS ? tokens : 0
}
// Upstream sends nothing for this long: the page is told so, and again this often.
const QUIET_MS = 5000
const QUIET_EVERY_MS = 2000
// 补写变量: a big card's update block (many fields, its analysis) fits in this.
// A thinking model spends thousands of tokens before the block starts.
const FILL_MAX_TOKENS = 16000
// 重写选项: four lines, with room for a thinking model's reasoning.
const CHOICES_MAX_TOKENS = 4096
// An imported chat's history is summarised in parts of about this many characters (well inside 200k tokens).
const IMPORTED_PART_CHARS = 120000
// A story too long for its model even in halves is read again under this much of the chat's system prompt.
const LEAN_SYSTEM_CHARS = 6000

/**
 * How long upstream has sent nothing while a turn waits for it: the page is told ({ type: 'quiet', seconds, begun }; 0 once
 * something came), and the longest time of it after the reply began is kept (longest()).
 */
function quietWatch(emit) {
  let last = 0
  let begun = false
  let told = 0
  let longest = 0
  let timer = null
  const settle = () => {
    if (begun) longest = Math.max(longest, Date.now() - last)
    if (told) emitTurn(emit, { type: 'quiet', seconds: 0 })
    told = 0
  }
  return {
    start() {
      last = Date.now()
      timer ??= setInterval(() => {
        const now = Date.now()
        if (now - last < QUIET_MS || now - told < QUIET_EVERY_MS) return
        told = now
        emitTurn(emit, { type: 'quiet', seconds: Math.round((now - last) / 1000), begun })
      }, 500)
    },
    came() {
      settle()
      last = Date.now()
      begun = true
    },
    /** Asked again after a wait of this app's own. */
    waits(ms) {
      settle()
      last = Date.now() + ms
    },
    stop() {
      if (timer === null) return
      clearInterval(timer)
      timer = null
      settle()
    },
    longest: () => longest,
  }
}

/**
 * 自己加的表情和动作 (plans/85) the turn's format may offer, by the names its marks use: { 名字: [words] }, those with a
 * picture in what each one wears at the end of `path` (web/shared/closet.js sendableMoods). {} without a closet.json, or
 * with one that cannot be read: it is only an offer, and never stops a turn.
 * Someone the card draws both ways (江离 and 江离·男) is told of once, under the bare name the story uses, with the moods of
 * the way the chat's variables say they are: whose pictures the page shows for that name (web/shared/vn.js joinTwins).
 * @param options.player - the player's own too, under the chat's player name; the group chat's format leaves the player
 *   out of its names and 表情包, and so out of these.
 */
async function moodsTold(dirs, card, chat, path, { player = true } = {}) {
  const roster = (card.media?.roster ?? []).filter(entry => entry && (player || !entry.player))
  if (!roster.length) return {}
  try {
    const closet = await readCloset(dirs, card.id, roster)
    if (!Object.keys(closet.moods).length) return {}
    const outfits = (await readJsonFile(`${dirs.cards}/${card.id}/sprites.json`, null).catch(() => null))?.outfits ?? {}
    const byId = sendableMoods(closet, roster, wearOn(chat, path, roster), outfits)
    const state = path.findLast(node => node.state)?.state
    const named = name => roster.find(entry => !entry.player && entry.name === name)
    // 男 and 女 whatever is said now, and whatever else the variables call one: the other way someone is drawn, not a
    // person. Another name with a · in it (安娜·李 beside 安娜) is someone else's.
    const twins = new Set()
    const shown = new Map()
    for (const entry of roster) {
      if (entry.player || !entry.name) continue
      const sex = saidSex(card.cover?.choices, state, entry.name)
      for (const way of new Set(['男', '女', sex].filter(Boolean))) { // i18n-ignore: the names a card's cast has
        const twin = named(`${entry.name}·${way}`)
        if (!twin) continue
        twins.add(twin.id)
        if (way === sex) shown.set(entry.id, twin.id)
      }
    }
    const told = {}
    for (const entry of roster) {
      if (twins.has(entry.id)) continue
      const words = byId[shown.get(entry.id) ?? entry.id]
      const name = words ? String(nameFor(entry, chat.names?.user) ?? '').trim() : ''
      if (name) told[name] = [...new Set([...(told[name] ?? []), ...words])]
    }
    return told
  } catch {
    return {}
  }
}

/** World book items ({ book, uid, title }) each once, in their order. */
const uniqueItems = items => items.filter((item, i) => items.findIndex(other => other.book === item.book && other.uid === item.uid) === i)

/** Why a compaction is not done here, in words (chats.mjs compactBlock). */
function compactRefusal(block, turns) {
  if (block === 'folded') return msg`回滚之后这里只剩 ${turns} 轮，不到 ${MIN_TURNS} 轮：先点对话底部的「恢复」放回后面的回合，再压缩`
  if (block === 'recent') return msg`上次压缩之后不到 ${MIN_TURNS} 轮，不用再压缩`
  return msg`这段对话还不到 ${MIN_TURNS} 轮，不用压缩`
}
// Display-time rendering (renderForDisplay): at most this many texts, this long each and all
// together, and this long for one request; what is left after the time is returned without its EJS.
const DISPLAY_TEXTS = 64
const DISPLAY_TEXT_CHARS = 256 * 1024
const DISPLAY_TOTAL_CHARS = 1024 * 1024
const DISPLAY_TIME_MS = 3000
// One HTTP read may serve several floors. Each line still opens its own
// template session; do not pool writes, errors or a VM across floors.
export const DISPLAY_BATCH = Object.freeze({ count: 16, each: DISPLAY_TEXT_CHARS, total: DISPLAY_TOTAL_CHARS })
// Rounds of entries activated by entries activated in the round before (activewi).
const ACTIVATION_ROUNDS = 3

/** A failure without a status in words that say what to do (the backend words its own). */
function friendlyError(message, subscription) {
  const text = String(message ?? '')
  const said = subscription?.friendlyError(text) ?? text
  if (said !== text) return said
  if (/overloaded|529/i.test(text)) return msg`模型繁忙，稍后重试。（${text.slice(0, 160)}）`
  return text
}

// The 联网 note as a new turn's message ends with it (webSearchNote).
const SEARCH_NOTE = () => `\n\n${webSearchNote()}`

// 继续生成: after the reply as far as it went, what the model is asked (SillyTavern's /continue nudge, said for a story).
export { joinContinued }
const CONTINUE_NUDGE = '（上一条回复写到这里断了。从断开的地方直接接着写：第一个字紧接着上面最后一个字，不要重复已经写过的内容，不要加任何说明。写到一半的标签或块接着写完，这条回复本来该有、还没写到的部分（比如变量更新、行动选项）照常写上。）'

// How often a reply cut at the output limit is written on by itself (自动续写), and the length past which it is left as it
// is: a reply that long is one that does not stop.
const AUTO_ROUNDS = 2
const AUTO_MOST = 30000

/** What a session from compaction point `node` opens with: its summary and the last turns of `story`, as the prompt sends them. */
// How long an archive is at the least, or it was cut off. A summary of a short question and answer can be short.
const archiveMinimum = chat => (chat.cardId === DIRECT_CARD ? 30 : 200)
/** The most of an archive a plugin wrote: every turn after it carries it whole. Longer, it is refused, not cut: what would go is the latest story. */
const PLUGIN_ARCHIVE_MAX = 60_000
/** What a model is asked for an archive by: the task's words, the memories' (`extra`) and what the pictures leave to be said. */
function archiveRequest(chat, { names = chat.names, extra = '', note = '', ask = null, pictures = false }) {
  const request = chat.cardId === DIRECT_CARD ? directSummaryInstruction(note, ask) : summaryInstruction(names, extra, note, ask)
  // Nothing after the archive sees them again.
  return pictures ? request + '\n\n对话里的图片以后看不到了：图里后面还用得上的内容，用文字写进存档。' : request
}

/** Messages taking turns again, starting with the player's and ending with a reply: a stand-in where one was deleted. */
function closeGaps(messages) {
  const standIn = role => ({ role, content: '（这条消息已删除）' })
  for (let i = messages.length - 1; i > 0; i--) {
    if (messages[i].role === messages[i - 1].role) messages.splice(i, 0, standIn(messages[i].role === 'user' ? 'assistant' : 'user'))
  }
  if (messages[0]?.role === 'assistant') messages.unshift(standIn('user'))
  if (messages.at(-1)?.role === 'user') messages.push(standIn('assistant'))
}

/**
 * The preset's 用户 / AI 助手 entries before the history (chats.mjs presetLead), as messages ahead of it, the way
 * SillyTavern sends them. A first one from AI 助手 gets a short user line before it (a conversation starts with the
 * player's side); a last one from 用户 goes at the front of the history's first message, so the sides keep taking
 * turns. They read the same every turn: the cache reads past them.
 */
export function withLead(chat, messages) {
  const lead = (chat.presetLead ?? []).filter(m => String(m.content ?? '').trim()).map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.content }))
  if (!lead.length) return messages
  if (lead[0].role === 'assistant') lead.unshift({ role: 'user', content: '开始。' })
  const first = messages[0]
  if (lead.at(-1).role === 'user' && first?.role === 'user' && typeof first.content === 'string') {
    return [...lead.slice(0, -1), { ...first, content: `${lead.at(-1).content}\n\n${first.content}` }, ...messages.slice(1)]
  }
  return [...lead, ...messages]
}

// Providers and models that turned a system message after the turn's away (400): the entries go in a user message.
const refusesSystemTail = new Set()
// Providers and models that turned a 预填 away (400: the newer Claude models, DeepSeek's reasoner): it goes as text after
// the turn's message, as before.
const refusesPrefill = new Set()
// By what such a refusal says, not any 400 that names a role: that one would be asked twice and the 预填 lost for the run.
// Gemini's own API (2026-11-16): "Requests ending with a model turn are not supported."
const PREFILL_REFUSED = /pre-?fill|must end with (a |an )?user|(last|final) (message|turn|role)[^.\n]{0,80}\b(user|assistant)\b|\bassistant\b[^.\n]{0,80}\b(last|final|continu\w*)\b|conversation must end|ending with (a |an )?(model|assistant) (turn|message)/i
// A 预填 that ends inside a thinking tag it opened (「…<think>」): the reply starts in it, so it is kept with that tag in
// front, and folds as the model's thinking; a preset's regex for `…</think>` finds it as it would in SillyTavern.
// The preset's own reasoning tags (plans/58) as well as FOLD_TAG's (shared/basic.js openReasoning).
const foldLead = (prefill, tags = []) => {
  const open = openReasoning(tags, { tail: '[^<]*' }).exec(prefill)
  return open ? `<${open[1]}>\n` : ''
}
// The Claude models that take a system message after the conversation's start (Anthropic's mid-conversation
// system messages; not Claude Sonnet 5 or older); only Anthropic's own API is known to pass one on as it is.
/**
 * What a refused request says of its system messages: 'placement' (one stood where it may not: that turn's go in a user
 * message, the next turn tries again), 'model' (the model or relay takes none: from now on), null (not about them).
 */
export function systemRefused(error) {
  if ((error?.status !== 400 && error?.providerStatus !== 400) || !/system/i.test(error?.message ?? '')) return null
  return SYSTEM_MISPLACED.test(error.message) ? 'placement' : 'model'
}
const SYSTEM_MISPLACED = /\b(must|should|can(not|'t)|may not)\b[^.\n]{0,60}\b(follow|precede|first|after|before|position|placed)\b|\b(position|placement|order(ing)?)\b/i
const SYSTEM_TAIL_MODELS = /^claude-(opus-5(?![\d.])|opus-5-5|opus-4-8|fable-|mythos-|sonnet-5-5|haiku-5-5)/i

/** Whether this turn sends its preset's 系统 after-history entries as a system message of their own. */
/**
 * 应用帮助: a reply's tokens over all the calls it took (its lookups, then the answer). `prompt` (what the context
 * held) is the first call's: the lookups are not kept, so the next turn's context is that one's and the answer.
 */
function addUsage(sum, tokens) {
  if (!tokens) return sum
  if (!sum) return { ...tokens, prompt: tokens.prompt ?? (Number(tokens.input) || 0) + (Number(tokens.cacheRead) || 0) + (Number(tokens.cacheWrite) || 0) }
  const out = { ...sum }
  for (const [key, value] of Object.entries(tokens)) {
    if (key !== 'prompt' && typeof value === 'number') out[key] = (Number(out[key]) || 0) + value
  }
  out.costUsd = null
  return out
}

function sendsSystemTail(target, prepared) {
  return tailMessagesOf(prepared.presetTail).some(message => message.role === 'system') && target.provider?.api === 'anthropic-messages' && /(^|\.)api\.anthropic\.com$/i.test(hostOf(target.provider.baseURL))
    && SYSTEM_TAIL_MODELS.test(target.modelId) && !refusesSystemTail.has(`${target.provider.id}/${target.modelId}`)
}
const hostOf = url => {
  try {
    return new URL(url).hostname
  } catch {
    return ''
  }
}

/**
 * A turn's 同酒馆 entries as messages ([{ role, content }]): one for each run of one role, as the turn keeps them. A turn
 * written before they went that way kept its 系统 entries and the rest apart ({ system, user }).
 */
export function tailMessagesOf(tail) {
  if (!tail) return []
  if (Array.isArray(tail.messages)) return tail.messages.filter(message => String(message?.content ?? '').trim())
  return [
    ...(String(tail.user ?? '').trim() ? [{ role: 'user', content: tail.user }] : []),
    ...(String(tail.system ?? '').trim() ? [{ role: 'system', content: tail.system }] : []),
  ]
}

/**
 * The turn's message for a provider API. 同酒馆 (prepared.presetTail): the message without its <预设指令>, as the history
 * keeps it, with what the app adds each turn (回复要求, 本轮提醒…) in it, then the after-history entries after it as
 * SillyTavern sends them: each with its own role (用户, AI 助手), in order, a run of one role in one message, so the
 * preset's last words are the last the model reads. 系统 entries go as a system message on Claude's own API with the
 * models that take one there (`system`); everywhere else they go in a user message, in <预设指令>, as before (a
 * system message after the history moves into the system prompt on some services, or is refused). The Messages API
 * gets them as messages of their own, marked `tail`: the cache mark stays on the turn's message, so the next turn,
 * which no longer has them, reads the cache up to there. The other APIs get one message per side in a row (DeepSeek's
 * reasoner and strict chat templates refuse two of one side; Gemini's own API joins them anyway): the first user one
 * joins the turn's message at its end. Without them, the message as it is, the entries in it (每轮都留, 放进前缀).
 */
export function turnMessages(target, prepared, system = true) {
  return messagesOfTurn(target.provider?.api, prepared, system && sendsSystemTail(target, prepared))
}

function messagesOfTurn(api, prepared, asSystem) {
  const tail = api ? tailMessagesOf(prepared.presetTail) : []
  if (!tail.length) return [{ role: 'user', content: prepared.prompt, ...joinedPictures(prepared) }]
  const own = api === 'anthropic-messages'
  const sent = [{ role: 'user', content: prepared.prompt.replace(PRESET_BLOCK, ''), ...joinedPictures(prepared) }]
  for (const message of tail) {
    const role = message.role === 'assistant' ? 'assistant' : message.role === 'system' && asSystem ? 'system' : 'user'
    const content = message.role === 'system' && !asSystem ? `<预设指令>\n${message.content}\n</预设指令>` : message.content
    const last = sent.at(-1)
    if (last.role === role && (!own || last.tail)) last.content += `\n\n${content}`
    else sent.push({ role, content, ...(own ? { tail: true } : {}) })
  }
  return sent
}

/**
 * The turn's messages (turnMessages) with its 预填 (prepared.prefill): as the reply's start (`asPrefill`), or, where the
 * model refuses that, as text after them. The Messages API takes it as a message of its own, marked `tail` (the cache
 * mark stays on the turn's message); the other APIs get it at the end of the last message when that is a user one
 * already (同酒馆 entries ending with a 用户 one, or the turn's message itself): two user messages in a row are
 * refused by DeepSeek's reasoner, the model that most often turns a 预填 away, and by strict chat templates.
 */
export function withPrefill(target, messages, prefill, asPrefill) {
  if (!prefill) return messages
  if (asPrefill) return [...messages, { role: 'assistant', content: prefill, tail: true }]
  const last = messages.at(-1)
  if (target.provider?.api !== 'anthropic-messages' && last?.role === 'user') return [...messages.slice(0, -1), { ...last, content: `${last.content}\n\n${prefill}` }]
  return [...messages, { role: 'user', content: prefill, tail: true }]
}

/**
 * Where a system message may stand on Anthropic's own API (its mid-conversation system messages): right after a user
 * message, and before an AI 助手 one or at the end (two or more in a row count as one). One that stands anywhere else
 * (after an AI 助手 entry, or before a 用户 entry or a 预填 turned away) is refused with a 400; it goes in a user
 * message instead, in <预设指令>, joined with a user one next to it. The others stay system messages.
 */
export function placeSystems(messages) {
  const out = messages.map(message => ({ ...message }))
  for (let i = 0; i < out.length; i++) {
    if (out[i].role !== 'system') continue
    let end = i
    while (out[end + 1]?.role === 'system') end++
    const placed = i > 0 && out[i - 1].role === 'user' && (end === out.length - 1 || out[end + 1].role === 'assistant')
    if (!placed) {
      for (let at = i; at <= end; at++) out[at] = { ...out[at], role: 'user', content: `<预设指令>\n${out[at].content}\n</预设指令>` }
    }
    i = end
  }
  // A user one made of a system one joins the user ones of the turn's entries next to it (the turn's own message stays
  // apart: its cache mark is the next turn's).
  return out.reduce((kept, message) => {
    const last = kept.at(-1)
    if (last && last.role === message.role && last.tail && message.tail && plainMessage(last) && plainMessage(message)) last.content += `\n\n${message.content}`
    else kept.push(message)
    return kept
  }, [])
}

/**
 * The turn's messages as they go (or went) to a provider's API `api`: its 同酒馆 entries by role (turnMessages), its
 * 预填 (withPrefill), system ones only where they may stand (placeSystems). `asSystem`: 系统 entries as system
 * messages (sendsSystemTail); `asPrefill`: the 预填 as the reply's start.
 */
export function turnSent(api, prepared, { asSystem = false, prefill = '', asPrefill = false } = {}) {
  return turnRequest({ provider: { api } }, { sending: prepared, asSystem, prefill, asPrefill })
}

/**
 * A turn's whole request to a provider's API, as every call of the turn sends it: the first, one asked again (a 预填 or a
 * system message turned away), 自动续写, and a plugin's continuation. The history, then the turn's messages (its 同酒馆
 * entries by role, its 预填), then `after`; system messages only where they may stand (placeSystems), and on the APIs
 * that want the sides to take turns, two plain messages of one side in a row joined; the history's last message joins
 * the turn's when both are the player's (joinTurn).
 * @param target - where it goes: { provider: { api } } at least (its baseURL and modelId are not read here)
 * @param options - history: the messages before the turn (apiMessages, its steps written out); sending: the turn as
 *   prepared ({ prompt, presetTail }); asSystem: 系统 entries as system messages, already settled for this target
 *   (sendsSystemTail); prefill, asPrefill: the 预填 and whether it is the reply's start (else text, withPrefill);
 *   after: messages after the turn's, in order (继续生成's reply so far and its ask to go on, the tool steps taken)
 * @returns the messages, history included; the history's own messages are the same objects, but for one joined
 */
export function turnRequest(target, { history = [], sending, asSystem = false, prefill = '', asPrefill = false, after = [] }) {
  const api = target.provider?.api
  let turn = [...withPrefill(target, messagesOfTurn(api, sending, asSystem), prefill, asPrefill), ...after]
  if (asSystem) turn = placeSystems(turn)
  if (api !== 'anthropic-messages') turn = oneSideEach(turn)
  return joinTurn(history, turn)
}

/** A provider's answer for the error log, without the pictures some services quote back in it. */
const withoutData = text => String(text).replace(/[A-Za-z0-9+/]{400,}={0,2}/g, '…')

// A message of text and the player's pictures ({ role, content, pictures?, tail?, cache? }): one with a tool call, a tool's result or parts is never joined.
const plainMessage = message => typeof message.content === 'string' && (message.role === 'user' || message.role === 'assistant') && Object.keys(message).every(key => ['role', 'content', 'pictures', 'tail', 'cache'].includes(key))

/** Two plain messages of one side in a row as one (DeepSeek's reasoner and strict chat templates refuse them), marks kept. */
function oneSideEach(messages) {
  return messages.reduce((kept, message) => {
    const last = kept.at(-1)
    if (last && last.role === message.role && plainMessage(last) && plainMessage(message)) {
      kept[kept.length - 1] = { ...last, content: `${last.content}\n\n${message.content}`, ...joinedPictures(last, message), ...(message.cache ? { cache: true } : {}) }
    } else kept.push(message)
    return kept
  }, [])
}

/**
 * The history, then the turn's messages: where the history ends with a user message (a first turn whose preset's
 * entries before the history end with a 用户 one), it goes at the front of the turn's message, so the sides keep
 * taking turns. Its cache mark goes with it.
 */
export function joinTurn(history, turn) {
  const last = history.at(-1)
  const first = turn[0]
  if (last?.role !== 'user' || first?.role !== 'user' || typeof last.content !== 'string' || typeof first.content !== 'string') return [...history, ...turn]
  return [...history.slice(0, -1), { ...first, ...(last.cache ? { cache: true } : {}), content: `${last.content}\n\n${first.content}`, ...joinedPictures(last, first) }, ...turn.slice(1)]
}

/**
 * 查看提示词: a turn's message as it went (or goes) to the model, put together as it is sent (turnRequest): the turn's
 * message, then each message after it said so, the 预填 taken as the reply's start last. `sent`: how it went ({ api,
 * system, prefill }: the API, whether 系统 entries went as system messages, whether the 预填 was taken as the reply's
 * start), null for the subscription (the message as written). `before`: the history's last message, which goes at the
 * front of the turn's when both are the player's (a first turn after a preset's 用户 entry), shown so.
 */
export function turnShown({ prompt = '', presetTail = null, prefill = '' }, sent, before = null) {
  if (!sent?.api) return prompt
  const history = before ? [before] : []
  const whole = turnRequest({ provider: { api: sent.api } }, { history, sending: { prompt, presetTail }, asSystem: Boolean(sent.system), prefill, asPrefill: Boolean(sent.prefill) })
  // The history's message stays out unless it went into the turn's (then it is a new one).
  const messages = before && whole[0] === before ? whole.slice(1) : whole
  const roleNote = {
    system: msg`【预设条目 · 系统：单独一条系统消息】`,
    user: msg`【预设条目 · 用户：单独一条用户消息】`,
    assistant: msg`【预设条目 · AI 助手：单独一条 AI 助手消息】`,
  }
  const taken = Boolean(prefill && sent.prefill)
  return messages.map((message, i) => {
    if (!i) return message.content
    const last = i === messages.length - 1
    // Turned away on the Messages API: a user message of its own (elsewhere it is in the last user message, as it went).
    const note = taken && last ? msg`【预填：作为模型回复的开头发送】` : prefill && last && message.content === prefill ? msg`【预填：模型不接受预填，作为单独一条用户消息发送】` : roleNote[message.role] ?? roleNote.user
    return `${note}\n${message.content}`
  }).join('\n\n')
}

function compactionRecap(node, story, names, scripts, chat) {
  const macros = text => replaceMacros(text, names)
  return recapBlock(
    node.compaction.summary,
    recentExchanges(story, names, ({ role, text, depth, node: message }) =>
      applyScripts(text, replyScripts(scripts, chat, message), { placement: role === 'user' ? PLACEMENT.USER_INPUT : PLACEMENT.AI_OUTPUT, target: 'prompt', depth: depth + 1, macros }),
    ),
    { direct: chat.cardId === DIRECT_CARD },
  )
}

/**
 * @param isolation - { proxy } for provider requests (a getter: the setting can change).
 * @param ledger - usage ledger (see usage.mjs); optional in tests.
 * @param subscription - the optional backend for models without a provider (server/subscription/).
 */
// Whether a chat tells its story with a preset of this app's own ('' is the default one).
const ownPreset = chat => !chat.presetId || Boolean(builtinBase(chat.presetId))

// 应用帮助 (直连对话): on unless the chat turned it off.
const helpOn = chat => chat.cardId === DIRECT_CARD && chat.appHelp !== false

/**
 * @param app - { version, platform } of this install, for 应用帮助 (help.mjs helpSystem).
 * @param tools - createTools() (tools/index.mjs): what a 直连对话 may use of files; null in tests without.
 */
/**
 * @param mayUse - async (model ref) → whether who is behind the work now (origin.mjs) may use that model: ChatGPT 会员 has
 *   switches for it. Another model that will do is asked then, and what the app does by itself is left out, not failed.
 * @param onNotice - (chat, kind, nodeId?) once something a plugin with `system` reads has been saved (plans/56 第三节):
 *   compaction, compactionStarted, compactionFailed, compactionEdited, memory.
 * @param turnKeep - createTurnKeep() (turn-keep.mjs): a reply being written, on disk for the next start; null in tests without.
 */
export function createEngine(store, isolation, ledger = null, { readGroups = id => readCgs(store.dirs, id), subscription = null, rulebooks = null, simbooks = null, app = { version: '', platform: '' }, tools = null, onSaveWarning = null, transport = null, onNotice = () => {}, mayUse = async () => true, turnKeep = null } = {}) {
  const notice = (chat, kind, nodeId) => {
    try {
      onNotice(chat, kind, nodeId)
    } catch {}
  }
  const running = new Map()
  // A turn under way: the thinking tags it started with (its preset's own), for a page that comes back to it.
  const runningTags = new Map()
  // The card's own scripts that follow its variables (card-scripts.mjs): around each reply's update. Those the player
  // has let call the model (Tavern Helper generate) get it here.
  const cardScripts = cardScriptsFor(store)
  const gameplay = createGameplay({ store, rulebooks, simbooks, ownPreset, keptToSchema })
  const commitTurn = createTurnCommitter({
    store, gameplay, cardScripts, subscription, ledger, onSaveWarning,
    asksUpdate, evaluateReply, keptToSchema, varIssuesOf, queuePlotJudge,
  })
  cardScripts.useModel((chat, request, signal) => runWithOrigin({ kind: 'scripts' }, () => generateFor(chat, { ...request, borrow: false }, signal)))
  // Cards whose schema was looked for in their picture again this run (cardWithSchema).
  const schemaReread = new Set()

  /** The scenes of a chat's plot walked on this branch (where it is now too, and its side lines'); [] with no plot. */
  function plotWalked(chat, path) {
    if (!chat.plot?.copy) return []
    const progress = progressOn(chat.plot.copy, path, chat.plot.start)
    return [...progress.seen, progress.at, ...Object.values(progress.sides ?? {}).flatMap(line => [line.at, ...(line.seen ?? [])])].filter(Boolean)
  }

  function scanWindow(path, depth, input) {
    const recent = path.slice(-Math.max(1, depth)).map(node => (node.role === 'user' ? node.text : node.display ?? node.text))
    return [...recent, input].join('\n')
  }

  /** Entries injected in the last `turns` user turns (0: none held back) since the last compaction: the session after it never saw the ones before. */
  function recentRefs(path, turns) {
    const refs = new Set()
    const count = Math.max(0, Math.trunc(Number(turns)) || 0)
    if (!count) return refs
    const start = path.findLastIndex(node => node.compaction) + 1
    const users = path.slice(start).filter(node => node.role === 'user').slice(-count)
    for (const node of users) for (const ref of node.injected ?? []) refs.add(ref)
    return refs
  }

  /**
   * 长期记忆（Beta）: the 记忆簿 entries this turn brings back (memory.mjs recallEntries). Only what the
   * latest compaction on `path` folded away, and once until the next one: the message carrying an
   * entry stays in the context.
   */
  function recallFor(path, input, settings, newSession) {
    const compacted = path.findLast(node => node.compaction)
    const snapshot = compacted ? memoryOf(path) : null
    if (!snapshot) return []
    const seen = withoutHidden(storyPath(path))
    return recallEntries(snapshot, {
      compactedTurns: Number(compacted.compaction.turns) || 0,
      recalled: newSession ? new Set() : recalledSince(path),
      inputText: input,
      scanText: scanWindow(seen, settings.scanDepth, input),
      focusText: `${input}\n${seen.at(-1)?.text ?? ''}`,
      budget: settings.memory.budget,
    })
  }

  /**
   * @param marks - ask for the 视觉小说格式 this turn (the page's visual novel mode has it on).
   * The turn's templates share one sandbox, let go of when the prompt is built.
   */
  /**
   * 直连对话's message: the words as typed and the files that came with them; after a compaction, what it kept first.
   * 应用帮助 on (the default): the help sections a message plainly about the app finds go with it (help.mjs retrieve).
   */
  async function directPrompt(chat, parent, input, files) {
    const path = pathTo(chat, parent.id)
    const start = Math.max(0, path.findLastIndex(node => node.compaction))
    const newSession = Boolean(path[start].compaction) && !withoutHidden(path.slice(start + 1)).some(node => node.role === 'user')
    const recap = newSession ? compactionRecap(path[start], storyPath(path.slice(0, start + 1)), chat.names, [], chat) : ''
    // Sections a message since the last compaction carried are still in what the model reads.
    const given = new Set(path.slice(start + 1).flatMap(node => node.helpIds ?? []))
    const found = helpOn(chat) ? retrieve(await appHelp(), input, given) : { ids: [], text: '' }
    return {
      settings: await store.getSettings(),
      prompt: [recap, referenceBlock(files), found.text, input].filter(Boolean).join('\n\n'),
      input,
      injected: [],
      injectedTitles: [],
      templateErrors: [],
      shouldCompact: false,
      ...(found.ids.length ? { helpIds: found.ids } : {}),
    }
  }

  /**
   * The built-in preset's 正文字数 for this chat's turn, over 语言与字数's 字数; '' when the chat has another preset or
   * no range is set. Kept within the output cap of the provider the chat's model is on.
   */
  /** The options of the built-in preset a chat is told with: the settings', or its 预设快照's own. */
  async function ownOptions(chat, settings) {
    if (isBuiltinCopy(chat.presetId)) {
      const copy = await presetFor(store, chat.presetId)
      if (copy?.builtin) return copy.options
    }
    return builtinOptions(settings, builtinBase(chat.presetId) === VN_ID ? VN_ID : BASIC_ID)
  }

  async function replyRange(chat, settings) {
    if (!ownPreset(chat)) return ''
    const options = await ownOptions(chat, settings)
    if (!options.lengthMin && !options.lengthMax) return ''
    const ref = modelFor(chat, settings)
    let maxTokens = 0
    if (isProviderRef(ref)) {
      try {
        maxTokens = Number(resolveRef(ref, await store.getProviders()).provider.maxTokens) || 0
      } catch {
        // A provider gone: the turn fails on it later, with its own message.
      }
    }
    return lengthRule(options, maxTokens)
  }

  async function preparePrompt(chat, parent, input, options = {}) {
    if (chat.cardId === DIRECT_CARD) return directPrompt(chat, parent, input, options.files)
    const templates = { session: null }
    try {
      return await buildPrompt(chat, parent, input, options, templates)
    } finally {
      templates.session?.dispose()
    }
  }

  /**
   * A turn's message kept from before its chat's prefix was built again (换预设, 用新规则重建, 应用到当前对话…), made good:
   * the constant entries the old prefix held and the new one leaves to each turn's message are put in (prompt.mjs
   * withStanding). Sent as it was, they would be in neither. Nothing else of the turn is worked out again: its rolls,
   * the keyword entries it found and what its templates wrote stay. null: it went with the prefix the chat has now.
   * @param node - the turn's user message; null before the first one: everything that will go with it.
   */
  async function standingFor(chat, parent, node) {
    if (chat.cardId === DIRECT_CARD || (node && (typeof node.prompt !== 'string' || prefixEpochOf(node) === prefixEpochOf(chat)))) return null
    const standing = await standingAt(chat, parent, node)
    const { prompt, missing, dynamic } = withStanding(node?.prompt, standing, node?.dynamic?.rendered)
    return { prompt, missing, epoch: prefixEpochOf(chat), ...(dynamic ? { dynamic: { ...standing.dynamic.state, ...(node?.dynamic?.compacted ? { compacted: true } : {}) } } : {}) }
  }

  /** The constant entries that go with a turn's message (buildPrompt `standing`), as they are at the turn of `node`: { deep, dynamic }; `found`, the keyword ones it had at a depth. */
  function standingAt(chat, parent, node) {
    // The state its entries were worked out from: the reply before, and what was settled before its templates ran.
    const startWrites = node ? [...(node.templateWrites ?? []).slice(0, node.startWritten ?? 0), ...(node.gameWrites ?? []), ...(node.simWrites ?? [])] : []
    return preparePrompt(chat, parent, node?.text ?? '', { forceFull: true, standing: true, play: { rules: null, sim: null }, startWrites })
  }

  /**
   * The card's variable rules that a question asked after turn `node` (askInContext) would go without: the history
   * leaves out what each turn has at a depth, and a turn from before the prefix was built again has none of what left it.
   */
  async function rulesLeftOut(chat, node) {
    const parent = chat.nodes[node?.parent]
    if (parent?.role !== 'assistant') return []
    const { deep, found, dynamic } = await standingAt(chat, parent, node)
    return [...deep, ...found, ...notIn(node.dynamic?.rendered, dynamic.items)].filter(item => item.text && isVariableRule(item))
  }

  /** 查看提示词: the titles of the constant entries that go with the next message and that neither the prefix nor the newest message shown holds. */
  async function loreToCome(chatId) {
    const chat = await store.getChat(chatId)
    const path = activePath(chat)
    const node = path.findLast(item => item.role === 'user') ?? null
    const parent = node ? chat.nodes[node.parent] : path.at(-1)
    return parent?.role === 'assistant' ? (await standingFor(chat, parent, node))?.missing ?? [] : []
  }

  async function buildPrompt(chat, parent, input, { forceFull = false, marks = false, play = {}, startWrites = [], pickMemories = null, standing = false }, templates) {
    const [settings, card, preset, globalScripts, regexSets] = await Promise.all([store.getSettings(), store.getCard(chat.cardId), presetFor(store, chat.presetId), store.getRegex(), store.getRegexSets()])
    const { persona } = await chatPicks(store, chat, card)
    const books = await booksForCard(store, card, settings, chat)
    const scripts = scriptsOf(card, preset, globalScripts, regexSets, chat.regexChanges)
    const path = pathTo(chat, parent.id)
    // 宏统一 (plans/58): on the new rules what its macros read (the card, the player, the last messages); else the names.
    const names = withMacroContext(chat.names, chat, { card, persona: playerOf(card, persona, chat.names.user), lastUser: input, lastChar: (() => { const last = withoutHidden(path).findLast(node => node.role === 'assistant'); return last?.display ?? last?.text ?? '' })() })
    const macros = text => replaceMacros(text, names)
    // What the model reads: the path without its hidden rounds (隐藏这一轮).
    const seen = withoutHidden(path)
    // Where that context starts: the opening, or the latest compaction point. This turn opens
    // it when it is the first after it, or every turn since was hidden.
    const start = Math.max(0, path.findLastIndex(node => node.compaction))
    const opens = !withoutHidden(path.slice(start + 1)).some(node => node.role === 'user')
    const contribution = gameplay.prompt(play, { preset, path, start })
    // Continuing from a compaction point opens a new session that has seen only
    // the frozen prefix: everything the history used to carry is sent again.
    const newSession = Boolean(path[start].compaction) && opens
    if (newSession) forceFull = true
    // Rebuilt on the new macro rules (plans/58): the <动态设定> whole once, its old baseline let go.
    if (chat.dynamicFull === true) forceFull = true
    // A book mounted since the chat began starts its variables here (its [InitVar]), kept with the turn as the card's
    // scripts' are, so the reply's update block finds them; the model is shown the variables again this turn.
    const mounted = mountedInitWrites(books, applyWrites(parent.state ?? {}, startWrites), names)
    if (mounted.length) startWrites = [...startWrites, ...mounted]
    // What the rules settle this turn is already so: the card's own lists show it. So is what the card's scripts set as it began.
    const state = applyWrites(parent.state ?? {}, [...startWrites, ...contribution.writes])
    const templateErrors = []
    const story = storyPath(path)
    // The turn's sandbox, opened by the first template: getwi reads these books;
    // getChatMessages and matchChatMessages the story so far and this input.
    const bookMacros = macroJournal('worldbook')
    const presetMacros = macroJournal('preset')
    const session = () =>
      (templates.session ??= chatTemplates({
        onGlobalMacro: bookMacros.record,
        names, card, preset, books, scripts, state,
        local: chat.frameVars ?? {},
        global: settings.globalVars ?? {},
        messages: [...story.map(node => ({ role: node.role, text: node.text ?? '' })), { role: 'user', text: input }],
      }))
    // The player's own templates run once, before anything reads the input
    // (ST-Prompt-Template's raw message evaluation); the result is the message kept.
    let said = input
    if (hasEjs(input)) {
      said = templateText(session(), input, templateErrors, msg`输入`)
      session().setMessage(story.length, said)
    }

    // Entries rendered before keyword matching (@@preprocessing): their content and keywords.
    const turnBooks = books.map(book =>
      book.entries.some(isPreprocessing) ? { ...book, entries: book.entries.map(entry => (isPreprocessing(entry) ? preprocess(entry, book) : entry)) } : book,
    )
    function preprocess(entry, book) {
      const keyed = [...entry.keys, ...entry.secondaryKeys].some(hasEjs)
      // A constant entry without a template is in the frozen prefix already.
      if (!hasTemplate(entry.content) && (!keyed || isConstant(entry))) return entry
      const key = text => (hasEjs(text) ? templateText(session(), text, templateErrors, entry.comment || entry.uid) : text)
      const { text, error } = renderEntry(entry, { state, names, session: session(), world: book.name })
      if (error) templateErrors.push(`${entry.comment || entry.uid}: ${error}`)
      // A key whose template came out empty matches nothing (as in SillyTavern), not every text.
      const keys = list => list.map(key).map(k => String(k ?? '').trim()).filter(Boolean)
      return { ...entry, content: text, keys: keys(entry.keys), secondaryKeys: keys(entry.secondaryKeys), preprocessed: true }
    }
    const bookOf = new Map(turnBooks.flatMap(book => book.entries.map(entry => [entry, book])))
    const refOf = (entry, book = bookOf.get(entry)) => `${book?.id}:${entry.uid}`
    const render = (entry, book = bookOf.get(entry)) => {
      const { text, error } = renderEntry(entry, { state, names, session: session(), world: book?.name ?? '', scripts })
      if (error) templateErrors.push(`${entry.comment || entry.uid}: ${error}`)
      return { title: entry.comment, text }
    }

    // What the card's scripts injected for this chat (injections.mjs): sent with the turn, and scanned when they say so.
    const injections = turnInjections(chat, parent.id)
    // A book may look further back or less far than the setting (世界书 → 扫描深度).
    const windows = new Map()
    // Who is at the venue this turn (模拟经营) is named by its block, not by the story yet: their entries come as if they were.
    const spoken = [said, injections.scan, contribution.present].filter(Boolean).join('\n')
    const scanFor = book => {
      const depth = book.scanDepth || settings.scanDepth
      if (!windows.has(depth)) windows.set(depth, scanWindow(withoutHidden(story), depth, spoken))
      return windows.get(depth)
    }
    const recent = newSession ? new Set() : recentRefs(seen, settings.reinjectAfter)
    const hits = triggeredEntries(turnBooks, scanFor, recent, { recursion: settings.worldRecursion })
    const dynamic = dynamicEntries(turnBooks, { atDepth: chat.loreAtDepth === true })
    // A card that feeds its own variables through a dynamic entry
    // ({{format_message_variable::stat_data}}) does not need our state block too.
    const cardShowsState = dynamic.some(entry => /stat_data/.test(entry.content))
    const userTurns = path.filter(node => node.role === 'user').length
    const refreshState =
      !cardShowsState &&
      Object.keys(state).length > 0 &&
      (userTurns === 0 || newSession || chat.stateDirty || mounted.length > 0 || (settings.stateRefreshEvery > 0 && userTurns % settings.stateRefreshEvery === 0))
    // Prompt-side regex (e.g. hiding the status-bar placeholder or MVU blocks from the model).
    const opening = opens && !newSession ? applyScripts(path[0].text, scripts, { placement: PLACEMENT.AI_OUTPUT, target: 'prompt', depth: 0, macros }) : ''
    const promptInput = applyScripts(said, scripts, { placement: PLACEMENT.USER_INPUT, target: 'prompt', depth: 0, macros })

    // A chat whose prefix was built since there was 聊天中 @深度 (chat.loreAtDepth) sends its constant @深度 entries each
    // turn, at their depth; an older one has them in its prefix, where they stay until it is applied again.
    const atDepth = chat.loreAtDepth === true
    const dynamicItems = dynamic.map(entry => ({ entry, item: render(entry) }))
    const dynamicParts = [...dynamicItems.map(one => one.item), ...drawnEntries(books, scripts, names, { atDepth })].filter(item => item.text)
    const renderedDynamic = dynamicParts
      .map(item => (item.title ? `【${item.title}】\n${item.text}` : item.text))
      .join('\n\n')
    // A keyword entry whose template (an @@if) printed nothing was not sent, so it is not recorded either.
    const sent = hits.map(hit => ({ ref: hit.ref, entry: hit.entry, item: render(hit.entry) })).filter(hit => hit.item.text)
    const deepConstant = atDepth ? deepConstantEntries(turnBooks).map(entry => ({ entry, item: render(entry) })).filter(hit => hit.item.text) : []
    const templated = card.depthPrompt && hasEjs(card.depthPrompt) ? templateText(session(), card.depthPrompt, templateErrors, msg`角色备注`) : card.depthPrompt
    const note = templated && hasWriteMacros(templated) ? session().variableMacros(templated) : templated
    const characterNote = note
      ? replaceMacros(replaceVariableMacros(note, templates.session ? templates.session.currentState() : state, templates.session ? templates.session.currentVariables() : { local: chat.frameVars ?? {}, global: settings.globalVars ?? {} }), names).trim()
      : ''
    const presetRender = text => (hasEjs(text) ? templateText(session(), text, templateErrors, msg`预设提示词`) : text)
    // The preset's {{getglobalvar}} reads the app's variables as the turn's templates have left them; what its
    // {{setglobalvar}} and the like write is saved with the turn (globalWrites).
    const globalsBefore = templates.session ? templates.session.currentVariables().global : settings.globalVars ?? {}
    const presetParts = preset
      ? renderPresetTailParts(preset, { onGlobalMacro: presetMacros.record, card, persona: playerOf(card, persona, names.user), names, vars: chat.presetVars, globals: globalsBefore, input: promptInput, lastChar: seen.at(-1).display ?? seen.at(-1).text, render: presetRender })
      : { text: '', system: '', user: '' }
    const presetGlobalWrites = presetParts.globals ? diffWrites(globalsBefore, presetParts.globals) : []
    // 预填 (the AI 助手 entries at the end, see renderPresetTailParts): sent as the reply's start where the model takes it
    // (turn time, prefillMessages), so the turn's message goes without them.
    const prefill = presetParts.prefill?.trim() ? presetParts.prefill : ''
    const presetSent = prefill ? presetParts.rest : presetParts
    const presetText = presetSent.text
    // Entries the templates asked for (activewi) join the keyword hits, rendered in the same sandbox.
    const taken = new Set([...hits.map(hit => hit.ref), ...dynamic.map(entry => refOf(entry))])
    const activated = []
    for (let round = 0; round < ACTIVATION_ROUNDS && templates.session; round++) {
      const asked = templates.session.activations().filter(({ book, entry, force }) => {
        const ref = refOf(entry, book)
        if (taken.has(ref) || inPrefix(entry) || isInitvar(entry)) return false
        if (!force && decoratorsOf(entry.content).has('@@dont_activate')) return false
        taken.add(ref)
        return true
      })
      if (!asked.length) break
      for (const { book, entry } of asked) {
        activated.push({ entry, book })
        const item = render(entry, book)
        if (item.text) sent.push({ ref: refOf(entry, book), entry, item })
      }
    }
    // getPromptsInjected placeholders, filled now that everything has rendered.
    const resolve = text => (templates.session ? templates.session.resolveInjected(text) : text)
    const writes = templates.session?.writes() ?? { message: [], local: [], global: [], state }
    if (templates.session) templateErrors.unshift(...templates.session.preloadErrors())

    const memoryOfDynamic = dynamicMemory(seen)
    const plan = planDynamic({ rendered: resolve(renderedDynamic), ...memoryOfDynamic, forceFull })
    // Only the constant entries that go with a turn's message, as they are at this turn (standingFor).
    if (standing) {
      const variables = { state: templates.session ? templates.session.currentState() : state, ...(templates.session ? templates.session.currentVariables() : { local: chat.frameVars ?? {}, global: settings.globalVars ?? {} }) }
      const sentAs = text => cardScripts.applyMacros(card, resolve(text), { role: 'user', messageId: path.length, chat, variables })
      const deep = []
      for (const { entry, item } of deepConstant) deep.push({ depth: depthOf(entry), title: item.title, text: await sentAs(item.text) })
      // The keyword entries of the turn that go at a depth too: in its message, and in no later one's history.
      const found = []
      for (const { entry, item } of sent) if (depthOf(entry) !== null) found.push({ title: item.title, text: await sentAs(item.text) })
      return { deep, found, dynamic: { items: dynamicParts.map(item => ({ title: item.title, text: resolve(item.text) })), text: await sentAs(plan.text), state: plan.state } }
    }
    // 世界书本轮触发了哪些 (plans/56 第四节): what the turn chose, what went into its prompt, what goes on from before
    // (a keyword entry still in the recent turns, a dynamic one unchanged since the last full <动态设定>). No contents.
    const worldItem = (entry, book = bookOf.get(entry)) => ({ book: String(book?.id ?? ''), uid: entry.uid, title: String(entry.comment || entry.keys?.[0] || entry.uid) })
    const heldBack = recent.size ? triggeredEntries(turnBooks, scanFor, new Set(), { recursion: settings.worldRecursion }).filter(hit => recent.has(hit.ref) && !hits.some(one => one.ref === hit.ref)) : []
    const anchorLines = new Set(String(plan.mode === 'omit' ? memoryOfDynamic.lastRendered : memoryOfDynamic.anchor ?? '').split('\n').map(line => line.trim()).filter(Boolean))
    const dynamicGoesOn = text => plan.mode === 'omit' || (plan.mode === 'diff' && String(text).split('\n').map(line => line.trim()).filter(Boolean).every(line => anchorLines.has(line)))
    const shownDynamic = dynamicItems.filter(one => one.item.text)
    const worldInfo = {
      selected: uniqueItems([...hits.map(hit => worldItem(hit.entry)), ...activated.map(({ entry, book }) => worldItem(entry, book)), ...dynamic.map(entry => worldItem(entry)), ...deepConstant.map(hit => worldItem(hit.entry)), ...heldBack.map(hit => worldItem(hit.entry))]),
      included: uniqueItems([...sent.map(hit => worldItem(hit.entry, bookOf.get(hit.entry) ?? activated.find(one => one.entry === hit.entry)?.book)), ...shownDynamic.filter(one => !dynamicGoesOn(resolve(one.item.text))).map(one => worldItem(one.entry)), ...deepConstant.map(hit => worldItem(hit.entry))]),
      carried: uniqueItems([...heldBack.map(hit => worldItem(hit.entry)), ...shownDynamic.filter(one => dynamicGoesOn(resolve(one.item.text))).map(one => worldItem(one.entry))]),
    }
    const recap = newSession ? compactionRecap(path[start], storyPath(path.slice(0, start + 1)), names, scripts, chat) : ''
    const found = settings.memory?.enabled ? recallFor(path, said, settings, newSession) : []
    // 插件挑记忆 (plans/91): what the plugins made of that, with 长期记忆 off too (their own words); null: as found.
    const chosen = await pickMemories?.({ path, input: said, settings, newSession, picked: found }) ?? null
    const recalled = chosen?.items ?? found
    // 只发在场角色的变量: a long state goes without the groups of characters not around; the turn one of them shows up,
    // their group goes on its own. What was left out and not sent since rides on the turn's node (stateLeft).
    const cast = settings.statePresent === false || cardShowsState ? null : castNames({ roster: card.media?.roster, books, player: [names.user, persona?.name] })
    const around = cast ? scanWindow(withoutHidden(story), settings.scanDepth, contribution.present ? `${said}\n${contribution.present}` : said) : ''
    const leftBefore = seen.findLast(node => Array.isArray(node.stateLeft))?.stateLeft ?? []
    let stateText = ''
    let stateLeft
    if (refreshState) {
      const shown = presentState(writes.state, { cast, text: around })
      stateText = `${JSON.stringify(shown.state, null, 1)}${shown.left.length ? `\n${leftNote(shown.left)}` : ''}`
      if (shown.left.length || leftBefore.length) stateLeft = shown.left
    } else if (leftBefore.length) {
      const returned = returnedState(writes.state, { cast, text: around, left: leftBefore })
      if (returned.back.length) {
        stateText = `${JSON.stringify(returned.state, null, 1)}\n${backNote()}`
        stateLeft = leftBefore.filter(name => !returned.back.includes(name))
      }
    }
    // 聊天中 @深度 (worldbook.mjs depthOf): the constant entries there and the keyword ones found, by 顺序.
    // 剧本: where the story is on the plot (the player's own change since the last reply in), and the scene it plays now.
    // An ended plot sends nothing: the story goes on free. The 剧情向导's plan rests while a plot runs.
    const playing = chat.plot?.copy && !chat.plot.paused ? chat.plot : null
    let plotSet = null
    let plotSent = null
    let plotText = ''
    if (playing) {
      let base = progressOn(playing.copy, seen, playing.start)
      if (playing.pending?.after === parent.id && playing.pending.set) {
        plotSet = { of: playing.copy.id, ...playing.pending.set }
        base = applySet(playing.copy, base, plotSet)
      }
      if (!base.ended) {
        const block = plotBlock(playing.copy, base, { tightness: playing.tightness, pace: playing.pace, state, pull: Boolean(plotSet?.pull), push: plotSet?.push ?? null, mark: playing.judge?.by !== 'helper' })
        plotText = block.text
        if (block.sent) plotSent = { of: playing.copy.id, ...block.sent }
      }
    }
    const atDepthLore = [...deepConstant, ...sent.filter(hit => depthOf(hit.entry) !== null)]
      .map(hit => ({ ...hit, depth: depthOf(hit.entry) }))
      .sort((a, b) => a.entry.order - b.entry.order)
    const prompt = buildTurnPrompt({
      names,
      opening,
      recap,
      entries: sent.filter(hit => depthOf(hit.entry) === null).map(hit => ({ ...hit.item, text: resolve(hit.item.text) })),
      nearEntries: atDepthLore.filter(hit => hit.depth === 0).map(hit => ({ ...hit.item, text: resolve(hit.item.text) })),
      deep: [
        ...atDepthLore.filter(hit => hit.depth > 0).map(hit => ({ ...hit.item, depth: hit.depth, kind: '世界书', text: resolve(hit.item.text) })),
        ...(presetSent.deep ?? presetParts.deep ?? []).map(item => ({ depth: item.depth, kind: '预设指令', text: resolve(item.text) })),
      ],
      memory: memoryText(recalled, chosen?.viewers, { folded: chosen?.folded }),
      dynamic: plan.text ? [{ title: '', text: plan.text }] : [],
      characterNote: resolve(characterNote),
      stateText,
      input: resolve(promptInput),
      replyLength: Number(settings.replyLength) || 0,
      replyRange: await replyRange(chat, settings),
      replyTokens: softLength(preset),
      presetText: resolve(presetText),
      plot: plotText,
      guide: playing ? '' : guideBlock(chat.guide?.active, path),
      wear: wearBlock(chat, path, card.media?.roster),
      reminder: [preset?.builtin ? continueLead(chat, names.user, preset.options) : '', everyTurnReminder(chat.systemPrompt, books, { presetRules: hasPrefixRules(preset), mvu: usesMvu(card, books, preset), choices: asksChoices(chat), selfCheck: asksSelfCheck(chat), noNotes: asksNoNotes(preset, chat.systemPrompt), scripts, atDepth }), contribution.reminder].filter(Boolean).join(''),
      marks,
      // 群聊显示 (plans/27): the chat draws who says what as bubbles; the names are the cast's (not the player).
      // 表情包 (server/stickers.mjs): the moods each one has a picture for, offered by name.
      group: chat.group?.on ? { names: (card.media?.roster ?? []).filter(entry => entry && !entry.player).map(entry => String(entry.name ?? '').trim()), stickers: await sendableStickers(store.dirs, card) } : null,
      // Only with one of the two formats asked for: the marks are where they go.
      moods: chat.group?.on || marks === true ? await moodsTold(store.dirs, card, chat, path, { player: !chat.group?.on }) : {},
      // A CG the story has shown on this branch is not offered again: each moment is drawn once. One with a 出现条件 or
      // 关键词 (shared/vn.js cgList) only while the story is there: the variables now, the plot's scenes walked (paused or
      // ended, it was walked all the same), the last two rounds and the player's words.
      cgs: marks ? cgList(await readGroups(chat.cardId), usedCgs(path.filter(node => node.role === 'assistant').map(node => node.raw ?? node.text)), { state, plot: chat.plot?.copy?.id ?? '', walked: plotWalked(chat, seen), text: scanWindow(withoutHidden(story), CG_KEY_DEPTH, said) }) : [],
      ...contribution.blocks,
      injected: { before: injections.before.map(item => ({ ...item, text: resolve(item.text) })), after: injections.after.map(item => ({ ...item, text: resolve(item.text) })) },
    })
    // The card's scripts' own macros (registerMacroLike), over the whole message.
    // The variables a declared one (plans/58 第 1.5 节) reads, as {{getvar}} reads them.
    const macroVars = { state: templates.session ? templates.session.currentState() : state, ...(templates.session ? templates.session.currentVariables() : { local: chat.frameVars ?? {}, global: settings.globalVars ?? {} }) }
    const withMacros = await cardScripts.applyMacros(card, prompt, { role: 'user', messageId: path.length, chat, variables: macroVars })
    // 同酒馆: the same after-history entries by role, for a provider that takes them as messages of their own after the
    // turn's message (tailMessages); the turn's message then goes without its <预设指令>, as the history keeps it.
    const tailOf = async (text, role = 'user') => (text.trim() ? cardScripts.applyMacros(card, resolve(text), { role, messageId: path.length, chat, variables: macroVars }) : '')
    const tailMessages = []
    for (const message of presetSent.messages ?? []) {
      const content = await tailOf(message.text, message.role === 'assistant' ? 'assistant' : 'user')
      if (content.trim()) tailMessages.push({ role: message.role, content })
    }
    const presetTail = preset?.postMode === 'latest' && presetText.trim() && tailMessages.length ? { messages: tailMessages } : null
    return {
      settings,
      prompt: withMacros,
      ...(presetTail ? { presetTail } : {}),
      ...(prefill ? { prefill: await cardScripts.applyMacros(card, resolve(prefill), { role: 'assistant', messageId: path.length, chat, variables: macroVars }) } : {}),
      // The input as the turn keeps it (its own templates run).
      input: resolve(said),
      injected: sent.map(hit => hit.ref),
      injectedTitles: sent.map(hit => hit.entry.comment || hit.entry.keys[0] || hit.entry.uid),
      // 长期记忆: the entries the turn's <往事> brought back; `recalledBy`: the plugins that chose them (their own words have a
      // title only).
      recalled: recalled.filter(entry => !entry.own).map(recallKey),
      recalledTitles: recalled.map(entry => entry.title),
      ...(chosen ? { recalledBy: chosen.by } : {}),
      templateErrors,
      // 剧本: the player's change this turn carried and what the turn told the model, for the reply's progress.
      ...(plotSet ? { plotSet } : {}),
      ...(plotSent ? { plotSent } : {}),
      // 只发在场角色的变量: who is still left out after this turn ([] once everyone has been sent).
      ...(stateLeft ? { stateLeft } : {}),
      // What the templates wrote: the chat state (kept on the user node), chat-wide and app-wide variables. The card's scripts'
      // changes at the turn's start go first.
      templateWrites: [...startWrites, ...writes.message],
      // How many of them were there before its templates ran (standingFor).
      startWritten: startWrites.length,
      // The prefix it goes with (standingFor).
      prefixEpoch: prefixEpochOf(chat),
      localWrites: writes.local,
      globalWrites: [
        ...bookMacros.annotate(settings.globalVars ?? {}, writes.global),
        ...presetMacros.annotate(globalsBefore, presetGlobalWrites),
      ],
      // A new session holds no earlier <动态设定>, so the pile-up count restarts here.
      dynamicState: newSession ? { ...plan.state, compacted: true } : plan.state,
      shouldCompact: !forceFull && Boolean(renderedDynamic) && accumulatedDynamic(seen) >= compactThreshold(seen, settings.dynamicStrip),
      // WORLD_INFO_ACTIVATED's (plans/56): sent once the turn's prompt is final; not kept.
      worldInfo,
    }
  }

  async function templateInputs(chat) {
    const [settings, card, preset, globalScripts, regexSets] = await Promise.all([store.getSettings(), store.getCard(chat.cardId), presetFor(store, chat.presetId), store.getRegex(), store.getRegexSets()])
    const books = await booksForCard(store, card, settings, chat)
    return {
      names: chat.names, card, preset, books, scripts: scriptsOf(card, preset, globalScripts, regexSets, chat.regexChanges),
      local: chat.frameVars ?? {}, global: settings.globalVars ?? {},
    }
  }

  /**
   * A template sandbox for chat `chat` at `nodeId`: the card's books, the chat's
   * names and variables, the messages up to and including that node.
   * @param state - the chat state templates see there.
   * @param extra - more messages after the node ([{ role, text }]).
   */
  async function nodeTemplates(chat, nodeId, state, { extra = [], runType = 'generate', context = {}, inputs = null } = {}) {
    const shared = inputs ?? await templateInputs(chat)
    const story = storyPath(pathTo(chat, nodeId)).filter(node => !node.deleted)
    return chatTemplates({
      ...shared, state,
      messages: [...story.map(node => ({ role: node.role, text: node.text ?? '' })), ...extra],
      runType,
      context: { ...context, message_id: story.length - 1 + extra.length },
    })
  }

  /**
   * A reply's own templates, run once with the state after its update blocks
   * (ST-Prompt-Template's raw message evaluation): the text to keep, what it
   * wrote, and its errors (the text then keeps everything but the EJS).
   */
  async function evaluateReply(chat, userNode, reply, state) {
    const session = await nodeTemplates(chat, userNode.id, state, { extra: [{ role: 'assistant', text: reply }], runType: 'render_permanent' })
    try {
      const errors = []
      const text = session.resolveInjected(templateText(session, reply, errors))
      return { text, writes: session.writes(), errors }
    } finally {
      session.dispose()
    }
  }

  /**
   * Texts rendered as templates with what chat `chatId` had at node `nodeId`:
   * its state (variables up to there), names, the card's books, the messages
   * up to there. A dry run: nothing they write is kept. One sandbox for all.
   * @returns { texts, errors? }: a text that fails comes back without its EJS,
   *   and `errors` lists [{ index, error }].
   */
  async function renderAtNode(chat, nodeId, texts, { runType = 'render', batch = null } = {}) {
    const node = chat.nodes[nodeId]
    if (!node) throw httpError(404, msg`节点不存在`)
    if (!texts.some(hasEjs)) return { texts: [...texts] }
    const state = node.role === 'assistant' ? node.state ?? {} : applyWrites(chat.nodes[node.parent]?.state ?? {}, node.templateWrites)
    const index = batch?.index ?? childIndex(chat)
    const last = batch ? batch.last : activePath(chat, index).at(-1)?.id
    const siblings = node.parent ? index.get(node.parent) : [node]
    const context = {
      swipe_id: Math.max(0, siblings.findIndex(n => n.id === node.id)),
      is_last: last === node.id,
      is_user: node.role === 'user',
      is_system: false,
      name: node.role === 'user' ? chat.names.user : chat.names.char,
    }
    const session = await nodeTemplates(chat, nodeId, state, { runType, context, inputs: batch?.inputs })
    const started = Date.now()
    try {
      const errors = []
      const out = texts.map((text, index) => {
        if (!hasEjs(text)) return text
        if (Date.now() - started > DISPLAY_TIME_MS) {
          errors.push({ index, error: 'skipped: this request ran out of time' })
          return stripTemplates(text)
        }
        const rendered = session.renderText(text)
        if (rendered.error) {
          errors.push({ index, error: rendered.error })
          return stripTemplates(text)
        }
        return session.resolveInjected(rendered.text)
      })
      return errors.length ? { texts: out, errors } : { texts: out }
    } finally {
      session.dispose()
    }
  }

  /**
   * 楼层渲染: HTML a card's display regex produced for one message, its EJS
   * rendered at that message (renderAtNode). Capped in count and size.
   */
  async function renderForDisplay(chatId, { nodeId, texts, batch } = {}) {
    if (batch !== undefined) {
      if (!Array.isArray(batch) || !batch.length || batch.some(one => typeof one?.nodeId !== 'string')) throw httpError(400, msg`texts 要是字符串列表`)
      texts = batch.map(one => one.text)
    }
    const limit = batch ? DISPLAY_BATCH.count : DISPLAY_TEXTS
    if (!Array.isArray(texts) || texts.some(text => typeof text !== 'string')) throw httpError(400, msg`texts 要是字符串列表`)
    if (texts.length > limit) throw httpError(400, msg`一次最多渲染 ${limit} 段`)
    if (texts.some(text => text.length > DISPLAY_TEXT_CHARS) || texts.reduce((sum, text) => sum + text.length, 0) > DISPLAY_TOTAL_CHARS) throw httpError(400, msg`要渲染的内容太长`)
    const chat = await store.getChat(chatId)
    if (!batch) return renderAtNode(chat, String(nodeId ?? ''), texts)
    const index = childIndex(chat)
    const shared = { index, last: activePath(chat, index).at(-1)?.id, inputs: await templateInputs(chat) }
    const results = []
    for (const one of batch) {
      // A branch may have changed while this page was opening. Isolate a
      // missing floor without using another floor's context or re-running it.
      if (!Object.hasOwn(chat.nodes, one.nodeId)) {
        results.push(null)
        continue
      }
      if (results.length) await new Promise(resolve => setImmediate(resolve))
      results.push(await renderAtNode(chat, one.nodeId, [one.text], { batch: shared }))
    }
    return { results }
  }

  /** A chat's own model wins over the global default. */
  function modelFor(chat, settings) {
    const ref = chat.model || settings.model
    return isProviderRef(ref) ? ref : canonicalModel(ref)
  }

  /** Where a model reference goes: an API provider, or the subscription backend. */
  async function targetFor(ref, settings, providers = null) {
    if (isProviderRef(ref)) {
      const { provider, modelId } = resolveRef(ref, providers ?? await store.getProviders())
      return { api: true, provider, modelId, model: ref }
    }
    if (!subscription) throw httpError(400, msg`还没有选模型：在顶栏或设置里选一个供应商的模型`)
    if (settings.subscription === 'off') throw httpError(400, msg`已关闭 Claude 订阅：在顶栏或设置里选一个供应商的模型`)
    return subscription.target(ref)
  }

  /**
   * What an API provider sees before this turn's message: every turn since the
   * root or the latest compaction, user messages exactly as sent, replies with
   * the card's prompt-side regex as SillyTavern applies it at their depth.
   * Rebuilt the same way each turn, so the prefix matches.
   * A user node marked `dynamic.compacted` stripped the piled-up <动态设定>
   * before it; `stripAll` does that for this turn.
   */
  async function apiMessages(chat, parent, options = {}) {
    return (await historyFor(chat, parent, options)).messages
  }

  /**
   * apiMessages, and with `newest` (this turn's message as written) its 聊天中 @深度 blocks put at their depth
   * (prompt.mjs placeDeep): { messages, newest } (that message as it goes now).
   */
  /**
   * @param steps - 'keep': what each reply did with tools stays beside it (stepsOf), for withSteps to write out.
   * @param lead - false: without the preset's messages ahead of the history (withLead), for 分项大小 to count apart.
   * @param said - with `newest`: { text, pictures }, what the player wrote and sent (聊天发图). Its pictures go first, the
   *   history has what is left of the most a request takes; the result's `pictures` are this turn's.
   */
  async function historyFor(chat, parent, { stripAll = false, newest = null, said = null, steps: how = 'text', lead = true } = {}) {
    const [card, preset, globalScripts, regexSets] = await Promise.all([store.getCard(chat.cardId).catch(() => null), presetFor(store, chat.presetId), store.getRegex(), store.getRegexSets()])
    const scripts = scriptsOf(card, preset, globalScripts, regexSets, chat.regexChanges)
    const macros = text => replaceMacros(text, chat.names)
    const path = pathTo(chat, parent.id)
    let start = 0
    path.forEach((node, index) => {
      if (node.compaction) start = index
    })
    // Hidden rounds (隐藏这一轮) are left out before anything counts depth or places a cache mark.
    const turns = withoutHidden(path.slice(start + 1))
    let stripBefore = 0
    turns.forEach((node, index) => {
      if (node.role === 'user' && node.dynamic?.compacted) stripBefore = index
    })
    if (stripAll) stripBefore = turns.length
    // Depth as SillyTavern counts it: the new message is 0, the reply before it 1, and so on.
    // A preset that wraps only the last replies (<ai_last_output>) or keeps only summaries of
    // old ones does so here too. Replies deeper than the window never change again, so the
    // newest of them carries a cache breakpoint: the next turn reads up to there.
    const window = depthWindow(scripts, { placement: PLACEMENT.AI_OUTPUT, target: 'prompt' })
    const turnFiles = activePictures(said).map(picture => picture.file)
    const pictured = sentPictures(turns, turnFiles.length)
    const messages = turns.map((node, index) => {
      if (node.role === 'user') {
        let prompt = node.prompt ?? node.text
        // A searched turn keeps its 联网 note while 联网 is on (the history stays as sent, the cache hits); with it
        // off, the note goes, so no turn reads that it may search (the first turn after switching writes the cache again).
        if (!chat.webSearch && prompt.endsWith(SEARCH_NOTE())) prompt = prompt.slice(0, -SEARCH_NOTE().length)
        // Its 聊天中 @深度 blocks went where they were for that turn only: this turn's own go in at their depth.
        prompt = takeDeep(prompt).text
        const { content, ...pictures } = pictureMessage(chat.id, index < stripBefore ? stripDynamicText(prompt) : prompt, node, pictured.get(node.id) ?? [])
        // A player's line with nothing in it (an imported chat's empty one between a hidden round and the reply after
        // it, a SillyTavern message that was a picture only): a stand-in, as for an empty reply below. Anthropic's and
        // Gemini's own APIs refuse an empty message, and leaving it out would put two replies together and move the
        // depth and cache marks, which count these messages one for one with the turns (the release check on 3e21182).
        return { role: 'user', content: content.trim() ? content : '……', ...pictures }
      }
      const reply = applyScripts(node.text, replyScripts(scripts, chat, node), { placement: PLACEMENT.AI_OUTPUT, target: 'prompt', depth: turns.length - index, macros })
      // 直连对话: what it did with tools before this reply goes ahead of it (at the end, so nothing here counts them).
      return { role: 'assistant', content: reply.trim() || '……', ...(node.steps?.length ? { stepsOf: { steps: node.steps, undone: node.fileUndone === true } } : {}), ...(node.thought ? { thought: node.thought } : {}) }
    })
    // A branch written before its parent was compacted (turns folded behind a rollback, then restored)
    // never had the archive in its first message: it goes there now, or nothing would carry what came before.
    // So does the first turn sent when the one that carried the archive or the opening was hidden.
    const opener = messages.findIndex(message => message.role === 'user')
    if (path[start]?.compaction && opener >= 0 && !messages[opener].content.includes('<前情提要>')) {
      messages[opener].content = `${compactionRecap(path[start], storyPath(path.slice(0, start + 1)), chat.names, scripts, chat)}\n\n${messages[opener].content}`
    } else if (opener >= 0 && turns[0] !== path[start + 1] && path[start + 1]?.prompt?.includes('<开场>')) {
      const opening = applyScripts(path[start].text, scripts, { placement: PLACEMENT.AI_OUTPUT, target: 'prompt', depth: 0, macros })
      messages[opener].content = `${openingBlock(opening, chat.names)}\n\n${messages[opener].content}`
    }
    // 删除 can leave two messages of one side together, or a reply first; some models' templates take only turns in order.
    if (path.slice(start + 1).some(node => node.deleted)) closeGaps(messages)
    // 'latest' preset mode: the post-history prompts ride only on the newest message, as in
    // SillyTavern. Older messages lose them, so the newest one changes next turn: the reply
    // before it is the last thing that stays put.
    const latestOnly = preset?.postMode === 'latest'
    if (latestOnly) {
      for (const message of messages) if (message.role === 'user') message.content = message.content.replace(PRESET_BLOCK, '')
    }
    // Lore sent 紧挨着回复, and the 剧情向导 a turn carried: the same, the message before the newest changing with it.
    let nearLore = false
    for (const message of messages) {
      if (message.role !== 'user') continue
      const near = message.content.replace(NEAR_LORE, '').replace(GUIDE_BLOCK, '').replace(PLOT_BLOCK, '')
      // With what they wore goes what they could use in it (自己加的表情和动作). Only then: where nobody has a wardrobe the
      // list hardly changes, and taking it out would cost the cache of a message left as it is.
      const bare = near.replace(WEAR_BLOCK, '')
      const kept = bare === near ? near : bare.replace(OWN_MOODS_LINE, '')
      if (kept === message.content) continue
      message.content = kept
      nearLore = true
    }
    // This turn's 聊天中 @深度 blocks, out of its message and in at their depth: the messages from the first one changed
    // read differently next turn (the same depth is two messages further on), so the history's cache mark goes before it.
    let newestText = newest
    let newestPictures = []
    let moved = Infinity
    if (newest !== null) {
      const { text: written, deep } = takeDeep(newest)
      const { content: text, pictures = [] } = pictureMessage(chat.id, written, said, turnFiles)
      newestPictures = pictures
      const placed = placeDeep([...messages, { role: 'user', content: text }], deep)
      messages.splice(0, messages.length, ...placed.messages.slice(0, -1))
      newestText = placed.messages.at(-1).content
      moved = placed.moved
    }
    const settled = Math.min(window >= 0 ? turns.length - window - 1 : Infinity, latestOnly || nearLore ? messages.length - 1 : Infinity, moved - 1)
    // Only this one mark in the history (with the newest message's, two at most). Two Claude relays
    // (2026-10-08) billed the history about twice with more marks than that; with this one besides the
    // newest, two Claude relays (2026-10-29, three turns of 15k characters) bill exactly
    // what they do without it, so it stays: without it a depth window rewrites the history's cache every turn.
    if (Number.isFinite(settled) && settled >= 0) messages[settled].cache = true
    const whole = lead ? withLead(chat, messages) : messages
    return { messages: how === 'keep' ? whole : withSteps(whole), newest: newestText, pictures: newestPictures }
  }

  /**
   * The names a task's words (an archive, the 记忆簿) fill their macros from: on the new macro rules with what a turn's
   * read (the card, the player, the last messages: read only), so {{isodate}}, {{lastCharMessage}}, {{description}} in
   * the preset's asks and the player's 附加要求 come out as in a turn; a chat from before, its names alone, as it was.
   */
  async function taskNames(chat, path) {
    if (macroPolicyOf(chat) < MACRO_POLICY) return chat.names
    const card = await store.getCard(chat.cardId).catch(() => null)
    if (!card) return chat.names
    const { persona } = await chatPicks(store, chat, card).catch(() => ({ persona: null }))
    const shown = withoutHidden(path)
    const lastUser = shown.findLast(node => node.role === 'user')?.text ?? ''
    const lastReply = shown.findLast(node => node.role === 'assistant')
    return withMacroContext(chat.names, chat, { card, persona: persona ? playerOf(card, persona, chat.names.user) : null, lastUser, lastChar: lastReply?.display ?? lastReply?.text ?? '' })
  }

  /** Two requests' usage as one: each number added up (either may be null). */
  const addTokens = (a, b) => (!a ? b ?? null : !b ? a : Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(key => [key, typeof a[key] === 'number' || typeof b[key] === 'number' ? (a[key] ?? 0) + (b[key] ?? 0) : b[key] ?? a[key]])))

  /**
   * The archive of `history`, in parts when it does not fit the model's context:
   * the older half is archived first and the newer half then on top of it
   * (halving again as often as needed). A history longer than `maxChars` is cut
   * before it is sent (an imported one has no cache to read from, and a refused
   * request would only be sent again in halves).
   * @param carry - an archive of what came before `history`, or ''
   * @param options.system - the system prompt to send (the chat's own unless it is itself too much)
   * @param options.onPart - called as each request goes out, for the page's progress
   */
  async function summarizeInParts(target, chat, history, signal, carry = '', depth = 0, options = {}) {
    const { maxChars = Infinity, system = chat.systemPrompt, onPart = () => {}, extra = '', note = '', ask = null, names = chat.names, place = null } = options
    const instruction = { role: 'user', content: archiveRequest(chat, { names, extra, note, ask, pictures: history.some(message => message.pictures?.length) }) }
    const lead = carry
      ? [
          { role: 'user', content: `<前情提要>\n下面是这段故事更早部分的剧情存档，之后是接着发生的原文。写存档时把这份前情一并写进去。\n<剧情存档>\n${carry}\n</剧情存档>\n</前情提要>` },
          { role: 'assistant', content: '（已读前情。）' },
        ]
      : []
    const size = history.reduce((sum, message) => sum + String(message.content ?? '').length, 0)
    const tooLong = size > maxChars && history.length >= 4 && depth < 8
    if (!tooLong) {
      try {
        onPart()
        const whole = !carry && !depth && system === chat.systemPrompt
        const story = isStoryOnly(target) ? { story: { chat: chat.id, from: whole ? place : null, at: lead.length + history.length, words: await store.getBlockWords(), throwaway: true } } : {}
        return await generateApi(target, { system, messages: [...lead, ...history, instruction], ...story }, signal, () => {})
      } catch (error) {
        if (!error.contextFull || history.length < 4 || depth >= 8) throw error
      }
    }
    // Cut at a user message near the middle: each part reads as a conversation of its own.
    let cut = Math.floor(history.length / 2)
    while (cut < history.length && history[cut].role !== 'user') cut++
    if (cut >= history.length) cut = history.length - 2
    const plain = history.map(({ role, content, pictures }) => ({ role, content, ...(pictures ? { pictures } : {}) }))
    const older = await summarizeInParts(target, chat, plain.slice(0, cut), signal, carry, depth + 1, options)
    const archive = extractSummary(older.reply)
    // Not an archive (a preset's asks may be why): said as such, for compactChat to try once more without them.
    if (archive.length < archiveMinimum(chat) || !looksLikeArchive(older.reply)) throw Object.assign(httpError(502, msg`前半段的剧情存档没有写完整，这次没有压缩，可以再试一次`), { archiveInvalid: true, tokens: older.tokens })
    const newer = await summarizeInParts(target, chat, plain.slice(cut), signal, archive, depth + 1, options)
    const tokens = addTokens(older.tokens, newer.tokens)
    // Every part's reply, oldest first: each may carry the 记忆条目 of its part.
    return { ...newer, tokens, replies: [...(older.replies ?? [older.reply]), ...(newer.replies ?? [newer.reply])] }
  }

  /** What a turn with pictures says when its model takes none; the page can offer to change the model. */
  const blindModel = target => Object.assign(httpError(400, msg`${target.provider.name} · ${target.modelId} 看不了图片：换一个能看图的模型，或者去掉图片再发`), { picturesRefused: true })

  /** Throws unless the model of `chat` may take pictures. */
  async function pictureTarget(chat) {
    const settings = await store.getSettings()
    const target = await targetFor(modelFor(chat, settings), settings)
    if (!target.api) throw Object.assign(httpError(400, msg`订阅模型暂时看不了图片：换成供应商的模型，或者去掉图片再发`), { picturesRefused: true })
    if (seesPictures(target.provider, target.modelId, await store.getModelTraits()) === false) throw blindModel(target)
  }

  /**
   * One API completion with the 思考 / 努力程度 settings; provider failures become readable 502s.
   * Every request to a provider passes here, so the 屏蔽词 are applied here, last.
   */
  async function generateApi(target, request, signal, onText) {
    const [{ thinking, effort, showReasoning }, words] = await Promise.all([store.getSettings(), store.getBlockWords()])
    // A story turn carries its chat's own 思考 (顶栏), over the provider's and the settings', and its preset's 努力程度
    // (`presetEffort`, a SillyTavern preset's reasoning_effort) over the settings' but under the chat's own.
    // `whole`: a made answer (a plot) is asked on till it is whole when it runs into the output limit.
    // A plugin's beforeRequest (transport-turn.mjs): `hookOptions` { stream?, thinkingOff?, effort? } for this request
    // (the provider's own tests of what it takes still apply), `replace` its rules for the reply (stream-replace.mjs).
    const { chatThinking, memoryThinking, presetEffort, whole, singleAttempt = false, noRetry = false, hookOptions = {}, replace = null, ownPictures = false, ...asked } = request
    const ownThinking = hookOptions.thinkingOff === true ? 'off' : hookOptions.effort ?? chatThinking
    const reasoned = memoryThinking
      ? memoryReasoning(target.provider, target.modelId, { thinking, effort }, ownThinking, memoryThinking)
      : chatReasoning(target.provider, { thinking, effort: PRESET_EFFORTS.includes(presetEffort) ? presetEffort : effort }, ownThinking)
    const provider = typeof hookOptions.stream === 'boolean' ? { ...reasoned.provider, stream: hookOptions.stream } : reasoned.provider
    const asks = reasoned.reasoning
    // 聊天发图: the pictures read, last of all. A model that takes none gets a line in their place, but never for those
    // of the turn being sent (`ownPictures`): the player asked about them, so the turn stops and says so.
    const pictured = asked.messages?.some(message => message.pictures?.length)
    const sees = pictured && seesPictures(target.provider, target.modelId, await store.getModelTraits()) !== false
    if (pictured && ownPictures && !sees) throw blindModel(target)
    let loaded = await loadPictures(store, asked.messages, { sees })
    // 显示思考过程: a story turn's native thinking (request.onReasoning) goes to the page as it comes.
    const onReasoning = showReasoning ? request.onReasoning : undefined
    let result
    // Text came: whatever went wrong came after the address and the key had worked.
    let begun = false
    // The reply through the plugins' rules as it comes, and whole at the end by the same rules: what was shown is what is kept.
    // Three of a reply: `raw` the model's own words, what the app's tool calls and lookups are read from (a plugin's
    // rules make none); `reply` those through the rules, shown and kept; and what afterResponse makes of it, kept.
    let replacer = replace ? createReplacer(replace) : null
    // What came, as it came: the page is told it again if the rules make too much of it (replaceCap), and they are dropped.
    let came = ''
    let tooMuch = false
    const dropRules = () => {
      tooMuch = true
      replacer = null
      transport?.note('', msg`插件的流式替换让回复变得太长（超过原文 4 倍或 100 万字），这一次没有替换`)
    }
    const onDelta = onText && (delta => {
      begun = true
      if (replace) came += delta
      if (!replacer) return onText(delta)
      const out = replacer.push(delta)
      if (!replacer.over) return out && onText(out)
      dropRules()
      asked.onRestart?.()
      onText(came)
    })
    const onRestart = replace ? () => {
      came = ''
      if (!tooMuch) replacer = createReplacer(replace)
      asked.onRestart?.()
    } : asked.onRestart
    try {
      const send = messages => (whole ? completeWhole : complete)(provider, target.modelId, { ...blockRequest({ ...asked, messages }, words), ...(noRetry ? { softCap:false } : {}), onRestart, reasoning: asks, signal, onDelta, onReasoning }, { proxy: isolation.proxy, singleAttempt: singleAttempt || noRetry })
      result = await send(loaded.messages).catch(async error => {
        if (noRetry || !loaded.sent || begun || signal.aborted || !picturesRefused(error)) throw error
        await store.learnModelTraits({ [`${target.provider.id}/${target.modelId}`]: { refused: new Date().toISOString() } }).catch(() => {})
        if (ownPictures) throw Object.assign(blindModel(target), { detail: withoutData(error.body || error.message) })
        loaded = await loadPictures(store, asked.messages, { sees: false })
        return send(loaded.messages)
      })
      // A story turn with no text, and the reply after the closing tag in its thinking (a relay that puts everything
      // there): that is the text.
      const split = request.onReasoning && !result.text.trim() && !result.calls?.length && !moderationOf(result.stopReason) ? splitThinking(result.reasoning) : null
      if (split) {
        result = { ...result, text: split.body, reasoning: split.thinking, fromThought: true }
        onDelta?.(split.body)
      }
      if (replace) {
        const tail = replacer?.flush() ?? ''
        if (tail && onText) onText(tail)
        const replaced = tooMuch ? null : replaceAll(result.text, replace)
        // Too much only now, as a whole (a reply that did not come as a stream).
        const late = !tooMuch && replaced === null
        if (late) dropRules()
        // The page told again: the rules dropped now, or the provider kept other than it sent as it came (Anthropic's 联网
        // drops a few words said before a search, common.mjs afterSearch). What was shown is what is kept still.
        if (onText && (late || came !== result.text)) {
          asked.onRestart?.()
          onText(replaced ?? result.text)
        }
        if (replaced !== null && replaced !== result.text) result = { ...result, raw: result.text, text: replaced }
      }
    } catch (error) {
      // What the rules held back of a reply that broke off is shown too: what a rescue writes on from is what was shown.
      const held = replacer?.flush() ?? ''
      if (held && onText) onText(held)
      if (signal.aborted || error.status || error.toolsRefused) throw error
      // Too long for the model (413 is a request too big for the provider at all): marked for the page
      // (压缩后重试) and for compaction (in parts); the limit the provider names is kept for 自动压缩.
      const contextFull = error.providerStatus === 413 || CONTEXT_FULL.test(String(error.message ?? ''))
      const limit = contextFull ? limitFromError(error.message) : 0
      if (limit) await store.learnModelContext({ [`${target.provider.id}/${target.modelId}`]: limit }).catch(() => {})
      const text = String(error.message ?? '')
      if (loaded.sent && error.body) error.body = withoutData(error.body)
      // The model's content check first (moderationOf, the same test as for a reply): never a network error or a rescue's.
      const word = moderationIn(text)
      const blocked = word ? filteredReply(target.provider.name, word) : null
      // detail: the provider's answer whole, for the error log (the message quotes only its start).
      // The provider's own status kept beside ours: a 400 is what a refused 预填 or system message comes back as.
      throw Object.assign(httpError(502, blocked ?? providerError(target.provider, error, { begun })), { detail: error.body || text, ...(error.providerStatus ? { providerStatus: error.providerStatus } : {}) }, contextFull ? { contextFull: true } : {}, error.gaveUp ? { gaveUp: true } : {}, blocked ? { filtered: true } : {})
    }
    const u = result.usage ?? {}
    // prompt / thinking: what the context held (the last call's input) and the thinking in output (context.mjs contextUsed).
    const tokens = { input: u.input ?? 0, cacheRead: u.cacheRead ?? 0, cacheWrite: u.cacheWrite ?? 0, cacheWrite1h: 0, cacheWrite5m: u.cacheWrite ?? 0, output: u.output ?? 0, ...(u.prompt != null ? { prompt: u.prompt } : {}), ...(u.thinking ? { thinking: u.thinking } : {}), costUsd: null }
    if (!result.text.trim() && !result.calls?.length) {
      const reason = String(result.stopReason ?? '')
      const filtered = filteredReply(target.provider.name, reason)
      // An empty reply: one a plugin may rescue (onInterrupted 'empty'), not the model's content check, not the output limit.
      const kind = filtered ? { filtered: true } : result.truncated ? { capped: true, ...(memoryThinking && (result.reasoned || result.reasoning || u.thinking) ? { thoughtOnly: true } : {}) } : { empty: true, stopReason: result.stopReason ?? null }
      const said = filtered ?? unreadReply(target.provider, result) ?? (result.truncated ? target.provider.local ? msg`${target.provider.name} 的模型光是思考就用完了输出上限，还没写到正文。把思考调低或关掉，再试一次` : msg`${target.provider.name} 的模型光是思考就用完了输出上限${result.cap ? msg`（${result.cap} token）` : ''}，还没写到正文。在「模型供应商」这个供应商的「高级」里把「最大输出 token」填大（比如 64000），或者把思考调低、关掉` : null) ?? msg`${target.provider.name} 没有返回正文${reason ? msg`（${reason}）` : ''}`
      // A story turn's thinking with no text after it: the turn may be kept with it (runTurn), for its text to be put in.
      const thinking = request.onReasoning && !filtered ? String(result.reasoning ?? '').trim() : ''
      const thought = thinking ? { reasoning: thinking, model: target.model, end: { stop: result.stopReason ?? null, ended: result.ended !== false }, kind: result.truncated ? 'cap' : 'end', api: { provider: target.provider.id, model: result.model ?? target.modelId, ...(result.truncated && result.cap ? { cap: result.cap } : {}), ...(loaded.left ? { picturesLeft: loaded.left } : {}) } } : null
      // `tokens`: what it cost all the same (the turn counts them, a rescue or not).
      throw Object.assign(httpError(502, said), { detail: JSON.stringify({ stopReason: result.stopReason ?? null, model: result.model ?? target.modelId, usage: result.usage ?? null }) }, kind, result.usage ? { tokens } : {}, thought ? { thought } : {})
    }
    // Cut off: at the output limit, or (联网 on Anthropic) still paused mid-search after being carried on a few times.
    const cut = result.truncated ? true : result.stopReason === 'pause_turn' ? 'paused' : null
    // picturesLeft: how many pictures of the history did not go, the model taking none or the file not here.
    // searchDropped: Gemini's functions took the place of its Google Search this time (providers.mjs), kept for the 详情.
    const api = { provider: target.provider.id, model: result.model ?? target.modelId, ...(cut ? { truncated: cut } : {}), ...(cut === true && result.cap ? { cap: result.cap } : {}), ...(result.searchDropped ? { searchDropped: true } : {}), ...(loaded.left ? { picturesLeft: loaded.left } : {}), ...(result.fromThought ? { fromThought: true } : {}), ...(result.session && result.raw === undefined && !result.fromThought ? { session: result.session } : {}) }
    // Kept with a story turn's reply whether it is shown or not: 显示思考过程 is for the page (and for asking for more of it).
    const reasoning = request.onReasoning ? String(result.reasoning ?? '').trim() : ''
    return { reply: result.text, ...(result.raw !== undefined ? { raw: result.raw } : {}), model: target.model, tokens, sdk: null, api, end: { stop: result.stopReason ?? null, ended: result.ended !== false }, search: result.search ?? null, ...(reasoning ? { reasoning } : {}), ...(result.calls ? { calls: result.calls } : {}), ...(result.thought ? { thought: result.thought } : {}), ...(request.tools && Array.isArray(result.content) ? { blocks: result.content } : {}) }
  }

  /**
   * A story turn's output limit, unless the provider sets its own. The preset's max response length is not it: that is
   * only said to the model (softLength), and a reply that goes past it is not cut. With one set, the API is asked for
   * room enough all the same, as a service's own default may be small; dropped again if the model refuses that much.
   * With none set too, where that default may be small (providers.mjs wantsCap).
   */
  async function replyCap(chat, provider) {
    if (provider.maxTokens) return {}
    const preset = await presetFor(store, chat.presetId)
    return wantsCap(provider) || Number(preset?.params?.maxTokens) > 0 ? { maxTokens: MAX_REPLY_TOKENS, softCap: true } : {}
  }

  /**
   * The output limit of a plugin's or a frame's call that named none: the player's own on the provider when that is more
   * (最大输出 token is what the app says to raise when a model thinks it all away; when it is less it holds as always).
   */
  const pluginCap = provider => ({ maxTokens: Math.max(PLUGIN_REPLY_TOKENS, Number(provider.maxTokens) || 0), softCap: true })

  /**
   * Where the cap a reply ran into came from, for the page to say what to change: 'provider' (最大输出 token), 'model'
   * (less than was asked for: what the model takes; or a provider of the app's own, which has no 高级), or 'default'
   * (nothing set; a preset's length is no cap).
   */
  const capFrom = (cap, provider, api) => {
    if (provider.local) return 'model'
    const asked = provider.maxTokens || cap.maxTokens || 0
    if (asked && api.cap && api.cap < asked) return 'model'
    return provider.maxTokens ? 'provider' : 'default'
  }

  /**
   * Run one turn. `emit` receives { type: 'delta', text } while streaming.
   * @param parentId - the assistant node to continue from.
   * @param userNodeId - reuse an existing user node (regenerate) instead of creating one.
   * @param continueId - 继续生成: the reply to write on from where it stopped, from its turn's prompt as regenerate sends it;
   *   the reply and what comes are saved as a new version of it, the one cut short kept among its versions.
   * @param marks - ask for the 视觉小说格式 (a regenerated turn keeps what it asked).
   * @param options.keepCut - a provider's reply stopped partway (by the player, or by a failure) is saved as far as it
   *   went, marked (api.truncated 'stopped' or 'broken'), and the result's `cut` says why. Without it such a turn fails whole.
   */
  /**
   * @param files - 直连对话: what came with the message, as read for the page (forge/references.mjs).
   * @param pictures - 聊天发图: the pictures with it, [{ data } | { file }] (chat-pictures.mjs).
   * @param resends - 编辑重发: the message this one is a new version of; `without`, what of its acts the player took off.
   */
  async function runTurn(chatId, { parentId, preparation = null, input, userNodeId, continueId = null, resends = null, without = [], marks = false, game = null, sim: simPayload = null, files: attached = [], pictures: attachedPictures = [], by = null }, emit, { keepCut = false, onRead = null, askPage = null, compactor = null } = {}) {
    if (running.has(chatId)) throw httpError(409, msg`这个对话正在生成`)
    const abortController = new AbortController()
    running.set(chatId, abortController)
    // A failed turn on a subscription session resumed in place: the backend forgets its tip.
    let resumedInPlace = null
    // The plugins' sandboxes this turn runs in (transport.mjs), opened by the first that needs them.
    let transportTurn = null
    // What it has so far, on disk while it is written (turn-keep.mjs).
    let keeping = null
    try {
      let chat = await store.getChat(chatId)
      // Reserved first. HTTP may reject a read-only chat before opening the stream.
      onRead?.(chat)
      // Compare on the server as well: another tab may have changed the branch while
      // the isolated script was waiting. Never put this material into prepared/turnKeep.
      let reference = ''
      if (preparation && !userNodeId && !continueId) {
        const { tip, contexts } = preparation
        const active = activePath(chat)
        if (!tip || tip !== active.findLast(node => node.role === 'assistant')?.id || !active.some(node => node.id === parentId)) {
          throw httpError(409, msg`分支已变化，请核对后再发送`)
        }
        if (!Array.isArray(contexts) || !contexts.every(value => typeof value === 'string') ||
            contexts.reduce((n,text) => n + text.length, 0) > 32000 || contexts.length > 32000) {
          throw httpError(400, msg`本轮参考资料格式不正确或超出上限`)
        }
        if (contexts.length) reference = '\n\n<reference-data>\n' + JSON.stringify(contexts).replaceAll('<', '\\u003c') + '\n</reference-data>'
      }
      const files = chat.cardId === DIRECT_CARD ? cleanReferences(attached) : []
      let continued = continueId ? chat.nodes[continueId] : null
      if (continueId) {
        if (!continued || continued.role !== 'assistant' || continued.deleted) throw httpError(404, msg`要继续生成的回复不存在`)
        if (chat.nodes[continued.parent]?.role !== 'user') throw httpError(400, msg`开场白不能继续生成，发一句话接着玩就行`)
        userNodeId = continued.parent
        // Only its thinking came: there is nothing to go on from, so it is written anew (and no empty reply is sent).
        if (!continued.text.trim()) continued = null
      }
      const userNode = userNodeId ? chat.nodes[userNodeId] : null
      if (userNodeId && (!userNode || userNode.role !== 'user')) throw httpError(404, msg`要重新生成的回合不存在`)
      if (userNode?.deleted) throw httpError(400, msg`这条消息已经删除，不能从它重新生成`)
      let parent = chat.nodes[userNode ? userNode.parent : parentId]
      if (!parent || parent.role !== 'assistant') throw httpError(400, msg`只能在一条叙述之后继续`)
      // 聊天发图. A model that cannot look at this turn's pictures is told of now, before a compaction is paid for; the
      // files are written now too, so a full disk is not found out after the reply.
      const pictures = userNode ? activePictures(userNode) : attachedPictures
      const ownPictures = Array.isArray(pictures) && pictures.length > 0
      if (ownPictures) await pictureTarget(chat)
      if (userNode && !(await picturesHere(store, chatId, pictures.map(picture => picture.file)))) throw httpError(409, msg`这条消息的图片不在这台设备上，没法重新生成`)
      const taken = userNode ? [] : await takePictures(store, chat, attachedPictures)
      const play = await gameplay.plan({ chat, parent, userNode, input, game, simPayload, pictures: taken.length > 0 })
      const { text } = play
      // 自动压缩: a new turn on a story past the threshold starts from its archive.
      if (!userNode) {
        const compacted = await compactBeforeTurn(chat, parent, abortController, emit, compactor)
        if (compacted) {
          chat = compacted
          parent = chat.nodes[parent.id]
        }
      }

      // 编辑重发: what the card's scripts put in as part of the message goes with its new version too.
      if (!userNode && resends && chat.nodes[resends]?.parent === parent.id) bringBack(chat, chat.nodes[resends], without)
      // The card's scripts at a new turn's start (MESSAGE_SENT and after): what they inject goes into this turn, and the
      // variables they set are what it starts from, kept with the turn as its template writes are (a regenerate replays them).
      // What else they change on the chat (its variables, injections, books, prompt) is kept with the reply, on the chat as
      // it is read then: a turn that fails keeps none of it, and what came meanwhile (a card frame's writes) stays.
      let startWrites = []
      let startNotes = []
      let startSide = null
      if (!userNode && chat.cardId !== DIRECT_CARD) {
        const { nodes: _nodes, ...sides } = chat
        const before = structuredClone(sides)
        const started = await cardScripts.turnStarting(await store.getCard(chat.cardId).catch(() => null), chat, [...pathTo(chat, parent.id).filter(node => !node.deleted), { role: 'user', text, state: parent.state ?? {} }])
        if (started.state) startWrites = stateWrites(parent.state ?? {}, started.state)
        startNotes = started.notes
        startSide = sideChanges(before, chat)
      }
      const onceSent = onceOf(chat, parent.id)
      const hooksOfTurn = () => (transportTurn ??= transport.forTurn({ chatId, round: pathTo(chat, parent.id).filter(node => node.role === 'user' && !node.deleted).length + 1 }).catch(() => null))
      // 插件挑记忆 (plans/91): asked once a turn; the prompt put together again (reprepare) has the same.
      let chosen = null
      const pickMemories = given => (chosen ??= transport.recalls().catch(() => false).then(async any => (any ? pickRecall(await hooksOfTurn(), { chatId, ...given }) : null)))
      const picking = transport ? { pickMemories } : {}
      // Regenerating reuses the recorded prompt verbatim, so the fork's prefix
      // (and its worldbook injections) matches the original attempt exactly. With the
      // prefix built again since, what that took out of it goes in (standingFor).
      const preparing = span('prompt')
      // Should that fail, it goes as it was kept: a regenerate never stops for it.
      const madeGood = userNode ? await standingFor(chat, parent, userNode).catch(error => {
        console.warn(`[CicaTavern] regenerate after a rebuild: ${error.message}`)
        return null
      }) : null
      let prepared = userNode
        ? { settings: await store.getSettings(), prompt: madeGood?.prompt ?? userNode.prompt, ...(madeGood ? { madeGood: { ...madeGood, was: userNode.prompt } } : {}), injected: userNode.injected, injectedTitles: userNode.injectedTitles, templateWrites: userNode.templateWrites ?? [], ...(userNode.presetTail ? { presetTail: userNode.presetTail } : {}), ...(userNode.prefill ? { prefill: userNode.prefill } : {}) }
        : await preparePrompt(chat, parent, text, { marks, play, files, startWrites, ...picking })
      preparing()
      const target = await targetFor(modelFor(chat, prepared.settings), prepared.settings)
      if (continued && !target.api) throw httpError(400, msg`订阅模型不能继续生成：换一个供应商的模型再试`)
      // One that keeps the conversation itself (story-session.mjs): it is told the turn as it was written, once.
      const ownStory = isStoryOnly(target)
      if (reference && (!target.api || ownStory || preparation.model !== modelFor(chat, prepared.settings))) {
        throw httpError(409, msg`正文模型已变化，请核对后再发送`)
      }
      // 联网: the provider's own search, when this chat has it on and the model has one. A new turn's
      // message says when to search (kept with the turn, so a regenerate sends the same).
      const webSearch = Boolean(chat.webSearch && target.api && webSearchKind(target.provider, target.modelId))
      // Its words are for a story; 直连对话 has the search tool and needs no more said.
      const withSearchNote = p => (webSearch && !userNode && chat.cardId !== DIRECT_CARD ? { ...p, prompt: `${p.prompt}${SEARCH_NOTE()}` } : p)
      prepared = withSearchNote(prepared)
      const newSession = Boolean(parent.compaction)
      // The turn's prompt again with the full variable list, the piled-up copies gone.
      const reprepare = async () => {
        const full = await preparePrompt(chat, parent, text, { forceFull: true, marks, play, files, ...picking })
        full.dynamicState = { ...full.dynamicState, compacted: true }
        return full
      }
      let compacted = null
      let trimmed = null
      let fork = false
      let run = null // the subscription backend's query options
      if (target.api) {
        // The history is rebuilt every turn (and applies the card's regex as it goes), so the strip always applies.
        if (!userNode && prepared.shouldCompact) {
          const removedChars = accumulatedDynamic(pathTo(chat, parent.id))
          // Built again: the 联网 note with it, as the search tool still goes.
          prepared = withSearchNote(await reprepare())
          compacted = { changed: true, removedChars }
        }
      } else {
        const before = await subscription.beforeTurn({ chat, parent, prepared, userNode, newSession, abortController, model: target.model, reprepare })
        ;({ prepared, compacted, trimmed, fork, resumedInPlace } = before)
        run = before.options
      }
      // The preset's own thinking tags: the page folds the reply being written by them, as it will the reply kept.
      const startTags = cleanReasoningTags((await presetFor(store, chat.presetId).catch(() => null))?.reasoningTags)
      if (startTags.length) runningTags.set(chatId, startTags)
      emitTurn(emit, {
        type: 'start',
        fork,
        ...(startTags.length ? { reasoningTags: startTags } : {}),
        newSession,
        api: target.api ? target.provider.name : null,
        // Who writes it, as the page names it while it waits; `watch`: the page hears of every long silence (quietWatch).
        ...(target.api ? { by: `${target.provider.name} · ${target.modelId}`, watch: streams(target.provider) } : {}),
        injected: prepared.injectedTitles,
        // 世界书本轮触发了哪些 (plans/56 第四节): this turn's prompt as final (a regenerate sends the one kept: none).
        ...(prepared.worldInfo && !userNode ? { worldInfo: prepared.worldInfo } : {}),
        templateErrors: prepared.templateErrors ?? [],
        trimmed,
        compacted,
        // What the rules settled for this turn: the page shows it while the reply is written.
        ...gameplay.live(play),
      })
      // The same to the server's sandbox (scripts that may read the books: card-scripts.mjs scriptHears). Its listeners
      // change nothing of this turn: it is under way.
      if (prepared.worldInfo && !userNode && chat.cardId !== DIRECT_CARD) {
        const sentInfo = prepared.worldInfo
        store.getCard(chat.cardId).catch(() => null)
          .then(card => cardScripts.emit(card, chat, 'world_info_activated', [structuredClone(sentInfo)], pathTo(chat, parent.id).filter(node => !node.deleted)))
          .catch(() => {})
      }

      const started = Date.now()
      const waiting = span('model.first')
      const writing = span('model')
      let firstToken = 0
      // What has been shown of the reply and of its thinking, for a reply that stops partway.
      let shown = ''
      let thought = ''
      const onText = delta => {
        if (!firstToken) {
          firstToken = Date.now() - started
          waiting()
        }
        shown += delta
        keeping?.push(delta)
        emitTurn(emit, { type: 'delta', text: delta })
      }
      // The relay lost the system prompt, seen only at the end: the page drops what it showed, and the answer comes again.
      const onRestart = () => {
        shown = ''
        thought = ''
        lookedTo = 0
        reached = null
        keeping?.restart()
        emitTurn(emit, { type: 'restart' })
      }
      // The model's own thinking as it comes (显示思考过程 on): shown above the reply, never sent back to the model.
      const onReasoning = delta => {
        thought += delta
        emitTurn(emit, { type: 'reasoning', text: delta })
      }
      // A busy provider (Vertex AI's 429) asked again after a wait: the page says so meanwhile.
      const onRetry = info => {
        quiet.waits(info.wait)
        emitTurn(emit, { type: 'retrying', provider: target.provider?.name, ...info })
      }
      // While upstream is waited for (a streaming provider): how long it has sent nothing.
      const quiet = quietWatch(emit)
      const streamed = Boolean(target.api) && streams(target.provider)
      // 游戏规则: the stops that end this turn's reply (looked at again as it is kept). Past one, the rest is not waited for.
      const stopsAhead = target.api ? await gameplay.stopsAhead(chat, userNode, play) : []
      let lookedTo = 0
      let reached = null
      const enough = () => {
        // Looked at only when a mark has been closed since.
        const end = shown.lastIndexOf('】') + 1
        if (end <= lookedTo) return false
        lookedTo = end
        reached = gameplay.liveGate(continued ? joinContinued(continued.text, shown) : shown, stopsAhead)
        return Boolean(reached)
      }
      let outcome
      let cut = null
      // 直连对话: what the model did with tools this turn, kept with the reply however the turn ends.
      const toolSteps = []
      let toolset = null
      // The tokens of the calls before the answer.
      let usage = null
      if (target.api) {
        const building = span('prompt.history')
        // 聊天中 @深度: this turn's blocks at their depth (historyFor), the message itself as it goes now (`sending`).
        const { messages: history, newest: turnText, pictures: turnPictures } = await historyFor(chat, parent, { stripAll: Boolean(compacted || userNode?.dynamic?.compacted), newest: ownStory ? null : prepared.prompt, said: { text, pictures: userNode ? picturesOn(userNode) : taken }, steps: 'keep' })
        // On `ownStory` the 同酒馆 entries and the @深度 blocks stay in the message, as on the subscription: the history they
        // would go around is not sent again.
        const sending = ownStory ? { ...prepared, presetTail: null, pictures: [] } : { ...prepared, prompt: turnText + reference, pictures: turnPictures }
        const place = ownStory && !compacted && !userNode?.dynamic?.compacted ? sessionAt(chat, pathTo(chat, parent.id)) : null
        building()
        const cap = await replyCap(chat, target.provider)
        // The preset's own 努力程度 (generateApi), for this turn's story requests.
        const turnPreset = await presetFor(store, chat.presetId)
        const presetEffort = turnPreset?.effort
        const presetReasoningTags = cleanReasoningTags(turnPreset?.reasoningTags)
        // 插件请求钩子: the sandboxes this turn's hooks run in, held from its first request till its reply has been
        // through afterResponse (transport.mjs): let go of however the turn ends (the finally below).
        try {
          // 同酒馆 on a provider that takes them: the turn's message as the history will keep it, its after-history
          // entries after it as messages of their own (tailMessages); the cache mark stays on the turn's message.
          // 继续生成: the reply so far, then the ask to write on (a user message: not every model takes a reply to finish).
          // Marked `tail`: the cache mark stays on the turn's message, which the next turn sends as it is.
          const more = continued ? [{ role: 'assistant', content: continued.text, tail: true }, { role: 'user', content: CONTINUE_NUDGE, tail: true }] : []
          // 应用帮助 (直连对话): what the assistant knows of the app after the chat's own system prompt, and it may look
          // things up before it answers (help.mjs). Its lookups and what they found go after the turn's message for this
          // turn only (`tail`); the newest result gets a cache mark, so each lookup reads the one before from the cache.
          const helping = helpOn(chat) && !continued && !ownStory
          // 游戏规则: a reply that has come to its mark stops there; what comes after it is not wanted.
          const stopsAtMark = text => gameplay.stopsAtMark(chat, userNode, play, text)
          // Files (tools/index.mjs), in a 直连对话 the player gave folders.
          toolset = chat.cardId === DIRECT_CARD && !continued && !ownStory ? await tools?.forTurn(chatId) ?? null : null
          // The API's own tool calling where it has it; else, or once a model refuses it, calls as text.
          const pair = `${target.provider.id}/${target.modelId}`
          let native = Boolean(toolset) && nativeTools(target.provider, target.modelId)
          const helpText = helping ? helpSystem(await appHelp(), app) : ''
          const system = () => [chat.systemPrompt, helpText, toolset?.system(native) ?? ''].filter(Boolean).join('\n\n')
          // 插件请求钩子 (plans/53; transport-turn.mjs): this turn's, or null. Every request of the story turn passes them
          // (viaHooks); what they change goes out this once and is not kept with the turn, so a regenerate runs them again.
          const settingsNow = await store.getSettings()
          // The request's parent, not the currently selected tip: on regeneration the old answer may still
          // be selected, and must not be recalled. Only build the chain if a system-capable hook asks.
          let lineage
          const hookBase = {
            chatId,
            providerApi: target.provider.api,
            modelId: target.modelId,
            stream: streamed,
            // The app's own tool loops this turn (直连对话's tools, 联网, 应用帮助): a plugin's tools stay out of them.
            hasExternalTools: Boolean(toolset) || webSearch || helping,
            nativeTools: nativeTools(target.provider, target.modelId),
            thinkingOff: chat.thinking === 'off' || target.provider.thinking === 'off',
            effort: PRESET_EFFORTS.includes(chat.thinking) ? chat.thinking : PRESET_EFFORTS.includes(presetEffort) ? presetEffort : settingsNow.effort ?? null,
          }
          const hooked = transport ? turnHooks(await hooksOfTurn(), {
            ...hookBase,
            memoryLineage: () => lineage ??= {
              ...lineageOf(pathTo(chat, parent.id), settingsNow),
              carried: Boolean((userNode ?? prepared).recalledTitles?.length),
            },
          }, { onNote: (plugin, text) => transport.note(plugin, text) }) : null
          // Tools a plugin gave this turn (no app tools beside them), and whether the model refused them.
          let pluginTools = false
          let noPluginTools = false
          let userIndex = -1
          // The scripts on the page that listen for SillyTavern's events around the request (page-request.mjs), after the
          // plugins: what they made of it, noted with the turn.
          const pageDid = { by: [], system: false, history: false }
          // 停止 pressed while they are waited for: no more waiting.
          const stopped = askPage ? new Promise(resolve => abortController.signal.addEventListener('abort', () => resolve(null), { once: true })) : null
          const viaPage = async (request, { isContinue = false } = {}) => {
            if (!askPage || chat.cardId === DIRECT_CARD) return request
            const { tools, toolChoice, toolsFromPlugin, hookOptions, replace, ...plain } = request
            const done = await throughPage(request, {
              ask: (...asked) => Promise.race([askPage(...asked), stopped]),
              base: { ...hookBase, stream: hookOptions?.stream ?? streamed },
              how: { userIndex },
              type: isContinue ? 'continue' : userNode ? 'regenerate' : 'normal',
              canUseTools: hookBase.nativeTools && !hookBase.hasExternalTools && !tools?.length && !noPluginTools,
              onNote: (name, text) => transport?.note(name, text),
            })
            if (!done) return request
            pageDid.by = [...new Set([...pageDid.by, ...done.record.by])]
            pageDid.system ||= done.record.system
            pageDid.history ||= done.record.history
            if (done.pluginTools) pluginTools = true
            const options = { ...hookOptions, ...done.options }
            return {
              ...plain, ...done.request,
              ...(done.pluginTools ? { toolsFromPlugin: true } : tools ? { tools, ...(toolChoice ? { toolChoice } : {}), ...(toolsFromPlugin ? { toolsFromPlugin } : {}) } : {}),
              ...(replace ? { replace } : {}), ...(Object.keys(options).length ? { hookOptions: options } : {}),
            }
          }
          const viaHooks = async (asked, how) => {
            const own = userIndex
            const sent = await viaPage(viaPlugins(asked, how), how)
            if (!ownStory) return sent
            // `at`: where this turn's messages begin. A hook that changed those before them: all of it is told anew, this once
            // (what it was told is not the chat, so nothing goes on from there). `words`: the 屏蔽词, which the session holds as sent.
            const same = asked.messages.slice(0, own).every((message, i) => sent.messages[i]?.role === message.role && sent.messages[i].content === message.content)
            return { ...sent, story: { chat: chatId, from: same ? place : null, at: same ? own : Math.max(0, sent.messages.length - (asked.messages.length - own)), words: await store.getBlockWords(), ...(same ? {} : { throwaway: true }) } }
          }
          const viaPlugins = (asked, how) => {
            // This turn's own pictures are among those that go (a plugin may take them out): see generateApi.
            const withOwn = request => (turnPictures.some(picture => request.messages.some(message => message.pictures?.includes(picture))) ? { ...request, ownPictures: true } : request)
            if (!hooked) return withOwn(asked)
            const { request: sent, replace, options, pluginTools: own } = hooked.before(asked, { ...how, userIndex })
            if (own && !noPluginTools) pluginTools = true
            const { tools: given, toolChoice, ...rest } = sent
            const keep = own && !noPluginTools ? { tools: given, toolsFromPlugin: true, ...(toolChoice ? { toolChoice } : {}) } : given && !own ? { tools: given } : {}
            return { ...withOwn(rest), ...keep, ...(replace ? { replace } : {}), ...(Object.keys(options).length ? { hookOptions: options } : {}) }
          }
          // What a reply asks for before it can be an answer: { calls } of tools, { lookup } the help; null for an answer.
          // Read from the model's own words (`raw`), never from what a plugin's rules made of them: a plugin does not get
          // to call the app's tools by writing a call into the reply.
          const requestOf = result => {
            // A plugin's tools' calls are not the app's to run (afterResponse has them).
            if (result.calls?.length && toolset) return { calls: result.calls.map(item => ({ ...nativeCall(item, toolset.names), native: item })) }
            const own = result.raw ?? result.reply
            const call = toolset ? toolCall(own, toolset.names) : null
            if (call) return { calls: [call] }
            const lookup = helping ? lookupOf(own) : null
            return lookup ? { lookup } : null
          }
          const steps = []
          const lookups = []
          // 预填 (prepared.prefill): the reply's own start, where the model takes one; else as text after the turn's message,
          // as it went before. Not with 继续生成 (the reply so far is its start) or 应用帮助.
          const prefill = continued || helping || toolset ? '' : prepared.prefill ?? ''
          // By the provider's address too: two providers of one name (or a test's) are not one another.
          const prefillKey = `${target.provider.baseURL}|${target.modelId}`
          let asPrefill = Boolean(prefill) && !ownStory && !refusesPrefill.has(prefillKey)
          // How the turn went (查看提示词's 最近一轮 shows it so, whatever model the chat has by then).
          let sentAs = null
          // The whole request (turnRequest), each call of the turn: `after` the turn's messages, what goes after them.
          // 自动续写 (`going: true`) has the reply so far after the turn: a 预填 taken as its start is in that; one sent as
          // text goes as it went. What 查看提示词 says of the turn is the first call's.
          const request = (asSystem, after, { going = false } = {}) => {
            const system = asSystem && sendsSystemTail(target, sending)
            if (!going && !ownStory) sentAs = { api: target.provider.api, system, prefill: asPrefill }
            const earlier = withSteps(history, { native, pair })
            const messages = turnRequest(target, { history: earlier, sending, asSystem: system, prefill: going && asPrefill ? '' : prefill, asPrefill: !going && asPrefill, after })
            // joinTurn may fold the input into the last user message. Preset tails and tool results can
            // themselves be user messages: do not guess the player's input by looking for the last one.
            userIndex = earlier.length && messages[earlier.length - 1] !== earlier.at(-1) ? earlier.length - 1 : earlier.length
            return messages
          }
          const ask = asSystem => {
            // A lookup or a tool call is held back from the page; an answer comes on as it is written.
            const gate = helping || toolset ? callGate([...(toolset ? callMarks : []), ...(helping ? [lookupMark] : [])], onText, onRestart) : null
            // Taken as the reply's start inside a thinking tag: the reply is shown and kept with that tag in front.
            // The model may write the tag itself (DeepSeek did, 2026-11-16): the reply's first characters are held
            // till that is known, so it is not there twice.
            let lead = asPrefill ? foldLead(prefill, presetReasoningTags) : ''
            const front = lead
            const tag = front.trim().toLowerCase()
            const ownTag = text => text.trimStart().toLowerCase().startsWith(tag)
            let head = ''
            const written = lead
              ? delta => {
                  if (!lead) return onText(delta)
                  head += delta
                  const start = head.trimStart().toLowerCase()
                  if (start.length < tag.length && tag.startsWith(start)) return
                  if (!ownTag(head)) onText(lead)
                  lead = ''
                  const held = head
                  head = ''
                  onText(held)
                }
              : onText
            // Written afresh (the stream broke and is asked again): the tag in front again.
            const restarted = () => {
              lead = front
              head = ''
              onRestart?.()
            }
            const asNative = native
            if (streamed) quiet.start()
            const asking = { system: system(), messages: request(asSystem, [...more, ...steps.flatMap(step => (step.render ? step.render(asNative) : [step]))]), ...cap, ...(native ? { tools: toolset.defs } : {}), webSearch, onRestart: restarted, onRetry, onReasoning, onData: () => quiet.came(), ...(stopsAhead.length ? { enough } : {}), chatThinking: chat.thinking, presetEffort }
            return viaHooks(asking, { turnKind: continued ? 'continue' : 'story', isContinue: Boolean(continued) }).then(request => generateApi(target, request, abortController.signal, gate ? delta => gate.push(delta) : written)).finally(() => quiet.stop()).then(result => {
              gate?.end(Boolean(requestOf(result)))
              if (!front) return result
              // Shorter than the tag: what was held goes on as it is.
              if (lead && head) onText(head)
              lead = ''
              head = ''
              const whole = ownTag(result.reply) ? result.reply : `${front}${result.reply}`
              // The tag never closed: the model wrote no thinking and went straight into the story. Kept as written;
              // with the tag in front it would all fold away as thinking.
              const closed = new RegExp(`</${tag.slice(1, -1)}>`, 'i').test(whole)
              return { ...result, reply: closed ? whole : result.reply }
            })
          }
          let asSystem = true
          const asked = () => ask(asSystem).catch(error => {
            // No tools of its own after all: the same again, the calls as text.
            if (error.toolsRefused && native) {
              native = false
              return asked()
            }
            // A plugin's tools refused by the model: the same again without them.
            if (error.toolsRefused && pluginTools) {
              pluginTools = false
              noPluginTools = true
              transport.note('', msg`模型不接受插件给的工具，这一轮不带工具重发了`)
              return asked()
            }
            // A model or relay that refuses a system message after the turn's: the entries go with the turn's message.
            // Refused for where it stood (placeSystems should have seen to that) only this once; refused at all, from now on.
            const refused = systemRefused(error)
            if (!sendsSystemTail(target, prepared) || !asSystem || !refused) throw error
            if (refused === 'model') refusesSystemTail.add(pair)
            asSystem = false
            return ask(false)
          })
          // The turn's request and what its tools and lookups bring: the first pass (a rescue's 'retry' does it again).
          const firstPass = async () => {
          outcome = await asked().catch(error => {
            // One that refuses a 预填 (the newer Claude models, DeepSeek's reasoner): as text, as before, from now on.
            if (!asPrefill || (error.status !== 400 && error.providerStatus !== 400) || error.contextFull || !PREFILL_REFUSED.test(error.message ?? '')) throw error
            refusesPrefill.add(prefillKey)
            asPrefill = false
            return asked()
          })
          const times = new Map()
          let askAt = ASK_TOKENS
          for (let wanted = requestOf(outcome); wanted; wanted = requestOf(outcome)) {
            usage = addUsage(usage, outcome.tokens)
            if (wanted.calls) {
              const own = Boolean(wanted.calls[0].native)
              // A reply's words before its calls: said with the first of them.
              const said = own ? outcome.reply.trim() : wanted.calls[0].said
              // No more: what it said before the call is its answer.
              const stopHere = why => {
                outcome = { ...outcome, reply: [said, why].filter(Boolean).join('\n\n'), stopped: true }
              }
              if (toolSteps.length >= MAX_STEPS) {
                stopHere(msg`（这一轮用了 ${MAX_STEPS} 次工具还没做完，先停在这里。要接着做就说一声。）`)
                break
              }
              const spent = (usage?.input ?? 0) + (usage?.cacheRead ?? 0) + (usage?.cacheWrite ?? 0)
              if (spent > askAt) {
                emitTurn(emit, { type: 'tool_wait' })
                if (!(await toolset.goOn(spent, { signal: abortController.signal }))) {
                  if (abortController.signal.aborted) throw httpError(499, msg`已停止生成`)
                  stopHere(msg`（用量比较大，按你的意思先停在这里。）`)
                  break
                }
                askAt = spent + ASK_TOKENS
              }
              const reply = callId()
              const entries = []
              for (const [index, call] of wanted.calls.entries()) {
                const item = call.native ?? null
                const number = toolSteps.length + 1
                if (index === 0) call.said = said
                const key = callKey(call)
                times.set(key, (times.get(key) ?? 0) + 1)
                const begun = Date.now()
                let done
                if (toolSteps.length >= MAX_STEPS) done = { text: '工具次数用完了，没有执行', ok: false, past: true }
                else {
                  emitTurn(emit, { type: 'tool', step: number, name: call.name, args: call.args, said: call.said })
                  done = times.get(key) > SAME_CALL
                    ? { text: `出错：同样的调用已经做过 ${SAME_CALL} 次了，没有再做。换个办法，或者告诉用户做不到`, ok: false }
                    : await toolset.step(call, { signal: abortController.signal, onWait: () => emitTurn(emit, { type: 'tool_wait' }) })
                }
                const kept = keptStep({ call, result: done.text, ok: done.ok, summary: done.summary, ms: Date.now() - begun, native: item ? { id: item.id, extra: item.extra, thought: index === 0 ? outcome.thought : null, by: pair, reply } : null })
                if (!done.past) {
                  toolSteps.push(kept)
                  emitTurn(emit, { type: 'tool_done', step: number, ok: done.ok, summary: done.summary ?? null })
                }
                const left = Math.max(0, MAX_STEPS - toolSteps.length)
                entries.push({ call, id: kept.id, item, ok: done.ok, text: nativeResult(done.text, { left }), block: resultBlock(call.name, done.text, { left, note: call.more ? '你在调用后面写的没有用上。' : '' }) })
                if (abortController.signal.aborted) throw httpError(499, msg`已停止生成`)
              }
              // Both ways of writing this step out: a model that refuses tools halfway is asked again with it as text.
              const { thought, blocks } = outcome
              // The ids as kept: the model's own, unless the API's would not be taken back.
              const asWritten = blocks?.map(block => (block?.type === 'tool_use' ? { ...block, id: entries.find(entry => entry.item?.id === block.id)?.id ?? block.id } : block))
              const step = {
                cache: true,
                render(asNative) {
                  if (asNative && own) {
                    return [
                      { role: 'assistant', content: said, tail: true, by: pair, calls: entries.map(({ id, item }) => ({ id, name: item.name, input: item.input, ...(item.extra ? { extra: item.extra } : {}) })), ...(thought ? { thought: { ...thought, by: pair } } : {}), ...(asWritten ? { blocks: asWritten } : {}) },
                      { role: 'tool', tail: true, results: entries.map(({ id, text, ok }) => ({ id, text, ok })), ...(step.cache ? { cache: true } : {}) },
                    ]
                  }
                  return entries.flatMap(({ call, block }, index) => [
                    { role: 'assistant', content: [call.said, call.raw].filter(Boolean).join('\n\n') || '……', tail: true },
                    { role: 'user', content: block, tail: true, toolResult: true, ...(step.cache && index === entries.length - 1 ? { cache: true } : {}) },
                  ])
                },
              }
              for (const earlier of steps) delete earlier.cache
              steps.push(step)
              outcome = await asked()
              continue
            }
            const request = wanted.lookup
            if (lookups.length >= MAX_LOOKUPS) throw httpError(502, msg`助手查了 ${MAX_LOOKUPS} 次资料还没有回答：可以重新生成，或者换个问法`)
            const label = lookupLabel(request)
            lookups.push(label)
            emitTurn(emit, { type: 'lookup', ...label, step: lookups.length })
            const found = await runLookup(request, { help: await appHelp() })
            const left = MAX_LOOKUPS - lookups.length
            for (const step of steps) delete step.cache
            steps.push(
              { role: 'assistant', content: lookupLine(outcome.raw ?? outcome.reply), tail: true },
              { role: 'user', content: `<lookup_result>\n${found}\n</lookup_result>\n${left ? `（还能查 ${left} 次）` : '（查询次数用完了，现在直接回答，不能再查）'}`, tail: true, cache: true },
            )
            outcome = await asked()
          }
          // The model's own words were for reading its calls and lookups; what goes on is what was shown.
          if (outcome.raw !== undefined) outcome = Object.fromEntries(Object.entries(outcome).filter(([key]) => key !== 'raw'))
          }
          // Steps with tools are kept in the history: what the context holds is the last call's. One stopped at a call has been counted.
          // 自动续写: a reply cut at the output limit is asked on from where it stopped, as 继续生成 does it, into the same
          // reply. Not one with tools in it (a call may be what was cut), nor one that goes round in circles.
          const autoContinue = (await store.getSettings()).autoContinue !== false
          // A reply written on (自动续写, a rescue's 'continue'): the calls of a plugin's tools are its last part's, as is
          // how it ended (afterResponse has them).
          const lastPart = (whole, next) => {
            const { calls: _earlier, ...rest } = whole
            return next.calls?.length ? { ...rest, calls: next.calls } : rest
          }
          const autoPass = async () => {
          for (let round = 1; autoContinue && round <= AUTO_ROUNDS && outcome.api?.truncated === true && !outcome.calls && !toolset; round++) {
            const sofar = continued && !outcome.joined ? joinContinued(continued.text, outcome.reply) : outcome.reply
            if (sofar.length > AUTO_MOST || goesRound(sofar) || (await stopsAtMark(sofar))) break
            emitTurn(emit, { type: 'continuing', round })
            let joined = joinedStream(sofar)
            const onMore = delta => {
              const text = joined.push(delta)
              if (text) onText(text)
            }
            const before = shown
            // Written afresh: the page starts over, with what was there.
            const restarted = () => {
              onRestart()
              onText(before)
              joined = joinedStream(sofar)
            }
            const messages = request(asSystem, [...steps.flatMap(step => (step.render ? step.render(false) : [step])), { role: 'assistant', content: sofar.trimEnd(), tail: true }, { role: 'user', content: CONTINUE_NUDGE, tail: true }], { going: true })
            let next
            if (streamed) quiet.start()
            try {
              next = await generateApi(target, await viaHooks({ system: system(), messages, ...cap, onRestart: restarted, onRetry, onReasoning, onData: () => quiet.came(), ...(stopsAhead.length ? { enough } : {}), chatThinking: chat.thinking, presetEffort }, { turnKind: 'continue', isContinue: true }), abortController.signal, onMore).finally(() => quiet.stop())
            } catch (error) {
              if (abortController.signal.aborted) {
                // Stopped: the part before is kept with what came since, and paid for.
                usage = addUsage(usage, outcome.tokens)
                throw error
              }
              // What was written stays, marked as cut: the player can go on from it.
              break
            }
            const tail = joined.end()
            if (tail) onText(tail)
            outcome = lastPart({
              ...outcome,
              reply: joinContinued(sofar, next.reply),
              // With 继续生成: the reply before it is in front already.
              joined: Boolean(continued),
              // What the context held is what the first call was sent.
              tokens: addUsage(addUsage(null, outcome.tokens), next.tokens),
              // A rescue before it (断流补救 below) is still said of the whole.
              api: { ...next.api, ...(outcome.api?.rescued ? { rescued: outcome.api.rescued } : {}), ...(outcome.api?.fromThought ? { fromThought: true } : {}), more: round },
              // How the whole ended is how its last part did.
              end: next.end,
              ...(outcome.reasoning || next.reasoning ? { reasoning: [outcome.reasoning, next.reasoning].filter(Boolean).join('\n\n') } : {}),
            }, next)
          }
          }
          // 断流补救 (plans/53 第 3 节): a reply that broke off upstream (dropped, halfway, empty, the connection or the
          // provider failing) is offered to the plugins' onInterrupted, which may write on from it or ask again, at most
          // MAX_TRANSPORT_RESCUES times. Never one the model's content check kept back, a refused key or request, the
          // player's stop, or one at the output limit (自动续写 has those); not a turn whose tools have done something.
          const rescueKind = error => {
            // `capped`: nothing but thinking before the output limit; the limit is the player's to change, not a break upstream.
            if (abortController.signal.aborted || error.status === 499 || error.filtered || error.capped || error.contextFull || error.toolsRefused) return null
            if (error.empty) return 'empty'
            const status = error.providerStatus
            if (status >= 500 || (error.status === 502 && !status) || error.gaveUp) return 'error'
            return null
          }
          // As the reply will be marked when it is kept (turn-commit.mjs): an update block due at the end counts.
          const cutKind = async () => {
            if (!outcome || outcome.stopped || reached || !outcome.end || !outcome.api || outcome.api.truncated) return null
            const more = chat.cardId !== DIRECT_CARD && !hasUpdateBlock(outcome.reply) && (await asksUpdate(chat, prepared.settings).catch(() => false))
            const kind = upstreamCut(outcome.reply, outcome.end, { more })
            return kind === 'dropped' || kind === 'halfway' ? kind : null
          }
          // A rescue's 'continue': the reply so far and the plugin's words (or the app's) to write on from it.
          const rescueOn = async (sofar, nudge, earlier) => {
            let joined = joinedStream(sofar)
            const onMore = delta => {
              const text = joined.push(delta)
              if (text) onText(text)
            }
            const before = shown
            const restarted = () => {
              onRestart()
              onText(before)
              joined = joinedStream(sofar)
            }
            // The whole request as 自动续写 puts it together (turnRequest: system messages where the model takes them, one
            // side's messages in a row joined), the reply so far and the words to write on after the turn.
            const messages = request(asSystem, [{ role: 'assistant', content: sofar.trimEnd(), tail: true }, { role: 'user', content: nudge || CONTINUE_NUDGE, tail: true }], { going: true })
            if (streamed) quiet.start()
            const next = await generateApi(target, await viaHooks({ system: system(), messages, ...cap, onRestart: restarted, onRetry, onReasoning, onData: () => quiet.came(), ...(stopsAhead.length ? { enough } : {}), chatThinking: chat.thinking, presetEffort }, { turnKind: 'continue', isContinue: true }), abortController.signal, onMore).finally(() => quiet.stop())
            const tail = joined.end()
            if (tail) onText(tail)
            // What the reply before cost is in the turn's usage already (the rescue loop).
            outcome = lastPart({
              model: target.model, sdk: null, search: null,
              ...earlier,
              reply: joinContinued(sofar, next.reply),
              joined: Boolean(continued),
              tokens: next.tokens,
              api: next.api,
              end: next.end,
              ...(earlier?.reasoning || next.reasoning ? { reasoning: [earlier?.reasoning, next.reasoning].filter(Boolean).join('\n\n') } : {}),
            }, next)
          }
          let failure = null
          // A request that failed after the model answered (an empty reply) cost its tokens all the same.
          const failed = error => {
            if (error.tokens) usage = addUsage(usage, error.tokens)
            failure = error
          }
          // The process may go before this turn ends: what it takes to keep it then as one cut off is (recoverTurn). Not one
          // with files' tools: what they did is not put together again from words.
          if (keepCut && !toolset) {
            const { settings: _settings, worldInfo: _worldInfo, ...sent } = prepared
            keeping = turnKeep?.begin({
              chatId, title: chat.title ?? '', tip: activePath(chat).at(-1).id, parentId: parent.id, userNodeId: userNode?.id ?? null, continueId: continued?.id ?? null,
              model: target.model, api: { provider: target.provider.id, model: target.modelId }, reasoningTags: startTags,
              input: { prepared: sent, text, files, pictures: taken, play, by, startSide, startNotes, onceSent },
            }) ?? null
          }
          try {
            await firstPass()
            await autoPass()
          } catch (error) {
            failed(error)
          }
          while (hooked?.has('onInterrupted') && !toolSteps.length && !lookups.length && !abortController.signal.aborted) {
            const kind = failure ? rescueKind(failure) : await cutKind()
            if (!kind) break
            // What this reply has so far: as kept, or as far as the page was shown it before it failed.
            const partial = failure ? (displayText(withoutOpenEnd(shown)) ? shown : '') : outcome.reply
            const decision = hooked.interrupted({ kind, stopReason: failure ? failure.stopReason ?? null : outcome.end?.stop ?? null, partialText: partial, failure })
            if (!decision) break
            // The provider's own words for what went wrong: in the error log only (the plugin was told its kind).
            if (failure) transport.note(decision.plugin, msg`断流补救之前的错误：${String(failure.message ?? '').slice(0, 500)}`)
            emitTurn(emit, { type: 'rescuing', plugin: decision.plugin, round: decision.round })
            const earlier = failure ? null : outcome
            const sofar = continued && !earlier?.joined ? joinContinued(continued.text, partial) : partial
            failure = null
            // What the one before cost is paid for all the same, however the rescue goes.
            if (earlier?.tokens) usage = addUsage(usage, earlier.tokens)
            try {
              if (decision.action === 'retry' || !partial.trim()) {
                onRestart()
                await firstPass()
              } else await rescueOn(sofar, decision.nudge, earlier)
              outcome = { ...outcome, api: { ...outcome.api, rescued: decision.round } }
              await autoPass()
            } catch (error) {
              failed(error)
            }
          }
          // 只有思考的回复 (plans/91): thinking and no text is kept as this turn's reply, for the player, a plugin or a script to
          // put the text in from it (editMessage). Not on a reply written on, nor after tools or lookups, and not when an
          // earlier try did write something: that is kept below.
          let bodyless = null
          if (failure?.thought && keepCut && !continued && !toolset && !lookups.length && !abortController.signal.aborted && !displayText(withoutOpenEnd(shown))) {
            bodyless = failure
            failure = null
            const { kind, api, ...thinking } = bodyless.thought
            outcome = { reply: '', ...thinking, sdk: null, search: null, tokens: null, api: { ...api, truncated: 'broken', thoughtOnly: kind } }
          }
          if (failure) throw failure
          // afterResponse: the whole reply before it is kept, through each plugin's hook. A reply of nothing but calls of a
          // plugin's own tools (no app tools this turn) is no empty reply: what the plugins make of it is the reply.
          if (hooked) {
            const onlyCalls = pluginTools && !toolset && Boolean(outcome.calls?.length) && !outcome.reply.trim()
            // The whole reply as it will be kept, with 继续生成 the reply it went on from in front, however it was written
            // (one request, 自动续写, a rescue): what the hook gives back is the whole of it.
            const whole = continued && !outcome.joined ? joinContinued(continued.text, outcome.reply) : outcome.reply
            const changed = hooked.after({ text: whole, calls: outcome.calls ?? null, reasoning: outcome.reasoning ?? '', stopReason: outcome.end?.stop ?? null, isContinue: Boolean(continued) })
            if (changed !== null) outcome = { ...outcome, reply: changed, joined: Boolean(continued), afterHooks: true, ...(changed !== whole ? { rewritten: true } : {}) }
            if (onlyCalls && !String(changed ?? '').trim()) throw Object.assign(httpError(502, msg`模型只返回了工具调用，插件没有给出正文`), { detail: JSON.stringify({ calls: outcome.calls.map(call => call.name).slice(0, 20) }) })
            const feedback = hooked.receipts()
            if (feedback.length) outcome = { ...outcome, feedback }
            const summary = hooked.summary()
            if (summary) outcome = { ...outcome, api: { ...outcome.api, transport: summary } }
          }
          if (bodyless && outcome.reply.trim()) {
            // A plugin found the text in the thinking: a reply like any other.
            const { truncated: _truncated, thoughtOnly: _thoughtOnly, ...api } = outcome.api
            outcome = { ...outcome, api }
          } else if (bodyless) cut = { stopped: false, status: bodyless.status, message: bodyless.message, detail: bodyless.detail }
          // The same for a tool a script on the page added: nothing here reads its calls.
          if (!hooked && pluginTools && !toolset && outcome.calls?.length && !outcome.reply.trim()) throw Object.assign(httpError(502, msg`模型只返回了工具调用，没有给出正文`), { detail: JSON.stringify({ calls: outcome.calls.map(call => call.name).slice(0, 20) }) })
          if (pageDid.by.length) outcome = { ...outcome, api: { ...outcome.api, pageRequest: { by: pageDid.by, ...(pageDid.system ? { system: true } : {}), ...(pageDid.history ? { history: true } : {}) } } }
          if (outcome.api?.truncated === true || outcome.api?.thoughtOnly === 'cap') outcome = { ...outcome, api: { ...outcome.api, capFrom: capFrom(cap, target.provider, outcome.api) } }
          if (usage) outcome = { ...outcome, tokens: { ...(outcome.stopped ? usage : addUsage(usage, outcome.tokens)), ...(toolSteps.length && outcome.tokens ? { prompt: outcome.tokens.prompt ?? (outcome.tokens.input ?? 0) + (outcome.tokens.cacheRead ?? 0) + (outcome.tokens.cacheWrite ?? 0) } : {}) } }
          if (lookups.length) outcome = { ...outcome, lookups }
          if (sentAs) outcome = { ...outcome, sentAs }
        } catch (error) {
          // The provider tells the tokens at the end of an answer, so this one has none. An update block it finished still counts.
          // 继续生成: what came on after the reply, kept with it; nothing new, and the turn fails (the reply stays as it was).
          // What was done with tools is kept too, though no word of the answer came: the files are changed.
          const partial = displayText(withoutOpenEnd(shown)) ? shown : toolSteps.length ? msg`（这一轮没有写完，上面是已经做了的事。）` : ''
          if (!keepCut || !partial) throw error
          const kept = withoutOpenEnd(continued ? joinContinued(continued.text, partial) : partial)
          const stopped = abortController.signal.aborted
          cut = stopped ? { stopped } : { stopped, status: error.status ?? 500, message: error.message, detail: error.detail }
          outcome = { reply: kept, model: target.model, tokens: usage, sdk: null, api: { provider: target.provider.id, model: target.modelId, truncated: stopped ? 'stopped' : error.gaveUp ? 'timeout' : 'broken' }, search: null, joined: Boolean(continued), ...(thought.trim() ? { reasoning: thought.trim() } : {}) }
        } finally {
          ;(await transportTurn)?.release()
        }
      } else {
        // The turn's message as the session will hold it: the 屏蔽词 applied (the system prompt in beforeTurn).
        // A 预填 has no place of its own there: after the turn's message, as text.
        const sent = blockSent(prepared.prefill ? `${prepared.prompt}\n\n${prepared.prefill}` : prepared.prompt, await store.getBlockWords())
        outcome = await subscription.generate(sent, run, { onText, onRate: info => emitTurn(emit, { type: 'rate_limit', info }) })
        if (!outcome.sdk) throw httpError(502, msg`模型没有返回正文`)
      }
      writing()
      // Not read past its stop: the story's wrapper is closed for it.
      if (reached?.wrapper && !cut) outcome = { ...outcome, reply: `${outcome.reply.trimEnd()}\n</${reached.wrapper}>` }
      // What is left is this app's own work: the reply kept, its variables worked out.
      emitTurn(emit, { type: 'written' })
      if (!outcome.reply.trim() && !outcome.api?.thoughtOnly) throw httpError(502, msg`模型没有返回正文`)
      const written = continued && !outcome.joined ? joinContinued(continued.text, outcome.reply) : outcome.reply

      // Keep the await here: the turn remains running through the locked save,
      // and a failure still unwinds the subscription session in this catch.
      // 自定义思考标签 (plans/58): the preset's own reasoning tags as they are now, kept with the reply.
      const reasoningTags = cleanReasoningTags((await presetFor(store, chat.presetId).catch(() => null))?.reasoningTags)
      // 声明式的脚本宏 (plans/58 第 1.5 节): those of a page script no longer on are dropped with the turn.
      const liveScripts = Array.isArray(chat.scriptMacros) && chat.scriptMacros.length ? await store.getCard(chat.cardId).then(card => cardScripts.pageScriptKeys(card, chat)).catch(() => null) : null
      return await commitTurn(
        { chatId, parent, userNode, prepared, text, files, pictures: taken, play, by, startSide, startNotes, onceSent },
        { written, outcome, cut, target, toolSteps, toolset, trimmed, started, firstToken, fork, quiet, reasoningTags, liveScripts },
      )
    } catch (error) {
      if (resumedInPlace) await subscription.forgetTip(chatId, resumedInPlace)
      if (abortController.signal.aborted) throw httpError(499, msg`已停止生成`)
      if (!error.status) error.message = friendlyError(error.message, subscription)
      throw error
    } finally {
      await keeping?.end()
      running.delete(chatId)
      runningTags.delete(chatId)
      // Again for a turn that failed before its request, and for one on a subscription.
      ;(await transportTurn)?.release()
    }
  }

  /**
   * 写到一半应用没了 (plans/91): what turns left as the process went (turn-keep.mjs left), put in their chats as a reply cut
   * off is, with no request made. Each chat counts as being written from this call on, till its own is done.
   * → the titles of those that were.
   */
  async function recoverTurns(left) {
    const back = []
    for (const { chatId } of left) running.set(chatId, new AbortController())
    for (const { chatId, tried } of left) {
      // One that cannot be read or moved now stays where it is, for the next start.
      const chat = await recoverTurn(chatId, tried).catch(error => console.warn('Unfinished turn not put back', error.code ?? error.message))
      if (chat) back.push(chat.title)
      running.delete(chatId)
    }
    return back
  }

  /** Whether the turn of `record` has its reply in the chat: it was saved, and the process went before its record did. */
  const turnSaved = (chat, record) => Object.values(chat.nodes).some(node => node.role === 'assistant' && node.createdAt >= record.at
    && (record.userNodeId ? node.parent === record.userNodeId : chat.nodes[node.parent]?.role === 'user' && chat.nodes[node.parent].parent === record.parentId))

  // The disk's fault, not the turn's: left as it was, for the next start.
  const diskFault = error => ['ENOSPC', 'EDQUOT', 'EACCES', 'EPERM', 'EROFS', 'EIO', 'EBUSY'].includes(error?.code)

  /** → the chat when its reply went in. */
  async function recoverTurn(chatId, tried) {
    const { record, text, ms } = await turnKeep.read(chatId)
    let chat = null
    try {
      chat = await store.getChat(chatId)
    } catch (error) {
      if (error.status === 404) return turnKeep.drop(chatId)
      if (diskFault(error)) throw error
    }
    if (!displayText(withoutOpenEnd(text)) || (chat && record && turnSaved(chat, record))) return turnKeep.drop(chatId)
    const at = id => (chat.nodes[id]?.deleted ? null : chat.nodes[id])
    const parent = chat && record ? at(record.parentId) : null
    const userNode = parent && record.userNodeId ? at(record.userNodeId) : null
    const continued = parent && record.continueId ? at(record.continueId) : null
    // Its place in the story is gone (played on, rolled back), or a start before this one did not live through it: a
    // card's scripts and rules do not get it a second time. The words stay, in a file.
    if (tried || !parent || Boolean(userNode) !== Boolean(record.userNodeId) || Boolean(continued) !== Boolean(record.continueId) || activePath(chat).at(-1)?.id !== record.tip) {
      return turnKeep.aside(chatId, chat?.title ?? record?.title)
    }
    await turnKeep.trying(chatId)
    const { prepared, ...input } = record.input
    const written = withoutOpenEnd(continued ? joinContinued(continued.text, text) : text)
    try {
      await commitTurn(
        { ...input, chatId, parent, userNode, prepared: { ...prepared, settings: await store.getSettings() } },
        {
          written, outcome: { reply: written, model: record.model, tokens: null, sdk: null, search: null, api: { ...record.api, truncated: 'broken', closed: true } },
          cut: { stopped: false }, target: { api: true, model: record.model }, toolSteps: [], toolset: null, trimmed: null,
          started: Date.now() - ms, firstToken: 0, fork: false, quiet: { longest: () => 0 }, reasoningTags: record.reasoningTags ?? [],
        },
      )
    } catch (error) {
      const saved = await store.getChat(chatId).then(now => turnSaved(now, record), () => false)
      if (!saved) return diskFault(error) ? turnKeep.again(chatId) : turnKeep.aside(chatId, chat.title)
    }
    await turnKeep.drop(chatId)
    return chat
  }

  /**
   * Who writes the archive. The model that wrote the tip reads its history
   * from cache: an API tip goes back to its provider, a subscription tip to
   * its session. Otherwise the chat's current model, if it can see the history.
   */
  async function compactionTarget(chat, tip, settings) {
    if (tip.api && isProviderRef(tip.model)) {
      const providers = await store.getProviders()
      const own = modelFor(chat, settings)
      // One that may not be used from here (ChatGPT 会员, on another device) gives way to the chat's model, picked since.
      // One for stories alone writes their archives too.
      const kept = !forStoriesOnly(tip.model, providers) && !(await mayUse(tip.model)) && isProviderRef(own) && (await mayUse(own))
      if (!kept && providers.some(p => p.id === tip.model.slice(0, tip.model.indexOf('/')))) return targetFor(tip.model, settings)
    }
    if (tip.sdk && subscription && settings.subscription !== 'off') return subscription.target(tip.model || modelFor(chat, settings))
    const current = await targetFor(modelFor(chat, settings), settings)
    if (!current.api && !tip.sdk) {
      throw httpError(400, tip.imported ? msg`导入的剧情要用供应商的模型来压缩（订阅模型读不到它）：在顶栏选一个供应商的模型再压缩` : msg`这段剧情是用自定义供应商写的，订阅模型读不到它的上下文：选一个供应商的模型再压缩`)
    }
    return current
  }

  /**
   * 重写这份存档: `tip` is the compaction point (just compacted, nothing written since), and is written again from what
   * came before it. → { chat, tip } without the old one, in a copy: it is replaced only once the new one is in.
   */
  function withoutArchive(chat, tip) {
    if (tip.compaction.imported) throw httpError(400, msg`这是导入的存档，没有原来的剧情可以重写`)
    if (childrenOf(chat, tip.id).length) throw httpError(400, msg`回滚收起的回合还在这条后面：先恢复它们，或从这里接着写一轮再压缩`)
    const copy = structuredClone(chat)
    const node = copy.nodes[tip.id]
    retainEditedBook(node)
    delete node.compaction
    return { chat: copy, tip: node }
  }

  /** Throws when the story up to `tip` is not to be compacted (`again`: asked for all the same, compactAt). */
  function mustCompact(chat, tip, again) {
    const path = pathTo(chat, tip.id)
    const blocked = compactBlock(chat, path)
    if (blocked === 'none') throw refusal(400, msg`还没有可以压缩的剧情`, 'too-few')
    if (tip.hidden) throw httpError(400, msg`最后一轮已隐藏：先取消隐藏，或接着写一轮再压缩`)
    const anyway = again && (blocked === 'recent' || blocked === 'start') && turnsSinceCompaction(path) >= 1
    if (blocked && !anyway) throw refusal(400, compactRefusal(blocked, turnsSinceCompaction(path)), 'too-few')
  }

  /**
   * What a plugin writes an archive from (CicaTavern.compaction.provide): the story since the last one, that one, and
   * what the app itself would ask a model. Only read.
   * @param options.nodeId - the reply to compact at, also while a turn is under way (that turn waits for it); else the
   *   latest, and not then: the archive could not go in, and the plugin's model would be paid for nothing
   * @param options.memory - the plugin may write memories: with 长期记忆 on, the request asks for them too
   * @returns { base, names, direct, opening, turns, archive, instruction, memory }; `base` goes back with the archive
   *   (compactChat): the story it was written from
   */
  async function compactInput(chatId, { nodeId = '', again = false, memory: mayNote = false } = {}) {
    if (!nodeId && running.has(chatId)) throw refusal(409, msg`这个对话正在生成`, 'busy')
    let chat = await store.getChat(chatId)
    let tip = nodeId ? chat.nodes[nodeId] : activePath(chat).at(-1)
    if (!tip) throw httpError(404, msg`这条叙述不存在`)
    const base = storyRevision(pathTo(chat, tip.id))
    if (again && tip.compaction) ({ chat, tip } = withoutArchive(chat, tip))
    mustCompact(chat, tip, again)
    const path = pathTo(chat, tip.id)
    const settings = await store.getSettings()
    const preset = await presetFor(store, chat.presetId).catch(() => null)
    const names = await taskNames(chat, path)
    const askWith = { names, state: tip.state ?? {}, vars: { local: chat.frameVars ?? {}, global: settings.globalVars ?? {} } }
    const entries = mayNote && settings.memory?.enabled && !childrenOf(chat, tip.id).length ? memoryOf(path)?.entries ?? [] : null
    const extra = entries ? memoryRequest(names, entries, presetAsk(preset, 'memory', askWith)) : ''
    const last = path.findLast(node => node.compaction)?.compaction ?? null
    const at = new Map(path.map((node, index) => [node.id, index]))
    const shown = node => foldReasoning(node.display ?? node.text, node.reasoningTags, () => '', { open: true }).trim()
    const told = turnTexts(path).map(({ turn, id, user, reply }) => ({ turn, user, reply: reply && shown(path[at.get(id) + 1]) }))
    const before = told.filter(one => one.turn <= (last?.turns ?? 0))
    // Turns no archive need have in it, though it counts them. 只保留最近两轮 wrote none of the last ones, only kept them
    // word for word; a story brought in by its archive has the last ones beside it, some written after the archive was.
    let beside = last?.kept ? before.slice(-RECENT_TURNS) : []
    if (last?.imported) {
      const brought = [...(last.recent ?? []), path[0]]
      beside = brought.flatMap((node, index) => (node.role === 'user' ? [{ user: node.text, reply: shown(brought[index + 1]) }] : []))
        .map((one, index, all) => ({ turn: last.turns - all.length + 1 + index, ...one }))
    }
    return {
      base,
      names: { user: chat.names.user, char: chat.names.char },
      direct: chat.cardId === DIRECT_CARD,
      // The story before the first turn: what an archive already covers after that.
      opening: last || path[0].role !== 'assistant' || path[0].hidden || path[0].deleted ? '' : shown(path[0]),
      turns: [...beside, ...told.slice(before.length)],
      archive: last ? { summary: last.summary, turns: last.turns } : null,
      instruction: archiveRequest(chat, { names, extra, note: toolNote(settings, 'memory'), ask: presetAsk(preset, 'compact', askWith), pictures: path.slice(path.findLastIndex(node => node.compaction) + 1).some(node => activePictures(node).length) }),
      memory: entries && { entries: structuredClone(entries) },
    }
  }

  /**
   * Summarise the active path into its tip (compactAt).
   * @param options - { model, keepRecent } as compactAt takes them; or `writer`, with the archive a plugin wrote, and the
   *   `base` it was given with the story (compactInput): not that story any more, and nothing is written
   */
  async function compactChat(chatId, options = {}) {
    if (running.has(chatId)) throw refusal(409, msg`这个对话正在生成`, 'busy')
    const abortController = new AbortController()
    running.set(chatId, abortController)
    try {
      let chat = await store.getChat(chatId)
      let tip = activePath(chat).at(-1)
      const base = options.writer ? storyRevision(activePath(chat)) : revision(activePath(chat))
      if (options.writer && base !== options.base) throw storyMoved()
      if (options.again && tip?.compaction) ({ chat, tip } = withoutArchive(chat, tip))
      return await compactAt(chat, tip, abortController, { ...options, base })
    } catch (error) {
      if (abortController.signal.aborted) throw httpError(499, msg`已停止压缩`)
      if (!error.status) error.message = friendlyError(error.message, subscription)
      throw error
    } finally {
      running.delete(chatId)
    }
  }

  /** What a plugin wrote is of a story that has changed meanwhile: not written. */
  const storyMoved = () => refusal(409, msg`插件写存档时剧情变了，这次没有写入`, 'changed')
  /** Throws when what a plugin gave (its model's words as they came, or the archive alone) cannot be one. Whether it looks like one is not asked: the plugin says it is. */
  function mustBeArchive(chat, said) {
    const summary = extractSummary(said)
    // Too short is most often a model declining in a line: kept, it would be all the model reads of the story from then on.
    if (summary.length < archiveMinimum(chat)) throw refusal(422, msg`插件写的剧情存档太短：只有 ${summary.length} 字，至少要 ${archiveMinimum(chat)} 字`, 'too-short')
    if (summary.length > PLUGIN_ARCHIVE_MAX) throw refusal(422, msg`插件写的剧情存档太长：有 ${summary.length} 字，最多 ${PLUGIN_ARCHIVE_MAX} 字`, 'too-long')
  }

  // A compaction under way: how many requests it has sent (the page shows 第 N 段 for a story read in parts).
  const compacting = new Map()

  /**
   * Summarise the story up to `tip` into it (see recap.mjs) and save the chat. The summary
   * comes from the model that wrote it where possible (the same provider with the rebuilt
   * history, or the subscription backend's own session), so the history is read from cache;
   * the next turn from the tip starts afresh.
   * @param options.model - another model to write it (one with a longer context, say)
   * @param options.keepRecent - no model at all: the archive before (if any) and the last turns
   *   verbatim carry the story on, the way on when no model can read it any more.
   * @param options.again - asked for all the same (the page said so first): one turn since the last compaction is
   *   enough, before a switch to a model with a shorter context, say.
   * @param options.writer - a plugin writes it: { id, name, memory (it may write memories), write() → { summary, memory? } }.
   *   Only the story has to be as it was then (`base`: storyRevision), the memories go on the book as it is by now: what
   *   a plugin's model wrote is paid for, and 边玩边整理 may well have finished beside it.
   */
  async function compactAt(chat, tip, abortController, { writer = null, base = (writer ? storyRevision : revision)(activePath(chat)), model = '', keepRecent = false, again = false } = {}) {
    const path = pathTo(chat, tip.id)
    const folded = !!childrenOf(chat, tip.id).length
    mustCompact(chat, tip, again)
    const since = turnsSinceCompaction(path)
    const started = Date.now()
    const settings = await store.getSettings()
    let used
    let target = null
    let compactAsk = null
    let memoryAsk = null
    let asksDropped = false
    let given = null
    notice(chat, 'compactionStarted', tip.id)
    try {
      if (keepRecent) {
        used = { reply: keptArchive(path, since), model: null, tokens: null }
      } else if (writer) {
        given = await writer.write()
        used = { reply: String(given.summary ?? ''), model: null, tokens: null }
        mustBeArchive(chat, used.reply)
      } else {
        target = model ? await targetFor(model, settings) : await compactionTarget(chat, tip, settings)
        // 预设的压缩要求、记忆要求 (plans/57): the chat's preset's entries given to them, with the variables as they are now.
        const preset = await presetFor(store, chat.presetId).catch(() => null)
        const names = await taskNames(chat, path)
        const askWith = { names, state: tip.state ?? {}, vars: { local: chat.frameVars ?? {}, global: settings.globalVars ?? {} } }
        compactAsk = presetAsk(preset, 'compact', askWith)
        memoryAsk = !folded && settings.memory?.enabled && target.api ? presetAsk(preset, 'memory', askWith) : null
        const archive = (useAsks = true) => {
          if (target.api) {
            const extra = !folded && settings.memory?.enabled ? memoryRequest(names, memoryOf(path)?.entries ?? [], useAsks ? memoryAsk : null) : ''
            return archiveByApi(target, chat, tip, abortController.signal, settings, extra, toolNote(settings, 'memory'), useAsks ? compactAsk : null, names)
          }
          return subscription.compact({ chat, tip, settings, abortController, model: target.model, ask: useAsks ? compactAsk : null, names })
        }
        // Not an archive by the preset's asks (in parts, a half not one: archiveInvalid): once more by the app's own
        // words alone, the asks set aside (and said so). Stopped, or the provider failing, is no such case.
        const withAsks = Boolean(compactAsk || memoryAsk)
        // What the try by the asks cost, counted with the try without them (both were billed).
        let spent = null
        try {
          used = await archive()
        } catch (error) {
          if (!withAsks || !error.archiveInvalid || abortController.signal.aborted) throw error
          spent = error.tokens ?? null
          used = null
        }
        const archiveOk = reply => looksLikeArchive(reply) && extractSummary(reply).length >= archiveMinimum(chat)
        if (withAsks && (!used || !archiveOk(used.reply))) {
          asksDropped = true
          spent = addTokens(spent, used?.tokens)
          used = await archive(false)
          used = { ...used, tokens: addTokens(spent, used.tokens) }
        }
        if (!looksLikeArchive(used.reply)) throw httpError(502, msg`模型没有写出剧情存档（可能接着写了剧情），这次没有压缩，可以再试一次`)
        if (extractSummary(used.reply).length < archiveMinimum(chat)) throw httpError(502, msg`模型没有写出完整的剧情存档，这次没有压缩，可以再试一次`)
      }
    } catch (error) {
      notice(chat, 'compactionFailed', tip.id)
      throw error
    } finally {
      compacting.delete(chat.id)
    }
    const summary = extractSummary(used.reply)
    // 长期记忆: the entries go with the archive; a failure there leaves the compaction as it is.
    // The 记忆要求 set aside too when the archive's entries did not come by them (compactionNotes asks again without).
    const memoryDropped = Boolean(memoryAsk) && (asksDropped || !(used.replies ?? [used.reply]).some(reply => parseEntries(reply)))
    const noted = !folded && settings.memory?.enabled && !keepRecent ? await compactionNotes(chat, path, used, { target, writer, given: given?.memory, settings }, abortController.signal).catch(() => null) : null
    const asks = { ...(compactAsk ? { compact: askRecord(compactAsk, asksDropped) } : {}), ...(memoryAsk ? { memory: askRecord(memoryAsk, memoryDropped) } : {}) }
    const now = new Date().toISOString()
    let memory = null
    const fresh = await store.withChat(chat.id, async () => {
      const latest = await store.getChat(chat.id)
      const targetPath = activePath(latest)
      if (abortController.signal.aborted || targetPath.at(-1)?.id !== tip.id || (writer ? storyRevision : revision)(targetPath) !== base ||
          folded !== !!childrenOf(latest, tip.id).length) throw writer ? storyMoved() : httpError(409, msg`剧情或记忆已变动，请重新压缩`)
      const node = latest.nodes[tip.id]
      if (again) {
        retainEditedBook(node)
        delete node.compaction
      }
      if (noted && (await store.getSettings()).memory.enabled) {
        const written = notesInto(targetPath, noted)
        if (written) {
          memory = memoryAsk ? { ...written.snapshot, ask: askRecord(memoryAsk, memoryDropped) } : written.snapshot
          installLog(node, written.log)
        }
      }
      node.compaction = { memoryBase: node.memory?.ver ?? 0, ...(folded && settings.memory?.enabled ? { memorySkipped: true } : {}), summary, turns: storyTurns(path), model: used.model, usage: used.tokens, at: now, ...(keepRecent ? { kept: since } : {}), ...(writer ? { by: { id: writer.id, name: writer.name } } : {}), ...(memory ? { memory } : {}), ...(Object.keys(asks).length ? { asks } : {}) }
      return store.saveChat(latest)
    })
    // Saved: a plugin with `system` hears it (the 记忆簿 written with the archive too).
    notice(fresh, 'compaction', tip.id)
    if (memory) notice(fresh, 'memory', tip.id)
    if (used.tokens) {
      const record = { kind: 'compact', createdAt: now, model: used.model, usage: used.tokens, timing: { totalMs: Date.now() - started, firstTokenMs: null, forked: !target?.api } }
      await ledger?.recordTurn(fresh, record).catch(() => {})
    }
    return fresh
  }

  /**
   * The archive from a provider. Too long for its context even in halves, the chat's own system
   * prompt (the card and its always-on lore) may be most of what is sent: then in parts sized for
   * the model's window, under the start of that prompt only.
   */
  async function archiveByApi(target, chat, tip, signal, settings, extra = '', note = '', ask = null, names = chat.names) {
    const history = await apiMessages(chat, tip)
    const onPart = () => compacting.set(chat.id, (compacting.get(chat.id) ?? 0) + 1)
    try {
      return await summarizeInParts(target, chat, history, signal, '', 0, { maxChars: tip.imported ? IMPORTED_PART_CHARS : Infinity, onPart, extra, note, ask, names, place: sessionAt(chat, pathTo(chat, tip.id)) })
    } catch (error) {
      if (!error.contextFull || signal.aborted) throw error
      const window = windowOf(`${target.provider.id}/${target.modelId}`, { settings, learned: await store.getModelContext() }).tokens
      const system = `${chat.systemPrompt.slice(0, LEAN_SYSTEM_CHARS)}\n\n（设定很长，这里只保留了开头部分。）`
      try {
        return await summarizeInParts(target, chat, history, signal, '', 0, { maxChars: Math.max(20_000, Math.floor(window * 0.5)), system, onPart, extra, note, ask, names })
      } catch (again) {
        if (!again.contextFull || signal.aborted) throw again
        // Not the turn's "compact it" advice: this is the compaction.
        throw Object.assign(httpError(502, msg`故事太长，${target.provider.name} · ${target.modelId} 分段也读不下：换一个上下文更大的模型来压缩，或者只保留最近两轮`), { contextFull: true })
      }
    }
  }

  /** A model call outside the story, for the usage ledger; `kind`: what it was for (usage.mjs KINDS). */
  const sideRecord = (result, started, kind) => ({ kind, createdAt: new Date().toISOString(), model: result.model, usage: result.tokens, timing: { totalMs: Date.now() - started, firstTokenMs: null, forked: false, api: true } })

  /**
   * 长期记忆: the 记忆条目 a compaction of `path` came with; written without them, they are asked for on their own (the
   * same history, read from cache). → { notes, model, plugin } for notesInto, or null when none came.
   * @param by.writer - a plugin wrote it: its own notes count (`by.given`, else those among its words) when it may write
   *   memories, and none at all is an answer too; else they are asked of the model that would have written the archive.
   */
  async function compactionNotes(chat, path, used, { target, writer = null, given = null, settings }, signal) {
    if (writer?.memory && given) return { notes: [cleanNotes(given)], model: null, plugin: writer.name }
    const entries = memoryOf(path)?.entries ?? []
    let notes = writer && !writer.memory ? [] : (used.replies ?? [used.reply]).map(parseEntries).filter(Boolean)
    if (writer && notes.length) return { notes, model: null, plugin: writer.name }
    if (writer) target = await compactionTarget(chat, path.at(-1), settings)
    let model = used.model
    if (!notes.length && target?.api) {
      if (!(await store.getSettings()).memory.enabled) return null
      const started = Date.now()
      const history = await apiMessages(chat, path.at(-1))
      const names = await taskNames(chat, path)
      const ask = withNote(memoryOnlyInstruction(names, entries), toolNote(await store.getSettings(), 'memory'), names)
      const again = await generateApi(target, { system: chat.systemPrompt, messages: [...history, { role: 'user', content: ask }], ...(isStoryOnly(target) ? { story: { chat: chat.id, from: sessionAt(chat, path), at: history.length, words: await store.getBlockWords(), throwaway: true } } : {}) }, signal, () => {})
      await ledger?.recordTurn(chat, sideRecord(again, started, 'memory')).catch(() => {})
      const note = parseEntries(again.reply)
      if (note) notes = [note]
      model = again.model
    }
    return notes.length ? { notes, model, plugin: '' } : null
  }

  /** compactionNotes put into the book in force on `path`: { snapshot, log }, or null (the archive goes in without them). */
  function notesInto(path, { notes, model, plugin }) {
    try {
      const before = memoryOf(path)
      const total = storyTurns(path)
      const place = placeEntries(turnTexts(path), { from: Math.min((before?.turns ?? 0) + 1, total), to: total })
      return applyMemoryOps(before, notes, { actor: 'compaction', turns: total, model, locate: place, plugin })
    } catch {
      return null
    }
  }

  const tidying = new Map()
  const tidyErrors = new Map()

  /**
   * The model a tidy uses (settings.memory.tidy.model): the helper, the chat's own reading its history from cache, or
   * one picked by name (as the helper does, the recent turns only); a picked one no longer there: the helper's.
   */
  async function tidyTarget(chat, node, settings) {
    const providers = await store.getProviders()
    const usable = ref => forAnyWork(ref, providers)
    const picked = settings.memory.tidy.model
    if (picked !== 'chat' && picked !== 'helper' && usable(picked)) return { target: await targetFor(picked, settings), inContext: false }
    if (settings.memory.tidy.model === 'chat') {
      const own = node.api && usable(node.model) ? node.model : usable(modelFor(chat, settings)) ? modelFor(chat, settings) : null
      if (own) return { target: await targetFor(own, settings), inContext: true }
    }
    const ref = [settings.media?.helperModel, modelFor(chat, settings), settings.model].find(usable)
    if (!ref) throw httpError(400, msg`边玩边整理要用供应商的模型：在「配图与声音」里选一个辅助模型，或在顶栏选一个供应商的模型`)
    return { target: await targetFor(ref, settings), inContext: false }
  }

  /**
   * 边玩边整理 (长期记忆): the turns since the 记忆簿 was last written, up to reply `nodeId`, noted down
   * once there are `every` of them (`force`: one is enough), as a snapshot on that reply. Runs on its
   * own (the turn is in already); a reply that is gone by then gets nothing.
   * @returns whether it wrote one; failures are kept for the page (tidyError), never thrown.
   */
  async function tidyMemory(chatId, nodeId, { force = false, onStart = () => {} } = {}) {
    if (tidying.has(chatId)) return false
    const controller = new AbortController()
    tidying.set(chatId, { controller, nodeId })
    let started = false
    try {
      const settings = await store.getSettings()
      if (!settings.memory.enabled || (!force && !settings.memory.tidy.enabled)) return false
      const chat = await store.getChat(chatId)
      const node = chat.nodes[nodeId]
      if (node?.role !== 'assistant' || running.has(chatId)) return false
      const path = activePath(chat)
      if (path.at(-1)?.id !== nodeId || childrenOf(chat, nodeId).length) return false
      const base = revision(path)
      const snapshot = memoryOf(path)
      const total = storyTurns(path)
      const since = Math.min(snapshot?.turns ?? 0, total)
      if (total - since < (force ? 1 : settings.memory.tidy.every)) return false
      // Behind by more than one tidy reads (tidies that failed, 边玩边整理 off for a while): the oldest not yet read,
      // and the snapshot says how far it got, so the next replies go on from there. Taking the latest instead left the
      // turns between out of the book for good. The first tidy of a long story takes its latest turns.
      const unread = turnTexts(path).filter(item => item.turn > since)
      const behind = Boolean(snapshot) && unread.length > TIDY_FIRST_MAX
      const turns = behind ? unread.slice(0, TIDY_FIRST_MAX) : unread.slice(-TIDY_FIRST_MAX)
      if (!turns.length) return false
      const chosen = tidyTarget(chat, node, settings)
      if (!force && !(await mayUse(await chosen.then(({ target }) => target.model, () => '')))) return false
      const readTo = behind ? turns.at(-1).turn : total
      started = true
      tidyErrors.delete(chatId)
      onStart()
      const entries = bookFor(snapshot?.entries ?? [], turns, snapshot?.ver ?? 0)
      const { target, inContext } = await chosen
      const note = toolNote(settings, 'memory')
      const names = await taskNames(chat, path)
      // 预设的记忆要求 (plans/57): the chat's preset's entries given to it, with the variables as they are now.
      const ask = presetAsk(await presetFor(store, chat.presetId).catch(() => null), 'memory', { names, state: node.state ?? {}, vars: { local: chat.frameVars ?? {}, global: settings.globalVars ?? {} } })
      const requestWith = async withAsk => (inContext
        ? { system: chat.systemPrompt, messages: [...(await apiMessages(chat, node)), { role: 'user', content: withNote(tidyInContext(names, entries, turns.length, turns[0].user, behind ? turns.at(-1).user : null, withAsk ? ask : null), note, names) }] }
        : (({ system, user }) => withToolNote({ system, messages: [{ role: 'user', content: user }] }, replaceMacros(note, names)))(tidyRequest(names, entries, turns, !behind, withAsk ? ask : null)))
      const begun = Date.now()
      let result = await generateApi(target, await requestWith(true), controller.signal, () => {})
      await ledger?.recordTurn(chat, sideRecord(result, begun, 'memory')).catch(() => {})
      let notes = parseEntries(result.reply)
      // No entries to read by the preset's asks: once more by the app's own words alone (and said so on the book).
      let askDropped = false
      if (!notes && ask) {
        askDropped = true
        const again = Date.now()
        result = await generateApi(target, await requestWith(false), controller.signal, () => {})
        await ledger?.recordTurn(chat, sideRecord(result, again, 'memory')).catch(() => {})
        notes = parseEntries(result.reply)
      }
      if (!notes) throw httpError(502, msg`${target.provider.name} · ${target.modelId} 没有写出记忆条目，下次到了间隔再试`)
      return await store.withChat(chatId, async () => {
        const fresh = await store.getChat(chatId).catch(() => null)
        const reply = fresh?.nodes[nodeId]
        if (!reply) return false
        const freshPath = activePath(fresh)
        const current = (await store.getSettings()).memory
        if (!current.enabled || (!force && !current.tidy.enabled) || controller.signal.aborted || running.has(chatId) || freshPath.at(-1)?.id !== nodeId ||
            childrenOf(fresh, nodeId).length || revision(freshPath) !== base) return false

        const place = placeEntries(turnTexts(freshPath), { from: turns[0].turn, to: turns.at(-1).turn })
        const merged = applyMemoryOps(snapshot, [{ ...notes, refs: entries.refs }], { actor: 'tidy', turns: readTo, model: result.model, locate: place })
        reply.memory = { ...merged.snapshot, ...(ask ? { ask: askRecord(ask, askDropped) } : {}) }
        installLog(reply, merged.log)
        thinSnapshots(fresh, freshPath)
        const saved = await store.saveChat(fresh)
        notice(saved, 'memory', nodeId)
        return true
      })
    } catch (error) {
      if (!controller.signal.aborted && started) tidyErrors.set(chatId, friendlyError(error.message, subscription))
      return false
    } finally {
      tidying.delete(chatId)
    }
  }

  /**
   * 合并条目: the book brought to about `target` entries, asked for by the player. Lots of it are read by the model on
   * their own, a few at a time, and again while there are still too many; what the player pinned or edited stays. It is
   * written in one go at the end (stopped or failed, the book is as it was), to the reply the story stands at by then.
   * @returns { before, after, failed } — `failed`: lots left as they were; null when it was stopped.
   */
  async function condenseMemory(chatId, target, { onStart = () => {} } = {}) {
    if (tidying.has(chatId)) throw httpError(409, msg`正在整理记忆`)
    const controller = new AbortController()
    const { signal } = controller
    const job = { controller, nodeId: null, progress: { done: 0, total: 0 } }
    tidying.set(chatId, job)
    try {
      const settings = await store.getSettings()
      if (!settings.memory.enabled) throw httpError(409, msg`长期记忆没开`)
      const chat = await store.getChat(chatId)
      const path = activePath(chat)
      const node = path.at(-1)
      const base = memoryOf(path)?.entries ?? []
      const first = condensePlan(base, target)
      if (!Number.isInteger(target) || target < 1 || target >= base.length) throw httpError(400, msg`要填比现在的 ${base.length} 条少的数`)
      if (target < first.least) throw httpError(400, msg`最少只能合并到 ${first.least} 条：固定的、你改过的和限定知情人的条目不会动`)
      const { target: model } = await tidyTarget(chat, node, settings)
      const note = toolNote(settings, 'memory')
      const names = await taskNames(chat, path)
      tidyErrors.delete(chatId)
      let entries = base
      let failed = 0
      let used = null
      let error = null
      onStart()
      for (let pass = 0; pass < 3 && entries.length > target; pass++) {
        const { lots } = condensePlan(entries, target)
        job.progress = { done: 0, total: lots.length, pass }
        failed = 0
        const answers = []
        const waiting = [...lots.entries()]
        const work = async () => {
          for (let next; (next = waiting.shift()) && !signal.aborted;) {
            const [index, lot] = next
            const begun = Date.now()
            try {
              const { system, user } = condenseRequest(names, lot.entries, lot.keep)
              const result = await generateApi(model, withToolNote({ system, messages: [{ role: 'user', content: user }] }, replaceMacros(note, names)), signal, () => {})
              await ledger?.recordTurn(chat, sideRecord(result, begun, 'memory')).catch(() => {})
              used = result.model
              const notes = parseEntries(result.reply)
              if (!notes) throw httpError(502, msg`${model.provider.name} · ${model.modelId} 没有写出记忆条目，换一个模型再试`)
              answers[index] = { refs: lot.entries.map(entry => entry.id), entries: mergesWithin(notes.entries, lot) }
            } catch (one) {
              if (signal.aborted) return
              error ??= one
              failed++
            }
            job.progress.done++
          }
        }
        await Promise.all([work(), work(), work()])
        if (signal.aborted) return null
        const before = entries.length
        for (const notes of answers) if (notes) entries = mergeEntries(entries, notes)
        if (entries.length === before) break
      }
      if (entries.length === base.length) throw error ?? httpError(502, msg`${model.provider.name} · ${model.modelId} 没有合并出条目，换一个模型再试`)
      // A turn under way ends first: its reply is where the book goes.
      for (;;) {
        while (running.has(chatId) && !signal.aborted) await new Promise(resolve => setTimeout(resolve, 300))
        if (signal.aborted) return null
        const written = await store.withChat(chatId, async () => {
          if (running.has(chatId)) return null
          const fresh = await store.getChat(chatId)
          const freshPath = activePath(fresh)
          const tip = freshPath.at(-1)
          // On another branch, or gone back, by now: not that story's book.
          if (!freshPath.some(one => one.id === node.id) || tip.role !== 'assistant' || childrenOf(fresh, tip.id).length) {
            throw httpError(409, msg`整理期间换了分支或回退了，这次合并没有写入`)
          }
          const current = memoryOf(freshPath)
          const { snapshot, log } = applyMemoryOps(current, condensed(base, entries), { actor: 'merge', model: used })
          tip.memory = snapshot
          installLog(tip, log)
          const saved = await store.saveChat(fresh)
          notice(saved, 'memory', tip.id)
          return { before: current?.entries.length ?? 0, after: snapshot.entries.length, failed }
        })
        if (written) return written
      }
    } catch (error) {
      if (signal.aborted) return null
      throw error.status ? error : httpError(502, friendlyError(error.message, subscription))
    } finally {
      tidying.delete(chatId)
    }
  }

  /**
   * 自动压缩: before a new turn, a story past the threshold for the chat's model (context.mjs)
   * is compacted first. Failing that, the turn goes on as it is (it may still fit); the page
   * hears either way.
   * @param compactor - the plugin that writes the archive on the page that sent the turn: { id, name, memory, ask(nodeId) →
   *   { summary, memory? }, { error } or null (it leaves it to the app, the page is gone) }. What it gave is looked at
   *   before anything is written: when it is no archive, the app writes it, as with no plugin.
   * @returns the chat compacted, or null
   */
  async function compactBeforeTurn(chat, parent, abortController, emit, compactor = null) {
    const settings = await store.getSettings()
    if (!settings.compaction.auto || parent.hidden || compactBlock(chat, pathTo(chat, parent.id))) return null
    // Sent from an earlier place (编辑重发): an archive only goes into the latest reply (compactAt), so none is paid for.
    if (activePath(chat).at(-1)?.id !== parent.id) return null
    const used = contextUsed(parent)
    const ref = modelFor(chat, settings)
    const window = windowOf(ref, { settings, learned: await store.getModelContext() }).tokens
    const threshold = thresholdFor(window, settings.compaction)
    // 每 N 轮 (plans/57 第二节): the turns since the last compaction point, hidden ones too; the threshold counts all the same.
    const { trigger = 'usage', every = 30 } = settings.compaction
    const byUsage = Boolean(used) && used >= threshold
    const byTurns = trigger !== 'usage' && turnsSinceCompaction(pathTo(chat, parent.id)) >= every
    if (!byUsage && !byTurns) return null
    emitTurn(emit, { type: 'compacting', used, threshold, reason: byUsage ? 'usage' : 'turns', ...(byTurns ? { every } : {}) })
    try {
      let [now, tip, writer] = [chat, parent, null]
      if (compactor) {
        const { signal } = abortController
        // 停止 pressed while it is waited for: no more waiting.
        const stopped = new Promise(resolve => signal.addEventListener('abort', () => resolve(null), { once: true }))
        const given = signal.aborted ? null : await Promise.race([compactor.ask(tip.id), stopped])
        if (signal.aborted) throw httpError(499, msg`已停止生成`)
        // Minutes may have gone by. The story changed meanwhile: no archive of it as it was would go in, so none is asked
        // of a model either. The memories did: they are read as they are now.
        now = await store.getChat(chat.id)
        if (storyRevision(activePath(now)) !== storyRevision(activePath(chat))) throw storyMoved()
        tip = now.nodes[parent.id]
        try {
          if (typeof given?.error === 'string') throw new Error(given.error.slice(0, 500))
          if (typeof given?.summary === 'string') {
            mustBeArchive(now, given.summary)
            writer = { ...compactor, write: async () => ({ summary: given.summary, memory: given.memory && typeof given.memory === 'object' ? given.memory : null }) }
          }
        } catch (error) {
          emitTurn(emit, { type: 'compact_plugin_failed', name: compactor.name, message: error.message })
        }
      }
      const compacted = await compactAt(now, tip, abortController, writer ? { writer } : {})
      const info = compacted.nodes[parent.id].compaction
      emitTurn(emit, { type: 'compacted', turns: info.turns, chars: info.summary.length, ...(info.by ? { by: info.by.name } : {}) })
      return compacted
    } catch (error) {
      if (abortController.signal.aborted) throw error
      emitTurn(emit, { type: 'compact_failed', message: error.status ? error.message : friendlyError(error.message, subscription) })
      return null
    }
  }

  /**
   * The model askInContext asks about reply `node`: the one that wrote it, else the chat's. One that may not be used now
   * (mayUse) comes last, to say so itself; for what the app does by itself it is null, and the helper's turn.
   */
  async function contextRef(chat, node, settings) {
    const providers = await store.getProviders()
    const usable = ref => forAnyWork(ref, providers)
    const refs = [node.api ? node.model : null, modelFor(chat, settings)].filter(usable)
    for (const ref of refs) if (await mayUse(ref)) return ref
    return currentOrigin().kind === 'background' ? null : refs[0] ?? null
  }

  /** The model that writes what a reply lacks when the conversation cannot be borrowed (补写变量, 重写选项). */
  const fillHelper = async settings => {
    const providers = await store.getProviders()
    return [settings.media?.helperModel, settings.model].find(ref => isProviderRef(ref) && !forStoriesOnly(ref, providers))
  }

  /** Whether 自动补写 may ask the model it would ask about reply `node`. With no model but one kept from it: no. */
  const mayFillUnasked = (chat, node) => runWithOrigin({ kind: 'background' }, async () => {
    const settings = await store.getSettings()
    const ref = (await contextRef(chat, node, settings)) ?? (await fillHelper(settings))
    return ref ? mayUse(ref) : (await mayUse(node.model)) && mayUse(modelFor(chat, settings))
  })

  /**
   * A side question asked at the end of the conversation (an image prompt):
   * the chat's frozen system prompt and its history up to `nodeId`, exactly as
   * the next turn would send them, then `instruction`. The provider's prefix
   * cache therefore hits, and the model sees the whole story. The model is the
   * one that wrote that reply, else the chat's own, and must be a provider
   * (a subscription session cannot be borrowed for this).
   * @param options.again - the reply's own archive is being written again (重写这份存档): it is left out, and what it stands for is read.
   * @param options.kind - what it is for, in the usage ledger (usage.mjs KINDS).
   * @param options.boundedOutput - `maxTokens` is a limit that holds; with none given, a plugin's (pluginCap).
   * @returns { text, model, usage } or null when no provider model can answer.
   */
  async function askInContext(chatId, nodeId, instruction, { maxTokens, boundedOutput = false, signal, onText = () => {}, use = null, again = false, kind = 'helper', snapshot = null, noRetry = false } = {}) {
    let chat = snapshot?.chat ?? await store.getChat(chatId)
    let node = chat.nodes[nodeId]
    if (!node || node.role !== 'assistant') throw httpError(404, msg`这条叙述不存在`)
    // Its archive is being written again: the story is read as it was before that one.
    if (again && node.compaction) ({ chat, tip: node } = withoutArchive(chat, node))
    const settings = snapshot?.settings ?? await store.getSettings()
    // `use`: the model picked for this call (hostGenerate), else the conversation's own.
    const ref = use ?? await contextRef(chat, node, settings)
    if (!ref) return null
    const target = await targetFor(ref, settings, snapshot?.providers)
    const history = await apiMessages(chat, node)
    // A reply that carries a compaction has no history after it: its summary and last turns stand in, as for the next turn.
    if (node.compaction) {
      const [card, preset, globalScripts, regexSets] = await Promise.all([store.getCard(chat.cardId).catch(() => null), presetFor(store, chat.presetId), store.getRegex(), store.getRegexSets()])
      instruction = `${compactionRecap(node, storyPath(pathTo(chat, node.id)), chat.names, scriptsOf(card, preset, globalScripts, regexSets, chat.regexChanges), chat)}\n\n${instruction}`
    }
    const started = Date.now()
    const result = await generateApi(target, { noRetry, system: chat.systemPrompt, messages: [...history, { role: 'user', content: instruction }], ...(boundedOutput && !maxTokens ? pluginCap(target.provider) : { maxTokens }), boundedOutput }, signal ?? new AbortController().signal, onText)
    await ledger?.recordTurn(chat, sideRecord(result, started, kind)).catch(() => {})
    return { text: result.reply, model: result.model, usage: result.tokens, history: history.length, cut: Boolean(result.api?.truncated) }
  }

  /**
   * A model call a card's frame makes (Tavern Helper generate / generateRaw),
   * streamed through `onText`; nothing is written to the chat, the usage is
   * recorded. generate: the card's text as the next player turn after the
   * story, by the chat's own model when it is a provider's (its cache hits),
   * else by the helper model with the story written out. generateRaw: the card's
   * own prompt layout (frames.mjs rawRequest), by the same model.
   */
  async function frameGenerate(chatId, { raw = false, config = {}, plugin = null }, signal, onText) {
    if (running.has(chatId)) throw httpError(409, msg`正在生成，先停止`)
    const chat = await store.getChat(chatId)
    return runWithOrigin({ kind: 'scripts' }, () => generateFor(chat, { raw, config, plugin, borrow: true }, signal, onText))
  }

  // Budget and generation must validate, choose and cap the same model. The
  // read-only path never opens a connection, consumes quota or reveals the provider.
  async function pluginTarget(chatId, { model = 'chat', maxTokens, plugin, waitingFor = null }) {
    if (!MODEL_USES.includes(model)) throw refusal(400, msg`model 只能是 chat、helper 或 own`, 'invalid')
    if (maxTokens !== undefined && (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > MODEL_MAX_TOKENS)) throw refusal(400, msg`maxTokens 要是 1 到 ${MODEL_MAX_TOKENS} 的整数`, 'invalid')
    const chat = await store.getChat(chatId)
    const [settings, providers, meta] = await Promise.all([store.getSettings(), store.getProviders(), store.getGlobalScripts()])
    // A different page may have changed the selected branch or revoked a grant
    // while this page was waiting for a slot. Never carry an old prompt across it.
    if (waitingFor) {
      if ((activePath(chat).findLast(node => node.role === 'assistant')?.id ?? null) !== waitingFor.tip) throw refusal(409, msg`分支已变化，请核对后再发送`, 'chat-changed')
      // The initial permission PUT can be in flight during the read-only lookup.
      // By dispatch the stored permission must be affirmative.
      if (waitingFor.selection && plugin && pluginPermissionOf(meta, plugin).generate !== 'allow') throw refusal(403, msg`没有权限`, 'not-allowed')
    }
    const place = modelPlaces(chat, { settings, providers, own: plugin ? pluginModels(meta)[plugin] ?? null : null })[model]
    if (!place) throw refusal(409, model === 'chat' ? msg`这段对话用的不是供应商的模型，不能借给插件或卡片界面` : model === 'helper' ? msg`还没有选辅助模型：在「设置 → 配图与声音」里选一个` : msg`还没有给这个插件选模型`, 'no-model')
    return { chat, settings, place, providers }
  }

  // Only the page gets this opaque comparison value, never the caller. Bind
  // the real route, not a display label which two providers may share.
  function selectionOf(place, providers) {
    const { provider } = resolveRef(place.ref, providers)
    return createHash('sha256').update(JSON.stringify([place.ref, provider.api, provider.baseURL])).digest('base64url')
  }

  async function queueTarget(chatId, args) {
    const { place, providers } = await pluginTarget(chatId, args)
    return selectionOf(place, providers)
  }

  async function modelBudget(chatId, { model = 'chat', maxTokens, plugin }) {
    const { place, providers } = await pluginTarget(chatId, { model, maxTokens, plugin })
    const target = resolveRef(place.ref, providers)
    const requested = maxTokens ?? pluginCap(target.provider).maxTokens
    const limit = boundHelperOutput(target.provider, target.modelId, requested)
    return { model, maxTokens:limit.maxTokens, upstreamMaxTokens:null }
  }

  /**
   * CicaTavern.model.generate (plans/84): one call by the model asked for, of the three places the player filled
   * (plugin-api.mjs modelPlaces). One that is empty is refused, never swapped for another: a plugin that asked for the
   * cheap one must not run up the dear one's bill. With the story (`context: 'chat'`), what the next turn would send up
   * to the last whole reply; else only the words given. May run beside a turn: it reads the chat as saved, writes nothing.
   * `again` (the page's word, not the caller's): the plugin is writing the latest reply's archive again (askInContext).
   * @returns { text, model, cut, usage: { input, output } }
   */
  async function hostGenerate(chatId, { queue = false, waitingFor = null, prompt, system = '', context = 'chat', model = 'chat', maxTokens, plugin = null, again = false }, signal, onText) {
    const said = String(prompt ?? '').trim()
    if (!said) throw refusal(400, msg`prompt 不能为空`, 'invalid')
    if (!['chat', 'none'].includes(context)) throw refusal(400, msg`context 只能是 chat 或 none`, 'invalid')
    const selected = await pluginTarget(chatId, { model, maxTokens, plugin, waitingFor })
    const { chat, settings, place, providers } = selected
    if (waitingFor && selectionOf(place, providers) !== waitingFor.selection) throw refusal(409, msg`排队期间模型已更换，已取消调用`, 'model-changed')
    // Do not resolve the reference again from a later copy of the providers.
    const snapshot = waitingFor ? selected : null
    return runWithOrigin({ kind: 'scripts' }, async () => {
      const extra = String(system ?? '').trim()
      let answer
      if (context === 'chat') {
        const node = activePath(chat).findLast(one => one.role === 'assistant')
        if (!node) throw refusal(409, msg`这段对话还没有内容`, 'no-reply')
        answer = await askInContext(chatId, node.id, extra ? `${extra}\n\n${said}` : said, { maxTokens, boundedOutput: true, signal, onText, use: place.ref, again, kind: 'plugin', snapshot, noRetry:queue })
      } else {
        const started = Date.now()
        const target = await targetFor(place.ref, settings, snapshot?.providers)
        const result = await generateApi(target, { noRetry:queue, system: extra, messages: [{ role: 'user', content: said }], ...(maxTokens ? { maxTokens } : pluginCap(target.provider)), boundedOutput: true }, signal, onText)
        await ledger?.recordTurn(chat, sideRecord(result, started, 'plugin')).catch(() => {})
        answer = { text: result.reply, usage: result.tokens, cut: Boolean(result.api?.truncated) }
      }
      const text = blockText(answer.text, await store.getBlockWords(), { target: 'display' })
      return { text, model: place.label, cut: answer.cut, usage: { input: Number(answer.usage?.prompt ?? (answer.usage?.input ?? 0) + (answer.usage?.cacheRead ?? 0) + (answer.usage?.cacheWrite ?? 0)) || 0, output: Number(answer.usage?.output) || 0 } }
    })
  }

  /**
   * frameGenerate's work on `chat` as it is: also for a card's scripts on the server (card-scripts.mjs), in the middle of
   * a turn. `borrow`: a plain generate may ask inside the chat's own conversation (askInContext); a turn under way
   * keeps its conversation to itself.
   */
  async function generateFor(chat, { raw = false, config = {}, plugin = null, borrow = false }, signal, onText = () => {}) {
    const chatId = chat.id
    const path = activePath(chat)
    const tip = path.at(-1)
    const input = String(config.user_input ?? '').trim()
    // The card shows what it gets back: the 屏蔽词 that change what is shown apply to it.
    const shown = async text => blockText(text, await store.getBlockWords(), { target: 'display' })
    if (isMemoryRequest(config)) {
      const { target, memoryMaxTokens, memoryThinking, chatThinking } = await checkedTidy(store, chat, { plugin, raw, config })
      // Only explicit text sent by the plugin. Never include a card, persona, system prompt or chat
      // history. Do not expose a provider's diagnostics or partial output to an unrelated frame.
      const request = rawRequest({ card: {}, config: { ordered_prompts: config.ordered_prompts } })
      const started = Date.now()
      let result
      try {
        result = await generateApi(target, { ...request, ...(memoryMaxTokens ? { maxTokens: memoryMaxTokens, softCap: true } : pluginCap(target.provider)), memoryThinking, chatThinking, singleAttempt: true }, signal, onText)
      } catch (error) {
        if (signal?.aborted) throw httpError(409, msg`已停止整理，未重试`)
        // The app's own words, naming the switch to turn on (ChatGPT 会员).
        if (error.code === 'chatgpt_not_allowed') throw error
        if (error.thoughtOnly) throw httpError(502, msg`整理模型思考耗尽输出上限，未写出正文。请关闭思考或提高输出上限，未重试`)
        if (error.capped) throw httpError(502, msg`整理结果截断，未重试。请提高输出上限或缩小轮次范围`)
        if (error.empty) throw httpError(502, msg`整理模型返回空回复，没有返回正文，未重试`)
        throw httpError(502, msg`所选整理模型调用失败，请检查模型设置。未重试或改用其他模型`)
      }
      await ledger?.recordTurn(chat, sideRecord(result, started, 'plugin')).catch(() => {})
      if (result.api?.truncated || result.end?.ended === false) throw httpError(502, msg`整理结果截断，未重试。请提高输出上限或缩小轮次范围`)
      return shown(result.reply)
    }
    if (borrow && !raw && tip.role === 'assistant') {
      const asked = await askInContext(chatId, tip.id, input || '继续。', { boundedOutput: true, signal, onText, kind: 'plugin' })
      if (asked) return shown(asked.text)
    }
    const settings = await store.getSettings()
    const providers = await store.getProviders()
    const usable = ref => forAnyWork(ref, providers)
    const ref = [modelFor(chat, settings), settings.media?.helperModel, settings.model].find(usable)
    if (!ref) throw httpError(400, msg`卡片界面调用模型要用供应商的模型：在顶栏选一个，或在「配图与声音」里选一个辅助模型`)
    const target = await targetFor(ref, settings)
    // The story as plain turns: the opening as the player's first message, so every model takes it.
    const story = []
    for (const node of withoutHidden(storyPath(path))) {
      const text = String(node.role === 'user' ? node.text : node.display ?? node.text ?? '').trim()
      if (!text) continue
      const role = node.id === 'root' || node.id === 'opening' ? 'user' : node.role
      const content = node.id === 'root' || node.id === 'opening' ? `（开场）\n${text}` : text
      if (story.at(-1)?.role === role) story.at(-1).content += `\n\n${content}`
      else story.push({ role, content })
    }
    let request
    if (raw) {
      const card = await store.getCard(chat.cardId)
      const persona = playerOf(card, (await chatPicks(store, chat, card)).persona, chat.names.user)
      request = rawRequest({ card, persona, history: story, config })
    } else {
      const messages = story.slice(-20)
      if (messages.at(-1)?.role === 'user') messages.at(-1).content += `\n\n${input || '继续。'}`
      else messages.push({ role: 'user', content: input || '继续。' })
      if (messages[0]?.role === 'assistant') messages.shift()
      request = { system: chat.systemPrompt, messages: withLead(chat, messages) }
    }
    const started = Date.now()
    const result = await generateApi(target, { ...request, ...pluginCap(target.provider), boundedOutput: true }, signal, onText)
    await ledger?.recordTurn(chat, sideRecord(result, started, 'plugin')).catch(() => {})
    return shown(result.reply)
  }

  /**
   * Edit a message on the active path. An API history is rebuilt from the chat
   * on the next turn; a subscription session keeps its own copy, which the
   * backend updates. From that message on the next turn writes the cache again.
   * The latest reply with only its thinking (chats.mjs awaitsBody): the text is its turn's, settled as a reply is.
   * @returns { chat, unchanged?, behindCompaction?, sessions?, missed?, promptMissed? }, or { chat, settled: true, nodeId }
   */
  async function editMessage(chatId, nodeId, text) {
    const body = String(text ?? '').replace(/\r\n/g, '\n').trim()
    const settled = body && bodyDue(await store.getChat(chatId))?.id === nodeId ? await writeBody(chatId, nodeId, body) : null
    return settled ?? store.withChat(chatId, () => editMessageNow(chatId, nodeId, text))
  }

  /**
   * 补正文 (plans/91): `text` as the reply the model only thought for. It is another version of that reply, as a
   * regenerated one is, only no model is asked: its variables, game marks, plot and templates go from the reply before,
   * once, and what the turn wrote when it was first taken is not written again.
   * → { chat, settled: true, nodeId }, or null when the reply is no longer waiting for one.
   */
  async function writeBody(chatId, nodeId, text) {
    if (running.has(chatId)) throw httpError(409, msg`正在生成，先停止`)
    running.set(chatId, new AbortController())
    try {
      // Read in turn: a change being saved now is waited for.
      const chat = await store.withChat(chatId, () => store.getChat(chatId))
      const node = bodyDue(chat)
      if (node?.id !== nodeId) return null
      const userNode = chat.nodes[node.parent]
      const { truncated: _truncated, thoughtOnly: _thoughtOnly, cap: _cap, capFrom: _capFrom, ...api } = node.api
      const outcome = {
        reply: text, model: node.model, tokens: node.usage ?? null, sdk: null, api, search: node.search ?? null,
        ...(node.reasoning ? { reasoning: node.reasoning } : {}), ...(node.sentAs ? { sentAs: node.sentAs } : {}), ...(node.pluginFeedback ? { feedback: node.pluginFeedback.rows } : {}),
      }
      const { chat: saved, nodeId: made } = await commitTurn(
        { chatId, parent: chat.nodes[userNode.parent], userNode, prepared: { settings: await store.getSettings() }, text: userNode.text, files: [], pictures: [], play: null, startSide: null, startNotes: [], fills: node.id },
        { written: text, outcome, cut: null, target: { api: true, model: node.model }, toolSteps: [], toolset: null, trimmed: null, started: Date.now(), firstToken: 0, fork: false, quiet: { longest: () => 0 }, reasoningTags: node.reasoningTags ?? [] },
      )
      return { chat: saved, settled: true, nodeId: made }
    } finally {
      running.delete(chatId)
    }
  }

  async function editMessageNow(chatId, nodeId, text) {
    if (running.has(chatId)) throw httpError(409, msg`正在生成，先停止`)
    const chat = await store.getChat(chatId)
    // Templates in the new text run once, as a new message's do; the turn's variables stay as they were.
    const next = hasEjs(text) && chat.nodes[nodeId] ? (await renderAtNode(chat, nodeId, [String(text)], { runType: 'render_permanent' })).texts[0] : text
    // The input as its turn sent it (buildPrompt: the card's prompt-side regex at depth 0, then macros).
    const [card, preset, globalScripts, regexSets] = await Promise.all([store.getCard(chat.cardId).catch(() => null), presetFor(store, chat.presetId), store.getRegex(), store.getRegexSets()])
    const scripts = scriptsOf(card, preset, globalScripts, regexSets, chat.regexChanges)
    const macros = input => replaceMacros(input, chat.names)
    const sentInput = input => macros(applyScripts(input, scripts, { placement: PLACEMENT.USER_INPUT, target: 'prompt', depth: 0, macros }))
    const edit = editChatMessage(chat, nodeId, next, { sentInput })
    if (edit.unchanged) return { chat, unchanged: true }
    const { sessions, missed } = subscription
      ? await subscription.editTranscripts({ chat, node: edit.node, edit, path: activePath(chat) })
      : { sessions: null, missed: false }
    await store.saveChat(chat)
    return { chat, behindCompaction: edit.behindCompaction, sessions, missed, promptMissed: edit.promptMissed }
  }

  /**
   * Change the archive the story goes on from, also once it has gone on (chats.mjs editCompaction); a subscription
   * session opened with it is changed by the backend. The next turn writes the cache again from there.
   * @returns { chat, unchanged?, missed? }: missed when the session the story goes on in still holds the old one.
   */
  function editArchive(chatId, nodeId, summary) {
    return store.withChat(chatId, async () => {
      if (running.has(chatId)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(chatId)
      const edit = editCompaction(chat, nodeId, summary)
      if (edit.unchanged) return { chat, unchanged: true }
      const missed = subscription && edit.sessions.size ? (await subscription.editArchive({ chat, edit, path: activePath(chat) })).missed : false
      const saved = await store.saveChat(chat)
      notice(saved, 'compactionEdited', nodeId)
      return { chat: saved, missed }
    })
  }

  /**
   * The state as the chat's card's schema makes it, as { state, problem } (keepToSchema). A card
   * imported before schemas were kept has its script in its picture only: read from there once.
   * Variables at the top the rules do not name stay when the chat had them `before` this turn, or its lorebooks start
   * with them (one attached beside the card since), or (`keepAll`) they were written by hand in the 状态 panel.
   */
  async function keptToSchema(chat, state, read = null, { before = null, keepAll = false } = {}) {
    const card = await cardWithSchema(chat.cardId, read)
    if (!card?.mvuSchema) return { state }
    const keep = new Set(Object.keys((keepAll ? state : before) ?? {}))
    if (!keepAll) {
      const books = await booksForCard(store, card, await store.getSettings(), chat).catch(() => [])
      for (const key of Object.keys(initialState(books))) keep.add(key)
    }
    return keepToSchema(card.mvuSchema, state, [...keep])
  }

  /**
   * The card with its mvuSchema filled in from its file (cards.mjs cardRaw) if it had none yet; checks no state. One imported while
   * schemas were held to 300 KB kept none of a bigger one: read once more (once a run, in case it is still too big).
   */
  async function cardWithSchema(cardId, read = null) {
    // The card as the caller just read it (a turn reads it once for its scripts and its rules).
    const card = read?.id === cardId ? read : await store.getCard(cardId).catch(() => null)
    if (!card) return null
    const missed = card.mvuSchema === '' && card.helperList?.some(script => script.kind === 'schema' && script.on) && !schemaReread.has(card.id)
    if (missed) schemaReread.add(card.id)
    if (typeof card.mvuSchema !== 'string' || missed) {
      const raw = await cardRaw(store, card)
      card.mvuSchema = schemaScript((raw?.data ?? raw)?.extensions)
      await store.saveCard(card)
    }
    return card
  }

  /**
   * Whether a reply of an MVU card came without an <UpdateVariable> block that could be read (what 补写变量 is for).
   * One stopped at a roll or a fight was told to leave it for the reply after.
   */
  async function missesUpdate(chat, node) {
    if (!node || node.role !== 'assistant' || node.gate || (hasUpdateBlock(node.text) && !node.updateUnread)) return false
    return asksUpdate(chat, await store.getSettings())
  }

  /**
   * Whether the latest reply of a chat whose built-in preset asks for <choices> ended without them, as the page's
   * 补写选项 tells it: none of its own and none in a card's own format (🩶探索选项🩶…), not stopped at a roll, not
   * compacted. Once one reply goes without, models leave them out of the turns after it too.
   */
  function missesChoices(chat, node) {
    if (!node || node.role !== 'assistant' || node.gate || node.compaction || node.id !== activePath(chat).at(-1)?.id || !asksChoices(chat)) return false
    return !choicesOf(node.text).length && !otherChoices(String(node.display ?? node.text ?? '')).choices.length
  }

  /** Whether the card's replies end in a variable update block. */
  async function asksUpdate(chat, settings) {
    const [card, preset] = await Promise.all([store.getCard(chat.cardId), presetFor(store, chat.presetId)])
    return usesMvu(card, await booksForCard(store, card, settings, chat), preset)
  }

  /**
   * 这轮变量没更新上 (turn-vars.mjs): what went wrong with the variables of a reply's update block, [] when nothing
   * did or it has none (补写变量 is for that). Never fails the turn: what cannot be worked out is not told.
   * @param keepFrom - the variables the chat had before the turn (keptToSchema's `before`)
   */
  async function varIssuesOf(chat, read, { before, text, written, kept, scripted, keepFrom }) {
    if (!hasUpdateBlock(text)) return []
    try {
      const card = await cardWithSchema(chat.cardId, read)
      const books = card ? await booksForCard(store, card, await store.getSettings(), chat).catch(() => []) : []
      const initial = initialState(books)
      const keep = [...new Set([...Object.keys(keepFrom ?? {}), ...Object.keys(initial)])]
      const check = card?.mvuSchema ? async state => keepToSchema(card.mvuSchema, state, keep).problem : null
      return await turnVarIssues({ before, text, written, kept, check, scripted, initial })
    } catch {
      return []
    }
  }

  /**
   * 补写变量: the latest reply of an MVU card came without its <UpdateVariable>
   * block. Asked inside the conversation when a provider wrote it (the same
   * prefix and history, so the cache hits), else of the helper model with the
   * card's variable rules, the variables and the reply. The block is appended
   * to the reply (as an edit, so a subscription session sees it too) and the
   * reply's state is worked out again.
   * @returns the chat.
   */
  function fillUpdate(chatId, nodeId) {
    return rewriteUpdate(chatId, nodeId, 'fill')
  }

  /**
   * 修好这轮变量: the latest reply's update block written again by the model, whole, told what the program found wrong
   * with it (its varIssues; with none it checks the block against the story: 核对这轮变量). The new block takes the
   * old one's place and the reply's state is worked out again; what it was before is kept for 撤销修复.
   * @returns the chat.
   */
  function fixUpdate(chatId, nodeId) {
    return rewriteUpdate(chatId, nodeId, 'fix')
  }

  async function rewriteUpdate(chatId, nodeId, mode) {
    const fixing = mode === 'fix'
    if (running.has(chatId)) throw httpError(409, msg`正在生成，先停止`)
    const abortController = new AbortController()
    running.set(chatId, abortController)
    try {
      const chat = await store.getChat(chatId)
      const path = activePath(chat)
      const node = path.at(-1)
      if (!node || node.id !== nodeId || node.role !== 'assistant' || node.id === 'root') throw httpError(400, fixing ? msg`只能修最新一条回复的变量` : msg`只能给最新一条回复补写变量`)
      // Its text is in the summary now, and a compaction point is not edited (editMessage).
      if (node.compaction) throw httpError(400, fixing ? msg`这条回复已经压缩进剧情存档，不能再改变量` : msg`这条回复已经压缩进剧情存档，不能再补写变量`)
      const readable = hasUpdateBlock(node.text) && !node.updateUnread
      if (!fixing && readable) throw httpError(400, msg`这条回复已经有变量更新了`)
      if (fixing && !readable) throw httpError(400, msg`这条回复没有能读的变量更新，用「补写变量」`)
      const [settings, card, preset] = await Promise.all([store.getSettings(), store.getCard(chat.cardId), presetFor(store, chat.presetId)])
      const books = await booksForCard(store, card, settings, chat)
      if (!usesMvu(card, books, preset)) throw httpError(400, msg`这张卡不用 MVU 变量`)
      // As the turn worked it out: from the reply it continued (the player's message sits in between),
      // with what that turn's templates wrote.
      const turn = chat.nodes[node.parent]
      const before = applyWrites(chat.nodes[turn?.parent]?.state ?? {}, turnWritesOf(turn))
      const lines = fixing ? issueLines(node.varIssues) : []
      const started = Date.now()
      const rules = await rulesLeftOut(chat, turn).catch(error => {
        console.warn(`[CicaTavern] variable rules: ${error.message}`)
        return []
      })
      let answer = await askInContext(chatId, nodeId, fixing ? fixInstruction({ lines, state: before, rules }) : fillInstruction({ rules }), { maxTokens: FILL_MAX_TOKENS, signal: abortController.signal, kind: 'fill' })
      if (!answer) {
        // A subscription session cannot be borrowed: the helper model gets what it needs to work it out.
        const ref = await fillHelper(settings)
        if (!ref) throw httpError(400, fixing ? msg`修好变量要用供应商的模型（这条回复不是供应商模型写的，借不了它的上下文）：在顶栏选一个供应商的模型，或在「配图与声音」里选一个辅助模型` : msg`补写变量要用供应商的模型（这条回复不是供应商模型写的，借不了它的上下文）：在顶栏选一个供应商的模型，或在「配图与声音」里选一个辅助模型`)
        const target = await targetFor(ref, settings)
        // The rules as the turn read them: with the chat's and the app's variables (a rule naming {{getglobalvar::难度}}).
        // What their macros would write is not kept: this only reads them.
        const session = await nodeTemplates(chat, node.id, before)
        let request
        try {
          const asked = { books, render: entry => renderEntry(entry, { state: before, names: chat.names, session }).text, state: before, reply: node.display ?? node.text, maxTokens: FILL_MAX_TOKENS }
          request = fixing ? fixRequest({ ...asked, blocks: updateBlocks(node.text), lines }) : fillRequest(asked)
        } finally {
          session.dispose()
        }
        const result = await generateApi(target, request, abortController.signal, () => {})
        await ledger?.recordTurn(chat, sideRecord(result, started, 'fill')).catch(() => {})
        answer = { text: result.reply, model: result.model }
      }
      const block = extractUpdate(answer.text)
      if (!block) throw httpError(502, msg`模型没有写出变量更新块，可以再试一次`)
      return await store.withChat(chatId, async () => {
        const fresh = await store.getChat(chatId)
        const was = fresh.nodes[nodeId]
        // An earlier fix goes in with it: each 撤销 steps back one.
        const kept = fixing ? structuredClone({ text: was.text, state: was.state, stateChanges: was.stateChanges, varIssues: was.varIssues, schemaProblem: was.schemaProblem, updateUnread: was.updateUnread, varFix: was.varFix }) : null
        const edit = editChatMessage(fresh, nodeId, fixing ? `${withoutUpdateBlocks(was.text)}\n\n${block}` : `${was.text.trimEnd()}\n\n${block}`)
        await settleUpdate(fresh, edit.node, card, before, turn)
        if (fixing) {
          const changed = stateDiff(kept.state, edit.node.state)
          edit.node.varFix = { at: new Date().toISOString(), model: answer.model ?? null, text: edit.node.text, changed: changed.slice(0, 6), count: changed.length, before: kept }
        } else {
          edit.node.filledUpdate = { at: new Date().toISOString(), model: answer.model ?? null }
        }
        if (subscription) await subscription.editTranscripts({ chat: fresh, node: edit.node, edit, path: activePath(fresh) })
        return store.saveChat(fresh)
      })
    } catch (error) {
      if (abortController.signal.aborted) throw httpError(499, fixing ? msg`已停止修复` : msg`已停止补写`)
      throw error
    } finally {
      running.delete(chatId)
    }
  }

  /** A reply's state worked out again from its text, as its turn did (after 补写变量 or 修好), on `node` itself. */
  async function settleUpdate(chat, node, card, before, turn) {
    const scripted = await cardScripts.update(card, chat, { before, text: node.text, path: pathTo(chat, turn?.id ?? 'root').filter(item => !item.deleted), reasoning: node.reasoning })
    const { state, changes, unread } = keepReadOnly(before, scripted ?? applyStateUpdates(before, node.text), card?.readOnly)
    if (unread) node.updateUnread = true
    else delete node.updateUnread
    // The reply's own template writes land after its update blocks again.
    const written = applyWrites(state, node.templateWrites)
    const kept = await keptToSchema(chat, written, null, { before })
    node.state = kept.state
    if (kept.problem) node.schemaProblem = kept.problem
    else delete node.schemaProblem
    const issues = await varIssuesOf(chat, card, { before, text: node.text, written, kept, scripted: Boolean(scripted), keepFrom: before })
    if (issues.length) node.varIssues = issues
    else delete node.varIssues
    node.stateChanges = [...new Set([...writeLabels(turn?.templateWrites), ...changes, ...writeLabels(node.templateWrites)])]
  }

  /**
   * 撤销修复: the latest reply put back as it was before 修好这轮变量, while it is still as that left it.
   * @returns the chat.
   */
  function undoFix(chatId, nodeId) {
    return store.withChat(chatId, async () => {
      if (running.has(chatId)) throw httpError(409, msg`正在生成，先停止`)
      const chat = await store.getChat(chatId)
      const node = activePath(chat).at(-1)
      if (!node || node.id !== nodeId || !node.varFix?.before) throw httpError(400, msg`只能撤销最新一条回复的修复`)
      if (node.text !== node.varFix.text) throw httpError(400, msg`这条回复修好以后又改过，不能撤销了`)
      const { before } = node.varFix
      const edit = editChatMessage(chat, nodeId, before.text)
      for (const key of ['state', 'stateChanges', 'varIssues', 'schemaProblem', 'updateUnread', 'varFix']) {
        if (before[key] === undefined) delete edit.node[key]
        else edit.node[key] = before[key]
      }
      if (subscription) await subscription.editTranscripts({ chat, node: edit.node, edit, path: activePath(chat) })
      return store.saveChat(chat)
    })
  }

  /**
   * 重写选项: the latest reply's <choices> written again, its story left as it is. Asked inside the
   * conversation when a provider can answer (the next turn's prefix and history, so the cache hits), else
   * of the helper model with the last turns. The block takes the old one's place (or goes at the end) as an
   * edit, so a subscription session reads it too, and the next turn sends it back with the reply
   * (basic.mjs keepsChoices): the newest reply was never in a cached prefix, so nothing else changes.
   * @returns the chat.
   */
  async function rewriteChoices(chatId, nodeId, { auto = false } = {}) {
    if (running.has(chatId)) throw httpError(409, msg`正在生成，先停止`)
    const abortController = new AbortController()
    running.set(chatId, abortController)
    try {
      const chat = await store.getChat(chatId)
      const node = activePath(chat).at(-1)
      if (!node || node.id !== nodeId || node.role !== 'assistant' || node.id === 'root') throw httpError(400, msg`只能给最新一条回复重写选项`)
      if (node.compaction) throw httpError(400, msg`这条回复已经压缩进剧情存档，不能再重写选项`)
      if (!asksChoices(chat)) throw httpError(400, msg`这个对话的预设不写行动选项`)
      const previous = choicesOf(node.text)
      const started = Date.now()
      let answer = await askInContext(chatId, nodeId, choicesInstruction(chat.names.user, previous), { maxTokens: CHOICES_MAX_TOKENS, boundedOutput: true, signal: abortController.signal, kind: 'fill' })
      if (!answer) {
        // A subscription session cannot be borrowed: the helper model reads the last turns.
        const settings = await store.getSettings()
        const ref = await fillHelper(settings)
        if (!ref) throw httpError(400, msg`重写选项要用供应商的模型（这条回复不是供应商模型写的，借不了它的上下文）：在顶栏选一个供应商的模型，或在「配图与声音」里选一个辅助模型`)
        const target = await targetFor(ref, settings)
        const story = withoutHidden(storyPath(activePath(chat))).slice(-6).map(item => ({ role: item.role, text: String(item.role === 'user' ? item.text : item.display ?? item.text ?? '') }))
        const request = choicesRequest({ names: chat.names, story, previous, language: settings.language || '简体中文', maxTokens: CHOICES_MAX_TOKENS })
        const result = await generateApi(target, request, abortController.signal, () => {})
        await ledger?.recordTurn(chat, sideRecord(result, started, 'fill')).catch(() => {})
        answer = { text: result.reply, model: result.model }
      }
      const block = extractChoices(answer.text)
      if (!block) throw httpError(502, msg`模型没有写出选项，可以再试一次`)
      return await store.withChat(chatId, async () => {
        const fresh = await store.getChat(chatId)
        // A chat from before replies kept their choices: from this reply on they do.
        fresh.choicesKept ??= fresh.nodes[nodeId].createdAt
        const edit = editChatMessage(fresh, nodeId, withChoices(fresh.nodes[nodeId].text, block))
        if (edit.unchanged) return fresh
        edit.node.rewroteChoices = { at: new Date().toISOString(), model: answer.model ?? null, ...(auto ? { auto: true } : {}) }
        if (subscription) await subscription.editTranscripts({ chat: fresh, node: edit.node, edit, path: activePath(fresh) })
        return store.saveChat(fresh)
      })
    } catch (error) {
      if (abortController.signal.aborted) throw httpError(499, msg`已停止重写选项`)
      throw error
    } finally {
      running.delete(chatId)
    }
  }

  /** Which model sideCall would use: its ref (undefined: none of them is a provider's). */
  async function sideRef(chat, preferred) {
    const [settings, providers] = await Promise.all([store.getSettings(), store.getProviders()])
    const usable = ref => forAnyWork(ref, providers)
    const ref = [preferred, settings.media?.helperModel, chat && modelFor(chat, settings), settings.model].find(usable)
    return { ref, settings, providers }
  }

  /** The same for the page: { ref, label, from: 'preferred' | 'helper' | 'other' }, or null. */
  async function sideModel(chat, preferred) {
    const { ref, settings, providers } = await sideRef(chat, preferred)
    if (!ref) return null
    return { ref, label: refLabel(ref, providers) ?? ref, from: ref === preferred ? 'preferred' : ref === settings.media?.helperModel ? 'helper' : 'other' }
  }

  /**
   * A model call beside the story on a provider's model: `preferred` when it is one still there, else the helper
   * (配图与声音), the chat's own, the default. Its usage goes on the chat's. → { text, model, usage }
   * @param kind - what it is for, in the usage ledger (usage.mjs KINDS).
   * @param missing - what to say when none of them is a provider's.
   */
  async function sideCall(chat, preferred, request, { signal, onText = () => {}, group = 'helper', kind = 'helper', missing = null } = {}) {
    const { ref, settings } = await sideRef(chat, preferred)
    if (!ref) throw httpError(400, missing ?? msg`这里要用供应商的模型：在顶栏选一个，或在「配图与声音」里选一个辅助模型`)
    const begun = Date.now()
    const result = await generateApi(await targetFor(ref, settings), withToolNote(request, toolNote(settings, group)), signal ?? new AbortController().signal, onText)
    if (chat) await ledger?.recordTurn(chat, sideRecord(result, begun, kind)).catch(() => {})
    return { text: result.reply, model: result.model, usage: result.tokens }
  }

  // 辅助模型判断: chat id → the look under way (the tests wait on it).
  const plotJudges = new Map()

  function queuePlotJudge(chatId, nodeId) {
    const judged = runWithOrigin({ kind: 'background' }, () => judgePlot(chatId, nodeId))
    plotJudges.set(chatId, judged)
    judged.catch(() => {}).finally(() => plotJudges.get(chatId) === judged && plotJudges.delete(chatId))
  }

  /**
   * 剧本, 辅助模型判断 (plans/22 十三·3): the helper reads the last turns and says how far the scene has come; its word
   * stands as the mark of reply `nodeId`, the progress worked out again. Only while that reply is still where it was
   * and no turn is being written; a reply written again later is judged again by its own count.
   */
  async function judgePlot(chatId, nodeId) {
    const chat = await store.getChat(chatId)
    const node = chat.nodes[nodeId]
    const userNode = chat.nodes[node?.parent]
    const copy = chat.plot?.copy
    if (!node?.plot || !copy || node.plot.of !== copy.id || userNode?.plotSent?.of !== copy.id) return null
    const baseOf = now => applySet(copy, progressOn(copy, withoutHidden(pathTo(now, userNode.parent)), now.plot.start), userNode.plotSet?.of === copy.id ? userNode.plotSet : null)
    const story = chatMaterial(withoutHidden(pathTo(chat, nodeId)), { turns: (chat.plot.judge?.every ?? 3) + 1, budget: 12000 })
    const answer = await sideCall(chat, null, judgeRequest(copy, baseOf(chat), userNode.plotSent, story), { missing: msg`辅助模型判断要用供应商的模型：在「配图与声音」里选一个辅助模型，或在顶栏选一个供应商的模型` })
    const mark = readJudge(answer.text)
    if (!mark) return null
    return store.withChat(chatId, async () => {
      if (running.has(chatId)) return null
      const now = await store.getChat(chatId)
      const target = now.nodes[nodeId]
      if (!target?.plot || now.plot?.copy?.id !== copy.id) return null
      const base = baseOf(now)
      const facts = {
        state: target.state,
        check: userNode.check ? (userNode.check.tier === 'fail' ? 'fail' : 'pass') : null,
        battle: userNode.battle?.over === 'won' ? 'won' : userNode.battle?.over === 'lost' || userNode.battle?.over === 'fled' ? 'lost' : null,
      }
      const next = { ...applyMark(copy, base, mark, userNode.plotSent, { whole: !target.gate && !target.api?.truncated, facts, judged: true }), judged: true, wait: 0 }
      // As in turn-commit.mjs: read for whether it is new, written once the chat is saved.
      const endedScene = next.ended && !base.ended ? sceneOf(copy, next.at) : null
      if (endedScene && await isNewEnding(store, now.cardId, copy.id, endedScene).catch(() => false)) next.first = true
      target.plot = next
      await store.saveChat(now)
      if (endedScene) await noteEnding(store, now.cardId, copy.id, endedScene).catch(() => false)
      return next
    })
  }

  /** A small request about the rules, on the helper model, kept on the books like the rest. → the answer's text */
  async function askAboutRules(chat, request) {
    return (await sideCall(chat, null, request, { missing: msg`物品归类要用供应商的模型：在顶栏选一个，或在「配图与声音」里选一个辅助模型` })).text
  }

  /** A card's 2D simulation layout tailored by the helper model from its lore and cast. */
  /**
   * A card's venue laid out from what it says; with `batch`, one part of the one the page has (`book`): its people, its
   * events, its endings (sim-write.mjs). Nothing is kept until the player saves it.
   */
  async function suggestSim(cardId, chatId, { batch = '', book = null, note = '' } = {}) {
    const card = await store.getCard(cardId)
    const chat = chatId ? await store.getChat(chatId).catch(() => null) : null
    const state = chat ? activePath(chat).findLast(node => node.role === 'assistant')?.state : null
    const part = SIM_BATCHES.includes(batch) && book && typeof book === 'object'
    const rules = part ? await rulebooks?.read(cardId).catch(() => null) : null
    const request = part
      ? simBatchRequest(batch, { book, material: simCardText(card, state), parts: ['staff', 'events', 'factions', 'endings', ...(rules?.tame ? ['tame'] : [])], foes: rules?.tame ? Object.keys(rules.foes ?? {}).slice(0, 20) : [], note })
      : suggestSimRequest(card, state)
    const answer = await sideCall(chat, null, request, { missing: msg`自动定制经营配置要用供应商的模型：在顶栏选一个，或在「配图与声音」里选一个辅助模型` })
    const written = part ? readSimBatch(batch, answer.text, book) : null
    const found = part ? written && (batch === 'people' || batch === 'endings' ? withSeasons(written) : written) : parseSimSuggestion(answer.text)
    if (!found) throw httpError(502, msg`辅助模型的回答读不出来，再试一次`)
    return found
  }

  /** A card's rules laid out from what it says: `chatId` for the variables of a story with it, if any. Nothing is kept until the player takes it. */
  async function suggestRules(cardId, chatId) {
    const card = await store.getCard(cardId)
    const chat = chatId ? await store.getChat(chatId) : null
    const paths = variablePaths(chat ? activePath(chat).findLast(node => node.role === 'assistant')?.state : null)
    const found = parseSuggestion(await askAboutRules(chat, suggestRequest(card, paths)), paths)
    if (!found) throw httpError(502, msg`辅助模型的回答读不出来，再试一次`)
    return found
  }

  /**
   * 按角色定开局 (plans/27): this chat's player as the opening keeps them (chat.nodes.root.game). `read` has the helper
   * read who the player is, `roll` rolls the same reading again, `card` goes back to the card's own opening. Only until
   * the first fight: the sheets of the turns since move with it, what was gained on the way kept (start.js rebased).
   */
  async function setStart(chatId, action) {
    if (!['read', 'roll', 'card'].includes(action)) throw httpError(400, msg`不认识的开局操作`)
    const chat = await store.getChat(chatId)
    const book = await rulebooks?.read(chat.cardId).catch(() => null)
    if (!rulesOn(book)) throw httpError(409, msg`这张卡没开游戏规则`)
    const fought = now => Object.values(now.nodes).some(node => node.battle)
    if (fought(chat)) throw httpError(409, msg`已经打过仗了，开局不能再改`)
    const held = chat.nodes.root?.game?.startPick ?? null
    // An imported save starts where it was (its level, things, party): a start for it would throw all of that away.
    if (chat.nodes.root?.game && !held) throw httpError(409, msg`这段对话是导入的存档，带着自己的进度，开局不能再改`)
    if (action === 'roll' && !held) throw httpError(409, msg`还没按角色定过开局`)
    let pick = action === 'roll' ? held : null
    if (action === 'read') {
      const card = await store.getCard(chat.cardId)
      const player = playerOf(card, (await chatPicks(store, chat, card)).persona, chat.names.user)
      const answer = await sideCall(chat, null, startRequest(card, player, book), { missing: msg`按角色定开局要用供应商的模型：在顶栏选一个，或在「配图与声音」里选一个辅助模型` })
      pick = parseStart(answer.text, book.ranks)
      if (!pick) throw httpError(502, msg`辅助模型的回答读不出来，再试一次`)
    }
    return store.withChat(chatId, async () => {
      if (running.has(chatId)) throw httpError(409, msg`正在生成回复，等写完再改开局`)
      const now = await store.getChat(chatId)
      if (fought(now)) throw httpError(409, msg`已经打过仗了，开局不能再改`)
      if (now.nodes.root?.game && !now.nodes.root.game.startPick) throw httpError(409, msg`这段对话是导入的存档，带着自己的进度，开局不能再改`)
      const was = now.nodes.root.game ?? startSheet(book)
      const tries = action === 'roll' ? (now.nodes.root.game?.startPick?.tries ?? 0) + 1 : 0
      const next = action === 'card' ? null : startPickSheet(book, pick, { seed: now.id, tries })
      const base = next ?? startSheet(book)
      for (const node of Object.values(now.nodes)) if (node.id !== 'root' && node.game) node.game = rebased(node.game, was, base)
      if (next) now.nodes.root.game = next
      else delete now.nodes.root.game
      // Turned back to the card's: the page does not read the player again when this chat is opened anew.
      if (action === 'card') now.startBy = 'card'
      else delete now.startBy
      now.updatedAt = new Date().toISOString()
      return store.saveChat(now)
    })
  }

  /** What things do, for a card's rule book: one small request for all of them. */
  async function sortThings(chatId, things, options = {}) {
    return parseThings(await askAboutRules(await store.getChat(chatId), thingsRequest(things, options)), things)
  }

  /** What foes look like and do, for the 敌人图鉴: one small request, with the reply that brought them on. */
  async function describeFoes(chatId, names) {
    const chat = await store.getChat(chatId)
    const story = activePath(chat).filter(node => node.role === 'assistant').at(-1)?.display ?? ''
    // 类型克制: on a card with types, each foe is given one of them.
    const types = Object.keys((await rulebooks?.read(chat.cardId).catch(() => null))?.types ?? {})
    return parseFoes(await askAboutRules(chat, foesRequest(names, String(story).slice(-800), types)), names, types)
  }

  /**
   * 查看提示词's 分项大小: what the next turn carries ahead of its own message, part by part (prompt-parts.mjs): the
   * fixed prefix, the preset's messages before the history, and the history from the latest compaction as a
   * provider's API gets it again (the subscription's session holds much the same), with the 屏蔽词 as sent.
   */
  async function promptBreakdown(chatId) {
    const [chat, words] = await Promise.all([store.getChat(chatId), store.getBlockWords()])
    const tip = [...activePath(chat)].reverse().find(node => node.role === 'assistant')
    const messages = tip ? await apiMessages(chat, tip, { lead: false }) : []
    const sent = text => blockSent(String(text ?? ''), words)
    const sizes = new Map(Object.values(chat.nodes).flatMap(node => picturesOn(node)).map(picture => [picture.file, picture]))
    return promptParts({
      system: sent(chat.systemPrompt),
      lead: (chat.presetLead ?? []).map(message => sent(message.content)),
      messages: messages.map(message => ({ role: message.role, content: typeof message.content === 'string' ? sent(message.content) : message.content, pictures: message.pictures?.map(({ file }) => sizes.get(file) ?? {}) })),
    })
  }

  /** How a turn goes to model `ref` as things stand ({ api, system, prefill }, turnShown), null off a provider's API. */
  async function sendingTo(ref, settings, prepared) {
    if (!isProviderRef(ref)) return null
    const target = await targetFor(ref, settings).catch(() => null)
    if (!target?.provider?.api || isStoryOnly(target)) return null
    return { api: target.provider.api, system: sendsSystemTail(target, prepared), prefill: !refusesPrefill.has(`${target.provider.baseURL}|${target.modelId}`) }
  }

  /** The history's last message before a turn after `parent` (its join with the turn's is shown), null when none. */
  async function lastSent(chat, parent) {
    if (!parent) return null
    return (await apiMessages(chat, parent).catch(() => [])).at(-1) ?? null
  }

  /** 查看提示词's 最近一轮: the newest message of the player as it went to the model (turnShown). */
  async function lastTurnShown(chatId) {
    const [chat, settings] = await Promise.all([store.getChat(chatId), store.getSettings()])
    const node = [...activePath(chat)].reverse().find(item => item.role === 'user')
    if (!node) return ''
    // As its reply on this branch went; one kept before that was kept (or that broke off): as it would go to the chat's
    // model now.
    const path = activePath(chat)
    const reply = path[path.indexOf(node) + 1]
    const sent = reply?.sentAs !== undefined ? reply.sentAs : await sendingTo(modelFor(chat, settings), settings, node)
    const { content, pictures = [] } = pictureMessage(chat.id, node.prompt ?? '', node, activePictures(node).map(picture => picture.file))
    const shown = turnShown({ prompt: content, presetTail: node.presetTail, prefill: node.prefill ?? '' }, sent, sent?.api ? await lastSent(chat, chat.nodes[node.parent]) : null)
    return pictures.length ? `${msg`【图片 ${pictures.length} 张：在这条消息的文字前面发送】`}\n${shown}` : shown
  }

  async function previewTurn(chatId, { parentId, input, marks = false }) {
    const chat = await store.getChat(chatId)
    const parent = chat.nodes[parentId]
    if (!parent || parent.role !== 'assistant') throw httpError(400, msg`只能在一条叙述之后继续`)
    const play = await gameplay.preview(chat, parent, input)
    let prepared = await preparePrompt(chat, parent, String(input ?? ''), { marks, play })
    const api = isProviderRef(modelFor(chat, prepared.settings))
    const inPlace = subscription?.inPlace(chat, parent) ?? false
    if (prepared.shouldCompact && (api || inPlace)) prepared = await preparePrompt(chat, parent, String(input ?? ''), { forceFull: true, marks, play })
    const sent = api ? await sendingTo(modelFor(chat, prepared.settings), prepared.settings, prepared) : null
    const shown = turnShown(prepared, sent, sent ? await lastSent(chat, parent) : null)
    return { prompt: blockSent(shown, await store.getBlockWords()), injected: prepared.injectedTitles, templateErrors: prepared.templateErrors }
  }

  /**
   * 屏蔽词 changed from `before` to `after`: what chat `chatId` sends differently
   * on its next turn, so where its cache is written again.
   * @returns { system, turnsAgo, subscription } — system: the frozen prefix changes (all of
   *   it is written again); turnsAgo: the history changes from that many turns back (0 the
   *   latest), null when it stays; subscription: the chat's model keeps its own session,
   *   whose earlier turns keep what was sent then.
   */
  async function blockImpact(chatId, before, after) {
    const [chat, settings] = await Promise.all([store.getChat(chatId), store.getSettings()])
    const changed = text => blockSent(text, before) !== blockSent(text, after)
    const subscription = !isProviderRef(modelFor(chat, settings))
    const tip = activePath(chat).at(-1)
    let turnsAgo = null
    if (!subscription && tip?.role === 'assistant') {
      const history = await apiMessages(chat, tip)
      const index = history.findIndex(message => changed(message.content))
      const turnOf = end => history.slice(0, end + 1).filter(message => message.role === 'user').length
      if (index >= 0) turnsAgo = turnOf(history.length - 1) - turnOf(index)
    }
    return { system: changed(chat.systemPrompt), turnsAgo, subscription }
  }

  return {
    runTurn,
    recoverTurns,
    // 辅助模型判断 under way for a chat, if any (a promise of the progress it wrote).
    plotJudging: chatId => plotJudges.get(chatId) ?? null,
    compactChat,
    compactInput,
    askInContext,
    sideCall,
    sideModel,
    frameGenerate,
    hostGenerate, modelBudget, queueTarget,
    fillUpdate,
    fixUpdate,
    undoFix,
    missesUpdate,
    mayFillUnasked,
    keptToSchema,
    cardScripts,
    cardWithSchema,
    rewriteChoices,
    missesChoices,
    previewTurn,
    lastTurnShown,
    loreToCome,
    promptBreakdown,
    sortThings,
    suggestRules,
    suggestSim,
    setStart,
    describeFoes,
    blockImpact,
    editMessage,
    editArchive,
    renderForDisplay,
    stop(chatId) {
      const controller = running.get(chatId)
      if (!controller) return false
      controller.abort()
      return true
    },
    isRunning: chatId => running.has(chatId),
    /** The thinking tags of the turn under way (its start's), or []. */
    runningTags: chatId => (running.has(chatId) ? runningTags.get(chatId) ?? [] : []),
    tidyMemory,
    condenseMemory,
    condenseProgress: chatId => tidying.get(chatId)?.progress ?? null,
    // 边玩边整理 under way, its last failure, and stopping it.
    isTidying: chatId => tidying.has(chatId),
    tidyError: chatId => tidyErrors.get(chatId) ?? null,
    cancelTidy(chatId) {
      const job = tidying.get(chatId)
      job?.controller.abort()
      return Boolean(job)
    },
    // Requests a compaction under way has sent (第 N 段), 0 when none is.
    compactProgress: chatId => compacting.get(chatId) ?? 0,
    busy: () => running.size > 0,
    rateLimit: () => subscription?.rateLimit() ?? null,
    lastInit: () => subscription?.lastInit() ?? null,
  }
}
