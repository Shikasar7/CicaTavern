// The only runTurn path that can persist a generated answer. Never call a
// provider to retry a turn here: a failed settings save can follow a saved chat.
import { activePath, childrenOf, forgetDeleted, pathTo, selectNode } from './chats.mjs'
import { lineageOf } from './plugin-reads.mjs'
import { newId } from './store.mjs'
import { afterTurn } from './injections.mjs'
import { applyStateUpdates, applyWrites, displayText, keepReadOnly, writeLabels } from './state.mjs'
import { applyTurnGlobals } from './turn-globals.mjs'
import { applySide } from './turn-side.mjs'
import { hasUpdateBlock } from './mvu.mjs'
import { hasEjs } from './template.mjs'
import { span } from './perf.mjs'
import { declaredKey } from './macros.mjs'
import { upstreamCut } from './reply-end.mjs'
import { isNewEnding, noteEnding } from './plot-endings.mjs'
import { newSimEndings, noteSimEndings } from './sim-endings.mjs'
import { withoutHidden } from './recap.mjs'
import { heroMarkWrites, settledSheet } from './game.mjs'
import { DIRECT_CARD } from '../web/shared/basic.js'
import { applyMark, applySet, progressOn, sceneOf, takePlotMark } from '../web/shared/plot.js'
import { cutAtGate, gateOf, sparMark, withoutGameMarks } from '../web/shared/game/marks.js'
import { formWrites, marksWrites, pausesOn, rulesOn, sheetOf, sheetOnPath } from '../web/shared/game/sheet.js'
import { settledPartyBar, settledSim } from './sim.mjs'
import { simOn } from '../web/shared/sim/archetypes.js'
import { fullBonds } from '../web/shared/sim/factions.js'
import { withoutSimMarks } from '../web/shared/sim/engine.js'

const GAP_KEPT_MS = 3000

/**
 * 切磋 asked for (CicaTavern.spar): the fight its reply stops on is a 切磋 whatever the reply wrote, and is there even
 * where the reply left it out, so it always opens.
 */
function sparGated(cut, turn, stops) {
  if (!turn?.spar || !stops.includes('battle')) return cut
  if (cut.gate?.kind === 'battle') return { ...cut, gate: { ...cut.gate, spar: true } }
  const mark = sparMark(turn.spar)
  return { text: `${cut.text.trimEnd()}\n\n${mark}`, gate: gateOf(mark) }
}

function makeUserNode({ parent, prepared, text, files, rules, sim, by }, now) {
  return {
    id: newId(),
    parent: parent.id,
    role: 'user',
    text: prepared.input ?? text,
    prompt: prepared.prompt,
    // 同酒馆's entries by role, so a regenerate sends them as this turn did.
    ...(prepared.presetTail ? { presetTail: prepared.presetTail } : {}),
    ...(prepared.prefill ? { prefill: prepared.prefill } : {}),
    injected: prepared.injected,
    injectedTitles: prepared.injectedTitles,
    ...(prepared.recalled?.length ? { recalled: prepared.recalled, recalledTitles: prepared.recalledTitles } : {}),
    // 应用帮助: the help sections this message carried (later ones leave them out).
    ...(prepared.helpIds?.length ? { helpIds: prepared.helpIds } : {}),
    ...(files.length ? { files: files.map(({ id, name, kind, text, chars, total }) => ({ id, name, kind, text, chars, total })) } : {}),
    templateErrors: prepared.templateErrors ?? [],
    // What the turn's templates wrote to the chat state: a regenerate plays it back, never runs it twice.
    ...(prepared.templateWrites?.length ? { templateWrites: prepared.templateWrites } : {}),
    ...(prepared.dynamicState ? { dynamic: prepared.dynamicState } : {}),
    ...(prepared.stateLeft ? { stateLeft: prepared.stateLeft } : {}),
    ...(rules?.check ? { check: rules.check } : {}),
    ...(rules?.battle ? { battle: rules.battle } : {}),
    ...(rules?.auto ? { auto: true } : {}),
    // 切磋 asked for from the card's page: its reply ends on the 切磋 (sparGated), regenerated too.
    ...(rules?.spar ? { spar: rules.spar } : {}),
    ...(rules?.ops.length ? { gameOps: rules.ops } : {}),
    ...(rules?.writes.length ? { gameWrites: rules.writes } : {}),
    // 模拟经营: what the player did on the board, and what it came to in the card's variables (played back, never twice).
    ...(sim?.ops.length ? { simOps: sim.ops } : {}),
    ...(sim?.writes.length ? { simWrites: sim.writes } : {}),
    ...(sim?.seen ? { simSeen: sim.seen } : {}),
    ...(prepared.plotSet ? { plotSet: prepared.plotSet } : {}),
    ...(prepared.plotSent ? { plotSent: prepared.plotSent } : {}),
    // Sent by a plugin from the workshop (/send, /trigger): what it put in is held as its (第十次复核 Y3).
    ...([by].flat().filter(Boolean).length ? { pluginEdits: [...new Set([by].flat().filter(Boolean))].slice(0, 11) } : {}),
    sel: null,
    createdAt: now,
  }
}

