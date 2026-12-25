import { authorityOf, playerRecord, turnWritesOf } from './gameplay-record.mjs'
// The only runTurn path that can persist a generated answer. Never call a
// provider to retry a turn here: a failed settings save can follow a saved chat.
import { activePath, childrenOf, forgetDeleted, pathTo, selectNode } from './chats.mjs'
import { lineageOf } from './plugin-reads.mjs'
import { removeUnusedPictures } from './chat-pictures.mjs'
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
import { withoutHidden } from './recap.mjs'
import { DIRECT_CARD } from '../web/shared/basic.js'
import { applyMark, applySet, progressOn, sceneOf, takePlotMark } from '../web/shared/plot.js'
import { settledSim } from './sim.mjs'

const GAP_KEPT_MS = 3000

function makeUserNode({ parent, prepared, text, files, pictures, play, by }, now) {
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
    ...(pictures.length ? { pictures } : {}),
    templateErrors: prepared.templateErrors ?? [],
    // What the turn's templates wrote to the chat state: a regenerate plays it back, never runs it twice.
    ...(prepared.templateWrites?.length ? { templateWrites: prepared.templateWrites } : {}),
    ...(prepared.dynamicState ? { dynamic: prepared.dynamicState } : {}),
    ...(prepared.stateLeft ? { stateLeft: prepared.stateLeft } : {}),
    ...playerRecord(play),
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
  store, gameplay, cardScripts, subscription, ledger, onSaveWarning,
  asksUpdate, evaluateReply, keptToSchema, varIssuesOf, queuePlotJudge,
}) {
  return async function commitTurn(input, result) {
    const { chatId, parent, prepared, startSide, startNotes, onceSent = [] } = input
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
      let forgottenPictures = []
      if (!userNode) {
        userNode = makeUserNode(input, now)
        fresh.nodes[userNode.id] = userNode
        forgottenPictures = forgetDeleted(fresh)
        // Chat-wide and app-wide variables are outside the tree: written once, when the turn is first taken.
        if (prepared.localWrites?.length) fresh.frameVars = applyWrites(fresh.frameVars ?? {}, prepared.localWrites)
        globalWrites = prepared.globalWrites ?? []
        // 剧本: the player's change it carried has been sent.
        if (prepared.plotSet && fresh.plot?.pending?.after === parent.id) fresh.plot.pending = null
      }
      // 游戏规则: a reply stops at its mark, what was written past it goes. A turn that has rolled does not roll again.
      const { text: gated, gate, scope } = await gameplay.gate(fresh, userNode, written)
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
      const turnWrites = turnWritesOf(userNode)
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
      const replyWrites = [...(evaluated?.writes.message ?? []), ...authorityOf(userNode)]
      // The card's variable rules have the last word on the state, so the sheet reads what they kept.
      const ruleInput = applyWrites(updated.state, replyWrites)
      let kept = await keptToSchema(fresh, ruleInput, turnCard, { before: parent.state })
      // 这轮变量没更新上: what of the reply's update did not take, as the rules first saw it.
      const varIssues = await varIssuesOf(fresh, turnCard, { before: replyFrom, text: reply, written: ruleInput, kept, scripted: Boolean(scripted), keepFrom: parent.state })
      const resultOfPlay = await gameplay.settle({ scope, fresh, parent, userNode, replyText, turnCard, kept })
      replyWrites.push(...resultOfPlay.writes)
      kept = resultOfPlay.kept
      const finalState = kept.state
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
      if (plotProgress?.ended && !plotBase.ended) {
        endedScene = sceneOf(plotCopy, plotProgress.at)
        if (await isNewEnding(store, fresh.cardId, plotCopy.id, endedScene).catch(() => false)) plotProgress.first = true
      }
      const { album, boards } = await gameplay.collect(fresh.cardId, userNode, resultOfPlay)
      const node = {
        id: newId(),
        parent: userNode.id,
        role: 'assistant',
        text: replyText,
        // How its turn went to the model (查看提示词's 最近一轮 shows it so), on the reply: a regenerate on another model
        // is a reply of its own. On the subscription, null (as written); not told (it broke off), none: as it would go now.
        ...(outcome.sentAs ? { sentAs: outcome.sentAs } : !target.api ? { sentAs: null } : {}),
        display: displayText(resultOfPlay.shown, reasoningTags),
        // 自定义思考标签 (plans/58): the preset's own when it was written; it folds by them whatever the preset is later.
        ...(reasoningTags.length ? { reasoningTags: [...reasoningTags] } : {}),
        state: finalState,
        ...boards,
        ...(gate ? { gate } : {}),
        ...(plotProgress ? { plot: plotProgress } : {}),
        // The 剧本进度 mark as the model wrote it (at most 200 characters), to look into; the page never gets it.
        ...(plotRaw ? { plotMark: plotRaw } : {}),
        stateChanges: [...new Set([...writeLabels(turnWrites), ...updated.changes, ...writeLabels(evaluated?.writes.message), ...writeLabels(resultOfPlay.writes)])],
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
      // The injections for one turn only that this one sent go; one made while the reply was written is the next turn's.
      if (!replaying) afterTurn(fresh, onceSent)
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
      await removeUnusedPictures(store, fresh, forgottenPictures)
      if (endedScene) await noteEnding(store, fresh.cardId, plotCopy.id, endedScene).catch(() => false)
      if (album.length) await gameplay.note(fresh.cardId, album)
      const warnings = await saveGlobals(store, fresh, node, globalWrites, onSaveWarning)
      if (node.usage) await ledger?.recordTurn(fresh, node, { committed: true }).catch(() => {})
      settling()
      if (judgeNow) queuePlotJudge(chatId, node.id)
      return { chat: fresh, nodeId: node.id, ...(cut ? { cut } : {}), ...(warnings ? { warnings } : {}) }
    })
  }
}