// Called only after the chat save, still under the chat lock. The receipt is
// scoped to this assistant node, not to its parent (which may be regenerated).
async function saveGlobals(store, fresh, node, globalWrites, onSaveWarning) {
  // A saved reply must never be sent to the model a second time because
  // the separate settings write failed. Do not expose the exception or the writes.
  let warnings
  if (globalWrites.length) {
    try {
      // A counter that could not be added to is the only write left out: the rest of the turn's are saved.
      let conflicts = []
      await store.updateSettings(current => {
        conflicts = []
        return { globalVars: applyTurnGlobals(current.globalVars ?? {}, globalWrites, conflicts) }
      }, { globalTurnId: node.id })
      if (conflicts.length) throw Object.assign(new Error('global variable conflict'), { code: 'GLOBAL_CONFLICT' })
    } catch (error) {
      const warning = { code: 'GLOBAL_WRITE_FAILED', stage: 'settings', turnId: node.id, retryable: false }
      warnings = [warning]
      // Keep just a marker with the reply for other pages and later opens.
      // Even this write can fail (e.g. disk full); the original turn is already on disk.
      node.globalWriteFailed = true
      try { await store.saveChat(fresh, { keepTime: true }) } catch {}
      const reason = ['ENOSPC', 'EDQUOT', 'EACCES', 'EPERM', 'EROFS', 'EIO', 'GLOBAL_CONFLICT'].includes(error?.code) ? error.code : 'OTHER'
      try { await onSaveWarning?.({ ...warning, reason }) } catch {}
    }
  }
  return warnings
}

/**
 * Bind engine services once. No shared mutable per-turn state: two chats may
 * commit concurrently. input carries the prepared turn and its script changes;
 * result carries the completed or cut answer and its timing/tool metadata.
 * Returns the saved branch, reply id and optional cut/warnings for streamTurn.
 */
export function createTurnCommitter({
  store, rulebooks, simbooks = null, cardScripts, subscription, ledger, onSaveWarning,
  turnStops, ownPreset, asksUpdate, evaluateReply, keptToSchema, varIssuesOf, queuePlotJudge,
}) {
  return async function commitTurn(input, result) {
    const { chatId, parent, prepared, startSide, startNotes } = input
    let { userNode } = input
    const replaying = Boolean(userNode)
    const { written, outcome, cut, target, toolSteps, toolset, trimmed, started, firstToken, fork, quiet, reasoningTags = [], liveScripts = null } = result
    // Re-read inside the lock so that a concurrent picture, frame or edit survives.
    const settling = span('settle')
    return await store.withChat(chatId, async () => {
      const fresh = await store.getChat(chatId)
      // What the card's scripts changed on the chat as the turn began, now that the turn has its reply: over what a page
      // saved while it was being written.
      applySide(fresh, startSide)
      const now = new Date().toISOString()
      // Sent whole this turn after a rebuild on the new macro rules (http.mjs macro-policy): done.
      delete fresh.dynamicFull
      // A page script's declared macros, of one no longer on (its card's scripts off, it gone): dropped.
      if (liveScripts && Array.isArray(fresh.scriptMacros)) {
        const kept = fresh.scriptMacros.filter(macro => liveScripts.has(declaredKey(macro)))
        if (kept.length) fresh.scriptMacros = kept
        else delete fresh.scriptMacros
      }
      let globalWrites = []
      if (!userNode) {
        userNode = makeUserNode(input, now)
        fresh.nodes[userNode.id] = userNode
        forgetDeleted(fresh)
        // Chat-wide and app-wide variables are outside the tree: written once, when the turn is first taken.
        if (prepared.localWrites?.length) fresh.frameVars = applyWrites(fresh.frameVars ?? {}, prepared.localWrites)
        globalWrites = prepared.globalWrites ?? []
        // 剧本: the player's change it carried has been sent.
        if (prepared.plotSet && fresh.plot?.pending?.after === parent.id) fresh.plot.pending = null
      }
      // 游戏规则: a reply stops at its mark, what was written past it goes. A turn that has rolled does not roll again.
      const book = await rulebooks?.read(fresh.cardId).catch(() => null)
      const ruled = rulesOn(book)
      const stops = ruled && pausesOn(book, ownPreset(fresh)) && !userNode.battle ? turnStops(book, userNode) : []
      const { text: gated, gate } = sparGated(cutAtGate(written, stops), userNode, stops)
      // 剧本: the 剧本进度 mark comes out of the reply as it is kept (so out of everything that reads it later), and the
      // progress it made goes on the reply, read against what the turn told the model.
      const { text: reply, mark: plotMark, raw: plotRaw } = takePlotMark(gated)
      // A reply that upstream did not end as it should is marked: the page says whose doing it was, and offers 继续生成.
      if (!cut && !gate && outcome.end && outcome.api && !outcome.api.truncated && !outcome.stopped) {
        const more = fresh.cardId !== DIRECT_CARD && !hasUpdateBlock(reply) && (await asksUpdate(fresh, prepared.settings).catch(() => false))
        const kind = upstreamCut(reply, outcome.end, { more })
        outcome.api = { ...outcome.api, ...(kind ? { truncated: kind } : {}), ...(outcome.end.stop ? { stop: String(outcome.end.stop).slice(0, 60) } : {}) }
      }
      const plotCopy = fresh.plot?.copy
      const plotBase = plotCopy && userNode.plotSent?.of === plotCopy.id
        ? applySet(plotCopy, progressOn(plotCopy, withoutHidden(pathTo(fresh, userNode.parent)), fresh.plot.start), userNode.plotSet?.of === plotCopy.id ? userNode.plotSet : null)
        : null
      const gameWrites = userNode.gameWrites ?? []
      const simWrites = userNode.simWrites ?? []
      const turnWrites = [...(userNode.templateWrites ?? []), ...gameWrites, ...simWrites]
      const replyFrom = applyWrites(parent.state, turnWrites)
      // A card whose scripts follow its variables has them run around the reply's update, as MVU runs them; any
      // other card's update is applied as it always was.
      const turnCard = await store.getCard(fresh.cardId).catch(() => null)
      const scripted = await cardScripts.update(turnCard, fresh, { before: replyFrom, text: reply, path: pathTo(fresh, userNode.id).filter(node => !node.deleted), received: true, reasoning: outcome.reasoning })
      // 只读变量: what the card marks read-only stays as it was, whatever the reply wrote.
      const updated = keepReadOnly(replyFrom, scripted ?? applyStateUpdates(replyFrom, reply), turnCard?.readOnly)
      // The reply's own templates run once and the rendered text is what is kept, shown and
      // sent back later; what they write lands after the reply's own update blocks.
      const evaluated = hasEjs(reply) ? await evaluateReply(fresh, userNode, reply, updated.state) : null
      const replyText = evaluated?.text ?? reply
      if (evaluated?.writes.local.length) fresh.frameVars = applyWrites(fresh.frameVars ?? {}, evaluated.writes.local)
      if (evaluated) globalWrites = [...globalWrites, ...evaluated.writes.global]
      // What the rules settled this turn stands, whatever the reply did to it. These go last, and with the
      // reply's own writes, so 补写变量 keeps them too. A bag is not among them: what the reply put in it stays.
      // 模拟经营's are not written again: the reply began from them (turnWrites), and what it then made of the money
      // or a bond (a tip in the story, a warmer word) is the story's to add (sim.mjs settledSim reads it).
      const replyWrites = [...(evaluated?.writes.message ?? []), ...gameWrites.filter(write => typeof write.value === 'number')]
      // The card's variable rules have the last word on the state, so the sheet reads what they kept.
      const ruleInput = applyWrites(updated.state, replyWrites)
      let kept = await keptToSchema(fresh, ruleInput, turnCard, { before: parent.state })
      // 这轮变量没更新上: what of the reply's update did not take, as the rules first saw it.
      const varIssues = await varIssuesOf(fresh, turnCard, { before: replyFrom, text: reply, written: ruleInput, kept, scripted: Boolean(scripted), keepFrom: parent.state })
      // 群像 (plans/30): a reply that turned to another of the heroes moves their variables, before the sheet reads them.
      const heroed = ruled ? heroMarkWrites(book, pathTo(fresh, parent.id), userNode, replyText, kept.state) : []
      if (heroed.length) {
        replyWrites.push(...heroed)
        kept = await keptToSchema(fresh, applyWrites(kept.state, heroed), turnCard, { before: parent.state })
      }
      const simBookNow = fresh.cardId !== DIRECT_CARD ? await simbooks?.read(fresh.cardId).catch(() => null) : null
      const simActive = simOn(simBookNow)
      // 入队: on a card with a venue the reply's marks bring in only whom the venue has, as the board stands after this turn.
      const partyBar = ruled && simActive ? settledPartyBar(simBookNow, pathTo(fresh, parent.id), userNode, replyText, kept.state, { card: turnCard, chatId: fresh.id, gameBook: book }) : null
      const sheet = ruled ? settledSheet(book, pathTo(fresh, parent.id), userNode, replyText, kept.state, { bar: partyBar }) : null
      // 形态 come to this turn (from the menu, or by the reply's own mark) are in the card's variables too, whether
      // or not the reply remembered to put them there; so are 处境 and 印记 the reply settled (worn off, a story's mark).
      const formed = sheet ? [...formWrites(book, kept.state, sheetOf(book, sheetOnPath(pathTo(fresh, parent.id)), parent.state), sheet), ...marksWrites(book, kept.state, sheet)] : []
      if (formed.length) {
        replyWrites.push(...formed)
        kept = await keptToSchema(fresh, applyWrites(kept.state, formed), turnCard, { before: parent.state })
      }
      const finalState = kept.state
      const simSettled = simActive ? settledSim(simBookNow, pathTo(fresh, parent.id), userNode, replyText, finalState, { card: turnCard, chatId: fresh.id, gameBook: book }) : null
      // 剧本: the progress the reply made, with what the program knows after it (the variables, this turn's roll and
      // fight, for the exits that need them); an ending reached the first time goes in the card's 结局收集.
      const plotProgress = plotBase
        ? applyMark(plotCopy, plotBase, plotMark, userNode.plotSent, {
          whole: !cut && !gate && !outcome.api?.truncated,
          facts: {
            state: finalState,
            check: userNode.check ? (userNode.check.tier === 'fail' ? 'fail' : 'pass') : null,
            battle: userNode.battle?.over === 'won' ? 'won' : userNode.battle?.over === 'lost' || userNode.battle?.over === 'fled' ? 'lost' : null,
          },
        })
        : null
      // 辅助模型判断: a reply counts towards the helper's next look; at its count, it looks once the reply is in.
      const judging = plotProgress && fresh.plot?.judge?.by === 'helper' && !plotProgress.ended
      if (judging) plotProgress.wait = (plotBase.wait ?? 0) + 1
      const judgeNow = judging && plotProgress.wait >= (fresh.plot.judge.every ?? 3) && !cut && !gate
      // The collections (结局收集, 图鉴) are only read here, for whether it is the first time, and written once the chat
      // is saved: a turn that could not be kept leaves nothing in them.
      let endedScene = null
      const album = []
      if (plotProgress?.ended && !plotBase.ended) {
        endedScene = sceneOf(plotCopy, plotProgress.at)
        if (await isNewEnding(store, fresh.cardId, plotCopy.id, endedScene).catch(() => false)) plotProgress.first = true
      }
      // 结局图鉴: an ending the venue came to this turn (the venue's, and the two people's with it) is kept for the card.
      if (simSettled?.sim?.lastReport?.ending && simSettled.sim.ending?.day === simSettled.sim.lastReport.day && (userNode.simOps ?? []).some(op => op.op === 'open_day')) {
        const { ending } = simSettled.sim
        const reached = [ending, ...(ending.bond ? [{ ...ending.bond, kind: 'bond' }] : [])]
        album.push(...reached)
        if ((await newSimEndings(store, fresh.cardId, reached).catch(() => [])).length) simSettled.sim = { ...simSettled.sim, ending: { ...ending, first: true } }
      }
      // 图鉴 keeps everyone who has come to the last stage of their bond, too (`bond:` and the name).
      const full = simSettled?.sim ? fullBonds(simSettled.sim, simBookNow) : []
      album.push(...full.map(name => ({ id: `bond:${name}`, name, kind: 'full' })))
      // And what has happened there: the card's own events, by what came of them this turn (`event:` and the id).
      const happened = simSettled?.sim?.eventResult
      if (happened && !happened.builtin && happened.day >= simSettled.sim.day - 1) album.push({ id: `event:${happened.id}`, name: happened.title, kind: 'event' })
      const node = {
        id: newId(),
        parent: userNode.id,
        role: 'assistant',
        text: replyText,
        // How its turn went to the model (查看提示词's 最近一轮 shows it so), on the reply: a regenerate on another model
        // is a reply of its own. On the subscription, null (as written); not told (it broke off), none: as it would go now.
        ...(outcome.sentAs ? { sentAs: outcome.sentAs } : !target.api ? { sentAs: null } : {}),
        display: displayText(simActive ? withoutSimMarks(ruled ? withoutGameMarks(replyText) : replyText) : ruled ? withoutGameMarks(replyText) : replyText, reasoningTags),
        // 自定义思考标签 (plans/58): the preset's own when it was written; it folds by them whatever the preset is later.
        ...(reasoningTags.length ? { reasoningTags: [...reasoningTags] } : {}),
        state: finalState,
        ...(sheet ? { game: sheet } : {}),
        ...(simSettled?.sim ? { sim: simSettled.sim } : {}),
        ...(gate ? { gate } : {}),
        ...(plotProgress ? { plot: plotProgress } : {}),
        // The 剧本进度 mark as the model wrote it (at most 200 characters), to look into; the page never gets it.
        ...(plotRaw ? { plotMark: plotRaw } : {}),
        stateChanges: [...new Set([...writeLabels(turnWrites), ...updated.changes, ...writeLabels(evaluated?.writes.message), ...writeLabels(heroed), ...writeLabels(formed)])],
        ...(updated.unread ? { updateUnread: true } : {}),
        ...(kept.problem ? { schemaProblem: kept.problem } : {}),
        ...(varIssues.length ? { varIssues } : {}),
        ...(startNotes.length || scripted?.notes.length ? { scriptNotes: [...startNotes, ...(scripted?.notes ?? [])] } : {}),
        ...(replyWrites.length ? { templateWrites: replyWrites } : {}),
        ...(evaluated?.errors.length ? { templateErrors: evaluated.errors } : {}),
        sdk: outcome.sdk ?? null,
        ...(outcome.api ? { api: outcome.api } : {}),
        ...(outcome.search ? { search: outcome.search } : {}),
        // 应用帮助: what the assistant looked up before it answered ({ op, target }), shown under the reply.
        ...(outcome.lookups ? { lookups: outcome.lookups } : {}),
        // 直连对话's tools: what it did before it answered, and the turn's file changes (tools/history.mjs), to take back.
        ...(toolSteps.length ? { steps: toolSteps } : {}),
        ...(toolset?.changed() ? { fileRun: toolset.run } : {}),
        // The thinking a service wants back with every reply while there are tools (DeepSeek); not shown, unlike `reasoning`.
        ...(toolset && outcome.thought ? { thought: { ...outcome.thought, by: `${target.provider.id}/${target.modelId}` } } : {}),
        ...(outcome.reasoning ? { reasoning: outcome.reasoning } : {}),
        model: outcome.model,
        usage: outcome.tokens,
        timing: { totalMs: Date.now() - started, firstTokenMs: firstToken || null, forked: fork, ...(target.api ? { api: true } : {}), ...(quiet.longest() >= GAP_KEPT_MS ? { gapMs: quiet.longest() } : {}) },
        sel: null,
        createdAt: now,
      }
      // A new version of the reply the story was compacted into carries the archive on (the last
      // turns after it are sent verbatim, this reply among them), or the compaction would be gone.
      const replaced = replaying ? fresh.nodes[fresh.nodes[userNode.id]?.sel] : null
      if (replaced?.compaction && !childrenOf(fresh, replaced.id).length) node.compaction = { ...replaced.compaction, at: now }
      // A chat from before replies kept their choices: this one and those after it do, the older ones stay as sent.
      fresh.choicesKept ??= now
      fresh.nodes[node.id] = node
      if (outcome.feedback?.length) {
        const { path } = lineageOf(pathTo(fresh, node.id))
        node.pluginFeedback = { marker: path.at(-1), rows: outcome.feedback }
      }
      // 撤销修复 is for the latest reply: the one this turn follows keeps that it was put right, not what it was before.
      if (fresh.nodes[parent.id]?.varFix?.before) delete fresh.nodes[parent.id].varFix.before
      // A card script's injection for the next turn only has been sent.
      if (!replaying) afterTurn(fresh)
      // Also lifts a rollback on the parent: the new turn is now the visible branch.
      selectNode(fresh, node.id)
      if (!target.api) subscription.afterTurn(fresh, outcome)
      // The session holds the reply as the model wrote it: it gets the rendered one, before
      // the next turn reads it back (the same rewrite an edit makes, so no cache is lost).
      if (!target.api && replyText !== written && node.sdk) {
        const rewritten = await subscription.editTranscripts({ chat: fresh, node, edit: { node, before: written }, path: activePath(fresh) })
        if (!rewritten.sessions) delete node.historyTrim
      }
      if (trimmed) fresh.nodes[parent.id].historyTrim = trimmed
      fresh.stateDirty = false
      await store.saveChat(fresh)
      if (endedScene) await noteEnding(store, fresh.cardId, plotCopy.id, endedScene).catch(() => false)
      if (album.length) await noteSimEndings(store, fresh.cardId, album).catch(() => [])
      const warnings = await saveGlobals(store, fresh, node, globalWrites, onSaveWarning)
      if (node.usage) await ledger?.recordTurn(fresh, node).catch(() => {})
      settling()
      if (judgeNow) queuePlotJudge(chatId, node.id)
      return { chat: fresh, nodeId: node.id, ...(cut ? { cut } : {}), ...(warnings ? { warnings } : {}) }
    })
  }
}
